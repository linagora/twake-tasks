import type { FastifyReply, FastifyRequest } from 'fastify'
import type { HttpServer } from './http.ts'

const HEARTBEAT_MS = 25_000

type Listener = (version: number) => void

export interface Changes {
  subscribe(key: string, listener: Listener): () => void
  emit(key: string, version: number): void
}

/** The streams open on this replica, by key. */
export function createChanges(): Changes {
  const listeners = new Map<string, Set<Listener>>()
  return {
    subscribe(key, listener) {
      const set = listeners.get(key) ?? new Set()
      listeners.set(key, set.add(listener))
      return () => {
        set.delete(listener)
        if (set.size === 0) listeners.delete(key)
      }
    },
    emit(key, version) {
      for (const listener of listeners.get(key) ?? []) listener(version)
    }
  }
}

export type StreamVersions = (
  request: FastifyRequest,
  reply: FastifyReply,
  stream: {
    changes: Changes
    key: string
    // Null once the caller may no longer follow the key, which ends the stream.
    current: () => Promise<number | null>
    // How long a read of `current` vouches for the versions after it. Without
    // it, only the opening read checks.
    recheckMs?: number
  }
) => Promise<void>

/** Streams a version as server-sent events: the current one, then each new one. */
export function versionStreams(app: HttpServer): StreamVersions {
  // Open streams would hold the server open on shutdown; clients reconnect.
  const open = new Set<() => void>()
  app.addHook('preClose', done => {
    for (const end of open) end()
    done()
  })

  return async (request, reply, { changes, key, current, recheckMs }) => {
    reply.hijack()
    const stream = reply.raw
    stream.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no'
    })
    const send = (version: number) => {
      if (stream.writableEnded) return
      stream.write(
        `id: ${String(version)}\ndata: ${JSON.stringify({ version })}\n\n`
      )
    }
    const end = () => stream.end()
    let checkedAt = 0
    let reading = false
    // The newest version that arrived while `current` was read.
    let held: number | undefined
    async function read() {
      reading = true
      checkedAt = Date.now()
      try {
        const version = await current()
        if (version === null) end()
        else send(Math.max(version, held ?? version))
      } catch (error) {
        request.log.error({ err: error }, 'stream version unreadable')
        end()
      }
      reading = false
      held = undefined
    }
    const deliver = (version: number) => {
      if (stream.writableEnded) return
      if (reading) {
        held = Math.max(held ?? version, version)
      } else if (
        recheckMs === undefined ||
        Date.now() - checkedAt < recheckMs
      ) {
        send(version)
      } else {
        held = version
        void read()
      }
    }
    // Subscribed before reading, so a change committed in between still arrives.
    const unsubscribe = changes.subscribe(key, deliver)
    const heartbeat = setInterval(() => {
      if (!stream.writableEnded) stream.write(':\n\n')
    }, HEARTBEAT_MS)
    open.add(end)
    request.raw.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
      open.delete(end)
    })
    await read()
  }
}
