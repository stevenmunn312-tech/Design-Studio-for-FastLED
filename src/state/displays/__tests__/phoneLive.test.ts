import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { webRemotePageHtml } from '../../peripherals/webRemotePage'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget, type DisplayWidgetType } from '../displayDocument'
import { duplicateDisplayWidgets, pasteDisplayWidgets, removeDisplayWidget } from '../displayEditor'
import { DISPLAY_WIDGET_LIBRARY, displayWidgetPortId } from '../displayRegistry'
import { documentDisplaySourceKind, documentDisplaySourceLabel } from '../mountedDisplays'
import { createPhoneDocument, phoneDocumentControls, phoneEditRefusal } from '../phoneDocument'
import {
  heldPhoneLive, PHONE_LIVE_LIMITS, phoneLiveInputs, phoneLiveItems, phoneLiveRefusal, phoneLiveSources, phoneWireRefusal, type PhoneLiveItem,
} from '../phoneLive'

const widget = (type: DisplayWidgetType, id = type.toLowerCase().replace(/[ /]+/g, '-'), properties: DisplayWidget['properties'] = {}): DisplayWidget => (
  { id, type, label: id, properties })
const page = (...widgets: DisplayWidget[]): DisplayDocument => ({ ...createPhoneDocument('r', []), widgets })
const phoneWithWidgets = (types: DisplayWidgetType[]) => page(...types.map((type) => widget(type)))
const types = (items: PhoneLiveItem[]) => items.map((item) => item.type)
const port = (type: DisplayWidgetType) => displayWidgetPortId(widget(type).id, 'value')
const gauges = (count: number) => Array.from({ length: count }, (_, index) => widget('Arc Gauge', `g${index}`))

const none: ReadonlySet<string> = new Set()
const temp = widget('Numeric Readout', 'temp')
const title = widget('Text', 'title', { source: 'title' })
const gauge = widget('Arc Gauge')
const spectrum = widget('Spectrum')
const sixteen = page(...gauges(16))
const sixteenAndText = page(...gauges(16), widget('Text'), widget('Marquee'))
const oneSpectrum = page(spectrum)

