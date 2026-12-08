import { Check, Sync } from '@linagora/twake-icons'
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Switch,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { DayField, FieldRow, TimeField } from '@/ds/Pickers'
import {
  ButtonRow,
  DayToggles,
  Fold,
  InlineNumber,
  LabelledField,
  ScheduleBox,
  Segmented
} from '@/ds/ScheduleBox'
import type { ScheduleRule } from '@/domain/board'
import { unitName } from '@/ui/boards/DueFields'
import { useI18n } from '@/ui/i18n/useI18n'
import {
  advancedSet,
  DAYS,
  ScheduleAdvanced
} from '@/ui/settings/ScheduleAdvanced'
import { monthName, weekdayName } from '@/ui/settings/scheduleSummary'
import {
  DAYS_IN,
  MAX_EVERY,
  type ScheduleDraft,
  type ScheduleFieldsProps
} from '@/ui/settings/useScheduleDraft'

const KINDS: ScheduleRule['kind'][] = ['daily', 'weekly', 'monthly', 'yearly']
const ENDS: ScheduleDraft['ends'][] = ['never', 'onDate']
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]
const BUSINESS_DAYS = [1, 2, 3, 4, 5]
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

export function ScheduleFields({
  draft,
  set,
  boards,
  pausedBy,
  missing
}: ScheduleFieldsProps): ReactElement {
  const { t, lang } = useI18n()
  const [advanced, setAdvanced] = useState(() => advancedSet(draft))

  const board = (
    <TextField
      select
      label={t('templates.schedule.board')}
      value={draft.boardId}
      onChange={event => {
        set({ boardId: event.target.value })
      }}
      size="small"
      fullWidth
      error={missing === 'board'}
      helperText={
        missing === 'board' ? t('templates.schedule.noBoard') : undefined
      }
      slotProps={{ select: unitName(t('templates.schedule.board')) }}
    >
      {boards.map(each => (
        <MenuItem key={each.id} value={each.id}>
          {each.name}
        </MenuItem>
      ))}
    </TextField>
  )
  const time = (
    <TimeField
      label={t('templates.schedule.time')}
      value={draft.time}
      onChange={next => {
        if (next) set({ time: next })
      }}
      disabled={false}
    />
  )

  return (
    <ScheduleBox
      icon={Sync}
      title={t('templates.schedule.title')}
      hint={t('templates.schedule.hint')}
      control={(inputId, hintId) => (
        <Switch
          icon={Check}
          checked={draft.on}
          onChange={event => {
            set({ on: event.target.checked })
          }}
          slotProps={{
            input: { id: inputId, 'aria-describedby': hintId }
          }}
        />
      )}
    >
      {draft.on && (
        <>
          {pausedBy && !draft.paused && (
            <Alert severity="warning">
              {t(
                pausedBy === 'author'
                  ? 'templates.schedule.pausedByAuthor'
                  : 'templates.schedule.pausedByBoard'
              )}
            </Alert>
          )}
          <LabelledField label={t('templates.schedule.repeat')}>
            {labelId => (
              <Segmented
                labelId={labelId}
                value={draft.kind}
                options={KINDS.map(kind => ({
                  value: kind,
                  label: t(`templates.schedule.kinds.${kind}`)
                }))}
                onChange={kind => {
                  set({ kind })
                }}
              />
            )}
          </LabelledField>
          {draft.kind !== 'yearly' && (
            <InlineNumber
              before={t('templates.schedule.every')}
              after={t(`templates.schedule.units.${draft.kind}`, {
                smart_count: Number(draft.every) || 1
              })}
              value={draft.every}
              min={1}
              max={MAX_EVERY[draft.kind]}
              onChange={every => {
                set({ every })
              }}
            />
          )}
          {draft.kind === 'weekly' && (
            <LabelledField label={t('templates.schedule.weekdays')} group>
              {() => (
                <>
                  <DayToggles
                    days={WEEKDAYS.map(weekday => {
                      const pressed = draft.weekdays.includes(weekday)
                      return {
                        key: weekday,
                        short: weekdayName(weekday, lang, 'short'),
                        name: weekdayName(weekday, lang),
                        pressed,
                        onToggle: () => {
                          set({
                            weekdays: pressed
                              ? draft.weekdays.filter(each => each !== weekday)
                              : [...draft.weekdays, weekday]
                          })
                        }
                      }
                    })}
                  />
                  <ButtonRow align="end">
                    <Button
                      variant="text"
                      size="small"
                      onClick={() => {
                        set({ weekdays: BUSINESS_DAYS })
                      }}
                    >
                      {t('templates.schedule.businessDays')}
                    </Button>
                    <Button
                      variant="text"
                      size="small"
                      onClick={() => {
                        set({ weekdays: WEEKDAYS })
                      }}
                    >
                      {t('templates.schedule.allDays')}
                    </Button>
                  </ButtonRow>
                  {missing === 'weekdays' && (
                    <Typography role="alert" variant="caption" color="error">
                      {t('templates.schedule.weekdaysRequired')}
                    </Typography>
                  )}
                </>
              )}
            </LabelledField>
          )}
          {draft.kind === 'monthly' && (
            <FieldRow>
              <TextField
                select
                label={t('templates.schedule.monthDay')}
                value={draft.monthDay}
                onChange={event => {
                  set({ monthDay: event.target.value })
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
              {time}
            </FieldRow>
          )}
          {draft.kind === 'yearly' && (
            <FieldRow>
              <TextField
                select
                label={t('templates.schedule.month')}
                value={draft.month}
                onChange={event => {
                  set({ month: event.target.value })
                }}
                size="small"
                slotProps={{ select: unitName(t('templates.schedule.month')) }}
              >
                {MONTHS.map(month => (
                  <MenuItem key={month} value={String(month)}>
                    {monthName(month, lang)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label={t('templates.schedule.day')}
                value={draft.day}
                onChange={event => {
                  set({ day: event.target.value })
                }}
                size="small"
                slotProps={{ select: unitName(t('templates.schedule.day')) }}
              >
                {DAYS.slice(0, DAYS_IN[Number(draft.month) - 1]).map(day => (
                  <MenuItem key={day} value={String(day)}>
                    {day}
                  </MenuItem>
                ))}
              </TextField>
            </FieldRow>
          )}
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
          <div>
            {draft.kind === 'monthly' ? (
              board
            ) : (
              <FieldRow>
                {time}
                {board}
              </FieldRow>
            )}
            <Typography variant="caption" color="textSecondary" component="p">
              {t('templates.schedule.boardHint')}
            </Typography>
          </div>
          <LabelledField label={t('templates.schedule.ends')}>
            {labelId => (
              <>
                <Segmented
                  labelId={labelId}
                  value={draft.ends}
                  options={ENDS.map(ends => ({
                    value: ends,
                    label: t(`templates.schedule.endsKinds.${ends}`)
                  }))}
                  onChange={ends => {
                    set({ ends })
                  }}
                />
                {draft.ends === 'onDate' && (
                  <DayField
                    label={t('templates.schedule.endsOn')}
                    value={draft.endsOn}
                    onChange={endsOn => {
                      set({ endsOn })
                    }}
                    error={
                      missing === 'endsOn'
                        ? t('templates.schedule.endsOnRequired')
                        : undefined
                    }
                  />
                )}
              </>
            )}
          </LabelledField>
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
          <Fold
            label={t('templates.schedule.advanced')}
            open={advanced}
            onToggle={() => {
              setAdvanced(!advanced)
            }}
          >
            <ScheduleAdvanced draft={draft} set={set} />
          </Fold>
        </>
      )}
    </ScheduleBox>
  )
}
