import {
  Calendar,
  CalendarToday,
  CheckCircle,
  Filter,
  Pen,
  Plus,
  Profile
} from '@linagora/twake-icons'
import { Button, Link, ToggleButton, Typography } from '@linagora/twake-mui'
import { memo, useState, type ReactElement, type ReactNode } from 'react'
import { useParams } from 'react-router'

import {
  ApiError,
  type AgendaTask,
  type SearchResult
} from '@/application/boards'
import {
  Card,
  CardTitle,
  Column,
  Columns,
  EmptyColumn,
  LabelChip,
  Meta
} from '@/ds/Columns'
import { displayName } from '@/domain/person'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Highlight } from '@/ds/Highlight'
import { Icon } from '@/ds/Icon'
import { ViewToggleGroup } from '@/ds/PageHeader'
import { TaskGroup, TaskRow } from '@/ds/TaskList'
import {
  AgendaTaskPanel,
  useAgendaPanels,
  type AgendaPanels
} from '@/ui/agenda/AgendaTaskPanel'
import { useFilterBoards } from '@/ui/agenda/filterBoards'
import { QuickActions } from '@/ui/agenda/QuickActions'
import { FilterForm } from '@/ui/agenda/FiltersScreen'
import { focusOnMount } from '@/ui/focusOnMount'
import { useBoardName } from '@/ui/boards/BoardsScreen'
import { OriginContext, PageCrumbs, type Origin } from '@/ui/boards/Crumbs'
import { formatDay, localDay, localToday } from '@/ui/boards/dueLabel'
import { LayoutToggle } from '@/ui/boards/Layouts'
import { Assignees, DueChip, PriorityChip } from '@/ui/boards/TaskFacts'
import {
  UPCOMING_SPANS,
  useAgenda,
  type AgendaView,
  type UpcomingSpan
} from '@/ui/queries/agenda'
import { useFilters } from '@/ui/queries/filters'
import { useI18n } from '@/ui/i18n/useI18n'
import { CalendarFeedDialog } from '@/ui/settings/CalendarFeedSettings'
import { NotFoundScreen } from '@/ui/shell/Problems'
import { agendaPreset, useNewTaskParam } from '@/ui/shell/useNewTaskParam'
import { useDocumentTitle } from '@/ui/useDocumentTitle'

function useContextOf(): (task: AgendaTask) => string {
  const { t } = useI18n()
  const boardName = useBoardName()
  return task =>
    [
      task.key,
      boardName({ id: task.boardId, name: task.boardName }),
      task.parentTitle && t('agenda.subtaskOf', { title: task.parentTitle })
    ]
      .filter(Boolean)
      .join(' · ')
}

export function Group({
  label,
  tasks,
  listed = tasks,
  tone,
  dated = false,
  highlight = '',
  quick = false
}: {
  label: string
  tasks: (AgendaTask | SearchResult)[]
  /** The whole list, so a parent in another group holds its sub-task's panel. */
  listed?: (AgendaTask | SearchResult)[]
  tone?: 'error'
  dated?: boolean
  highlight?: string
  quick?: boolean
}): ReactElement {
  const contextOf = useContextOf()
  const panels = useAgendaPanels(listed)
  return (
    <TaskGroup label={label} count={tasks.length} tone={tone}>
      {tasks.map(task => (
        <AgendaRow
          key={task.id}
          task={task}
          context={contextOf(task)}
          open={panels.isOpen(task.key)}
          onShow={panels.show}
          showDue={!dated}
          highlight={highlight}
          quick={quick}
        />
      ))}
    </TaskGroup>
  )
}

const AgendaRow = memo(function AgendaRow({
  task,
  context,
  open,
  onShow,
  showDue,
  highlight,
  quick
}: {
  task: AgendaTask | SearchResult
  context: string
  open: boolean
  onShow: AgendaPanels['show']
  showDue: boolean
  highlight: string
  quick: boolean
}): ReactElement {
  const { t } = useI18n()
  const match = 'match' in task ? task.match : null
  const comment = match?.field === 'comment' ? match : null

  return (
    <TaskRow
      label={`${task.key} ${task.title}`}
      title={
        <>
          <Link
            component="button"
            variant="body2"
            className="u-ta-left"
            onClick={() => {
              onShow(task.key, comment?.commentId)
            }}
          >
            <Highlight text={task.title} query={highlight} />
          </Link>
          {open && <AgendaTaskPanel task={task} />}
        </>
      }
      context={context}
      excerpt={
        comment ? (
          <>
            {t('search.match.comment', { name: displayName(comment.author) })}{' '}
            <Highlight text={comment.text} query={highlight} />
          </>
        ) : (
          'excerpt' in task &&
          task.excerpt && <Highlight text={task.excerpt} query={highlight} />
        )
      }
      facts={
        <>
          {task.priority !== null && <PriorityChip priority={task.priority} />}
          {showDue && <DueChip task={task} />}
          {task.labels.map(label => (
            <LabelChip key={label.id} name={label.name} color={label.color} />
          ))}
          {task.assignees.length > 0 && <Assignees people={task.assignees} />}
        </>
      }
      trailing={quick && <QuickActions task={task} />}
    />
  )
})

