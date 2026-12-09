import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadConfig, rateLimits, type RateLimits } from './config.ts'
import { aUser, startApp, type TestUser } from './testing/app.ts'
import { openStream } from './testing/stream.ts'
import { BUDGETED_ROUTES } from './budgets.ts'

let api: Awaited<ReturnType<typeof startApp>>
let baseUrl: string

function limitsWith(env: Record<string, string>): RateLimits {
  return rateLimits(
    loadConfig({
      RABBITMQ_URL: 'amqp://rabbitmq:5672',
      DATABASE_URL: 'postgres://tasks@postgres/tasks',
      APP_URL: 'https://tasks.example.com',
      OIDC_ISSUER: 'https://auth.example.com',
      OIDC_CLIENT_SECRET: 'secret',
      ...env
    })
  )
}

beforeAll(async () => {
  api = await startApp({
    limits: limitsWith({
      RATE_LIMIT_COMMENTS_MAX: '2',
      RATE_LIMIT_TASK_CREATES_MAX: '3',
      RATE_LIMIT_SEARCH_MAX: '3',
      RATE_LIMIT_OTHER_APP_SEARCH_MAX: '1',
      RATE_LIMIT_OPEN_STREAMS: '2',
      RATE_LIMIT_MENTIONS_PER_COMMENT: '2',
      RATE_LIMIT_PENDING_REMINDERS: '2',
      RATE_LIMIT_PENDING_INVITES: '2',
      RATE_LIMIT_SAVED_FILTERS: '2'
    })
  })
  baseUrl = await api.listen()
})

afterAll(async () => {
  await api.close()
})

async function aTaskOf(owner: TestUser) {
  const board = (
    await api.as(owner).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<{ id: string; sections: { id: string }[] }>()
  const task = (
    await api.as(owner).post(`/boards/${board.id}/tasks`, {
      sectionId: board.sections[0]?.id,
      title: 'Logo'
    })
  ).json<{ id: string }>()
  return { boardId: board.id, taskId: task.id }
}

describe('per user budgets', () => {
  it.each(BUDGETED_ROUTES)('name a route that exists: %s', route => {
    const [method, path] = route.split(' ') as [string, string]

    expect(api.hasRoute({ method: method, url: `/api${path}` })).toBe(true)
  })

  it('refuse a comment past the budget, and leave other writes alone', async () => {
    const alice = aUser()
    const bob = aUser()
    const { boardId, taskId } = await aTaskOf(alice)
    const path = `/boards/${boardId}/tasks/${taskId}/comments`
    await api.as(alice).post(path, { body: 'one' })
    await api.as(alice).post(path, { body: 'two' })

    const third = await api.as(alice).post(path, { body: 'three' })
    const task = await api
      .as(alice)
      .post(`/boards/${boardId}/tasks`, { sectionId: null, title: 'Next' })
    const bobs = await aTaskOf(bob)
    const elsewhere = await api
      .as(bob)
      .post(`/boards/${bobs.boardId}/tasks/${bobs.taskId}/comments`, {
        body: 'mine'
      })

    expect(third.statusCode).toBe(429)
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0)
    expect(task.statusCode).toBe(201)
    expect(elsewhere.statusCode).toBe(201)
  })

  it('count a duplicated task as a created one', async () => {
    const alice = aUser()
    const { boardId, taskId } = await aTaskOf(alice)
    const duplicate = () =>
      api
        .as(alice)
        .post(`/boards/${boardId}/tasks/${taskId}/duplicate`, { title: 'Copy' })
    await duplicate()
    await duplicate()

    const third = await duplicate()
    const created = await api
      .as(alice)
      .post(`/boards/${boardId}/tasks`, { sectionId: null, title: 'Next' })

    expect(third.statusCode).toBe(429)
    expect(created.statusCode).toBe(429)
  })

  it('give a search token of another app the lower budget', async () => {
    const alice = aUser()
    const headers = {
      authorization: `Bearer ${api.tokenOf(alice, { searchOnly: true })}`
    }
    const search = () =>
      api.inject({ method: 'GET', url: '/api/search?q=logo', headers })

    expect((await search()).statusCode).toBe(200)
    expect((await search()).statusCode).toBe(429)
    expect((await api.as(alice).get('/search?q=logo')).statusCode).toBe(200)
  })
})

