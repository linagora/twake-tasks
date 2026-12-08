import {
  useColorScheme,
  useMediaQuery,
  useTheme,
  type Theme
} from '@linagora/twake-mui'
import { useEffect, useState } from 'react'

export type Tone = 'dark' | 'light'

type Rgb = readonly [number, number, number]
type Rgba = readonly [number, number, number, number]

/** The cover takes this share of the header's width, from its left. */
export const COVER_WIDTH = 0.6
/** Solid up to this share of its own width, then fading out to the right. */
export const SOLID_UNTIL = 0.55
// The share of the cover the title and the numbers lie over.
const TEXT_UNTIL = 0.75

const WHITE: Rgb = [255, 255, 255]

export function parseColor(css: string): Rgba | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim())?.[1]
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
    const value = parseInt(full, 16)
    return [value >> 16, (value >> 8) & 255, value & 255, 1]
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(css.trim())?.[1]
  if (!rgb) return null
  const [r = 0, g = 0, b = 0, a = 1] = rgb
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number)
  return [r, g, b, a]
}

const mix = (top: ArrayLike<number>, bottom: Rgb, alpha: number): Rgb => {
  const at = (index: 0 | 1 | 2) =>
    (top[index] ?? 0) * alpha + bottom[index] * (1 - alpha)
  return [at(0), at(1), at(2)]
}

const channel = (value: number) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const luminance = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)

function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// The worst grounds but a few stray pixels, which no text is read against.
function worst(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 10)] ?? 0
}

/** The contrast that standard text needs, 4.5:1. */
const TEXT_CONTRAST = 4.5

/**
 * The text for `grounds`, the colors right behind it: dark while it keeps
 * 4.5:1 over the worst of them, else whichever reads better there.
 */
export function toneOver(grounds: Rgb[], dark: Rgba, light: Rgba): Tone {
  const worstWith = (text: Rgba) =>
    worst(grounds.map(ground => contrast(mix(text, ground, text[3]), ground)))
  if (grounds.length === 0) return 'dark'
  const darkWorst = worstWith(dark)
  return darkWorst >= TEXT_CONTRAST || darkWorst >= worstWith(light)
    ? 'dark'
    : 'light'
}

// The opacity of the cover at `share` of its width.
const coverAlpha = (share: number) =>
  share < SOLID_UNTIL
    ? 1
    : Math.max(0, 1 - (share - SOLID_UNTIL) / (1 - SOLID_UNTIL))

const COLUMNS = 48

// The colors right behind the text: the cover, faded out over the page, or
// solid across the whole width on a phone. A picture of another origin cannot
// be read, and gives none.
export function groundsOf(
  cover: string | HTMLImageElement,
  box: { width: number; height: number },
  page: Rgb,
  faded = true
): Rgb[] {
  const shares = Array.from(
    { length: faded ? Math.ceil(COLUMNS * TEXT_UNTIL) : COLUMNS },
    (_, column) => (column + 0.5) / COLUMNS
  )
  const alpha = (share: number) => (faded ? coverAlpha(share) : 1)
  if (typeof cover === 'string') {
    const color = parseColor(cover)
    return color ? shares.map(share => mix(color, page, alpha(share))) : []
  }
  const rows = Math.max(
    1,
    Math.round((COLUMNS * box.height) / (box.width * (faded ? COVER_WIDTH : 1)))
  )
  const canvas = document.createElement('canvas')
  canvas.width = COLUMNS
  canvas.height = rows
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return []
  // As `background-size: cover` centred draws it.
  const scale = Math.max(
    COLUMNS / cover.naturalWidth,
    rows / cover.naturalHeight
  )
  const width = cover.naturalWidth * scale
  const height = cover.naturalHeight * scale
  context.drawImage(
    cover,
    (COLUMNS - width) / 2,
    (rows - height) / 2,
    width,
    height
  )
  let data: Uint8ClampedArray
  try {
    data = context.getImageData(0, 0, COLUMNS, rows).data
  } catch {
    return []
  }
  return shares.flatMap((share, column) =>
    Array.from({ length: rows }, (_, row) => {
      const at = (row * COLUMNS + column) * 4
      return mix(data.subarray(at, at + 3), page, alpha(share))
    })
  )
}

const varName = (cssVar: string) => /var\((--[^,)]+)/.exec(cssVar)?.[1]

// The text of the light scheme reads on a light cover, that of the dark
// scheme on a dark one, whichever scheme the page is in.
function tones(theme: Theme) {
  const of = (scheme: 'light' | 'dark') => {
    const palette = theme.colorSchemes[scheme]?.palette
    return {
      primary: palette?.text.primary ?? '',
      secondary: palette?.text.secondary ?? '',
      icon: palette?.action.active ?? ''
    }
  }
  return { dark: of('light'), light: of('dark') }
}

/**
 * The tone of the text over a cover, `color` for a plain one, the loaded
 * picture otherwise: 4.5:1 behind each part of it where it can.
 */
export function useCoverTone(
  cover: string | HTMLImageElement | null,
  hero: HTMLElement | null
): Tone | null {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  // The page's own color changes with the scheme, the theme object does not.
  const { colorScheme } = useColorScheme()
  const [tone, setTone] = useState<{ of: typeof cover; tone: Tone } | null>(
    null
  )
  useEffect(() => {
    if (!cover || !hero) return
    const paper = varName(theme.vars.palette.background.paper)
    const page =
      parseColor(paper ? getComputedStyle(hero).getPropertyValue(paper) : '') ??
      WHITE
    const grounds = groundsOf(
      cover,
      { width: hero.offsetWidth || 1, height: hero.offsetHeight || 1 },
      [page[0], page[1], page[2]],
      !phone
    )
    const dark = parseColor(tones(theme).dark.primary)
    const light = parseColor(tones(theme).light.primary)
    if (!dark || !light) return
    // eslint-disable-next-line react-compiler/set-state-in-effect -- read from the drawn picture
    setTone({ of: cover, tone: toneOver(grounds, dark, light) })
  }, [cover, hero, theme, phone, colorScheme])
  return tone?.of === cover ? tone.tone : null
}

/** The text colors of `tone` for what it holds, or none without a tone. */
export const toned = (tone: Tone | null) => (theme: Theme) => {
  if (!tone) return {}
  const colors = tones(theme)[tone]
  const set = (cssVar: string, value: string) => {
    const name = varName(cssVar)
    return name && value ? { [name]: value } : {}
  }
  return {
    ...set(theme.vars.palette.text.primary, colors.primary),
    ...set(theme.vars.palette.text.secondary, colors.secondary),
    ...set(theme.vars.palette.action.active, colors.icon)
  }
}
