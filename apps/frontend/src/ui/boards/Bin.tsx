import { Restore, Trash } from '@linagora/twake-icons'
import {
  Alert,
  Button,
  IconButton,
  Link,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'
import { Link as RouterLink, useNavigate } from 'react-router'

import type { HiddenTask } from '@/application/boards'
import { LabelChip } from '@/ds/Columns'
import { ConfirmDialog } from '@/ds/ConfirmDialog'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Icon } from '@/ds/Icon'
import { ShelfHeader, ShelfList, ShelfRow, ShelfWhen } from '@/ds/ShelfList'
import { Toast } from '@/ds/Toast'
import { isAdmin, isEditable, type BoardSummary } from '@/domain/board'
import { listBoards } from '@/domain/boardList'
import { ago, daysLeft } from '@/ui/boards/Archive'
import { BinnedBoards } from '@/ui/boards/BinnedBoards'
import { useBoardName } from '@/ui/boards/BoardsScreen'
import { PageCrumbs, type Origin } from '@/ui/boards/Crumbs'
import { momentFormat } from '@/ui/boards/dueLabel'
import { Assignees, PriorityChip } from '@/ui/boards/TaskFacts'
import {
  useBinnedBoards,
  useBoardChange,
  useBoards,
  useTrashes
} from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'
import { useDocumentTitle } from '@/ui/useDocumentTitle'

interface Restored {
  boardId: string
  task: HiddenTask
  failed: boolean
}

/** The trash of every board the person can restore tasks on. */
export function BinScreen(): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  const boardName = useBoardName()
  const boards = useBoards()
  const origin: Origin = { icon: Trash, label: t('bin.title'), to: '/bin' }
  useDocumentTitle(origin.label)
  const restorable = listBoards((boards.data ?? []).filter(isEditable))
  const trashes = useTrashes(restorable.map(board => board.id))
  const [restored, setRestored] = useState<Restored | null>(null)
  const filled = restorable.flatMap((board, index) => {
    const tasks = trashes[index]?.data ?? []
    return tasks.length > 0 ? [{ board, tasks }] : []
  })
  const binned = useBinnedBoards()
  const binnedBoards = binned.data ?? []
  const pending =
    boards.isPending ||
    binned.isPending ||
    trashes.some(trash => trash.isPending)
  const failed =
    boards.isError || binned.isError || trashes.some(trash => trash.isError)

  return (
    <main className="u-ph-2 u-pt-half u-pb-2">
      <PageCrumbs origin={origin} heading subtitle={t('archive.retention')} />
      {failed && (
        <Alert severity="error" className="u-mb-1">
          {t('archive.loadFailed')}
        </Alert>
      )}
      {pending && <ListSkeleton label={t('app.loading')} />}
      {!pending &&
        !failed &&
        filled.length === 0 &&
        binnedBoards.length === 0 && (
          <EmptyState
            icon={Trash}
            illustrated
            title={t('bin.empty')}
            text={t('bin.emptyHint')}
          />
        )}
      <BinnedBoards boards={binnedBoards} />
      {filled.map(({ board, tasks }) => (
        <BoardTrash
          key={board.id}
          board={board}
          name={boardName(board)}
          tasks={tasks}
          onRestored={(task, failed) => {
            setRestored({ boardId: board.id, task, failed })
          }}
        />
      ))}
      {restored && (
        <Toast
          key={restored.task.id}
          open
          autoHideDuration={restored.failed ? null : 6000}
          onClose={(_, reason) => {
            if (reason !== 'clickaway') setRestored(null)
          }}
        >
          {restored.failed ? (
            <Alert
              severity="error"
              onClose={() => {
                setRestored(null)
              }}
            >
              {t('archive.failed')}
            </Alert>
          ) : (
            <Alert
              severity="success"
              role="status"
              aria-label={t('archive.restored', { key: restored.task.key })}
              action={
                <Button
                  variant="text"
                  size="small"
                  onClick={() => {
                    void navigate(
                      `/boards/${restored.boardId}?task=${restored.task.key}`
                    )
                  }}
                >
                  {t('archive.openTask')}
                </Button>
              }
            >
              {t('archive.restored', { key: restored.task.key })}
            </Alert>
          )}
        </Toast>
      )}
    </main>
  )
}

