import type { ReactElement } from 'react'

import type { TaskChanges } from '@/application/boards'
import { isFolded, type Board, type Task } from '@/domain/board'
import { useGanttScale } from '@/ui/boards/ganttScale'
import { GanttLayout } from '@/ui/boards/GanttLayout'
import { useDatesChange } from '@/ui/boards/useReschedule'

/** A board's tasks on a timeline, from their due date to their deadline. */
export function BoardGantt({
  board,
  columns,
  tasks,
  count,
  editable,
  onOpen
}: {
  board: Board
  /** The board's columns, in its order. */
  columns: { id: string | null; name: string }[]
  /** The tasks the filter shows. */
  tasks: Task[]
  count: (open: number, sectionId: string | null) => number | string
  editable: boolean
  onOpen: (key: string) => void
}): ReactElement {
  const { scale, setScale } = useGanttScale(board.id)
  const change = useDatesChange(
    board.id,
    ({ changes }: { task: Task; changes: TaskChanges }) => changes
  )
  return (
    <GanttLayout
      // Done tasks stay on the roadmap, after the open ones of their column.
      columns={columns.map(column => {
        const own = tasks.filter(task => task.sectionId === column.id)
        const open = own.filter(task => !isFolded(task, board.sections))
        return {
          key: column.id ?? 'none',
          name: column.name,
          tasks: [...open, ...own.filter(task => !open.includes(task))],
          count: count(open.length, column.id)
        }
      })}
      sections={board.sections}
      fields={board.fields}
      scale={scale}
      onScale={setScale}
      onOpen={onOpen}
      onChange={
        editable
          ? (task, changes) => {
              change.mutate({ task, changes })
            }
          : undefined
      }
    />
  )
}
