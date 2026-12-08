import { Box, Button, Typography } from '@linagora/twake-mui'
import type { ComponentProps, ReactElement, ReactNode } from 'react'

import { tonal } from '@/ds/SettingsSection'

export function NotificationList({
  children
}: {
  children: ReactNode
}): ReactElement {
  return <Box sx={{ maxWidth: 780 }}>{children}</Box>
}

export function TonalButton(
  props: Omit<ComponentProps<typeof Button>, 'variant' | 'sx'>
): ReactElement {
  return (
    <Button
      {...props}
      variant="text"
      sx={theme => ({
        ...tonal(theme),
        borderRadius: 999,
        px: 2,
        '&:hover': {
          bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.3)
        }
      })}
    />
  )
}

export function NotificationRow({
  label,
  leading,
  badge,
  sentence,
  unread,
  task,
  excerpt,
  meta,
  trailing
}: {
  label: string
  leading: ReactNode
  /** A small icon on the leading avatar's corner, named by its label. */
  badge?: { icon: ReactNode; label: string } | undefined
  sentence: string
  /** The name of the unread mark, or false once read. */
  unread: string | false
  task: ReactNode
  excerpt: string | null
  meta: ReactNode
  trailing: ReactNode
}): ReactElement {
  return (
    <Box
      component="li"
      aria-label={label}
      sx={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        px: 2,
        py: 1.5,
        listStyle: 'none',
        borderBottom: 1,
        borderColor: 'divider',
        '&:last-of-type': { borderBottom: 0 },
        '&:hover, &:focus-within': { bgcolor: 'action.hover' },
        '& a': { color: 'inherit', textDecoration: 'none' },
        '& a::after': { content: '""', position: 'absolute', inset: 0 },
        '& a:focus-visible': { outline: 'none' },
        '& button, & time': { position: 'relative', zIndex: 1 }
      }}
    >
      <Box sx={{ position: 'relative', flexShrink: 0 }}>
        <Box
          aria-hidden
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 32,
            height: 32,
            borderRadius: '50%',
            bgcolor: 'action.hover',
            color: 'text.secondary'
          }}
        >
          {leading}
        </Box>
        {badge && (
          <Box
            component="span"
            role="img"
            aria-label={badge.label}
            sx={{
              position: 'absolute',
              right: -4,
              bottom: -4,
              display: 'grid',
              placeItems: 'center',
              width: 16,
              height: 16,
              borderRadius: '50%',
              border: 1,
              borderColor: 'divider',
              bgcolor: 'background.paper',
              color: 'text.secondary'
            }}
          >
            {badge.icon}
          </Box>
        )}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="body1" noWrap>
            {sentence}
          </Typography>
          {unread && (
            <Box
              component="span"
              role="img"
              aria-label={unread}
              sx={{
                width: 10,
                height: 10,
                flexShrink: 0,
                borderRadius: '50%',
                bgcolor: 'primary.main'
              }}
            />
          )}
        </Box>
        <Typography variant="body2" color="textSecondary" noWrap>
          {task}
        </Typography>
        {excerpt && (
          <Typography
            variant="body2"
            color="textSecondary"
            noWrap
            sx={{ fontStyle: 'italic' }}
          >
            {excerpt}
          </Typography>
        )}
        <Typography
          variant="caption"
          component="p"
          color="textSecondary"
          noWrap
        >
          {meta}
        </Typography>
      </Box>
      {trailing}
    </Box>
  )
}
