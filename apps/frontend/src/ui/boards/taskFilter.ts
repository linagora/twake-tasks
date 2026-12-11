import type { FilterCriteria } from '@/application/boards'
import { addDays } from '@/application/reschedule'
import { fold } from '@/ds/Highlight'
import { isDone, type Board, type Section, type Task } from '@/domain/board'
import { hasOptions, type CustomField } from '@/domain/fields'

export const PRIORITIES = [1, 2, 3, 4] as const
export const DUES = ['overdue', 'today', 'week', 'none'] as const
export type Due = (typeof DUES)[number]

/**
 * What narrows the board on screen, with the meaning of a saved filter: each
 * criterion matches any of its values, a task must match every criterion.
 */
export interface BoardFilter {
  text: string
  /** `me`, `nobody`, or a user id. */
  assignee: string[]
  /** Label names, matched in any case. */
  label: string[]
  priority: number[]
  due: Due[]
  /**
   * By custom field id, the values a task may have: `checked` or `unchecked`
   * for a checkbox, option ids for a select or a multiselect, `set` or
   * `empty` for a date or a number.
   */
  fields: Record<string, string[]>
}

/** What a criterion on a checkbox, or on a date or a number, may hold. */
export const CHECKBOX_VALUES = ['checked', 'unchecked'] as const
export const PRESENCE_VALUES = ['set', 'empty'] as const

/** The values a criterion on the field can hold, as the URL keeps them. */
const filterValuesOf = (field: CustomField): readonly string[] =>
  field.type === 'checkbox'
    ? CHECKBOX_VALUES
    : hasOptions(field.type)
      ? field.options.map(option => option.id)
      : PRESENCE_VALUES

// `due` and `assign` already preset the new task dialog, and the header's
// search field shows `q`.
const PARAMS = {
  text: 'text',
  assignee: 'assignee',
  label: 'label',
  priority: 'priority',
  due: 'when',
  // `<field id>:<value>`, one per value.
  fields: 'field'
} as const

const isDue = (value: string): value is Due =>
  (DUES as readonly string[]).includes(value)

export function readFilter(params: URLSearchParams): BoardFilter {
  return {
    text: params.get(PARAMS.text) ?? '',
    assignee: params.getAll(PARAMS.assignee),
    label: params.getAll(PARAMS.label),
    priority: params
      .getAll(PARAMS.priority)
      .map(Number)
      .filter(level => (PRIORITIES as readonly number[]).includes(level)),
    due: params.getAll(PARAMS.due).filter(isDue),
    fields: params
      .getAll(PARAMS.fields)
      .reduce<Record<string, string[]>>((fields, param) => {
        const at = param.indexOf(':')
        if (at <= 0 || at === param.length - 1) return fields
        const fieldId = param.slice(0, at)
        const value = param.slice(at + 1)
        const values = fields[fieldId] ?? []
        if (!values.includes(value)) fields[fieldId] = [...values, value]
        return fields
      }, {})
  }
}

export function writeFilter(
  params: URLSearchParams,
  filter: BoardFilter
): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of Object.values(PARAMS)) next.delete(name)
  if (filter.text) next.set(PARAMS.text, filter.text)
  for (const key of ['assignee', 'label', 'priority', 'due'] as const)
    for (const value of filter[key]) next.append(PARAMS[key], String(value))
  for (const [fieldId, values] of Object.entries(filter.fields))
    for (const value of values)
      next.append(PARAMS.fields, `${fieldId}:${value}`)
  return next
}

/**
 * The filter as the board can apply it: without the criteria on a field the
 * board hides, nor on a custom field or an option it no longer has.
 */
export function fitFilter(
  filter: BoardFilter,
  board: Pick<Board, 'fields' | 'customFields'>
): BoardFilter {
  const shown = (field: keyof Board['fields']) =>
    board.fields[field] !== 'hidden'
  const fields: Record<string, string[]> = {}
  for (const [fieldId, values] of Object.entries(filter.fields)) {
    const field = board.customFields.find(each => each.id === fieldId)
    if (!field || field.display === 'hidden') continue
    const offered = filterValuesOf(field)
    const kept = values.filter(value => offered.includes(value))
    if (kept.length > 0) fields[fieldId] = kept
  }
  return {
    ...filter,
    assignee: shown('assignees') ? filter.assignee : [],
    label: shown('labels') ? filter.label : [],
    priority: shown('priority') ? filter.priority : [],
    due: shown('dates') ? filter.due : [],
    fields
  }
}

export const NO_FILTER: BoardFilter = {
  text: '',
  assignee: [],
  label: [],
  priority: [],
  due: [],
  fields: {}
}

export const criteriaCount = (filter: BoardFilter): number =>
  [
    filter.text.trim(),
    filter.assignee.length,
    filter.label.length,
    filter.priority.length,
    filter.due.length,
    ...Object.values(filter.fields).map(values => values.length)
  ].filter(Boolean).length

/**
 * The filter a saved one can hold: saved filters have no text criterion, nor
 * criteria on custom fields.
 */
export const savedCriteria = (
  filter: BoardFilter,
  boardId: string
): FilterCriteria => ({
  board: [boardId],
  ...(filter.assignee.length > 0 && { assignee: filter.assignee }),
  ...(filter.priority.length > 0 && { priority: filter.priority }),
  ...(filter.label.length > 0 && { label: filter.label }),
  ...(filter.due.length > 0 && { due: filter.due })
})

function dueMatches(
  due: Due,
  task: Task,
  today: string,
  sections: readonly Section[]
): boolean {
  const day = task.dueDate
  switch (due) {
    case 'overdue':
      return day !== null && day < today && !isDone(task, sections)
    case 'today':
      return day === today
    case 'week':
      return day !== null && day >= today && day < addDays(today, 7)
    case 'none':
      return day === null
  }
}

/** Whether the task's value of a custom field is one of the values. */
function fieldMatches(
  value: Task['fieldValues'][string] | undefined,
  values: readonly string[]
): boolean {
  const ids: unknown[] =
    typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
  return values.some(each => {
    switch (each) {
      case 'checked':
        return value === true
      case 'unchecked':
        return value !== true
      case 'set':
        return value !== undefined
      case 'empty':
        return value === undefined
      default:
        return ids.includes(each)
    }
  })
}

export function taskMatches(
  task: Task,
  filter: BoardFilter,
  context: {
    myEmail: string | null
    today: string
    sections: readonly Section[]
  }
): boolean {
  const { assignee, label, priority, due } = filter
  const words = fold(filter.text).split(/\s+/).filter(Boolean)
  const text = fold(`${task.key} ${task.title}`)
  const me = context.myEmail?.toLowerCase()
  const labels = new Set(label.map(name => name.toLowerCase()))
  return (
    words.every(word => text.includes(word)) &&
    (assignee.length === 0 ||
      assignee.some(each =>
        each === 'nobody'
          ? task.assignees.length === 0
          : task.assignees.some(person =>
              each === 'me'
                ? person.email.toLowerCase() === me
                : person.userId === each
            )
      )) &&
    (labels.size === 0 ||
      task.labels.some(each => labels.has(each.name.toLowerCase()))) &&
    (priority.length === 0 ||
      (task.priority !== null && priority.includes(task.priority))) &&
    (due.length === 0 ||
      due.some(each =>
        dueMatches(each, task, context.today, context.sections)
      )) &&
    Object.entries(filter.fields).every(
      ([fieldId, values]) =>
        values.length === 0 || fieldMatches(task.fieldValues[fieldId], values)
    )
  )
}
