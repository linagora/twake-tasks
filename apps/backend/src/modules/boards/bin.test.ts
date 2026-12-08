import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
})

const aKeyPrefix = () =>
  `B${randomUUID().replaceAll('-', '').slice(0, 9).toUpperCase()}`

async function aBoardWithATask(owner: TestUser) {
  const as = api.as(owner)
  const board = (
    await as.post('/boards', { name: 'Launch', keyPrefix: aKeyPrefix() })
  ).json<{ id: string }>()
  const task = (
    await as.post(`/boards/${board.id}/tasks`, {
      sectionId: null,
      title: 'Brief'
    })
  ).json<{ id: string }>()
  await as.put(`/boards/${board.id}/tasks/${task.id}/assignees`, {
    userIds: [owner.userId]
  })
  return board.id
}

const listed = async (user: TestUser) =>
  (await api.as(user).get('/boards'))
    .json<{ boards: { id: string; archived: boolean }[] }>()
    .boards.map(board => board.id)

const binned = async (user: TestUser) =>
  (await api.as(user).get('/bin/boards'))
    .json<{ boards: { id: string; name: string; deletedAt: string }[] }>()
    .boards.map(board => board.id)

const myTasks = async (user: TestUser) =>
  (await api.as(user).get('/my-tasks'))
    .json<{ tasks: { boardId: string }[] }>()
    .tasks.map(task => task.boardId)

describe('a board in the Bin', () => {
  it('is hidden from its members, and listed in the Bin for its admins only', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const boardId = await aBoardWithATask(alice)
    await joinBoard(api.db, alice, boardId, bob, 'editor')

    const deleted = await api.as(alice).delete(`/boards/${boardId}`)

    expect(deleted.statusCode).toBe(204)
    expect(await listed(alice)).not.toContain(boardId)
    expect(await listed(bob)).not.toContain(boardId)
    expect(await myTasks(alice)).not.toContain(boardId)
    expect((await api.as(alice).get(`/boards/${boardId}`)).statusCode).toBe(404)
    expect(await binned(alice)).toEqual([boardId])
    expect(await binned(bob)).toEqual([])
  })

  it('comes back as it was, archived and with its tasks', async () => {
    const alice = aUser()
    const boardId = await aBoardWithATask(alice)
    await api.as(alice).post(`/boards/${boardId}/archive`, {})
    await api.as(alice).delete(`/boards/${boardId}`)

    const restored = await api
      .as(alice)
      .post(`/bin/boards/${boardId}/restore`, {})

    expect(restored.statusCode).toBe(204)
    expect(await binned(alice)).toEqual([])
    const boards = (await api.as(alice).get('/boards')).json<{
      boards: { id: string; archived: boolean; totalTasks: number }[]
    }>().boards
    expect(boards.find(board => board.id === boardId)).toMatchObject({
      archived: true,
      totalTasks: 1
    })
  })

  it('stays until an admin deletes it for good', async () => {
    const alice = aUser()
    const boardId = await aBoardWithATask(alice)
    await api.as(alice).delete(`/boards/${boardId}`)

    const purged = await api.as(alice).delete(`/bin/boards/${boardId}`)

    expect(purged.statusCode).toBe(204)
    expect(await binned(alice)).toEqual([])
    expect(
      (await api.as(alice).post(`/bin/boards/${boardId}/restore`, {}))
        .statusCode
    ).toBe(404)
  })

  it('is out of reach of the Bin routes until it is deleted', async () => {
    const alice = aUser()
    const boardId = await aBoardWithATask(alice)

    expect(
      (await api.as(alice).delete(`/bin/boards/${boardId}`)).statusCode
    ).toBe(404)
    expect(await listed(alice)).toContain(boardId)
  })

  it('refuses the Inbox', async () => {
    const alice = aUser()
    const inbox = (await api.as(alice).get('/boards'))
      .json<{ boards: { id: string; inbox: boolean }[] }>()
      .boards.find(board => board.inbox)

    expect(
      (await api.as(alice).delete(`/boards/${inbox?.id ?? ''}`)).statusCode
    ).toBe(403)
  })
})
