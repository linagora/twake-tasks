import { Compass, Restore, Stack, Trash } from '@linagora/twake-icons'
import {
  Alert,
  Button,
  IconButton,
  Link,
  ToggleButton,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement
} from 'react'
import { useNavigate, useParams } from 'react-router'

import type { HiddenTask, Shelf } from '@/application/boards'
import { LabelChip } from '@/ds/Columns'
import { ConfirmDialog } from '@/ds/ConfirmDialog'
import { EmptyState, ListSkeleton } from '@/ds/EmptyState'
import { Icon } from '@/ds/Icon'
import { HeaderToggleGroup, ToggleLabel } from '@/ds/PageHeader'
import { ShelfHeader, ShelfList, ShelfRow, ShelfWhen } from '@/ds/ShelfList'
import { Toast } from '@/ds/Toast'
import { isAdmin, isEditable, type Board, type Task } from '@/domain/board'
import { momentFormat } from '@/ui/boards/dueLabel'
import { useBoardChange, useBoardOf, useHiddenTasks } from '@/ui/queries/boards'
import { Assignees, PriorityChip } from '@/ui/boards/TaskFacts'
import { TaskPanel } from '@/ui/boards/TaskPanel'
import { useTaskPanel } from '@/ui/boards/useTaskPanel'
import {
  BoardStepsContext,
  OriginContext,
  PageCrumbs,
  useArchivesOrigin,
  useBoardsOrigin
} from '@/ui/boards/Crumbs'
import { useI18n } from '@/ui/i18n/useI18n'
import { useDocumentTitle } from '@/ui/useDocumentTitle'

export interface Removal {
  task: Task
  shelf: Shelf
}

// The panel that removes a task closes with it, so the board shows the notice.
export const RemovalNotices = createContext<(removal: Removal) => void>(
  () => undefined
)

export function useRemoveTask(boardId: string, task: Task) {
  const announce = useContext(RemovalNotices)
  return useBoardChange(boardId, async (api, shelf: Shelf) => {
    await (shelf === 'archived'
      ? api.archiveTask(boardId, task.id)
      : api.trashTask(boardId, task.id))
    announce({ task, shelf })
  })
}

export function RemovalNotice({
  board,
  removal,
  onOpenShelf,
  onClose
}: {
  board: Board
  removal: Removal
  onOpenShelf: (shelf: Shelf) => void
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const labelId = useId()
  const restore = useBoardChange(board.id, (api, taskId: string) =>
    api.restoreTask(board.id, taskId)
  )
  const { task, shelf } = removal

  return (
    <Toast
      open
      autoHideDuration={restore.isError ? null : 8000}
      onClose={(_, reason) => {
        if (reason !== 'clickaway') onClose()
      }}
    >
      <Alert
        severity={restore.isError ? 'error' : 'info'}
        role={restore.isError ? 'alert' : 'status'}
        aria-labelledby={labelId}
        action={
          <>
            <Button
              variant="text"
              size="small"
              disabled={restore.isPending}
              onClick={() => {
                restore.mutate(task.id, { onSuccess: onClose })
              }}
            >
              {t('archive.undo')}
            </Button>
            <Button
              variant="text"
              size="small"
              onClick={() => {
                onClose()
                onOpenShelf(shelf)
              }}
            >
              {t(
                shelf === 'archived'
                  ? 'archive.viewArchived'
                  : 'archive.viewTrash'
              )}
            </Button>
          </>
        }
      >
        <span id={labelId}>
          {restore.isError
            ? t('archive.failed')
            : t(shelf === 'archived' ? 'archive.archived' : 'archive.trashed', {
                key: task.key
              })}
        </span>
      </Alert>
    </Toast>
  )
}

const DAY = 24 * 3600 * 1000
const RETENTION_DAYS = 30

const UNITS = [
  ['year', 365 * DAY],
  ['month', 30 * DAY],
  ['day', DAY],
  ['hour', 3600 * 1000],
  ['minute', 60 * 1000]
] as const

export function ago(at: string, lang: string): string {
  const elapsed = Date.parse(at) - Date.now()
  const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (Math.abs(elapsed) >= size) {
      return format.format(Math.trunc(elapsed / size), unit)
    }
  }
  return format.format(0, 'minute')
}