describe('caps', () => {
  it('refuse a comment that mentions more people than the cap, counting each person once', async () => {
    const alice = aUser()
    const { boardId, taskId } = await aTaskOf(alice)
    const path = `/boards/${boardId}/tasks/${taskId}/comments`

    const three = await api.as(alice).post(path, {
      body: '@ann@example.com @bea@example.com @cid@example.com hello'
    })
    const twoTwice = await api.as(alice).post(path, {
      body: '@ann@example.com @bea@example.com and @ANN@example.com again'
    })

    expect(three.statusCode).toBe(400)
    expect(three.json()).toEqual({ error: 'too_many_mentions' })
    expect(twoTwice.statusCode).toBe(201)
  })

  it('refuse a reminder past the cap of waiting ones, and free a place when one goes', async () => {
    const alice = aUser()
    const { boardId, taskId } = await aTaskOf(alice)
    const path = `/boards/${boardId}/tasks/${taskId}/reminders`
    const at = new Date(Date.now() + 86_400_000).toISOString()
    const first = (await api.as(alice).post(path, { at })).json<{
      id: string
    }>()
    await api.as(alice).post(path, { at })

    const third = await api.as(alice).post(path, { at })
    await api.as(alice).delete(`${path}/${first.id}`)
    const again = await api.as(alice).post(path, { at })

    expect(third.statusCode).toBe(409)
    expect(third.json()).toEqual({ error: 'too_many_reminders' })
    expect(again.statusCode).toBe(201)
  })

  it('refuse an invite past the cap of pending ones in a project, and free a place when one goes', async () => {
    const alice = aUser()
    const { boardId } = await aTaskOf(alice)
    const invite = (email: string, role = 'editor') =>
      api.as(alice).post(`/boards/${boardId}/invites`, { email, role })
    await invite('ann@example.com')
    await invite('bea@example.com')

    const third = await invite('cid@example.com')
    const newRole = await invite('ann@example.com', 'viewer')
    const { invites } = (
      await api.as(alice).get(`/boards/${boardId}/sharing`)
    ).json<{ invites: { id: string }[] }>()
    await api
      .as(alice)
      .delete(`/boards/${boardId}/invites/${invites[0]?.id ?? ''}`)
    const again = await invite('cid@example.com')

    expect(third.statusCode).toBe(409)
    expect(third.json()).toEqual({ error: 'too_many_invites' })
    expect(newRole.statusCode).toBe(202)
    expect(again.statusCode).toBe(202)
  })

  it('refuse a saved filter past the cap of a user, and free a place when one goes', async () => {
    const alice = aUser()
    const bob = aUser()
    const save = (user: TestUser) =>
      api
        .as(user)
        .post('/filters', { name: 'Urgent', criteria: { priority: [1] } })
    const first = (await save(alice)).json<{ id: string }>()
    await save(alice)

    const third = await save(alice)
    const bobs = await save(bob)
    await api.as(alice).delete(`/filters/${first.id}`)
    const again = await save(alice)

    expect(third.statusCode).toBe(409)
    expect(third.json()).toEqual({ error: 'too_many_filters' })
    expect(bobs.statusCode).toBe(201)
    expect(again.statusCode).toBe(201)
  })
})

describe('live streams', () => {
  it('stay under the cap per user, and free their place on close', async () => {
    const alice = aUser()
    const bob = aUser()
    const { boardId } = await aTaskOf(alice)
    const bobs = await aTaskOf(bob)
    const open = (user: TestUser, board: string) =>
      openStream(`${baseUrl}/api/boards/${board}/events`, api.tokenOf(user))
    const first = open(alice, boardId)
    const second = open(alice, boardId)
    await first.messages.next()
    await second.messages.next()

    const third = await open(alice, boardId).response
    const bobsStream = open(bob, bobs.boardId)
    await bobsStream.messages.next()
    first.close()
    let fourth: ReturnType<typeof open> | undefined
    await vi.waitFor(async () => {
      fourth = open(alice, boardId)
      expect((await fourth.response).status).toBe(200)
    })

    expect(third.status).toBe(429)
    expect(third.headers.get('retry-after')).toBe('30')
    for (const stream of [second, bobsStream, fourth]) stream?.close()
  })
})
