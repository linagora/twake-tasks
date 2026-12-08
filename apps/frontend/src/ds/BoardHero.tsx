import {
  Box,
  keyframes,
  Skeleton,
  Typography,
  type Theme
} from '@linagora/twake-mui'
import {
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode
} from 'react'

import { COVER_WIDTH, SOLID_UNTIL, toned, useCoverTone } from '@/ds/coverTone'
import { CrumbHostContext, CrumbSlot, ScrollHostContext } from '@/ds/CrumbBar'
import { motion, MOTION_MS } from '@/ds/motion'
import { HEADER_ACTIONS, TITLE_FLEX } from '@/ds/PageHeader'
import { backdropOf } from '@/ds/Pictures'

const COLLAPSE_AFTER = 48
const EXPAND_BEFORE = 8
export const COLLAPSED_HEIGHT = 44

// The cover spans a phone's width, under the buttons too.
const onPhone = (style: ReturnType<typeof toned>) => (theme: Theme) => ({
  [theme.breakpoints.down('sm')]: style(theme)
})

const fadeIn = keyframes({ from: { opacity: 0 }, to: { opacity: 1 } })

/** Whether the page has scrolled past the header, which then collapses. */
function useCollapsed(): boolean {
  const host = use(ScrollHostContext)
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    if (!host) return
    const onScroll = () => {
      setCollapsed(
        was => host.scrollTop > (was ? EXPAND_BEFORE : COLLAPSE_AFTER)
      )
    }
    // A board can open on a page already scrolled.
    onScroll()
    host.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      host.removeEventListener('scroll', onScroll)
    }
  }, [host])
  return collapsed
}

/** The height of the expanded header, which the page keeps as room under it. */
function useExpandedHeight(
  hero: HTMLElement | null,
  collapsed: boolean
): number {
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    if (!hero || collapsed) return
    const measure = () => {
      setHeight(hero.offsetHeight)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(hero)
    return () => {
      observer.disconnect()
    }
  }, [hero, collapsed])
  return height
}

/**
 * The filter and the views move between the rows as the header collapses,
 * and mount again there: the one focused gets the focus back.
 */
function useFocusAcrossRows(
  hero: HTMLElement | null,
  collapsed: boolean
): Pick<HTMLAttributes<HTMLElement>, 'onFocus' | 'onBlur'> {
  const focused = useRef<string | null>(null)
  useLayoutEffect(() => {
    const label = focused.current
    if (!label || !hero || hero.contains(document.activeElement)) return
    hero
      .querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)
      ?.focus()
  }, [hero, collapsed])
  return {
    onFocus: event => {
      focused.current = event.target.getAttribute('aria-label')
    },
    // A button removed from the page blurs too, and stays remembered.
    onBlur: event => {
      const { target } = event
      queueMicrotask(() => {
        if (target.isConnected) focused.current = null
      })
    }
  }
}

/**
 * The cover once it can show, for it to fade in rather than pop: its loaded
 * picture, or its plain `#` color at once.
 */
function useLoaded(src: string | null): HTMLImageElement | string | null {
  const [loaded, setLoaded] = useState<{
    src: string
    image: HTMLImageElement
  } | null>(null)
  useEffect(() => {
    if (!src || src.startsWith('#')) return
    const image = new Image()
    image.onload = () => {
      setLoaded({ src, image })
    }
    image.src = src
    return () => {
      image.onload = null
    }
  }, [src])
  if (src?.startsWith('#')) return src
  return loaded?.src === src ? loaded.image : null
}

// The collapsed bar of a phone has room for the title and the filter alone.
function PhoneHidden({
  hidden,
  children
}: {
  hidden: boolean
  children: ReactNode
}): ReactElement {
  return (
    <Box sx={{ display: hidden ? { xs: 'none', sm: 'contents' } : 'contents' }}>
      {children}
    </Box>
  )
}

/**
 * A board's header: its cover on the left, fading out to the right, its title
 * and numbers over it, and the text dark or light to read over the cover. It
 * collapses into a bar while the page scrolls, and expands back at the top.
 */
