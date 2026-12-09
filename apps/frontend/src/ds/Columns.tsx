import { Cross } from '@linagora/twake-icons'
import {
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Skeleton,
  styled,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import {
  useId,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEventHandler,
  type ReactElement,
  type ReactNode,
  type Ref
} from 'react'

import { useContrast } from '@/ds/contrast'
import { Highlight } from '@/ds/Highlight'
import { Icon } from '@/ds/Icon'

export function Columns({ children }: { children: ReactNode }): ReactElement {
  const { high } = useContrast()
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 2,
        overflowX: 'auto',
        // Room for a focus ring at either end, which the scroll would cut.
        px: high ? 1 : 0.5,
        mx: high ? -1 : -0.5,
        pb: 2
      }}
    >
      {children}
    </Box>
  )
}

const COLUMN_RADIUS = '12px'

export function EmptyColumn({ label }: { label: string }): ReactElement {
  return (
    <Typography
      role="status"
      variant="body2"
      color="textSecondary"
      sx={{
        py: 3,
        textAlign: 'center',
        border: '1px dashed',
        borderColor: 'divider',
        borderRadius: 1.5
      }}
    >
      {label}
    </Typography>
  )
}

export function ColumnsSkeleton({ label }: { label: string }): ReactElement {
  return (
    <Box role="progressbar" aria-label={label}>
      <Columns>
        {[3, 2, 1].map(cards => (
          <Box
            key={cards}
            sx={{
              flex: '0 0 18rem',
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
              p: 1.5,
              borderRadius: COLUMN_RADIUS,
              bgcolor: 'background.default'
            }}
          >
            <Skeleton variant="text" width="40%" />
            {Array.from({ length: cards }, (_, index) => (
              <Skeleton
                key={index}
                variant="rounded"
                height={88}
                sx={{ bgcolor: 'background.paper' }}
              />
            ))}
          </Box>
        ))}
      </Columns>
    </Box>
  )
}

export interface ColumnProps {
  title: string
  /** What the header counts or sums; nothing shows for null. */
  count: ReactNode
  actions?: ReactNode
  children: ReactNode
}

export function Column({
  title,
  count,
  actions,
  children,
  ref,
  highlighted = false,
  handle,
  grab,
  drag = 'none',
  style
}: ColumnProps & {
  ref?: Ref<HTMLElement>
  highlighted?: boolean
  /** Spread on the title, the keyboard's way to pick the column up to reorder it. */
  handle?: HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> }
  /** Spread on the header, the pointer's way to pick the column up. */
  grab?: HTMLAttributes<HTMLElement>
  /** `placeholder` is the slot a dragged column leaves, `lifted` the column under the pointer. */
  drag?: 'none' | 'placeholder' | 'lifted'
  style?: CSSProperties
}): ReactElement {
  const titleId = useId()
  return (
    <Box
      ref={ref}
      component="section"
      aria-labelledby={titleId}
      // eslint-disable-next-line no-restricted-syntax -- a drag's transform, every frame
      style={style}
      sx={theme => ({
        flex: '0 0 18rem',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        p: 1.5,
        borderRadius: COLUMN_RADIUS,
        bgcolor: highlighted
          ? theme.alpha(theme.vars.palette.primary.main, 0.08)
          : 'background.default',
        transition: 'background-color 120ms',
        ...(drag === 'placeholder' && { opacity: 0.4 }),
        ...(drag === 'lifted' && { boxShadow: theme.vars.shadows[8] })
      })}
    >
      <Box
        {...grab}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          ...(handle && { cursor: 'grab' })
        }}
      >
        <Typography
          id={titleId}
          variant="subtitle1"
          component="h2"
          // Otherwise the heading takes the handle's name, count included.
          aria-label={handle ? title : undefined}
          sx={{ overflowWrap: 'anywhere' }}
        >
          {handle ? (
            <Box
              component="span"
              {...handle}
              sx={theme => ({
                borderRadius: 1,
                '&:focus-visible': {
                  outline: `2px solid ${theme.vars.palette.primary.main}`,
                  outlineOffset: '4px'
                }
              })}
            >
              {title}
            </Box>
          ) : (
            title
          )}
        </Typography>
        {count !== null && (
          <Typography
            variant="caption"
            color="textSecondary"
            aria-hidden={handle ? true : undefined}
            // A total keeps its amount and unit together beside a long name.
            sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            {count}
          </Typography>
        )}
        {actions}
      </Box>
      {children}
    </Box>
  )
}

