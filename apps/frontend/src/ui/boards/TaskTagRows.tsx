import { Label, People, Plus } from '@linagora/twake-icons'
import { IconButton, Tooltip, Typography } from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { LabelChip, PersonChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { Property } from '@/ds/SidePanel'
import { isShareable, type Board, type Task } from '@/domain/board'
import { displayName } from '@/domain/person'
import { AssignPicker } from '@/ui/boards/AssignPicker'
import { LabelsPicker } from '@/ui/boards/LabelsPicker'
import { Nobody } from '@/ui/boards/Nobody'
import { PersonAvatar } from '@/ui/boards/PersonAvatar'
import { useI18n } from '@/ui/i18n/useI18n'
import { useBoardChange } from '@/ui/queries/boards'

interface RowProps {
  task: Task
  boardId: string
  board: Board | undefined
  editable: boolean
}

/** The task's assignees, each removable, and a button to add some. */
export function AssigneesRow({
  task,
  boardId,
  board,
  editable
}: RowProps): ReactElement {
  const { t } = useI18n()
  const [assigning, setAssigning] = useState<HTMLElement | null>(null)
  const unassign = useBoardChange(boardId, (api, userIds: string[]) =>
    api.setAssignees(boardId, task.id, userIds)
  )

  return (
    <Property icon={<Icon icon={People} />} label={t('task.assignees')}>
      {task.assignees.map(person => (
        <PersonChip
          key={person.userId}
          avatar={
            <PersonAvatar
              email={person.email}
              name={person.name}
              avatar={person.avatar}
            />
          }
          name={displayName(person)}
          remove={
            editable && board
              ? {
                  label: t('task.unassign', { name: displayName(person) }),
                  disabled: unassign.isPending,
                  onClick: () => {
                    unassign.mutate(
                      task.assignees
                        .filter(each => each.userId !== person.userId)
                        .map(each => each.userId)
                    )
                  }
                }
              : undefined
          }
        />
      ))}
      {task.assignees.length === 0 && (
        <Nobody
          task={task}
          boardId={boardId}
          board={board}
          editable={editable}
        />
      )}
      {editable && board && (
        <Tooltip title={t('task.addAssignees')}>
          <IconButton
            size="small"
            aria-label={t('task.addAssignees')}
            onClick={event => {
              setAssigning(event.currentTarget)
            }}
          >
            <Icon icon={Plus} size={14} />
          </IconButton>
        </Tooltip>
      )}
      {assigning && board && (
        <AssignPicker
          task={task}
          boardId={boardId}
          members={board.members}
          tasks={board.tasks}
          shareable={isShareable(board)}
          anchor={assigning}
          onClose={() => {
            setAssigning(null)
          }}
        />
      )}
    </Property>
  )
}

/** The task's labels, each removable, and a button to add some. */
export function LabelsRow({
  task,
  boardId,
  board,
  editable
}: RowProps): ReactElement {
  const { t } = useI18n()
  const [labeling, setLabeling] = useState<HTMLElement | null>(null)
  const unlabel = useBoardChange(boardId, (api, labelIds: string[]) =>
    api.setLabels(boardId, task.id, labelIds)
  )

  return (
    <Property icon={<Icon icon={Label} />} label={t('task.labels')}>
      {task.labels.map(label => (
        <LabelChip
          key={label.id}
          name={label.name}
          color={label.color}
          remove={
            editable && board
              ? {
                  label: t('task.removeLabel', { name: label.name }),
                  disabled: unlabel.isPending,
                  onClick: () => {
                    unlabel.mutate(
                      task.labels
                        .filter(each => each.id !== label.id)
                        .map(each => each.id)
                    )
                  }
                }
              : undefined
          }
        />
      ))}
      {task.labels.length === 0 && (
        <Typography variant="body2" color="textSecondary">
          {t('task.noLabels')}
        </Typography>
      )}
      {editable && board && (
        <Tooltip title={t('task.addLabels')}>
          <IconButton
            size="small"
            aria-label={t('task.addLabels')}
            onClick={event => {
              setLabeling(event.currentTarget)
            }}
          >
            <Icon icon={Plus} size={14} />
          </IconButton>
        </Tooltip>
      )}
      {labeling && board && (
        <LabelsPicker
          task={task}
          boardId={boardId}
          labels={board.labels}
          anchor={labeling}
          onClose={() => {
            setLabeling(null)
          }}
        />
      )}
    </Property>
  )
}
