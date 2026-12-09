import { Box, Typography } from '@linagora/twake-mui'
import type {
  CSSProperties,
  HTMLAttributes,
  PointerEvent,
  ReactElement,
  ReactNode,
  Ref
} from 'react'

import { GANTT_ROW, sticky } from '@/ds/Gantt'

export function GanttRow({
  labelWidth,
  label,
  hint,
  onTrackPointerDown,
  grip,
  ref,
  style,
  placeholder = false,
  children
}: {
  labelWidth: number
  label: ReactNode
  /** What a pointer on the empty row can do, shown on hover. */
  hint?: { text: string; always?: boolean } | undefined
  onTrackPointerDown?:
    ((event: PointerEvent<HTMLDivElement>) => void) | undefined
  /** The handle that moves the row among the others, before its name. */
  grip?: ReactNode
  ref?: Ref<HTMLElement>
  style?: CSSProperties | undefined
  /** The slot a dragged row leaves, faded as in Twake Drive. */
  placeholder?: boolean
  children?: ReactNode
}): ReactElement {
  return (
    <Box
      component="li"
      ref={ref}
      // eslint-disable-next-line no-restricted-syntax -- changes every frame of a drag; sx would mint a class per frame
      style={style}
      sx={{
        display: 'flex',
        height: GANTT_ROW,
        listStyle: 'none',
        borderBottom: 1,
        borderColor: 'divider',
        '&:hover .GanttRow-hint, &:hover .GanttRow-grip, & .GanttRow-grip:focus-visible':
          { opacity: 1 },
        ...(placeholder && { opacity: 0.5 })
      }}
    >
      <Box
        sx={{
          ...sticky(labelWidth),
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.5,
          pl: grip ? 0.25 : 1.5,
          minWidth: 0
        }}
      >
        {grip}
        {label}
      </Box>
      <Box
        data-gantt-track=""
        onPointerDown={onTrackPointerDown}
        sx={{
          position: 'relative',
          flex: 1,
          cursor: onTrackPointerDown ? 'crosshair' : 'default',
          touchAction: onTrackPointerDown ? 'pan-y' : 'auto'
        }}
      >
        {hint && (
          // Sticky, it stays at the start of the visible timeline without
          // drawing the row again on each scroll.
          <Typography
            className="GanttRow-hint"
            variant="caption"
            color="textSecondary"
            aria-hidden
            sx={{
              position: 'sticky',
              left: labelWidth + 8,
              display: 'inline-block',
              lineHeight: `${String(GANTT_ROW)}px`,
              pl: 1,
              opacity: hint.always ? 1 : 0,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              transition: 'opacity 120ms'
            }}
          >
            {hint.text}
          </Typography>
        )}
        {children}
      </Box>
    </Box>
  )
}

/**
 * The handle a row is picked up by, shown on hover or focus. Space or Enter
 * picks it up from the keyboard, the arrows move it, as a card on a board.
 */
export function GanttGrip({
  label,
  ref,
  ...rest
}: HTMLAttributes<HTMLElement> & {
  label: string
  ref?: Ref<HTMLElement>
}): ReactElement {
  return (
    <Box
      {...rest}
      ref={ref}
      className="GanttRow-grip"
      aria-label={label}
      title={label}
      sx={{
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 16,
        height: 24,
        borderRadius: 1,
        color: 'text.secondary',
        cursor: 'grab',
        touchAction: 'none',
        opacity: 0,
        transition: 'opacity 120ms',
        '&:focus-visible': { outline: 2, outlineColor: 'primary.main' },
        '@media (hover: none)': { opacity: 1 }
      }}
    >
      <svg
        viewBox="0 0 8 14"
        width={8}
        height={14}
        fill="currentColor"
        aria-hidden
      >
        <circle cx="2" cy="2" r="1.25" />
        <circle cx="6" cy="2" r="1.25" />
        <circle cx="2" cy="7" r="1.25" />
        <circle cx="6" cy="7" r="1.25" />
        <circle cx="2" cy="12" r="1.25" />
        <circle cx="6" cy="12" r="1.25" />
      </svg>
    </Box>
  )
}
