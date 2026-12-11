import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDb } from '../../infra/db.ts'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'

// Twake Chat shows a card for a pasted link `boards/<boardId>?task=<key>`:
// it reads that one task by board and key.
//   GET /api/boards/:boardId/task?key=<key>
//   200 { key, title, status, done, assignees: [{ displayName }], dueDate }
const CHAT_ORIGIN = 'https://chat.example.com'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp({ taskAllowedOrigins: [CHAT_ORIGIN] })
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

interface Board {
  id: string
  sections: { id: string; name: string; category: string }[]
}

async function aBoard(owner: TestUser) {
  const board = (
    await api.as(owner).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<Board>()
  const add = async (title: string, sectionId = board.sections[0]?.id) =>
    (
      await api
        .as(owner)
        .post(`/boards/${board.id}/tasks`, { sectionId, title })
    ).json<{ id: string; key: string }>()
  return { board, add }
}

const read = (user: TestUser, boardId: string, key: string) =>
  api.as(user).get(`/boards/${boardId}/task?key=${key}`)

describe('reading one task by board and key', () => {
  it('gives its key, title, status, open state, assignees and due date', async () => {
    const owner = aUser({ name: 'Alice Martin' })
    const { board, add } = await aBoard(owner)
    const first = board.sections[0]
    const task = await add('Draw the logo')
    await api.as(owner).patch(`/boards/${board.id}/tasks/${task.id}`, {
      dueDate: '2026-12-24'
    })
    await api.as(owner).put(`/boards/${board.id}/tasks/${task.id}/assignees`, {
      userIds: [owner.userId]
    })

    const response = await read(owner, board.id, 'DES-1')

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      key: 'DES-1',
      title: 'Draw the logo',
      status: first?.name,
      done: false,
      assignees: [{ displayName: 'Alice Martin' }],
      dueDate: '2026-12-24'
    })
  })

  it('shows the e-mail of an assignee who has no name', async () => {
    const owner = aUser({ email: 'nameless@example.com' })
    const { board, add } = await aBoard(owner)
    const task = await add('Logo')
    await api.as(owner).put(`/boards/${board.id}/tasks/${task.id}/assignees`, {
      userIds: [owner.userId]
    })

    const { assignees } = (await read(owner, board.id, 'DES-1')).json<{
      assignees: { displayName: string }[]
    }>()

    expect(assignees).toEqual([{ displayName: 'nameless@example.com' }])
  })

  it('has no assignee and no due date for a bare task', async () => {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    await add('Logo')

    expect((await read(owner, board.id, 'DES-1')).json()).toMatchObject({
      assignees: [],
      dueDate: null
    })
  })

  it('says a task done, with the name of its column, once completed', async () => {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    const done = board.sections.find(
      section => section.category === 'completed'
    )
    if (!done) throw new Error('no completed section')
    const task = await add('Logo')
    await api.as(owner).post(`/boards/${board.id}/tasks/${task.id}/move`, {
      sectionId: done.id
    })

    expect((await read(owner, board.id, 'DES-1')).json()).toMatchObject({
      done: true,
      status: done.name
    })
  })

  it('finds the task asked for among the others of the board', async () => {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    await add('First')
    await add('Second')

    expect((await read(owner, board.id, 'DES-2')).json()).toMatchObject({
      key: 'DES-2',
      title: 'Second'
    })
  })

  it('lets a member who only views the board read it', async () => {
    const owner = aUser()
    const viewer = aUser({ organizationId: owner.organizationId })
    const { board, add } = await aBoard(owner)
    await add('Logo')
    await joinBoard(db, owner, board.id, viewer, 'viewer')

    expect((await read(viewer, board.id, 'DES-1')).statusCode).toBe(200)
  })

  it('reads the task with a token good for search only, as Chat sends it', async () => {
    const owner = aUser()
    const viewer = aUser({ organizationId: owner.organizationId })
    const { board, add } = await aBoard(owner)
    await add('Logo')
    await joinBoard(db, owner, board.id, viewer, 'viewer')

    const full = await read(viewer, board.id, 'DES-1')
    const searchOnly = await api.inject({
      method: 'GET',
      url: `/api/boards/${board.id}/task?key=DES-1`,
      headers: {
        authorization: `Bearer ${api.tokenOf(viewer, { searchOnly: true })}`
      }
    })

    expect(searchOnly.statusCode).toBe(200)
    expect(searchOnly.json()).toEqual(full.json())
  })
})

