import {
  CalendarToday,
  CrossMedium,
  Number as NumberIcon,
  Pen
} from '@linagora/twake-icons'
import {
  Button,
  Dialog,
  DialogContent,
  IconButton,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import { AddReactionIcon } from '@/ds/AddReactionIcon'
import { DialogHeader } from '@/ds/DialogHeader'
import { EmojiPicker } from '@/ds/EmojiPicker'
import { Icon } from '@/ds/Icon'
import { DayPopover } from '@/ds/Pickers'
import { SettingsRow } from '@/ds/SettingsTable'
import type { Board } from '@/domain/board'
import { COLUMN_AGGREGATES, type ColumnAggregate } from '@/domain/fields'
import { BackgroundPicker } from '@/ui/boards/Backgrounds'
import { summedField } from '@/ui/boards/columnAggregate'
import { formatDay } from '@/ui/boards/dueLabel'
import { FieldSettings, SaveError } from '@/ui/boards/FieldSettings'
import { useEmojiInput } from '@/ui/boards/useEmojiInput'
import { useI18n } from '@/ui/i18n/useI18n'
import { useSetEndDate, useSetIcon } from '@/ui/queries/boards'
import { useFieldSettings } from '@/ui/queries/fields'

type Section = 'general' | 'fields' | 'columns'

const isAggregate = (value: string): value is ColumnAggregate =>
  (COLUMN_AGGREGATES as readonly string[]).includes(value)

/**
 * The board's settings, for its admins while it is not archived. `cover` is
 * off in an embed, which shows no cover to choose: it opens on Fields.
 */
export function ManageBoardDialog({
  board,
  cover,
  onClose
}: {
  board: Board
  cover: boolean
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const titleId = useId()
  const tabsId = useId()
  const sections: Section[] = ['general', 'fields', 'columns']
  const [section, setSection] = useState<Section>(cover ? 'general' : 'fields')

  return (
    <Dialog open onClose={onClose} aria-labelledby={titleId} size="medium">
      <DialogHeader
        id={titleId}
        title={t('manage.title', { name: board.name })}
        close={{ label: t('manage.close'), onClick: onClose }}
      />
      <Tabs
        value={section}
        aria-label={t('manage.sections')}
        onChange={(_event, value: Section) => {
          setSection(value)
        }}
        className="u-ph-2"
      >
        {sections.map(each => (
          <Tab
            key={each}
            value={each}
            label={t(`manage.${each}`)}
            id={`${tabsId}-${each}`}
            aria-controls={`${tabsId}-panel`}
          />
        ))}
      </Tabs>
      <DialogContent
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${section}`}
        className="u-pb-1-half"
      >
        {section === 'general' && (
          <>
            <EndDateSetting board={board} />
            <IconSetting board={board} />
            {cover && (
              <>
                <Typography
                  variant="h6"
                  component="h3"
                  className="u-mt-1 u-mb-1"
                >
                  {t('manage.cover')}
                </Typography>
                <BackgroundPicker board={board} />
              </>
            )}
          </>
        )}
        {section === 'fields' && <FieldSettings board={board} />}
        {section === 'columns' && <ColumnSettings board={board} />}
      </DialogContent>
    </Dialog>
  )
}

function EndDateSetting({ board }: { board: Board }): ReactElement {
  const { t, lang } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const save = useSetEndDate(board.id)
  const shown = board.endDate ? formatDay(board.endDate, lang) : t('dates.none')
  return (
    <>
      <SettingsRow
        icon={CalendarToday}
        label={t('manage.endDate')}
        hint={t('manage.endDateHint')}
      >
        <Button
          variant="text"
          size="small"
          aria-haspopup="dialog"
          aria-label={t('manage.pickEndDate', { day: shown })}
          endIcon={<Icon icon={Pen} size={14} />}
          onClick={event => {
            setAnchor(event.currentTarget)
          }}
        >
          {shown}
        </Button>
      </SettingsRow>
      <DayPopover
        label={t('manage.endDate')}
        anchor={anchor}
        onClose={() => {
          setAnchor(null)
        }}
        value={board.endDate ?? ''}
        onChange={day => {
          setAnchor(null)
          if (day !== (board.endDate ?? '')) save.mutate(day || null)
        }}
        picks={[{ label: t('dates.noDate'), day: '' }]}
      />
      <SaveError
        failed={save.isError}
        onRetry={() => {
          save.mutate(save.variables ?? null)
        }}
      />
    </>
  )
}

function IconSetting({ board }: { board: Board }): ReactElement {
  const { t } = useI18n()
  const { emoji } = useEmojiInput()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const save = useSetIcon(board.id)
  const shown = board.icon ?? t('manage.noIcon')
  return (
    <>
      <SettingsRow
        icon={AddReactionIcon}
        label={t('manage.icon')}
        hint={t('manage.iconHint')}
      >
        <Button
          variant="text"
          size="small"
          aria-haspopup="dialog"
          aria-label={t('manage.pickIcon', { icon: shown })}
          endIcon={<Icon icon={Pen} size={14} />}
          onClick={event => {
            setAnchor(event.currentTarget)
          }}
        >
          {shown}
        </Button>
        {board.icon && (
          <IconButton
            size="small"
            aria-label={t('manage.removeIcon')}
            onClick={() => {
              save.mutate(null)
            }}
          >
            <Icon icon={CrossMedium} size={16} />
          </IconButton>
        )}
      </SettingsRow>
      <EmojiPicker
        anchor={anchor}
        options={emoji}
        onPick={picked => {
          if (picked.unicode !== board.icon) save.mutate(picked.unicode)
        }}
        onClose={() => {
          setAnchor(null)
        }}
      />
      <SaveError
        failed={save.isError}
        onRetry={() => {
          save.mutate(save.variables ?? null)
        }}
      />
    </>
  )
}

function ColumnSettings({ board }: { board: Board }): ReactElement {
  const { t } = useI18n()
  const labelId = useId()
  const save = useFieldSettings(board.id)
  const summed = summedField(board)
  // A summed field is chosen as `field:<id>`; a board whose field is gone counts.
  const value = summed
    ? `field:${summed.id}`
    : board.columnAggregate === 'field'
      ? 'count'
      : board.columnAggregate
  const numberFields = board.customFields.filter(
    field => field.type === 'number'
  )
  const choices = COLUMN_AGGREGATES.flatMap(aggregate =>
    aggregate === 'field'
      ? numberFields.map(field => ({
          value: `field:${field.id}`,
          label: t('fields.aggregates.field', { name: field.name })
        }))
      : [{ value: aggregate, label: t(`fields.aggregates.${aggregate}`) }]
  )
  return (
    <>
      <SettingsRow
        icon={NumberIcon}
        label={t('manage.aggregate')}
        labelId={labelId}
        hint={t('manage.aggregateHint')}
      >
        <Select
          size="small"
          value={value}
          labelId={labelId}
          onChange={event => {
            const chosen = event.target.value
            if (chosen.startsWith('field:')) {
              save.mutate({
                columnAggregate: 'field',
                columnAggregateField: chosen.slice('field:'.length)
              })
            } else if (isAggregate(chosen)) {
              save.mutate({ columnAggregate: chosen })
            }
          }}
        >
          {choices.map(choice => (
            <MenuItem key={choice.value} value={choice.value}>
              {choice.label}
            </MenuItem>
          ))}
        </Select>
      </SettingsRow>
      <SaveError
        failed={save.isError}
        onRetry={() => {
          if (save.variables) save.mutate(save.variables)
        }}
      />
    </>
  )
}
