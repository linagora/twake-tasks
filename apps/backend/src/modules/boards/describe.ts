import { and, eq, isNull, sql, type SQL } from 'drizzle-orm'
import {
  alias,
  type AnyPgColumn,
  type SelectedFields
} from 'drizzle-orm/pg-core'
import { currentUser, type Tx } from '../../infra/db.ts'
import type { Member } from './access.ts'
import { recurrenceOf } from './recurrence.ts'
import {
  boards,
  comments,
  projects,
  taskAssignees,
  taskLabels,
  taskLinks,
  tasks,
  taskTemplates
} from './schema.ts'

export const shown = and(isNull(tasks.archivedAt), isNull(tasks.deletedAt))

// One parameter whatever the number of ids: Drizzle builds `in (...)` id by
// id, which costs more than the query on a large board.
const anyOf = (column: AnyPgColumn, ids: string[]) =>
  sql`${column} = any(${sql.param(ids)}::uuid[])`

interface Blocker {
  open: boolean
  keyPrefix: string
  number: number
  title: string
}

// Read with the tasks so a list of tasks costs one statement. Each extra is
// aggregated once for all the tasks `of` selects, then joined to them: a
// subquery per task ran five probes, each with its table's policy, for every
// task of the board, which was most of the database's time on a large board.
// A blocker on a board the person cannot open is not `open`, which row level
// security alone does not hide in an organization.
function extrasOf(tx: Tx, of: (taskId: AnyPgColumn) => SQL) {
  const assigned = tx
    .select({
      taskId: taskAssignees.taskId,
      ids: sql<string[]>`json_agg(${taskAssignees.userId})`.as('assignee_ids')
    })
    .from(taskAssignees)
    .where(of(taskAssignees.taskId))
    .groupBy(taskAssignees.taskId)
    .as('assigned')
  const labeled = tx
    .select({
      taskId: taskLabels.taskId,
      ids: sql<string[]>`json_agg(${taskLabels.labelId})`.as('label_ids')
    })
    .from(taskLabels)
    .where(of(taskLabels.taskId))
    .groupBy(taskLabels.taskId)
    .as('labeled')
  const commented = tx
    .select({
      taskId: comments.taskId,
      count: sql<number>`count(*)::int`.as('comment_count')
    })
    .from(comments)
    .where(of(comments.taskId))
    .groupBy(comments.taskId)
    .as('commented')
  const blocking = alias(tasks, 'blocking')
  const blocked = tx
    .select({
      taskId: taskLinks.blockedTaskId,
      list: sql<Blocker[]>`json_agg(json_build_object(
        'open', ${projects.deletedAt} is null and exists (
          select 1 from project_members m
          where m.project_id = ${projects.id} and m.user_id = ${currentUser}),
        'keyPrefix', ${boards.keyPrefix},
        'number', ${blocking.number},
        'title', ${blocking.title}
      ) order by ${taskLinks.createdAt})`.as('blocker_list')
    })
    .from(taskLinks)
    .innerJoin(blocking, eq(blocking.id, taskLinks.blockingTaskId))
    .innerJoin(boards, eq(boards.id, blocking.boardId))
    .innerJoin(projects, eq(projects.id, boards.projectId))
    .where(
      and(
        of(taskLinks.blockedTaskId),
        isNull(blocking.completedAt),
        isNull(blocking.canceledAt),
        isNull(blocking.archivedAt),
        isNull(blocking.deletedAt)
      )
    )
    .groupBy(taskLinks.blockedTaskId)
    .as('blocked')
  return {
    fields: {
      assigneeIds: sql<string[]>`coalesce(${assigned.ids}, '[]')`,
      labelIds: sql<string[]>`coalesce(${labeled.ids}, '[]')`,
      commentCount: sql<number>`coalesce(${commented.count}, 0)`,
      template: sql<{
        id: string
        title: string
        projectId: string
      } | null>`case when ${taskTemplates.id} is not null then json_build_object(
        'id', ${taskTemplates.id}, 'title', ${taskTemplates.title},
        'projectId', ${taskTemplates.projectId}) end`,
      blockers: sql<Blocker[]>`coalesce(${blocked.list}, '[]')`
    },
    assigned,
    labeled,
    commented,
    blocked
  }
}

// The tasks `where` selects, with their extras. `of` says the same of a task
// id column, for the aggregates, which do not read `tasks` under that name.
export function describedSelect<T extends SelectedFields>(
  tx: Tx,
  columns: T,
  where: SQL,
  of: (taskId: AnyPgColumn) => SQL
) {
  const { fields, assigned, labeled, commented, blocked } = extrasOf(tx, of)
  return tx
    .select({ ...columns, ...fields })
    .from(tasks)
    .leftJoin(assigned, eq(assigned.taskId, tasks.id))
    .leftJoin(labeled, eq(labeled.taskId, tasks.id))
    .leftJoin(commented, eq(commented.taskId, tasks.id))
    .leftJoin(blocked, eq(blocked.taskId, tasks.id))
    .leftJoin(taskTemplates, eq(taskTemplates.id, tasks.templateId))
    .where(where)
}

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
  completedAt: tasks.completedAt,
  canceledAt: tasks.canceledAt
}

type DescribedTask = Pick<
  typeof tasks.$inferSelect,
  keyof typeof describedColumns
>

interface Extras {
  assigneeIds: string[]
  labelIds: string[]
  commentCount: number
  template: { id: string; title: string; projectId: string } | null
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
  const extras = await describedSelect(
    tx,
    { id: tasks.id },
    anyOf(tasks.id, ids),
    taskId => anyOf(taskId, ids)
  )
  const byId = new Map(extras.map(row => [row.id, row]))
  const pick = picker()
  // A task deleted since its row was read shows nothing more.
  return rows.map(row =>
    described(row, byId.get(row.task.id) ?? NO_EXTRAS, pick)
  )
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

const NO_EXTRAS: Extras = {
  assigneeIds: [],
  labelIds: [],
  commentCount: 0,
  template: null,
  blockers: []
}

/** Tasks read with `describedExtras`, which need no further statement. */
export function describeRead(
  board: typeof boards.$inferSelect,
  rows: (DescribedTask & Extras)[],
  members: Member[],
  boardLabels: TaskOnBoard['labels']
) {
  const pick = picker()
  return rows.map(task =>
    described({ task, board, members, labels: boardLabels }, task, pick)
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
