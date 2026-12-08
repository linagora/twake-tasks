import { readdirSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { fileURLToPath } from 'node:url'
import { eq, sql as statement, type SQL } from 'drizzle-orm'
import { afterAll, describe, expect, inject, it, vi } from 'vitest'
import {
  boardFavorites,
  boards,
  projectInvites,
  projectMembers,
  projects,
  sections,
  tasks,
  type Role
} from '../modules/boards/index.ts'
import { aB2cUser, aUser, type TestUser } from '../testing/app.ts'
import { PostgreSqlContainer } from '@testcontainers/postgresql'
import postgres from 'postgres'
import {
  afterCommit,
  asTenant,
  assertRowLevelSecurity,
  createDb,
  inTenant,
  isTransient,
  migrateDb,
  migrateLocked,
  pendingMigrations,
  shareTransaction,
  transientCause,
  type Tx
} from './db.ts'
import { createMetrics } from './metrics.ts'

const { sql, db } = createDb(inject('databaseUrl'))
const asOwner = createDb(inject('ownerDatabaseUrl'))

afterAll(async () => {
  await sql.end()
  await asOwner.sql.end()
})

function aProjectRow(owner: TestUser) {
  return {
    organizationId: owner.organizationId,
    name: 'Secret',
    createdBy: owner.userId
  }
}

async function aProjectOf(owner: TestUser) {
  return inTenant(db, owner, async tx => {
    const [project] = await tx
      .insert(projects)
      .values(aProjectRow(owner))
      .returning()
    if (!project) throw new Error('no project')
    await tx.insert(projectMembers).values({
      projectId: project.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      email: owner.email,
      role: 'admin'
    })
    const [board] = await tx
      .insert(boards)
      .values({
        projectId: project.id,
        organizationId: owner.organizationId,
        name: 'Secret',
        keyPrefix: 'SEC',
        createdBy: owner.userId
      })
      .returning()
    if (!board) throw new Error('no board')
    await tx.insert(sections).values({
      boardId: board.id,
      organizationId: owner.organizationId,
      name: 'To do',
      category: 'unstarted',
      position: 'a0'
    })
    return { projectId: project.id, boardId: board.id }
  })
}

const boardsSeenBy = (user: TestUser) =>
  inTenant(db, user, tx =>
    tx.select({ organizationId: boards.organizationId }).from(boards)
  )

const join = (
  projectId: string,
  user: TestUser,
  organizationId: string | null
) =>
  ({
    projectId,
    organizationId,
    userId: user.userId,
    email: user.email,
    role: 'viewer'
  }) as const

const invite = (
  projectId: string,
  invitee: TestUser,
  by: TestUser,
  role: Role
) => ({
  projectId,
  organizationId: by.organizationId,
  email: invitee.email,
  role,
  invitedBy: by.userId
})

describe('inTenant', () => {
  it('only shows the rows of the current organization', async () => {
    const acme = aUser()
    const globex = aUser()
    await aProjectOf(acme)
    await aProjectOf(aB2cUser())

    expect(await boardsSeenBy(globex)).toEqual([])
    expect(await boardsSeenBy(acme)).toEqual([
      { organizationId: acme.organizationId }
    ])
  })

  it('refuses to write a row for another organization', async () => {
    const acme = aUser()
    const globex = aUser()

    await expect(
      inTenant(db, acme, tx => tx.insert(projects).values(aProjectRow(globex)))
    ).rejects.toThrow()
    await expect(
      inTenant(db, aB2cUser(), tx =>
        tx.insert(projects).values(aProjectRow(acme))
      )
    ).rejects.toThrow()
  })

  it('keeps B2C users to the projects they belong to', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const { projectId, boardId } = await aProjectOf(alice)

    expect(await boardsSeenBy(alice)).toEqual([{ organizationId: null }])
    expect(await boardsSeenBy(bob)).toEqual([])
    expect(await inTenant(db, bob, tx => tx.select().from(projects))).toEqual(
      []
    )
    expect(
      await inTenant(db, bob, tx =>
        tx.select().from(sections).where(eq(sections.boardId, boardId))
      )
    ).toEqual([])
    await expect(
      inTenant(db, bob, tx =>
        tx.insert(projectMembers).values(join(projectId, bob, null))
      )
    ).rejects.toThrow()
  })

  it('shows a shared B2C project to its members', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const { projectId } = await aProjectOf(alice)
    await inTenant(db, alice, tx =>
      tx.insert(projectMembers).values(join(projectId, bob, null))
    )

    expect(await boardsSeenBy(bob)).toEqual([{ organizationId: null }])
    expect(
      await inTenant(db, bob, tx =>
        tx
          .select({ email: projectMembers.email })
          .from(projectMembers)
          .where(eq(projectMembers.projectId, projectId))
      )
    ).toHaveLength(2)
  })

  it('keeps each person’s favorites to themselves', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const { projectId, boardId } = await aProjectOf(alice)
    const favorite = (user: TestUser) => ({
      boardId,
      organizationId: alice.organizationId,
      userId: user.userId
    })
    await inTenant(db, alice, async tx => {
      await tx
        .insert(projectMembers)
        .values(join(projectId, bob, alice.organizationId))
      await tx.insert(boardFavorites).values(favorite(alice))
    })

    expect(
      await inTenant(db, bob, tx => tx.select().from(boardFavorites))
    ).toEqual([])
    await expect(
      inTenant(db, bob, tx => tx.insert(boardFavorites).values(favorite(alice)))
    ).rejects.toThrow()
  })
})

