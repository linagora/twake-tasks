import { Star, StarOutline } from '@linagora/twake-icons'
import { IconButton } from '@linagora/twake-mui'
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ReactElement
} from 'react'

import { Icon } from '@/ds/Icon'
import type { BoardSummary } from '@/domain/board'
import { useSetFavorite } from '@/ui/queries/boards'
import { useI18n } from '@/ui/i18n/useI18n'

interface StarFocus {
  press: (boardId: string | null) => void
  /** Whether this board's star was pressed with the focus, once. */
  take: (boardId: string) => boolean
}

/**
 * A list moves a starred board, and moving a node drops its focus: the star
 * takes it back once mounted in the other list.
 */
export const StarFocusContext = createContext<StarFocus | null>(null)

export function useStarFocus(): StarFocus {
  const [focus] = useState<StarFocus>(() => {
    let pressed: string | null = null
    return {
      press: boardId => {
        pressed = boardId
      },
      take: boardId => {
        if (pressed !== boardId) return false
        pressed = null
        return true
      }
    }
  })
  return focus
}

export function FavoriteButton({
  board,
  name
}: {
  board: Pick<BoardSummary, 'id' | 'favorite'>
  name: string
}): ReactElement {
  const { t } = useI18n()
  const setFavorite = useSetFavorite()
  const button = useRef<HTMLButtonElement>(null)
  const starFocus = use(StarFocusContext)

  useEffect(() => {
    if (starFocus?.take(board.id)) button.current?.focus()
  }, [starFocus, board.id, board.favorite])

  return (
    <IconButton
      ref={button}
      size="small"
      color={board.favorite ? 'warning' : 'default'}
      aria-label={t(board.favorite ? 'boards.unstar' : 'boards.star', {
        name
      })}
      onClick={() => {
        if (setFavorite.isPending) return
        starFocus?.press(
          document.activeElement === button.current ? board.id : null
        )
        setFavorite.mutate(
          { boardId: board.id, favorite: !board.favorite },
          {
            onError: () => {
              starFocus?.press(null)
            }
          }
        )
      }}
    >
      <Icon icon={board.favorite ? Star : StarOutline} size={16} />
    </IconButton>
  )
}