export const ColumnAddButton = styled(Button)(({ theme }) => ({
  justifyContent: 'flex-start',
  fontSize: theme.typography.body2.fontSize,
  color: theme.vars.palette.text.secondary,
  '&:hover': { color: theme.vars.palette.text.primary }
}))

export const NewColumnButton = styled(ColumnAddButton)(({ theme }) => ({
  flex: '0 0 12rem',
  height: 48,
  border: `1px dashed ${theme.vars.palette.divider}`,
  borderRadius: theme.spacing(1)
}))

export interface CardProps {
  label: string
  menu?: ReactNode
  children: ReactNode
  /** The task just created, standing out as a selected one. */
  highlighted?: boolean
  /** Picked to change along with other tasks. */
  selected?: boolean
  // Capture phase: the drag sensor owns the card's own onKeyDown.
  onKeyDownCapture?: KeyboardEventHandler<HTMLElement>
}

// The menu shows on hover or focus; touch screens always show it.
export function Card({
  label,
  menu,
  children,
  ref,
  drag = 'none',
  highlighted = false,
  selected = false,
  ...rest
}: CardProps &
  HTMLAttributes<HTMLElement> & {
    ref?: Ref<HTMLElement>
    /** `placeholder` is the slot a dragged card leaves, `lifted` the card under the pointer. */
    drag?: 'none' | 'placeholder' | 'lifted'
  }): ReactElement {
  return (
    <Box
      {...rest}
      ref={ref}
      component="article"
      aria-label={label}
      data-new-task={highlighted ? '' : undefined}
      sx={theme => ({
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        p: 1.5,
        overflowWrap: 'anywhere',
        borderRadius: '10px',
        bgcolor: 'background.paper',
        border: 1,
        borderColor: 'divider',
        // A board can hold hundreds of cards: the ones off screen are not painted on every scroll or hover frame.
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto 96px',
        transition: 'box-shadow 120ms, border-color 120ms',
        '&:hover': { boxShadow: 2, borderColor: 'transparent' },
        '&:focus-visible': {
          outline: `2px solid ${theme.vars.palette.primary.main}`,
          outlineOffset: 2
        },
        ...((highlighted || selected) && {
          bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.08),
          borderColor: 'primary.main',
          '&:hover': { boxShadow: 2 }
        }),
        ...(drag === 'placeholder' && {
          opacity: 0.4,
          '&:hover': {}
        }),
        ...(drag === 'lifted' && {
          cursor: 'grabbing',
          boxShadow: 8,
          borderColor: 'transparent',
          rotate: '2deg'
        }),
        '& > [data-card-menu]': {
          opacity: 0,
          transition: 'opacity 120ms',
          zIndex: 1
        },
        '&:hover > [data-card-menu], &:focus-within > [data-card-menu], & > [data-card-menu]:has([aria-expanded="true"])':
          { opacity: 1 },
        '@media (hover: none)': { '& > [data-card-menu]': { opacity: 1 } }
      })}
    >
      {menu && (
        <Box
          data-card-menu=""
          sx={{
            position: 'absolute',
            top: 4,
            right: 4,
            bgcolor: 'background.paper',
            borderRadius: '50%'
          }}
        >
          {menu}
        </Box>
      )}
      {children}
    </Box>
  )
}

export interface KeySelect {
  label: string
  checked: boolean
  /** `range` when Shift was held. */
  onToggle: (range: boolean) => void
  /** Shows the box on every task, not only the hovered one. */
  selecting: boolean
}

/**
 * The task's key, which gives its place to a check box while the card or row
 * is hovered or focused, or while `selecting`. The box sits above the title's
 * link, which covers the card.
 */
