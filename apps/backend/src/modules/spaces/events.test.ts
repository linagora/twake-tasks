import { randomUUID } from 'node:crypto'
import { pino } from 'pino'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { inject } from 'vitest'
import type { PlatformEvent } from '../../events/envelope.ts'
import { MalformedEventError, NotYetKnownError } from '../../events/router.ts'
import { eq, sql as raw } from 'drizzle-orm'
import { accountRoutes } from '../accounts/index.ts'
import { asOrganization, createDb } from '../../infra/db.ts'
import {
  boards,
  bumpBoard,
  projectMembers,
  projects,
  taskAssignees
} from '../boards/index.ts'
import {
  aUser,
  followersOf,
  startApp,
  type TestUser
} from '../../testing/app.ts'
import { jobs } from '../../scheduler/schema.ts'
import { outbox } from '../../events/schema.ts'
import { strictPublishedEvent } from '../../events/published.ts'
import {
  knowsAnySpace,
  PURGE_SPACE_JOB,
  purgeSpace,
  spaceRoutes
} from './events.ts'
import { spaces } from './schema.ts'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))
const routes = new Map([...spaceRoutes(), ...accountRoutes])
const quiet = pino({ level: 'silent' })

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

function deliver(routingKey: string, body: object) {
  const handler = routes.get(routingKey)
  if (!handler) throw new Error(`no handler for ${routingKey}`)
  const event: PlatformEvent = {
    routingKey,
    messageId: randomUUID(),
    body: { timestamp: new Date().toISOString(), ...body }
  }
  return db.transaction(tx => handler(event, tx, quiet))
}

// Handles the event, and commits only once released.
function deliverHeld(routingKey: string, body: object) {
  const handler = routes.get(routingKey)
  if (!handler) throw new Error(`no handler for ${routingKey}`)
  let release = () => {}
  const released = new Promise<void>(resolve => (release = resolve))
  let handled = () => {}
  const ready = new Promise<void>(resolve => (handled = resolve))
  const done = db.transaction(async tx => {
    await handler({ routingKey, messageId: randomUUID(), body }, tx, quiet)
    handled()
    await released
  })
  return { ready, release, done }
}

const settled = (promise: Promise<unknown>, ms = 300) =>
  Promise.race([
    promise.then(() => true),
    new Promise<boolean>(resolve =>
      setTimeout(() => {
        resolve(false)
      }, ms)
    )
  ])

const at = (minute: number) =>
  new Date(Date.UTC(2026, 9, 6, 9, minute)).toISOString()

const member = (user: TestUser, role: string) => ({
  uuid: user.userId,
  username: user.email.split('@')[0],
  email: user.email,
  role
})

async function spaceBoards(user: TestUser) {
  return (await api.as(user).get('/boards'))
    .json<{
      boards: {
        id: string
        name: string
        keyPrefix: string
        project: { id: string; name: string; managed: boolean }
        role: string
      }[]
    }>()
    .boards.filter(board => board.project.managed)
}

