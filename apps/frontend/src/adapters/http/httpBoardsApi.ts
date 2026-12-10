import * as wire from '@twake-tasks/api-contract'
import type { z } from 'zod'

import { ApiError, PROGRESS_DAYS, type BoardsApi } from '@/application/boards'
import { noReporting, type Reporting } from '@/application/reporting'
import {
  BUILT_IN_FIELDS,
  COLUMN_AGGREGATES,
  CUSTOM_FIELD_TYPES,
  FIELD_DISPLAYS,
  MAX_CUSTOM_FIELDS,
  CARDLESS_FIELD_TYPES,
  MAX_FIELD_OPTIONS,
  MAX_FIELD_TEXT,
  MAX_FIELD_URL,
  MAX_FIELD_USERS,
  OPTION_FIELD_TYPES,
  type FieldValue
} from '@/domain/fields'
import { IMPORT_LABEL_LIMIT } from '@/domain/taskImport'

export type Send = (request: Request) => Promise<Response>

// tsc fails when the span the backend counts drifts from the one drawn.
PROGRESS_DAYS satisfies typeof wire.PROGRESS_DAYS
// and when the fields offered drift from the ones the backend takes.
FIELD_DISPLAYS satisfies typeof wire.FIELD_DISPLAYS
BUILT_IN_FIELDS satisfies typeof wire.BUILT_IN_FIELDS
COLUMN_AGGREGATES satisfies typeof wire.COLUMN_AGGREGATES
CUSTOM_FIELD_TYPES satisfies typeof wire.CUSTOM_FIELD_TYPES
MAX_CUSTOM_FIELDS satisfies typeof wire.MAX_CUSTOM_FIELDS
MAX_FIELD_OPTIONS satisfies typeof wire.MAX_FIELD_OPTIONS
IMPORT_LABEL_LIMIT satisfies typeof wire.IMPORT_LABEL_LIMIT
OPTION_FIELD_TYPES satisfies typeof wire.OPTION_FIELD_TYPES
CARDLESS_FIELD_TYPES satisfies typeof wire.CARDLESS_FIELD_TYPES
MAX_FIELD_TEXT satisfies typeof wire.MAX_FIELD_TEXT
MAX_FIELD_URL satisfies typeof wire.MAX_FIELD_URL
MAX_FIELD_USERS satisfies typeof wire.MAX_FIELD_USERS

/** A value as the backend takes it: a people field's people by their ids. */
const sentValue = (value: FieldValue | null) =>
  Array.isArray(value)
    ? value.map(each => (typeof each === 'string' ? each : each.userId))
    : value

/** What the backend leaves out of a task when it is empty. */
interface Sparse {
  spent?: number | undefined
  estimate?: number | undefined
  fieldValues?: Record<string, FieldValue> | undefined
}

type Filled<T extends Sparse> = Omit<T, keyof Sparse> & {
  spent: number | null
  estimate: number | null
  fieldValues: Record<string, FieldValue>
}

/** A task as the app holds it: what was left out is there, empty. */
const filled = <T extends Sparse>(task: T): Filled<T> => ({
  ...task,
  spent: task.spent ?? null,
  estimate: task.estimate ?? null,
  fieldValues: task.fieldValues ?? {}
})

const allFilled = <T extends { tasks: Sparse[] }>(
  answer: T
): Omit<T, 'tasks'> & { tasks: Filled<T['tasks'][number]>[] } => ({
  ...answer,
  // A list drifted away is used as an empty one.
  tasks: (Array.isArray(answer.tasks) ? answer.tasks : []).map(filled)
})

// What the backend's schema accepts, so tsc fails when a request drifts.
type Body<K extends keyof typeof wire> = (typeof wire)[K] extends z.ZodType
  ? z.input<(typeof wire)[K]>
  : never

async function errorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    return typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
      ? body.error
      : null
  } catch {
    return null
  }
}

const RETRY_MS = 1000
const MAX_RETRY_MS = 30_000
const READ_DEADLINE_MS = 15_000

// Ids come from the address bar. Encoding keeps "..%2F" from reaching another
// API path; "." and ".." are refused because URLs resolve them even encoded.
const route = (strings: TemplateStringsArray, ...ids: string[]) =>
  String.raw(
    { raw: strings },
    ...ids.map(id => {
      if (id === '' || id === '.' || id === '..') {
        throw new ApiError(404, 'not_found')
      }
      return encodeURIComponent(id)
    })
  )

