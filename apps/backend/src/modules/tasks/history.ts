import { desc, eq, exists, inArray, sql } from 'drizzle-orm'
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

// The name of a history entry as that person may read it. The key of a linked
// task is kept with the change, and shown only to those who can open the
// task's board now, as the links are.
export function shownName(tx: Tx, userId: string) {
  const accessible = accessibleBoards(tx, userId)
  const linked = alias(tasks, 'linked')
  const openLinked = tx
    .select({ one: sql`1` })
    .from(linked)
    .innerJoin(accessible, eq(accessible.boardId, linked.boardId))
    .where(
      sql`${linked.id} = (coalesce(${taskHistory.to}, ${taskHistory.from}) #>> '{}')::uuid`
    )
  // Nested cases, not an and: the cast must not run on the value of another field.
  return sql<string | null>`case when ${inArray(taskHistory.field, LINK_FIELDS)}
    then case when ${exists(openLinked)} then ${taskHistory.name} end
    else ${taskHistory.name} end`
}

export async function historyEntries(
  tx: Tx,
  userId: string,
  taskId: string,
  looksOf: LooksOf
) {
  const rows = await tx
    .select({ entry: taskHistory, name: shownName(tx, userId) })
    .from(taskHistory)
    .where(eq(taskHistory.taskId, taskId))
    .orderBy(desc(taskHistory.at), desc(taskHistory.id))
    .limit(HISTORY_LISTED)
  return rows.map(({ entry: row, name }) => ({
    actor: {
      userId: row.actorId,
      email: row.actorEmail,
      ...looksOf(row.actorId, row.actorName)
    },
    field: row.field,
    from: row.from,
    to: row.to,
    name,
    at: row.at
  }))
}
