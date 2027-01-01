import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DISPLAY_WIDGET_LIBRARY, displayPatternOrdinal, displaySwatchCaption, displayToggleLabels, displayWidgetPortId, DISPLAY_PATTERN_BROWSER_EMPTY } from '../../displays/displayRegistry'
import type { DisplayDocument, DisplayWidget, DisplayWidgetType } from '../../displays/displayDocument'
import { DISPLAY_TEXT_MAX_BYTES, formatNumberText, formatTimecodeText, normalizeNumberFormat, truncateUtf8, utf8ByteLength } from '../../displays/displayText'
import { createPhoneDocument, phoneDocumentControls } from '../../displays/phoneDocument'
import { encodePhoneLiveBars, encodePhoneLiveValue, PHONE_LIVE_LIMITS, type PhoneLiveItem, type PhoneLiveValues } from '../../displays/phoneLive'
import { readDisplaySourceField } from '../../displays/displaySourceFields'
import type { DisplaySignal } from '../../displays/displaySignal'
import { setGraphReader, type GraphReadState } from '../../graphReader'
import { usePlayerTransport } from '../../player/playerTransport'
import { shownPattern } from '../../patterns/patternSelection'
import { syncDisplayNodesInContent } from '../../displayNodeSync'
import { evaluateGraphFull, resetEvaluatorState } from '../../graphEvaluator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { hexToRgb, rgbToHex } from '../../palettes/customPalette'
import { readPhoneLive, resetWebRemoteRuntime, writeWebRemoteControl } from '../../peripherals/webRemoteRuntime'
import { PHONE_LIVE_VECTORS, type PhoneLiveVector } from '../../peripherals/__tests__/phoneLiveVectors'
import { findSignalLoops } from '../../../codegen/emitOrder'
import { evaluatePhoneLive, PHONE_LIVE_OUTPUT, publishPhoneLiveOutputs } from '../phoneLive'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode => {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
  { id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
const widget = (type: DisplayWidgetType, id: string, properties: DisplayWidget['properties'] = {}): DisplayWidget => (
  { id, type, label: id, properties: { ...DISPLAY_WIDGET_LIBRARY[type].defaultProperties, ...properties } })
const into = (id: string) => displayWidgetPortId(id, 'value')

/** A remote `r` with a page of these widgets, projected as the store does it. */
function designed(widgets: DisplayWidget[], others: StudioNode[], edges: StudioEdge[]) {
  const page: DisplayDocument = { ...createPhoneDocument('r', []), widgets }
  return syncDisplayNodesInContent({
    nodes: [node('r', 'WebRemoteInput', { displayId: 'r', controls: phoneDocumentControls(page) }), ...others], edges,
  }, { r: page })
}
const run = (content: { nodes: StudioNode[]; edges: StudioEdge[] }, { auxNodes = true, trusted = true, tick = 1 } = {}) => (
  evaluateGraphFull(content.nodes, content.edges, tick, 4, 4, {}, auxNodes, trusted).outputs)
const live = (outputs: ReturnType<typeof run>) => outputs.get('r')?.[PHONE_LIVE_OUTPUT] as PhoneLiveValues | undefined

beforeEach(() => { resetEvaluatorState(); resetWebRemoteRuntime() })
afterEach(() => { resetEvaluatorState(); resetWebRemoteRuntime() })

/** The words the touch screen's own formatters give a row. */
function panelWords({ item, properties, value }: PhoneLiveVector): string {
  const number = typeof value === 'number' ? value : NaN
  switch (item.type) {
    case 'Numeric Readout': return formatNumberText(number, normalizeNumberFormat(properties))
    case 'Arc Gauge': return properties.showValue ? formatNumberText(number, normalizeNumberFormat(properties)) : ''
    case 'Timecode': return formatTimecodeText(number, properties.showHours === true)
    case 'Status Indicator': return value === true ? displayToggleLabels({ properties }).on : displayToggleLabels({ properties }).off
    case 'Colour Swatch': {
      const color = value as { r: number; g: number; b: number } | null
      return color && !Number.isNaN(color.r) ? displaySwatchCaption({ properties }, hexToRgb(rgbToHex(color))) : ''
    }
    case 'Text':
    case 'Marquee': return typeof value === 'string' ? truncateUtf8(value, DISPLAY_TEXT_MAX_BYTES, '') : String(properties.text)
    case 'Pattern Browser': {
      const shown = shownPattern(value)
      const name = shown ? truncateUtf8(shown.name, DISPLAY_TEXT_MAX_BYTES, '') : DISPLAY_PATTERN_BROWSER_EMPTY
      return properties.showOrdinal ? `${name}\n${displayPatternOrdinal(shown?.place ?? 0, shown?.count ?? 0)}` : name
    }
    default: return ''
  }
}

describe('live values on their way to a phone', () => {
  it.each(PHONE_LIVE_VECTORS)('encodes every row of the table: $name', (row) => {
    expect(encodePhoneLiveValue(row.item, row.value)).toEqual(row.encoded)
    if (row.item.type === 'Spectrum') expect(encodePhoneLiveBars(row.item, row.value)).toEqual(row.bars)
    // Nothing is lost or changed on the way through JSON.
    expect(JSON.parse(JSON.stringify(row.encoded))).toEqual(row.encoded)
  })

  it.each(PHONE_LIVE_VECTORS)('shows the words the touch screen shows: $name', (row) => {
    expect(row.shown).toBe(panelWords(row))
    if (typeof row.encoded === 'string') expect(utf8ByteLength(row.encoded)).toBeLessThanOrEqual(PHONE_LIVE_LIMITS.textBytes)
  })

  it('covers every type a page can show live', () => {
    const types = Object.values(DISPLAY_WIDGET_LIBRARY)
      .filter((entry) => entry.portRoles.some((port) => port.direction === 'input') && !entry.portRoles.some((port) => port.direction === 'output'))
      .map((entry) => entry.type)
    expect(new Set(PHONE_LIVE_VECTORS.map((row) => row.item.type))).toEqual(new Set(types))
  })
})

describe('live items in the graph preview', () => {
  const dimmer = () => designed(
    [widget('Slider', 'level', { min: 0, max: 1, initial: 0.25 }), widget('Numeric Readout', 'percent', { source: 'level' }),
      widget('Status Indicator', 'lit', { source: 'lit' })],
    [node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 4, height: 4 })],
    [edge('fill', 'frame', 'out', 'frame'), edge('r', 'remote:level', 'out', 'brightness'), edge('out', 'display', 'r', 'display')],
  )

  it('lets a page show the status of an output it dims', () => {
    const content = dimmer()
    expect(live(run(content))).toEqual({ l: [25, 1], f: null })
    writeWebRemoteControl('r', 'level', 0.5)
    expect(live(run(content, { auxNodes: false }))).toEqual({ l: [50, 1], f: null })
    expect(findSignalLoops(content.nodes, content.edges)).toEqual([])
  })

  it('reads a quick tap once', () => {
    const content = designed(
      [widget('Button', 'go'), widget('Status Indicator', 'seen')],
      [], [edge('r', 'remote:go', 'r', into('seen'))],
    )
    writeWebRemoteControl('r', 'go', true)
    writeWebRemoteControl('r', 'go', false)
    const first = run(content, { auxNodes: false })
    expect(first.get('r')!['remote:go']).toBe(true)
    expect(live(first)!.l).toEqual([1])
    const second = run(content, { auxNodes: false })
    expect(second.get('r')!['remote:go']).toBe(false)
    expect(live(second)!.l).toEqual([0])
  })

  it('shows a control\'s own value back, through a node between', () => {
    const content = designed(
      [widget('Slider', 'level', { min: 0, max: 1, initial: 0.25 }), widget('Numeric Readout', 'double')],
      [node('twice', 'Math', { mathOp: 'multiply', b: 2 })],
      [edge('r', 'remote:level', 'twice', 'a'), edge('twice', 'result', 'r', into('double'))],
    )
    expect(live(run(content))!.l).toEqual([0.5])
  })

  it('evaluates what feeds a live item on every frame', () => {
    const others = [node('sum', 'Math', { mathOp: 'add', a: 2, b: 3 })]
    const reading = widget('Numeric Readout', 'reading')
    const fed = designed([reading], others, [edge('sum', 'result', 'r', into('reading'))])
    const outputs = run(fed, { auxNodes: false })
    expect([...outputs.keys()].sort()).toEqual(['r', 'sum'])
    expect(live(outputs)!.l).toEqual([5])
    // No live wire, nothing more to do on a frame.
    expect([...run(designed([reading], others, []), { auxNodes: false }).keys()]).toEqual([])
    expect(live(run(designed([reading], others, [])))).toEqual({ l: [null], f: null })
  })

  it('leaves a remote without live items as it was', () => {
    const outputs = run(designed([widget('Slider', 'level', { initial: 0.5 })], [], []))
    expect(Object.keys(outputs.get('r')!)).toEqual(['remote:level'])
    const list = node('r', 'WebRemoteInput', { controls: [{ id: 'level', type: 'Slider', label: 'Level' }] })
    expect(Object.keys(run({ nodes: [list], edges: [] }).get('r')!)).toEqual(['remote:level'])
  })

  it('reads a source field as a panel does, and blanks one the source does not have', () => {
    const content = designed(
      [widget('Text', 'time', { source: 'time' }), widget('Text', 'song', { source: 'title' }), widget('Numeric Readout', 'hour', { source: 'hour' })],
      [node('rtc', 'RTCInput', { previewMode: 'Manual' })], [edge('rtc', 'display', 'r', 'display')],
    )
    const outputs = run(content)
    const signal = outputs.get('rtc')!.display as DisplaySignal
    expect(signal.kind).toBe('clock')
    expect(live(outputs)!.l).toEqual([readDisplaySourceField(signal, 'time'), null, readDisplaySourceField(signal, 'hour')])
    expect(live(run({ ...content, edges: [] }))!.l).toEqual([null, null, null])
  })

  it('has no reading for a switch bound to a number', () => {
    const content = designed(
      [widget('Status Indicator', 'st', { source: 'brightness' }), widget('Progress', 'bar', { source: 'lit' })],
      [node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 4, height: 4 })],
      [edge('fill', 'frame', 'out', 'frame'), edge('out', 'display', 'r', 'display')],
    )
    expect(live(run(content))!.l).toEqual([null, 1])
  })

  it('goes by the evaluator\'s trust: an untrusted Expression runs nothing', () => {
    const content = designed([widget('Numeric Readout', 'sum')], [node('own', 'Expression', { formula: '6 * 7' })],
      [edge('own', 'result', 'r', into('sum'))])
    expect(live(run(content))!.l).toEqual([42])
    expect(live(run(content, { trusted: false }))!.l).toEqual([0])
  })

  describe('from a damaged or imported file', () => {
    const remote = (phoneLive: unknown) => node('r', 'WebRemoteInput', { phoneLive })
    const item = (type: DisplayWidgetType, widgetId: string, more: Partial<PhoneLiveItem> = {}) => ({ type, widgetId, field: null, ...more })

    it('reads 16 items and the first Spectrum, each still in its place', () => {
      const asked: string[] = []
      const audio = { detectorSpectrum: Array.from({ length: 32 }, () => 1) }
      const values = evaluatePhoneLive(remote([
        item('Spectrum', 's1', { bars: 1e9 }), item('Spectrum', 's2', { bars: 4 }),
        ...Array.from({ length: 5000 }, (_, index) => item('Chart', `c${index}`)),
      ]), (port) => { asked.push(port); return port.includes(':s') ? audio as never : 2 })
      expect(values.l).toEqual([null, null, ...Array.from({ length: 14 }, () => 2)])
      expect(values.f).toHaveLength(32)
      expect(asked).toHaveLength(15)
    })

    it.each([undefined, null, 'items', 7, {}])('takes %j as no list', (phoneLive) => {
      expect(live(run({ nodes: [remote(phoneLive)], edges: [] }))).toBeUndefined()
      expect(evaluatePhoneLive(remote(phoneLive), () => 1)).toEqual({ l: [], f: null })
    })

    it('blanks an entry it cannot read and keeps the others in place', () => {
      const entries = [null, 3, [], {}, { type: 'toString', widgetId: 'a' }, { type: 'Chart' }, item('Slider', 'b'),
        item('Container', 'c'), item('Chart', 'd', { field: 9 as never })]
      expect(evaluatePhoneLive(remote(entries), () => 1).l).toEqual([null, null, null, null, null, null, null, null, 1])
    })
  })
})

