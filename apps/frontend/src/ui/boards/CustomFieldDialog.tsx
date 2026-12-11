import { CrossSmall, Down, Plus, Up } from '@linagora/twake-icons'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import { ApiError, type OptionDraft } from '@/application/boards'
import { ColorField, leastUsedColor, swatchName } from '@/ds/ColorPicker'
import { DialogHeader } from '@/ds/DialogHeader'
import { Icon } from '@/ds/Icon'
import { labelName } from '@/domain/board'
import {
  CUSTOM_FIELD_TYPES,
  hasOptions,
  MAX_CUSTOM_FIELDS,
  MAX_FIELD_OPTIONS,
  MAX_FIELD_UNIT,
  type CustomField,
  type CustomFieldType
} from '@/domain/fields'
import { selectOnMount } from '@/ui/focusOnMount'
import { useI18n } from '@/ui/i18n/useI18n'
import { useBoardChange } from '@/ui/queries/boards'

/** An option as typed: `key` tells the rows apart before the server names it. */
type Row = OptionDraft & { key: string }

let rowCount = 0
const newKey = () => {
  rowCount += 1
  return `new-${String(rowCount)}`
}

const isType = (value: string): value is CustomFieldType =>
  (CUSTOM_FIELD_TYPES as readonly string[]).includes(value)

/** The order the types are offered in: the plainest first. */
const OFFERED_TYPES = [
  'checkbox',
  'text',
  'date',
  'number',
  'percent',
  'select',
  'multiselect',
  'url',
  'users',
  'task'
] as const satisfies readonly CustomFieldType[]

/** Two names that the server takes as one, whatever their case. */
const sameName = (a: string, b: string) =>
  labelName(a).toLowerCase() === labelName(b).toLowerCase()

/**
 * A custom field's name and type, for a select or a multiselect its options
 * in their order, each with an optional color as labels have, and for a
 * number its unit. Its type is chosen once.
 */