const FILTER_LAYOUTS = ['list', 'board'] as const
type FilterLayout = (typeof FILTER_LAYOUTS)[number]

// Open tasks only, so done and canceled get no column. A task outside any
// section is to do.
const OPEN_CATEGORIES = ['backlog', 'unstarted', 'started'] as const

// Remembered on this device only: the server stores neither a filter's layout
// nor the Upcoming span.
function useStoredChoice<T extends string | number>(
  key: string,
  choices: readonly [T, ...T[]]
) {
  const [choice, setChoice] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return choices.find(each => String(each) === saved) ?? choices[0]
    } catch {
      return choices[0]
    }
  })
  const choose = (next: T) => {
    setChoice(next)
    try {
      localStorage.setItem(key, String(next))
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  }
  return [choice, choose] as const
}

const useFilterLayout = (filterId: string) =>
  useStoredChoice<FilterLayout>(`filter-layout:${filterId}`, FILTER_LAYOUTS)

const useUpcomingSpan = () =>
  useStoredChoice<UpcomingSpan>('twake-tasks:upcoming-days', UPCOMING_SPANS)

export function FilterScreen(): ReactElement {
  const { filterId = '' } = useParams()
  return <FilterView key={filterId} filterId={filterId} />
}

function FilterView({ filterId }: { filterId: string }): ReactElement {
  const { t } = useI18n()
  const filters = useFilters()
  const agenda = useAgenda({ filterId })
  const [layout, setLayout] = useFilterLayout(filterId)
  const [editing, setEditing] = useState(false)
  // The Edit button takes the focus back from the form that replaced it
  const [closed, setClosed] = useState(false)
  const filter = filters.data?.find(each => each.id === filterId)
  const status = filter?.criteria.status ?? 'open'
  const boards = useFilterBoards()
  const boardsGone =
    boards.loaded &&
    filter?.criteria.board?.every(id => boards.nameOf(id) === undefined)
  const edit = () => {
    setEditing(true)
  }
  if (agenda.error instanceof ApiError && agenda.error.status === 404) {
    return (
      <NotFoundScreen
        title={t('filters.notFound')}
        back={{ to: '/filters', label: t('filters.back') }}
      />
    )
  }
  return (
    <AgendaScreen
      view={{ filterId }}
      title={filter?.name ?? ''}
      origin={{ icon: Filter, label: t('filters.title'), to: '/filters' }}
      actions={
        <>
          {filter && !editing && (
            <Button
              ref={closed ? focusOnMount : undefined}
              variant="secondary"
              startIcon={<Icon icon={Pen} />}
              onClick={edit}
            >
              {t('filters.editTitle')}
            </Button>
          )}
          <LayoutToggle
            layouts={FILTER_LAYOUTS}
            value={layout}
            onChange={setLayout}
          />
        </>
      }
      form={
        filter &&
        editing && (
          <div className="u-mb-2">
            <FilterForm
              filter={filter}
              onClose={() => {
                setClosed(true)
                setEditing(false)
              }}
            />
          </div>
        )
      }
      body={
        layout === 'board'
          ? tasks => <ByStatus tasks={tasks} status={status} />
          : status === 'done'
            ? tasks => <ByCompletion tasks={tasks} />
            : undefined
      }
      empty={
        filter &&
        boardsGone && (
          <EmptyState
            icon={Filter}
            illustrated
            title={t('filters.boardGone')}
            action={
              !editing && (
                <Button startIcon={<Icon icon={Pen} />} onClick={edit}>
                  {t('filters.edit', { name: filter.name })}
                </Button>
              )
            }
          />
        )
      }
    />
  )
}

// A done task shows as completed wherever its section is.
const categoryOf = (task: AgendaTask) =>
  task.completedAt === null ? (task.category ?? 'unstarted') : 'completed'

