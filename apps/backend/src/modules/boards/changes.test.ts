import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'

interface Task {
  id: string
  key: string
  title: string
  sectionId: string | null
  position: string
  blockers: unknown[]
  assignees: unknown[]
  labels: unknown[]
  commentCount: number
}

interface Board {
  id: string
  version: number
  sections: { id: string; category: string }[]
  tasks: Task[]
}

type Changes = Board & { removed: string[] }

let api: Awaited<ReturnType<typeof startApp>>
const owner = postgres(inject('ownerDatabaseUrl'), {
  onnotice: () => undefined
})

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await owner.end()
})

const boardOf = async (user: TestUser, boardId: string) =>
  (await api.as(user).get(`/boards/${boardId}`)).json<Board>()

const changesOf = async (user: TestUser, boardId: string, since: number) =>
  (
    await api.as(user).get(`/boards/${boardId}/changes?since=${String(since)}`)
  ).json<Changes>()

async function aBoard(user: TestUser, keyPrefix = 'CHG') {
  return (
    await api.as(user).post('/boards', { name: 'Changes', keyPrefix })
  ).json<Board>()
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

const withoutRemoved = (changes: Changes): Board => {
  const { removed, ...board } = changes
  void removed
  return board
}

// What a reader does with the changes: drop the removed tasks, put the changed
// ones in their place, and keep the board's own fields.
function applied(board: Board, changes: Changes): Board {
  const kept = new Map(board.tasks.map(task => [task.id, task]))
  for (const id of changes.removed) kept.delete(id)
  for (const task of changes.tasks) kept.set(task.id, task)
  return {
    ...withoutRemoved(changes),
    tasks: [...kept.values()].sort((a, b) =>
      a.position === b.position
        ? a.id < b.id
          ? -1
          : 1
        : a.position < b.position
          ? -1
          : 1
    )
  }
}

describe('the changes of a board', () => {
  it('are the tasks changed since a version, which make the board read whole', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    const [todo, doing, done] = board.sections
    if (!todo || !doing || !done) throw new Error('missing default sections')
    const at = (taskId: string) => `/boards/${board.id}/tasks/${taskId}`
    const logo = await aTask(alice, board.id, todo.id, 'Logo')
    const fonts = await aTask(alice, board.id, todo.id, 'Fonts')
    const poster = await aTask(alice, board.id, doing.id, 'Poster')
    const flyer = await aTask(alice, board.id, null, 'Flyer')
    const { id: labelId } = (
      await api.as(alice).post(`/boards/${board.id}/labels`, { name: 'Brand' })
    ).json<{ id: string }>()
    await api.as(alice).post(`${at(poster)}/links`, {
      kind: 'blockedBy',
      taskId: logo
    })
    const before = await boardOf(alice, board.id)

    await api
      .as(alice)
      .post(`${at(fonts)}/move`, { sectionId: doing.id, beforeId: poster })
    await api.as(alice).put(`${at(fonts)}/assignees`, {
      userIds: [alice.userId]
    })
    await api.as(alice).put(`${at(flyer)}/labels`, { labelIds: [labelId] })
    await api.as(alice).post(`${at(flyer)}/comments`, { body: 'Hi' })
    // Done, the logo no longer blocks the poster, which changes with it.
    await api.as(alice).post(`${at(logo)}/move`, { sectionId: done.id })
    await api.as(alice).post(`${at(flyer)}/archive`, {})
    const added = await aTask(alice, board.id, todo.id, 'Banner')

    const changes = await changesOf(alice, board.id, before.version)
    const after = await boardOf(alice, board.id)

    expect(changes.version).toBe(after.version)
    expect(changes.tasks.map(task => task.title).sort()).toEqual([
      'Banner',
      'Fonts',
      'Logo',
      'Poster'
    ])
    expect(changes.removed).toEqual([flyer])
    expect(applied(before, changes)).toEqual(after)
    expect(changes.tasks.find(task => task.id === added)).toEqual(
      after.tasks.find(task => task.id === added)
    )
  })

  it('are none since the board’s version', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    await aTask(alice, board.id, null, 'Logo')
    const read = await boardOf(alice, board.id)

    const changes = await changesOf(alice, board.id, read.version)

    expect(changes.tasks).toEqual([])
    expect(changes.removed).toEqual([])
    expect({ ...withoutRemoved(changes), tasks: read.tasks }).toEqual(read)
  })

  it('drop a task moved to another board, and a task purged from the trash', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'DES')
    const ops = await aBoard(alice, 'OPS')
    const logo = await aTask(alice, design.id, null, 'Logo')
    const fonts = await aTask(alice, design.id, null, 'Fonts')
    await api.as(alice).delete(`/boards/${design.id}/tasks/${fonts}`)
    const before = await boardOf(alice, design.id)

    await api.as(alice).post(`/boards/${design.id}/tasks/${logo}/transfer`, {
      boardId: ops.id,
      sectionId: null
    })
    const purged = await api
      .as(alice)
      .delete(`/boards/${design.id}/trash/${fonts}`)

    expect(purged.statusCode).toBeLessThan(300)
    const changes = await changesOf(alice, design.id, before.version)
    expect(changes.tasks).toEqual([])
    expect(changes.removed.sort()).toEqual([fonts, logo].sort())
    expect(applied(before, changes)).toEqual(await boardOf(alice, design.id))
  })

  it('are the board’s whole when the version asked is older than any change', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    await aTask(alice, board.id, null, 'Logo')
    await aTask(alice, board.id, null, 'Fonts')

    const changes = await changesOf(alice, board.id, 0)

    expect(withoutRemoved(changes)).toEqual(await boardOf(alice, board.id))
  })

  it('carry a task whose blocker on another board changed', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'DES')
    const ops = await aBoard(alice, 'OPS')
    const logo = await aTask(alice, design.id, null, 'Logo')
    const fonts = await aTask(alice, design.id, null, 'Fonts')
    const poster = await aTask(alice, ops.id, null, 'Poster')
    for (const blocker of [logo, fonts]) {
      await api.as(alice).post(`/boards/${ops.id}/tasks/${poster}/links`, {
        kind: 'blockedBy',
        taskId: blocker
      })
    }
    const before = await boardOf(alice, ops.id)

    await api
      .as(alice)
      .patch(`/boards/${design.id}/tasks/${logo}`, { title: 'New logo' })
    await api.as(alice).post(`/boards/${design.id}/tasks/${fonts}/complete`, {
      state: 'completed'
    })

    const changes = await changesOf(alice, ops.id, before.version)
    expect(changes.tasks.map(task => task.id)).toEqual([poster])
    expect(applied(before, changes)).toEqual(await boardOf(alice, ops.id))
  })

  it('carry the tasks of a template renamed', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    const { project } = (await api.as(alice).get(`/boards/${board.id}`)).json<{
      project: { id: string }
    }>()
    const template = {
      title: 'Monthly report',
      description: '',
      priority: null,
      labelIds: [],
      assigneeIds: []
    }
    const { id: templateId } = (
      await api.as(alice).post(`/projects/${project.id}/templates`, template)
    ).json<{ id: string }>()
    const report = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: null,
        title: 'Report',
        templateId
      })
    ).json<{ id: string }>().id
    const before = await boardOf(alice, board.id)

    await api.as(alice).put(`/projects/${project.id}/templates/${templateId}`, {
      ...template,
      title: 'Weekly report'
    })

    const changes = await changesOf(alice, board.id, before.version)
    expect(changes.tasks.map(task => task.id)).toEqual([report])
    expect(applied(before, changes)).toEqual(await boardOf(alice, board.id))
  })

  it('stamp a change with the version its write ends at, bumped before or after it', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    const logo = await aTask(alice, board.id, null, 'Logo')
    const { version } = await boardOf(alice, board.id)
    // Changed before its board is bumped, in one transaction.
    await owner.begin(async sql => {
      await sql`select set_config('app.org_id', ${alice.organizationId ?? ''}, true)`
      await sql`update tasks set title = 'New logo' where id = ${logo}`
      await sql`update boards set version = version + 1 where id = ${board.id}`
    })

    const changes = await changesOf(alice, board.id, version)

    expect(changes.version).toBe(version + 1)
    expect(changes.tasks.map(task => task.title)).toEqual(['New logo'])
    expect((await changesOf(alice, board.id, version + 1)).tasks).toEqual([])
  })

  it('are not read by someone outside the board', async () => {
    const alice = aUser()
    const board = await aBoard(alice)

    const response = await api
      .as(aUser())
      .get(`/boards/${board.id}/changes?since=0`)

    expect(response.statusCode).toBe(404)
  })
})
