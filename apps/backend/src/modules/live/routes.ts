import type { FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Changes, StreamVersions } from '../../infra/changes.ts'
import { inTenant, type Db, type Tx } from '../../infra/db.ts'
import type { HttpServer } from '../../infra/http.ts'
import type { Metrics } from '../../infra/metrics.ts'
import {
  defineRoute,
  registerRoutes,
  type CheckBoardAccess,
  type DeclaredRoute
} from '../../infra/route.ts'
import type { Identity, RequireIdentity } from '../auth/index.ts'

export interface LiveBoards {
  // Null once the person can no longer open the board.
  version: (tx: Tx, userId: string, boardId: string) => Promise<number | null>
}

const boardParams = z.object({ boardId: z.uuid() })

// Only a hint: a stream frees its place whenever its tab closes.
const STREAM_RETRY_AFTER_SECONDS = 30

// How long a stream keeps sending versions after its reader lost the board.
const RECHECK_MS = 10_000

export function registerLive(
  app: HttpServer,
  deps: {
    db: Db
    boards: LiveBoards
    checkBoardAccess: CheckBoardAccess<Identity>
    requireIdentity: RequireIdentity
    changes: Changes
    streamVersions: StreamVersions
    // Per user on this replica, where the streams live; 0 turns the cap off.
    openStreams?: number | undefined
    recheckMs?: number | undefined
    metrics?: Metrics | undefined
  }
) {
  const maxOpen = deps.openStreams ?? 0
  const openBy = new Map<string, number>()

  const routes: DeclaredRoute<Identity, 'not_found' | 'too_many_requests'>[] = [
    defineRoute({
      method: 'GET',
      url: '/boards/:boardId/events',
      access: { on: 'board', role: 'viewer' },
      config: { stream: true },
      params: boardParams,
      handler: async ({ identity, params, http: { request, reply } }) => {
        const { boardId } = params
        const { userId } = identity
        // Gone during the board check: its close has fired, so the listeners
        // below would never run and its count would leak.
        if (request.raw.socket.destroyed) return { ok: true, value: undefined }
        const open = openBy.get(userId) ?? 0
        if (maxOpen > 0 && open >= maxOpen) {
          reply.header('retry-after', STREAM_RETRY_AFTER_SECONDS)
          return { ok: false, error: 'too_many_requests' }
        }
        openBy.set(userId, open + 1)
        reply.raw.once('close', () => {
          const left = (openBy.get(userId) ?? 1) - 1
          if (left > 0) openBy.set(userId, left)
          else openBy.delete(userId)
        })
        // Before any await: a caller gone meanwhile closes without a listener.
        const streams = deps.metrics?.liveStreamsOpen
        streams?.inc()
        reply.raw.once('close', () => streams?.dec())
        await deps.streamVersions(request, reply, {
          changes: deps.changes,
          key: boardId,
          current: () =>
            inTenant(deps.db, identity, tx =>
              deps.boards.version(tx, userId, boardId)
            ),
          recheckMs: deps.recheckMs ?? RECHECK_MS
        })
        return { ok: true, value: undefined }
      }
    })
  ]
  registerRoutes(
    app,
    {
      requireIdentity: deps.requireIdentity,
      identify: (request: FastifyRequest) => request.identity,
      refusalStatus: { not_found: 404, too_many_requests: 429 },
      checkBoardAccess: deps.checkBoardAccess
    },
    routes
  )
  return routes
}
