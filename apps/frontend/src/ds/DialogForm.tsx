import {
  Box,
  DialogActions,
  DialogContent,
  Divider,
  InputAdornment,
  MenuItem,
  Select,
  Stack
} from '@linagora/twake-mui'
import type { ReactElement, ReactNode, SubmitEvent } from 'react'

/**
 * A row of controls in place of a dialog's title, over a divider: what the
 * dialog acts on (pickers), then, pushed to the end, its other controls.
 */
export function DialogToolbar({
  start,
  end
}: {
  start: ReactNode
  end: ReactNode
}): ReactElement {
  return (
    <>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          flex: 'none',
          alignItems: 'center',
          flexWrap: 'wrap',
          px: { xs: 2, md: 4 },
          py: 2
        }}
      >
        {start}
        <Stack
          direction="row"
          spacing={1}
          sx={{ ml: 'auto', alignItems: 'center' }}
        >
          {end}
        </Stack>
      </Stack>
      <Divider />
    </>
  )
}

/** An outlined select named by `label` alone, for a `DialogToolbar`. */
export function ToolbarSelect({
  label,
  icon,
  value,
  options,
  onChange,
  disabled
}: {
  label: string
  icon?: ReactNode
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled: boolean
}): ReactElement {
  return (
    <Select
      size="small"
      value={value}
      disabled={disabled}
      SelectDisplayProps={{ 'aria-label': label }}
      startAdornment={
        icon && <InputAdornment position="start">{icon}</InputAdornment>
      }
      onChange={event => {
        onChange(event.target.value)
      }}
      sx={{ maxWidth: '100%', minWidth: 0 }}
    >
      {options.map(option => (
        <MenuItem key={option.value} value={option.value}>
          {option.label}
        </MenuItem>
      ))}
    </Select>
  )
}

/** The content of a dialog that ends clear of a divider under it. */
export function DialogBody({
  children
}: {
  children: ReactNode
}): ReactElement {
  return <DialogContent sx={{ pb: 2 }}>{children}</DialogContent>
}

/** A divider across the whole width of a `DialogBody`, past its padding. */
export function BodyDivider(): ReactElement {
  return <Divider sx={{ mx: { xs: -2, md: -4 } }} />
}

/**
 * The actions of a dialog under a divider: `start` at one end, the buttons at
 * the other.
 */
export function SplitActions({
  start,
  children
}: {
  start: ReactNode
  children: ReactNode
}): ReactElement {
  return (
    <>
      <Divider />
      <DialogActions
        sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}
      >
        <div>{start}</div>
        <Stack direction="row" spacing={1}>
          {children}
        </Stack>
      </DialogActions>
    </>
  )
}

/**
 * The form around the title, content and actions of a dialog. In a full screen
 * one (`fullScreen`) it takes no box of its own (`display: contents`): the
 * paper, a flex column, lays the three parts out itself, so the content scrolls
 * and the actions stay in view. Used by: `NewTaskDialog`.
 */
export function DialogForm({
  fullScreen,
  onSubmit,
  children
}: {
  fullScreen: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
  children: ReactNode
}): ReactElement {
  return (
    <Box
      component="form"
      noValidate
      onSubmit={onSubmit}
      sx={fullScreen ? { display: 'contents' } : {}}
    >
      {children}
    </Box>
  )
}

/**
 * A message that stays in view between the content of a dialog and its actions:
 * a second content that never grows nor scrolls away, so it keeps the side
 * padding of the first. Used by: `NewTaskDialog`.
 */
export function DialogNotice({
  children
}: {
  children: ReactNode
}): ReactElement {
  return <DialogContent sx={{ flex: 'none', py: 1 }}>{children}</DialogContent>
}
