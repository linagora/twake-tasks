import { Pen } from '@linagora/twake-icons'
import { Box, ButtonBase } from '@linagora/twake-mui'
import type { MouseEvent, ReactElement, ReactNode } from 'react'

import { Icon } from '@/ds/Icon'

/** A large round picture with a pen on its edge, which opens its picker. */
export function AvatarButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: (event: MouseEvent<HTMLElement>) => void
  children: ReactNode
}): ReactElement {
  return (
    <ButtonBase
      aria-haspopup="dialog"
      aria-label={label}
      onClick={onClick}
      sx={{
        position: 'relative',
        flexShrink: 0,
        width: 96,
        height: 96,
        borderRadius: '50%',
        bgcolor: 'action.hover',
        color: 'text.secondary',
        fontSize: 44
      }}
    >
      {children}
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          right: -4,
          bottom: -4,
          display: 'grid',
          placeItems: 'center',
          width: 32,
          height: 32,
          borderRadius: '50%',
          border: 2,
          borderColor: 'background.paper',
          bgcolor: 'primary.main',
          color: 'primary.contrastText'
        }}
      >
        <Icon icon={Pen} size={14} />
      </Box>
    </ButtonBase>
  )
}
