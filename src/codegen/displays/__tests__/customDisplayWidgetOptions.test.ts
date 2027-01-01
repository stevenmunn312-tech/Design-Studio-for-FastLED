import { describe, expect, it } from 'vitest'
import {
  CUSTOM_DISPLAY_LVGL_HELPERS,
  customDisplayLvglLoopCpp,
  customDisplayLvglSetupCpp,
  type CustomDisplayLvglBinding,
} from '../customDisplayLvglCpp'
import { resolveBoundWidgets, selectionSourceExpressions } from '../displaySourceExpressions'
import { addDisplayWidget, createDisplayDocument, updateDisplayWidget } from '../../../state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetType } from '../../../state/displays/displayDocument'
import {
  displayMeterWarning,
  displaySwatchCaption,
  displaySwatchCaptionFlags,
  displaySwatchInk,
  normalizeDisplayWidgetProperties,
} from '../../../state/displays/displayRegistry'
import { customDisplayFontSizes } from '../../../state/displays/customDisplayResources'

function one(type: DisplayWidgetType, properties: Record<string, string | number | boolean> = {}): DisplayDocument {
  const document = addDisplayWidget(createDisplayDocument('screen', 240, 320), type)
  const id = document.widgets[0].id
  return updateDisplayWidget(document, id, (widget) => ({ ...widget, properties: { ...widget.properties, ...properties } }))
}

function bound(document: DisplayDocument, bindings: CustomDisplayLvglBinding[]) {
  return { id: 'screen', document, bindings: { [document.widgets[0].id]: bindings } }
}

/*
 * A Toggle's label read OFF on the glass whatever its state: the setup wrote
 * the off label once and nothing changed it.
 */
describe('Toggle label', () => {
  it('follows the state, on a press and on a Set write', () => {
    const setup = customDisplayLvglSetupCpp({ id: 'screen', document: one('Toggle', { onLabel: 'Lit', offLabel: 'Dark' }) }).join('\n')
    expect(setup).toContain('_cdCopy(_cd_screen[0].text, "Lit");')
    expect(setup).toContain('_cdCopy(_cd_screen[0].nextText, "Dark");')
    expect(setup).toContain('_cdToggleLabel(_cd_screen[0]);')
    // The helper picks the label by state, and both changes call it.
    expect(CUSTOM_DISPLAY_LVGL_HELPERS).toMatch(/lv_label_set_text_static\(child, runtime\.boolValue \? runtime\.text : runtime\.nextText\)/)
    const setChecked = CUSTOM_DISPLAY_LVGL_HELPERS.slice(CUSTOM_DISPLAY_LVGL_HELPERS.indexOf('_cdSetChecked('))
    expect(setChecked.slice(0, setChecked.indexOf('\n}\n'))).toContain('_cdToggleLabel(runtime);')
    const event = CUSTOM_DISPLAY_LVGL_HELPERS.slice(CUSTOM_DISPLAY_LVGL_HELPERS.indexOf('static void _cdEvent('))
    expect(event.slice(0, event.indexOf('\n}\n'))).toContain('_cdToggleLabel(*runtime)')
  })
})

/*
 * Options the inspector offered and the glass ignored: a swatch's hex and RGB
 * captions, a meter's warning zones and the Pattern Browser's position line.
 */
describe('Colour Swatch caption', () => {
  it('prints what the preview prints, in the ink it picks', () => {
    const swatch = one('Colour Swatch', { showHex: true, showRgb: true })
    expect(displaySwatchCaptionFlags(swatch.widgets[0])).toBe(3)
    expect(displaySwatchCaption(swatch.widgets[0], { r: 255, g: 128, b: 0 })).toBe('#FF8000\n255, 128, 0')
    expect(displaySwatchInk({ r: 255, g: 255, b: 255 })).toBe('#000000')
    expect(displaySwatchInk({ r: 0, g: 0, b: 64 })).toBe('#ffffff')

    const setup = customDisplayLvglSetupCpp({ id: 'screen', document: swatch }).join('\n')
    expect(setup).toContain('lv_obj_t *_cdSwatchText_screen_0 = lv_label_create(_cd_screen[0].object);')
    const loop = customDisplayLvglLoopCpp(bound(swatch, [{ role: 'value', expression: 'packed' }])).join('\n')
    expect(loop).toContain('_cdSetColor(_cd_screen[0], (uint32_t)(packed), 3);')
    expect(CUSTOM_DISPLAY_LVGL_HELPERS).toContain('"#%02X%02X%02X\\n%u, %u, %u"')
    expect(CUSTOM_DISPLAY_LVGL_HELPERS).toMatch(/luma >= 1400000u \? 0x000000u : 0xFFFFFFu/)
    // The caption's face is compiled in.
    expect(customDisplayFontSizes(swatch).length).toBeGreaterThan(0)
  })

  it('draws no caption with both options off', () => {
    const swatch = one('Colour Swatch', { showHex: false, showRgb: false })
    expect(customDisplayLvglSetupCpp({ id: 'screen', document: swatch }).join('\n')).not.toContain('_cdSwatchText_')
    expect(customDisplayLvglLoopCpp(bound(swatch, [{ role: 'value', expression: 'packed' }])).join('\n'))
      .toContain('_cdSetColor(_cd_screen[0], (uint32_t)(packed), 0);')
  })
})

