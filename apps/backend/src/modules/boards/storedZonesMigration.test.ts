import { readFileSync } from 'node:fs'
import { timeZoneName } from '@twake-tasks/api-contract'
import { count, eq, inArray, sql as raw } from 'drizzle-orm'
import { PostgreSqlContainer } from '@testcontainers/postgresql'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, inTenant, migrateDb } from '../../infra/db.ts'
import { jobs } from '../../scheduler/schema.ts'
import { aBoardIn, aManagedProject, aUser } from '../../testing/app.ts'
import { userSettings } from '../settings/index.ts'
import {
  taskHistory,
  taskReminders,
  tasks,
  taskTemplates,
  templateSchedules
} from './schema.ts'

// The migration switches row-level security off and on again for a moment,
// which locks the tables the other test files use, so it runs on a database
// of its own.
let stop: () => Promise<void>
let sql: ReturnType<typeof createDb>['sql']
let db: ReturnType<typeof createDb>['db']

beforeAll(async () => {
  const container = await new PostgreSqlContainer('postgres:18').start()
  const admin = postgres(container.getConnectionUri(), {
    onnotice: () => undefined
  })
  await admin.unsafe(`create role app login password 'app'`)
  await admin.unsafe(`create database tasks owner app`)
  await admin.end()
  const url = new URL(container.getConnectionUri())
  url.username = 'app'
  url.password = 'app'
  url.pathname = '/tasks'
  ;({ sql, db } = createDb(url.toString()))
  await migrateDb(db)
  stop = async () => {
    await sql.end()
    await container.stop()
  }
}, 120_000)

afterAll(async () => {
  await stop()
})

const migration = readFileSync(
  new URL(
    '../../../drizzle/20261207222243_stored_zone_names/migration.sql',
    import.meta.url
  ),
  'utf8'
)

async function runMigration() {
  await db.transaction(async tx => {
    for (const statement of migration.split('--> statement-breakpoint')) {
      await tx.execute(raw.raw(statement))
    }
  })
}

