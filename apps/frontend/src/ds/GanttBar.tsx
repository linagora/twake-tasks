import { Box, ButtonBase } from '@linagora/twake-mui'
import type {
  KeyboardEvent,
  PointerEvent,
  ReactElement,
  ReactNode
} from 'react'

import { hueOf } from '@/ds/Columns'

export type GanttTone = 'neutral' | 'error' | 'done'

/** The range being drawn on a task's row. */
export function GanttGhost({
  left,
  width,
  children
}: {
  left: number
  width: number
  /** What the range covers, said inside it. */
  children?: ReactNode
}): ReactElement {
  return (
    <Box
      aria-hidden
      sx={{
        display: 'flex',
        alignItems: 'center',
        px: 1,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        typography: 'caption',
        color: 'primary.main',
        position: 'absolute',
        top: 6,
        bottom: 6,
        left,
        width,
        border: 2,
        borderStyle: 'dashed',
        borderColor: 'primary.main',
        borderRadius: 1.5,
        pointerEvents: 'none'
      }}
    >
      {children}
    </Box>
  )
}

/**
 * A task's span. Its middle moves it, its edges move its start or its end.
 * `outside` puts its content after it, when the bar is too short to hold it.
 */
export function GanttBar({
  left,
  width,
  tone,
  label,
  description,
  outside,
  stickAt,
  dragging,
  onClick,
  onKeyDown,
  onMovePointerDown,
  onStartPointerDown,
  onEndPointerDown,
  children
}: {
  left: number
  width: number
  tone: GanttTone
  label: string
  description?: string | undefined
  outside: boolean
  /** Where its content stays while the bar's start is scrolled away. */
  stickAt: number
  dragging: boolean
  onClick: () => void
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined
  onMovePointerDown?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  onStartPointerDown?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  onEndPointerDown?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  children: ReactNode
}): ReactElement {
  const handle = (
    side: 'start' | 'end',
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
  ) => (
    <Box
      aria-hidden
      className="GanttBar-handle"
      onPointerDown={event => {
        event.stopPropagation()
        onPointerDown(event)
      }}
      sx={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        [side === 'start' ? 'left' : 'right']: -3,
        width: 10,
        cursor: 'ew-resize',
        touchAction: 'none',
        zIndex: 1,
        '&::after': {
          content: '""',
          position: 'absolute',
          top: 7,
          bottom: 7,
          left: 4,
          width: 3,
          borderRadius: 2,
          bgcolor: 'primary.main',
          opacity: 0,
          transition: 'opacity 120ms'
        }
      }}
    />
  )
  return (
    <ButtonBase
      data-tone={tone}
      aria-label={label}
      aria-description={description}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={event => {
        if (event.button === 0 && onMovePointerDown) onMovePointerDown(event)
      }}
      sx={theme => {
        const tint =
          tone === 'error'
            ? theme.vars.palette.error.main
            : tone === 'done'
              ? theme.vars.palette.text.disabled
              : theme.vars.palette.primary.main
        return {
          position: 'absolute',
          zIndex: 1,
          top: 6,
          bottom: 6,
          left,
          width: Math.max(width, 6),
          justifyContent: 'flex-start',
          gap: 0.75,
          px: outside ? 0 : 1,
          overflow: 'visible',
          borderRadius: 1.5,
          borderLeft: `3px solid ${tint}`,
          bgcolor: theme.alpha(tint, dragging ? 0.3 : 0.16),
          color: tone === 'done' ? 'text.secondary' : 'text.primary',
          cursor: onMovePointerDown ? 'grab' : 'pointer',
          touchAction: onMovePointerDown ? 'none' : 'auto',
          boxShadow: dragging ? theme.shadows[4] : 'none',
          '&:hover': { bgcolor: theme.alpha(tint, 0.26) },
          '&:hover .GanttBar-handle::after': { opacity: 0.8 },
          '&:focus-visible': {
            outline: `2px solid ${theme.vars.palette.primary.main}`,
            outlineOffset: 2
          }
        }
      }}
    >
      {onStartPointerDown && handle('start', onStartPointerDown)}
      <Box
        component="span"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          minWidth: 0,
          overflow: 'hidden',
          typography: 'caption',
          position: 'sticky',
          left: stickAt,
          ...(outside && {
            position: 'absolute',
            left: '100%',
            ml: 1,
            overflow: 'visible',
            whiteSpace: 'nowrap',
            pointerEvents: 'none'
          }),
          ...(tone === 'done' && { textDecoration: 'line-through' })
        }}
      >
        {children}
      </Box>
      {onEndPointerDown && handle('end', onEndPointerDown)}
    </ButtonBase>
  )
}

/**
 * A task's deadline: a diamond centred on its day, red once the day is past.
 * It sits over the bar, which the pointer still reaches around it.
 */
export function GanttDeadline({
  center,
  label,
  passed
}: {
  /** The middle of its day, in pixels from the timeline's start. */
  center: number
  label: string
  passed: boolean
}): ReactElement {
  return (
    <Box
      component="span"
      role="img"
      aria-label={label}
      title={label}
      sx={{
        position: 'absolute',
        zIndex: 2,
        top: '50%',
        left: center - 6,
        width: 12,
        height: 12,
        mt: '-6px',
        transform: 'rotate(45deg)',
        borderRadius: 0.5,
        border: 2,
        borderColor: 'background.paper',
        bgcolor: passed ? 'error.main' : 'warning.main',
        pointerEvents: 'none'
      }}
    />
  )
}

/** A title that gives way first when a bar is short. */
export function GanttTitle({
  children
}: {
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="span"
      sx={{
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontWeight: 500
      }}
    >
      {children}
    </Box>
  )
}

/** A label as a dot of its colour, its name for screen readers. */
export function GanttDot({
  color,
  name
}: {
  color: string | null
  name: string
}): ReactElement {
  return (
    <Box
      component="span"
      role="img"
      aria-label={name}
      title={name}
      sx={{
        flexShrink: 0,
        width: 8,
        height: 8,
        borderRadius: '50%',
        bgcolor: color ?? `hsl(${String(hueOf(name))} 60% 50%)`
      }}
    />
  )
}