describe('live items on a phone page', () => {
  it('counts readings always, and Text or Marquee only while fed', () => {
    const doc = phoneWithWidgets(['Numeric Readout', 'Text', 'Marquee', 'Image/Icon', 'Container', 'Slider'])
    expect(types(phoneLiveItems(doc, new Set()))).toEqual(['Numeric Readout'])
    expect(types(phoneLiveItems(doc, new Set([port('Text')])))).toEqual(['Numeric Readout', 'Text'])
    expect(types(phoneLiveItems(page(title, temp), none))).toEqual(['Text', 'Numeric Readout'])
  })

  it('says what each item shows, where from, and a Spectrum\'s bars', () => {
    expect(phoneLiveItems(page(temp, title, { ...spectrum, properties: { bars: 8 } }, widget('Pattern Browser', 'pick')), none)).toEqual([
      { widgetId: 'temp', type: 'Numeric Readout', dataType: 'float', field: null },
      { widgetId: 'title', type: 'Text', dataType: 'string', field: 'title' },
      { widgetId: 'spectrum', type: 'Spectrum', dataType: 'audio', field: null, bars: 8 },
      { widgetId: 'pick', type: 'Pattern Browser', dataType: 'patternselect', field: 'selection' },
    ])
  })

  it('gives an input to each unbound live widget and Display only for a bound one', () => {
    const second = [{ id: 'main', name: 'Main' }, { id: 'more', name: 'More' }]
    const twoScreensWithSlider = { ...page(widget('Slider'), temp), screens: second }
    expect(phoneLiveInputs(page(temp)).map((p) => p.id)).toEqual(['widget:temp:value'])
    expect(phoneLiveInputs(page(temp, title)).map((p) => p.id)).toEqual(['display', 'widget:temp:value'])
    expect(phoneLiveInputs(twoScreensWithSlider).some((p) => p.id === 'screen' || p.id.endsWith(':set'))).toBe(false)
    expect(phoneLiveInputs(page(widget('Text'), widget('Container')))).toEqual([
      { id: 'widget:text:value', label: 'text', dataType: 'string' }])
    expect(phoneLiveInputs(page(widget('Pattern Browser'))).map((p) => p.id)).toEqual(['display'])
  })

  it('reads no source for a control, even one an edited file gave a source', () => {
    const doc = page(widget('Slider', 'level', { source: 'volume' }), title)
    expect(phoneLiveInputs(page(doc.widgets[0]))).toEqual([])
    expect(phoneLiveItems(page(doc.widgets[0]), none)).toEqual([])
    expect(phoneLiveSources(doc)).toEqual({ title: { field: 'title', roles: ['value'] } })
  })

  it('refuses the 17th item and a second Spectrum, by wire and by edit', () => {
    expect(phoneWireRefusal(sixteenAndText, port('Text'), new Set())).toContain('16 live items')
    expect(phoneEditRefusal(sixteen, [gauge], new Set())).toContain('16 live items')
    expect(phoneEditRefusal(oneSpectrum, [spectrum], new Set())).toContain('one Spectrum')
    expect(phoneEditRefusal(page(), [spectrum, widget('Spectrum', 'other')], none)).toContain('one Spectrum')
    expect(phoneEditRefusal(sixteen, [widget('Text', 't', { source: 'title' })], none)).toContain('16 live items')
    expect(phoneEditRefusal(page(...gauges(14)), gauges(3), none)).toMatch(/room for 2 more, not 3/)
    // A wired Text takes the last place.
    expect(phoneEditRefusal(page(...gauges(15), widget('Text')), [gauge], new Set([port('Text')]))).toContain('16 live items')
    expect(phoneEditRefusal(page(...gauges(15), widget('Text')), [gauge], none)).toBeNull()
  })

  it('refuses only a wire that adds an item', () => {
    const wired = new Set([port('Text')])
    const full = page(...gauges(15), widget('Text'), widget('Marquee'))
    expect(phoneWireRefusal(full, port('Text'), wired)).toBeNull()
    expect(phoneWireRefusal(full, port('Marquee'), wired)).toContain('16 live items')
    expect(phoneWireRefusal(full, port('Marquee'), none)).toBeNull()
    expect(phoneWireRefusal(sixteenAndText, 'widget:g3:value', none)).toBeNull()
    expect(phoneWireRefusal(sixteenAndText, 'display', none)).toBeNull()
  })

  it('refuses nothing that adds no live item to a page already past a limit', () => {
    const over = page(...gauges(17), spectrum, widget('Spectrum', 'two'), widget('Text'))
    expect(phoneLiveItems(over, none)).toHaveLength(19)
    expect(phoneEditRefusal(over, [widget('Text', 'x'), widget('Slider'), widget('Container')], none)).toBeNull()
    expect(phoneEditRefusal(over, [gauge], none)).toContain('16 live items')
    expect(phoneWireRefusal(over, 'widget:g16:value', none)).toBeNull()
    expect(phoneLiveRefusal(over, [widget('Text', 'x', { source: 'title' })], none)).toContain('16 live items')
    expect(normalizeDisplayDocument(over)!.widgets).toHaveLength(20)
    expect(phoneLiveItems(removeDisplayWidget(over, 'g0'), none)).toHaveLength(18)
  })

  it('ignores an item whose type is not text', () => {
    // An own `toString` that is not a function throws when used as a key.
    expect(heldPhoneLive([JSON.parse('{"widgetId":"a","type":{"toString":null}}'), { widgetId: 'b', type: 'Chart' }]))
      .toEqual([null, { widgetId: 'b', type: 'Chart', dataType: 'float', field: null }])
  })

  it('holds the published limits', () => {
    expect(PHONE_LIVE_LIMITS).toEqual({ items: 16, spectrums: 1, textBytes: 63 })
  })

  it('pastes and duplicates a bound widget as one, which is what the limit counted', () => {
    const doc = page({ ...title, bounds: { x: 16, y: 16, width: 160, height: 32 }, screenId: 'main' })
    for (const { document } of [pasteDisplayWidgets(doc, doc.widgets), duplicateDisplayWidgets(doc, ['title'])]) {
      expect(phoneLiveItems(document, none).map((item) => item.field)).toEqual(['title', 'title'])
    }
  })

  it('offers a bound widget the fields of the source wired into the remote', () => {
    const node = (id: string, nodeType: string, properties = {}) => (
      { id, position: { x: 0, y: 0 }, data: { nodeType, label: nodeType, properties, inputs: [], outputs: [] } }) as unknown as StudioNode
    const nodes = [node('r', 'WebRemoteInput', { displayId: 'r' }), node('clock', 'RTCInput')]
    const edges = [{ id: 'e', source: 'clock', sourceHandle: 'display', target: 'r', targetHandle: 'display' }] as StudioEdge[]
    expect(documentDisplaySourceKind('r', nodes, edges)).toBe('clock')
    expect(documentDisplaySourceLabel('r', nodes, edges)).not.toBe('')
    expect(documentDisplaySourceKind('r', nodes, [])).toBeNull()
  })

  it('serves a page that holds live items, which are not drawn yet', () => {
    const doc = page(...Object.values(DISPLAY_WIDGET_LIBRARY).map(({ type }) => (
      { ...widget(type), bounds: { x: 0, y: 0, width: 160, height: 160 }, screenId: 'main' })))
    expect(webRemotePageHtml('LED Remote', phoneDocumentControls(doc), { document: doc, art: {} })).toContain('</html>')
  })
})
