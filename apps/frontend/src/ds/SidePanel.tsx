import { Check, Narrow } from '@linagora/twake-icons'
import {
  Box,
  Button,
  Drawer,
  IconButton,
  InputBase,
  MenuItem,
  Select,
  styled,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
  type Theme
} from '@linagora/twake-mui'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
  type SVGProps
} from 'react'
import { createPortal } from 'react-dom'

import { CRUMB_BAR } from '@/ds/CrumbBar'
import { Icon, type IconProps } from '@/ds/Icon'

function inField(element: Element | null): boolean {
  return element?.matches('input, textarea, [contenteditable]') ?? false
}

// In a field, Escape only leaves it (the field's own handler may already have
// moved the focus); the next Escape closes the panel. Stopping it here keeps a
// sub-task's Escape from closing its parent's panel.
function closeOnEscape(
  event: ReactKeyboardEvent<HTMLElement>,
  onClose: () => void
): void {
  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
  event.stopPropagation()
  const target = event.target instanceof Element ? event.target : null
  if (!inField(target)) {
    onClose()
    return
  }
  const now = document.activeElement
  if (now === target || now === null || now === document.body)
    event.currentTarget.focus()
}

/**
 * Where a task opens: the frame under the top bar and beside the sidebar,
 * which stay in reach. Without it, as in an embed, the task opens in a drawer.
 */
export const PanelHostContext = createContext<HTMLElement | null>(null)

// The drawer does this itself: the panel takes the focus, and gives it back
// on close to where it was, so a parent's Escape works again after its
// sub-task closes.
function useFocusWhileOpen(
  host: HTMLElement | null
): RefObject<HTMLElement | null> {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!host) return
    const opener = document.activeElement
    const panel = ref.current
    panel?.focus()
    return () => {
      // Another task clicked beside a peek has the focus, and opens there.
      const now = document.activeElement
      if (now && now !== document.body && !panel?.contains(now)) return
      // Safari focuses no button on click: the panel under it, if any, then.
      const back =
        opener instanceof HTMLElement && opener !== document.body
          ? opener
          : host.lastElementChild
      if (back instanceof HTMLElement) back.focus()
    }
  }, [host])
  return ref
}

const PeekContext = createContext(false)

/** True in a peek, which sits beside the page it was opened from. */
export function useInPeek(): boolean {
  return useContext(PeekContext)
}

// The panel's own width decides, not the window's: a drawer stays narrow on
// a wide screen.
const WIDE = '@container (min-width: 960px)'
// Wide enough for a column of labels beside the values.
const ROWS = '@container (min-width: 420px)'
const ASIDE_WIDTH = 'max(280px, 100% / 3)'

const PEEK_WIDTH = 'clamp(480px, 36vw, 560px)'

const CONTROLS =
  'button, a, input, textarea, select, label, [role="button"], [contenteditable]'

/**
 * The top bar, and the sidebar beside an expanded task, stay in use: unsaved
 * changes stop a click there, and the task asks before it goes.
 * Beside a peek, the page stays in use too: a click there closes the peek,
 * unless it hits a control (a task there opens in its place), and so does
 * Escape anywhere out of a field. Only the top one of a sub-task's stack
 * listens.
 */
function usePageBesidePanel(
  host: HTMLElement | null,
  beside: boolean,
  panel: RefObject<HTMLElement | null>,
  onClose: () => void,
  unsaved: () => boolean
): void {
  useEffect(() => {
    const page = host?.closest<HTMLElement>('[data-app-frame]')
    if (!host || !page) return
    const inPanel = (target: EventTarget | null) =>
      target instanceof Node && host.contains(target)
    const top = () =>
      panel.current !== null &&
      panel.current === panel.current.parentElement?.lastElementChild
    // Captured, so that it comes before the page's own handlers.
    const click = (event: MouseEvent) => {
      if (inPanel(event.target) || !top()) return
      if (unsaved()) {
        event.stopPropagation()
        event.preventDefault()
        onClose()
      } else if (
        beside &&
        !(event.target instanceof Element && event.target.closest(CONTROLS))
      ) {
        onClose()
      }
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || inPanel(event.target) || !top()) return
      if (!inField(document.activeElement)) onClose()
    }
    page.addEventListener('click', click, true)
    // The document, not the page: with the focus on the body or the sidebar,
    // the key never passes through the page.
    if (beside) document.addEventListener('keydown', key)
    return () => {
      page.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key)
    }
  }, [host, beside, panel, onClose, unsaved])
}