describe('B2C invites', () => {
  const INSUFFICIENT_PRIVILEGE = '42501'

  it('refuses an invite to one’s own email on a project one cannot see', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const { projectId } = await aProjectOf(alice)

    await expect(
      inTenant(db, bob, tx =>
        tx.insert(projectInvites).values(invite(projectId, bob, bob, 'admin'))
      )
    ).rejects.toHaveProperty('cause.code', INSUFFICIENT_PRIVILEGE)
  })

  it('refuses to let the invitee raise the role of their invite', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const { projectId } = await aProjectOf(alice)
    await inTenant(db, alice, tx =>
      tx.insert(projectInvites).values(invite(projectId, bob, alice, 'viewer'))
    )

    await expect(
      inTenant(db, bob, tx =>
        tx
          .update(projectInvites)
          .set({ role: 'admin' })
          .where(eq(projectInvites.projectId, projectId))
      )
    ).rejects.toHaveProperty('cause.code', INSUFFICIENT_PRIVILEGE)
  })

  it('lets the invitee claim an invite to a project they cannot see yet', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const { projectId } = await aProjectOf(alice)
    await inTenant(db, alice, tx =>
      tx.insert(projectInvites).values(invite(projectId, bob, alice, 'viewer'))
    )
    expect(await boardsSeenBy(bob)).toEqual([])

    await inTenant(db, bob, tx =>
      tx.execute(statement`select app_claim_invites()`)
    )

    expect(await boardsSeenBy(bob)).toEqual([{ organizationId: null }])
    expect(
      await inTenant(db, bob, tx =>
        tx
          .select({ userId: projectMembers.userId, role: projectMembers.role })
          .from(projectMembers)
          .where(eq(projectMembers.projectId, projectId))
      )
    ).toContainEqual({ userId: bob.userId, role: 'viewer' })
  })
})

