import { Button, Checkbox, Typography } from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import { LabelChip } from '@/ds/Columns'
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
import { PeopleValue, TaskValue } from '@/ui/boards/CustomFieldPickers'
import { PercentValue, TextValue, UrlValue } from '@/ui/boards/CustomFieldTexts'
import { TYPE_ICONS } from '@/ui/boards/FieldSettings'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSetFieldValue } from '@/ui/queries/fields'

export const optionOf = (field: CustomField, value: FieldValue | undefined) =>
  field.type === 'select' ? pickedOptions(field, value)[0] : undefined

/** A number field's value as read: "1,500.5 pts". */
export function useFieldNumber(): (
  field: CustomField,
  value: number
) => string {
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
            boardId={boardId}
            taskId={task.id}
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
  boardId,
  taskId,
  field,
  value,
  editable,
  onChange
}: {
  boardId: string
  taskId: string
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
      {field.type === 'text' && (
        <TextValue
          labelId={labelId}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
      {field.type === 'percent' && (
        <PercentValue
          labelId={labelId}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
      {field.type === 'url' && (
        <UrlValue
          labelId={labelId}
          field={field}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
      {field.type === 'users' && (
        <PeopleValue
          boardId={boardId}
          field={field}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
      {field.type === 'task' && (
        <TaskValue
          boardId={boardId}
          taskId={taskId}
          field={field}
          value={value}
          editable={editable}
          onChange={onChange}
        />
      )}
    </Property>
  )
}
