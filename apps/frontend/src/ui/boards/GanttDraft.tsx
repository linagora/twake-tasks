import { TextField, Typography } from '@linagora/twake-mui'
import { useState, type PointerEvent, type ReactElement } from 'react'

import type { Span } from '@/application/timeline'
import { GanttRow } from '@/ds/GanttRow'
import { GanttGhost } from '@/ds/GanttBar'
import { focusOnMount } from '@/ui/focusOnMount'
import { useI18n } from '@/ui/i18n/useI18n'

/**
 * The row of a task being added to a column: its title on the start side,
 * its dates drawn along the row, before or after. Enter adds it and leaves
 * the row open for the next one; Escape closes it.
 */
export function GanttDraft({
  labelWidth,
  sectionName,
  drawing,
  place,
  spanLabel,
  onDraw,
  onAdd,
  onClose
}: {
  labelWidth: number
  sectionName: string
  /** The range the pointer is drawing on this row, if it is. */
  drawing: Span | null
  place: (span: Span) => { left: number; width: number }
  spanLabel: (span: Span) => string
  onDraw: (
    onSpan: (span: Span) => void
  ) => (event: PointerEvent<HTMLElement>) => void
  onAdd: (title: string, span: Span | null) => Promise<unknown>
  onClose: () => void
}): ReactElement {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [span, setSpan] = useState<Span | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle')
  const shown = drawing ?? span

  const submit = () => {
    if (!title.trim() || state === 'saving') return
    setState('saving')
    onAdd(title.trim(), span).then(
      () => {
        setTitle('')
        setSpan(null)
        setState('idle')
      },
      () => {
        setState('failed')
      }
    )
  }

  return (
    <GanttRow
      labelWidth={labelWidth}
      label={
        <TextField
          variant="standard"
          size="small"
          fullWidth
          placeholder={t('gantt.draftTitle')}
          value={title}
          error={state === 'failed'}
          inputRef={focusOnMount}
          onChange={event => {
            setTitle(event.target.value)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
            // While a range is drawn, Escape gives up the range, not the row.
            if (event.key === 'Escape' && !drawing) onClose()
          }}
          slotProps={{
            // Not disabled while saving: that would take the focus away
            // from the next title.
            htmlInput: {
              readOnly: state === 'saving',
              maxLength: 500,
              'aria-label': t('gantt.add', { section: sectionName }),
              'aria-description': span
                ? t('gantt.draftSpan', { span: spanLabel(span) })
                : t('gantt.draftHint')
            }
          }}
        />
      }
      hint={span ? undefined : { text: t('gantt.draftHint'), always: true }}
      onTrackPointerDown={onDraw(setSpan)}
    >
      {shown && <GanttGhost {...place(shown)}>{spanLabel(shown)}</GanttGhost>}
      {state === 'failed' && (
        <Typography role="alert" className="u-visuallyhidden">
          {t('board.addFailed')}
        </Typography>
      )}
    </GanttRow>
  )
}