// The stream's messages each carry the version as their id.
async function readVersions(
  body: ReadableStream<Uint8Array>,
  onVersion: (version: number) => void
) {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    const messages = buffer.split('\n\n')
    buffer = messages.pop() ?? ''
    for (const message of messages) {
      const id = message
        .split('\n')
        .find(line => line.startsWith('id:'))
        ?.slice(3)
        .trim()
      if (id) onVersion(Number(id))
    }
  }
}

export function httpBoardsApi(
  baseUrl: string,
  send: Send,
  reportMismatch: Reporting['reportApiMismatch'] = noReporting.reportApiMismatch
): BoardsApi {
  async function call(
    method: string,
    path: string,
    body?: object,
    keepalive = false
  ): Promise<void> {
    await respond(method, path, body, keepalive)
  }

  async function respond(
    method: string,
    path: string,
    body?: object,
    keepalive = false
  ) {
    // Only reads: a write that timed out may still have been applied.
    const deadline = method === 'GET' ? new AbortController() : null
    const timer =
      deadline &&
      setTimeout(() => {
        deadline.abort()
      }, READ_DEADLINE_MS)
    const response = await send(
      new Request(new URL(`/api${path}`, baseUrl), {
        method,
        keepalive,
        ...(deadline && { signal: deadline.signal }),
        ...(body && {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body)
        })
      })
    )
      .catch((error: unknown) => {
        throw deadline?.signal.aborted ? new ApiError(504, 'timeout') : error
      })
      // Once answered, an abort would only cut the body short as a 502.
      .finally(() => {
        if (timer) clearTimeout(timer)
      })
    if (!response.ok) {
      throw new ApiError(response.status, await errorCode(response))
    }
    return response
  }

  const reported = new Set<string>()

  // The backend is released apart from this app: a response that drifts from
  // the contract is reported, once, and still used as it came.
  async function parsed<S extends z.ZodType>(
    name: string,
    schema: S,
    method: string,
    path: string,
    body?: object
  ) {
    const response: unknown = await (
      await respond(method, path, body)
    )
      .json()
      .catch(() => {
        throw new ApiError(502, null)
      })
    const result = schema.safeParse(response)
    if (result.success) return result.data
    // Array indexes become `*` so a field drifted in many tasks reports once.
    const paths = [
      ...new Set(
        result.error.issues.map(issue =>
          issue.path
            .map(key => (typeof key === 'number' ? '*' : String(key)))
            .join('.')
        )
      )
    ]
    const mismatch = `${name} ${paths.join(' ')}`
    if (!reported.has(mismatch)) {
      reported.add(mismatch)
      reportMismatch(name, paths)
    }
    // The one place a body is typed without passing its schema.
    const usableAsIs = (value: unknown): value is z.output<S> =>
      typeof value === 'object' && value !== null
    if (usableAsIs(response)) return response
    throw new ApiError(502, null)
  }

  function watch(path: string, onVersion: (version: number) => void) {
    const stop = new AbortController()
    void (async () => {
      let delay = RETRY_MS
      while (!stop.signal.aborted) {
        let retryAfterMs = 0
        try {
          const response = await send(
            new Request(new URL(`/api${path}`, baseUrl), {
              signal: stop.signal
            })
          )
          if (response.ok && response.body) {
            delay = RETRY_MS
            await readVersions(response.body, onVersion)
          } else if (response.status === 429) {
            retryAfterMs = Number(response.headers.get('retry-after')) * 1000
          }
        } catch {
          // Dropped: reconnect below, unless stopped.
        }
        await new Promise(resolve =>
          setTimeout(resolve, Math.max(delay, retryAfterMs || 0))
        )
        delay = Math.min(delay * 2, MAX_RETRY_MS)
      }
    })()
    return () => {
      stop.abort()
    }
  }

  return {
    settings: () =>
      parsed('settings', wire.settingsResponse, 'GET', '/settings'),
    notificationPreferences: () =>
      parsed(
        'notification settings',
        wire.notificationPreferences,
        'GET',
        '/settings/notifications'
      ),
    keepNotificationPreferences: preferences =>
      parsed(
        'notification settings',
        wire.notificationPreferences,
        'PUT',
        '/settings/notifications',
        preferences satisfies Body<'notificationPreferences'>
      ),
    unsubscribe: (token, kind) =>
      call(
        'POST',
        `/settings/notifications/unsubscribe?${new URLSearchParams({ token, kind }).toString()}`
      ),
    agenda: async (zone, days) => {
      const query = { zone, days } satisfies z.output<typeof wire.agendaQuery>
      return allFilled(
        await parsed(
          'agenda',
          wire.agendaResponse,
          'GET',
          `/agenda?${new URLSearchParams({ ...query, days: String(days) }).toString()}`
        )
      )
    },
    listFilters: async zone =>
      (
        await parsed(
          'filters',
          wire.filtersResponse,
          'GET',
          `/filters?${new URLSearchParams({ zone } satisfies Body<'filtersQuery'>).toString()}`
        )
      ).filters,
    createFilter: filter =>
      parsed(
        'created filter',
        wire.createdFilterResponse,
        'POST',
        '/filters',
        filter satisfies Body<'newFilter'>
      ),
    updateFilter: (filterId, filter) =>
      call(
        'PATCH',
        route`/filters/${filterId}`,
        filter satisfies Body<'filterChanges'>
      ),
    // Sent as the page unloads when the undo notice is still open.
    deleteFilter: filterId =>
      call('DELETE', route`/filters/${filterId}`, undefined, true),
    setFilterFavorite: (filterId, favorite) =>
      call(favorite ? 'PUT' : 'DELETE', route`/filters/${filterId}/favorite`),
    labelNames: async () =>
      (await parsed('label names', wire.labelNamesResponse, 'GET', '/labels'))
        .labels,
    people: async () =>
      (await parsed('people', wire.peopleResponse, 'GET', '/people')).people,
    filteredTasks: async (filterId, zone) =>
      allFilled(
        await parsed(
          'filtered tasks',
          wire.tasksResponse,
          'GET',
          route`/filters/${filterId}/tasks` +
            `?${new URLSearchParams({ zone } satisfies Body<'zoneQuery'>).toString()}`
        )
      ).tasks,
    sectionNames: async () =>
      (
        await parsed(
          'section names',
          wire.sectionNamesResponse,
          'GET',
          '/sections'
        )
      ).sections,
    search: async (text, scope = {}) =>
      allFilled(
        await parsed(
          'search',
          wire.searchResponse,
          'GET',
          `/search?${new URLSearchParams({
            q: text,
            ...(scope.status && { status: scope.status }),
            ...(scope.board && { board: scope.board })
          } satisfies Body<'searchQuery'>).toString()}`
        )
      ).tasks,
    myTasks: async () =>
      allFilled(
        await parsed('my tasks', wire.tasksResponse, 'GET', '/my-tasks')
      ).tasks,
    listBoards: async zone =>
      (
        await parsed(
          'boards',
          wire.boardsResponse,
          'GET',
          zone
            ? `/boards?${new URLSearchParams({ zone } satisfies Body<'boardsQuery'>).toString()}`
            : '/boards'
        )
      ).boards,
    getBoard: async boardId =>
      allFilled(
        await parsed(
          'board',
          wire.boardResponse,
          'GET',
          route`/boards/${boardId}`
        )
      ),
    getBoardChanges: async (boardId, since) =>
      allFilled(
        await parsed(
          'board changes',
          wire.boardChangesResponse,
          'GET',
          `${route`/boards/${boardId}/changes`}?${new URLSearchParams({ since: String(since) } satisfies Body<'boardChangesQuery'>).toString()}`
        )
      ),
    watchBoard: (boardId, onVersion) =>
      watch(route`/boards/${boardId}/events`, onVersion),
    createBoard: async board =>
      allFilled(
        await parsed(
          'board',
          wire.boardResponse,
          'POST',
          '/boards',
          board satisfies Body<'newBoard'>
        )
      ),
    checkKeyPrefix: keyPrefix =>
      parsed(
        'key prefix',
        wire.keyPrefixResponse,
        'GET',
        route`/key-prefixes/${keyPrefix}`
      ),
    transferTask: (boardId, taskId, to) =>
      parsed(
        'transfer',
        wire.transferResponse,
        'POST',
        route`/boards/${boardId}/tasks/${taskId}/transfer`,
        to satisfies Body<'transferTarget'>
      ),
    changeTasks: (boardId, taskIds, action) =>
      parsed(
        'bulk change',
        wire.bulkResponse,
        'POST',
        route`/boards/${boardId}/tasks/bulk`,
        { taskIds, action } satisfies Body<'bulkChange'>
      ),
    previewTasksTransfer: (boardId, taskIds, to) =>
      parsed(
        'bulk transfer preview',
        wire.transferPreviewResponse,
        'POST',
        route`/boards/${boardId}/tasks/bulk/transfer/preview`,
        { taskIds, to } satisfies Body<'bulkTransferPreview'>
      ),
    previewTransfer: (boardId, taskId, to) =>
      parsed(
        'transfer preview',
        wire.transferPreviewResponse,
        'POST',
        route`/boards/${boardId}/tasks/${taskId}/transfer/preview`,
        to satisfies Body<'transferTarget'>
      ),
    archiveTask: (boardId, taskId) =>
      call('POST', route`/boards/${boardId}/tasks/${taskId}/archive`, {}),
    trashTask: (boardId, taskId) =>
      call('DELETE', route`/boards/${boardId}/tasks/${taskId}`),
    restoreTask: (boardId, taskId) =>
      call('POST', route`/boards/${boardId}/tasks/${taskId}/restore`, {}),
    deleteForGood: (boardId, taskId) =>
      call('DELETE', route`/boards/${boardId}/trash/${taskId}`),
    emptyTrash: boardId => call('DELETE', route`/boards/${boardId}/trash`),
    hiddenTasks: async (boardId, shelf) =>
      allFilled(
        await parsed(
          'hidden tasks',
          wire.hiddenTasksResponse,
          'GET',
          route`/boards/${boardId}/${shelf}`
        )
      ).tasks,
    exportTasks: async (boardId, archived) =>
      allFilled(
        await parsed(
          'export',
          wire.exportResponse,
          'GET',
          `${route`/boards/${boardId}/export`}?archived=${String(archived)}`
        )
      ).tasks,
    importTasks: (boardId, rows) =>
      parsed(
        'import',
        wire.importResponse,
        'POST',
        route`/boards/${boardId}/import`,
        { rows } satisfies Body<'boardImport'>
      ),
    renameBoard: (boardId, name) =>
      call('PATCH', route`/boards/${boardId}`, {
        name
      } satisfies Body<'boardRename'>),
    setBoardArchived: (boardId, archived) =>
      call(
        'POST',
        route`/boards/${boardId}/${archived ? 'archive' : 'unarchive'}`,
        {}
      ),
    deleteBoard: boardId => call('DELETE', route`/boards/${boardId}`),
    binnedBoards: async () =>
      (
        await parsed(
          'binned boards',
          wire.binnedBoardsResponse,
          'GET',
          '/bin/boards'
        )
      ).boards,
    restoreBoard: boardId =>
      call('POST', route`/bin/boards/${boardId}/restore`, {}),
    deleteBoardForGood: boardId =>
      call('DELETE', route`/bin/boards/${boardId}`),
    listProjects: async () =>
      (await parsed('projects', wire.projectsResponse, 'GET', '/projects'))
        .projects,
    moveToProject: (boardId, projectId) =>
      call('POST', route`/boards/${boardId}/move`, {
        projectId
      } satisfies Body<'boardMove'>),
    getSharing: boardId =>
      parsed(
        'sharing',
        wire.sharingResponse,
        'GET',
        route`/boards/${boardId}/sharing`
      ),
    suggestPeople: async (boardId, query) =>
      (
        await parsed(
          'suggested people',
          wire.suggestionsResponse,
          'GET',
          route`/boards/${boardId}/sharing/people` +
            `?${new URLSearchParams({ q: query } satisfies Body<'peopleQuery'>).toString()}`
        )
      ).people,
    invite: (boardId, email, role) =>
      call('POST', route`/boards/${boardId}/invites`, {
        email,
        role
      } satisfies Body<'newInvite'>),
    cancelInvite: (boardId, inviteId) =>
      call('DELETE', route`/boards/${boardId}/invites/${inviteId}`),
    setMemberRole: (boardId, userId, role) =>
      call('PUT', route`/boards/${boardId}/members/${userId}`, {
        role
      } satisfies Body<'roleChange'>),
    removeMember: (boardId, userId) =>
      call('DELETE', route`/boards/${boardId}/members/${userId}`),
    setLayout: (boardId, layout) =>
      call('PUT', route`/boards/${boardId}/layout`, {
        layout
      } satisfies Body<'layoutChoice'>),
    setDefaultLayout: (boardId, layout) =>
      call('PUT', route`/boards/${boardId}/default-layout`, {
        layout
      } satisfies Body<'layoutChoice'>),
    setEndDate: (boardId, endDate) =>
      call('PUT', route`/boards/${boardId}/end-date`, {
        endDate
      } satisfies Body<'boardEndDate'>),
    setIcon: (boardId, icon) =>
      call('PUT', route`/boards/${boardId}/icon`, {
        icon
      } satisfies Body<'boardIcon'>),
    completions: async (boardId, zone) =>
      (
        await parsed(
          'progress',
          wire.progressResponse,
          'GET',
          route`/boards/${boardId}/progress` +
            `?${new URLSearchParams({ zone } satisfies Body<'zoneQuery'>).toString()}`
        )
      ).days,
    setBackground: (boardId, background) =>
      call('PUT', route`/boards/${boardId}/background`, {
        background
      } satisfies Body<'backgroundChoice'>),
    setBackgroundColor: (boardId, color) =>
      call('PUT', route`/boards/${boardId}/background`, {
        color
      } satisfies Body<'backgroundChoice'>),
    setBackgroundImage: async (boardId, image) => {
      const response = await send(
        new Request(
          new URL(`/api${route`/boards/${boardId}/background/image`}`, baseUrl),
          {
            method: 'PUT',
            headers: { 'content-type': image.type },
            body: image
          }
        )
      )
      if (!response.ok) {
        throw new ApiError(response.status, await errorCode(response))
      }
    },
    backgroundImage: async (boardId, imageId) => {
      const response = await send(
        new Request(
          new URL(
            `/api${route`/boards/${boardId}/background/${imageId}`}`,
            baseUrl
          )
        )
      )
      if (!response.ok) {
        throw new ApiError(response.status, await errorCode(response))
      }
      return response.blob()
    },
    setFavorite: (boardId, favorite) =>
      call(favorite ? 'PUT' : 'DELETE', route`/boards/${boardId}/favorite`),
    setBoardTemplate: (boardId, on) =>
      call(on ? 'PUT' : 'DELETE', route`/boards/${boardId}/board-template`),
    createTask: (boardId, task) =>
      parsed(
        'created task',
        wire.createdTaskResponse,
        'POST',
        route`/boards/${boardId}/tasks`,
        task satisfies Body<'newTask'>
      ),
    duplicateTask: (boardId, taskId, title) =>
      parsed(
        'created task',
        wire.createdTaskResponse,
        'POST',
        route`/boards/${boardId}/tasks/${taskId}/duplicate`,
        { title } satisfies Body<'duplicate'>
      ),
    listTemplates: async () =>
      (await parsed('templates', wire.templatesResponse, 'GET', '/templates'))
        .templates,
    createTemplate: (projectId, fields) =>
      parsed(
        'template',
        wire.template,
        'POST',
        route`/projects/${projectId}/templates`,
        fields satisfies Body<'templateFields'>
      ),
    editTemplate: ({ id, projectId }, fields) =>
      parsed(
        'template',
        wire.template,
        'PUT',
        route`/projects/${projectId}/templates/${id}`,
        fields satisfies Body<'templateFields'>
      ),
    deleteTemplate: ({ id, projectId }) =>
      call('DELETE', route`/projects/${projectId}/templates/${id}`),
    moveTask: (boardId, taskId, move) =>
      call(
        'POST',
        route`/boards/${boardId}/tasks/${taskId}/move`,
        move satisfies Body<'taskMove'>
      ),
    completeTask: (boardId, taskId, state) =>
      call('POST', route`/boards/${boardId}/tasks/${taskId}/complete`, {
        state
      } satisfies Body<'completion'>),
    editTask: (boardId, taskId, changes) =>
      parsed(
        'edited task',
        wire.editedTaskResponse,
        'PATCH',
        route`/boards/${boardId}/tasks/${taskId}`,
        changes satisfies Body<'taskChanges'>
      ),
    getTaskDetails: (boardId, taskId) =>
      parsed(
        'task details',
        wire.taskDetailsResponse,
        'GET',
        route`/boards/${boardId}/tasks/${taskId}/details`
      ),
    getDescription: (boardId, taskId) =>
      parsed(
        'description',
        wire.descriptionResponse,
        'GET',
        route`/boards/${boardId}/tasks/${taskId}/description`
      ),
    setDescription: (boardId, taskId, edit) =>
      parsed(
        'description version',
        wire.descriptionVersionResponse,
        'PUT',
        route`/boards/${boardId}/tasks/${taskId}/description`,
        edit satisfies Body<'descriptionEdit'>
      ),
    listHistory: async (boardId, taskId) =>
      (
        await parsed(
          'history',
          wire.historyResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/history`
        )
      ).entries,
    listComments: async (boardId, taskId) =>
      (
        await parsed(
          'comments',
          wire.commentsResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/comments`
        )
      ).comments,
    addComment: async (boardId, taskId, body) => {
      await call('POST', route`/boards/${boardId}/tasks/${taskId}/comments`, {
        body
      } satisfies Body<'newComment'>)
    },
    editComment: async (boardId, taskId, commentId, body) => {
      await call(
        'PATCH',
        route`/boards/${boardId}/tasks/${taskId}/comments/${commentId}`,
        { body } satisfies Body<'newComment'>
      )
    },
    deleteComment: (boardId, taskId, commentId) =>
      call(
        'DELETE',
        route`/boards/${boardId}/tasks/${taskId}/comments/${commentId}`
      ),
    listCommentEdits: async (boardId, taskId, commentId) =>
      (
        await parsed(
          'comment edits',
          wire.commentEditsResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/comments/${commentId}/edits`
        )
      ).edits,
    addReaction: async (boardId, taskId, commentId, emoji) => {
      await call(
        'PUT',
        route`/boards/${boardId}/tasks/${taskId}/comments/${commentId}/reactions/${emoji}`
      )
    },
    removeReaction: async (boardId, taskId, commentId, emoji) => {
      await call(
        'DELETE',
        route`/boards/${boardId}/tasks/${taskId}/comments/${commentId}/reactions/${emoji}`
      )
    },
    listReminders: async (boardId, taskId) =>
      (
        await parsed(
          'reminders',
          wire.remindersResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/reminders`
        )
      ).reminders,
    addReminder: async (boardId, taskId, reminder) => {
      await call(
        'POST',
        route`/boards/${boardId}/tasks/${taskId}/reminders`,
        reminder satisfies Body<'newReminder'>
      )
    },
    deleteReminder: (boardId, taskId, reminderId) =>
      call(
        'DELETE',
        route`/boards/${boardId}/tasks/${taskId}/reminders/${reminderId}`
      ),
    listLinks: (boardId, taskId) =>
      parsed(
        'links',
        wire.linksResponse,
        'GET',
        route`/boards/${boardId}/tasks/${taskId}/links`
      ),
    listReferences: async (boardId, taskId) =>
      (
        await parsed(
          'task references',
          wire.taskReferencesResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/references`
        )
      ).references,
    addLink: (boardId, taskId, kind, otherId) =>
      call('POST', route`/boards/${boardId}/tasks/${taskId}/links`, {
        kind,
        taskId: otherId
      } satisfies Body<'newLink'>),
    removeLink: (boardId, taskId, otherId) =>
      call(
        'DELETE',
        route`/boards/${boardId}/tasks/${taskId}/links/${otherId}`
      ),
    following: async (boardId, taskId) =>
      (
        await parsed(
          'following',
          wire.followingResponse,
          'GET',
          route`/boards/${boardId}/tasks/${taskId}/follow`
        )
      ).following,
    setFollowing: (boardId, taskId, following) =>
      call(
        following ? 'PUT' : 'DELETE',
        route`/boards/${boardId}/tasks/${taskId}/follow`
      ),
    listNotifications: async () =>
      (
        await parsed(
          'notifications',
          wire.notificationsResponse,
          'GET',
          '/notifications'
        )
      ).notifications,
    unreadCount: async () =>
      (
        await parsed(
          'unread notifications count',
          wire.unreadCountResponse,
          'GET',
          '/notifications/unread-count'
        )
      ).count,
    unreadByProject: async () =>
      (
        await parsed(
          'unread notifications',
          wire.unreadResponse,
          'GET',
          '/notifications/unread'
        )
      ).projects,
    markNotificationsRead: ids =>
      call('POST', '/notifications/read', {
        ids
      } satisfies Body<'notificationsRead'>),
    markNotificationRead: notificationId =>
      call('POST', route`/notifications/${notificationId}/read`, {}),
    removeNotification: notificationId =>
      call('DELETE', route`/notifications/${notificationId}`),
    setAssignees: (boardId, taskId, userIds) =>
      call('PUT', route`/boards/${boardId}/tasks/${taskId}/assignees`, {
        userIds
      } satisfies Body<'assignment'>),
    createLabel: (boardId, label) =>
      parsed(
        'label',
        wire.label,
        'POST',
        route`/boards/${boardId}/labels`,
        label satisfies Body<'newLabel'>
      ),
    editLabel: (boardId, labelId, changes) =>
      parsed(
        'label',
        wire.label,
        'PATCH',
        route`/boards/${boardId}/labels/${labelId}`,
        changes satisfies Body<'labelChanges'>
      ),
    deleteLabel: (boardId, labelId) =>
      call('DELETE', route`/boards/${boardId}/labels/${labelId}`),
    setLabels: (boardId, taskId, labelIds) =>
      call('PUT', route`/boards/${boardId}/tasks/${taskId}/labels`, {
        labelIds
      } satisfies Body<'labeling'>),
    setFieldSettings: (boardId, settings) =>
      call(
        'PATCH',
        route`/boards/${boardId}/fields`,
        settings satisfies Body<'boardFieldSettings'>
      ),
    createCustomField: (boardId, field) =>
      parsed(
        'custom field',
        wire.customField,
        'POST',
        route`/boards/${boardId}/custom-fields`,
        field satisfies Body<'newCustomField'>
      ),
    editCustomField: (boardId, fieldId, changes) =>
      parsed(
        'custom field',
        wire.customField,
        'PATCH',
        route`/boards/${boardId}/custom-fields/${fieldId}`,
        changes satisfies Body<'customFieldChanges'>
      ),
    deleteCustomField: (boardId, fieldId) =>
      call('DELETE', route`/boards/${boardId}/custom-fields/${fieldId}`),
    customFieldUsage: async (boardId, fieldId) =>
      (
        await parsed(
          'custom field usage',
          wire.fieldUsageResponse,
          'GET',
          route`/boards/${boardId}/custom-fields/${fieldId}/usage`
        )
      ).tasks,
    searchFieldPeople: async (boardId, fieldId, text) =>
      (
        await parsed(
          'field people',
          wire.fieldPeopleResponse,
          'GET',
          route`/boards/${boardId}/custom-fields/${fieldId}/people` +
            `?${new URLSearchParams({ q: text } satisfies Body<'fieldPeopleQuery'>).toString()}`
        )
      ).people,
    setFieldValue: (boardId, taskId, fieldId, value) =>
      call('PUT', route`/boards/${boardId}/tasks/${taskId}/fields/${fieldId}`, {
        value: sentValue(value)
      } satisfies Body<'fieldValueChange'>),
    createSection: (boardId, section) =>
      parsed(
        'section',
        wire.section,
        'POST',
        route`/boards/${boardId}/sections`,
        section satisfies Body<'newSection'>
      ),
    editSection: (boardId, sectionId, changes) =>
      call(
        'PATCH',
        route`/boards/${boardId}/sections/${sectionId}`,
        changes satisfies Body<'sectionChanges'>
      ),
    moveSection: (boardId, sectionId, move) =>
      call(
        'POST',
        route`/boards/${boardId}/sections/${sectionId}/move`,
        move satisfies Body<'sectionMove'>
      ),
    deleteSection: (boardId, sectionId, tasksTo) =>
      call(
        'DELETE',
        route`/boards/${boardId}/sections/${sectionId}`,
        tasksTo === undefined
          ? undefined
          : ({ tasksTo } satisfies Body<'sectionDeletion'>)
      )
  }
}
