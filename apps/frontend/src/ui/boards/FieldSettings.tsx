import {
  Bell,
  BottomSelect,
  Calendar,
  CalendarToday,
  CheckList,
  CheckSquare,
  Flag,
  Hourglass,
  Label,
  Link,
  Lock,
  Number as NumberIcon,
  Pen,
  People,
  Peoples,
  Percent,
  Plus,
  Task,
  Text,
  Trash
} from '@linagora/twake-icons'
import {
  Alert,
  Button,
  IconButton,
  MenuItem,
  Select,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ElementType, type ReactElement } from 'react'

import { ConfirmDialog } from '@/ds/ConfirmDialog'
import { Icon } from '@/ds/Icon'
import { SettingsRow } from '@/ds/SettingsTable'
import type { Board } from '@/domain/board'
import {
  BUILT_IN_FIELDS,
  customDisplaysOf,
  displaysOf,
  FIELD_DISPLAYS,
  MAX_CUSTOM_FIELDS,
  type BuiltInField,
  type CustomField,
  type CustomFieldType,
  type FieldDisplay
} from '@/domain/fields'
import { CustomFieldDialog } from '@/ui/boards/CustomFieldDialog'
import { useI18n } from '@/ui/i18n/useI18n'
import { useBoardChange } from '@/ui/queries/boards'
import { useFieldSettings, useFieldUsage } from '@/ui/queries/fields'

const BUILT_IN_ICONS: Record<BuiltInField, ElementType> = {
  assignees: People,
  labels: Label,
  priority: Flag,
  dates: CalendarToday,
  timeTracking: Hourglass,
  dependencies: Lock,
  reminders: Bell
}

export const TYPE_ICONS: Record<CustomFieldType, ElementType> = {
  checkbox: CheckSquare,
  date: Calendar,
  select: BottomSelect,
  multiselect: CheckList,
  number: NumberIcon,
  text: Text,
  percent: Percent,
  url: Link,
  users: Peoples,
  task: Task
}

const isDisplay = (value: string): value is FieldDisplay =>
  (FIELD_DISPLAYS as readonly string[]).includes(value)

/** A save that failed, with a button to send it again. */
export function SaveError({
  failed,
  onRetry
}: {
  failed: boolean
  onRetry: () => void
}): ReactElement | null {
  const { t } = useI18n()
  if (!failed) return null
  return (
    <Alert
      severity="error"
      className="u-mt-1"
      action={
        <Button variant="text" size="small" onClick={onRetry}>
          {t('session.retry')}
        </Button>
      }
    >
      {t('manage.failed')}
    </Alert>
  )
}

function DisplaySelect({
  labelId,
  value,
  displays,
  onChange
}: {
  labelId: string
  value: FieldDisplay
  displays: readonly FieldDisplay[]
  onChange: (display: FieldDisplay) => void
}): ReactElement {
  const { t } = useI18n()
  return (
    <Select
      size="small"
      value={value}
      labelId={labelId}
      onChange={event => {
        if (isDisplay(event.target.value)) onChange(event.target.value)
      }}
    >
      {displays.map(display => (
        <MenuItem key={display} value={display}>
          {t(`fields.displays.${display}`)}
        </MenuItem>
      ))}
    </Select>
  )
}

function BuiltInRow({
  field,
  display,
  onChange
}: {
  field: BuiltInField
  display: FieldDisplay
  onChange: (display: FieldDisplay) => void
}): ReactElement {
  const { t } = useI18n()
  const labelId = useId()
  return (
    <SettingsRow
      icon={BUILT_IN_ICONS[field]}
      label={t(`fields.names.${field}`)}
      labelId={labelId}
    >
      <DisplaySelect
        labelId={labelId}
        value={display}
        displays={displaysOf(field)}
        onChange={onChange}
      />
    </SettingsRow>
  )
}

