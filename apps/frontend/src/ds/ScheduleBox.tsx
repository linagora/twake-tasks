import { Bottom } from '@linagora/twake-icons'
import {
  Box,
  Button,
  ButtonBase,
  Collapse,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@linagora/twake-mui'
import { useId, type ReactElement, type ReactNode } from 'react'

import { Icon, type IconProps } from '@/ds/Icon'
import { tonal } from '@/ds/SettingsSection'

/** A framed block of settings, headed by what it turns on. */
export function ScheduleBox({
  icon,
  title,
  hint,
  control,
  children
}: {
  icon: IconProps['icon']
  title: string
  hint: string
  /** The switch, given the id its input takes and the id that describes it. */
  control: (inputId: string, hintId: string) => ReactNode
  children: ReactNode
}): ReactElement {
  const inputId = useId()
  const hintId = useId()
  return (
    <Box
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: '12px',
        p: 2,
        display: 'grid',
        // A row of pills scrolls rather than widen the box.
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 1.5,
        minWidth: 0
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
        <Box
          aria-hidden
          sx={[
            {
              width: 32,
              height: 32,
              borderRadius: '8px',
              flexShrink: 0,
              display: 'grid',
              placeItems: 'center',
              color: 'primary.main'
            },
            tonal
          ]}
        >
          <Icon icon={icon} size={16} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            component="label"
            htmlFor={inputId}
            variant="body1"
            sx={{ display: 'block', width: 'fit-content', cursor: 'pointer' }}
          >
            {title}
          </Typography>
          <Typography
            id={hintId}
            variant="caption"
            color="textSecondary"
            component="p"
          >
            {hint}
          </Typography>
        </Box>
        {control(inputId, hintId)}
      </Box>
      {children}
    </Box>
  )
}

/** A label over the fields that follow, with the choices it names. */
export function LabelledField({
  label,
  group = false,
  children
}: {
  label: string
  /** The choices are buttons, gathered under the label. */
  group?: boolean
  children: (labelId: string) => ReactNode
}): ReactElement {
  const labelId = useId()
  return (
    <Box
      role={group ? 'group' : undefined}
      aria-labelledby={group ? labelId : undefined}
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 1,
        minWidth: 0
      }}
    >
      <Typography id={labelId} variant="body2" sx={{ fontWeight: 500 }}>
        {label}
      </Typography>
      {children(labelId)}
    </Box>
  )
}

/**
 * One choice among a few, as a row of pills. Toggle buttons rather than
 * segmented tabs: a form value, with no panel to switch to.
 */
export function Segmented<T extends string>({
  labelId,
  value,
  options,
  onChange
}: {
  labelId: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}): ReactElement {
  return (
    <ToggleButtonGroup
      exclusive
      value={value}
      aria-labelledby={labelId}
      onChange={(_event, next: T | null) => {
        if (next) onChange(next)
      }}
      sx={theme => ({
        justifySelf: 'start',
        maxWidth: '100%',
        overflowX: 'auto',
        scrollbarWidth: 'none',
        p: '1px',
        borderRadius: 99,
        bgcolor: 'background.contrast',
        '&& .MuiToggleButton-root': {
          ...theme.typography.body2,
          flexShrink: 0,
          height: 34,
          px: 2,
          m: 0,
          border: 0,
          borderRadius: 99,
          textTransform: 'none',
          whiteSpace: 'nowrap',
          color: 'text.secondary',
          bgcolor: 'transparent',
          '&:hover': { bgcolor: 'action.hover' },
          '&:focus-visible': {
            outline: `2px solid ${theme.vars.palette.primary.main}`,
            outlineOffset: -2
          }
        },
        '&& .MuiToggleButton-root.Mui-selected': {
          color: 'primary.main',
          bgcolor: 'background.paper',
          boxShadow: theme.vars.shadows[1]
        }
      })}
    >
      {options.map(option => (
        <ToggleButton key={option.value} value={option.value}>
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

/** "Every [2] weeks": a number read with the words around it. */
export function InlineNumber({
  before,
  after,
  value,
  min,
  max,
  onChange
}: {
  before: string
  after: string
  value: string
  min: number
  max: number
  onChange: (value: string) => void
}): ReactElement {
  const beforeId = useId()
  const afterId = useId()
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Typography id={beforeId} variant="body2">
        {before}
      </Typography>
      <TextField
        type="number"
        value={value}
        onChange={event => {
          onChange(event.target.value)
        }}
        size="small"
        sx={{ width: 88 }}
        slotProps={{
          htmlInput: { min, max, 'aria-labelledby': `${beforeId} ${afterId}` }
        }}
      />
      <Typography id={afterId} variant="body2">
        {after}
      </Typography>
    </Box>
  )
}

/** The days of the week side by side, each pressed or not. */
export function DayToggles({
  days
}: {
  days: {
    key: number
    short: string
    name: string
    pressed: boolean
    onToggle: () => void
  }[]
}): ReactElement {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: `repeat(${String(days.length)}, minmax(0, 1fr))`,
        gap: 1
      }}
    >
      {days.map(day => (
        <ButtonBase
          key={day.key}
          aria-label={day.name}
          aria-pressed={day.pressed}
          onClick={day.onToggle}
          sx={[
            theme => ({
              ...theme.typography.body2,
              height: 32,
              borderRadius: '8px',
              bgcolor: 'action.hover',
              color: 'text.secondary',
              '&:focus-visible': {
                outline: `2px solid ${theme.vars.palette.primary.main}`
              }
            }),
            day.pressed && { color: 'primary.main', fontWeight: 500 },
            day.pressed && tonal
          ]}
        >
          {day.short}
        </ButtonBase>
      ))}
    </Box>
  )
}

/** Buttons in a wrapping row, centered or at the end of the line. */
export function ButtonRow({
  align,
  children
}: {
  align: 'center' | 'end'
  children: ReactNode
}): ReactElement {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: align === 'center' ? 'center' : 'flex-end',
        gap: align === 'center' ? 2 : 1,
        // Centered on a wide screen, the row may grow past the narrow text
        // above it; narrower, it wraps.
        ...(align === 'center' && {
          width: { lg: 'max-content' },
          ml: { lg: '50%' },
          transform: { lg: 'translateX(-50%)' }
        })
      }}
    >
      {children}
    </Box>
  )
}

/** Settings folded away under a button that unfolds them. */
export function Fold({
  label,
  open,
  onToggle,
  children
}: {
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}): ReactElement {
  const id = useId()
  return (
    <Box>
      <Button
        variant="text"
        size="small"
        aria-expanded={open}
        aria-controls={id}
        endIcon={
          <Box
            component="span"
            sx={{
              display: 'flex',
              transition: 'transform 150ms',
              transform: open ? 'rotate(180deg)' : 'none'
            }}
          >
            <Icon icon={Bottom} size={12} />
          </Box>
        }
        onClick={onToggle}
      >
        {label}
      </Button>
      <Collapse in={open} id={id}>
        <Box sx={{ display: 'grid', gap: 1.5, pt: 1.5 }}>{children}</Box>
      </Collapse>
    </Box>
  )
}
