import { describe, expect, it } from 'vitest'
import {
  CUSTOM_DISPLAY_LVGL_HELPERS,
  CUSTOM_DISPLAY_LVGL_INCLUDE,
  CUSTOM_DISPLAY_LVGL_FORWARD,
  CUSTOM_DISPLAY_LVGL_TIMING_CPP,
  customDisplayLvglGlobalCpp,
  customDisplayLvglLoopCpp,
  customDisplayLvglOutputExpression,
  customDisplayLvglSetupCpp,
  customDisplayLvglTimingLoopCpp,
  customDisplayLvglTimingSetupCpp,
  type CustomDisplayLvglEmit,
} from '../customDisplayLvglCpp'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import {
  DISPLAY_WIDGET_LIBRARY,
  defaultDisplayWidgetBounds,
  defaultDisplayWidgetProperties,
  displayWidgetCaptionLayout,
} from '../../../state/displays/displayRegistry'
import { displayWidgetTextTokens } from '../../../state/displays/displayTheme'
import { DISPLAY_WIDGET_TYPES, type DisplayDocument, type DisplayWidget } from '../../../state/displays/displayDocument'
import { customDisplayAssetByteLength, customDisplayAssetRequests } from '../../../state/displays/customDisplayResources'
import { customDisplayAssetsCpp } from '../customDisplayAssetsCpp'

function widget(type: DisplayWidget['type'], index: number): DisplayWidget {
  return {
    id: `${type.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${index}`,
    type,
    label: type,
    bounds: { ...defaultDisplayWidgetBounds(type), x: index * 2, y: index * 3 },
    properties: defaultDisplayWidgetProperties(type),
  }
}

function document(widgets: DisplayWidget[]): DisplayDocument {
  return { ...createDisplayDocument('panel', 320, 240), widgets }
}

function emitted(emit: CustomDisplayLvglEmit): string {
  return [
    CUSTOM_DISPLAY_LVGL_INCLUDE,
    CUSTOM_DISPLAY_LVGL_FORWARD,
    CUSTOM_DISPLAY_LVGL_HELPERS,
    CUSTOM_DISPLAY_LVGL_TIMING_CPP,
    ...(emit.assets ? [customDisplayAssetsCpp(emit.id, emit.document, emit.assets)] : []),
    customDisplayLvglGlobalCpp(emit),
    ...customDisplayLvglSetupCpp(emit),
    ...customDisplayLvglLoopCpp(emit),
  ].join('\n')
}

