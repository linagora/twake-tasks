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
  'number',
  'text',
  'percent',
  'url',
  'users',
  'task'
] as const

/** The types whose values are picked among options. */
export const OPTION_FIELD_TYPES: readonly CustomFieldType[] = [
  'select',
  'multiselect'
]

export const customFieldType = z.enum(CUSTOM_FIELD_TYPES)

export type CustomFieldType = z.infer<typeof customFieldType>

/**
 * The types that never show on a card: a task reference is resolved for its
 * reader when the task panel opens, not with the board.
 */
export const CARDLESS_FIELD_TYPES: readonly CustomFieldType[] = ['task']

/** The longest text a text field holds. */
export const MAX_FIELD_TEXT = 200

/** The longest link a link field holds. */
export const MAX_FIELD_URL = 2048

/** The most people a people field holds. */
export const MAX_FIELD_USERS = 20

// Control characters, line breaks, and the marks that turn the direction of
// text around, with which a text could show other than it reads.
const UNSAFE_TEXT =
  /[\p{Cc}\u{61c}\u{200e}\u{200f}\u{2028}-\u{202e}\u{2066}-\u{2069}]/u

/** A text field's value as kept, trimmed, or null when it is refused. */
export function fieldText(text: string): string | null {
  const trimmed = text.trim()
  return trimmed.length > 0 &&
    trimmed.length <= MAX_FIELD_TEXT &&
    !UNSAFE_TEXT.test(trimmed)
    ? trimmed
    : null
}

// The WHATWG URL of Node and the browsers, which this package's library leaves
// out: only what `safeLink` reads of it.
declare const URL: {
  new (text: string): {
    href: string
    protocol: string
    username: string
    password: string
    hostname: string
  }
}

/**
 * A link field's value as kept, or null when it is refused: an https address
 * with a host, without credentials, whitespace or control characters, at
 * most `MAX_FIELD_URL` long once normalized (its host in punycode).
 */
export function safeLink(text: string): string | null {
  const trimmed = text.trim()
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_FIELD_URL ||
    /[\s\p{Cc}\p{Cf}]/u.test(trimmed)
  ) {
    return null
  }
  // Not `URL.canParse`, which older Safari lacks.
  let url: InstanceType<typeof URL>
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.hostname === '' ||
    url.href.length > MAX_FIELD_URL
  ) {
    return null
  }
  return url.href
}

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
  .refine(
    field =>
      !CARDLESS_FIELD_TYPES.includes(field.type) || field.display !== 'card',
    { message: 'card_not_offered' }
  )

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
 * number, a whole number from 0 to 100 for a percent, a text for a text, an
 * https address for a link, the user ids of the people of a people field in
 * their order, the id of a task for a task; null, or an empty list, clears it.
 * The server checks the value against the field's type.
 */
export const fieldValue = z.union([
  z.boolean(),
  fieldNumber,
  z.string().max(MAX_FIELD_URL),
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
 * A person of a people field, as they were when they were chosen: they need
 * not be a member of the board.
 */
export const fieldPerson = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable()
})

/**
 * The custom fields a task has a value for, by field id: a boolean, a number,
 * a date, an option id, a text, a link or a task id, the option ids of a
 * multiselect in the options' order, or the people of a people field.
 */
export const fieldValues = z.record(
  z.string(),
  z.union([
    z.boolean(),
    z.number(),
    z.string(),
    z.array(z.string()),
    z.array(fieldPerson)
  ])
)

/** Who a people field can hold, for a search: at most 20. */
export const fieldPeopleQuery = z.object({
  q: z.string().trim().max(100).optional()
})

export const fieldPeopleResponse = z.object({ people: z.array(fieldPerson) })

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
