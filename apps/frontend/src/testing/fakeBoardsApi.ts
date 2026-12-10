import { vi } from 'vitest'

import {
  ApiError,
  type AgendaTask,
  type BoardPreset,
  type BoardsApi,
  type Comment,
  type CommentEdit,
  type DayCount,
  type Description,
  type HistoryEntry,
  type LinkedTask,
  type Links,
  type Notification,
  type NotificationPreferences,
  type OptionDraft,
  type Reminder,
  type SavedFilter,
  type Sharing,
  type Project,
  type Shelf,
  type TaskReferences
} from '@/application/boards'
import type {
  Board,
  BoardSummary,
  Label,
  Person,
  ProjectSummary,
  Schedule,
  ScheduleSettings,
  Section,
  Suggestion,
  Task,
  Template
} from '@/domain/board'
import {
  DEFAULT_FIELD_DISPLAYS,
  fieldPeople,
  fieldText,
  hasOptions,
  MAX_CUSTOM_FIELDS,
  safeLink,
  type CustomField,
  type FieldValue
} from '@/domain/fields'

const PRESET_SECTIONS: Record<BoardPreset, [string, Section['category']][]> = {
  empty: [],
  kanban: [
    ['To do', 'unstarted'],
    ['In progress', 'started'],
    ['Done', 'completed']
  ],
  sprint: [
    ['Backlog', 'backlog'],
    ['To do', 'unstarted'],
    ['In progress', 'started'],
    ['Review', 'started'],
    ['Done', 'completed']
  ],
  launch: [
    ['Planning', 'unstarted'],
    ['Building', 'started'],
    ['Ready', 'started'],
    ['Launched', 'completed']
  ]
}

let counter = 0
const nextId = () => {
  counter += 1
  return `00000000-0000-7000-8000-${String(counter).padStart(12, '0')}`
}

export function aProject(
  overrides: Partial<ProjectSummary> = {}
): ProjectSummary {
  return {
    id: nextId(),
    name: 'Design',
    personal: false,
    managed: false,
    ...overrides
  }
}

export function aBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: nextId(),
    name: 'Design',
    keyPrefix: 'DES',
    project: aProject(),
    inbox: false,
    archived: false,
    boardTemplate: false,
    version: 1,
    role: 'admin',
    layout: 'board',
    defaultLayout: 'board',
    icon: null,
    background: null,
    backgroundImage: null,
    backgroundColor: null,
    endDate: null,
    members: [],
    invited: [],
    labels: [],
    fields: { ...DEFAULT_FIELD_DISPLAYS },
    columnAggregate: 'count',
    columnAggregateField: null,
    customFields: [],
    sections: [
      { id: nextId(), name: 'To do', category: 'unstarted' },
      { id: nextId(), name: 'In progress', category: 'started' },
      { id: nextId(), name: 'Done', category: 'completed' }
    ],
    tasks: [],
    ...overrides
  }
}

export function aTask(section: Section | null, overrides: Partial<Task> = {}) {
  return {
    id: nextId(),
    key: 'DES-1',
    sectionId: section?.id ?? null,
    parentId: null,
    title: 'Logo',
    priority: null,
    spent: null,
    estimate: null,
    dueDate: null,
    dueTime: null,
    dueZone: null,
    startDate: null,
    deadline: null,
    duration: null,
    recurrence: null,
    template: null,
    completedAt: null,
    canceledAt: null,
    assignees: [],
    labels: [],
    commentCount: 0,
    fieldValues: {},
    blockers: [],
    ...overrides
  } satisfies Task
}

export function aNotification(
  overrides: Partial<Notification> = {}
): Notification {
  return {
    id: nextId(),
    reason: 'following',
    boardId: 'board-1',
    boardName: 'Design',
    taskId: 'task-1',
    key: 'DES-1',
    title: 'Logo',
    createdAt: '2026-10-05T10:00:00Z',
    readAt: null,
    actor: null,
    change: null,
    commentExcerpt: null,
    ...overrides
  }
}

function summaryOf(
  board: Board,
  favorite: boolean,
  today: string,
  share: Pick<BoardSummary, 'sharedBy' | 'joinedAt'> = {
    sharedBy: null,
    joinedAt: '2026-01-01T00:00:00Z'
  }
): BoardSummary {
  const counted = board.tasks.filter(
    task => task.parentId === null && task.canceledAt === null
  )
  const open = counted.filter(task => task.completedAt === null)
  return {
    id: board.id,
    name: board.name,
    keyPrefix: board.keyPrefix,
    project: board.project,
    inbox: board.inbox,
    role: board.role,
    archived: board.archived,
    boardTemplate: board.boardTemplate,
    favorite,
    openTasks: open.length,
    doneTasks: counted.length - open.length,
    totalTasks: counted.length,
    lateTasks: open.filter(
      task => task.dueDate !== null && task.dueDate < today
    ).length,
    myOpenTasks: open.filter(task =>
      task.assignees.some(person => person.userId === 'me')
    ).length,
    endDate: board.endDate,
    members: board.members.slice(0, 3),
    memberCount: board.members.length,
    icon: board.icon,
    background: board.background,
    backgroundImage: board.backgroundImage,
    backgroundColor: board.backgroundColor,
    ...share
  }
}

function customFieldOf(board: Board, fieldId: string) {
  const field = board.customFields.find(each => each.id === fieldId)
  if (!field) throw new ApiError(404, 'not_found')
  return field
}

function fieldNameFree(board: Board, name: string, fieldId?: string) {
  if (
    board.customFields.some(
      field =>
        field.id !== fieldId && field.name.toLowerCase() === name.toLowerCase()
    )
  ) {
    throw new ApiError(409, 'field_name_taken')
  }
}

const withoutValue = (values: Task['fieldValues'], fieldId: string) =>
  Object.fromEntries(Object.entries(values).filter(([id]) => id !== fieldId))

const optionsOf = (drafts: OptionDraft[]) =>
  drafts.map(({ id, name, color }) => ({ id: id ?? nextId(), name, color }))

function sectionOf(board: Board, sectionId: string) {
  const section = board.sections.find(candidate => candidate.id === sectionId)
  if (!section) throw new ApiError(404, 'not_found')
  return section
}

/** The reads of its boards: whole first, then of their changes. */
export const boardReadsOf = (boardsApi: ReturnType<typeof fakeBoardsApi>) =>
  boardsApi.getBoard.mock.calls.length +
  boardsApi.getBoardChanges.mock.calls.length

