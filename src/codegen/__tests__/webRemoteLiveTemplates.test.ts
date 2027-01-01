import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { boardPartition } from '../../build/boardPartition'
import type { DisplayDocument, DisplayWidget } from '../../state/displays/displayDocument'
import { normalizeDisplayDocument } from '../../state/displays/displayDocument'
import { createPhoneDocument } from '../../state/displays/phoneDocument'
import { syncDisplayNodesInContent } from '../../state/displayNodeSync'
import type { GroupRegistry } from '../../state/evaluator/types'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { firstUseBeforeDeclaration, undeclaredPlayerNames } from '../../test-utils/emittedDeclarations'
import { hasHostGpp, runHostCpp, WEB_REMOTE_HOST_CPP } from '../../test-utils/hostCpp'
import { buildShowPlayerForMeasurement } from '../../utils/showUpload'
import { generateCpp } from '../cppGenerator'
import { generateShowSketch } from '../showGenerator'

/*
 * The live items of a phone page in the sketches that are put together from a
 * template: a Pattern Slideshow, a Music Player with each of its sources, and
 * a Performance Generator's player. What each keeps, where in its loop, what
 * it emits for that and nothing more, and that the phone is sent the same as
 * by a normal sketch.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
  { id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle } as StudioEdge)
const into = (widgetId: string) => `widget:${widgetId}:value`

type Widget = Pick<DisplayWidget, 'id' | 'type'> & Partial<DisplayWidget>
const design = (...widgets: Widget[]): DisplayDocument => normalizeDisplayDocument({
  ...createPhoneDocument('page', []),
  widgets: widgets.map((widget, index) => ({
    label: widget.id, properties: {}, bounds: { x: 0, y: index * 48, width: 200, height: 48 }, ...widget,
  })),
})!

const pattern = { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] }
const groups = { a: pattern, b: pattern } as unknown as GroupRegistry

const PLAYER_PARTS = () => [node('sd', 'SDCard'), node('amp', 'Amplifier')]
const ENGINES = {
  show: () => [node('engine', 'PatternSlideshow')],
  player: () => [node('engine', 'PatternMaster'), ...PLAYER_PARTS()],
  bluetooth: () => [node('engine', 'PatternMaster', { musicSource: 'Bluetooth' }), ...PLAYER_PARTS()],
  radio: () => [node('engine', 'PatternMaster', { musicSource: 'Internet Radio' }), ...PLAYER_PARTS()],
  performance: () => [node('engine', 'PerformanceGenerator'), ...PLAYER_PARTS()],
}
type Engine = keyof typeof ENGINES
const PLAYERS = ['player', 'bluetooth', 'radio', 'performance'] as const
const BUILDS = ['show', ...PLAYERS] as const

interface Parts { parts?: StudioNode[]; wires?: StudioEdge[]; out?: Record<string, unknown>; patterns?: string[] }

/** The sketch an engine builds around a remote with this page, projected as the store projects it. */
function sketch(engine: Engine, document: DisplayDocument, { parts = [], wires = [], out = {}, patterns = ['a', 'b'] }: Parts = {}): string {
  const displayDocuments = { page: document }
  const { nodes, edges } = syncDisplayNodesInContent({
    nodes: [
      node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('set', 'PatternCollection', { patternIds: patterns }), ...ENGINES[engine](),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27, ...out }), node('r', 'WebRemoteInput', { displayId: 'page' }), ...parts,
    ],
    edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), ...wires],
  }, displayDocuments)
  return built(engine, nodes, edges, displayDocuments)
}
const built = (engine: Engine, nodes: StudioNode[], edges: StudioEdge[], displayDocuments: Record<string, DisplayDocument>): string => (
  engine === 'show'
    ? generateShowSketch(nodes, edges, groups, { displayDocuments, patternNames: { engine: ['Aurora', 'Ember'] } })
    : buildShowPlayerForMeasurement(nodes, edges, groups, 'esp32:esp32:esp32', false, '', { displayDocuments })!)

const SLIDER: Widget = { id: 'level', type: 'Slider' }
const READOUT: Widget = { id: 'temp', type: 'Numeric Readout' }
const BROWSER: Widget = { id: 'now', type: 'Pattern Browser' }
const bound = (id: string, field: string, type: DisplayWidget['type'] = 'Numeric Readout'): Widget => ({ id, type, properties: { source: field } })
const TITLE = bound('title', 'title', 'Text')
const math = () => node('math', 'Math', { mathOp: 'multiply', b: 2 })
const LEVEL = [edge('r', 'remote:level', 'out', 'brightness')]
const DISPLAY = edge('engine', 'display', 'r', 'display')
const DOUBLED = [...LEVEL, edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'r', into('temp'))]

