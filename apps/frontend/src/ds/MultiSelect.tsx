import { Check } from '@linagora/twake-icons'
import { Box, MenuItem, Select } from '@linagora/twake-mui'
import { useRef, type ReactElement } from 'react'

import { Icon } from '@/ds/Icon'
import { propertySelectSx } from '@/ds/SidePanel'

/**
 * The value of a property row, named by its label `labelId`. `shown` is what
 * it reads, picks or none. Picks keep the options' order.
 */
export function MultiSelect<T extends string>({
  labelId,
  options,
  value,
  shown,
  onChange
}: {
  labelId: string
  options: { value: T; name: string }[]
  value: T[]
  shown: string
  onChange: (value: T[]) => void
}): ReactElement {
  return (
    <Select
      size="small"
      multiple
      displayEmpty
      labelId={labelId}
      value={value}
      renderValue={() => shown}
      onChange={event => {
        const picked: unknown = event.target.value
        if (!Array.isArray(picked)) return
        onChange(
          options.flatMap(option =>
            picked.includes(option.value) ? [option.value] : []
          )
        )
      }}
      MenuProps={{ slotProps: { paper: { sx: { maxWidth: 360 } } } }}
      sx={propertySelectSx}
    >
      {options.map(option => (
        <MenuItem key={option.value} value={option.value} sx={{ gap: 1.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }} className="u-ellipsis">
            {option.name}
          </Box>
          <Box
            component="span"
            sx={{ display: 'flex', color: 'primary.main', width: 16 }}
          >
            {value.includes(option.value) && <Icon icon={Check} size={16} />}
          </Box>
        </MenuItem>
      ))}
    </Select>
  )
}

/**
 * Reads as a `MultiSelect`, but opens a picker of its own, a dialog, from
 * the element `onOpen` gets.
 */
export function PickerSelect({
  labelId,
  value,
  shown,
  expanded,
  onOpen
}: {
  labelId: string
  value: string[]
  shown: string
  expanded: boolean
  onOpen: (anchor: HTMLElement | null) => void
}): ReactElement {
  const field = useRef<HTMLDivElement>(null)
  return (
    <Select
      ref={field}
      size="small"
      multiple
      displayEmpty
      labelId={labelId}
      value={value}
      open={false}
      onOpen={() => {
        onOpen(field.current)
      }}
      renderValue={() => shown}
      SelectDisplayProps={{
        'aria-haspopup': 'dialog',
        'aria-expanded': expanded
      }}
      sx={propertySelectSx}
    >
      {[]}
    </Select>
  )
}
