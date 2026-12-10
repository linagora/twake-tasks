import { and, asc, desc, eq, ne, notInArray, sql } from 'drizzle-orm'
import { generateKeyBetween } from 'fractional-indexing'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  boards,
  bumpBoard,
  checkRole,
  completionFor,
  daysBetween,
  inSection,
  membersOf,
  nextOccurrence,
  recurrenceOf,
  roleOn,
  sectionOf,
  sections,
  shift,
  shownTaskOf,
  taskAssignees,
  taskOf,
  taskPositionIn,
  tasks,
  taskTemplates,
  todayIn,
  type Recurrence
} from '../boards/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'
import { plainText } from './markdown.ts'
import { moveReminders } from './reminderJobs.ts'

export async function visibleTask(
  tx: Tx,
  identity: Identity,
  boardId: string,
  taskId: string
) {
  if (!(await roleOn(tx, identity.userId, boardId))) {
    throw new Refused('not_found')
  }
  return taskOf(tx, boardId, taskId)
}

export async function refuseIfShelved(
  tx: Tx,
  boardId: string,
  task: { archivedAt: Date | null; deletedAt: Date | null }
) {
  const [board] = await tx
    .select({ archivedAt: boards.archivedAt })
    .from(boards)
    .where(eq(boards.id, boardId))
  if (board?.archivedAt || task.archivedAt || task.deletedAt) {
    throw new Refused('archived')
  }
}

export const MAX_DEPTH = 4

async function depthOf(tx: Tx, taskId: string): Promise<number> {
  const [chain] = await tx.execute<{ depth: number }>(sql`
    with recursive chain as (
      select ${tasks.id}, ${tasks.parentId} from ${tasks} where ${tasks.id} = ${taskId}
      union all
      select parent.id, parent.parent_id from ${tasks} parent
      join chain on parent.id = chain.parent_id
    )
    select count(*)::int as depth from chain`)
  return chain?.depth ?? 0
}

type Maybe<T> = T | undefined

export interface TaskChanges {
  title?: Maybe<string>
  priority?: Maybe<number | null>
  spent?: Maybe<number | null>
  estimate?: Maybe<number | null>
  startDate?: Maybe<string | null>
  dueDate?: Maybe<string | null>
  dueTime?: Maybe<string | null>
  dueZone?: Maybe<string | null>
  deadline?: Maybe<string | null>
  duration?: Maybe<{ amount: number; unit: 'minutes' | 'days' } | null>
  recurrence?: Maybe<Recurrence | null>
}

// Clearing the due date clears its time and its recurrence, and clearing the
// time its zone.
function withDates(task: typeof tasks.$inferSelect, changes: TaskChanges) {
  const { duration, recurrence, ...fields } = changes
  const dueDate = changes.dueDate === undefined ? task.dueDate : changes.dueDate
  const dueTime =
    dueDate === null
      ? null
      : changes.dueTime === undefined
        ? task.dueTime
        : changes.dueTime
  if ((changes.dueTime || recurrence) && dueDate === null) {
    throw new Refused('invalid_dates')
  }
  if (recurrence && task.templateId !== null) throw new Refused('invalid_dates')
  const deadline =
    changes.deadline === undefined ? task.deadline : changes.deadline
  // Only an edit of either date is checked, so a task saved before this rule
  // can still be renamed.
  if (
    (changes.dueDate !== undefined || changes.deadline !== undefined) &&
    dueDate !== null &&
    deadline !== null &&
    deadline < dueDate
  ) {
    throw new Refused('invalid_dates')
  }
  const startDate =
    changes.startDate === undefined ? task.startDate : changes.startDate
  if (
    (changes.startDate !== undefined || changes.dueDate !== undefined) &&
    startDate !== null &&
    dueDate !== null &&
    dueDate < startDate
  ) {
    throw new Refused('invalid_dates')
  }
  if (
    (changes.startDate !== undefined || changes.deadline !== undefined) &&
    startDate !== null &&
    deadline !== null &&
    deadline < startDate
  ) {
    throw new Refused('invalid_dates')
  }
  const rule = dueDate === null ? null : recurrence
  return {
    ...fields,
    ...(rule !== undefined && {
      recurEvery: rule?.every ?? null,
      recurUnit: rule?.unit ?? null,
      recurFromCompletion: rule?.fromCompletion ?? false
    }),
    dueTime,
    dueZone:
      dueTime === null
        ? null
        : changes.dueZone === undefined
          ? task.dueZone
          : changes.dueZone,
    ...(duration !== undefined && {
      duration: duration?.amount ?? null,
      durationUnit: duration?.unit ?? null
    })
  }
}

