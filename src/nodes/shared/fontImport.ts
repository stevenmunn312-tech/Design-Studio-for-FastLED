/**
 * Readers for the two ways a font comes in: a BDF file, and a glyph sheet
 * pasted as text. Each returns the plain data a node saves, already passed
 * through `asCustomFont`, or throws an Error whose message is shown to the
 * user as it stands.
 *
 * Every glyph takes the same cell (the layout helpers assume a fixed
 * advance), and only printable ASCII is kept, because that is what a
 * sketch's `char` lookup can match.
 */
import {
  CUSTOM_FONT_FIRST_CODE, CUSTOM_FONT_LAST_CODE, CUSTOM_FONT_LIMITS,
  asCustomFont, customFontData, customFontName, type CustomFont,
} from './customFont'

/** A font file larger than this is refused before it is read as text. */
export const FONT_IMPORT_MAX_BYTES = 4 * 1024 * 1024

export interface FontImportResult {
  font: ReturnType<typeof customFontData>
  /** Things the user should know that did not stop the import. */
  warnings: string[]
}

const { maxW, maxH } = CUSTOM_FONT_LIMITS
const LIMIT_TEXT = `${maxW}×${maxH}`

function finish(name: unknown, w: number, h: number, glyphs: Record<string, number[]>, warnings: string[]): FontImportResult {
  const font: CustomFont | null = asCustomFont({ name: customFontName(name), w, h, glyphs })
  if (!font) throw new Error('Could not read the font')
  return { font: customFontData(font), warnings }
}

/** The characters a clock face prints that `font` cannot draw. */
export function missingClockGlyphs(font: Pick<CustomFont, 'glyphs'>): string[] {
  return [...'0123456789:.-'].filter((ch) => !font.glyphs[ch])
}

const isKept = (code: number) => code >= CUSTOM_FONT_FIRST_CODE && code <= CUSTOM_FONT_LAST_CODE

interface BdfGlyph {
  code: number
  w: number
  h: number
  x: number
  y: number
  rows: string[]
  advance: number | null
}

/**
 * A BDF font. The cell is the smallest box holding the lit pixels of every
 * kept glyph, each placed by its own offsets, so baselines and descenders
 * line up. Blank margins are dropped, whether the file leaves them outside
 * a glyph's bounding box or draws them into it: Text adds its own letter
 * spacing and line gap.
 */
export function parseBdfFont(text: string, fallbackName = ''): FontImportResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (!lines.some((line) => /^STARTFONT\b/.test(line))) throw new Error('Not a BDF font file')
  let name = ''
  const glyphs: BdfGlyph[] = []
  let skipped = 0
  let current: BdfGlyph | null = null
  let bitmap = false
  const ints = (line: string) => line.trim().split(/\s+/).slice(1).map((part) => Number.parseInt(part, 10))
  for (const raw of lines) {
    const line = raw.trim()
    if (bitmap && current) {
      if (line === 'ENDCHAR') {
        if (current.rows.length !== current.h) throw new Error(`BDF glyph ${current.code} has ${current.rows.length} rows, not ${current.h}`)
        if (isKept(current.code)) glyphs.push(current)
        else skipped++
        current = null
        bitmap = false
      } else if (line) {
        if (!/^[0-9A-Fa-f]+$/.test(line)) throw new Error(`BDF glyph ${current.code} has a row that is not hex`)
        current.rows.push(line)
      }
      continue
    }
    if (/^FAMILY_NAME\b/.test(line)) name = line.slice('FAMILY_NAME'.length).trim().replace(/^"|"$/g, '')
    else if (/^STARTCHAR\b/.test(line)) current = { code: -1, w: 0, h: 0, x: 0, y: 0, rows: [], advance: null }
    else if (current && /^ENCODING\b/.test(line)) current.code = ints(line)[0] ?? -1
    else if (current && /^DWIDTH\b/.test(line)) current.advance = ints(line)[0] ?? null
    else if (current && /^BBX\b/.test(line)) {
      const [w, h, x, y] = ints(line)
      if (![w, h, x, y].every(Number.isInteger) || w < 0 || h < 0 || w > 256 || h > 256) throw new Error('BDF glyph has a bad BBX line')
      Object.assign(current, { w, h, x, y })
    } else if (current && line === 'BITMAP') bitmap = true
  }
  if (glyphs.length === 0) throw new Error('The BDF file has no printable ASCII glyphs')

  // Every lit pixel in the font's own coordinates: x from the origin, y up
  // from the baseline. The cell is the box around all of them, so the blank
  // margin a file draws into each glyph (X's fixed fonts fill their whole
  // cell) is cropped along with the one its bounding boxes leave.
  const ink = glyphs.map((glyph) => {
    const pixels: [number, number][] = []
    for (let r = 0; r < glyph.h; r++) {
      const hex = glyph.rows[r]
      for (let c = 0; c < glyph.w; c++) {
        const digit = Number.parseInt(hex[c >> 2] ?? '0', 16)
        if (digit & (8 >> (c & 3))) pixels.push([glyph.x + c, glyph.y + glyph.h - 1 - r])
      }
    }
    return pixels
  })
  const all = ink.flat()
  if (all.length === 0) throw new Error('The BDF file has no drawn glyphs')
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
  for (const [x, y] of all) {
    left = Math.min(left, x); right = Math.max(right, x)
    bottom = Math.min(bottom, y); top = Math.max(top, y)
  }
  const w = right - left + 1, h = top - bottom + 1
  if (w > maxW || h > maxH) throw new Error(`The font's letters are ${w}×${h} pixels; the largest that imports is ${LIMIT_TEXT}`)

  const out: Record<string, number[]> = {}
  glyphs.forEach((glyph, index) => {
    const rows = new Array<number>(h).fill(0)
    for (const [x, y] of ink[index]) rows[top - y] |= 1 << (w - 1 - (x - left))
    // A later glyph with the same code replaces an earlier one, as in X.
    out[String.fromCharCode(glyph.code)] = rows
  })
  const warnings: string[] = []
  const advances = new Set(glyphs.map((glyph) => glyph.advance).filter((advance) => advance !== null))
  if (advances.size > 1) warnings.push(`proportional font: every letter takes the widest letter's ${w}-pixel cell`)
  if (skipped > 0) warnings.push(`${skipped} glyph${skipped === 1 ? '' : 's'} outside printable ASCII left out`)
  return finish(name || fallbackName, w, h, out, warnings)
}

