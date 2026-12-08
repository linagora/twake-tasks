import { Filter } from '@linagora/twake-icons'
import { Box, Chip, Typography } from '@linagora/twake-mui'
import { useId, type ReactElement, type ReactNode } from 'react'

import { Icon } from '@/ds/Icon'

export function FilterCards({
  label,
  count,
  children
}: {
  label: string
  count: number
  children: ReactNode
}): ReactElement {
  const headingId = useId()
  return (
    <Box component="section" aria-labelledby={headingId}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1 }}>
        <Typography
          id={headingId}
          variant="subtitle1"
          component="h2"
          sx={{ fontWeight: 600 }}
        >
          {label}
        </Typography>
        <Typography variant="caption" color="textSecondary">
          {count}
        </Typography>
      </Box>
      <Box
        component="ul"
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
    </Box>
  )
}

/**
 * `title` is a link stretched over the whole card; the controls sit above
 * that stretch. `actions` show on hover or focus, `star` always once
 * `starred`. Each chip reads `name`, muted, before `value`.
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
  chips: { key: string; name?: string; value: string }[]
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
          <Typography variant="body1" component="h3" noWrap>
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
            title={`${chip.name ?? ''}${chip.value}`}
            label={
              <>
                {chip.name && (
                  <Box component="span" sx={{ color: 'text.secondary' }}>
                    {chip.name}
                  </Box>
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
