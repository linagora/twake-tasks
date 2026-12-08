import { and, eq, sql as raw } from 'drizzle-orm'
import { pino } from 'pino'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDb } from '../../infra/db.ts'
import { createScheduler } from '../../scheduler/scheduler.ts'
import { jobs } from '../../scheduler/schema.ts'
import {
  aUser,
  joinBoard,
  startApp,
  withOwnPolicyLiftedFor,
  type TestUser
} from '../../testing/app.ts'
import { REMINDER_JOB, deliverReminder } from './reminderJobs.ts'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

interface Reminder {
  id: string
  at: string | null
  beforeMinutes: number | null
  firesAt: string | null
}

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
  const path = `/boards/${board.id}/tasks/${task.id}`
  return {
    boardId: board.id,
    taskId: task.id,
    edit: (body: object) => api.as(owner).patch(path, body),
    remind: (user: TestUser, body: object) =>
      api.as(user).post(`${path}/reminders`, body),
    reminders: async (user: TestUser) =>
      (await api.as(user).get(`${path}/reminders`)).json<{
        reminders: Reminder[]
      }>().reminders
  }
}

// A clock far ahead runs every reminder scheduled so far.
const later = createScheduler({
  db,
  logger: pino({ level: 'silent' }),
  handlers: { [REMINDER_JOB]: deliverReminder },
  now: () => new Date('2100-01-01T00:00:00Z')
})

