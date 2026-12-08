import { Box, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

import { CutTooltip } from '@/ds/CutTooltip'

/**
 * A phone page's title: back, an icon, the name over a smaller line. It is the
 * page's breadcrumb, as the wider screens show one.
 */
export function PhoneTitle({
  label,
  back,
  icon,
  title,
  subtitle,
  heading
}: {
  /** The breadcrumb's. */
  label: string
  back: ReactNode
  icon: ReactNode
  title: ReactNode
  subtitle?: string | undefined
  /** Off while the title is a field, whose label a heading would take. */
  heading: boolean
}): ReactElement {
  return (
    <Box
      component="nav"
      aria-label={label}
      sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}
    >
      <Box sx={{ display: 'flex', ml: -1 }}>{back}</Box>
      {icon}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {heading ? (
          <CutTooltip>
            <Typography
              variant="subtitle1"
              component="h1"
              aria-current="page"
              noWrap
              sx={{ fontWeight: 500 }}
            >
              {title}
            </Typography>
          </CutTooltip>
        ) : (
          title
        )}
        {subtitle && (
          <Typography
            variant="caption"
            component="p"
            color="textSecondary"
            noWrap
          >
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
  )
}