const COLUMNS = {
  open: OPEN_CATEGORIES,
  done: ['completed'],
  any: [...OPEN_CATEGORIES, 'completed']
} as const

function ByStatus({
  tasks,
  status = 'open'
}: {
  tasks: AgendaTask[]
  status?: keyof typeof COLUMNS
}): ReactElement {
  const { t } = useI18n()
  const contextOf = useContextOf()
  const panels = useAgendaPanels(tasks)
  const columns = COLUMNS[status]
    .map(category => ({
      category,
      tasks: tasks.filter(task => categoryOf(task) === category)
    }))
    .filter(column => column.category !== 'backlog' || column.tasks.length > 0)
  return (
    <Columns>
      {columns.map(column => (
        <Column
          key={column.category}
          title={t(`section.category.${column.category}`)}
          count={column.tasks.length}
        >
          {column.tasks.map(task => (
            <FilterCard
              key={task.id}
              task={task}
              context={contextOf(task)}
              open={panels.isOpen(task.key)}
              onShow={panels.show}
            />
          ))}
          {column.tasks.length === 0 && (
            <EmptyColumn label={t('board.emptyColumn')} />
          )}
        </Column>
      ))}
    </Columns>
  )
}

const FilterCard = memo(function FilterCard({
  task,
  context,
  open,
  onShow
}: {
  task: AgendaTask
  context: string
  open: boolean
  onShow: AgendaPanels['show']
}): ReactElement {
  return (
    <Card label={`${task.key} ${task.title}`}>
      <Typography variant="caption" color="textSecondary">
        {context}
      </Typography>
      <CardTitle>
        <Link
          component="button"
          color="inherit"
          underline="none"
          className="u-ta-left"
          onClick={() => {
            onShow(task.key)
          }}
        >
          {task.title}
        </Link>
        {open && <AgendaTaskPanel task={task} />}
      </CardTitle>
      {(task.priority !== null ||
        task.dueDate !== null ||
        task.labels.length > 0 ||
        task.assignees.length > 0) && (
        <Meta>
          {task.priority !== null && <PriorityChip priority={task.priority} />}
          <DueChip task={task} />
          {task.labels.map(label => (
            <LabelChip key={label.id} name={label.name} color={label.color} />
          ))}
          {task.assignees.length > 0 && <Assignees people={task.assignees} />}
        </Meta>
      )}
    </Card>
  )
})

const AGENDA_ICONS = {
  today: CalendarToday,
  upcoming: Calendar,
  mine: Profile
} as const

export function AgendaScreen(
  props:
    | { view: 'today' | 'upcoming' | 'mine' }
    | {
        view: AgendaView
        title: string
        origin: Origin
        actions?: ReactNode
        form?: ReactNode
        body?: ((tasks: AgendaTask[]) => ReactNode) | undefined
        empty?: ReactNode
      }
): ReactElement {
  const { t } = useI18n()
  const { view } = props
  const [span, setSpan] = useUpcomingSpan()
  const agenda = useAgenda(view, span)
  const title = 'title' in props ? props.title : t(`agenda.${props.view}`)
  const actions =
    'actions' in props ? (
      props.actions
    ) : view === 'mine' ? (
      <CalendarFeedButton />
    ) : view === 'upcoming' ? (
      <SpanToggle value={span} onChange={setSpan} />
    ) : undefined
  const form = 'form' in props ? props.form : undefined
  const body = 'body' in props ? props.body : undefined
  const origin: Origin =
    'origin' in props
      ? props.origin
      : {
          icon: AGENDA_ICONS[props.view],
          label: t(`agenda.${props.view}`),
          to: `/${props.view}`
        }
  useDocumentTitle(title || null)

  const tasks = agenda.data?.tasks ?? []
  const empty = agenda.isSuccess && tasks.length === 0

  return (
    <OriginContext value={origin}>
      <main className="u-ph-2 u-pt-half u-pb-2">
        <PageCrumbs
          origin={origin}
          current={'origin' in props ? title || '…' : undefined}
          heading
          actions={actions}
        />
        {typeof view === 'string' && (
          <Typography variant="body2" color="textSecondary" className="u-mb-1">
            {t(EMPTY_AGENDA[view].scope)}
          </Typography>
        )}
        {form}
        {agenda.isError && (
          <Typography role="alert">{t('agenda.loadFailed')}</Typography>
        )}
        {agenda.isPending && <ListSkeleton label={t('app.loading')} />}
        {empty &&
          (typeof view === 'string' ? (
            <AgendaEmpty view={view} />
          ) : 'empty' in props && props.empty ? (
            props.empty
          ) : (
            <EmptyState
              icon={Filter}
              illustrated
              title={t('agenda.filterEmpty')}
            />
          ))}
        {agenda.data &&
          !empty &&
          (body ? (
            body(tasks)
          ) : (
            <ByDay
              today={agenda.data.today}
              tasks={tasks}
              quick={view === 'mine'}
            />
          ))}
      </main>
    </OriginContext>
  )
}

