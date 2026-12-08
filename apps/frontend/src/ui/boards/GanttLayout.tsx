import { ToggleButton, useMediaQuery, useTheme } from '@linagora/twake-mui'
import dayjs from 'dayjs'
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement
} from 'react'

import '@/ds/dayjsLocales'

import type { TaskChanges } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import {
  DAY_WIDTH,
  daysBetween,
  endAt,
  moveBy,
  SCALES,
  spanOf,
  startAt,
  STEP_DAYS,
  timelineRange,
  type Scale,
  type Span
} from '@/application/timeline'
import { CalendarToolbar } from '@/ds/Calendar'
import {
  GanttFrame,
  GanttGrid,
  GanttHeader,
  GanttRow,
  GanttSection
} from '@/ds/Gantt'
import { GanttBar, GanttGhost } from '@/ds/GanttBar'
import { ViewToggleGroup } from '@/ds/PageHeader'
import { isDone, type Section, type Task } from '@/domain/board'
import type { FieldDisplays } from '@/domain/fields'
import { formatDay, localToday } from '@/ui/boards/dueLabel'
import { ganttAxis } from '@/ui/boards/ganttAxis'
import { GanttFacts, GanttName } from '@/ui/boards/GanttTask'
import { GanttDraft } from '@/ui/boards/GanttDraft'
import { dragged, useGanttDrag, type GanttDrag } from '@/ui/boards/useGanttDrag'
import { useI18n } from '@/ui/i18n/useI18n'

export interface GanttColumn {
  key: string
  /** Its section, or none for the tasks outside any. */
  id: string | null
  name: string
  tasks: Task[]
  count: number | string
}

// A bar narrower than this shows its content after it.
const ROOMY = 120

/**
 * The tasks of each column of the board on their own row, in the board's
 * order, against a timeline. With `onChange`, a bar is moved or its ends
 * dragged, and a range drawn on the row of a task without dates gives it a
 * due date and a deadline.
 */
