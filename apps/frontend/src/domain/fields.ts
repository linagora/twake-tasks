/**
 * Where a field of the tasks of a board shows: nowhere, in the task panel, or
 * in the task panel and on the task's card.
 */
export const FIELD_DISPLAYS = ['hidden', 'detail', 'card'] as const

export type FieldDisplay = (typeof FIELD_DISPLAYS)[number]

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

export type FieldDisplays = Record<BuiltInField, FieldDisplay>

/** Reminders are the reader's own: they never show on a card. */
export const CARDLESS_FIELDS: readonly BuiltInField[] = ['reminders']

/** How a board shows its fields when it never chose. */
export const DEFAULT_FIELD_DISPLAYS: FieldDisplays = {
  assignees: 'card',
  labels: 'card',
  priority: 'card',
  dates: 'card',
  timeTracking: 'detail',
  dependencies: 'card',
  reminders: 'detail'
}

/** The displays a field offers: no card for a cardless one. */
export const displaysOf = (field: BuiltInField): readonly FieldDisplay[] =>
  CARDLESS_FIELDS.includes(field)
    ? FIELD_DISPLAYS.filter(display => display !== 'card')
    : FIELD_DISPLAYS

/** Whether a field shows in the task panel, or on the card with `card`. */
export const shows = (display: FieldDisplay, where: 'detail' | 'card') =>
  where === 'card' ? display === 'card' : display !== 'hidden'

/**
 * What the header of a column of the Kanban layout counts: `field` sums the
 * number field the board names.
 */
export const COLUMN_AGGREGATES = [
  'count',
  'estimate',
  'spent',
  'field',
  'none'
] as const

export type ColumnAggregate = (typeof COLUMN_AGGREGATES)[number]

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

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]

/**
 * The types that never show on a card: a task field names a task its reader
 * may not open, which the panel resolves when it opens.
 */
export const CARDLESS_FIELD_TYPES: readonly CustomFieldType[] = ['task']

/** The displays a custom field offers: no card for a cardless type. */
export const customDisplaysOf = (
  type: CustomFieldType
): readonly FieldDisplay[] =>
  CARDLESS_FIELD_TYPES.includes(type)
    ? FIELD_DISPLAYS.filter(display => display !== 'card')
    : FIELD_DISPLAYS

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

/** A text field's value as the server keeps it, or null when refused. */
export function fieldText(text: string): string | null {
  const trimmed = text.trim()
  return trimmed.length > 0 &&
    trimmed.length <= MAX_FIELD_TEXT &&
    !UNSAFE_TEXT.test(trimmed)
    ? trimmed
    : null
}

/**
 * A link field's value as the server keeps it, or null when refused: an
 * https address with a host, without credentials, whitespace or control
 * characters, its host in punycode. Checked again before it becomes a link.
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

/** A percent typed: null for none, or refused unless whole and 0 to 100. */
export function parsePercent(
  text: string
): { value: number | null } | { refused: 'invalid' } {
  const typed = text.trim().replace(/\s*%$/, '')
  if (typed === '') return { value: null }
  if (!/^\d{1,3}$/.test(typed) || Number(typed) > 100) {
    return { refused: 'invalid' }
  }
  return { value: Number(typed) }
}

/** The types whose values are picked among options. */
export const OPTION_FIELD_TYPES: readonly CustomFieldType[] = [
  'select',
  'multiselect'
]

export const hasOptions = (type: CustomFieldType): boolean =>
  OPTION_FIELD_TYPES.includes(type)

/** The longest unit a number field takes, as "pts". */
export const MAX_FIELD_UNIT = 10

export const MAX_CUSTOM_FIELDS = 20

export const MAX_FIELD_OPTIONS = 50

export interface FieldOption {
  id: string
  name: string
  /** `#RRGGBB`, or null for the colour computed from the name */
  color: string | null
}

export interface CustomField {
  id: string
  name: string
  type: CustomFieldType
  display: FieldDisplay
  options: FieldOption[]
  /** What a number field counts, as "pts"; null otherwise. */
  unit: string | null
}

/**
 * A person of a people field, as they were when chosen: they need not be a
 * member of the board.
 */
export interface FieldPerson {
  userId: string
  email: string
  name: string | null
}

