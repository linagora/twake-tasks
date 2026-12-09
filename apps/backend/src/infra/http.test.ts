import { DrizzleQueryError } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { pino } from 'pino'
import { describe, expect, it, vi } from 'vitest'
import { openStream } from '../testing/stream.ts'
import { createChanges, versionStreams } from './changes.ts'
import { createServer } from './http.ts'
import { loggedError } from './logger.ts'
import { createMetrics } from './metrics.ts'

interface LogLine {
  level: number
  msg?: string
  proxyHops?: number
}

function serverLoggingTo(lines: LogLine[], proxyHops?: number) {
  return createServer({
    logger: pino(
      { serializers: { err: loggedError } },
      {
        write: (line: string) => {
          lines.push(JSON.parse(line) as LogLine)
        }
      }
    ),
    isReady: () => Promise.resolve(true),
    proxyHops
  })
}

describe('the server', () => {
  it('names the API contract it answers by in its liveness check', async () => {
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true)
    })

    const live = await app.inject('/health/live')

    const { version } = JSON.parse(
      readFileSync(
        new URL(
          '../../../../packages/api-contract/package.json',
          import.meta.url
        ),
        'utf8'
      )
    ) as { version: string }
    expect(live.json()).toEqual({ status: 'ok', contract: version })
  })

  it.each([
    [2, '198.51.100.1'],
    [0, '10.0.0.3']
  ])(
    'behind %i trusted proxies, takes the caller to be %s',
    async (proxyHops, ip) => {
      const app = createServer({
        logger: pino({ level: 'silent' }),
        isReady: () => Promise.resolve(true),
        proxyHops
      })
      app.get('/ip', request => ({ ip: request.ip }))

      // The caller forged the first address; the ingress added the second
      // and the frontend's nginx the third, before connecting.
      const response = await app.inject({
        url: '/ip',
        remoteAddress: '10.0.0.3',
        headers: { 'x-forwarded-for': '192.0.2.66, 198.51.100.1, 10.0.0.2' }
      })

      expect(response.json()).toEqual({ ip })
    }
  )

  it.each([
    [0, []],
    [2, [2]]
  ])(
    'behind %i trusted proxies, warns at start with the hops it trusts',
    (proxyHops, warned) => {
      const lines: LogLine[] = []
      serverLoggingTo(lines, proxyHops)

      expect(
        lines.filter(line => line.level === 40).map(line => line.proxyHops)
      ).toEqual(warned)
    }
  )

  it('answers a failure without its cause, which goes to the log', async () => {
    const lines: LogLine[] = []
    const app = serverLoggingTo(lines)
    app.get('/fails', () => {
      throw new Error('Failed query: select title from tasks')
    })

    const response = await app.inject('/fails')

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ error: 'server_error' })
    expect(
      lines.filter(line => line.level >= 50).map(line => line.msg)
    ).toEqual(['Failed query: select title from tasks'])
  })

  it('logs the path of a request without its query string, which may hold a token', async () => {
    const lines: LogLine[] = []
    const app = serverLoggingTo(lines)
    app.post('/unsubscribe', () => {
      throw new Error('Failed query')
    })

    await app.inject({ method: 'POST', url: '/unsubscribe?token=secret-token' })

    const logged = JSON.stringify(lines)
    expect(logged).toContain('"url":"/unsubscribe"')
    expect(logged).not.toContain('secret-token')
  })

  it('logs a request no route answers without its query string', async () => {
    const lines: LogLine[] = []
    const app = serverLoggingTo(lines)
    app.post('/unsubscribe', () => ({}))

    const response = await app.inject('/unsubscribe?token=secret-token')

    expect(response.statusCode).toBe(404)
    expect(lines.map(line => line.msg)).toContain(
      'Route GET:/unsubscribe not found'
    )
    expect(JSON.stringify(lines)).not.toContain('secret-token')
  })

  it('logs a failed query with its SQL and its cause, without its parameters', async () => {
    const lines: LogLine[] = []
    const app = serverLoggingTo(lines)
    app.post('/unsubscribe', () => {
      throw new Error('store failed', {
        cause: new DrizzleQueryError(
          'update preferences set muted = $1 where token = $2',
          ['all', 'secret-token\n    at a line of its own'],
          new Error('connection refused')
        )
      })
    })

    const response = await app.inject({ method: 'POST', url: '/unsubscribe' })

    expect(response.statusCode).toBe(500)
    const logged = JSON.stringify(lines)
    expect(logged).toContain('update preferences set muted = $1')
    expect(logged).toContain('connection refused')
    expect(logged).not.toContain('secret-token')
    expect(logged).not.toContain('a line of its own')
  })

  it('logs a failed query without its parameters wherever the error holds it', () => {
    const failed = (query: string) =>
      new DrizzleQueryError(query, ['secret-token'], new Error('refused'))
    const holding = Object.assign(new Error('wrapped'), {
      original: failed('select $1')
    })
    let deep: Error = failed('select $2')
    for (let depth = 0; depth < 10; depth++) {
      deep = new Error('deeper', { cause: deep })
    }
    const lines: LogLine[] = []
    const { log } = serverLoggingTo(lines)

    for (const err of [
      new AggregateError([failed('select $3')], 'several'),
      holding,
      deep,
      failed("select name ~ 'a$&' and $4")
    ]) {
      log.error({ err }, 'failed')
    }

    const logged = JSON.stringify(lines)
    expect(logged).not.toContain('secret-token')
    for (const kept of ['$1', '$2', '$3', "name ~ 'a$&' and $4"]) {
      expect(logged).toContain(`Failed query: select ${kept}`)
    }
  })

  it('logs what was thrown when it is not an error', () => {
    const lines: (LogLine & { err?: unknown })[] = []
    const { log } = serverLoggingTo(lines)
    const thrown = { code: 'E1', params: ['kept'] }

    for (const err of ['a string', null, thrown]) log.error({ err }, 'failed')

    expect(lines.map(line => line.err)).toEqual(['a string', null, thrown])
    expect(thrown.params).toEqual(['kept'])
  })

  it('answers a query cut off by a timeout as unavailable, and logs it', async () => {
    const lines: LogLine[] = []
    const app = serverLoggingTo(lines)
    app.get('/slow', () => {
      throw new Error('Failed query: select title from tasks', {
        cause: Object.assign(
          new Error('canceling statement due to statement timeout'),
          { name: 'PostgresError', code: '57014' }
        )
      })
    })

    const response = await app.inject('/slow')

    expect(response.statusCode).toBe(503)
    expect(response.json()).toEqual({ error: 'unavailable' })
    expect(
      lines.filter(line => line.level >= 50).map(line => line.msg)
    ).toEqual(['Failed query: select title from tasks'])
  })

  it('counts the answers 503 by the failure behind them', async () => {
    const metrics = createMetrics()
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true),
      metrics
    })
    const failingWith = (code: string, name = 'Error') =>
      new Error('Failed query', {
        cause: Object.assign(new Error('failed'), { name, code })
      })
    app.get('/slow', () => {
      throw failingWith('57014', 'PostgresError')
    })
    app.get('/gone', () => {
      throw failingWith('ECONNRESET')
    })
    app.get('/bug', () => {
      throw new Error('bug')
    })

    await app.inject('/slow')
    await app.inject('/slow')
    await app.inject('/gone')
    await app.inject('/bug')
    const scraped = (await app.inject('/metrics')).body

    expect(scraped).toContain(
      'http_unavailable_total{cause="statement_timeout"} 2'
    )
    expect(scraped).toContain('http_unavailable_total{cause="connection"} 1')
    expect(scraped.match(/^http_unavailable_total\{/gm)).toHaveLength(2)
  })

  it('still says what is wrong with a request it cannot read', async () => {
    const app = serverLoggingTo([])
    app.post('/echo', () => ({ ok: true }))

    const response = await app.inject({
      method: 'POST',
      url: '/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{'
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({
      code: 'FST_ERR_CTP_INVALID_JSON_BODY'
    })
  })

  it('reads a deeply nested body without overflowing', async () => {
    const app = serverLoggingTo([])
    app.post('/echo', () => ({ ok: true }))
    const depth = 200_000

    const responses = await Promise.all(
      ['"x"', '"\\u0000"'].map(leaf =>
        app.inject({
          method: 'POST',
          url: '/echo',
          headers: { 'content-type': 'application/json' },
          payload: '['.repeat(depth) + leaf + ']'.repeat(depth)
        })
      )
    )

    expect(responses.map(response => response.statusCode)).toEqual([200, 400])
  })

  it('labels a request with its route, never its URL', async () => {
    const metrics = createMetrics()
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true),
      metrics
    })
    app.get('/boards/:boardId', () => ({ ok: true }))

    await app.inject('/boards/b-42')
    await app.inject('/nowhere/b-42')
    const scraped = await app.inject('/metrics')

    expect(scraped.body).toContain(
      'http_requests_total{method="GET",route="/boards/:boardId",status="200"} 1'
    )
    expect(scraped.body).toContain(
      'http_requests_total{method="GET",route="unmatched",status="404"} 1'
    )
    expect(scraped.body).toContain(
      'http_request_duration_seconds_count{method="GET",route="/boards/:boardId"} 1'
    )
    expect(scraped.body).not.toContain('b-42')
  })

  it('counts a stream once its caller left, but leaves it out of the request durations', async () => {
    const metrics = createMetrics()
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true),
      metrics
    })
    const streamVersions = versionStreams(app)
    const changes = createChanges()
    app.get('/events', { config: { stream: true } }, (request, reply) =>
      streamVersions(request, reply, {
        changes,
        key: 'board',
        current: () => Promise.resolve(1)
      })
    )
    const url = await app.listen({ host: '127.0.0.1', port: 0 })

    const stream = openStream(`${url}/events`, 'token')
    await stream.messages.next()
    stream.close()
    const counted =
      'http_requests_total{method="GET",route="/events",status="200"} 1'
    await vi.waitFor(async () => {
      expect((await app.inject('/metrics')).body).toContain(counted)
    })
    const scraped = await app.inject('/metrics')
    await app.close()

    expect(scraped.body).toContain(counted)
    expect(scraped.body).not.toContain('route="/events"}')
  })

  it('reads the current version again at most once per recheck interval', async () => {
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true)
    })
    const streamVersions = versionStreams(app)
    const changes = createChanges()
    const current = vi.fn(() => Promise.resolve(1))
    app.get('/events', { config: { stream: true } }, (request, reply) =>
      streamVersions(request, reply, {
        changes,
        key: 'board',
        current,
        recheckMs: 60_000
      })
    )
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    const stream = openStream(`${url}/events`, 'token')
    await stream.messages.next()

    changes.emit('board', 2)
    changes.emit('board', 3)
    const sent = [
      (await stream.messages.next()).value?.id,
      (await stream.messages.next()).value?.id
    ]
    stream.close()
    await app.close()

    expect(sent).toEqual(['2', '3'])
    expect(current).toHaveBeenCalledTimes(1)
  })

  it('leaves health checks and scrapes out of the request metrics', async () => {
    const metrics = createMetrics()
    const app = createServer({
      logger: pino({ level: 'silent' }),
      isReady: () => Promise.resolve(true),
      metrics
    })

    await app.inject('/health/live')
    await app.inject('/health/ready')
    await app.inject('/metrics')
    const scraped = await app.inject('/metrics')

    expect(scraped.body).not.toMatch(/route="\/(health|metrics)/)
  })

  it('serves no metrics when they are off', async () => {
    const response = await serverLoggingTo([]).inject('/metrics')

    expect(response.statusCode).toBe(404)
  })
})
