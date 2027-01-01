/**
 * Generate the Web Remote compile fixtures. See docs/design/networking.md#web-remote.
 *
 * - `list-32`: a full remote (32 controls, all eight types, three of them
 *   Dials, one of those log) on the list page, for one ESP32 and one ESP8266.
 * - `designed-normal`, `designed-show`, `designed-player`: a designed page
 *   (two screens, a theme background, a tinted icon, a Container, all eight
 *   control types, pack art) in a normal sketch, a Pattern Slideshow and an SD
 *   player, for an ESP32. `designed-normal-esp8266` adds pack art until the
 *   page is close under an ESP8266's limit, and `designed-show-esp8266` is the
 *   slideshow: which sketch a graph builds (`resolveBuildMode`) does not ask
 *   the board. There is no ESP8266 player, because the player generator writes
 *   every sketch for an ESP32.
 * - `live-normal`: a designed page at the live item limit in a normal sketch
 *   for an ESP32, sixteen items with every live type, one bound to the LED
 *   output and a Spectrum fed by an INMP441. `live-normal-small` is the same
 *   page without the Spectrum and its microphone, for an ESP8266.
 * - `live-show`, `live-show-small` and `live-player`: every live type a Pattern
 *   Slideshow and an SD player can send, in the slideshow for both boards. The
 *   slideshow's pattern name, place and count, and the player's pattern, song
 *   title, elapsed time and progress, are bound; the rest is wired from the
 *   page's own controls.
 * - `live-show-output` and `live-player-output`: the same two with the LED
 *   output on the page's one Display input, reading the brightness and Enabled
 *   that the page's own Slider and Toggle are wired to.
 * - `starter`, `starter-show`: the Start Gallery's Web Remote and Web Remote Show
 *   as the app opens them, for an ESP32.
 *   Each live sketch prints the app's RAM estimate for the remote, to hold
 *   against the compiler's, and reports telemetry, so it also serves the load
 *   measurement (scripts/bench/web-remote-load.py).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { webRemotePageCpp } from '../../src/codegen/peripherals/webRemoteCpp'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import {
  normalizeDisplayDocument, type DisplayDocument, type DisplayWidget,
} from '../../src/state/displays/displayDocument'
import { addDisplayScreen, displayLayoutIssues } from '../../src/state/displays/displayEditor'
import { displayWidgetPortId } from '../../src/state/displays/displayRegistry'
import { applyDisplayThemePreset, displayThemePreset } from '../../src/state/displays/displayThemePresets'
import { createPhoneDocument, phoneDocumentControls } from '../../src/state/displays/phoneDocument'
import { heldPhoneLive, PHONE_LIVE_LIMITS, type PhoneLiveItem } from '../../src/state/displays/phoneLive'
import { syncDisplayNodesInContent } from '../../src/state/displayNodeSync'
import { buildBoardAwareStarter, STARTER_TEMPLATES } from '../../src/state/patterns/starterTemplates'
import { starterSlideshowPatterns } from '../../src/state/patterns/starterShowPatterns'
import type { GroupRegistry } from '../../src/state/evaluator/types'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import { useNetworkCredentialsStore } from '../../src/state/peripherals/networkCredentials'
import {
  MAX_WEB_REMOTE_CONTROLS, WEB_REMOTE_CONTROL_TYPES, webRemoteOutputs, webRemotePortId,
  type WebRemoteControlType,
} from '../../src/state/peripherals/webRemote'
import { phonePageArtComplete } from '../../src/state/peripherals/phonePage/phonePageAssets'
import { webRemotePageHtml } from '../../src/state/peripherals/webRemotePage'
import { webRemotePageLimit } from '../../src/state/peripherals/networkCapability'
import { webRemoteRamBytes } from '../../src/state/peripherals/webRemoteRam'
import { loadPhonePageArt } from '../../src/utils/phonePageArt'
import { buildShowPlayerForMeasurement } from '../../src/utils/showUpload'
import { findDeployBlockingErrors } from '../../src/utils/validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output', properties: merged,
    inputs: definition?.inputs ?? [],
    outputs: nodeType === 'WebRemoteInput' ? webRemoteOutputs(merged.controls) : definition?.outputs ?? [],
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

// Every type once, two more Dials (one log), then sliders up to the limit.
const types: WebRemoteControlType[] = [...WEB_REMOTE_CONTROL_TYPES, 'Dial', 'Dial']
while (types.length < MAX_WEB_REMOTE_CONTROLS) types.push('Slider')
const logDial = types.lastIndexOf('Dial')
const controls = types.map((type, index) => ({
  id: `c${index}`,
  type,
  label: `${type} ${index + 1}`,
  properties: index === logDial ? { min: 0.01, max: 1, step: 0.01, initial: 0.5, scale: 'log' } : {},
}))

const portOf = (type: WebRemoteControlType, index = types.indexOf(type)) => webRemotePortId(`c${index}`)

// The Board is the ESP32 DevKit or the ESP8266 D1 mini; the LED pin follows it.
const sketch = (profileId: string, dataPin: number) => generateCpp([
  node('board-root', 'Board', { profileId }),
  node('remote', 'WebRemoteInput', { controls }),
  node('fill', 'SolidColor'), node('dim', 'BrightnessMod'), node('dim2', 'BrightnessMod'), node('text', 'Text'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin }),
], [
  edge('remote', portOf('Colour Picker'), 'fill', 'color'),
  edge('fill', 'frame', 'dim', 'frame'),
  edge('remote', portOf('Slider'), 'dim', 'brightness'),
  edge('dim', 'frame', 'dim2', 'frame'),
  edge('remote', portOf('Dial', logDial), 'dim2', 'brightness'),
  edge('dim2', 'frame', 'text', 'base'),
  edge('remote', portOf('Text Entry'), 'text', 'text'),
  edge('text', 'frame', 'out', 'frame'),
])

useNetworkCredentialsStore.getState().setCredentials('board-root', { ssid: 'bench-network', password: 'fixture-only' })

/*
 * The designed page. Every design is the same two screens; `extraArt` puts
 * more of the pack's button art on the second, to make the page large.
 */
