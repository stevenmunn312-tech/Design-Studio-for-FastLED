import { describe, expect, it } from 'vitest'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget, type DisplayWidgetType } from '../displayDocument'
import { createDisplayDocument, pasteDisplayWidgets } from '../displayEditor'
import { defaultDisplayWidgetProperties } from '../displayRegistry'
import { createPhoneDocument, phoneDocumentControls, phoneEditRefusal } from '../phoneDocument'
import { safeControlId, type WebRemoteControl } from '../../peripherals/webRemote'

function placed(id: string, type: DisplayWidgetType, x: number, y: number, width: number, height: number, extra: Partial<DisplayWidget> = {}): DisplayWidget {
  return {
    id, type, label: id, bounds: { x, y, width, height }, screenId: 'main',
    properties: defaultDisplayWidgetProperties(type), ...extra,
  }
}

const none: ReadonlySet<string> = new Set()
const inside = (document: DisplayDocument) => document.widgets.every(({ bounds }) => !bounds || (
  bounds.x >= 0 && bounds.y >= 0
  && bounds.x + bounds.width <= document.designSize.width
  && bounds.y + bounds.height <= document.designSize.height))
const rects = (document: DisplayDocument) => document.widgets.map(({ bounds }) => bounds)
const toggles = (count: number): WebRemoteControl[] => Array.from({ length: count }, (_, index) => (
  { id: `t${index}`, type: 'Toggle', label: `T${index}`, properties: {} }))

describe('paste between a touch screen and a phone page', () => {
  it('pastes a panel\'s Slider and Container into a phone page', () => {
    const slider = placed('slider', 'Slider', 24, 56, 160, 48, { parentId: 'container' })
    const copied = [
      placed('container', 'Container', 16, 16, 240, 160),
      { ...slider, properties: { ...slider.properties, source: 'volume', controlRole: 'volume' } },
    ]
    const page = createPhoneDocument('r', [{ id: 'slider', type: 'Slider', label: 'Mine', properties: {} }])
    expect(phoneEditRefusal(page, copied, none)).toBeNull()
    const result = pasteDisplayWidgets(page, copied)
    const stored = normalizeDisplayDocument(result.document)!
    expect(result.widgetIds).toEqual(['container', 'slider-2'])
    expect(result.widgetIds.every((id) => safeControlId(id) === id)).toBe(true)
    expect(stored.widgets.map((widget) => widget.id)).toEqual(['slider', 'container', 'slider-2'])
    expect(stored.widgets[2]).toMatchObject({ parentId: 'container', bounds: { x: 32, y: 64, width: 160, height: 48 } })
    expect(stored.widgets[2].properties).not.toHaveProperty('source')
    expect(stored.widgets[2].properties).not.toHaveProperty('controlRole')
    expect(phoneDocumentControls(stored).map((control) => control.id)).toEqual(['slider', 'slider-2'])
    expect(inside(stored)).toBe(true)
  })

  it('pastes phone widgets into a small panel inside its glass', () => {
    const toggle = placed('on', 'Toggle', 248, 560, 96, 48)
    const copied = [
      placed('low', 'Button', 152, 560, 88, 48),
      { ...toggle, properties: { ...toggle.properties, initial: true } },
    ]
    const panel = createDisplayDocument('panel', 240, 320)
    const result = pasteDisplayWidgets(panel, copied, 8, undefined, true)
    // Moved as one piece: the gap between the two is what it was.
    expect(rects(result.document)).toEqual([
      { x: 48, y: 272, width: 88, height: 48 },
      { x: 144, y: 272, width: 96, height: 48 },
    ])
    expect(result.document.widgets[1].properties).not.toHaveProperty('initial')
    expect(normalizeDisplayDocument(result.document)!.widgets).toHaveLength(2)
  })

  it('shrinks a widget larger than the canvas, in height too', () => {
    const panel = createDisplayDocument('panel', 240, 160)
    const { document } = pasteDisplayWidgets(panel, [placed('box', 'Container', 0, 0, 360, 600)], 8, undefined, true)
    expect(rects(document)).toEqual([{ x: 0, y: 0, width: 240, height: 160 }])
    const page = createPhoneDocument('r', [])
    const wide = pasteDisplayWidgets(page, [placed('box', 'Container', 0, 0, 800, 480)])
    expect(rects(wide.document)).toEqual([{ x: 0, y: 8, width: 360, height: 480 }])
  })

  it('leaves a paste from panel to panel as it was', () => {
    const panel = createDisplayDocument('panel', 240, 320)
    const { document } = pasteDisplayWidgets(panel, [
      placed('a', 'Button', 0, 0, 96, 48), placed('b', 'Button', 144, 0, 96, 48),
    ])
    expect(rects(document).map((bounds) => bounds!.x)).toEqual([8, 144])
  })

  it('refuses the whole paste past 32 controls', () => {
    const page = createPhoneDocument('r', toggles(30))
    const before = page.widgets
    const adding = [0, 1, 2].map((index) => placed(`b${index}`, 'Button', 0, index * 56, 96, 48))
    expect(phoneEditRefusal(page, adding, none)).toContain('32 controls')
    expect(page.widgets).toBe(before)
    expect(phoneEditRefusal(page, adding.slice(0, 2), none)).toBeNull()
  })

  it('refuses a paste past 64 widgets', () => {
    const page: DisplayDocument = {
      ...createPhoneDocument('r', []),
      widgets: Array.from({ length: 64 }, (_, index) => placed(`x${index}`, 'Container', 0, 0, 96, 48)),
    }
    expect(phoneEditRefusal(page, [placed('c', 'Container', 0, 0, 96, 48)], none)).toContain('64')
  })

  it('takes a panel\'s live widgets with what they read, up to 16 of them', () => {
    const page = createPhoneDocument('r', [])
    const title = placed('title', 'Text', 0, 104, 160, 32, { properties: { source: 'title' } })
    const copied = [placed('c', 'Chart', 0, 0, 160, 96), title, placed('m', 'Marquee', 0, 144, 160, 32)]
    expect(phoneEditRefusal(page, copied, none)).toBeNull()
    const { document } = pasteDisplayWidgets(page, copied)
    expect(document.widgets.map(({ type, properties }) => [type, properties.source])).toEqual([
      ['Chart', copied[0].properties.source], ['Text', 'title'], ['Marquee', copied[2].properties.source]])
    const many = Array.from({ length: 16 }, (_, index) => placed(`g${index}`, 'Arc Gauge', 0, 0, 96, 96))
    expect(phoneEditRefusal(page, many, none)).toBeNull()
    expect(phoneEditRefusal(page, [...many, title], none)).toContain('16 live items')
  })
})
