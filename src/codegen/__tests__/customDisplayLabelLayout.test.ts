/*
 * Text, readings and a Status Indicator on the glass where the Screen Design
 * editor draws them: inset inside the border, lines centred top to bottom and
 * clamped to their limit, readings centred across, and a status as a dot
 * beside its on or off label.
 */
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { customDisplayLvglLoopCpp, customDisplayLvglSetupCpp } from '../displays/customDisplayLvglCpp'
import { addDisplayWidget, createDisplayDocument, updateDisplayWidget } from '../../state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetProperty, DisplayWidgetType } from '../../state/displays/displayDocument'
import { DISPLAY_WIDGET_TEXT_INSET_PX, displayWidgetTextTokens } from '../../state/displays/displayTheme'
import { displayLabelLayout, montserratFace } from '../../state/displays/displayTextExtent'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

function placed(type: DisplayWidgetType, bounds: [number, number, number, number], properties: Record<string, DisplayWidgetProperty> = {}): DisplayDocument {
  const document = addDisplayWidget(createDisplayDocument('screen', 320, 240), type)
  const id = document.widgets[0].id
  const [x, y, width, height] = bounds
  return updateDisplayWidget(document, id, (widget) => ({
    ...widget, bounds: { x, y, width, height }, properties: { ...widget.properties, ...properties },
  }))
}

const setup = (document: DisplayDocument) => customDisplayLvglSetupCpp({ id: 'screen', document, bindings: {} }).join('\n')

describe('a label widget on the glass', () => {
  it('centres its lines in what the border and inset leave', () => {
    const face = montserratFace(16)
    const layout = displayLabelLayout({ x: 0, y: 0, width: 200, height: 64 }, 1, 4, {
      text: 'OK', fontPx: 16, align: 'left', wrap: true, lineSpace: 4, maxLines: 2,
    })
    expect(layout.lines).toEqual(['OK'])
    expect(layout.top).toBe(4 + Math.trunc((62 - 8 - face.lineHeight) / 2))
    expect(layout.top + face.lineHeight + layout.bottom).toBe(62)
    expect(layout.extent).toMatchObject({ x: 5, y: 1 + layout.top, height: face.lineHeight })
    // Two lines take two rows and the gap between them, and no more than the limit.
    const two = displayLabelLayout({ x: 0, y: 0, width: 80, height: 64 }, 1, 4, {
      text: 'one two three four five six', fontPx: 16, align: 'center', wrap: true, lineSpace: 4, maxLines: 2,
    })
    expect(two.lines).toHaveLength(2)
    expect(two.top + 2 * face.lineHeight + 4 + two.bottom).toBe(62)
  })

  it('emits that padding, and ends a clamped line in dots', () => {
    const document = placed('Text', [8, 8, 200, 64], { text: 'OK', maxLines: 2 })
    const widget = document.widgets[0] as Parameters<typeof displayWidgetTextTokens>[0] & { bounds: { x: number; y: number; width: number; height: number } }
    const tokens = displayWidgetTextTokens(widget, document.theme)
    const layout = displayLabelLayout(widget.bounds, document.theme.borderWidth, DISPLAY_WIDGET_TEXT_INSET_PX, {
      text: 'OK', fontPx: tokens.fontSize, align: tokens.align, wrap: tokens.wrap, lineSpace: tokens.lineHeight - tokens.fontSize, maxLines: tokens.maxLines,
    })
    const cpp = setup(document)
    expect(cpp).toContain(`lv_obj_set_style_pad_hor(_cd_screen[0].object, ${DISPLAY_WIDGET_TEXT_INSET_PX}, LV_PART_MAIN);`)
    expect(cpp).toContain(`lv_obj_set_style_pad_top(_cd_screen[0].object, ${layout.top}, LV_PART_MAIN);`)
    expect(cpp).toContain(`lv_obj_set_style_pad_bottom(_cd_screen[0].object, ${layout.bottom}, LV_PART_MAIN);`)
    expect(cpp).toContain('LV_LABEL_LONG_MODE_DOTS')
    expect(cpp).not.toContain('LV_LABEL_LONG_MODE_WRAP')
  })

  it('centres a reading across its box unless told otherwise', () => {
    const readout = placed('Numeric Readout', [8, 8, 120, 48])
    expect(displayWidgetTextTokens(readout.widgets[0], readout.theme).align).toBe('center')
    expect(setup(readout)).toContain('lv_obj_set_style_text_align(_cd_screen[0].object, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);')
    expect(setup(placed('Timecode', [8, 8, 120, 48]))).toContain('LV_TEXT_ALIGN_CENTER')
    expect(displayWidgetTextTokens(placed('Text', [8, 8, 120, 48]).widgets[0], readout.theme).align).toBe('left')
  })

  it('centres wrapped text again when the graph changes it, and only then carries the helper', () => {
    const tall = placed('Text', [8, 8, 200, 64], { maxLines: 2 })
    const id = tall.widgets[0].id
    const loop = customDisplayLvglLoopCpp({ id: 'screen', document: tall, bindings: { [id]: [{ role: 'value', expression: 'n_title_text' }] } as never }).join('\n')
    expect(loop).toContain('if (_cdSetText(_cd_screen[0], n_title_text)) _cdFitText(_cd_screen[0].object, 190, 62, 4, 2);')
    // A one-line Text keeps its padding: its line count cannot change.
    const short = placed('Text', [8, 8, 200, 24])
    const shortLoop = customDisplayLvglLoopCpp({ id: 'screen', document: short, bindings: { [short.widgets[0].id]: [{ role: 'value', expression: 'n_title_text' }] } as never }).join('\n')
    expect(shortLoop).toContain('  _cdSetText(_cd_screen[0], n_title_text);')
    expect(shortLoop).not.toContain('_cdFitText')
  })
})

