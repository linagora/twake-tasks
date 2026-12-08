import { Link } from '@linagora/twake-mui'
import type { ComponentProps, ReactElement } from 'react'

import { LabelChip } from '@/ds/Columns'
import { ListRow } from '@/ds/ListView'
import { SortableListRow } from '@/ds/Sortable'
import { isDone, type Section, type Task } from '@/domain/board'
import { shows, type FieldDisplays } from '@/domain/fields'
import { useKeySelect, usePickByClick } from '@/ui/boards/Selection'
import {
  Assignees,
  BlockedChip,
  DueChip,
  PriorityChip
} from '@/ui/boards/TaskFacts'
import { useI18n } from '@/ui/i18n/useI18n'
import { useNewTaskHighlight } from '@/ui/shell/NewTaskHighlight'

// Sortable where the list can be reordered, as the cards of a board.
function Row({
  sortable,
  id,
  description,
  ...props
}: ComponentProps<typeof ListRow> & {
  sortable: boolean
  id: string
  description: string
}): ReactElement {
  return sortable ? (
    <SortableListRow id={id} description={description} {...props} />
  ) : (
    <ListRow {...props} />
  )
}

export function TaskListRow({
  task,
  sections,
  fields,
  onOpen,
  sortable = false
}: {
  task: Task
  sections: Section[]
  /** A field hidden by the board leaves its cell empty. */
  fields: FieldDisplays
  onOpen: (key: string) => void
  /** Dragged to another place of the list, as a card on a board. */
  sortable?: boolean
}): ReactElement {
  const { t } = useI18n()
  const newTask = useNewTaskHighlight(task.key)
  const select = useKeySelect(task)
  const pickByClick = usePickByClick(task)
  const done = isDone(task, sections)
  const shown = (field: keyof FieldDisplays) => shows(fields[field], 'detail')

  return (
    <Row
      sortable={sortable}
      id={task.id}
      description={t('drag.card')}
      label={`${task.key} ${task.title}`}
      highlighted={newTask.isNew}
      taskKey={task.key}
      select={select}
      done={done}
      badge={
        shown('dependencies') &&
        !done &&
        task.blockers.length > 0 && <BlockedChip task={task} />
      }
      title={
        <Link
          component="button"
          variant="body2"
          color="inherit"
          underline="none"
          className="u-ta-left"
          onClick={event => {
            if (pickByClick(event)) return
            newTask.clear()
            onOpen(task.key)
          }}
        >
          {task.title}
        </Link>
      }
      people={
        shown('assignees') &&
        task.assignees.length > 0 && <Assignees people={task.assignees} />
      }
      due={shown('dates') && <DueChip task={task} />}
      priority={
        shown('priority') &&
        task.priority !== null && <PriorityChip priority={task.priority} />
      }
      labels={(shown('labels') ? task.labels : []).map(label => ({
        key: label.id,
        name: label.name,
        chip: <LabelChip name={label.name} color={label.color} />
      }))}
      moreLabels={(count, names) =>
        t('board.moreLabels', { smart_count: count, names })
      }
    />
  )
}
