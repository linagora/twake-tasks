import { zoneQuery } from '@twake-tasks/api-contract'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { aUser, startApp, type TestUser } from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>
const sql = postgres(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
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
  const path = `/boards/${board.id}/tasks/${task.id}`
  return {
    edit: (body: object) => api.as(owner).patch(path, body),
    remind: (body: object) => api.as(owner).post(`${path}/reminders`, body),
    read: async () =>
      (await api.as(owner).get(`/boards/${board.id}`)).json<{
        tasks: { dueZone: string | null }[]
      }>().tasks[0]
  }
}

describe('time zones', () => {
  it('accepts only names Postgres knows', async () => {
    const known = new Set(
      (await sql<{ name: string }[]>`select name from pg_timezone_names`).map(
        row => row.name
      )
    )

    const unknown = Intl.supportedValuesOf('timeZone')
      .map(zone => zoneQuery.parse({ zone }).zone)
      .filter(zone => !known.has(zone))

    expect(unknown).toEqual([])
  })

  it('refuses a zone Postgres does not know, or an offset it reads the other way', async () => {
    const owner = aUser()
    const { edit, remind } = await aTaskOf(owner)
    await edit({ dueDate: '2099-03-10', dueTime: '09:30' })

    for (const zone of ['SystemV/PST8PDT', '+03:00']) {
      expect((await remind({ beforeMinutes: 30, zone })).statusCode).toBe(400)
      expect((await edit({ dueZone: zone })).statusCode).toBe(400)
    }
  })

  it('keeps an old name of a zone under its current one', async () => {
    const owner = aUser()
    const { edit, remind, read } = await aTaskOf(owner)

    expect(
      (
        await edit({
          dueDate: '2099-03-10',
          dueTime: '09:30',
          dueZone: 'Asia/Calcutta'
        })
      ).statusCode
    ).toBe(200)
    expect(await read()).toMatchObject({ dueZone: 'Asia/Kolkata' })
    expect(
      (await remind({ beforeMinutes: 30, zone: 'US/Pacific-New' })).statusCode
    ).toBe(201)
  })
})
