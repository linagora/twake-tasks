import { Left, Magnifier } from '@linagora/twake-icons'
import { IconButton, Tooltip } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'
import { Link as RouterLink } from 'react-router'

import { BoardIcon } from '@/ds/BoardIcon'
import { Icon } from '@/ds/Icon'
import { PhoneTitle } from '@/ds/PhoneTitle'
import type { Board } from '@/domain/board'
import { useBoardBackground } from '@/ui/boards/Backgrounds'
import { useBoardName, useBoardSubtitle } from '@/ui/boards/BoardsScreen'
import type { Origin } from '@/ui/boards/Crumbs'
import { FavoriteButton } from '@/ui/boards/FavoriteButton'
import { useBoards } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'

/** Back to where the board was opened from, its icon, its name and project. */
export function PhoneBoardTitle({
  board,
  origin,
  title,
  renaming
}: {
  board: Board
  origin: Origin
  title: ReactNode
  renaming: boolean
}): ReactElement {
  const name = useBoardName()(board)
  return (
    <PhoneTitle
      back={
        <Tooltip title={origin.label}>
          <IconButton
            component={RouterLink}
            to={origin.to}
            relative={origin.relative ? 'path' : 'route'}
            size="small"
            color="inherit"
            aria-label={origin.label}
          >
            <Icon icon={Left} />
          </IconButton>
        </Tooltip>
      }
      icon={<BoardIcon name={name} cover={useBoardBackground(board)} />}
      title={title}
      subtitle={useBoardSubtitle(board)}
      heading={!renaming}
    />
  )
}

/** The star and the search, before Share. */
export function PhoneBoardActions({
  board,
  searchable,
  onSearch
}: {
  board: Board
  searchable: boolean
  onSearch: () => void
}): ReactElement {
  const { t } = useI18n()
  const name = useBoardName()(board)
  const summary = useBoards().data?.find(each => each.id === board.id)
  return (
    <>
      {summary && <FavoriteButton board={summary} name={name} />}
      <Tooltip title={t('board.search')}>
        <span>
          <IconButton
            size="small"
            aria-label={t('board.search')}
            disabled={!searchable}
            onClick={onSearch}
          >
            <Icon icon={Magnifier} />
          </IconButton>
        </span>
      </Tooltip>
    </>
  )
}
