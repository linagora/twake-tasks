import * as wire from '@twake-tasks/api-contract'
import { describe, expect, it } from 'vitest'

import { fieldText, safeLink } from '@/domain/fields'

// The app checks a text or a link as the backend does, to refuse it before
// sending it: the two must not drift.
const SAMPLES = [
  '',
  '  Ready  ',
  'a\nb',
  'pay ‮gnp.exe',
  'x'.repeat(201),
  'https://Example.com/docs?q=1#top',
  'https://exämple.com',
  'http://example.com',
  'javascript:alert(1)',
  'https://user:secret@example.com',
  'https://example.com/a b',
  `https://example.com/${'a'.repeat(2048)}`
]

describe('the rules of text and link fields', () => {
  it.each(SAMPLES)('reads %j as the backend does', sample => {
    expect(fieldText(sample)).toBe(wire.fieldText(sample))
    expect(safeLink(sample)).toBe(wire.safeLink(sample))
  })
})
