import { ArrowUp, Bottom, Right } from '@linagora/twake-icons'
import { Box, ButtonBase, Paper, Typography } from '@linagora/twake-mui'
import type { HTMLAttributes, ReactElement, ReactNode, Ref } from 'react'

import { SelectableKey, type KeySelect } from '@/ds/Columns'
import { FittingChips, type FittingChip } from '@/ds/FittingChips'
import { Icon } from '@/ds/Icon'

// A list wide enough lines every row up in columns, the title keeping at
// least 10rem; a narrower one puts the facts on a second line under the
// title. The list's own width decides, since the sidebar narrows it.
const COLUMNS = '@container list (min-width: 56rem)'
const columnGrid = {
  gridTemplateColumns: '5rem minmax(0, 1fr) 6rem 7.5rem 7rem 11rem'
}
const rowGrid = {
  display: 'grid',
  alignItems: 'center',
  columnGap: 2,
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  px: 1.5
} as const

export function ListView({ children }: { children: ReactNode }): ReactElement {
  return <Box sx={{ container: 'list / inline-size' }}>{children}</Box>
}

interface ListColumn {
  label: string
  sort?: { order: 'ascending' | 'descending' | 'none'; onSort: () => void }
}

// A narrow list keeps only the columns it sorts on, as a row of buttons.
export function ListHeader({
  columns
}: {
  columns: [ListColumn, ListColumn, ListColumn, ListColumn, ListColumn]
}): ReactElement {
  return (
    <Box
      role="row"
      sx={{
        ...rowGrid,
        display: 'flex',
        [COLUMNS]: { ...columnGrid, display: 'grid' },
        py: 0.5,
        mb: 1,
        borderBottom: 1,
        borderColor: 'divider'
      }}
    >
      {columns.map(({ label, sort }, index) => (
        <Box
          key={label}
          role="columnheader"
          aria-sort={sort?.order}
          sx={{
            display: sort ? 'block' : 'none',
            [COLUMNS]: {
              display: 'block',
              gridColumn: index === 0 ? 'span 2' : undefined
            }
          }}
        >
          {sort ? (
            <ButtonBase
              onClick={sort.onSort}
              sx={{
                gap: 0.5,
                mx: -0.5,
                px: 0.5,
                py: 0.5,
                borderRadius: 1,
                typography: 'caption',
                color:
                  sort.order === 'none' ? 'text.secondary' : 'text.primary',
                fontWeight: sort.order === 'none' ? undefined : 600,
                '&:hover': { bgcolor: 'action.hover', color: 'text.primary' }
              }}
            >
              {label}
              {sort.order !== 'none' && (
                <Icon
                  icon={ArrowUp}
                  size={12}
                  rotate={sort.order === 'descending' ? 180 : 0}
                />
              )}
            </ButtonBase>
          ) : (
            <Typography
              variant="caption"
              color="textSecondary"
              sx={{ display: 'block', py: 0.5 }}
            >
              {label}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  )
}

export function ListSection({
  label,
  count,
  expanded,
  onToggle,
  footer,
  ref,
  highlighted = false,
  children
}: {
  label: string
  count: number | string
  expanded: boolean
  onToggle: () => void
  footer?: ReactNode
  ref?: Ref<HTMLElement>
  /** A task dragged over it would land in it. */
  highlighted?: boolean
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="section"
      aria-label={label}
      ref={ref}
      sx={theme => ({
        mb: 2,
        borderRadius: 1,
        transition: 'background-color 120ms',
        ...(highlighted && {
          bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.08)
        })
      })}
    >
      <Typography variant="subtitle1" component="h2" sx={{ mb: 0.5 }}>
        <ButtonBase
          aria-expanded={expanded}
          onClick={onToggle}
          sx={{
            gap: 1,
            px: 1,
            py: 0.5,
            borderRadius: 1,
            font: 'inherit',
            fontWeight: 600,
            '&:hover': { bgcolor: 'action.hover' }
          }}
        >
          <Icon icon={expanded ? Bottom : Right} size={12} />
          {label}{' '}
          <Typography component="span" variant="caption" color="textSecondary">
            {count}
          </Typography>
        </ButtonBase>
      </Typography>
      {expanded && (
        <>
          <Box component="ul" aria-label={label} sx={{ m: 0, p: 0 }}>
            {children}
          </Box>
          {footer}
        </>
      )}
    </Box>
  )
}

export function ListRow({
  label,
  taskKey,
  title,
  badge,
  done,
  people,
  due,
  priority,
  labels,
  moreLabels,
  ref,
  drag = 'none',
  highlighted = false,
  select,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  select?: KeySelect | undefined
  label: string
  taskKey: string
  title: ReactNode
  /** A state shown after the title, above the row's click area. */
  badge?: ReactNode
  done: boolean
  people: ReactNode
  due: ReactNode
  priority: ReactNode
  labels: FittingChip[]
  moreLabels: (count: number, names: string) => string
  ref?: Ref<HTMLElement>
  /** `placeholder` is the slot a dragged row leaves, faded as in Twake Drive. */
  drag?: 'none' | 'placeholder'
  /** The task just created, standing out as a selected one. */
  highlighted?: boolean
}): ReactElement {
  return (
    <Box
      {...rest}
      ref={ref}
      component="li"
      aria-label={label}
      data-new-task={highlighted ? '' : undefined}
      sx={theme => ({
        ...rowGrid,
        [COLUMNS]: columnGrid,
        position: 'relative',
        listStyle: 'none',
        minHeight: 44,
        py: 0.5,
        borderBottom: 1,
        borderColor: 'divider',
        '&:hover, &:focus-within': { bgcolor: 'action.hover' },
        '&:focus-visible': {
          outline: `2px solid ${theme.vars.palette.primary.main}`,
          outlineOffset: -2
        },
        ...(drag === 'placeholder' && { opacity: 0.5 }),
        ...((highlighted || select?.checked) && {
          bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.08),
          '&:hover, &:focus-within': {
            bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.12)
          }
        }),
        '& .ListRow-title button': {
          display: 'block',
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textDecoration: 'inherit'
        },
        '& .ListRow-title button::after': {
          content: '""',
          position: 'absolute',
          inset: 0
        },
        '& .ListRow-title button:focus-visible': { outline: 'none' }
      })}
    >
      <SelectableKey taskKey={taskKey} select={select} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        <Box
          className="ListRow-title u-ellipsis"
          sx={{
            minWidth: 0,
            color: done ? 'text.secondary' : 'text.primary',
            textDecoration: done ? 'line-through' : 'none'
          }}
        >
          {title}
        </Box>
        {badge && (
          <Box sx={{ position: 'relative', flex: 'none', display: 'flex' }}>
            {badge}
          </Box>
        )}
      </Box>
      <Box
        sx={{
          display: 'flex',
          gridColumn: '1 / -1',
          minHeight: 24,
          alignItems: 'center',
          gap: 1,
          '&:empty': { display: 'none' },
          '& > *': { minWidth: 0 },
          [COLUMNS]: { display: 'contents' }
        }}
      >
        <Cell>{people}</Cell>
        <Cell>{due}</Cell>
        <Cell>{priority}</Cell>
        <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
          {labels.length > 0 && (
            <FittingChips chips={labels} moreLabel={moreLabels} />
          )}
        </Box>
      </Box>
    </Box>
  )
}

function Cell({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        '&:empty': { display: 'none' },
        [COLUMNS]: { '&:empty': { display: 'flex' } }
      }}
    >
      {children}
    </Box>
  )
}

/**
 * The row under the pointer while it is dragged: its key and title on a
 * sheet as wide as they are, as Twake Drive shows a file being moved.
 */
export function ListDragPreview({
  taskKey,
  title
}: {
  taskKey: string
  title: string
}): ReactElement {
  return (
    <Paper
      elevation={8}
      className="u-flex u-flex-items-center u-p-half"
      sx={{
        width: 'fit-content',
        maxWidth: 'min(16rem, 60vw)',
        gap: 1,
        cursor: 'grabbing'
      }}
    >
      <Typography
        variant="caption"
        color="textSecondary"
        noWrap
        sx={{ flexShrink: 0 }}
      >
        {taskKey}
      </Typography>
      <Typography variant="body2" noWrap>
        {title}
      </Typography>
    </Paper>
  )
}