describe('Value Meter warning zones', () => {
  it('fills in the warning colour outside the zones on both sides', () => {
    const meter = one('Value Meter', { min: 0, max: 100, warningLow: 20, warningHigh: 80 })
    const widget = meter.widgets[0]
    expect([10, 20, 50, 80, 90].map((value) => displayMeterWarning(widget, value))).toEqual([true, false, false, false, true])
    expect(displayMeterWarning(widget, Number.NaN)).toBe(false)
    const loop = customDisplayLvglLoopCpp(bound(meter, [{ role: 'value', expression: 'level' }])).join('\n')
    expect(loop).toContain('_cdReading < 20.0f || _cdReading > 80.0f')
    expect(loop).toContain(`lv_color_hex(_cdWarn ? 0x${meter.theme.warningColor.slice(1).toUpperCase()} :`)
  })

  it('emits no zone test for a meter with none', () => {
    const meter = one('Value Meter', { min: 0, max: 100, warningLow: 0, warningHigh: 100 })
    const loop = customDisplayLvglLoopCpp(bound(meter, [{ role: 'value', expression: 'level' }])).join('\n')
    expect(loop).not.toContain('_cdWarn')
  })
})

describe('Pattern Browser position', () => {
  it('takes its place and count where the build knows them', () => {
    const browser = one('Pattern Browser')
    const sources = { [browser.widgets[0].id]: { field: 'selection' } }
    const resolved = resolveBoundWidgets(sources, selectionSourceExpressions({ nameExpr: 'name', indexExpr: 'at', countExpr: 'count' }))
    expect(resolved.bindings.map((entry) => entry.role)).toEqual(['value', 'patternIndex', 'patternCount'])

    const bindings = resolved.bindings.map((entry) => ({ role: entry.role as CustomDisplayLvglBinding['role'], expression: entry.expression }))
    const setup = customDisplayLvglSetupCpp(bound(browser, bindings)).join('\n')
    expect(setup).toContain('_cdSetText(_cd_screen[0], "No patterns" "\\n" "0 of 0");')
    const loop = customDisplayLvglLoopCpp(bound(browser, bindings)).join('\n')
    expect(loop).toContain('"%.40s\\n%ld of %ld"')
    expect(loop).toContain('lroundf((float)(at))')

    // Asked not to, or with nothing to count, it names the pattern alone.
    const hidden = updateDisplayWidget(browser, browser.widgets[0].id, (widget) => ({ ...widget, properties: { showOrdinal: false } }))
    expect(customDisplayLvglLoopCpp(bound(hidden, bindings)).join('\n')).toContain('_cdSetText(_cd_screen[0], name);')
    expect(customDisplayLvglSetupCpp(bound(browser, bindings.slice(0, 1))).join('\n')).toContain('_cdSetText(_cd_screen[0], "No patterns");')
  })

  it('drops the retired thumbnail option on load', () => {
    expect(normalizeDisplayWidgetProperties('Pattern Browser', { showThumbnail: true, showOrdinal: false }, 64, 24))
      .toEqual({ showOrdinal: false })
  })

  it.each([['left', 'LEFT'], ['center', 'CENTER'], ['right', 'RIGHT']])('aligns the name and its place: %s', (align, constant) => {
    const setup = customDisplayLvglSetupCpp(bound(one('Pattern Browser', { align }), [])).join('\n')
    expect(setup).toContain(`lv_obj_set_style_text_align(_cd_screen[0].object, LV_TEXT_ALIGN_${constant}, LV_PART_MAIN);`)
  })
})
