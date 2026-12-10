import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDb } from '../../infra/db.ts'
import {
  aB2cUser,
  aUser,
  joinBoard,
  startApp,
  type TestUser
} from '../../testing/app.ts'

interface Option {
  id: string
  name: string
  color: string | null
}

interface Field {
  id: string
  name: string
  type: string
  display: string
  options: Option[]
  unit: string | null
}

interface Task {
  id: string
  title?: string
  spent?: number
  estimate?: number
  fieldValues?: Record<string, unknown>
}

interface Board {
  id: string
  version: number
  fields: Record<string, string>
  columnAggregate: string
  columnAggregateField: string | null
  customFields: Field[]
  tasks: Task[]
}

let api: Awaited<ReturnType<typeof startApp>>
const { sql, db } = createDb(inject('databaseUrl'))

beforeAll(async () => {
  api = await startApp()
})

afterAll(async () => {
  await api.close()
  await sql.end()
})

function on(user: TestUser, boardId: string) {
  const as = api.as(user)
  const at = `/boards/${boardId}`
  return {
    id: boardId,
    load: async () => (await as.get(at)).json<Board>(),
    changes: async (since: number) =>
      (await as.get(`${at}/changes?since=${String(since)}`)).json<
        Board & { removed: string[] }
      >(),
    settings: (body: object) => as.patch(`${at}/fields`, body),
    addField: (body: object) => as.post(`${at}/custom-fields`, body),
    editField: (fieldId: string, body: object) =>
      as.patch(`${at}/custom-fields/${fieldId}`, body),
    deleteField: (fieldId: string) =>
      as.delete(`${at}/custom-fields/${fieldId}`),
    usage: async (fieldId: string) =>
      (await as.get(`${at}/custom-fields/${fieldId}/usage`)).json<{
        tasks: number
      }>().tasks,
    addTask: async (title = 'Logo') =>
      (await as.post(`${at}/tasks`, { sectionId: null, title })).json<{
        id: string
      }>().id,
    editTask: (taskId: string, body: object) =>
      as.patch(`${at}/tasks/${taskId}`, body),
    setValue: (taskId: string, fieldId: string, value: unknown) =>
      as.put(`${at}/tasks/${taskId}/fields/${fieldId}`, { value }),
    archive: () => as.post(`${at}/archive`, {})
  }
}

async function aBoard(user: TestUser, keyPrefix = 'FLD') {
  const board = (
    await api.as(user).post('/boards', { name: 'Fields', keyPrefix })
  ).json<{ id: string }>()
  return on(user, board.id)
}

const taskOn = async (board: ReturnType<typeof on>, taskId: string) =>
  (await board.load()).tasks.find(task => task.id === taskId)

describe('field settings', () => {
  it('shows the defaults on a board that never chose', async () => {
    const board = await aBoard(aUser())

    const loaded = await board.load()

    expect(loaded.fields).toEqual({
      assignees: 'card',
      labels: 'card',
      priority: 'card',
      dates: 'card',
      timeTracking: 'detail',
      dependencies: 'card',
      reminders: 'detail'
    })
    expect(loaded.columnAggregate).toBe('count')
    expect(loaded.customFields).toEqual([])
  })

  it('changes only the settings given, and bumps the board', async () => {
    const board = await aBoard(aUser())
    const before = await board.load()

    expect(
      (await board.settings({ fields: { priority: 'hidden' } })).statusCode
    ).toBe(204)
    expect(
      (
        await board.settings({
          fields: { timeTracking: 'card' },
          columnAggregate: 'estimate'
        })
      ).statusCode
    ).toBe(204)

    const changes = await board.changes(before.version)
    expect(changes.version).toBeGreaterThan(before.version)
    expect(changes.fields).toMatchObject({
      priority: 'hidden',
      timeTracking: 'card',
      labels: 'card'
    })
    expect(changes.columnAggregate).toBe('estimate')
  })

  it('refuses a card for reminders, and an empty change', async () => {
    const board = await aBoard(aUser())

    expect(
      (await board.settings({ fields: { reminders: 'card' } })).statusCode
    ).toBe(400)
    expect((await board.settings({})).statusCode).toBe(400)
  })

  it('is for admins only', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice)
    await joinBoard(db, alice, board.id, bob, 'editor')
    const asBob = on(bob, board.id)

    expect((await asBob.settings({ columnAggregate: 'none' })).statusCode).toBe(
      403
    )
    expect(
      (await asBob.addField({ name: 'Signed', type: 'checkbox' })).statusCode
    ).toBe(403)
  })

  it('is refused on an archived board', async () => {
    const board = await aBoard(aUser())
    await board.archive()

    expect((await board.settings({ columnAggregate: 'none' })).statusCode).toBe(
      409
    )
    expect(
      (await board.addField({ name: 'Signed', type: 'checkbox' })).statusCode
    ).toBe(409)
  })
})

