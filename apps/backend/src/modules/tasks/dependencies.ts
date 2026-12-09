import { and, asc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import {
  accessibleBoards,
  boards,
  bumpBoard,
  bumpBoards,
  checkRole,
  lockBoards,
  roleOn,
  sections,
  shownTaskOf,
  taskLinks,
  tasks
} from '../boards/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'
import { visibleTask } from './tasks.ts'

export type LinkKind = 'blockedBy' | 'blocks'

// Whether `from` blocks `to`, directly or through other tasks.
const blocksInTurn = (from: string, to: string) =>
  sql`exists (
    with recursive downstream(id) as (
      select ${taskLinks.blockedTaskId} from ${taskLinks}
      where ${taskLinks.blockingTaskId} = ${from}
      union
      select ${taskLinks.blockedTaskId} from ${taskLinks}
      join downstream on ${taskLinks.blockingTaskId} = downstream.id
    )
    select 1 from downstream where id = ${to}
  )`

const below = (parentId: string, taskId: string) =>
  sql`exists (
    with recursive below(id) as (
      select ${tasks.id} from ${tasks} where ${tasks.parentId} = ${parentId}
      union
      select ${tasks.id} from ${tasks} join below on ${tasks.parentId} = below.id
    )
    select 1 from below where id = ${taskId}
  )`

async function check(tx: Tx, condition: SQL) {
  const [row] = await tx.execute<{ yes: boolean }>(
    sql`select ${condition} as yes`
  )
  return row?.yes === true
}

// The smallest task id of the tasks linked to each one, in either direction
// and through other tasks: a key for each of their components of the graph.
async function componentKeys(tx: Tx, taskId: string, otherId: string) {
  const rows = await tx.execute<{ key: string }>(sql`
    with recursive component(start, id) as (
      select start, start from unnest(array[${taskId}::uuid, ${otherId}::uuid]) start
      union
      select component.start, case when ${taskLinks.blockingTaskId} = component.id
        then ${taskLinks.blockedTaskId} else ${taskLinks.blockingTaskId} end
      from ${taskLinks}
      join component on component.id in (${taskLinks.blockingTaskId}, ${taskLinks.blockedTaskId})
    )
    select min(id::text) as key from component group by start`)
  return [...new Set(rows.map(row => row.key))].sort()
}

// A cycle closed by two links added together runs through tasks already
// linked to each of their ends, so links that join or split the same
// components of the graph are written one at a time. Taken after the board
// locks, so that a link waiting for a board holds up no other link.
async function lockComponents(tx: Tx, taskId: string, otherId: string) {
  let keys = await componentKeys(tx, taskId, otherId)
  for (;;) {
    await tx.execute(sql`savepoint link_components`)
    for (const key of keys) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`task_links:${key}`}, 0))`
      )
    }
    // A link committed while this waited can have joined another component.
    const now = await componentKeys(tx, taskId, otherId)
    if (now.every(key => keys.includes(key))) {
      await tx.execute(sql`release savepoint link_components`)
      return
    }
    // Taking the new key while keeping the others would break their order,
    // and deadlock with a link that takes them in order.
    await tx.execute(sql`rollback to savepoint link_components`)
    keys = now
  }
}

// The cycle check, and the components it locks, run through links of tasks
// the person cannot see.
async function withEveryLink<T>(tx: Tx, work: () => Promise<T>) {
  await tx.execute(sql`select set_config('app.link_cycle_check', 'on', true)`)
  const result = await work()
  await tx.execute(sql`select set_config('app.link_cycle_check', '', true)`)
  return result
}

// A linked task on a board the person cannot open shows as such, without its
// key or title. An archived or trashed one is left out until it is restored.
export async function linksOf(tx: Tx, userId: string, taskId: string) {
  const accessible = accessibleBoards(tx, userId)
  const otherId = sql<string>`case when ${taskLinks.blockedTaskId} = ${taskId}
    then ${taskLinks.blockingTaskId} else ${taskLinks.blockedTaskId} end`
  const rows = await tx
    .select({
      blocked: sql<boolean>`${taskLinks.blockedTaskId} = ${taskId}`,
      taskId: otherId,
      open: sql<boolean>`${accessible.boardId} is not null`,
      boardId: tasks.boardId,
      boardName: boards.name,
      keyPrefix: boards.keyPrefix,
      number: tasks.number,
      title: tasks.title,
      section: sections.name,
      dueDate: tasks.dueDate,
      completedAt: tasks.completedAt,
      canceledAt: tasks.canceledAt
    })
    .from(taskLinks)
    .leftJoin(tasks, eq(tasks.id, otherId))
    .leftJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(sections, eq(sections.id, tasks.sectionId))
    .leftJoin(accessible, eq(accessible.boardId, tasks.boardId))
    .where(
      and(
        or(
          eq(taskLinks.blockedTaskId, taskId),
          eq(taskLinks.blockingTaskId, taskId)
        ),
        isNull(tasks.archivedAt),
        isNull(tasks.deletedAt)
      )
    )
    .orderBy(asc(taskLinks.createdAt))
  const linked = rows.map(row => ({
    blocked: row.blocked,
    taskId: row.taskId,
    task:
      row.open && row.boardId !== null && row.number !== null
        ? {
            key: `${row.keyPrefix ?? ''}-${String(row.number)}`,
            title: row.title ?? '',
            boardId: row.boardId,
            boardName: row.boardName ?? '',
            section: row.section,
            dueDate: row.dueDate,
            done: row.completedAt !== null || row.canceledAt !== null
          }
        : null
  }))
  return {
    blockedBy: linked
      .filter(link => link.blocked)
      .map(({ taskId: id, task }) => ({ taskId: id, task })),
    blocks: linked
      .filter(link => !link.blocked)
      .map(({ taskId: id, task }) => ({ taskId: id, task }))
  }
}

async function boardOf(tx: Tx, taskId: string) {
  const [task] = await tx
    .select({ boardId: tasks.boardId })
    .from(tasks)
    .where(eq(tasks.id, taskId))
  return task?.boardId
}

// The other task can move to a third board while this waits for the lock on
// its old one, and locking the third one then would break the id order. Rolling
// back to the savepoint releases the locks taken, to take them again in order.
async function lockBothBoards(tx: Tx, boardId: string, otherId: string) {
  let otherBoardId = await boardOf(tx, otherId)
  for (;;) {
    await tx.execute(sql`savepoint link_boards`)
    await lockBoards(tx, inArray(boards.id, [boardId, otherBoardId ?? boardId]))
    const now = await boardOf(tx, otherId)
    if (now === otherBoardId) {
      await tx.execute(sql`release savepoint link_boards`)
      return otherBoardId
    }
    await tx.execute(sql`rollback to savepoint link_boards`)
    otherBoardId = now
  }
}

export function createDependencyStore(db: Db) {
  return {
    listLinks(identity: Identity, boardId: string, taskId: string) {
      return writeOrRefuse(db, identity, async tx => {
        await visibleTask(tx, identity, boardId, taskId)
        return linksOf(tx, identity.userId, taskId)
      })
    },

    // Another organization's tasks are out of reach through row level
    // security. Without an organization, both tasks share a project, so that
    // everyone who sees one sees the other.
    addLink(
      identity: Identity,
      boardId: string,
      taskId: string,
      link: { kind: LinkKind; taskId: string }
    ) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        await lockBothBoards(tx, boardId, link.taskId)
        const board = await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        if (link.taskId === taskId) throw new Refused('invalid_link')
        const [other] = await tx
          .select({
            id: tasks.id,
            boardId: tasks.boardId,
            projectId: boards.projectId,
            archivedAt: tasks.archivedAt,
            deletedAt: tasks.deletedAt
          })
          .from(tasks)
          .innerJoin(boards, eq(boards.id, tasks.boardId))
          .where(eq(tasks.id, link.taskId))
        if (!other || !(await roleOn(tx, identity.userId, other.boardId))) {
          throw new Refused('not_found')
        }
        if (other.archivedAt || other.deletedAt) throw new Refused('archived')
        if (
          (identity.organizationId === null &&
            other.projectId !== board.projectId) ||
          (await check(
            tx,
            sql`${below(taskId, other.id)} or ${below(other.id, taskId)}`
          ))
        ) {
          throw new Refused('invalid_link')
        }
        const [blocking, blocked] =
          link.kind === 'blockedBy' ? [other.id, taskId] : [taskId, other.id]
        const cycle = await withEveryLink(tx, async () => {
          await lockComponents(tx, taskId, other.id)
          return check(tx, blocksInTurn(blocked, blocking))
        })
        if (cycle) throw new Refused('link_cycle')
        await tx
          .insert(taskLinks)
          .values({
            blockingTaskId: blocking,
            blockedTaskId: blocked,
            organizationId: task.organizationId
          })
          .onConflictDoNothing()
        if (other.boardId !== boardId) {
          await bumpBoards(tx, eq(boards.id, other.boardId))
        }
        return null
      })
    },

    removeLink(
      identity: Identity,
      boardId: string,
      taskId: string,
      otherId: string
    ) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const otherBoardId = await lockBothBoards(tx, boardId, otherId)
        await bumpBoard(tx, boardId)
        await shownTaskOf(tx, boardId, taskId)
        await withEveryLink(tx, () => lockComponents(tx, taskId, otherId))
        const removed = await tx
          .delete(taskLinks)
          .where(
            or(
              and(
                eq(taskLinks.blockingTaskId, taskId),
                eq(taskLinks.blockedTaskId, otherId)
              ),
              and(
                eq(taskLinks.blockingTaskId, otherId),
                eq(taskLinks.blockedTaskId, taskId)
              )
            )
          )
          .returning({ id: taskLinks.blockedTaskId })
        if (removed.length === 0) throw new Refused('not_found')
        if (otherBoardId && otherBoardId !== boardId) {
          await bumpBoards(tx, eq(boards.id, otherBoardId))
        }
        return null
      })
    }
  }
}
