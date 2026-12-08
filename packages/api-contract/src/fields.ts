import { z } from 'zod'
import { uniqueName } from './common.ts'
import { labelColor } from './labels.ts'

/**
 * Where a field of the tasks of a board shows: nowhere, in the task panel, or
 * in the task panel and on the task's card.
 */
export const FIELD_DISPLAYS = ['hidden', 'detail', 'card'] as const

export const fieldDisplay = z.enum(FIELD_DISPLAYS)

export type FieldDisplay = z.infer<typeof fieldDisplay>

/** The fields every task has, whose display each board chooses. */
export const BUILT_IN_FIELDS = [
  'assignees',
  'labels',
  'priority',
  'dates',
  'timeTracking',
  'dependencies',
  'reminders'
] as const

export type BuiltInField = (typeof BUILT_IN_FIELDS)[number]

/** Reminders are the reader's own: they never show on a card. */
export const CARDLESS_FIELDS: readonly BuiltInField[] = ['reminders']

/** How a board shows its fields when it never chose: as before fields could be chosen. */
export const DEFAULT_FIELD_DISPLAYS: Record<BuiltInField, FieldDisplay> = {
  assignees: 'card',
  labels: 'card',
  priority: 'card',
  dates: 'card',
  timeTracking: 'detail',
  dependencies: 'card',
  reminders: 'detail'
}

const displays = z.object(
  Object.fromEntries(BUILT_IN_FIELDS.map(field => [field, fieldDisplay])) as {
    [field in BuiltInField]: typeof fieldDisplay
  }
)

/** What the header of a column of the Kanban layout counts. */
/**
 * `field` sums the number custom field `columnAggregateField` names; a board
 * whose field is deleted counts its tasks again.
 */
export const COLUMN_AGGREGATES = [
  'count',
  'estimate',
  'spent',
  'field',
  'none'
] as const

export const columnAggregate = z.enum(COLUMN_AGGREGATES)

export type ColumnAggregate = z.infer<typeof columnAggregate>

/** A change to how a board shows its fields, by its admins. */
export const boardFieldSettings = z
  .object({
    fields: displays
      .partial()
      .refine(
        fields => CARDLESS_FIELDS.every(field => fields[field] !== 'card'),
        { message: 'card_not_offered' }
      ),
    columnAggregate,
    /** The number field `field` sums; refused when not a number field. */
    columnAggregateField: z.uuid().nullable()
  })
  .partial()
  .refine(changes => Object.keys(changes).length > 0)
  .refine(
    changes =>
      changes.columnAggregate !== 'field' ||
      Boolean(changes.columnAggregateField),
    { message: 'field_aggregate_needs_a_field' }
  )

/** The display of every built-in field, the defaults filled in. */
export const fieldDisplays = displays

export const CUSTOM_FIELD_TYPES = [
  'checkbox',
  'date',
  'select',
  'multiselect',
  'number'
] as const

/** The types whose values are picked among options. */
export const OPTION_FIELD_TYPES: readonly CustomFieldType[] = [
  'select',
  'multiselect'
]

export const customFieldType = z.enum(CUSTOM_FIELD_TYPES)

export type CustomFieldType = z.infer<typeof customFieldType>

export const MAX_CUSTOM_FIELDS = 20

export const MAX_FIELD_OPTIONS = 50

export const customFieldName = uniqueName(50)

/** An option of a select field; an existing one keeps its id, a new one has none. */
const optionInput = z.object({
  id: z.uuid().optional(),
  name: uniqueName(50),
  color: labelColor.optional()
})

const uniqueOptionNames = (options: { name: string }[]) =>
  new Set(options.map(option => option.name.toLowerCase())).size ===
  options.length

const optionsInput = z
  .array(optionInput)
  .max(MAX_FIELD_OPTIONS)
  .refine(uniqueOptionNames, { message: 'duplicate_option' })

/** What a number field's values count, shown after them: "pts", "€", "h". */
export const fieldUnit = z
  .string()
  .trim()
  .max(10)
  .refine(unit => !/[\p{Cc}\p{Cf}]/u.test(unit))
  .nullable()

export const newCustomField = z
  .object({
    name: customFieldName,
    type: customFieldType,
    display: fieldDisplay.optional(),
    options: optionsInput.optional(),
    unit: fieldUnit.optional()
  })
  .refine(
    field =>
      OPTION_FIELD_TYPES.includes(field.type) ||
      (field.options ?? []).length === 0,
    { message: 'options_on_select_only' }
  )
  .refine(field => field.type === 'number' || !field.unit, {
    message: 'unit_on_number_only'
  })

/**
 * A change to a custom field. `options`, on a select or multiselect field, is
 * the whole new list in its order: an option left out is deleted, and taken
 * off the tasks that have it. `unit` is for a number field only.
 */
export const customFieldChanges = z
  .object({
    name: customFieldName,
    display: fieldDisplay,
    options: optionsInput,
    unit: fieldUnit
  })
  .partial()
  .refine(changes => Object.keys(changes).length > 0)

export const customFieldParams = z.object({
  boardId: z.uuid(),
  fieldId: z.uuid()
})

export const taskFieldParams = z.object({
  boardId: z.uuid(),
  taskId: z.uuid(),
  fieldId: z.uuid()
})

/** A number field's value: finite, at most two decimals. */
export const fieldNumber = z
  .number()
  .min(-999_999_999.99)
  .max(999_999_999.99)
  .refine(amount => Number(amount.toFixed(2)) === amount, {
    message: 'two_decimals'
  })

/**
 * The value of a custom field on a task: a boolean for a checkbox, a date for
 * a date, the id of an option for a select, the ids of one or more options for
 * a multiselect (in any order, stored in the options' order), a number for a
 * number; null, or an empty list, clears it.
 */
export const fieldValue = z.union([
  z.boolean(),
  fieldNumber,
  z.iso.date(),
  z.uuid(),
  z.array(z.uuid()).max(MAX_FIELD_OPTIONS)
])

export const fieldValueChange = z.object({ value: fieldValue.nullable() })

export const fieldOption = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable()
})

export const customField = z.object({
  id: z.string(),
  name: z.string(),
  type: customFieldType,
  display: fieldDisplay,
  options: z.array(fieldOption),
  /** Null but on a number field that has one. */
  unit: z.string().nullable()
})

/**
 * The custom fields a task has a value for, by field id: a boolean, a number,
 * a date or an option id, or the option ids of a multiselect in the options'
 * order.
 */
export const fieldValues = z.record(
  z.string(),
  z.union([z.boolean(), z.number(), z.string(), z.array(z.string())])
)

/** Days, at most two decimals, as Spent and Estimate take them. */
export const dayAmount = z
  .number()
  .min(0)
  .max(99_999.99)
  .refine(amount => Number(amount.toFixed(2)) === amount, {
    message: 'two_decimals'
  })

/** How many tasks hold a value of a custom field, told before deleting it. */
export const fieldUsageResponse = z.object({ tasks: z.number() })
