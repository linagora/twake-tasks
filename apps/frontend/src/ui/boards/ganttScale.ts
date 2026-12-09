import { useState } from 'react'

import { SCALES, type Scale } from '@/application/timeline'

const keyOf = (boardId: string) => `twake-tasks.ganttScale.${boardId}`

function stored(boardId: string): Scale {
  try {
    const value = localStorage.getItem(keyOf(boardId))
    return SCALES.find(scale => scale === value) ?? 'month'
  } catch {
    return 'month'
  }
}

/** How much time a board's Gantt shows at once, remembered on this device. */
export function useGanttScale(boardId: string): {
  scale: Scale
  setScale: (scale: Scale) => void
} {
  const [picked, setPicked] = useState<Record<string, Scale>>({})
  const scale = picked[boardId] ?? stored(boardId)
  const setScale = (next: Scale) => {
    setPicked(current => ({ ...current, [boardId]: next }))
    try {
      localStorage.setItem(keyOf(boardId), next)
    } catch {
      // Private browsing: the scale stays as set until the page closes.
    }
  }
  return { scale, setScale }
}
