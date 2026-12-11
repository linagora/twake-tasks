import { asc, eq, inArray, sql } from 'drizzle-orm'
import type { Tx } from '../../infra/db.ts'
import {
  boards,
  customFieldOptions,
  customFields,
  taskFieldOptions,
  taskFieldPeople,
  taskFieldValues
} from './schema.ts'

const VALUE = {
  taskId: taskFieldValues.taskId,
  fieldId: taskFieldValues.fieldId,
  checked: taskFieldValues.checked,
  day: taskFieldValues.day,
  optionId: taskFieldValues.optionId,
  number: taskFieldValues.number,
  text: taskFieldValues.text,
  linkedTaskId: taskFieldValues.linkedTaskId
}

const PERSON = {
  taskId: taskFieldPeople.taskId,
  fieldId: taskFieldPeople.fieldId,
  userId: taskFieldPeople.userId,
  email: taskFieldPeople.email,
  name: taskFieldPeople.name,
  position: taskFieldPeople.position
}

const PICKED = {
  taskId: taskFieldOptions.taskId,
  fieldId: taskFieldOptions.fieldId,
  optionId: taskFieldOptions.optionId
}

type Board = { id: string; organizationId: string | null }

/**
 * Gives `target` the field settings and custom fields of `source`, and
 * returns the field and option each of the source's stands for.
 */
export async function copyFields(tx: Tx, source: Board, target: Board) {
  const [settings] = await tx
    .select({
      fieldDisplays: boards.fieldDisplays,
      columnAggregate: boards.columnAggregate,
      columnAggregateField: boards.columnAggregateField
    })
    .from(boards)
    .where(eq(boards.id, source.id))
  if (settings) {
    // The summed field is the copy's, once the fields are copied.
    await tx
      .update(boards)
      .set({
        fieldDisplays: settings.fieldDisplays,
        columnAggregate:
          settings.columnAggregate === 'field'
            ? 'count'
            : settings.columnAggregate
      })
      .where(eq(boards.id, target.id))
  }
  const ids = new Map<string, string>()
  const fields = await tx
    .select()
    .from(customFields)
    .where(eq(customFields.boardId, source.id))
    .orderBy(asc(customFields.position))
  if (fields.length === 0) return ids
  const copied = await tx
    .insert(customFields)
    .values(
      fields.map(({ name, type, display, unit, position }) => ({
        boardId: target.id,
        organizationId: target.organizationId,
        name,
        type,
        display,
        unit,
        position
      }))
    )
    .returning({ id: customFields.id, position: customFields.position })
  const byPosition = new Map(copied.map(row => [row.position, row.id]))
  for (const field of fields) {
    const id = byPosition.get(field.position)
    if (id) ids.set(field.id, id)
  }
  const summed =
    settings?.columnAggregateField && ids.get(settings.columnAggregateField)
  if (settings?.columnAggregate === 'field' && summed) {
    await tx
      .update(boards)
      .set({ columnAggregate: 'field', columnAggregateField: summed })
      .where(eq(boards.id, target.id))
  }
  const options = await tx
    .select()
    .from(customFieldOptions)
    .where(
      inArray(
        customFieldOptions.fieldId,
        fields.map(field => field.id)
      )
    )
  const placed = options.flatMap(option => {
    const fieldId = ids.get(option.fieldId)
    return fieldId ? [{ option, fieldId }] : []
  })
  if (placed.length === 0) return ids
  const copiedOptions = await tx
    .insert(customFieldOptions)
    .values(
      placed.map(({ option, fieldId }) => ({
        fieldId,
        organizationId: target.organizationId,
        name: option.name,
        color: option.color,
        position: option.position
      }))
    )
    .returning({
      id: customFieldOptions.id,
      fieldId: customFieldOptions.fieldId,
      position: customFieldOptions.position
    })
  const optionAt = new Map(
    copiedOptions.map(row => [`${row.fieldId} ${row.position}`, row.id])
  )
  for (const { option, fieldId } of placed) {
    const id = optionAt.get(`${fieldId} ${option.position}`)
    if (id) ids.set(option.id, id)
  }
  return ids
}

