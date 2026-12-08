import {
  Checkbox,
  FormControlLabel,
  MenuItem,
  TextField,
  Typography
} from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import { FieldRow, TimeField } from '@/ds/Pickers'
import { unitName } from '@/ui/boards/DueFields'
import { useI18n } from '@/ui/i18n/useI18n'
import {
  MAX_AFTER,
  type ScheduleDraft,
  type ScheduleFieldsProps
} from '@/ui/settings/useScheduleDraft'

const DUE_KINDS: ScheduleDraft['dueKind'][] = [
  'none',
  'days',
  'monthDay',
  'quarterEnd'
]
const PREVIOUS: ScheduleDraft['previous'][] = ['keep', 'overwrite']
export const DAYS = Array.from({ length: 31 }, (_, index) => index + 1)

export const advancedSet = (draft: ScheduleDraft): boolean =>
  draft.dueKind !== 'none' ||
  draft.previous !== 'keep' ||
  draft.workingDays ||
  draft.paused

/** The due date of each task, what becomes of the previous one, pausing. */
export function ScheduleAdvanced({
  draft,
  set
}: Pick<ScheduleFieldsProps, 'draft' | 'set'>): ReactElement {
  const { t } = useI18n()

  return (
    <>
      <FieldRow>
        <TextField
          select
          label={t('templates.schedule.dueKind')}
          value={draft.dueKind}
          onChange={event => {
            const dueKind = event.target.value as ScheduleDraft['dueKind']
            set({
              dueKind,
              ...(dueKind !== 'none' && {
                dueAfter: String(
                  Math.min(Number(draft.dueAfter) || 0, MAX_AFTER[dueKind])
                )
              })
            })
          }}
          size="small"
          slotProps={{ select: unitName(t('templates.schedule.dueKind')) }}
        >
          {DUE_KINDS.map(kind => (
            <MenuItem key={kind} value={kind}>
              {t(`templates.schedule.dueKinds.${kind}`)}
            </MenuItem>
          ))}
        </TextField>
        {draft.dueKind !== 'none' && (
          <TextField
            type="number"
            label={t('templates.schedule.dueAfter')}
            value={draft.dueAfter}
            onChange={event => {
              set({ dueAfter: event.target.value })
            }}
            size="small"
            slotProps={{
              htmlInput: { min: 0, max: MAX_AFTER[draft.dueKind] },
              input: {
                endAdornment: (
                  <Typography variant="body2" color="textSecondary">
                    {t(`templates.schedule.dueUnits.${draft.dueKind}`, {
                      smart_count: Number(draft.dueAfter) || 0
                    })}
                  </Typography>
                )
              }
            }}
          />
        )}
      </FieldRow>
      {draft.dueKind !== 'none' && (
        <FieldRow>
          {draft.dueKind === 'monthDay' && (
            <TextField
              select
              label={t('templates.schedule.monthDay')}
              value={draft.dueDay}
              onChange={event => {
                set({ dueDay: event.target.value })
              }}
              size="small"
              slotProps={{
                select: unitName(t('templates.schedule.monthDay'))
              }}
            >
              {DAYS.map(day => (
                <MenuItem key={day} value={String(day)}>
                  {day}
                </MenuItem>
              ))}
              <MenuItem value="last">
                {t('templates.schedule.lastDay')}
              </MenuItem>
            </TextField>
          )}
          <TimeField
            label={t('templates.schedule.dueTime')}
            value={draft.dueTime}
            onChange={dueTime => {
              set({ dueTime })
            }}
            disabled={false}
          />
        </FieldRow>
      )}
      <TextField
        select
        label={t('templates.schedule.previous')}
        value={draft.previous}
        onChange={event => {
          set({ previous: event.target.value as ScheduleDraft['previous'] })
        }}
        size="small"
        fullWidth
        helperText={t(`templates.schedule.previousHints.${draft.previous}`)}
        slotProps={{ select: unitName(t('templates.schedule.previous')) }}
      >
        {PREVIOUS.map(previous => (
          <MenuItem key={previous} value={previous}>
            {t(`templates.schedule.previousKinds.${previous}`)}
          </MenuItem>
        ))}
      </TextField>
      <FormControlLabel
        label={t('templates.schedule.workingDays')}
        control={
          <Checkbox
            size="small"
            checked={draft.workingDays}
            onChange={event => {
              set({ workingDays: event.target.checked })
            }}
          />
        }
      />
      <FormControlLabel
        label={t('templates.schedule.paused')}
        control={
          <Checkbox
            size="small"
            checked={draft.paused}
            onChange={event => {
              set({ paused: event.target.checked })
            }}
          />
        }
      />
    </>
  )
}