describe('custom fields', () => {
  it('creates, edits and deletes a field, in creation order', async () => {
    const board = await aBoard(aUser())

    const created = await board.addField({ name: 'Signed', type: 'checkbox' })
    await board.addField({
      name: 'Stage',
      type: 'select',
      display: 'card',
      options: [{ name: 'Draft', color: '#336699' }, { name: 'Final' }]
    })

    expect(created.statusCode).toBe(201)
    const signed = created.json<Field>()
    expect(signed).toMatchObject({
      name: 'Signed',
      type: 'checkbox',
      display: 'detail',
      options: []
    })
    expect((await board.load()).customFields).toMatchObject([
      { name: 'Signed' },
      {
        name: 'Stage',
        display: 'card',
        options: [
          { name: 'Draft', color: '#336699' },
          { name: 'Final', color: null }
        ]
      }
    ])

    const edited = await board.editField(signed.id, {
      name: 'Approved',
      display: 'hidden'
    })
    expect(edited.statusCode).toBe(200)
    expect(edited.json()).toMatchObject({
      name: 'Approved',
      display: 'hidden'
    })

    expect((await board.deleteField(signed.id)).statusCode).toBe(204)
    expect((await board.load()).customFields.map(field => field.name)).toEqual([
      'Stage'
    ])
    expect((await board.deleteField(signed.id)).statusCode).toBe(404)
  })

  it('refuses a name the board has, in any case', async () => {
    const board = await aBoard(aUser())
    await board.addField({ name: 'Signed', type: 'checkbox' })
    const other = (
      await board.addField({ name: 'Due', type: 'date' })
    ).json<Field>()

    const taken = await board.addField({ name: 'SIGNED', type: 'date' })
    const renamed = await board.editField(other.id, { name: 'signed' })

    expect(taken.statusCode).toBe(409)
    expect(taken.json()).toMatchObject({ error: 'field_name_taken' })
    expect(renamed.statusCode).toBe(409)
  })

  it('takes the same name on another board', async () => {
    const alice = aUser()
    const first = await aBoard(alice, 'ONE')
    const second = await aBoard(alice, 'TWO')
    await first.addField({ name: 'Signed', type: 'checkbox' })

    expect(
      (await second.addField({ name: 'Signed', type: 'checkbox' })).statusCode
    ).toBe(201)
  })

  it('refuses a field past twenty', async () => {
    const board = await aBoard(aUser())
    for (let at = 0; at < 20; at++) {
      await board.addField({ name: `Field ${String(at)}`, type: 'checkbox' })
    }

    const refused = await board.addField({ name: 'One more', type: 'date' })

    expect(refused.statusCode).toBe(409)
    expect(refused.json()).toMatchObject({ error: 'too_many_fields' })
  })

  it('refuses options on a field that is not a select', async () => {
    const board = await aBoard(aUser())
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()

    expect(
      (
        await board.addField({
          name: 'Due',
          type: 'date',
          options: [{ name: 'Soon' }]
        })
      ).statusCode
    ).toBe(400)
    expect(
      (await board.editField(signed.id, { options: [{ name: 'Yes' }] }))
        .statusCode
    ).toBe(400)
  })

  it('keeps, renames, reorders, adds and deletes options', async () => {
    const board = await aBoard(aUser())
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }, { name: 'Review' }, { name: 'Final' }]
      })
    ).json<Field>()
    const [draft, review, final] = stage.options
    if (!draft || !review || !final) throw new Error('no options')
    const kept = await board.addTask('Kept')
    const cleared = await board.addTask('Cleared')
    await board.setValue(kept, stage.id, draft.id)
    await board.setValue(cleared, stage.id, review.id)

    // Two options swap their names, one goes, one comes.
    const edited = await board.editField(stage.id, {
      options: [
        { id: final.id, name: 'Draft' },
        { id: draft.id, name: 'Final', color: '#E0465C' },
        { name: 'Shipped' }
      ]
    })

    expect(edited.statusCode).toBe(200)
    expect(edited.json<Field>().options).toEqual([
      { id: final.id, name: 'Draft', color: null },
      { id: draft.id, name: 'Final', color: '#E0465C' },
      expect.objectContaining({ name: 'Shipped', color: null })
    ])
    expect((await taskOn(board, kept))?.fieldValues).toEqual({
      [stage.id]: draft.id
    })
    expect(await taskOn(board, cleared)).not.toHaveProperty('fieldValues')
    expect(await board.usage(stage.id)).toBe(1)
  })

  it('keeps an option named by its id in uppercase', async () => {
    const board = await aBoard(aUser())
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }]
      })
    ).json<Field>()
    const [draft] = stage.options
    if (!draft) throw new Error('no option')

    const edited = await board.editField(stage.id, {
      options: [{ id: draft.id.toUpperCase(), name: 'Sketch' }]
    })

    expect(edited.statusCode).toBe(200)
    expect(edited.json<Field>().options).toEqual([
      { id: draft.id, name: 'Sketch', color: null }
    ])
  })

  it('refuses an option id given twice, in any case', async () => {
    const board = await aBoard(aUser())
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }, { name: 'Review' }]
      })
    ).json<Field>()
    const [draft] = stage.options
    if (!draft) throw new Error('no option')

    for (const twice of [draft.id, draft.id.toUpperCase()]) {
      const refused = await board.editField(stage.id, {
        options: [
          { id: draft.id, name: 'Draft' },
          { id: twice, name: 'Again' }
        ]
      })
      expect(refused.statusCode).toBe(400)
      expect(refused.json()).toMatchObject({ error: 'invalid_field_value' })
    }
    expect((await board.load()).customFields[0]?.options).toEqual(stage.options)
  })

  it('refuses an option id of another field', async () => {
    const board = await aBoard(aUser())
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }]
      })
    ).json<Field>()
    const kind = (
      await board.addField({
        name: 'Kind',
        type: 'select',
        options: [{ name: 'Bug' }]
      })
    ).json<Field>()

    const refused = await board.editField(stage.id, {
      options: [{ id: kind.options[0]?.id, name: 'Bug' }]
    })

    expect(refused.statusCode).toBe(400)
  })

  it('deletes the values of a deleted field, after telling how many', async () => {
    const board = await aBoard(aUser())
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const taskId = await board.addTask()
    await board.setValue(taskId, signed.id, true)
    expect(await board.usage(signed.id)).toBe(1)
    const before = await board.load()

    await board.deleteField(signed.id)

    const changes = await board.changes(before.version)
    expect(changes.customFields).toEqual([])
    expect(changes.tasks).toMatchObject([{ id: taskId }])
    expect(changes.tasks[0]).not.toHaveProperty('fieldValues')
  })
})

