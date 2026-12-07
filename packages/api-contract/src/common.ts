import { z } from 'zod'

export const instant = z.iso.datetime({ offset: true })

// Canonical names only: an alias, `UTC` or another case still needs the
// formatter. Fixed, so a client cannot grow it with endless case variants.
const listedZones = new Set(Intl.supportedValuesOf('timeZone'))

// ICU still calls these zones by their old names, which a tzdata without its
// legacy links (Debian's, under the Postgres image) no longer holds.
const currentNames: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
  // An ICU on tzdata 2026 keeps these as zones of their own, left out of its
  // list; older ones resolve them to the zone tzdata now links them to.
  CST6CDT: 'America/Chicago',
  EST5EDT: 'America/New_York',
  MST7MDT: 'America/Denver',
  PST8PDT: 'America/Los_Angeles'
}
const currentZones = new Set(Object.values(currentNames))

/**
 * The name Postgres knows for a zone, or undefined. An alias resolves to its
 * zone. An offset such as `+03:00` is refused, as Postgres reads its sign the
 * other way.
 */
export function timeZoneName(zone: string): string | undefined {
  let name = zone
  if (!listedZones.has(name)) {
    try {
      name = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions()
        .timeZone
    } catch {
      return undefined
    }
  }
  if (Object.hasOwn(currentNames, name)) return currentNames[name]
  return name === 'UTC' ||
    listedZones.has(name) ||
    currentZones.has(name) ||
    /^Etc\/GMT[+-]\d+$/.test(name)
    ? name
    : undefined
}

export const timeZone = z
  .string()
  .max(64)
  .refine(zone => timeZoneName(zone) !== undefined, { abort: true })
  .overwrite(zone => timeZoneName(zone) ?? zone)

// Two names that render alike are the same name: invisible format characters
// go, accents are composed, and compatibility forms such as full width letters
// and ligatures are folded. Kept, because they change what renders: the
// joiner of an emoji sequence, a joiner between letters of a script that
// shapes with it (Persian, Devanagari), the tags of a subdivision flag.
const emojiJoiner = String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}])\u{200D}(?=\p{Extended_Pictographic})`
const scriptJoiner = String.raw`(?<=[\p{L}\p{M}])(?<![\p{sc=Latin}\p{sc=Inherited}])[\u{200C}\u{200D}](?=[\p{L}\p{M}])`
// The flag and the unbroken run of tags after it match as one, so a tag cut
// off from the flag goes and a stored name stays as is. Matching forward keeps
// a long run of tags linear, where a lookbehind over the run is quadratic.
const flagTag = String.raw`\u{1F3F4}[\u{E0020}-\u{E007E}]*\u{E007F}?`
const invisible = new RegExp(
  String.raw`(${emojiJoiner}|${scriptJoiner}|${flagTag})|\p{Cf}`,
  'gu'
)

const printable = /^[\x20-\x7e]*$/

export const uniqueName = (max: number) =>
  z
    .string()
    // Bounds the folding below by what a name may hold, not by the body size.
    // A name padded far past it with invisible characters is refused.
    .refine(name => name.length <= 16 * max, { abort: true })
    // Folded before the joiners are judged, since folding can turn a letter
    // into Latin (a mathematical A), and again to compose what removal joins.
    .overwrite(name => {
      if (printable.test(name)) return name
      const folded = name.normalize('NFKC')
      const cleaned = folded.replace(
        invisible,
        (_, kept: string | undefined) => kept ?? ''
      )
      return cleaned === folded ? cleaned : cleaned.normalize('NFKC')
    })
    // HTML renders a run of whitespace as one space.
    .overwrite(name => name.replace(/\s+/g, ' '))
    .trim()
    .min(1)
    .max(max)