const DESIGN_ID = 'page'
const TITLE = 'Lumière remote'
const THEME = '01-neon-orbit'
// Art no widget above draws, so each one adds its own bytes to the page.
const EXTRA_ART = [
  'play-pause', 'previous', 'next', 'volume', 'volume-up', 'volume-down', 'led-toggle', 'brightness',
  'brightness-up', 'brightness-down', 'freeze', 'shuffle', 'auto-advance', 'pattern-next',
  'pattern-previous', 'pattern-select', 'confirm',
].map((name) => `control:${THEME}:${name}`)

function design(extraArt: number): DisplayDocument {
  const two = addDisplayScreen(createPhoneDocument(DESIGN_ID, []), 'More')
  const [first, second] = [two.document.screens![0].id, two.screenId!]
  const widget = (
    screenId: string, id: string, type: DisplayWidget['type'], label: string,
    [x, y, width, height]: number[], properties: DisplayWidget['properties'] = {}, parentId?: string,
  ): DisplayWidget => ({
    id, type, label, bounds: { x, y, width, height }, screenId, properties, ...(parentId ? { parentId } : {}),
  })
  const background = displayThemePreset(`theme:${THEME}`)?.backgroundAssets.portrait
  if (!background) throw new Error(`Theme ${THEME} has no portrait background`)
  const document = normalizeDisplayDocument({
    ...two.document,
    theme: {
      ...applyDisplayThemePreset(two.document.theme, `theme:${THEME}`),
      background: { kind: 'image', assetId: background },
    },
    widgets: [
      widget(first, 'words', 'Text', 'Words', [8, 8, 344, 48], { text: 'Lumière 漢字 ✓' }),
      widget(first, 'mark', 'Image/Icon', 'Mark', [8, 64, 48, 48], { assetId: 'icon:power', tint: true }),
      widget(first, 'go', 'Button', 'More', [64, 64, 144, 48], { text: 'Plus →', goTo: second }),
      widget(first, 'box', 'Container', 'Box', [8, 120, 344, 184]),
      widget(first, 'level', 'Slider', 'Éclat ☀', [24, 136, 312, 72], { min: 0, max: 1, step: 0.01, initial: 0.6, showLabel: true }, 'box'),
      widget(first, 'mode', 'Toggle', 'Mode', [24, 224, 168, 56], {}, 'box'),
      widget(first, 'ring', 'Dial', 'Ring', [8, 312, 168, 168], { min: 0, max: 1, step: 0.01, initial: 0.8 }),
      widget(first, 'steps', 'Step Control', 'Steps', [184, 312, 168, 64], { min: 1, max: 8, step: 1, initial: 2 }),
      widget(first, 'pick', 'Choice Strip', 'Pick', [8, 488, 344, 56], { options: 'Calm,Warm,Fête' }),
      widget(second, 'tint', 'Colour Picker', 'Tint', [8, 8, 344, 64], { initial: 200 }),
      widget(second, 'name', 'Text Entry', 'Name', [8, 80, 344, 64], { text: 'Été' }),
      widget(second, 'back', 'Button', 'Back', [8, 152, 144, 48], { text: 'Back', goTo: first }),
      ...EXTRA_ART.slice(0, extraArt).map((assetId, index) => widget(
        second, `art-${index}`, 'Image/Icon', `Art ${index + 1}`,
        [8 + (index % 6) * 56, 208 + Math.floor(index / 6) * 56, 48, 48], { assetId },
      )),
    ],
  })
  if (!document) throw new Error('The phone design did not normalise')
  const issues = displayLayoutIssues(document)
  if (issues.length > 0) throw new Error(`The phone design has layout issues: ${issues.map((issue) => issue.message).join(' ')}`)
  return document
}