export function fakeBoardsApi(boards: Board[] = []) {
  const store = new Map(boards.map(board => [board.id, board]))
  const find = (boardId: string) => {
    const board = store.get(boardId)
    if (!board) throw new ApiError(404, 'not_found')
    return board
  }

  const watchers = new Map<string, Set<(version: number) => void>>()
  const binned = new Map<string, { board: Board; deletedAt: string }>()
  const favorites = new Set<string>()
  const shares = new Map<string, Pick<BoardSummary, 'sharedBy' | 'joinedAt'>>()
  const descriptions = new Map<string, Description>()
  const comments = new Map<string, Comment[]>()
  const commentEdits = new Map<string, CommentEdit[]>()
  const history = new Map<string, HistoryEntry[]>()
  const pastCompletions = new Map<string, DayCount[]>()
  const reminders = new Map<string, Reminder[]>()
  let templates: Template[] = []
  // The next run is tomorrow at the schedule's time, as UTC.
  const scheduleOf = (
    fields: ScheduleSettings | null | undefined,
    current: Schedule | null
  ): Schedule | null =>
    fields === undefined
      ? current
      : fields && {
          ...structuredClone(fields),
          pausedBy: null,
          nextRunAt: fields.paused
            ? null
            : new Date(
                `${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}T${fields.time}:00Z`
              ).toISOString()
        }
  const templateOf = ({
    id,
    projectId
  }: Pick<Template, 'id' | 'projectId'>) => {
    const template = templates.find(
      each => each.id === id && each.projectId === projectId
    )
    if (!template) throw new ApiError(404, 'not_found')
    return template
  }
  const followed = new Set<string>()
  const links: { blocking: string; blocked: string }[] = []
  const linkedTask = (taskId: string): LinkedTask => {
    for (const board of store.values()) {
      const task = board.tasks.find(each => each.id === taskId)
      if (task) {
        return {
          taskId,
          task: {
            key: task.key,
            title: task.title,
            boardId: board.id,
            boardName: board.name,
            section:
              board.sections.find(section => section.id === task.sectionId)
                ?.name ?? null,
            dueDate: task.dueDate,
            done: !!task.completedAt || !!task.canceledAt
          }
        }
      }
    }
    return { taskId, task: null }
  }
  const linksOf = (taskId: string): Links => ({
    blockedBy: links
      .filter(link => link.blocked === taskId)
      .map(link => linkedTask(link.blocking)),
    blocks: links
      .filter(link => link.blocking === taskId)
      .map(link => linkedTask(link.blocked))
  })
  // The task each task field of the task names, as the server resolves it.
  const referencesOf = (taskId: string): TaskReferences => {
    const holder = [...store.values()]
      .map(board => ({
        board,
        task: board.tasks.find(each => each.id === taskId)
      }))
      .find(found => found.task !== undefined)
    if (!holder?.task) return {}
    const values = holder.task.fieldValues
    return Object.fromEntries(
      holder.board.customFields.flatMap(field => {
        const value = values[field.id]
        return field.type === 'task' && typeof value === 'string'
          ? [[field.id, linkedTask(value)]]
          : []
      })
    )
  }
  const refreshBlockers = (taskId: string) => {
    for (const board of store.values()) {
      const blocked = board.tasks.find(each => each.id === taskId)
      if (!blocked) continue
      blocked.blockers = links
        .filter(link => link.blocked === taskId)
        .map(link => linkedTask(link.blocking).task)
        .filter(task => !task?.done)
        .map(task => task && { key: task.key, title: task.title })
    }
  }
  const notifications: Notification[] = []
  let preferences: NotificationPreferences = {
    mutedInApp: [],
    mutedEmail: [],
    emailFrequency: 'instant'
  }
  // The ids each board's reads served, so that a read of its changes can say
  // which tasks are gone since.
  const seen = new Map<string, Set<string>>()
  // As the server: each task with its place in the board's order.
  const placed = (boardId: string): Board => {
    const board = structuredClone(find(boardId))
    board.tasks = board.tasks.map((task, index) => ({
      ...task,
      position: `a${index.toString(36).padStart(6, '0')}`
    }))
    seen.set(boardId, new Set(board.tasks.map(task => task.id)))
    return board
  }
  const findTask = (boardId: string, taskId: string) => {
    const task = find(boardId).tasks.find(candidate => candidate.id === taskId)
    if (!task) throw new ApiError(404, 'not_found')
    return task
  }

  // The person of fakeUser, who the screens take to be signed in.
  const me: Person = {
    userId: 'alice',
    email: 'alice@example.com',
    name: 'Alice Martin',
    avatar: null
  }

  const findComment = (boardId: string, taskId: string, commentId: string) => {
    findTask(boardId, taskId)
    const comment = comments
      .get(taskId)
      ?.find(candidate => candidate.id === commentId)
    if (!comment) throw new ApiError(404, 'not_found')
    return comment
  }

  const agendaTask = (
    board: Board,
    task: Task
  ): AgendaTask & { projectId: string } => {
    const children = board.tasks.filter(each => each.parentId === task.id)
    return {
      ...structuredClone(task),
      projectId: board.project.id,
      category:
        board.sections.find(section => section.id === task.sectionId)
          ?.category ?? null,
      boardId: board.id,
      boardName: board.name,
      parentTitle:
        board.tasks.find(candidate => candidate.id === task.parentId)?.title ??
        null,
      ...(children.length > 0 && {
        subtasks: {
          done: children.filter(each => each.completedAt !== null).length,
          total: children.length
        }
      })
    }
  }

  const filters: Omit<SavedFilter, 'count'>[] = []
  const openTasks = (status: SavedFilter['criteria']['status'] = 'open') =>
    [...store.values()].flatMap(board =>
      board.tasks
        .filter(
          task =>
            !board.archived &&
            !task.canceledAt &&
            (status === 'any' || (status === 'done') === !!task.completedAt)
        )
        .map(task => agendaTask(board, task))
    )
  const matchingTasks = ({
    board,
    priority,
    label,
    status
  }: SavedFilter['criteria']) => {
    const labels = label?.map(name => name.toLowerCase())
    return openTasks(status).filter(
      task =>
        (board === undefined || board.includes(task.boardId)) &&
        (priority === undefined ||
          (task.priority !== null && priority.includes(task.priority))) &&
        (labels === undefined ||
          task.labels.some(each => labels.includes(each.name.toLowerCase())))
    )
  }

  const sharings = new Map<string, Sharing>()
  const sharingOf = (boardId: string) => {
    find(boardId)
    const sharing = sharings.get(boardId) ?? { members: [], invites: [] }
    sharings.set(boardId, sharing)
    return sharing
  }

  const projects: Project[] = []
  const directory: Suggestion[] = []

  const hidden = new Map<
    string,
    { boardId: string; shelf: Shelf; task: Task; at: string }
  >()
  const hide = (shelf: Shelf) => (boardId: string, taskId: string) =>
    Promise.resolve().then(() => {
      const board = find(boardId)
      if (board.archived) throw new ApiError(409, 'archived')
      const task = findTask(boardId, taskId)
      board.tasks = board.tasks.filter(candidate => candidate !== task)
      hidden.set(taskId, {
        boardId,
        shelf,
        task,
        at: new Date().toISOString()
      })
    })

  const api = {
    transferTask: vi.fn<BoardsApi['transferTask']>((boardId, taskId, to) =>
      Promise.resolve().then(() => {
        const source = find(boardId)
        const target = find(to.boardId)
        const task = findTask(boardId, taskId)
        source.tasks = source.tasks.filter(candidate => candidate !== task)
        task.key = `${target.keyPrefix}-${String(target.tasks.length + 1)}`
        task.sectionId = to.sectionId
        const template = templates.find(({ id }) => id === task.template?.id)
        if (template && template.projectId !== target.project.id) {
          task.template = null
        }
        target.tasks.push(task)
        return { key: task.key, droppedAssignees: [], createdLabels: [] }
      })
    ),
    previewTransfer: vi.fn<BoardsApi['previewTransfer']>(() =>
      Promise.resolve({ droppedAssignees: [], createdLabels: [] })
    ),
    changeTasks: vi.fn<BoardsApi['changeTasks']>(
      async (boardId, taskIds, action) => {
        const change = (taskId: string): Promise<unknown> => {
          switch (action.kind) {
            case 'move':
              return api.moveTask(boardId, taskId, {
                sectionId: action.sectionId
              })
            case 'assign': {
              const others = findTask(boardId, taskId)
                .assignees.map(person => person.userId)
                .filter(userId => userId !== action.userId)
              return api.setAssignees(
                boardId,
                taskId,
                action.assigned ? [...others, action.userId] : others
              )
            }
            case 'label': {
              const others = findTask(boardId, taskId)
                .labels.map(label => label.id)
                .filter(labelId => labelId !== action.labelId)
              return api.setLabels(
                boardId,
                taskId,
                action.labeled ? [...others, action.labelId] : others
              )
            }
            case 'edit':
              return api.editTask(boardId, taskId, action.changes)
            case 'archive':
              return api.archiveTask(boardId, taskId)
            case 'trash':
              return api.trashTask(boardId, taskId)
            case 'restore':
              return api.restoreTask(boardId, taskId)
            case 'transfer':
              return api.transferTask(boardId, taskId, action.to)
          }
        }
        const failed: string[] = []
        let refusal: unknown = null
        for (const taskId of taskIds) {
          try {
            await change(taskId)
          } catch (error) {
            failed.push(taskId)
            refusal ??= error
          }
        }
        if (failed.length === taskIds.length) throw refusal
        find(boardId).version += 1
        return { failed }
      }
    ),
    previewTasksTransfer: vi.fn<BoardsApi['previewTasksTransfer']>(() =>
      Promise.resolve({ droppedAssignees: [], createdLabels: [] })
    ),
    archiveTask: vi.fn<BoardsApi['archiveTask']>(hide('archived')),
    trashTask: vi.fn<BoardsApi['trashTask']>(hide('trash')),
    restoreTask: vi.fn<BoardsApi['restoreTask']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        const entry = hidden.get(taskId)
        if (!entry) throw new ApiError(404, 'not_found')
        find(boardId).tasks.push(entry.task)
        hidden.delete(taskId)
      })
    ),
    deleteForGood: vi.fn<BoardsApi['deleteForGood']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        find(boardId)
        if (hidden.get(taskId)?.shelf !== 'trash') {
          throw new ApiError(404, 'not_found')
        }
        hidden.delete(taskId)
      })
    ),
    emptyTrash: vi.fn<BoardsApi['emptyTrash']>(boardId =>
      Promise.resolve().then(() => {
        find(boardId)
        for (const [taskId, entry] of hidden) {
          if (entry.boardId === boardId && entry.shelf === 'trash') {
            hidden.delete(taskId)
          }
        }
      })
    ),
    hiddenTasks: vi.fn<BoardsApi['hiddenTasks']>((boardId, shelf) =>
      Promise.resolve().then(() => {
        find(boardId)
        return [...hidden.values()]
          .filter(entry => entry.boardId === boardId && entry.shelf === shelf)
          .map(({ task, at }) => ({ ...task, at }))
      })
    ),
    exportTasks: vi.fn<BoardsApi['exportTasks']>((boardId, archived) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const shelved = archived
          ? [...hidden.values()]
              .filter(entry => entry.shelf === 'archived')
              .map(({ task }) => ({ task, archived: true }))
          : []
        return [
          ...board.tasks.map(task => ({ task, archived: false })),
          ...shelved
        ].map(({ task, archived: isArchived }) => ({
          ...structuredClone(task),
          archived: isArchived,
          description: descriptions.get(task.id)?.markdown ?? '',
          createdAt: '2026-11-01T09:00:00.000Z',
          createdBy: null
        }))
      })
    ),
    importTasks: vi.fn<BoardsApi['importTasks']>((boardId, rows) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        for (const row of rows) {
          const section =
            board.sections.find(
              each => each.name.toLowerCase() === row.section?.toLowerCase()
            ) ?? board.sections[0]
          board.tasks.push(
            aTask(section ?? null, {
              key: `${board.keyPrefix}-${String(board.tasks.length + 1)}`,
              title: row.title,
              priority: row.priority ?? null,
              dueDate: row.dueDate ?? null
            })
          )
        }
        board.version += 1
        return {
          imported: rows.length,
          skipped: [],
          unknownAssignees: [],
          unplacedSections: []
        }
      })
    ),
    renameBoard: vi.fn<BoardsApi['renameBoard']>((boardId, name) =>
      Promise.resolve().then(() => {
        find(boardId).name = name
      })
    ),
    setBoardArchived: vi.fn<BoardsApi['setBoardArchived']>(
      (boardId, archived) =>
        Promise.resolve().then(() => {
          find(boardId).archived = archived
        })
    ),
    deleteBoard: vi.fn<BoardsApi['deleteBoard']>(boardId =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        if (board.role !== 'admin' || board.inbox) {
          throw new ApiError(403, 'forbidden')
        }
        store.delete(boardId)
        binned.set(boardId, { board, deletedAt: new Date().toISOString() })
      })
    ),
    binnedBoards: vi.fn<BoardsApi['binnedBoards']>(() =>
      Promise.resolve(
        [...binned.values()]
          .filter(({ board }) => board.role === 'admin')
          .toReversed()
          .map(({ board, deletedAt }) => ({
            id: board.id,
            name: board.name,
            project: board.project,
            deletedAt,
            icon: board.icon,
            background: board.background,
            backgroundImage: board.backgroundImage,
            backgroundColor: board.backgroundColor
          }))
      )
    ),
    restoreBoard: vi.fn<BoardsApi['restoreBoard']>(boardId =>
      Promise.resolve().then(() => {
        const entry = binned.get(boardId)
        if (!entry) throw new ApiError(404, 'not_found')
        binned.delete(boardId)
        store.set(boardId, entry.board)
      })
    ),
    deleteBoardForGood: vi.fn<BoardsApi['deleteBoardForGood']>(boardId =>
      Promise.resolve().then(() => {
        if (!binned.delete(boardId)) throw new ApiError(404, 'not_found')
      })
    ),
    listProjects: vi.fn<BoardsApi['listProjects']>(() =>
      Promise.resolve(structuredClone(projects))
    ),
    moveToProject: vi.fn<BoardsApi['moveToProject']>((boardId, projectId) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const project = projects.find(({ id }) => id === projectId)
        if (!project) throw new ApiError(404, 'not_found')
        const { role, ...summary } = project
        board.project = summary
        board.role = role
        sharings.delete(boardId)
      })
    ),
    getSharing: vi.fn<BoardsApi['getSharing']>(boardId =>
      Promise.resolve().then(() => structuredClone(sharingOf(boardId)))
    ),
    suggestPeople: vi.fn<BoardsApi['suggestPeople']>((boardId, query) =>
      Promise.resolve().then(() => {
        const sharing = sharingOf(boardId)
        const taken = new Set([
          ...sharing.members.map(member => member.email.toLowerCase()),
          ...sharing.invites.map(pending => pending.email.toLowerCase())
        ])
        const q = query.toLowerCase()
        return directory.filter(
          person =>
            !taken.has(person.email.toLowerCase()) &&
            `${person.name ?? ''} ${person.email}`.toLowerCase().includes(q)
        )
      })
    ),
    invite: vi.fn<BoardsApi['invite']>((boardId, email, role) =>
      Promise.resolve().then(() => {
        const { invites } = sharingOf(boardId)
        const existing = invites.find(pending => pending.email === email)
        if (existing) existing.role = role
        else invites.push({ id: nextId(), email, role })
      })
    ),
    cancelInvite: vi.fn<BoardsApi['cancelInvite']>((boardId, inviteId) =>
      Promise.resolve().then(() => {
        const sharing = sharingOf(boardId)
        sharing.invites = sharing.invites.filter(each => each.id !== inviteId)
      })
    ),
    setMemberRole: vi.fn<BoardsApi['setMemberRole']>((boardId, userId, role) =>
      Promise.resolve().then(() => {
        const member = sharingOf(boardId).members.find(
          each => each.userId === userId
        )
        if (!member) throw new ApiError(404, 'not_found')
        member.role = role
      })
    ),
    removeMember: vi.fn<BoardsApi['removeMember']>((boardId, userId) =>
      Promise.resolve().then(() => {
        const sharing = sharingOf(boardId)
        sharing.members = sharing.members.filter(each => each.userId !== userId)
        if (userId !== me.userId) return
        const { project } = find(boardId)
        for (const board of [...store.values()]) {
          if (board.project.id === project.id) store.delete(board.id)
        }
      })
    ),
    listFilters: vi.fn<BoardsApi['listFilters']>(() =>
      Promise.resolve(
        structuredClone(filters).map(filter => ({
          ...filter,
          count: matchingTasks(filter.criteria).length
        }))
      )
    ),
    createFilter: vi.fn<BoardsApi['createFilter']>(filter =>
      Promise.resolve().then(() => {
        const id = nextId()
        filters.push({ id, ...structuredClone(filter), favorite: false })
        return { id }
      })
    ),
    updateFilter: vi.fn<BoardsApi['updateFilter']>((filterId, filter) =>
      Promise.resolve().then(() => {
        const saved = filters.find(each => each.id === filterId)
        if (!saved) throw new ApiError(404, 'not_found')
        Object.assign(saved, structuredClone(filter))
      })
    ),
    setFilterFavorite: vi.fn<BoardsApi['setFilterFavorite']>(
      (filterId, favorite) =>
        Promise.resolve().then(() => {
          const filter = filters.find(each => each.id === filterId)
          if (!filter) throw new ApiError(404, 'not_found')
          filter.favorite = favorite
        })
    ),
    deleteFilter: vi.fn<BoardsApi['deleteFilter']>(filterId =>
      Promise.resolve().then(() => {
        const index = filters.findIndex(filter => filter.id === filterId)
        if (index < 0) throw new ApiError(404, 'not_found')
        filters.splice(index, 1)
      })
    ),
    labelNames: vi.fn<BoardsApi['labelNames']>(() =>
      Promise.resolve(
        [
          ...new Set(
            [...store.values()].flatMap(board =>
              board.labels.map(label => label.name.toLowerCase())
            )
          )
        ].sort()
      )
    ),
    sectionNames: vi.fn<BoardsApi['sectionNames']>(() =>
      Promise.resolve(
        [...store.values()].flatMap(board =>
          board.sections.map(section => ({
            boardId: board.id,
            name: section.name
          }))
        )
      )
    ),
    people: vi.fn<BoardsApi['people']>(() =>
      Promise.resolve([
        ...new Map(
          [...store.values()].flatMap(board =>
            board.members.map(member => [member.userId, member])
          )
        ).values()
      ])
    ),
    filteredTasks: vi.fn<BoardsApi['filteredTasks']>(filterId =>
      Promise.resolve().then(() => {
        const filter = filters.find(candidate => candidate.id === filterId)
        if (!filter) throw new ApiError(404, 'not_found')
        const found = matchingTasks(filter.criteria)
        return filter.criteria.status === 'done'
          ? found.sort((a, b) =>
              (b.completedAt ?? '').localeCompare(a.completedAt ?? '')
            )
          : found
      })
    ),
    search: vi.fn<BoardsApi['search']>((text, scope = {}) =>
      Promise.resolve(
        [...store.values()].flatMap(board =>
          board.tasks
            .filter(
              task =>
                (scope.board === undefined || scope.board === board.id) &&
                (scope.status === undefined ||
                  (scope.status === 'done'
                    ? task.completedAt !== null
                    : task.completedAt === null && task.canceledAt === null)) &&
                (task.key.toLowerCase().startsWith(text.toLowerCase()) ||
                  task.title.toLowerCase().includes(text.toLowerCase()))
            )
            .map(task => ({
              ...agendaTask(board, task),
              excerpt: null,
              match: task.key.toLowerCase().startsWith(text.toLowerCase())
                ? { field: 'key' as const, text: task.key }
                : { field: 'title' as const, text: task.title }
            }))
        )
      )
    ),
    settings: vi.fn<BoardsApi['settings']>(() =>
      Promise.resolve({
        language: null,
        timezone: null,
        theme: 'auto',
        avatar: null,
        name: null
      })
    ),
    notificationPreferences: vi.fn<BoardsApi['notificationPreferences']>(() =>
      Promise.resolve(structuredClone(preferences))
    ),
    keepNotificationPreferences: vi.fn<
      BoardsApi['keepNotificationPreferences']
    >(kept =>
      Promise.resolve().then(() => {
        preferences = {
          ...kept,
          mutedEmail: [...new Set([...kept.mutedEmail, ...kept.mutedInApp])]
        }
        return structuredClone(preferences)
      })
    ),
    unsubscribe: vi.fn<BoardsApi['unsubscribe']>(() => Promise.resolve()),
    agenda: vi.fn<BoardsApi['agenda']>((_zone, days) =>
      Promise.resolve().then(() => {
        const today = new Intl.DateTimeFormat('en-CA').format(new Date())
        const until = new Date(`${today}T00:00:00Z`)
        until.setUTCDate(until.getUTCDate() + days)
        const end = until.toISOString().slice(0, 10)
        const tasks = [...store.values()].flatMap(board =>
          board.tasks
            .filter(
              task =>
                task.dueDate !== null &&
                task.dueDate < end &&
                !task.completedAt &&
                !task.canceledAt
            )
            .map(task => agendaTask(board, task))
        )
        tasks.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
        return { today, tasks }
      })
    ),
    myTasks: vi.fn<BoardsApi['myTasks']>(() =>
      Promise.resolve(
        [...store.values()]
          .flatMap(board =>
            board.tasks
              .filter(
                task =>
                  task.assignees.some(person => person.userId === 'me') &&
                  !task.canceledAt &&
                  (task.completedAt === null ||
                    Date.now() - Date.parse(task.completedAt) <
                      30 * 24 * 3600_000)
              )
              .map(task => agendaTask(board, task))
              .filter(
                task =>
                  task.completedAt !== null ||
                  (task.category !== 'completed' &&
                    task.category !== 'canceled')
              )
          )
          .sort((a, b) =>
            (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
          )
      )
    ),
    listBoards: vi.fn<BoardsApi['listBoards']>(zone =>
      Promise.resolve(
        [...store.values()]
          .map(board =>
            summaryOf(
              board,
              favorites.has(board.id),
              new Intl.DateTimeFormat('en-CA', {
                timeZone: zone ?? 'UTC'
              }).format(new Date()),
              shares.get(board.id)
            )
          )
          .sort((a, b) => Number(b.favorite) - Number(a.favorite))
      )
    ),
    setFavorite: vi.fn<BoardsApi['setFavorite']>((boardId, favorite) =>
      Promise.resolve().then(() => {
        find(boardId)
        if (favorite) favorites.add(boardId)
        else favorites.delete(boardId)
      })
    ),
    setBoardTemplate: vi.fn<BoardsApi['setBoardTemplate']>((boardId, on) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        board.boardTemplate = on
        board.version += 1
      })
    ),
    setLayout: vi.fn<BoardsApi['setLayout']>((boardId, layout) =>
      Promise.resolve().then(() => {
        find(boardId).layout = layout
      })
    ),
    setDefaultLayout: vi.fn<BoardsApi['setDefaultLayout']>((boardId, layout) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        board.defaultLayout = layout
        board.version += 1
      })
    ),
    setEndDate: vi.fn<BoardsApi['setEndDate']>((boardId, endDate) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        board.endDate = endDate
        board.version += 1
      })
    ),
    setIcon: vi.fn<BoardsApi['setIcon']>((boardId, icon) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        board.icon = icon
        board.version += 1
      })
    ),
    // The completed tasks by the day of `completedAt`, with the earlier
    // completions a spec adds, such as those of a recurring task.
    completions: vi.fn<BoardsApi['completions']>(boardId =>
      Promise.resolve().then(() => {
        const days = new Map(
          (pastCompletions.get(boardId) ?? []).map(each => [
            each.day,
            each.done
          ])
        )
        for (const task of find(boardId).tasks) {
          if (task.parentId !== null || !task.completedAt) continue
          const day = task.completedAt.slice(0, 10)
          days.set(day, (days.get(day) ?? 0) + 1)
        }
        return [...days]
          .map(([day, done]) => ({ day, done }))
          .sort((a, b) => a.day.localeCompare(b.day))
      })
    ),
    setBackground: vi.fn<BoardsApi['setBackground']>((boardId, background) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        Object.assign(board, {
          background,
          backgroundImage: null,
          backgroundColor: null
        })
        board.version += 1
      })
    ),
    setBackgroundColor: vi.fn<BoardsApi['setBackgroundColor']>(
      (boardId, color) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          Object.assign(board, {
            background: null,
            backgroundImage: null,
            backgroundColor: color
          })
          board.version += 1
        })
    ),
    setBackgroundImage: vi.fn<BoardsApi['setBackgroundImage']>(boardId =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        Object.assign(board, {
          background: 'custom',
          backgroundImage: nextId(),
          backgroundColor: null
        })
        board.version += 1
      })
    ),
    backgroundImage: vi.fn<BoardsApi['backgroundImage']>(() =>
      Promise.resolve(new Blob(['picture'], { type: 'image/jpeg' }))
    ),
    getBoard: vi.fn((boardId: string) =>
      Promise.resolve().then(() => placed(boardId))
    ),
    // Every task as changed, and the ones served before and gone as removed.
    getBoardChanges: vi.fn<BoardsApi['getBoardChanges']>(boardId =>
      Promise.resolve().then(() => {
        const served = new Set(seen.get(boardId))
        const board = placed(boardId)
        return {
          ...board,
          removed: [...served].filter(
            id => !board.tasks.some(task => task.id === id)
          )
        }
      })
    ),
    watchBoard: vi.fn<BoardsApi['watchBoard']>((boardId, onVersion) => {
      const listeners = watchers.get(boardId) ?? new Set()
      watchers.set(boardId, listeners.add(onVersion))
      const board = store.get(boardId)
      if (board) onVersion(board.version)
      return () => {
        listeners.delete(onVersion)
      }
    }),
    checkKeyPrefix: vi.fn<BoardsApi['checkKeyPrefix']>(keyPrefix => {
      const taken = new Set(
        [...store.values()].map(board => board.keyPrefix).concat('INBOX')
      )
      let suggestion = keyPrefix
      for (let number = 2; taken.has(suggestion); number++) {
        suggestion =
          keyPrefix.slice(0, 10 - String(number).length) + String(number)
      }
      return Promise.resolve({
        available: suggestion === keyPrefix,
        suggestion
      })
    }),
    createBoard: vi.fn<BoardsApi['createBoard']>(
      ({ name, keyPrefix, icon, preset = 'kanban', projectId, copyOf }) => {
        const boards = [...store.values()]
        const taken = boards.some(board => board.keyPrefix === keyPrefix)
        if (taken) return Promise.reject(new ApiError(409, 'key_prefix_taken'))
        const project = boards.find(
          board => board.project.id === projectId
        )?.project
        const board = aBoard({
          name,
          keyPrefix,
          icon: icon ?? null,
          sections: PRESET_SECTIONS[preset].map(([title, category]) => ({
            id: nextId(),
            name: title,
            category
          })),
          ...(project && { project })
        })
        if (copyOf) {
          const source = find(copyOf.boardId)
          const sectionIds = new Map(
            source.sections.map(section => [section.id, nextId()])
          )
          board.sections = source.sections.map(section => ({
            ...section,
            id: sectionIds.get(section.id) ?? ''
          }))
          board.labels = structuredClone(source.labels)
          board.tasks = copyOf.tasks
            ? source.tasks
                .filter(task => task.parentId === null && !task.completedAt)
                .map((task, at) => ({
                  ...structuredClone(task),
                  id: nextId(),
                  key: `${keyPrefix}-${String(at + 1)}`,
                  sectionId: sectionIds.get(task.sectionId ?? '') ?? null,
                  assignees: copyOf.assignees ? task.assignees : [],
                  dueDate: copyOf.dueDates ? task.dueDate : null
                }))
            : []
        }
        store.set(board.id, board)
        return Promise.resolve(structuredClone(board))
      }
    ),
    createTask: vi.fn<BoardsApi['createTask']>((boardId, input) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const templateId = 'templateId' in input ? input.templateId : undefined
        const template = templates.find(({ id }) => id === templateId)
        if (
          templateId !== undefined &&
          template?.projectId !== board.project.id
        ) {
          throw new ApiError(400, 'invalid_template')
        }
        const task = aTask(null, {
          sectionId: 'sectionId' in input ? input.sectionId : null,
          parentId: 'parentId' in input ? input.parentId : null,
          title: input.title,
          key: `${board.keyPrefix}-${String(board.tasks.length + 1)}`,
          template: template ? { id: template.id, title: template.title } : null
        })
        board.tasks.push(task)
        board.version += 1
        return {
          id: task.id,
          key: task.key,
          title: task.title,
          sectionId: task.sectionId
        }
      })
    ),
    duplicateTask: vi.fn<BoardsApi['duplicateTask']>((boardId, taskId, title) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const original = findTask(boardId, taskId)
        const copy = {
          ...structuredClone(original),
          id: nextId(),
          key: `${board.keyPrefix}-${String(board.tasks.length + 1)}`,
          title,
          completedAt: null,
          commentCount: 0,
          blockers: [],
          template: null
        }
        board.tasks.splice(board.tasks.indexOf(original) + 1, 0, copy)
        board.version += 1
        return {
          id: copy.id,
          key: copy.key,
          title: copy.title,
          sectionId: copy.sectionId
        }
      })
    ),
    listTemplates: vi.fn<BoardsApi['listTemplates']>(() =>
      Promise.resolve().then(() =>
        structuredClone(
          templates.toSorted((a, b) => a.title.localeCompare(b.title))
        )
      )
    ),
    createTemplate: vi.fn<BoardsApi['createTemplate']>((projectId, fields) =>
      Promise.resolve().then(() => {
        const template = {
          id: nextId(),
          projectId,
          ...structuredClone(fields),
          schedule: scheduleOf(fields.schedule, null)
        }
        templates.push(template)
        return structuredClone(template)
      })
    ),
    editTemplate: vi.fn<BoardsApi['editTemplate']>((owner, fields) =>
      Promise.resolve().then(() => {
        const template = templateOf(owner)
        Object.assign(template, structuredClone(fields), {
          schedule: scheduleOf(fields.schedule, template.schedule)
        })
        for (const board of store.values()) {
          for (const task of board.tasks) {
            if (task.template?.id === template.id) {
              task.template.title = template.title
            }
          }
        }
        return structuredClone(template)
      })
    ),
    deleteTemplate: vi.fn<BoardsApi['deleteTemplate']>(owner =>
      Promise.resolve().then(() => {
        const template = templateOf(owner)
        templates = templates.filter(each => each !== template)
        for (const board of store.values()) {
          for (const task of board.tasks) {
            if (task.template?.id === template.id) task.template = null
          }
        }
      })
    ),
    completeTask: vi.fn<BoardsApi['completeTask']>((boardId, taskId, state) =>
      Promise.resolve().then(() => {
        const task = findTask(boardId, taskId)
        const now = new Date().toISOString()
        // As the server: a task in a section goes to the first completed one.
        if (task.sectionId !== null) {
          if (state !== 'completed') throw new ApiError(400, 'invalid_section')
          const board = find(boardId)
          const done = board.sections.find(
            each => each.category === 'completed'
          )
          if (!done) throw new ApiError(409, 'no_done_section')
          board.tasks = [
            ...board.tasks.filter(candidate => candidate !== task),
            task
          ]
          task.sectionId = done.id
          board.version += 1
        }
        task.completedAt = state === 'completed' ? now : null
        task.canceledAt = state === 'canceled' ? now : null
      })
    ),
    moveTask: vi.fn<BoardsApi['moveTask']>((boardId, taskId, move) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const task = board.tasks.find(candidate => candidate.id === taskId)
        if (!task) throw new ApiError(404, 'not_found')
        board.tasks = board.tasks.filter(candidate => candidate !== task)
        task.sectionId = move.sectionId
        const anchor = move.beforeId ?? null
        const index = anchor
          ? board.tasks.findIndex(candidate => candidate.id === anchor)
          : -1
        if (index < 0) board.tasks.push(task)
        else board.tasks.splice(index, 0, task)
        board.version += 1
      })
    ),
    editTask: vi.fn<BoardsApi['editTask']>((boardId, taskId, changes) =>
      Promise.resolve().then(() => {
        Object.assign(findTask(boardId, taskId), changes)
        const board = find(boardId)
        board.version += 1
        return { version: board.version }
      })
    ),
    getTaskDetails: vi.fn<BoardsApi['getTaskDetails']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        if (!hidden.has(taskId)) findTask(boardId, taskId)
        return {
          description: descriptions.get(taskId) ?? { markdown: '', version: 0 },
          comments: structuredClone(comments.get(taskId) ?? []),
          history: structuredClone(history.get(taskId) ?? []),
          links: linksOf(taskId),
          references: referencesOf(taskId),
          reminders: structuredClone(reminders.get(taskId) ?? []),
          following: followed.has(taskId)
        }
      })
    ),
    getDescription: vi.fn<BoardsApi['getDescription']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return descriptions.get(taskId) ?? { markdown: '', version: 0 }
      })
    ),
    setDescription: vi.fn<BoardsApi['setDescription']>(
      (boardId, taskId, { markdown, version }) =>
        Promise.resolve().then(() => {
          findTask(boardId, taskId)
          if ((descriptions.get(taskId)?.version ?? 0) !== version) {
            throw new ApiError(409, 'stale_version')
          }
          descriptions.set(taskId, { markdown, version: version + 1 })
          return { version: version + 1 }
        })
    ),
    listHistory: vi.fn<BoardsApi['listHistory']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return structuredClone(history.get(taskId) ?? [])
      })
    ),
    listReminders: vi.fn<BoardsApi['listReminders']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return structuredClone(reminders.get(taskId) ?? [])
      })
    ),
    addReminder: vi.fn<BoardsApi['addReminder']>((boardId, taskId, reminder) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        const at = 'at' in reminder ? reminder.at : null
        reminders.set(taskId, [
          ...(reminders.get(taskId) ?? []),
          {
            id: nextId(),
            at,
            beforeMinutes:
              'beforeMinutes' in reminder ? reminder.beforeMinutes : null,
            firesAt: at
          }
        ])
      })
    ),
    deleteReminder: vi.fn<BoardsApi['deleteReminder']>(
      (boardId, taskId, reminderId) =>
        Promise.resolve().then(() => {
          findTask(boardId, taskId)
          reminders.set(
            taskId,
            (reminders.get(taskId) ?? []).filter(
              reminder => reminder.id !== reminderId
            )
          )
        })
    ),
    listLinks: vi.fn<BoardsApi['listLinks']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        if (!hidden.has(taskId)) findTask(boardId, taskId)
        return linksOf(taskId)
      })
    ),
    listReferences: vi.fn<BoardsApi['listReferences']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return referencesOf(taskId)
      })
    ),
    addLink: vi.fn<BoardsApi['addLink']>((boardId, taskId, kind, otherId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        if (otherId === taskId) throw new ApiError(400, 'invalid_link')
        const [blocking, blocked] =
          kind === 'blockedBy' ? [otherId, taskId] : [taskId, otherId]
        const waits = (from: string, to: string): boolean =>
          from === to ||
          links.some(link => link.blocking === from && waits(link.blocked, to))
        if (waits(blocked, blocking)) throw new ApiError(409, 'link_cycle')
        if (
          !links.some(
            link => link.blocking === blocking && link.blocked === blocked
          )
        ) {
          links.push({ blocking, blocked })
        }
        refreshBlockers(blocked)
      })
    ),
    removeLink: vi.fn<BoardsApi['removeLink']>((boardId, taskId, otherId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        const index = links.findIndex(
          link =>
            (link.blocking === taskId && link.blocked === otherId) ||
            (link.blocking === otherId && link.blocked === taskId)
        )
        if (index < 0) throw new ApiError(404, 'not_found')
        links.splice(index, 1)
        refreshBlockers(taskId)
        refreshBlockers(otherId)
      })
    ),
    following: vi.fn<BoardsApi['following']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return followed.has(taskId)
      })
    ),
    setFollowing: vi.fn<BoardsApi['setFollowing']>(
      (boardId, taskId, following) =>
        Promise.resolve().then(() => {
          findTask(boardId, taskId)
          if (following) followed.add(taskId)
          else followed.delete(taskId)
        })
    ),
    listNotifications: vi.fn<BoardsApi['listNotifications']>(() =>
      Promise.resolve(structuredClone(notifications))
    ),
    unreadCount: vi.fn<BoardsApi['unreadCount']>(() =>
      Promise.resolve(
        notifications.filter(notification => notification.readAt === null)
          .length
      )
    ),
    unreadByProject: vi.fn<BoardsApi['unreadByProject']>(() =>
      Promise.resolve().then(() => {
        const counts = new Map<string, number>()
        for (const notification of notifications) {
          if (notification.readAt !== null) continue
          const { id } = find(notification.boardId).project
          counts.set(id, (counts.get(id) ?? 0) + 1)
        }
        return [...counts].map(([projectId, count]) => ({ projectId, count }))
      })
    ),
    markNotificationsRead: vi.fn<BoardsApi['markNotificationsRead']>(ids =>
      Promise.resolve().then(() => {
        for (const notification of notifications) {
          if (!ids.includes(notification.id)) continue
          notification.readAt ??= new Date().toISOString()
        }
      })
    ),
    markNotificationRead: vi.fn<BoardsApi['markNotificationRead']>(
      notificationId =>
        Promise.resolve().then(() => {
          const opened = notifications.find(({ id }) => id === notificationId)
          if (!opened) throw new Error('not_found')
          opened.readAt ??= new Date().toISOString()
        })
    ),
    removeNotification: vi.fn<BoardsApi['removeNotification']>(notificationId =>
      Promise.resolve().then(() => {
        const at = notifications.findIndex(({ id }) => id === notificationId)
        if (at === -1) throw new ApiError(404, 'not_found')
        notifications.splice(at, 1)
      })
    ),
    listComments: vi.fn<BoardsApi['listComments']>((boardId, taskId) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId)
        return structuredClone(comments.get(taskId) ?? [])
      })
    ),
    addComment: vi.fn<BoardsApi['addComment']>((boardId, taskId, body) =>
      Promise.resolve().then(() => {
        findTask(boardId, taskId).commentCount += 1
        comments.set(taskId, [
          ...(comments.get(taskId) ?? []),
          {
            id: nextId(),
            author: {
              userId: 'me',
              email: 'me@example.com',
              name: null,
              avatar: null
            },
            body,
            createdAt: new Date().toISOString(),
            editedAt: null,
            reactions: []
          }
        ])
      })
    ),
    editComment: vi.fn<BoardsApi['editComment']>(
      (boardId, taskId, commentId, body) =>
        Promise.resolve().then(() => {
          const comment = findComment(boardId, taskId, commentId)
          if (body === comment.body) return
          commentEdits.set(commentId, [
            ...(commentEdits.get(commentId) ?? []),
            {
              body: comment.body,
              writtenAt: comment.editedAt ?? comment.createdAt
            }
          ])
          comment.body = body
          comment.editedAt = new Date().toISOString()
        })
    ),
    deleteComment: vi.fn<BoardsApi['deleteComment']>(
      (boardId, taskId, commentId) =>
        Promise.resolve().then(() => {
          findComment(boardId, taskId, commentId)
          findTask(boardId, taskId).commentCount -= 1
          comments.set(
            taskId,
            (comments.get(taskId) ?? []).filter(({ id }) => id !== commentId)
          )
          commentEdits.delete(commentId)
        })
    ),
    listCommentEdits: vi.fn<BoardsApi['listCommentEdits']>(
      (boardId, taskId, commentId) =>
        Promise.resolve().then(() => {
          findComment(boardId, taskId, commentId)
          return structuredClone(commentEdits.get(commentId) ?? [])
        })
    ),
    addReaction: vi.fn<BoardsApi['addReaction']>(
      (boardId, taskId, commentId, emoji) =>
        Promise.resolve().then(() => {
          const comment = findComment(boardId, taskId, commentId)
          let reaction = comment.reactions.find(each => each.emoji === emoji)
          if (!reaction) {
            reaction = { emoji, people: [] }
            comment.reactions.push(reaction)
          }
          if (!reaction.people.some(person => person.userId === me.userId)) {
            reaction.people.push({ ...me })
          }
        })
    ),
    removeReaction: vi.fn<BoardsApi['removeReaction']>(
      (boardId, taskId, commentId, emoji) =>
        Promise.resolve().then(() => {
          const comment = findComment(boardId, taskId, commentId)
          comment.reactions = comment.reactions.flatMap(reaction => {
            if (reaction.emoji !== emoji) return [reaction]
            const people = reaction.people.filter(
              person => person.userId !== me.userId
            )
            return people.length === 0 ? [] : [{ ...reaction, people }]
          })
        })
    ),
    setAssignees: vi.fn<BoardsApi['setAssignees']>((boardId, taskId, userIds) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const task = board.tasks.find(candidate => candidate.id === taskId)
        if (!task) throw new ApiError(404, 'not_found')
        task.assignees = board.members.filter(member =>
          userIds.includes(member.userId)
        )
      })
    ),
    createLabel: vi.fn<BoardsApi['createLabel']>((boardId, { name, color }) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        if (
          board.labels.some(
            label => label.name.toLowerCase() === name.toLowerCase()
          )
        ) {
          throw new ApiError(409, 'label_taken')
        }
        const label = { id: nextId(), name, color: color ?? null }
        board.labels.push(label)
        return label
      })
    ),
    editLabel: vi.fn<BoardsApi['editLabel']>((boardId, labelId, changes) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const { name } = changes
        if (
          name !== undefined &&
          board.labels.some(
            label =>
              label.id !== labelId &&
              label.name.toLowerCase() === name.toLowerCase()
          )
        ) {
          throw new ApiError(409, 'label_taken')
        }
        const old = board.labels.find(each => each.id === labelId)
        if (!old) throw new ApiError(404, 'not_found')
        const label = { ...old, ...changes }
        const swap = (labels: Label[]) =>
          labels.map(each => (each.id === labelId ? label : each))
        board.labels = swap(board.labels)
        for (const task of board.tasks) task.labels = swap(task.labels)
        return label
      })
    ),
    deleteLabel: vi.fn<BoardsApi['deleteLabel']>((boardId, labelId) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        if (!board.labels.some(each => each.id === labelId)) {
          throw new ApiError(404, 'not_found')
        }
        const kept = (labels: Label[]) =>
          labels.filter(each => each.id !== labelId)
        board.labels = kept(board.labels)
        for (const task of board.tasks) task.labels = kept(task.labels)
      })
    ),
    setLabels: vi.fn<BoardsApi['setLabels']>((boardId, taskId, labelIds) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        findTask(boardId, taskId).labels = board.labels.filter(label =>
          labelIds.includes(label.id)
        )
      })
    ),
    setFieldSettings: vi.fn<BoardsApi['setFieldSettings']>(
      (boardId, settings) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          if (
            settings.columnAggregateField &&
            !board.customFields.some(
              field =>
                field.id === settings.columnAggregateField &&
                field.type === 'number'
            )
          ) {
            throw new ApiError(400, 'invalid_field_value')
          }
          board.fields = { ...board.fields, ...settings.fields }
          const aggregate = settings.columnAggregate ?? board.columnAggregate
          const summed =
            settings.columnAggregateField === undefined
              ? board.columnAggregateField
              : settings.columnAggregateField
          board.columnAggregate =
            aggregate === 'field' && !summed ? 'count' : aggregate
          board.columnAggregateField = aggregate === 'field' ? summed : null
          board.version += 1
        })
    ),
    createCustomField: vi.fn<BoardsApi['createCustomField']>((boardId, input) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        fieldNameFree(board, input.name)
        if (board.customFields.length >= MAX_CUSTOM_FIELDS) {
          throw new ApiError(409, 'too_many_fields')
        }
        const field: CustomField = {
          id: nextId(),
          name: input.name,
          type: input.type,
          display: input.display ?? 'detail',
          options: optionsOf(input.options ?? []),
          unit: input.type === 'number' ? (input.unit ?? null) : null
        }
        board.customFields.push(field)
        board.version += 1
        return structuredClone(field)
      })
    ),
    editCustomField: vi.fn<BoardsApi['editCustomField']>(
      (boardId, fieldId, changes) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          const field = customFieldOf(board, fieldId)
          if (
            (changes.options && !hasOptions(field.type)) ||
            (changes.unit && field.type !== 'number')
          ) {
            throw new ApiError(400, 'invalid_field_value')
          }
          if (changes.name !== undefined) {
            fieldNameFree(board, changes.name, fieldId)
            field.name = changes.name
          }
          if (changes.display) field.display = changes.display
          if (changes.unit !== undefined)
            field.unit = changes.unit === '' ? null : changes.unit
          if (changes.options) {
            field.options = optionsOf(changes.options)
            const kept = new Set(field.options.map(option => option.id))
            for (const task of board.tasks) {
              const value = task.fieldValues[fieldId]
              const rest = withoutValue(task.fieldValues, fieldId)
              if (typeof value === 'string' && !kept.has(value)) {
                task.fieldValues = rest
              }
              if (Array.isArray(value)) {
                const left = value.filter(
                  (id): id is string => typeof id === 'string' && kept.has(id)
                )
                task.fieldValues =
                  left.length > 0 ? { ...rest, [fieldId]: left } : rest
              }
            }
          }
          board.version += 1
          return structuredClone(field)
        })
    ),
    deleteCustomField: vi.fn<BoardsApi['deleteCustomField']>(
      (boardId, fieldId) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          customFieldOf(board, fieldId)
          board.customFields = board.customFields.filter(
            field => field.id !== fieldId
          )
          for (const task of board.tasks) {
            task.fieldValues = withoutValue(task.fieldValues, fieldId)
          }
          // Its column heads count the tasks again.
          if (board.columnAggregateField === fieldId) {
            board.columnAggregate = 'count'
            board.columnAggregateField = null
          }
          board.version += 1
        })
    ),
    customFieldUsage: vi.fn<BoardsApi['customFieldUsage']>((boardId, fieldId) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        customFieldOf(board, fieldId)
        return board.tasks.filter(task => fieldId in task.fieldValues).length
      })
    ),
    setFieldValue: vi.fn<BoardsApi['setFieldValue']>(
      (boardId, taskId, fieldId, value) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          const field = customFieldOf(board, fieldId)
          const task = findTask(boardId, taskId)
          const isOption = (id: unknown) =>
            field.options.some(option => option.id === id)
          const isTask = (id: unknown) =>
            id !== taskId &&
            [...store.values()].some(each =>
              each.tasks.some(other => other.id === id)
            )
          const valid =
            value === null ||
            (field.type === 'checkbox'
              ? typeof value === 'boolean'
              : field.type === 'date'
                ? typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
                : field.type === 'number'
                  ? typeof value === 'number' &&
                    Number(value.toFixed(2)) === value
                  : field.type === 'percent'
                    ? typeof value === 'number' &&
                      Number.isInteger(value) &&
                      value >= 0 &&
                      value <= 100
                    : field.type === 'text'
                      ? typeof value === 'string' && fieldText(value) !== null
                      : field.type === 'url'
                        ? typeof value === 'string' && safeLink(value) !== null
                        : field.type === 'users'
                          ? fieldPeople(value).length ===
                            (Array.isArray(value) ? value.length : -1)
                          : field.type === 'task'
                            ? isTask(value)
                            : field.type === 'multiselect'
                              ? Array.isArray(value) && value.every(isOption)
                              : isOption(value))
          if (!valid) throw new ApiError(400, 'invalid_field_value')
          const rest = withoutValue(task.fieldValues, fieldId)
          // Kept in the options' order, as the server does, and a text or a
          // link as the server keeps it.
          const kept: FieldValue | null =
            field.type === 'multiselect' && Array.isArray(value)
              ? field.options
                  .map(option => option.id)
                  .filter(id => (value as unknown[]).includes(id))
              : field.type === 'text' && typeof value === 'string'
                ? fieldText(value)
                : field.type === 'url' && typeof value === 'string'
                  ? safeLink(value)
                  : value
          task.fieldValues =
            kept === null || (Array.isArray(kept) && kept.length === 0)
              ? rest
              : { ...rest, [fieldId]: kept }
          board.version += 1
        })
    ),
    searchFieldPeople: vi.fn<BoardsApi['searchFieldPeople']>(
      (boardId, fieldId, text) =>
        Promise.resolve().then(() => {
          const field = customFieldOf(find(boardId), fieldId)
          if (field.type !== 'users') {
            throw new ApiError(400, 'invalid_field_value')
          }
          const wanted = text.trim().toLowerCase()
          return [
            ...new Map(
              [...store.values()].flatMap(board =>
                board.members.map(member => [member.userId, member])
              )
            ).values()
          ]
            .filter(
              person =>
                person.email.toLowerCase().includes(wanted) ||
                (person.name ?? '').toLowerCase().includes(wanted)
            )
            .slice(0, 20)
            .map(({ userId, email, name }) => ({ userId, email, name }))
        })
    ),
    createSection: vi.fn<BoardsApi['createSection']>(
      (boardId, { name, category, afterId }) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          if (
            board.sections.some(
              other => other.name.toLowerCase() === name.toLowerCase()
            )
          ) {
            throw new ApiError(409, 'section_name_taken')
          }
          const section = { id: nextId(), name, category }
          const after = board.sections.findIndex(
            candidate => candidate.id === afterId
          )
          board.sections.splice(
            after < 0 ? board.sections.length : after + 1,
            0,
            section
          )
          return section
        })
    ),
    editSection: vi.fn<BoardsApi['editSection']>(
      (boardId, sectionId, changes) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          const section = sectionOf(board, sectionId)
          if (
            changes.name !== undefined &&
            board.sections.some(
              other =>
                other.id !== sectionId &&
                other.name.toLowerCase() === changes.name?.toLowerCase()
            )
          ) {
            throw new ApiError(409, 'section_name_taken')
          }
          Object.assign(section, changes)
        })
    ),
    moveSection: vi.fn<BoardsApi['moveSection']>((boardId, sectionId, move) =>
      Promise.resolve().then(() => {
        const board = find(boardId)
        const section = sectionOf(board, sectionId)
        board.sections = board.sections.filter(other => other !== section)
        const at = move.beforeId
          ? board.sections.findIndex(other => other.id === move.beforeId)
          : board.sections.findIndex(other => other.id === move.afterId) + 1
        board.sections.splice(at, 0, section)
      })
    ),
    deleteSection: vi.fn<BoardsApi['deleteSection']>(
      (boardId, sectionId, tasksTo) =>
        Promise.resolve().then(() => {
          const board = find(boardId)
          const tasks = board.tasks.filter(task => task.sectionId === sectionId)
          if (tasksTo === undefined && tasks.length > 0) {
            throw new ApiError(409, 'section_not_empty')
          }
          for (const task of tasks) task.sectionId = tasksTo ?? null
          board.sections = board.sections.filter(
            section => section.id !== sectionId
          )
        })
    )
  } satisfies BoardsApi

  return Object.assign(api, {
    changeElsewhere(boardId: string, change: (board: Board) => void) {
      const board = find(boardId)
      change(board)
      board.version += 1
      for (const listener of watchers.get(boardId) ?? []) {
        listener(board.version)
      }
    },
    openWatches: (boardId: string) => watchers.get(boardId)?.size ?? 0,
    shares,
    descriptions,
    notifications,
    comments,
    history,
    pastCompletions,
    sharings,
    projects,
    directory
  })
}
