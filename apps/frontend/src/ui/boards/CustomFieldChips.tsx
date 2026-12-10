import { Calendar, Check, Number as NumberIcon } from '@linagora/twake-icons'
import type { ReactElement } from 'react'

import { LabelChip, MetaChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import type { Task } from '@/domain/board'
import {
  fieldPeople,
  pickedOptions,
  safeLink,
  shows,
  type CustomField,
  type FieldValue
} from '@/domain/fields'
import { displayName } from '@/domain/person'
import { optionOf, useFieldNumber } from '@/ui/boards/CustomFields'
import { usePercent } from '@/ui/boards/CustomFieldTexts'
import { shortDay } from '@/ui/boards/dueLabel'
import { TYPE_ICONS } from '@/ui/boards/FieldSettings'
import { useI18n } from '@/ui/i18n/useI18n'

/** The chips a card shows of a multiselect, the rest counted. */
const CARD_OPTIONS = 3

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
  const kindChip = useKindChip()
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
          const chip = kindChip(field, value)
          if (chip) {
            return (
              <MetaChip
                key={field.id}
                icon={<Icon icon={TYPE_ICONS[field.type]} />}
                label={t('fields.chip', { name: field.name, value: chip })}
              >
                {chip}
              </MetaChip>
            )
          }
          if (field.type !== 'select' && field.type !== 'multiselect') {
            return null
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

/**
 * What a card shows of a text, percent, link or people field: the text cut
 * short, the percent, the host of the link, the names of the people; null
 * when the task has none, or for another type.
 */
function useKindChip(): (
  field: CustomField,
  value: FieldValue | undefined
) => string | null {
  const { lang } = useI18n()
  const percent = usePercent()
  const names = new Intl.ListFormat(lang, { type: 'conjunction' })
  return (field, value) => {
    switch (field.type) {
      case 'text':
        return typeof value === 'string' ? cut(value, CARD_TEXT) : null
      case 'percent':
        return typeof value === 'number' ? percent(value) : null
      case 'url': {
        const href = typeof value === 'string' ? safeLink(value) : null
        return href && new URL(href).host
      }
      case 'users': {
        const people = fieldPeople(value)
        return people.length > 0
          ? names.format(people.map(person => displayName(person)))
          : null
      }
      default:
        return null
    }
  }
}

/** The characters a card shows of a text field. */
const CARD_TEXT = 40

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

/** Whether the card has a custom field to show. */
export const hasCardFields = (task: Task, fields: CustomField[]): boolean =>
  fields.some(field => {
    const value = task.fieldValues[field.id]
    if (!shows(field.display, 'card') || value === undefined) return false
    switch (field.type) {
      case 'checkbox':
        return value === true
      case 'select':
      case 'multiselect':
        return pickedOptions(field, value).length > 0
      case 'url':
        return typeof value === 'string' && safeLink(value) !== null
      case 'users':
        return fieldPeople(value).length > 0
      case 'task':
        return false
      default:
        return true
    }
  })
