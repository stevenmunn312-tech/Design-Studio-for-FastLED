import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget } from '../../state/displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../state/displays/phoneDocument'
import type { GroupRegistry } from '../../state/evaluator/types'
import { webRemotePageLimit } from '../../state/peripherals/networkCapability'
import type { PhonePageArt } from '../../state/peripherals/phonePage/phonePageHtml'
import { webRemoteOutputs, type WebRemoteControl } from '../../state/peripherals/webRemote'
import { webRemotePageHtml } from '../../state/peripherals/webRemotePage'
import { webRemoteRamBytes } from '../../state/peripherals/webRemoteRam'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { syncDisplayNodesInContent } from '../../state/displayNodeSync'
import { generateCpp } from '../../codegen/cppGenerator'
import { generateShowSketch } from '../../codegen/showGenerator'
import { estimateFirmwareRam, firmwareRamContributors } from '../firmwareRamEstimate'
import { buildBoardDiagnostics, buildDiagnosticsForBoard, findDeployBlockingErrorsForBoard, validateBoards } from '../multiBoardValidation'
import { findDisplayGeneratorIssues } from '../displayGeneratorValidation'
import { webRemoteValidationIssues } from '../partValidation'
import { buildShowPlayerForMeasurement } from '../showUpload'
import { buildGraphDiagnostics, findDeployBlockingErrors, validateGraph } from '../validateGraph'

/*
 * What Checks and the deploy gate say of a Web Remote with a page design: its
 * size on each board, and controls that are wired or placed without the other.
 */

const ESP32 = 'esp32:esp32:esp32s3'
const ESP8266 = 'esp8266:esp8266:nodemcuv2'
const ICON = 'icon:power'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'output', properties: merged, inputs: definition?.inputs ?? [],
    outputs: nodeType === 'WebRemoteInput' ? webRemoteOutputs(merged.controls) : definition?.outputs ?? [],
  } } as StudioNode
}
const wire = (controlId: string, target = 'dim', targetHandle = 'brightness'): StudioEdge =>
  ({ id: `e-${controlId}`, source: 'r', sourceHandle: `remote:${controlId}`, target, targetHandle }) as StudioEdge

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>
const bounds = { x: 0, y: 0, width: 96, height: 48 }

function design(widgets: Placed[]): DisplayDocument {
  return normalizeDisplayDocument({
    ...createPhoneDocument('page', []),
    screens: [{ id: 'main', name: 'Main' }, { id: 'two', name: 'Two' }],
    widgets: widgets.map((widget) => ({ label: widget.id, properties: {}, ...widget })),
  })!
}

const remoteFor = (document: DisplayDocument, properties: Record<string, unknown> = {}) =>
  node('r', 'WebRemoteInput', { title: 'Shelf', controls: phoneDocumentControls(document), displayId: 'page', ...properties })

const issuesOf = (document: DisplayDocument, edges: StudioEdge[] = [], properties: Record<string, unknown> = {}) =>
  webRemoteValidationIssues([remoteFor(document, properties)], ESP32, { edges, displayDocuments: { page: document } })
    .map(({ id, severity, message }) => ({ id, severity, message }))

describe('the page a board can serve', () => {
  it('is 64 KB on ESP32, 32 KB on ESP8266 and unlimited where none is served', () => {
    expect(webRemotePageLimit('esp32:esp32:esp32')).toBe(65536)
    expect(webRemotePageLimit('esp8266:esp8266:d1_mini')).toBe(32768)
    expect([webRemotePageLimit('arduino:avr:uno'), webRemotePageLimit('')]).toEqual([Infinity, Infinity])
  })
})