const STORE = '  // Web Remote: what its page shows, stored for the next request.\n'
const loopOf = (cpp: string) => cpp.slice(cpp.indexOf('\nvoid loop() {') + 1)
/** The lines of the last store in loop(). */
const storeOf = (cpp: string) => {
  const loop = loopOf(cpp)
  const from = loop.lastIndexOf(STORE)
  return loop.slice(from, loop.indexOf('\n  }\n', from) + 5)
}
const stores = (cpp: string) => cpp.split(STORE).length - 1
/** The remote's file-scope block: its page, state, store and reply. */
const remoteBlock = (cpp: string) => {
  const from = cpp.indexOf('static const char _wrPage_r[] PROGMEM')
  return cpp.slice(from, cpp.indexOf('\n}', cpp.indexOf('static void _wrSendState_r(')) + 2)
}
/** How many braces are open at a place in loop(): one is loop() itself. */
const depthAt = (loop: string, at: number) => {
  const code = loop.slice(0, at).replace(/\/\/.*$/gm, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'/g, '""')
  return code.split('{').length - code.split('}').length
}

describe.each(BUILDS)('a phone page in a %s sketch', (engine) => {
  const page = design(SLIDER, READOUT, BROWSER)
  const wired = { parts: [math()], wires: [...DOUBLED, DISPLAY] }

  it('stores live values after the show’s LED output', () => {
    const cpp = sketch(engine, page, wired)
    const loop = loopOf(cpp)
    const last = loop.lastIndexOf(STORE)
    expect(last).toBeGreaterThan(loop.lastIndexOf('FastLED.show();'))
    expect(loop.lastIndexOf('FastLED.show();')).toBeGreaterThan(0)
    expect(depthAt(loop, last)).toBe(1)
    expect(loop.slice(last)).toContain('_wrLive_r[0] = (float)(n_math_result);')
    expect(firstUseBeforeDeclaration(cpp)).toEqual([])
    expect(loop.indexOf('_wrServer_r.handleClient();')).toBeLessThan(last)
  })

  it('stores before every early end of loop() that comes after the server', () => {
    const cpp = sketch(engine, page, wired)
    const loop = loopOf(cpp)
    const body = loop.slice(0, loop.indexOf('\n}\n'))
    const early = [...body.matchAll(/^ *(?:if \(.*\) )?return;/gm)].map(({ index }) => index!)
      .filter((index) => index > body.indexOf('_wrServer_r.handleClient();') && !/\]\(.*\)[^\n]*\{[^}]*$/.test(body.slice(0, index)))
    for (const index of early) {
      const block = body.slice(body.lastIndexOf('startPlayback();', index), index)
      expect(block).toContain(STORE)
    }
    expect(early).toHaveLength(engine === 'player' || engine === 'performance' ? 1 : 0)
    expect(stores(cpp)).toBe(early.length + 1)
  })

  it('has every name its store reads, ahead of loop()', () => {
    const cpp = sketch(engine, design(SLIDER, READOUT, BROWSER, TITLE, bound('at', 'elapsed', 'Timecode'), bound('bar', 'progress', 'Progress')), wired)
    const names = new Set([...storeOf(cpp).matchAll(/\b(_sel_\w+|_patNameStr_\w+|song\w+|showPatternIndex|PATTERN_COUNT|_wrLive\w*)\b/g)].map(([name]) => name))
    expect(names.size).toBeGreaterThan(3)
    const before = cpp.slice(0, cpp.indexOf('\nvoid loop() {'))
    for (const name of names) expect(before, name).toMatch(new RegExp(`(?:^|\\n)(?:#define|static [^\\n;=]*?)[ *]${name}\\b`))
  })

  it('stores with a HUB75 panel, and with a single pattern', () => {
    const panel = sketch(engine, page, { ...wired, out: { form: 'hub75', chipset: 'HUB75', width: 64, height: 32 } })
    const loop = loopOf(panel)
    expect(loop).not.toMatch(/^\s*FastLED\.show\(\);/m)
    expect(depthAt(loop, loop.lastIndexOf(STORE))).toBe(1)
    expect(loop.lastIndexOf(STORE)).toBeGreaterThan(loop.lastIndexOf('dma_display->'))
    const one = sketch(engine, page, { ...wired, patterns: ['a'] })
    expect(stores(one)).toBe(stores(sketch(engine, page, wired)))
    expect(firstUseBeforeDeclaration(one)).toEqual([])
  })

  it('serves the same page and reply as a normal sketch', () => {
    const same = design(SLIDER, READOUT, bound('leds', 'ledCount'), bound('lit', 'lit', 'Status Indicator'), { id: 'free', type: 'Progress' })
    const wires = [...DOUBLED, edge('out', 'display', 'r', 'display')]
    const displayDocuments = { page: same }
    const normal = syncDisplayNodesInContent({
      nodes: [node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('fill', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }), node('r', 'WebRemoteInput', { displayId: 'page' }), math()],
      edges: [edge('fill', 'frame', 'out', 'frame'), ...wires],
    }, displayDocuments)
    const block = remoteBlock(generateCpp(normal.nodes, normal.edges, {}, { displayDocuments }))
    expect(block).toContain('_wrJsonNumber_r(body, _wrLive_r[2]);')
    expect(remoteBlock(sketch(engine, same, { parts: [math()], wires }))).toBe(block)
  })

  it('emits nothing for a page that shows only a clock or a control', () => {
    const clock = sketch(engine, design(SLIDER, bound('time', 'time', 'Text')), { parts: [node('rtc', 'RTCInput')], wires: [...LEVEL, edge('rtc', 'display', 'r', 'display')] })
    expect(clock).toContain('_wrSetLive_r(_wrLiveText_r_0, _rtcClockText(n_rtc_dateTime));')
    const value = sketch(engine, design(SLIDER, READOUT), { parts: [math()], wires: DOUBLED })
    expect(value).toContain('_wrLive_r[0] = ')
    for (const cpp of [clock, value]) {
      for (const absent of ['_patName', 'PatternSel', 'songTitle', 'songElapsedSec', 'songPoll', 'showPatternIndex']) expect(cpp, absent).not.toContain(absent)
    }
  })

  it('takes no table for what another board answers', () => {
    const fields = design(SLIDER, BROWSER, TITLE)
    const displayDocuments = { page: fields }
    const content = syncDisplayNodesInContent({
      nodes: [
        node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('board-2', 'Board'), node('set', 'PatternCollection', { patternIds: ['a', 'b'] }), ...ENGINES[engine](),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }), node('r', 'WebRemoteInput', { displayId: 'page' }),
        node('far', 'PatternSlideshow', { boardId: 'board-2' }), node('set2', 'PatternCollection', { patternIds: ['a'], boardId: 'board-2' }),
        node('out2', 'MatrixOutput', { boardId: 'board-2' }),
      ],
      edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), ...LEVEL,
        edge('set2', 'patternset', 'far', 'patternset'), edge('far', 'frame', 'out2', 'frame'), edge('far', 'display', 'r', 'display')],
    }, displayDocuments)
    const here = boardPartition(content.nodes, content.edges, 'board-root')
    const cpp = built(engine, here.nodes, here.edges, displayDocuments)
    expect(stores(cpp)).toBeGreaterThan(0)
    for (const absent of ['_patName', 'PatternSel', 'songTitle']) expect(cpp, absent).not.toContain(absent)
  })
})