describe('field values', () => {
  it('sets, replaces and clears a value of each type', async () => {
    const board = await aBoard(aUser())
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const due = (
      await board.addField({ name: 'Review on', type: 'date' })
    ).json<Field>()
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }, { name: 'Final' }]
      })
    ).json<Field>()
    const taskId = await board.addTask()

    for (const [field, value] of [
      [signed.id, true],
      [due.id, '2026-12-24'],
      [stage.id, stage.options[0]?.id],
      [stage.id, stage.options[1]?.id]
    ] as const) {
      expect((await board.setValue(taskId, field, value)).statusCode).toBe(204)
    }

    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [signed.id]: true,
      [due.id]: '2026-12-24',
      [stage.id]: stage.options[1]?.id
    })

    await board.setValue(taskId, due.id, null)
    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [signed.id]: true,
      [stage.id]: stage.options[1]?.id
    })
  })

  it('refuses a value of the wrong type or an option of another field', async () => {
    const board = await aBoard(aUser())
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const due = (
      await board.addField({ name: 'Review on', type: 'date' })
    ).json<Field>()
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }]
      })
    ).json<Field>()
    const kind = (
      await board.addField({
        name: 'Kind',
        type: 'select',
        options: [{ name: 'Bug' }]
      })
    ).json<Field>()
    const taskId = await board.addTask()

    for (const [field, value] of [
      [signed.id, '2026-12-24'],
      [due.id, true],
      [due.id, stage.options[0]?.id],
      [stage.id, '2026-12-24'],
      [stage.id, kind.options[0]?.id]
    ] as const) {
      const refused = await board.setValue(taskId, field, value)
      expect(refused.statusCode).toBe(400)
      expect(refused.json()).toMatchObject({ error: 'invalid_field_value' })
    }
    expect((await board.setValue(taskId, due.id, 'soon')).statusCode).toBe(400)
    expect(
      (await board.setValue(taskId, due.id, '2026-02-30')).statusCode
    ).toBe(400)
  })

  it('reaches a hidden task, and leaves the lists across boards and the export without them', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const shownId = await board.addTask('Kickoff')
    const hiddenId = await board.addTask('Kickoff archived')
    await board.setValue(shownId, signed.id, true)
    await board.setValue(hiddenId, signed.id, true)
    await api.as(alice).put(`/boards/${board.id}/tasks/${shownId}/assignees`, {
      userIds: [alice.userId]
    })
    await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${hiddenId}/archive`, {})
    const read = async (path: string) =>
      (await api.as(alice).get(path)).json<{ tasks: Task[] }>().tasks

    expect(await read(`/boards/${board.id}/archived`)).toMatchObject([
      { id: hiddenId, fieldValues: { [signed.id]: true } }
    ])
    for (const path of [
      '/my-tasks',
      '/search?q=kickoff',
      `/boards/${board.id}/export`
    ]) {
      const tasks = await read(path)
      expect(tasks.map(task => task.id)).toContain(shownId)
      for (const task of tasks) expect(task).not.toHaveProperty('fieldValues')
    }
  })

  it('refuses a field of another board', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'ONE')
    const other = await aBoard(alice, 'TWO')
    const signed = (
      await other.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect((await board.setValue(taskId, signed.id, true)).statusCode).toBe(404)
  })

  it('reaches the board changes of another reader', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice)
    await joinBoard(db, alice, board.id, bob, 'editor')
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const taskId = await board.addTask()
    const seen = await board.load()

    expect(
      (await on(bob, board.id).setValue(taskId, signed.id, false)).statusCode
    ).toBe(204)

    const changes = await board.changes(seen.version)
    expect(changes.tasks).toMatchObject([
      { id: taskId, fieldValues: { [signed.id]: false } }
    ])
  })

  it('is refused to a viewer', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice)
    await joinBoard(db, alice, board.id, bob, 'viewer')
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect(
      (await on(bob, board.id).setValue(taskId, signed.id, true)).statusCode
    ).toBe(403)
  })
})

describe('time tracking', () => {
  it('sets and clears the days spent and estimated, with history', async () => {
    const alice = aUser()
    const board = await aBoard(alice)
    const taskId = await board.addTask()

    expect(
      (await board.editTask(taskId, { spent: 1.25, estimate: 3 })).statusCode
    ).toBe(200)
    expect(await taskOn(board, taskId)).toMatchObject({
      spent: 1.25,
      estimate: 3
    })

    await board.editTask(taskId, { estimate: null })
    const task = await taskOn(board, taskId)
    expect(task).toMatchObject({ spent: 1.25 })
    expect(task).not.toHaveProperty('estimate')
    const history = (
      await api.as(alice).get(`/boards/${board.id}/tasks/${taskId}/history`)
    ).json<{ entries: { field: string; from: unknown; to: unknown }[] }>()
    expect(history.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'spent', from: null, to: 1.25 }),
        expect.objectContaining({ field: 'estimate', from: 3, to: null })
      ])
    )
  })

  it('refuses a negative amount or one with three decimals', async () => {
    const board = await aBoard(aUser())
    const taskId = await board.addTask()

    expect((await board.editTask(taskId, { spent: -1 })).statusCode).toBe(400)
    expect((await board.editTask(taskId, { estimate: 1.125 })).statusCode).toBe(
      400
    )
    const task = await taskOn(board, taskId)
    expect(task).not.toHaveProperty('spent')
    expect(task).not.toHaveProperty('estimate')
  })
})

describe('fields of copied and moved tasks', () => {
  async function aFieldedBoard(user: TestUser, keyPrefix: string) {
    const board = await aBoard(user, keyPrefix)
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        display: 'card',
        options: [{ name: 'Draft' }, { name: 'Final' }]
      })
    ).json<Field>()
    const taskId = await board.addTask('Brief')
    await board.editTask(taskId, { spent: 0.5, estimate: 2 })
    await board.setValue(taskId, signed.id, true)
    await board.setValue(taskId, stage.id, stage.options[1]?.id)
    return { board, signed, stage, taskId }
  }

  it('a duplicate keeps the estimate and the values, and starts with none spent', async () => {
    const alice = aUser()
    const { board, signed, stage, taskId } = await aFieldedBoard(alice, 'DUP')

    const copy = (
      await api
        .as(alice)
        .post(`/boards/${board.id}/tasks/${taskId}/duplicate`, {
          title: 'Brief again'
        })
    ).json<{ id: string }>()

    const task = await taskOn(board, copy.id)
    expect(task).not.toHaveProperty('spent')
    expect(task).toMatchObject({
      estimate: 2,
      fieldValues: { [signed.id]: true, [stage.id]: stage.options[1]?.id }
    })
  })

  it('a copied board takes the settings, the fields, the values and the estimates', async () => {
    const alice = aUser()
    const { board } = await aFieldedBoard(alice, 'SRC')
    await board.settings({
      fields: { labels: 'hidden' },
      columnAggregate: 'spent'
    })

    const copied = on(
      alice,
      (
        await api.as(alice).post('/boards', {
          name: 'Copy',
          keyPrefix: 'CPY',
          copyOf: {
            boardId: board.id,
            tasks: true,
            assignees: false,
            dueDates: false
          }
        })
      ).json<{ id: string }>().id
    )

    const loaded = await copied.load()
    expect(loaded.fields.labels).toBe('hidden')
    expect(loaded.columnAggregate).toBe('spent')
    const [signed, stage] = loaded.customFields
    if (!signed || !stage) throw new Error('fields not copied')
    expect(loaded.customFields).toMatchObject([
      { name: 'Signed', type: 'checkbox' },
      { name: 'Stage', display: 'card', options: [{ name: 'Draft' }, {}] }
    ])
    expect(signed.id).not.toBe((await board.load()).customFields[0]?.id)
    expect(loaded.tasks[0]).not.toHaveProperty('spent')
    expect(loaded.tasks).toMatchObject([
      {
        estimate: 2,
        fieldValues: {
          [signed.id]: true,
          [stage.id]: stage.options[1]?.id
        }
      }
    ])
  })

  it('a moved task keeps the values its new board has a field for', async () => {
    const alice = aUser()
    const { board, taskId } = await aFieldedBoard(alice, 'FROM')
    const target = await aBoard(alice, 'TO')
    await target.addField({ name: 'signed', type: 'date' })
    const stage = (
      await target.addField({
        name: 'STAGE',
        type: 'select',
        options: [{ name: 'final' }]
      })
    ).json<Field>()

    const moved = await api
      .as(alice)
      .post(`/boards/${board.id}/tasks/${taskId}/transfer`, {
        boardId: target.id,
        sectionId: null
      })

    expect(moved.statusCode).toBe(200)
    expect(await taskOn(target, taskId)).toMatchObject({
      spent: 0.5,
      estimate: 2,
      fieldValues: { [stage.id]: stage.options[0]?.id }
    })
    expect(
      Object.keys((await taskOn(target, taskId))?.fieldValues ?? {})
    ).toHaveLength(1)
  })
})

describe('multiselect fields', () => {
  async function aTags() {
    const board = await aBoard(aUser())
    const tags = (
      await board.addField({
        name: 'Tags',
        type: 'multiselect',
        options: [{ name: 'Red' }, { name: 'Green' }, { name: 'Blue' }]
      })
    ).json<Field>()
    const [red, green, blue] = tags.options.map(option => option.id)
    if (!red || !green || !blue) throw new Error('no options')
    return { board, tags, red, green, blue, taskId: await board.addTask() }
  }

  it('sets, replaces and clears options, in the options order, once each', async () => {
    const { board, tags, red, green, blue, taskId } = await aTags()
    const values = async () => (await taskOn(board, taskId))?.fieldValues

    expect(
      (await board.setValue(taskId, tags.id, [blue, red, blue])).statusCode
    ).toBe(204)
    expect(await values()).toEqual({ [tags.id]: [red, blue] })

    await board.setValue(taskId, tags.id, [green])
    expect(await values()).toEqual({ [tags.id]: [green] })
    expect(await board.usage(tags.id)).toBe(1)

    await board.setValue(taskId, tags.id, [])
    expect(await taskOn(board, taskId)).not.toHaveProperty('fieldValues')

    await board.setValue(taskId, tags.id, [red, green])
    await board.setValue(taskId, tags.id, null)
    expect(await taskOn(board, taskId)).not.toHaveProperty('fieldValues')
    expect(await board.usage(tags.id)).toBe(0)
  })

  it('follows the options when they are reordered or deleted', async () => {
    const { board, tags, red, green, blue, taskId } = await aTags()
    const other = await board.addTask('Other')
    await board.setValue(taskId, tags.id, [red, green, blue])
    await board.setValue(other, tags.id, [green])

    await board.editField(tags.id, {
      options: [
        { id: blue, name: 'Blue' },
        { id: red, name: 'Red' }
      ]
    })

    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [tags.id]: [blue, red]
    })
    expect(await taskOn(board, other)).not.toHaveProperty('fieldValues')
    expect(await board.usage(tags.id)).toBe(1)
  })

  it('refuses an option of another field, an unknown one, or a single id', async () => {
    const { board, tags, red, taskId } = await aTags()
    const stage = (
      await board.addField({
        name: 'Stage',
        type: 'select',
        options: [{ name: 'Draft' }]
      })
    ).json<Field>()
    const draft = stage.options[0]?.id

    for (const [field, value] of [
      [tags.id, [red, draft]],
      [tags.id, [crypto.randomUUID()]],
      [tags.id, red],
      [tags.id, true],
      [stage.id, [draft]]
    ] as const) {
      const refused = await board.setValue(taskId, field, value)
      expect(refused.statusCode).toBe(400)
      expect(refused.json()).toMatchObject({ error: 'invalid_field_value' })
    }
    expect(await taskOn(board, taskId)).not.toHaveProperty('fieldValues')
  })
})

describe('number fields', () => {
  it('sets, replaces and clears a number with two decimals at most', async () => {
    const board = await aBoard(aUser())
    const points = (
      await board.addField({ name: 'Points', type: 'number', unit: 'pts' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect((await board.setValue(taskId, points.id, 12.5)).statusCode).toBe(204)
    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [points.id]: 12.5
    })
    await board.setValue(taskId, points.id, -0.25)
    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [points.id]: -0.25
    })
    expect((await board.setValue(taskId, points.id, 1.125)).statusCode).toBe(
      400
    )
    await board.setValue(taskId, points.id, 0)
    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [points.id]: 0
    })

    await board.setValue(taskId, points.id, null)
    expect(await taskOn(board, taskId)).not.toHaveProperty('fieldValues')
  })

  it('refuses a number on another type, and another value on a number', async () => {
    const board = await aBoard(aUser())
    const points = (
      await board.addField({ name: 'Points', type: 'number' })
    ).json<Field>()
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const taskId = await board.addTask()

    for (const [field, value] of [
      [signed.id, 3],
      [points.id, true],
      [points.id, '2026-12-24'],
      [points.id, [crypto.randomUUID()]]
    ] as const) {
      const refused = await board.setValue(taskId, field, value)
      expect(refused.statusCode).toBe(400)
      expect(refused.json()).toMatchObject({ error: 'invalid_field_value' })
    }
  })

  it('takes a unit on a number field only', async () => {
    const board = await aBoard(aUser())
    const created = await board.addField({
      name: 'Budget',
      type: 'number',
      unit: '€'
    })
    const budget = created.json<Field>()
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()

    expect(created.statusCode).toBe(201)
    expect(budget.unit).toBe('€')
    expect(signed.unit).toBeNull()
    expect(
      (await board.addField({ name: 'Due', type: 'date', unit: 'd' }))
        .statusCode
    ).toBe(400)
    expect(
      (await board.editField(signed.id, { unit: 'pts' })).json()
    ).toMatchObject({ error: 'invalid_field_value' })
    expect(
      (await board.editField(budget.id, { unit: 'k€' })).json<Field>().unit
    ).toBe('k€')
    expect(
      (await board.editField(budget.id, { unit: null })).json<Field>().unit
    ).toBeNull()
    expect((await board.load()).customFields).toMatchObject([
      { name: 'Budget', unit: null },
      { name: 'Signed', unit: null }
    ])
  })
})

describe('a task without time or values', () => {
  it('leaves spent, estimate and field values out', async () => {
    const board = await aBoard(aUser())
    await board.addField({ name: 'Signed', type: 'checkbox' })
    const before = await board.load()
    const taskId = await board.addTask()

    const [loaded] = (await board.load()).tasks
    const [changed] = (await board.changes(before.version)).tasks

    for (const task of [loaded, changed]) {
      expect(task).toMatchObject({ id: taskId })
      expect(task).not.toHaveProperty('spent')
      expect(task).not.toHaveProperty('estimate')
      expect(task).not.toHaveProperty('fieldValues')
    }
  })
})

describe('column heads summing a number field', () => {
  async function aPointed() {
    const board = await aBoard(aUser())
    const points = (
      await board.addField({ name: 'Points', type: 'number' })
    ).json<Field>()
    return { board, points }
  }

  it('sums a number field of the board, until it is deleted', async () => {
    const { board, points } = await aPointed()

    expect(
      (
        await board.settings({
          columnAggregate: 'field',
          columnAggregateField: points.id
        })
      ).statusCode
    ).toBe(204)
    expect(await board.load()).toMatchObject({
      columnAggregate: 'field',
      columnAggregateField: points.id
    })

    await board.deleteField(points.id)
    expect(await board.load()).toMatchObject({
      columnAggregate: 'count',
      columnAggregateField: null
    })
  })

  it('forgets the field for another aggregate', async () => {
    const { board, points } = await aPointed()
    await board.settings({
      columnAggregate: 'field',
      columnAggregateField: points.id
    })

    await board.settings({ columnAggregate: 'spent' })

    expect(await board.load()).toMatchObject({
      columnAggregate: 'spent',
      columnAggregateField: null
    })
  })

  it('refuses a field that is not a number field of the board', async () => {
    const alice = aUser()
    const { board } = await aPointed()
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()
    const other = await aBoard(alice, 'OTH')
    const elsewhere = (
      await other.addField({ name: 'Points', type: 'number' })
    ).json<Field>()

    for (const field of [signed.id, elsewhere.id, crypto.randomUUID()]) {
      const refused = await board.settings({
        columnAggregate: 'field',
        columnAggregateField: field
      })
      expect(refused.statusCode).toBe(400)
      expect(refused.json()).toMatchObject({ error: 'invalid_field_value' })
    }
    expect(
      (await board.settings({ columnAggregate: 'field' })).statusCode
    ).toBe(400)
    expect((await board.load()).columnAggregate).toBe('count')
  })
})

describe('multiselect and number values of copied and moved tasks', () => {
  async function aBoardWithValues(user: TestUser, keyPrefix: string) {
    const board = await aBoard(user, keyPrefix)
    const tags = (
      await board.addField({
        name: 'Tags',
        type: 'multiselect',
        options: [{ name: 'Red' }, { name: 'Green' }, { name: 'Blue' }]
      })
    ).json<Field>()
    const points = (
      await board.addField({ name: 'Points', type: 'number', unit: 'pts' })
    ).json<Field>()
    const taskId = await board.addTask('Brief')
    await board.setValue(
      taskId,
      tags.id,
      tags.options.slice(1).map(option => option.id)
    )
    await board.setValue(taskId, points.id, 8)
    await board.settings({
      columnAggregate: 'field',
      columnAggregateField: points.id
    })
    return { board, tags, points, taskId }
  }

  it('a duplicate keeps them', async () => {
    const alice = aUser()
    const { board, tags, points, taskId } = await aBoardWithValues(alice, 'DUP')

    const copy = (
      await api
        .as(alice)
        .post(`/boards/${board.id}/tasks/${taskId}/duplicate`, {
          title: 'Brief again'
        })
    ).json<{ id: string }>()

    expect((await taskOn(board, copy.id))?.fieldValues).toEqual({
      [tags.id]: tags.options.slice(1).map(option => option.id),
      [points.id]: 8
    })
  })

  it('a copied board takes them, and sums its own copy of the field', async () => {
    const alice = aUser()
    const { board } = await aBoardWithValues(alice, 'SRC')

    const loaded = await on(
      alice,
      (
        await api.as(alice).post('/boards', {
          name: 'Copy',
          keyPrefix: 'CPY',
          copyOf: {
            boardId: board.id,
            tasks: true,
            assignees: false,
            dueDates: false
          }
        })
      ).json<{ id: string }>().id
    ).load()

    const [tags, points] = loaded.customFields
    if (!tags || !points) throw new Error('fields not copied')
    expect(points).toMatchObject({ type: 'number', unit: 'pts' })
    expect(loaded).toMatchObject({
      columnAggregate: 'field',
      columnAggregateField: points.id
    })
    expect(loaded.tasks[0]?.fieldValues).toEqual({
      [tags.id]: tags.options.slice(1).map(option => option.id),
      [points.id]: 8
    })
  })

  it('a moved task keeps the options of the same name and a number of the same field', async () => {
    const alice = aUser()
    const { board, taskId } = await aBoardWithValues(alice, 'FROM')
    const target = await aBoard(alice, 'TO')
    const tags = (
      await target.addField({
        name: 'tags',
        type: 'multiselect',
        options: [{ name: 'BLUE' }, { name: 'Yellow' }]
      })
    ).json<Field>()
    const points = (
      await target.addField({ name: 'Points', type: 'number' })
    ).json<Field>()

    await api.as(alice).post(`/boards/${board.id}/tasks/${taskId}/transfer`, {
      boardId: target.id,
      sectionId: null
    })

    expect((await taskOn(target, taskId))?.fieldValues).toEqual({
      [tags.id]: [tags.options[0]?.id],
      [points.id]: 8
    })
  })
})

describe('text, percent and link fields', () => {
  it('keeps a text trimmed, and refuses an empty, long or disguised one', async () => {
    const board = await aBoard(aUser())
    const note = (
      await board.addField({ name: 'Note', type: 'text' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect(
      (await board.setValue(taskId, note.id, '  Ready  ')).statusCode
    ).toBe(204)
    expect((await taskOn(board, taskId))?.fieldValues?.[note.id]).toBe('Ready')
    for (const refused of [
      '   ',
      'x'.repeat(201),
      'one\ntwo',
      'pay ‮gnp.exe',
      12,
      true
    ]) {
      expect((await board.setValue(taskId, note.id, refused)).statusCode).toBe(
        400
      )
    }
    expect((await taskOn(board, taskId))?.fieldValues?.[note.id]).toBe('Ready')
  })

  it('keeps a whole percent from 0 to 100', async () => {
    const board = await aBoard(aUser())
    const done = (
      await board.addField({ name: 'Done', type: 'percent', display: 'card' })
    ).json<Field>()
    const taskId = await board.addTask()

    for (const kept of [0, 100, 42]) {
      expect((await board.setValue(taskId, done.id, kept)).statusCode).toBe(204)
    }
    expect((await taskOn(board, taskId))?.fieldValues?.[done.id]).toBe(42)
    for (const refused of [101, -1, 2.5, '42']) {
      expect((await board.setValue(taskId, done.id, refused)).statusCode).toBe(
        400
      )
    }
  })

  it('keeps an https link, normalized, and refuses any other', async () => {
    const board = await aBoard(aUser())
    const spec = (
      await board.addField({ name: 'Spec', type: 'url', display: 'card' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect(
      (await board.setValue(taskId, spec.id, 'https://Exämple.COM/a b'))
        .statusCode
    ).toBe(400)
    expect(
      (
        await board.setValue(
          taskId,
          spec.id,
          ' https://Exämple.COM/docs?q=1#top '
        )
      ).statusCode
    ).toBe(204)
    expect((await taskOn(board, taskId))?.fieldValues?.[spec.id]).toBe(
      'https://xn--exmple-cua.com/docs?q=1#top'
    )
    for (const refused of [
      'http://example.com',
      'javascript:alert(1)',
      'data:text/html,<b>hi</b>',
      'https://user:secret@example.com',
      'https://example.com/‮fdp.exe',
      'https://example.com/\u0000',
      'example.com',
      `https://example.com/${'a'.repeat(2048)}`
    ]) {
      expect((await board.setValue(taskId, spec.id, refused)).statusCode).toBe(
        400
      )
    }
  })
})