describe('a Status Indicator on the glass', () => {
  it('is a box with a dot and its label, checked into the active state', () => {
    const cpp = setup(placed('Status Indicator', [8, 8, 120, 32], { offLabel: 'NOT SET', onLabel: 'SET' }))
    expect(cpp).toContain('_cd_screen[0].object = lv_obj_create(')
    expect(cpp).not.toContain('lv_led')
    expect(cpp).toContain('lv_obj_set_size(_cdDot_screen_0, 9, 9);')
    expect(cpp).toContain('_cdLabel_screen_0 = lv_label_create(_cd_screen[0].object);')
    expect(cpp).toMatch(/lv_obj_set_style_bg_color\(_cd_screen\[0\]\.object, lv_color_hex\(0x[0-9A-Fa-f]+\), _cdSel\(LV_PART_MAIN, LV_STATE_CHECKED\)\);/)
    expect(cpp).toContain('_cdSetStatus(_cd_screen[0], false, 118, "SET", "NOT SET");')
  })
})

describe('the sketch', () => {
  function node(id: string, nodeType: string, properties: Record<string, unknown> = {}, inputs: unknown[] = []): StudioNode {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'output', properties, inputs, outputs: [{ id: 'text', label: 'Text', dataType: 'string' }] },
    } as unknown as StudioNode
  }
  const panel = (inputs: unknown[]) => node('tft', 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen',
    sckPin: 18, mosiPin: 23, misoPin: 19, csPin: 5, dcPin: 16, resetPin: 17, backlightPin: 4, enabled: true,
  }, inputs)
  const output = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4, chipset: 'WS2812B', colorOrder: 'GRB' })
  const title = node('title', 'TextValue', { text: 'Aurora Drift' })

  it('carries _cdFitText only where a wired Text wraps', () => {
    const tall = placed('Text', [8, 8, 200, 64], { maxLines: 2 })
    const handle = `widget:${tall.widgets[0].id}:value`
    const wired = [{ id: 'e', source: 'title', sourceHandle: 'text', target: 'tft', targetHandle: handle }] as unknown as StudioEdge[]
    const inputs = [{ id: handle, label: 'Text', dataType: 'string' }]
    const src = generateCpp([output, panel(inputs), title], wired, {}, { displayDocuments: { screen: tall } })
    expect(src).toContain('static void _cdFitText(')
    expect(src).toContain('_cdFitText(_cd_screen[0].object')
    const unwired = generateCpp([output, panel(inputs), title], [], {}, { displayDocuments: { screen: tall } })
    expect(unwired).not.toContain('_cdFitText')
  })
})
