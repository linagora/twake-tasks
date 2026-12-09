import { Link, Typography } from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import { GanttDot, GanttTitle } from '@/ds/GanttBar'
import type { Task } from '@/domain/board'
import { shows, type FieldDisplays } from '@/domain/fields'
import { Assignees, BlockedChip, PriorityChip } from '@/ui/boards/TaskFacts'
import { useNewTaskHighlight } from '@/ui/shell/NewTaskHighlight'

/**
 * What a task's bar says, in one line: the title, then the facts the board
 * shows on its cards, the people last.
 */
export function GanttFacts({
  task,
  done,
  fields
}: {
  task: Task
  done: boolean
  fields: FieldDisplays
}): ReactElement {
  const onCard = (field: keyof FieldDisplays) => shows(fields[field], 'card')
  return (
    <>
      {onCard('dependencies') && !done && task.blockers.length > 0 && (
        <BlockedChip task={task} />
      )}
      <GanttTitle>{task.title}</GanttTitle>
      {onCard('labels') &&
        task.labels.map(label => (
          <GanttDot key={label.id} color={label.color} name={label.name} />
        ))}
      {onCard('priority') && task.priority !== null && (
        <PriorityChip priority={task.priority} />
      )}
      {onCard('assignees') && task.assignees.length > 0 && (
        <Assignees people={task.assignees} />
      )}
    </>
  )
}

/** The name of a task's row, which opens it. */
export function GanttName({
  task,
  done,
  onOpen
}: {
  task: Task
  done: boolean
  onOpen: (key: string) => void
}): ReactElement {
  const newTask = useNewTaskHighlight(task.key)
  return (
    <>
      <Typography
        variant="caption"
        color="textSecondary"
        className="u-flex-shrink-0"
      >
        {task.key}
      </Typography>
      <Link
        component="button"
        variant="body2"
        color={done ? 'textSecondary' : 'textPrimary'}
        underline="hover"
        className="u-ta-left u-ellipsis"
        onClick={() => {
          newTask.clear()
          onOpen(task.key)
        }}
      >
        {task.title}
      </Link>
    </>
  )
}