function BoardTrash({
  board,
  name,
  tasks,
  onRestored
}: {
  board: BoardSummary
  name: string
  tasks: HiddenTask[]
  onRestored: (task: HiddenTask, failed: boolean) => void
}): ReactElement {
  const { t } = useI18n()
  // As on the board's own trash: only its admins delete for good.
  const purgeable = isAdmin(board.role)
  const [emptying, setEmptying] = useState(false)
  const empty = useBoardChange(board.id, api => api.emptyTrash(board.id))
  return (
    <section className="u-mb-2">
      <div className="u-flex u-flex-items-center u-mb-half">
        <Typography variant="subtitle1" component="h2">
          <Link
            component={RouterLink}
            to={`/boards/${board.id}/trash`}
            color="inherit"
            underline="hover"
          >
            {name}
          </Link>
        </Typography>
        {purgeable && (
          <Button
            variant="text"
            size="small"
            color="error"
            className="u-ml-auto"
            aria-label={t('bin.emptyBoardTrash', { name })}
            onClick={() => {
              empty.reset()
              setEmptying(true)
            }}
          >
            {t('archive.emptyTrashAction')}
          </Button>
        )}
      </div>
      {emptying && (
        <ConfirmDialog
          labels={{
            title: t('archive.emptyTrashTitle'),
            text: t('archive.emptyTrashText', { smart_count: tasks.length }),
            cancel: t('archive.cancel'),
            confirm: t('archive.emptyTrashAction')
          }}
          pending={empty.isPending}
          error={empty.isError && t('archive.purgeFailed')}
          onCancel={() => {
            setEmptying(false)
          }}
          onConfirm={() => {
            empty.mutate(undefined, {
              onSuccess: () => {
                setEmptying(false)
              }
            })
          }}
        />
      )}
      <ShelfHeader
        columns={[
          t('layout.task'),
          t('task.assignees'),
          t('task.priority'),
          t('task.labels'),
          t('archive.deletedOn')
        ]}
      />
      <ShelfList label={name}>
        {tasks.map(task => (
          <BinTask
            key={task.id}
            boardId={board.id}
            task={task}
            purgeable={purgeable}
            onRestored={failed => {
              onRestored(task, failed)
            }}
          />
        ))}
      </ShelfList>
    </section>
  )
}

function BinTask({
  boardId,
  task,
  purgeable,
  onRestored
}: {
  boardId: string
  task: HiddenTask
  purgeable: boolean
  onRestored: (failed: boolean) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const restore = useBoardChange(boardId, api =>
    api.restoreTask(boardId, task.id)
  )
  const [purging, setPurging] = useState(false)
  const purge = useBoardChange(boardId, api =>
    api.deleteForGood(boardId, task.id)
  )
  const left = daysLeft(task.at)

  return (
    <>
      <ShelfRow
        label={`${task.key} ${task.title}`}
        taskKey={task.key}
        title={
          <Link
            component="button"
            variant="body2"
            color="inherit"
            underline="none"
            className="u-ta-left"
            onClick={() => {
              void navigate(`/boards/${boardId}/trash?task=${task.key}`)
            }}
          >
            {task.title}
          </Link>
        }
        people={
          task.assignees.length > 0 && <Assignees people={task.assignees} />
        }
        priority={
          task.priority !== null && <PriorityChip priority={task.priority} />
        }
        labels={task.labels.map(label => (
          <LabelChip key={label.id} name={label.name} color={label.color} />
        ))}
        when={
          <ShelfWhen
            date={momentFormat(lang).format(new Date(task.at))}
            ago={ago(task.at, lang)}
            note={t('archive.daysLeft', { smart_count: left })}
            tone={left <= 3 ? 'error' : left <= 7 ? 'warning' : 'textSecondary'}
          />
        }
        action={
          <>
            <Button
              variant="secondary"
              size="small"
              startIcon={<Icon icon={Restore} />}
              disabled={restore.isPending}
              aria-label={t('archive.restoreTask', { key: task.key })}
              onClick={() => {
                // Not mutate's callbacks, which the row's unmounting drops.
                restore.mutateAsync(undefined).then(
                  () => {
                    onRestored(false)
                  },
                  () => {
                    onRestored(true)
                  }
                )
              }}
            >
              {t('archive.restore')}
            </Button>
            {purgeable && (
              <Tooltip title={t('archive.deleteForGood')}>
                <IconButton
                  size="small"
                  className="u-ml-half"
                  aria-label={t('archive.deleteForGoodTask', { key: task.key })}
                  onClick={() => {
                    purge.reset()
                    setPurging(true)
                  }}
                >
                  <Icon icon={Trash} />
                </IconButton>
              </Tooltip>
            )}
          </>
        }
      />
      {purging && (
        <ConfirmDialog
          labels={{
            title: t('archive.deleteForGoodTitle', { key: task.key }),
            text: t('archive.deleteForGoodText'),
            cancel: t('archive.cancel'),
            confirm: t('archive.deleteForGood')
          }}
          pending={purge.isPending}
          error={purge.isError && t('archive.purgeFailed')}
          onCancel={() => {
            setPurging(false)
          }}
          onConfirm={() => {
            purge.mutate(undefined, {
              onSuccess: () => {
                setPurging(false)
              }
            })
          }}
        />
      )}
    </>
  )
}
