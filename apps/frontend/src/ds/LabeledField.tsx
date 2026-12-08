import { Box, FormHelperText, Stack, Typography } from '@linagora/twake-mui'
import type { ReactElement, ReactNode } from 'react'

/** The fields of a dialog form, one under the other. */
export function FormRows({ children }: { children: ReactNode }): ReactElement {
  return (
    <Stack spacing={3} sx={{ pt: 1 }}>
      {children}
    </Stack>
  )
}

/** A large picture or button, and beside it what it goes with. */
export function BesideAvatar({
  avatar,
  children
}: {
  avatar: ReactNode
  children: ReactNode
}): ReactElement {
  return (
    <Stack direction="row" spacing={2.5} sx={{ alignItems: 'center' }}>
      {avatar}
      <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
    </Stack>
  )
}

/**
 * A control under its label, as in the dialogs of Twake Space, then a hint
 * and an action on it. The control describes itself by `hintId(id)`.
 */
export function LabeledField({
  id,
  label,
  hint,
  error = false,
  action,
  children
}: {
  id: string
  label: string
  hint?: ReactNode
  error?: boolean
  action?: ReactNode
  children: ReactNode
}): ReactElement {
  return (
    <Box>
      <Typography
        component="label"
        htmlFor={id}
        variant="body1"
        sx={{ display: 'block', fontWeight: 500, mb: 1 }}
      >
        {label}
      </Typography>
      {children}
      {hint && (
        <FormHelperText id={hintId(id)} error={error}>
          {hint}
        </FormHelperText>
      )}
      {action}
    </Box>
  )
}

export const hintId = (id: string): string => `${id}-hint`
