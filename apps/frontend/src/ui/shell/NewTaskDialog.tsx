import {
  Bell,
  Bottom,
  CalendarToday,
  Copy,
  Flag,
  Folder,
  Label,
  Mosaic,
  People,
  Pen,
  Right
} from '@linagora/twake-icons'
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  DropdownButton,
  FormControlLabel,
  IconButton,
  Stack,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useCallback, useId, useRef, useState, type ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router'

import type { NewReminder } from '@/application/boards'
import {
  defaultSection,
  UnfinishedTask,
  type NewTaskDraft,
  type StartedTask
} from '@/application/newTask'
import type { SavedTask } from '@/application/taskIntent'
import { ClosableTitle } from '@/ds/ClosableTitle'
import { LabelChip, PersonChip } from '@/ds/Columns'
import { DialogForm, DialogNotice } from '@/ds/DialogForm'
import { DiscardDialog } from '@/ds/DiscardDialog'
import { Icon } from '@/ds/Icon'
import { EditorActions, EditorPopover } from '@/ds/Pickers'
import { RichTextEditor } from '@/ds/RichText'
import { Inline, Properties, Property, PropertySelect } from '@/ds/SidePanel'
import { Toast } from '@/ds/Toast'
import { isShareable, type Priority, type Template } from '@/domain/board'
import { displayName } from '@/domain/person'
import { useBoardName, useProjectName } from '@/ui/boards/BoardsScreen'
import {
  dueChanges,
  DueFields,
  NO_DUE,
  RepeatFields,
  type DueDraft
} from '@/ui/boards/DueFields'
import {
  inDays,
  localZone,
  recurrenceLabel,
  shortDay,
  zonedInstant
} from '@/ui/boards/dueLabel'
import { LabelsMenu } from '@/ui/boards/LabelsMenu'
import { PeopleMenu } from '@/ui/boards/PeopleMenu'
import { PersonAvatar } from '@/ui/boards/PersonAvatar'
import { ReminderControls } from '@/ui/boards/Reminders'
import { useNewTask, useNewTaskBoard } from '@/ui/queries/tasks'
import { useTemplates } from '@/ui/queries/templates'
import { PriorityChip } from '@/ui/boards/TaskFacts'
import { MAX_DESCRIPTION, MAX_TITLE } from '@/ui/boards/TaskPanel'
import { useRichTextLabels } from '@/ui/boards/useRichTextLabels'
import { focusOnMount } from '@/ui/focusOnMount'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSession } from '@/ui/session/SessionGate'
import { useHighlightNewTask } from '@/ui/shell/NewTaskHighlight'
import { TemplatePicker } from '@/ui/shell/TemplatePicker'
import { useNewTaskParam, type NewTaskPreset } from '@/ui/shell/useNewTaskParam'

const PRIORITIES: Priority[] = [1, 2, 3, 4]

type MenuName = 'members' | 'labels' | 'due'

const EMPTY: Pick<NewTaskDraft, 'assigneeIds' | 'labelIds' | 'priority'> = {
  assigneeIds: [],
  labelIds: [],
  priority: null
}

const toggled = (ids: string[], id: string): string[] =>
  ids.includes(id) ? ids.filter(each => each !== id) : [...ids, id]

// Reminders are added after the task is created, and the server refuses one
// that would go off in the past. Due time and reminder share the local zone.
const goesOffInThePast = (
  reminder: NewReminder,
  due: Pick<NewTaskDraft, 'dueDate' | 'dueTime'>
): boolean =>
  ('at' in reminder
    ? Date.parse(reminder.at)
    : zonedInstant(`${due.dueDate ?? ''}T${due.dueTime ?? '09:00'}`).getTime() -
      reminder.beforeMinutes * 60_000) <= Date.now()

const CREATE_ANOTHER = 'twake-tasks.createAnother'

export interface CreatedTask extends SavedTask {
  board: string
  /** Its preset date or assignee was changed, so it may not be on the page. */
  elsewhere: boolean
}

