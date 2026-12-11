import { describe, expect, it, vi } from 'vitest'

import { httpBoardsApi, type Send } from '@/adapters/http/httpBoardsApi'
import { ApiError } from '@/application/boards'

function backend(status: number, body?: unknown) {
  return vi.fn<Send>(() =>
    Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
      })
    )
  )
}

const BASE = 'https://tasks.example.com'

const ANA = {
  userId: 'u1',
  email: 'ana@example.com',
  name: 'Ana',
  avatar: null
}

const TASK = {
  id: 't1',
  key: 'DES-1',
  sectionId: 's1',
  parentId: null,
  title: 'Draft the brief',
  priority: 2,
  spent: 1.5,
  startDate: null,
  dueDate: '2026-10-28',
  dueTime: '09:30',
  dueZone: 'Europe/Paris',
  deadline: null,
  duration: { amount: 30, unit: 'minutes' },
  recurrence: { every: 1, unit: 'weeks', fromCompletion: false },
  template: null,
  completedAt: '2026-10-27T08:00:00.000Z',
  canceledAt: null,
  assignees: [ANA],
  labels: [{ id: 'l1', name: 'Brand', color: null }],
  commentCount: 0,
  fieldValues: { f1: true },
  blockers: [{ key: 'DES-2', title: 'Pick the fonts' }, null]
}

const BOARD = {
  id: 'b1',
  name: 'Design',
  keyPrefix: 'DES',
  project: { id: 'p1', name: 'Design', personal: false, managed: false },
  inbox: false,
  archived: false,
  boardTemplate: false,
  version: 3,
  role: 'admin',
  layout: 'list',
  defaultLayout: 'board',
  icon: null,
  background: null,
  backgroundImage: null,
  backgroundColor: null,
  endDate: null,
  members: [ANA],
  invited: ['bob@example.com'],
  labels: [{ id: 'l1', name: 'Brand', color: null }],
  fields: {
    assignees: 'card',
    labels: 'card',
    priority: 'detail',
    dates: 'card',
    timeTracking: 'card',
    dependencies: 'hidden',
    reminders: 'detail'
  },
  columnAggregate: 'estimate',
  columnAggregateField: null,
  customFields: [
    {
      id: 'f1',
      name: 'Approved',
      type: 'checkbox',
      display: 'card',
      options: [],
      unit: null
    }
  ],
  sections: [{ id: 's1', name: 'To do', category: 'unstarted' }],
  tasks: [{ ...TASK, position: 'a0' }]
}

/** The board as the app holds it: the estimate the backend left out is null. */
const READ_BOARD = {
  ...BOARD,
  tasks: [{ ...TASK, position: 'a0', estimate: null }]
}

