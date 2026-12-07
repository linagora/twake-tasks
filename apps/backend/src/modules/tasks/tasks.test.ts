import { sql as dsql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { asTenant, createDb } from '../../infra/db.ts'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'
import { inSection, taskPositionIn } from '../boards/index.ts'

interface Board {
  id: string
  sections: { id: string; name: string; category: string }[]
  tasks: {
    id: string
    key: string
    title: string
    sectionId: string | null
    completedAt: string | null
  }[]
}

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

async function aBoard(user: TestUser) {
  const board = (
    await api.as(user).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<Board>()
  const [todo, doing, done] = board.sections
  if (!todo || !doing || !done) throw new Error('missing default sections')
  return { board, todo, doing, done }
}

async function tasksOf(user: TestUser, boardId: string) {
  return (await api.as(user).get(`/boards/${boardId}`)).json<Board>().tasks
}

async function aTask(
  user: TestUser,
  boardId: string,
  sectionId: string | null,
  title: string
) {
  return (
    await api.as(user).post(`/boards/${boardId}/tasks`, { sectionId, title })
  ).json<{ id: string }>().id
}

async function boardOf(user: TestUser, boardId: string) {
  return (await api.as(user).get(`/boards/${boardId}`)).json<
    Board & { version: number }
  >()
}

async function versionOf(user: TestUser, boardId: string) {
  return (await boardOf(user, boardId)).version
}

function titlesIn(tasks: Board['tasks'], sectionId: string | null) {
  return tasks
    .filter(task => task.sectionId === sectionId)
    .map(task => task.title)
}

describe('tasks', () => {
  it('numbers new tasks on the board and adds them at the end', async () => {
    const alice = aUser()
    const { board, todo } = await aBoard(alice)

    const first = await api
      .as(alice)
      .post(`/boards/${board.id}/tasks`, { sectionId: todo.id, title: 'Logo' })
    await api
      .as(alice)
      .post(`/boards/${board.id}/tasks`, { sectionId: todo.id, title: 'Fonts' })

    expect(first.statusCode).toBe(201)
    expect(first.json()).toMatchObject({ key: 'DES-1', title: 'Logo' })
    expect(
      (await tasksOf(alice, board.id)).map(task => [task.key, task.title])
    ).toEqual([
      ['DES-1', 'Logo'],
      ['DES-2', 'Fonts']
    ])
  })

  it('keeps tasks without a section in their own order', async () => {
    const alice = aUser()
    const { board, todo } = await aBoard(alice)
    await aTask(alice, board.id, null, 'Logo')
    const fonts = await aTask(alice, board.id, null, 'Fonts')
    await aTask(alice, board.id, todo.id, 'Colors')

    await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${fonts}/move`, { sectionId: null })
    await aTask(alice, board.id, null, 'Icons')

    const tasks = await tasksOf(alice, board.id)
    expect(titlesIn(tasks, null)).toEqual(['Logo', 'Fonts', 'Icons'])
    expect(titlesIn(tasks, todo.id)).toEqual(['Colors'])
  })

  it('refuses a section from another board without touching the board', async () => {
    const alice = aUser()
    const { board } = await aBoard(alice)
    const other = (
      await api.as(alice).post('/boards', { name: 'Ops', keyPrefix: 'OPS' })
    ).json<Board>()
    const before = await versionOf(alice, board.id)

    const response = await api.as(alice).post(`/boards/${board.id}/tasks`, {
      sectionId: other.sections[0]?.id,
      title: 'Lost'
    })

    expect(response.statusCode).toBe(400)
    expect(await versionOf(alice, board.id)).toBe(before)
  })

  it('moves a task between two others and into another section', async () => {
    const alice = aUser()
    const { board, todo, done } = await aBoard(alice)
    const logo = await aTask(alice, board.id, todo.id, 'Logo')
    const fonts = await aTask(alice, board.id, todo.id, 'Fonts')
    const colors = await aTask(alice, board.id, todo.id, 'Colors')
    const move = (taskId: string, body: object) =>
      api.as(alice).post(`/boards/${board.id}/tasks/${taskId}/move`, body)

    const between = await move(colors, {
      sectionId: todo.id,
      afterId: logo,
      beforeId: fonts
    })
    await move(logo, { sectionId: done.id })

    expect(between.statusCode).toBe(204)
    const tasks = await tasksOf(alice, board.id)
    expect(titlesIn(tasks, todo.id)).toEqual(['Colors', 'Fonts'])
    expect(titlesIn(tasks, done.id)).toEqual(['Logo'])
    const completed = tasks.find(task => task.title === 'Logo')
    const stored = await db.transaction(async tx => {
      await asTenant(tx, alice)
      const [row] = await tx.execute<{ at: Date }>(
        dsql`select completed_at as at from tasks where id = ${completed?.id ?? ''}`
      )
      return row?.at
    })
    expect(completed?.completedAt).toBe(
      stored && new Date(stored).toISOString()
    )
  })

  it('reopens a task moved out of a done section', async () => {
    const alice = aUser()
    const { board, todo, done } = await aBoard(alice)
    const logo = await aTask(alice, board.id, done.id, 'Logo')

    await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${logo}/move`, { sectionId: todo.id })

    const [task] = await tasksOf(alice, board.id)
    expect(task).toMatchObject({ sectionId: todo.id, completedAt: null })
  })

  it('completes a task in a section by moving it to the board’s first completed section', async () => {
    const alice = aUser()
    const { board, todo, doing, done } = await aBoard(alice)
    const shipped = (
      await api.as(alice).post(`/boards/${board.id}/sections`, {
        name: 'Shipped',
        category: 'completed',
        afterId: todo.id
      })
    ).json<{ id: string }>().id
    const logo = await aTask(alice, board.id, doing.id, 'Logo')
    const at = `/boards/${board.id}/tasks/${logo}`

    const canceled = await api.as(alice).post(`${at}/complete`, {
      state: 'canceled'
    })
    const completed = await api.as(alice).post(`${at}/complete`, {
      state: 'completed'
    })

    expect(canceled.json()).toEqual({ error: 'invalid_section' })
    expect(completed.statusCode).toBe(204)
    const [task] = await tasksOf(alice, board.id)
    expect(task).toMatchObject({ sectionId: shipped })
    expect(task?.completedAt).not.toBeNull()
    expect(done.id).not.toBe(shipped)
  })

  it('refuses to complete a task in a section on a board without a completed section', async () => {
    const alice = aUser()
    const { board, doing } = await aBoard(alice)
    for (const section of (await boardOf(alice, board.id)).sections) {
      if (section.category === 'completed') {
        await api
          .as(alice)
          .patch(`/boards/${board.id}/sections/${section.id}`, {
            category: 'started'
          })
      }
    }
    const logo = await aTask(alice, board.id, doing.id, 'Logo')
    const before = await boardOf(alice, board.id)

    const response = await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${logo}/complete`, {
        state: 'completed'
      })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: 'no_done_section' })
    expect(await boardOf(alice, board.id)).toEqual(before)
  })

  it('refuses neighbours that are not next to each other', async () => {
    const alice = aUser()
    const { board, todo, doing } = await aBoard(alice)
    const logo = await aTask(alice, board.id, todo.id, 'Logo')
    const fonts = await aTask(alice, board.id, doing.id, 'Fonts')
    const colors = await aTask(alice, board.id, todo.id, 'Colors')
    const before = await versionOf(alice, board.id)

    const response = await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${colors}/move`, {
        sectionId: todo.id,
        afterId: fonts,
        beforeId: logo
      })

    expect(response.statusCode).toBe(409)
    expect(await versionOf(alice, board.id)).toBe(before)
  })

  it('reads at most three tasks to place one in a long section', async () => {
    const alice = aUser()
    const { board, done } = await aBoard(alice)
    const ids: string[] = []
    for (let n = 0; n < 40; n += 1) {
      ids.push(await aTask(alice, board.id, done.id, `Old ${String(n)}`))
    }
    let rows = 0
    const client = postgres(inject('databaseUrl'), {
      onnotice: () => undefined,
      transform: {
        row: {
          from: row => {
            rows += 1
            return row as object
          }
        }
      }
    })
    const rowsToPlace = (afterId?: string, beforeId?: string) =>
      drizzle({ client }).transaction(async tx => {
        await asTenant(tx, alice)
        rows = 0
        await taskPositionIn(
          tx,
          inSection(board.id, done.id),
          afterId,
          beforeId
        )
        return rows
      })

    try {
      expect([
        await rowsToPlace(),
        await rowsToPlace(ids[3]),
        await rowsToPlace(undefined, ids[3]),
        await rowsToPlace(ids[3], ids[4])
      ]).toEqual([1, 2, 2, 3])
    } finally {
      await client.end()
    }
  })

  it('edits the title, priority and due date, and clears them', async () => {
    const alice = aUser()
    const { board, todo } = await aBoard(alice)
    const logo = await aTask(alice, board.id, todo.id, 'Logo')
    const edit = (body: object) =>
      api.as(alice).patch(`/boards/${board.id}/tasks/${logo}`, body)
    const before = await versionOf(alice, board.id)

    const edited = await edit({
      title: 'New logo',
      priority: 1,
      dueDate: '2026-11-02'
    })
    const [afterEdit] = await tasksOf(alice, board.id)
    await edit({ priority: null, dueDate: null })
    const [afterClear] = await tasksOf(alice, board.id)
    const invalid = await edit({ priority: 5 })
    const empty = await edit({})

    expect(edited.statusCode).toBe(200)
    expect(edited.json()).toEqual({ version: before + 1 })
    expect(afterEdit).toMatchObject({
      title: 'New logo',
      priority: 1,
      dueDate: '2026-11-02'
    })
    expect(afterClear).toMatchObject({
      title: 'New logo',
      priority: null,
      dueDate: null
    })
    expect(invalid.statusCode).toBe(400)
    expect(empty.statusCode).toBe(400)
  })

  it('refuses a viewer creating, moving, completing or editing a task', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const { board, todo, done } = await aBoard(alice)
    const logo = await aTask(alice, board.id, todo.id, 'Logo')
    const notes = await aTask(alice, board.id, null, 'Notes')
    await joinBoard(db, alice, board.id, bob, 'viewer')
    const before = await boardOf(alice, board.id)
    const task = `/boards/${board.id}/tasks/${logo}`

    const responses = [
      await api.as(bob).post(`/boards/${board.id}/tasks`, {
        sectionId: todo.id,
        title: 'Fonts'
      }),
      await api.as(bob).post(`${task}/move`, { sectionId: done.id }),
      await api.as(bob).post(`/boards/${board.id}/tasks/${notes}/complete`, {
        state: 'completed'
      }),
      await api.as(bob).patch(task, { title: 'New logo' }),
      await api.as(bob).patch(task, { priority: 1, dueDate: '2026-11-02' })
    ]

    expect(responses.map(response => response.statusCode)).toEqual([
      403, 403, 403, 403, 403
    ])
    expect(await boardOf(alice, board.id)).toEqual(before)
  })
})
