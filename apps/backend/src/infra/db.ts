import { AsyncLocalStorage } from 'node:async_hooks'
import { fileURLToPath } from 'node:url'
import { sql, type SQL } from 'drizzle-orm'
import {
  customType,
  pgPolicy,
  text,
  timestamp,
  uuid,
  type AnyPgColumn
} from 'drizzle-orm/pg-core'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import type { Metrics } from './metrics.ts'
import { currentRequestId } from './requestId.ts'

export const timestamptz = (name: string) =>
  timestamp(name, { withTimezone: true })

export const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`)

// Fractional keys must compare byte by byte, whatever the database locale.
export const sortKey = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"'
})

export const organizationId = () => text('org_id')

// A foreign key holding a null is not checked, so rows reference their board's
// tenant through this column, which B2C rows fill too.
export const tenant = () =>
  text()
    .notNull()
    .generatedAlwaysAs(sql`coalesce(org_id, '')`)

const currentOrganization = sql`nullif(current_setting('app.org_id', true), '')`
export const currentUser = sql`nullif(current_setting('app.user_id', true), '')::uuid`

// B2C rows have no organization: a request without one only sees those, and
// only within `b2cScope`, since every B2C user shares the missing organization.
// It writes them within `b2cWriteScope`, which a table may narrow.
export function tenantPolicy(
  column: AnyPgColumn,
  b2cScope?: SQL,
  b2cWriteScope = b2cScope
) {
  const sameTenant = sql`${column} is not distinct from ${currentOrganization}`
  const scoped = (b2c: SQL | undefined) =>
    b2c ? sql`${sameTenant} and (${column} is not null or ${b2c})` : sameTenant
  return pgPolicy('tenant', {
    using: scoped(b2cScope),
    withCheck: scoped(b2cWriteScope)
  })
}

export function ownRows(userId: AnyPgColumn, orReach?: SQL) {
  const own = sql`${userId} = ${currentUser}`
  return pgPolicy('own', {
    as: 'restrictive',
    using: orReach ? sql`${own} or ${orReach}` : own,
    withCheck: own
  })
}

function connect(
  url: string,
  options: Pick<
    postgres.Options<never>,
    'max' | 'max_lifetime' | 'connect_timeout'
  > = {}
) {
  const client = postgres(url, { onnotice: () => undefined, ...options })
  return { sql: client, db: drizzle({ client }) }
}

export type Db = ReturnType<typeof connect>['db']
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Transaction = Db['transaction']

interface HookLog {
  error(object: object, message: string): void
}

const commitHooks = new WeakMap<Tx, (() => void)[]>()

// Drizzle has no commit hook. A savepoint hands its hooks to its transaction
// once it is released, so one that rolls back alone drops them. A hook that
// throws is only logged, since its transaction has committed.
function runHooksOnCommit(
  target: { transaction: Transaction },
  log: HookLog,
  outer?: (() => void)[]
) {
  const transaction = target.transaction.bind(target)
  target.transaction = (async (
    body: (tx: Tx) => Promise<unknown>,
    config?: Parameters<Transaction>[1]
  ) => {
    const hooks: (() => void)[] = []
    const result = await transaction(tx => {
      commitHooks.set(tx, hooks)
      runHooksOnCommit(tx, log, hooks)
      return body(tx)
    }, config)
    if (outer) outer.push(...hooks)
    else {
      for (const hook of hooks) {
        try {
          hook()
        } catch (error) {
          log.error({ err: error }, 'a commit hook failed')
        }
      }
    }
    return result
  }) as Transaction
}

interface RequestOptions {
  statementTimeoutMs?: number
  connectTimeoutMs?: number
  metrics?:
    | Pick<
        Metrics,
        'dbTransactionWait' | 'dbTransactionsRefused' | 'dbTransactionsWaiting'
      >
    | undefined
}

const requestOptions = new WeakMap<Db, RequestOptions>()

interface Pool {
  max: number
  running: number
}

const pools = new WeakMap<Db, Pool>()

// A transaction runs on a connection of its own, so a pool that runs as many
// as it has connections has none left.
function countRunning(db: Db, pool: Pool) {
  const transaction = db.transaction.bind(db)
  db.transaction = ((body, config) =>
    transaction(async tx => {
      pool.running += 1
      try {
        return await body(tx)
      } finally {
        pool.running -= 1
      }
    }, config)) as Transaction
}

// The statement timeout and the wait behind a busy pool bound the work of
// `inTenant` alone, which serves requests: jobs, events and migrations may
// legitimately run or wait longer. The connect timeout holds for every
// connection of the pool.
// No idle_in_transaction_session_timeout: postgres.js 3.4.9 rejects the
// transaction of a session the server ends, but the next query of its body
// writes to the closed socket and throws outside any promise, which ends the
// process.
export function createDb(
  url: string,
  log: HookLog = console,
  options: RequestOptions & { poolMax?: number } = {}
) {
  const { poolMax, ...forRequests } = options
  const { sql, db } = connect(url, {
    ...(poolMax === undefined ? {} : { max: poolMax }),
    ...(forRequests.connectTimeoutMs === undefined
      ? {}
      : { connect_timeout: forRequests.connectTimeoutMs / 1000 })
  })
  runHooksOnCommit(db, log)
  const pool = { max: sql.options.max, running: 0 }
  countRunning(db, pool)
  pools.set(db, pool)
  requestOptions.set(db, forRequests)
  return { sql, db }
}

/** Runs `hook` once the transaction commits, and never if it rolls back. */
export function afterCommit(tx: Tx, hook: () => void): void {
  const hooks = commitHooks.get(tx)
  if (!hooks) throw new Error('not in a transaction')
  hooks.push(hook)
}

// Socket errors from Node, and postgres.js's own connection errors.
const CONNECTION_ERRORS = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED'
])

// A pool with a connection to spare waited on connecting, not on the requests
// ahead of it.
class PoolWaitTimeout extends Error {
  readonly code = 'CONNECT_TIMEOUT'
  readonly poolFull: boolean

  constructor(message: string, poolFull: boolean) {
    super(message)
    this.poolFull = poolFull
  }
}

export type TransientCause =
  'pool_wait' | 'connection' | 'resources' | 'conflict' | 'statement_timeout'

function causeOfSqlState(code: string): TransientCause | undefined {
  // Connection exceptions, and the server shutting down.
  if (code.startsWith('08') || code.startsWith('57P0')) return 'connection'
  if (code.startsWith('53')) return 'resources'
  // Serialization failures, deadlocks and lock timeouts.
  if (['40001', '40P01', '55P03'].includes(code)) return 'conflict'
  if (code === '57014') return 'statement_timeout'
  return undefined
}

/** Why the work may succeed if tried again later, unchanged, if it may. */
export function transientCause(error: unknown): TransientCause | undefined {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof PoolWaitTimeout) {
      return cause.poolFull ? 'pool_wait' : 'connection'
    }
    const code = (cause as { code?: unknown }).code
    if (typeof code !== 'string') continue
    if (CONNECTION_ERRORS.has(code)) return 'connection'
    if (cause.name === 'PostgresError') return causeOfSqlState(code)
  }
  return undefined
}

export function isTransient(error: unknown): boolean {
  return transientCause(error) !== undefined
}

const UNIQUE_VIOLATION = '23505'

export function isUniqueViolation(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined
  return (
    cause instanceof postgres.PostgresError && cause.code === UNIQUE_VIOLATION
  )
}

interface TenantIdentity {
  organizationId: string | null
  userId: string
  email: string
  // A request's SSO session, refused once a back-channel logout revoked it.
  sessionId?: string
}

export class SessionRevoked extends Error {
  constructor() {
    super('the session is revoked')
  }
}

/** A person's role on a board, and whether its project is managed. */
export interface Standing {
  role: 'viewer' | 'editor' | 'admin'
  managed: boolean
}

// The standing the opening statement read, for the board the request names.
const openingStandings = new WeakMap<
  Tx,
  { boardId: string; standing: Standing | null }
>()

/**
 * The standing read with the transaction's opening statement, once: null when
 * the person has none, undefined when it was not read for this board.
 */
export function openingStanding(
  tx: Tx,
  boardId: string
): Standing | null | undefined {
  const read = openingStandings.get(tx)
  if (read?.boardId !== boardId) return undefined
  openingStandings.delete(tx)
  return read.standing
}

// The revocation lookup is part of the statement every transaction sends
// anyway, so a request checks its session without a round trip of its own.
// So is the person's standing on the board a request names: its policies run
// after the settings, which the select list sets first.
// The table is named as text: its schema imports this module. JIT is off:
// statements are not prepared, so Postgres compiled a large one again on each
// run, which took 2.8 s of the 2.9 s a board of 12,500 tasks cost.
export async function asTenant(
  tx: Tx,
  identity: TenantIdentity,
  statementTimeoutMs = 0,
  boardId?: string
) {
  const standing =
    boardId === undefined
      ? sql`null`
      : sql`(select json_build_object('role', m.role, 'managed', p.managed)
             from boards b
             join projects p on p.id = b.project_id and p.deleted_at is null
             join project_members m on m.project_id = p.id and m.user_id = ${identity.userId}
             where b.id = ${boardId} and b.deleted_at is null)`
  const revoked =
    identity.sessionId === undefined
      ? sql`false`
      : sql`exists (select 1 from oidc_revoked_sessions where sid = ${identity.sessionId})`
  const [row] = await tx.execute<{
    revoked: boolean
    standing: Standing | null
  }>(
    sql`select set_config('app.org_id', ${identity.organizationId ?? ''}, true),
               set_config('app.user_id', ${identity.userId}, true),
               set_config('app.user_email', ${identity.email}, true),
               set_config('app.request_id', ${currentRequestId() ?? ''}, true),
               set_config('statement_timeout', ${String(statementTimeoutMs)}, true),
               set_config('jit', 'off', true),
               ${revoked} as revoked,
               ${standing} as standing`
  )
  if (row?.revoked) throw new SessionRevoked()
  if (boardId !== undefined) {
    openingStandings.set(tx, { boardId, standing: row?.standing ?? null })
  }
}

// For work on behalf of no one, such as applying a platform event.
export async function asOrganization(tx: Tx, organizationId: string | null) {
  await tx.execute(
    sql`select set_config('app.org_id', ${organizationId ?? ''}, true),
               set_config('app.user_id', '', true),
               set_config('app.user_email', '', true)`
  )
}

interface Shared {
  db: Db
  identity: TenantIdentity
  tx: Tx
  open: boolean
  failed: boolean
}

const sharedTransactions = new AsyncLocalStorage<Shared>()

class RolledBack<T> extends Error {
  readonly value: T

  constructor(value: T) {
    super('rolled back')
    this.value = value
  }
}

// Every `inTenant` of the identity within `work` runs in this one transaction,
// so a read request pays for one BEGIN, set_config and COMMIT. A failure inside
// it, even a caught one, rolls the whole transaction back. There is no
// savepoint, so share only work that catches no database error.
export async function shareTransaction<T>(
  db: Db,
  identity: TenantIdentity,
  work: () => Promise<T>,
  boardId?: string
): Promise<T> {
  try {
    return await inTenant(
      db,
      identity,
      tx => {
        const shared: Shared = { db, identity, tx, open: true, failed: false }
        return sharedTransactions.run(shared, async () => {
          let value: T
          try {
            value = await work()
          } finally {
            // Closed before COMMIT is sent: work it left running takes its own
            // transactions.
            shared.open = false
          }
          if (shared.failed) throw new RolledBack(value)
          return value
        })
      },
      boardId
    )
  } catch (error) {
    if (error instanceof RolledBack) return error.value as T
    throw error
  }
}

// With a board, the opening statement reads the person's standing on it too.
export function inTenant<T>(
  db: Db,
  identity: TenantIdentity,
  work: (tx: Tx) => Promise<T>,
  boardId?: string
): Promise<T> {
  const shared = sharedTransactions.getStore()
  if (shared?.open && shared.db === db && shared.identity === identity) {
    return Promise.resolve(shared.tx)
      .then(work)
      .catch((error: unknown) => {
        shared.failed = true
        throw error
      })
  }
  const { statementTimeoutMs, connectTimeoutMs, metrics } =
    requestOptions.get(db) ?? {}
  // postgres.js queues a query while every connection is busy or connecting,
  // with no limit. A request that waited too long has been answered by the
  // time its transaction begins, so that transaction does nothing, but it
  // still waits in the queue until then.
  const queued = performance.now()
  let waiting = true
  const stopWaiting = () => {
    if (!waiting) return
    waiting = false
    metrics?.dbTransactionsWaiting.dec()
  }
  metrics?.dbTransactionsWaiting.inc()
  let timer: NodeJS.Timeout | undefined
  let refused: PoolWaitTimeout | undefined
  const waited =
    connectTimeoutMs === undefined
      ? undefined
      : new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const pool = pools.get(db)
            refused = new PoolWaitTimeout(
              `no database transaction began within ${String(connectTimeoutMs)} ms`,
              pool !== undefined && pool.running >= pool.max
            )
            metrics?.dbTransactionsRefused.inc({
              reason: refused.poolFull ? 'pool_wait' : 'connection'
            })
            reject(refused)
          }, connectTimeoutMs)
        })
  const done = db.transaction(async tx => {
    stopWaiting()
    clearTimeout(timer)
    if (refused) throw refused
    metrics?.dbTransactionWait.observe((performance.now() - queued) / 1000)
    await asTenant(tx, identity, statementTimeoutMs, boardId)
    return work(tx)
  })
  // A transaction that fails to connect never runs its callback.
  void done.then(stopWaiting, stopWaiting)
  if (!waited) return done
  return Promise.race([done, waited]).finally(() => {
    clearTimeout(timer)
  })
}

// The owner of a table can lift its row level security. Deployments that serve
// as the owner get a warning for one release before it becomes an error.
export async function assertRowLevelSecurity(
  client: postgres.Sql,
  log: { warn(object: object, message: string): void }
): Promise<void> {
  const [role] = await client<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
    select rolsuper, rolbypassrls from pg_roles where rolname = current_user`
  if (!role || role.rolsuper || role.rolbypassrls) {
    throw new Error(
      'The database role bypasses row level security: connect as a role without SUPERUSER and BYPASSRLS'
    )
  }
  const owned = await client<{ tablename: string }[]>`
    select tablename from pg_tables
    where schemaname = 'public'
      and pg_has_role(current_user, tableowner, 'MEMBER')`
  if (owned.length > 0) {
    log.warn(
      { tables: owned.map(row => row.tablename) },
      'the database role owns tables, so it can lift their row level security: serve as a role without ownership and migrate through DATABASE_MIGRATION_URL'
    )
  }
}

