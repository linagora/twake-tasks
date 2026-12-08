import {
  Bell,
  CalendarToday,
  Copy,
  Flag,
  Folder,
  Mosaic
} from '@linagora/twake-icons'
import { Link, Typography } from '@linagora/twake-mui'
import { useId, useRef, useState, type ReactElement } from 'react'
import { Link as RouterLink, useMatch, useParams } from 'react-router'

import { Icon } from '@/ds/Icon'
import {
  Properties,
  Property,
  PropertySelect,
  PropertyText,
  TitleInput
} from '@/ds/SidePanel'
import type { Board, Task } from '@/domain/board'
import {
  DEFAULT_FIELD_DISPLAYS,
  shows,
  type BuiltInField
} from '@/domain/fields'
import { useBoardName, useProjectName } from '@/ui/boards/BoardsScreen'
import { CustomFields } from '@/ui/boards/CustomFields'
import { Dates } from '@/ui/boards/Dates'
import { Dependencies } from '@/ui/boards/Dependencies'
import { useTaskEdit } from '@/ui/queries/boards'
import { useMoveTask } from '@/ui/queries/tasks'
import { Reminders } from '@/ui/boards/Reminders'
import { PriorityChip } from '@/ui/boards/TaskFacts'
import { AssigneesRow, LabelsRow } from '@/ui/boards/TaskTagRows'
import { TimeTracking } from '@/ui/boards/TimeTracking'
import { EMBED_PREFIX } from '@/ui/embed/twakeSpace'
import { useI18n } from '@/ui/i18n/useI18n'

const PRIORITIES = [1, 2, 3, 4] as const

export function TaskProperties({
  task,
  boardId,
  board,
  editable,
  archived
}: {
  task: Task
  boardId: string
  board: Board | undefined
  editable: boolean
  archived: boolean
}): ReactElement {
  const { t } = useI18n()
  // Before the board is read, every field shows as a board shows them by default.
  const fields = board?.fields ?? DEFAULT_FIELD_DISPLAYS
  const shown = (field: BuiltInField) => shows(fields[field], 'detail')

  return (
    <Properties>
      {board && <BoardRow board={board} />}
      {board && task.parentId === null && (
        <SectionRow
          task={task}
          boardId={boardId}
          editable={editable}
          sections={board.sections}
        />
      )}
      {task.template && <TemplateRow template={task.template} />}
      {shown('assignees') && (
        <AssigneesRow
          task={task}
          boardId={boardId}
          board={board}
          editable={editable}
        />
      )}
      {shown('labels') && (
        <LabelsRow
          task={task}
          boardId={boardId}
          board={board}
          editable={editable}
        />
      )}
      {shown('priority') && (
        <PriorityRow task={task} boardId={boardId} editable={editable} />
      )}
      {shown('dates') && (
        <Property icon={<Icon icon={CalendarToday} />} label={t('task.dates')}>
          <Dates task={task} boardId={boardId} editable={editable} />
        </Property>
      )}
      {(shown('timeTracking') ||
        task.spent !== null ||
        task.estimate !== null) && (
        <TimeTracking task={task} boardId={boardId} editable={editable} />
      )}
      {shown('dependencies') && (
        <Dependencies
          task={task}
          boardId={boardId}
          board={board}
          editable={editable && !archived}
        />
      )}
      {shown('reminders') && (
        <Property icon={<Icon icon={Bell} />} label={t('task.reminders')}>
          <Reminders task={task} boardId={boardId} archived={archived} />
        </Property>
      )}
      {board && (
        <CustomFields
          task={task}
          boardId={boardId}
          fields={board.customFields}
          editable={editable}
        />
      )}
    </Properties>
  )
}

