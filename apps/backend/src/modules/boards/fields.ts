import {
  CARDLESS_FIELD_TYPES,
  DEFAULT_FIELD_DISPLAYS,
  fieldText,
  MAX_CUSTOM_FIELDS,
  MAX_FIELD_USERS,
  OPTION_FIELD_TYPES,
  safeLink,
  type BuiltInField,
  type ColumnAggregate,
  type CustomFieldType,
  type FieldDisplay
} from '@twake-tasks/api-contract'
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  ne,
  notInArray,
  sql
} from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { generateNKeysBetween } from 'fractional-indexing'
import type { Db, Tx } from '../../infra/db.ts'
import type { Identity } from '../auth/index.ts'
import { Refused, writeOrRefuse } from '../kernel/index.ts'
import { checkRole, roleOn } from './access.ts'
import {
  boards,
  customFieldOptions,
  customFields,
  projectMembers,
  taskFieldOptions,
  taskFieldPeople,
  taskFieldValues,
  tasks
} from './schema.ts'
import { shownTaskOf } from './taskRows.ts'
import { bumpBoard } from './versions.ts'

export interface FieldOption {
  id: string
  name: string
  color: string | null
}

export interface CustomField {
  id: string
  name: string
  type: CustomFieldType
  display: FieldDisplay
  options: FieldOption[]
  unit: string | null
}

interface OptionInput {
  id?: string | undefined
  name: string
  color?: string | null | undefined
}

/** The custom fields of the board `boardId` names, in their order, as JSON. */
export const customFieldsOf = (boardId: AnyPgColumn | string) =>
  sql<CustomField[]>`coalesce((select json_agg(json_build_object(
      'id', f.id, 'name', f.name, 'type', f.type, 'display', f.display,
      'unit', f.unit, 'options', coalesce((select json_agg(json_build_object(
          'id', o.id, 'name', o.name, 'color', o.color
        ) order by o.position) from custom_field_options o
        where o.field_id = f.id), '[]')
    ) order by f.position) from custom_fields f
    where f.board_id = ${boardId}), '[]')`

/** The display of every built-in field, those never chosen at their default. */
export function displaysOf(
  chosen: Partial<Record<string, FieldDisplay>>
): Record<BuiltInField, FieldDisplay> {
  const displays = { ...DEFAULT_FIELD_DISPLAYS }
  for (const field of Object.keys(displays) as BuiltInField[]) {
    const display = chosen[field]
    if (display) displays[field] = display
  }
  return displays
}

async function fieldOn(tx: Tx, boardId: string, fieldId: string) {
  const [field] = await tx
    .select()
    .from(customFields)
    .where(and(eq(customFields.id, fieldId), eq(customFields.boardId, boardId)))
  if (!field) throw new Refused('not_found')
  return field
}

// Names fold in the database, as the unique index does. The board's bump
// serializes the writes, so the check holds until commit.
async function refuseTakenName(
  tx: Tx,
  boardId: string,
  name: string,
  except?: string
) {
  const [taken] = await tx
    .select({ id: customFields.id })
    .from(customFields)
    .where(
      and(
        eq(customFields.boardId, boardId),
        sql`lower(${customFields.name}) = lower(${name})`,
        except ? ne(customFields.id, except) : undefined
      )
    )
  if (taken) throw new Refused('field_name_taken')
}

async function describeField(tx: Tx, fieldId: string): Promise<CustomField> {
  const [field] = await tx
    .select({
      id: customFields.id,
      name: customFields.name,
      type: customFields.type,
      display: customFields.display,
      unit: customFields.unit
    })
    .from(customFields)
    .where(eq(customFields.id, fieldId))
  if (!field) throw new Error('custom field vanished')
  const options = await tx
    .select({
      id: customFieldOptions.id,
      name: customFieldOptions.name,
      color: customFieldOptions.color
    })
    .from(customFieldOptions)
    .where(eq(customFieldOptions.fieldId, fieldId))
    .orderBy(asc(customFieldOptions.position))
  return { ...field, options }
}

