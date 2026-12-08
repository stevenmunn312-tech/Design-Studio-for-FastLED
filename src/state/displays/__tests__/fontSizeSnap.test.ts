import { describe, expect, it } from 'vitest'
import { CUSTOM_DISPLAY_FONT_SIZES, customDisplayFontSize, displayWidgetTextTokens } from '../displayTheme'
import { DISPLAY_WIDGET_LIBRARY } from '../displayRegistry'
import { DEFAULT_DISPLAY_THEME, normalizeDisplayDocument, type DisplayWidgetType } from '../displayDocument'
import { createDisplayDocument } from '../displayEditor'

/*
 * The glass has Montserrat at even sizes from 8 to 48 and no others. The
 * inspectors offered 8 to 96 in steps of one, and the editor drew 60 px text a
 * device drew at 48, or 15 px text it drew at 14.
 */
describe('custom screen font sizes', () => {
  it('draw in the editor at the size the glass has', () => {
    const text = (fontSize: number) => displayWidgetTextTokens(
      { type: 'Text', properties: { fontSize } }, DEFAULT_DISPLAY_THEME,
    ).fontSize
    expect(text(15)).toBe(14)
    expect(text(17)).toBe(16)
    expect(text(60)).toBe(48)
    expect(text(96)).toBe(48)
    expect(text(5)).toBe(8)
    for (const size of [8, 13, 22, 37, 48, 90]) expect(text(size)).toBe(customDisplayFontSize(size))
    expect(CUSTOM_DISPLAY_FONT_SIZES).toContain(text(33))
  })

  it('offer only sizes the glass has', () => {
    for (const type of ['Text', 'Marquee', 'Text Entry'] as DisplayWidgetType[]) {
      const size = DISPLAY_WIDGET_LIBRARY[type].propertyInspector.find((item) => item.key === 'fontSize')!.control
      expect(size, type).toMatchObject({ control: 'number', min: 8, max: 48, step: 2 })
    }
    const document = normalizeDisplayDocument({ ...createDisplayDocument('screen'), theme: { ...DEFAULT_DISPLAY_THEME, fontSize: 80 } })
    expect(document?.theme.fontSize).toBe(48)
  })
})