describe('twake.space.created', () => {
  it('creates the first board, open to the members with their space role', async () => {
    const admin = aUser()
    const viewer = aUser({ organizationId: admin.organizationId })
    const spaceId = randomUUID()

    await deliver('twake.space.created', {
      organizationId: admin.organizationId,
      id: spaceId,
      name: 'Équipe design',
      members: [member(admin, 'admin'), member(viewer, 'viewer')]
    })

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({
        name: 'Équipe design',
        keyPrefix: 'EQU',
        project: expect.objectContaining({ name: 'Équipe design' }) as object,
        role: 'admin'
      })
    ])
    expect(await spaceBoards(viewer)).toEqual([
      expect.objectContaining({ name: 'Équipe design', role: 'viewer' })
    ])
    expect(
      await spaceBoards(aUser({ organizationId: admin.organizationId }))
    ).toEqual([])
  })

  it('publishes the space project as provisioned, and the same event again on replay', async () => {
    const admin = aUser()
    const spaceId = randomUUID()
    const created = {
      organizationId: admin.organizationId,
      id: spaceId,
      name: 'Ops',
      members: [member(admin, 'admin')]
    }

    await deliver('twake.space.created', created)
    await deliver('twake.space.created', { ...created, name: 'Renamed' })

    const boards = await spaceBoards(admin)
    expect(boards).toEqual([expect.objectContaining({ name: 'Ops' })])
    const queued = await db
      .select({ event: outbox.event })
      .from(outbox)
      .where(raw`${outbox.event} -> 'data' ->> 'space_id' = ${spaceId}`)
    expect(queued).toHaveLength(2)
    expect(queued[1]).toEqual(queued[0])
    expect(queued[0]).toMatchObject({
      event: {
        specversion: '1.0',
        source: 'twake://tasks',
        type: 'com.twake.tasks.space.provisioned.v1',
        twakeorg: admin.organizationId,
        data: {
          space_id: spaceId,
          resource: { kind: 'project', id: boards[0]?.project.id }
        }
      }
    })
    expect(() => strictPublishedEvent.parse(queued[0]?.event)).not.toThrow()
  })

  it('gives the second of two spaces whose names start alike a free key prefix', async () => {
    const admin = aUser()

    for (const name of ['Roadmap 2026', 'Roadmap 2027']) {
      await deliver('twake.space.created', {
        organizationId: admin.organizationId,
        id: randomUUID(),
        name,
        members: [member(admin, 'admin')]
      })
    }

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({ keyPrefix: 'ROA' }),
      expect.objectContaining({ keyPrefix: 'ROA2' })
    ])
  })

  it('falls back to a generic key prefix for a name without latin letters', async () => {
    const admin = aUser()

    await deliver('twake.space.created', {
      organizationId: admin.organizationId,
      id: randomUUID(),
      name: 'Команда',
      members: [member(admin, 'admin')]
    })

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({ keyPrefix: 'TASK' })
    ])
  })

  it('drops an event without a space id', async () => {
    await expect(
      deliver('twake.space.created', { organizationId: 'org', name: 'Ops' })
    ).rejects.toThrow(MalformedEventError)
  })
})

describe('space members and name', () => {
  it('follows added members, role changes and renames', async () => {
    const admin = aUser()
    const newcomer = aUser({ organizationId: admin.organizationId })
    const spaceId = randomUUID()
    const space = { organizationId: admin.organizationId, id: spaceId }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')]
    })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(newcomer, 'viewer')]
    })
    expect(await spaceBoards(newcomer)).toEqual([
      expect.objectContaining({ role: 'viewer' })
    ])

    await deliver('twake.space.member.role.changed', {
      ...space,
      members: [member(newcomer, 'editor')]
    })
    expect(await spaceBoards(newcomer)).toEqual([
      expect.objectContaining({ role: 'editor' })
    ])

    await deliver('twake.space.updated', { ...space, name: 'Operations' })
    expect(
      (await api.as(admin).get('/projects')).json<{
        projects: { name: string; managed: boolean }[]
      }>().projects
    ).toEqual([expect.objectContaining({ name: 'Operations', managed: true })])
  })

  it('makes the open board reload on a membership change, not on a repeat', async () => {
    const admin = aUser()
    const newcomer = aUser({ organizationId: admin.organizationId })
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')]
    })
    const [board] = await spaceBoards(admin)
    const version = async () =>
      (await api.as(admin).get(`/boards/${board?.id ?? ''}`)).json<{
        version: number
      }>().version
    const first = await version()

    const added = { ...space, members: [member(newcomer, 'viewer')] }
    await deliver('twake.space.member.added', added)
    const afterAdd = await version()
    await deliver('twake.space.member.added', added)
    const afterRepeat = await version()
    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: newcomer.userId }]
    })

    expect([afterAdd, afterRepeat, await version()]).toEqual([
      first + 1,
      first + 1,
      first + 2
    ])
  })

  it('shows a member added to a space by the name they already signed in with', async () => {
    const admin = aUser()
    const newcomer = aUser({ organizationId: admin.organizationId })
    await api.as({ ...newcomer, name: 'Nina Dupont' }).get('/boards')
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')]
    })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(newcomer, 'editor')]
    })

    const [board] = await spaceBoards(admin)
    const members = (
      await api.as(admin).get(`/boards/${board?.id ?? ''}`)
    ).json<{
      members: { userId: string; name: string | null }[]
    }>().members
    expect(members).toContainEqual(
      expect.objectContaining({ userId: newcomer.userId, name: 'Nina Dupont' })
    )
  })
})