describe('reminders', () => {
  it('fires a relative reminder before the due time, in its zone', async () => {
    const owner = aUser()
    const { edit, remind, reminders } = await aTaskOf(owner)
    await edit({
      dueDate: '2099-03-10',
      dueTime: '09:30',
      dueZone: 'Europe/Paris'
    })

    expect(
      (await remind(owner, { beforeMinutes: 30, zone: 'America/New_York' }))
        .statusCode
    ).toBe(201)
    expect(await reminders(owner)).toMatchObject([
      { beforeMinutes: 30, firesAt: '2099-03-10T08:00:00.000Z' }
    ])

    await edit({ dueDate: '2099-03-11' })
    expect(await reminders(owner)).toMatchObject([
      { firesAt: '2099-03-11T08:00:00.000Z' }
    ])
  })

  it('uses its own zone, at nine, when the due date has no time', async () => {
    const owner = aUser()
    const { edit, remind, reminders } = await aTaskOf(owner)
    await edit({ dueDate: '2099-07-01' })

    await remind(owner, { beforeMinutes: 60, zone: 'Asia/Ho_Chi_Minh' })

    expect(await reminders(owner)).toMatchObject([
      { firesAt: '2099-07-01T01:00:00.000Z' }
    ])
  })

  it('keeps reminders to the person who set them', async () => {
    const owner = aUser()
    const colleague = aUser({ organizationId: owner.organizationId })
    const { boardId, remind, reminders } = await aTaskOf(owner)
    await joinBoard(db, owner, boardId, colleague, 'viewer')

    expect(
      (await remind(colleague, { at: '2099-01-01T10:00:00Z' })).statusCode
    ).toBe(201)

    expect(await reminders(owner)).toEqual([])
    expect(await reminders(colleague)).toMatchObject([
      { at: '2099-01-01T10:00:00.000Z', firesAt: '2099-01-01T10:00:00.000Z' }
    ])
  })

  it('keeps reminders to the person who set them without row level security', async () => {
    const owner = aUser()
    const colleague = aUser({ organizationId: owner.organizationId })
    const { boardId, taskId, remind, reminders } = await aTaskOf(owner)
    await joinBoard(db, owner, boardId, colleague, 'viewer')
    const { id } = (await remind(owner, { at: '2099-01-01T10:00:00Z' })).json<{
      id: string
    }>()

    await withOwnPolicyLiftedFor('task_reminders', colleague, async () => {
      expect(await reminders(colleague)).toEqual([])
      expect(
        (
          await api
            .as(colleague)
            .delete(`/boards/${boardId}/tasks/${taskId}/reminders/${id}`)
        ).statusCode
      ).toBe(404)
    })

    expect(await reminders(owner)).toMatchObject([{ id }])
  })

  it('drops the reminders of someone removed from the board, and their jobs', async () => {
    const owner = aUser()
    const colleague = aUser({ organizationId: owner.organizationId })
    const { boardId, edit, remind, reminders } = await aTaskOf(owner)
    await edit({ dueDate: '2099-03-10' })
    await joinBoard(db, owner, boardId, colleague, 'viewer')
    await remind(colleague, { at: '2099-01-01T10:00:00Z' })
    await remind(colleague, { beforeMinutes: 30, zone: 'UTC' })
    await remind(owner, { at: '2099-01-01T10:00:00Z' })
    const jobsOf = (user: TestUser) =>
      db
        .select({ key: jobs.key })
        .from(jobs)
        .where(
          and(
            eq(jobs.kind, REMINDER_JOB),
            eq(raw`${jobs.payload}->>'userId'`, user.userId)
          )
        )
    expect(await jobsOf(colleague)).toHaveLength(2)

    await api.as(owner).delete(`/boards/${boardId}/members/${colleague.userId}`)
    await joinBoard(db, owner, boardId, colleague, 'viewer')

    expect(await reminders(colleague)).toEqual([])
    expect(await jobsOf(colleague)).toEqual([])
    expect(await reminders(owner)).toHaveLength(1)
    expect(await jobsOf(owner)).toHaveLength(1)
  })

  it('refuses a reminder in the past, or relative to no due date', async () => {
    const owner = aUser()
    const { remind } = await aTaskOf(owner)

    expect(
      (await remind(owner, { at: '2000-01-01T10:00:00Z' })).json()
    ).toEqual({ error: 'invalid_reminder' })
    expect(
      (await remind(owner, { beforeMinutes: 10, zone: 'UTC' })).json()
    ).toEqual({ error: 'invalid_reminder' })
  })

  it('refuses a relative reminder whose time has already passed', async () => {
    const owner = aUser()
    const { edit, remind, reminders } = await aTaskOf(owner)
    await edit({ dueDate: '2000-01-01', dueTime: '15:00', dueZone: 'UTC' })

    expect(
      (await remind(owner, { beforeMinutes: 0, zone: 'UTC' })).json()
    ).toEqual({ error: 'invalid_reminder' })

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await edit({ dueDate: tomorrow.toISOString().slice(0, 10) })
    expect(
      (await remind(owner, { beforeMinutes: 3 * 24 * 60, zone: 'UTC' })).json()
    ).toEqual({ error: 'invalid_reminder' })
    expect(await reminders(owner)).toEqual([])
  })

  it('refuses a reminder on an archived or trashed task, or an archived board', async () => {
    const owner = aUser()
    const { boardId, taskId, remind } = await aTaskOf(owner)
    const task = `/boards/${boardId}/tasks/${taskId}`
    const at = { at: '2099-01-01T10:00:00Z' }

    await api.as(owner).post(`${task}/archive`, {})
    expect((await remind(owner, at)).statusCode).toBe(409)
    await api.as(owner).post(`${task}/restore`, {})
    await api.as(owner).delete(task)
    expect((await remind(owner, at)).statusCode).toBe(409)
    await api.as(owner).post(`${task}/restore`, {})
    await api.as(owner).post(`/boards/${boardId}/archive`, {})
    expect((await remind(owner, at)).statusCode).toBe(409)
  })

  it('notifies its person when it fires', async () => {
    const owner = aUser()
    const { taskId, remind } = await aTaskOf(owner)
    await remind(owner, { at: '2099-05-01T10:00:00Z' })

    await later.runDue()

    expect(
      (await api.as(owner).get('/notifications')).json<{
        notifications: unknown[]
      }>().notifications
    ).toMatchObject([
      { reason: 'reminder', taskId, title: 'Logo', actor: null, change: null }
    ])
  })

  it('deletes a reminder, and it no longer fires', async () => {
    const owner = aUser()
    const { boardId, taskId, remind, reminders } = await aTaskOf(owner)
    const { id } = (await remind(owner, { at: '2099-05-01T10:00:00Z' })).json<{
      id: string
    }>()

    expect(
      (
        await api
          .as(owner)
          .delete(`/boards/${boardId}/tasks/${taskId}/reminders/${id}`)
      ).statusCode
    ).toBe(204)
    await later.runDue()

    expect(await reminders(owner)).toEqual([])
    expect(
      (await api.as(owner).get('/notifications')).json<{
        notifications: unknown[]
      }>().notifications
    ).toEqual([])
  })
})