/** The pack art a design draws, read from the installed pack by the app's own loader. */
async function packArt(document: DisplayDocument) {
  const { art, issues } = await loadPhonePageArt(document,
    async (url) => readFileSync(resolve('public', `.${url}`), 'utf8'))
  if (issues.length > 0 || !phonePageArtComplete(document, art)) throw new Error(`Page art is missing: ${issues.join(' ')}`)
  return art
}

/** A remote's control as the graph names it, by widget id. */
const wire = (control: string, target: string, port: string) => edge('remote', webRemotePortId(control), target, port)

const board = (profileId: string, extra: Record<string, unknown> = {}) => node('board-root', 'Board', { profileId, ...extra })
const output = (dataPin: number) => node('out', 'MatrixOutput', { width: 8, height: 8, dataPin })
// Two patterns, so the dwell and transition times have something to time.
const collection = () => node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] })

type Options = { displayDocuments: Record<string, DisplayDocument>; phonePageArt: Record<string, Record<string, string>> }

interface Kind {
  nodes: (profileId: string, dataPin: number) => StudioNode[]
  edges: StudioEdge[]
  generate: (nodes: StudioNode[], edges: StudioEdge[], options: Options, fqbn: string) => string
  /** The controls this kind of sketch can carry to something. */
  wired: string[]
}

const pattern = (r: number, g: number) => ({
  nodes: [node('sc', 'SolidColor', { r, g }), node('go', 'GroupOutput')],
  edges: [edge('sc', 'frame', 'go', 'frame')],
})
const groups = { g0: pattern(255, 0), g1: pattern(0, 255) } as unknown as GroupRegistry

const NORMAL: Kind = {
  nodes: (profileId, dataPin) => [
    board(profileId), node('fill', 'SolidColor'), node('dim', 'BrightnessMod'), node('dim2', 'BrightnessMod'),
    node('dim3', 'BrightnessMod'), node('text', 'Text'), node('pick', 'Switch', { b: 1 }),
    node('press', 'Switch', { a: 1, b: 0.3 }), output(dataPin),
  ],
  edges: [
    wire('tint', 'fill', 'color'),
    edge('fill', 'frame', 'dim', 'frame'),
    wire('level', 'dim', 'brightness'),
    edge('dim', 'frame', 'dim2', 'frame'),
    wire('ring', 'dim2', 'brightness'),
    edge('dim2', 'frame', 'text', 'base'),
    wire('name', 'text', 'text'),
    edge('text', 'frame', 'dim3', 'frame'),
    wire('pick', 'pick', 'a'),
    wire('mode', 'pick', 'select'),
    edge('pick', 'result', 'dim3', 'brightness'),
    edge('dim3', 'frame', 'out', 'frame'),
    wire('go', 'press', 'select'),
    edge('press', 'result', 'out', 'brightness'),
    wire('steps', 'text', 'x'),
  ],
  generate: (nodes, edges, options) => generateCpp(nodes, edges, {}, options),
  wired: ['go', 'mode', 'level', 'ring', 'steps', 'pick', 'tint', 'name'],
}

