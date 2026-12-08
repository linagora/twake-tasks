import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
})

interface Created {
  id: string
  icon: string | null
  version: number
  sections: { name: string; category: string }[]
}

let prefixes = 0
const create = (owner: TestUser, body: Record<string, unknown>) =>
  api.as(owner).post('/boards', {
    name: 'Launch',
    keyPrefix: `ST${String((prefixes += 1))}`,
    ...body
  })

const read = async (user: TestUser, boardId: string) =>
  (await api.as(user).get(`/boards/${boardId}`)).json<Created>()

describe('a new board from a preset', () => {
  it('starts with the sections of its preset, in its language', async () => {
    const owner = aUser()
    const sprint = (
      await create(owner, { preset: 'sprint', language: 'fr' })
    ).json<Created>()
    expect(
      sprint.sections.map(({ name, category }) => [name, category])
    ).toEqual([
      ['Backlog', 'backlog'],
      ['À faire', 'unstarted'],
      ['En cours', 'started'],
      ['En revue', 'started'],
      ['Terminé', 'completed']
    ])

    const launch = (await create(owner, { preset: 'launch' })).json<Created>()
    expect(launch.sections.map(({ name }) => name)).toEqual([
      'Planning',
      'Building',
      'Ready',
      'Launched'
    ])
  })

  it('starts empty from Empty, and with To do, In progress, Done without a preset', async () => {
    const owner = aUser()
    const empty = (await create(owner, { preset: 'empty' })).json<Created>()
    expect(empty.sections).toEqual([])

    const plain = (await create(owner, {})).json<Created>()
    expect(plain.sections.map(({ name }) => name)).toEqual([
      'To do',
      'In progress',
      'Done'
    ])
  })

  it('refuses an unknown preset', async () => {
    expect((await create(aUser(), { preset: 'roadmap' })).statusCode).toBe(400)
  })
})

describe('a board icon', () => {
  it('is chosen at creation, shown in the boards list, and changed by an admin', async () => {
    const owner = aUser()
    const board = (await create(owner, { icon: '🚀' })).json<Created>()
    expect(board.icon).toBe('🚀')
    const listed = (await api.as(owner).get('/boards')).json<{
      boards: { id: string; icon: string | null }[]
    }>()
    expect(listed.boards.find(({ id }) => id === board.id)?.icon).toBe('🚀')

    const set = await api
      .as(owner)
      .put(`/boards/${board.id}/icon`, { icon: '👩‍💻' })
    expect(set.statusCode).toBe(204)
    const after = await read(owner, board.id)
    expect(after.icon).toBe('👩‍💻')
    expect(after.version).toBeGreaterThan(board.version)

    await api.as(owner).put(`/boards/${board.id}/icon`, { icon: null })
    expect((await read(owner, board.id)).icon).toBeNull()
  })

  it('starts without one, and refuses what is not one emoji', async () => {
    const owner = aUser()
    const board = (await create(owner, {})).json<Created>()
    expect(board.icon).toBeNull()
    expect((await create(owner, { icon: 'AB' })).statusCode).toBe(400)
    expect(
      (await api.as(owner).put(`/boards/${board.id}/icon`, { icon: '🚀🚀' }))
        .statusCode
    ).toBe(400)
  })

  it('is changed by no one but an admin of the board', async () => {
    const owner = aUser()
    const board = (await create(owner, {})).json<Created>()
    const stranger = aUser({ organizationId: owner.organizationId })
    const refused = await api
      .as(stranger)
      .put(`/boards/${board.id}/icon`, { icon: '🚀' })
    expect([403, 404]).toContain(refused.statusCode)
    expect((await read(owner, board.id)).icon).toBeNull()
  })
})
