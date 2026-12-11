import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  boards,
  bumpBoardAs,
  checkRole,
  completionFor,
  inSection,
  membersOf,
  sectionOf,
  shown,
  shownTaskOf,
  taskAssignees,
  taskFieldOptions,
  taskFieldPeople,
  taskFieldValues,
  taskHistory,
  taskLabels,
  taskPositionIn,
  tasks
} from '../boards/index.ts'
import { writeOrRefuse } from '../kernel/index.ts'

type TaskRow = typeof tasks.$inferSelect

const FIELD_VALUE = {
  taskId: taskFieldValues.taskId,
  fieldId: taskFieldValues.fieldId,
  organizationId: taskFieldValues.organizationId,
  checked: taskFieldValues.checked,
  day: taskFieldValues.day,
  optionId: taskFieldValues.optionId,
  number: taskFieldValues.number,
  text: taskFieldValues.text,
  linkedTaskId: taskFieldValues.linkedTaskId
}

const FIELD_PERSON = {
  taskId: taskFieldPeople.taskId,
  fieldId: taskFieldPeople.fieldId,
  organizationId: taskFieldPeople.organizationId,
  userId: taskFieldPeople.userId,
  email: taskFieldPeople.email,
  name: taskFieldPeople.name,
  position: taskFieldPeople.position
}

const FIELD_OPTION = {
  taskId: taskFieldOptions.taskId,
  fieldId: taskFieldOptions.fieldId,
  organizationId: taskFieldOptions.organizationId,
  optionId: taskFieldOptions.optionId
}