describe('tenant foreign keys', () => {
  const FOREIGN_KEY_VIOLATION = '23503'
  const stray: Record<
    string,
    (ids: { projectId: string; boardId: string; taskId: string }) => SQL
  > = {
    project_members: ({ projectId }) =>
      statement`insert into project_members (project_id, org_id, user_id, email, role)
         values (${projectId}, null, uuidv7(), 'stray@example.com', 'viewer')`,
    boards: ({ projectId }) =>
      statement`insert into boards (project_id, org_id, name, key_prefix, created_by)
         values (${projectId}, null, 'Stray', 'STRAY', uuidv7())`,
    labels: ({ projectId }) =>
      statement`insert into labels (project_id, org_id, name)
         values (${projectId}, null, 'Stray')`,
    sections: ({ boardId }) =>
      statement`insert into sections (board_id, org_id, name, category, position)
         values (${boardId}, null, 'Stray', 'unstarted', 'z0')`,
    tasks: ({ boardId }) =>
      statement`insert into tasks (board_id, org_id, number, title, position, created_by)
         values (${boardId}, null, 99, 'Stray', 'z0', uuidv7())`,
    board_favorites: ({ boardId }) =>
      statement`insert into board_favorites (board_id, org_id, user_id)
         values (${boardId}, null, uuidv7())`,
    task_assignees: ({ taskId }) =>
      statement`insert into task_assignees (task_id, org_id, user_id)
         values (${taskId}, null, uuidv7())`
  }

  // Row level security already refuses these, so the owner lifts it to reach
  // the keys.
  it.each(Object.entries(stray))(
    'refuses a B2C row in %s on an organization project',
    async (table, insert) => {
      const owner = aUser()
      const { projectId, boardId } = await aProjectOf(owner)
      const [task] = await inTenant(db, owner, tx =>
        tx
          .insert(tasks)
          .values({
            boardId,
            organizationId: owner.organizationId,
            number: 1,
            title: 'Logo',
            position: 'a0',
            createdBy: owner.userId
          })
          .returning({ id: tasks.id })
      )

      await expect(
        asOwner.db.transaction(async tx => {
          await tx.execute(
            statement`alter table ${statement.identifier(table)} no force row level security`
          )
          await tx.execute(
            insert({ projectId, boardId, taskId: task?.id ?? '' })
          )
          tx.rollback()
        })
      ).rejects.toHaveProperty('cause.code', FOREIGN_KEY_VIOLATION)
    }
  )
})

describe('assertRowLevelSecurity', () => {
  it('accepts the app role, which is not a superuser and owns no table', async () => {
    const warn = vi.fn()

    await expect(assertRowLevelSecurity(sql, { warn })).resolves.toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
  })

  it('warns about a role that owns the tables', async () => {
    const warn = vi.fn()

    await assertRowLevelSecurity(asOwner.sql, { warn })

    expect(warn).toHaveBeenCalledWith(
      { tables: expect.arrayContaining(['tasks']) as string[] },
      expect.stringContaining('owns tables')
    )
  })

  it('leaves the app role unable to lift row level security', async () => {
    await expect(
      sql`alter table tasks no force row level security`
    ).rejects.toHaveProperty('code', '42501')
  })

  it('forces row level security wherever it is enabled', async () => {
    const unforced = await sql`
      select relname from pg_class
      where relnamespace = 'public'::regnamespace
        and relrowsecurity and not relforcerowsecurity`

    expect(unforced).toEqual([])
  })
})

describe('afterCommit', () => {
  it('runs once the transaction commits, keeping a savepoint only if it is released', async () => {
    const ran: string[] = []
    const rollBack = () => Promise.reject(new Error('rolled back'))

    await db
      .transaction(tx => {
        afterCommit(tx, () => ran.push('rolled back'))
        return rollBack()
      })
      .catch(() => undefined)
    await db.transaction(async tx => {
      afterCommit(tx, () => ran.push('committed'))
      await tx.transaction(savepoint => {
        afterCommit(savepoint, () => ran.push('released'))
        return Promise.resolve()
      })
      await tx
        .transaction(savepoint => {
          afterCommit(savepoint, () => ran.push('savepoint rolled back'))
          return rollBack()
        })
        .catch(() => undefined)
      expect(ran).toEqual([])
    })

    expect(ran).toEqual(['committed', 'released'])
  })

  it('logs a hook that throws, and still runs the next ones', async () => {
    const log = { error: vi.fn() }
    const logged = createDb(inject('databaseUrl'), log)
    const ran: string[] = []

    try {
      await expect(
        logged.db.transaction(tx => {
          afterCommit(tx, () => {
            throw new Error('hook failed')
          })
          afterCommit(tx, () => ran.push('next'))
          return Promise.resolve('committed')
        })
      ).resolves.toBe('committed')
    } finally {
      await logged.sql.end()
    }

    expect(ran).toEqual(['next'])
    expect(log.error).toHaveBeenCalledOnce()
  })
})