describe('refusals of the task read', () => {
  it('answers 404 to someone who is not a member, as for a board that does not exist', async () => {
    const owner = aUser()
    const stranger = aUser()
    const { board, add } = await aBoard(owner)
    await add('Secret plan')

    const refused = await read(stranger, board.id, 'DES-1')
    const missing = await read(
      stranger,
      '00000000-0000-4000-8000-000000000000',
      'DES-1'
    )

    expect(refused.statusCode).toBe(404)
    expect(refused.body).not.toContain('Secret plan')
    expect(refused.json()).toEqual(missing.json())
  })

  it('answers 404 to a member for a key the board does not have', async () => {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    await add('Logo')

    expect((await read(owner, board.id, 'DES-1')).statusCode).toBe(200)
    expect((await read(owner, board.id, 'DES-99')).statusCode).toBe(404)
  })

  it('does not read a key of another board', async () => {
    const owner = aUser()
    const design = await aBoard(owner)
    const other = (
      await api.as(owner).post('/boards', { name: 'Home', keyPrefix: 'HOM' })
    ).json<Board>()
    await design.add('Logo')

    expect((await read(owner, design.board.id, 'DES-1')).statusCode).toBe(200)
    expect((await read(owner, other.id, 'DES-1')).statusCode).toBe(404)
  })

  it('answers 401 without a token', async () => {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    await add('Logo')

    const response = await api.inject({
      method: 'GET',
      url: `/api/boards/${board.id}/task?key=DES-1`
    })

    expect(response.statusCode).toBe(401)
    expect(response.body).not.toContain('Logo')
  })

  it('refuses a request with no key', async () => {
    const owner = aUser()
    const { board } = await aBoard(owner)

    expect(
      (await api.as(owner).get(`/boards/${board.id}/task`)).statusCode
    ).toBe(400)
  })
})

describe('CORS of the task read', () => {
  async function aTaskUrl() {
    const owner = aUser()
    const { board, add } = await aBoard(owner)
    await add('Logo')
    return {
      url: `/api/boards/${board.id}/task?key=DES-1`,
      headers: { authorization: `Bearer ${api.tokenOf(owner)}` }
    }
  }

  it('lets the Chat origin read the task, and only the listed ones', async () => {
    const { url, headers } = await aTaskUrl()

    const allowed = await api.inject({
      method: 'GET',
      url,
      headers: { ...headers, origin: CHAT_ORIGIN }
    })
    const unknown = await api.inject({
      method: 'GET',
      url,
      headers: { ...headers, origin: 'https://evil.example.com' }
    })

    expect(allowed.statusCode).toBe(200)
    expect(allowed.headers['access-control-allow-origin']).toBe(CHAT_ORIGIN)
    expect(allowed.headers['access-control-allow-credentials']).toBeUndefined()
    expect(allowed.headers.vary).toMatch(/origin/i)
    expect(unknown.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('lets the Chat origin read a refusal', async () => {
    const { url } = await aTaskUrl()

    const response = await api.inject({
      method: 'GET',
      url,
      headers: { origin: CHAT_ORIGIN }
    })

    expect(response.statusCode).toBe(401)
    expect(response.headers['access-control-allow-origin']).toBe(CHAT_ORIGIN)
  })

  it('answers the preflight of the Chat origin, and only that one', async () => {
    const { url } = await aTaskUrl()
    const preflight = (origin: string) =>
      api.inject({
        method: 'OPTIONS',
        url,
        headers: {
          origin,
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'authorization'
        }
      })

    const allowed = await preflight(CHAT_ORIGIN)
    const unknown = await preflight('https://evil.example.com')

    expect(allowed.statusCode).toBe(204)
    expect(allowed.headers).toMatchObject({
      'access-control-allow-origin': CHAT_ORIGIN,
      'access-control-allow-methods': 'GET',
      'access-control-allow-headers': 'Authorization'
    })
    expect(unknown.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('opens no other route to the Chat origin', async () => {
    const owner = aUser()
    const response = await api.inject({
      method: 'GET',
      url: '/api/boards',
      headers: {
        authorization: `Bearer ${api.tokenOf(owner)}`,
        origin: CHAT_ORIGIN
      }
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('opens the task read to no origin when none is listed', async () => {
    const quiet = await startApp()
    try {
      const owner = aUser()
      const board = (
        await quiet
          .as(owner)
          .post('/boards', { name: 'Design', keyPrefix: 'DES' })
      ).json<Board>()
      await quiet.as(owner).post(`/boards/${board.id}/tasks`, {
        sectionId: board.sections[0]?.id,
        title: 'Logo'
      })

      const response = await quiet.inject({
        method: 'GET',
        url: `/api/boards/${board.id}/task?key=DES-1`,
        headers: {
          authorization: `Bearer ${quiet.tokenOf(owner)}`,
          origin: CHAT_ORIGIN
        }
      })

      expect(response.statusCode).toBe(200)
      expect(response.headers['access-control-allow-origin']).toBeUndefined()
    } finally {
      await quiet.close()
    }
  })
})
