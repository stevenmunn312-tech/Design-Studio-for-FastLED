import { describe, expect, it } from 'vitest'
import { DEFAULT_FONT, TEXT_FONTS, fontColumnCppType, textColumns } from '../font'
import {
  CUSTOM_FONT_ID, CUSTOM_FONT_LIMITS, TEXT_FONT_OPTIONS, TEXT_FONT_OPTION_LABELS,
  asCustomFont, customFontKey, customFontName, nodeTextFont,
} from '../customFont'
import { CUSTOM_FONT_CPP_BLOCK, fontColCppName, fontCppHelper, fontCppMarker } from '../fontCpp'
import { glyphSheetText, missingClockGlyphs, parseBdfFont, parseGlyphSheet } from '../fontImport'

const saved = (extra: Record<string, unknown> = {}) => ({
  name: 'Tiny', w: 3, h: 2, glyphs: { A: [7, 5], b: [4, 7], ' ': [0, 0] }, ...extra,
})

describe('imported font validation', () => {
  it('rebuilds a valid font and derives the flags', () => {
    const raw = saved()
    const font = asCustomFont(raw)!
    expect(font).toMatchObject({ name: 'Tiny', w: 3, h: 2, clockGap: 1 })
    expect(font.glyphs).toEqual(raw.glyphs)
    expect(font.glyphs).not.toBe(raw.glyphs)
    // It has a lower-case letter, so typed case is kept.
    expect(font.uppercase).toBeUndefined()
    expect(asCustomFont(saved({ glyphs: { A: [7, 5] } }))!.uppercase).toBe(true)
    // The saved object is checked once.
    expect(asCustomFont(raw)).toBe(font)
  })

  it('rejects the whole font when any part is out of range', () => {
    const bad: unknown[] = [
      null, 'font', [], 7,
      saved({ w: 0 }), saved({ w: 3.5 }), saved({ w: '3' }), saved({ w: CUSTOM_FONT_LIMITS.maxW + 1, glyphs: { A: [1, 1] } }),
      saved({ h: CUSTOM_FONT_LIMITS.maxH + 1 }), saved({ h: 3 }),
      saved({ glyphs: null }), saved({ glyphs: [] }), saved({ glyphs: {} }), saved({ glyphs: { ' ': [0, 0] } }),
      saved({ glyphs: { A: [8, 0] } }), saved({ glyphs: { A: [-1, 0] } }), saved({ glyphs: { A: [1.5, 0] } }),
      saved({ glyphs: { A: ['1', 0] } }), saved({ glyphs: { A: [Number.NaN, 0] } }), saved({ glyphs: { A: [1] } }),
      saved({ glyphs: { A: '70' } }),
      saved({ glyphs: { AB: [1, 1] } }), saved({ glyphs: { 'é': [1, 1] } }), saved({ glyphs: { '\n': [1, 1] } }),
      saved({ glyphs: { A: [1, 1], '");system("x");//': [1, 1] } }),
      saved({ glyphs: Object.fromEntries(Array.from({ length: 96 }, (_, i) => [String.fromCharCode(32 + i), [1, 1]])) }),
    ]
    for (const value of bad) expect(asCustomFont(value), JSON.stringify(value)).toBeNull()
  })

  it('keeps a name printable and bounded, and never needs one', () => {
    expect(customFontName('  My\tFont\u0000 ✓ ')).toBe('My Font')
    expect(customFontName('x'.repeat(200))).toHaveLength(CUSTOM_FONT_LIMITS.nameMax)
    expect(customFontName(undefined)).toBe('Imported font')
    expect(asCustomFont(saved({ name: { toString: () => 'x' } }))!.name).toBe('Imported font')
  })

  it('names a font by its glyphs alone', () => {
    const a = asCustomFont(saved())!, renamed = asCustomFont(saved({ name: 'Other' }))!
    const changed = asCustomFont(saved({ glyphs: { A: [7, 5], b: [4, 6], ' ': [0, 0] } }))!
    expect(customFontKey(a)).toMatch(/^u[0-9a-f]{8}$/)
    expect(customFontKey(renamed)).toBe(customFontKey(a))
    expect(customFontKey(changed)).not.toBe(customFontKey(a))
    expect(customFontKey(asCustomFont(saved({ w: 4 }))!)).not.toBe(customFontKey(a))
  })

  it('resolves a node to its imported font only when Font says so and it is valid', () => {
    const raw = saved()
    expect(nodeTextFont({ font: CUSTOM_FONT_ID, customFont: raw })).toEqual({ id: customFontKey(asCustomFont(raw)!), font: asCustomFont(raw) })
    // A built-in Font ignores a font left on the node.
    expect(nodeTextFont({ font: '5x8', customFont: raw })).toEqual({ id: '5x8', font: TEXT_FONTS['5x8'] })
    for (const customFont of [undefined, saved({ w: 99 }), 'x']) {
      expect(nodeTextFont({ font: CUSTOM_FONT_ID, customFont })).toEqual({ id: '3x5', font: DEFAULT_FONT })
    }
    expect(TEXT_FONT_OPTIONS).toEqual(['3x5', '4x6', '5x8', '6x8', 'custom'])
    expect(Object.keys(TEXT_FONT_OPTION_LABELS)).toEqual([...TEXT_FONT_OPTIONS])
  })
})

