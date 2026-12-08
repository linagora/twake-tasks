import type { ReactElement } from 'react'

import type { TaskChanges } from '@/application/boards'
import type { Span } from '@/application/timeline'
import { isFolded, type Board, type Task } from '@/domain/board'
import { useGanttScale } from '@/ui/boards/ganttScale'
import { GanttLayout } from '@/ui/boards/GanttLayout'
import { useDatesChange } from '@/ui/boards/useReschedule'
import { useBoardChange } from '@/ui/queries/boards'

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
  // Its dates go with it once it exists, as the New task dialog's do.
  const add = useBoardChange(
    board.id,
    async (
      api,
      input: { sectionId: string | null; title: string; span: Span | null }
    ) => {
      const task = await api.createTask(board.id, {
        sectionId: input.sectionId,
        title: input.title
      })
      if (input.span) {
        await api.editTask(board.id, task.id, {
          dueDate: input.span.start,
          deadline: input.span.end
        })
      }
    }
  )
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
          id: column.id,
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
      onAdd={
        editable
          ? (sectionId, title, span) =>
              add.mutateAsync({ sectionId, title, span })
          : undefined
      }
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