describe('what a show emits for its own pattern', () => {
  const wires = [...LEVEL, DISPLAY]
  it('names it from the name table', () => {
    const cpp = sketch('show', design(SLIDER, BROWSER), { wires })
    expect(loopOf(cpp)).toContain('    if ((float)(((float)PATTERN_COUNT)) >= 1.0f) _wrSetLive_r(_wrLiveText_r_0, _patNameStr_show(_sel_show.active)); else')
    for (const name of ['Aurora', 'Ember']) expect(cpp).toContain(`"${name}"`)
  })

  it('takes its place and count without names or a cursor', () => {
    const cpp = sketch('show', design(SLIDER, bound('place', 'patternIndex'), bound('of', 'patternCount')), { wires })
    expect(loopOf(cpp)).toContain('  showPatternIndex = transitioning ? nxt : cur;')
    expect(loopOf(cpp)).toContain('_wrLive_r[0] = (float)(((float)(showPatternIndex + 1)));')
    for (const absent of ['_patName', 'PatternSel', 'Aurora']) expect(cpp, absent).not.toContain(absent)
    const count = sketch('show', design(SLIDER, bound('of', 'patternCount')), { wires })
    expect(count).toContain('_wrLive_r[0] = (float)(((float)PATTERN_COUNT));')
    expect(count).not.toContain('showPatternIndex')
  })
})

