import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'
import { shift, todayIn } from './index.ts'

interface Summary {
  id: string
  name: string
  favorite: boolean
  openTasks: number
  doneTasks: number
  totalTasks: number
  lateTasks: number
  myOpenTasks: number
  endDate: string | null
  members: { email: string }[]
  memberCount: number
}

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
})

const listed = async (user: TestUser) =>
  (await api.as(user).get('/boards')).json<{ boards: Summary[] }>().boards

async function aBoard(user: TestUser, name: string, keyPrefix: string) {
  return (await api.as(user).post('/boards', { name, keyPrefix })).json<{
    id: string
  }>()
}

describe('favorite boards', () => {
  it('lists favorites first, after the Inbox, until unstarred', async () => {
    const alice = aUser()
    await aBoard(alice, 'Design', 'DES')
    const ops = await aBoard(alice, 'Ops', 'OPS')

    const starred = await api.as(alice).put(`/boards/${ops.id}/favorite`)
    const withFavorite = await listed(alice)
    const unstarred = await api.as(alice).delete(`/boards/${ops.id}/favorite`)
    const without = await listed(alice)

    expect([starred.statusCode, unstarred.statusCode]).toEqual([204, 204])
    expect(withFavorite.map(board => [board.name, board.favorite])).toEqual([
      ['Inbox', false],
      ['Ops', true],
      ['Design', false]
    ])
    expect(without.map(board => board.name)).toEqual(['Inbox', 'Design', 'Ops'])
  })

  it('names the members of each board', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const design = await aBoard(alice, 'Design', 'DES')
    await api.as(alice).post(`/boards/${design.id}/invites`, {
      email: bob.email,
      role: 'editor'
    })
    await listed(bob)

    const boards = await listed(alice)
    const emails = (name: string) =>
      boards
        .find(board => board.name === name)
        ?.members.map(member => member.email)
        .sort()

    expect(emails('Design')).toEqual([alice.email, bob.email].sort())
    expect(emails('Inbox')).toEqual([alice.email])
  })

  it('lists the first three members of a board and counts them all', async () => {
    const alice = aUser()
    const others = Array.from({ length: 4 }, () =>
      aUser({ organizationId: alice.organizationId })
    )
    const design = await aBoard(alice, 'Design', 'DES')
    for (const other of others) {
      await api.as(alice).post(`/boards/${design.id}/invites`, {
        email: other.email,
        role: 'viewer'
      })
      await listed(other)
    }

    const board = (await listed(alice)).find(({ id }) => id === design.id)

    expect(board?.members.map(member => member.email)).toEqual(
      [alice, ...others]
        .map(user => user.email)
        .sort()
        .slice(0, 3)
    )
    expect(board?.memberCount).toBe(5)
  })

  it('counts the open top-level tasks of each board', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'Design', 'DES')
    const add = async (title: string, parentId?: string) =>
      (
        await api
          .as(alice)
          .post(
            `/boards/${design.id}/tasks`,
            parentId ? { title, parentId } : { title, sectionId: null }
          )
      ).json<{ id: string }>().id
    const logo = await add('Logo')
    await add('Sketch', logo)
    const poster = await add('Poster')
    const flyer = await add('Flyer')
    await add('Banner')
    await api.as(alice).post(`/boards/${design.id}/tasks/${poster}/complete`, {
      state: 'completed'
    })
    await api.as(alice).post(`/boards/${design.id}/tasks/${flyer}/archive`, {})

    const listedDesign = (await listed(alice)).find(
      board => board.id === design.id
    )

    expect(listedDesign?.openTasks).toBe(2)
  })

  it('counts the done and the not canceled top-level tasks of each board', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'Design', 'DES')
    const add = async (title: string, parentId?: string) =>
      (
        await api
          .as(alice)
          .post(
            `/boards/${design.id}/tasks`,
            parentId ? { title, parentId } : { title, sectionId: null }
          )
      ).json<{ id: string }>().id
    const complete = (taskId: string, state: 'completed' | 'canceled') =>
      api
        .as(alice)
        .post(`/boards/${design.id}/tasks/${taskId}/complete`, { state })
    const logo = await add('Logo')
    await complete(await add('Sketch', logo), 'completed')
    await complete(await add('Poster'), 'completed')
    await complete(await add('Flyer'), 'canceled')
    const banner = await add('Banner')
    await complete(banner, 'completed')
    await api.as(alice).post(`/boards/${design.id}/tasks/${banner}/archive`, {})
    await add('Mug')

    const listedDesign = (await listed(alice)).find(
      board => board.id === design.id
    )

    expect(listedDesign).toMatchObject({ doneTasks: 1, totalTasks: 3 })
  })

  it('counts the open top-level tasks due before today in the reader’s zone', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'Design', 'DES')
    const zone = 'Pacific/Kiritimati'
    const today = todayIn(zone)
    const yesterday = shift(today, -1, 'days')
    const add = async (title: string, dueDate: string, parentId?: string) => {
      const { id } = (
        await api
          .as(alice)
          .post(
            `/boards/${design.id}/tasks`,
            parentId ? { title, parentId } : { title, sectionId: null }
          )
      ).json<{ id: string }>()
      await api.as(alice).patch(`/boards/${design.id}/tasks/${id}`, { dueDate })
      return id
    }
    const logo = await add('Logo', yesterday)
    await add('Sketch', yesterday, logo)
    await add('Poster', shift(today, -9, 'days'))
    await add('Flyer', today)
    const banner = await add('Banner', yesterday)
    await api.as(alice).post(`/boards/${design.id}/tasks/${banner}/complete`, {
      state: 'completed'
    })

    const lateIn = async (where: string) =>
      (await api.as(alice).get(`/boards?zone=${encodeURIComponent(where)}`))
        .json<{ boards: Summary[] }>()
        .boards.find(board => board.id === design.id)?.lateTasks

    expect(await lateIn(zone)).toBe(2)
    // A day or two behind Kiritimati, where the Logo is not late yet.
    expect(await lateIn('Pacific/Pago_Pago')).toBe(1)
  })

  it('counts the open top-level tasks assigned to the reader', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const design = await aBoard(alice, 'Design', 'DES')
    await api.as(alice).post(`/boards/${design.id}/invites`, {
      email: bob.email,
      role: 'editor'
    })
    await listed(bob)
    const at = `/boards/${design.id}/tasks`
    const add = async (title: string, userIds: string[], parentId?: string) => {
      const { id } = (
        await api
          .as(alice)
          .post(at, parentId ? { title, parentId } : { title, sectionId: null })
      ).json<{ id: string }>()
      await api.as(alice).put(`${at}/${id}/assignees`, { userIds })
      return id
    }
    const logo = await add('Logo', [alice.userId, bob.userId])
    await add('Sketch', [alice.userId], logo)
    await add('Poster', [bob.userId])
    const banner = await add('Banner', [alice.userId])
    await api.as(alice).post(`${at}/${banner}/complete`, { state: 'completed' })

    const mineOf = async (user: TestUser) =>
      (await listed(user)).find(board => board.id === design.id)?.myOpenTasks

    expect(await mineOf(alice)).toBe(1)
    expect(await mineOf(bob)).toBe(2)
  })

  it('lists the end date of each board', async () => {
    const alice = aUser()
    const design = await aBoard(alice, 'Design', 'DES')
    await api
      .as(alice)
      .put(`/boards/${design.id}/end-date`, { endDate: '2027-03-31' })

    const boards = await listed(alice)

    expect(boards.find(board => board.id === design.id)?.endDate).toBe(
      '2027-03-31'
    )
    expect(boards.find(board => board.name === 'Inbox')?.endDate).toBeNull()
  })

  it('keeps favorites personal', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const design = await aBoard(alice, 'Design', 'DES')

    await api.as(alice).put(`/boards/${design.id}/favorite`)
    await api.as(alice).put(`/boards/${design.id}/favorite`)
    const outsider = await api.as(bob).put(`/boards/${design.id}/favorite`)

    expect(outsider.statusCode).toBe(404)
    expect(
      (await listed(alice)).find(board => board.id === design.id)?.favorite
    ).toBe(true)
  })
})
