import { Link, Typography } from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import type { Board, Task } from '@/domain/board'
import { useBoardChange } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSession } from '@/ui/session/SessionGate'

/**
 * The assignees of a task nobody is assigned. As on GitHub, it offers its
 * reader, when a member of a board they may edit, to take the task in one
 * click; once someone is assigned, the offer is gone.
 */
export function Nobody({
  task,
  boardId,
  board,
  editable
}: {
  task: Task
  boardId: string
  board: Board | undefined
  editable: boolean
}): ReactElement {
  const { t } = useI18n()
  const { user } = useSession()
  const assign = useBoardChange(boardId, (api, userIds: string[]) =>
    api.setAssignees(boardId, task.id, userIds)
  )
  const email = user.email?.toLowerCase()
  const me = board?.members.find(member => member.email.toLowerCase() === email)

  return (
    <Typography variant="body2" color="textSecondary">
      {t('task.nobody')}
      {editable && me && (
        <>
          {' — '}
          <Link
            component="button"
            variant="body2"
            underline="hover"
            disabled={assign.isPending}
            onClick={() => {
              assign.mutate([me.userId])
            }}
          >
            {t('task.assignYourself')}
          </Link>
        </>
      )}
    </Typography>
  )
}