// Relative to the layout route, so it stays in the app or in the project the
// embed shows.
const taskPath = (task: CreatedTask) =>
  `boards/${task.boardId}?task=${task.key}`

/**
 * The dialog, while the URL asks for it, then the alert saying the task was
 * created, with a link to it.
 */
export function NewTaskFromUrl({
  inBoardId,
  inProjectId
}: {
  inBoardId?: string | undefined
  inProjectId?: string | undefined
}): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { creating, preset, closeNewTask } = useNewTaskParam()
  const [created, setCreated] = useState<CreatedTask | null>(null)
  const highlight = useHighlightNewTask()
  const said =
    created &&
    t('newTask.createdIn', { title: created.title, board: created.board })

  return (
    <>
      {creating && (
        <NewTaskDialog
          inBoardId={inBoardId}
          inProjectId={inProjectId}
          preset={preset}
          onClose={closeNewTask}
          onCreated={(task, staysOpen) => {
            highlight(task.key)
            if (staysOpen) return
            closeNewTask()
            setCreated(task)
          }}
        />
      )}
      {created && (
        <Toast
          key={created.key}
          open
          // Longer when the task is not on the page, to leave time to see it.
          autoHideDuration={created.elsewhere ? 8000 : 4000}
          onClose={(_, reason) => {
            if (reason !== 'clickaway') setCreated(null)
          }}
        >
          <Alert
            severity="success"
            role="status"
            aria-label={said ?? undefined}
            action={
              <Button
                variant="text"
                size="small"
                onClick={() => {
                  setCreated(null)
                  void navigate(taskPath(created))
                }}
              >
                {t('newTask.seeTask')}
              </Button>
            }
          >
            {said}
          </Alert>
        </Toast>
      )}
    </>
  )
}

function useCreateAnother(): [boolean, (another: boolean) => void] {
  const [another, setAnother] = useState(() => {
    try {
      return localStorage.getItem(CREATE_ANOTHER) === 'true'
    } catch {
      return false
    }
  })
  const choose = (next: boolean) => {
    setAnother(next)
    try {
      localStorage.setItem(CREATE_ANOTHER, String(next))
    } catch {
      // Storage blocked: the choice lasts until the dialog closes.
    }
  }
  return [another, choose]
}

/**
 * Opened from a board, the task goes in that board unless another is picked,
 * else in the Inbox. Opened from a project, only its boards are offered.
 * Given a `request`, it serves another app: see its fields.
 */
