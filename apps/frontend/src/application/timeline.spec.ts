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

const task = (
  startDate: string | null,
  dueDate: string | null,
  deadline: string | null = null
) => ({ startDate, dueDate, deadline })

describe('timeline', () => {
  it('spans a task from its start date to its due date', () => {
    expect(spanOf(task('2026-12-01', '2026-12-05', '2026-12-20'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-05'
    })
  })

  it('gives a task with one date that day only, and none without', () => {
    expect(spanOf(task(null, '2026-12-01'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-01'
    })
    expect(spanOf(task('2026-12-09', null))).toEqual({
      start: '2026-12-09',
      end: '2026-12-09'
    })
    expect(spanOf(task(null, null, '2026-12-09'))).toBeNull()
  })

  it('moves the start date, the due date and the deadline together, across a month', () => {
    expect(moveBy(task('2026-12-29', '2026-12-30', '2027-01-02'), 3)).toEqual({
      startDate: '2027-01-01',
      dueDate: '2027-01-02',
      deadline: '2027-01-05'
    })
    expect(moveBy(task('2026-12-09', null), -2)).toEqual({
      startDate: '2026-12-07'
    })
  })

  it('never puts the start after the end, nor the end before the start', () => {
    const span = task('2026-12-01', '2026-12-05')
    expect(startAt(span, '2026-12-08')).toEqual({ startDate: '2026-12-05' })
    expect(startAt(span, '2026-11-28')).toEqual({ startDate: '2026-11-28' })
    expect(endAt(span, '2026-11-20')).toEqual({ dueDate: '2026-12-01' })
    expect(endAt(span, '2026-12-12')).toEqual({ dueDate: '2026-12-12' })
  })

  it('stops the due date at the deadline', () => {
    const span = task('2026-12-01', '2026-12-05', '2026-12-10')
    expect(endAt(span, '2026-12-14')).toEqual({ dueDate: '2026-12-10' })
    expect(drawn(span, '2026-12-08', '2026-12-14')).toEqual({
      startDate: '2026-12-08',
      dueDate: '2026-12-10'
    })
  })

  it('draws a range after the deadline of a task with only a deadline on its day', () => {
    expect(
      drawn(task(null, null, '2026-12-10'), '2026-12-15', '2026-12-18')
    ).toEqual({
      startDate: '2026-12-10',
      dueDate: '2026-12-10'
    })
  })

  it('gives a start date to a task with a due date only', () => {
    expect(startAt(task(null, '2026-12-09'), '2026-12-04')).toEqual({
      startDate: '2026-12-04'
    })
  })

  it('draws a range either way', () => {
    expect(drawn(null, '2026-12-09', '2026-12-04')).toEqual({
      startDate: '2026-12-04',
      dueDate: '2026-12-09'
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
