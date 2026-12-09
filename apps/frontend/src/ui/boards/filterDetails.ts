import type { BoardsApi, TaskChanges } from '@/application/boards'
import type { Board, Priority } from '@/domain/board'
import type { FieldValue } from '@/domain/fields'
import type { BoardFilter } from '@/ui/boards/taskFilter'

/** What a task added while the board is filtered gets from the filter. */
export interface FilterDetails {
  changes: TaskChanges
  labelIds: string[]
  assigneeIds: string[]
  fields: { fieldId: string; value: FieldValue }[]
}

export const NONE: FilterDetails = {
  changes: {},
  labelIds: [],
  assigneeIds: [],
  fields: []
}

// A criterion gives its value only when it holds one: "Calendar or Mail"
// leaves the choice to the person, "Calendar" does not.
const single = <T>(values: readonly T[]): T | undefined =>
  values.length === 1 ? values[0] : undefined

/**
 * The details a task needs to match the filter, for each criterion that
 * names one value the task can take: a label, a person (`me` too), a
 * priority, due today, an option of a select or a multiselect, a ticked
 * checkbox. The text, "nobody", "no date", "late", "this week", empty or set
 * values give nothing, nor does a value the board no longer has.
 */
export function filterDetails(
  filter: BoardFilter,
  board: Pick<Board, 'labels' | 'members' | 'customFields'>,
  context: { myEmail: string | null; today: string }
): FilterDetails {
  const label = single(filter.label)?.toLowerCase()
  const labelId = board.labels.find(
    each => each.name.toLowerCase() === label
  )?.id
  const assignee = single(filter.assignee)
  const me = context.myEmail?.toLowerCase()
  const assigneeId = board.members.find(person =>
    assignee === 'me'
      ? person.email.toLowerCase() === me
      : person.userId === assignee
  )?.userId
  const priority = single(filter.priority)
  const fields = board.customFields.flatMap(
    (field): FilterDetails['fields'] => {
      const value = single(filter.fields[field.id] ?? [])
      if (value === undefined) return []
      if (field.type === 'checkbox') {
        return value === 'checked' ? [{ fieldId: field.id, value: true }] : []
      }
      if (!field.options.some(option => option.id === value)) return []
      return [
        {
          fieldId: field.id,
          value: field.type === 'multiselect' ? [value] : value
        }
      ]
    }
  )
  return {
    changes: {
      ...(priority !== undefined && { priority: priority as Priority }),
      ...(single(filter.due) === 'today' && { dueDate: context.today })
    },
    labelIds: labelId ? [labelId] : [],
    assigneeIds: assigneeId ? [assigneeId] : [],
    fields
  }
}

export const hasDetails = (details: FilterDetails): boolean =>
  Object.keys(details.changes).length > 0 ||
  details.labelIds.length > 0 ||
  details.assigneeIds.length > 0 ||
  details.fields.length > 0

/** Gives a task just created the details of the filter, all at once. */
export async function addFilterDetails(
  api: BoardsApi,
  boardId: string,
  taskId: string,
  details: FilterDetails = NONE
): Promise<void> {
  const { changes, labelIds, assigneeIds, fields } = details
  await Promise.all([
    Object.keys(changes).length > 0 && api.editTask(boardId, taskId, changes),
    labelIds.length > 0 && api.setLabels(boardId, taskId, labelIds),
    assigneeIds.length > 0 && api.setAssignees(boardId, taskId, assigneeIds),
    ...fields.map(({ fieldId, value }) =>
      api.setFieldValue(boardId, taskId, fieldId, value)
    )
  ])
}
