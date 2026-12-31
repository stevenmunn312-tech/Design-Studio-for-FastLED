import { describe, expect, it } from 'vitest'
import { normalizeWebRemoteControls, WEB_REMOTE_CONTROL_TYPES, type WebRemoteControlType } from '../../peripherals/webRemote'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget, type DisplayWidgetType } from '../displayDocument'
import {
  addDisplayWidget,
  createDisplayDocument,
  displayLayoutIssues,
  duplicateDisplayWidgets,
  pasteDisplayWidgets,
  placeDisplayWidget,
  unplaceDisplayWidgets,
  updateDisplayWidget,
} from '../displayEditor'
import { appendPhoneControl, createPhoneDocument, phoneDocumentControls } from '../phoneDocument'

const SIZES: Record<WebRemoteControlType, [number, number]> = {
  Button: [160, 56], Toggle: [160, 96], Slider: [328, 72], Dial: [160, 160],
  'Step Control': [160, 72], 'Choice Strip': [328, 72], 'Colour Picker': [328, 72], 'Text Entry': [328, 72],
}
const LIVE_SIZES: [DisplayWidgetType, [number, number]][] = [
  ['Numeric Readout', [160, 72]], ['Timecode', [160, 72]], ['Progress', [328, 48]], ['Value Meter', [328, 72]],
  ['Status Indicator', [160, 56]], ['Colour Swatch', [160, 72]], ['Pattern Browser', [328, 96]],
  ['Arc Gauge', [160, 160]], ['Chart', [328, 160]], ['Spectrum', [328, 160]],
]
const ASKED: WebRemoteControlType[] = [
  'Button', 'Toggle', 'Slider', 'Dial', 'Step Control', 'Choice Strip', 'Colour Picker', 'Text Entry']

const page = (height = 640): DisplayDocument => {
  const document = createPhoneDocument('r', [])
  return { ...document, designSize: { width: 360, height } }
}
const last = (document: DisplayDocument) => document.widgets[document.widgets.length - 1]
const size = (widget: DisplayWidget) => [widget.bounds!.width, widget.bounds!.height]
const at = (widget: DisplayWidget) => [widget.bounds!.x, widget.bounds!.y]
const icon = { assetId: 'lucide:play', presentation: 'icon' }
const block = (width: number, height: number): DisplayWidget => (
  { id: 'block', type: 'Container', label: 'block', properties: {}, screenId: 'main', bounds: { x: 0, y: 0, width, height } })