describe('custom Display LVGL object emitter', () => {
  it('creates every registered widget in deterministic document order', () => {
    const widgets = DISPLAY_WIDGET_TYPES.map(widget)
    const emit = { id: 'panel', document: document(widgets) }
    const first = emitted(emit)
    const second = emitted(emit)

    expect(first).toBe(second)
    expect(first.match(/\.object = lv_/g)).toHaveLength(DISPLAY_WIDGET_TYPES.length)
    for (const definition of Object.values(DISPLAY_WIDGET_LIBRARY)) {
      expect(definition.lvglEmitter).toBeTruthy()
    }
    expect(first.indexOf('_cd_panel[0].object')).toBeLessThan(first.indexOf('_cd_panel[12].object'))
  })

  it('emits exact bounds plus solid and gradient screen styles', () => {
    const item = widget('Text', 0)
    item.bounds = { x: 11, y: 17, width: 101, height: 29 }
    const solid = emitted({ id: 'panel', document: document([item]) })
    expect(solid).toContain('lv_obj_set_pos(_cd_panel[0].object, 11, 17);')
    expect(solid).toContain('lv_obj_set_size(_cd_panel[0].object, 101, 29);')
    expect(solid).toContain('lv_color_hex(0x080B12)')

    const gradientDocument = document([item])
    gradientDocument.theme = {
      ...gradientDocument.theme,
      background: { kind: 'gradient', startColor: '#112233', endColor: '#445566', direction: 'vertical' },
    }
    const gradient = emitted({ id: 'panel', document: gradientDocument })
    expect(gradient).toContain('lv_color_hex(0x112233)')
    expect(gradient).toContain('lv_color_hex(0x445566)')
    expect(gradient).toContain('LV_GRAD_DIR_VER')
  })

  /*
   * The caption is the one thing on a screen drawn by two renderers at once,
   * so it is the one most able to disagree with itself. It takes its strip
   * out of the widget's own box rather than floating over it — the slider
   * below is pushed down by the offset and loses the same height — and both
   * numbers come from displayWidgetCaptionLayout, which the DOM preview lays
   * itself out with. A caption painted at the widget's own origin still
   * compiles, still passes a text-level check, and puts the word across the
   * slider's track on the glass.
   */
  it('takes the caption strip out of the widget it names', () => {
    const item = widget('Slider', 0)
    item.label = 'Volume'
    item.bounds = { x: 10, y: 20, width: 120, height: 48 }
    item.properties.showLabel = true
    const on = emitted({ id: 'panel', document: document([item]) })

    const layout = displayWidgetCaptionLayout(item, displayWidgetTextTokens(item, document([]).theme).fontSize, 48)!
    expect(on).toContain(`lv_obj_set_pos(_cdCaption_panel_0, 10, 20);`)
    expect(on).toContain(`lv_obj_set_size(_cdCaption_panel_0, 120, ${layout.height});`)
    expect(on).toContain('lv_label_set_text(_cdCaption_panel_0, "Volume");')
    // The widget itself starts below the caption and is shorter by it.
    expect(on).toContain(`lv_obj_set_pos(_cd_panel[0].object, 10, ${20 + layout.offset});`)
    expect(on).toContain(`lv_obj_set_size(_cd_panel[0].object, 120, ${48 - layout.offset});`)
    // Set smaller than the widget it names, and pinned as its own face.
    expect(layout.fontSize).toBeLessThan(displayWidgetTextTokens(item, document([]).theme).fontSize)

    item.properties.showLabel = false
    const off = emitted({ id: 'panel', document: document([item]) })
    expect(off).not.toContain('_cdCaption_panel_0')
    expect(off).not.toContain('"Volume"')
    // Uncaptioned, it keeps every pixel it was authored with.
    expect(off).toContain('lv_obj_set_pos(_cd_panel[0].object, 10, 20);')
    expect(off).toContain('lv_obj_set_size(_cd_panel[0].object, 120, 48);')
  })

  it('uses the Text label when no separate fallback text is entered', () => {
    const item = widget('Text', 0)
    item.label = 'Top Left'
    item.properties.text = ''
    expect(emitted({ id: 'panel', document: document([item]) }))
      .toContain('_cdSetText(_cd_panel[0], "Top Left");')

    item.properties.text = 'Different fallback'
    const overridden = emitted({ id: 'panel', document: document([item]) })
    expect(overridden).toContain('_cdSetText(_cd_panel[0], "Different fallback");')
    expect(overridden).not.toContain('_cdSetText(_cd_panel[0], "Top Left");')
  })

  it('emits only used font sizes and assigns the nearest pinned bitmap font', () => {
    const item = widget('Text', 0)
    item.properties.fontSize = 23
    const source = emitted({ id: 'panel', document: document([item]) })
    expect(source).toContain('// FLS-LVGL-FONTS:22')
    expect(source).toContain('lv_obj_set_style_text_font(_cd_panel[0].object, &lv_font_montserrat_22')
    expect(source).not.toContain('lv_font_montserrat_24')
  })

  it('uses baked images for the background, image widgets and control icons', () => {
    const art = widget('Image/Icon', 0)
    art.bounds = { x: 8, y: 8, width: 24, height: 24 }
    art.properties = { assetId: 'icon:power', tint: true, tintColor: '#123456' }
    const button = widget('Button', 1)
    button.properties = { text: 'Go', assetId: 'icon:queue', presentation: 'icon' }
    const doc = document([art, button])
    doc.theme.background = { kind: 'image', assetId: 'background:01-neon-orbit:320x240' }
    const assets = customDisplayAssetRequests(doc).map((request) => ({
      ...request, data: new Uint8Array(customDisplayAssetByteLength(request)),
    }))
    const source = emitted({ id: 'panel-name', document: doc, assets })

    expect(source).toContain('uint8_t _cdAsset_panel_name_0_map[] PROGMEM')
    expect(source).toContain('.cf = LV_COLOR_FORMAT_RGB565')
    expect(source).toContain('.cf = LV_COLOR_FORMAT_A8')
    expect(source).toContain('.cf = LV_COLOR_FORMAT_RGB565A8')
    expect(source).toContain('lv_image_set_src(_cdBackground_panel_name, &_cdAsset_panel_name_0);')
    expect(source).toContain('lv_image_set_src(_cd_panel_name[0].object, &_cdAsset_panel_name_1);')
    expect(source).toContain('lv_obj_set_style_image_recolor(_cd_panel_name[0].object, lv_color_hex(0x123456)')
    expect(source).toContain('lv_image_set_src(_cdImage_panel_name_1, &_cdAsset_panel_name_2);')
    expect(source).not.toContain('lv_label_set_text(_cdLabel_panel_name_1')
    // Neither catalogue ids nor labels are ever C++ declaration material.
    expect(source).not.toContain('_icon:power')
  })

  it('refuses missing or wrong-sized asset data before emitting a table', () => {
    const art = widget('Image/Icon', 0)
    art.bounds = { x: 0, y: 0, width: 2, height: 2 }
    art.properties = { assetId: 'icon:power', tint: true, tintColor: '#ffffff' }
    const doc = document([art])
    const request = customDisplayAssetRequests(doc)[0]

    expect(() => customDisplayAssetsCpp('panel', doc, [])).toThrow('has not been baked')
    expect(() => customDisplayAssetsCpp('panel', doc, [{
      ...request, data: new Uint8Array(3),
    }])).toThrow('produced 3 bytes; 4 are required')
  })

  it('uses one bounded runtime cache and no allocating Arduino String', () => {
    const source = emitted({ id: 'panel', document: document([widget('Text', 0)]) })
    expect(source).toContain('char text[CD_TEXT_BYTES];')
    expect(source).toContain('char nextText[CD_TEXT_BYTES];')
    expect(source).toContain('#define CD_TEXT_BYTES 64')
    expect(source).toContain('strncmp(runtime.text, value, CD_TEXT_BYTES) == 0')
    expect(source).not.toMatch(/\bString\b/)
  })

  it('declares its helper struct before Arduino can hoist function prototypes', () => {
    const source = emitted({ id: 'panel', document: document([widget('Text', 0)]) })
    expect(source.indexOf(CUSTOM_DISPLAY_LVGL_FORWARD)).toBeLessThan(source.indexOf('static void _cdCopy'))
    expect(source).toContain('struct CustomDisplayWidgetRuntime {')
  })

  it('attaches one generic bounded callback to all four control types', () => {
    const controls = ['Button', 'Toggle', 'Slider', 'Dial'].map((type, index) => widget(type as never, index))
    const source = emitted({ id: 'panel', document: document(controls) })
    expect(source.match(/lv_obj_add_event_cb/g)).toHaveLength(4)
    expect(source).toContain('code == LV_EVENT_PRESSED')
    expect(source).toContain('code == LV_EVENT_VALUE_CHANGED')
    expect(source).toContain('code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST')
    expect(source).toContain('roundf((value - runtime->minimum) / runtime->step)')
  })

  it('resolves bindings by stable widget role and updates only on change', () => {
    const text = widget('Text', 0)
    const progress = widget('Progress', 1)
    const toggle = widget('Toggle', 2)
    const slider = widget('Slider', 3)
    const emit: CustomDisplayLvglEmit = {
      id: 'panel',
      document: document([text, progress, toggle, slider]),
      bindings: {
        [text.id]: [{ role: 'value', expression: 'n_title_text' }],
        [progress.id]: [{ role: 'value', expression: 'n_progress_out' }],
        [toggle.id]: [{ role: 'set', expression: 'n_enabled_out' }],
        [slider.id]: [{ role: 'set', expression: 'n_level_out' }],
      },
    }
    const loop = customDisplayLvglLoopCpp(emit).join('\n')
    expect(loop).toContain('_cdSetText(_cd_panel[0], n_title_text);')
    expect(loop).toContain('_cdSetInteger(_cd_panel[1], _cdScaled((float)(n_progress_out), 0.0f, 1.0f));')
    expect(loop).toContain('if (!_cdSyncHeld(_cd_panel[2])) _cdSetChecked(_cd_panel[2], (bool)(n_enabled_out));')
    expect(loop).toContain('if (!_cdSyncHeld(_cd_panel[3])) {')
    expect(loop).toContain('_cdSetInteger(_cd_panel[3], _cdScaled(_cd_panel[3].floatValue')
  })

  it('keeps a synced control where it is while its reading comes from a board that is not heard', () => {
    const slider = widget('Slider', 0)
    const emit: CustomDisplayLvglEmit = {
      id: 'panel',
      document: document([slider]),
      bindings: { [slider.id]: [{ role: 'set', expression: '(_lnkUp0 ? _lnkFloat(_lnkW0[1]) : 0.0f)', live: '_lnkUp0' }] },
    }
    expect(customDisplayLvglLoopCpp(emit).join('\n')).toContain('if (_cdSyncTakes(_cd_panel[0], _lnkUp0)) {')
    // And for a moment after the sender returns, so a board that restarted
    // hears this one's value before this one takes its start-up value.
    expect(emitted(emit)).toContain('if (!live) { runtime.liveAtMs = 0; return false; }')
    expect(emitted(emit)).toContain('return !held && millis() - runtime.liveAtMs >= CD_SYNC_HOLD_MS;')
  })

  it('publishes touch values by index without turning widget ids into C++ identifiers', () => {
    const button = widget('Button', 0)
    button.id = 'play-next'
    button.label = 'Play "next"\nnow'
    button.properties.text = 'Say "go"?'
    const emit = { id: 'panel-1', document: document([button]) }
    const source = emitted(emit)

    expect(customDisplayLvglOutputExpression(emit, 'play-next')).toBe('_cdBoolOutput(_cd_panel_1[0])')
    expect(source).toContain('"Say \\"go\\"\\?"')
    expect(source).not.toContain('_play-next')
    expect(customDisplayLvglOutputExpression(emit, 'missing')).toBeNull()
  })

  it('preserves a quick control intent until graph code samples it, then restores wired state', () => {
    const toggle = widget('Toggle', 0)
    const emit: CustomDisplayLvglEmit = {
      id: 'panel',
      document: document([toggle]),
      bindings: { [toggle.id]: [{ role: 'set', expression: 'n_enabled' }] },
    }
    const source = emitted(emit)

    expect(source).toContain('runtime->touchPending = true;')
    expect(customDisplayLvglOutputExpression(emit, toggle.id)).toBe('_cdBoolOutput(_cd_panel[0])')
    expect(source).toContain('runtime.touchPending = false;')
    expect(source).toContain('if (!_cdSyncHeld(_cd_panel[0])) _cdSetChecked(_cd_panel[0], (bool)(n_enabled));')
    // Held while a finger owns it, while a sampled intent is pending, and for
    // a second after the last touch, so a reading that has to go round (a
    // board link) cannot snap the control back before it arrives.
    expect(source).toContain('if (runtime.touchOwned) return true;')
    expect(source).toContain('|| (runtime.touchAtMs != 0 && millis() - runtime.touchAtMs < CD_SYNC_HOLD_MS);')
    expect(source).toContain('#define CD_SYNC_HOLD_MS 1000u')
    expect(source).toContain('runtime->touchAtMs = millis();')
  })

  it('keeps setup valid for an empty document', () => {
    const source = emitted({ id: 'panel', document: document([]) })
    expect(source).toContain('CustomDisplayWidgetRuntime _cd_panel[1]')
    expect(source).toContain('lv_screen_load(_cdScreen_panel);')
  })

  it('services LVGL from monotonic milliseconds rather than LED frame count', () => {
    expect(CUSTOM_DISPLAY_LVGL_TIMING_CPP).toContain('lv_tick_set_cb(_cdMonotonicMillis);')
    expect(CUSTOM_DISPLAY_LVGL_TIMING_CPP).toContain('(uint32_t)(now - _cdLastHandlerMs)')
    expect(CUSTOM_DISPLAY_LVGL_TIMING_CPP).toContain('lv_timer_handler();')
    expect(CUSTOM_DISPLAY_LVGL_TIMING_CPP).not.toContain('lv_tick_inc')
    expect(customDisplayLvglTimingSetupCpp()).toBe('  _cdBeginTiming();')
    expect(customDisplayLvglTimingLoopCpp()).toBe('  _cdServiceLvgl();')
  })
})