export function BoardHero({
  picture,
  title,
  numbers,
  compact,
  people,
  share,
  filter,
  views,
  menu,
  phone = false
}: {
  picture: string | null
  title: ReactNode
  /**
   * A phone's layout, whose title brings the board's icon: the cover has no
   * thumbnail, the people sit beside the numbers, and the views have their own
   * row with the filter at the right.
   */
  phone?: boolean
  /** The numbers and the progress, under the title. */
  numbers?: ReactNode
  /** Beside the title once collapsed. */
  compact?: ReactNode
  people: ReactNode
  share: ReactNode
  filter: ReactNode
  views: ReactNode
  menu: ReactNode
}): ReactElement {
  // State, not a ref: the header mounts again once the frame's strip exists,
  // and the measure follows the new element.
  const [hero, setHero] = useState<HTMLDivElement | null>(null)
  const collapsed = useCollapsed()
  const expandedHeight = useExpandedHeight(hero, collapsed)
  const loaded = useLoaded(picture)
  const tone = useCoverTone(loaded, hero)
  const shownTone = collapsed ? null : tone
  const embedded = use(CrumbHostContext) === null
  const keepFocus = useFocusAcrossRows(hero, collapsed)
  const viewsFirst = phone && !collapsed
  const tools = (
    <Box sx={{ display: 'contents' }} {...keepFocus}>
      {!viewsFirst && filter}
      <PhoneHidden hidden={collapsed}>{views}</PhoneHidden>
      {viewsFirst && filter}
    </Box>
  )
  return (
    <>
      {!embedded && (
        <Box data-testid="board-hero-room" sx={{ height: expandedHeight }} />
      )}
      <CrumbSlot>
        <Box
          ref={setHero}
          data-testid="board-hero"
          data-own-height=""
          data-collapsed={collapsed}
          data-tone={shownTone ?? undefined}
          sx={{
            position: 'relative',
            flexBasis: '100%',
            minWidth: 0,
            // The frame's page has room at its top, under the strip; an embed none.
            ...(embedded && { mb: 1 }),
            // From the left edge of the content, where the picture starts.
            ...(picture && {
              flexBasis: { xs: 'calc(100% + 16px)', sm: 'calc(100% + 24px)' },
              ml: { xs: -2, sm: -3 },
              pl: { xs: 2, sm: 3 }
            })
          }}
        >
          {picture && (
            <Box
              data-testid="board-hero-cover"
              aria-hidden
              sx={theme => ({
                ...backdropOf(picture),
                position: 'absolute',
                inset: 0,
                right: 'auto',
                // A phone's title, numbers and buttons span its width: the
                // cover lies whole under them.
                width: { xs: '100%', sm: `${String(COVER_WIDTH * 100)}%` },
                maskImage: {
                  sm: `linear-gradient(to right, black ${String(SOLID_UNTIL * 100)}%, transparent)`
                },
                opacity: loaded && !collapsed ? 1 : 0,
                ...motion(theme, ['opacity'])
              })}
            />
          )}
          <Box
            sx={{
              position: 'relative',
              display: 'flex',
              flexWrap: collapsed ? 'nowrap' : 'wrap',
              alignItems: 'center',
              columnGap: 2,
              rowGap: 1,
              minHeight: collapsed ? COLLAPSED_HEIGHT : { xs: 56, md: 72 },
              py: collapsed ? 0 : 1
            }}
          >
            <Box
              sx={[
                {
                  flex: collapsed ? '1 1 auto' : TITLE_FLEX,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5
                },
                toned(shownTone)
              ]}
            >
              {picture && !phone && (
                <Box
                  data-testid="board-hero-thumbnail"
                  aria-hidden
                  sx={theme => ({
                    ...backdropOf(picture),
                    flex: 'none',
                    height: 28,
                    width: collapsed ? 28 : 0,
                    // Cancels the gap while it has no width.
                    mr: collapsed ? 0 : -1.5,
                    borderRadius: '8px',
                    opacity: collapsed ? 1 : 0,
                    ...motion(theme, ['width', 'margin', 'opacity'])
                  })}
                />
              )}
              <Box
                sx={{ flex: collapsed ? '0 1 auto' : '1 1 auto', minWidth: 0 }}
              >
                {title}
              </Box>
              {collapsed && compact && (
                <Box
                  sx={{
                    flex: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    animation: `${fadeIn} ${String(MOTION_MS)}ms`,
                    '@media (prefers-reduced-motion: reduce)': {
                      animation: 'none'
                    }
                  }}
                >
                  {compact}
                </Box>
              )}
            </Box>
            <Box
              sx={[
                {
                  ...HEADER_ACTIONS,
                  ...(collapsed && { flexWrap: 'nowrap', flexShrink: 0 })
                },
                onPhone(toned(shownTone))
              ]}
            >
              {collapsed && tools}
              {!viewsFirst && (
                <PhoneHidden hidden={collapsed}>{people}</PhoneHidden>
              )}
              <PhoneHidden hidden={collapsed}>{share}</PhoneHidden>
              {menu}
            </Box>
          </Box>
          {!collapsed && (
            <Box
              sx={{
                position: 'relative',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 2,
                rowGap: 1,
                pb: 1.5
              }}
            >
              <Box
                data-testid="board-hero-numbers"
                sx={[
                  {
                    flex: '1 1 auto',
                    minWidth: 0,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    columnGap: 2,
                    rowGap: 1
                  },
                  toned(shownTone)
                ]}
              >
                {numbers}
              </Box>
              {viewsFirst && (
                <Box
                  sx={[
                    { display: 'flex', alignItems: 'center', gap: 1.5 },
                    toned(shownTone)
                  ]}
                >
                  {people}
                </Box>
              )}
              <Box
                sx={[
                  {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    ml: 'auto',
                    ...(viewsFirst && {
                      flexBasis: '100%',
                      justifyContent: 'space-between'
                    })
                  },
                  onPhone(toned(shownTone))
                ]}
              >
                {tools}
              </Box>
            </Box>
          )}
        </Box>
      </CrumbSlot>
    </>
  )
}

const pill = (width: number | { xs: number; sm: number }, height = 40) => (
  <Skeleton
    variant="rounded"
    height={height}
    sx={{ width, borderRadius: 100 }}
  />
)

/**
 * A board's header while the board loads, as tall as once loaded, so that the
 * columns do not move.
 */
export function BoardHeroSkeleton({
  title,
  share,
  numbers,
  phone = false
}: {
  /** Omitted when not known yet, for a placeholder. */
  title?: ReactNode
  /** Whether a Share button will lead the buttons. */
  share: boolean
  /** Whether the board will show numbers: not when it has no tasks. */
  numbers: boolean
  /** As the loaded header's. */
  phone?: boolean
}): ReactElement {
  return (
    <BoardHero
      phone={phone}
      picture={null}
      title={title ?? <Skeleton width={240} sx={{ typography: 'h3' }} />}
      numbers={
        numbers && (
          <Typography variant="body2">
            <Skeleton width={280} sx={{ maxWidth: '100%' }} />
          </Typography>
        )
      }
      people={pill(120, 32)}
      share={share && pill({ xs: 40, sm: 118 })}
      filter={pill(200, 32)}
      views={null}
      menu={null}
    />
  )
}