export function Title({
  task,
  boardId,
  editable
}: {
  task: Task
  boardId: string
  editable: boolean
}): ReactElement {
  const { t } = useI18n()
  const [draft, setDraft] = useState(task.title)
  // Escape leaves the title as it was: the blur that follows saves nothing.
  const cancelled = useRef(false)
  const rename = useTaskEdit(boardId, task.id)

  if (!editable) {
    return (
      <Typography variant="h4" component="h2">
        {task.title}
      </Typography>
    )
  }
  return (
    <div>
      <TitleInput
        multiline
        value={draft}
        inputProps={{ 'aria-label': t('task.title'), maxLength: 500 }}
        onChange={event => {
          cancelled.current = false
          setDraft(event.target.value.replace(/\n/g, ''))
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.querySelector('textarea')?.blur()
          }
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            cancelled.current = true
            setDraft(task.title)
          }
        }}
        onBlur={() => {
          if (cancelled.current) {
            cancelled.current = false
            return
          }
          const title = draft.trim()
          if (!title) setDraft(task.title)
          else if (title !== task.title) rename.mutate({ title })
        }}
      />
      {rename.isError && (
        <Typography role="alert" variant="caption" color="error">
          {t('task.changeFailed')}
        </Typography>
      )}
    </div>
  )
}

function BoardRow({ board }: { board: Board }): ReactElement {
  const { t } = useI18n()
  const { projectId } = useParams()
  const projectName = useProjectName()(board.project)
  const name = useBoardName()(board)
  const to =
    projectId === undefined
      ? `/boards/${board.id}`
      : `${EMBED_PREFIX}${board.project.id}/boards/${board.id}`
  const onBoard = useMatch(to) !== null

  return (
    <Property icon={<Icon icon={Mosaic} />} label={t('task.board')}>
      <PropertyText variant="body2">
        {onBoard ? (
          name
        ) : (
          <Link component={RouterLink} to={to} underline="hover">
            {name}
          </Link>
        )}
        {projectName !== name && (
          <Typography component="span" variant="body2" color="textSecondary">
            {` · ${projectName}`}
          </Typography>
        )}
      </PropertyText>
    </Property>
  )
}

function TemplateRow({
  template
}: {
  template: NonNullable<Task['template']>
}): ReactElement {
  const { t } = useI18n()
  return (
    <Property icon={<Icon icon={Copy} />} label={t('task.template')}>
      <PropertyText variant="body2">{template.title}</PropertyText>
    </Property>
  )
}

function SectionRow({
  task,
  boardId,
  editable,
  sections
}: {
  task: Task
  boardId: string
  editable: boolean
  sections: { id: string; name: string }[]
}): ReactElement | null {
  const { t } = useI18n()
  const labelId = useId()
  const move = useMoveTask(boardId)
  const current = sections.find(section => section.id === task.sectionId)
  if (sections.length === 0) return null

  return (
    <Property
      id={labelId}
      icon={<Icon icon={Folder} />}
      label={t('task.section')}
    >
      {editable ? (
        <PropertySelect
          labelId={labelId}
          value={task.sectionId ?? ''}
          options={[
            ...(task.sectionId === null
              ? [{ value: '', label: t('board.noSection') }]
              : []),
            ...sections.map(section => ({
              value: section.id,
              label: section.name
            }))
          ]}
          onChange={(value: string) => {
            move.mutate({
              taskId: task.id,
              move: { sectionId: value === '' ? null : value }
            })
          }}
        />
      ) : (
        <PropertyText variant="body2">
          {current?.name ?? t('board.noSection')}
        </PropertyText>
      )}
    </Property>
  )
}

function PriorityRow({
  task,
  boardId,
  editable
}: {
  task: Task
  boardId: string
  editable: boolean
}): ReactElement {
  const { t } = useI18n()
  const labelId = useId()
  const edit = useTaskEdit(boardId, task.id)
  const name = (level: Task['priority']) =>
    level === null ? t('task.noPriority') : <PriorityChip priority={level} />

  return (
    <Property
      id={labelId}
      icon={<Icon icon={Flag} />}
      label={t('task.priority')}
    >
      {editable ? (
        <PropertySelect
          labelId={labelId}
          value={task.priority === null ? '' : String(task.priority)}
          options={[null, ...PRIORITIES].map(level => ({
            value: level === null ? '' : String(level),
            label: name(level)
          }))}
          onChange={value => {
            edit.mutate({
              priority:
                PRIORITIES.find(level => String(level) === value) ?? null
            })
          }}
        />
      ) : (
        <Typography variant="body2">{name(task.priority)}</Typography>
      )}
    </Property>
  )
}