/**
 * The value of a custom field on a task: a boolean for a checkbox, a
 * YYYY-MM-DD day for a date, the id of an option for a select, the ids of its
 * options for a multiselect, in the options' order, a number for a number or
 * a percent, a text for a text or a link, the people of a people field, the
 * id of the task a task field names.
 */
export type FieldValue = boolean | number | string | string[] | FieldPerson[]

/** The people of a people field a task has, in their order. */
export const fieldPeople = (value: FieldValue | undefined): FieldPerson[] =>
  Array.isArray(value)
    ? value.filter((each): each is FieldPerson => typeof each === 'object')
    : []

/** The options of a select or multiselect a task has, in their order. */
export const pickedOptions = (
  field: CustomField,
  value: FieldValue | undefined
): FieldOption[] => {
  const ids =
    typeof value === 'string'
      ? [value]
      : Array.isArray(value)
        ? value.filter(each => typeof each === 'string')
        : []
  return hasOptions(field.type)
    ? field.options.filter(option => ids.includes(option.id))
    : []
}

/** The largest number a number field holds, either way. */
const MAX_FIELD_NUMBER = 999_999_999.99

/** Days spent or estimated, at most two decimals. */
export const MAX_DAYS = 99_999.99

/**
 * A number as typed in `lang`, with a plain decimal point: its spaces go, and
 * a mark the language groups thousands with goes when the number is written
 * in groups of three ("1,500" in English, "1.500,5" in German). Otherwise a
 * comma stands for the decimal point, as several languages write it.
 */
export function typedNumber(text: string, lang = 'en'): string {
  const compact = text.trim().replace(/[\s\u00a0\u202f]/g, '')
  const parts = new Intl.NumberFormat(lang).formatToParts(1234567.5)
  const decimal = parts.find(part => part.type === 'decimal')?.value ?? '.'
  // French and Russian group with a space: there a point is a decimal point.
  const group = parts.find(part => part.type === 'group')?.value
  const grouped =
    (group === '.' || group === ',') &&
    new RegExp(`^-?\\d{1,3}(\\${group}\\d{3})+(\\${decimal}\\d+)?$`).test(
      compact
    )
  const ungrouped = grouped ? compact.split(group).join('') : compact
  return ungrouped.replace(',', '.')
}

/** Days typed in a field, in `lang`: null for none, or why they are refused. */
export function parseDays(
  text: string,
  lang?: string
):
  | { days: number | null }
  | { refused: 'invalid' | 'negative' | 'decimals' | 'tooLarge' } {
  const typed = typedNumber(text, lang)
  if (typed === '') return { days: null }
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(typed)) return { refused: 'invalid' }
  const days = Number(typed)
  if (days < 0) return { refused: 'negative' }
  if (/\.\d{3,}$/.test(typed) && Number(days.toFixed(2)) !== days) {
    return { refused: 'decimals' }
  }
  if (days > MAX_DAYS) return { refused: 'tooLarge' }
  return { days: Number(days.toFixed(2)) }
}

/**
 * A number typed in a number field, in `lang`: null for none, or why it is
 * refused. Negatives are taken.
 */
export function parseFieldNumber(
  text: string,
  lang?: string
): { value: number | null } | { refused: 'invalid' | 'decimals' | 'tooLarge' } {
  const typed = typedNumber(text, lang)
  if (typed === '') return { value: null }
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(typed)) return { refused: 'invalid' }
  const value = Number(typed)
  if (/\.\d{3,}$/.test(typed) && Number(value.toFixed(2)) !== value) {
    return { refused: 'decimals' }
  }
  if (Math.abs(value) > MAX_FIELD_NUMBER) return { refused: 'tooLarge' }
  // "-0" is no other number than 0.
  return { value: Number(value.toFixed(2)) || 0 }
}

/** The sum of the days of the tasks, rounded to two decimals. */
export const totalDays = (
  tasks: readonly { spent: number | null; estimate: number | null }[],
  of: 'spent' | 'estimate'
): number =>
  Math.round(tasks.reduce((sum, task) => sum + (task[of] ?? 0), 0) * 100) / 100

/**
 * A number as an input shows it for editing in `lang`: its decimal mark, no
 * grouping, a plain minus, so that parsing it back gives the same number.
 */
export function editableNumber(value: number, lang: string): string {
  return new Intl.NumberFormat(lang, {
    useGrouping: false,
    maximumFractionDigits: 2
  })
    .format(value)
    .replace('−', '-')
}
