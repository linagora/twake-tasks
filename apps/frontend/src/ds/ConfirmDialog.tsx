import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography
} from '@linagora/twake-mui'
import { useId, type ReactElement } from 'react'

import { Icon, type IconProps } from '@/ds/Icon'

/**
 * Asks before something that cannot be undone, or, in the `primary` tone,
 * before a change to many things at once.
 */
export function ConfirmDialog({
  labels,
  icon,
  tone = 'error',
  pending = false,
  error,
  onCancel,
  onConfirm
}: {
  labels: { title: string; text: string; cancel: string; confirm: string }
  icon?: IconProps['icon']
  tone?: 'error' | 'primary'
  pending?: boolean
  error?: string | false | undefined
  onCancel: () => void
  onConfirm: () => void
}): ReactElement {
  const titleId = useId()
  return (
    <Dialog open onClose={onCancel} aria-labelledby={titleId} size="small">
      {icon && (
        <Box aria-hidden className="u-flex u-flex-justify-center u-pt-2">
          <Box
            className="u-flex u-flex-items-center u-flex-justify-center"
            sx={theme => ({
              width: 48,
              height: 48,
              borderRadius: '50%',
              color: theme.vars.palette[tone].main,
              bgcolor: theme.alpha(theme.vars.palette[tone].main, 0.12)
            })}
          >
            <Icon icon={icon} size={24} />
          </Box>
        </Box>
      )}
      <DialogTitle id={titleId} className={icon ? 'u-ta-center' : undefined}>
        {labels.title}
      </DialogTitle>
      <DialogContent>
        <Typography className={icon ? 'u-ta-center' : undefined}>
          {labels.text}
        </Typography>
        {error && (
          <Typography role="alert" color="error" className="u-mt-1">
            {error}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="text" onClick={onCancel}>
          {labels.cancel}
        </Button>
        <Button color={tone} disabled={pending} onClick={onConfirm}>
          {labels.confirm}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