export const daysLeft = (at: string): number =>
  Math.max(
    1,
    Math.ceil((Date.parse(at) + RETENTION_DAYS * DAY - Date.now()) / DAY)
  )

// Not Archive, which archives the board in its menu.
const SHELF_ICONS = { archived: Stack, trash: Trash } as const

export function ShelfScreen({
  shelf,
  flush = false
}: {
  shelf: Shelf
  flush?: boolean
}): ReactElement {
  const { t } = useI18n()
  const { boardId = '', projectId } = useParams()
  const { board, shown, missing } = useBoardOf(boardId, projectId)
  const title = t(
    shelf === 'archived' ? 'archive.archivedTasks' : 'archive.trash'
  )
  const boardsOrigin = { ...useBoardsOrigin(), to: '../../..', relative: true }
  const archivesOrigin = useArchivesOrigin()
  // As on the board: from the Archives, except in an embed.
  const origin = shown?.archived && !flush ? archivesOrigin : boardsOrigin
  const boardStep = { to: '..', label: shown?.name ?? '…', relative: true }
  useDocumentTitle(shown ? `${title} - ${shown.name}` : null)

  return (
    <main className={flush ? undefined : 'u-ph-2 u-pt-half u-pb-2'}>
      <PageCrumbs
        origin={origin}
        steps={[boardStep]}
        current={title}
        heading
        actions={shown && <ShelfSwitch shelf={shelf} />}
      />
      {missing && (
        <EmptyState
          icon={Compass}
          title={t('board.notFound')}
          text={t('problems.notFoundHint')}
        />
      )}
      {board.isError && !missing && (
        <Typography role="alert">{t('board.loadFailed')}</Typography>
      )}
      {board.isPending && <ListSkeleton label={t('app.loading')} />}
      {shown && (
        <OriginContext value={origin}>
          <BoardStepsContext
            value={[boardStep, { to: '.', label: title, relative: true }]}
          >
            <ShelfTasks board={shown} shelf={shelf} title={title} />
          </BoardStepsContext>
        </OriginContext>
      )}
    </main>
  )
}

function ShelfSwitch({ shelf }: { shelf: Shelf }): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  return (
    <HeaderToggleGroup
      exclusive
      size="small"
      value={shelf}
      aria-label={t('archive.shelves')}
      onChange={(_event, next: Shelf | null) => {
        if (next) {
          void navigate(`../${next}`, { relative: 'path', replace: true })
        }
      }}
    >
      {(['archived', 'trash'] as const).map(each => (
        <ToggleButton
          key={each}
          value={each}
          aria-label={t(`archive.${each}Shelf`)}
        >
          <Icon icon={SHELF_ICONS[each]} />
          <ToggleLabel>{t(`archive.${each}Shelf`)}</ToggleLabel>
        </ToggleButton>
      ))}
    </HeaderToggleGroup>
  )
}

