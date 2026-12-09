import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { sql as drizzleSql } from 'drizzle-orm'
import { createDb, inTenant } from '../../infra/db.ts'
import {
  aB2cUser,
  aUser,
  joinBoard,
  startApp,
  type TestUser
} from '../../testing/app.ts'

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

interface Linked {
  taskId: string
  task: { key: string; boardName: string; done: boolean } | null
}

async function aBoard(owner: TestUser, keyPrefix: string, projectId?: string) {
  const { id: board, project } = (
    await api
      .as(owner)
      .post('/boards', { name: `Board ${keyPrefix}`, keyPrefix, projectId })
  ).json<{ id: string; project: { id: string } }>()
  const task = async (title: string) => {
    const id = (
      await api
        .as(owner)
        .post(`/boards/${board}/tasks`, { sectionId: null, title })
    ).json<{ id: string }>().id
    return { id, at: `/boards/${board}/tasks/${id}` }
  }
  return { id: board, projectId: project.id, task }
}

const linksOf = async (user: TestUser, at: string) =>
  (await api.as(user).get(`${at}/links`)).json<{
    blockedBy: Linked[]
    blocks: Linked[]
  }>()

const blockersOn = async (user: TestUser, boardId: string, taskId: string) =>
  (await api.as(user).get(`/boards/${boardId}`))
    .json<{
      tasks: { id: string; blockers: ({ key: string } | null)[] }[]
    }>()
    .tasks.find(task => task.id === taskId)?.blockers

