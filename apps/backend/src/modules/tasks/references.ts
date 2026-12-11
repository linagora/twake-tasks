import { and, eq } from 'drizzle-orm'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  accessibleBoards,
  boards,
  customFields,
  sections,
  taskFieldValues,
  tasks
} from '../boards/index.ts'
import { writeOrRefuse } from '../kernel/index.ts'
import { alias } from 'drizzle-orm/pg-core'
import { visibleTask } from './tasks.ts'

/**
 * The task each task field of a task names, by field id, as the links show
 * one: without its key or title on a board the person cannot open, or once
 * archived or in the bin. Read when the task panel opens, never with the
 * board, so a board pays nothing for them.
 */
export async function referencesOf(tx: Tx, userId: string, taskId: string) {
  const accessible = accessibleBoards(tx, userId)
  const holder = alias(tasks, 'holder')
  const rows = await tx
    .select({
      fieldId: taskFieldValues.fieldId,
      taskId: tasks.id,
      open: accessible.boardId,
      boardId: tasks.boardId,
      boardName: boards.name,
      keyPrefix: boards.keyPrefix,
      number: tasks.number,
      title: tasks.title,
      section: sections.name,
      dueDate: tasks.dueDate,
      completedAt: tasks.completedAt,
      canceledAt: tasks.canceledAt,
      archivedAt: tasks.archivedAt,
      deletedAt: tasks.deletedAt
    })
    .from(taskFieldValues)
    .innerJoin(holder, eq(holder.id, taskFieldValues.taskId))
    // A value left from a field of another board, before a move, is not shown.
    .innerJoin(
      customFields,
      and(
        eq(customFields.id, taskFieldValues.fieldId),
        eq(customFields.boardId, holder.boardId)
      )
    )
    .innerJoin(tasks, eq(tasks.id, taskFieldValues.linkedTaskId))
    .leftJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(sections, eq(sections.id, tasks.sectionId))
    .leftJoin(accessible, eq(accessible.boardId, tasks.boardId))
    .where(eq(taskFieldValues.taskId, taskId))
  return Object.fromEntries(
    rows.map(row => [
      row.fieldId,
      {
        taskId: row.taskId,
        task:
          row.open !== null && row.archivedAt === null && row.deletedAt === null
            ? {
                key: `${row.keyPrefix ?? ''}-${String(row.number)}`,
                title: row.title,
                boardId: row.boardId,
                boardName: row.boardName ?? '',
                section: row.section,
                dueDate: row.dueDate,
                done: row.completedAt !== null || row.canceledAt !== null
              }
            : null
      }
    ])
  )
}

export function createReferenceStore(db: Db) {
  return {
    listReferences(identity: Identity, boardId: string, taskId: string) {
      return writeOrRefuse(db, identity, async tx => {
        await visibleTask(tx, identity, boardId, taskId)
        return { references: await referencesOf(tx, identity.userId, taskId) }
      })
    }
  }
}
