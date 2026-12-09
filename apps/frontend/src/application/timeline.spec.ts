import { describe, expect, it } from 'vitest'

import {
  drawn,
  endAt,
  monthsOf,
  moveBy,
  spanOf,
  startAt,
  timelineRange
} from '@/application/timeline'

const task = (dueDate: string | null, deadline: string | null) => ({
  dueDate,
  deadline
})

describe('timeline', () => {
  it('spans a task from its due date to its deadline', () => {
    expect(spanOf(task('2026-12-01', '2026-12-05'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-05'
    })
  })

  it('gives a task with one date that day only, and none without', () => {
    expect(spanOf(task('2026-12-01', null))).toEqual({
      start: '2026-12-01',
      end: '2026-12-01'
    })
    expect(spanOf(task(null, '2026-12-09'))).toEqual({
      start: '2026-12-09',
      end: '2026-12-09'
    })
    expect(spanOf(task(null, null))).toBeNull()
  })

  it('moves the due date and the deadline together, across a month', () => {
    expect(moveBy(task('2026-12-30', '2027-01-02'), 3)).toEqual({
      dueDate: '2027-01-02',
      deadline: '2027-01-05'
    })
    expect(moveBy(task(null, '2026-12-09'), -2)).toEqual({
      deadline: '2026-12-07'
    })
  })

  it('never puts the start after the end, nor the end before the start', () => {
    const span = task('2026-12-01', '2026-12-05')
    expect(startAt(span, '2026-12-08')).toEqual({ dueDate: '2026-12-05' })
    expect(startAt(span, '2026-11-28')).toEqual({ dueDate: '2026-11-28' })
    expect(endAt(span, '2026-11-20')).toEqual({ deadline: '2026-12-01' })
    expect(endAt(span, '2026-12-12')).toEqual({ deadline: '2026-12-12' })
  })

  it('gives a due date to a task with a deadline only, from its start', () => {
    expect(startAt(task(null, '2026-12-09'), '2026-12-04')).toEqual({
      dueDate: '2026-12-04'
    })
  })

  it('draws a range either way', () => {
    expect(drawn('2026-12-09', '2026-12-04')).toEqual({
      dueDate: '2026-12-04',
      deadline: '2026-12-09'
    })
  })

  it('covers whole months around today and the tasks, with a margin', () => {
    const range = timelineRange(
      [{ start: '2027-02-10', end: '2027-03-03' }],
      '2026-12-08',
      'month'
    )
    expect(range).toEqual({ start: '2026-11-01', end: '2027-04-30' })
    expect(monthsOf(range).map(month => month.days)).toEqual([
      30, 31, 31, 28, 31, 30
    ])
  })

  it('widens the range by the days asked for', () => {
    expect(
      timelineRange([], '2026-12-08', 'month', { before: 40, after: 0 })
    ).toEqual({ start: '2026-09-01', end: '2027-01-31' })
  })
})
