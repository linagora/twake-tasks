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
  fieldValues: Record<string, FieldValues> | null
}

/** The values of the custom fields a task has a value for, by field id. */
export type FieldValues = Record<
  string,
  | boolean
  | number
  | string
  | string[]
  | { userId: string; email: string; name: string | null }[]
>

// Read in one value, so a list of tasks costs one statement more. Each extra
// is aggregated once, by a subquery that depends on no row, which Postgres
// runs once whatever it estimates: a subquery per task probed each table,
// with its policy, for every task, and an aggregate joined to the tasks could
// run again for each of them where the planner expected a single task. A
// blocker on a board the person cannot open is not `open`, which row level
// security alone does not hide in an organization. The blockers read the
// links first, fenced by `offset 0`: on tables without statistics, as a fresh
// database has until autoanalyze, the planner read every task of the board
// again for each task, seconds on a large board. `fieldValues` is asked for
// only where something shows them: its subqueries cost planning time to every
// statement. A board reads them apart, when it has custom fields.
export function extrasOf(
  of: (taskId: SQL) => SQL,
  { fieldValues = false } = {}
) {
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
        'open', p.deleted_at is null and b.deleted_at is null and exists (
          select 1 from project_members m
          where m.project_id = p.id and m.user_id = ${currentUser}),
        'keyPrefix', b.key_prefix,
        'number', blocking.number,
        'title', blocking.title
      ) order by link.created_at) list
      from (select * from task_links link
        where ${of(sql`link.blocked_task_id`)} offset 0) link
      join tasks blocking on blocking.id = link.blocking_task_id
      join boards b on b.id = blocking.board_id
      join projects p on p.id = b.project_id
      where blocking.completed_at is null and blocking.canceled_at is null
        and blocking.archived_at is null and blocking.deleted_at is null
      group by link.blocked_task_id) x),
    'fieldValues', ${fieldValues ? fieldValuesOf(of) : sql`null`}
  )`
}

/**
 * The custom field values of the tasks `of` selects, by task id, for the
 * tasks that have one: a multiselect's options in their order, a people
 * field's people in theirs. A task field gives the id of the task alone: the
 * task panel reads what it can show of it.
 */
export const fieldValuesOf = (of: (taskId: SQL) => SQL) =>
  sql<Record<
    string,
    FieldValues
  > | null>`(select json_object_agg(x.task_id, x.vals) from (
      select v.task_id, json_object_agg(v.field_id, v.val) vals from (
        select v.task_id, v.field_id, coalesce(to_json(v.checked),
          to_json(v.day), to_json(v.option_id), to_json(v.number),
          to_json(v.text), to_json(v.linked_task_id)) val
        from task_field_values v
        where ${of(sql`v.task_id`)}
        union all
        select c.task_id, c.field_id, json_agg(c.option_id order by o.position)
        from task_field_options c
        join custom_field_options o on o.id = c.option_id
        where ${of(sql`c.task_id`)}
        group by c.task_id, c.field_id
        union all
        select p.task_id, p.field_id, json_agg(json_build_object(
          'userId', p.user_id, 'email', p.email, 'name', p.name)
          order by p.position)
        from task_field_people p
        where ${of(sql`p.task_id`)}
        group by p.task_id, p.field_id) v
      group by v.task_id) x)`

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
    blockers: by.blockers?.[id] ?? [],
    fieldValues: by.fieldValues?.[id]
  }
}

// An instant as the text the contract answers, as Date.toISOString writes it:
// a board's thousands of tasks skip a Date built from the text, then the
// text built again from the Date.
const isoInstant = (column: AnyPgColumn) =>
  sql<
    string | null
  >`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