describe('a control starts where the graph already is', () => {
  /*
   * A widget's value is runtime state the document does not store, so the
   * emitted struct's zero-initialised floatValue was what every build started
   * from. A slider wired to an LED output's brightness therefore reported 0 and
   * the strip stayed dark until a finger moved it — on a panel that might not
   * be fitted, or working, yet. The app has never behaved that way, seeding a
   * new control from the property it drives, and this is that value arriving in
   * firmware.
   */
  const slider = widget('Slider', 0)

  it('seeds the runtime and the knob from the driven property', () => {
    const cpp = emitted({
      id: 'panel',
      document: document([slider]),
      initialValues: { [slider.id]: 0.52 },
    })
    expect(cpp).toContain('.floatValue = 0.52f;')
    // 0.52 of a 0-1 slider, in LVGL's own integer scale.
    expect(cpp).toContain('lv_slider_set_value(_cd_panel[0].object, 5200, LV_ANIM_OFF);')
  })

  it('never emits a range with its maximum below its minimum', () => {
    for (const type of ['Slider', 'Dial'] as const) {
      const inverted = widget(type, 0)
      inverted.properties = { ...inverted.properties, min: 5, max: 2 }
      const cpp = emitted({ id: 'panel', document: document([inverted]) })
      expect(cpp).toContain('_cd_panel[0].minimum = 5.0f;')
      expect(cpp).toContain('_cd_panel[0].maximum = 5.0f;')
      expect(cpp).toContain('_cd_panel[0].floatValue = 5.0f;')
    }
  })

  it('leaves a control driving nothing at its minimum', () => {
    const cpp = emitted({ id: 'panel', document: document([slider]) })
    // `_cdSetInteger` names both of these in the shared helpers, so the check
    // has to be the per-widget seeding call rather than the bare function.
    expect(cpp).not.toContain('_cd_panel[0].floatValue =')
    expect(cpp).not.toContain('lv_slider_set_value(_cd_panel[0].object,')
  })

  it.each(['Slider', 'Dial'] as const)('rests a %s with no Starts at on its minimum above 0', (type) => {
    const control = widget(type, 0)
    control.properties = { ...control.properties, min: 10, max: 100, step: 1 }
    delete control.properties.initial
    const cpp = emitted({ id: 'panel', document: document([control]) })
    expect(cpp).toContain('_cd_panel[0].floatValue = 10.0f;')
  })

  it.each(['Slider', 'Dial'] as const)('rests a %s whose Maximum equals its Minimum there', (type) => {
    const control = widget(type, 0)
    control.properties = { ...control.properties, min: 5, max: 5, step: 1 }
    delete control.properties.initial
    const cpp = emitted({ id: 'panel', document: document([control]) })
    expect(cpp).toContain('_cd_panel[0].floatValue = 5.0f;')
    // An empty range has no travel, so the knob is left where it is made.
    expect(cpp).not.toContain('lv_slider_set_value(_cd_panel[0].object,')
    expect(cpp).not.toContain('lv_arc_set_value(_cd_panel[0].object,')
  })

  // LVGL's arc width is 0 unless a theme sets it, and the theme is compiled
  // out: a Dial that did not state its widths drew an empty box on the glass.
  it('gives a Dial the ring the preview draws, and a round knob', () => {
    const cpp = emitted({ id: 'panel', document: document([widget('Dial', 0)]) })
    for (const part of ['LV_PART_MAIN', 'LV_PART_INDICATOR']) {
      expect(cpp).toMatch(new RegExp(`lv_obj_set_style_arc_width\\(_cd_panel\\[0\\]\\.object, [1-9]\\d*, ${part}\\);`))
      expect(cpp).toMatch(new RegExp(`lv_obj_set_style_arc_color\\(_cd_panel\\[0\\]\\.object, .*, ${part}\\);`))
    }
    expect(cpp).toContain('lv_obj_set_style_radius(_cd_panel[0].object, LV_RADIUS_CIRCLE, LV_PART_KNOB);')
  })

  it('holds a Step Control to its range before snapping, as the preview does', () => {
    // min 0, max 10, step 3: + from 9 asks for 12. Held to 10 first it snaps
    // back to 9; snapped first it published 10 under a label still reading 9.
    const helper = CUSTOM_DISPLAY_LVGL_HELPERS.slice(CUSTOM_DISPLAY_LVGL_HELPERS.indexOf('static bool _cdSetStep('))
    const body = helper.slice(helper.indexOf('{') + 1, helper.indexOf('\n}'))
      .replace(/\(int32_t\)|\(int\)|\(double\)/g, '')
      .replace(/\b(float|int32_t) (\w+) =/g, 'let $2 =')
      .replace(/(\d)f\b/g, '$1')
      .replace(/snprintf\([^;]*;/, 'runtime.text = String(runtime.floatValue);')
      .replace(/lv_label_set_text\([^;]*;/, '')
    const step = new Function('runtime', 'value',
      'const isfinite = Number.isFinite, roundf = Math.round, lroundf = Math.round,'
      + ' constrain = (v, a, b) => Math.min(b, Math.max(a, v));' + body) as (runtime: object, value: number) => void
    const runtime = { minimum: 0, maximum: 10, step: 3, floatValue: 9, lastInteger: 3, text: '9' }
    step(runtime, 12)
    expect(runtime.floatValue).toBe(9)
  })

  it('never seeds a value the control cannot reach', () => {
    // A property outside the widget's own range would otherwise put the knob
    // somewhere the user cannot return it to.
    const cpp = emitted({
      id: 'panel',
      document: document([slider]),
      initialValues: { [slider.id]: 9 },
    })
    expect(cpp).toContain('.floatValue = 1.0f;')
  })

  it('starts a Toggle on when the property it drives is on', () => {
    // The preview seeds a Toggle from a boolean property the same way it seeds
    // a Slider from a number; firmware read only the number and left the
    // switch off, so the first pass turned the driven property off.
    const toggle = widget('Toggle', 0)
    const cpp = emitted({
      id: 'panel',
      document: document([toggle]),
      initialValues: { [toggle.id]: true },
    })
    expect(cpp).toContain('_cd_panel[0].boolValue = true;')
    expect(cpp).toContain('lv_obj_add_state(_cd_panel[0].object, LV_STATE_CHECKED);')
    expect(cpp.indexOf('lv_obj_add_state(_cd_panel[0].object, LV_STATE_CHECKED);'))
      .toBeLessThan(cpp.indexOf('lv_obj_add_event_cb(_cd_panel[0].object, _cdEvent'))
  })

  it('leaves a Toggle off, and a Button unseeded, otherwise', () => {
    const toggle = widget('Toggle', 0)
    const button = widget('Button', 1)
    for (const initialValues of [undefined, { [toggle.id]: false, [button.id]: true }]) {
      const cpp = emitted({ id: 'panel', document: document([toggle, button]), initialValues })
      expect(cpp).not.toContain('.boolValue = true;')
      expect(cpp).not.toContain('lv_obj_add_state(_cd_panel[0].object, LV_STATE_CHECKED);')
      // A Button is a momentary contact: seeding it would read as a press
      // held from boot.
      expect(cpp).not.toContain('lv_obj_add_state(_cd_panel[1].object, LV_STATE_CHECKED);')
    }
  })
})

describe('empty words on a custom screen', () => {
  const setup = (type: DisplayWidget['type'], properties: Record<string, unknown>) => {
    const item = widget(type, 0)
    item.properties = { ...item.properties, ...properties } as DisplayWidget['properties']
    return customDisplayLvglSetupCpp({ id: 'panel', document: document([item]) }).join('\n')
  }

  it("blanks an empty Text widget instead of leaving LVGL's default word", () => {
    const cpp = setup('Text', { showLabel: true, text: '' })
    expect(cpp).toContain('lv_label_set_text_static(_cd_panel[0].object, "");')
    expect(cpp).not.toContain('_cdSetText(_cd_panel[0], "");')
  })

  it('still shows the On word of a Toggle whose Off word is empty', () => {
    const cpp = setup('Toggle', { offLabel: '', onLabel: 'ON' })
    expect(cpp).toContain('_cdCopy(_cd_panel[0].text, "ON");')
    expect(cpp).toContain('_cdToggleLabel(_cd_panel[0]);')
  })
})