function SpanToggle({
  value,
  onChange
}: {
  value: UpcomingSpan
  onChange: (span: UpcomingSpan) => void
}): ReactElement {
  const { t } = useI18n()
  return (
    <ViewToggleGroup
      exclusive
      size="small"
      value={value}
      aria-label={t('agenda.span')}
      onChange={(_event, span: UpcomingSpan | null) => {
        if (span) onChange(span)
      }}
    >
      {UPCOMING_SPANS.map(span => (
        <ToggleButton key={span} value={span}>
          {t('agenda.days', { smart_count: span })}
        </ToggleButton>
      ))}
    </ViewToggleGroup>
  )
}

function CalendarFeedButton(): ReactElement {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="secondary"
        startIcon={<Icon icon={Calendar} />}
        onClick={() => {
          setOpen(true)
        }}
      >
        {t('calendarFeed.subscribe')}
      </Button>
      {open && (
        <CalendarFeedDialog
          onClose={() => {
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

const EMPTY_AGENDA = {
  today: {
    icon: CheckCircle,
    scope: 'agenda.scope',
    title: 'agenda.todayEmpty'
  },
  upcoming: {
    icon: CheckCircle,
    scope: 'agenda.scope',
    title: 'agenda.upcomingEmpty'
  },
  mine: {
    icon: Profile,
    scope: 'agenda.mineScope',
    title: 'agenda.mineEmpty'
  }
} as const

function AgendaEmpty({
  view
}: {
  view: 'today' | 'upcoming' | 'mine'
}): ReactElement {
  const { t } = useI18n()
  const { openNewTask } = useNewTaskParam()
  const { icon, title } = EMPTY_AGENDA[view]
  return (
    <EmptyState
      icon={icon}
      illustrated
      title={t(title)}
      action={
        <Button
          startIcon={<Icon icon={Plus} />}
          onClick={() => {
            openNewTask(agendaPreset(view))
          }}
        >
          {t('newTask.open')}
        </Button>
      }
    />
  )
}

/** Done tasks, the latest completed first, under the day of their completion. */
function ByCompletion({ tasks }: { tasks: AgendaTask[] }): ReactElement {
  const { t, lang } = useI18n()
  const today = localToday()
  const dayOf = (task: AgendaTask) =>
    task.completedAt === null ? '' : localDay(new Date(task.completedAt))
  const days = [...new Set(tasks.map(dayOf))]
  return (
    <>
      {days.map(day => (
        <Group
          key={day}
          label={
            day === today
              ? t('filters.completedToday')
              : t('filters.completedOn', { day: formatDay(day, lang) })
          }
          tasks={tasks.filter(task => dayOf(task) === day)}
          listed={tasks}
        />
      ))}
    </>
  )
}

function ByDay({
  today,
  tasks,
  quick
}: {
  today: string
  tasks: AgendaTask[]
  quick: boolean
}): ReactElement {
  const { t, lang } = useI18n()
  // A done task is never late: a filter of any status lists it under its day.
  const late = (task: AgendaTask) =>
    task.completedAt === null && task.dueDate !== null && task.dueDate < today
  const overdue = tasks.filter(late)
  const undated = tasks.filter(task => task.dueDate === null)
  const onTime = tasks.filter(task => !late(task))
  const days = [
    ...new Set(onTime.flatMap(task => (task.dueDate ? [task.dueDate] : [])))
  ]
  return (
    <>
      {overdue.length > 0 && (
        <Group
          label={t('agenda.overdue')}
          tasks={overdue}
          listed={tasks}
          tone="error"
          quick={quick}
        />
      )}
      {days.map(day => (
        <Group
          key={day}
          label={day === today ? t('agenda.today') : formatDay(day, lang)}
          tasks={onTime.filter(task => task.dueDate === day)}
          listed={tasks}
          dated
          quick={quick}
        />
      ))}
      {undated.length > 0 && (
        <Group
          label={t('agenda.noDate')}
          tasks={undated}
          listed={tasks}
          quick={quick}
        />
      )}
    </>
  )
}
