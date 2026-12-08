import { describe, expect, it } from 'vitest'
import { CUSTOM_DISPLAY_LVGL_HEAP_BYTES, customDisplayLvglGlobalCpp, customDisplayLvglSetupCpp } from '../customDisplayLvglCpp'
import {
  CUSTOM_DISPLAY_LVGL_POOL_WARN_RATIO,
  customDisplayLvglDesignPoolBytes,
  customDisplayLvglPoolBytes,
  customDisplayLvglPoolWarning,
} from '../customDisplayLvglPool'
import { addDisplayWidget, createDisplayDocument } from '../../../state/displays/displayEditor'
import { DISPLAY_DOCUMENT_LIMITS, type DisplayDocument, type DisplayWidgetType } from '../../../state/displays/displayDocument'

function design(type: DisplayWidgetType, count: number): DisplayDocument {
  let document = createDisplayDocument('screen', 240, 320)
  for (let index = 0; index < count; index += 1) document = addDisplayWidget(document, type)
  return document
}

/*
 * LVGL's pool is fixed at 64 KiB for every custom screen in a sketch, and
 * running out of it halts the board in an assert. Nothing said how close a
 * design was, and every widget carried its own copy of the theme's styles.
 */
describe('the LVGL pool', () => {
  it('shares the theme styles instead of copying them onto every widget', () => {
    const document = design('Button', 10)
    const setup = customDisplayLvglSetupCpp({ id: 'screen', document }).join('\n')
    // The base look and each control state are set once, on shared styles.
    expect(setup).not.toContain('lv_obj_set_style_opa(')
    expect(setup).not.toContain('lv_obj_set_style_border_color(')
    expect(setup.match(/lv_style_init\(/g)).toHaveLength(5)
    expect(setup.match(/lv_obj_add_style\(_cd_screen\[\d+\]\.object, &_cdStyle_screen_pressed, _cdSel\(LV_PART_MAIN, LV_STATE_PRESSED\)\);/g)).toHaveLength(10)
    // Declared once each, and only those a widget wears.
    const globals = customDisplayLvglGlobalCpp({ id: 'screen', document })
    expect(globals.match(/static lv_style_t _cdStyle_screen_\w+;/g)).toEqual([
      'static lv_style_t _cdStyle_screen_frame;',
      'static lv_style_t _cdStyle_screen_default;',
      'static lv_style_t _cdStyle_screen_pressed;',
      'static lv_style_t _cdStyle_screen_checked;',
      'static lv_style_t _cdStyle_screen_disabled;',
    ])
    // A passive design wears no control states.
    const passive = customDisplayLvglGlobalCpp({ id: 'screen', document: design('Text', 2) })
    expect(passive).not.toContain('_cdStyle_screen_pressed')
  })

  it('grows with what a design creates', () => {
    const one = customDisplayLvglDesignPoolBytes(design('Slider', 1))
    const ten = customDisplayLvglDesignPoolBytes(design('Slider', 10))
    expect(one).toBeGreaterThan(0)
    expect(ten).toBeGreaterThan(one * 5)
    // Two designs in one sketch share one pool.
    expect(customDisplayLvglPoolBytes([design('Slider', 10), design('Slider', 10)]))
      .toBeGreaterThan(customDisplayLvglPoolBytes([design('Slider', 10)]))
    expect(customDisplayLvglPoolBytes([])).toBe(0)
  })

  it('warns as a design nears the pool, and not before', () => {
    expect(customDisplayLvglPoolWarning([design('Text', 4)])).toBeNull()
    // Two full designs in one sketch: the pool is theirs together.
    const full = design('Chart', DISPLAY_DOCUMENT_LIMITS.widgetsPerDocument)
    expect(customDisplayLvglPoolBytes([full])).toBeLessThan(CUSTOM_DISPLAY_LVGL_HEAP_BYTES * CUSTOM_DISPLAY_LVGL_POOL_WARN_RATIO)
    expect(customDisplayLvglPoolBytes([full, full])).toBeGreaterThanOrEqual(CUSTOM_DISPLAY_LVGL_HEAP_BYTES * CUSTOM_DISPLAY_LVGL_POOL_WARN_RATIO)
    expect(customDisplayLvglPoolWarning([full, full])).toMatch(/^These designs take about \d+ KiB of the 64 KiB/)
  })
})