export function SelectableKey({
  taskKey,
  select
}: {
  taskKey: string
  select?: KeySelect | undefined
}): ReactElement {
  const key = (
    <Typography variant="caption" color="textSecondary" noWrap>
      {taskKey}
    </Typography>
  )
  if (!select) return key
  const shown = {
    '& > [data-select]': { opacity: 1 },
    '& > [data-key]': { opacity: 0 }
  }
  return (
    <Box
      sx={{
        display: 'inline-grid',
        alignItems: 'center',
        justifyItems: 'start',
        '& > *': { gridArea: '1 / 1', transition: 'opacity 120ms' },
        '& > [data-select]': { opacity: 0, position: 'relative', zIndex: 1 },
        '@media (hover: hover)': {
          ':is(article, li):is(:hover, :focus-within) > * > &, :is(article, li):is(:hover, :focus-within) > &':
            shown
        },
        '&:focus-within': shown,
        ...(select.selecting && shown)
      }}
    >
      <Box component="span" data-key="" sx={{ display: 'flex' }}>
        {key}
      </Box>
      <Box component="span" data-select="" sx={{ display: 'flex' }}>
        <Checkbox
          size="small"
          checked={select.checked}
          onChange={event => {
            const click = event.nativeEvent
            select.onToggle('shiftKey' in click && click.shiftKey === true)
          }}
          slotProps={{ input: { 'aria-label': select.label } }}
          sx={{ p: 0 }}
        />
      </Box>
    </Box>
  )
}

export function CardTitle({
  done = false,
  children
}: {
  done?: boolean
  children: ReactNode
}): ReactElement {
  return (
    <Box
      sx={{
        fontWeight: 500,
        display: '-webkit-box',
        WebkitLineClamp: 3,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        '& > *': { fontWeight: 'inherit' },
        // Stretches the title button or link over the whole card, so a click anywhere on it opens the task.
        '& > :is(button, a)': {
          position: 'static',
          ...(done && { textDecoration: 'line-through' })
        },
        '& > :is(button, a)::after': {
          content: '""',
          position: 'absolute',
          inset: 0
        }
      }}
    >
      {children}
    </Box>
  )
}

/** A card being dragged, or carried along in a dragged column (`none`). */
export function CardDragPreview({
  taskKey,
  title,
  drag = 'lifted'
}: {
  taskKey: string
  title: string
  drag?: 'lifted' | 'none'
}): ReactElement {
  return (
    <Card label={`${taskKey} ${title}`} drag={drag}>
      <Typography variant="caption" color="textSecondary">
        {taskKey}
      </Typography>
      <CardTitle>{title}</CardTitle>
    </Card>
  )
}

export function Meta({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 0.75
      }}
    >
      {children}
    </Box>
  )
}

type Tone = 'neutral' | 'error' | 'warning' | 'info' | 'success'

// A compact icon and text pill for a card's facts (due date, counts).
export function MetaChip({
  icon,
  tone = 'neutral',
  label,
  children
}: {
  icon: ReactNode
  tone?: Tone
  label: string
  children?: ReactNode
}): ReactElement {
  return (
    <Box
      component="span"
      aria-label={label}
      role="img"
      sx={theme => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        height: 22,
        px: 0.75,
        borderRadius: 1,
        typography: 'caption',
        fontWeight: 500,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color:
          tone === 'neutral'
            ? theme.vars.palette.text.secondary
            : theme.vars.palette[tone].main,
        bgcolor:
          tone === 'neutral'
            ? 'transparent'
            : theme.alpha(theme.vars.palette[tone].main, 0.12),
        '& svg': { width: 12, height: 12, flexShrink: 0 }
      })}
    >
      {icon}
      {children && <span aria-hidden>{children}</span>}
    </Box>
  )
}

export function hueOf(name: string): number {
  let hash = 7
  for (let index = 0; index < name.length; index++) {
    hash = (hash * 31 + name.charCodeAt(index)) % 360
  }
  return hash
}

