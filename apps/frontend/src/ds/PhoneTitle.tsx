import { Box, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

import { CutTooltip } from '@/ds/CutTooltip'

/** A phone page's title: back, an icon, the name over a smaller line. */
export function PhoneTitle({
  back,
  icon,
  title,
  subtitle,
  heading
}: {
  /** The link back, an icon button. */
  back: ReactNode
  icon: ReactNode
  title: ReactNode
  subtitle?: string | undefined
  /** Off while the title is a field, whose label a heading would take. */
  heading: boolean
}): ReactElement {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      <Box sx={{ display: 'flex', ml: -1 }}>{back}</Box>
      {icon}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {heading ? (
          <CutTooltip>
            <Typography
              variant="subtitle1"
              component="h1"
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
