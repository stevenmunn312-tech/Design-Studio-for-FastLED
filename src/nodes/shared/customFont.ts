/**
 * A font the user imported, for Text and Clock Display.
 *
 * The node's Font property names it with `CUSTOM_FONT_ID`, and the glyphs
 * live on the same node in `customFont`, so they travel with the project,
 * a group, a library pattern and a copied node like an Image's pixels do.
 *
 * `asCustomFont` is the one gate between a saved project and everything that
 * draws: the preview and the generator both read the font through
 * `nodeTextFont`, which returns only what the gate rebuilt. A font that fails
 * it draws as the default 3x5 on both sides. Nothing the user typed reaches
 * C++: the glyphs go out as numbers this file range-checked, the name is
 * never emitted, and the identifiers are named from a hash of the glyphs.
 */
import {
  DEFAULT_FONT, DEFAULT_FONT_ID, TEXT_FONTS, TEXT_FONT_IDS, TEXT_FONT_LABELS, textFontId,
  type BitmapFont, type TextFontId,
} from './font'

/** The Font value that selects the node's own imported font. */
export const CUSTOM_FONT_ID = 'custom'

/** The node property holding the imported glyphs. */
export const CUSTOM_FONT_PROPERTY = 'customFont'

/**
 * A column is one bit per row and a row one bit per column. Sixteen keeps a
 * column in `uint16_t`, and keeps `1 << row` inside the 16-bit `int` of an
 * AVR board.
 */
export const CUSTOM_FONT_LIMITS = { maxW: 16, maxH: 16, nameMax: 40 } as const

/** Printable ASCII: what a sketch's `char` lookup can match. */
export const CUSTOM_FONT_FIRST_CODE = 32
export const CUSTOM_FONT_LAST_CODE = 126

export const CUSTOM_FONT_DEFAULT_NAME = 'Imported font'

export interface CustomFont extends BitmapFont {
  name: string
}

/** A custom font's name in C++ identifiers: `u` and eight hex digits. */
export type CustomFontKey = `u${string}`

/** Any font a node can draw with, as its C++ identifier tail. */
export type NodeFontId = TextFontId | CustomFontKey

/** Every value the Font select offers: the built-in ids, then the imported font. */
export const TEXT_FONT_OPTIONS: readonly string[] = [...TEXT_FONT_IDS, CUSTOM_FONT_ID]

export const TEXT_FONT_OPTION_LABELS: Readonly<Record<string, string>> = {
  ...TEXT_FONT_LABELS,
  [CUSTOM_FONT_ID]: 'Imported font',
}

/** A font name as shown in the app: printable ASCII, trimmed and bounded. */
export function customFontName(value: unknown): string {
  const name = typeof value === 'string'
    ? value.replace(/\s+/g, ' ').replace(/[^ -~]/g, '').replace(/ +/g, ' ').trim().slice(0, CUSTOM_FONT_LIMITS.nameMax).trim()
    : ''
  return name || CUSTOM_FONT_DEFAULT_NAME
}

function buildCustomFont(value: unknown): CustomFont | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const w = v.w, h = v.h
  if (typeof w !== 'number' || typeof h !== 'number') return null
  if (!Number.isInteger(w) || !Number.isInteger(h)) return null
  if (w < 1 || w > CUSTOM_FONT_LIMITS.maxW || h < 1 || h > CUSTOM_FONT_LIMITS.maxH) return null
  if (!v.glyphs || typeof v.glyphs !== 'object' || Array.isArray(v.glyphs)) return null
  const entries = Object.entries(v.glyphs as Record<string, unknown>)
  if (entries.length > CUSTOM_FONT_LAST_CODE - CUSTOM_FONT_FIRST_CODE + 1) return null
  const rowLimit = 2 ** w
  const glyphs: Record<string, number[]> = {}
  let drawn = 0
  let lowerCase = false
  for (const [ch, rows] of entries) {
    if (ch.length !== 1) return null
    const code = ch.charCodeAt(0)
    if (code < CUSTOM_FONT_FIRST_CODE || code > CUSTOM_FONT_LAST_CODE) return null
    if (!Array.isArray(rows) || rows.length !== h) return null
    for (const row of rows) {
      if (typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row >= rowLimit) return null
    }
    glyphs[ch] = rows.slice() as number[]
    if (ch !== ' ') drawn++
    if (ch >= 'a' && ch <= 'z') lowerCase = true
  }
  if (drawn === 0) return null
  return {
    name: customFontName(v.name),
    w, h, glyphs,
    // A font with no lower case draws typed lower case as its capitals, as 3x5 does.
    ...(lowerCase ? {} : { uppercase: true }),
    clockGap: 1,
  }
}

const validated = new WeakMap<object, CustomFont | null>()

/**
 * A saved `customFont` as a font that is safe to draw and to emit, or null.
 * All of it is rejected when any part is out of range. The result is a fresh
 * object, cached on the saved one so the preview does not re-check a font
 * every frame.
 */
export function asCustomFont(value: unknown): CustomFont | null {
  if (!value || typeof value !== 'object') return null
  const known = validated.get(value)
  if (known !== undefined) return known
  const font = buildCustomFont(value)
  validated.set(value, font)
  return font
}

/** A font as the plain data a node saves. */
export function customFontData(font: CustomFont): { name: string; w: number; h: number; glyphs: Record<string, number[]> } {
  return { name: font.name, w: font.w, h: font.h, glyphs: font.glyphs }
}

const keys = new WeakMap<CustomFont, CustomFontKey>()

/**
 * The font's name in C++ identifiers, from its glyphs alone (FNV-1a). Two
 * nodes holding the same glyphs share one table in a sketch, and a show
 * shares it between patterns.
 */
export function customFontKey(font: CustomFont): CustomFontKey {
  const known = keys.get(font)
  if (known) return known
  let hash = 0x811c9dc5
  const feed = (n: number) => {
    hash ^= n & 0xff
    hash = Math.imul(hash, 0x01000193)
    hash ^= (n >> 8) & 0xff
    hash = Math.imul(hash, 0x01000193)
  }
  feed(font.w)
  feed(font.h)
  for (const ch of Object.keys(font.glyphs).sort()) {
    feed(ch.charCodeAt(0))
    for (const row of font.glyphs[ch]) feed(row)
  }
  const key: CustomFontKey = `u${(hash >>> 0).toString(16).padStart(8, '0')}`
  keys.set(font, key)
  return key
}

/**
 * The font a Text or Clock Display node draws with, and its C++ name. The
 * preview and the generator both call this, so they cannot disagree. Font set
 * to the imported font with nothing valid imported is the default font.
 */
export function nodeTextFont(props: Record<string, unknown>): { id: NodeFontId; font: BitmapFont } {
  if (props.font === CUSTOM_FONT_ID) {
    const custom = asCustomFont(props[CUSTOM_FONT_PROPERTY])
    return custom ? { id: customFontKey(custom), font: custom } : { id: DEFAULT_FONT_ID, font: DEFAULT_FONT }
  }
  const id = textFontId(props.font)
  return { id, font: TEXT_FONTS[id] }
}
