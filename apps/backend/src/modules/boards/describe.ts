import { and, isNull, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { currentUser, type Tx } from '../../infra/db.ts'
import type { Member } from './access.ts'
import { recurrenceOf } from './recurrence.ts'
import { boards, tasks } from './schema.ts'

export const shown = and(isNull(tasks.archivedAt), isNull(tasks.deletedAt))

interface Blocker {
  open: boolean
  keyPrefix: string
  number: number
  title: string
}

type Template = { id: string; title: string; projectId: string }

// Each extra of the tasks `of` selects, keyed by task id, for the tasks that
// have one.
export interface ExtrasByTask {
  assigneeIds: Record<string, string[]> | null
  labelIds: Record<string, string[]> | null
  commentCount: Record<string, number> | null
  template: Record<string, Template> | null
  blockers: Record<string, Blocker[]> | null
}

// Read in one value, so a list of tasks costs one statement more. Each extra
// is aggregated once, by a subquery that depends on no row, which Postgres
// runs once whatever it estimates: a subquery per task probed each table,
// with its policy, for every task, and an aggregate joined to the tasks could
// run again for each of them where the planner expected a single task. A
// blocker on a board the person cannot open is not `open`, which row level
// security alone does not hide in an organization.
export function extrasOf(of: (taskId: SQL) => SQL) {
  return sql<ExtrasByTask>`json_build_object(
    'assigneeIds', (select json_object_agg(x.task_id, x.ids) from (
      select a.task_id, json_agg(a.user_id) ids from task_assignees a
      where ${of(sql`a.task_id`)} group by a.task_id) x),
    'labelIds', (select json_object_agg(x.task_id, x.ids) from (
      select l.task_id, json_agg(l.label_id) ids from task_labels l
      where ${of(sql`l.task_id`)} group by l.task_id) x),
    'commentCount', (select json_object_agg(x.task_id, x.n) from (
      select c.task_id, count(*)::int n from comments c
      where ${of(sql`c.task_id`)} group by c.task_id) x),
    'template', (select json_object_agg(k.id, json_build_object(
        'id', t.id, 'title', t.title, 'projectId', t.project_id))
      from tasks k join task_templates t on t.id = k.template_id
      where ${of(sql`k.id`)}),
    'blockers', (select json_object_agg(x.task_id, x.list) from (
      select link.blocked_task_id task_id, json_agg(json_build_object(
        'open', p.deleted_at is null and exists (
          select 1 from project_members m
          where m.project_id = p.id and m.user_id = ${currentUser}),
        'keyPrefix', b.key_prefix,
        'number', blocking.number,
        'title', blocking.title
      ) order by link.created_at) list
      from task_links link
      join tasks blocking on blocking.id = link.blocking_task_id
      join boards b on b.id = blocking.board_id
      join projects p on p.id = b.project_id
      where ${of(sql`link.blocked_task_id`)}
        and blocking.completed_at is null and blocking.canceled_at is null
        and blocking.archived_at is null and blocking.deleted_at is null
      group by link.blocked_task_id) x)
  )`
}

/** The tasks of a board that it shows, for `extrasOf`. */
export const shownOnBoard = (boardId: string) => (taskId: SQL) =>
  sql`${taskId} in (select s.id from tasks s where s.board_id = ${boardId}
    and s.archived_at is null and s.deleted_at is null)`

function extrasFor(id: string, by: ExtrasByTask): Extras {
  return {
    assigneeIds: by.assigneeIds?.[id] ?? [],
    labelIds: by.labelIds?.[id] ?? [],
    commentCount: by.commentCount?.[id] ?? 0,
    template: by.template?.[id] ?? null,
    blockers: by.blockers?.[id] ?? []
  }
}

// An instant as the text the contract answers, as Date.toISOString writes it:
// a board's thousands of tasks skip a Date built from the text, then the
// text built again from the Date.
const isoInstant = (column: AnyPgColumn) =>
  sql<
    string | null
  >`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

export const describedColumns = {
  id: tasks.id,
  sectionId: tasks.sectionId,
  parentId: tasks.parentId,
  number: tasks.number,
  title: tasks.title,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  dueZone: tasks.dueZone,
  deadline: tasks.deadline,
  duration: tasks.duration,
  durationUnit: tasks.durationUnit,
  recurEvery: tasks.recurEvery,
  recurUnit: tasks.recurUnit,
  recurFromCompletion: tasks.recurFromCompletion,
  templateId: tasks.templateId,
  completedAt: isoInstant(tasks.completedAt),
  canceledAt: isoInstant(tasks.canceledAt)
}

type DescribedTask = Omit<
  Pick<typeof tasks.$inferSelect, keyof typeof describedColumns>,
  'completedAt' | 'canceledAt'
> & { completedAt: Date | string | null; canceledAt: Date | string | null }

interface Extras {
  assigneeIds: string[]
  labelIds: string[]
  commentCount: number
  template: Template | null
  blockers: Blocker[]
}

interface TaskOnBoard {
  task: DescribedTask
  board: typeof boards.$inferSelect
  members: Member[]
  labels: { id: string; name: string; color: string | null }[]
}

export function describeTasks(
  tx: Tx,
  board: typeof boards.$inferSelect,
  rows: DescribedTask[],
  members: Member[],
  boardLabels: TaskOnBoard['labels']
) {
  return describeTasksOf(
    tx,
    rows.map(task => ({ task, board, members, labels: boardLabels }))
  )
}

// Tasks of many boards in as many statements as the tasks of one.
export async function describeTasksOf(tx: Tx, rows: TaskOnBoard[]) {
  const ids = rows.map(({ task }) => task.id)
  if (ids.length === 0) return []
  const [read] = await tx.execute<{ extras: ExtrasByTask }>(
    // The ids are sent once, as one parameter: Drizzle builds `in (...)` id by
    // id, which costs more than the query on a large list.
    sql`with listed (id) as (select unnest(${sql.param(ids)}::uuid[]))
      select ${extrasOf(taskId => sql`${taskId} in (select id from listed)`)} as extras`
  )
  const by = read?.extras ?? NO_EXTRAS
  const pick = picker()
  return rows.map(row => described(row, extrasFor(row.task.id, by), pick))
}

type Picker = ReturnType<typeof picker>

// Rows of a board, or of a project, share one members and one labels array,
// so each is indexed once instead of scanned for every task.
function picker() {
  const positions = new WeakMap<object[], Map<string, number>>()
  return <T extends object>(
    list: T[],
    key: (item: T) => string,
    wanted: string[]
  ): T[] => {
    let index = positions.get(list)
    if (!index) {
      index = new Map(list.map((item, i) => [key(item), i]))
      positions.set(list, index)
    }
    const found = index
    return wanted
      .flatMap(id => found.get(id) ?? [])
      .sort((a, b) => a - b)
      .map(i => list[i] as T)
  }
}

const NO_EXTRAS: ExtrasByTask = {
  assigneeIds: null,
  labelIds: null,
  commentCount: null,
  template: null,
  blockers: null
}

/** Tasks read with their `extrasOf`, which need no further statement. */
export function describeRead(
  board: typeof boards.$inferSelect,
  rows: (DescribedTask & { position: string })[],
  extras: ExtrasByTask,
  members: Member[],
  boardLabels: TaskOnBoard['labels']
) {
  const pick = picker()
  // Its order on the board, by which a reader places a task it reads again.
  return rows.map(task =>
    Object.assign(
      described(
        { task, board, members, labels: boardLabels },
        extrasFor(task.id, extras),
        pick
      ),
      { position: task.position }
    )
  )
}

function described(
  { task, board, members, labels }: TaskOnBoard,
  extra: Extras,
  pick: Picker
) {
  const template = extra.template
  return {
    id: task.id,
    key: `${board.keyPrefix}-${String(task.number)}`,
    sectionId: task.sectionId,
    parentId: task.parentId,
    title: task.title,
    priority: task.priority,
    dueDate: task.dueDate,
    dueTime: task.dueTime?.slice(0, 5) ?? null,
    dueZone: task.dueZone,
    deadline: task.deadline,
    duration:
      task.duration && task.durationUnit
        ? { amount: task.duration, unit: task.durationUnit }
        : null,
    recurrence: recurrenceOf(task),
    template:
      template?.projectId === board.projectId
        ? { id: template.id, title: template.title }
        : null,
    completedAt: task.completedAt,
    canceledAt: task.canceledAt,
    // Someone who left the board stays assigned, but is not shown.
    assignees: pick(members, member => member.userId, extra.assigneeIds),
    labels: pick(labels, label => label.id, extra.labelIds),
    commentCount: extra.commentCount,
    blockers: extra.blockers.map(blocker =>
      blocker.open
        ? {
            key: `${blocker.keyPrefix}-${String(blocker.number)}`,
            title: blocker.title
          }
        : null
    )
  }
}