describe('shareTransaction', () => {
  const transactionOf = (user: TestUser) =>
    inTenant(db, user, async tx => {
      const [row] = await tx.execute<{ id: string }>(
        statement`select txid_current()::text as id`
      )
      return row?.id
    })

  it('runs every transaction of the identity in one', async () => {
    const alice = aUser()
    const bob = aUser()

    const [first, second, other] = await shareTransaction(db, alice, () =>
      Promise.all([
        transactionOf(alice),
        transactionOf(alice),
        transactionOf(bob)
      ])
    )

    expect(first).toBeDefined()
    expect(second).toBe(first)
    expect(other).not.toBe(first)
  })

  it('rolls back what ran before a failure, even a caught one', async () => {
    const alice = aUser()

    const answer = await shareTransaction(db, alice, async () => {
      await aProjectOf(alice)
      await inTenant(db, alice, () =>
        Promise.reject(new Error('refused'))
      ).catch(() => undefined)
      return 'refused'
    })

    expect(answer).toBe('refused')
    expect(await boardsSeenBy(alice)).toEqual([])
  })

  it('gives work still running once it returns a transaction of its own', async () => {
    const alice = aUser()
    let later: Promise<string | undefined> | undefined

    const shared = await shareTransaction(db, alice, () => {
      later = new Promise(resolve => setTimeout(resolve, 10)).then(() =>
        transactionOf(alice)
      )
      return transactionOf(alice)
    })

    expect(await later).not.toBe(shared)
  })
})

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      isTransient(error) ? 'transient' : `other: ${String(error)}`
  )

describe('the statement timeout of requests', () => {
  const bounded = createDb(inject('databaseUrl'), console, {
    statementTimeoutMs: 200
  })
  const sleep = (seconds: number) => (tx: Tx) =>
    tx.execute(statement`select pg_sleep(${seconds})`)

  afterAll(async () => {
    await bounded.sql.end()
  })

  it('cancels a statement of a request that runs too long', async () => {
    expect(await codeOf(inTenant(bounded.db, aUser(), sleep(1)))).toBe(
      'transient'
    )
  })

  it('leaves the work of no one unbounded, such as jobs and events', async () => {
    expect(await codeOf(bounded.db.transaction(sleep(0.5)))).toBe('done')
    expect(
      await codeOf(
        bounded.db.transaction(async tx => {
          await asTenant(tx, aUser())
          return sleep(0.5)(tx)
        })
      )
    ).toBe('done')
  })

  it('is off unless asked for', async () => {
    expect(await codeOf(inTenant(db, aUser(), sleep(0.5)))).toBe('done')
  })
})

describe('a tenant transaction', () => {
  it('compiles no statement with JIT', async () => {
    const jit = await inTenant(db, aUser(), async tx => {
      const [row] = await tx.execute<{ jit: string }>(statement`show jit`)
      return row?.jit
    })
    expect(jit).toBe('off')
  })
})