async function aSpaceWithATask(admin: TestUser, members: TestUser[]) {
  if (!admin.organizationId) throw new Error('spaces are B2B')
  const space = { organizationId: admin.organizationId, id: randomUUID() }
  await deliver('twake.space.created', {
    ...space,
    name: 'Ops',
    members: [
      member(admin, 'admin'),
      ...members.map(user => member(user, 'editor'))
    ]
  })
  const [board] = await spaceBoards(admin)
  if (!board) throw new Error('no space board')
  const task = (
    await api
      .as(admin)
      .post(`/boards/${board.id}/tasks`, { sectionId: null, title: 'Logo' })
  ).json<{ id: string }>()
  await api.as(admin).put(`/boards/${board.id}/tasks/${task.id}/assignees`, {
    userIds: [admin.userId, ...members.map(user => user.userId)]
  })
  const assignees = async () =>
    (await api.as(admin).get(`/boards/${board.id}`))
      .json<{ tasks: { assignees: { userId: string }[] }[] }>()
      .tasks[0]?.assignees.map(person => person.userId)
  return { space, boardId: board.id, assignees }
}

async function firstTaskOf(user: TestUser, boardId: string) {
  const [task] = (await api.as(user).get(`/boards/${boardId}`)).json<{
    tasks: { id: string }[]
  }>().tasks
  if (!task) throw new Error('no task')
  return task
}

describe('twake.space.member.removed', () => {
  it('takes the board away and unassigns, matching by uuid or by email', async () => {
    const admin = aUser()
    const byUuid = aUser({ organizationId: admin.organizationId })
    const byEmail = aUser({ organizationId: admin.organizationId })
    const { space, assignees } = await aSpaceWithATask(admin, [byUuid, byEmail])

    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: byUuid.userId }, { email: byEmail.email }]
    })

    expect(await spaceBoards(byUuid)).toEqual([])
    expect(await spaceBoards(byEmail)).toEqual([])
    expect(await assignees()).toEqual([admin.userId])
  })

  it('names the people it unassigns in the history', async () => {
    const admin = aUser()
    const gone = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [gone])
    const task = await firstTaskOf(admin, boardId)

    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: gone.userId }]
    })

    const { entries } = (
      await api.as(admin).get(`/boards/${boardId}/tasks/${task.id}/history`)
    ).json<{
      entries: { field: string; to: unknown; name: string | null }[]
    }>()
    expect(
      entries
        .filter(entry => entry.field === 'assignees' && entry.to === null)
        .map(entry => entry.name)
    ).toEqual([gone.email])
  })

  it('stops the people removed following the tasks of the space', async () => {
    const admin = aUser()
    const gone = aUser({ organizationId: admin.organizationId })
    const stays = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [gone, stays])
    const [task] = (await api.as(admin).get(`/boards/${boardId}`)).json<{
      tasks: { id: string }[]
    }>().tasks
    if (!task) throw new Error('no task')
    expect(await followersOf(db, admin, task.id)).toContain(gone.userId)

    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: gone.userId }]
    })

    expect(await followersOf(db, admin, task.id)).toEqual(
      [admin.userId, stays.userId].sort()
    )
  })

  it('removes the follows once, and a replay changes nothing', async () => {
    const admin = aUser()
    const gone = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [gone])
    const task = await firstTaskOf(admin, boardId)
    const removal = { ...space, members: [{ uuid: gone.userId }] }

    await deliver('twake.space.member.removed', removal)
    await deliver('twake.space.member.removed', removal)

    expect(await followersOf(db, admin, task.id)).toEqual([admin.userId])
  })

  it('starts the notifications of someone removed afresh once they are back', async () => {
    const admin = aUser()
    const gone = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [gone])
    const task = await firstTaskOf(admin, boardId)
    const inbox = async () =>
      (await api.as(gone).get('/notifications')).json<{
        notifications: { reason: string; readAt: string | null }[]
      }>().notifications
    expect(await inbox()).toHaveLength(1)

    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: gone.userId }]
    })
    await deliver('twake.space.member.added', {
      ...space,
      members: [member(gone, 'editor')]
    })

    expect(await inbox()).toEqual([])
    await api.as(admin).put(`/boards/${boardId}/tasks/${task.id}/assignees`, {
      userIds: [gone.userId]
    })
    expect(await inbox()).toMatchObject([{ reason: 'assigned', readAt: null }])
  })
})

