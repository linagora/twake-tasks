import { useAlert } from '@linagora/twake-mui'
import type { ComponentProps, ReactElement } from 'react'

import type { TaskChanges } from '@/application/boards'
import type { Span } from '@/application/timeline'
import { ListDragPreview } from '@/ds/ListView'
import { isFolded, type Board, type Task } from '@/domain/board'
import { BoardDrag } from '@/ui/boards/BoardDrag'
import type { useShownTasks } from '@/ui/boards/BoardFilter'
import { useGanttScale } from '@/ui/boards/ganttScale'
import { addFilterDetails, hasDetails } from '@/ui/boards/filterDetails'
import { GanttLayout } from '@/ui/boards/GanttLayout'
import { useDatesChange } from '@/ui/boards/useReschedule'
import { useI18n } from '@/ui/i18n/useI18n'
import { useBoardChange } from '@/ui/queries/boards'

interface GanttColumnOf {
  id: string | null
  name: string
}

/**
 * A board's tasks on a timeline, from their start date to their due date.
 * With `drag`, an editor moves the rows by their grip as the list's rows,
 * among the lanes `laneKey` names.
 */
export function BoardGantt({
  drag,
  laneKey,
  ...props
}: Omit<ComponentProps<typeof Timeline>, 'order' | 'editable'> & {
  drag?:
    | Pick<ComponentProps<typeof BoardDrag>, 'lanes' | 'titleOf' | 'onMove'>
    | undefined
  laneKey: (column: GanttColumnOf) => string
}): ReactElement {
  if (!drag) return <Timeline {...props} editable={false} />
  const byId = new Map(props.shown.tasks.map(task => [task.id, task]))
  return (
    <BoardDrag
      {...drag}
      previewAtPointer
      preview={id => {
        const task = byId.get(id)
        return task && <ListDragPreview taskKey={task.key} title={task.title} />
      }}
    >
      {idsOf => (
        <Timeline
          {...props}
          editable
          order={column => ({
            dropId: laneKey(column),
            ids: idsOf(laneKey(column))
          })}
        />
      )}
    </BoardDrag>
  )
}

function Timeline({
  board,
  columns,
  shown: { tasks, count, keep, details },
  editable,
  order,
  onOpen
}: {
  board: Board
  /** The board's columns, in its order. */
  columns: GanttColumnOf[]
  /** What the filter shows; a task added here stays shown. */
  shown: Pick<
    ReturnType<typeof useShownTasks>,
    'tasks' | 'count' | 'keep' | 'details'
  >
  editable: boolean
  /**
   * While tasks are dragged among the rows, the open tasks of a column in the
   * order shown, and where they land.
   */
  order?:
    | ((column: GanttColumnOf) => {
        dropId: string
        ids: string[]
      })
    | undefined
  onOpen: (key: string) => void
}): ReactElement {
  const { t } = useI18n()
  const { showAlert } = useAlert()
  const { scale, setScale } = useGanttScale(board.id)
  // Its dates, and what the filter gives it, go with it once it exists. Once
  // it does, the draft is done even if they fail: adding it again would make
  // a second one.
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
      const withSpan = {
        ...details,
        changes: {
          ...details.changes,
          ...(input.span && {
            startDate: input.span.start,
            dueDate: input.span.end
          })
        }
      }
      if (hasDetails(withSpan)) {
        await addFilterDetails(api, board.id, task.id, withSpan).catch(() => {
          showAlert({
            message: t(
              hasDetails(details)
                ? 'boardFilter.detailsFailed'
                : 'dates.saveFailed'
            ),
            severity: 'error'
          })
        })
      }
    }
  )
  const change = useDatesChange(
    board.id,
    ({ changes }: { task: Task; changes: TaskChanges }) => changes
  )
  const byId = new Map(tasks.map(task => [task.id, task]))
  return (
    <GanttLayout
      // Done tasks stay on the roadmap, after the open ones of their column.
      columns={columns.map(column => {
        const own = tasks.filter(task => task.sectionId === column.id)
        const folded = own.filter(task => isFolded(task, board.sections))
        const lane = order?.(column)
        // A task dragged in from another column shows here already.
        const open = lane
          ? lane.ids.flatMap(id => byId.get(id) ?? [])
          : own.filter(task => !isFolded(task, board.sections))
        return {
          key: column.id ?? 'none',
          id: column.id,
          name: column.name,
          tasks: [...open, ...folded],
          count: count(open.length, column.id),
          drop: lane && { id: lane.dropId, ids: lane.ids }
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