const SHEET_LIT = /[#X@*1]/i
const SHEET_ROW = /^[#X@*1.\-_0 ]+$/i

function sheetLabel(line: string, index: number): string {
  const label = line.trim()
  if (label.length === 1) return label
  if (/^space$/i.test(label)) return ' '
  const code = label.match(/^(?:U\+|0x)([0-9a-f]{2,4})$/i)
  if (code) return String.fromCharCode(Number.parseInt(code[1], 16))
  throw new Error(`Glyph ${index}: the first line must be the one character it draws, not "${label.slice(0, 12)}"`)
}

/**
 * A glyph sheet: blocks separated by a blank line. A block's first line is
 * the character (or `space`, or a code such as `U+0041`), and the lines under
 * it are its rows, `#` for a lit pixel and `.` for a dark one. Every glyph
 * has the same number of rows; a narrower one is padded on the right.
 */
export function parseGlyphSheet(text: string, name = ''): FontImportResult {
  const blocks = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split(/\n[ ]*(?:\n[ ]*)+/)
    .map((block) => block.split('\n')).filter((block) => block.some((line) => line.trim()))
  if (blocks.length === 0) throw new Error('The glyph sheet is empty')
  const parsed: { ch: string; rows: string[] }[] = []
  blocks.forEach((block, i) => {
    const lines = block.filter((line) => line.trim() !== '')
    const ch = sheetLabel(lines[0], i + 1)
    const code = ch.charCodeAt(0)
    const shown = ch === ' ' ? 'space' : ch
    if (!isKept(code)) throw new Error(`Glyph ${i + 1}: "${shown}" is outside printable ASCII`)
    if (parsed.some((glyph) => glyph.ch === ch)) throw new Error(`The sheet draws "${shown}" twice`)
    const rows = lines.slice(1).map((line) => line.replace(/ +$/, ''))
    if (rows.length === 0) throw new Error(`Glyph "${shown}" has no rows`)
    for (const row of rows) {
      if (!SHEET_ROW.test(row)) throw new Error(`Glyph "${shown}": use # for a lit pixel and . for a dark one`)
    }
    parsed.push({ ch, rows })
  })
  const h = parsed[0].rows.length
  const uneven = parsed.find((glyph) => glyph.rows.length !== h)
  if (uneven) throw new Error(`Glyph "${uneven.ch}" has ${uneven.rows.length} rows; "${parsed[0].ch}" has ${h}. Every glyph needs the same number`)
  const w = Math.max(...parsed.flatMap((glyph) => glyph.rows.map((row) => row.length)))
  if (w > maxW || h > maxH) throw new Error(`The glyphs are ${w}×${h} pixels; the largest that imports is ${LIMIT_TEXT}`)
  const glyphs: Record<string, number[]> = {}
  for (const glyph of parsed) {
    glyphs[glyph.ch] = glyph.rows.map((row) => {
      let bits = 0
      for (let c = 0; c < row.length; c++) if (SHEET_LIT.test(row[c])) bits |= 1 << (w - 1 - c)
      return bits
    })
  }
  if (!glyphs[' ']) glyphs[' '] = new Array<number>(h).fill(0)
  return finish(name, w, h, glyphs, [])
}

/** The same font as a glyph sheet, for the paste box to start from. */
export function glyphSheetText(font: Pick<CustomFont, 'w' | 'h' | 'glyphs'>, chars: string[] = Object.keys(font.glyphs)): string {
  return chars.filter((ch) => font.glyphs[ch] && ch !== ' ').map((ch) => [
    ch,
    ...font.glyphs[ch].map((row) => Array.from({ length: font.w }, (_, c) => (row & (1 << (font.w - 1 - c)) ? '#' : '.')).join('')),
  ].join('\n')).join('\n\n')
}