// A show takes numbers and switches from the page; it has nowhere for text, and
// this one has nothing that takes the page's colour.
const SHOW: Kind = {
  nodes: (profileId, dataPin) => [
    board(profileId), collection(), node('pm', 'PatternSlideshow'), node('speed', 'MasterSpeed'), output(dataPin),
  ],
  edges: [
    edge('pc', 'patternset', 'pm', 'patternset'),
    edge('pm', 'frame', 'out', 'frame'),
    wire('go', 'pm', 'patternNext'),
    wire('mode', 'out', 'enabled'),
    wire('level', 'speed', 'speed'),
    wire('ring', 'out', 'brightness'),
    wire('steps', 'pm', 'transitionSec'),
    wire('pick', 'pm', 'minTime'),
  ],
  generate: (nodes, edges, options) => generateShowSketch(nodes, edges, groups, options),
  wired: ['go', 'mode', 'level', 'ring', 'steps', 'pick'],
}

const PLAYER: Kind = {
  nodes: (profileId, dataPin) => [
    board(profileId), collection(), node('pm', 'PatternMaster'), node('map', 'ControlMap', { controls: ['brightness'] }),
    node('sd', 'SDCard', { sdCsPin: 5, sdSckPin: 18, sdMisoPin: 19, sdMosiPin: 23 }), node('amp', 'Amplifier'), output(dataPin),
  ],
  edges: [
    edge('pc', 'patternset', 'pm', 'patternset'),
    edge('pm', 'frame', 'out', 'frame'),
    wire('level', 'map', 'brightness'),
    edge('map', 'controls', 'pm', 'controls'),
    wire('go', 'pm', 'patternNext'),
    wire('mode', 'out', 'enabled'),
    wire('ring', 'pm', 'volume'),
    wire('steps', 'pm', 'transitionSec'),
    wire('pick', 'pm', 'minTime'),
  ],
  generate: (nodes, edges, options, fqbn) => buildShowPlayerForMeasurement(nodes, edges, groups, fqbn, false, '', options) ?? '',
  wired: ['go', 'mode', 'level', 'ring', 'steps', 'pick'],
}

const ESP32 = { fqbn: 'esp32:esp32:esp32', profileId: 'esp32-generic-devkit-38pin', dataPin: 27, minPage: 0, extraArt: 0 }
// Large enough that the compile proves a page of this size, under the 32 KB limit.
const ESP8266 = { fqbn: 'esp8266:esp8266:d1_mini', profileId: 'esp8266-lolin-d1-mini', dataPin: 5, minPage: 28 * 1024, extraArt: 5 }
const pages: Record<string, number> = {}

async function designedSketch(name: string, kind: Kind, target: typeof ESP32): Promise<string> {
  const document = design(target.extraArt)
  const art = await packArt(document)
  const controls = phoneDocumentControls(document)
  const missingTypes = WEB_REMOTE_CONTROL_TYPES.filter((type) => !controls.some((control) => control.type === type))
  if (missingTypes.length > 0) throw new Error(`${name}: the design has no ${missingTypes.join(', ')}`)

  // None of its widgets reads the graph, so the list the node carries is empty.
  const page = webRemotePageHtml(TITLE, controls, { document, art, live: [] })
  pages[name] = Buffer.byteLength(page)
  const limit = webRemotePageLimit(target.fqbn)
  if (pages[name] > limit || pages[name] < target.minPage) {
    throw new Error(`${name}: the page is ${pages[name]} bytes, wanted ${target.minPage} to ${limit}`)
  }

  const nodes = [
    node('remote', 'WebRemoteInput', { title: TITLE, controls, displayId: DESIGN_ID }),
    ...kind.nodes(target.profileId, target.dataPin),
  ]
  const options = { displayDocuments: { [DESIGN_ID]: document }, phonePageArt: { [DESIGN_ID]: art } }
  const errors = findDeployBlockingErrors(nodes, kind.edges, target.fqbn, options.displayDocuments, groups, options.phonePageArt)
  if (errors.length > 0) throw new Error(`${name}: ${errors.join(' ')}`)

  const source = kind.generate(nodes, kind.edges, options, target.fqbn)
  if (!source.includes('data:image/svg+xml')) throw new Error(`${name}.ino has no page art`)
  if (!source.includes(webRemotePageCpp(page))) throw new Error(`${name}.ino does not serve the designed page`)
  const unread = kind.wired.filter((id) => (
    (source.match(new RegExp(`\\bn_remote_remote_${id}\\b`, 'g'))?.length ?? 0) < 2
  ))
  if (unread.length > 0) throw new Error(`${name}.ino does not read ${unread.join(', ')}`)
  return source
}

