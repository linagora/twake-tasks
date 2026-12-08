import { Box, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

export function BoardRows({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box component="ul" sx={{ m: 0, p: 0 }}>
      {children}
    </Box>
  )
}

/** A board on a line: its icon, its name over a subtitle, a date on wide screens, then its actions. */
export function BoardRow({
  icon,
  name,
  subtitle,
  date,
  actions
}: {
  icon: ReactNode
  name: string
  subtitle: ReactNode
  date: string
  actions: ReactNode
}): ReactElement {
  return (
    <Box
      component="li"
      aria-label={name}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        listStyle: 'none',
        px: 1.5,
        py: 1,
        borderBottom: 1,
        borderColor: 'divider'
      }}
    >
      {icon}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" noWrap>
          {name}
        </Typography>
        <Typography variant="caption" color="textSecondary" noWrap>
          {subtitle}
        </Typography>
      </Box>
      <Typography
        variant="caption"
        color="textSecondary"
        sx={{ display: { xs: 'none', md: 'block' } }}
      >
        {date}
      </Typography>
      {actions}
    </Box>
  )
}
