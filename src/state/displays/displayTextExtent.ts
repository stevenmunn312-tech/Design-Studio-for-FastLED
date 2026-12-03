import { customDisplayFontSize } from './customDisplayResources'
import type { DisplayBounds } from './displayDocument'
import { MONTSERRAT_FACES, type MontserratFace } from './montserratMetrics'

/*
 * Where a custom screen's text lands on the glass, measured the way the
 * firmware draws it: LVGL's Montserrat face at the size the emitter picks
 * (`customDisplayFontSize`), each glyph's whole-pixel advance, and LVGL's word
 * wrap. Used to judge text, not the box it sits in, against a round glass.
 *
 * Kerning is left out, and a character outside printable ASCII is taken as
 * the face's widest glyph, so a measurement errs wide, never narrow.
 */

/** LVGL's default `LV_TXT_BREAK_CHARS`: a line may break after any of these. */
const BREAK_CHARS = ' ,.;:-_)]}'

export function montserratFace(fontPx: number): MontserratFace {
  return MONTSERRAT_FACES[customDisplayFontSize(fontPx)]
}

function advance(face: MontserratFace, char: string): number {
  const code = char.codePointAt(0) ?? 0
  return code >= 32 && code <= 126 ? face.advances[code - 32] : Math.max(...face.advances)
}

/** The drawn width of one line: closing spaces take no room, as LVGL trims them. */
export function montserratTextWidth(text: string, face: MontserratFace): number {
  return [...text.replace(/ +$/, '')].reduce((sum, char) => sum + advance(face, char), 0)
}

/** The widest of the ten digits, for a reading whose digits change. */
export function montserratWidestDigit(face: MontserratFace): string {
  return [...'0123456789'].reduce((widest, digit) => (advance(face, digit) > advance(face, widest) ? digit : widest), '0')
}

/**
 * The lines LVGL breaks `text` into in `maxWidth`: at a newline, and after a
 * break character where the next word would not fit; a word wider than a
 * line on its own is broken where it runs out. Unwrapped, each paragraph is
 * one line.
 */
export function montserratLines(text: string, face: MontserratFace, maxWidth: number, wrap: boolean): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    if (!wrap) { lines.push(paragraph); continue }
    // Words, each with the break character that ends it.
    const words = paragraph.match(new RegExp(`[^${escapeClass(BREAK_CHARS)}]*[${escapeClass(BREAK_CHARS)}]?`, 'g'))?.filter(Boolean) ?? []
    let line = ''
    for (const word of words) {
      if (montserratTextWidth(line + word, face) <= maxWidth) { line += word; continue }
      if (line) { lines.push(line); line = '' }
      // A word too wide for a line of its own is cut where it runs out.
      for (const char of word) {
        if (line && montserratTextWidth(line + char, face) > maxWidth) { lines.push(line); line = '' }
        line += char
      }
    }
    lines.push(line)
  }
  return lines
}

function escapeClass(chars: string): string {
  return chars.replace(/[\]\\^-]/g, '\\$&')
}

export interface DisplayTextBlock {
  text: string
  fontPx: number
  align: 'left' | 'center' | 'right'
  wrap: boolean
  /** The gap LVGL leaves between lines, beyond the face's own line height. */
  lineSpace: number
}

/** A label widget's text: its block and how many lines it may show (`maxLines`). */
export interface DisplayLabelBlock extends DisplayTextBlock {
  maxLines: number
}

/** Where a label widget's lines sit inside its border, on the glass and in the editor. */
export interface DisplayLabelLayout {
  /** LVGL padding inside the border: left and right, then above and below the lines. */
  inset: number
  top: number
  bottom: number
  /** The lines shown, at most `maxLines`; the last ends in dots when more follow. */
  lines: string[]
  /** The box the shown lines cover, placed by alignment; null for no text. */
  extent: DisplayBounds | null
}

/**
 * The layout of a Text, Numeric Readout or Timecode, as the editor draws it
 * and the firmware copies it: `inset` pixels inside the border on each side,
 * the lines wrapped in what is left, at most `maxLines` of them, and that
 * block centred top to bottom. LVGL has no vertical alignment for a label, so
 * the firmware sets the label's top and bottom padding to these values: fixed
 * where the text is, and recomputed by `_cdFitText` for wrapped text that the
 * graph changes, with the same arithmetic (integer division toward zero).
 *
 * `box` is the widget's content box, border included.
 */
export function displayLabelLayout(box: DisplayBounds, border: number, inset: number, block: DisplayLabelBlock): DisplayLabelLayout {
  const face = montserratFace(block.fontPx)
  const space = Math.max(0, block.lineSpace)
  const edge = Math.max(0, border)
  const inner = { x: box.x + edge, y: box.y + edge, width: Math.max(0, box.width - 2 * edge), height: Math.max(0, box.height - 2 * edge) }
  const width = Math.max(0, inner.width - 2 * inset)
  const all = montserratLines(block.text, face, width, block.wrap)
  const lines = all.slice(0, Math.max(1, Math.min(all.length, block.maxLines)))
  const tall = lines.length * (face.lineHeight + space) - space
  const top = Math.max(0, inset + Math.trunc((inner.height - 2 * inset - tall) / 2))
  const bottom = Math.max(0, inner.height - tall - top)
  const widest = Math.min(width, Math.max(0, ...lines.map((line) => montserratTextWidth(line, face))))
  const x = block.align === 'left' ? inner.x + inset
    : block.align === 'right' ? inner.x + inset + width - widest
      : inner.x + inset + ((width - widest) / 2)
  const extent = widest > 0
    ? { x, y: inner.y + top, width: widest, height: Math.max(0, inner.height - top - bottom) }
    : null
  return { inset, top, bottom, lines, extent }
}

/**
 * The box the text's visible lines cover inside `area`: as wide as the widest
 * line, placed by its alignment, and as tall as the area. The height is the
 * area's because which way a label's lines sit within it is the renderer's
 * choice; across the glass is what the text decides. Null for no text.
 *
 * A line too long for an unwrapped label is cut or scrolled inside the area,
 * so it covers the whole width. Lines past the area's height are clipped.
 */
export function displayTextExtent(area: DisplayBounds, block: DisplayTextBlock): DisplayBounds | null {
  const face = montserratFace(block.fontPx)
  const pitch = face.lineHeight + Math.max(0, block.lineSpace)
  const shown = Math.max(1, Math.floor((area.height + Math.max(0, block.lineSpace)) / pitch))
  const lines = montserratLines(block.text, face, area.width, block.wrap).slice(0, shown)
  const widest = Math.min(area.width, Math.max(0, ...lines.map((line) => montserratTextWidth(line, face))))
  if (widest <= 0) return null
  const x = block.align === 'left' ? area.x
    : block.align === 'right' ? area.x + area.width - widest
      : area.x + ((area.width - widest) / 2)
  return { x, y: area.y, width: widest, height: area.height }
}