describe('a request while the database does not answer', () => {
  // Accepts connections and never answers, like a load balancer with no
  // server behind it, or a frozen server.
  const silent = createServer(() => undefined)
  const held: Socket[] = []
  silent.on('connection', socket => held.push(socket))
  const listening = new Promise<void>(resolve =>
    silent.listen(0, '127.0.0.1', resolve)
  )
  const urlOfSilent = async () => {
    await listening
    const { port } = silent.address() as AddressInfo
    return `postgres://tasks:tasks@127.0.0.1:${String(port)}/tasks`
  }
  const noWork = () => Promise.resolve()

  afterAll(async () => {
    for (const socket of held) socket.destroy()
    await new Promise(resolve => silent.close(resolve))
  })

  it('fails as transient once the connect timeout passes', async () => {
    const unreachable = createDb(await urlOfSilent(), console, {
      connectTimeoutMs: 300
    })
    try {
      const started = performance.now()
      expect(await codeOf(inTenant(unreachable.db, aUser(), noWork))).toBe(
        'transient'
      )
      expect(performance.now() - started).toBeLessThan(2000)
    } finally {
      await unreachable.sql.end({ timeout: 0 })
    }
  })

  it('blames the connection, not the pool, when no transaction holds the pool', async () => {
    const metrics = createMetrics()
    const unreachable = createDb(await urlOfSilent(), console, {
      poolMax: 1,
      connectTimeoutMs: 300,
      metrics
    })
    try {
      const error = await inTenant(unreachable.db, aUser(), noWork).catch(
        (caught: unknown) => caught
      )

      expect(transientCause(error)).toBe('connection')
      expect(await metrics.registry.metrics()).toContain(
        'db_transactions_refused_total{reason="connection"} 1'
      )
    } finally {
      await unreachable.sql.end({ timeout: 0 })
    }
  })

  it('bounds the requests queued for a connection by the same timeout', async () => {
    const unreachable = createDb(await urlOfSilent(), console, {
      poolMax: 1,
      connectTimeoutMs: 300
    })
    try {
      const started = performance.now()
      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () =>
          codeOf(inTenant(unreachable.db, aUser(), noWork))
        )
      )
      expect(outcomes).toEqual(Array(5).fill('transient'))
      expect(performance.now() - started).toBeLessThan(1000)
    } finally {
      await unreachable.sql.end({ timeout: 0 })
    }
  })

  it('does not run a request it gave up on once a connection frees', async () => {
    const saturated = createDb(inject('databaseUrl'), console, {
      poolMax: 1,
      connectTimeoutMs: 300
    })
    let ran = false
    try {
      const holding = inTenant(saturated.db, aUser(), tx =>
        tx.execute(statement`select pg_sleep(0.6)`)
      )
      expect(
        await codeOf(
          inTenant(saturated.db, aUser(), () => {
            ran = true
            return Promise.resolve()
          })
        )
      ).toBe('transient')
      await holding
      await saturated.db.execute(statement`select 1`)
      expect(ran).toBe(false)
    } finally {
      await saturated.sql.end()
    }
  })
})

describe('the pool metrics of requests', () => {
  it('times the wait of a request that got a connection, and counts one that gave up', async () => {
    const metrics = createMetrics()
    const saturated = createDb(inject('databaseUrl'), console, {
      poolMax: 1,
      connectTimeoutMs: 300,
      metrics
    })
    const scrape = () => metrics.registry.metrics()
    try {
      const holding = inTenant(saturated.db, aUser(), tx =>
        tx.execute(statement`select pg_sleep(0.6)`)
      )
      const refused = inTenant(saturated.db, aUser(), () => Promise.resolve())
      expect(await scrape()).toContain('db_transactions_waiting 2')
      const error = await refused.catch((caught: unknown) => caught)
      await holding

      expect(transientCause(error)).toBe('pool_wait')
      await vi.waitFor(async () => {
        expect(await scrape()).toContain('db_transactions_waiting 0')
      })
      const scraped = await scrape()
      expect(scraped).toContain(
        'db_transactions_refused_total{reason="pool_wait"} 1'
      )
      expect(scraped).toContain('db_transaction_wait_seconds_count 1')
    } finally {
      await saturated.sql.end()
    }
  })
})

