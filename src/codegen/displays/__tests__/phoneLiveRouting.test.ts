import { describe, expect, it } from 'vitest'
import { boardPartition } from '../../../build/boardPartition'
import type { DisplayDocument, DisplayWidget } from '../../../state/displays/displayDocument'
import { normalizeDisplayDocument } from '../../../state/displays/displayDocument'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import { heldPhoneLive } from '../../../state/displays/phoneLive'
import { syncDisplayNodesInContent } from '../../../state/displayNodeSync'
import type { GroupRegistry } from '../../../state/evaluator/types'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { buildBoardDiagnostics, findDeployBlockingErrorsForBoard } from '../../../utils/multiBoardValidation'
import { findOutputRuntimeIssues } from '../../../utils/validateGraph'
import { boundDisplaySourceFields } from '../customDisplayControlGraph'
import { controlGraphCpp, MAX_CONTROL_GRAPH_NODES } from '../../controlGraph'
import { PLAYER_SOURCE_EXPRESSIONS, playerControlGraph } from '../../player/playerControlGraph'
import { SHOW_SOURCE_EXPRESSIONS, showControlRouting } from '../../player/showControlRouting'
import { generateShowSketch } from '../../showGenerator'

/*
 * The live items of a phone page in a show or SD player sketch: which wires
 * and source fields become readings, what is refused and by which name, and
 * that the page's server is in the sketch exactly once.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
  { id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle } as StudioEdge)
/** A wire into an item's own input. */
const show = (source: string, port: string, widgetId: string) => edge(source, port, 'r', `widget:${widgetId}:value`)

type Widget = Pick<DisplayWidget, 'id' | 'type'> & Partial<DisplayWidget>
const design = (...widgets: Widget[]): DisplayDocument => normalizeDisplayDocument({
  ...createPhoneDocument('page', []),
  widgets: widgets.map((widget, index) => ({
    label: widget.id, properties: {}, bounds: { x: 0, y: index * 48, width: 200, height: 48 }, ...widget,
  })),
})!

const groups: GroupRegistry = {
  pattern: { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] },
  double: {
    nodes: [node('in', 'GroupInput', { paramId: 'x' }), node('twice', 'Math', { mathOp: 'multiply', b: 2 }), node('end', 'GroupOutput')],
    edges: [edge('in', 'out', 'twice', 'a'), edge('twice', 'result', 'end', 'y')],
  },
} as unknown as GroupRegistry

const ENGINES = {
  show: [[node('engine', 'PatternSlideshow')], SHOW_SOURCE_EXPRESSIONS],
  player: [[node('engine', 'PatternMaster'), node('sd', 'SDCard'), node('amp', 'Amplifier')], PLAYER_SOURCE_EXPRESSIONS],
} as const
type Engine = keyof typeof ENGINES

/** A graph around one engine and a remote with this page, projected as the store projects it. */
function graph(engine: Engine, document: DisplayDocument, parts: StudioNode[] = [], wires: StudioEdge[] = []) {
  const displayDocuments = { page: document }
  const content = syncDisplayNodesInContent({
    nodes: [
      node('set', 'PatternCollection', { patternIds: ['pattern'] }), ...ENGINES[engine][0], node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }),
      node('r', 'WebRemoteInput', { displayId: 'page' }), ...parts,
    ],
    edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), ...wires],
  }, displayDocuments)
  return { ...content, displayDocuments }
}
function route(engine: Engine, ...args: [document: DisplayDocument, parts?: StudioNode[], wires?: StudioEdge[]]) {
  const { nodes, edges, displayDocuments } = graph(engine, ...args)
  return (engine === 'show' ? showControlRouting : playerControlGraph)(nodes, edges, displayDocuments, 'engine', groups)
}
/** Sketch lines that start the page's server, over the whole control graph. */
const servers = (routing: ReturnType<typeof route>) => (
  controlGraphCpp(routing.graph).loop.join('\n').split('_wrServer_r.handleClient();').length - 1)

