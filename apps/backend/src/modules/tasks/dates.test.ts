import { taskChanges } from '@twake-tasks/api-contract'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  api = await startApp()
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
  const edit = (body: object) =>
    api.as(owner).patch(`/boards/${board.id}/tasks/${task.id}`, body)
  const read = async () =>
    (await api.as(owner).get(`/boards/${board.id}`)).json<{
      tasks: Record<string, unknown>[]
    }>().tasks[0]
  const history = async () =>
    (
      await api.as(owner).get(`/boards/${board.id}/tasks/${task.id}/history`)
    ).json<{ entries: { field: string; to: unknown }[] }>().entries
  return { edit, read, history }
}

describe('task dates', () => {
  it('keeps a due time, floating or in a zone, a deadline and a duration', async () => {
    const { edit, read, history } = await aTaskOf(aUser())

    const floating = await edit({
      dueDate: '2026-11-02',
      dueTime: '09:30',
      deadline: '2026-11-06',
      duration: { amount: 90, unit: 'minutes' }
    })
    const afterFloating = await read()
    await edit({ dueZone: 'Europe/Paris' })
    const afterZone = await read()

    expect(floating.statusCode).toBe(200)
    expect(afterFloating).toMatchObject({
      dueDate: '2026-11-02',
      dueTime: '09:30',
      dueZone: null,
      deadline: '2026-11-06',
      duration: { amount: 90, unit: 'minutes' }
    })
    expect(afterZone).toMatchObject({
      dueTime: '09:30',
      dueZone: 'Europe/Paris'
    })
    expect(
      (await history()).map(({ field, to }) => ({ field, to }))
    ).toContainEqual({ field: 'dueDate', to: '2026-11-02 09:30 Europe/Paris' })
  })

  it('drops the time and zone along with the due date', async () => {
    const { edit, read } = await aTaskOf(aUser())
    await edit({
      dueDate: '2026-11-02',
      dueTime: '09:30',
      dueZone: 'Asia/Ho_Chi_Minh'
    })

    await edit({ dueDate: null })

    expect(await read()).toMatchObject({
      dueDate: null,
      dueTime: null,
      dueZone: null
    })
  })

  it('refuses a time without a date, an unknown zone or an empty duration', async () => {
    const { edit } = await aTaskOf(aUser())

    const timeOnly = await edit({ dueTime: '09:30' })
    const unknownZone = await edit({
      dueDate: '2026-11-02',
      dueTime: '09:30',
      dueZone: 'Mars/Olympus'
    })
    const emptyDuration = await edit({ duration: { amount: 0, unit: 'days' } })

    expect(timeOnly.statusCode).toBe(400)
    expect(timeOnly.json()).toEqual({ error: 'invalid_dates' })
    expect(unknownZone.statusCode).toBe(400)
    expect(emptyDuration.statusCode).toBe(400)
  })

  it('checks a listed zone without building a formatter, and still takes an alias or UTC', () => {
    const format = vi.spyOn(Intl, 'DateTimeFormat')
    const zoneOk = (dueZone: string) =>
      taskChanges.safeParse({ dueZone }).success

    try {
      expect(zoneOk('Europe/Paris')).toBe(true)
      expect(format).not.toHaveBeenCalled()
      expect(zoneOk('Asia/Calcutta')).toBe(true)
      expect(zoneOk('UTC')).toBe(true)
      expect(zoneOk('europe/paris')).toBe(true)
      expect(zoneOk('Mars/Olympus')).toBe(false)
    } finally {
      format.mockRestore()
    }
  })

  it('refuses a deadline before the due date, set together or one after the other', async () => {
    const { edit, read } = await aTaskOf(aUser())

    const together = await edit({
      dueDate: '2026-10-20',
      deadline: '2026-10-01'
    })
    await edit({ dueDate: '2026-10-20', deadline: '2026-10-20' })
    const earlierDeadline = await edit({ deadline: '2026-10-19' })
    const laterDue = await edit({ dueDate: '2026-10-21' })

    expect(together.statusCode).toBe(400)
    expect(together.json()).toEqual({ error: 'invalid_dates' })
    expect(earlierDeadline.statusCode).toBe(400)
    expect(laterDue.statusCode).toBe(400)
    expect(await read()).toMatchObject({
      dueDate: '2026-10-20',
      deadline: '2026-10-20'
    })
  })

  it('keeps a start date, logged in the history, never after the due date', async () => {
    const { edit, read, history } = await aTaskOf(aUser())

    const together = await edit({
      startDate: '2026-10-21',
      dueDate: '2026-10-20'
    })
    const planned = await edit({
      startDate: '2026-10-13',
      dueDate: '2026-10-20'
    })
    const laterStart = await edit({ startDate: '2026-10-21' })
    const earlierDue = await edit({ dueDate: '2026-10-12' })
    const startOnly = await edit({ dueDate: null })

    expect(together.json()).toEqual({ error: 'invalid_dates' })
    expect(planned.statusCode).toBe(200)
    expect(laterStart.statusCode).toBe(400)
    expect(earlierDue.statusCode).toBe(400)
    expect(startOnly.statusCode).toBe(200)
    expect(await read()).toMatchObject({
      startDate: '2026-10-13',
      dueDate: null
    })
    expect(
      (await history()).map(({ field, to }) => ({ field, to }))
    ).toContainEqual({ field: 'startDate', to: '2026-10-13' })
  })

  it('never puts the start date after the deadline, with or without a due date', async () => {
    const { edit, read } = await aTaskOf(aUser())

    const planned = await edit({
      startDate: '2026-10-13',
      deadline: '2026-10-20'
    })
    const laterStart = await edit({ startDate: '2026-10-21' })
    const earlierDeadline = await edit({ deadline: '2026-10-12' })

    expect(planned.statusCode).toBe(200)
    expect(laterStart.json()).toEqual({ error: 'invalid_dates' })
    expect(earlierDeadline.statusCode).toBe(400)
    expect(await read()).toMatchObject({
      startDate: '2026-10-13',
      dueDate: null,
      deadline: '2026-10-20'
    })
  })
})
