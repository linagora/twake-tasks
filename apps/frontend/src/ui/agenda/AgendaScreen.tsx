import {
  Calendar,
  CalendarToday,
  CheckCircle,
  CheckList,
  Filter,
  Pen,
  Plus,
  Profile
} from '@linagora/twake-icons'
import {
  Button,
  Checkbox,
  FormControlLabel,
  Link,
  ToggleButton,
  Typography
} from '@linagora/twake-mui'
import { memo, useState, type ReactElement, type ReactNode } from 'react'
import { useParams } from 'react-router'

import {
  ApiError,
  type AgendaTask,
  type SearchResult
} from '@/application/boards'
import { addDays } from '@/application/reschedule'
import {
  Card,
  CardTitle,
  Column,
  Columns,
  EmptyColumn,
  LabelChip,
  Meta,
  MetaChip
} from '@/ds/Columns'
import { displayName } from '@/domain/person'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Highlight } from '@/ds/Highlight'
import { Icon } from '@/ds/Icon'
import { ViewToggleGroup } from '@/ds/PageHeader'
import { TaskGroup, TaskRow } from '@/ds/TaskList'
import {
  BoardChip,
  StatCards,
  TaskTable,
  TaskTableGroup,
  TaskTableRow
} from '@/ds/TaskTable'
import {
  AgendaTaskPanel,
  useAgendaPanels,
  type AgendaPanels
} from '@/ui/agenda/AgendaTaskPanel'
import { useFilterBoards } from '@/ui/agenda/filterBoards'
import { QuickActions } from '@/ui/agenda/QuickActions'
import { FilterForm } from '@/ui/agenda/FiltersScreen'
import { useBoardName } from '@/ui/boards/BoardsScreen'
import { OriginContext, PageCrumbs, type Origin } from '@/ui/boards/Crumbs'
import { formatDay, localDay, localToday, shortDay } from '@/ui/boards/dueLabel'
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
  highlight = ''
}: {
  label: string
  tasks: (AgendaTask | SearchResult)[]
  /** The whole list, so a parent in another group holds its sub-task's panel. */
  listed?: (AgendaTask | SearchResult)[]
  highlight?: string
}): ReactElement {
  const contextOf = useContextOf()
  const panels = useAgendaPanels(listed)
  return (
    <TaskGroup label={label} count={tasks.length}>
      {tasks.map(task => (
        <AgendaRow
          key={task.id}
          task={task}
          context={contextOf(task)}
          open={panels.isOpen(task.key)}
          onShow={panels.show}
          highlight={highlight}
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
  highlight
}: {
  task: AgendaTask | SearchResult
  context: string
  open: boolean
  onShow: AgendaPanels['show']
  highlight: string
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
          <DueChip task={task} />
          {task.labels.map(label => (
            <LabelChip key={label.id} name={label.name} color={label.color} />
          ))}
          {task.assignees.length > 0 && <Assignees people={task.assignees} />}
        </>
      }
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
          {filter && (
            <Button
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
          <FilterForm
            filter={filter}
            onClose={() => {
              setEditing(false)
            }}
          />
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
              <Button startIcon={<Icon icon={Pen} />} onClick={edit}>
                {t('filters.edit', { name: filter.name })}
              </Button>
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
  const { openNewTask } = useNewTaskParam()
  const [span, setSpan] = useUpcomingSpan()
  const agenda = useAgenda(view, span)
  const title = 'title' in props ? props.title : t(`agenda.${props.view}`)
  const actions =
    'actions' in props ? (
      props.actions
    ) : view === 'mine' ? (
      <>
        <CalendarFeedButton />
        <NewTaskButton view={view} />
      </>
    ) : view === 'upcoming' ? (
      <>
        <SpanToggle value={span} onChange={setSpan} />
        <NewTaskButton view={view} />
      </>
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
          ) : view === 'mine' ? (
            <MyTasks today={agenda.data.today} tasks={tasks} />
          ) : (
            <ByDue
              today={agenda.data.today}
              tasks={tasks}
              onAdd={
                typeof view === 'string'
                  ? day => {
                      openNewTask({ dueDate: day })
                    }
                  : undefined
              }
            />
          ))}
      </main>
    </OriginContext>
  )
}

function ByDue({
  today,
  tasks,
  onAdd
}: {
  today: string
  tasks: AgendaTask[]
  onAdd: ((day: string) => void) | undefined
}): ReactElement {
  const byDue = useByDue()
  return (
    <TaskTableList
      groups={byDue(tasks, today)}
      tasks={tasks}
      quick={false}
      onAdd={onAdd}
    />
  )
}

function NewTaskButton({
  view
}: {
  view: 'today' | 'upcoming' | 'mine'
}): ReactElement {
  const { t } = useI18n()
  const { openNewTask } = useNewTaskParam()
  return (
    <Button
      variant="secondary"
      startIcon={<Icon icon={Plus} />}
      onClick={() => {
        openNewTask(agendaPreset(view))
      }}
    >
      {t('agenda.newTask')}
    </Button>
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
    scope: 'agenda.upcomingScope',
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

interface TableGroup {
  /** Two boards of different projects can share a name. */
  id?: string
  label: string
  tasks: AgendaTask[]
  tone?: 'error'
  /** The day its tasks are due on, where a task can be added. */
  day?: string
}

// A done task is never late: a filter of any status lists it under its day.
const isLate = (task: AgendaTask, today: string) =>
  task.completedAt === null && task.dueDate !== null && task.dueDate < today

const isOpen = (task: AgendaTask) => task.completedAt === null

function useDayLabel(): (day: string, today: string) => string {
  const { t, lang } = useI18n()
  return (day, today) => {
    const weekday = new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      timeZone: 'UTC'
    }).format(new Date(day))
    const name =
      day === today
        ? t('agenda.today')
        : weekday.charAt(0).toLocaleUpperCase(lang) + weekday.slice(1)
    return `${name} · ${shortDay(day, lang)}`
  }
}

function useByDue(): (tasks: AgendaTask[], today: string) => TableGroup[] {
  const { t } = useI18n()
  const dayLabel = useDayLabel()
  return (tasks, today) => {
    const late = tasks.filter(task => isLate(task, today))
    const onTime = tasks.filter(task => !isLate(task, today))
    const days = [
      ...new Set(onTime.flatMap(task => (task.dueDate ? [task.dueDate] : [])))
    ].sort()
    const undated = tasks.filter(task => task.dueDate === null)
    return [
      ...(late.length > 0
        ? [{ label: t('agenda.overdue'), tasks: late, tone: 'error' as const }]
        : []),
      ...days.map(day => ({
        label: dayLabel(day, today),
        tasks: onTime.filter(task => task.dueDate === day),
        // Completed tasks list past days, where no task is added.
        ...(day >= today && { day })
      })),
      ...(undated.length > 0
        ? [{ label: t('agenda.noDate'), tasks: undated }]
        : [])
    ]
  }
}

function useByBoard(): (tasks: AgendaTask[]) => TableGroup[] {
  const boardName = useBoardName()
  return tasks =>
    [...new Map(tasks.map(task => [task.boardId, task])).values()]
      .map(({ boardId, boardName: name }) => ({
        id: boardId,
        label: boardName({ id: boardId, name }),
        tasks: tasks.filter(task => task.boardId === boardId)
      }))
      .sort((one, other) => one.label.localeCompare(other.label))
}

function useByPriority(): (tasks: AgendaTask[]) => TableGroup[] {
  const { t } = useI18n()
  return tasks =>
    ([1, 2, 3, 4, null] as const)
      .map(priority => ({
        label:
          priority === null
            ? t('agenda.noPriority')
            : t('board.priorityLabel', { level: priority }),
        tasks: tasks.filter(task => task.priority === priority)
      }))
      .filter(group => group.tasks.length > 0)
}

function TaskTableList({
  groups,
  tasks,
  quick,
  onAdd
}: {
  groups: TableGroup[]
  /** The whole list, so a parent in another group holds its sub-task's panel. */
  tasks: AgendaTask[]
  quick: boolean
  onAdd?: ((day: string) => void) | undefined
}): ReactElement {
  const { t } = useI18n()
  const panels = useAgendaPanels(tasks)
  return (
    <TaskTable>
      {groups.map(group => {
        const { day } = group
        return (
          <TaskTableGroup
            key={group.id ?? group.label}
            label={group.label}
            count={group.tasks.length}
            tone={group.tone}
            icon={
              group.tone === 'error' && <Icon icon={CalendarToday} size={14} />
            }
            add={
              day !== undefined && onAdd
                ? {
                    label: t('agenda.addOn', { day: group.label }),
                    onClick: () => {
                      onAdd(day)
                    }
                  }
                : undefined
            }
          >
            {group.tasks.map(task => (
              <TableRow
                key={task.id}
                task={task}
                open={panels.isOpen(task.key)}
                onShow={panels.show}
                quick={quick && isOpen(task)}
              />
            ))}
          </TaskTableGroup>
        )
      })}
    </TaskTable>
  )
}

const TableRow = memo(function TableRow({
  task,
  open,
  onShow,
  quick
}: {
  task: AgendaTask
  open: boolean
  onShow: AgendaPanels['show']
  quick: boolean
}): ReactElement {
  const { t } = useI18n()
  const boardName = useBoardName()
  return (
    <TaskTableRow
      label={`${task.key} ${task.title}`}
      done={!isOpen(task)}
      title={
        <>
          <Link
            component="button"
            variant="body1"
            color="inherit"
            underline="hover"
            className="u-ta-left"
            onClick={() => {
              onShow(task.key)
            }}
          >
            {task.title}
          </Link>
          {open && <AgendaTaskPanel task={task} />}
          {task.parentTitle && (
            <Typography variant="caption" color="textSecondary" noWrap>
              {t('agenda.subtaskOf', { title: task.parentTitle })}
            </Typography>
          )}
          {task.labels.map(label => (
            <LabelChip key={label.id} name={label.name} color={label.color} />
          ))}
        </>
      }
      taskKey={task.key}
      board={
        <BoardChip
          name={boardName({ id: task.boardId, name: task.boardName })}
        />
      }
      subtasks={
        task.subtasks && (
          <MetaChip
            icon={<Icon icon={CheckList} />}
            label={t('board.subtaskProgress', task.subtasks)}
          >
            {`${String(task.subtasks.done)}/${String(task.subtasks.total)}`}
          </MetaChip>
        )
      }
      priority={
        task.priority !== null && <PriorityChip priority={task.priority} />
      }
      due={<DueChip task={task} />}
      people={
        task.assignees.length > 0 && <Assignees people={task.assignees} />
      }
      actions={quick && <QuickActions task={task} />}
    />
  )
})

const GROUPINGS = ['due', 'board', 'priority'] as const
type Grouping = (typeof GROUPINGS)[number]

const useGrouping = () =>
  useStoredChoice<Grouping>('twake-tasks:mine-group', GROUPINGS)

function endOfWeek(today: string): string {
  // Weeks start on Monday, so Sunday ends them.
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  return addDays(today, (7 - weekday) % 7)
}

function MyTasks({
  today,
  tasks
}: {
  today: string
  tasks: AgendaTask[]
}): ReactElement {
  const { t } = useI18n()
  const { openNewTask } = useNewTaskParam()
  const [grouping, setGrouping] = useGrouping()
  const [showCompleted, setShowCompleted] = useState(false)
  const byDue = useByDue()
  const byBoard = useByBoard()
  const byPriority = useByPriority()
  const open = tasks.filter(isOpen)
  const completed = tasks.length - open.length
  const weekEnd = endOfWeek(today)
  const listed = showCompleted ? tasks : open
  const groups =
    grouping === 'board'
      ? byBoard(listed)
      : grouping === 'priority'
        ? byPriority(listed)
        : byDue(listed, today)
  return (
    <>
      <StatCards
        label={t('agenda.stats')}
        stats={[
          { label: t('agenda.statOpen'), value: open.length },
          {
            label: t('agenda.statLate'),
            value: open.filter(task => isLate(task, today)).length
          },
          {
            label: t('agenda.statToday'),
            value: open.filter(task => task.dueDate === today).length
          },
          {
            label: t('agenda.statWeek'),
            value: open.filter(
              task =>
                task.dueDate !== null &&
                task.dueDate >= today &&
                task.dueDate <= weekEnd
            ).length
          }
        ]}
      />
      <div className="u-flex u-flex-wrap u-flex-items-center u-flex-justify-between u-mb-1">
        <div className="u-flex u-flex-items-center">
          <Typography
            id="mine-grouping"
            variant="caption"
            color="textSecondary"
            className="u-mr-1"
          >
            {t('agenda.groupBy')}
          </Typography>
          <ViewToggleGroup
            exclusive
            size="small"
            value={grouping}
            aria-labelledby="mine-grouping"
            onChange={(_event, next: Grouping | null) => {
              if (next) setGrouping(next)
            }}
          >
            {GROUPINGS.map(each => (
              <ToggleButton key={each} value={each}>
                {t(`agenda.grouping.${each}`)}
              </ToggleButton>
            ))}
          </ViewToggleGroup>
        </div>
        <FormControlLabel
          control={
            <Checkbox
              checked={showCompleted}
              onChange={event => {
                setShowCompleted(event.target.checked)
              }}
            />
          }
          label={t('agenda.showCompleted', { count: completed })}
        />
      </div>
      {listed.length === 0 ? (
        <AgendaEmpty view="mine" />
      ) : (
        <TaskTableList
          groups={groups}
          tasks={listed}
          quick
          onAdd={day => {
            openNewTask({ dueDate: day, assignToMe: true })
          }}
        />
      )}
    </>
  )
}
