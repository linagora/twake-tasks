import { Bottom, Plus, Right } from '@linagora/twake-icons'
import {
  Box,
  ButtonBase,
  IconButton,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import type { ReactElement, ReactNode, Ref, RefObject, UIEvent } from 'react'

import { Icon } from '@/ds/Icon'
import { ROOM_TO_BOTTOM, useRoomToBottom } from '@/ds/useRoomToBottom'

/** The height of a task's row. */
export const GANTT_ROW = 40

/** A piece of the timeline, in pixels from its first day. */
export interface GanttStretch {
  key: string
  left: number
  width: number
  label?: string
  /** Today's day or week, marked in the header. */
  today?: boolean
}

/**
 * Scrolls both ways: the header stays on top, the names of the tasks on the
 * start side, while the timeline passes under them.
 */
export function GanttFrame({
  label,
  labelWidth,
  trackWidth,
  scrollRef,
  onScroll,
  header,
  grid,
  children
}: {
  label: string
  labelWidth: number
  trackWidth: number
  scrollRef: RefObject<HTMLDivElement | null>
  onScroll: (event: UIEvent<HTMLDivElement>) => void
  header: ReactNode
  grid: ReactNode
  children: ReactNode
}): ReactElement {
  useRoomToBottom(scrollRef)
  return (
    <Box
      ref={scrollRef}
      role="region"
      aria-label={label}
      tabIndex={-1}
      onScroll={onScroll}
      sx={{
        overflow: 'auto',
        // Down to the bottom of the page, whatever the header above it holds:
        // the page itself never scrolls too. An embed keeps a fixed guess.
        maxHeight: `var(${ROOM_TO_BOTTOM}, calc(100dvh - 308px))`,
        minHeight: 320,
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        bgcolor: 'background.paper',
        overscrollBehaviorX: 'contain'
      }}
    >
      <Box sx={{ position: 'relative', width: labelWidth + trackWidth }}>
        {header}
        <Box sx={{ position: 'relative' }}>
          <Box
            aria-hidden
            sx={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: labelWidth,
              width: trackWidth,
              pointerEvents: 'none'
            }}
          >
            {grid}
          </Box>
          {children}
        </Box>
      </Box>
    </Box>
  )
}

/** The names' column, which stays on the start side while the timeline scrolls. */
export const sticky = (labelWidth: number) => ({
  position: 'sticky',
  left: 0,
  zIndex: 2,
  flexShrink: 0,
  width: labelWidth,
  bgcolor: 'background.paper',
  borderRight: 1,
  borderColor: 'divider'
})

export function GanttHeader({
  labelWidth,
  corner,
  groups,
  ticks
}: {
  labelWidth: number
  corner: string
  groups: GanttStretch[]
  ticks: GanttStretch[]
}): ReactElement {
  const row = (stretches: GanttStretch[], small: boolean) => (
    <Box sx={{ position: 'relative', height: 24 }}>
      {stretches.map(stretch => (
        <Box
          key={stretch.key}
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: stretch.left,
            width: stretch.width,
            display: 'flex',
            alignItems: 'center',
            justifyContent: small ? 'center' : 'flex-start',
            px: small ? 0 : 1,
            borderLeft: 1,
            borderColor: 'divider',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            typography: 'caption',
            textTransform: small ? 'none' : 'capitalize',
            fontWeight: small ? 400 : 500,
            color: stretch.today ? 'primary.main' : 'text.secondary',
            ...(stretch.today && { fontWeight: 700 })
          }}
        >
          {stretch.label}
        </Box>
      ))}
    </Box>
  )
  return (
    <Box
      sx={{
        position: 'sticky',
        top: 0,
        zIndex: 3,
        display: 'flex',
        bgcolor: 'background.paper',
        borderBottom: 1,
        borderColor: 'divider'
      }}
    >
      <Box
        sx={{
          ...sticky(labelWidth),
          zIndex: 4,
          display: 'flex',
          alignItems: 'flex-end',
          px: 1.5,
          pb: 0.5,
          typography: 'caption',
          color: 'text.secondary'
        }}
      >
        {corner}
      </Box>
      <Box sx={{ flex: 1 }}>
        {row(groups, false)}
        <Box sx={{ borderTop: 1, borderColor: 'divider' }}>
          {row(ticks, true)}
        </Box>
      </Box>
    </Box>
  )
}

/** Weekends shaded, months ruled, and today's line. */
export function GanttGrid({
  shades,
  lines,
  today
}: {
  shades: GanttStretch[]
  lines: GanttStretch[]
  today: number | null
}): ReactElement {
  return (
    <>
      {shades.map(shade => (
        <Box
          key={shade.key}
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: shade.left,
            width: shade.width,
            bgcolor: 'action.hover'
          }}
        />
      ))}
      {lines.map(line => (
        <Box
          key={line.key}
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: line.left,
            borderLeft: 1,
            borderColor: 'divider'
          }}
        />
      ))}
      {today !== null && (
        <Box
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: today,
            width: 2,
            ml: '-1px',
            bgcolor: 'primary.main',
            opacity: 0.6
          }}
        />
      )}
    </>
  )
}

export function GanttSection({
  labelWidth,
  label,
  count,
  expanded,
  onToggle,
  add,
  ref,
  highlighted = false,
  children
}: {
  labelWidth: number
  label: string
  count: number | string
  expanded: boolean
  onToggle: () => void
  /** Adds a task to the column, from a button at the end of its title. */
  add?: { label: string; onAdd: () => void } | undefined
  ref?: Ref<HTMLElement>
  /** A task dragged over the column, which it would land in. */
  highlighted?: boolean
  children: ReactNode
}): ReactElement {
  return (
    <Box component="section" aria-label={label} ref={ref}>
      <Box
        sx={theme => ({
          position: 'relative',
          zIndex: 1,
          display: 'flex',
          height: 36,
          borderBottom: 1,
          borderColor: 'divider',
          // Solid, so the weekends of the timeline do not show through.
          bgcolor: 'background.paper',
          backgroundImage: `linear-gradient(${theme.vars.palette.action.hover}, ${theme.vars.palette.action.hover})`,
          ...(highlighted && {
            backgroundImage: `linear-gradient(${theme.alpha(theme.vars.palette.primary.main, 0.16)}, ${theme.alpha(theme.vars.palette.primary.main, 0.16)})`
          })
        })}
      >
        <Box
          sx={{
            ...sticky(labelWidth),
            bgcolor: 'transparent',
            borderRight: 0,
            display: 'flex',
            alignItems: 'center',
            pr: 0.5
          }}
        >
          <ButtonBase
            aria-expanded={expanded}
            onClick={onToggle}
            sx={{
              flex: 1,
              minWidth: 0,
              alignSelf: 'stretch',
              justifyContent: 'flex-start',
              gap: 1,
              px: 1.5,
              '&:focus-visible': { outline: 2, outlineColor: 'primary.main' }
            }}
          >
            <Icon icon={expanded ? Bottom : Right} size={12} />
            <Typography variant="subtitle2" component="h3" noWrap>
              {label}
            </Typography>
            <Typography variant="caption" color="textSecondary">
              {count}
            </Typography>
          </ButtonBase>
          {add && (
            <Tooltip disableInteractive title={add.label}>
              <IconButton
                size="small"
                aria-label={add.label}
                onClick={add.onAdd}
              >
                <Icon icon={Plus} size={14} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>
      {expanded && (
        <Box component="ul" aria-label={label} sx={{ m: 0, p: 0 }}>
          {children}
        </Box>
      )}
    </Box>
  )
}