// The options become `wanted`, in its order. An option left out is deleted,
// and its values with it. Kept options first step aside to names and
// positions no option has, so two of them can swap theirs.
async function replaceOptions(
  tx: Tx,
  field: { id: string; organizationId: string | null },
  received: OptionInput[]
) {
  // Postgres writes uuids in lowercase: compare them so.
  const wanted = received.map(option =>
    option.id ? { ...option, id: option.id.toLowerCase() } : option
  )
  const keptIds = wanted.flatMap(option => (option.id ? [option.id] : []))
  if (new Set(keptIds).size < keptIds.length) {
    throw new Refused('invalid_field_value')
  }
  const existing = await tx
    .select({ id: customFieldOptions.id })
    .from(customFieldOptions)
    .where(eq(customFieldOptions.fieldId, field.id))
  const known = new Set(existing.map(option => option.id))
  if (!keptIds.every(id => known.has(id))) {
    throw new Refused('invalid_field_value')
  }
  await tx
    .delete(customFieldOptions)
    .where(
      and(
        eq(customFieldOptions.fieldId, field.id),
        keptIds.length > 0
          ? notInArray(customFieldOptions.id, keptIds)
          : undefined
      )
    )
  const positions = generateNKeysBetween(null, null, wanted.length)
  if (keptIds.length > 0) {
    await tx
      .update(customFieldOptions)
      .set({
        name: sql`${customFieldOptions.id}::text`,
        position: sql`'~' || ${customFieldOptions.id}::text`
      })
      .where(inArray(customFieldOptions.id, keptIds))
  }
  const fresh = []
  for (const [index, option] of wanted.entries()) {
    const position = positions[index] ?? ''
    const color = option.color ?? null
    if (option.id) {
      await tx
        .update(customFieldOptions)
        .set({ name: option.name, color, position })
        .where(eq(customFieldOptions.id, option.id))
    } else {
      fresh.push({
        fieldId: field.id,
        organizationId: field.organizationId,
        name: option.name,
        color,
        position
      })
    }
  }
  if (fresh.length > 0) await tx.insert(customFieldOptions).values(fresh)
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// A day of the calendar: 2026-02-30 has the shape but is none.
const isDay = (value: string) =>
  ISO_DAY.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

type FieldValue = boolean | number | string | string[]

// The value in the column of the field's type, or refused when it is not one
// of that type. A multiselect's options and a people field's people are not a
// column: see `pickOptions` and `pickPeople`.
async function columnsFor(
  tx: Tx,
  identity: Identity,
  task: { id: string },
  field: { id: string; type: CustomFieldType },
  value: FieldValue
) {
  const none = {
    checked: null,
    day: null,
    optionId: null,
    number: null,
    text: null,
    linkedTaskId: null
  }
  if (field.type === 'checkbox' && typeof value === 'boolean') {
    return { ...none, checked: value }
  }
  if (field.type === 'number' && typeof value === 'number') {
    return { ...none, number: value }
  }
  if (
    field.type === 'percent' &&
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 100
  ) {
    return { ...none, number: value }
  }
  if (typeof value !== 'string') throw new Refused('invalid_field_value')
  if (field.type === 'date' && isDay(value)) {
    return { ...none, day: value }
  }
  if (field.type === 'text') {
    const text = fieldText(value)
    if (text === null) throw new Refused('invalid_field_value')
    return { ...none, text }
  }
  if (field.type === 'url') {
    const link = safeLink(value)
    if (link === null) throw new Refused('invalid_field_value')
    return { ...none, text: link }
  }
  if (field.type === 'task' && UUID.test(value)) {
    await refuseUnseenTask(tx, identity, task.id, value)
    return { ...none, linkedTaskId: value.toLowerCase() }
  }
  if (field.type !== 'select' || !UUID.test(value)) {
    throw new Refused('invalid_field_value')
  }
  await refuseUnknownOptions(tx, field.id, [value])
  return { ...none, optionId: value }
}

// A task field names a task its writer can open, shown on its board, and not
// the task itself. It may be in another project of the organization: it
// names no more than the task, and each reader sees it only on a board they
// can open. Without an organization it stays in the project, as task links
// do: the people of one project cannot see the others.
async function refuseUnseenTask(
  tx: Tx,
  identity: Identity,
  taskId: string,
  otherId: string
) {
  const projectOf = (id: string) =>
    tx
      .select({
        boardId: tasks.boardId,
        projectId: boards.projectId,
        archivedAt: tasks.archivedAt,
        deletedAt: tasks.deletedAt
      })
      .from(tasks)
      .innerJoin(boards, eq(boards.id, tasks.boardId))
      .where(eq(tasks.id, id))
  const [other] = await projectOf(otherId)
  if (
    !other ||
    otherId.toLowerCase() === taskId ||
    other.archivedAt ||
    other.deletedAt ||
    !(await roleOn(tx, identity.userId, other.boardId))
  ) {
    throw new Refused('invalid_field_value')
  }
  const [holder] = await projectOf(taskId)
  if (
    identity.organizationId === null &&
    holder?.projectId !== other.projectId
  ) {
    throw new Refused('invalid_field_value')
  }
}

// The people the person can choose for a people field: anyone who is a
// member of a project they can see, whose membership row level security lets
// through. In an organization, that is every member of one of its projects.
function knownPeople(tx: Tx, where?: SQL) {
  return tx
    .selectDistinctOn([projectMembers.userId], {
      userId: projectMembers.userId,
      email: projectMembers.email,
      name: projectMembers.name
    })
    .from(projectMembers)
    .where(where)
    .orderBy(projectMembers.userId, desc(projectMembers.joinedAt))
}

// The people of a people field on a task become `ids`, in their order. Those
// already in it keep the email and name they had when chosen, and need not be
// known to the writer any more; those added must be, and take the email and
// name they have now.
async function pickPeople(
  tx: Tx,
  task: { id: string; organizationId: string | null },
  fieldId: string,
  ids: string[]
) {
  const picked = [...new Set(ids.map(id => id.toLowerCase()))]
  if (picked.length > MAX_FIELD_USERS) throw new Refused('invalid_field_value')
  const kept = await tx
    .select({
      userId: taskFieldPeople.userId,
      email: taskFieldPeople.email,
      name: taskFieldPeople.name
    })
    .from(taskFieldPeople)
    .where(
      and(
        eq(taskFieldPeople.taskId, task.id),
        eq(taskFieldPeople.fieldId, fieldId)
      )
    )
  const added = picked.filter(id => !kept.some(each => each.userId === id))
  const people =
    added.length > 0
      ? await knownPeople(tx, inArray(projectMembers.userId, added))
      : []
  if (people.length !== added.length) throw new Refused('invalid_field_value')
  await tx
    .delete(taskFieldPeople)
    .where(
      and(
        eq(taskFieldPeople.taskId, task.id),
        eq(taskFieldPeople.fieldId, fieldId)
      )
    )
  if (picked.length === 0) return
  const byId = new Map<string, { email: string; name: string | null }>([
    ...kept.map(person => [person.userId, person] as const),
    ...people.map(person => [person.userId, person] as const)
  ])
  await tx.insert(taskFieldPeople).values(
    picked.flatMap((userId, position) => {
      const person = byId.get(userId)
      return person
        ? [
            {
              taskId: task.id,
              fieldId,
              userId,
              email: person.email,
              name: person.name,
              position,
              organizationId: task.organizationId
            }
          ]
        : []
    })
  )
}

const likePattern = (text: string) => text.replace(/[\\%_]/g, '\\$&')

async function refuseUnknownOptions(tx: Tx, fieldId: string, ids: string[]) {
  const [found] = await tx
    .select({ options: count() })
    .from(customFieldOptions)
    .where(
      and(
        eq(customFieldOptions.fieldId, fieldId),
        inArray(customFieldOptions.id, ids)
      )
    )
  if ((found?.options ?? 0) !== ids.length) {
    throw new Refused('invalid_field_value')
  }
}

// The options of a multiselect on a task become `ids`: those left out are
// taken off, the others added, so the options kept change nothing.
async function pickOptions(
  tx: Tx,
  task: { id: string; organizationId: string | null },
  fieldId: string,
  ids: string[]
) {
  const picked = [...new Set(ids.map(id => id.toLowerCase()))]
  if (picked.length > 0) await refuseUnknownOptions(tx, fieldId, picked)
  await tx
    .delete(taskFieldOptions)
    .where(
      and(
        eq(taskFieldOptions.taskId, task.id),
        eq(taskFieldOptions.fieldId, fieldId),
        picked.length > 0
          ? notInArray(taskFieldOptions.optionId, picked)
          : undefined
      )
    )
  if (picked.length === 0) return
  await tx
    .insert(taskFieldOptions)
    .values(
      picked.map(optionId => ({
        taskId: task.id,
        fieldId,
        optionId,
        organizationId: task.organizationId
      }))
    )
    .onConflictDoNothing()
}

export function createFieldStore(db: Db) {
  // Each write is the admin's, bumps the board, so its readers get the new
  // fields with their next changes, and is refused on an archived board.
  const asAdmin = <T>(
    identity: Identity,
    boardId: string,
    work: (tx: Tx, board: { organizationId: string | null }) => Promise<T>
  ) =>
    writeOrRefuse(db, identity, async tx => {
      await checkRole(tx, identity, boardId, 'admin')
      const board = await bumpBoard(tx, boardId)
      return work(tx, board)
    })

  return {
    // `field` sums a number field of the board: another aggregate forgets
    // it, and `field` without one counts again.
    setFieldSettings(
      identity: Identity,
      boardId: string,
      changes: {
        fields?:
          { [field in BuiltInField]?: FieldDisplay | undefined } | undefined
        columnAggregate?: ColumnAggregate | undefined
        columnAggregateField?: string | null | undefined
      }
    ) {
      return asAdmin(identity, boardId, async tx => {
        const wanted = changes.columnAggregateField
        if (wanted) {
          const field = await fieldOn(tx, boardId, wanted).catch(
            (error: unknown) => {
              if (error instanceof Refused) {
                throw new Refused('invalid_field_value')
              }
              throw error
            }
          )
          if (field.type !== 'number') throw new Refused('invalid_field_value')
        }
        const [current] = await tx
          .select({
            columnAggregate: boards.columnAggregate,
            columnAggregateField: boards.columnAggregateField
          })
          .from(boards)
          .where(eq(boards.id, boardId))
        let aggregate = changes.columnAggregate ?? current?.columnAggregate
        let summed =
          wanted === undefined
            ? (current?.columnAggregateField ?? null)
            : wanted
        if (aggregate !== 'field') summed = null
        else if (!summed) aggregate = 'count'
        await tx
          .update(boards)
          .set({
            ...(changes.fields && {
              fieldDisplays: sql`${boards.fieldDisplays} || ${JSON.stringify(changes.fields)}::jsonb`
            }),
            ...(aggregate && { columnAggregate: aggregate }),
            columnAggregateField: summed
          })
          .where(eq(boards.id, boardId))
        return null
      })
    },

    createField(
      identity: Identity,
      boardId: string,
      input: {
        name: string
        type: CustomFieldType
        display?: FieldDisplay | undefined
        options?: OptionInput[] | undefined
        unit?: string | null | undefined
      }
    ) {
      return asAdmin(identity, boardId, async (tx, board) => {
        const [existing] = await tx
          .select({ fields: count() })
          .from(customFields)
          .where(eq(customFields.boardId, boardId))
        if ((existing?.fields ?? 0) >= MAX_CUSTOM_FIELDS) {
          throw new Refused('too_many_fields')
        }
        await refuseTakenName(tx, boardId, input.name)
        const [last] = await tx
          .select({ position: customFields.position })
          .from(customFields)
          .where(eq(customFields.boardId, boardId))
          .orderBy(desc(customFields.position))
          .limit(1)
        const [position = ''] = generateNKeysBetween(
          last?.position ?? null,
          null,
          1
        )
        const [field] = await tx
          .insert(customFields)
          .values({
            boardId,
            organizationId: board.organizationId,
            name: input.name,
            type: input.type,
            display: input.display ?? 'detail',
            unit: (input.type === 'number' && input.unit) || null,
            position
          })
          .returning({
            id: customFields.id,
            organizationId: customFields.organizationId
          })
        if (!field) throw new Error('custom field insert returned nothing')
        if (OPTION_FIELD_TYPES.includes(input.type) && input.options?.length) {
          // A new field has no option to keep.
          await replaceOptions(
            tx,
            field,
            input.options.map(({ name, color }) => ({ name, color }))
          )
        }
        return describeField(tx, field.id)
      })
    },

    editField(
      identity: Identity,
      boardId: string,
      fieldId: string,
      changes: {
        name?: string | undefined
        display?: FieldDisplay | undefined
        options?: OptionInput[] | undefined
        unit?: string | null | undefined
      }
    ) {
      return asAdmin(identity, boardId, async tx => {
        const field = await fieldOn(tx, boardId, fieldId)
        if (
          (changes.options && !OPTION_FIELD_TYPES.includes(field.type)) ||
          (changes.unit && field.type !== 'number') ||
          (changes.display === 'card' &&
            CARDLESS_FIELD_TYPES.includes(field.type))
        ) {
          throw new Refused('invalid_field_value')
        }
        if (changes.name !== undefined) {
          await refuseTakenName(tx, boardId, changes.name, fieldId)
        }
        if (
          changes.name !== undefined ||
          changes.display !== undefined ||
          changes.unit !== undefined
        ) {
          await tx
            .update(customFields)
            .set({
              ...(changes.name !== undefined && { name: changes.name }),
              ...(changes.display !== undefined && {
                display: changes.display
              }),
              ...(changes.unit !== undefined && { unit: changes.unit || null })
            })
            .where(eq(customFields.id, fieldId))
        }
        if (changes.options) await replaceOptions(tx, field, changes.options)
        return describeField(tx, fieldId)
      })
    },

    // Its values go with it, and each task that had one changes on the board.
    // A board whose column heads summed it counts its tasks again.
    deleteField(identity: Identity, boardId: string, fieldId: string) {
      return asAdmin(identity, boardId, async tx => {
        await fieldOn(tx, boardId, fieldId)
        await tx
          .update(boards)
          .set({ columnAggregate: 'count', columnAggregateField: null })
          .where(
            and(
              eq(boards.id, boardId),
              eq(boards.columnAggregateField, fieldId)
            )
          )
        await tx.delete(customFields).where(eq(customFields.id, fieldId))
        return null
      })
    },

    /** How many tasks, shown or not, hold a value of the field. */
    fieldUsage(identity: Identity, boardId: string, fieldId: string) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'admin')
        const field = await fieldOn(tx, boardId, fieldId)
        const [used] =
          field.type === 'multiselect'
            ? await tx
                .select({
                  tasks: sql<number>`count(distinct ${taskFieldOptions.taskId})::int`
                })
                .from(taskFieldOptions)
                .where(eq(taskFieldOptions.fieldId, fieldId))
            : field.type === 'users'
              ? await tx
                  .select({
                    tasks: sql<number>`count(distinct ${taskFieldPeople.taskId})::int`
                  })
                  .from(taskFieldPeople)
                  .where(eq(taskFieldPeople.fieldId, fieldId))
              : await tx
                  .select({ tasks: count() })
                  .from(taskFieldValues)
                  .where(eq(taskFieldValues.fieldId, fieldId))
        return { tasks: used?.tasks ?? 0 }
      })
    },

    /**
     * The people a people field of the board can hold whose name or email
     * holds `text`, at most 20, by name.
     */
    fieldPeople(
      identity: Identity,
      boardId: string,
      fieldId: string,
      text: string | undefined
    ) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        const field = await fieldOn(tx, boardId, fieldId)
        if (field.type !== 'users') throw new Refused('invalid_field_value')
        const pattern = `%${likePattern(text ?? '')}%`
        const found = knownPeople(
          tx,
          text
            ? sql`(unaccent(coalesce(${projectMembers.name}, '')) ilike unaccent(${pattern}) or ${projectMembers.email} ilike ${pattern})`
            : undefined
        ).as('found')
        const people = await tx
          .select()
          .from(found)
          .orderBy(sql`lower(coalesce(${found.name}, ${found.email}))`)
          .limit(20)
        return { people }
      })
    },

    setFieldValue(
      identity: Identity,
      boardId: string,
      taskId: string,
      fieldId: string,
      value: FieldValue | null
    ) {
      return writeOrRefuse(db, identity, async tx => {
        await checkRole(tx, identity, boardId, 'editor')
        await bumpBoard(tx, boardId)
        const task = await shownTaskOf(tx, boardId, taskId)
        const field = await fieldOn(tx, boardId, fieldId)
        if (field.type === 'multiselect') {
          if (value !== null && !Array.isArray(value)) {
            throw new Refused('invalid_field_value')
          }
          await pickOptions(tx, task, fieldId, value ?? [])
          return null
        }
        if (field.type === 'users') {
          if (value !== null && !Array.isArray(value)) {
            throw new Refused('invalid_field_value')
          }
          await pickPeople(tx, task, fieldId, value ?? [])
          return null
        }
        if (value === null) {
          await tx
            .delete(taskFieldValues)
            .where(
              and(
                eq(taskFieldValues.taskId, taskId),
                eq(taskFieldValues.fieldId, fieldId)
              )
            )
          return null
        }
        const columns = await columnsFor(tx, identity, task, field, value)
        await tx
          .insert(taskFieldValues)
          .values({
            taskId,
            fieldId,
            organizationId: task.organizationId,
            ...columns
          })
          .onConflictDoUpdate({
            target: [taskFieldValues.taskId, taskFieldValues.fieldId],
            set: columns
          })
        return null
      })
    }
  }
}
