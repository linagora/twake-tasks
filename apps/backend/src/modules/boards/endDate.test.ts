import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
})

async function aBoard(owner: TestUser) {
  return (
    await api.as(owner).post('/boards', { name: 'Launch', keyPrefix: 'LAU' })
  ).json<{ id: string; endDate: string | null; version: number }>()
}

const read = async (user: TestUser, boardId: string) =>
  (await api.as(user).get(`/boards/${boardId}`)).json<{
    endDate: string | null
    version: number
  }>()

describe('board end date', () => {
  it('starts without one, which an admin sets and clears', async () => {
    const owner = aUser()
    const board = await aBoard(owner)
    expect(board.endDate).toBeNull()

    const set = await api
      .as(owner)
      .put(`/boards/${board.id}/end-date`, { endDate: '2027-03-31' })
    expect(set.statusCode).toBe(204)
    const after = await read(owner, board.id)
    expect(after.endDate).toBe('2027-03-31')
    expect(after.version).toBeGreaterThan(board.version)

    await api.as(owner).put(`/boards/${board.id}/end-date`, { endDate: null })
    expect((await read(owner, board.id)).endDate).toBeNull()
  })

  it('refuses what is not a day, and boards I cannot see', async () => {
    const owner = aUser()
    const board = await aBoard(owner)
    const stranger = aUser({ organizationId: owner.organizationId })

    expect(
      (
        await api
          .as(owner)
          .put(`/boards/${board.id}/end-date`, { endDate: '31/03/2027' })
      ).statusCode
    ).toBe(400)
    expect(
      (
        await api
          .as(stranger)
          .put(`/boards/${board.id}/end-date`, { endDate: '2027-03-31' })
      ).statusCode
    ).toBe(404)
  })
})