export function CustomFieldDialog({
  boardId,
  field,
  onClose
}: {
  boardId: string
  /** The field to edit, or undefined to create one */
  field?: CustomField | undefined
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const titleId = useId()
  const [name, setName] = useState(field?.name ?? '')
  const [type, setType] = useState<CustomFieldType>(field?.type ?? 'checkbox')
  const [rows, setRows] = useState<Row[]>(
    () => field?.options.map(option => ({ ...option, key: option.id })) ?? []
  )
  const [unit, setUnit] = useState(field?.unit ?? '')
  const typedUnit = unit.trim() || null
  const withOptions = hasOptions(type)
  const number = type === 'number'
  const save = useBoardChange(boardId, (api, options: OptionDraft[]) => {
    const trimmed = labelName(name)
    return field
      ? api.editCustomField(boardId, field.id, {
          ...(trimmed !== field.name && { name: trimmed }),
          ...(withOptions && { options }),
          ...(number && typedUnit !== field.unit && { unit: typedUnit })
        })
      : api.createCustomField(boardId, {
          name: trimmed,
          type,
          ...(withOptions && { options }),
          ...(number && typedUnit && { unit: typedUnit })
        })
  })
  const code = save.error instanceof ApiError ? save.error.code : null
  const named = rows.filter(row => labelName(row.name) !== '')
  const duplicate = named.some((row, at) =>
    named.slice(0, at).some(other => sameName(other.name, row.name))
  )
  // An option the tasks may hold is removed with its button, never by
  // clearing its name, which would take it off them unasked.
  const unnamed = rows.some(
    row => row.id !== undefined && labelName(row.name) === ''
  )
  const set = (key: string, changes: Partial<Row>) => {
    save.reset()
    setRows(current =>
      current.map(row => (row.key === key ? { ...row, ...changes } : row))
    )
  }
  const move = (at: number, by: -1 | 1) => {
    setRows(current => {
      const next = [...current]
      const [row] = next.splice(at, 1)
      if (row) next.splice(at + by, 0, row)
      return next
    })
  }
  const colorName = (value: string) => {
    const swatch = swatchName(value)
    return swatch
      ? t(`colors.${swatch}`)
      : t('colors.custom', { hex: value.toUpperCase() })
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby={titleId} size="medium">
      <form
        onSubmit={event => {
          event.preventDefault()
          if (duplicate || unnamed) return
          // A field without options whose name and unit did not change has
          // nothing to send.
          if (
            field &&
            !withOptions &&
            labelName(name) === field.name &&
            (!number || typedUnit === field.unit)
          ) {
            onClose()
            return
          }
          save.mutate(
            named.map(({ id, name: optionName, color }) => ({
              ...(id !== undefined && { id }),
              name: labelName(optionName),
              color
            })),
            { onSuccess: onClose }
          )
        }}
      >
        <DialogHeader
          id={titleId}
          title={t(field ? 'fields.editTitle' : 'fields.newTitle')}
          close={{ label: t('manage.close'), onClick: onClose }}
        />
        <DialogContent className="u-pb-1-half">
          <Stack spacing={2}>
            <TextField
              label={t('fields.name')}
              value={name}
              onChange={event => {
                setName(event.target.value)
                save.reset()
              }}
              required
              fullWidth
              inputRef={selectOnMount}
              error={code === 'field_name_taken'}
              helperText={
                code === 'field_name_taken' &&
                t('fields.nameTaken', { name: labelName(name) })
              }
              slotProps={{
                inputLabel: { required: false },
                htmlInput: { maxLength: 50 }
              }}
            />
            <TextField
              select
              label={t('fields.type')}
              value={type}
              disabled={field !== undefined}
              helperText={field && t('fields.typeFixed')}
              onChange={event => {
                if (isType(event.target.value)) setType(event.target.value)
              }}
            >
              {OFFERED_TYPES.map(each => (
                <MenuItem key={each} value={each}>
                  {t(`fields.types.${each}`)}
                </MenuItem>
              ))}
            </TextField>
            {number && (
              <TextField
                label={t('fields.unit')}
                value={unit}
                onChange={event => {
                  setUnit(event.target.value)
                  save.reset()
                }}
                helperText={t('fields.unitHint')}
                slotProps={{ htmlInput: { maxLength: MAX_FIELD_UNIT } }}
              />
            )}
            {withOptions && (
              <OptionRows
                rows={rows}
                colorName={colorName}
                onChange={set}
                onMove={move}
                onRemove={key => {
                  setRows(current => current.filter(row => row.key !== key))
                }}
                onAdd={() => {
                  setRows(current => [
                    ...current,
                    {
                      key: newKey(),
                      name: '',
                      color: leastUsedColor(current.map(row => row.color))
                    }
                  ])
                }}
              />
            )}
            {field && withOptions && (
              <Typography variant="caption" color="textSecondary">
                {t('fields.removedOptions')}
              </Typography>
            )}
            {duplicate && (
              <Typography role="alert" color="error">
                {t('fields.duplicateOption')}
              </Typography>
            )}
            {unnamed && (
              <Typography role="alert" color="error">
                {t('fields.unnamedOption')}
              </Typography>
            )}
            {save.isError && code !== 'field_name_taken' && (
              <Typography role="alert" color="error">
                {code === 'too_many_fields'
                  ? t('fields.limit', { max: MAX_CUSTOM_FIELDS })
                  : t('fields.saveFailed')}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <Divider />
        <DialogActions>
          <Button variant="text" onClick={onClose}>
            {t('board.cancel')}
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={
              save.isPending || !labelName(name) || duplicate || unnamed
            }
          >
            {t(field ? 'board.save' : 'fields.create')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function OptionRows({
  rows,
  colorName,
  onChange,
  onMove,
  onRemove,
  onAdd
}: {
  rows: Row[]
  colorName: (color: string) => string
  onChange: (key: string, changes: Partial<Row>) => void
  onMove: (at: number, by: -1 | 1) => void
  onRemove: (key: string) => void
  onAdd: () => void
}): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <Typography id={headingId} variant="subtitle2" component="h3">
        {t('fields.options')}
      </Typography>
      <Stack spacing={1} className="u-mt-half">
        {rows.map((row, at) => {
          const shown = row.name || t('fields.optionNumber', { number: at + 1 })
          return (
            <Stack
              key={row.key}
              direction="row"
              spacing={1}
              className="u-flex-items-center"
            >
              <ColorField
                label={t('fields.optionColor', { name: shown })}
                buttonLabel={
                  row.color
                    ? t('colors.current', {
                        label: t('fields.optionColor', { name: shown }),
                        color: colorName(row.color)
                      })
                    : t('fields.optionColor', { name: shown })
                }
                customLabel={t('labelDialog.customColor')}
                cancelLabel={t('board.cancel')}
                saveLabel={t('board.save')}
                colorName={colorName}
                value={row.color}
                onChange={color => {
                  onChange(row.key, { color })
                }}
              />
              <TextField
                label={t('fields.optionNumber', { number: at + 1 })}
                value={row.name}
                fullWidth
                onChange={event => {
                  onChange(row.key, { name: event.target.value })
                }}
                slotProps={{ htmlInput: { maxLength: 50 } }}
              />
              <IconButton
                size="small"
                aria-label={t('fields.moveUp', { name: shown })}
                disabled={at === 0}
                onClick={() => {
                  onMove(at, -1)
                }}
              >
                <Icon icon={Up} size={16} />
              </IconButton>
              <IconButton
                size="small"
                aria-label={t('fields.moveDown', { name: shown })}
                disabled={at === rows.length - 1}
                onClick={() => {
                  onMove(at, 1)
                }}
              >
                <Icon icon={Down} size={16} />
              </IconButton>
              <IconButton
                size="small"
                aria-label={t('fields.removeOption', { name: shown })}
                onClick={() => {
                  onRemove(row.key)
                }}
              >
                <Icon icon={CrossSmall} size={16} />
              </IconButton>
            </Stack>
          )
        })}
        <div>
          <Button
            variant="text"
            startIcon={<Icon icon={Plus} />}
            disabled={rows.length >= MAX_FIELD_OPTIONS}
            onClick={onAdd}
          >
            {t('fields.addOption')}
          </Button>
        </div>
      </Stack>
    </section>
  )
}
