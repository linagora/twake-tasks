import { Typography } from '@linagora/twake-mui'
import type { ReactElement } from 'react'

import {
  AlertCount,
  CountUp,
  HeroStat,
  HeroStats,
  ProgressSegments
} from '@/ds/HeroNumbers'
import { shortDay } from '@/ui/boards/dueLabel'
import type { BoardNumbers } from '@/ui/boards/progress'
import { useI18n } from '@/ui/i18n/useI18n'

function useShares(numbers: BoardNumbers) {
  const { lang } = useI18n()
  const share = (count: number) => count / numbers.counted
  const percent = new Intl.NumberFormat(lang, {
    style: 'percent',
    maximumFractionDigits: 0
  })
  return {
    share,
    donePercent: Math.round(share(numbers.done) * 100),
    formatPercent: (value: number) => percent.format(value / 100)
  }
}

function Progress({ numbers }: { numbers: BoardNumbers }): ReactElement {
  const { t } = useI18n()
  const { share } = useShares(numbers)
  return (
    <ProgressSegments
      label={t('hero.progress')}
      text={t('hero.progressText', {
        done: numbers.done,
        started: numbers.started,
        late: numbers.late
      })}
      done={share(numbers.done)}
      started={share(numbers.started)}
      late={share(numbers.late)}
    />
  )
}

/** The progress bar shows only on a board with an end date. */
export function HeroNumbers({
  numbers,
  progress
}: {
  numbers: BoardNumbers
  progress: boolean
}): ReactElement {
  const { t, lang } = useI18n()
  const { donePercent, formatPercent } = useShares(numbers)
  return (
    <>
      {progress && <Progress numbers={numbers} />}
      <HeroStats label={t('hero.numbers')}>
        <HeroStat
          value={<CountUp value={donePercent} format={formatPercent} />}
          label={t('hero.done')}
        />
        <HeroStat
          value={<CountUp value={numbers.open} />}
          label={t('hero.open', { smart_count: numbers.open })}
        />
        <HeroStat
          value={<CountUp value={numbers.started} />}
          label={t('hero.started')}
        />
        <HeroStat
          value={<CountUp value={numbers.late} />}
          label={t('hero.late', { smart_count: numbers.late })}
          tone={numbers.late > 0 ? 'error' : undefined}
        />
        {numbers.nextDue && (
          <HeroStat
            before
            value={shortDay(numbers.nextDue, lang)}
            label={t('hero.nextDue')}
          />
        )}
      </HeroStats>
    </>
  )
}

export function CompactNumbers({
  numbers,
  progress
}: {
  numbers: BoardNumbers
  progress: boolean
}): ReactElement {
  const { t } = useI18n()
  const { donePercent, formatPercent } = useShares(numbers)
  return (
    <>
      {progress && (
        <>
          <Progress numbers={numbers} />
          <Typography variant="body2" noWrap>
            {t('hero.donePercent', { percent: formatPercent(donePercent) })}
          </Typography>
        </>
      )}
      {numbers.late > 0 && (
        <AlertCount
          value={numbers.late}
          label={t('hero.late', { smart_count: numbers.late })}
        />
      )}
    </>
  )
}