// twake-icons has the arrows that narrow, not the ones that widen.
function Widen(props: SVGProps<SVGSVGElement>): ReactElement {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" {...props}>
      <path
        d="M10 1.9h4.1V6m0-4.1L9.6 6.4M6 14.1H1.9V10m0 4.1 4.5-4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const InPanelContext = createContext(false)

/**
 * An open task: the content (two thirds) under its header, and a bar of
 * properties (one third) from the top. In a narrow panel, the properties sit
 * between the title and the rest of the content.
 *
 * In the frame, it opens in a peek over the right of the window, from the top
 * bar to the bottom, beside the page, which stays in use, or expanded from
 * the sidebar to the right. On a phone, both take the window under the top
 * bar.
 */
export function SidePanel(props: Parameters<typeof Panel>[0]): ReactElement {
  const nested = useContext(InPanelContext)
  const [placed, setPlaced] = useState(!nested)
  // Opened from a link, a sub-task's panel mounts with its parent's and would
  // portal in first, under it. Waiting one commit puts it on top, focused.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-compiler/set-state-in-effect -- the second render is the point
    setPlaced(true)
  }, [])
  return <InPanelContext value>{placed && <Panel {...props} />}</InPanelContext>
}

function Panel({
  label,
  onClose,
  unsaved,
  expanded,
  onExpand,
  expandLabel,
  peekLabel,
  header,
  lead,
  aside,
  children
}: {
  label: string
  onClose: () => void
  /** Whether closing would lose an edit, and so has to ask first. */
  unsaved: () => boolean
  expanded: boolean
  onExpand: (expanded: boolean) => void
  expandLabel: string
  peekLabel: string
  header: ReactNode
  /** The title, and what must be read before it. */
  lead: ReactNode
  aside: ReactNode
  children: ReactNode
}): ReactElement {
  const host = useContext(PanelHostContext)
  const focused = useFocusWhileOpen(host)
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const peek = host !== null && !expanded
  usePageBesidePanel(host, peek && !phone, focused, onClose, unsaved)
  const gutter = { minWidth: 0, px: { xs: 2, sm: 3 } }
  const column = { display: 'flex', flexDirection: 'column', gap: 3 }
  // One reading order for both layouts: a wide panel takes the properties
  // out of the flow into a column of their own, from the top.
  const body = (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        containerType: 'inline-size'
      }}
    >
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
          // A sheet over the page scrolls without a bar of its own.
          ...(peek && { scrollbarWidth: 'none' }),
          [WIDE]: { overflowY: 'hidden', mr: ASIDE_WIDTH }
        }}
      >
        {/* Pinned, so Close stays in reach while a narrow panel scrolls. */}
        <Box
          sx={{
            ...CRUMB_BAR,
            borderBottom: 1,
            borderColor: 'divider',
            position: 'sticky',
            top: 0,
            zIndex: 2,
            bgcolor: 'background.paper',
            // Short of room, the breadcrumb is cut first, then the labels of
            // the actions, so that Close never leaves the header.
            '& > .MuiBreadcrumbs-root': { flexShrink: 1e6 },
            '& > .MuiButton-root': {
              minWidth: 0,
              overflow: 'hidden',
              whiteSpace: 'nowrap'
            },
            // High contrast wraps the actions onto a second line instead
            'html[data-contrast="high"] &': { flexWrap: 'wrap', py: 1 }
          }}
        >
          {host && (
            <Tooltip title={expanded ? peekLabel : expandLabel}>
              <IconButton
                size="small"
                aria-label={expanded ? peekLabel : expandLabel}
                onClick={() => {
                  onExpand(!expanded)
                }}
                sx={{ display: { xs: 'none', md: 'inline-flex' }, ml: -0.5 }}
              >
                <Icon icon={expanded ? Narrow : Widen} />
              </IconButton>
            </Tooltip>
          )}
          {header}
        </Box>
        <Box sx={{ [WIDE]: { flex: 1, minHeight: 0, overflowY: 'auto' } }}>
          <Box sx={{ ...gutter, ...column, pt: 2 }}>{lead}</Box>
          <Box
            component="aside"
            sx={{
              ...gutter,
              ...column,
              py: 2,
              // As thin and light as the header's line: widths only, since
              // a `border` shorthand in a query resets the colour.
              borderStyle: 'solid',
              borderColor: 'divider',
              borderWidth: '0 0 1px',
              [WIDE]: {
                position: 'absolute',
                top: 0,
                right: 0,
                bottom: 0,
                width: ASIDE_WIDTH,
                overflowY: 'auto',
                borderWidth: '0 0 0 1px'
              }
            }}
          >
            {aside}
          </Box>
          <Box sx={{ ...gutter, ...column, py: 2, [WIDE]: { pt: 1 } }}>
            {children}
          </Box>
        </Box>
      </Box>
    </Box>
  )

  if (!host) {
    return (
      <Drawer
        open
        anchor="right"
        onClose={onClose}
        slotProps={{
          paper: {
            onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
              closeOnEscape(event, onClose)
            },
            role: 'dialog',
            'aria-label': label,
            'aria-modal': true,
            sx: {
              width: { xs: '100%', sm: 600 },
              display: 'flex',
              flexDirection: 'column'
            }
          }
        }}
      >
        {body}
      </Drawer>
    )
  }
  return createPortal(
    <Box
      ref={focused}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={event => {
        closeOnEscape(event, onClose)
      }}
      sx={{
        position: 'absolute',
        inset: 0,
        ...(peek && {
          left: { md: 'auto' },
          width: { md: PEEK_WIDTH },
          boxShadow: {
            md: '-12px 0 32px rgb(0 0 0 / 0.2), -1px 0 0 rgb(0 0 0 / 0.08)'
          }
        }),
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.paper',
        outline: 'none'
      }}
    >
      <PeekContext value={peek && !phone}>{body}</PeekContext>
    </Box>,
    host
  )
}

