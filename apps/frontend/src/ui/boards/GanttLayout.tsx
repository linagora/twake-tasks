import { ToggleButton, useMediaQuery, useTheme } from '@linagora/twake-mui'
import dayjs from 'dayjs'
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement
} from 'react'

import '@/ds/dayjsLocales'

import type { TaskChanges } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import {
  DAY_WIDTH,
  daysBetween,
  SCALES,
  spanOf,
  STEP_DAYS,
  timelineRange,
  type Scale,
  type Span
} from '@/application/timeline'
import { CalendarToolbar } from '@/ds/Calendar'
import { GanttFrame, GanttGrid, GanttHeader, GanttSection } from '@/ds/Gantt'
import { DropGanttSection, SortableList } from '@/ds/Sortable'
import { ViewToggleGroup } from '@/ds/PageHeader'
import { isDone, type Section, type Task } from '@/domain/board'
import type { FieldDisplays } from '@/domain/fields'
import { localToday } from '@/ui/boards/dueLabel'
import { ganttAxis } from '@/ui/boards/ganttAxis'
import { GanttDraft } from '@/ui/boards/GanttDraft'
import {
  drawnSpan,
  GanttTaskRow,
  useSpanLabel,
  type GanttActions
} from '@/ui/boards/GanttTaskRow'
import { useGanttDrag } from '@/ui/boards/useGanttDrag'
import { useI18n } from '@/ui/i18n/useI18n'

export interface GanttColumn {
  key: string
  /** Its section, or none for the tasks outside any. */
  id: string | null
  name: string
  tasks: Task[]
  count: number | string
  /**
   * Where tasks dragged by their grip land, and the ones that move: a done
   * task outside any section stays after them.
   */
  drop?: { id: string; ids: string[] } | undefined
}

/**
 * The tasks of each column of the board on their own row, in the board's
 * order, against a timeline. With `onChange`, a bar is moved or its ends
 * dragged, and a range drawn on the row of a task without dates gives it a
 * start date and a due date.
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

  // Deadlines widen the timeline too, so that their marks show.
  const spans = columns.flatMap(column =>
    column.tasks.flatMap(task => {
      const span = spanOf(task)
      const deadline = task.deadline
        ? [{ start: task.deadline, end: task.deadline }]
        : []
      return span ? [span, ...deadline] : deadline
    })
  )
  const range = timelineRange(spans, today, scale, extra)
  const days = daysBetween(range.start, range.end) + 1
  const x = (day: string) => daysBetween(range.start, day) * dayWidth
  const dayAt = (px: number) =>
    addDays(range.start, Math.floor(Math.max(0, px) / dayWidth))
  // Drawn again only for another range or scale, not on each drag or scroll.
  const { start: first, end: last } = range
  const { header, grid } = useMemo(() => {
    const axis = ganttAxis(
      { start: first, end: last },
      scale,
      dayWidth,
      today,
      lang,
      firstDay
    )
    return {
      header: (
        <GanttHeader
          labelWidth={labelWidth}
          corner={t('layout.task')}
          groups={axis.groups}
          ticks={axis.ticks}
        />
      ),
      grid: (
        <GanttGrid
          shades={axis.shades}
          lines={axis.lines}
          today={daysBetween(first, today) * dayWidth + dayWidth / 2}
        />
      )
    }
  }, [first, last, scale, dayWidth, today, lang, firstDay, labelWidth, t])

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

  const spanLabel = useSpanLabel()

  const place = (span: Span) => ({
    left: x(span.start),
    width: (daysBetween(span.start, span.end) + 1) * dayWidth
  })

  // The rows read the latest handlers through one object that keeps its
  // identity, so that they are drawn again only when their own task is.
  const latest = useRef({ begin, clicks, onOpen, onChange })
  useLayoutEffect(() => {
    latest.current = { begin, clicks, onOpen, onChange }
  })
  const [actions] = useState<GanttActions>(() => ({
    begin: (task, mode) => event => {
      latest.current.begin(task, mode)(event)
    },
    clicks: () => latest.current.clicks(),
    open: key => {
      latest.current.onOpen(key)
    },
    change: (task, changes) => {
      latest.current.onChange?.(task, changes)
    }
  }))
  const row = (task: Task, sortable = false) => (
    <GanttTaskRow
      key={task.id}
      task={task}
      done={isDone(task, sections)}
      fields={fields}
      labelWidth={labelWidth}
      start={range.start}
      dayWidth={dayWidth}
      today={today}
      live={drag?.id === task.id ? drag : null}
      editable={onChange !== undefined}
      sortable={sortable}
      actions={actions}
    />
  )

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
        header={header}
        grid={grid}
      >
        {columns.map(column => {
          const { drop } = column
          const section = {
            labelWidth,
            label: column.name,
            count: column.count,
            expanded: !collapsed.has(column.key),
            add: onAdd && {
              label: t('gantt.add', { section: column.name }),
              onAdd: () => {
                setAdding(column.key)
                setCollapsed(keys => {
                  const next = new Set(keys)
                  next.delete(column.key)
                  return next
                })
              }
            },
            onToggle: () => {
              setCollapsed(keys => {
                const next = new Set(keys)
                if (!next.delete(column.key)) next.add(column.key)
                return next
              })
            }
          }
          const draft = onAdd && adding === column.key && (
            <GanttDraft
              labelWidth={labelWidth}
              sectionName={column.name}
              drawing={
                drag?.id === `draft:${column.key}`
                  ? drawnSpan(drag, dayAt)
                  : null
              }
              place={place}
              spanLabel={spanLabel}
              onDraw={onSpan => draw(`draft:${column.key}`, onSpan)}
              onAdd={(title, span) => onAdd(column.id, title, span)}
              onClose={() => {
                setAdding(null)
              }}
            />
          )
          // A folded column still takes the tasks dropped on its title.
          return drop ? (
            <DropGanttSection key={column.key} id={drop.id} {...section}>
              <SortableList ids={drop.ids}>
                {column.tasks.map(task =>
                  row(task, drop.ids.includes(task.id))
                )}
              </SortableList>
              {draft}
            </DropGanttSection>
          ) : (
            <GanttSection key={column.key} {...section}>
              {column.tasks.map(task => row(task))}
              {draft}
            </GanttSection>
          )
        })}
      </GanttFrame>
    </>
  )
}
