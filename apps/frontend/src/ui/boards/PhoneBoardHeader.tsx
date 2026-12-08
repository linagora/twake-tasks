import { Left, Magnifier } from '@linagora/twake-icons'
import {
  IconButton,
  Skeleton,
  Tooltip,
  useMediaQuery,
  useTheme
} from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'
import { Link as RouterLink } from 'react-router'

import { BoardIcon, BoardIconSkeleton } from '@/ds/BoardIcon'
import { Icon } from '@/ds/Icon'
import { PhoneTitle } from '@/ds/PhoneTitle'
import type { Board, BoardSummary } from '@/domain/board'
import { useBoardBackground } from '@/ui/boards/Backgrounds'
import { useBoardName, useBoardSubtitle } from '@/ui/boards/BoardsScreen'
import type { Origin } from '@/ui/boards/Crumbs'
import { FavoriteButton } from '@/ui/boards/FavoriteButton'
import { useBoards } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'

type TitledBoard = Board | BoardSummary

/**
 * Whether the board header takes a phone's layout. An embed keeps its own, as
 * does a board without a breadcrumb.
 */
export function usePhoneBoardLayout(back: boolean, embed: boolean): boolean {
  return useMediaQuery(useTheme().breakpoints.down('sm')) && back && !embed
}

export function PhoneBoardTitle({
  board,
  origin,
  title,
  renaming
}: {
  /** Null while the board's name is not known yet. */
  board: TitledBoard | null
  origin: Origin
  title: ReactNode
  renaming: boolean
}): ReactElement {
  const { t } = useI18n()
  const back = (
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
  )
  return board ? (
    <KnownTitle
      board={board}
      back={back}
      title={title}
      heading={!renaming}
      label={t('page.breadcrumb')}
    />
  ) : (
    <PhoneTitle
      label={t('page.breadcrumb')}
      back={back}
      icon={<BoardIconSkeleton />}
      title={title}
      heading
    />
  )
}

function KnownTitle({
  board,
  back,
  title,
  heading,
  label
}: {
  board: TitledBoard
  back: ReactNode
  title: ReactNode
  heading: boolean
  label: string
}): ReactElement {
  return (
    <PhoneTitle
      label={label}
      back={back}
      icon={
        <BoardIcon
          name={useBoardName()(board)}
          icon={board.icon}
          cover={useBoardBackground(board)}
        />
      }
      title={title}
      subtitle={useBoardSubtitle(board)}
      heading={heading}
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
  // Only the boards list knows the star: its place is held until it loads.
  const boards = useBoards()
  const summary = boards.data?.find(each => each.id === board.id)
  return (
    <>
      {summary ? (
        <FavoriteButton board={summary} name={name} />
      ) : (
        boards.isPending && (
          <Skeleton
            data-testid="board-star-placeholder"
            variant="circular"
            width={30}
            height={30}
          />
        )
      )}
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
