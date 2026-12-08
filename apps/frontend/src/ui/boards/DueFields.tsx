import { ClockOutline, Sync } from '@linagora/twake-icons'
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  MenuItem,
  Select,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import type { TaskChanges } from '@/application/boards'
import { Icon } from '@/ds/Icon'
import {
  DayCalendar,
  FieldRow,
  IconField,
  QuickPicks,
  TimeField
} from '@/ds/Pickers'
import type { Recurrence } from '@/domain/board'
import { inDays, untilNextMonday } from '@/ui/boards/dueLabel'
import { useI18n } from '@/ui/i18n/useI18n'

/** As typed: empty strings for none. */
export interface DueDraft {
  dueDate: string
  dueTime: string
  pinned: boolean
  every: string
  recurUnit: Recurrence['unit']
  fromCompletion: boolean
}

export const NO_DUE: DueDraft = {
  dueDate: '',
  dueTime: '',
  pinned: false,
  every: '',
  recurUnit: 'weeks',
  fromCompletion: false
}

/** Without a day, no time and no repeat. `zone` is where a pinned time is. */
export function dueChanges(
  draft: DueDraft,
  zone: string
): Required<
  Pick<TaskChanges, 'dueDate' | 'dueTime' | 'dueZone' | 'recurrence'>
> {
  const dueTime = draft.dueDate && draft.dueTime ? draft.dueTime : null
  return {
    dueDate: draft.dueDate || null,
    dueTime,
    dueZone: dueTime && draft.pinned ? zone : null,
    recurrence:
      draft.dueDate && Number(draft.every) > 0
        ? {
            every: Number(draft.every),
            unit: draft.recurUnit,
            fromCompletion: draft.fromCompletion
          }
        : null
  }
}

const RECURRENCE_UNITS: Recurrence['unit'][] = [
  'days',
  'weeks',
  'months',
  'years'
]

type RepeatChoice = 'none' | 'custom' | Recurrence['unit']

// Both unit fields show "Unit"; MUI names the select and its listbox after
// that label unless aria-labelledby is cleared.
export const unitName = (name: string) => {
  const named = { 'aria-labelledby': undefined, 'aria-label': name }
  return {
    SelectDisplayProps: named,
    MenuProps: { slotProps: { list: named } }
  }
}

export function DueFields({
  draft,
  set,
  zone
}: {
  draft: DueDraft
  set: (changes: Partial<DueDraft>) => void
  zone: string
}): ReactElement {
  const { t } = useI18n()
  const dueId = useId()
  // The time stays behind "Add an hour" until there is one.
  const [timing, setTiming] = useState(draft.dueTime !== '')
  const picks = [
    { label: t('dates.today'), day: inDays(0) },
    { label: t('dates.tomorrow'), day: inDays(1) },
    { label: t('dates.nextWeek'), day: inDays(untilNextMonday()) },
    { label: t('dates.noDate'), day: '' }
  ]

  return (
    <>
      <Typography variant="subtitle2" component="h3" id={dueId}>
        {t('dates.dueDate')}
      </Typography>
      <QuickPicks>
        {picks.map(pick => (
          <Chip
            key={pick.label}
            size="small"
            label={pick.label}
            variant={draft.dueDate === pick.day ? 'filled' : 'outlined'}
            onClick={() => {
              set({ dueDate: pick.day })
            }}
          />
        ))}
      </QuickPicks>
      <Box role="group" aria-labelledby={dueId}>
        <DayCalendar
          value={draft.dueDate}
          onChange={dueDate => {
            set({ dueDate })
          }}
        />
      </Box>
      {timing ? (
        <TimeField
          label={t('dates.time')}
          value={draft.dueTime}
          disabled={!draft.dueDate}
          onChange={dueTime => {
            set({ dueTime })
          }}
        />
      ) : (
        <Button
          variant="text"
          size="small"
          startIcon={<Icon icon={ClockOutline} size={14} />}
          disabled={!draft.dueDate}
          onClick={() => {
            setTiming(true)
          }}
        >
          {t('dates.addTime')}
        </Button>
      )}
      {draft.dueDate && draft.dueTime && (
        <FormControlLabel
          label={t('dates.pin', { zone })}
          control={
            <Checkbox
              size="small"
              checked={draft.pinned}
              onChange={event => {
                set({ pinned: event.target.checked })
              }}
            />
          }
        />
      )}
    </>
  )
}

/** A task made from a template cannot repeat. */
export function RepeatFields({
  draft,
  set,
  fromTemplate
}: {
  draft: DueDraft
  set: (changes: Partial<DueDraft>) => void
  fromTemplate: boolean
}): ReactElement {
  const { t } = useI18n()
  const repeatable = draft.dueDate !== '' && !fromTemplate
  const repeating = Number(draft.every) > 0
  // Every one day, week, month or year is a choice of its own; any other
  // count is a custom repeat, with its fields.
  const [custom, setCustom] = useState(repeating && draft.every !== '1')
  const choice: RepeatChoice = custom
    ? 'custom'
    : repeating
      ? draft.recurUnit
      : 'none'

  return (
    <>
      <IconField icon={Sync}>
        <Select
          size="small"
          fullWidth
          value={choice}
          disabled={!repeatable}
          inputProps={{ 'aria-label': t('dates.repeat') }}
          onChange={event => {
            const next = event.target.value
            setCustom(next === 'custom')
            if (next === 'none') set({ every: '' })
            else if (next === 'custom') set({ every: draft.every || '1' })
            else set({ every: '1', recurUnit: next })
          }}
        >
          <MenuItem value="none">{t('dates.noRepeat')}</MenuItem>
          {RECURRENCE_UNITS.map(unit => (
            <MenuItem key={unit} value={unit}>
              {t(`dates.every.${unit}`, { smart_count: 1 })}
            </MenuItem>
          ))}
          <MenuItem value="custom">{t('dates.customRepeat')}</MenuItem>
        </Select>
      </IconField>
      {custom && (
        <FieldRow>
          <TextField
            type="number"
            label={t('dates.repeatEvery')}
            value={draft.every}
            disabled={!repeatable}
            onChange={event => {
              set({ every: event.target.value })
            }}
            size="small"
            slotProps={{ htmlInput: { min: 1, max: 1000 } }}
          />
          <TextField
            select
            label={t('dates.unit')}
            value={draft.recurUnit}
            disabled={!repeatable}
            onChange={event => {
              set({ recurUnit: event.target.value as Recurrence['unit'] })
            }}
            size="small"
            slotProps={{ select: unitName(t('dates.repeatUnit')) }}
          >
            {RECURRENCE_UNITS.map(unit => (
              <MenuItem key={unit} value={unit}>
                {t(`dates.units.${unit}`)}
              </MenuItem>
            ))}
          </TextField>
        </FieldRow>
      )}
      <FormControlLabel
        label={t('dates.fromCompletion')}
        disabled={!repeatable || !repeating}
        control={
          <Checkbox
            size="small"
            checked={draft.fromCompletion}
            onChange={event => {
              set({ fromCompletion: event.target.checked })
            }}
          />
        }
      />
      {fromTemplate && (
        <Typography variant="caption" color="textSecondary">
          {t('dates.templateNoRepeat')}
        </Typography>
      )}
    </>
  )
}