/*
 * The live page. Its wired readings come from the page's own controls, through
 * a doubling for the numbers; a bound item names the field it reads.
 */
type LiveFeed = [from: string, port: string] | { source: string }
type LiveWidget = [id: string, type: DisplayWidget['type'], feed: LiveFeed]
const fieldOf = (feed: LiveFeed) => (Array.isArray(feed) ? null : feed.source)
const NUMBER: LiveFeed = ['math', 'result']
/** What any sketch can send from the page's own controls. */
const WIRED: LiveWidget[] = [
  ['number', 'Numeric Readout', NUMBER], ['clock', 'Timecode', NUMBER], ['progress', 'Progress', NUMBER],
  ['meter', 'Value Meter', NUMBER], ['arc', 'Arc Gauge', NUMBER], ['line', 'Chart', NUMBER], ['bars', 'Chart', NUMBER],
  ['switch', 'Status Indicator', ['remote', webRemotePortId('mode')]],
  ['swatch', 'Colour Swatch', ['remote', webRemotePortId('tint')]],
  ['words', 'Text', ['remote', webRemotePortId('name')]], ['run', 'Marquee', ['remote', webRemotePortId('name')]],
]
const BROWSER: LiveWidget = ['browser', 'Pattern Browser', { source: 'selection' }]
const SPECTRUM: LiveWidget = ['spectrum', 'Spectrum', ['audio', 'audio']]

interface LiveKind {
  widgets: LiveWidget[]
  /** The bound items this sketch has no reading for, sent as null. */
  unanswered: string[]
  /** What the page's controls drive, and where its Display input comes from. */
  nodes: (profileId: string, dataPin: number) => StudioNode[]
  edges: StudioEdge[]
  generate: Kind['generate']
}

// Nothing in a normal sketch names a pattern, so its Pattern Browser goes out as no reading.
const LIVE_NORMAL: LiveKind = {
  widgets: [...WIRED, ['lit', 'Status Indicator', { source: 'lit' }], BROWSER,
    ['number2', 'Numeric Readout', NUMBER], ['words2', 'Text', ['remote', webRemotePortId('name')]]],
  unanswered: ['browser'],
  nodes: (profileId, dataPin) => [
    board(profileId, { reportTelemetry: true }), node('fill', 'SolidColor'), node('dim', 'BrightnessMod'),
    node('pick', 'Switch', { a: 1, b: 0.3 }), node('text', 'Text'), output(dataPin),
  ],
  edges: [
    wire('tint', 'fill', 'color'),
    edge('fill', 'frame', 'dim', 'frame'),
    wire('level', 'dim', 'brightness'),
    edge('dim', 'frame', 'text', 'base'),
    wire('name', 'text', 'text'),
    edge('text', 'frame', 'out', 'frame'),
    wire('mode', 'pick', 'select'),
    edge('pick', 'result', 'out', 'brightness'),
    edge('out', 'display', 'remote', 'display'),
  ],
  generate: (nodes, edges, options) => generateCpp(nodes, edges, {}, options),
}
// The same page with a microphone on pins a classic ESP32 has free; the Audio node reads it.
const LIVE_SPECTRUM: LiveKind = {
  ...LIVE_NORMAL,
  widgets: [SPECTRUM, ...LIVE_NORMAL.widgets],
  nodes: (profileId, dataPin) => [...LIVE_NORMAL.nodes(profileId, dataPin),
    node('mic', 'MicInput', { i2sSck: 26, i2sWs: 25, i2sSd: 33 }), node('audio', 'Audio', { sourceId: 'mic' })],
}
const PATTERN: LiveWidget[] = [
  BROWSER, ['place', 'Numeric Readout', { source: 'patternIndex' }], ['of', 'Numeric Readout', { source: 'patternCount' }]]