describe('the page size', () => {
  const document = design([
    { id: 'art', type: 'Image/Icon', bounds, properties: { assetId: ICON } },
    { id: 'go', type: 'Button', bounds: { ...bounds, y: 56 } },
  ])
  const remote = remoteFor(document)
  const nodes = [remote, node('board', 'Board')]
  const edges = [wire('go')]
  const bytes = (art: PhonePageArt) => new TextEncoder()
    .encode(webRemotePageHtml('Shelf', phoneDocumentControls(document), { document, art, live: [] })).length
  /** Art that makes the page exactly this many bytes. */
  const artFor = (size: number): Record<string, PhonePageArt> => {
    const page = { [ICON]: '<svg/>' }
    return { page: { [ICON]: `<svg/>${'a'.repeat(size - bytes(page))}` } }
  }
  const sizeErrors = (fqbn: string, phonePageArt?: Record<string, PhonePageArt>, own = nodes) =>
    findDeployBlockingErrors(own, edges, fqbn, { page: document }, {}, phonePageArt).filter((error) => error.includes('KB'))

  it('refuses a page over 32 KB on ESP8266 and allows it on ESP32', () => {
    const over = artFor(32769)
    expect(bytes(over.page)).toBe(32769)
    expect(sizeErrors(ESP8266, over)).toEqual([expect.stringMatching(/33 KB.*32 KB/)])
    expect(sizeErrors(ESP8266, artFor(32768))).toEqual([])
    expect(sizeErrors(ESP32, over)).toEqual([])
    expect(sizeErrors(ESP32, artFor(65536))).toEqual([])
    expect(sizeErrors(ESP32, artFor(65537))).toEqual([expect.stringMatching(/65 KB.*64 KB/)])
  })

  it('counts bytes, not characters', () => {
    // Over the limit in UTF-8, under it in characters.
    const words = design([
      { id: 'art', type: 'Image/Icon', bounds, properties: { assetId: ICON } },
      { id: 'go', type: 'Button', label: 'é'.repeat(40), bounds: { ...bounds, y: 56 } },
    ])
    const page = (svg: string) => webRemotePageHtml('Shelf', phoneDocumentControls(words), { document: words, art: { [ICON]: svg }, live: [] })
    const svg = `<svg/>${'a'.repeat(32769 - new TextEncoder().encode(page('<svg/>')).length)}`
    expect(page(svg).length).toBeLessThanOrEqual(32768)
    expect(findDeployBlockingErrors([remoteFor(words), nodes[1]], edges, ESP8266, { page: words }, {}, { page: { [ICON]: svg } })
      .filter((error) => error.includes('KB'))).toEqual([expect.stringMatching(/33 KB.*32 KB/)])
  })

  it('is the same answer in Checks, the Upload tab and the gate', () => {
    const phonePageArt = artFor(40000)
    const options = { displayDocuments: { page: document }, phonePageArt }
    const targets = { board: ESP8266 }
    const ids = [
      buildGraphDiagnostics(nodes, edges, { ...options, selectedFqbn: ESP8266 }),
      buildBoardDiagnostics(nodes, edges, { ...options, targets, defaultFqbn: ESP8266 }),
      buildDiagnosticsForBoard(nodes, edges, 'board', { ...options, targets, defaultFqbn: ESP8266 }),
    ].map((issues) => issues.filter((issue) => issue.id === 'r-web-remote-page-size').map((issue) => issue.severity))
    expect(ids).toEqual([['error'], ['error'], ['error']])
    expect(findDeployBlockingErrorsForBoard(nodes, edges, 'board', ESP8266, { page: document }, {}, phonePageArt)
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
    expect(validateGraph(nodes, edges, ESP8266, { page: document }, {}, phonePageArt).errors
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
    expect(validateBoards(nodes, edges, targets, { page: document }, {}, ESP8266, phonePageArt).errors
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
  })

  it('waits until the page has all its art', () => {
    expect(sizeErrors(ESP8266)).toEqual([])
    expect(sizeErrors(ESP8266, {})).toEqual([])
    expect(sizeErrors(ESP8266, { page: {} })).toEqual([])
  })

  it('needs no art for a page that draws none', () => {
    const wordy = design(Array.from({ length: 60 }, (_, index) => (
      { id: `t${index}`, type: 'Text' as const, bounds, properties: { text: '"'.repeat(120) } })))
    expect(findDeployBlockingErrors([remoteFor(wordy)], [], ESP8266, { page: wordy }).filter((error) => error.includes('KB')))
      .toHaveLength(1)
  })

  it('is asked of a page that is only a background', () => {
    const backdrop = design([])
    const page = { ...backdrop, theme: { ...backdrop.theme, background: { kind: 'image' as const, assetId: 'background:02-cyber-cyan:240x320' } } }
    const art = { page: { 'background:02-cyber-cyan:240x320': 'a'.repeat(40000) } }
    expect(webRemoteValidationIssues([remoteFor(page)], ESP8266, { displayDocuments: { page }, phonePageArt: art }).map((issue) => issue.id))
      .toEqual(['r-web-remote-page-size', 'r-web-remote-nothing-placed'])
  })

  it('is not asked of a list page', () => {
    expect(sizeErrors(ESP8266, artFor(40000), [remoteFor(document, { displayId: undefined })])).toEqual([])
  })
})

describe('controls and their places', () => {
  it('warns about wired but unplaced, placed but unused, and nothing placed', () => {
    const document = design([
      { id: 'level', type: 'Slider', label: 'Level' },
      { id: 'speed', type: 'Dial', label: 'Speed', bounds },
      { id: 'hue', type: 'Colour Picker', label: 'Hue', bounds: { ...bounds, y: 56 } },
      { id: 'spare', type: 'Toggle', label: 'Spare' },
    ])
    expect(issuesOf(document, [wire('level'), wire('hue')])).toEqual([
      { id: 'r-web-remote-unplaced', severity: 'warning', message: expect.stringContaining('Level') },
      { id: 'r-web-remote-unused', severity: 'warning', message: expect.stringContaining('Speed') },
    ])
    const messages = issuesOf(document, [wire('level'), wire('hue')]).map((issue) => issue.message).join()
    expect(messages).not.toMatch(/Spare|Hue/)
    const empty = design([{ id: 'level', type: 'Slider', label: 'Level' }])
    expect(issuesOf(empty, [wire('level')]).map((issue) => issue.id)).toEqual(['r-web-remote-nothing-placed'])
    expect(issuesOf(design([])).map((issue) => issue.id)).toEqual(['r-web-remote-nothing-placed'])
  })

  it('counts a Button with Go to screen as used', () => {
    const button = (goTo: string) => design([
      { id: 'go', type: 'Button', bounds, properties: { goTo } }, { id: 'level', type: 'Slider', bounds: { ...bounds, y: 56 } }])
    expect(issuesOf(button('two'), [wire('level')])).toEqual([])
    // Its own screen, or one that is gone, goes nowhere.
    expect(issuesOf(button('main'), [wire('level')]).map((issue) => issue.id)).toEqual(['r-web-remote-unused'])
    expect(issuesOf(button('gone'), [wire('level')]).map((issue) => issue.id)).toEqual(['r-web-remote-unused'])
  })

  it('says none of it for a remote without a design', () => {
    const document = design([{ id: 'level', type: 'Slider' }, { id: 'speed', type: 'Dial', bounds }])
    expect(issuesOf(document, [wire('level')], { displayId: undefined })).toEqual([])
    expect(issuesOf(document, [wire('level')], { displayId: 'gone' })).toEqual([])
  })

  it('reaches Checks and the warnings, and holds no upload', () => {
    const document = design([{ id: 'level', type: 'Slider', label: 'Level' }])
    const nodes = [remoteFor(document)]
    const cards = buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32, displayDocuments: { page: document } })
    expect(cards.find((issue) => issue.id === 'r-web-remote-nothing-placed')).toMatchObject({ severity: 'warning', screenDesignId: 'page' })
    const result = validateGraph(nodes, [], ESP32, { page: document })
    expect(result.warnings.some((warning) => warning.includes('nothing placed'))).toBe(true)
    expect(result.errors.some((error) => error.includes('placed'))).toBe(false)
  })
})

describe('live items', () => {
  const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
    { id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge
  const at = (index: number) => ({ ...bounds, y: index * 56 })
  const readouts = (count: number): Placed[] => Array.from({ length: count }, (_, index) => (
    { id: `n${index}`, type: 'Numeric Readout', label: `Reading ${index + 1}`, bounds: at(index) }))
  const fill = [node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 })]
  const fillEdge = edge('fill', 'frame', 'out', 'frame')

  /** A normal sketch of the page beside `parts`, projected as the store projects it. */
  function graph(document: DisplayDocument, parts: StudioNode[], edges: StudioEdge[]) {
    const displayDocuments = { page: document }
    const content = syncDisplayNodesInContent({ nodes: [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('r', 'WebRemoteInput', { displayId: 'page' }), ...fill, ...parts,
    ], edges: [fillEdge, ...edges] }, displayDocuments)
    const cards = (fqbn = ESP32) => webRemoteValidationIssues(content.nodes, fqbn, { edges: content.edges, displayDocuments })
    return { ...content, displayDocuments, cards }
  }
  const math = () => node('math', 'Math')
  const words = (id: string) => ({ id: id.toLowerCase(), type: 'Text' as const, label: id })

  it('stops an imported design with 17 live items or two Spectrums', () => {
    const many = graph(design(readouts(17)), [math()], [edge('math', 'result', 'r', 'widget:n0:value')])
    expect(many.cards()).toEqual([expect.objectContaining({ id: 'r-web-remote-live-items', severity: 'error', screenDesignId: 'page',
      message: 'It has 17 live items and a board sends at most 16, so these would stay blank: Reading 17.' })])
    expect(findDeployBlockingErrors(many.nodes, many.edges, ESP32, many.displayDocuments)).toHaveLength(1)
    const bars = (id: string, y: number): Placed => ({ id, type: 'Spectrum', label: id, bounds: at(y) })
    const two = graph(design([...readouts(1), bars('Low', 1), bars('High', 2)]), [math()], [edge('math', 'result', 'r', 'widget:n0:value')])
    expect(two.cards()).toEqual([expect.objectContaining({ id: 'r-web-remote-live-spectrums', severity: 'error',
      message: 'A page can show one Spectrum and it has 2, so these would stay blank: High.' })])
    expect(graph(design([...readouts(15), bars('Low', 15)]), [math()], [edge('math', 'result', 'r', 'widget:n0:value')]).cards()).toEqual([])
  })

  it('counts the list a file carries as well as its page', () => {
    const { nodes, edges, displayDocuments } = graph(design(readouts(1)), [math()], [edge('math', 'result', 'r', 'widget:n0:value')])
    const listing = (phoneLive: unknown) => webRemoteValidationIssues(nodes.map((entry) => (entry.id === 'r'
      ? { ...entry, data: { ...entry.data, properties: { ...entry.data.properties, phoneLive } } } : entry)), ESP32, { edges, displayDocuments })
      .map(({ id, message }) => [id, message])
    const item = (widgetId: string, type = 'Numeric Readout') => ({ widgetId, type, dataType: 'float', field: null })
    expect(listing([...Array.from({ length: 16 }, () => item('n0')), item('gone'), null])).toEqual([
      ['r-web-remote-live-items', 'It has 18 live items and a board sends at most 16, so these would stay blank: gone, an unknown item.']])
    expect(listing([item('a', 'Spectrum'), item('n0', 'Spectrum')])).toEqual([
      ['r-web-remote-live-spectrums', 'A page can show one Spectrum and it has 2, so these would stay blank: Reading 1.']])
    expect(listing('many')).toEqual([])
  })

  it('warns about a binding the wired source cannot answer, in a panel\'s words', () => {
    const page = design([
      { ...words('Song'), bounds: at(0), properties: { source: 'title' } },
      { ...words('Clock'), bounds: at(1), properties: { source: 'time' } },
      { ...words('Spare'), properties: { source: 'artist' } },
      { id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(2) },
    ])
    const clock = graph(page, [node('rtc', 'RTCInput')], [edge('rtc', 'display', 'r', 'display')])
    const card = { id: 'r-web-remote-live-unanswered', severity: 'warning', nodeIds: ['r'], screenDesignId: 'page' }
    // Spare is on no screen, so nobody misses it.
    expect(clock.cards()).toEqual([expect.objectContaining({ ...card,
      message: 'A normal sketch cannot supply what these read: Song ("title"), Which ("selection").' })])
    expect(findDeployBlockingErrors(clock.nodes, clock.edges, ESP32, clock.displayDocuments)).toEqual([])
    // Nothing wired into Display answers nothing.
    const bare = graph(design([...page.widgets, ...readouts(1).map((entry) => ({ ...entry, bounds: at(3) }))]),
      [math()], [edge('math', 'result', 'r', 'widget:n0:value')])
    expect(bare.cards()).toEqual([expect.objectContaining({ ...card, message: expect.stringContaining('Clock ("time")') })])
    // A player in a normal sketch has no track to report.
    const player = graph(page, [node('player', 'PatternMaster')], [edge('player', 'display', 'r', 'display')])
    expect(player.cards()).toEqual([expect.objectContaining({ ...card, message: expect.stringContaining('Song ("title"), Clock ("time")') })])
  })

  it('warns that a page with no wire is not served, once', () => {
    const page = design([{ id: 'level', type: 'Slider', label: 'Level', bounds }, { ...words('Clock'), bounds: at(1), properties: { source: 'time' } }])
    const { nodes, edges, displayDocuments, cards } = graph(page, [], [])
    expect(generateCpp(nodes, edges, {}, { displayDocuments })).not.toContain('_wr')
    expect(cards().map(({ id, severity }) => [id, severity])).toEqual([['r-web-remote-not-served', 'warning']])
    const about = (own: StudioNode[], documents = {}) => buildGraphDiagnostics(own, edges, { selectedFqbn: ESP32, displayDocuments: documents })
      .filter((issue) => issue.nodeIds.includes('r') && issue.category === 'connection').map((issue) => issue.id)
    expect(about(nodes, displayDocuments)).toEqual(['r-web-remote-not-served'])
    // A list page has always had the card every loose node gets.
    expect(about(nodes.map((entry) => (entry.id === 'r' ? remoteFor(page, { displayId: undefined }) : entry)))).toEqual(['r-disconnected'])
  })

  it('warns that a page wired only to what the sketch never builds is not served', () => {
    const page = design([
      { id: 'level', type: 'Slider', label: 'Level', bounds }, { id: 'spare', type: 'Slider', label: 'Spare', bounds: at(1) }])
    const dead = graph(page, [node('unused', 'BrightnessMod')], [edge('r', 'remote:level', 'unused', 'brightness')])
    expect(generateCpp(dead.nodes, dead.edges, {}, { displayDocuments: dead.displayDocuments })).not.toContain('_wr')
    expect(dead.cards().map(({ id }) => id)).toEqual(['r-web-remote-not-served'])
    // The same wire into what the LED output draws is served.
    const used = graph(page, [], [edge('r', 'remote:level', 'out', 'brightness')])
    expect(used.cards().map(({ id }) => id)).toEqual(['r-web-remote-unused'])
  })

  it('judges what a group drops or keeps as the sketch does', () => {
    const page = design([{ id: 'level', type: 'Slider', label: 'Level', bounds }])
    /** A node the library does not list: a group and what stands at its edges. */
    const boundary = (id: string, nodeType: string, properties: Record<string, unknown> = {}, ports: Record<string, unknown> = {}) => (
      { id, type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: nodeType, nodeType, category: 'composite', properties, inputs: [], outputs: [], ...ports } }) as unknown as StudioNode
    /** A group whose input feeds `inside`, with a frame out when it draws one. */
    const grouped = (inside: StudioNode, port: string, draws: boolean) => {
      const groups: GroupRegistry = { g: {
        nodes: [boundary('in', 'GroupInput', { paramId: 'level' }), inside,
          ...(draws ? [node('pattern', 'SolidColor'), boundary('end', 'GroupOutput')] : [])],
        edges: [edge('in', 'out', inside.id, port), ...(draws ? [edge('pattern', 'frame', 'end', 'frame')] : [])],
      } }
      const group = boundary('box', 'Group', { groupId: 'g' }, {
        inputs: [{ id: 'level', label: 'Level', dataType: 'float' }],
        outputs: draws ? [{ id: 'frame', label: 'Frame', dataType: 'frame' }] : [],
      })
      const own = draws ? [edge('box', 'frame', 'out', 'frame')] : [fillEdge]
      const content = graph(page, [group], [edge('r', 'remote:level', 'box', 'level')])
      const edges = [...content.edges.filter(({ id }) => id !== fillEdge.id), ...own]
      const source = generateCpp(content.nodes, edges, groups, { displayDocuments: content.displayDocuments })
      const options = { displayDocuments: content.displayDocuments, groups }
      const cards = (issues: { id: string }[]) => issues.map(({ id }) => id).filter((id) => id.startsWith('r-'))
      return {
        served: source.includes('_wrServer_r.begin()'),
        cards: cards(webRemoteValidationIssues(content.nodes, ESP32, { ...options, edges })),
        health: cards(buildGraphDiagnostics(content.nodes, edges, { ...options, selectedFqbn: ESP32 })),
        warned: validateGraph(content.nodes, edges, ESP32, content.displayDocuments, groups).warnings
          .some((warning) => warning.includes('not served')),
      }
    }
    // A Master Speed inside is somewhere the graph ends, though the group gives nothing out.
    expect(grouped(node('speed', 'MasterSpeed'), 'speed', false)).toEqual({ served: true, cards: [], health: [], warned: false })
    // The group is drawn, but what the wire feeds inside it is not.
    expect(grouped(node('unused', 'BrightnessMod'), 'brightness', true)).toEqual({
      served: false, cards: ['r-web-remote-not-served'], health: ['r-web-remote-not-served'], warned: true })
  })

  it('names a widget with no label by its type', () => {
    const blank = (entry: Placed): Placed => ({ ...entry, label: '' })
    const page = design([
      blank({ ...words('Song'), bounds: at(0), properties: { source: 'title' } }),
      blank({ id: 'spare', type: 'Slider', bounds: at(1) }),
      { id: 'level', type: 'Slider', label: 'Level', bounds: at(2) },
      blank({ id: 'hidden', type: 'Dial' }),
    ])
    const content = graph(page, [], [edge('r', 'remote:level', 'out', 'brightness'), edge('r', 'remote:hidden', 'out', 'enabled')])
    const messages = content.cards().map(({ message }) => message)
    expect(messages).toEqual([
      // A control with no label is numbered by the page; a reading stays blank.
      'Nobody can reach these from the phone: Dial 3.',
      'These are on the page and drive nothing: Slider 1.',
      'A normal sketch cannot supply what these read: Text ("title").',
    ])
    const listed = design(Array.from({ length: 17 }, (_, index) => blank({ id: `n${index}`, type: 'Numeric Readout', bounds: at(index) })))
    const over = graph(listed, [math()], listed.widgets.map(({ id }) => edge('math', 'result', 'r', `widget:${id}:value`)))
    expect(over.cards().find(({ id }) => id === 'r-web-remote-live-items')?.message).toContain('stay blank: Numeric Readout.')
  })

  const ENGINES: [name: string, builder: string, nodes: () => StudioNode[]][] = [
    ['Pattern Slideshow', 'A generated show controller', () => [node('engine', 'PatternSlideshow')]],
    ['Music Player', 'An SD player', () => [node('engine', 'PatternMaster'), node('card', 'SDCard'), node('amp', 'Amplifier')]],
    ['Performance Generator', 'An SD player', () => [node('engine', 'PerformanceGenerator'), node('card', 'SDCard'), node('amp', 'Amplifier')]],
  ]
  const groups = { a: { nodes: [node('in', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('in', 'frame', 'end', 'frame')] } } as unknown as GroupRegistry

  /** The page beside an engine that drives the output, and every card and error about the remote. */
  function template(engine: StudioNode[], document: DisplayDocument, parts: StudioNode[], wires: StudioEdge[], fqbn = ESP32) {
    const content = graph(document, [...engine, node('set', 'PatternCollection', { patternIds: ['a'] }), ...parts],
      [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), ...wires])
    const nodes = content.nodes.filter(({ id }) => id !== 'fill'), edges = content.edges.filter(({ id }) => id !== fillEdge.id)
    const { displayDocuments } = content
    return {
      nodes, edges, displayDocuments,
      cards: webRemoteValidationIssues(nodes, fqbn, { edges, displayDocuments, groups }),
      errors: findDeployBlockingErrors(nodes, edges, fqbn, displayDocuments, groups).filter((error) => error.includes('phone')),
      health: buildGraphDiagnostics(nodes, edges, { displayDocuments, groups, selectedFqbn: fqbn }).filter(({ message }) => message.includes('phone') || message.includes('cannot supply')),
    }
  }

  describe.each(ENGINES)('in a %s build', (_, builder, engine) => {
    const dim = edge('r', 'remote:level', 'out', 'brightness')
    const slider: Placed = { id: 'level', type: 'Slider', label: 'Level', bounds: at(0) }

    it('no longer refuses supported live items', () => {
      const page = design([slider, { ...readouts(1)[0], bounds: at(1) }, { id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(2) }])
      const { cards, errors, health } = template(engine(), page, [math()], [dim,
        edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'r', 'widget:n0:value'), edge('engine', 'display', 'r', 'display')])
      expect(cards).toEqual([])
      expect(errors).toEqual([])
      expect(health).toEqual([])
    })

    it('says that a page is not served when the sketch leaves it out, once', () => {
      const page = design([slider])
      const judge = (parts: StudioNode[], wires: StudioEdge[]) => {
        const { nodes, edges, displayDocuments, cards } = template(engine(), page, parts, wires)
        const options = { displayDocuments }
        const source = engine()[0].data.nodeType === 'PatternSlideshow'
          ? () => generateShowSketch(nodes, edges, groups, options)
          : () => buildShowPlayerForMeasurement(nodes, edges, groups, ESP32, false, '', options)!
        const health = buildGraphDiagnostics(nodes, edges, { ...options, groups, selectedFqbn: ESP32 })
        return {
          source, cards: cards.map(({ id }) => id),
          health: health.filter(({ id, nodeIds, category }) => nodeIds.includes('r') && category === 'connection' && id !== 'r-unused').map(({ id }) => id),
          errors: findDeployBlockingErrors(nodes, edges, ESP32, displayDocuments, groups).filter((error) => !error.includes('uses pin')),
        }
      }
      const parked = judge([math()], [edge('r', 'remote:level', 'math', 'a')])
      expect(parked.source()).not.toContain('_wrServer_r')
      expect(parked.cards).toEqual(['r-web-remote-not-served'])
      expect(parked.health).toEqual(['r-web-remote-not-served'])
      expect(parked.errors).toEqual([])
      // The same Math on the way to the show, and a control wired straight in.
      for (const served of [
        judge([math()], [edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'out', 'brightness')]),
        judge([], [dim]),
      ]) {
        expect(served.source()).toContain('_wrServer_r.begin()')
        expect(served.cards).toEqual([])
        expect(served.health).toEqual([])
      }
      // An error that has nothing to do with the page does not hide it.
      const beside = judge([math(), node('fan', 'CoolingFanOutput'), node('wave', 'Wave')],
        [edge('r', 'remote:level', 'math', 'a'), edge('wave', 'result', 'fan', 'speed')])
      expect(beside.errors.length).toBeGreaterThan(0)
      expect(beside.cards).toEqual(['r-web-remote-not-served'])
      // What keeps the page out has said so already.
      const refused = judge([node('fan', 'CoolingFanOutput')], [edge('r', 'remote:level', 'fan', 'speed')])
      expect(refused.errors.length).toBeGreaterThan(0)
      expect(refused.cards).toEqual([])
    })

    it('refuses a Spectrum by name, once', () => {
      const page = design([slider, { id: 'bars', type: 'Spectrum', label: 'Sound', bounds: at(1) }])
      const { cards, errors, health } = template(engine(), page, [node('mic', 'MicInput'), node('sound', 'Audio', { sourceId: 'mic' })],
        [dim, edge('sound', 'audio', 'r', 'widget:bars:value')])
      expect(cards).toEqual([])
      expect(errors).toEqual([expect.stringContaining('the phone page cannot show “Sound”')])
      expect(health).toHaveLength(1)
    })

    it('warns about a binding with nothing to answer it, wired or not', () => {
      const page = design([slider,
        { ...words('Power'), bounds: at(1), properties: { source: 'outputName' } },
        { id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(2) },
        // On no screen: no reading, no refusal and no warning.
        { ...words('Spare'), properties: { source: 'time' } }])
      const warning = (names: string) => expect.objectContaining({ id: 'r-web-remote-live-unanswered', severity: 'warning',
        message: `${builder} cannot supply what these read: ${names}.` })
      const wired = template(engine(), page, [], [dim, edge('engine', 'display', 'r', 'display')])
      expect(wired.cards).toEqual([warning('Power ("outputName")')])
      expect(wired.errors).toEqual([])
      expect(wired.health).toHaveLength(1)
      const bare = template(engine(), page, [], [dim])
      expect(bare.cards).toEqual([warning('Power ("outputName"), Which ("selection")')])
    })

    it.each([
      ['an engine this build does not run', 'PatternSlideshow'],
      ['an LED output it does not drive', 'MatrixOutput'],
    ])('warns on a page and a panel that show %s', (_source, type) => {
      const page = design([slider, { id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(1) }])
      const glass = { ...design([{ id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(0) }]), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
      const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
      const { nodes, edges, displayDocuments, cards } = template(engine(), page,
        [node('other', type, type === 'MatrixOutput' ? { width: 8, height: 8, dataPin: 26 } : {}), panel],
        [dim, edge('other', 'display', 'r', 'display'), edge('other', 'display', 'tft', 'display')])
      expect(cards).toEqual([expect.objectContaining({ id: 'r-web-remote-live-unanswered', severity: 'warning',
        message: `${builder} cannot supply what these read: Which ("selection").`, fix: expect.stringContaining('Wire a source this sketch runs') })])
      const documents = { ...displayDocuments, glass }
      const synced = syncDisplayNodesInContent({ nodes, edges }, documents)
      const warnings = findDisplayGeneratorIssues(synced.nodes, synced.edges, documents, groups).warnings.filter((warning) => warning.includes('"selection"'))
      expect(warnings).toEqual([expect.stringContaining('Wire a source this sketch runs')])
    })

    it('says nothing of an item that is not on the page', () => {
      const page = design([slider, { id: 'n0', type: 'Numeric Readout', label: 'Hidden' }, { id: 'bars', type: 'Spectrum', label: 'Sound' }])
      const { cards, errors } = template(engine(), page, [node('mic', 'MicInput'), node('sound', 'Audio', { sourceId: 'mic' }), node('wave', 'SolidColor')],
        [dim, edge('sound', 'audio', 'r', 'widget:bars:value'), edge('wave', 'frame', 'r', 'widget:n0:value')])
      expect(cards).toEqual([])
      expect(errors).toEqual([])
    })

    it('warns when a full answer is more than an ESP8266 can count on', () => {
      const entries = Array.from({ length: 31 }, (_, index): Placed => ({ id: `e${index}`, type: 'Text Entry', label: `E${index}` }))
      const texts = Array.from({ length: 16 }, (_, index) => ({ ...words(`T${index}`), bounds: at(index) }))
      const wires = [dim, ...texts.map(({ id }) => edge('r', 'remote:e0', 'r', `widget:${id}:value`))]
      const heavy = (fqbn: string) => template(engine(), design([slider, ...entries, ...texts]), [], wires, fqbn)
        .cards.filter(({ id }) => id === 'r-web-remote-live-memory')
      expect(heavy(ESP8266)).toHaveLength(1)
      expect(heavy(ESP32)).toEqual([])
    })

    it('counts the live values it stores in the RAM estimate', () => {
      const ram = (wires: StudioEdge[]) => {
        const { nodes, edges, displayDocuments } = template(engine(), design([slider, { ...readouts(1)[0], bounds: at(1) },
          { id: 'which', type: 'Pattern Browser', label: 'Which', bounds: at(2) }, { ...readouts(3)[2], bounds: at(3) }]), [math()], [dim, ...wires])
        return estimateFirmwareRam(nodes, edges, displayDocuments, groups)!.webRemoteBytes
      }
      const bare = ram([])
      // A number and the store's clock; then a pattern's name, place and count. What nothing feeds costs nothing.
      const number = [edge('math', 'result', 'r', 'widget:n0:value')]
      expect(ram(number)).toBe(bare + 4 + 4)
      expect(ram([...number, edge('engine', 'display', 'r', 'display')])).toBe(bare + 4 + 4 + 64 + 8)
    })
  })

  it('warns when a full answer is more than an ESP8266 can count on', () => {
    const entries = (count: number): Placed[] => Array.from({ length: count }, (_, index) => ({ id: `e${index}`, type: 'Text Entry', label: `E${index}` }))
    const texts = Array.from({ length: 16 }, (_, index) => ({ ...words(`T${index}`), bounds: at(index) }))
    const page = (count: number) => graph(design([...entries(count), ...texts]), [],
      [edge('r', 'remote:e0', 'r', 'widget:t0:value'), ...texts.slice(1).map(({ id }) => edge('r', 'remote:e0', 'r', `widget:${id}:value`))])
    const heavy = page(32)
    const reserved = Number(generateCpp(heavy.nodes, heavy.edges, {}, heavy).match(/body\.reserve\((\d+)\)/)![1])
    expect(reserved).toBeGreaterThan(18000)
    const [card] = heavy.cards(ESP8266).filter(({ id }) => id === 'r-web-remote-live-memory')
    expect(card).toMatchObject({ severity: 'warning', category: 'memory' })
    expect(card.message).toContain(`${Math.ceil(reserved / 1024)} KB`)
    expect(heavy.cards(ESP32).map(({ id }) => id)).not.toContain('r-web-remote-live-memory')
    expect(page(1).cards(ESP8266).map(({ id }) => id)).not.toContain('r-web-remote-live-memory')
  })

  it('still asks for an LED output beside a page of readings', () => {
    const { nodes, edges, displayDocuments } = graph(design(readouts(1)), [math()], [edge('math', 'result', 'r', 'widget:n0:value')])
    const only = nodes.filter(({ id }) => id !== 'fill' && id !== 'out')
    expect(validateGraph(only, edges.filter(({ target }) => target === 'r'), ESP32, displayDocuments).errors).toEqual(['LED output is missing'])
  })
})

describe('the RAM a remote costs', () => {
  const many = (type: WebRemoteControl['type'], count: number) => ({
    controls: Array.from({ length: count }, (_, index) => ({ id: `c${index}`, type, label: `C${index}`, properties: {} })),
  })

  it('counts a remote in the RAM estimate', () => {
    // The server's started flag is a word beside the controls, and each Button has a hold timer.
    expect(webRemoteRamBytes(many('Slider', 32))).toBe(128 + 4)
    expect(webRemoteRamBytes(many('Text Entry', 3))).toBe(3 * (4 + 64) + 4)
    expect(webRemoteRamBytes(many('Button', 2))).toBe(2 * (4 + 4) + 4)
    const out = node('out', 'MatrixOutput', { width: 8, height: 8 })
    const bare = estimateFirmwareRam([out], [])!
    const held = estimateFirmwareRam([out, node('r', 'WebRemoteInput', many('Slider', 32))], [])!
    expect(held.internalBytes - bare.internalBytes).toBe(132)
    expect(firmwareRamContributors(held)).toContainEqual({ label: 'web remote', bytes: 132 })
    expect(firmwareRamContributors(bare).map(({ label }) => label)).not.toContain('web remote')
  })
})