describe('twake.space.deleted', () => {
  it('hides the boards, then purges them after 30 days', async () => {
    const admin = aUser()
    const { space, boardId } = await aSpaceWithATask(admin, [])

    await deliver('twake.space.deleted', space)

    expect(await spaceBoards(admin)).toEqual([])
    expect((await api.as(admin).get(`/boards/${boardId}`)).statusCode).toBe(404)
    const [job] = await db
      .select()
      .from(jobs)
      .where(eq(jobs.key, `${PURGE_SPACE_JOB}:${space.id}`))
    if (!job) throw new Error('no purge job')
    const days = (job.runAt.getTime() - Date.now()) / 86_400_000
    expect(Math.round(days)).toBe(30)

    await db.transaction(tx => purgeSpace(job.payload, tx))

    const remaining = await db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return tx.select().from(boards).where(eq(boards.id, boardId))
    })
    expect(remaining).toEqual([])
  })

  it('keeps its project without members when they are added after', async () => {
    const admin = aUser()
    const late = aUser({ organizationId: admin.organizationId })
    const { space } = await aSpaceWithATask(admin, [])
    const [board] = await spaceBoards(admin)
    await deliver('twake.space.deleted', { ...space, timestamp: at(10) })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(late, 'editor')],
      timestamp: at(20)
    })

    const members = await db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return tx
        .select({ userId: projectMembers.userId })
        .from(projectMembers)
        .where(eq(projectMembers.projectId, board?.project.id ?? ''))
    })
    expect(members).toEqual([{ userId: admin.userId }])
  })

  it('applies even when older than the last event of the space', async () => {
    const admin = aUser()
    const { space } = await aSpaceWithATask(admin, [])
    await deliver('twake.space.updated', {
      ...space,
      name: 'Renamed',
      timestamp: at(30)
    })

    await deliver('twake.space.deleted', { ...space, timestamp: at(10) })

    expect(await spaceBoards(admin)).toEqual([])
  })
})

