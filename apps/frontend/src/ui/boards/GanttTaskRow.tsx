import {
  memo,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement
} from 'react'

import type { TaskChanges } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import {
  daysBetween,
  endAt,
  moveBy,
  spanOf,
  startAt,
  type Span
} from '@/application/timeline'
import { GanttRow } from '@/ds/GanttRow'
import { SortableGanttRow } from '@/ds/Sortable'
import { GanttBar, GanttDeadline, GanttGhost } from '@/ds/GanttBar'
import type { Task } from '@/domain/board'
import type { FieldDisplays } from '@/domain/fields'
import { formatDay } from '@/ui/boards/dueLabel'
import { GanttFacts, GanttName } from '@/ui/boards/GanttTask'
import {
  dragged,
  type GanttDrag,
  type GanttMode
} from '@/ui/boards/useGanttDrag'
import { useI18n } from '@/ui/i18n/useI18n'

// A bar narrower than this shows its content after it.
const ROOMY = 120

/**
 * What the rows do, kept the same object from render to render so that a
 * row the pointer leaves alone is not drawn again.
 */
export interface GanttActions {
  begin: (
    task: Task,
    mode: GanttMode
  ) => (event: PointerEvent<HTMLElement>) => void
  /** Whether a click on a bar opens its task: not right after a drag. */
  clicks: () => boolean
  open: (key: string) => void
  change: (task: Task, changes: TaskChanges) => void
}

/** The day at a place of a timeline starting on `start`, in pixels. */
export const dayAtOf =
  (start: string, dayWidth: number) =>
  (px: number): string =>
    addDays(start, Math.floor(Math.max(0, px) / dayWidth))

/** The range a drawing covers, either way it went. */
export function drawnSpan(
  drag: GanttDrag,
  dayAt: (px: number) => string
): Span | null {
  if (drag.mode !== 'draw') return null
  const [start, end] = [dayAt(drag.originX - drag.trackLeft), dayAt(drag.to)]
    .slice()
    .sort()
  return start && end ? { start, end } : null
}

export function useSpanLabel(): (span: Span) => string {
  const { lang } = useI18n()
  return span =>
    span.start === span.end
      ? formatDay(span.start, lang)
      : new Intl.DateTimeFormat(lang, {
          dateStyle: 'medium',
          timeZone: 'UTC'
        }).formatRange(
          new Date(`${span.start}T00:00:00Z`),
          new Date(`${span.end}T00:00:00Z`)
        )
}

/**
 * A task's row. Memoised: a board renders thousands, and a drag or a scroll
 * draws again only the row it changes.
 */
export const GanttTaskRow = memo(function GanttTaskRow({
  task,
  done,
  fields,
  labelWidth,
  start,
  dayWidth,
  today,
  live,
  editable,
  sortable = false,
  actions
}: {
  task: Task
  done: boolean
  fields: FieldDisplays
  labelWidth: number
  /** The first day of the timeline. */
  start: string
  dayWidth: number
  today: string
  /** The drag on this row, if any. */
  live: GanttDrag | null
  editable: boolean
  /** Moved among the rows of its column, and to another, by its grip. */
  sortable?: boolean
  actions: GanttActions
}): ReactElement {
  const { t, lang } = useI18n()
  const spanLabel = useSpanLabel()
  const x = (day: string) => daysBetween(start, day) * dayWidth
  const place = (span: Span) => ({
    left: x(span.start),
    width: (daysBetween(span.start, span.end) + 1) * dayWidth
  })
  const saved = spanOf(task)
  const span = saved && live?.moved ? dragged(saved, live) : saved
  const name = <GanttName task={task} done={done} onOpen={actions.open} />
  // A function, not a component: a component made on each render would be
  // mounted again on each one, losing the bar's focus.
  const row = (props: ComponentProps<typeof GanttRow>) =>
    sortable ? (
      <SortableGanttRow
        {...props}
        id={task.id}
        description={t('drag.card')}
        gripLabel={t('gantt.move', { task: `${task.key} ${task.title}` })}
      />
    ) : (
      <GanttRow {...props} />
    )
  const deadline = task.deadline && (
    <GanttDeadline
      center={x(task.deadline) + dayWidth / 2}
      label={t('dates.deadlineOn', { date: formatDay(task.deadline, lang) })}
      passed={!done && task.deadline < today}
    />
  )

  if (!span) {
    const drawing = live && drawnSpan(live, dayAtOf(start, dayWidth))
    return row({
      labelWidth,
      label: name,
      hint: editable ? { text: t('gantt.drawHint') } : undefined,
      onTrackPointerDown: editable ? actions.begin(task, 'draw') : undefined,
      children: (
        <>
          {drawing && <GanttGhost {...place(drawing)} />}
          {deadline}
        </>
      )
    })
  }

  // From the keyboard, the arrows move a bar by a day, with Shift its end
  // and with Alt its start.
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    const amount = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (amount === undefined) return
    event.preventDefault()
    actions.change(
      task,
      event.shiftKey
        ? endAt(task, addDays(span.end, amount))
        : event.altKey
          ? startAt(task, addDays(span.start, amount))
          : moveBy(task, amount)
    )
  }
  const { left, width } = place(span)
  // Late once its due date is past: a start date alone is never late.
  const late = !done && task.dueDate !== null && span.end < today
  return row({
    labelWidth,
    label: name,
    children: (
      <>
        <GanttBar
          left={left}
          width={width}
          tone={done ? 'done' : late ? 'error' : 'neutral'}
          label={t('gantt.bar', {
            task: `${task.key} ${task.title}`,
            span: spanLabel(span)
          })}
          description={editable ? t('gantt.instructions') : undefined}
          outside={width < ROOMY}
          stickAt={labelWidth + 8}
          dragging={live?.moved ?? false}
          onClick={() => {
            if (actions.clicks()) actions.open(task.key)
          }}
          onKeyDown={editable ? keys : undefined}
          onMovePointerDown={editable ? actions.begin(task, 'move') : undefined}
          onStartPointerDown={
            editable ? actions.begin(task, 'start') : undefined
          }
          onEndPointerDown={editable ? actions.begin(task, 'end') : undefined}
        >
          <GanttFacts task={task} done={done} fields={fields} />
        </GanttBar>
        {deadline}
      </>
    )
  })
})