// The copy sits right after the original, under a new number, with its open
// and done sub-tasks open again, unless the copy lands done. Comments,
// history, reminders, followers and links stay behind, and so do canceled
// sub-tasks.
export function createDuplicateStore(db: Db) {
  return {
    duplicateTask(
      identity: Identity,
      boardId: string,
      taskId: string,
      input: { title: string }
    ) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const board = await bumpBoardAs(tx, identity, boardId, 'editor')
        const original = await shownTaskOf(tx, boardId, taskId)
        const levels = await subtreeOf(tx, original)
        const copied = levels.flat()
        const [counted] = await tx
          .update(boards)
          .set({ taskCounter: sql`${boards.taskCounter} + ${copied.length}` })
          .where(eq(boards.id, boardId))
          .returning({ last: boards.taskCounter })
        if (!counted) throw new Error('board update returned nothing')
        const first = counted.last - copied.length + 1
        const numbers = new Map(copied.map((row, at) => [row.id, first + at]))
        const section = await sectionOf(tx, boardId, original.sectionId)
        const position = await taskPositionIn(
          tx,
          original.parentId === null
            ? inSection(boardId, original.sectionId)
            : and(
                eq(tasks.boardId, boardId),
                eq(tasks.parentId, original.parentId)
              ),
          original.id,
          undefined
        )
        // Sub-tasks complete with their parent, as moving it to such a section
        // would do.
        const completion = completionFor(section?.category ?? null)

        // A copy notifies no one, as a copied board does not.
        await tx.execute(sql`select set_config('app.importing', 'on', true)`)
        const newIds = new Map<string, string>()
        for (const level of levels) {
          const inserted = await tx
            .insert(tasks)
            .values(
              level.map(row => {
                const root = row.id === original.id
                return {
                  boardId,
                  sectionId: row.sectionId,
                  parentId: root
                    ? row.parentId
                    : (newIds.get(row.parentId ?? '') ?? null),
                  organizationId: board.organizationId,
                  number: numbers.get(row.id) ?? 0,
                  title: root ? input.title : row.title,
                  description: row.description,
                  descriptionText: row.descriptionText,
                  priority: row.priority,
                  estimate: row.estimate,
                  startDate: row.startDate,
                  dueDate: row.dueDate,
                  dueTime: row.dueTime,
                  dueZone: row.dueZone,
                  deadline: row.deadline,
                  duration: row.duration,
                  durationUnit: row.durationUnit,
                  recurEvery: row.recurEvery,
                  recurUnit: row.recurUnit,
                  recurFromCompletion: row.recurFromCompletion,
                  position: root ? position : row.position,
                  createdBy: identity.userId,
                  ...(root
                    ? completion
                    : { completedAt: completion.completedAt, canceledAt: null })
                }
              })
            )
            .returning({ id: tasks.id, number: tasks.number })
          const byNumber = new Map(inserted.map(task => [task.number, task.id]))
          for (const row of level) {
            const id = byNumber.get(numbers.get(row.id) ?? 0)
            if (id) newIds.set(row.id, id)
          }
        }

        const origins = copied.flatMap(row => {
          const id = newIds.get(row.id)
          return id
            ? [
                sql`(${id}::uuid, ${`${board.keyPrefix}-${String(row.number)}`})`
              ]
            : []
        })
        await tx.execute(sql`
          update ${taskHistory} set "from" = to_jsonb(origin.key)
          from (values ${sql.join(origins, sql`, `)}) as origin(id, key)
          where ${taskHistory.taskId} = origin.id and ${taskHistory.field} = 'created'`)

        const sources = copied.map(row => row.id)
        const labelings = (
          await tx
            .select({ taskId: taskLabels.taskId, labelId: taskLabels.labelId })
            .from(taskLabels)
            .where(inArray(taskLabels.taskId, sources))
        ).flatMap(row => {
          const id = newIds.get(row.taskId)
          return id
            ? [
                {
                  taskId: id,
                  labelId: row.labelId,
                  organizationId: board.organizationId
                }
              ]
            : []
        })
        if (labelings.length > 0) await tx.insert(taskLabels).values(labelings)

        const values = (
          await tx
            .select(FIELD_VALUE)
            .from(taskFieldValues)
            .where(inArray(taskFieldValues.taskId, sources))
        ).flatMap(row => {
          const id = newIds.get(row.taskId)
          // A named subtask duplicated along is named by its copy.
          const linkedTaskId =
            row.linkedTaskId &&
            (newIds.get(row.linkedTaskId) ?? row.linkedTaskId)
          return id ? [{ ...row, taskId: id, linkedTaskId }] : []
        })
        if (values.length > 0) await tx.insert(taskFieldValues).values(values)
        const picked = (
          await tx
            .select(FIELD_OPTION)
            .from(taskFieldOptions)
            .where(inArray(taskFieldOptions.taskId, sources))
        ).flatMap(row => {
          const id = newIds.get(row.taskId)
          return id ? [{ ...row, taskId: id }] : []
        })
        if (picked.length > 0) {
          await tx.insert(taskFieldOptions).values(picked)
        }
        const people = (
          await tx
            .select(FIELD_PERSON)
            .from(taskFieldPeople)
            .where(inArray(taskFieldPeople.taskId, sources))
        ).flatMap(row => {
          const id = newIds.get(row.taskId)
          return id ? [{ ...row, taskId: id }] : []
        })
        if (people.length > 0) {
          await tx.insert(taskFieldPeople).values(people)
        }

        const members = new Set(
          (await membersOf(tx, board)).map(member => member.userId)
        )
        const assignments = (
          await tx
            .select({
              taskId: taskAssignees.taskId,
              userId: taskAssignees.userId
            })
            .from(taskAssignees)
            .where(inArray(taskAssignees.taskId, sources))
        ).flatMap(row => {
          const id = newIds.get(row.taskId)
          return id && members.has(row.userId)
            ? [
                {
                  taskId: id,
                  userId: row.userId,
                  organizationId: board.organizationId
                }
              ]
            : []
        })
        if (assignments.length > 0) {
          await tx.insert(taskAssignees).values(assignments)
        }

        const id = newIds.get(original.id)
        if (!id) throw new Error('task insert returned nothing')
        return {
          id,
          key: `${board.keyPrefix}-${String(first)}`,
          title: input.title,
          sectionId: original.sectionId
        }
      })
    }
  }
}

async function subtreeOf(tx: Tx, task: TaskRow) {
  const levels: TaskRow[][] = []
  let level = [task]
  while (level.length > 0) {
    levels.push(level)
    level = await tx
      .select()
      .from(tasks)
      .where(
        and(
          inArray(
            tasks.parentId,
            level.map(row => row.id)
          ),
          shown,
          isNull(tasks.canceledAt)
        )
      )
      .orderBy(asc(tasks.number))
  }
  return levels
}