const LIVE_SHOW: LiveKind = {
  widgets: [...WIRED, ...PATTERN],
  unanswered: [],
  nodes: (profileId, dataPin) => [
    board(profileId, { reportTelemetry: true }), collection(), node('pm', 'PatternSlideshow'), output(dataPin),
  ],
  edges: [
    edge('pc', 'patternset', 'pm', 'patternset'),
    edge('pm', 'frame', 'out', 'frame'),
    wire('level', 'pm', 'transitionSec'),
    wire('level', 'out', 'brightness'),
    wire('mode', 'out', 'enabled'),
    edge('pm', 'display', 'remote', 'display'),
  ],
  generate: SHOW.generate,
}
const LIVE_PLAYER: LiveKind = {
  widgets: [...WIRED, ...PATTERN.slice(0, 1),
    ['title', 'Text', { source: 'title' }], ['elapsed', 'Timecode', { source: 'elapsed' }], ['through', 'Progress', { source: 'progress' }]],
  unanswered: [],
  nodes: (profileId, dataPin) => [
    board(profileId, { reportTelemetry: true }), collection(), node('pm', 'PatternMaster'),
    node('sd', 'SDCard', { sdCsPin: 5, sdSckPin: 18, sdMisoPin: 19, sdMosiPin: 23 }), node('amp', 'Amplifier'), output(dataPin),
  ],
  edges: [
    edge('pc', 'patternset', 'pm', 'patternset'),
    edge('pm', 'frame', 'out', 'frame'),
    wire('level', 'pm', 'volume'),
    wire('level', 'out', 'brightness'),
    wire('mode', 'out', 'enabled'),
    edge('pm', 'display', 'remote', 'display'),
  ],
  generate: PLAYER.generate,
}
/** The same sketch with the LED output on the page's one Display input. */
const withOutputReadings = (kind: LiveKind): LiveKind => ({
  ...kind,
  widgets: [...WIRED, ['dim', 'Progress', { source: 'brightness' }], ['percent', 'Numeric Readout', { source: 'level' }],
    ['lit', 'Status Indicator', { source: 'lit' }]],
  edges: kind.edges.map((entry) => (entry.targetHandle === 'display' ? edge('out', 'display', 'remote', 'display') : entry)),
})

function liveDesign(widgets: readonly LiveWidget[]): DisplayDocument {
  const two = addDisplayScreen(createPhoneDocument(DESIGN_ID, []), 'More')
  const [first, second] = [two.document.screens![0].id, two.screenId!]
  const controls: [string, DisplayWidget['type']][] = [
    ['level', 'Slider'], ['mode', 'Toggle'], ['tint', 'Colour Picker'], ['name', 'Text Entry']]
  const live = widgets.map(([id, type]): [string, DisplayWidget['type']] => [id, type])
  const sources = new Map(widgets.flatMap(([id, , feed]): [string, string][] => {
    const source = fieldOf(feed)
    return source === null ? [] : [[id, source]]
  }))
  const place = (screenId: string, entries: [string, DisplayWidget['type']][]) => entries.map(([id, type], index): DisplayWidget => ({
    id, type, label: id, screenId, bounds: { x: 8 + (index % 2) * 176, y: 8 + Math.floor(index / 2) * 104, width: 168, height: 96 },
    properties: sources.has(id) ? { source: sources.get(id)! } : id === 'bars' ? { mode: 'bars' } : {},
  }))
  const document = normalizeDisplayDocument({
    ...two.document,
    widgets: [...place(first, [...controls, ...live.slice(0, 8)]), ...place(second, live.slice(8))],
  })
  if (!document) throw new Error('The live design did not normalise')
  const issues = displayLayoutIssues(document)
  if (issues.length > 0) throw new Error(`The live design has layout issues: ${issues.map((issue) => issue.message).join(' ')}`)
  return document
}

/**
 * The lines that keep and send each item, numbered as the generator numbers
 * them: one stored number for each number, switch or colour, and two for a
 * pattern's place and count, in list order. An unanswered item has none.
 */