const READOUT: Widget = { id: 'temp', type: 'Numeric Readout', label: 'Heat' }
const LAMP: Widget = { id: 'lamp', type: 'Status Indicator' }
const SWATCH: Widget = { id: 'tint', type: 'Colour Swatch' }
const WORDS: Widget = { id: 'words', type: 'Text' }
const SLIDER: Widget = { id: 'level', type: 'Slider' }
const BROWSER: Widget = { id: 'now', type: 'Pattern Browser' }
const BARS: Widget = { id: 'bars', type: 'Spectrum', label: 'Sound' }
const pot = () => node('pot', 'PotInput')
const math = (id = 'math') => node(id, 'Math', { mathOp: 'multiply', b: 2 })

describe.each(['show', 'player'] as const)('live items in a %s', (engine) => {
  it('resolves numbers, switches, colours and text', () => {
    const routing = route(engine, design(READOUT, LAMP, SWATCH, WORDS),
      [pot(), node('cmp', 'Compare'), node('hsv', 'HSVToRGB'), node('fmt', 'FormatNumber')], [
        show('pot', 'value', 'temp'), edge('pot', 'value', 'cmp', 'a'), show('cmp', 'result', 'lamp'),
        show('hsv', 'color', 'tint'), edge('pot', 'value', 'fmt', 'value'), show('fmt', 'text', 'words')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.nodeId).toBe('r')
    expect(routing.phoneLive!.readings).toEqual([
      { widgetId: 'temp', role: 'value', expression: 'n_pot_value' },
      { widgetId: 'lamp', role: 'value', expression: 'n_cmp_result' },
      { widgetId: 'tint', role: 'value', expression: '(((uint32_t)(n_hsv_color).r << 16) | ((uint32_t)(n_hsv_color).g << 8) | (uint32_t)(n_hsv_color).b)' },
      { widgetId: 'words', role: 'value', expression: 'n_fmt_text' },
    ])
  })

  it('reads a number on a switch and a switch on a number as a normal sketch does', () => {
    const routing = route(engine, design(READOUT, LAMP), [pot(), node('cmp', 'Compare')],
      [show('pot', 'value', 'lamp'), show('cmp', 'result', 'temp')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.readings.map(({ expression }) => expression)).toEqual(['(n_cmp_result ? 1.0f : 0.0f)', '(n_pot_value >= 0.5f)'])
  })

  it('answers a Pattern Browser with the name, place and count a panel shows', () => {
    const fields: Widget[] = [BROWSER, { id: 'name', type: 'Text', properties: { source: 'patternName' } }]
    const wire = [edge('engine', 'display', 'r', 'display')]
    const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
    const { nodes, edges, displayDocuments } = graph(engine, design(...fields), [panel], [...wire, edge('engine', 'display', 'tft', 'display')])
    const glass = { ...design(...fields), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
    const documents = { ...displayDocuments, glass }
    const synced = syncDisplayNodesInContent({ nodes, edges }, documents)
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(synced.nodes, synced.edges, documents, 'engine', groups)
    const { readings } = routing.phoneLive!
    const source = ENGINES[engine][1]
    expect(readings).toEqual([
      { widgetId: 'now', role: 'value', expression: source.patternName },
      { widgetId: 'now', role: 'patternIndex', expression: source.patternIndex },
      { widgetId: 'now', role: 'patternCount', expression: source.patternCount },
      { widgetId: 'name', role: 'value', expression: source.patternName },
    ])
    const { bindings } = routing.custom.displays[0]
    for (const id of ['now', 'name']) {
      expect(readings.filter(({ widgetId }) => widgetId === id).map(({ role, expression }) => ({ role, expression }))).toEqual(bindings[id])
    }
  })

  it('has no reading for a bound item without a Display wire, or a field nothing here answers', () => {
    const unwired = route(engine, design(BROWSER, READOUT), [pot()], [show('pot', 'value', 'temp')])
    expect(unwired.errors).toEqual([])
    expect(unwired.phoneLive!.readings.map(({ widgetId }) => widgetId)).toEqual(['temp'])
    const unanswered = route(engine, design({ id: 'volts', type: 'Numeric Readout', properties: { source: 'volts' } }), [],
      [edge('engine', 'display', 'r', 'display')])
    expect(unanswered.errors).toEqual([])
    expect(unanswered.phoneLive!.readings).toEqual([])
    expect(servers(unanswered)).toBe(1)
  })

  it('reads a clock, a power monitor and the LED output from the remote’s own Display wire', () => {
    const bound = (field: string, type: DisplayWidget['type'] = 'Numeric Readout') => design({ id: 'x', type, properties: { source: field } })
    const first = (document: DisplayDocument, part: StudioNode[], source: string) => {
      const routing = route(engine, document, part, [edge(source, 'display', 'r', 'display')])
      expect(routing.errors).toEqual([])
      return { expression: routing.phoneLive!.readings[0]?.expression, loop: controlGraphCpp(routing.graph).loop.join('\n') }
    }
    const clock = first(bound('time', 'Text'), [node('rtc', 'RTCInput')], 'rtc')
    expect(clock.expression).toBe('_rtcClockText(n_rtc_dateTime)')
    expect(clock.loop).toContain('n_rtc_dateTime')
    const power = first(bound('volts'), [node('ina', 'PowerMonitorInput')], 'ina')
    expect(power.expression).toBe('n_ina_volts')
    expect(power.loop).toContain('float n_ina_volts')
    expect(first(bound('ledCount'), [], 'out').expression).toBe('64.0f')
  })

  it('refuses a Spectrum and an unsupported wire by name, once each', () => {
    const { nodes, edges, displayDocuments } = graph(engine, design(READOUT, BARS, { ...WORDS, label: '' }, LAMP),
      [node('mic', 'Audio'), node('wave', 'SolidColor'), pot()], [
        show('mic', 'audio', 'bars'), show('wave', 'frame', 'temp'), show('wave', 'frame', 'words'), show('pot', 'value', 'lamp')])
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(nodes, edges, displayDocuments, 'engine', groups)
    expect(routing.phoneLive!.readings.map(({ widgetId }) => widgetId)).toEqual(['lamp'])
    for (const name of ['“Heat”', '“Sound”', '“Text”']) {
      expect(routing.errors.filter((error) => error.includes(name)), name).toHaveLength(1)
    }
    // The same errors stop the build: in validation, and in the sketch itself.
    expect(findOutputRuntimeIssues(nodes, edges, displayDocuments, groups).errors).toEqual(expect.arrayContaining(routing.errors))
    if (engine === 'show') expect(() => generateShowSketch(nodes, edges, groups, { displayDocuments })).toThrow('“Sound”')
  })

  it('gives each refused item its own cause, once', () => {
    // Heat's wire is a picture, Words' is a loop; Sound is refused first, and has no cause of its own.
    const routing = route(engine, design(BARS, READOUT, { ...WORDS, label: 'Words' }),
      [node('mic', 'Audio'), node('wave', 'SolidColor'), math(), math('again'), node('fmt', 'FormatNumber')], [
        show('mic', 'audio', 'bars'), show('wave', 'frame', 'temp'), show('fmt', 'text', 'words'),
        edge('again', 'result', 'fmt', 'value'), edge('math', 'result', 'again', 'a'), edge('again', 'result', 'math', 'a')])
    const about = (name: string) => routing.errors.filter((error) => error.includes(name))
    const causes = [...routing.graph.errors]
    expect(causes).toHaveLength(2)
    expect(routing.errors).toHaveLength(3)
    expect(about('“Sound”')[0]).toMatch(/build a normal sketch\.$/)
    expect(about('“Heat”')[0].endsWith(`build a normal sketch. ${causes[0]}`)).toBe(true)
    expect(about('“Words”')[0].endsWith(`build a normal sketch. ${causes[1]}`)).toBe(true)
  })

  it('leaves a cause from elsewhere in the graph on what it belongs to', () => {
    const routing = route(engine, design(READOUT), [node('wave', 'SolidColor'), math(), math('again')], [
      show('wave', 'frame', 'temp'), edge('math', 'result', 'again', 'a'), edge('again', 'result', 'math', 'a'),
      edge('math', 'result', 'out', 'brightness')])
    const [loop, picture] = routing.graph.errors
    expect(routing.errors).toHaveLength(2)
    expect(routing.errors[0]).not.toContain('“Heat”')
    expect(routing.errors[0]).toContain(loop)
    expect(routing.errors[1]).toContain('“Heat”')
    expect(routing.errors[1].endsWith(picture)).toBe(true)
  })

  it('emits no source that only an item off the page is bound to', () => {
    const off = design({ id: 'x', type: 'Numeric Readout', properties: { source: 'volts' }, bounds: undefined }, READOUT)
    const power = route(engine, off, [node('ina', 'PowerMonitorInput'), pot()], [edge('ina', 'display', 'r', 'display'), show('pot', 'value', 'temp')])
    const clock = route(engine, design({ id: 'x', type: 'Text', properties: { source: 'time' }, bounds: undefined }, READOUT),
      [node('rtc', 'RTCInput'), pot()], [edge('rtc', 'display', 'r', 'display'), show('pot', 'value', 'temp')])
    for (const routing of [power, clock]) {
      expect(routing.errors).toEqual([])
      expect(routing.graph.instructions.map(({ nodeId }) => nodeId)).toEqual(['pot', 'r'])
    }
  })

  it('leaves out an item that is not on the page or not in the list', () => {
    const wires = [show('wave', 'frame', 'temp'), show('mic', 'audio', 'bars')]
    const parts = [node('wave', 'SolidColor'), node('mic', 'Audio')]
    const away = route(engine, design({ ...READOUT, bounds: undefined }, { ...BARS, bounds: undefined }), parts, wires)
    expect(away.errors).toEqual([])
    expect(away.phoneLive!.readings).toEqual([])
    expect(servers(away)).toBe(1)

    const { nodes, edges, displayDocuments } = graph(engine, design(READOUT, LAMP), [...parts, pot()], [wires[0], show('pot', 'value', 'lamp')])
    const damaged = nodes.map((entry) => (entry.id !== 'r' ? entry : { ...entry, data: { ...entry.data, properties: {
      ...entry.data.properties, phoneLive: [{ widgetId: 'temp', type: 'Nonsense' }, (entry.data.properties.phoneLive as unknown[])[1]] } } }))
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(damaged, edges, displayDocuments, 'engine', groups)
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.items.map((item) => item?.widgetId ?? null)).toEqual([null, 'lamp'])
    expect(routing.phoneLive!.readings.map(({ widgetId }) => widgetId)).toEqual(['lamp'])
  })

  it('keeps the list and order the page and the reply index by', () => {
    const { nodes, edges, displayDocuments } = graph(engine, design(LAMP, { id: 'free', type: 'Progress' }, READOUT), [pot()], [show('pot', 'value', 'temp')])
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(nodes, edges, displayDocuments, 'engine', groups)
    expect(routing.phoneLive!.items).toEqual(heldPhoneLive(nodes.find(({ id }) => id === 'r')!.data.properties.phoneLive))
    expect(routing.phoneLive!.items.map((item) => item!.widgetId)).toEqual(['lamp', 'free', 'temp'])
    // Only the one that is fed is stored; the others go out as null.
    expect(controlGraphCpp(routing.graph).helpers.join('\n')).toContain('static float _wrLive_r[1] = { NAN };')
  })

  it('emits a remote that only shows values', () => {
    const routing = route(engine, design(READOUT), [pot()], [show('pot', 'value', 'temp')])
    expect(servers(routing)).toBe(1)
    expect(controlGraphCpp(routing.graph).helpers.join('\n').split('_wrPage_r[] PROGMEM')).toHaveLength(2)
  })

  it('keeps a control’s own value readable by a live item on the same page, with nodes between', () => {
    const routing = route(engine, design(SLIDER, READOUT, { id: 'raw', type: 'Value Meter' }), [math(), math('again')], [
      edge('r', 'remote:level', 'engine', 'minTime'), show('r', 'remote:level', 'raw'),
      edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'again', 'a'), show('again', 'result', 'temp')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.readings.map(({ expression }) => expression)).toEqual(['n_again_result', 'n_r_remote_level'])
    // Once, ahead of everything that reads its controls.
    expect(routing.graph.instructions.map(({ nodeId }) => nodeId)).toEqual(['r', 'math', 'again'])
    expect(servers(routing)).toBe(1)
    expect(controlGraphCpp(routing.graph).helpers.join('\n')).toContain('_wrLive_r[2]')
  })

  it('serves a page with controls and nothing fed, without readings', () => {
    const routing = route(engine, design(SLIDER, READOUT), [], [edge('r', 'remote:level', 'engine', 'minTime')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive).toBeNull()
    expect(servers(routing)).toBe(1)
    const helpers = controlGraphCpp(routing.graph).helpers.join('\n')
    expect(helpers).toContain('\\"l\\":[null]')
    expect(helpers).not.toContain('_wrLive_r')
  })

  it('reads through a group', () => {
    const routing = route(engine, design(SLIDER, READOUT), [node('box', 'Group', { groupId: 'double' })],
      [edge('r', 'remote:level', 'box', 'x'), show('box', 'y', 'temp')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.readings[0].expression).toBe('n_box__twice_result')
    expect(servers(routing)).toBe(1)
  })

  it('samples a Beat Detect an item reads', () => {
    const routing = route(engine, design(LAMP), [node('audio', 'Audio', engine === 'player' ? { sourceId: 'decoder:sd' } : {}), node('beat', 'BeatDetect')],
      [edge('audio', 'audio', 'beat', 'audio'), show('beat', 'beat', 'lamp')])
    expect(routing.errors).toEqual([])
    expect(routing.phoneLive!.readings[0].expression).toBe('n_beat_beat')
    expect(routing.sample.join('\n')).toContain('bool n_beat_beat')
  })

  it('marks a wire from another board with that board’s link', () => {
    const { nodes, edges, displayDocuments } = graph(engine, design(READOUT, LAMP),
      [node('board-root', 'Board'), node('board-2', 'Board'), node('enc', 'EncoderInput', { boardId: 'board-2' }), math()],
      [show('enc', 'position', 'temp'), edge('enc', 'position', 'math', 'a'), show('math', 'result', 'lamp')])
    const part = boardPartition(nodes, edges, 'board-root')
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(part.nodes, part.edges, displayDocuments, 'engine', groups)
    expect(routing.errors).toEqual([])
    // As in a normal sketch: only the wire itself, not what a node here makes of it.
    expect(routing.phoneLive!.readings).toEqual([
      { widgetId: 'temp', role: 'value', expression: expect.stringMatching(/^n_/), live: expect.stringMatching(/^_lnkUp\d$/) },
      { widgetId: 'lamp', role: 'value', expression: '(n_math_result >= 0.5f)' },
    ])
  })

  /** This board's half of a graph whose page and panel both read `source`, which is on board 2. */
  function linkedDisplay(widgets: Widget[], parts: StudioNode[], wires: StudioEdge[], source: string) {
    const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
    const { nodes, edges, displayDocuments } = graph(engine, design(...widgets), [node('board-root', 'Board'), node('board-2', 'Board'), panel, ...parts],
      [...wires, edge(source, 'display', 'r', 'display'), edge(source, 'display', 'tft', 'display')])
    const glass = { ...design(...widgets), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
    const documents = { ...displayDocuments, glass }
    const synced = syncDisplayNodesInContent({ nodes, edges }, documents)
    const part = boardPartition(synced.nodes, synced.edges, 'board-root')
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(part.nodes, part.edges, documents, 'engine', groups)
    expect(routing.errors).toEqual([])
    return { routing, part, documents, bindings: routing.custom.displays[0].bindings }
  }
  const away = { boardId: 'board-2' }
  const up = expect.stringMatching(/^_lnkUp\d$/)

  it('reads another board’s slideshow over the link, not its own', () => {
    const { routing, bindings, part, documents } = linkedDisplay(
      [BROWSER, { id: 'title', type: 'Text', properties: { source: 'title' } }],
      [node('set2', 'PatternCollection', { patternIds: ['pattern'], ...away }), node('far', 'PatternSlideshow', away), node('out2', 'MatrixOutput', { width: 8, height: 8, ...away })],
      [edge('set2', 'patternset', 'far', 'patternset'), edge('far', 'frame', 'out2', 'frame')], 'far')
    const readings = routing.phoneLive!.readings
    expect(readings.map(({ role }) => role)).toEqual(['value', 'patternIndex', 'patternCount'])
    for (const { expression, live } of readings) {
      expect(expression).toContain('_lnk')
      expect(live).toEqual(up)
    }
    expect(bindings.now).toEqual(readings.map(({ role, expression, live }) => ({ role, expression, live })))
    // What the link does not carry is no reading, on either.
    expect(bindings.title).toBeUndefined()
    expect(routing.custom.unresolvedSources.map(({ field }) => field)).toEqual(['title'])
    // Nothing here names this board's own patterns, so its name table is not emitted.
    expect([...boundDisplaySourceFields(routing.custom)]).toEqual([])
    if (engine === 'show') {
      const cpp = generateShowSketch(part.nodes, part.edges, groups, { displayDocuments: documents })
      expect(cpp).not.toContain('_patNameStr_show')
    }
  })

  it('does not send the readings of a show this sketch does not run', () => {
    const send = (source: string) => {
      const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass', ...away })
      const { nodes, edges } = graph(engine, design(), [node('board-root', 'Board'), node('board-2', 'Board'), panel, node('other', 'PatternSlideshow'), node('out2', 'MatrixOutput', { width: 8, height: 8, dataPin: 26 })],
        [edge('set', 'patternset', 'other', 'patternset'), edge('other', 'frame', 'out2', 'frame'), edge(source, 'display', 'tft', 'display')])
      const glass = { ...design(BROWSER), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
      const named = nodes.map((entry) => (entry.id === 'other' ? { ...entry, data: { ...entry.data, label: 'Porch show' } } : entry))
      const synced = syncDisplayNodesInContent({ nodes: named, edges }, { glass })
      const part = boardPartition(synced.nodes, synced.edges, 'board-root')
      const esp32 = 'esp32:esp32:esp32'
      const before = [
        ...findDeployBlockingErrorsForBoard(synced.nodes, synced.edges, 'board-root', esp32, { glass }, groups).map((error) => `deploy ${error}`),
        ...buildBoardDiagnostics(synced.nodes, synced.edges, { targets: { 'board-root': esp32, 'board-2': esp32 }, displayDocuments: { glass }, groups })
          .filter(({ severity }) => severity === 'error').map(({ message }) => `health ${message}`),
      ].filter((message) => message.includes('another board cannot show its readings'))
      return { ...(engine === 'show' ? showControlRouting : playerControlGraph)(part.nodes, part.edges, { glass }, 'engine', groups), before }
    }
    const own = send('engine')
    expect(own.before).toEqual([])
    expect(own.errors).toEqual([])
    expect([...own.link!.fields]).toContain('selection')
    const other = send('other')
    // Once, however many of its fields the panel reads.
    expect(other.errors).toEqual([expect.stringMatching(/^Porch show: .* does not run this one, .*Wire .* there instead, or give Porch show its own Board\.$/)])
    expect([...other.link!.fields]).toEqual([])
    expect(other.link!.sends.every(({ expr }) => expr === null)).toBe(true)
    // Said before an upload, once at the gate and once in Graph Health.
    expect(other.before.map((message) => message.split(' ')[0])).toEqual(['deploy', 'health'])
  })

  it('reads another board’s power monitor and clock over the link', () => {
    const power = linkedDisplay([{ id: 'x', type: 'Numeric Readout', properties: { source: 'volts' } }], [node('ina', 'PowerMonitorInput', away)], [], 'ina')
    expect(power.routing.phoneLive!.readings).toEqual([{ widgetId: 'x', role: 'value', expression: expect.stringContaining('_lnkFloat('), live: up }])
    expect(power.bindings.x).toEqual([{ role: 'value', expression: power.routing.phoneLive!.readings[0].expression, live: up }])

    const clock = linkedDisplay([{ id: 'x', type: 'Text', properties: { source: 'time' } }], [node('module', 'RtcModule', away), node('rtc', 'RTCInput', { timeSource: 'DS3231' })], [], 'rtc')
    const { expression } = clock.routing.phoneLive!.readings[0]
    const symbol = expression.match(/^_rtcClockText\((n_\w+_dateTime)\)$/)![1]
    expect(clock.routing.phoneLive!.readings[0].live).toEqual(up)
    expect(clock.bindings.x).toEqual([{ role: 'value', expression, live: up }])
    // Declared once, with the calendar helpers it is built by.
    const emitted = controlGraphCpp(clock.routing.graph)
    expect(emitted.loop.join('\n').split(`_RtcDateTimeValue ${symbol} =`)).toHaveLength(2)
    expect(emitted.helpers.join('\n')).toContain('void _rtcCivilFromDays(')
    if (engine === 'show') {
      const cpp = generateShowSketch(clock.part.nodes, clock.part.edges, groups, { displayDocuments: clock.documents })
      expect(cpp.indexOf(`_RtcDateTimeValue ${symbol} =`)).toBeGreaterThan(cpp.indexOf('void _rtcCivilFromDays('))
      expect(cpp.lastIndexOf(expression)).toBeGreaterThan(cpp.indexOf(`_RtcDateTimeValue ${symbol} =`))
    }
  })

  /** A page and a panel that both read one source, on one board. */
  function reading(source: string, widgets: Widget[], parts: StudioNode[], wires: StudioEdge[]) {
    const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
    const { nodes, edges, displayDocuments } = graph(engine, design(...widgets), [panel, ...parts],
      [...wires, edge(source, 'display', 'r', 'display'), edge(source, 'display', 'tft', 'display')])
    const glass = { ...design(...widgets), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
    const documents = { ...displayDocuments, glass }
    const synced = syncDisplayNodesInContent({ nodes, edges }, documents)
    return (engine === 'show' ? showControlRouting : playerControlGraph)(synced.nodes, synced.edges, documents, 'engine', groups)
  }

  it.each(['PatternSlideshow', 'PatternMaster', 'PerformanceGenerator'])('reads nothing from a %s this sketch does not run, on a page or a panel', (type) => {
    const routing = reading('other', [BROWSER, { id: 'of', type: 'Numeric Readout', properties: { source: 'patternCount' } }],
      [node('other', type), node('out2', 'MatrixOutput', { width: 8, height: 8, dataPin: 26 })],
      [edge('set', 'patternset', 'other', 'patternset'), edge('other', 'frame', 'out2', 'frame')])
    expect(routing.phoneLive!.readings).toEqual([])
    expect([...routing.phoneLive!.ownFields]).toEqual([])
    expect(routing.custom.displays[0].bindings).toEqual({})
    expect(routing.custom.unresolvedSources.map(({ field }) => field)).toEqual(['selection', 'patternCount'])
    // Nor are this sketch's own pattern names emitted for it.
    expect([...boundDisplaySourceFields(routing.custom)]).toEqual([])
  })

  it('reads the status of an output it drives, and nothing from one it does not', () => {
    const widgets: Widget[] = [BROWSER, { id: 'lit', type: 'Status Indicator', properties: { source: 'lit' } }]
    const parts = [node('out2', 'MatrixOutput', { width: 8, height: 8, dataPin: 26 })]
    const driven = reading('out', widgets, parts, [])
    expect(driven.phoneLive!.readings.map(({ widgetId }) => widgetId)).toEqual(['lit'])
    const idle = reading('out2', widgets, parts, [])
    expect(idle.phoneLive!.readings).toEqual([])
    expect(idle.custom.displays[0].bindings).toEqual({})
    expect(idle.custom.unresolvedSources.map(({ field }) => field)).toEqual(['selection', 'lit'])
  })

  it('keeps a panel with no Display wire on the sketch’s own source', () => {
    const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
    const { nodes, edges } = graph(engine, design(BROWSER), [panel])
    const glass = { ...design(BROWSER), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
    const synced = syncDisplayNodesInContent({ nodes, edges }, { glass })
    const routing = (engine === 'show' ? showControlRouting : playerControlGraph)(synced.nodes, synced.edges, { glass }, 'engine', groups)
    expect(routing.custom.displays[0].bindings.now[0].expression).toBe(ENGINES[engine][1].selection)
    expect([...boundDisplaySourceFields(routing.custom)]).toEqual(['selection'])
  })

  it('holds the page to the control graph’s limits', () => {
    const chain = Array.from({ length: MAX_CONTROL_GRAPH_NODES + 1 }, (_, index) => math(`m${index}`))
    const long = route(engine, design(READOUT), chain,
      [...chain.slice(1).map((_, index) => edge(`m${index}`, 'result', `m${index + 1}`, 'a')), show(chain.at(-1)!.id, 'result', 'temp')])
    expect(long.errors.join(' ')).toContain('exceeds')
    const loop = route(engine, design(READOUT), [math(), math('back')],
      [edge('math', 'result', 'back', 'a'), edge('back', 'result', 'math', 'a'), show('math', 'result', 'temp')])
    expect(loop.errors).toHaveLength(1)
    expect(loop.errors[0]).toContain('“Heat”')
    expect(loop.errors[0]).toContain('cycle')
  })
})

it('answers a player’s song, and a Song Info text it has to sample', () => {
  const routing = route('player', design({ id: 'title', type: 'Text', properties: { source: 'title' } }, WORDS),
    [node('song', 'SongInfo')], [
      edge('engine', 'display', 'r', 'display'), edge('engine', 'display', 'song', 'display'), show('song', 'artist', 'words')])
  expect(routing.errors).toEqual([])
  expect(routing.phoneLive!.readings).toEqual([
    { widgetId: 'words', role: 'value', expression: 'n_song_artist' },
    { widgetId: 'title', role: 'value', expression: PLAYER_SOURCE_EXPRESSIONS.title },
  ])
  expect(routing.sample.join('\n')).toContain('char n_song_artist[')
})

it('answers from a Performance Generator, and from a slideshow behind a Pattern Set Switch', () => {
  const document = design(BROWSER)
  const wire = edge('engine', 'display', 'r', 'display')
  const player = graph('player', document, [], [wire])
  const nodes = player.nodes.map((entry) => (entry.id === 'engine' ? node('engine', 'PerformanceGenerator') : entry))
  expect(playerControlGraph(nodes, player.edges, player.displayDocuments, 'engine', groups).phoneLive!.readings).toHaveLength(3)

  const show = graph('show', document, [node('set2', 'PatternCollection', { patternIds: ['pattern'] }), node('pick', 'PatternSetSwitch')],
    [wire, edge('set', 'patternset', 'pick', 'a'), edge('set2', 'patternset', 'pick', 'b'), edge('pick', 'patternset', 'engine', 'patternset')])
  const edges = show.edges.filter(({ id }) => id !== 'set-patternset-engine-patternset')
  expect(showControlRouting(show.nodes, edges, show.displayDocuments, 'engine', groups).phoneLive!.readings).toHaveLength(3)
})

it('leaves a remote without a page design to its list page', () => {
  const nodes = [...graph('show', design(READOUT)).nodes.filter(({ id }) => id !== 'r'), node('r', 'WebRemoteInput'), pot()]
  const routing = showControlRouting(nodes, [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), show('pot', 'value', 'temp')], {}, 'engine', groups)
  expect(routing.phoneLive).toBeNull()
  expect(routing.graph.instructions).toEqual([])
})