/**
 * A toggle of the panel's header, tinted green while `done`. A phone shows its
 * icon alone, which leaves the breadcrumb beside it room to be read.
 */
export function DoneToggle({
  done,
  disabled,
  onClick,
  children
}: {
  done: boolean
  disabled: boolean
  onClick: () => void
  children: string
}): ReactElement {
  return (
    <Button
      variant="text"
      size="small"
      aria-pressed={done}
      aria-label={children}
      startIcon={<Icon icon={Check} size={14} />}
      disabled={disabled}
      onClick={onClick}
      sx={theme => ({
        px: 1.25,
        flexShrink: 0,
        [theme.breakpoints.down('sm')]: {
          minWidth: 32,
          '& .MuiButton-startIcon': { m: 0 }
        },
        color: done
          ? theme.vars.palette.success.main
          : theme.vars.palette.text.primary,
        bgcolor: done
          ? theme.alpha(theme.vars.palette.success.main, 0.12)
          : theme.vars.palette.action.hover,
        '&:hover': {
          bgcolor: done
            ? theme.alpha(theme.vars.palette.success.main, 0.2)
            : theme.vars.palette.action.selected
        }
      })}
    >
      <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
        {children}
      </Box>
    </Button>
  )
}

export function Grow(): ReactElement {
  return <Box sx={{ flex: 1 }} />
}

export function Chips({
  label,
  children
}: {
  label: string
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{
        listStyle: 'none',
        m: 0,
        p: 0,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 0.5,
        '& > li': { display: 'inline-flex', alignItems: 'center' }
      }}
    >
      {children}
    </Box>
  )
}

export function Inline({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      {children}
    </Box>
  )
}

/** A select that reads as a property's text value until hovered. */
export const propertySelectSx = (theme: Theme) => ({
  ...theme.typography.body2,
  ml: -1,
  '& .MuiSelect-select': { py: 0.75, pl: 1, minHeight: 'auto' },
  '&, &.Mui-disabled': {
    bgcolor: 'transparent',
    '& .MuiOutlinedInput-notchedOutline': { borderColor: 'transparent' }
  },
  '&:hover:not(.Mui-disabled)': { bgcolor: 'action.hover' },
  '&:hover .MuiOutlinedInput-notchedOutline': {
    borderColor: 'transparent'
  }
})

export function PropertySelect({
  labelId,
  value,
  options,
  onChange,
  disabled,
  inputRef
}: {
  labelId: string
  value: string
  options: { value: string; label: ReactNode }[]
  onChange: (value: string) => void
  disabled?: boolean
  inputRef?: Ref<{ focus: () => void }>
}): ReactElement {
  return (
    <Select
      size="small"
      disabled={disabled}
      inputRef={inputRef}
      value={value}
      displayEmpty
      labelId={labelId}
      onChange={event => {
        onChange(event.target.value)
      }}
      sx={propertySelectSx}
    >
      {options.map(option => (
        <MenuItem key={option.value} value={option.value}>
          {option.label}
        </MenuItem>
      ))}
    </Select>
  )
}