describe('isTransient', () => {
  const failure = (work: Promise<unknown>) =>
    work.then(
      () => {
        throw new Error('expected a failure')
      },
      (error: unknown) => error
    )
  const raise = (code: string) =>
    failure(
      db.execute(
        statement.raw(
          `do $$ begin raise exception 'boom' using errcode = '${code}'; end $$`
        )
      )
    )

  it('holds for a database that cannot be reached', async () => {
    const down = createDb('postgres://app:app@127.0.0.1:1/tasks')
    try {
      expect(
        transientCause(await failure(down.db.execute(statement`select 1`)))
      ).toBe('connection')
    } finally {
      await down.sql.end()
    }
  })

  it.each([
    ['40001', 'conflict'],
    ['40P01', 'conflict'],
    ['55P03', 'conflict'],
    ['57014', 'statement_timeout'],
    ['57P01', 'connection'],
    ['53300', 'resources'],
    ['08006', 'connection']
  ])('holds for SQLSTATE %s, as a %s', async (code, cause) => {
    const error = await raise(code)
    expect(isTransient(error)).toBe(true)
    expect(transientCause(error)).toBe(cause)
  })

  it.each(['23505', '22P02', 'P0001'])(
    'does not hold for SQLSTATE %s',
    async code => {
      expect(isTransient(await raise(code))).toBe(false)
    }
  )

  it('does not hold for a plain error', () => {
    expect(isTransient(new Error('bug'))).toBe(false)
  })
})

async function anEmptyDatabase(image: string) {
  const container = await new PostgreSqlContainer(image).start()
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
  return { container, url: url.toString() }
}

describe('migrateDb', () => {
  it('migrates a Postgres 16 database, whose rows still get v7 ids', async () => {
    const { container, url } = await anEmptyDatabase('postgres:16')
    const old = createDb(url)
    try {
      await migrateDb(old.db)
      const owner = aUser()
      const [first, second] = await inTenant(old.db, owner, tx =>
        tx
          .insert(projects)
          .values([aProjectRow(owner), aProjectRow(owner)])
          .returning({ id: projects.id })
      )

      expect(first?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/)
      expect(second?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/)
    } finally {
      await old.sql.end()
      await container.stop()
    }
  }, 120_000)
})

describe('migrateLocked', () => {
  it('lets replicas starting together migrate one after the other', async () => {
    const { container, url } = await anEmptyDatabase('postgres:18')
    const fresh = postgres(url, { max: 1 })
    try {
      await Promise.all([migrateLocked(url), migrateLocked(url)])

      const shipped = readdirSync(
        fileURLToPath(new URL('../../drizzle', import.meta.url)),
        { withFileTypes: true }
      ).filter(entry => entry.isDirectory())
      const [applied] = await fresh<{ count: number }[]>`
        select count(*)::int as count from drizzle.__drizzle_migrations`
      expect(applied?.count).toBe(shipped.length)
    } finally {
      await fresh.end()
      await container.stop()
    }
  }, 120_000)
})

describe('pendingMigrations', () => {
  it('lists the shipped migrations the database has not applied', async () => {
    const { container, url } = await anEmptyDatabase('postgres:18')
    const client = postgres(url, { max: 1, onnotice: () => undefined })
    try {
      const shipped = readdirSync(
        fileURLToPath(new URL('../../drizzle', import.meta.url))
      ).sort()
      const newest = shipped.at(-1)
      expect(await pendingMigrations(client)).toEqual(shipped)

      await migrateLocked(url)
      expect(await pendingMigrations(client)).toEqual([])

      await client`delete from drizzle.__drizzle_migrations where name = ${newest ?? ''}`
      expect(await pendingMigrations(client)).toEqual([newest])
    } finally {
      await client.end()
      await container.stop()
    }
  }, 120_000)
})
