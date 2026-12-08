import { Restore, Trash } from '@linagora/twake-icons'
import { Button } from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { ConfirmDialog } from '@/ds/ConfirmDialog'
import { Icon } from '@/ds/Icon'
import { isArchivable, type BoardSummary } from '@/domain/board'
import { useDeleteBoards, useUnarchiveBoards } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'

type Asking = 'restore' | 'delete'

/** Restores, or moves to the Bin, every archived board the person administers. */
export function ArchivesActions({
  archived
}: {
  archived: BoardSummary[]
}): ReactElement | null {
  const { t } = useI18n()
  const [asking, setAsking] = useState<Asking | null>(null)
  const restore = useUnarchiveBoards()
  const remove = useDeleteBoards()
  const ids = archived.filter(isArchivable).map(board => board.id)
  if (ids.length === 0) return null
  const change = asking === 'restore' ? restore : remove

  return (
    <>
      <Button
        variant="secondary"
        startIcon={<Icon icon={Restore} />}
        onClick={() => {
          restore.reset()
          setAsking('restore')
        }}
      >
        {t('archive.restoreAll')}
      </Button>
      <Button
        variant="secondary"
        color="error"
        startIcon={<Icon icon={Trash} />}
        onClick={() => {
          remove.reset()
          setAsking('delete')
        }}
      >
        {t('archive.deleteAll')}
      </Button>
      {asking && (
        <ConfirmDialog
          icon={asking === 'restore' ? Restore : Trash}
          tone={asking === 'restore' ? 'primary' : 'error'}
          labels={{
            title: t(
              asking === 'restore'
                ? 'archive.restoreAllTitle'
                : 'archive.deleteAllTitle'
            ),
            text: t(
              asking === 'restore'
                ? 'archive.restoreAllText'
                : 'archive.deleteAllText',
              { smart_count: ids.length }
            ),
            cancel: t('archive.cancel'),
            confirm: t(
              asking === 'restore' ? 'archive.restoreAll' : 'archive.deleteAll'
            )
          }}
          pending={change.isPending}
          error={change.isError && t('archive.failed')}
          onCancel={() => {
            setAsking(null)
          }}
          onConfirm={() => {
            change.mutate(ids, {
              onSuccess: () => {
                setAsking(null)
              }
            })
          }}
        />
      )}
    </>
  )
}