describe('deletions', () => {
  const spaceRows = (space: { organizationId: string; id: string }) =>
    db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return tx.select().from(spaces).where(eq(spaces.id, space.id))
    })

  const membersOf = (space: { organizationId: string; id: string }) =>
    db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return (
        await tx
          .select({ userId: projectMembers.userId })
          .from(projectMembers)
          .innerJoin(spaces, eq(spaces.projectId, projectMembers.projectId))
          .where(eq(spaces.id, space.id))
      ).map(m => m.userId)
    })

  async function aSpaceAt(admin: TestUser, minute: number) {
    if (!admin.organizationId) throw new Error('spaces are B2B')
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(minute)
    })
    return space
  }

  it('of an organization drop the creations and syncs dated before', async () => {
    const admin = aUser()
    const organizationId = admin.organizationId
    if (!organizationId) throw new Error('spaces are B2B')
    await deliver('domain.organization.deleted', {
      organizationId,
      timestamp: at(30)
    })
    const created = { organizationId, id: randomUUID() }
    const synced = { organizationId, id: randomUUID() }

    for (const [key, space] of [
      ['twake.space.created', created],
      ['twake.space.synced', synced]
    ] as const) {
      await deliver(key, {
        ...space,
        name: 'Ops',
        members: [member(admin, 'admin')],
        timestamp: at(20)
      })
    }

    expect(await spaceRows(created)).toEqual([])
    expect(await spaceRows(synced)).toEqual([])
  })

  it('of an organization erase its spaces, whose later events are dropped', async () => {
    const admin = aUser()
    const space = await aSpaceAt(admin, 0)
    await deliver('domain.organization.deleted', {
      organizationId: space.organizationId,
      timestamp: at(30)
    })

    await deliver('twake.space.updated', {
      ...space,
      name: 'Late',
      timestamp: at(20)
    })

    expect(await spaceRows(space)).toEqual([])
  })

  it('of a purged space drop its later events instead of parking them', async () => {
    const admin = aUser()
    const late = aUser({ organizationId: admin.organizationId })
    const space = await aSpaceAt(admin, 0)
    await deliver('twake.space.deleted', { ...space, timestamp: at(10) })
    const [job] = await db
      .select()
      .from(jobs)
      .where(eq(jobs.key, `${PURGE_SPACE_JOB}:${space.id}`))
    if (!job) throw new Error('no purge job')
    await db.transaction(tx => purgeSpace(job.payload, tx))

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(late, 'editor')],
      timestamp: at(20)
    })
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    })

    expect(await spaceRows(space)).toEqual([])
  })

  it('leave an event about a space never seen to be parked', async () => {
    const admin = aUser()

    await expect(
      deliver('twake.space.member.added', {
        organizationId: admin.organizationId,
        id: randomUUID(),
        members: [member(admin, 'editor')]
      })
    ).rejects.toThrow(NotYetKnownError)
  })

  it('of a person keep them out of the member events dated before', async () => {
    const admin = aUser()
    const byUuid = aUser({ organizationId: admin.organizationId })
    const byEmail = aUser({ organizationId: admin.organizationId })
    const space = await aSpaceAt(admin, 0)
    await deliver('domain.user.deleted', {
      organizationId: space.organizationId,
      uuid: byUuid.userId,
      timestamp: at(30)
    })
    await deliver('domain.user.deleted', {
      organizationId: space.organizationId,
      internalEmail: byEmail.email,
      timestamp: at(30)
    })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(byUuid, 'editor'), member(byEmail, 'editor')],
      timestamp: at(10)
    })
    expect(await membersOf(space)).toEqual([admin.userId])

    await deliver('twake.space.member.role.changed', {
      ...space,
      members: [member(byUuid, 'viewer'), member(byEmail, 'viewer')],
      timestamp: at(15)
    })
    expect(await membersOf(space)).toEqual([admin.userId])

    await deliver('twake.space.synced', {
      ...space,
      name: 'Ops',
      members: [
        member(admin, 'admin'),
        member(byUuid, 'editor'),
        member(byEmail, 'editor')
      ],
      timestamp: at(20)
    })
    expect(await membersOf(space)).toEqual([admin.userId])
  })

  it('of a person by uuid keep them out of member events dated after too', async () => {
    const admin = aUser()
    const gone = aUser({ organizationId: admin.organizationId })
    const space = await aSpaceAt(admin, 0)
    await deliver('domain.user.deleted', {
      organizationId: space.organizationId,
      uuid: gone.userId,
      timestamp: at(10)
    })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(gone, 'editor')],
      timestamp: at(20)
    })

    expect(await membersOf(space)).toEqual([admin.userId])
  })
})