describe('a show or player on the page’s Display input', () => {
  const names = { a: { name: 'Aurora' }, b: { name: 'Ember' } } as unknown as GraphReadState['graphs']
  let previous: () => GraphReadState
  beforeEach(() => { previous = setGraphReader(() => ({ graphs: names, displayDocuments: {} })) })
  afterEach(() => { setGraphReader(previous); usePlayerTransport.setState({ transport: null, localTrack: null, localClock: null, posMs: 0, playing: false, patternIndex: -1 }) })
  const set = (engine: string) => [node('set', 'PatternCollection', { patternIds: ['a', 'b'] }), node('engine', engine)]
  const wires = [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'display', 'r', 'display')]
  /** The pick may be random, so either pattern, each with its own place. */
  const shown = () => expect.toSatisfy((value) => ['Aurora,1,2', 'Ember,2,2'].includes(String(value)))
  const song = [widget('Text', 'title', { source: 'title' }), widget('Timecode', 'at', { source: 'elapsed' }), widget('Progress', 'bar', { source: 'progress' })]

  it('sends a slideshow’s pattern name, place and count', () => {
    const content = designed([widget('Pattern Browser', 'now', { source: 'selection', showOrdinal: true })], set('PatternSlideshow'), wires)
    expect(live(run(content))!.l).toEqual([shown()])
  })

  it('sends a Music Player’s title, elapsed time, progress and pattern', () => {
    const content = designed([...song, widget('Pattern Browser', 'now', { source: 'selection', showOrdinal: true })], set('PatternMaster'), wires)
    usePlayerTransport.setState({ localTrack: { title: 'Midnight Drive', durationMs: 180_000 }, localClock: () => 45_000, playing: true })
    expect(live(run(content))!.l).toEqual(['Midnight Drive', 45, 0.25, shown()])
  })

  it('sends a performance show’s title, elapsed time and progress', () => {
    const content = designed(song, set('PerformanceGenerator'), wires)
    usePlayerTransport.setState({
      transport: { nodeId: 'engine', title: 'Midnight Drive', durationMs: 180_000, hasPrev: false, hasNext: false, toggle: () => {}, seek: () => {}, prev: () => {}, next: () => {} },
      posMs: 45_000, playing: true,
    })
    expect(live(run(content))!.l).toEqual(['Midnight Drive', 45, 0.25])
  })
})

