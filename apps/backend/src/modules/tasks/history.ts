import { desc, eq, inArray, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  accessibleBoards,
  looksOn,
  roleOn,
  taskHistory,
  taskOf,
  tasks,
  type LooksOf
} from '../boards/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'

export const HISTORY_LISTED = 500

export function historyOf(
  db: Db,
  identity: Identity,
  boardId: string,
  taskId: string
) {
  return writeOrRefuse(db, identity, async tx => {
    if (!(await roleOn(tx, identity.userId, boardId))) {
      throw new Refused('not_found')
    }
    await taskOf(tx, boardId, taskId)
    return historyEntries(
      tx,
      identity.userId,
      taskId,
      await looksOn(tx, boardId)
    )
  })
}

const LINK_FIELDS = ['blockedBy', 'blocks', 'unblocked']

// The key of a linked task is kept with the change, and shown only to those
// who can open the task's board now, as the links are.
export async function historyEntries(
  tx: Tx,
  userId: string,
  taskId: string,
  looksOf: LooksOf
) {
  const accessible = accessibleBoards(tx, userId)
  const linked = alias(tasks, 'linked')
  const isLink = inArray(taskHistory.field, LINK_FIELDS)
  const rows = await tx
    .select({
      entry: taskHistory,
      hidden: sql<boolean>`${isLink} and ${accessible.boardId} is null`
    })
    .from(taskHistory)
    // A case, not an and: the cast must not run on the value of another field.
    .leftJoin(
      linked,
      sql`${linked.id} = case when ${isLink}
        then (coalesce(${taskHistory.to}, ${taskHistory.from}) #>> '{}')::uuid end`
    )
    .leftJoin(accessible, eq(accessible.boardId, linked.boardId))
    .where(eq(taskHistory.taskId, taskId))
    .orderBy(desc(taskHistory.at), desc(taskHistory.id))
    .limit(HISTORY_LISTED)
  return rows.map(({ entry: row, hidden }) => ({
    actor: {
      userId: row.actorId,
      email: row.actorEmail,
      ...looksOf(row.actorId, row.actorName)
    },
    field: row.field,
    from: row.from,
    to: row.to,
    name: hidden ? null : row.name,
    at: row.at
  }))
}
