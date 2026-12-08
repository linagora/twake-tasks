import { Bottom, Plus, Right } from '@linagora/twake-icons'
import {
  Box,
  ButtonBase,
  IconButton,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement, type ReactNode } from 'react'

import { Icon } from '@/ds/Icon'

// A table wide enough lines the facts up in columns after the title; a
// narrower one puts them on a second line under it.
const COLUMNS = '@container table (min-width: 52rem)'

export function TaskTable({ children }: { children: ReactNode }): ReactElement {
  return <Box sx={{ container: 'table / inline-size' }}>{children}</Box>
}

export function TaskTableGroup({
  label,
  count,
  tone,
  icon,
  add,
  children
}: {
  label: string
  count: number
  tone?: 'error' | undefined
  icon?: ReactNode
  /** The "+" at the end of the group's header. */
  add?: { label: string; onClick: () => void } | undefined
  children: ReactNode
}): ReactElement {
  const [expanded, setExpanded] = useState(true)
  const id = useId()
  return (
    <Box component="section" aria-label={label} sx={{ mb: 2 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 44,
          borderBottom: 1,
          borderColor: 'divider'
        }}
      >
        <Typography variant="subtitle1" component="h2" sx={{ flex: 1 }}>
          <ButtonBase
            aria-expanded={expanded}
            aria-controls={`${id}-rows`}
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-count`}
            onClick={() => {
              setExpanded(shown => !shown)
            }}
            sx={{
              gap: 1,
              px: 0.5,
              py: 0.5,
              borderRadius: 1,
              font: 'inherit',
              fontWeight: 500,
              color: tone === 'error' ? 'error.main' : 'text.primary',
              '&:hover': { bgcolor: 'action.hover' }
            }}
          >
            <Icon icon={expanded ? Bottom : Right} size={10} />
            {icon}
            <span id={`${id}-label`}>{label}</span>
            <Box
              component="span"
              id={`${id}-count`}
              sx={{
                display: 'inline-grid',
                placeItems: 'center',
                minWidth: 16,
                height: 16,
                px: 0.5,
                borderRadius: 8,
                typography: 'caption',
                lineHeight: 1,
                color: tone === 'error' ? 'error.main' : 'text.secondary',
                bgcolor: tone === 'error' ? undefined : 'action.selected'
              }}
            >
              {count}
            </Box>
          </ButtonBase>
        </Typography>
        {add && (
          <Tooltip disableInteractive title={add.label}>
            <IconButton
              size="small"
              color="primary"
              aria-label={add.label}
              onClick={add.onClick}
            >
              <Icon icon={Plus} size={16} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      {/* Folded rows stay mounted: the open task's panel is drawn from its row. */}
      <Box
        component="ul"
        id={`${id}-rows`}
        hidden={!expanded}
        sx={{ m: 0, p: 0 }}
      >
        {children}
      </Box>
    </Box>
  )
}

/**
 * A task as one line of the table. `actions` show on hover and on focus, and
 * always on a screen without hover.
 */
export function TaskTableRow({
  label,
  title,
  done = false,
  taskKey,
  board,
  subtasks,
  priority,
  due,
  people,
  actions
}: {
  label: string
  title: ReactNode
  done?: boolean
  taskKey: string
  board: ReactNode
  subtasks: ReactNode
  priority: ReactNode
  due: ReactNode
  people: ReactNode
  actions?: ReactNode
}): ReactElement {
  // An empty cell keeps its column in the table, but no gap on a phone.
  const cell = (content: ReactNode) => (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        minWidth: 0,
        '&:empty': { display: 'none' },
        [COLUMNS]: { '&:empty': { display: 'flex' } }
      }}
    >
      {content}
    </Box>
  )
  return (
    <Box
      component="li"
      aria-label={label}
      sx={theme => ({
        position: 'relative',
        listStyle: 'none',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 2,
        rowGap: 0.5,
        minHeight: 48,
        px: 1.5,
        py: 0.75,
        borderBottom: 1,
        borderColor: 'divider',
        [COLUMNS]: {
          display: 'grid',
          gridTemplateColumns:
            'minmax(0, 1fr) 4.5rem 9rem 4rem 3.5rem 7rem 6.5rem 5.5rem'
        },
        '&:hover, &:focus-within': { bgcolor: 'action.hover' },
        '& .TaskTableRow-actions': { opacity: 0 },
        '&:hover .TaskTableRow-actions, &:focus-within .TaskTableRow-actions': {
          opacity: 1
        },
        '@media (hover: none)': {
          '& .TaskTableRow-actions': { opacity: 1 }
        },
        '& .TaskTableRow-title button': {
          display: 'block',
          flex: '0 1 auto',
          minWidth: 0,
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textDecoration: 'inherit'
        },
        '& .TaskTableRow-title button::after': {
          content: '""',
          position: 'absolute',
          inset: 0
        },
        '& .TaskTableRow-title button:focus-visible': { outline: 'none' },
        '&:has(.TaskTableRow-title button:focus-visible)': {
          outline: `2px solid ${theme.vars.palette.primary.main}`,
          outlineOffset: -2
        },
        '& .TaskTableRow-actions, & [role=img]': {
          position: 'relative',
          zIndex: 1
        }
      })}
    >
      <Box
        className="TaskTableRow-title"
        sx={{
          flex: '1 1 100%',
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          typography: 'body1',
          color: done ? 'text.secondary' : 'text.primary',
          textDecoration: done ? 'line-through' : 'none'
        }}
      >
        {title}
      </Box>
      <Typography variant="body2" color="textSecondary" noWrap>
        {taskKey}
      </Typography>
      {cell(board)}
      {cell(subtasks)}
      {cell(priority)}
      {cell(due)}
      {cell(people)}
      <Box
        className="TaskTableRow-actions"
        sx={{ display: 'flex', justifyContent: 'flex-end', ml: 'auto' }}
      >
        {actions}
      </Box>
    </Box>
  )
}

export function BoardChip({ name }: { name: string }): ReactElement {
  return (
    <Typography
      variant="caption"
      noWrap
      sx={{
        display: 'block',
        maxWidth: '100%',
        px: 1.5,
        py: 0.75,
        borderRadius: 1,
        fontWeight: 500,
        color: 'text.primary',
        bgcolor: 'action.selected'
      }}
    >
      {name}
    </Typography>
  )
}

/** The counts above a list, each in a card of its own. */
export function StatCards({
  label,
  stats
}: {
  label: string
  stats: { label: string; value: number }[]
}): ReactElement {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{
        listStyle: 'none',
        m: 0,
        mb: 3,
        p: 0,
        display: 'grid',
        gap: 1.5,
        gridTemplateColumns: {
          xs: 'repeat(2, minmax(0, 1fr))',
          md: 'repeat(4, minmax(0, 1fr))'
        }
      }}
    >
      {stats.map(stat => (
        <Box
          key={stat.label}
          component="li"
          sx={{
            px: 2,
            py: 1.5,
            border: 1,
            borderColor: 'divider',
            borderRadius: 2,
            bgcolor: 'background.paper'
          }}
        >
          <Typography variant="body2" color="textPrimary">
            {stat.label}
          </Typography>
          <Typography
            variant="h4"
            component="p"
            sx={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {stat.value}
          </Typography>
        </Box>
      ))}
    </Box>
  )
}