describe.each(PLAYERS)('what a %s emits for its own song and pattern', (engine) => {
  const wires = [...LEVEL, DISPLAY]
  it('reads the song without pattern names', () => {
    const cpp = sketch(engine, design(SLIDER, TITLE, bound('at', 'elapsed', 'Timecode'), bound('bar', 'progress', 'Progress'), bound('vol', 'volume')), { wires })
    const loop = loopOf(cpp)
    expect(loop).toContain('    _wrSetLive_r(_wrLiveText_r_0, songTitle);')
    expect(loop).toContain('_wrLive_r[0] = (float)(songElapsedSec());')
    expect(loop).toContain('_wrLive_r[1] = (float)(songProgress());')
    expect(cpp).toContain('static char songTitle[SONG_FIELD_BYTES]')
    expect(loop.includes('songPoll();')).toBe(engine === 'bluetooth' || engine === 'radio')
    expect(cpp.includes('songResetFromFile(')).toBe(engine === 'player' || engine === 'performance')
    for (const absent of ['_patName', 'PatternSel']) expect(cpp, absent).not.toContain(absent)
  })

  it('reads the pattern without the song', () => {
    const cpp = sketch(engine, design(SLIDER, BROWSER), { wires })
    expect(loopOf(cpp)).toContain('_wrSetLive_r(_wrLiveText_r_0, _patNameStr_player(_sel_player.active));')
    expect(cpp).toContain('_selBegin(_sel_player);')
    expect(loopOf(cpp)).toContain('_selSetActive(_sel_player, PATTERN_COUNT,')
    for (const absent of ['songTitle', 'songPoll']) expect(cpp, absent).not.toContain(absent)
    // The volume is asked of the audio library, not of the song block.
    const volume = sketch(engine, design(SLIDER, bound('vol', 'volume')), { wires })
    expect(volume).toContain('_wrLive_r[0] = (float)((PLAYER_MAX_VOLUME ? audio.getVolume()')
    for (const absent of ['songTitle', 'songPoll', 'songReset', '_songSet', '_patName', 'PatternSel']) expect(volume, absent).not.toContain(absent)
    const place = sketch(engine, design(SLIDER, bound('place', 'patternIndex')), { wires })
    expect(place).toContain('_wrLive_r[0] = (float)(((float)(_sel_player.active + 1)));')
    expect(place).not.toContain('_patName')
  })
})

/** A panel's design, and the panel that shows it. */
const glassOf = (...widgets: Widget[]) => ({ ...design(...widgets), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument)
const glassPanel = (properties: Record<string, unknown> = {}) => (
  node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass', ...properties }))

describe.each(PLAYERS)('a %s that is asked for its volume alone', (engine) => {
  /** The sketch of this board when one thing reads these fields: a page, a panel, or a panel on another board. */
  const readBy = (reader: 'page' | 'panel' | 'link', ...widgets: Widget[]) => {
    const documents: Record<string, DisplayDocument> = reader === 'page' ? { page: design(SLIDER, ...widgets) } : { glass: glassOf(...widgets) }
    const content = syncDisplayNodesInContent({
      nodes: [
        node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('set', 'PatternCollection', { patternIds: ['a', 'b'] }), ...ENGINES[engine](),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }),
        ...(reader === 'page' ? [node('r', 'WebRemoteInput', { displayId: 'page' })] : [glassPanel(reader === 'link' ? { boardId: 'board-2' } : {})]),
        ...(reader === 'link' ? [node('board-2', 'Board')] : []),
      ],
      edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'),
        ...(reader === 'page' ? [...LEVEL, DISPLAY] : [edge('engine', 'display', 'tft', 'display')])],
    }, documents)
    const here = boardPartition(content.nodes, content.edges, 'board-root')
    return built(engine, here.nodes, here.edges, documents)
  }

  it.each(['page', 'panel', 'link'] as const)('declares what a %s reads, and no song code', (reader) => {
    const cpp = readBy(reader, bound('vol', 'volume'))
    expect(loopOf(cpp)).toContain('audio.getVolume()')
    expect(undeclaredPlayerNames(cpp)).toEqual([])
    expect(cpp).not.toMatch(/\b(?:song(?!Clock)[A-Z]|_songSet|_btMetadata|_btTitle|_radioSong)/)
  })

  it.each(['page', 'panel', 'link'] as const)('declares what a %s reads of the song, and no volume', (reader) => {
    const cpp = readBy(reader, TITLE)
    expect(loopOf(cpp)).toContain('songTitle')
    expect(undeclaredPlayerNames(cpp)).toEqual([])
    expect(cpp).not.toContain('getVolume')
  })
})

