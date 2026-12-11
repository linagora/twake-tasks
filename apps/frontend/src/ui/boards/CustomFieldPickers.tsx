import { Pen, Plus } from '@linagora/twake-icons'
import {
  IconButton,
  ListItemText,
  MenuItem,
  Tooltip,
  Typography
} from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { PersonChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { PickerEmpty, PickerOption, PickerPopover } from '@/ds/Picker'
import { PropertyText } from '@/ds/SidePanel'
import { TaskLinkList, TaskLinks, TaskLinksWithEnd } from '@/ds/TaskLinks'
import {
  fieldPeople,
  MAX_FIELD_USERS,
  type CustomField,
  type FieldPerson,
  type FieldValue
} from '@/domain/fields'
import { displayName } from '@/domain/person'
import type { Change } from '@/ui/boards/CustomFieldTexts'
import { LinkRow } from '@/ui/boards/Dependencies'
import { PersonAvatar } from '@/ui/boards/PersonAvatar'
import { useI18n } from '@/ui/i18n/useI18n'
import { useFieldPeople, useTaskReferences } from '@/ui/queries/fields'
import { searchMinLength, useSearch } from '@/ui/queries/search'

/** A people field's people, each removable, and a search to add some. */
export function PeopleValue({
  boardId,
  field,
  value,
  editable,
  onChange
}: {
  boardId: string
  field: CustomField
  value: FieldValue | undefined
  editable: boolean
  onChange: Change
}): ReactElement {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const people = fieldPeople(value)
  const save = (next: FieldPerson[]) => {
    onChange(next.length > 0 ? next : null)
  }
  return (
    <>
      {people.map(person => (
        <PersonChip
          key={person.userId}
          avatar={<PersonAvatar email={person.email} name={person.name} />}
          name={displayName(person)}
          remove={
            editable
              ? {
                  label: t('fields.removePerson', {
                    name: displayName(person),
                    field: field.name
                  }),
                  disabled: false,
                  onClick: () => {
                    save(people.filter(each => each.userId !== person.userId))
                  }
                }
              : undefined
          }
        />
      ))}
      {people.length === 0 && (
        <PropertyText variant="body2">{t('fields.none')}</PropertyText>
      )}
      {editable && (
        <Tooltip title={t('fields.addPeople', { name: field.name })}>
          <IconButton
            size="small"
            aria-label={t('fields.addPeople', { name: field.name })}
            aria-haspopup="dialog"
            onClick={event => {
              setAnchor(event.currentTarget)
            }}
          >
            <Icon icon={Plus} size={14} />
          </IconButton>
        </Tooltip>
      )}
      {anchor && (
        <PeoplePicker
          boardId={boardId}
          field={field}
          anchor={anchor}
          chosen={people}
          onToggle={person => {
            save(
              people.some(each => each.userId === person.userId)
                ? people.filter(each => each.userId !== person.userId)
                : [...people, person]
            )
          }}
          onClose={() => {
            setAnchor(null)
          }}
        />
      )}
    </>
  )
}

function PeoplePicker({
  boardId,
  field,
  anchor,
  chosen,
  onToggle,
  onClose
}: {
  boardId: string
  field: CustomField
  anchor: HTMLElement
  chosen: FieldPerson[]
  onToggle: (person: FieldPerson) => void
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const found = useFieldPeople(boardId, field.id, text)
  const offered = found.data ?? []
  const isChosen = (person: FieldPerson) =>
    chosen.some(each => each.userId === person.userId)
  const full = chosen.length >= MAX_FIELD_USERS
  return (
    <PickerPopover
      label={t('fields.addPeople', { name: field.name })}
      anchor={anchor}
      onClose={onClose}
      searchLabel={t('fields.searchPeople')}
      search={text}
      onSearch={setText}
      onPickFirst={() => {
        const first = offered[0]
        if (first && (isChosen(first) || !full)) onToggle(first)
      }}
      countLabel={count => t('picker.count', { smart_count: count })}
      footer={
        found.isError ? (
          <Typography role="alert" variant="caption" color="error">
            {t('fields.peopleFailed')}
          </Typography>
        ) : (
          full && (
            <Typography variant="caption" color="textSecondary">
              {t('fields.peopleLimit', { max: MAX_FIELD_USERS })}
            </Typography>
          )
        )
      }
    >
      {found.data && offered.length === 0 ? (
        <PickerEmpty>{t('fields.noPeople')}</PickerEmpty>
      ) : (
        offered.map(person => (
          <PickerOption
            key={person.userId}
            checked={isChosen(person)}
            onToggle={() => {
              if (isChosen(person) || !full) onToggle(person)
            }}
            start={<PersonAvatar email={person.email} name={person.name} />}
          >
            <Typography variant="body2" className="u-ellipsis">
              {displayName(person)}
            </Typography>
            {person.name && (
              <Typography
                variant="caption"
                color="textSecondary"
                component="div"
                className="u-ellipsis"
              >
                {person.email}
              </Typography>
            )}
          </PickerOption>
        ))
      )}
    </PickerPopover>
  )
}

/**
 * The task a task field names, as the reader may see it, read when the panel
 * opens: a task on a board they cannot open shows as such.
 */
export function TaskValue({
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
  onChange: Change
}): ReactElement {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const references = useTaskReferences(boardId, taskId)
  const otherId = typeof value === 'string' ? value : null
  const resolved = references.data?.[field.id]
  // A task the reader cannot open, or one whose value just changed, shows as
  // the links do until it is read.
  const link =
    otherId === null
      ? null
      : resolved?.taskId === otherId
        ? resolved
        : { taskId: otherId, task: null }
  const choose = editable && (
    <Tooltip title={t('fields.chooseTask', { name: field.name })}>
      <IconButton
        size="small"
        aria-label={t('fields.chooseTask', { name: field.name })}
        aria-haspopup="dialog"
        onClick={event => {
          setAnchor(event.currentTarget)
        }}
      >
        <Icon icon={otherId ? Pen : Plus} size={14} />
      </IconButton>
    </Tooltip>
  )
  return (
    <>
      {link === null ? (
        <>
          <PropertyText variant="body2">{t('fields.none')}</PropertyText>
          {choose}
        </>
      ) : references.isPending ? (
        <PropertyText variant="body2" color="textSecondary">
          {t('fields.loadingTask')}
        </PropertyText>
      ) : references.isError ? (
        <>
          <PropertyText variant="body2" color="error">
            {t('fields.taskFailed')}
          </PropertyText>
          {choose}
        </>
      ) : (
        <TaskLinksWithEnd end={choose}>
          <TaskLinks label={field.name}>
            <TaskLinkList label={field.name}>
              <LinkRow
                link={link}
                boardId={boardId}
                remove={
                  editable
                    ? {
                        label: t('fields.clearTask', { name: field.name }),
                        disabled: false,
                        onClick: () => {
                          onChange(null)
                        }
                      }
                    : undefined
                }
              />
            </TaskLinkList>
          </TaskLinks>
        </TaskLinksWithEnd>
      )}
      {anchor && (
        <TaskPicker
          taskId={taskId}
          field={field}
          anchor={anchor}
          onPick={id => {
            if (id !== otherId) onChange(id)
            setAnchor(null)
          }}
          onClose={() => {
            setAnchor(null)
          }}
        />
      )}
    </>
  )
}

function TaskPicker({
  taskId,
  field,
  anchor,
  onPick,
  onClose
}: {
  taskId: string
  field: CustomField
  anchor: HTMLElement
  onPick: (taskId: string) => void
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const results = useSearch(text)
  const found = (results.data ?? [])
    .filter(each => each.id !== taskId)
    .slice(0, 8)
  return (
    <PickerPopover
      label={t('fields.chooseTask', { name: field.name })}
      anchor={anchor}
      onClose={onClose}
      searchLabel={t('dependencies.search')}
      search={text}
      onSearch={setText}
      onPickFirst={() => {
        if (found[0]) onPick(found[0].id)
      }}
      countLabel={count => t('picker.count', { smart_count: count })}
    >
      {text.trim().length < searchMinLength() ? (
        <PickerEmpty>{t('dependencies.typeToSearch')}</PickerEmpty>
      ) : results.data && found.length === 0 ? (
        <PickerEmpty>{t('fields.noTask')}</PickerEmpty>
      ) : (
        found.map(each => (
          <MenuItem
            key={each.id}
            onClick={() => {
              onPick(each.id)
            }}
          >
            <ListItemText
              primary={`${each.key} ${each.title}`}
              secondary={each.boardName}
              slotProps={{
                primary: { noWrap: true, variant: 'body2' },
                secondary: { noWrap: true, variant: 'caption' }
              }}
            />
          </MenuItem>
        ))
      )}
    </PickerPopover>
  )
}