describe('task dependencies', () => {
  it('shows a link from both sides until the blocker is done', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'FEA')
    const venue = await board.task('Book the venue')
    const release = await board.task('Send the press release')

    expect(
      (
        await api
          .as(alice)
          .post(`${release.at}/links`, { kind: 'blockedBy', taskId: venue.id })
      ).statusCode
    ).toBe(204)

    expect((await linksOf(alice, venue.at)).blocks).toMatchObject([
      { taskId: release.id, task: { key: 'FEA-2', done: false } }
    ])
    expect(await blockersOn(alice, board.id, release.id)).toEqual([
      { key: 'FEA-1', title: 'Book the venue' }
    ])

    await api.as(alice).post(`${venue.at}/complete`, { state: 'completed' })

    expect(await blockersOn(alice, board.id, release.id)).toEqual([])
    expect((await linksOf(alice, release.at)).blockedBy).toMatchObject([
      { task: { key: 'FEA-1', done: true } }
    ])
  })

  it('tells the blocked task’s assignee once its last blocker is done', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'FEA')
    await joinBoard(db, alice, board.id, bob, 'editor')
    const venue = await board.task('Book the venue')
    const caterer = await board.task('Book the caterer')
    const release = await board.task('Send the press release')
    for (const blocker of [venue, caterer]) {
      await api
        .as(alice)
        .post(`${release.at}/links`, { kind: 'blockedBy', taskId: blocker.id })
    }
    await api
      .as(alice)
      .put(`${release.at}/assignees`, { userIds: [bob.userId] })
    const unblocked = async () =>
      (await api.as(bob).get('/notifications'))
        .json<{
          notifications: { change: { field: string; name: string } | null }[]
        }>()
        .notifications.filter(each => each.change?.field === 'unblocked')

    await api.as(alice).post(`${venue.at}/complete`, { state: 'completed' })
    expect(await unblocked()).toEqual([])

    await api.as(alice).post(`${caterer.at}/complete`, { state: 'canceled' })
    expect(await unblocked()).toMatchObject([
      { change: { field: 'unblocked', name: 'FEA-2' } }
    ])

    await api.as(alice).post(`${caterer.at}/complete`, { state: 'completed' })
    expect(await unblocked()).toHaveLength(1)
  })

  it('records adding and removing a link in the history of both tasks', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'FEA')
    const venue = await board.task('Book the venue')
    const release = await board.task('Send the press release')

    await api
      .as(alice)
      .post(`${venue.at}/links`, { kind: 'blocks', taskId: release.id })
    expect(
      (await api.as(alice).delete(`${release.at}/links/${venue.id}`)).statusCode
    ).toBe(204)

    const history = async (at: string) =>
      (await api.as(alice).get(`${at}/history`))
        .json<{ entries: { field: string; to: unknown; name: string }[] }>()
        .entries.filter(entry => entry.field !== 'created')
    expect(await history(release.at)).toMatchObject([
      { field: 'blockedBy', to: null, name: 'FEA-1' },
      { field: 'blockedBy', to: venue.id, name: 'FEA-1' }
    ])
    expect(await history(venue.at)).toMatchObject([
      { field: 'blocks', to: null, name: 'FEA-2' },
      { field: 'blocks', to: release.id, name: 'FEA-2' }
    ])
    expect(await linksOf(alice, venue.at)).toEqual({
      blockedBy: [],
      blocks: []
    })
  })

  it('refuses a link that makes a task block itself', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'FEA')
    const [first, second, third] = [
      await board.task('One'),
      await board.task('Two'),
      await board.task('Three')
    ]
    await api
      .as(alice)
      .post(`${second.at}/links`, { kind: 'blockedBy', taskId: first.id })
    await api
      .as(alice)
      .post(`${third.at}/links`, { kind: 'blockedBy', taskId: second.id })

    const cycle = await api
      .as(alice)
      .post(`${first.at}/links`, { kind: 'blockedBy', taskId: third.id })
    expect(cycle.statusCode).toBe(409)
    expect(cycle.json()).toMatchObject({ error: 'link_cycle' })
    expect(
      (
        await api
          .as(alice)
          .post(`${first.at}/links`, { kind: 'blocks', taskId: first.id })
      ).json()
    ).toMatchObject({ error: 'invalid_link' })
  })

  it('refuses one of two links added together on two boards that close a cycle', async () => {
    const alice = aUser()
    const front = await aBoard(alice, 'FRO')
    const back = await aBoard(alice, 'BAC')
    for (let round = 0; round < 10; round++) {
      const [x, y] = [await front.task('X'), await front.task('Y')]
      const [w, v] = [await back.task('W'), await back.task('V')]
      await api
        .as(alice)
        .post(`${y.at}/links`, { kind: 'blocks', taskId: w.id })
      await api
        .as(alice)
        .post(`${v.at}/links`, { kind: 'blocks', taskId: x.id })

      const answers = await Promise.all([
        api.as(alice).post(`${x.at}/links`, { kind: 'blocks', taskId: y.id }),
        api.as(alice).post(`${w.at}/links`, { kind: 'blocks', taskId: v.id })
      ])

      expect(answers.map(answer => answer.statusCode).sort()).toEqual([
        204, 409
      ])
    }
  })

  it('refuses a sub-task of the task', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'FEA')
    const parent = await board.task('Event')
    const child = (
      await api.as(alice).post(`/boards/${board.id}/tasks`, {
        parentId: parent.id,
        title: 'Venue'
      })
    ).json<{ id: string }>().id

    expect(
      (
        await api
          .as(alice)
          .post(`${parent.at}/links`, { kind: 'blockedBy', taskId: child })
      ).json()
    ).toMatchObject({ error: 'invalid_link' })
    expect(
      (
        await api.as(alice).post(`/boards/${board.id}/tasks/${child}/links`, {
          kind: 'blocks',
          taskId: parent.id
        })
      ).json()
    ).toMatchObject({ error: 'invalid_link' })
  })

  it('hides a task on a board the person cannot open', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const events = await aBoard(alice, 'FEA')
    const security = await aBoard(alice, 'SEC')
    await joinBoard(db, alice, events.id, bob, 'viewer')
    const review = await security.task('Security review')
    const deploy = await events.task('Deploy')
    await api
      .as(alice)
      .post(`${deploy.at}/links`, { kind: 'blockedBy', taskId: review.id })

    expect((await linksOf(alice, deploy.at)).blockedBy).toMatchObject([
      { task: { key: 'SEC-1', boardName: 'Board SEC' } }
    ])
    expect((await linksOf(bob, deploy.at)).blockedBy).toEqual([
      { taskId: review.id, task: null }
    ])
    expect(await blockersOn(bob, events.id, deploy.id)).toEqual([null])
  })

  it('lets a viewer see links but not change them', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'FEA')
    await joinBoard(db, alice, board.id, bob, 'viewer')
    const venue = await board.task('Book the venue')
    const release = await board.task('Send the press release')

    expect(
      (
        await api
          .as(bob)
          .post(`${release.at}/links`, { kind: 'blockedBy', taskId: venue.id })
      ).statusCode
    ).toBe(403)
  })

  it('reaches no task of another organization', async () => {
    const alice = aUser()
    const mallory = aUser()
    const mine = await (await aBoard(alice, 'FEA')).task('Mine')
    const theirs = await (await aBoard(mallory, 'OTH')).task('Theirs')

    expect(
      (
        await api
          .as(alice)
          .post(`${mine.at}/links`, { kind: 'blockedBy', taskId: theirs.id })
      ).statusCode
    ).toBe(404)
  })

  it('keeps links between two tasks of one project without an organization', async () => {
    const alice = aB2cUser()
    const board = await aBoard(alice, 'FEA')
    const task = await board.task('Plan')
    const sameProject = await board.task('Book')
    const other = await (await aBoard(alice, 'OTH')).task('Other')

    expect(
      (
        await api
          .as(alice)
          .post(`${task.at}/links`, { kind: 'blockedBy', taskId: other.id })
      ).json()
    ).toMatchObject({ error: 'invalid_link' })
    expect(
      (
        await api.as(alice).post(`${task.at}/links`, {
          kind: 'blockedBy',
          taskId: sameProject.id
        })
      ).statusCode
    ).toBe(204)
  })

  it('refuses a cycle through links of a project the person is not in, without an organization', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const events = await aBoard(alice, 'FEA')
    const venues = await aBoard(alice, 'VEN', events.projectId)
    await joinBoard(db, alice, events.id, bob, 'editor')
    const plan = await events.task('Plan')
    const [visit, book] = [
      await venues.task('Visit'),
      await venues.task('Book')
    ]
    const announce = await events.task('Announce')
    for (const [blocking, blocked] of [
      [plan, visit],
      [visit, book],
      [book, announce]
    ] as const) {
      await api
        .as(alice)
        .post(`${blocking.at}/links`, { kind: 'blocks', taskId: blocked.id })
    }
    const elsewhere = await aBoard(alice, 'OTH')
    await api
      .as(alice)
      .post(`/boards/${venues.id}/move`, { projectId: elsewhere.projectId })

    const cycle = await api
      .as(bob)
      .post(`${announce.at}/links`, { kind: 'blocks', taskId: plan.id })

    expect(cycle.json()).toMatchObject({ error: 'link_cycle' })
  })

  it('hides an archived task’s links until it is restored', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'FEA')
    const venue = await board.task('Book the venue')
    const release = await board.task('Send the press release')
    await api
      .as(alice)
      .post(`${release.at}/links`, { kind: 'blockedBy', taskId: venue.id })

    await api.as(alice).post(`${venue.at}/archive`, {})
    expect((await linksOf(alice, release.at)).blockedBy).toEqual([])
    expect(await blockersOn(alice, board.id, release.id)).toEqual([])

    await api.as(alice).post(`${venue.at}/restore`, {})
    expect((await linksOf(alice, release.at)).blockedBy).toHaveLength(1)
  })

  it('links tasks across two boards from both sides at once', async () => {
    const alice = aUser()
    const front = await aBoard(alice, 'FRO')
    const back = await aBoard(alice, 'BAC')

    for (let round = 0; round < 5; round++) {
      const page = await front.task('Build the page')
      const copy = await front.task('Write the copy')
      const endpoint = await back.task('Build the endpoint')
      const docs = await back.task('Document the endpoint')
      const links = await Promise.all([
        api
          .as(alice)
          .post(`${page.at}/links`, { kind: 'blockedBy', taskId: endpoint.id }),
        api
          .as(alice)
          .post(`${docs.at}/links`, { kind: 'blockedBy', taskId: copy.id })
      ])
      expect(links.map(link => link.statusCode)).toEqual([204, 204])
    }
  })

  it('locks the boards of a link in id order when the other task moves to a third board meanwhile', async () => {
    const alice = aUser()
    type Board = Awaited<ReturnType<typeof aBoard>>
    // The link must lock its own board first and wait for the other's, which
    // only happens in this id order.
    const [third, front, back] = [
      await aBoard(alice, 'THI'),
      await aBoard(alice, 'FRO'),
      await aBoard(alice, 'BAC')
    ].sort((a, b) => (a.id < b.id ? -1 : 1)) as [Board, Board, Board]
    const page = await front.task('Build the page')
    const endpoint = await back.task('Build the endpoint')
    const someoneWaits = (
      found: (lock: { pid: number; by: number[] }) => boolean
    ) =>
      expect
        .poll(async () =>
          (
            await sql<{ pid: number; by: number[] }[]>`
              select pid, pg_blocking_pids(pid) as by from pg_locks where not granted`
          ).some(found)
        )
        .toBe(true)
    const moveHolds = Promise.withResolvers<number>()
    const moveCommits = Promise.withResolvers<undefined>()
    const move = sql.begin(async tx => {
      await tx`select set_config('app.org_id', ${alice.organizationId ?? ''}, true)`
      await tx`select id from boards where id = ${back.id} for no key update`
      const [moved] = await tx<{ pid: number }[]>`
        update tasks set board_id = ${third.id}, number = 1000
        where id = ${endpoint.id} returning pg_backend_pid() as pid`
      moveHolds.resolve(moved?.pid ?? 0)
      await moveCommits.promise
    })

    const link = api
      .as(alice)
      .post(`${page.at}/links`, { kind: 'blockedBy', taskId: endpoint.id })
    const mover = await moveHolds.promise
    await someoneWaits(lock => lock.by.includes(mover))

    // The writer holds the third board and waits for the link's: a link that
    // locked the third board last would deadlock with it.
    const writerHolds = Promise.withResolvers<number>()
    const writer = sql.begin(async tx => {
      await tx`select set_config('app.org_id', ${alice.organizationId ?? ''}, true)`
      const [held] = await tx<{ pid: number }[]>`
        select pg_backend_pid() as pid from boards
        where id = ${third.id} for no key update`
      writerHolds.resolve(held?.pid ?? 0)
      await tx`select id from boards where id = ${front.id} for no key update`
    })
    const writing = await writerHolds.promise
    await someoneWaits(lock => lock.pid === writing)

    moveCommits.resolve(undefined)
    await move

    await expect(writer).resolves.toBeUndefined()
    expect((await link).statusCode).toBe(204)
  })

  it.each([
    ['waits for a board', 'boards'],
    ['waits inside the cycle check', 'tasks']
  ] as const)(
    'adds a link without an organization while another person’s link %s',
    async (_, table) => {
      const alice = aB2cUser()
      const bob = aB2cUser()
      const alices = await aBoard(alice, 'ALI')
      const [plan, book] = [
        await alices.task('Plan'),
        await alices.task('Book')
      ]
      const bobs = await aBoard(bob, 'BOB')
      const [draft, send] = [await bobs.task('Draft'), await bobs.task('Send')]
      const holds = Promise.withResolvers<number>()
      const release = Promise.withResolvers<undefined>()
      // Locking the task row stalls the insert of the link, whose foreign key
      // takes a share lock on it, once the link passed every check.
      const holder = inTenant(db, alice, async tx => {
        const [held] = await tx.execute<{ pid: number }>(
          table === 'boards'
            ? drizzleSql`select pg_backend_pid() as pid from boards where id = ${alices.id} for update`
            : drizzleSql`select pg_backend_pid() as pid from tasks where id = ${plan.id} for update`
        )
        holds.resolve(held?.pid ?? 0)
        await release.promise
      })
      const holderPid = await holds.promise
      const alicesLink = api
        .as(alice)
        .post(`${plan.at}/links`, { kind: 'blocks', taskId: book.id })
      await expect
        .poll(
          async () =>
            (
              await sql`select 1 from pg_locks
                where not granted and ${holderPid} = any(pg_blocking_pids(pid))`
            ).length
        )
        .toBeGreaterThan(0)

      const bobsLink = await Promise.race([
        api
          .as(bob)
          .post(`${draft.at}/links`, { kind: 'blocks', taskId: send.id })
          .then(answer => answer.statusCode),
        new Promise(resolve => setTimeout(resolve, 3000, 'still waiting'))
      ])
      release.resolve(undefined)
      await holder

      expect(bobsLink).toBe(204)
      expect((await alicesLink).statusCode).toBe(204)
    }
  )

  it('adds two links whose components a third link joined while they waited', async () => {
    const alice = aUser()
    const made = await Promise.all(
      ['ONE', 'TWO', 'TRI', 'FOR'].map(async prefix =>
        (await aBoard(alice, prefix)).task(`Task ${prefix}`)
      )
    )
    type Made = (typeof made)[number]
    const [a, c, d, e] = made.sort((one, two) =>
      one.id < two.id ? -1 : 1
    ) as [Made, Made, Made, Made]
    await api.as(alice).post(`${c.at}/links`, { kind: 'blocks', taskId: e.id })
    const waitingFor = async (pid: number) =>
      (
        await sql`select 1 from pg_locks
          where not granted and ${pid} = any(pg_blocking_pids(pid))`
      ).length
    const holds = Promise.withResolvers<number>()
    const release = Promise.withResolvers<undefined>()
    const joiner = sql.begin(async tx => {
      await tx`select set_config('app.org_id', ${alice.organizationId ?? ''}, true)`
      const [held] = await tx<{ pid: number }[]>`
        select pg_backend_pid() as pid,
          pg_advisory_xact_lock(hashtextextended('task_links:' || ${a.id}, 0)),
          pg_advisory_xact_lock(hashtextextended('task_links:' || ${d.id}, 0))`
      await tx`insert into task_links (blocking_task_id, blocked_task_id, org_id)
        values (${a.id}, ${d.id}, ${alice.organizationId ?? null})`
      holds.resolve(held?.pid ?? 0)
      await release.promise
    })
    const joinerPid = await holds.promise

    // The first holds the lock of c and waits for d's; the second waits for
    // a's, then for c's. Once a and d are joined, the first needs a's as well:
    // taking it while it keeps c's would deadlock with the second.
    const first = api
      .as(alice)
      .post(`${c.at}/links`, { kind: 'blocks', taskId: d.id })
    await expect.poll(() => waitingFor(joinerPid)).toBe(1)
    const second = api
      .as(alice)
      .post(`${a.at}/links`, { kind: 'blocks', taskId: e.id })
    await expect.poll(() => waitingFor(joinerPid)).toBe(2)
    release.resolve(undefined)
    await joiner

    expect((await first).statusCode).toBe(204)
    expect((await second).statusCode).toBe(204)
  })
})