describe('the migration renaming stored zones', () => {
  it('gives every stored zone the name a request gives it now, and drops one it refuses', async () => {
    const owner = aUser()
    const projectId = await aManagedProject(db, [[owner, 'admin']])
    const boardId = await aBoardIn(db, owner, projectId, {
      name: 'Design',
      keyPrefix: 'DES'
    })
    const people = [
      `legacy-${owner.userId}@example.com`,
      `offset-${owner.userId}@example.com`,
      `current-${owner.userId}@example.com`
    ]
    await db.insert(userSettings).values([
      { email: people[0] ?? '', version: 1, timezone: 'US/Pacific' },
      { email: people[1] ?? '', version: 1, timezone: '+03:00' },
      { email: people[2] ?? '', version: 1, timezone: 'Europe/Paris' }
    ])
    const { taskIds, reminderIds, templateId } = await inTenant(
      db,
      owner,
      async tx => {
        const rows = await tx
          .insert(tasks)
          .values(
            ['Asia/Calcutta', '+03:00', 'europe/paris'].map((dueZone, n) => ({
              organizationId: owner.organizationId,
              boardId,
              number: n + 1,
              title: dueZone,
              position: `a${String(n)}`,
              createdBy: owner.userId,
              dueDate: '2099-03-10',
              dueTime: '09:30',
              dueZone
            }))
          )
          .returning({ id: tasks.id })
        const taskIds = rows.map(row => row.id)
        const reminders = await tx
          .insert(taskReminders)
          .values(
            [
              { taskId: taskIds[1] ?? '', zone: 'Europe/Kiev' },
              { taskId: taskIds[0] ?? '', zone: '+03:00' }
            ].map(reminder => ({
              ...reminder,
              organizationId: owner.organizationId,
              userId: owner.userId,
              email: owner.email,
              beforeMinutes: 30
            }))
          )
          .returning({ id: taskReminders.id, taskId: taskReminders.taskId })
        await tx.insert(jobs).values(
          reminders.map(reminder => ({
            kind: 'reminder',
            key: `reminder:${reminder.id}`,
            taskId: reminder.taskId,
            userId: owner.userId,
            payload: {
              reminderId: reminder.id,
              taskId: reminder.taskId,
              organizationId: owner.organizationId,
              userId: owner.userId,
              email: owner.email,
              beforeMinutes: 30,
              zone: reminder.taskId === taskIds[1] ? 'Europe/Kiev' : '+03:00'
            },
            runAt: new Date('2099-01-01T00:00:00Z')
          }))
        )
        const [fixed] = await tx
          .insert(taskReminders)
          .values({
            taskId: taskIds[0] ?? '',
            organizationId: owner.organizationId,
            userId: owner.userId,
            email: owner.email,
            at: new Date('2099-03-01T08:00:00Z')
          })
          .returning({ id: taskReminders.id })
        if (!fixed) throw new Error('no reminder')
        const [template] = await tx
          .insert(taskTemplates)
          .values({
            projectId,
            organizationId: owner.organizationId,
            title: 'Report',
            createdBy: owner.userId
          })
          .returning({ id: taskTemplates.id })
        if (!template) throw new Error('no template')
        await tx.insert(templateSchedules).values({
          templateId: template.id,
          organizationId: owner.organizationId,
          boardId,
          rule: { kind: 'daily', every: 1 },
          time: '09:00',
          zone: 'Asia/Saigon',
          workingDays: false,
          startsOn: '2099-01-01'
        })
        return {
          taskIds,
          reminderIds: [...reminders.map(reminder => reminder.id), fixed.id],
          templateId: template.id
        }
      }
    )
    const historyOf = () =>
      inTenant(db, owner, tx =>
        tx
          .select({ entries: count() })
          .from(taskHistory)
          .where(inArray(taskHistory.taskId, taskIds))
      )
    const history = await historyOf()

    await runMigration()
    await runMigration()

    const read = await inTenant(db, owner, async tx => ({
      dueZones: await Promise.all(
        taskIds.map(async id => {
          const [task] = await tx
            .select({ dueZone: tasks.dueZone })
            .from(tasks)
            .where(eq(tasks.id, id))
          return task?.dueZone
        })
      ),
      reminderZones: await Promise.all(
        reminderIds.map(async id => {
          const [reminder] = await tx
            .select({ zone: taskReminders.zone })
            .from(taskReminders)
            .where(eq(taskReminders.id, id))
          return reminder?.zone
        })
      ),
      schedule: await tx
        .select({ zone: templateSchedules.zone })
        .from(templateSchedules)
        .where(eq(templateSchedules.templateId, templateId))
    }))
    expect(read).toEqual({
      dueZones: ['Asia/Kolkata', null, 'Europe/Paris'],
      reminderZones: ['Europe/Kyiv', 'UTC', null],
      schedule: [{ zone: 'Asia/Ho_Chi_Minh' }]
    })
    expect(
      await db
        .select({
          zone: raw<string>`${jobs.payload}->>'zone'`,
          runAt: jobs.runAt
        })
        .from(jobs)
        .where(
          inArray(
            jobs.key,
            reminderIds.map(id => `reminder:${id}`)
          )
        )
        .orderBy(jobs.runAt)
    ).toEqual([
      { zone: 'UTC', runAt: new Date('2099-03-10T03:30:00Z') },
      { zone: 'Europe/Kyiv', runAt: new Date('2099-03-10T07:00:00Z') }
    ])
    expect(
      await db
        .select({ timezone: userSettings.timezone })
        .from(userSettings)
        .where(inArray(userSettings.email, people))
        .orderBy(userSettings.email)
    ).toEqual([
      { timezone: 'Europe/Paris' },
      { timezone: 'America/Los_Angeles' },
      { timezone: null }
    ])
    expect(await historyOf()).toEqual(history)
  })

  it('names each zone as a request does, under a name Postgres knows', async () => {
    const known = new Set(
      (await sql<{ name: string }[]>`select name from pg_timezone_names`).map(
        row => row.name
      )
    )
    const names = [...migration.matchAll(/^\('([^']+)', '([^']+)'\)/gm)].map(
      ([, legacy, name]) => ({ legacy, name })
    )

    expect(names.length).toBeGreaterThan(400)
    expect(
      names.filter(
        ({ legacy, name }) =>
          legacy !== legacy?.toLowerCase() ||
          timeZoneName(legacy ?? '') !== name ||
          !known.has(name ?? '')
      )
    ).toEqual([])
  })
})
