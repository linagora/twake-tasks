import { Restore, Trash } from '@linagora/twake-icons'
import {
  Alert,
  Button,
  IconButton,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'
import { useNavigate } from 'react-router'

import { BoardIcon } from '@/ds/BoardIcon'
import { BoardRow, BoardRows } from '@/ds/BoardRows'
import { ConfirmDialog } from '@/ds/ConfirmDialog'
import { Icon } from '@/ds/Icon'
import { Toast } from '@/ds/Toast'
import type { BinnedBoard } from '@/domain/board'
import { ago } from '@/ui/boards/Archive'
import { useBoardBackground } from '@/ui/boards/Backgrounds'
import { useProjectName } from '@/ui/boards/BoardsScreen'
import { momentFormat } from '@/ui/boards/dueLabel'
import { useDeleteBoardForGood, useRestoreBoard } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'

interface Restored {
  board: BinnedBoard
  failed: boolean
}

/** The deleted boards, which stay in the Bin until an admin deletes them for good. */
export function BinnedBoards({
  boards
}: {
  boards: BinnedBoard[]
}): ReactElement {
  const { t } = useI18n()
  const navigate = useNavigate()
  const headingId = useId()
  const [restored, setRestored] = useState<Restored | null>(null)

  return (
    <>
      {boards.length > 0 && (
        <section aria-labelledby={headingId} className="u-mb-2">
          <Typography
            id={headingId}
            variant="subtitle1"
            component="h2"
            className="u-mb-half"
          >
            {t('bin.deletedBoards')}
          </Typography>
          <BoardRows>
            {boards.map(board => (
              <BinnedBoardRow
                key={board.id}
                board={board}
                onRestored={failed => {
                  setRestored({ board, failed })
                }}
              />
            ))}
          </BoardRows>
        </section>
      )}
      {restored && (
        <Toast
          key={restored.board.id}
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
              aria-label={t('bin.boardRestored', { name: restored.board.name })}
              action={
                <Button
                  variant="text"
                  size="small"
                  onClick={() => {
                    void navigate(`/boards/${restored.board.id}`)
                  }}
                >
                  {t('archive.openTask')}
                </Button>
              }
            >
              {t('bin.boardRestored', { name: restored.board.name })}
            </Alert>
          )}
        </Toast>
      )}
    </>
  )
}

function BinnedBoardRow({
  board,
  onRestored
}: {
  board: BinnedBoard
  onRestored: (failed: boolean) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const projectName = useProjectName()(board.project)
  // A picture an admin sent is served only while the board is out of the Bin.
  const cover = useBoardBackground(board, board.background !== 'custom')
  const restore = useRestoreBoard()
  const purge = useDeleteBoardForGood()
  const [purging, setPurging] = useState(false)

  const deleted = t('bin.deletedAgo', { ago: ago(board.deletedAt, lang) })

  return (
    <BoardRow
      icon={<BoardIcon name={board.name} icon={board.icon} cover={cover} />}
      name={board.name}
      subtitle={
        projectName === board.name ? deleted : `${projectName} · ${deleted}`
      }
      date={momentFormat(lang).format(new Date(board.deletedAt))}
      actions={
        <>
          <Button
            variant="secondary"
            size="small"
            startIcon={<Icon icon={Restore} />}
            disabled={restore.isPending || restore.isSuccess}
            aria-label={t('bin.restoreBoard', { name: board.name })}
            onClick={() => {
              // Not mutate's callbacks, which the row's unmounting drops.
              restore.mutateAsync(board.id).then(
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
          <Tooltip title={t('archive.deleteForGood')}>
            <IconButton
              size="small"
              aria-label={t('bin.deleteBoardForGood', { name: board.name })}
              onClick={() => {
                purge.reset()
                setPurging(true)
              }}
            >
              <Icon icon={Trash} />
            </IconButton>
          </Tooltip>
          {purging && (
            <ConfirmDialog
              icon={Trash}
              labels={{
                title: t('bin.deleteBoardForGoodTitle', { name: board.name }),
                text: t('bin.deleteBoardForGoodText'),
                cancel: t('archive.cancel'),
                confirm: t('archive.deleteForGood')
              }}
              pending={purge.isPending || purge.isSuccess}
              error={purge.isError && t('archive.failed')}
              onCancel={() => {
                setPurging(false)
              }}
              onConfirm={() => {
                purge.mutate(board.id)
              }}
            />
          )}
        </>
      }
    />
  )
}