// Postgres has uuidv7() built in only from 18. Older servers get the same ids
// from this function: the millisecond time, then the random bits of a v4, with
// the version set to 7.
const uuidv7 = sql`
  create or replace function uuidv7() returns uuid language sql volatile as $$
    select encode(
      set_bit(set_bit(
        overlay(uuid_send(gen_random_uuid())
          placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
          from 1 for 6),
        52, 1), 53, 1), 'hex')::uuid
  $$`

const migrationsFolder = fileURLToPath(
  new URL('../../drizzle', import.meta.url)
)

export async function migrateDb(db: Db): Promise<void> {
  const [server] = await db.execute<{ version: number }>(
    sql`select current_setting('server_version_num')::int as version`
  )
  if (!server || server.version < 180000) await db.execute(uuidv7)
  await migrate(db, { migrationsFolder })
}

let shippedMigrations: string[] | undefined

// Drizzle tells an applied migration by its folder name.
export async function pendingMigrations(
  client: postgres.Sql
): Promise<string[]> {
  const [table] = await client<{ name: string | null }[]>`
    select to_regclass('drizzle.__drizzle_migrations')::text as name`
  const applied = new Set(
    table?.name
      ? (
          await client<{ name: string | null }[]>`
            select name from drizzle.__drizzle_migrations`
        ).map(row => row.name)
      : []
  )
  shippedMigrations ??= readMigrationFiles({ migrationsFolder }).map(
    migration => migration.name
  )
  return shippedMigrations.filter(name => !applied.has(name))
}

