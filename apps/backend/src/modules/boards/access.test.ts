import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { inTenant, shareTransaction } from '../../infra/db.ts'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'
import { anIdentity } from '../auth/testing.ts'
import { bumpBoardAs, checkBoardAccess, roleOn } from './access.ts'

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
})

async function aTask() {
  const user = aUser()
  const board = (
    await api.as(user).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<{ id: string; sections: { id: string }[] }>()
  const task = (
    await api.as(user).post(`/boards/${board.id}/tasks`, {
      sectionId: board.sections[0]?.id,
      title: 'Logo'
    })
  ).json<{ id: string }>()
  return { user, boardId: board.id, taskId: task.id }
}

describe('board access', () => {
  it('checks a read and answers it in one transaction', async () => {
    const { user, boardId, taskId } = await aTask()
    const transactions = vi.spyOn(api.db, 'transaction')

    try {
      const read = await api
        .as(user)
        .get(`/boards/${boardId}/tasks/${taskId}/comments`)

      expect(read.statusCode).toBe(200)
      expect(transactions).toHaveBeenCalledOnce()
    } finally {
      transactions.mockRestore()
    }
  })

  it('checks access without building a query', async () => {
    const { user, boardId } = await aTask()
    const identity = anIdentity(user)

    await shareTransaction(api.db, identity, async () => {
      await inTenant(api.db, identity, async tx => {
        const select = vi.spyOn(tx, 'select')

        expect(await roleOn(tx, user.userId, boardId)).toBe('admin')
        await expect(
          checkBoardAccess(api.db)(
            identity,
            { boardId },
            { on: 'board', role: 'admin', refusedOnManaged: true }
          )
        ).resolves.toBeNull()
        expect(select).not.toHaveBeenCalled()
      })
    })
  })

  it('reuses the role the route found for the stores in its transaction', async () => {
    const { user, boardId } = await aTask()
    const identity = anIdentity(user)

    await shareTransaction(api.db, identity, async () => {
      await checkBoardAccess(api.db)(
        identity,
        { boardId },
        { on: 'board', role: 'viewer' }
      )
      await inTenant(api.db, identity, async tx => {
        const select = vi.spyOn(tx, 'select')

        expect(await roleOn(tx, user.userId, boardId)).toBe('admin')
        expect(select).not.toHaveBeenCalled()
      })
    })
  })

  it('finds the role with the statement that opens the transaction', async () => {
    const { user, boardId } = await aTask()
    const identity = anIdentity(user)
    const check = (role: 'viewer' | 'admin') =>
      checkBoardAccess(api.db)(identity, { boardId }, { on: 'board', role })

    const sent = await shareTransaction(
      api.db,
      identity,
      async () => {
        const tx = await inTenant(api.db, identity, shared =>
          Promise.resolve(shared)
        )
        const execute = vi.spyOn(tx, 'execute')
        await expect(check('admin')).resolves.toBeNull()
        return execute.mock.calls.length
      },
      boardId
    )

    expect(sent).toBe(0)
  })

  it('refuses from the opening statement, and still claims an invite for someone without a role', async () => {
    const { user, boardId } = await aTask()
    const stranger = anIdentity(aUser())

    await expect(
      shareTransaction(
        api.db,
        stranger,
        () =>
          checkBoardAccess(api.db)(
            stranger,
            { boardId },
            { on: 'board', role: 'viewer' }
          ),
        boardId
      )
    ).resolves.toBe('not_found')
    await expect(
      checkBoardAccess(api.db)(
        anIdentity(user),
        { boardId },
        { on: 'board', role: 'admin', refusedOnManaged: true }
      )
    ).resolves.toBeNull()
  })
})

describe('bumpBoardAs', () => {
  it('checks the role once it holds the board', async () => {
    const { user, boardId } = await aTask()
    const viewer = aUser({ organizationId: user.organizationId })
    await joinBoard(api.db, user, boardId, viewer, 'viewer')
    const bump = (as: TestUser, needed: 'viewer' | 'editor') =>
      inTenant(api.db, anIdentity(as), tx =>
        bumpBoardAs(tx, anIdentity(as), boardId, needed)
      )

    await expect(bump(user, 'editor')).resolves.toMatchObject({ id: boardId })
    await expect(bump(viewer, 'viewer')).resolves.toMatchObject({ id: boardId })
    await expect(bump(viewer, 'editor')).rejects.toMatchObject({
      refusal: 'forbidden'
    })
    const stranger = aUser({ organizationId: user.organizationId })
    await expect(bump(stranger, 'viewer')).rejects.toMatchObject({
      refusal: 'not_found'
    })
  })
})