export const TitleInput = styled(InputBase)(({ theme }) => ({
  ...theme.typography.h4,
  width: '100%',
  borderRadius: theme.shape.borderRadius,
  '& textarea, & input': { padding: theme.spacing(0.5, 1) },
  marginLeft: theme.spacing(-1),
  '&:hover': { backgroundColor: theme.vars.palette.action.hover },
  '&.Mui-focused': {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 2px ${theme.vars.palette.primary.main}`
  },
  '&.Mui-error': {
    boxShadow: `inset 0 0 0 2px ${theme.vars.palette.error.main}`
  }
}))

/**
 * A title as plain text, as in a dialog that opens focused on it: a line
 * under it, not a frame, says where the focus is.
 */
export const PlainTitleInput = styled(TitleInput)(({ theme }) => ({
  '&:hover': { backgroundColor: 'transparent' },
  '&.Mui-focused:not(.Mui-error)': {
    borderRadius: 0,
    boxShadow: `inset 0 -2px 0 ${theme.vars.palette.primary.main}`
  }
}))

/** A property's text value, which wraps a long name rather than widen the row. */
export const PropertyText = styled(Typography)({
  minWidth: 0,
  overflowWrap: 'anywhere'
})

export function Properties({
  children,
  ownWidth = false
}: {
  children: ReactNode
  /**
   * Lines the fields up by the width the list itself is given, as in a
   * dialog, rather than by the side panel's.
   */
  ownWidth?: boolean
}): ReactElement {
  const list = (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))',
        columnGap: 2,
        rowGap: 1,
        [ROWS]: {
          gridTemplateColumns: '8rem 1fr',
          rowGap: 0.5,
          alignItems: 'center'
        }
      }}
    >
      {children}
    </Box>
  )
  return ownWidth ? (
    <Box sx={{ containerType: 'inline-size' }}>{list}</Box>
  ) : (
    list
  )
}

export function Property({
  id,
  icon,
  label,
  children
}: {
  id?: string
  icon: ReactNode
  label: string
  children: ReactNode
}): ReactElement {
  // A phone stacks each label over its value; a wider panel lines the labels
  // up in a column of their own.
  return (
    <Box sx={{ minWidth: 0, [ROWS]: { display: 'contents' } }}>
      <Box
        component="dt"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          color: 'text.secondary',
          '& svg': { width: 16, height: 16, flexShrink: 0 },
          [ROWS]: { minHeight: 40 }
        }}
      >
        {icon}
        <Typography
          id={id}
          variant="caption"
          color="inherit"
          noWrap
          sx={theme => ({ [ROWS]: theme.typography.body2 })}
        >
          {label}
        </Typography>
      </Box>
      <Box
        component="dd"
        sx={{
          m: 0,
          minWidth: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1,
          minHeight: 40
        }}
      >
        {children}
      </Box>
    </Box>
  )
}

export function Feed({
  label,
  children
}: {
  label: string
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{
        listStyle: 'none',
        m: 0,
        p: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 2
      }}
    >
      {children}
    </Box>
  )
}

export function FeedItem({
  avatar,
  label,
  actions,
  highlighted = false,
  children
}: {
  avatar: ReactNode
  label?: string
  /** Shown at the item's end while it is hovered or focused. */
  actions?: ReactNode
  /** The item a link points at: tinted, and scrolled to once it is. */
  highlighted?: boolean
  children: ReactNode
}): ReactElement {
  const item = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (highlighted) item.current?.scrollIntoView({ block: 'center' })
  }, [highlighted])
  return (
    <Box
      component="li"
      ref={item}
      aria-label={label}
      aria-current={highlighted || undefined}
      sx={theme => ({
        display: 'flex',
        gap: 1.5,
        alignItems: 'flex-start',
        ...(highlighted && {
          mx: -1,
          px: 1,
          py: 0.5,
          borderRadius: 2,
          bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.08)
        }),
        '& .feed-actions': { opacity: 0 },
        '&:hover .feed-actions, &:focus-within .feed-actions': {
          opacity: 1
        },
        // Nothing hovers on a touch screen.
        '@media (hover: none)': { '& .feed-actions': { opacity: 1 } }
      })}
    >
      <Box sx={{ pt: 0.25 }}>{avatar}</Box>
      <Box sx={{ minWidth: 0, flex: 1, '& p': { my: 0.5 } }}>{children}</Box>
      {actions && (
        <Box
          className="feed-actions"
          sx={theme => ({
            flex: 'none',
            display: 'flex',
            mt: -0.5,
            transition: theme.transitions.create('opacity')
          })}
        >
          {actions}
        </Box>
      )}
    </Box>
  )
}

/** An icon button among a feed item's actions, sized as its reaction button. */
export function FeedAction({
  label,
  icon,
  onClick
}: {
  label: string
  icon: IconProps['icon']
  onClick: () => void
}): ReactElement {
  return (
    <Tooltip title={label}>
      <IconButton
        size="small"
        aria-label={label}
        onClick={onClick}
        sx={{ width: 32, height: 32, color: 'text.secondary' }}
      >
        <Icon icon={icon} size={16} />
      </IconButton>
    </Tooltip>
  )
}

export function PanelSection({
  title,
  action,
  children
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}): ReactElement {
  return (
    <Box component="section" aria-label={title}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 1,
          mb: 1
        }}
      >
        <Typography variant="subtitle1" component="h3" sx={{ flex: 1 }}>
          {title}
        </Typography>
        {action}
      </Box>
      {children}
    </Box>
  )
}
