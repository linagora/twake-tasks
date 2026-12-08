import { Calendar, Check, Number as NumberIcon } from '@linagora/twake-icons'
import { Button, Checkbox, Typography } from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import { LabelChip, MetaChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { DayPopover } from '@/ds/Pickers'
import { Property, PropertySelect, PropertyText } from '@/ds/SidePanel'
import type { Task } from '@/domain/board'
import {
  pickedOptions,
  shows,
  type CustomField,
  type FieldValue
} from '@/domain/fields'
import { inDays, shortDay } from '@/ui/boards/dueLabel'
import { MultiselectValue, NumberValue } from '@/ui/boards/CustomFieldInputs'
import { TYPE_ICONS } from '@/ui/boards/FieldSettings'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSetFieldValue } from '@/ui/queries/fields'

const optionOf = (field: CustomField, value: FieldValue | undefined) =>
  field.type === 'select' ? pickedOptions(field, value)[0] : undefined

/** The chips a card shows of a multiselect, the rest counted. */
const CARD_OPTIONS = 3

/** A number field's value as read: "1,500.5 pts". */
function useFieldNumber(): (field: CustomField, value: number) => string {
  const { lang } = useI18n()
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 })
  return (field, value) =>
    field.unit ? `${format.format(value)} ${field.unit}` : format.format(value)
}

/** A row of the task panel for each custom field the board shows. */
export function CustomFields({
  task,
  boardId,
  fields,
  editable
}: {
  task: Task
  boardId: string
  fields: CustomField[]
  editable: boolean
}): ReactElement {
  const set = useSetFieldValue(boardId, task.id)
  const { t } = useI18n()
  return (
    <>
      {fields
        .filter(field => shows(field.display, 'detail'))
        .map(field => (
          <FieldRow
            key={field.id}
            field={field}
            value={task.fieldValues[field.id]}
            editable={editable}
            onChange={value => {
              set.mutate({ fieldId: field.id, value })
            }}
          />
        ))}
      {set.isError && (
        <Typography role="alert" variant="caption" color="error">
          {t('fields.valueFailed')}
        </Typography>
      )}
    </>
  )
}

function FieldRow({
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
  const labelId = useId()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const none = t('fields.none')
  const option = optionOf(field, value)
  const day = field.type === 'date' && typeof value === 'string' ? value : null
  const number = useFieldNumber()

  return (
    <Property
      id={labelId}
      icon={<Icon icon={TYPE_ICONS[field.type]} />}
      label={field.name}
    >
      {field.type === 'checkbox' && (
        <Checkbox
          size="small"
          checked={value === true}
          disabled={!editable}
          onChange={event => {
            onChange(event.target.checked ? true : null)
          }}
          slotProps={{ input: { 'aria-labelledby': labelId } }}
        />
      )}
      {field.type === 'date' &&
        (editable ? (
          <>
            <Button
              variant="text"
              size="small"
              aria-haspopup="dialog"
              aria-label={t('fields.pickDay', {
                name: field.name,
                day: day ? shortDay(day, lang) : none
              })}
              onClick={event => {
                setAnchor(event.currentTarget)
              }}
            >
              {day ? shortDay(day, lang) : none}
            </Button>
            <DayPopover
              label={field.name}
              anchor={anchor}
              onClose={() => {
                setAnchor(null)
              }}
              value={day ?? ''}
              onChange={next => {
                setAnchor(null)
                if (next !== (day ?? '')) onChange(next || null)
              }}
              picks={[
                { label: t('dates.today'), day: inDays(0) },
                { label: t('dates.tomorrow'), day: inDays(1) },
                { label: t('dates.noDate'), day: '' }
              ]}
            />
          </>
        ) : (
          <PropertyText variant="body2">
            {day ? shortDay(day, lang) : none}
          </PropertyText>
        ))}
      {field.type === 'select' &&
        (editable ? (
          <PropertySelect
            labelId={labelId}
            value={option?.id ?? ''}
            options={[
              { value: '', label: none },
              ...field.options.map(each => ({
                value: each.id,
                label: <LabelChip name={each.name} color={each.color} />
              }))
            ]}
            onChange={next => {
              onChange(next || null)
            }}
          />
        ) : option ? (
          <LabelChip name={option.name} color={option.color} />
        ) : (
          <PropertyText variant="body2">{none}</PropertyText>
        ))}
      {field.type === 'multiselect' && (
        <MultiselectValue
          field={field}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
      {field.type === 'number' &&
        (editable ? (
          <NumberValue
            field={field}
            labelId={labelId}
            value={typeof value === 'number' ? value : null}
            onChange={onChange}
          />
        ) : (
          <PropertyText variant="body2">
            {typeof value === 'number' ? number(field, value) : none}
          </PropertyText>
        ))}
    </Property>
  )
}

/** On a card, the custom fields shown there that the task has a value for. */
export function CustomFieldChips({
  task,
  fields
}: {
  task: Task
  fields: CustomField[]
}): ReactElement {
  const { t, lang } = useI18n()
  const number = useFieldNumber()
  return (
    <>
      {fields
        .filter(field => shows(field.display, 'card'))
        .map(field => {
          const value = task.fieldValues[field.id]
          if (field.type === 'checkbox') {
            return (
              value === true && (
                <MetaChip
                  key={field.id}
                  icon={<Icon icon={Check} />}
                  label={field.name}
                >
                  {field.name}
                </MetaChip>
              )
            )
          }
          if (field.type === 'date') {
            if (typeof value !== 'string') return null
            const day = shortDay(value, lang)
            return (
              <MetaChip
                key={field.id}
                icon={<Icon icon={Calendar} />}
                label={t('fields.chip', { name: field.name, value: day })}
              >
                {t('fields.chip', { name: field.name, value: day })}
              </MetaChip>
            )
          }
          if (field.type === 'number') {
            if (typeof value !== 'number') return null
            const shown = t('fields.chip', {
              name: field.name,
              value: number(field, value)
            })
            return (
              <MetaChip
                key={field.id}
                icon={<Icon icon={NumberIcon} />}
                label={shown}
              >
                {shown}
              </MetaChip>
            )
          }
          if (field.type === 'multiselect') {
            const picked = pickedOptions(field, value)
            const rest = picked.slice(CARD_OPTIONS)
            return [
              ...picked
                .slice(0, CARD_OPTIONS)
                .map(each => (
                  <LabelChip
                    key={`${field.id}-${each.id}`}
                    name={each.name}
                    color={each.color}
                  />
                )),
              rest.length > 0 && (
                <MetaChip
                  key={`${field.id}-more`}
                  icon={null}
                  label={t('fields.moreOptionsLabel', {
                    names: new Intl.ListFormat(lang, {
                      type: 'conjunction'
                    }).format(rest.map(each => each.name))
                  })}
                >
                  {t('fields.moreOptions', { count: rest.length })}
                </MetaChip>
              )
            ]
          }
          const option = optionOf(field, value)
          return (
            option && (
              <LabelChip
                key={field.id}
                name={option.name}
                color={option.color}
              />
            )
          )
        })}
    </>
  )
}

/** Whether the card has a custom field to show. */
export const hasCardFields = (task: Task, fields: CustomField[]): boolean =>
  fields.some(field => {
    const value = task.fieldValues[field.id]
    return (
      shows(field.display, 'card') &&
      (field.type === 'checkbox'
        ? value === true
        : field.type === 'date'
          ? typeof value === 'string'
          : field.type === 'number'
            ? typeof value === 'number'
            : pickedOptions(field, value).length > 0)
    )
  })