describe('the order of space events', () => {
  it('ignores an event older than the last one applied to its space', async () => {
    const admin = aUser()
    const other = aUser({ organizationId: admin.organizationId })
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    })
    await deliver('twake.space.member.added', {
      ...space,
      members: [member(other, 'editor')],
      timestamp: at(20)
    })

    await deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: other.userId }],
      timestamp: at(10)
    })
    await deliver('twake.space.updated', {
      ...space,
      name: 'Stale',
      timestamp: at(15)
    })

    expect(await spaceBoards(other)).toEqual([
      expect.objectContaining({ role: 'editor' })
    ])
    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({
        project: expect.objectContaining({ name: 'Ops' }) as object
      })
    ])
  })

  it('drops an event dated in the future, and applies the next ones', async () => {
    const admin = aUser()
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    })
    await expect(
      deliver('twake.space.updated', {
        ...space,
        name: 'From the future',
        timestamp: new Date(Date.UTC(2100, 0, 1)).toISOString()
      })
    ).rejects.toThrow(MalformedEventError)

    await deliver('twake.space.updated', {
      ...space,
      name: 'Now',
      timestamp: new Date().toISOString()
    })

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({
        project: expect.objectContaining({ name: 'Now' }) as object
      })
    ])
  })

  it('applies events with the same timestamp in the order they arrive', async () => {
    const admin = aUser()
    const other = aUser({ organizationId: admin.organizationId })
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    })

    await deliver('twake.space.member.added', {
      ...space,
      members: [member(other, 'viewer')],
      timestamp: at(5)
    })
    await deliver('twake.space.member.role.changed', {
      ...space,
      members: [member(other, 'editor')],
      timestamp: at(5)
    })

    expect(await spaceBoards(other)).toEqual([
      expect.objectContaining({ role: 'editor' })
    ])
  })

  it('publishes the project again on a late twake.space.created', async () => {
    const admin = aUser()
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    const created = {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    }
    await deliver('twake.space.created', created)
    await deliver('twake.space.member.role.changed', {
      ...space,
      members: [member(admin, 'viewer')],
      timestamp: at(10)
    })

    await deliver('twake.space.created', created)

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({ role: 'viewer' })
    ])
    const queued = await db
      .select({ event: outbox.event })
      .from(outbox)
      .where(raw`${outbox.event} -> 'data' ->> 'space_id' = ${space.id}`)
    expect(queued).toHaveLength(2)
  })

  it('drops a space event without a timestamp', async () => {
    const handler = routes.get('twake.space.updated')
    const event: PlatformEvent = {
      routingKey: 'twake.space.updated',
      messageId: randomUUID(),
      body: { organizationId: 'org', id: randomUUID(), name: 'Ops' }
    }

    await expect(
      db.transaction(tx => handler?.(event, tx, quiet) ?? Promise.resolve())
    ).rejects.toThrow(MalformedEventError)
  })
})

describe('concurrent space events', () => {
  it('apply one at a time per space, in timestamp order', async () => {
    const admin = aUser()
    const other = aUser({ organizationId: admin.organizationId })
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    })
    const newer = deliverHeld('twake.space.member.added', {
      ...space,
      members: [member(other, 'editor')],
      timestamp: at(20)
    })
    await newer.ready

    const older = deliver('twake.space.member.added', {
      ...space,
      members: [member(other, 'viewer')],
      timestamp: at(10)
    })
    expect(await settled(older)).toBe(false)
    newer.release()
    await Promise.all([newer.done, older])

    expect(await spaceBoards(other)).toEqual([
      expect.objectContaining({ role: 'editor' })
    ])
  })

  it('of different spaces do not wait for each other', async () => {
    const admin = aUser()
    const busy = { organizationId: admin.organizationId, id: randomUUID() }
    const free = { organizationId: admin.organizationId, id: randomUUID() }
    for (const space of [busy, free]) {
      await deliver('twake.space.created', {
        ...space,
        name: 'Ops',
        members: [member(admin, 'admin')],
        timestamp: at(0)
      })
    }
    const held = deliverHeld('twake.space.updated', {
      ...busy,
      name: 'Busy',
      timestamp: at(10)
    })
    await held.ready

    try {
      expect(
        await settled(
          deliver('twake.space.updated', {
            ...free,
            name: 'Free',
            timestamp: at(10)
          })
        )
      ).toBe(true)
    } finally {
      held.release()
      await held.done
    }
  })

  it('create a space once when its creation arrives twice at the same time', async () => {
    const admin = aUser()
    const created = {
      organizationId: admin.organizationId,
      id: randomUUID(),
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(0)
    }
    const first = deliverHeld('twake.space.created', created)
    await first.ready

    const second = deliver('twake.space.created', created)
    expect(await settled(second)).toBe(false)
    first.release()
    await Promise.all([first.done, second])

    expect(await spaceBoards(admin)).toHaveLength(1)
  })

  it('wait for a deletion of their project in flight, then add no one', async () => {
    const admin = aUser()
    const late = aUser({ organizationId: admin.organizationId })
    const { space } = await aSpaceWithATask(admin, [])
    const [board] = await spaceBoards(admin)
    const projectId = board?.project.id ?? ''
    let release = () => {}
    const released = new Promise<void>(resolve => (release = resolve))
    let deleting = () => {}
    const deleted = new Promise<void>(resolve => (deleting = resolve))
    const deletion = db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      await tx
        .update(projects)
        .set({ deletedAt: new Date() })
        .where(eq(projects.id, projectId))
      deleting()
      await released
    })
    await deleted

    const added = deliver('twake.space.member.added', {
      ...space,
      members: [member(late, 'editor')]
    })
    expect(await settled(added)).toBe(false)
    release()
    await Promise.all([deletion, added])

    const members = await db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return tx
        .select({ userId: projectMembers.userId })
        .from(projectMembers)
        .where(eq(projectMembers.projectId, projectId))
    })
    expect(members).toEqual([{ userId: admin.userId }])
  })

  it('unassign a removed member whose assignment was in flight', async () => {
    const admin = aUser()
    const leaving = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [])
    await deliver('twake.space.member.added', {
      ...space,
      members: [member(leaving, 'editor')]
    })
    const task = await firstTaskOf(admin, boardId)
    let release = () => {}
    const released = new Promise<void>(resolve => (release = resolve))
    let assigning = () => {}
    const assigned = new Promise<void>(resolve => (assigning = resolve))
    const assignment = db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      await bumpBoard(tx, boardId)
      await tx.insert(taskAssignees).values({
        taskId: task.id,
        organizationId: space.organizationId,
        userId: leaving.userId
      })
      assigning()
      await released
    })
    await Promise.race([assigned, assignment])

    const removal = deliver('twake.space.member.removed', {
      ...space,
      members: [{ uuid: leaving.userId }]
    })
    expect(await settled(removal)).toBe(false)
    release()
    await Promise.all([assignment, removal])

    const rows = await db.transaction(async tx => {
      await asOrganization(tx, space.organizationId)
      return tx
        .select({ userId: taskAssignees.userId })
        .from(taskAssignees)
        .where(eq(taskAssignees.taskId, task.id))
    })
    expect(rows).toEqual([{ userId: admin.userId }])
  })
})

