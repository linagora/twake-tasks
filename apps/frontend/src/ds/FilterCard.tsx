import { Filter } from '@linagora/twake-icons'
import { Box, Chip, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

import { Icon } from '@/ds/Icon'

export function FilterCards({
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
        display: 'grid',
        gridTemplateColumns: {
          xs: '1fr',
          sm: 'repeat(2, minmax(0, 1fr))',
          lg: 'repeat(3, minmax(0, 1fr))'
        },
        gap: 2,
        m: 0,
        p: 0,
        listStyle: 'none'
      }}
    >
      {children}
    </Box>
  )
}

/**
 * `title` is a link stretched over the whole card; the controls sit above
 * that stretch. `actions` show on hover or focus, `star` always once
 * `starred`. Each chip reads `hidden` to a screen reader only, before `value`.
 */
export function FilterCard({
  label,
  title,
  meta,
  star,
  starred,
  actions,
  chipsLabel,
  chips
}: {
  label: string
  title: ReactNode
  meta: string
  star: ReactNode
  starred: boolean
  actions: ReactNode
  chipsLabel: string
  chips: { key: string; hidden?: string; value: string }[]
}): ReactElement {
  return (
    <Box
      component="li"
      aria-label={label}
      sx={{
        position: 'relative',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        p: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        bgcolor: 'background.paper',
        transition: 'border-color 120ms, box-shadow 120ms',
        '&:hover': { borderColor: 'primary.main', boxShadow: 1 },
        '&:has(a:focus-visible)': {
          outline: 2,
          outlineColor: 'primary.main',
          outlineOffset: 2
        },
        '& a, & a:hover': { color: 'text.primary', textDecoration: 'none' },
        '& a::after': { content: '""', position: 'absolute', inset: 0 },
        '& a:focus-visible': { outline: 'none' },
        '& [data-card-action]': { opacity: 0, transition: 'opacity 120ms' },
        '&:hover [data-card-action], &:focus-within [data-card-action]': {
          opacity: 1
        },
        // Nothing hovers on a touch screen.
        '@media (hover: none)': { '& [data-card-action]': { opacity: 1 } }
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box
          sx={{
            flex: 'none',
            display: 'grid',
            placeItems: 'center',
            width: 36,
            height: 36,
            borderRadius: 1.5,
            bgcolor: 'action.hover',
            color: 'text.secondary'
          }}
        >
          <Icon icon={Filter} size={18} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body1" component="h2" noWrap>
            {title}
          </Typography>
          <Typography variant="caption" color="textSecondary" component="p">
            {meta}
          </Typography>
        </Box>
        <Box
          sx={{
            position: 'relative',
            zIndex: 1,
            flex: 'none',
            display: 'flex',
            alignSelf: 'flex-start'
          }}
        >
          <Box data-card-action={starred ? undefined : ''}>{star}</Box>
          <Box data-card-action="" sx={{ display: 'flex' }}>
            {actions}
          </Box>
        </Box>
      </Box>
      <Box
        role="group"
        aria-label={chipsLabel}
        sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}
      >
        {chips.map(chip => (
          <Chip
            key={chip.key}
            size="small"
            sx={{ maxWidth: '100%' }}
            label={
              <>
                {chip.hidden && (
                  <span className="u-visuallyhidden">{chip.hidden}</span>
                )}
                {chip.value}
              </>
            }
          />
        ))}
      </Box>
    </Box>
  )
}
