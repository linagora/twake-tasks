import Fastify, {
  LogController,
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyRequest
} from 'fastify'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { z } from 'zod'
import { SessionRevoked, transientCause } from './db.ts'
import { withoutParams } from './logger.ts'
import type { Metrics } from './metrics.ts'
import { runInRequest } from './requestId.ts'

const contract = z
  .object({ version: z.string() })
  .parse(
    createRequire(import.meta.url)('@twake-tasks/api-contract/package.json')
  )

declare module 'fastify' {
  interface FastifyContextConfig {
    // A stream lasts as long as its tab: its duration says nothing of latency.
    stream?: boolean
  }
}

export function createServer(deps: {
  logger: FastifyBaseLogger
  isReady: () => Promise<boolean>
  // The proxies between the caller and the server, each adding the address
  // it got the request from to X-Forwarded-For.
  proxyHops?: number | undefined
  metrics?: Metrics | undefined
}): HttpServer {
  const proxyHops = deps.proxyHops ?? 0
  // Too many hops lets a caller spoof its address, and nothing in a request
  // shows it: the start log is the only place to check the count.
  if (proxyHops > 0) {
    deps.logger.warn(
      { proxyHops },
      'trusting X-Forwarded-For through this many proxies, it must match the ingress chain'
    )
  }
  const app = Fastify({
    // The query string is not logged: an unsubscribe link carries its token in it.
    loggerInstance: deps.logger.child(
      {},
      {
        serializers: {
          req: (request: FastifyRequest) => ({
            method: request.method,
            url: pathOf(request.url),
            host: request.host,
            remoteAddress: request.ip
          })
        }
      }
    ),
    trustProxy: (_address, hop) => hop < proxyHops,
    // Only a uuid is taken from the caller, since the id ends up in events
    // and in a uuid column.
    genReqId: request => {
      const sent = request.headers['x-request-id']
      return typeof sent === 'string' && uuid.safeParse(sent).success
        ? sent.toLowerCase()
        : randomUUID()
    },
    logController: new PathLogController({
      disableRequestLogging: request => isProbe(request.url)
    })
  })

  // eslint-disable-next-line @typescript-eslint/require-await -- without a promise, Fastify waits for done
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id)
  })

  // Not in onRequest: the body is parsed afterwards, outside its async context.
  app.addHook('preHandler', (request, _reply, done) => {
    runInRequest(request.id, done)
  })

  // Fastify answers with the error's message, which for a failed query holds
  // its SQL and parameters.
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    if (error instanceof SessionRevoked) {
      return reply
        .code(401)
        .header('www-authenticate', 'Bearer error="invalid_token"')
        .send({ error: 'unauthorized' })
    }
    const status =
      error.statusCode !== undefined && error.statusCode >= 400
        ? error.statusCode
        : 500
    if (status < 500) return reply.send(error)
    // Such as a query cut off by a timeout while the database is busy.
    const cause = transientCause(error)
    const unavailable = cause !== undefined
    if (unavailable) deps.metrics?.httpUnavailable.inc({ cause })
    reply.code(unavailable ? 503 : status)
    reply.log.error(
      { req: request, res: reply, err: error },
      withoutParams(error.message, error)
    )
    return reply.send({ error: unavailable ? 'unavailable' : 'server_error' })
  })

  // Postgres text and jsonb cannot hold U+0000: a query would fail with it.
  app.addHook('preValidation', async (request, reply) => {
    if (holdsNul(request.body) || holdsNul(request.query)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
  })

  app.get('/health/live', () => ({ status: 'ok', contract: contract.version }))

  app.get('/health/ready', async (_request, reply) => {
    const ready = await deps.isReady().catch(() => false)
    return reply
      .code(ready ? 200 : 503)
      .send({ status: ready ? 'ok' : 'unavailable' })
  })

  const metrics = deps.metrics
  if (metrics) {
    const labels = (request: FastifyRequest) => ({
      method: request.method,
      route: request.routeOptions.url ?? 'unmatched'
    })
    // A stream hijacks its reply, and a caller that leaves closes it without
    // the 'finish' that onResponse waits for.
    // eslint-disable-next-line @typescript-eslint/require-await -- without a promise, Fastify waits for done
    app.addHook('onRequest', async (request, reply) => {
      if (!request.routeOptions.config.stream) return
      reply.raw.once('close', () => {
        metrics.httpRequests.inc({
          ...labels(request),
          status: reply.statusCode
        })
      })
    })
    // eslint-disable-next-line @typescript-eslint/require-await -- without a promise, Fastify waits for done
    app.addHook('onResponse', async (request, reply) => {
      if (request.routeOptions.config.stream || isProbe(request.url)) return
      metrics.httpRequests.inc({ ...labels(request), status: reply.statusCode })
      metrics.httpRequestDuration.observe(
        labels(request),
        reply.elapsedTime / 1000
      )
    })

    app.get('/metrics', async (_request, reply) =>
      reply
        .type(metrics.registry.contentType)
        .send(await metrics.registry.metrics())
    )
  }

  return app
}

const uuid = z.uuid()

const pathOf = (url: string) => url.split('?', 1)[0] ?? ''

// Fastify's own line for a request no route answers holds the whole URL.
class PathLogController extends LogController {
  override routeNotFound(request: FastifyRequest) {
    if (this.isLogDisabled(request)) return
    request.log.info(`Route ${request.method}:${pathOf(request.url)} not found`)
  }
}

const isProbe = (url: string) =>
  url.startsWith('/health/') || url === '/metrics'

// A loop, not recursion: a deeply nested body would overflow the stack.
function holdsNul(value: unknown): boolean {
  const pending = [value]
  while (pending.length > 0) {
    const next = pending.pop()
    if (typeof next === 'string' && next.includes('\0')) return true
    if (typeof next !== 'object' || next === null) continue
    for (const [key, entry] of Object.entries(next)) {
      if (key.includes('\0')) return true
      pending.push(entry)
    }
  }
  return false
}

export type HttpServer = FastifyInstance