describe('a new control on a phone page', () => {
  it.each(WEB_REMOTE_CONTROL_TYPES)('%s starts at its phone size, added or placed', (type) => {
    const added = last(addDisplayWidget(page(), type))
    const connected = appendPhoneControl(page(), type)
    const placed = last(placeDisplayWidget(connected.document, connected.added!.id))
    for (const widget of [added, placed]) {
      expect(size(widget)).toEqual(SIZES[type])
      expect(at(widget)).toEqual([16, 16])
      expect(widget.properties.showLabel).toBe(type === 'Button' ? undefined : true)
    }
  })

  it.each([['asked', ASKED], ['palette', [...WEB_REMOTE_CONTROL_TYPES]]])(
    'fits one of each control on one screen in the %s order', (_, order) => {
      const added = order.reduce((document, type) => addDisplayWidget(document, type), page())
      const placed = order.reduce((document, type) => {
        const next = appendPhoneControl(document, type)
        return placeDisplayWidget(next.document, next.added!.id)
      }, page())
      for (const document of [added, placed]) {
        expect(document.widgets.map(size)).toEqual(order.map((type) => SIZES[type]))
        for (const { bounds } of document.widgets) {
          expect(bounds!.x).toBeGreaterThanOrEqual(16)
          expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(344)
          expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(624)
        }
        expect(displayLayoutIssues(document)).toEqual([])
      }
    })

  it('puts two 160 px controls side by side, 8 px apart', () => {
    const document = addDisplayWidget(addDisplayWidget(page(), 'Button'), 'Button')
    expect(document.widgets.map(at)).toEqual([[16, 16], [184, 16]])
  })

  it('keeps a themed icon key square and uncaptioned', () => {
    for (const type of ['Button', 'Toggle'] as const) {
      const widget = last(addDisplayWidget(page(), type, undefined, icon))
      expect(size(widget)).toEqual([72, 72])
      expect(widget.properties).toMatchObject(icon)
      expect(widget.properties.showLabel).toBeUndefined()
    }
  })

  it('keeps Show Label off once the user turned it off', () => {
    const added = addDisplayWidget(page(), 'Slider')
    const off = updateDisplayWidget(added, 'slider', (widget) => (
      { ...widget, properties: { ...widget.properties, showLabel: false } }))
    const reloaded = normalizeDisplayDocument(unplaceDisplayWidgets(off, ['slider']))!
    expect(last(placeDisplayWidget(reloaded, 'slider')).properties.showLabel).toBe(false)
  })

  it('does not change what the node lists', () => {
    const controls = normalizeWebRemoteControls([{ id: 'level', type: 'Slider', label: 'Level' }])
    const document = placeDisplayWidget(createPhoneDocument('r', controls), 'level')
    expect(phoneDocumentControls(document)).toEqual(controls)
  })

  it('leaves what is already on the page alone when it is duplicated or pasted', () => {
    const old: DisplayWidget = {
      id: 'slider', type: 'Slider', label: 'Old', properties: {}, screenId: 'main',
      bounds: { x: 0, y: 0, width: 96, height: 48 },
    }
    const document = { ...page(), widgets: [old] }
    for (const copy of [duplicateDisplayWidgets(document, ['slider']), pasteDisplayWidgets(document, [old])]) {
      expect(size(last(copy.document))).toEqual([96, 48])
      expect(last(copy.document).properties.showLabel).toBeUndefined()
      expect(copy.document.widgets[0]).toBe(old)
    }
  })

  it('falls back to the registry size when the phone size has no room', () => {
    // Room left below the block: 72 rows, too few for a Dial's 160 behind a margin.
    const document = { ...page(), widgets: [block(360, 568)] }
    const widget = last(addDisplayWidget(document, 'Dial'))
    expect(size(widget)).toEqual([48, 48])
    expect(at(widget)).toEqual([0, 568])
    expect(widget.properties.showLabel).toBe(true)
  })

  it('falls back to today\'s place when even the registry size has no room', () => {
    const document = { ...page(), widgets: [block(360, 640)] }
    const widget = last(addDisplayWidget(document, 'Slider'))
    expect([at(widget), size(widget)]).toEqual([[8, 8], [96, 48]])
  })

  it.each(LIVE_SIZES)('%s starts at its phone size with its name shown', (type, [width, height]) => {
    const added = addDisplayWidget(page(), type)
    expect(size(last(added))).toEqual([width, height])
    expect(at(last(added))).toEqual([16, 16])
    expect(last(added).properties.showLabel).toBe(true)
    expect(displayLayoutIssues(added)).toEqual([])
    expect(last(addDisplayWidget(createDisplayDocument('p', 360, 640), type)).properties.showLabel).toBeUndefined()
  })

  it.each(['Text', 'Marquee', 'Image/Icon', 'Container'] as DisplayWidgetType[])(
    'keeps the size and label of a %s, inside the margin', (type) => {
      const phone = last(addDisplayWidget(page(), type))
      const panel = last(addDisplayWidget(createDisplayDocument('p', 360, 640), type))
      expect(size(phone)).toEqual(size(panel))
      expect(at(phone)).toEqual([16, 16])
      expect(phone.properties).toEqual(panel.properties)
    })

  it.each(WEB_REMOTE_CONTROL_TYPES)('%s on a touch screen is as it was', (type) => {
    const added = addDisplayWidget(createDisplayDocument('p', 360, 640), type)
    const unplaced = unplaceDisplayWidgets(added, [last(added).id])
    for (const widget of [last(added), last(placeDisplayWidget(unplaced, last(added).id))]) {
      expect(at(widget)).toEqual([0, 0])
      expect(widget.bounds!.width).toBeLessThanOrEqual(144)
      expect(widget.bounds!.height).toBe(48)
      expect(widget.properties.showLabel).toBeUndefined()
    }
  })
})