const readValues = (tx: Tx, taskIds: string[]) =>
  tx
    .select(VALUE)
    .from(taskFieldValues)
    .where(inArray(taskFieldValues.taskId, taskIds))

const readPicked = (tx: Tx, taskIds: string[]) =>
  tx
    .select(PICKED)
    .from(taskFieldOptions)
    .where(inArray(taskFieldOptions.taskId, taskIds))

const readPeople = (tx: Tx, taskIds: string[]) =>
  tx
    .select(PERSON)
    .from(taskFieldPeople)
    .where(inArray(taskFieldPeople.taskId, taskIds))

// In chunks, as copy.ts does, to stay under the bind parameter limit.
async function inChunksOf<T>(
  ids: string[],
  work: (chunk: string[]) => Promise<T[]>
) {
  const all: T[] = []
  for (let at = 0; at < ids.length; at += 1000) {
    all.push(...(await work(ids.slice(at, at + 1000))))
  }
  return all
}

async function insertChunked<T>(rows: T[], insert: (chunk: T[]) => unknown) {
  for (let at = 0; at < rows.length; at += 1000) {
    await insert(rows.slice(at, at + 1000))
  }
}

/** The values of `taskIds`, on the copies `newIds` names, through `ids`. */
export async function copyFieldValues(
  tx: Tx,
  taskIds: string[],
  newIds: Map<string, string>,
  ids: Map<string, string>,
  organizationId: string | null
) {
  if (ids.size === 0 || taskIds.length === 0) return
  const values = await inChunksOf(taskIds, chunk => readValues(tx, chunk))
  const copies = values.flatMap(value => {
    const taskId = newIds.get(value.taskId)
    const fieldId = ids.get(value.fieldId)
    const optionId = value.optionId && ids.get(value.optionId)
    if (!taskId || !fieldId || optionId === undefined) return []
    // A named task copied along is named by its copy.
    const linkedTaskId =
      value.linkedTaskId &&
      (newIds.get(value.linkedTaskId) ?? value.linkedTaskId)
    return [
      { ...value, taskId, fieldId, optionId, linkedTaskId, organizationId }
    ]
  })
  await insertChunked(copies, chunk => tx.insert(taskFieldValues).values(chunk))
  const picked = await inChunksOf(taskIds, chunk => readPicked(tx, chunk))
  const pickedCopies = picked.flatMap(pick => {
    const taskId = newIds.get(pick.taskId)
    const fieldId = ids.get(pick.fieldId)
    const optionId = ids.get(pick.optionId)
    if (!taskId || !fieldId || !optionId) return []
    return [{ taskId, fieldId, optionId, organizationId }]
  })
  await insertChunked(pickedCopies, chunk =>
    tx.insert(taskFieldOptions).values(chunk)
  )
  const people = await inChunksOf(taskIds, chunk => readPeople(tx, chunk))
  const peopleCopies = people.flatMap(person => {
    const taskId = newIds.get(person.taskId)
    const fieldId = ids.get(person.fieldId)
    if (!taskId || !fieldId) return []
    return [{ ...person, taskId, fieldId, organizationId }]
  })
  await insertChunked(peopleCopies, chunk =>
    tx.insert(taskFieldPeople).values(chunk)
  )
}

const folded = (column: typeof customFields.name) =>
  sql<string>`lower(${column})`

/**
 * Moves the values of `taskIds` to the fields of `boardId` of the same name
 * and type, a select's or multiselect's options to the options of the same
 * name, and deletes the values that find none. A people field keeps its
 * people and a task field its task, whoever can open the new board.
 */