function missingLiveLines(source: string, items: readonly PhoneLiveItem[], unanswered: readonly string[]): string[] {
  let numbers = 0
  return items.flatMap((item, index) => {
    const text = `_wrLiveText_remote_${index}`
    if (unanswered.includes(item.widgetId)) {
      return source.includes(text) || source.includes(`_wrSetLive_remote(${text}`) ? [`${item.widgetId} has a store`] : []
    }
    let lines: string[]
    switch (item.dataType) {
      case 'string': lines = [`_wrSetLive_remote(${text}, `, `_wrJsonText_remote(body, ${text});`]; break
      case 'audio': lines = ['_wrSpectrum_remote[bar] = ', ',\\"f\\":[']; break
      case 'patternselect': {
        const [place, count] = [`_wrLive_remote[${numbers++}]`, `_wrLive_remote[${numbers++}]`]
        lines = [`_wrSetLive_remote(${text}, `, `_wrJsonText_remote(body, ${text});`,
          `${place} = `, `_wrJsonNumber_remote(body, ${place});`, `${count} = `, `_wrJsonNumber_remote(body, ${count});`]
        break
      }
      default: {
        const at = `_wrLive_remote[${numbers++}]`
        lines = [`${at} = `, `_wrJsonNumber_remote(body, ${at});`]
      }
    }
    return lines.filter((line) => !source.includes(line)).map((line) => `${item.widgetId}: ${line}`)
  })
}

function liveSketch(name: string, kind: LiveKind, target: typeof ESP32): string {
  const document = liveDesign(kind.widgets)
  const displayDocuments = { [DESIGN_ID]: document }
  const controls = phoneDocumentControls(document)
  const { nodes, edges } = syncDisplayNodesInContent({
    nodes: [
      node('remote', 'WebRemoteInput', { title: TITLE, controls, displayId: DESIGN_ID }),
      node('math', 'Math', { mathOp: 'multiply', b: 2 }), ...kind.nodes(target.profileId, target.dataPin),
    ],
    edges: [
      wire('level', 'math', 'a'), ...kind.edges,
      ...kind.widgets.flatMap(([id, , feed]) => (
        Array.isArray(feed) ? [edge(feed[0], feed[1], 'remote', displayWidgetPortId(id, 'value'))] : [])),
    ],
  }, displayDocuments)

  const properties = nodes.find((entry) => entry.id === 'remote')!.data.properties as Record<string, unknown>
  const live = heldPhoneLive(properties.phoneLive)
  const items = live.filter((item): item is PhoneLiveItem => item !== null)
  const expected = kind.widgets.length
  if (items.length !== expected || (kind === LIVE_SPECTRUM && expected !== PHONE_LIVE_LIMITS.items)) {
    throw new Error(`${name}: the page has ${items.length} live items, wanted ${expected} of at most ${PHONE_LIVE_LIMITS.items}`)
  }
  const errors = findDeployBlockingErrors(nodes, edges, target.fqbn, displayDocuments, groups, {})
  if (errors.length > 0) throw new Error(`${name}: ${errors.join(' ')}`)

  const page = webRemotePageHtml(TITLE, controls, { document, art: {}, live })
  pages[name] = Buffer.byteLength(page)
  if (pages[name] > webRemotePageLimit(target.fqbn)) throw new Error(`${name}: the page is ${pages[name]} bytes`)
  const source = kind.generate(nodes, edges, { displayDocuments, phonePageArt: {} }, target.fqbn)
  if (!source.includes(webRemotePageCpp(page))) throw new Error(`${name}.ino does not serve the designed page`)
  const missing = missingLiveLines(source, items, kind.unanswered)
  if (missing.length > 0) throw new Error(`${name}.ino is missing ${missing.join('; ')}`)
  if (!source.includes('FLS_STAT')) throw new Error(`${name}.ino reports no telemetry`)

  const wiredInputs = new Set(edges.filter((entry) => entry.target === 'remote').map((entry) => entry.targetHandle!))
  console.log(`${name}: ${items.length} live items, webRemoteRamBytes ${webRemoteRamBytes(properties, wiredInputs)}`)
  return source
}

