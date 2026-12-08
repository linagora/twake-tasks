import type { ReactNode } from 'react'

import type { Board, Task } from '@/domain/board'
import { totalDays, type CustomField } from '@/domain/fields'
import { useI18n } from '@/ui/i18n/useI18n'

/** The number field the board's column heads sum, if it still has it. */
export const summedField = (
  board: Pick<
    Board,
    'columnAggregate' | 'columnAggregateField' | 'customFields'
  >
): CustomField | undefined =>
  board.columnAggregate === 'field'
    ? board.customFields.find(
        field =>
          field.id === board.columnAggregateField && field.type === 'number'
      )
    : undefined

/** The sum of a number field over the tasks, rounded to two decimals. */
const totalOf = (tasks: readonly Task[], fieldId: string): number =>
  Math.round(
    tasks.reduce((sum, task) => {
      const value = task.fieldValues[fieldId]
      return sum + (typeof value === 'number' ? value : 0)
    }, 0) * 100
  ) / 100

/**
 * What the header of a Kanban column shows, as its board chose: its tasks
 * counted ("3 of 12" while filtering), the days of its tasks or a number
 * field summed, or nothing. A board whose summed field is gone counts its
 * tasks. `label` names the column with it, for the handle that drags it.
 */
export function useColumnAggregate(
  board: Pick<
    Board,
    'columnAggregate' | 'columnAggregateField' | 'customFields' | 'fields'
  >,
  count: (shown: number, sectionId: string | null) => number | string
): {
  count: (tasks: Task[], sectionId: string | null) => ReactNode
  label: (name: string, tasks: Task[]) => string
} {
  const { t, lang } = useI18n()
  // A field the board hides is not summed either: its heads count again.
  const summed = summedField(board)
  const field = summed?.display === 'hidden' ? undefined : summed
  const timeHidden = board.fields.timeTracking === 'hidden'
  const aggregate =
    (board.columnAggregate === 'field' && !field) ||
    ((board.columnAggregate === 'estimate' ||
      board.columnAggregate === 'spent') &&
      timeHidden)
      ? 'count'
      : board.columnAggregate
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 })
  // The total, spelled for a screen reader.
  const total = (tasks: Task[]) => {
    if (field) {
      const sum = format.format(totalOf(tasks, field.id))
      const amount = field.unit ? `${sum} ${field.unit}` : sum
      return {
        shown: t('fields.sum', { amount }),
        spoken: t('fields.total', { name: field.name, amount })
      }
    }
    const of = aggregate === 'spent' ? 'spent' : 'estimate'
    const sum = totalDays(tasks, of)
    return {
      shown: t('timeTracking.sum', { amount: format.format(sum) }),
      spoken: t(`timeTracking.${of}Total`, {
        smart_count: sum,
        amount: format.format(sum)
      })
    }
  }
  return {
    count: (tasks, sectionId) => {
      if (aggregate === 'count') return count(tasks.length, sectionId)
      if (aggregate === 'none') return null
      const { shown, spoken } = total(tasks)
      return (
        <>
          <span aria-hidden>{shown}</span>
          <span className="u-visuallyhidden">{spoken}</span>
        </>
      )
    },
    label: (name, tasks) =>
      aggregate === 'count'
        ? t('board.sectionCount', { section: name, smart_count: tasks.length })
        : aggregate === 'none'
          ? name
          : t('timeTracking.columnTotal', {
              section: name,
              total: total(tasks).spoken
            })
  }
}