export function GanttLayout({
  columns,
  sections,
  fields,
  scale,
  onScale,
  onOpen,
  onChange,
  onAdd
}: {
  columns: GanttColumn[]
  sections: Section[]
  fields: FieldDisplays
  scale: Scale
  onScale: (scale: Scale) => void
  onOpen: (key: string) => void
  onChange?: ((task: Task, changes: TaskChanges) => void) | undefined
  /** Adds a task to a column, with the dates drawn for it if any. */
  onAdd?:
    | ((
        sectionId: string | null,
        title: string,
        span: Span | null
      ) => Promise<unknown>)
    | undefined
}): ReactElement {
  const { t, lang } = useI18n()
  const theme = useTheme()
  const compact = useMediaQuery(theme.breakpoints.down('md'))
  const labelWidth = compact ? 150 : 280
  const today = localToday()
  const firstDay = dayjs().locale(lang).localeData().firstDayOfWeek()
  const dayWidth = DAY_WIDTH[scale]
  const [extra, setExtra] = useState({ before: 0, after: 0 })
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const scrollRef = useRef<HTMLDivElement>(null)
  // The day at the start of the visible timeline, kept when it is redrawn.
  const anchor = useRef<string | null>(null)
  const [shown, setShown] = useState<Span>({ start: today, end: today })

  const spans = columns.flatMap(column =>
    column.tasks.flatMap(task => {
      const span = spanOf(task)
      return span ? [span] : []
    })
  )
  const range = timelineRange(spans, today, scale, extra)
  const days = daysBetween(range.start, range.end) + 1
  const x = (day: string) => daysBetween(range.start, day) * dayWidth
  const dayAt = (px: number) =>
    addDays(range.start, Math.floor(Math.max(0, px) / dayWidth))
  const axis = ganttAxis(range, scale, dayWidth, today, lang, firstDay)

  const visible = () => {
    const frame = scrollRef.current
    return frame ? Math.max(frame.clientWidth - labelWidth, dayWidth) : 0
  }
  const readShown = () => {
    const frame = scrollRef.current
    if (!frame) return
    const start = dayAt(frame.scrollLeft)
    const end = dayAt(frame.scrollLeft + visible() - 1)
    anchor.current = start
    setShown(current =>
      current.start === start && current.end === end ? current : { start, end }
    )
  }
  const scrollTo = (day: string, smooth: boolean) => {
    const frame = scrollRef.current
    if (!frame) return
    const left = Math.max(0, x(day))
    // jsdom has no scrollTo.
    if (smooth && 'scrollTo' in frame) {
      frame.scrollTo({ left, behavior: 'smooth' })
    } else {
      frame.scrollLeft = left
    }
  }
  // A day a quarter into the screen, so the time before it shows too.
  const lead = (day: string) =>
    addDays(day, -Math.floor(visible() / 4 / dayWidth))

  // Redrawn wider, or at another scale, the timeline stays where it was; at
  // first it shows today.
  useLayoutEffect(() => {
    scrollTo(anchor.current ?? lead(today), false)
    readShown()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new range only
  }, [range.start, range.end, dayWidth])

  const step = (amount: number) => {
    const from = anchor.current ?? range.start
    const target = addDays(from, amount * STEP_DAYS[scale])
    const shownDays = Math.ceil(visible() / dayWidth)
    anchor.current = target
    if (target < range.start) {
      setExtra(current => ({
        ...current,
        before: current.before + STEP_DAYS[scale]
      }))
    } else if (addDays(target, shownDays) > range.end) {
      setExtra(current => ({
        ...current,
        after: current.after + STEP_DAYS[scale]
      }))
    } else {
      scrollTo(target, true)
    }
  }

  const { drag, begin, draw, clicks } = useGanttDrag({
    dayWidth,
    dayAt,
    onChange
  })
  // The column a task is being added to, from the + of its title.
  const [adding, setAdding] = useState<string | null>(null)

  // From the keyboard, the arrows move a bar by a day, with Shift its end
  // and with Alt its start.
  const keys =
    (task: Task, span: Span) =>
    (event: KeyboardEvent<HTMLElement>): void => {
      const amount = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
      if (!onChange || amount === undefined) return
      event.preventDefault()
      onChange(
        task,
        event.shiftKey
          ? endAt(task, addDays(span.end, amount))
          : event.altKey
            ? startAt(task, addDays(span.start, amount))
            : moveBy(task, amount)
      )
    }

  const spanLabel = (span: Span) =>
    span.start === span.end
      ? formatDay(span.start, lang)
      : new Intl.DateTimeFormat(lang, {
          dateStyle: 'medium',
          timeZone: 'UTC'
        }).formatRange(
          new Date(`${span.start}T00:00:00Z`),
          new Date(`${span.end}T00:00:00Z`)
        )

  const place = (span: Span) => ({
    left: x(span.start),
    width: (daysBetween(span.start, span.end) + 1) * dayWidth
  })
  // The range a drawing covers, either way it went.
  const drawnOf = (live: GanttDrag): Span | null => {
    if (live.mode !== 'draw') return null
    const [start, end] = [
      dayAt(live.originX - live.trackLeft),
      dayAt(live.to)
    ].sort()
    return start && end ? { start, end } : null
  }

  const row = (task: Task) => {
    const done = isDone(task, sections)
    const saved = spanOf(task)
    const live = drag?.id === task.id ? drag : null
    const span = saved && live?.moved ? dragged(saved, live) : saved
    const name = <GanttName task={task} done={done} onOpen={onOpen} />
    if (!span) {
      const drawing = live && drawnOf(live)
      return (
        <GanttRow
          key={task.id}
          labelWidth={labelWidth}
          label={name}
          hint={
            onChange && {
              left: x(shown.start),
              text: t('gantt.drawHint')
            }
          }
          onTrackPointerDown={onChange && begin(task, 'draw')}
        >
          {drawing && <GanttGhost {...place(drawing)} />}
        </GanttRow>
      )
    }
    const width = (daysBetween(span.start, span.end) + 1) * dayWidth
    const late = !done && span.end < today
    return (
      <GanttRow key={task.id} labelWidth={labelWidth} label={name}>
        <GanttBar
          left={x(span.start)}
          width={width}
          tone={done ? 'done' : late ? 'error' : 'neutral'}
          label={t('gantt.bar', {
            task: `${task.key} ${task.title}`,
            span: spanLabel(span)
          })}
          description={onChange && t('gantt.instructions')}
          outside={width < ROOMY}
          stickAt={labelWidth + 8}
          dragging={live?.moved ?? false}
          onClick={() => {
            if (clicks()) onOpen(task.key)
          }}
          onKeyDown={onChange && keys(task, span)}
          onMovePointerDown={onChange && begin(task, 'move')}
          onStartPointerDown={onChange && begin(task, 'start')}
          onEndPointerDown={onChange && begin(task, 'end')}
        >
          <GanttFacts task={task} done={done} fields={fields} />
        </GanttBar>
      </GanttRow>
    )
  }

  const title = new Intl.DateTimeFormat(lang, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).formatRange(
    new Date(`${shown.start}T00:00:00Z`),
    new Date(`${shown.end}T00:00:00Z`)
  )

  return (
    <>
      <CalendarToolbar
        title={title}
        previousLabel={t('gantt.earlier')}
        nextLabel={t('gantt.later')}
        todayLabel={t('layout.today')}
        onPrevious={() => {
          step(-1)
        }}
        onNext={() => {
          step(1)
        }}
        onToday={() => {
          anchor.current = lead(today)
          scrollTo(anchor.current, true)
        }}
        actions={
          <ViewToggleGroup
            exclusive
            size="small"
            value={scale}
            aria-label={t('gantt.scale')}
            onChange={(_event, next: Scale | null) => {
              if (next) onScale(next)
            }}
          >
            {SCALES.map(each => (
              <ToggleButton key={each} value={each}>
                {t(`gantt.${each}`)}
              </ToggleButton>
            ))}
          </ViewToggleGroup>
        }
      />
      <GanttFrame
        label={t('layout.gantt')}
        labelWidth={labelWidth}
        trackWidth={days * dayWidth}
        scrollRef={scrollRef}
        onScroll={readShown}
        header={
          <GanttHeader
            labelWidth={labelWidth}
            corner={t('layout.task')}
            groups={axis.groups}
            ticks={axis.ticks}
          />
        }
        grid={
          <GanttGrid
            shades={axis.shades}
            lines={axis.lines}
            today={x(today) + dayWidth / 2}
          />
        }
      >
        {columns.map(column => (
          <GanttSection
            key={column.key}
            labelWidth={labelWidth}
            label={column.name}
            count={column.count}
            expanded={!collapsed.has(column.key)}
            add={
              onAdd && {
                label: t('gantt.add', { section: column.name }),
                onAdd: () => {
                  setAdding(column.key)
                  setCollapsed(keys => {
                    const next = new Set(keys)
                    next.delete(column.key)
                    return next
                  })
                }
              }
            }
            onToggle={() => {
              setCollapsed(keys => {
                const next = new Set(keys)
                if (!next.delete(column.key)) next.add(column.key)
                return next
              })
            }}
          >
            {column.tasks.map(row)}
            {onAdd && adding === column.key && (
              <GanttDraft
                labelWidth={labelWidth}
                sectionName={column.name}
                drawing={
                  drag?.id === `draft:${column.key}` ? drawnOf(drag) : null
                }
                place={place}
                hintLeft={x(shown.start)}
                spanLabel={spanLabel}
                onDraw={onSpan => draw(`draft:${column.key}`, onSpan)}
                onAdd={(title, span) => onAdd(column.id, title, span)}
                onClose={() => {
                  setAdding(null)
                }}
              />
            )}
          </GanttSection>
        ))}
      </GanttFrame>
    </>
  )
}
