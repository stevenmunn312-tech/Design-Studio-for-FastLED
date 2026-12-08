import { describe, expect, it } from 'vitest'
import {
  DISPLAY_NUMBER_AFFIX_MAX_BYTES,
  cppPanelStringLiteral,
  displayPanelMissingGlyphs,
  displayPanelText,
  normalizeNumberFormat,
} from '../displayText'
import { DISPLAY_WIDGET_LIBRARY, displayWidgetValidationIssues } from '../displayRegistry'
import type { DisplayWidget } from '../displayDocument'

/*
 * A custom screen's text went to the glass with every non-ASCII character
 * turned to "?", so "°C" read "?C" while the editor drew the degree sign, and
 * nothing said so. The pinned Montserrat faces carry printable ASCII, the
 * degree sign and the bullet.
 */
describe('custom screen glyphs', () => {
  it('keeps the degree sign and the bullet, as UTF-8 escapes', () => {
    expect(displayPanelText('21°C • ok')).toBe('21°C • ok')
    expect(cppPanelStringLiteral('21°C')).toBe('"21\\302\\260C"')
    expect(cppPanelStringLiteral('a•b')).toBe('"a\\342\\200\\242b"')
    // An octal escape is three digits at most, so a following digit stays a digit.
    expect(cppPanelStringLiteral('°1')).toBe('"\\302\\2601"')
  })

  it('spells common characters the font lacks with ones it has', () => {
    expect(displayPanelText('5 µs ± 2 – “x” … ℃')).toBe('5 us +/- 2 - "x" ... °C')
    expect(displayPanelMissingGlyphs('5 µs ± 2')).toEqual([])
  })

  it('names what still shows as "?"', () => {
    expect(displayPanelText('Björk ☃')).toBe('Bj?rk ?')
    expect(displayPanelMissingGlyphs('Björk ☃ ö')).toEqual(['ö', '☃'])
    const text: DisplayWidget = {
      id: 'text', type: 'Text', label: 'Text',
      properties: { ...DISPLAY_WIDGET_LIBRARY.Text.defaultProperties, text: 'Björk' },
    }
    expect(displayWidgetValidationIssues(text, 'touch-tft').map((issue) => issue.message))
      .toContain('"ö" is not in the panel font and shows as "?".')
    const plain = { ...text, properties: { ...text.properties, text: '21°C' } }
    expect(displayWidgetValidationIssues(plain, 'touch-tft').some((issue) => issue.message.includes('panel font'))).toBe(false)
  })

  it('keeps as much prefix and suffix as the inspector lets you type', () => {
    const readout = DISPLAY_WIDGET_LIBRARY['Numeric Readout'].propertyInspector
    const prefix = readout.find((item) => item.key === 'prefix')!.control
    expect(prefix).toMatchObject({ control: 'text', maxLength: DISPLAY_NUMBER_AFFIX_MAX_BYTES })
    const typed = 'X'.repeat(DISPLAY_NUMBER_AFFIX_MAX_BYTES)
    expect(normalizeNumberFormat({ prefix: typed, suffix: typed })).toMatchObject({ prefix: typed, suffix: typed })
  })
})