// The start date and the deadline keep their distance to the due date.
function nextDates(
  task: { dueDate: string; startDate: string | null; deadline: string | null },
  rule: Recurrence,
  zone: string | null
) {
  const { dueDate, startDate, deadline } = task
  const today = todayIn(zone)
  try {
    const next = nextOccurrence(dueDate, rule, today)
    const gap = daysBetween(dueDate, next)
    return {
      dueDate: next,
      ...(startDate !== null && {
        startDate: shift(startDate, gap, 'days')
      }),
      ...(deadline !== null && {
        deadline: shift(deadline, gap, 'days')
      })
    }
  } catch (error) {
    if (error instanceof RangeError) throw new Refused('invalid_dates')
    throw error
  }
}

// A recurring task stays open: completing it records the completion and moves
// the due date to the next occurrence. Returns false for any other task.
async function recur(tx: Tx, task: typeof tasks.$inferSelect) {
  const rule = recurrenceOf(task)
  if (!rule || task.dueDate === null) return false
  const dates = nextDates(
    { ...task, dueDate: task.dueDate },
    rule,
    task.dueZone
  )
  await tx.execute(
    sql`select log_task_change(${task.id}, ${task.organizationId}, 'completion', null, '"completed"'::jsonb)`
  )
  await tx.update(tasks).set(dates).where(eq(tasks.id, task.id))
  await moveReminders(tx, task.id)
  return true
}

async function usableTemplate(
  tx: Tx,
  projectId: string,
  templateId: string
): Promise<boolean> {
  const [template] = await tx
    .select({ id: taskTemplates.id })
    .from(taskTemplates)
    .where(
      and(
        eq(taskTemplates.id, templateId),
        eq(taskTemplates.projectId, projectId)
      )
    )
  return template !== undefined
}

/** Adds a task last in its section or under its parent, as `userId`. */
export async function insertTask(
  tx: Tx,
  userId: string,
  boardId: string,
  input: { title: string } & (
    | { sectionId: string | null; templateId?: string | undefined }
    | { parentId: string }
  ),
  details: Pick<
    typeof tasks.$inferInsert,
    | 'description'
    | 'descriptionText'
    | 'priority'
    | 'scheduledFor'
    | 'dueDate'
    | 'dueTime'
    | 'dueZone'
  > = {}
) {
  const board = await bumpBoard(tx, boardId, {
    taskCounter: sql`${boards.taskCounter} + 1`
  })
  const templateId = 'templateId' in input ? input.templateId : undefined
  if (
    templateId !== undefined &&
    !(await usableTemplate(tx, board.projectId, templateId))
  ) {
    throw new Refused('invalid_template')
  }
  const sectionId = 'sectionId' in input ? input.sectionId : null
  const parentId = 'parentId' in input ? input.parentId : null
  const section = await sectionOf(tx, boardId, sectionId)
  if (parentId !== null) {
    const [parent] = await tx
      .select({
        archivedAt: tasks.archivedAt,
        deletedAt: tasks.deletedAt
      })
      .from(tasks)
      .where(and(eq(tasks.id, parentId), eq(tasks.boardId, boardId)))
    if (!parent) throw new Refused('invalid_parent')
    if (parent.archivedAt || parent.deletedAt) {
      throw new Refused('archived')
    }
    if ((await depthOf(tx, parentId)) >= MAX_DEPTH) {
      throw new Refused('too_deep')
    }
  }
  const [last] = await tx
    .select({ position: tasks.position })
    .from(tasks)
    .where(
      parentId === null
        ? inSection(boardId, sectionId)
        : and(eq(tasks.boardId, boardId), eq(tasks.parentId, parentId))
    )
    .orderBy(desc(tasks.position))
    .limit(1)
  const [task] = await tx
    .insert(tasks)
    .values({
      ...details,
      boardId,
      sectionId,
      parentId,
      templateId,
      organizationId: board.organizationId,
      number: board.number,
      title: input.title,
      position: generateKeyBetween(last?.position ?? null, null),
      createdBy: userId,
      ...completionFor(section?.category ?? null)
    })
    .returning()
  if (!task) throw new Error('task insert returned nothing')
  return {
    id: task.id,
    key: `${board.keyPrefix}-${String(task.number)}`,
    title: task.title,
    sectionId: task.sectionId
  }
}