describe.each(BUILDS)('what an LED output says of itself in a %s sketch', (engine) => {
  const readings = [bound('dim', 'brightness'), bound('pct', 'level'), bound('lit', 'lit', 'Status Indicator')]
  const page = design(SLIDER, { id: 'on', type: 'Toggle' }, ...readings)
  const LEVEL_CPP = 'fminf(fmaxf(n_r_remote_level, 0.0f), 1.0f)'
  const ENABLED = edge('r', 'remote:on', 'out', 'enabled')
  const parts = [node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'LED Status' })]
  const shown = [edge('out', 'display', 'r', 'display'), edge('out', 'display', 'tft', 'display')]
  const stored = (cpp: string) => [...storeOf(cpp).matchAll(/_wrLive_r\[\d\] = (.*);/g)].map(([, expression]) => expression)
  /** The same output and wires in a sketch with no show in it. */
  const normal = (wires: StudioEdge[], out: Record<string, unknown>) => {
    const displayDocuments = { page }
    const content = syncDisplayNodesInContent({
      nodes: [node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('fill', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27, ...out }), node('r', 'WebRemoteInput', { displayId: 'page' }), ...parts],
      edges: [edge('fill', 'frame', 'out', 'frame'), ...wires],
    }, displayDocuments)
    return generateCpp(content.nodes, content.edges, {}, { displayDocuments })
  }

  it.each([
    ['wired', [...LEVEL, ENABLED], {}, LEVEL_CPP, 'n_r_remote_on'],
    ['wired over its fields', [...LEVEL, ENABLED], { outputBrightness: 0.3, enabled: false }, LEVEL_CPP, 'n_r_remote_on'],
    ['dimmed by its field, with Enabled wired', [ENABLED], { outputBrightness: 0.4 }, '0.400f', 'n_r_remote_on'],
    ['switched off by its field, with Brightness wired', LEVEL, { enabled: false }, LEVEL_CPP, 'false'],
  ] as const)('matches a normal sketch when %s', (_, wired, out, level, lit) => {
    const wires = [...wired, ...shown]
    const cpp = sketch(engine, page, { parts, wires, out })
    const plain = normal(wires, out)
    const brightness = `constrain((float)(${level}), 0.0f, 1.0f)`
    expect(stored(cpp)).toEqual([`(float)(${brightness})`, `(float)(((float)lroundf(${brightness} * 100.0f)))`, lit === 'false' ? '0.0f' : `(${lit}) ? 1.0f : 0.0f`])
    expect(stored(cpp)).toEqual(stored(plain))
    expect(firstUseBeforeDeclaration(cpp)).toEqual([])
    // The fixed LED Status screen reads the same pair.
    const panel = (text: string) => [...new Set(loopOf(text).split('\n').filter((line) => /bool _tftLit_|snprintf\(_tftLevel_/.test(line)).map((line) => line.trim()))]
    expect(panel(cpp).join('\n')).toContain(level)
    // A normal sketch folds a constant `false` away, and some players keep its line.
    expect(panel(cpp)).toEqual(expect.arrayContaining(panel(plain)))
  })

  it('reads them on a custom panel', () => {
    const documents = { page: design(SLIDER, { id: 'on', type: 'Toggle' }), glass: glassOf(...readings) }
    const content = syncDisplayNodesInContent({
      nodes: [node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('set', 'PatternCollection', { patternIds: ['a', 'b'] }), ...ENGINES[engine](),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }), node('r', 'WebRemoteInput', { displayId: 'page' }), glassPanel()],
      edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'), ...LEVEL, ENABLED, edge('out', 'display', 'tft', 'display')],
    }, documents)
    const loop = loopOf(built(engine, content.nodes, content.edges, documents))
    expect(loop).toContain(`constrain((float)(${LEVEL_CPP}), 0.0f, 1.0f)`)
    expect(loop).toMatch(/_cd\w+\([^\n]*n_r_remote_on/)
    expect(loop).not.toContain('constrain((float)(1.0f)')
  })
})