describe('httpBoardsApi', () => {
  it('lists boards from /api/boards', async () => {
    const send = backend(200, { boards: [{ id: 'b1', name: 'Design' }] })

    const boards = await httpBoardsApi(BASE, send).listBoards()

    expect(boards).toEqual([{ id: 'b1', name: 'Design' }])
    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('GET')
    expect(request?.url).toBe(`${BASE}/api/boards`)
  })

  it('keeps an id from the address bar inside its path segment', async () => {
    const send = backend(404, { error: 'not_found' })

    await expect(
      httpBoardsApi(BASE, send).getBoard('../search?q=x')
    ).rejects.toThrow()

    const [request] = send.mock.calls[0] ?? []
    expect(request?.url).toBe(`${BASE}/api/boards/..%2Fsearch%3Fq%3Dx`)
  })

  it.each(['', '.', '..'])('sends nothing for the id %j', id => {
    const send = backend(200, {})

    expect(() => httpBoardsApi(BASE, send).trashTask(id, 'x')).toThrow(ApiError)
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps a filter deletion alive past the page unloading', async () => {
    const send = backend(204)

    await httpBoardsApi(BASE, send).deleteFilter('f1')

    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('DELETE')
    expect(request?.keepalive).toBe(true)
  })

  it('posts a new board as JSON', async () => {
    const send = backend(201, { id: 'b1', name: 'Design' })

    await httpBoardsApi(BASE, send).createBoard({
      name: 'Design',
      keyPrefix: 'DES',
      language: 'fr'
    })

    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('POST')
    expect(request?.url).toBe(`${BASE}/api/boards`)
    expect(request?.headers.get('content-type')).toBe('application/json')
    expect(await request?.json()).toEqual({
      name: 'Design',
      keyPrefix: 'DES',
      language: 'fr'
    })
  })

  it('moves a task and accepts an empty answer', async () => {
    const send = backend(204)

    await expect(
      httpBoardsApi(BASE, send).moveTask('b1', 't1', {
        sectionId: null,
        beforeId: 't2'
      })
    ).resolves.toBeUndefined()

    const [request] = send.mock.calls[0] ?? []
    expect(request?.url).toBe(`${BASE}/api/boards/b1/tasks/t1/move`)
  })

  it('changes how a board shows its fields', async () => {
    const send = backend(204)

    await httpBoardsApi(BASE, send).setFieldSettings('b1', {
      fields: { priority: 'hidden' },
      columnAggregate: 'spent'
    })

    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('PATCH')
    expect(request?.url).toBe(`${BASE}/api/boards/b1/fields`)
    expect(await request?.json()).toEqual({
      fields: { priority: 'hidden' },
      columnAggregate: 'spent'
    })
  })

  it('creates a custom field and reads how many tasks use it', async () => {
    const field = {
      id: 'f1',
      name: 'Stage',
      type: 'select',
      display: 'detail',
      options: [{ id: 'o1', name: 'Draft', color: null }],
      unit: null
    }
    const send = backend(201, field)
    const api = httpBoardsApi(BASE, send)

    expect(
      await api.createCustomField('b1', {
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft', color: null }]
      })
    ).toEqual(field)
    send.mockResolvedValueOnce(Response.json({ tasks: 3 }))
    expect(await api.customFieldUsage('b1', 'f1')).toBe(3)

    const [[created], [usage]] = send.mock.calls as [[Request], [Request]]
    expect(created.url).toBe(`${BASE}/api/boards/b1/custom-fields`)
    expect(usage.url).toBe(`${BASE}/api/boards/b1/custom-fields/f1/usage`)
  })

  it('puts the value of a custom field on a task, null to clear it', async () => {
    const send = backend(204)

    await httpBoardsApi(BASE, send).setFieldValue('b1', 't1', 'f1', null)

    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('PUT')
    expect(request?.url).toBe(`${BASE}/api/boards/b1/tasks/t1/fields/f1`)
    expect(await request?.json()).toEqual({ value: null })
  })

  it('sends the people of a people field by their ids', async () => {
    const send = backend(204)

    await httpBoardsApi(BASE, send).setFieldValue('b1', 't1', 'f1', [
      { userId: 'u1', email: 'ada@example.com', name: 'Ada' },
      { userId: 'u2', email: 'bob@example.com', name: null }
    ])

    const [request] = send.mock.calls[0] ?? []
    expect(await request?.json()).toEqual({ value: ['u1', 'u2'] })
  })

  it('reads the task references of a task, and the people a field can hold', async () => {
    const reference = {
      taskId: 't2',
      task: {
        key: 'RES-7',
        title: 'Brief',
        boardId: 'b2',
        boardName: 'Research',
        section: null,
        dueDate: null,
        done: false
      }
    }
    const api = httpBoardsApi(
      BASE,
      backend(200, { references: { f1: reference } })
    )
    expect(await api.listReferences('b1', 't1')).toEqual({ f1: reference })

    const send = backend(200, {
      people: [{ userId: 'u1', email: 'ada@example.com', name: null }]
    })
    expect(
      await httpBoardsApi(BASE, send).searchFieldPeople('b1', 'f1', 'ada')
    ).toEqual([{ userId: 'u1', email: 'ada@example.com', name: null }])
    expect(send.mock.calls[0]?.[0].url).toBe(
      `${BASE}/api/boards/b1/custom-fields/f1/people?q=ada`
    )
  })

  it('sends where the tasks go only when deleting a section with some', async () => {
    const send = backend(204)
    const api = httpBoardsApi(BASE, send)

    await api.deleteSection('b1', 's1')
    await api.deleteSection('b1', 's1', null)

    const [[empty], [emptied]] = send.mock.calls as [[Request], [Request]]
    expect(empty.method).toBe('DELETE')
    expect(empty.url).toBe(`${BASE}/api/boards/b1/sections/s1`)
    expect(empty.body).toBeNull()
    expect(await emptied.json()).toEqual({ tasksTo: null })
  })

  it('rejects with the status and code the backend refused with', async () => {
    const send = backend(409, { error: 'key_prefix_taken' })

    const created = httpBoardsApi(BASE, send).createBoard({
      name: 'Design',
      keyPrefix: 'DES',
      language: 'en'
    })

    await expect(created).rejects.toEqual(new ApiError(409, 'key_prefix_taken'))
  })

  it('rejects without a code when the answer has no body', async () => {
    const send = backend(502)

    await expect(httpBoardsApi(BASE, send).getBoard('b1')).rejects.toEqual(
      new ApiError(502, null)
    )
  })

  it('gives up on a read the backend never answers', async () => {
    vi.useFakeTimers()
    try {
      const send = vi.fn<Send>(
        request =>
          new Promise((_, reject) => {
            request.signal.addEventListener('abort', () => {
              reject(request.signal.reason as Error)
            })
          })
      )

      const failure = httpBoardsApi(BASE, send)
        .getBoard('b1')
        .catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(15_000)

      expect(await failure).toEqual(new ApiError(504, 'timeout'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops the deadline once the backend answers a read', async () => {
    vi.useFakeTimers()
    try {
      const send = backend(200, BOARD)

      await httpBoardsApi(BASE, send).getBoard('b1')

      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a slow write finish, since the backend may already have applied it', async () => {
    vi.useFakeTimers()
    try {
      const send = vi.fn<Send>(() => new Promise(() => undefined))

      void httpBoardsApi(BASE, send).importTasks('b1', [])
      await vi.advanceTimersByTimeAsync(60_000)

      const [request] = send.mock.calls[0] ?? []
      expect(request?.signal.aborted).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads board versions from the event stream, across chunks', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      'id: 4\ndata: {"version":4}\n\n:\n\nid: 5\nda',
      'ta: {}\n\n'
    ]
    const send = vi.fn<Send>(() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              for (const chunk of chunks)
                controller.enqueue(encoder.encode(chunk))
            }
          }),
          { headers: { 'content-type': 'text/event-stream' } }
        )
      )
    )
    const versions: number[] = []

    const stop = httpBoardsApi(BASE, send).watchBoard('b1', version => {
      versions.push(version)
    })

    await vi.waitFor(() => {
      expect(versions).toEqual([4, 5])
    })
    stop()
    const [request] = send.mock.calls[0] ?? []
    expect(request?.url).toBe(`${BASE}/api/boards/b1/events`)
  })

  it('waits as long as a refused stream is told to before opening it again', async () => {
    vi.useFakeTimers()
    try {
      const send = vi.fn<Send>(() =>
        Promise.resolve(
          new Response(null, { status: 429, headers: { 'retry-after': '20' } })
        )
      )

      const stop = httpBoardsApi(BASE, send).watchBoard('b1', vi.fn())
      await vi.advanceTimersByTimeAsync(19_000)
      expect(send).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(send).toHaveBeenCalledTimes(2)
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a board that matches the contract without reporting it', async () => {
    const report = vi.fn()
    const send = backend(200, { ...BOARD, addedLater: true })

    const board = await httpBoardsApi(BASE, send, report).getBoard('b1')

    expect(board).toEqual(READ_BOARD)
    expect(report).not.toHaveBeenCalled()
  })

  it('fills in the spent, estimate and field values the backend leaves out', async () => {
    const bare = Object.fromEntries(
      Object.entries(TASK).filter(
        ([key]) => key !== 'spent' && key !== 'fieldValues'
      )
    )
    const report = vi.fn()
    const send = backend(200, {
      tasks: [
        {
          ...bare,
          category: 'unstarted',
          parentTitle: null,
          boardId: 'b1',
          boardName: 'Design',
          projectId: 'p1'
        }
      ]
    })

    const [task] = await httpBoardsApi(BASE, send, report).myTasks()

    expect(task).toMatchObject({ spent: null, estimate: null, fieldValues: {} })
    expect(report).not.toHaveBeenCalled()
  })

  it('reads what changed on a board since a version', async () => {
    const changes = { ...BOARD, version: 5, removed: ['t9'] }
    const send = backend(200, changes)

    const read = await httpBoardsApi(BASE, send).getBoardChanges('b1', 3)

    expect(read).toEqual({ ...READ_BOARD, version: 5, removed: ['t9'] })
    const [request] = send.mock.calls[0] ?? []
    expect(request?.url).toBe(`${BASE}/api/boards/b1/changes?since=3`)
  })

  it('reports where a board drifts from the contract, once, and still shows it', async () => {
    const report = vi.fn()
    const drifted = {
      ...BOARD,
      role: 'owner',
      tasks: [
        { ...TASK, position: 'a0', title: 42 },
        { ...TASK, id: 't2', position: 'a1', title: 43 }
      ]
    }
    const send = backend(200, drifted)
    const api = httpBoardsApi(BASE, send, report)

    expect(await api.getBoard('b1')).toEqual({
      ...drifted,
      tasks: drifted.tasks.map(task => ({ ...task, estimate: null }))
    })
    send.mockResolvedValueOnce(
      Response.json({ ...drifted, tasks: drifted.tasks.slice(0, 1) })
    )
    await api.getBoard('b1')

    expect(report).toHaveBeenCalledExactlyOnceWith('board', [
      'role',
      'tasks.*.title'
    ])
  })

  it('previews a transfer by posting the target to the preview route', async () => {
    const preview = { droppedAssignees: [], createdLabels: ['Brand'] }
    const send = backend(200, preview)

    const result = await httpBoardsApi(BASE, send).previewTransfer('b1', 't1', {
      boardId: 'b2',
      sectionId: null
    })

    expect(result).toEqual(preview)
    const [request] = send.mock.calls[0] ?? []
    expect(request?.method).toBe('POST')
    expect(request?.url).toBe(`${BASE}/api/boards/b1/tasks/t1/transfer/preview`)
  })

  it('reports where a list drifts from the contract and still returns it', async () => {
    const report = vi.fn()
    const send = backend(200, {
      tasks: [{ ...TASK, category: 'unstarted', parentTitle: null }]
    })

    const tasks = await httpBoardsApi(BASE, send, report).myTasks()

    expect(tasks).toMatchObject([{ id: 't1', category: 'unstarted' }])
    expect(report).toHaveBeenCalledExactlyOnceWith('my tasks', [
      'tasks.*.boardId',
      'tasks.*.boardName',
      'tasks.*.projectId'
    ])
  })
})