export function createTaskStore(db: Db) {
  const write = <T>(identity: Identity, work: (tx: Tx) => Promise<T>) =>
    writeOrRefuse(db, identity, work)

  return {
    createTask(
      identity: Identity,
      boardId: string,
      input: { title: string } & (
        | { sectionId: string | null; templateId?: string | undefined }
        | { parentId: string }
      )
    ) {
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const task = await insertTask(tx, identity.userId, boardId, input)
        // Again once its bump waited out a removal in flight, or the creator
        // would follow a task on a board they no longer see.
        await checkRole(tx, identity, boardId, 'editor')
        return task
      })
    },

    moveTask(
      identity: Identity,
      boardId: string,
      taskId: string,
      input: {
        sectionId: string | null
        afterId?: string | undefined
        beforeId?: string | undefined
      }
    ) {
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        await bumpBoard(tx, boardId)
        const section = await sectionOf(tx, boardId, input.sectionId)
        const task = await shownTaskOf(tx, boardId, taskId)
        await moveInto(tx, boardId, task, section, input)
        return null
      })
    },

    editTask(
      identity: Identity,
      boardId: string,
      taskId: string,
      changes: TaskChanges
    ) {
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const { version } = await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        await tx
          .update(tasks)
          .set(withDates(task, changes))
          .where(eq(tasks.id, taskId))
        await moveReminders(tx, taskId)
        return { version }
      })
    },

    // A task in a section completes by moving to its board's first completed
    // section, read in the transaction that locks the board.
    completeTask(
      identity: Identity,
      boardId: string,
      taskId: string,
      state: 'completed' | 'canceled' | null
    ) {
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        if (task.sectionId !== null) {
          if (state !== 'completed') throw new Refused('invalid_section')
          const [done] = await tx
            .select()
            .from(sections)
            .where(
              and(
                eq(sections.boardId, boardId),
                eq(sections.category, 'completed')
              )
            )
            .orderBy(asc(sections.position))
            .limit(1)
          if (!done) throw new Refused('no_done_section')
          await moveInto(tx, boardId, task, done, {})
          return null
        }
        if (state === 'completed' && (await recur(tx, task))) return null
        await tx
          .update(tasks)
          .set(completionFor(state, task))
          .where(eq(tasks.id, taskId))
        return null
      })
    },

    getDescription(identity: Identity, boardId: string, taskId: string) {
      return write(identity, async tx => {
        if (!(await roleOn(tx, identity.userId, boardId))) {
          throw new Refused('not_found')
        }
        const task = await taskOf(tx, boardId, taskId)
        return { markdown: task.description, version: task.descriptionVersion }
      })
    },

    setDescription(
      identity: Identity,
      boardId: string,
      taskId: string,
      edit: { markdown: string; version: number }
    ) {
      const descriptionText = plainText(edit.markdown)
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        if (task.descriptionVersion !== edit.version) {
          throw new Refused('stale_version')
        }
        const version = edit.version + 1
        await tx
          .update(tasks)
          .set({
            description: edit.markdown,
            descriptionText,
            descriptionVersion: version
          })
          .where(eq(tasks.id, taskId))
        return { version }
      })
    },

    setAssignees(
      identity: Identity,
      boardId: string,
      taskId: string,
      userIds: string[]
    ) {
      return write(identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const board = await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        const members = await membersOf(tx, board)
        if (
          !userIds.every(userId =>
            members.some(member => member.userId === userId)
          )
        ) {
          throw new Refused('invalid_assignee')
        }
        await tx
          .delete(taskAssignees)
          .where(
            and(
              eq(taskAssignees.taskId, taskId),
              notInArray(taskAssignees.userId, userIds)
            )
          )
        if (userIds.length > 0) {
          await tx
            .insert(taskAssignees)
            .values(
              [...new Set(userIds)].map(userId => ({
                taskId,
                organizationId: task.organizationId,
                userId
              }))
            )
            .onConflictDoNothing()
        }
        return null
      })
    }
  }
}

async function moveInto(
  tx: Tx,
  boardId: string,
  task: typeof tasks.$inferSelect,
  section: Pick<typeof sections.$inferSelect, 'id' | 'category'> | null,
  at: { afterId?: string | undefined; beforeId?: string | undefined }
) {
  if (task.parentId !== null) throw new Refused('invalid_section')
  if (section?.category === 'completed' && (await recur(tx, task))) return
  const sectionId = section?.id ?? null
  const position = await taskPositionIn(
    tx,
    and(inSection(boardId, sectionId), ne(tasks.id, task.id)),
    at.afterId,
    at.beforeId
  )
  await tx
    .update(tasks)
    .set({
      sectionId,
      position,
      ...completionFor(section?.category ?? null, task)
    })
    .where(eq(tasks.id, task.id))
}
