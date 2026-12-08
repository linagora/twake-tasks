import * as wire from '@twake-tasks/api-contract'
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import type { TemplateFields } from '@/application/boards'

import {
  aBoard,
  aNotification,
  aProject,
  aTask,
  fakeBoardsApi
} from './fakeBoardsApi'

type Answers = Record<string, [z.ZodType, unknown]>

/**
 * An answer as the backend sends it: a task leaves out its spent, estimate and
 * field values when empty, which the HTTP adapter fills in again.
 */
const asSent = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(asSent)
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value).map(([key, each]) => [
    key,
    asSent(each)
  ])
  if (!('fieldValues' in value)) return Object.fromEntries(entries)
  return Object.fromEntries(
    entries.filter(
      ([key, each]) =>
        !(
          ((key === 'spent' || key === 'estimate') && each === null) ||
          (key === 'fieldValues' &&
            typeof each === 'object' &&
            each !== null &&
            Object.keys(each).length === 0)
        )
    )
  )
}

const drifts = (answers: Answers) =>
  Object.entries(answers).flatMap(([name, [schema, value]]) => {
    const issues = schema.safeParse(asSent(value)).error?.issues ?? []
    return issues.map(issue => `${name}: ${issue.path.join('.')}`)
  })

const alice = {
  userId: 'alice',
  email: 'alice@example.com',
  name: 'Alice Martin',
  avatar: null
}

const templateFields: TemplateFields = {
  title: 'Monthly report',
  description: 'Check the **invoices**',
  priority: 2,
  labelIds: ['label-1'],
  assigneeIds: ['alice']
}

function aSeededFake() {
  const label = { id: 'label-1', name: 'Brand', color: '#336699' }
  const approved = {
    id: 'field-1',
    name: 'Approved',
    type: 'checkbox' as const,
    display: 'card' as const,
    options: [],
    unit: null
  }
  const points = {
    id: 'field-2',
    name: 'Points',
    type: 'number' as const,
    display: 'card' as const,
    options: [],
    unit: 'pts'
  }
  const teams = {
    id: 'field-3',
    name: 'Teams',
    type: 'multiselect' as const,
    display: 'card' as const,
    options: [
      { id: '7b0c2f4e-1d3a-4c5b-9e8f-0a1b2c3d4e5f', name: 'Web', color: null }
    ],
    unit: null
  }
  const board = aBoard({
    members: [alice],
    labels: [label],
    customFields: [approved, points, teams]
  })
  const target = aBoard({ keyPrefix: 'OPS' })
  const task = aTask(board.sections[0] ?? null, {
    priority: 2,
    dueDate: '2026-10-28',
    dueTime: '09:30',
    dueZone: 'Europe/Paris',
    deadline: '2026-10-30',
    duration: { amount: 30, unit: 'minutes' },
    recurrence: { every: 1, unit: 'weeks', fromCompletion: false },
    assignees: [{ ...alice, userId: 'me' }],
    labels: [label],
    spent: 1.5,
    estimate: 3,
    fieldValues: {
      'field-1': true,
      'field-2': 2.5,
      'field-3': ['7b0c2f4e-1d3a-4c5b-9e8f-0a1b2c3d4e5f']
    }
  })
  board.tasks.push(task, aTask(board.sections[0] ?? null, { key: 'DES-2' }))
  const fake = fakeBoardsApi([board, target])
  fake.projects.push({ ...aProject(), role: 'admin' })
  fake.directory.push(
    { ...alice, userId: 'bob', email: 'bob@example.com' },
    { userId: null, email: 'bobby@example.com', name: null, avatar: null }
  )
  fake.notifications.push(aNotification({ boardId: board.id }))
  return { fake, board, target, task }
}

