import type { Recurrence, Task } from '@/domain/board'
import type { useI18n } from '@/ui/i18n/useI18n'

let followedZone: string | null = null

function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Counts days in this zone rather than the browser's, unless it is null or unknown. */
export function followZone(zone: string | null): void {
  followedZone = zone && isZone(zone) ? zone : null
}

export const localZone = (): string =>
  followedZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone

const resolvedZone = (zone: string): string => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions()
      .timeZone
  } catch {
    return zone
  }
}

// The server keeps a zone under its current name (Asia/Kolkata), where the
// browser may still use an old one (Asia/Calcutta).
export function isLocalZone(zone: string): boolean {
  const local = localZone()
  return zone === local || resolvedZone(zone) === resolvedZone(local)
}

// From parts, as the default pattern of a locale (even en-CA) varies by engine.
export function localDay(at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: localZone(),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
      .formatToParts(at)
      .map(part => [part.type, part.value])
  ) as Record<'year' | 'month' | 'day', string>
  return `${parts.year}-${parts.month}-${parts.day}`
}

export const localToday = (): string => localDay(new Date())

/** The instant a YYYY-MM-DDTHH:mm wall clock time shows in the local zone. */
export function zonedInstant(wallClock: string): Date {
  const asUtc = Date.parse(`${wallClock}Z`)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: localZone(),
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric'
    })
      .formatToParts(asUtc)
      .map(part => [part.type, Number(part.value)])
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>
  const shown = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute
  )
  return new Date(2 * asUtc - shown)
}

// 24-hour in every language, like the stored due times and the pickers.
export function momentFormat(lang: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(lang, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: localZone()
  })
}

/** How long ago, for the past week; the moment itself before that. */
export function relativeMoment(
  at: Date,
  t: ReturnType<typeof useI18n>['t'],
  lang: string
): string {
  const now = new Date()
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
  if (minutes < 1) return t('notifications.justNow')
  if (minutes < 60) {
    return t('notifications.minutesAgo', { smart_count: minutes })
  }
  const days =
    (Date.parse(localDay(now)) - Date.parse(localDay(at))) / 86_400_000
  if (days >= 7) return momentFormat(lang).format(at)
  const clock = {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: localZone()
  } as const
  if (days > 1) {
    return new Intl.DateTimeFormat(lang, { ...clock, weekday: 'long' }).format(
      at
    )
  }
  const time = new Intl.DateTimeFormat(lang, clock).format(at)
  return days === 1 ? t('notifications.yesterdayAt', { time }) : time
}

export function formatDay(day: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, {
    dateStyle: 'medium',
    timeZone: 'UTC'
  }).format(new Date(day))
}

// Late is red and today is amber, but only while the task is still open.
export function urgency(
  task: Pick<Task, 'dueDate' | 'completedAt' | 'canceledAt'>
): 'neutral' | 'warning' | 'error' {
  if (!task.dueDate || task.completedAt || task.canceledAt) return 'neutral'
  const today = localToday()
  if (task.dueDate < today) return 'error'
  return task.dueDate === today ? 'warning' : 'neutral'
}

export function shortDay(day: string, lang: string): string {
  const thisYear = day.slice(0, 4) === localToday().slice(0, 4)
  return new Intl.DateTimeFormat(lang, {
    month: 'short',
    day: 'numeric',
    ...(thisYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC'
  }).format(new Date(day))
}

export const recurrenceLabel = (
  t: ReturnType<typeof useI18n>['t'],
  recurrence: Recurrence
): string =>
  t(
    recurrence.fromCompletion
      ? `dates.every.${recurrence.unit}AfterCompletion`
      : `dates.every.${recurrence.unit}`,
    { smart_count: recurrence.every }
  )

// A pinned time shows its zone when the reader is elsewhere.
export function timeLabel(
  task: Pick<Task, 'dueTime' | 'dueZone'>
): string | null {
  if (!task.dueTime) return null
  const zone =
    task.dueZone && !isLocalZone(task.dueZone) ? ` ${task.dueZone}` : ''
  return `${task.dueTime}${zone}`
}

export function dueLabel(
  task: Pick<Task, 'dueDate' | 'dueTime' | 'dueZone'>,
  lang: string
): string | null {
  if (!task.dueDate) return null
  const day = formatDay(task.dueDate, lang)
  const time = timeLabel(task)
  return time ? `${day}, ${time}` : day
}

const today = () => new Date(`${localToday()}T00:00:00Z`)

export function inDays(days: number): string {
  const day = today()
  day.setUTCDate(day.getUTCDate() + days)
  return day.toISOString().slice(0, 10)
}

export const untilNextMonday = (): number => 8 - (today().getUTCDay() || 7)