describe('task fields', () => {
  interface Reference {
    taskId: string
    task: { key: string; title: string; boardId: string; done: boolean } | null
  }
  const referencesOf = async (
    user: TestUser,
    boardId: string,
    taskId: string
  ) =>
    (
      await api.as(user).get(`/boards/${boardId}/tasks/${taskId}/references`)
    ).json<{ references: Record<string, Reference> }>().references

  it('names a task of another board, which the board reads as its id alone', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'REF')
    const other = await aBoard(alice, 'OTH')
    const related = (
      await board.addField({ name: 'Related', type: 'task' })
    ).json<Field>()
    const taskId = await board.addTask('Brief')
    const otherId = await other.addTask('Spec')

    expect(
      (await board.setValue(taskId, related.id, otherId.toUpperCase()))
        .statusCode
    ).toBe(204)

    expect((await taskOn(board, taskId))?.fieldValues).toEqual({
      [related.id]: otherId
    })
    expect(await referencesOf(alice, board.id, taskId)).toMatchObject({
      [related.id]: {
        taskId: otherId,
        task: { key: 'OTH-1', title: 'Spec', boardId: other.id, done: false }
      }
    })
    const details = (
      await api.as(alice).get(`/boards/${board.id}/tasks/${taskId}/details`)
    ).json<{ references: Record<string, Reference> }>()
    expect(details.references[related.id]?.task?.key).toBe('OTH-1')
  })

  it('hides the task from a reader who cannot open its board, or once it is in the bin', async () => {
    const alice = aUser()
    const bob = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'SEE')
    const other = await aBoard(alice, 'HID')
    await joinBoard(db, alice, board.id, bob, 'viewer')
    const related = (
      await board.addField({ name: 'Related', type: 'task' })
    ).json<Field>()
    const taskId = await board.addTask()
    const otherId = await other.addTask('Secret')
    await board.setValue(taskId, related.id, otherId)

    expect(await referencesOf(bob, board.id, taskId)).toEqual({
      [related.id]: { taskId: otherId, task: null }
    })

    await api.as(alice).delete(`/boards/${other.id}/tasks/${otherId}`)
    expect(await referencesOf(alice, board.id, taskId)).toEqual({
      [related.id]: { taskId: otherId, task: null }
    })

    // Purged for good, the value goes. As for a blocker, the board of the
    // task that named it is not bumped: its readers see it on a whole read.
    await api.as(alice).delete(`/boards/${other.id}/trash/${otherId}`)
    expect(await referencesOf(alice, board.id, taskId)).toEqual({})
    expect((await taskOn(board, taskId))?.fieldValues).toBeUndefined()
  })

  it('refuses the task itself, one the writer cannot open, one in the bin, or no task', async () => {
    const alice = aUser()
    const carol = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'NOT')
    const related = (
      await board.addField({ name: 'Related', type: 'task' })
    ).json<Field>()
    const taskId = await board.addTask()
    const unseen = await (await aBoard(carol, 'CAR')).addTask()
    const binned = await board.addTask('Old')
    await api.as(alice).delete(`/boards/${board.id}/tasks/${binned}`)

    for (const refused of [
      taskId,
      unseen,
      binned,
      '00000000-0000-4000-8000-000000000000',
      'OTH-1'
    ]) {
      expect(
        (await board.setValue(taskId, related.id, refused)).statusCode
      ).toBe(400)
    }
  })

  it('stays in the project without an organization, as task links do', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const board = await aBoard(alice, 'BLK')
    const shared = await aBoard(bob, 'BBK')
    await joinBoard(db, bob, shared.id, alice, 'editor')
    const related = (
      await board.addField({ name: 'Related', type: 'task' })
    ).json<Field>()
    const taskId = await board.addTask()
    const sameProject = await board.addTask('Spec')

    expect(
      (await board.setValue(taskId, related.id, await shared.addTask()))
        .statusCode
    ).toBe(400)
    expect(
      (await board.setValue(taskId, related.id, sameProject)).statusCode
    ).toBe(204)
  })

  it('never shows on a card', async () => {
    const board = await aBoard(aUser())

    expect(
      (await board.addField({ name: 'Related', type: 'task', display: 'card' }))
        .statusCode
    ).toBe(400)
    const related = (
      await board.addField({ name: 'Related', type: 'task' })
    ).json<Field>()
    expect(
      (await board.editField(related.id, { display: 'card' })).statusCode
    ).toBe(400)
  })
})