describe('the fake boards API', () => {
  it('answers reads in the shapes the backend answers', async () => {
    const { fake, board, task } = aSeededFake()
    const at = [board.id, task.id] as const
    await fake.addComment(...at, 'Looks good')
    const [comment] = await fake.listComments(...at)
    await fake.addReaction(...at, comment?.id ?? '', '👍')
    await fake.editComment(...at, comment?.id ?? '', 'Looks great')
    await fake.addReminder(...at, { at: '2099-01-01T09:00:00.000Z' })
    await fake.addReminder(...at, { beforeMinutes: 30, zone: 'Europe/Paris' })
    await fake.setDescription(...at, { markdown: 'Plan', version: 0 })
    await fake.invite(board.id, 'carol@example.com', 'editor')
    const { id: filterId } = await fake.createFilter({
      name: 'Urgent',
      criteria: { priority: [2] }
    })

    expect(
      drifts({
        settings: [wire.settingsResponse, await fake.settings()],
        agenda: [wire.agendaResponse, await fake.agenda('Europe/Paris', 60)],
        listFilters: [
          wire.filtersResponse,
          { filters: await fake.listFilters('Europe/Paris') }
        ],
        labelNames: [
          wire.labelNamesResponse,
          { labels: await fake.labelNames() }
        ],
        sectionNames: [
          wire.sectionNamesResponse,
          { sections: await fake.sectionNames() }
        ],
        people: [wire.peopleResponse, { people: await fake.people() }],
        filteredTasks: [
          wire.tasksResponse,
          { tasks: await fake.filteredTasks(filterId, 'Europe/Paris') }
        ],
        search: [wire.searchResponse, { tasks: await fake.search('logo') }],
        myTasks: [wire.tasksResponse, { tasks: await fake.myTasks() }],
        listBoards: [wire.boardsResponse, { boards: await fake.listBoards() }],
        getBoard: [wire.boardResponse, await fake.getBoard(board.id)],
        getBoardChanges: [
          wire.boardChangesResponse,
          await fake.getBoardChanges(board.id, 0)
        ],
        completions: [
          wire.progressResponse,
          { days: await fake.completions(board.id, 'Europe/Paris') }
        ],
        checkKeyPrefix: [
          wire.keyPrefixResponse,
          await fake.checkKeyPrefix('DES')
        ],
        listProjects: [
          wire.projectsResponse,
          { projects: await fake.listProjects() }
        ],
        getSharing: [wire.sharingResponse, await fake.getSharing(board.id)],
        suggestPeople: [
          wire.suggestionsResponse,
          { people: await fake.suggestPeople(board.id, 'bob') }
        ],
        getTaskDetails: [
          wire.taskDetailsResponse,
          await fake.getTaskDetails(...at)
        ],
        getDescription: [
          wire.descriptionResponse,
          await fake.getDescription(...at)
        ],
        listComments: [
          wire.commentsResponse,
          { comments: await fake.listComments(...at) }
        ],
        listCommentEdits: [
          wire.commentEditsResponse,
          { edits: await fake.listCommentEdits(...at, comment?.id ?? '') }
        ],
        listReminders: [
          wire.remindersResponse,
          { reminders: await fake.listReminders(...at) }
        ],
        following: [
          wire.followingResponse,
          { following: await fake.following(...at) }
        ],
        listNotifications: [
          wire.notificationsResponse,
          { notifications: await fake.listNotifications() }
        ],
        unreadCount: [
          wire.unreadCountResponse,
          { count: await fake.unreadCount() }
        ],
        unreadByProject: [
          wire.unreadResponse,
          { projects: await fake.unreadByProject() }
        ]
      })
    ).toEqual([])
  })

  it('answers writes in the shapes the backend answers', async () => {
    const { fake, board, target, task } = aSeededFake()
    const at = [board.id, task.id] as const
    const to = { boardId: target.id, sectionId: null }
    const template = await fake.createTemplate(board.project.id, templateFields)
    const answers: Answers = {
      createFilter: [
        wire.createdFilterResponse,
        await fake.createFilter({ name: 'Mine', criteria: { due: ['today'] } })
      ],
      createBoard: [
        wire.boardResponse,
        await fake.createBoard({
          name: 'Plan',
          keyPrefix: 'PLAN',
          language: 'en'
        })
      ],
      createTask: [
        wire.createdTaskResponse,
        await fake.createTask(board.id, {
          sectionId: null,
          title: 'Brief',
          templateId: template.id
        })
      ],
      editTask: [
        wire.editedTaskResponse,
        await fake.editTask(...at, { priority: 1 })
      ],
      setDescription: [
        wire.descriptionVersionResponse,
        await fake.setDescription(...at, { markdown: 'Plan', version: 0 })
      ],
      createLabel: [
        wire.label,
        await fake.createLabel(board.id, { name: 'Ops', color: '#112233' })
      ],
      editLabel: [
        wire.label,
        await fake.editLabel(board.id, 'label-1', { name: 'Brand 2' })
      ],
      createCustomField: [
        wire.customField,
        await fake.createCustomField(board.id, {
          name: 'Stage',
          type: 'select',
          options: [{ name: 'Draft', color: '#112233' }]
        })
      ],
      createNumberField: [
        wire.customField,
        await fake.createCustomField(board.id, {
          name: 'Cost',
          type: 'number',
          unit: '€'
        })
      ],
      customFieldUsage: [
        wire.fieldUsageResponse,
        { tasks: await fake.customFieldUsage(board.id, 'field-1') }
      ],
      createSection: [
        wire.section,
        await fake.createSection(board.id, {
          name: 'Review',
          category: 'started'
        })
      ],
      createTemplate: [wire.template, template],
      editTemplate: [
        wire.template,
        await fake.editTemplate(template, {
          ...templateFields,
          title: 'Weekly'
        })
      ],
      listTemplates: [
        wire.templatesResponse,
        { templates: await fake.listTemplates() }
      ],
      previewTransfer: [
        wire.transferPreviewResponse,
        await fake.previewTransfer(...at, to)
      ],
      previewTasksTransfer: [
        wire.transferPreviewResponse,
        await fake.previewTasksTransfer(board.id, [task.id], to)
      ],
      changeTasks: [
        wire.bulkResponse,
        await fake.changeTasks(board.id, [task.id], {
          kind: 'edit',
          changes: { priority: 1 }
        })
      ]
    }
    await fake.archiveTask(...at)
    answers.hiddenTasks = [
      wire.hiddenTasksResponse,
      { tasks: await fake.hiddenTasks(board.id, 'archived') }
    ]
    await fake.restoreTask(...at)
    answers.transferTask = [
      wire.transferResponse,
      await fake.transferTask(...at, to)
    ]

    expect(drifts(answers)).toEqual([])
  })
})