describe('a page that shows an engine the sketch does not run', () => {
  const second = [node('other', 'PatternSlideshow'), node('out2', 'MatrixOutput', { width: 8, height: 8, dataPin: 26 })]
  const wires = [...LEVEL, edge('set', 'patternset', 'other', 'patternset'), edge('other', 'frame', 'out2', 'frame'), edge('other', 'display', 'r', 'display')]
  it('sends no reading from a player, and emits nothing for one', () => {
    const cpp = sketch('player', design(SLIDER, BROWSER), { parts: second, wires })
    expect(stores(cpp)).toBe(0)
    for (const absent of ['_patName', '_sel_player', 'songTitle']) expect(cpp, absent).not.toContain(absent)
  })

  it('emits none of the sketch’s own pattern names or song for a panel', () => {
    const glass = { ...design(BROWSER), displayId: 'glass', surface: undefined, designSize: { width: 240, height: 320 } } as DisplayDocument
    const panel = node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'glass' })
    const documents = { glass }
    const content = (source: string) => syncDisplayNodesInContent({
      nodes: [node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('set', 'PatternCollection', { patternIds: ['a', 'b'] }),
        ...ENGINES.player(), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }), ...second, panel],
      edges: [edge('set', 'patternset', 'engine', 'patternset'), edge('engine', 'frame', 'out', 'frame'),
        edge('set', 'patternset', 'other', 'patternset'), edge('other', 'frame', 'out2', 'frame'), edge(source, 'display', 'tft', 'display')],
    }, documents)
    const [own, other] = ['engine', 'other'].map((source) => {
      const { nodes, edges } = content(source)
      return built('player', nodes, edges, documents)
    })
    expect(own).toContain('_patNameStr_player(_sel_player.active)')
    for (const absent of ['_patName', '_sel_player']) expect(other, absent).not.toContain(absent)
    // A panel that shows no song needs no song block.
    for (const cpp of [own, other]) expect(cpp).not.toMatch(/\b(?:song(?!Clock)[A-Z]|_songSet)/)
  })
})

describe('a sketch with no live items', () => {
  const sha = (text: string) => createHash('sha256').update(text).digest('hex')
  // Hashed before shows and players stored live values.
  it.each([
    ['show', '0bc7089e31746354f20ffad5155f8c1a5934206075760d3080e21c7ba2594002'],
    ['player', 'ecde990eca847b4cff427e61aa02029010192b07d5e4bc44093bcc42f0719fb1'],
  ] as const)('leaves a %s with no live items unchanged', (engine, hash) => {
    expect(sha(sketch(engine, design(SLIDER, { id: 'words', type: 'Text' }), { wires: LEVEL }))).toBe(hash)
  })

  it.each(BUILDS)('stores nothing in a %s for an item nothing feeds', (engine) => {
    expect(stores(sketch(engine, design(SLIDER, READOUT), { wires: LEVEL }))).toBe(0)
  })
})

describe.skipIf(!hasHostGpp)('the reply of a template’s own readings, on the host', () => {
  /** The phone's answers: before the first store, and after it. */
  function replies(cpp: string, held: string): Record<string, unknown>[] {
    return runHostCpp([
      WEB_REMOTE_HOST_CPP, held, remoteBlock(cpp), `static void store() {\n${storeOf(cpp)}}`,
      'int main() { _wrSendState_r(); store(); _wrSendState_r(); }', '',
    ].join('\n')).map((line) => JSON.parse(line) as Record<string, unknown>)
  }

  it('answers with the pattern in a show, and the song and pattern in a player', () => {
    const wires = [...LEVEL, DISPLAY]
    const show = replies(sketch('show', design(SLIDER, BROWSER, bound('of', 'patternCount')), { wires }), `
#define PATTERN_COUNT 2
static uint8_t showPatternIndex = 1;
static struct { uint16_t active; } _sel_show = { 1 };
static const char *_patNameStr_show(uint16_t index) { return index == 1 ? "Ember" : "Aurora"; }`)
    expect(show.map(({ l }) => l)).toEqual([[null, null], [['Ember', 2, 2], 2]])
    const player = replies(sketch('player', design(SLIDER, BROWSER, TITLE, bound('at', 'elapsed', 'Timecode'), bound('bar', 'progress', 'Progress')), { wires }), `
#define PATTERN_COUNT 2
static struct { uint16_t active; } _sel_player = { 0 };
static const char *_patNameStr_player(uint16_t index) { return index == 1 ? "Ember" : "Aurora"; }
static char songTitle[64] = "Night \\"Drive\\"";
static float songElapsedSec() { return 61.0f; }
static float songProgress() { return 0.25f; }`)
    expect(player.map(({ l }) => l)).toEqual([[null, null, null, null], [['Aurora', 1, 2], 'Night "Drive"', 61, 0.25]])
  }, 60_000)
})