function ShelfTasks({
  board,
  shelf,
  title
}: {
  board: Board
  shelf: Shelf
  title: string
}): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  const hidden = useHiddenTasks(board.id, shelf)
  const [restored, setRestored] = useState<{
    task: Task
    failed: boolean
  } | null>(null)
  const editable = isEditable(board)
  const purgeable = shelf === 'trash' && editable && isAdmin(board.role)
  const [emptying, setEmptying] = useState(false)
  const empty = useBoardChange(board.id, api => api.emptyTrash(board.id))
  const tasks = hidden.data ?? []

  return (
    <>
      {shelf === 'trash' && tasks.length > 0 && (
        <Alert
          severity="info"
          className="u-mb-1"
          action={
            purgeable ? (
              <Button
                variant="text"
                size="small"
                color="error"
                onClick={() => {
                  empty.reset()
                  setEmptying(true)
                }}
              >
                {t('archive.emptyTrashAction')}
              </Button>
            ) : undefined
          }
        >
          {t('archive.retention')}
        </Alert>
      )}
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
      {hidden.isError && (
        <Alert severity="error" className="u-mb-1">
          {t('archive.loadFailed')}
        </Alert>
      )}
      {hidden.isPending && <ListSkeleton label={t('app.loading')} />}
      {hidden.isSuccess && tasks.length === 0 && (
        <EmptyState
          icon={SHELF_ICONS[shelf]}
          illustrated
          title={t(
            shelf === 'archived'
              ? 'archive.emptyArchived'
              : 'archive.emptyTrash'
          )}
          text={t(
            shelf === 'archived'
              ? 'archive.emptyArchivedHint'
              : 'archive.retention'
          )}
        />
      )}
      {tasks.length > 0 && (
        <>
          <ShelfHeader
            columns={[
              t('layout.task'),
              t('task.assignees'),
              t('task.priority'),
              t('task.labels'),
              t(
                shelf === 'archived'
                  ? 'archive.archivedOn'
                  : 'archive.deletedOn'
              )
            ]}
          />
          <ShelfList label={title}>
            {tasks.map(task => (
              <ShelfTask
                key={task.id}
                task={task}
                board={board}
                shelf={shelf}
                editable={editable}
                purgeable={purgeable}
                onRestored={failed => {
                  setRestored({ task, failed })
                }}
              />
            ))}
          </ShelfList>
        </>
      )}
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
                    void navigate(`..?task=${restored.task.key}`, {
                      relative: 'path'
                    })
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
    </>
  )
}

function ShelfTask({
  task,
  board,
  shelf,
  editable,
  purgeable,
  onRestored
}: {
  task: HiddenTask
  board: Board
  shelf: Shelf
  editable: boolean
  purgeable: boolean
  onRestored: (failed: boolean) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const panel = useTaskPanel(task.key)
  const restore = useBoardChange(board.id, api =>
    api.restoreTask(board.id, task.id)
  )
  const [purging, setPurging] = useState(false)
  const purge = useBoardChange(board.id, api =>
    api.deleteForGood(board.id, task.id)
  )
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const left = daysLeft(task.at)
  const restoreButton = (variant: 'secondary' | 'text') =>
    editable && (
      <Button
        variant={variant}
        size="small"
        startIcon={<Icon icon={Restore} />}
        disabled={restore.isPending}
        aria-label={t('archive.restoreTask', { key: task.key })}
        onClick={() => {
          restore.mutateAsync(undefined).then(
            () => {
              // A row that unmounted holds a stale URL: closing from it would
              // drop the task the user has moved to.
              if (mounted.current) panel.close()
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
    )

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
              panel.show()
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
            note={
              shelf === 'trash'
                ? t('archive.daysLeft', { smart_count: left })
                : undefined
            }
            tone={left <= 3 ? 'error' : left <= 7 ? 'warning' : 'textSecondary'}
          />
        }
        action={
          <>
            {restoreButton('secondary')}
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
                if (!mounted.current) return
                setPurging(false)
                panel.close()
              }
            })
          }}
        />
      )}
      {panel.open && (
        <TaskPanel
          task={task}
          boardId={board.id}
          editable={false}
          shelved
          depth={1}
          notice={
            <Alert
              severity={shelf === 'trash' ? 'warning' : 'info'}
              icon={<Icon icon={SHELF_ICONS[shelf]} />}
              action={restoreButton('text')}
            >
              {shelf === 'trash'
                ? t('archive.inTrash', { smart_count: left })
                : t('archive.isArchived')}
            </Alert>
          }
          onClose={() => {
            panel.close()
          }}
        />
      )}
    </>
  )
}
