import { useEffect, useRef, useState, type PointerEvent } from 'react'

import type { TaskChanges } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import {
  drawn,
  endAt,
  moveBy,
  spanOf,
  startAt,
  type Span
} from '@/application/timeline'
import type { Task } from '@/domain/board'

export type GanttMode = 'move' | 'start' | 'end' | 'draw'

export interface GanttDrag {
  /** The task's id, or the draft's while a new task's dates are drawn. */
  id: string
  task: Task | null
  mode: GanttMode
  /** Where a range drawn for a task not created yet goes. */
  onSpan?: ((span: Span) => void) | undefined
  /** Where the pointer went down, and the start of its row's timeline. */
  originX: number
  trackLeft: number
  /** Whole days the pointer went since. */
  delta: number
  moved: boolean
  /** Where the pointer is on the row's timeline, while drawing. */
  to: number
}

/** Where a task's bar is while it is dragged. */
export function dragged(span: Span, drag: GanttDrag): Span {
  const shift = (day: string) => addDays(day, drag.delta)
  if (drag.mode === 'move') {
    return { start: shift(span.start), end: shift(span.end) }
  }
  if (drag.mode === 'start') {
    const start = shift(span.start)
    return { start: start < span.end ? start : span.end, end: span.end }
  }
  // As `endAt`, the due date stops at the deadline.
  const deadline = drag.task?.deadline ?? null
  const shifted = shift(span.end)
  const end = deadline !== null && shifted > deadline ? deadline : shifted
  return { start: span.start, end: end > span.start ? end : span.start }
}

/**
 * A bar moved or stretched, or a range drawn on an empty row, followed on the
 * whole page until the pointer is let go; Escape gives up.
 */
export function useGanttDrag({
  dayWidth,
  dayAt,
  onChange
}: {
  dayWidth: number
  /** The day at a place of the timeline, in pixels from its start. */
  dayAt: (px: number) => string
  onChange?: ((task: Task, changes: TaskChanges) => void) | undefined
}): {
  drag: GanttDrag | null
  begin: (
    task: Task,
    mode: GanttMode
  ) => (event: PointerEvent<HTMLElement>) => void
  /** Draws a range for a task not created yet. */
  draw: (
    id: string,
    onSpan: (span: Span) => void
  ) => (event: PointerEvent<HTMLElement>) => void
  /** Whether a click on a bar opens its task: not right after a drag. */
  clicks: () => boolean
} {
  const [drag, setDrag] = useState<GanttDrag | null>(null)
  const current = useRef<GanttDrag | null>(null)
  const track = useRef<HTMLElement | null>(null)
  const suppressClick = useRef(false)
  // Only the click the browser fires right after the pointer is let go is
  // swallowed; a drag ending off its bar has no click to swallow.
  const suppressNextClick = (suppress: boolean) => {
    suppressClick.current = suppress
    if (suppress) {
      setTimeout(() => {
        suppressClick.current = false
      })
    }
  }

  const finish = (done: GanttDrag) => {
    if (done.mode === 'draw') {
      const changes = drawn(
        done.task,
        dayAt(done.originX - done.trackLeft),
        dayAt(done.to)
      )
      const { startDate, dueDate } = changes
      if (done.onSpan && startDate && dueDate) {
        done.onSpan({ start: startDate, end: dueDate })
      }
      if (done.task && onChange) onChange(done.task, changes)
      return
    }
    if (!done.task || !onChange) return
    suppressNextClick(done.moved)
    const span = spanOf(done.task)
    if (!span || !done.moved || done.delta === 0) return
    const target = dragged(span, done)
    onChange(
      done.task,
      done.mode === 'move'
        ? moveBy(done.task, done.delta)
        : done.mode === 'start'
          ? startAt(done.task, target.start)
          : endAt(done.task, target.end)
    )
  }

  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const update = (next: GanttDrag | null) => {
      current.current = next
      setDrag(next)
    }
    const move = (event: globalThis.PointerEvent) => {
      const now = current.current
      if (!now) return
      // Read again, as the timeline may have scrolled since the drag began.
      const left = track.current?.getBoundingClientRect().left ?? now.trackLeft
      const to = event.clientX - left
      const distance = to - (now.originX - now.trackLeft)
      update({
        ...now,
        moved: now.moved || Math.abs(distance) > 3,
        delta: Math.round(distance / dayWidth),
        to
      })
    }
    const end = () => {
      const now = current.current
      update(null)
      if (now) finish(now)
    }
    // A touch the browser takes over to scroll the page changes no date.
    const drop = () => {
      update(null)
    }
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      suppressNextClick(current.current?.moved ?? false)
      update(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', drop)
    window.addEventListener('keydown', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', drop)
      window.removeEventListener('keydown', cancel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one listener per drag
  }, [dragging])

  const start = (
    target: Pick<GanttDrag, 'id' | 'task' | 'mode' | 'onSpan'>,
    event: PointerEvent<HTMLElement>
  ) => {
    event.preventDefault()
    track.current =
      target.mode === 'draw'
        ? event.currentTarget
        : event.currentTarget.closest<HTMLElement>('[data-gantt-track]')
    const trackLeft = track.current?.getBoundingClientRect().left ?? 0
    suppressClick.current = false
    const next = {
      ...target,
      originX: event.clientX,
      trackLeft,
      delta: 0,
      moved: target.mode === 'draw',
      to: event.clientX - trackLeft
    }
    current.current = next
    setDrag(next)
  }

  const begin =
    (task: Task, mode: GanttMode) =>
    (event: PointerEvent<HTMLElement>): void => {
      if (onChange && event.button === 0) {
        start({ id: task.id, task, mode }, event)
      }
    }

  const draw =
    (id: string, onSpan: (span: Span) => void) =>
    (event: PointerEvent<HTMLElement>): void => {
      if (event.button === 0)
        start({ id, task: null, mode: 'draw', onSpan }, event)
    }

  const clicks = () => {
    const open = !suppressClick.current
    suppressClick.current = false
    return open
  }

  return { drag, begin, draw, clicks }
}
