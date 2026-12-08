import { useSyncExternalStore } from 'react'

const KEY = 'twake-tasks:recent-boards'
const KEPT = 5

const listeners = new Set<() => void>()
let cached: { raw: string | null; ids: string[] } = { raw: null, ids: [] }

function stored(): string | null | undefined {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return undefined
  }
}

function read(): string[] {
  const raw = stored()
  if (raw === undefined) return cached.ids
  // The same array while the storage holds the same text, as
  // useSyncExternalStore asks.
  if (raw === cached.raw) return cached.ids
  let ids: string[] = []
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    if (Array.isArray(parsed)) {
      ids = parsed.filter((id): id is string => typeof id === 'string')
    }
  } catch {
    ids = []
  }
  cached = { raw, ids }
  return ids
}

export function markBoardOpened(boardId: string): void {
  store([boardId, ...read().filter(id => id !== boardId)].slice(0, KEPT))
}

/** A board the person can no longer open leaves the list. */
export function forgetBoardOpened(boardId: string): void {
  const ids = read()
  if (ids.includes(boardId)) store(ids.filter(id => id !== boardId))
}

function store(ids: string[]): void {
  const raw = JSON.stringify(ids)
  cached = { raw, ids }
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    // Private browsing: the list lasts until the page closes.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The boards last opened on this device, the latest first. */
export function useRecentBoards(): string[] {
  return useSyncExternalStore(subscribe, read)
}
