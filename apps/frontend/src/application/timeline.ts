import type { TaskChanges } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import type { Task } from '@/domain/board'

/** The days a task covers on a timeline, both included. */
export interface Span {
  start: string
  end: string
}

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

const earliest = (a: string, b: string) => (a < b ? a : b)
const latest = (a: string, b: string) => (a > b ? a : b)

type Dated = Pick<Task, 'startDate' | 'dueDate' | 'deadline'>

/**
 * A task runs from its start date to its due date. With only one of them it
 * covers that day; with none it has no place on the timeline. Its deadline is
 * a limit drawn apart, not part of its span.
 */
export function spanOf(task: Pick<Task, 'startDate' | 'dueDate'>): Span | null {
  const start = task.startDate ?? task.dueDate
  const end = task.dueDate ?? task.startDate
  if (start === null || end === null) return null
  return { start: earliest(start, end), end: latest(start, end) }
}

/**
 * Moved by `days`, a task keeps its length and its margin: its start date,
 * its due date and its deadline move together, the due date keeping its time.
 */
export function moveBy(task: Dated, days: number): TaskChanges {
  const changes: TaskChanges = {}
  if (task.startDate !== null) changes.startDate = addDays(task.startDate, days)
  if (task.dueDate !== null) changes.dueDate = addDays(task.dueDate, days)
  if (task.deadline !== null) changes.deadline = addDays(task.deadline, days)
  return changes
}

/**
 * The start dragged to `day` sets the start date, never past the end. A task
 * with a due date only gets a start date.
 */
export function startAt(task: Dated, day: string): TaskChanges {
  const span = spanOf(task)
  return { startDate: span ? earliest(day, span.end) : day }
}

// The due date stops at the deadline, which only its own field moves.
const dueWithin = (task: Pick<Task, 'deadline'>, day: string) =>
  task.deadline === null ? day : earliest(day, task.deadline)

/**
 * The end dragged to `day` sets the due date, never before the start nor past
 * the deadline. A task with a start date only gets a due date.
 */
export function endAt(task: Dated, day: string): TaskChanges {
  const span = spanOf(task)
  const end = dueWithin(task, day)
  return { dueDate: span ? latest(end, span.start) : end }
}

/**
 * A range drawn on the row of a task without dates gives it a start date and
 * a due date, both stopping at its deadline: a due date past it is refused.
 */
export function drawn(
  task: Pick<Task, 'deadline'> | null,
  from: string,
  to: string
): TaskChanges {
  const within = (day: string) => (task ? dueWithin(task, day) : day)
  const start = within(earliest(from, to))
  const end = within(latest(from, to))
  return { startDate: start, dueDate: latest(end, start) }
}

/** How much of the time one screen of the timeline shows. */
export const SCALES = ['month', 'quarter', 'year'] as const

export type Scale = (typeof SCALES)[number]

/** The width of a day, in pixels, at each scale. */
export const DAY_WIDTH: Record<Scale, number> = {
  month: 36,
  quarter: 12,
  year: 4
}

/** How far the previous and next buttons go, in days. */
export const STEP_DAYS: Record<Scale, number> = {
  month: 28,
  quarter: 91,
  year: 365
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`

const shiftMonths = (day: string, amount: number) => {
  const date = new Date(`${monthStart(day)}T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + amount)
  return date.toISOString().slice(0, 10)
}

/**
 * The days the timeline draws: whole months around today and every task,
 * with room on each side to drag into, widened by `before` and `after` days.
 */
export function timelineRange(
  spans: Span[],
  today: string,
  scale: Scale,
  extra: { before: number; after: number } = { before: 0, after: 0 }
): Span {
  const margin = { month: 1, quarter: 3, year: 6 }[scale]
  const first = spans.reduce((day, span) => earliest(day, span.start), today)
  const last = spans.reduce((day, span) => latest(day, span.end), today)
  return {
    start: shiftMonths(addDays(first, -extra.before), -margin),
    end: addDays(shiftMonths(addDays(last, extra.after), margin + 1), -1)
  }
}

/** The months between two days, each with its first day in the range. */
export function monthsOf(range: Span): { start: string; days: number }[] {
  const months: { start: string; days: number }[] = []
  for (let day = range.start; day <= range.end;) {
    const next = shiftMonths(day, 1)
    const end = earliest(addDays(next, -1), range.end)
    months.push({ start: day, days: daysBetween(day, end) + 1 })
    day = next
  }
  return months
}