describe('publishing a pass', () => {
  const fed = () => designed([widget('Numeric Readout', 'reading')], [node('sum', 'Math', { mathOp: 'add', a: 2, b: 3 })],
    [edge('sum', 'result', 'r', into('reading'))])

  it('keeps the values for the phone, and blanks them when the last wire goes', () => {
    const content = fed()
    publishPhoneLiveOutputs(content.nodes, content.nodes, run(content, { auxNodes: false }))
    expect(readPhoneLive('r')).toEqual({ l: [5], f: null })
    // Nothing feeds it now, so a partial pass leaves the remote out.
    publishPhoneLiveOutputs(content.nodes, content.nodes, run({ ...content, edges: [] }, { auxNodes: false }))
    expect(readPhoneLive('r')).toEqual({ l: [null], f: null })
  })

  it('drops an answer from before the remote went or its items changed', () => {
    const content = fed()
    const outputs = run(content)
    publishPhoneLiveOutputs(content.nodes.filter(({ id }) => id !== 'r'), content.nodes, outputs)
    publishPhoneLiveOutputs(fed().nodes, content.nodes, outputs)
    publishPhoneLiveOutputs(content.nodes, content.nodes.filter(({ id }) => id !== 'r'), outputs)
    expect(readPhoneLive('r')).toBeNull()
  })
})
