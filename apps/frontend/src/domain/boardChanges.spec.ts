import { describe, expect, it } from 'vitest'

import { type Board, type BoardChanges, withChanges } from '@/domain/board'
import { aBoard, aTask } from '@/testing/fakeBoardsApi'

const ana = { userId: 'u-ana', email: 'ana@example.com', name: 'Ana' }
const urgent = { id: 'l-urgent', name: 'urgent', color: null }

function board(): Board {
  const design = aBoard({ version: 3, members: [ana], labels: [urgent] })
  const [todo, doing] = design.sections
  design.tasks = [
    aTask(todo ?? null, { id: 't1', title: 'Logo', position: 'a0' }),
    aTask(doing ?? null, { id: 't2', title: 'Fonts', position: 'a0' }),
    aTask(todo ?? null, {
      id: 't3',
      title: 'Poster',
      position: 'a1',
      assignees: [ana],
      labels: [urgent]
    })
  ]
  return design
}

const changesOf = (
  shown: Board,
  changes: Partial<BoardChanges> = {}
): BoardChanges => ({
  ...shown,
  version: shown.version + 1,
  tasks: [],
  removed: [],
  ...changes
})

const titles = (read: Board | undefined) => read?.tasks.map(task => task.title)

describe('a board read again from its changes', () => {
  it('keeps the tasks unchanged, as they were', () => {
    const shown = board()

    const read = withChanges(shown, changesOf(shown))

    expect(read?.version).toBe(4)
    expect(read?.tasks).toBe(shown.tasks)
  })

  it('puts a changed task in its place and drops a removed one', () => {
    const shown = board()
    const [logo, , poster] = shown.tasks
    if (!logo || !poster) throw new Error('missing tasks')

    const read = withChanges(
      shown,
      changesOf(shown, {
        tasks: [
          { ...poster, title: 'New poster', position: 'Zz' },
          { ...logo, id: 't4', title: 'Banner', position: 'a2' }
        ],
        removed: ['t1']
      })
    )

    expect(titles(read)).toEqual(['New poster', 'Fonts', 'Banner'])
  })

  it('orders tasks of one place by id, as the server does', () => {
    const shown = board()
    const [logo] = shown.tasks
    if (!logo) throw new Error('missing task')

    const read = withChanges(
      shown,
      changesOf(shown, {
        tasks: [{ ...logo, id: 't0', title: 'Banner', position: 'a0' }]
      })
    )

    expect(titles(read)).toEqual(['Banner', 'Logo', 'Fonts', 'Poster'])
  })

  it('shows a member and a label renamed on the tasks unchanged', () => {
    const shown = board()

    const read = withChanges(
      shown,
      changesOf(shown, {
        members: [{ ...ana, name: 'Ana Lopez' }],
        labels: [{ ...urgent, color: '#ff0000' }]
      })
    )

    expect(read?.tasks[2]).toMatchObject({
      assignees: [{ name: 'Ana Lopez' }],
      labels: [{ color: '#ff0000' }]
    })
  })

  it('cannot be told without a whole read when keys, members or labels change, or a task has no place', () => {
    const shown = board()
    const unplaced = board()
    for (const task of unplaced.tasks) delete task.position

    expect(
      withChanges(shown, changesOf(shown, { keyPrefix: 'NEW' }))
    ).toBeUndefined()
    expect(
      withChanges(shown, changesOf(shown, { members: [] }))
    ).toBeUndefined()
    expect(
      withChanges(
        shown,
        changesOf(shown, {
          labels: [urgent, { id: 'l-new', name: 'new', color: null }]
        })
      )
    ).toBeUndefined()
    expect(withChanges(unplaced, changesOf(unplaced))).toBeUndefined()
  })
})