// Any constant shared by every replica and the migrate command: Drizzle reads
// the applied migrations outside any lock, so two migrators would both apply them.
const MIGRATION_LOCK = 0x6d696772

// Granted again on every migration, so the tables a migration adds are covered.
async function grantServing(client: postgres.Sql, role: string): Promise<void> {
  const [session] = await client<
    { user: string }[]
  >`select current_user as user`
  if (session?.user === role) return
  const to = client(role)
  await client`grant usage on schema public, drizzle to ${to}`
  await client`grant select, insert, update, delete on all tables in schema public to ${to}`
  await client`grant usage, select on all sequences in schema public to ${to}`
  await client`grant select on drizzle.__drizzle_migrations to ${to}`
}

// A single connection, since an advisory lock belongs to its session. It never
// expires, or a long wait for the lock would close it and drop the lock.
// The role of `servingUrl` gets the rights to read and write the data, and
// nothing more, when it is not the role that migrates.
export async function migrateLocked(
  url: string,
  servingUrl = url
): Promise<void> {
  // postgres.js resolves the user as it would to connect, PGUSER included,
  // and opens no connection until a query.
  const serving = postgres(servingUrl)
  const servingRole = serving.options.user
  await serving.end()
  const { sql: client, db } = connect(url, { max: 1, max_lifetime: null })
  try {
    await client`select pg_advisory_lock(${MIGRATION_LOCK})`
    await migrateDb(db)
    await grantServing(client, servingRole)
    await client`select pg_advisory_unlock(${MIGRATION_LOCK})`
  } finally {
    await client.end()
  }
}
