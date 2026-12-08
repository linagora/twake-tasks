import { Hourglass, Pen } from '@linagora/twake-icons'
import {
  IconButton,
  InputAdornment,
  Popover,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useState, type ReactElement } from 'react'

import { MetaChip, Row } from '@/ds/Columns'
import { Icon } from '@/ds/Icon'
import { Property } from '@/ds/SidePanel'
import type { Task } from '@/domain/board'
import { editableNumber, parseDays } from '@/domain/fields'
import { useI18n } from '@/ui/i18n/useI18n'
import { useTaskEdit } from '@/ui/queries/boards'

const AMOUNTS = ['spent', 'estimate'] as const
type Amount = (typeof AMOUNTS)[number]

const useDays = () => {
  const { lang } = useI18n()
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 })
  return (days: number) => format.format(days)
}

/**
 * Days spent and estimated, as one line. An editor changes them in a popover,
 * saved on Enter or once it closes; Escape leaves them as they were.
 */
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
  const edit = useTaskEdit(boardId, task.id)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const parts = [
    task.spent !== null &&
      t('timeTracking.spentDays', { amount: days(task.spent) }),
    task.estimate !== null &&
      t('timeTracking.estimateDays', { amount: days(task.estimate) })
  ].filter(Boolean)
  return (
    <Property icon={<Icon icon={Hourglass} />} label={t('timeTracking.label')}>
      <Row>
        <Typography
          variant="body2"
          color={parts.length === 0 ? 'textSecondary' : undefined}
        >
          {parts.length === 0 ? t('dates.none') : parts.join('\u{a0}· ')}
        </Typography>
        {editable && (
          <IconButton
            size="small"
            aria-label={t('timeTracking.edit')}
            aria-haspopup="dialog"
            onClick={event => {
              setAnchor(event.currentTarget)
            }}
          >
            <Icon icon={Pen} size={14} />
          </IconButton>
        )}
      </Row>
      {edit.isError && (
        <Typography role="alert" variant="caption" color="error">
          {t('task.changeFailed')}
        </Typography>
      )}
      {anchor && (
        <TimeEditor
          task={task}
          anchor={anchor}
          onSave={changes => {
            edit.mutate(changes)
          }}
          onClose={() => {
            setAnchor(null)
          }}
        />
      )}
    </Property>
  )
}

function TimeEditor({
  task,
  anchor,
  onSave,
  onClose
}: {
  task: Task
  anchor: HTMLElement
  onSave: (changes: Partial<Record<Amount, number | null>>) => void
  onClose: () => void
}): ReactElement {
  const { t, lang } = useI18n()
  const shown = (amount: Amount) => {
    const value = task[amount]
    return value === null ? '' : editableNumber(value, lang)
  }
  const [drafts, setDrafts] = useState({
    spent: shown('spent'),
    estimate: shown('estimate')
  })
  const parsed = {
    spent: parseDays(drafts.spent, lang),
    estimate: parseDays(drafts.estimate, lang)
  }
  // A refused value keeps the popover open, with its reason under it.
  const save = () => {
    const changes: Partial<Record<Amount, number | null>> = {}
    for (const amount of AMOUNTS) {
      const each = parsed[amount]
      if ('refused' in each) return
      if (each.days !== task[amount]) changes[amount] = each.days
    }
    if (Object.keys(changes).length > 0) onSave(changes)
    onClose()
  }

  return (
    <Popover
      open
      anchorEl={anchor}
      onClose={(_event, reason) => {
        if (reason === 'escapeKeyDown') onClose()
        else save()
      }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-label': t('timeTracking.label'),
          sx: { p: 1.5, display: 'grid', gap: 1.5, width: 240 }
        }
      }}
    >
      {AMOUNTS.map((amount, index) => {
        const each = parsed[amount]
        const refused = 'refused' in each ? each.refused : null
        return (
          <TextField
            key={amount}
            size="small"
            // Text, so that a decimal comma reaches parseDays in every locale.
            label={t(`timeTracking.${amount}`)}
            value={drafts[amount]}
            autoFocus={index === 0}
            error={refused !== null}
            helperText={refused && t(`timeTracking.refused.${refused}`)}
            onChange={event => {
              setDrafts(previous => ({
                ...previous,
                [amount]: event.target.value
              }))
            }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                save()
              }
            }}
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
      })}
    </Popover>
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