/** A live sketch whose readings must be the page's own Slider and Toggle, not the output's fields. */
function outputSketch(name: string, kind: LiveKind): string {
  const source = liveSketch(name, withOutputReadings(kind), ESP32)
  const level = 'constrain((float)(fminf(fmaxf(n_remote_remote_level, 0.0f), 1.0f)), 0.0f, 1.0f)'
  for (const stored of [`(float)(${level});`, `lroundf(${level} * 100.0f)`, '(n_remote_remote_mode) ? 1.0f : 0.0f;']) {
    if (!source.includes(stored)) throw new Error(`${name}.ino does not store ${stored}`)
  }
  return source
}

/** A Start Gallery phone page starter, as the app opens it. */
async function starterSketch(starterId: string): Promise<string> {
  const template = STARTER_TEMPLATES.find(({ id }) => id === starterId)
  if (!template) throw new Error(`No ${starterId} starter`)
  const built = buildBoardAwareStarter(template, [board(ESP32.profileId)], ESP32.fqbn)
  // A starter's ids carry the time it was opened; without it the same starter is the same sketch.
  const { nodes: starterNodes, edges: starterEdges, displayDocuments: starterPages } = JSON.parse(
    JSON.stringify(built).replace(/-\d{13}\b/g, '')) as typeof built
  // Loading is what starts each control at its property's value.
  useGraphStore.getState().loadGraph(starterNodes, starterEdges, { displayDocuments: starterPages })
  const collection = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'PatternCollection')
  if (collection) useGraphStore.getState().addPatternsToCollection(collection.id, starterSlideshowPatterns())
  const { nodes, edges, displayDocuments, graphData } = useGraphStore.getState()
  const [[pageId, document]] = Object.entries(displayDocuments)
  const art = { [pageId]: await packArt(document) }
  const errors = findDeployBlockingErrors(nodes, edges, ESP32.fqbn, displayDocuments, graphData, art)
  if (errors.length > 0) throw new Error(`${starterId}: ${errors.join(' ')}`)
  const options = { displayDocuments, phonePageArt: art }
  return collection ? generateShowSketch(nodes, edges, graphData, options) : generateCpp(nodes, edges, {}, options)
}

const sketches: Record<string, string> = {
  'list-32': sketch('esp32-generic-devkit-38pin', 27),
  'list-32-esp8266': sketch('esp8266-lolin-d1-mini', 5),
  'designed-normal': await designedSketch('designed-normal', NORMAL, ESP32),
  'designed-normal-esp8266': await designedSketch('designed-normal-esp8266', NORMAL, ESP8266),
  'designed-show': await designedSketch('designed-show', SHOW, ESP32),
  'designed-show-esp8266': await designedSketch('designed-show-esp8266', SHOW, { ...ESP8266, minPage: 0, extraArt: 0 }),
  'designed-player': await designedSketch('designed-player', PLAYER, ESP32),
  'live-normal': liveSketch('live-normal', LIVE_SPECTRUM, ESP32),
  'live-normal-small': liveSketch('live-normal-small', LIVE_NORMAL, ESP8266),
  'live-show': liveSketch('live-show', LIVE_SHOW, ESP32),
  'live-show-small': liveSketch('live-show-small', LIVE_SHOW, ESP8266),
  'live-player': liveSketch('live-player', LIVE_PLAYER, ESP32),
  'live-show-output': outputSketch('live-show-output', LIVE_SHOW),
  'live-player-output': outputSketch('live-player-output', LIVE_PLAYER),
  starter: await starterSketch('web-remote'),
  'starter-show': await starterSketch('web-remote-show'),
}

const outDir = resolve(process.argv[2] ?? 'artifacts/web-remote-compile')
mkdirSync(outDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, source] of Object.entries(sketches)) {
  // Every control reaches the firmware, or the compile would prove less than it says.
  const missing = name.startsWith('list-') ? controls.filter((control) => !source.includes(`// ${control.label}\n`)) : []
  if (!source.includes('_wrPage_') || missing.length > 0) throw new Error(`${name}.ino is missing controls`)
  writeFileSync(resolve(outDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
  console.log(`${name}.ino  ${manifest[name].bytes} bytes${pages[name] ? `, page ${pages[name]} bytes` : ''}`)
}
writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
