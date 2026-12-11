import { LinkOut } from '@linagora/twake-icons'
import {
  IconButton,
  InputAdornment,
  Link,
  TextField,
  Tooltip
} from '@linagora/twake-mui'
import { useState, type ReactElement, type ReactNode } from 'react'

import { Icon } from '@/ds/Icon'
import { PercentMeter } from '@/ds/Progress'
import { PropertyText } from '@/ds/SidePanel'
import {
  fieldText,
  MAX_FIELD_TEXT,
  MAX_FIELD_URL,
  parsePercent,
  safeLink,
  type CustomField,
  type FieldValue
} from '@/domain/fields'
import { useI18n } from '@/ui/i18n/useI18n'

export type Change = (value: FieldValue | null) => void

/**
 * A line typed and saved once left or on Enter, Escape puts it back; `parse`
 * gives the value, or undefined when it is refused.
 */
function TypedValue<T extends FieldValue>({
  labelId,
  shown,
  current,
  parse,
  refusal,
  onChange,
  inputMode,
  maxLength,
  placeholder,
  end,
  className
}: {
  labelId: string
  shown: string
  current: T | null
  parse: (typed: string) => T | null | undefined
  refusal: string
  onChange: Change
  inputMode?: 'text' | 'numeric' | 'url'
  maxLength: number
  placeholder?: string
  end?: ReactNode
  className?: string
}): ReactElement {
  // What is typed, until it is left; null shows the task's own value.
  const [draft, setDraft] = useState<string | null>(null)
  const parsed = draft === null ? null : parse(draft)
  const refused = draft !== null && parsed === undefined
  const keep = () => {
    if (draft === null || parsed === undefined) return
    if (parsed !== current) onChange(parsed)
    setDraft(null)
  }
  return (
    <TextField
      size="small"
      fullWidth
      value={draft ?? shown}
      error={refused}
      helperText={refused && refusal}
      placeholder={placeholder}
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
      className={className}
      slotProps={{
        htmlInput: {
          inputMode: inputMode ?? 'text',
          maxLength,
          'aria-labelledby': labelId
        },
        input: {
          endAdornment: end && (
            <InputAdornment position="end">{end}</InputAdornment>
          )
        }
      }}
    />
  )
}

/** A text field's line. */
export function TextValue({
  labelId,
  value,
  editable,
  onChange
}: {
  labelId: string
  value: FieldValue | undefined
  editable: boolean
  onChange: Change
}): ReactElement {
  const { t } = useI18n()
  const text = typeof value === 'string' ? value : null
  if (!editable) {
    return (
      <PropertyText variant="body2">{text ?? t('fields.none')}</PropertyText>
    )
  }
  return (
    <TypedValue
      labelId={labelId}
      shown={text ?? ''}
      current={text}
      parse={typed =>
        typed.trim() === '' ? null : (fieldText(typed) ?? undefined)
      }
      refusal={t('fields.textRefused', { max: MAX_FIELD_TEXT })}
      maxLength={MAX_FIELD_TEXT}
      onChange={onChange}
    />
  )
}

/** A percent as read: "40 %" in French, "40%" in English. */
export function usePercent(): (value: number) => string {
  const { lang } = useI18n()
  const format = new Intl.NumberFormat(lang, { style: 'percent' })
  return value => format.format(value / 100)
}

/** A percent field's value, with a bar of how far it is. */
export function PercentValue({
  labelId,
  value,
  editable,
  onChange
}: {
  labelId: string
  value: FieldValue | undefined
  editable: boolean
  onChange: Change
}): ReactElement {
  const { t } = useI18n()
  const percent = usePercent()
  const number = typeof value === 'number' ? value : null
  return (
    <PercentMeter value={number}>
      {editable ? (
        <TypedValue
          labelId={labelId}
          shown={number === null ? '' : String(number)}
          current={number}
          parse={typed => {
            const parsed = parsePercent(typed)
            return 'refused' in parsed ? undefined : parsed.value
          }}
          refusal={t('fields.percentRefused')}
          inputMode="numeric"
          maxLength={5}
          end="%"
          onChange={onChange}
        />
      ) : (
        <PropertyText variant="body2">
          {number === null ? t('fields.none') : percent(number)}
        </PropertyText>
      )}
    </PercentMeter>
  )
}

/** The host and path of a link, without the scheme: "example.com/docs". */
export const shortLink = (href: string): string => {
  const url = new URL(href)
  const path = `${url.pathname}${url.search}${url.hash}`
  return `${url.host}${path === '/' ? '' : path}`
}

/**
 * A link field's address, opened in a new tab without telling the page it
 * opens where it came from. Checked again before it becomes a link.
 */
function OpenLink({
  href,
  label
}: {
  href: string
  label: string
}): ReactElement {
  return (
    <Tooltip title={label}>
      <IconButton
        size="small"
        component="a"
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        aria-label={label}
      >
        <Icon icon={LinkOut} size={14} />
      </IconButton>
    </Tooltip>
  )
}

export function UrlValue({
  labelId,
  field,
  value,
  editable,
  onChange
}: {
  labelId: string
  field: CustomField
  value: FieldValue | undefined
  editable: boolean
  onChange: Change
}): ReactElement {
  const { t } = useI18n()
  const stored = typeof value === 'string' ? value : null
  const href = stored === null ? null : safeLink(stored)
  const open = href && (
    <OpenLink
      href={href}
      label={t('fields.openLink', { name: field.name, link: shortLink(href) })}
    />
  )
  if (!editable) {
    return href ? (
      <PropertyText variant="body2" className="u-ellipsis">
        <Link
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          underline="hover"
        >
          {shortLink(href)}
        </Link>
      </PropertyText>
    ) : (
      <PropertyText variant="body2">{t('fields.none')}</PropertyText>
    )
  }
  return (
    <TypedValue
      labelId={labelId}
      shown={stored ?? ''}
      current={stored}
      parse={typed =>
        typed.trim() === '' ? null : (safeLink(typed) ?? undefined)
      }
      refusal={t('fields.urlRefused')}
      inputMode="url"
      maxLength={MAX_FIELD_URL}
      placeholder="https://"
      end={open}
      onChange={onChange}
    />
  )
}
