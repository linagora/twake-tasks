import { Box, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

export function BoardRows({ children }: { children: ReactNode }): ReactElement {
  return (
    <Box component="ul" sx={{ m: 0, p: 0 }}>
      {children}
    </Box>
  )
}

/** A board on a line: its icon, its name over a subtitle, then its actions. */
export function BoardRow({
  icon,
  name,
  subtitle,
  actions
}: {
  icon: ReactNode
  name: string
  subtitle: ReactNode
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
      {actions}
    </Box>
  )
}