describe('twake.space.synced', () => {
  it('creates a space it never heard of, with its members, and publishes its project', async () => {
    const admin = aUser()
    const viewer = aUser({ organizationId: admin.organizationId })
    const space = { organizationId: admin.organizationId, id: randomUUID() }

    await deliver('twake.space.synced', {
      ...space,
      name: 'Roadmap',
      members: [member(admin, 'admin'), member(viewer, 'viewer')],
      groups: []
    })

    const boards = await spaceBoards(admin)
    expect(boards).toEqual([
      expect.objectContaining({ name: 'Roadmap', role: 'admin' })
    ])
    expect(await spaceBoards(viewer)).toEqual([
      expect.objectContaining({ role: 'viewer' })
    ])
    const queued = await db
      .select({ event: outbox.event })
      .from(outbox)
      .where(raw`${outbox.event} -> 'data' ->> 'space_id' = ${space.id}`)
    expect(queued).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          data: {
            space_id: space.id,
            resource: { kind: 'project', id: boards[0]?.project.id }
          }
        }) as object
      })
    ])
  })

  it('makes the project match the space: name, roles, and who left', async () => {
    const admin = aUser()
    const leaver = aUser({ organizationId: admin.organizationId })
    const promoted = aUser({ organizationId: admin.organizationId })
    const joiner = aUser({ organizationId: admin.organizationId })
    const { space, assignees } = await aSpaceWithATask(admin, [
      leaver,
      promoted
    ])

    await deliver('twake.space.synced', {
      ...space,
      name: 'Operations',
      members: [
        member(admin, 'admin'),
        member(promoted, 'admin'),
        member(joiner, 'viewer')
      ],
      groups: []
    })

    expect(await spaceBoards(leaver)).toEqual([])
    expect(await spaceBoards(promoted)).toEqual([
      expect.objectContaining({ role: 'admin' })
    ])
    expect(await spaceBoards(joiner)).toEqual([
      expect.objectContaining({ role: 'viewer' })
    ])
    expect(await assignees()).toEqual(
      expect.arrayContaining([admin.userId, promoted.userId])
    )
    expect(await assignees()).not.toContain(leaver.userId)
    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({
        project: expect.objectContaining({ name: 'Operations' }) as object
      })
    ])
  })

  it('stops the members a snapshot drops following, and a replay changes nothing', async () => {
    const admin = aUser()
    const leaver = aUser({ organizationId: admin.organizationId })
    const { space, boardId } = await aSpaceWithATask(admin, [leaver])
    const task = await firstTaskOf(admin, boardId)
    expect(await followersOf(db, admin, task.id)).toContain(leaver.userId)
    const snapshot = {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      groups: []
    }

    await deliver('twake.space.synced', snapshot)
    await deliver('twake.space.synced', snapshot)

    expect(await followersOf(db, admin, task.id)).toEqual([admin.userId])
  })

  it('keeps a member the snapshot lists without a uuid', async () => {
    const admin = aUser()
    const editor = aUser({ organizationId: admin.organizationId })
    const { space } = await aSpaceWithATask(admin, [editor])

    await deliver('twake.space.synced', {
      ...space,
      name: 'Ops',
      members: [
        { email: admin.email, role: 'admin' },
        { email: editor.email, role: 'editor' }
      ],
      groups: []
    })

    expect(await spaceBoards(admin)).toHaveLength(1)
    expect(await spaceBoards(editor)).toHaveLength(1)
  })

  it('ignores a snapshot older than the last event of the space', async () => {
    const admin = aUser()
    const space = { organizationId: admin.organizationId, id: randomUUID() }
    await deliver('twake.space.created', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      timestamp: at(30)
    })

    await deliver('twake.space.synced', {
      ...space,
      name: 'Stale',
      members: [],
      groups: [],
      timestamp: at(10)
    })

    expect(await spaceBoards(admin)).toEqual([
      expect.objectContaining({ role: 'admin' })
    ])
  })

  it('leaves a deleted space deleted', async () => {
    const admin = aUser()
    const { space } = await aSpaceWithATask(admin, [])
    await deliver('twake.space.deleted', { ...space, timestamp: at(0) })

    await deliver('twake.space.synced', {
      ...space,
      name: 'Ops',
      members: [member(admin, 'admin')],
      groups: []
    })

    expect(await spaceBoards(admin)).toEqual([])
  })
})