// Spent and estimate in one value, the duration and its unit in another, both
// null on most tasks, and no template id, which `extrasOf` reads: Drizzle
// builds each row property by property, and past about twenty V8 turns it into
// a slower dictionary, which took a board of 2,500 tasks 4 ms more to read. A
// board reads `position` too.
export const describedColumns = {
  id: tasks.id,
  sectionId: tasks.sectionId,
  parentId: tasks.parentId,
  number: tasks.number,
  title: tasks.title,
  priority: tasks.priority,
  timeTracking: sql<
    [number | null, number | null] | null
  >`case when ${tasks.spent} is not null or ${tasks.estimate} is not null
    then json_build_array(${tasks.spent}::float8, ${tasks.estimate}::float8) end`,
  startDate: tasks.startDate,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  dueZone: tasks.dueZone,
  deadline: tasks.deadline,
  durationPair: sql<
    [number, DurationUnit] | null
  >`case when ${tasks.duration} is not null and ${tasks.durationUnit} is not null
    then json_build_array(${tasks.duration}, ${tasks.durationUnit}) end`,
  recurEvery: tasks.recurEvery,
  recurUnit: tasks.recurUnit,
  recurFromCompletion: tasks.recurFromCompletion,
  completedAt: isoInstant(tasks.completedAt),
  canceledAt: isoInstant(tasks.canceledAt)
}

type TaskRow = typeof tasks.$inferSelect

type DurationUnit = NonNullable<TaskRow['durationUnit']>

function durationOf(
  task:
    | { durationPair: [number, DurationUnit] | null }
    | Pick<TaskRow, 'duration' | 'durationUnit'>
): { amount: number; unit: DurationUnit } | null {
  const [amount, unit] =
    'durationPair' in task
      ? (task.durationPair ?? [null, null])
      : [task.duration, task.durationUnit]
  return amount && unit ? { amount, unit } : null
}

// Read with `describedColumns`, or a whole row of `tasks`.
type DescribedTask = Pick<
  TaskRow,
  Exclude<
    keyof typeof describedColumns,
    'completedAt' | 'canceledAt' | 'timeTracking' | 'durationPair'
  >
> & { completedAt: Date | string | null; canceledAt: Date | string | null } & (
    | { timeTracking: [number | null, number | null] | null }
    | Pick<TaskRow, 'spent' | 'estimate'>
  ) &
  (
    | { durationPair: [number, DurationUnit] | null }
    | Pick<TaskRow, 'duration' | 'durationUnit'>
  )

interface Extras {
  assigneeIds: string[]
  labelIds: string[]
  commentCount: number
  template: Template | null
  blockers: Blocker[]
  // Absent for a task with no value.
  fieldValues: FieldValues | undefined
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
  boardLabels: TaskOnBoard['labels'],
  options: { fieldValues?: boolean } = {}
) {
  return describeTasksOf(
    tx,
    rows.map(task => ({ task, board, members, labels: boardLabels })),
    options
  )
}

// Tasks of many boards in as many statements as the tasks of one. Their
// custom field values only when asked for, by a page that shows them.
export async function describeTasksOf(
  tx: Tx,
  rows: TaskOnBoard[],
  options: { fieldValues?: boolean } = {}
) {
  const ids = rows.map(({ task }) => task.id)
  if (ids.length === 0) return []
  const [read] = await tx.execute<{ extras: ExtrasByTask }>(
    // The ids are sent once, as one parameter: Drizzle builds `in (...)` id by
    // id, which costs more than the query on a large list.
    sql`with listed (id) as (select unnest(${sql.param(ids)}::uuid[]))
      select ${extrasOf(
        taskId => sql`${taskId} in (select id from listed)`,
        options
      )} as extras`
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
  blockers: null,
  fieldValues: null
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
  const base = {
    id: task.id,
    key: `${board.keyPrefix}-${String(task.number)}`,
    sectionId: task.sectionId,
    parentId: task.parentId,
    title: task.title,
    priority: task.priority,
    startDate: task.startDate,
    dueDate: task.dueDate,
    dueTime: task.dueTime?.slice(0, 5) ?? null,
    dueZone: task.dueZone,
    deadline: task.deadline,
    duration: durationOf(task),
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
  // Left out when not set, as on most tasks: thousands of nulls weighed on a
  // board's answer. Added after the literal, which spreads would slow down.
  const optional: typeof base & {
    spent?: number
    estimate?: number
    fieldValues?: FieldValues
  } = base
  const [spent, estimate] =
    'timeTracking' in task
      ? (task.timeTracking ?? [null, null])
      : [task.spent, task.estimate]
  if (spent !== null) optional.spent = spent
  if (estimate !== null) optional.estimate = estimate
  if (extra.fieldValues) optional.fieldValues = extra.fieldValues
  return optional
}