export function NewTaskDialog({
  inBoardId,
  inProjectId,
  preset,
  request,
  onClose,
  onCreated
}: {
  inBoardId?: string | undefined
  inProjectId?: string | undefined
  preset: NewTaskPreset
  /**
   * Asked for by another app (the intents page): the form starts with these
   * texts, fills its frame, makes one task and links to no other page. A save
   * error shows above the actions, as the fields may be scrolled far.
   */
  request?: {
    title: string
    description: string
    /** The task was saved without all its details. */
    onUnfinished: (task: SavedTask) => void
  }
  onClose: () => void
  /** `staysOpen` for another task, else the dialog is to be closed. */
  onCreated: (task: CreatedTask, staysOpen: boolean) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const { user } = useSession()
  const navigate = useNavigate()
  const titleId = useId()
  const boardLabelId = useId()
  const sectionLabelId = useId()
  const priorityLabelId = useId()
  const richTextLabels = useRichTextLabels()
  const [title, setTitle] = useState(request?.title ?? '')
  const [untitled, setUntitled] = useState(false)
  const [description, setDescription] = useState(request?.description ?? '')
  // Remounts the description editor, which only reads its initial text.
  const [cleared, setCleared] = useState(0)
  const [details, setDetails] = useState(Boolean(request?.description))
  const [facts, setFacts] = useState(EMPTY)
  const [dates, setDates] = useState<DueDraft>({
    ...NO_DUE,
    dueDate: preset.dueDate ?? ''
  })
  const [reminders, setReminders] = useState<NewReminder[]>([])
  const [reminderError, setReminderError] = useState<string | null>(null)
  const [pastReminder, setPastReminder] = useState(false)
  // Who "me" is among the members is known once the board is loaded.
  const [assignMe, setAssignMe] = useState(preset.assignToMe ?? false)
  const [remembered, setAnother] = useCreateAnother()
  const another = !request && remembered
  const [last, setLast] = useState<CreatedTask | null>(null)
  const [asking, setAsking] = useState(false)
  const boardSelect = useRef<{ focus: () => void }>(null)
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const [pickedSection, setPickedSection] = useState<string | undefined>(
    undefined
  )
  const [menu, setMenu] = useState<{
    name: MenuName
    anchor: HTMLElement
  } | null>(null)
  const titleRef = useRef<HTMLInputElement | null>(null)
  // Stable, or each render would take the focus back to the title.
  const titleInputRef = useCallback((element: HTMLInputElement | null) => {
    titleRef.current = element
    focusOnMount(element)
  }, [])
  const create = useNewTask()
  const boardName = useBoardName()
  const [started, setStarted] = useState<StartedTask | undefined>(undefined)
  const { targets, chosen, board, boardFailed } = useNewTaskBoard(
    picked,
    inBoardId,
    inProjectId
  )
  const projectName = useProjectName()
  const usable = (useTemplates().data ?? []).filter(
    each => each.projectId === board?.project.id
  )
  // Dropped when another board's project cannot use it.
  const [picking, setPicking] = useState<Template | null>(null)
  const template =
    picking && usable.some(each => each.id === picking.id) ? picking : null

  const change = (changes: Partial<typeof facts>) => {
    if (!create.isIdle && !create.isPending) create.reset()
    setFacts(previous => ({ ...previous, ...changes }))
  }
  const changeDates = (changes: Partial<DueDraft>) => {
    if (!create.isIdle && !create.isPending) create.reset()
    setDates(previous => ({ ...previous, ...changes }))
    setPastReminder(false)
    // A reminder before the due time has nothing to follow without a day.
    if (changes.dueDate === '') {
      setReminders(previous => previous.filter(each => 'at' in each))
    }
  }
  const open = (name: MenuName) => (event: { currentTarget: HTMLElement }) => {
    setMenu({ name, anchor: event.currentTarget })
  }
  const closeMenu = () => {
    setMenu(null)
  }
  const members = board?.members ?? []
  const me = members.find(
    each => each.email.toLowerCase() === user.email?.toLowerCase()
  )
  // Kept while another board loads: my id is the same in every board.
  const [myId, setMyId] = useState<string | undefined>(undefined)
  if (me && me.userId !== myId) setMyId(me.userId)
  if (assignMe && (board || boardFailed)) {
    setAssignMe(false)
    if (me) setFacts(previous => ({ ...previous, assigneeIds: [me.userId] }))
  }
  const assignedToMe = myId !== undefined && facts.assigneeIds.includes(myId)

  const pickBoard = (boardId: string) => {
    if (boardId === chosen?.id) return
    setPicked(boardId)
    setPickedSection(undefined)
    // Members, labels and sections belong to the board they were picked in;
    // whoever picks a board is one of its members.
    change({ assigneeIds: assignedToMe ? [myId] : [], labelIds: [] })
  }

  // What was typed stays; what the last template filled in is replaced.
  const applyTemplate = (next: Template) => {
    if (!board) return
    const ours = (typed: string, filled: string | undefined) =>
      typed.trim() === '' || typed === filled
    if (ours(title, template?.title)) setTitle(next.title)
    if (ours(description, template?.description)) {
      setDescription(next.description)
      setCleared(cleared + 1)
    }
    const merged = (
      picked: string[],
      filled: string[] | undefined,
      fills: string[],
      known: (id: string) => boolean
    ) => [
      ...new Set([
        ...picked.filter(id => !filled?.includes(id)),
        ...fills.filter(known)
      ])
    ]
    change({
      priority:
        next.priority ??
        (facts.priority === template?.priority ? null : facts.priority),
      labelIds: merged(facts.labelIds, template?.labelIds, next.labelIds, id =>
        board.labels.some(label => label.id === id)
      ),
      assigneeIds: merged(
        facts.assigneeIds,
        template?.assigneeIds,
        next.assigneeIds,
        id => board.members.some(member => member.userId === id)
      )
    })
    setUntitled(false)
    setPicking(next)
    if (
      next.description.trim() !== '' ||
      next.priority !== null ||
      next.labelIds.length > 0 ||
      next.assigneeIds.length > 0
    ) {
      setDetails(true)
    }
  }

  const due = dueChanges(
    template ? { ...dates, every: '' } : dates,
    localZone()
  )
  const isPast = (reminder: NewReminder) => goesOffInThePast(reminder, due)

  const sections = board?.sections ?? []
  const section =
    sections.find(each => each.id === pickedSection) ?? defaultSection(sections)

  // Closed while creating, it would miss the task once created.
  const close = () => {
    if (create.isPending) return
    if (title.trim() || description.trim()) setAsking(true)
    else onClose()
  }

  const showBoard = () => {
    flushSync(() => {
      setDetails(true)
    })
    boardSelect.current?.focus()
  }

  const handleSubmit = () => {
    // The description submits on Ctrl+Enter, past the disabled button.
    if (create.isPending) return
    if (!title.trim()) {
      setUntitled(true)
      titleRef.current?.focus()
      return
    }
    if (!chosen || description.length > MAX_DESCRIPTION) return
    if (reminders.some(isPast)) {
      setPastReminder(true)
      return
    }
    let id = started?.id ?? ''
    create.mutate(
      {
        boardId: chosen.id,
        draft: {
          ...facts,
          ...due,
          reminders,
          title,
          description,
          // The board shown already says its sections: none to read again.
          ...(board && { sectionId: section?.id ?? null }),
          ...(template && { templateId: template.id })
        },
        started,
        onStarted: task => {
          id = task.id
        }
      },
      {
        onSuccess: task => {
          const created = {
            ...task,
            id,
            title: title.trim(),
            board: boardName(chosen),
            elsewhere:
              (preset.dueDate !== undefined &&
                dates.dueDate !== preset.dueDate) ||
              (preset.assignToMe === true && !assignedToMe)
          }
          onCreated(created, another)
          if (!another) return
          // The title stays editable while creating: keep what was typed since.
          setTitle(current => (current === title ? '' : current))
          setDescription(current => (current === description ? '' : current))
          setCleared(cleared + 1)
          setStarted(undefined)
          setPicking(null)
          setLast(created)
          create.reset()
          titleRef.current?.focus()
        },
        // Create disables itself while the request runs, which drops the
        // focus to the page.
        onError: error => {
          if (error instanceof UnfinishedTask) {
            setStarted(error.task)
            request?.onUnfinished({
              ...error.task,
              boardId: chosen.id,
              title: title.trim()
            })
          }
          titleRef.current?.focus()
        }
      }
    )
  }

  const labels = board?.labels ?? []
  const assignees = members.filter(each =>
    facts.assigneeIds.includes(each.userId)
  )
  const checkedLabels = labels.filter(each => facts.labelIds.includes(each.id))
  const dueSaid = due.dueDate
    ? [
        due.dueTime
          ? `${shortDay(due.dueDate, lang)}, ${due.dueTime}`
          : shortDay(due.dueDate, lang),
        ...(due.recurrence ? [recurrenceLabel(t, due.recurrence)] : [])
      ].join(' · ')
    : t('dates.noDate')
  const destination =
    chosen &&
    [
      section
        ? t('newTask.destination', {
            board: boardName(chosen),
            section: section.name
          })
        : t('newTask.destinationBoard', { board: boardName(chosen) }),
      ...(dates.dueDate === inDays(0) ? [t('newTask.dueToday')] : []),
      ...(dates.dueDate === inDays(1) ? [t('newTask.dueTomorrow')] : []),
      ...(assignedToMe ? [t('newTask.assignedToYou')] : [])
    ].join(' · ')
  const lastSaid =
    last && t('newTask.createdIn', { title: last.title, board: last.board })
  const failure = create.isError && (
    <Typography role="alert" variant="body2" color="error">
      {t(started ? 'newTask.unfinished' : 'newTask.failed')}
    </Typography>
  )

  return (
    <Dialog
      open
      onClose={close}
      aria-labelledby={titleId}
      size="medium"
      fullScreen={request !== undefined}
    >
      <DialogForm
        fullScreen={request !== undefined}
        onSubmit={event => {
          event.preventDefault()
          handleSubmit()
        }}
      >
        <ClosableTitle
          id={titleId}
          title={t('newTask.title')}
          closeLabel={t('newTask.close')}
          onClose={close}
        />
        <DialogContent>
          <Stack spacing={2}>
            <TextField
              placeholder={t('newTask.taskTitle')}
              value={title}
              onChange={event => {
                if (!create.isIdle && !create.isPending) create.reset()
                setTitle(event.target.value)
                setUntitled(false)
              }}
              error={untitled}
              helperText={untitled ? t('newTask.titleRequired') : undefined}
              fullWidth
              inputRef={titleInputRef}
              slotProps={{
                htmlInput: {
                  maxLength: MAX_TITLE,
                  'aria-label': t('newTask.taskTitle'),
                  title: t('newTask.taskTitle'),
                  'aria-required': true
                }
              }}
            />
            {template && (
              <div className="u-flex-self-start u-maw-100">
                <PersonChip
                  avatar={<Icon icon={Copy} size={16} />}
                  name={t('newTask.fromTemplate', { name: template.title })}
                  remove={{
                    label: t('newTask.removeTemplate'),
                    onClick: () => {
                      setPicking(null)
                    }
                  }}
                />
              </div>
            )}
            {last && (
              <Stack
                direction="row"
                spacing={1}
                className="u-flex-items-center"
                role="status"
                aria-label={lastSaid ?? undefined}
              >
                <Typography variant="body2" color="textSecondary">
                  {lastSaid}
                </Typography>
                <Button
                  variant="text"
                  size="small"
                  onClick={() => {
                    void navigate(taskPath(last))
                  }}
                >
                  {t('newTask.seeTask')}
                </Button>
              </Stack>
            )}
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              className="u-flex-items-center u-flex-justify-between u-flex-wrap"
            >
              {destination ? (
                <Button
                  variant="text"
                  size="small"
                  startIcon={<Icon icon={Mosaic} size={14} />}
                  onClick={showBoard}
                >
                  {destination}
                </Button>
              ) : (
                <span />
              )}
              <Stack direction="row" spacing={1}>
                {board && started === undefined && (
                  <TemplatePicker
                    templates={usable}
                    projectName={projectName(board.project)}
                    manageable={!request && inProjectId === undefined}
                    onPick={applyTemplate}
                  />
                )}
                <Button
                  variant="text"
                  size="small"
                  startIcon={<Icon icon={details ? Bottom : Right} size={14} />}
                  aria-expanded={details}
                  onClick={() => {
                    setDetails(!details)
                  }}
                >
                  {t(details ? 'newTask.hideDetails' : 'newTask.addDetails')}
                </Button>
              </Stack>
            </Stack>
            {details && (
              <>
                <RichTextEditor
                  key={cleared}
                  label={t('newTask.description')}
                  initial={description}
                  placeholder={t('newTask.descriptionPlaceholder')}
                  labels={richTextLabels}
                  minHeight={120}
                  onChange={setDescription}
                  onSubmit={handleSubmit}
                />
                <Properties ownWidth>
                  <Property
                    id={boardLabelId}
                    icon={<Icon icon={Mosaic} />}
                    label={t('newTask.board')}
                  >
                    {targets && chosen && (
                      <PropertySelect
                        labelId={boardLabelId}
                        value={chosen.id}
                        options={targets.map(each => ({
                          value: each.id,
                          label: boardName(each)
                        }))}
                        onChange={pickBoard}
                        disabled={started !== undefined}
                        inputRef={boardSelect}
                      />
                    )}
                  </Property>
                  {/* Always there, so that picking another board moves
                      nothing; a choice only when there is one to make. */}
                  <Property
                    id={sectionLabelId}
                    icon={<Icon icon={Folder} />}
                    label={t('newTask.section')}
                  >
                    {section && sections.length > 1 ? (
                      <PropertySelect
                        labelId={sectionLabelId}
                        value={section.id}
                        options={sections.map(each => ({
                          value: each.id,
                          label: each.name
                        }))}
                        onChange={setPickedSection}
                        disabled={started !== undefined}
                      />
                    ) : (
                      board && (
                        <Typography
                          variant="body2"
                          {...(!section && { color: 'textSecondary' })}
                        >
                          {section?.name ?? t('board.noSection')}
                        </Typography>
                      )
                    )}
                  </Property>
                  <Property
                    icon={<Icon icon={People} />}
                    label={t('task.assignees')}
                  >
                    {assignees.map(person => (
                      <Inline key={person.userId}>
                        <PersonAvatar
                          email={person.email}
                          name={person.name}
                          avatar={person.avatar}
                        />
                        <Typography variant="body2">
                          {displayName(person)}
                        </Typography>
                      </Inline>
                    ))}
                    {assignees.length === 0 && (
                      <Typography variant="body2" color="textSecondary">
                        {t('task.nobody')}
                      </Typography>
                    )}
                    {board && (
                      <IconButton
                        size="small"
                        aria-label={t('task.addAssignees')}
                        aria-haspopup="dialog"
                        onClick={open('members')}
                      >
                        <Icon icon={Pen} size={14} />
                      </IconButton>
                    )}
                  </Property>
                  <Property
                    icon={<Icon icon={Label} />}
                    label={t('task.labels')}
                  >
                    {checkedLabels.map(each => (
                      <LabelChip
                        key={each.id}
                        name={each.name}
                        color={each.color}
                      />
                    ))}
                    {checkedLabels.length === 0 && (
                      <Typography variant="body2" color="textSecondary">
                        {t('task.noLabels')}
                      </Typography>
                    )}
                    {board && (
                      <IconButton
                        size="small"
                        aria-label={t('task.addLabels')}
                        aria-haspopup="dialog"
                        onClick={open('labels')}
                      >
                        <Icon icon={Pen} size={14} />
                      </IconButton>
                    )}
                  </Property>
                  <Property
                    icon={<Icon icon={CalendarToday} />}
                    label={t('newTask.dueDate')}
                  >
                    <DropdownButton
                      textVariant="body2"
                      aria-label={t('newTask.dueDateOf', { date: dueSaid })}
                      aria-haspopup="dialog"
                      onClick={open('due')}
                    >
                      {dueSaid}
                    </DropdownButton>
                  </Property>
                  <Property
                    icon={<Icon icon={Bell} />}
                    label={t('task.reminders')}
                  >
                    <ReminderControls
                      reminders={reminders.map((each, index) => ({
                        id: String(index),
                        at: 'at' in each ? each.at : null,
                        beforeMinutes:
                          'beforeMinutes' in each ? each.beforeMinutes : null
                      }))}
                      due={dates.dueDate !== ''}
                      addable
                      onDelete={({ id }) => {
                        setReminders(
                          reminders.filter((_, index) => String(index) !== id)
                        )
                        setPastReminder(false)
                      }}
                      onAdd={(reminder, added) => {
                        if (isPast(reminder)) {
                          setReminderError(t('reminders.past'))
                          return
                        }
                        const known = reminders.some(each =>
                          'at' in reminder
                            ? 'at' in each && each.at === reminder.at
                            : 'beforeMinutes' in each &&
                              each.beforeMinutes === reminder.beforeMinutes
                        )
                        if (!known) {
                          if (!create.isIdle && !create.isPending) {
                            create.reset()
                          }
                          setReminders([...reminders, reminder])
                        }
                        added()
                      }}
                      adding={false}
                      error={reminderError}
                      onEdit={() => {
                        setReminderError(null)
                      }}
                    />
                  </Property>
                  <Property
                    id={priorityLabelId}
                    icon={<Icon icon={Flag} />}
                    label={t('task.priority')}
                  >
                    <PropertySelect
                      labelId={priorityLabelId}
                      value={
                        facts.priority === null ? '' : String(facts.priority)
                      }
                      options={[null, ...PRIORITIES].map(level => ({
                        value: level === null ? '' : String(level),
                        label:
                          level === null ? (
                            t('task.noPriority')
                          ) : (
                            <PriorityChip priority={level} />
                          )
                      }))}
                      onChange={value => {
                        change({
                          priority:
                            PRIORITIES.find(level => String(level) === value) ??
                            null
                        })
                      }}
                    />
                  </Property>
                </Properties>
              </>
            )}
            {targets?.length === 0 && (
              <Typography role="status" variant="body2" color="textSecondary">
                {t('newTask.nowhere')}
              </Typography>
            )}
            {pastReminder && (
              <Typography role="alert" variant="body2" color="error">
                {t('newTask.pastReminder')}
              </Typography>
            )}
            {!request && failure}
          </Stack>
        </DialogContent>
        {request && failure && <DialogNotice>{failure}</DialogNotice>}
        <DialogActions>
          {!request && (
            <FormControlLabel
              label={t('newTask.createAnother')}
              control={
                <Checkbox
                  size="small"
                  checked={another}
                  onChange={event => {
                    setAnother(event.target.checked)
                  }}
                />
              }
            />
          )}
          <Button
            type="submit"
            disabled={
              create.isPending ||
              !chosen ||
              // Until it is known whether I am a member of the board.
              assignMe ||
              description.length > MAX_DESCRIPTION
            }
          >
            {t(started ? 'newTask.save' : 'newTask.create')}
          </Button>
        </DialogActions>
      </DialogForm>
      {asking && (
        <DiscardDialog
          labels={{
            title: t('task.discardTitle'),
            keep: t('task.keepEditing'),
            discard: t('task.discard')
          }}
          onKeep={() => {
            setAsking(false)
          }}
          onDiscard={onClose}
        />
      )}
      {menu?.name === 'members' && board && (
        <PeopleMenu
          label={t('newTask.membersTitle')}
          boardId={board.id}
          members={members}
          tasks={board.tasks}
          shareable={isShareable(board)}
          pinned={new Set()}
          chosen={new Set(facts.assigneeIds)}
          onToggle={userId => {
            change({ assigneeIds: toggled(facts.assigneeIds, userId) })
          }}
          anchor={menu.anchor}
          onClose={closeMenu}
        />
      )}
      {menu?.name === 'labels' && board && (
        <LabelsMenu
          label={t('newTask.labelsTitle')}
          boardId={board.id}
          labels={labels}
          chosen={new Set(facts.labelIds)}
          onToggle={labelId => {
            change({ labelIds: toggled(facts.labelIds, labelId) })
          }}
          onCreated={labelId => {
            change({ labelIds: [...facts.labelIds, labelId] })
          }}
          onDeleted={labelId => {
            change({ labelIds: facts.labelIds.filter(id => id !== labelId) })
          }}
          anchor={menu.anchor}
          onClose={closeMenu}
        />
      )}
      {menu?.name === 'due' && (
        <EditorPopover
          label={t('newTask.dueDate')}
          anchor={menu.anchor}
          onClose={closeMenu}
          onSubmit={closeMenu}
        >
          <DueFields draft={dates} set={changeDates} zone={localZone()} />
          <RepeatFields
            draft={dates}
            set={changeDates}
            fromTemplate={template !== null}
          />
          <Divider />
          <EditorActions>
            <Button type="submit" size="small">
              {t('newTask.dueDone')}
            </Button>
          </EditorActions>
        </EditorPopover>
      )}
    </Dialog>
  )
}