describe('twake.space.sync.completed', () => {
  it('deletes the spaces of the organization it does not list, except newer ones', async () => {
    const listedAdmin = aUser()
    const goneAdmin = aUser({ organizationId: listedAdmin.organizationId })
    const newerAdmin = aUser({ organizationId: listedAdmin.organizationId })
    const elsewhere = aUser()
    const listed = await aSpaceWithATask(listedAdmin, [])
    const gone = await aSpaceWithATask(goneAdmin, [])
    const newer = await aSpaceWithATask(newerAdmin, [])
    await aSpaceWithATask(elsewhere, [])
    await deliver('twake.space.updated', {
      ...newer.space,
      name: 'Newer',
      timestamp: new Date(Date.now() + 60_000).toISOString()
    })

    await deliver('twake.space.sync.completed', {
      organizationId: listedAdmin.organizationId,
      spaceIds: [listed.space.id]
    })

    expect(await spaceBoards(goneAdmin)).toEqual([])
    expect(await spaceBoards(listedAdmin)).toHaveLength(1)
    expect(await spaceBoards(newerAdmin)).toHaveLength(1)
    expect(await spaceBoards(elsewhere)).toHaveLength(1)
    const [job] = await db
      .select()
      .from(jobs)
      .where(eq(jobs.key, `${PURGE_SPACE_JOB}:${gone.space.id}`))
    expect(job).toBeDefined()
  })

  it('deletes every space of an organization that has none left', async () => {
    const admin = aUser()
    await aSpaceWithATask(admin, [])

    await deliver('twake.space.sync.completed', {
      organizationId: admin.organizationId,
      spaceIds: []
    })

    expect(await spaceBoards(admin)).toEqual([])
  })
})

describe('knowsAnySpace', () => {
  it('sees spaces of any organization', async () => {
    const admin = aUser()
    await aSpaceWithATask(admin, [])

    expect(await knowsAnySpace(db)).toBe(true)
  })
})