describe('people fields', () => {
  interface Person {
    userId: string
    email: string
    name: string | null
  }
  const candidates = async (
    user: TestUser,
    boardId: string,
    fieldId: string,
    q?: string
  ) =>
    (
      await api
        .as(user)
        .get(
          `/boards/${boardId}/custom-fields/${fieldId}/people${q === undefined ? '' : `?q=${encodeURIComponent(q)}`}`
        )
    ).json<{ people: Person[] }>().people

  it('holds people of the organization who are not on the board, in their order', async () => {
    const alice = aUser()
    const dana = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'PPL')
    // Dana is on another project of the organization only.
    await (await aBoard(dana, 'DAN')).load()
    const reviewers = (
      await board.addField({ name: 'Reviewers', type: 'users' })
    ).json<Field>()
    const taskId = await board.addTask()

    expect(
      (
        await board.setValue(taskId, reviewers.id, [
          dana.userId,
          alice.userId.toUpperCase(),
          dana.userId
        ])
      ).statusCode
    ).toBe(204)

    expect((await taskOn(board, taskId))?.fieldValues?.[reviewers.id]).toEqual([
      { userId: dana.userId, email: dana.email, name: null },
      { userId: alice.userId, email: alice.email, name: null }
    ])
    expect(await board.usage(reviewers.id)).toBe(1)

    await board.setValue(taskId, reviewers.id, [alice.userId])
    expect((await taskOn(board, taskId))?.fieldValues?.[reviewers.id]).toEqual([
      { userId: alice.userId, email: alice.email, name: null }
    ])
    await board.setValue(taskId, reviewers.id, [])
    expect((await taskOn(board, taskId))?.fieldValues).toBeUndefined()
  })

  it('refuses someone of another organization, an unknown id, or too many', async () => {
    const alice = aUser()
    const board = await aBoard(alice, 'OUT')
    const stranger = aUser()
    await (await aBoard(stranger, 'STR')).load()
    const reviewers = (
      await board.addField({ name: 'Reviewers', type: 'users' })
    ).json<Field>()
    const taskId = await board.addTask()

    for (const refused of [
      [stranger.userId],
      ['00000000-0000-4000-8000-000000000000'],
      alice.userId,
      Array.from({ length: 21 }, () => crypto.randomUUID())
    ]) {
      expect(
        (await board.setValue(taskId, reviewers.id, refused)).statusCode
      ).toBe(400)
    }
  })

  it('searches the people it can hold by name or email', async () => {
    const alice = aUser()
    const dana = aUser({ organizationId: alice.organizationId })
    const board = await aBoard(alice, 'SRC')
    await (await aBoard(dana, 'DNA')).load()
    const reviewers = (
      await board.addField({ name: 'Reviewers', type: 'users' })
    ).json<Field>()
    const signed = (
      await board.addField({ name: 'Signed', type: 'checkbox' })
    ).json<Field>()

    expect(
      (await candidates(alice, board.id, reviewers.id)).map(
        person => person.userId
      )
    ).toEqual(expect.arrayContaining([alice.userId, dana.userId]))
    expect(
      await candidates(alice, board.id, reviewers.id, dana.email.slice(0, 20))
    ).toEqual([{ userId: dana.userId, email: dana.email, name: null }])
    expect(await candidates(alice, board.id, reviewers.id, '%')).toEqual([])
    expect(
      (
        await api
          .as(alice)
          .get(`/boards/${board.id}/custom-fields/${signed.id}/people`)
      ).statusCode
    ).toBe(400)
  })

  it('offers a B2C person only the people of the projects they see', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const stranger = aB2cUser()
    const board = await aBoard(alice, 'BTC')
    const shared = await aBoard(bob, 'BOB')
    await joinBoard(db, bob, shared.id, alice, 'editor')
    await (await aBoard(stranger, 'STG')).load()
    const reviewers = (
      await board.addField({ name: 'Reviewers', type: 'users' })
    ).json<Field>()
    const taskId = await board.addTask()

    const offered = (await candidates(alice, board.id, reviewers.id)).map(
      person => person.userId
    )
    expect(offered).toEqual(expect.arrayContaining([alice.userId, bob.userId]))
    expect(offered).not.toContain(stranger.userId)
    expect(
      (await board.setValue(taskId, reviewers.id, [bob.userId])).statusCode
    ).toBe(204)
    expect(
      (await board.setValue(taskId, reviewers.id, [stranger.userId])).statusCode
    ).toBe(400)
  })

  it('keeps the people already in it, as they were chosen, for a writer who cannot pick them', async () => {
    const alice = aB2cUser()
    const bob = aB2cUser()
    const carol = aB2cUser()
    const board = await aBoard(alice, 'KPT')
    const shared = await aBoard(bob, 'KPB')
    await joinBoard(db, bob, shared.id, alice, 'editor')
    await joinBoard(db, alice, board.id, carol, 'editor')
    const reviewers = (
      await board.addField({ name: 'Reviewers', type: 'users' })
    ).json<Field>()
    const taskId = await board.addTask()
    await board.setValue(taskId, reviewers.id, [bob.userId, alice.userId])
    const asCarol = on(carol, board.id)

    // Bob shares no project with Carol: she may keep him, not add him again.
    expect(
      (await asCarol.setValue(taskId, reviewers.id, [bob.userId])).statusCode
    ).toBe(204)
    expect((await taskOn(board, taskId))?.fieldValues?.[reviewers.id]).toEqual([
      { userId: bob.userId, email: bob.email, name: null }
    ])
    await asCarol.setValue(taskId, reviewers.id, [])
    expect(
      (await asCarol.setValue(taskId, reviewers.id, [bob.userId])).statusCode
    ).toBe(400)
  })
})

