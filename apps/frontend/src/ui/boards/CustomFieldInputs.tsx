import { Pen } from '@linagora/twake-icons'
import {
  IconButton,
  InputAdornment,
  TextField,
  Tooltip
} from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { LabelChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { Menu } from '@/ds/Menu'
import { PickerOption } from '@/ds/Picker'
import { PropertyText } from '@/ds/SidePanel'
import {
  editableNumber,
  parseFieldNumber,
  pickedOptions,
  type CustomField,
  type FieldValue
} from '@/domain/fields'
import { useI18n } from '@/ui/i18n/useI18n'

/** The options of a multiselect, checked in a menu: each pick sends them all. */
export function MultiselectValue({
  field,
  value,
  editable,
  onChange
}: {
  field: CustomField
  value: FieldValue | undefined
  editable: boolean
  onChange: (value: FieldValue | null) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const picked = pickedOptions(field, value)
  const none = t('fields.none')
  const ids = picked.map(each => each.id)
  const names = new Intl.ListFormat(lang, { type: 'conjunction' }).format(
    picked.map(each => each.name)
  )
  return (
    <>
      {picked.map(each => (
        <LabelChip key={each.id} name={each.name} color={each.color} />
      ))}
      {picked.length === 0 && (
        <PropertyText variant="body2">{none}</PropertyText>
      )}
      {editable && (
        <Tooltip title={field.name}>
          <IconButton
            size="small"
            aria-haspopup="menu"
            aria-expanded={anchor !== null}
            aria-label={t('fields.chooseOptions', {
              name: field.name,
              value: picked.length > 0 ? names : none
            })}
            onClick={event => {
              setAnchor(event.currentTarget)
            }}
          >
            <Icon icon={Pen} size={14} />
          </IconButton>
        </Tooltip>
      )}
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => {
          setAnchor(null)
        }}
        slotProps={{ list: { 'aria-label': field.name } }}
      >
        {field.options.map(each => (
          <PickerOption
            key={each.id}
            checked={ids.includes(each.id)}
            onToggle={() => {
              const next = ids.includes(each.id)
                ? ids.filter(id => id !== each.id)
                : field.options
                    .map(option => option.id)
                    .filter(id => id === each.id || ids.includes(id))
              onChange(next.length > 0 ? next : null)
            }}
          >
            <LabelChip name={each.name} color={each.color} />
          </PickerOption>
        ))}
      </Menu>
    </>
  )
}

/** A number typed, saved once left or on Enter; Escape puts it back. */
export function NumberValue({
  field,
  labelId,
  value,
  onChange
}: {
  field: CustomField
  labelId: string
  value: number | null
  onChange: (value: FieldValue | null) => void
}): ReactElement {
  const { t, lang } = useI18n()
  // What is typed, until it is left; null shows the task's own value.
  const [draft, setDraft] = useState<string | null>(null)
  const parsed = draft === null ? null : parseFieldNumber(draft, lang)
  const refused = parsed && 'refused' in parsed ? parsed.refused : null
  const keep = () => {
    if (!parsed || 'refused' in parsed) return
    if (parsed.value !== value) onChange(parsed.value)
    setDraft(null)
  }
  return (
    <TextField
      size="small"
      // Text, so that a decimal comma reaches the parsing in every locale.
      value={draft ?? (value === null ? '' : editableNumber(value, lang))}
      error={refused !== null}
      helperText={refused && t(`fields.numberRefused.${refused}`)}
      onChange={event => {
        setDraft(event.target.value)
      }}
      onBlur={keep}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          keep()
        }
        if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation()
          setDraft(null)
        }
      }}
      className="u-maw-4"
      slotProps={{
        htmlInput: { inputMode: 'decimal', 'aria-labelledby': labelId },
        input: {
          endAdornment: field.unit && (
            <InputAdornment position="end">{field.unit}</InputAdornment>
          )
        }
      }}
    />
  )
}
