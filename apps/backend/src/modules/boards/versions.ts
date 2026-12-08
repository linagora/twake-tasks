import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import type { Tx } from '../../infra/db.ts'
import { Refused } from '../kernel/index.ts'
import { tellBoardChanged } from '../live/index.ts'
import { boards } from './schema.ts'

// Locking in id order makes two writes over the same boards wait for each other
// instead of deadlocking. A write that bumps boards one at a time calls it first.
// `no key update` is the lock the bump's UPDATE takes, so the bumps find it held.
export async function lockBoards(tx: Tx, where: SQL | undefined) {
  await tx
    .select({ id: boards.id })
    .from(boards)
    .where(where)
    .orderBy(asc(boards.id))
    .for('no key update')
}

// Updating the board row serializes writes to the board, so call it before
// reading what the write depends on. The version bump rides in the same
// transaction as the change.
export async function bumpBoard(
  tx: Tx,
  boardId: string,
  extra: { taskCounter?: SQL } = {}
) {
  const [board] = await bump(
    tx,
    and(eq(boards.id, boardId), sql`${boards.archivedAt} is null`),
    extra
  )
  if (!board) throw new Refused('archived')
  return board
}

// For a write that depends on who may open the board but does not bump it:
// waits out a bump in flight, such as a removal, and holds off the next until
// commit, without serializing with other such writes. Call it before the role
// check, and never bump the same board later in the transaction: two share
// holders upgrading would deadlock.
export async function shareBoard(tx: Tx, boardId: string) {
  await tx
    .select({ id: boards.id })
    .from(boards)
    .where(eq(boards.id, boardId))
    .for('share')
}

interface Extra {
  taskCounter?: SQL
  archivedAt?: SQL | null
  deletedAt?: SQL | null
  boardTemplate?: boolean
}

/** Bumps the version of the boards matched, and tells their live viewers. */
export async function bumpBoards(
  tx: Tx,
  where: SQL | undefined,
  extra: Extra = {}
) {
  await lockBoards(tx, where)
  return bump(tx, where, extra)
}

async function bump(tx: Tx, where: SQL | undefined, extra: Extra) {
  const bumped = await tx
    .update(boards)
    .set({ version: sql`${boards.version} + 1`, ...extra })
    .where(where)
    .returning({
      id: boards.id,
      version: boards.version,
      number: boards.taskCounter,
      keyPrefix: boards.keyPrefix,
      organizationId: boards.organizationId,
      projectId: boards.projectId
    })
  for (const board of bumped) tellBoardChanged(tx, board)
  return bumped
}

/** Their open boards reload, members and roles included. */
export async function bumpProjects(tx: Tx, projectIds: string[]) {
  if (projectIds.length === 0) return
  await bumpBoards(tx, inArray(boards.projectId, projectIds))
}
