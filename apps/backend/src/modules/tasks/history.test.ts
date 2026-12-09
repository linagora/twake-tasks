import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDb, inTenant } from '../../infra/db.ts'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'
import { taskHistory } from '../boards/index.ts'
import { HISTORY_LISTED } from './history.ts'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

interface Entry {
  actor: { userId: string; email: string }
  field: string
  from: unknown
  to: unknown
  name: string | null
  at: string
}

async function aBoardOf(owner: TestUser) {
  return (
    await api.as(owner).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<{ id: string; sections: { id: string; name: string }[] }>()
}

async function historyOf(user: TestUser, boardId: string, taskId: string) {
  const response = await api
    .as(user)
    .get(`/boards/${boardId}/tasks/${taskId}/history`)
  return response.json<{ entries: Entry[] }>().entries
}

describe('task history', () => {
  it('lists each change with who made it, newest first', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const [todo, doing] = board.sections
    const task = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: todo?.id,
        title: 'Logo'
      })
    ).json<{ id: string }>()
    await api.as(alice).patch(`/boards/${board.id}/tasks/${task.id}`, {
      title: 'New logo',
      priority: 2
    })
    await api.as(alice).post(`/boards/${board.id}/tasks/${task.id}/move`, {
      sectionId: doing?.id
    })

    const entries = await historyOf(alice, board.id, task.id)

    expect(entries.map(({ field, from, to }) => ({ field, from, to }))).toEqual(
      [
        { field: 'section', from: todo?.id, to: doing?.id },
        { field: 'priority', from: null, to: 2 },
        { field: 'title', from: 'Logo', to: 'New logo' },
        { field: 'created', from: null, to: 'Logo' }
      ]
    )
    expect(entries[0]?.actor).toEqual({
      userId: alice.userId,
      email: alice.email,
      name: null,
      avatar: null
    })
  })

  it('records only the assignees that changed', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const task = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: board.sections[0]?.id,
        title: 'Logo'
      })
    ).json<{ id: string }>()
    const path = `/boards/${board.id}/tasks/${task.id}/assignees`
    await api.as(alice).put(path, { userIds: [alice.userId] })
    await api.as(alice).put(path, { userIds: [alice.userId] })
    await api.as(alice).put(path, { userIds: [] })

    const entries = await historyOf(alice, board.id, task.id)

    expect(
      entries
        .filter(entry => entry.field === 'assignees')
        .map(({ from, to }) => ({ from, to }))
    ).toEqual([
      { from: alice.userId, to: null },
      { from: null, to: alice.userId }
    ])
  })

  it('records sub-tasks completed along with their parent', async () => {
    const alice = aUser()
    const board = (
      await api.as(alice).post('/boards', { name: 'Inbox', keyPrefix: 'IN' })
    ).json<{ id: string }>()
    const parent = (
      await api
        .as(alice)
        .post(`/boards/${board.id}/tasks`, { sectionId: null, title: 'Trip' })
    ).json<{ id: string }>()
    const child = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        parentId: parent.id,
        title: 'Bags'
      })
    ).json<{ id: string }>()
    await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${parent.id}/complete`, {
        state: 'completed'
      })

    const [latest] = await historyOf(alice, board.id, child.id)

    expect(latest).toMatchObject({
      field: 'completion',
      from: null,
      to: 'completed',
      actor: { userId: alice.userId }
    })
  })

  it('records a task archived, deleted and restored', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const task = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: board.sections[0]?.id,
        title: 'Logo'
      })
    ).json<{ id: string }>()
    const path = `/boards/${board.id}/tasks/${task.id}`
    await api.as(alice).post(`${path}/archive`, {})
    await api.as(alice).post(`${path}/restore`, {})
    await api.as(alice).delete(path)
    await api.as(alice).post(`${path}/restore`, {})

    const entries = await historyOf(alice, board.id, task.id)

    expect(entries.map(({ field, from, to }) => ({ field, from, to }))).toEqual(
      [
        { field: 'deleted', from: true, to: null },
        { field: 'deleted', from: null, to: true },
        { field: 'archived', from: true, to: null },
        { field: 'archived', from: null, to: true },
        { field: 'created', from: null, to: 'Logo' }
      ]
    )
  })

  it('records a task set to repeat and no longer repeating', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const task = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: board.sections[0]?.id,
        title: 'Water plants'
      })
    ).json<{ id: string }>()
    const path = `/boards/${board.id}/tasks/${task.id}`
    await api.as(alice).patch(path, { dueDate: '2026-10-13' })
    await api.as(alice).patch(path, {
      recurrence: { every: 1, unit: 'weeks', fromCompletion: false }
    })
    await api.as(alice).patch(path, { recurrence: null })

    const entries = (await historyOf(alice, board.id, task.id)).filter(
      ({ field }) => field === 'recurrence'
    )

    expect(entries.map(({ from, to }) => ({ from, to }))).toEqual([
      {
        from: { every: 1, unit: 'weeks', fromCompletion: false },
        to: null
      },
      {
        from: null,
        to: { every: 1, unit: 'weeks', fromCompletion: false }
      }
    ])
  })

  it('keeps the name of a section deleted since, and of each label', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const [todo, doing] = board.sections
    const path = `/boards/${board.id}`
    const task = (
      await api
        .as(alice)
        .post(`${path}/tasks`, { sectionId: todo?.id, title: 'Logo' })
    ).json<{ id: string }>()
    const label = (
      await api.as(alice).post(`${path}/labels`, { name: 'Urgent' })
    ).json<{ id: string }>()
    await api
      .as(alice)
      .put(`${path}/tasks/${task.id}/labels`, { labelIds: [label.id] })
    await api
      .as(alice)
      .post(`${path}/tasks/${task.id}/move`, { sectionId: doing?.id })
    await api
      .as(alice)
      .delete(`${path}/sections/${doing?.id ?? ''}`, { tasksTo: todo?.id })

    const entries = await historyOf(alice, board.id, task.id)

    expect(entries.map(({ field, to, name }) => ({ field, to, name }))).toEqual(
      [
        { field: 'section', to: todo?.id, name: todo?.name },
        { field: 'section', to: doing?.id, name: doing?.name },
        { field: 'labels', to: label.id, name: 'Urgent' },
        { field: 'created', to: 'Logo', name: null }
      ]
    )
  })

  it('shows the history to viewers and hides it from outsiders', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoardOf(alice)
    const task = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        sectionId: board.sections[0]?.id,
        title: 'Logo'
      })
    ).json<{ id: string }>()
    await joinBoard(db, alice, board.id, bob, 'viewer')
    const path = `/boards/${board.id}/tasks/${task.id}/history`

    expect((await api.as(bob).get(path)).statusCode).toBe(200)
    expect((await api.as(aUser()).get(path)).statusCode).toBe(404)
  })

  it('names a linked task only to those who can open its board', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const events = await aBoardOf(alice)
    const security = (
      await api
        .as(alice)
        .post('/boards', { name: 'Security', keyPrefix: 'SEC' })
    ).json<{ id: string; sections: { id: string }[] }>()
    await joinBoard(db, alice, events.id, bob, 'viewer')
    const review = (
      await api.as(alice).post(`/boards/${security.id}/tasks`, {
        sectionId: security.sections[0]?.id,
        title: 'Security review'
      })
    ).json<{ id: string }>()
    const deploy = (
      await api.as(alice).post(`/boards/${events.id}/tasks`, {
        sectionId: events.sections[0]?.id,
        title: 'Deploy'
      })
    ).json<{ id: string }>()
    await api.as(alice).post(`/boards/${events.id}/tasks/${deploy.id}/links`, {
      kind: 'blockedBy',
      taskId: review.id
    })

    const linked = (entries: Entry[]) =>
      entries.filter(entry => entry.field === 'blockedBy')
    expect(linked(await historyOf(alice, events.id, deploy.id))).toMatchObject([
      { to: review.id, name: 'SEC-1' }
    ])
    expect(linked(await historyOf(bob, events.id, deploy.id))).toMatchObject([
      { to: review.id, name: null }
    ])
    const details = (
      await api.as(bob).get(`/boards/${events.id}/tasks/${deploy.id}/details`)
    ).json<{ history: Entry[] }>()
    expect(linked(details.history)).toMatchObject([{ name: null }])
  })

  it('lists only the newest entries past the cap', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const task = (
      await api
        .as(alice)
        .post(`/boards/${board.id}/tasks`, { sectionId: null, title: 'Logo' })
    ).json<{ id: string }>()
    const start = Date.now() + 1000
    await inTenant(db, alice, tx =>
      tx.insert(taskHistory).values(
        Array.from({ length: HISTORY_LISTED }, (_, index) => ({
          taskId: task.id,
          organizationId: alice.organizationId,
          actorId: alice.userId,
          actorEmail: alice.email,
          field: 'title',
          to: `n${String(index)}`,
          at: new Date(start + index * 1000)
        }))
      )
    )

    const entries = await historyOf(alice, board.id, task.id)

    expect(entries).toHaveLength(HISTORY_LISTED)
    expect(entries[0]?.to).toBe(`n${String(HISTORY_LISTED - 1)}`)
    expect(entries.map(entry => entry.field)).not.toContain('created')
  })
})
