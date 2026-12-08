import { Hourglass } from '@linagora/twake-icons'
import { InputAdornment, TextField, Typography } from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { MetaChip } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { Property } from '@/ds/SidePanel'
import type { Task } from '@/domain/board'
import { editableNumber, parseDays } from '@/domain/fields'
import { useI18n } from '@/ui/i18n/useI18n'
import { useTaskEdit } from '@/ui/queries/boards'

type Amount = 'spent' | 'estimate'

const useDays = () => {
  const { lang } = useI18n()
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 })
  return (days: number) => format.format(days)
}

/** Days spent and estimated, typed by an editor and saved once left. */
export function TimeTracking({
  task,
  boardId,
  editable
}: {
  task: Task
  boardId: string
  editable: boolean
}): ReactElement {
  const { t } = useI18n()
  const days = useDays()
  return (
    <Property icon={<Icon icon={Hourglass} />} label={t('timeTracking.label')}>
      {editable ? (
        <>
          <DaysField task={task} boardId={boardId} amount="spent" />
          <DaysField task={task} boardId={boardId} amount="estimate" />
        </>
      ) : (
        (['spent', 'estimate'] as const).map(amount => {
          const value = task[amount]
          return (
            <Typography key={amount} variant="body2">
              {t('fields.chip', {
                name: t(`timeTracking.${amount}`),
                value:
                  value === null
                    ? t('timeTracking.none')
                    : t('timeTracking.days', {
                        smart_count: value,
                        amount: days(value)
                      })
              })}
            </Typography>
          )
        })
      )}
    </Property>
  )
}

function DaysField({
  task,
  boardId,
  amount
}: {
  task: Task
  boardId: string
  amount: Amount
}): ReactElement {
  const { t, lang } = useI18n()
  const edit = useTaskEdit(boardId, task.id)
  const saved = task[amount]
  // What is typed, until it is left; null shows the task's own value.
  const [draft, setDraft] = useState<string | null>(null)
  const parsed = draft === null ? null : parseDays(draft, lang)
  const refused = parsed && 'refused' in parsed ? parsed.refused : null
  const keep = () => {
    if (!parsed || 'refused' in parsed) return
    if (parsed.days !== saved) edit.mutate({ [amount]: parsed.days })
    setDraft(null)
  }

  return (
    <TextField
      size="small"
      // Text, so that a decimal comma reaches parseDays in every locale.
      label={t(`timeTracking.${amount}`)}
      value={draft ?? (saved === null ? '' : editableNumber(saved, lang))}
      error={refused !== null || edit.isError}
      helperText={
        refused
          ? t(`timeTracking.refused.${refused}`)
          : edit.isError && t('task.changeFailed')
      }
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
      className="u-maw-4"
      slotProps={{
        htmlInput: { inputMode: 'decimal' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              {t('timeTracking.unit')}
            </InputAdornment>
          )
        }
      }}
    />
  )
}

/** On a card: "1.5 / 3 d", spent over estimated, once either is set. */
export function TimeChip({ task }: { task: Task }): ReactElement | null {
  const { t } = useI18n()
  const days = useDays()
  if (task.spent === null && task.estimate === null) return null
  const shown = (value: number | null) => (value === null ? '–' : days(value))
  const spoken = (value: number | null) =>
    value === null
      ? t('timeTracking.none')
      : t('timeTracking.days', { smart_count: value, amount: days(value) })
  return (
    <MetaChip
      icon={<Icon icon={Hourglass} />}
      label={t('timeTracking.chipLabel', {
        spent: spoken(task.spent),
        estimate: spoken(task.estimate)
      })}
    >
      {t('timeTracking.chip', {
        spent: shown(task.spent),
        estimate: shown(task.estimate)
      })}
    </MetaChip>
  )
}
