import { describe, expect, it } from 'vitest'

import type { CustomField } from '@/domain/fields'
import { filterDetails } from '@/ui/boards/filterDetails'
import { NO_FILTER } from '@/ui/boards/taskFilter'

const field = (
  id: string,
  type: CustomField['type'],
  options: string[] = []
): CustomField => ({
  id,
  name: id,
  type,
  display: 'detail',
  options: options.map(option => ({ id: option, name: option, color: null })),
  unit: null
})

const board = {
  labels: [
    { id: 'l-cal', name: 'Calendar', color: null },
    { id: 'l-mail', name: 'Mail', color: null }
  ],
  members: [
    { userId: 'u-alice', email: 'Alice@example.com', name: 'Alice' },
    { userId: 'u-bob', email: 'bob@example.com', name: 'Bob' }
  ],
  customFields: [
    field('customer', 'select', ['acme', 'globex']),
    field('apps', 'multiselect', ['mail', 'chat']),
    field('billable', 'checkbox'),
    field('points', 'number')
  ]
}

const context = { myEmail: 'alice@example.com', today: '2026-12-09' }

describe('filterDetails', () => {
  it('gives each criterion that names one value', () => {
    expect(
      filterDetails(
        {
          ...NO_FILTER,
          label: ['calendar'],
          assignee: ['me'],
          priority: [2],
          due: ['today'],
          fields: {
            customer: ['acme'],
            apps: ['chat'],
            billable: ['checked']
          }
        },
        board,
        context
      )
    ).toEqual({
      changes: { priority: 2, dueDate: '2026-12-09' },
      labelIds: ['l-cal'],
      assigneeIds: ['u-alice'],
      fields: [
        { fieldId: 'customer', value: 'acme' },
        { fieldId: 'apps', value: ['chat'] },
        { fieldId: 'billable', value: true }
      ]
    })
  })

  it('leaves the choice when a criterion names several values or no value', () => {
    expect(
      filterDetails(
        {
          ...NO_FILTER,
          text: 'invite',
          label: ['Calendar', 'Mail'],
          assignee: ['nobody'],
          priority: [1, 2],
          due: ['week'],
          fields: {
            customer: ['acme', 'globex'],
            billable: ['unchecked'],
            points: ['set']
          }
        },
        board,
        context
      )
    ).toEqual({ changes: {}, labelIds: [], assigneeIds: [], fields: [] })
  })

  it('gives nothing the board no longer has', () => {
    expect(
      filterDetails(
        {
          ...NO_FILTER,
          label: ['Gone'],
          assignee: ['u-carol'],
          fields: { customer: ['initech'] }
        },
        board,
        context
      )
    ).toEqual({ changes: {}, labelIds: [], assigneeIds: [], fields: [] })
  })
})