/** Where the board shows each of its fields, and its own fields. */
export function FieldSettings({ board }: { board: Board }): ReactElement {
  const { t } = useI18n()
  const save = useFieldSettings(board.id)
  const [editing, setEditing] = useState<CustomField | 'new' | null>(null)
  const [deleting, setDeleting] = useState<CustomField | null>(null)
  const full = board.customFields.length >= MAX_CUSTOM_FIELDS

  return (
    <>
      <Typography variant="h6" component="h3">
        {t('manage.builtIn')}
      </Typography>
      {BUILT_IN_FIELDS.map(field => (
        <BuiltInRow
          key={field}
          field={field}
          display={board.fields[field]}
          onChange={display => {
            save.mutate({ fields: { [field]: display } })
          }}
        />
      ))}
      <SaveError
        failed={save.isError}
        onRetry={() => {
          if (save.variables) save.mutate(save.variables)
        }}
      />
      <Typography variant="h6" component="h3" className="u-mt-2">
        {t('manage.custom')}
      </Typography>
      <Typography variant="body2" color="textSecondary">
        {t('manage.customHint', { max: MAX_CUSTOM_FIELDS })}
      </Typography>
      {board.customFields.map(field => (
        <CustomFieldRow
          key={field.id}
          board={board}
          field={field}
          onEdit={() => {
            setEditing(field)
          }}
          onDelete={() => {
            setDeleting(field)
          }}
        />
      ))}
      <Tooltip
        title={full ? t('fields.limit', { max: MAX_CUSTOM_FIELDS }) : ''}
        describeChild
      >
        <span>
          <Button
            variant="secondary"
            className="u-mt-1"
            startIcon={<Icon icon={Plus} />}
            disabled={full}
            onClick={() => {
              setEditing('new')
            }}
          >
            {t('fields.new')}
          </Button>
        </span>
      </Tooltip>
      {editing && (
        <CustomFieldDialog
          boardId={board.id}
          field={editing === 'new' ? undefined : editing}
          onClose={() => {
            setEditing(null)
          }}
        />
      )}
      {deleting && (
        <DeleteFieldDialog
          boardId={board.id}
          field={deleting}
          onClose={() => {
            setDeleting(null)
          }}
        />
      )}
    </>
  )
}

function CustomFieldRow({
  board,
  field,
  onEdit,
  onDelete
}: {
  board: Board
  field: CustomField
  onEdit: () => void
  onDelete: () => void
}): ReactElement {
  const { t } = useI18n()
  const labelId = useId()
  const save = useBoardChange(board.id, (api, display: FieldDisplay) =>
    api.editCustomField(board.id, field.id, { display })
  )
  const shown = save.isPending ? save.variables : field.display

  return (
    <SettingsRow
      icon={TYPE_ICONS[field.type]}
      label={field.name}
      labelId={labelId}
      hint={t(`fields.types.${field.type}`)}
    >
      <DisplaySelect
        labelId={labelId}
        value={shown}
        displays={customDisplaysOf(field.type)}
        onChange={display => {
          save.mutate(display)
        }}
      />
      <Tooltip title={t('fields.edit', { name: field.name })}>
        <IconButton
          size="small"
          aria-label={t('fields.edit', { name: field.name })}
          aria-haspopup="dialog"
          onClick={onEdit}
        >
          <Icon icon={Pen} size={16} />
        </IconButton>
      </Tooltip>
      <Tooltip title={t('fields.delete', { name: field.name })}>
        <IconButton
          size="small"
          aria-label={t('fields.delete', { name: field.name })}
          aria-haspopup="dialog"
          onClick={onDelete}
        >
          <Icon icon={Trash} size={16} />
        </IconButton>
      </Tooltip>
      {save.isError && (
        <Typography role="alert" variant="caption" color="error">
          {t('manage.failed')}
        </Typography>
      )}
    </SettingsRow>
  )
}

/** Tells how many tasks lose their value before deleting the field. */
function DeleteFieldDialog({
  boardId,
  field,
  onClose
}: {
  boardId: string
  field: CustomField
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const usage = useFieldUsage(boardId, field.id)
  const remove = useBoardChange(boardId, api =>
    api.deleteCustomField(boardId, field.id)
  )
  return (
    <ConfirmDialog
      labels={{
        title: t('fields.deleteTitle', { name: field.name }),
        text:
          usage.data === undefined
            ? t(usage.isError ? 'fields.deleteUncounted' : 'fields.counting')
            : t('fields.deleteText', { smart_count: usage.data }),
        cancel: t('board.cancel'),
        confirm: t('fields.confirmDelete')
      }}
      pending={remove.isPending || usage.isPending}
      error={remove.isError && t('fields.deleteFailed')}
      onCancel={onClose}
      onConfirm={() => {
        remove.mutate(undefined, { onSuccess: onClose })
      }}
    />
  )
}