export async function followFieldValues(
  tx: Tx,
  taskIds: string[],
  boardId: string
) {
  if (taskIds.length === 0) return
  const fieldKey = {
    key: folded(customFields.name),
    type: customFields.type,
    option: sql<string | null>`lower(${customFieldOptions.name})`
  }
  const values = await tx
    .select({
      ...VALUE,
      organizationId: taskFieldValues.organizationId,
      ...fieldKey
    })
    .from(taskFieldValues)
    .innerJoin(customFields, eq(customFields.id, taskFieldValues.fieldId))
    .leftJoin(
      customFieldOptions,
      eq(customFieldOptions.id, taskFieldValues.optionId)
    )
    .where(inArray(taskFieldValues.taskId, taskIds))
  const picked = await tx
    .select({
      ...PICKED,
      organizationId: taskFieldOptions.organizationId,
      ...fieldKey
    })
    .from(taskFieldOptions)
    .innerJoin(customFields, eq(customFields.id, taskFieldOptions.fieldId))
    .innerJoin(
      customFieldOptions,
      eq(customFieldOptions.id, taskFieldOptions.optionId)
    )
    .where(inArray(taskFieldOptions.taskId, taskIds))
  const people = await tx
    .select({
      ...PERSON,
      organizationId: taskFieldPeople.organizationId,
      key: folded(customFields.name),
      type: customFields.type
    })
    .from(taskFieldPeople)
    .innerJoin(customFields, eq(customFields.id, taskFieldPeople.fieldId))
    .where(inArray(taskFieldPeople.taskId, taskIds))
  if (values.length === 0 && picked.length === 0 && people.length === 0) return
  if (values.length > 0) {
    await tx
      .delete(taskFieldValues)
      .where(inArray(taskFieldValues.taskId, taskIds))
  }
  if (picked.length > 0) {
    await tx
      .delete(taskFieldOptions)
      .where(inArray(taskFieldOptions.taskId, taskIds))
  }
  if (people.length > 0) {
    await tx
      .delete(taskFieldPeople)
      .where(inArray(taskFieldPeople.taskId, taskIds))
  }
  const fields = await tx
    .select({
      id: customFields.id,
      key: folded(customFields.name),
      type: customFields.type
    })
    .from(customFields)
    .where(eq(customFields.boardId, boardId))
  const fieldFor = new Map(
    fields.map(field => [`${field.type} ${field.key}`, field.id])
  )
  const options = await tx
    .select({
      id: customFieldOptions.id,
      fieldId: customFieldOptions.fieldId,
      key: sql<string>`lower(${customFieldOptions.name})`
    })
    .from(customFieldOptions)
    .innerJoin(customFields, eq(customFields.id, customFieldOptions.fieldId))
    .where(eq(customFields.boardId, boardId))
  const optionFor = new Map(
    options.map(option => [`${option.fieldId} ${option.key}`, option.id])
  )
  const kept = values.flatMap(value => {
    const fieldId = fieldFor.get(`${value.type} ${value.key}`)
    if (!fieldId) return []
    const optionId =
      value.optionId === null
        ? null
        : optionFor.get(`${fieldId} ${value.option ?? ''}`)
    if (optionId === undefined) return []
    return [
      {
        taskId: value.taskId,
        fieldId,
        organizationId: value.organizationId,
        checked: value.checked,
        day: value.day,
        number: value.number,
        text: value.text,
        linkedTaskId: value.linkedTaskId,
        optionId
      }
    ]
  })
  if (kept.length > 0) await tx.insert(taskFieldValues).values(kept)
  const keptPicks = picked.flatMap(pick => {
    const fieldId = fieldFor.get(`${pick.type} ${pick.key}`)
    const optionId = fieldId && optionFor.get(`${fieldId} ${pick.option ?? ''}`)
    if (!fieldId || !optionId) return []
    return [
      {
        taskId: pick.taskId,
        fieldId,
        optionId,
        organizationId: pick.organizationId
      }
    ]
  })
  if (keptPicks.length > 0) {
    await tx.insert(taskFieldOptions).values(keptPicks).onConflictDoNothing()
  }
  const keptPeople = people.flatMap(
    ({ key, type, organizationId, ...person }) => {
      const fieldId = fieldFor.get(`${type} ${key}`)
      return fieldId ? [{ ...person, fieldId, organizationId }] : []
    }
  )
  if (keptPeople.length > 0) {
    await tx.insert(taskFieldPeople).values(keptPeople).onConflictDoNothing()
  }
}
