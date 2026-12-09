import { useAlert } from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import type { TaskChanges } from '@/application/boards'
import type { Span } from '@/application/timeline'
import { isFolded, type Board, type Task } from '@/domain/board'
import type { useShownTasks } from '@/ui/boards/BoardFilter'
import { useGanttScale } from '@/ui/boards/ganttScale'
import { GanttLayout } from '@/ui/boards/GanttLayout'
import { useDatesChange } from '@/ui/boards/useReschedule'
import { useI18n } from '@/ui/i18n/useI18n'
import { useBoardChange } from '@/ui/queries/boards'

/** A board's tasks on a timeline, from their start date to their due date. */
export function BoardGantt({
  board,
  columns,
  shown: { tasks, count, keep },
  editable,
  onOpen
}: {
  board: Board
  /** The board's columns, in its order. */
  columns: { id: string | null; name: string }[]
  /** What the filter shows; a task added here stays shown. */
  shown: Pick<ReturnType<typeof useShownTasks>, 'tasks' | 'count' | 'keep'>
  editable: boolean
  onOpen: (key: string) => void
}): ReactElement {
  const { t } = useI18n()
  const { showAlert } = useAlert()
  const { scale, setScale } = useGanttScale(board.id)
  // Its dates go with it once it exists. Once it does, the draft is done even
  // if they fail: adding it again would make a second one.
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
      keep(task.id)
      if (input.span) {
        await api
          .editTask(board.id, task.id, {
            startDate: input.span.start,
            dueDate: input.span.end
          })
          .catch(() => {
            showAlert({ message: t('archive.failed'), severity: 'error' })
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
        const folded = own.filter(task => isFolded(task, board.sections))
        return {
          key: column.id ?? 'none',
          id: column.id,
          name: column.name,
          tasks: [...open, ...folded],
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
