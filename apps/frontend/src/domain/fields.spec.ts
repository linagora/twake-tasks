import { describe, expect, it } from 'vitest'

import {
  customDisplaysOf,
  editableNumber,
  displaysOf,
  fieldPeople,
  fieldText,
  parseDays,
  parsePercent,
  safeLink,
  parseFieldNumber,
  pickedOptions,
  totalDays,
  type CustomField
} from '@/domain/fields'

describe('parseDays', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['0', 0],
    ['0.25', 0.25],
    ['1,5', 1.5],
    ['.5', 0.5],
    ['2.50', 2.5],
    ['1.250', 1.25]
  ])('takes %j as %j', (text, days) => {
    expect(parseDays(text)).toEqual({ days })
  })

  it.each([
    ['1.255', 'decimals'],
    ['-1', 'negative'],
    ['abc', 'invalid'],
    ['1e3', 'invalid'],
    ['100000', 'tooLarge']
  ])('refuses %j as %s', (text, refused) => {
    expect(parseDays(text)).toEqual({ refused })
  })
})

describe('parseFieldNumber', () => {
  it.each([
    ['', null],
    ['-2,5', -2.5],
    ['-0', 0],
    ['1500', 1500],
    ['1.250', 1.25]
  ])('takes %j as %j', (text, value) => {
    expect(parseFieldNumber(text)).toEqual({ value })
  })

  it.each([
    ['1.255', 'decimals'],
    ['1 0 0x', 'invalid'],
    ['1e3', 'invalid'],
    ['1000000000', 'tooLarge']
  ])('refuses %j as %s', (text, refused) => {
    expect(parseFieldNumber(text)).toEqual({ refused })
  })
})

describe('pickedOptions', () => {
  const field: CustomField = {
    id: 'f',
    name: 'Teams',
    type: 'multiselect',
    display: 'card',
    options: [
      { id: 'a', name: 'Web', color: null },
      { id: 'b', name: 'Ops', color: null }
    ],
    unit: null
  }

  it('lists the options of the value in their order, skipping unknown ones', () => {
    expect(pickedOptions(field, ['b', 'x', 'a']).map(each => each.id)).toEqual([
      'a',
      'b'
    ])
    expect(pickedOptions(field, undefined)).toEqual([])
    expect(pickedOptions({ ...field, type: 'number' }, ['a'])).toEqual([])
  })
})

describe('totalDays', () => {
  it('sums the days set, to two decimals', () => {
    expect(
      totalDays(
        [
          { spent: 0.1, estimate: 1 },
          { spent: 0.2, estimate: null },
          { spent: null, estimate: 2.5 }
        ],
        'spent'
      )
    ).toBe(0.3)
  })
})

describe('displaysOf', () => {
  it('offers no card for reminders', () => {
    expect(displaysOf('reminders')).toEqual(['hidden', 'detail'])
    expect(displaysOf('labels')).toEqual(['hidden', 'detail', 'card'])
  })
})

describe('editableNumber', () => {
  it('shows the decimal mark of the language, and parses back', () => {
    expect(editableNumber(1.5, 'fr')).toBe('1,5')
    expect(editableNumber(-1200.25, 'fr')).toBe('-1200,25')
    expect(editableNumber(1.5, 'en')).toBe('1.5')
  })
})

describe('numbers typed in a language', () => {
  it('reads thousands written in groups, and a lone comma as a decimal', () => {
    expect(parseFieldNumber('1,500', 'en')).toEqual({ value: 1500 })
    expect(parseFieldNumber('1,500.25', 'en')).toEqual({ value: 1500.25 })
    expect(parseFieldNumber('1,5', 'en')).toEqual({ value: 1.5 })
    expect(parseFieldNumber('1,500', 'fr')).toEqual({ value: 1.5 })
    expect(parseFieldNumber('1 500,5', 'fr')).toEqual({ value: 1500.5 })
    expect(parseFieldNumber('1.500,5', 'de')).toEqual({ value: 1500.5 })
    expect(parseDays('1,000', 'en')).toEqual({ days: 1000 })
  })

  it('reads a point as a decimal where the language groups with spaces', () => {
    expect(parseFieldNumber('1.500', 'fr')).toEqual({ value: 1.5 })
    expect(parseFieldNumber('12.345', 'ru')).toEqual({ refused: 'decimals' })
    expect(parseDays('2.250', 'fr')).toEqual({ days: 2.25 })
  })
})

describe('safeLink', () => {
  it.each([
    [' https://Example.com/docs?q=1#top ', 'https://example.com/docs?q=1#top'],
    ['https://exämple.com', 'https://xn--exmple-cua.com/'],
    ['https://example.com:8443/a', 'https://example.com:8443/a']
  ])('keeps %j as %j', (typed, kept) => {
    expect(safeLink(typed)).toBe(kept)
  })

  it.each([
    '',
    'example.com',
    'http://example.com',
    'javascript:alert(1)',
    'data:text/html,<b>hi</b>',
    'https://user:secret@example.com',
    'https://example.com/a b',
    'https://example.com/\u202Efdp.exe',
    'https://example.com/\u0000',
    `https://example.com/${'a'.repeat(2048)}`
  ])('refuses %j', typed => {
    expect(safeLink(typed)).toBeNull()
  })
})

describe('fieldText', () => {
  it('keeps a line trimmed, and refuses an empty, long or disguised one', () => {
    expect(fieldText('  Ready ')).toBe('Ready')
    expect(fieldText('Prêt ✅ 👩‍💻')).toBe('Prêt ✅ 👩‍💻')
    for (const refused of [
      '  ',
      'x'.repeat(201),
      'a\nb',
      'pay \u202Egnp.exe'
    ]) {
      expect(fieldText(refused)).toBeNull()
    }
  })
})

describe('parsePercent', () => {
  it.each([
    ['', { value: null }],
    ['0', { value: 0 }],
    ['40', { value: 40 }],
    [' 100 % ', { value: 100 }],
    ['101', { refused: 'invalid' }],
    ['-1', { refused: 'invalid' }],
    ['2.5', { refused: 'invalid' }]
  ])('reads %j as %j', (typed, read) => {
    expect(parsePercent(typed)).toEqual(read)
  })
})

describe('the new kinds of fields', () => {
  it('offers no card for a task field', () => {
    expect(customDisplaysOf('task')).toEqual(['hidden', 'detail'])
    expect(customDisplaysOf('users')).toEqual(['hidden', 'detail', 'card'])
  })

  it('reads the people of a people field, and nothing of another value', () => {
    const ada = { userId: 'u1', email: 'ada@example.com', name: 'Ada' }
    expect(fieldPeople([ada])).toEqual([ada])
    expect(fieldPeople(['o1'])).toEqual([])
    expect(fieldPeople(undefined)).toEqual([])
  })
})