// A label without a picked colour gets a stable hue from its name.
export function LabelChip({
  name,
  color = null,
  highlight = '',
  remove
}: {
  name: string
  color?: string | null | undefined
  highlight?: string
  remove?: ChipRemoval | undefined
}): ReactElement {
  const hue = hueOf(name)
  const { high } = useContrast()
  return (
    <Box
      component="span"
      sx={theme => ({
        ...(high
          ? {
              // The text on the page's ground; the colour in a ring and a dot
              '--tint': color ?? `hsl(${String(hue)} 60% 45%)`,
              ...(color === null &&
                theme.applyStyles('dark', {
                  '--tint': `hsl(${String(hue)} 70% 70%)`
                })),
              color: 'text.primary',
              bgcolor: 'background.paper',
              border: '2px solid var(--tint)',
              gap: 0.5,
              '&::before': {
                content: '""',
                flexShrink: 0,
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: 'var(--tint)'
              }
            }
          : color === null
            ? {
                color: `hsl(${String(hue)} 60% 32%)`,
                bgcolor: `hsl(${String(hue)} 75% 93%)`,
                ...theme.applyStyles('dark', {
                  color: `hsl(${String(hue)} 70% 78%)`,
                  bgcolor: `hsl(${String(hue)} 40% 24%)`
                })
              }
            : { color: theme.palette.getContrastText(color), bgcolor: color }),
        display: 'inline-flex',
        alignItems: 'center',
        height: 20,
        px: 1,
        borderRadius: 10,
        typography: 'caption',
        fontWeight: 500,
        lineHeight: 1,
        maxWidth: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        ...(remove && { pr: 0.25, gap: 0.25 })
      })}
    >
      {/* An inline-flex box puts no ellipsis on its own text. */}
      <Box
        component="span"
        sx={{ overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
      >
        <Highlight text={name} query={highlight} />
      </Box>
      {remove && <ChipRemove {...remove} size={16} />}
    </Box>
  )
}

export function AvatarStack({
  size = 24,
  children
}: {
  size?: number
  children: ReactNode
}): ReactElement {
  return (
    <Box
      sx={theme => ({
        display: 'flex',
        ml: 'auto',
        // A thin ring in the divider tint, not a solid one in a surface
        // color, reads on any ground: a card, a cover, a frosted bar.
        '& > .MuiAvatar-root': {
          border: 0,
          boxShadow: `0 0 0 1px ${theme.vars.palette.divider}`,
          fontSize: 0.45 * size,
          letterSpacing: 0
        },
        // Solid, so the avatar it overlaps does not show through the tint.
        '& > [data-count]': {
          color: 'text.secondary',
          bgcolor: 'background.paper',
          backgroundImage: `linear-gradient(${theme.vars.palette.action.selected}, ${theme.vars.palette.action.selected})`
        },
        '& > * + *': { ml: -0.5 }
      })}
    >
      {children}
    </Box>
  )
}

export function Checklist({
  label,
  children
}: {
  label?: string
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{ listStyle: 'none', m: 0, pl: 1 }}
    >
      {children}
    </Box>
  )
}

export function Row({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{children}</Box>
  )
}

interface ChipRemoval {
  label: string
  onClick: () => void
  disabled?: boolean
}

function ChipRemove({
  label,
  onClick,
  disabled = false,
  size
}: ChipRemoval & { size: number }): ReactElement {
  return (
    <ButtonBase
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      sx={{
        width: size,
        height: size,
        flex: 'none',
        borderRadius: '50%',
        color: 'inherit',
        opacity: 0.75,
        '&:hover, &:focus-visible': { opacity: 1, bgcolor: 'action.selected' }
      }}
    >
      <Icon icon={Cross} size={8} />
    </ButtonBase>
  )
}

export function PersonChip({
  avatar,
  name,
  remove
}: {
  avatar: ReactNode
  name: string
  remove?: ChipRemoval | undefined
}): ReactElement {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        height: 28,
        maxWidth: '100%',
        pl: 0.25,
        pr: remove ? 0.5 : 1.25,
        borderRadius: 14,
        bgcolor: 'action.hover',
        typography: 'body2',
        whiteSpace: 'nowrap'
      }}
    >
      {avatar}
      <Tooltip title={name}>
        <Box
          component="span"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
        >
          {name}
        </Box>
      </Tooltip>
      {remove && <ChipRemove {...remove} size={18} />}
    </Box>
  )
}
