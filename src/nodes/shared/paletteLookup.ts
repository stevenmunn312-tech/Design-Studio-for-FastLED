// One decision for every palette lookup a pattern makes: does the value cycle
// round the palette, or measure how much of it to use?
//
// A *position* goes once round (a hue scroll, an angle, a phase drift, a
// random index): 1 wraps to 0, FastLED's default `LINEARBLEND`. An *amount*
// (heat, level, brightness, age, the fraction of a fill) is a 0-1 reading where
// 1 means "most": it holds the last colour, FastLED's `LINEARBLEND_NOWRAP`.
// A wrapping lookup of an amount blends the last palette entry back into the
// first over indices 240..255, so the hottest, fullest pixels go dark or take
// the first colour on the device while the preview stays right.
//
// The preview's twins are `samplePalette` (position) and `samplePaletteClamped`
// (amount). See docs/development/patterns/graph-and-nodes.md ("A palette lookup
// either wraps or holds its ends").

import { type Palette, type RGB, samplePalette, samplePaletteClamped } from '../../state/palettes/ledColor'

export type PaletteRead = 'position' | 'amount'

/** The `TBlendType` argument a sketch passes for this kind of read. */
export function paletteBlendCpp(read: PaletteRead): 'LINEARBLEND' | 'LINEARBLEND_NOWRAP' {
  return read === 'amount' ? 'LINEARBLEND_NOWRAP' : 'LINEARBLEND'
}

/**
 * A `ColorFromPalette` call with the blend chosen by the kind of read.
 * `bright` is the brightness byte (255 when the caller scales afterwards).
 */
export function paletteLookupCpp(pal: string, index: string, read: PaletteRead, bright = '255'): string {
  return `ColorFromPalette(${pal}, ${index}, ${bright}, ${paletteBlendCpp(read)})`
}

/** The preview's colour for a 0-1 value read as a position or an amount. */
export function paletteLookup(palette: Palette, t: number, read: PaletteRead): RGB {
  return read === 'amount' ? samplePaletteClamped(palette, t) : samplePalette(palette, t)
}