describe('imported font C++', () => {
  const tall = asCustomFont({ name: 'Tall', w: 5, h: 16, glyphs: Object.fromEntries(
    Object.entries(TEXT_FONTS['5x8'].glyphs).map(([ch, rows]) => [ch, rows.flatMap((row) => [row, row])]),
  ) })!

  it('emits a lookup named by the key, in a column type that holds every row', () => {
    const key = customFontKey(tall)
    const cpp = fontCppHelper(key, tall)
    expect(fontColumnCppType(tall)).toBe('uint16_t')
    expect(cpp.split('\n')[0]).toBe(fontCppMarker(key))
    expect(cpp).toContain(`static const uint16_t _fontCols_${key}[94][5] PROGMEM = {`)
    expect(cpp).toContain(`  return pgm_read_word(&_fontCols_${key}[ch - 33][c]);`)
    expect(cpp).toContain(`static uint16_t ${fontColCppName(key)}(char ch, int c) {`)
    expect(cpp).toContain('if (ch < 33 || ch > 126) return 0;')
    expect(cpp).toContain(`{${textColumns('g', tall, 0).join(',')}}`)
    // Only digits, punctuation and identifier characters: nothing typed.
    expect(cpp.replace(/^\/\/.*$/gm, '')).toMatch(/^[\w\s[\]{}(),;=<>|&'*-]+$/)
    expect([...cpp.matchAll(CUSTOM_FONT_CPP_BLOCK)].map((match) => [match[0], match[1]])).toEqual([[cpp, key]])
  })

  it('searches a list of codes for a font with gaps, folding case when it has no lower case', () => {
    const font = asCustomFont(saved({ glyphs: { A: [7, 5], Z: [4, 7] } }))!
    const key = customFontKey(font)
    const cpp = fontCppHelper(key, font)
    expect(cpp).toContain(`static const uint8_t _fontChars_${key}[2] PROGMEM = {65,90};`)
    expect(cpp).toContain(`if (pgm_read_byte(&_fontChars_${key}[i]) == (uint8_t)ch) return pgm_read_byte(&_fontCols_${key}[i][c]);`)
    expect(cpp).toContain(`  if (ch >= 'a' && ch <= 'z') ch -= 32;`)
  })
})

const BDF = `STARTFONT 2.1
FONT -test-Demo-medium-r-normal--8-80-75-75-c-60-iso10646-1
SIZE 8 75 75
FONTBOUNDINGBOX 6 9 0 -2
STARTPROPERTIES 2
FAMILY_NAME "Demo Font"
FONT_ASCENT 7
ENDPROPERTIES
CHARS 4
STARTCHAR space
ENCODING 32
DWIDTH 6 0
BBX 0 0 0 0
BITMAP
ENDCHAR
STARTCHAR A
ENCODING 65
DWIDTH 6 0
BBX 3 3 1 0
BITMAP
40
A0
E0
ENDCHAR
STARTCHAR g
ENCODING 103
DWIDTH 6 0
BBX 3 4 0 -2
BITMAP
E0
A0
E0
20
ENDCHAR
STARTCHAR eacute
ENCODING 233
DWIDTH 6 0
BBX 3 9 0 -2
BITMAP
FF
FF
FF
FF
FF
FF
FF
FF
FF
ENDCHAR
ENDFONT
`

describe('BDF import', () => {
  it('places each glyph on the shared baseline in the smallest common cell', () => {
    const { font, warnings } = parseBdfFont(BDF, 'demo')
    expect(font).toMatchObject({ name: 'Demo Font', w: 4, h: 5 })
    // A sits on the baseline, one column in; g starts lower and hangs two rows under.
    expect(glyphSheetText(font, ['A', 'g'])).toBe('A\n..#.\n.#.#\n.###\n....\n....\n\ng\n....\n###.\n#.#.\n###.\n..#.')
    expect(font.glyphs[' ']).toEqual([0, 0, 0, 0, 0])
    expect(Object.keys(font.glyphs).sort()).toEqual([' ', 'A', 'g'])
    expect(warnings).toEqual(['1 glyph outside printable ASCII left out'])
    expect(missingClockGlyphs(font)).toEqual([...'0123456789:.-'])
    expect(missingClockGlyphs(TEXT_FONTS['4x6'])).toEqual([])
    expect(asCustomFont(font)).not.toBeNull()
  })

  it('crops the blank margin a fixed-cell font draws into every glyph', () => {
    // X's fixed fonts give each glyph the whole cell, blank rows and columns included.
    const fixedCell = BDF.replace('BBX 3 3 1 0\nBITMAP\n40\nA0\nE0', 'BBX 6 7 0 -2\nBITMAP\n00\n00\n20\n50\n70\n00\n00')
    expect(parseBdfFont(fixedCell, 'demo').font).toEqual(parseBdfFont(BDF, 'demo').font)
    expect(() => parseBdfFont(BDF.replace('BBX 3 3 1 0', 'BBX 20 3 1 0'))).not.toThrow()
  })

  it('names the font from the file when it has no family, and warns of a proportional one', () => {
    const proportional = BDF.replace(/^FAMILY_NAME.*\n/m, '').replace('ENCODING 65\nDWIDTH 6 0', 'ENCODING 65\nDWIDTH 4 0')
    const { font, warnings } = parseBdfFont(proportional.replace(/\n/g, '\r\n'), 'tom-thumb')
    expect(font.name).toBe('tom-thumb')
    expect(warnings[0]).toBe('proportional font: every letter takes the widest letter\'s 4-pixel cell')
  })

  it('refuses what it cannot import, in words a user can act on', () => {
    expect(() => parseBdfFont('<svg/>')).toThrow('Not a BDF font file')
    expect(() => parseBdfFont('STARTFONT 2.1\nENDFONT')).toThrow('no printable ASCII glyphs')
    expect(() => parseBdfFont(BDF.replace('BBX 3 3 1 0\nBITMAP\n40', 'BBX 20 3 1 0\nBITMAP\n00001'))).toThrow('21×5 pixels; the largest that imports is 16×16')
    expect(() => parseBdfFont(BDF.replace('A0\nE0\nENDCHAR', 'A0\nENDCHAR'))).toThrow('glyph 65 has 2 rows, not 3')
    expect(() => parseBdfFont(BDF.replace('40\nA0', '4G\nA0'))).toThrow('not hex')
    expect(() => parseBdfFont(BDF.replace('BBX 3 3 1 0', 'BBX 3 x 1 0'))).toThrow('bad BBX')
  })
})

describe('glyph sheet import', () => {
  it('reads blocks of rows under their character', () => {
    const { font } = parseGlyphSheet('A\n.#.\n#.#\n\n\nspace\n...\n...\n\n U+0031 \nX\nx  \n\n#\n1-1\n*_@\n', 'Mine')
    expect(font).toMatchObject({ name: 'Mine', w: 3, h: 2 })
    expect(font.glyphs).toEqual({ A: [2, 5], ' ': [0, 0], '1': [4, 4], '#': [5, 5] })
  })

  it('round-trips a whole built-in font, adding only the space', () => {
    const source = TEXT_FONTS['5x8']
    const { font, warnings } = parseGlyphSheet(glyphSheetText(source))
    expect(font.glyphs).toEqual(source.glyphs)
    expect(font).toMatchObject({ w: 5, h: 8, name: 'Imported font' })
    expect(warnings).toEqual([])
  })

  it('refuses a sheet it cannot read and says which glyph', () => {
    expect(() => parseGlyphSheet('  \n\n')).toThrow('empty')
    expect(() => parseGlyphSheet('AB\n#.\n')).toThrow('Glyph 1: the first line must be the one character')
    expect(() => parseGlyphSheet('A\n#.\n\nA\n.#\n')).toThrow('draws "A" twice')
    expect(() => parseGlyphSheet('A\n')).toThrow('Glyph "A" has no rows')
    expect(() => parseGlyphSheet('A\n#.\n\nB\n#.\n.#\n')).toThrow('Glyph "B" has 2 rows; "A" has 1')
    expect(() => parseGlyphSheet('A\n#?\n')).toThrow('use # for a lit pixel')
    expect(() => parseGlyphSheet('é\n#.\n')).toThrow('outside printable ASCII')
    expect(() => parseGlyphSheet(`A\n${'#'.repeat(17)}\n`)).toThrow('17×1 pixels')
  })
})
