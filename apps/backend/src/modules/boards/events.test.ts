import { asc, sql as raw } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { OutgoingEvent } from '../../events/envelope.ts'
import { strictPublishedEvent } from '../../events/published.ts'
import { outbox } from '../../events/schema.ts'
import { createDb } from '../../infra/db.ts'
import { aUser, joinBoard, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

interface Section {
  id: string
  category: string
}

async function aBoardOf(owner: TestUser) {
  return (
    await api.as(owner).post('/boards', { name: 'Design', keyPrefix: 'DES' })
  ).json<{ id: string; project: { id: string }; sections: Section[] }>()
}

async function aTaskOn(
  owner: TestUser,
  boardId: string,
  sectionId: string | null
) {
  const task = (
    await api
      .as(owner)
      .post(`/boards/${boardId}/tasks`, { sectionId, title: 'Logo' })
  ).json<{ id: string }>()
  return { id: task.id, path: `/boards/${boardId}/tasks/${task.id}` }
}

async function eventsOf(taskId: string) {
  return db
    .select({ event: outbox.event })
    .from(outbox)
    .where(raw`${outbox.event} -> 'data' -> 'object' ->> 'id' = ${taskId}`)
    .orderBy(asc(outbox.id))
    .then(rows =>
      rows.map((row): { event: OutgoingEvent } => ({
        event: strictPublishedEvent.parse(row.event)
      }))
    )
}

const actions = (events: { event: OutgoingEvent }[]) =>
  events.map(({ event }) => event.type.split('.').at(-2))

describe('task events', () => {
  it('publishes each change to a task, in its project', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const [todo, doing] = board.sections
    const done = board.sections.find(({ category }) => category === 'completed')
    const task = await aTaskOn(alice, board.id, todo?.id ?? '')

    await api.as(alice).patch(task.path, { title: 'New logo', priority: 2 })
    await api.as(alice).post(`${task.path}/move`, { sectionId: doing?.id })
    await api.as(alice).post(`${task.path}/move`, { sectionId: done?.id })
    await api.as(alice).post(`${task.path}/move`, { sectionId: doing?.id })
    await api
      .as(alice)
      .put(`${task.path}/assignees`, { userIds: [alice.userId] })
    await api.as(alice).put(`${task.path}/assignees`, { userIds: [] })
    await api.as(alice).delete(task.path)
    await api.as(alice).post(`${task.path}/restore`, {})

    const events = await eventsOf(task.id)
    expect(actions(events)).toEqual([
      'created',
      'updated',
      'updated',
      'moved',
      'moved',
      'completed',
      'moved',
      'reopened',
      'assigned',
      'unassigned',
      'deleted',
      'restored'
    ])
    for (const { event } of events) {
      expect(event.data).toMatchObject({
        object: { container: { kind: 'project', id: board.project.id } }
      })
    }
    expect(events[0]?.event).toMatchObject({
      specversion: '1.0',
      source: 'twake://tasks',
      type: 'com.twake.tasks.task.created.v1',
      twakeorg: alice.organizationId,
      twakeactorid: alice.userId,
      twakeactor: alice.email
    })
    expect(events[0]?.event.data).toEqual({
      object: {
        type: 'task',
        id: task.id,
        key: 'DES-1',
        title: 'Logo',
        board: { id: board.id, name: 'Design' },
        container: { kind: 'project', id: board.project.id }
      }
    })
    expect(events[1]?.event.data).toMatchObject({
      changes: { title: { from: 'Logo', to: 'New logo' } }
    })
    expect(events[3]?.event.data).toMatchObject({
      changes: { section: { from: todo?.id, to: doing?.id } }
    })
    expect(events[8]?.event.data).toMatchObject({
      assignee: { id: alice.userId },
      recipients: [
        { uuid: alice.userId, email: alice.email, reason: 'assigned' }
      ]
    })
    expect(events[9]?.event.data).not.toHaveProperty('recipients')
    expect(new Set(events.map(({ event }) => event.id)).size).toBe(12)
  })

  it('publishes a completed recurring task as completed, then its new due date', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const task = await aTaskOn(alice, board.id, null)
    await api.as(alice).patch(task.path, {
      dueDate: '2099-01-31',
      recurrence: { every: 1, unit: 'months', fromCompletion: false }
    })

    await api.as(alice).post(`${task.path}/complete`, { state: 'completed' })

    const events = await eventsOf(task.id)
    expect(actions(events).slice(-2)).toEqual(['completed', 'updated'])
    expect(events.at(-1)?.event.data).toMatchObject({
      changes: { dueDate: { to: '2099-02-28' } }
    })
  })

  it('publishes the change of every other field, and a move to another board', async () => {
    const alice = aUser()
    const board = await aBoardOf(alice)
    const ops = (
      await api.as(alice).post('/boards', { name: 'Ops', keyPrefix: 'OPS' })
    ).json<{ id: string }>()
    const task = await aTaskOn(alice, board.id, null)
    const label = (
      await api.as(alice).post(`/boards/${board.id}/labels`, { name: 'Bug' })
    ).json<{ id: string }>()

    await api.as(alice).patch(task.path, {
      startDate: '2099-01-24',
      dueDate: '2099-01-31',
      dueTime: '09:30',
      deadline: '2099-02-01',
      duration: { amount: 2, unit: 'days' },
      recurrence: { every: 1, unit: 'weeks', fromCompletion: true }
    })
    await api.as(alice).patch(task.path, { duration: null, recurrence: null })
    await api
      .as(alice)
      .put(`${task.path}/description`, { markdown: 'Brief', version: 0 })
    await api.as(alice).put(`${task.path}/labels`, { labelIds: [label.id] })
    await api.as(alice).put(`${task.path}/labels`, { labelIds: [] })
    await api.as(alice).post(`${task.path}/complete`, { state: 'canceled' })
    await api
      .as(alice)
      .post(`${task.path}/transfer`, { boardId: ops.id, sectionId: null })

    const changes = (await eventsOf(task.id)).map(({ event }) => event.data)
    expect(changes).toEqual(
      expect.arrayContaining(
        [
          { startDate: { from: null, to: '2099-01-24' } },
          { dueDate: { from: null, to: '2099-01-31 09:30' } },
          { deadline: { from: null, to: '2099-02-01' } },
          { duration: { from: null, to: { amount: 2, unit: 'days' } } },
          {
            recurrence: {
              from: { every: 1, unit: 'weeks', fromCompletion: true },
              to: null
            }
          },
          { description: { from: null, to: null } },
          { labels: { from: null, to: label.id } },
          { labels: { from: label.id, to: null } },
          { completion: { from: null, to: 'canceled' } },
          {
            board: { from: board.id, to: ops.id },
            section: { from: null, to: null }
          }
        ].map((change): unknown => expect.objectContaining({ changes: change }))
      )
    )
  })

  it('names the assignee of an assignment as its recipient, by uuid and email', async () => {
    const alice = aUser()
    const bob = aUser()
    const board = await aBoardOf(alice)
    await joinBoard(db, alice, board.id, bob, 'editor')
    const task = await aTaskOn(alice, board.id, null)

    await api.as(alice).put(`${task.path}/assignees`, { userIds: [bob.userId] })

    const assigned = (await eventsOf(task.id)).at(-1)?.event
    expect(assigned).toMatchObject({
      type: 'com.twake.tasks.task.assigned.v1',
      twakeactorid: alice.userId,
      twakeactor: alice.email
    })
    expect(assigned?.data).toMatchObject({
      assignee: { id: bob.userId },
      recipients: [{ uuid: bob.userId, email: bob.email, reason: 'assigned' }]
    })
  })

  it('publishes a comment once per member it mentions, without its text', async () => {
    const alice = aUser()
    const bob = aUser()
    const carol = aUser()
    const board = await aBoardOf(alice)
    await joinBoard(db, alice, board.id, bob, 'editor')
    await joinBoard(db, alice, board.id, carol, 'viewer')
    const task = await aTaskOn(alice, board.id, null)
    const before = (await eventsOf(task.id)).length

    await api.as(alice).post(`${task.path}/comments`, { body: 'No mention' })
    await api.as(alice).post(`${task.path}/comments`, {
      body: `@${bob.email} and @${carol.email.toUpperCase()}, @${alice.email} says @nobody@example.com`
    })

    const commented = (await eventsOf(task.id)).slice(before)
    expect(commented.map(({ event }) => event.type)).toEqual([
      'com.twake.tasks.task.commented.v1',
      'com.twake.tasks.task.commented.v1'
    ])
    expect(commented.map(({ event }) => event.data.recipients)).toEqual(
      expect.arrayContaining([
        [{ uuid: bob.userId, email: bob.email, reason: 'mentioned' }],
        [{ uuid: carol.userId, email: carol.email, reason: 'mentioned' }]
      ])
    )
    for (const { event } of commented) {
      expect(event).toMatchObject({
        twakeactorid: alice.userId,
        twakeactor: alice.email
      })
      expect(Object.keys(event.data).sort()).toEqual(['object', 'recipients'])
      expect(event.data).toMatchObject({
        object: { type: 'task', id: task.id, key: 'DES-1' }
      })
    }
  })

  it('names the project that holds the task', async () => {
    const admin = aUser()
    const board = await aBoardOf(admin)

    const task = await aTaskOn(admin, board.id, null)

    const [first] = await eventsOf(task.id)
    expect(first?.event.data).toMatchObject({
      object: { container: { kind: 'project', id: board.project.id } }
    })
  })
})