describe('new kinds of values of copied and moved tasks', () => {
  async function aKindsBoard(user: TestUser, keyPrefix: string) {
    const board = await aBoard(user, keyPrefix)
    const add = async (name: string, type: string) =>
      (await board.addField({ name, type })).json<Field>()
    const fields = {
      note: await add('Note', 'text'),
      done: await add('Done', 'percent'),
      spec: await add('Spec', 'url'),
      reviewers: await add('Reviewers', 'users'),
      related: await add('Related', 'task')
    }
    const relatedId = await board.addTask('Spec')
    const taskId = await board.addTask('Brief')
    await board.setValue(taskId, fields.note.id, 'Ready')
    await board.setValue(taskId, fields.done.id, 40)
    await board.setValue(taskId, fields.spec.id, 'https://example.com/')
    await board.setValue(taskId, fields.reviewers.id, [user.userId])
    await board.setValue(taskId, fields.related.id, relatedId)
    const values = (copy: Record<string, Field>) => ({
      [copy.note?.id ?? '']: 'Ready',
      [copy.done?.id ?? '']: 40,
      [copy.spec?.id ?? '']: 'https://example.com/',
      [copy.reviewers?.id ?? '']: [
        { userId: user.userId, email: user.email, name: null }
      ],
      [copy.related?.id ?? '']: relatedId
    })
    return { board, fields, taskId, values }
  }

  it('a duplicate keeps them', async () => {
    const alice = aUser()
    const { board, fields, taskId, values } = await aKindsBoard(alice, 'KDP')

    const copy = (
      await api
        .as(alice)
        .post(`/boards/${board.id}/tasks/${taskId}/duplicate`, {
          title: 'Brief again'
        })
    ).json<{ id: string }>()

    expect((await taskOn(board, copy.id))?.fieldValues).toEqual(values(fields))
  })

  it('a copied board takes them on its own fields', async () => {
    const alice = aUser()
    const { board, values } = await aKindsBoard(alice, 'KSR')

    const copied = on(
      alice,
      (
        await api.as(alice).post('/boards', {
          name: 'Copy',
          keyPrefix: 'KCP',
          copyOf: {
            boardId: board.id,
            tasks: true,
            assignees: false,
            dueDates: false
          }
        })
      ).json<{ id: string }>().id
    )

    const loaded = await copied.load()
    const [note, done, spec, reviewers, related] = loaded.customFields
    if (!note || !done || !spec || !reviewers || !related) {
      throw new Error('fields not copied')
    }
    const brief = loaded.tasks.find(task => task.fieldValues?.[note.id])
    const specCopy = loaded.tasks.find(task => task.title === 'Spec')
    expect(brief?.fieldValues).toEqual({
      ...values({ note, done, spec, reviewers, related }),
      [related.id]: specCopy?.id
    })
  })

  it('a moved task keeps them on the fields of the same name and type', async () => {
    const alice = aUser()
    const { board, taskId, values } = await aKindsBoard(alice, 'KFR')
    const target = await aBoard(alice, 'KTO')
    const add = async (name: string, type: string) =>
      (await target.addField({ name, type })).json<Field>()
    const fields = {
      note: await add('note', 'text'),
      done: await add('DONE', 'percent'),
      spec: await add('Spec', 'url'),
      reviewers: await add('Reviewers', 'users'),
      related: await add('Related', 'task')
    }

    await api.as(alice).post(`/boards/${board.id}/tasks/${taskId}/transfer`, {
      boardId: target.id,
      sectionId: null
    })

    expect((await taskOn(target, taskId))?.fieldValues).toEqual(values(fields))
  })
})
