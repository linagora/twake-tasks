import { addDays } from '@/application/reschedule'
import {
  daysBetween,
  monthsOf,
  type Scale,
  type Span
} from '@/application/timeline'
import type { GanttStretch } from '@/ds/Gantt'
import { weekStart } from '@/ui/boards/progress'

const utc = (day: string) => new Date(`${day}T00:00:00Z`)

/** What the header and the ground of a timeline show, at a scale. */
export interface GanttAxis {
  groups: GanttStretch[]
  ticks: GanttStretch[]
  shades: GanttStretch[]
  lines: GanttStretch[]
}

export function ganttAxis(
  range: Span,
  scale: Scale,
  dayWidth: number,
  today: string,
  lang: string,
  firstDay: number
): GanttAxis {
  const x = (day: string) => daysBetween(range.start, day) * dayWidth
  const months = monthsOf(range)
  const monthName = new Intl.DateTimeFormat(lang, {
    month: scale === 'year' ? 'short' : scale === 'month' ? 'long' : 'short',
    ...(scale !== 'year' && { year: 'numeric' }),
    timeZone: 'UTC'
  })
  const monthStretches = months.map(month => ({
    key: month.start,
    left: x(month.start),
    width: month.days * dayWidth,
    label: monthName.format(utc(month.start)),
    today: today.slice(0, 7) === month.start.slice(0, 7)
  }))
  const lines = months.map(month => ({
    key: month.start,
    left: x(month.start),
    width: 0
  }))
  const shades: GanttStretch[] = []
  if (scale !== 'year') {
    for (let day = range.start; day <= range.end; day = addDays(day, 1)) {
      if (utc(day).getUTCDay() === 6) {
        shades.push({ key: day, left: x(day), width: 2 * dayWidth })
      }
    }
    if (utc(range.start).getUTCDay() === 0) {
      shades.push({ key: range.start, left: 0, width: dayWidth })
    }
  }

  if (scale === 'month') {
    const ticks: GanttStretch[] = []
    for (let day = range.start; day <= range.end; day = addDays(day, 1)) {
      ticks.push({
        key: day,
        left: x(day),
        width: dayWidth,
        label: String(Number(day.slice(8))),
        today: day === today
      })
    }
    return { groups: monthStretches, ticks, shades, lines }
  }

  if (scale === 'quarter') {
    const ticks: GanttStretch[] = []
    for (
      let week = weekStart(range.start, firstDay);
      week <= range.end;
      week = addDays(week, 7)
    ) {
      const start = week < range.start ? range.start : week
      const end = addDays(week, 6)
      ticks.push({
        key: week,
        left: x(start),
        width: (daysBetween(start, end) + 1) * dayWidth,
        label: week < range.start ? '' : String(Number(week.slice(8))),
        today: today >= week && today <= end
      })
    }
    return { groups: monthStretches, ticks, shades, lines }
  }

  const years = new Map<string, GanttStretch>()
  for (const month of monthStretches) {
    const year = month.key.slice(0, 4)
    const known = years.get(year)
    if (known) known.width += month.width
    else
      years.set(year, {
        key: year,
        left: month.left,
        width: month.width,
        label: year,
        today: today.startsWith(year)
      })
  }
  return { groups: [...years.values()], ticks: monthStretches, shades, lines }
}
