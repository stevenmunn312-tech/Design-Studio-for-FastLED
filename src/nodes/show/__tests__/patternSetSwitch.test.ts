import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraph, getPatternShowSelection } from '../../../state/graphEvaluator'
import { clearInstanceStateByPrefix } from '../../../state/evaluator/memory'
import { generateShowSketch } from '../../../codegen/showGenerator'
import { resolveBuildMode } from '../../../state/upload/buildMode'
import { patternSetSources, unbuiltCollectionIds } from '../../../state/patterns/patternSets'
import { showEngineIssues } from '../../../utils/showControlValidation'
import { findPatternCountErrors, validateGraph } from '../../../utils/validateGraph'
import { codeGlobalValidationIssues } from '../../../utils/codeGlobalValidation'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import type { GroupRegistry } from '../../../state/evaluator/types'

// Pattern Set Switch: one slideshow, two collections, one Select wire. The
// preview and the sketch have to agree on what a set change does.

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const solid = (r: number, extra: StudioNode[] = []) => ({
  nodes: [node('fill', 'SolidColor', { r, g: 0, b: 0 }), node('end', 'GroupOutput'), ...extra],
  edges: [edge('fill', 'frame', 'end', 'frame')],
})
const groups = {
  a0: solid(10), a1: solid(20), a2: solid(30), b0: solid(110), b1: solid(120),
  listening: solid(200, [node('audio', 'Audio'), node('fft', 'FFTAnalyzer')]),
} as unknown as GroupRegistry
groups.listening.edges.push(edge('audio', 'audio', 'fft', 'audio'))

interface Options {
  a?: string[]
  b?: string[]
  show?: Record<string, unknown>
  wired?: boolean
  select?: boolean
  aProps?: Record<string, unknown>
  extra?: StudioNode[]
  extraEdges?: StudioEdge[]
}
function graph({ a = ['a0', 'a1', 'a2'], b = ['b0', 'b1'], show = {}, wired = true, select = false, aProps = {}, extra = [], extraEdges = [] }: Options = {}) {
  const nodes = [
    node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
    node('ca', 'PatternCollection', { patternIds: a, ...aProps }), node('cb', 'PatternCollection', { patternIds: b }),
    node('sets', 'PatternSetSwitch', { select }),
    node('show', 'PatternSlideshow', { order: 'Sequential', minTime: 4, maxTime: 4, transitionSec: 1, ...show }),
    node('out', 'MatrixOutput', { width: 4, height: 4, dataPin: 5, outputGamma: 1 }),
    ...(wired ? [node('button', 'ButtonBank', { buttons: singleButtonRow(6) }), node('toggle', 'Trigger', { triggerOp: 'toggle' })] : []),
    ...extra,
  ]
  const edges = [
    edge('ca', 'patternset', 'sets', 'a'), edge('cb', 'patternset', 'sets', 'b'),
    edge('sets', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
    ...(wired ? [edge('button', FIRST_BUTTON_HANDLE, 'toggle', 'trigger'), edge('toggle', 'out', 'sets', 'select')] : []),
    ...extraEdges,
  ]
  return { nodes, edges }
}

/** The same graph with Select driven by a Not the test can flip. */
function preview(options: Options = {}) {
  const { nodes, edges } = graph(options)
  const outputOf = (type: string) => NODE_LIBRARY.find((entry) => entry.type === type)!.outputs[0].id
  const flip = node('toggle', 'Not')
  const play = nodes.map((entry) => (entry.id === 'toggle' ? flip : entry))
  const live = edges.filter((entry) => entry.target !== 'toggle')
    .map((entry) => (entry.source === 'toggle' ? { ...entry, sourceHandle: outputOf('Not') } : entry))
  const high = node('high', 'Compare', { a: 1, b: 0 })
  return (seconds: number, playB: boolean) => {
    // Not(true) is A, and an unwired Not is B.
    const frame = evaluateGraph([...play, high], playB ? live : [...live, edge('high', outputOf('Compare'), 'toggle', 'x')],
      seconds * 60, 4, 4, groups)
    return { red: frame?.[0][0].r ?? -1, ...getPatternShowSelection('show')! }
  }
}

beforeEach(() => clearInstanceStateByPrefix(''))

describe('patternSetSources', () => {
  it('lists A then B while the switch is live, and the chosen side when it is not', () => {
    const live = graph()
    expect(patternSetSources(live.nodes, live.edges, 'show').sets).toEqual({ switchId: 'sets', start: [0, 3], count: [3, 2] })
    const fixed = graph({ wired: false, select: true })
    const sources = patternSetSources(fixed.nodes, fixed.edges, 'show')
    expect(sources.sets).toBeNull()
    expect(sources.collections.map((entry) => entry.id)).toEqual(['cb'])
    expect([...unbuiltCollectionIds(fixed.nodes, fixed.edges)]).toEqual(['ca'])
    expect(unbuiltCollectionIds(live.nodes, live.edges).size).toBe(0)
  })

  it('falls back to the side that holds patterns', () => {
    const { nodes, edges } = graph({ b: [], select: true })
    const sources = patternSetSources(nodes, edges, 'show')
    expect(sources.sets).toBeNull()
    expect(sources.collections.map((entry) => entry.id)).toEqual(['ca'])
  })
})

describe('Pattern Set Switch in the preview', () => {
  it('opens on A, blends into B, stays inside it, and returns to where A was left', () => {
    const at = preview()
    expect(at(0, false).red).toBe(10)
    at(4, false); at(5, false)
    expect(at(5.1, false)).toMatchObject({ red: 20, currentIndex: 1, transitioning: false })
    expect(at(5.2, true)).toMatchObject({ transitioning: true, currentIndex: 1, nextIndex: 3 })
    const middle = at(5.7, true).red
    expect(middle).toBeGreaterThan(20)
    expect(middle).toBeLessThan(110)
    at(6.2, true)
    expect(at(6.3, true)).toMatchObject({ red: 110, currentIndex: 3 })
    at(10.3, true); at(11.4, true)
    expect(at(11.5, true).currentIndex).toBe(4)
    at(15.6, true); at(16.7, true)
    expect(at(16.8, true).currentIndex).toBe(3)
    at(17, false); at(18.1, false)
    expect(at(18.2, false)).toMatchObject({ red: 20, currentIndex: 1 })
  })

  it('cuts when the switch moves mid-transition', () => {
    const at = preview()
    at(0, false)
    expect(at(1, true).transitioning).toBe(true)
    expect(at(1.3, false)).toMatchObject({ transitioning: false, currentIndex: 0, red: 10 })
  })

  it('opens on B when Select is already on', () => {
    expect(preview()(0, true)).toMatchObject({ currentIndex: 3, red: 110 })
  })

  it('keeps a shared pattern in the set that is playing', () => {
    const at = preview({ a: ['a0', 'a1'], b: ['a0', 'b0'] })
    at(0, false)
    expect(at(0.1, true)).toMatchObject({ currentIndex: 2, transitioning: false, red: 10 })
    at(4.2, true); at(5.3, true)
    expect(at(5.4, true)).toMatchObject({ currentIndex: 3, red: 110 })
  })

  it('fades only the patterns that listen when the room is quiet', () => {
    const audio = { extra: [node('mic', 'MicInput'), node('audio', 'Audio')], extraEdges: [edge('audio', 'audio', 'show', 'audio')] }
    const at = preview({ a: ['a0'], b: ['listening'], show: { audioReactive: true, transitionSec: 0 }, ...audio })
    at(0, false)
    for (let t = 0.5; t <= 10; t += 0.5) at(t, false)
    expect(at(10.1, false).red).toBe(10)
    for (let t = 10.5; t <= 20; t += 0.5) at(t, true)
    expect(at(20.1, true).red).toBe(0)
  })
})

describe('Pattern Set Switch in the sketch', () => {
  it('builds the show and picks inside the set in play', () => {
    const { nodes, edges } = graph()
    expect(resolveBuildMode(nodes, edges).mode).toBe('show')
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino).toContain('const uint8_t SET_FIRST[2] = { 0, 3 };')
    expect(ino).toContain('const uint8_t SET_COUNT[2] = { 3, 2 };')
    expect(ino).toContain('const uint8_t setWanted = n_toggle_out ? 1 : 0;')
    expect(ino).toContain('(uint8_t)(cur - SET_FIRST[showSet])')
    expect(ino).not.toContain('SLOT_PATTERN')
    expect(ino).not.toContain('SLOT_LISTENS')
  })

  it('compiles a shared pattern once', () => {
    const { nodes, edges } = graph({ a: ['a0', 'a1'], b: ['a0', 'b0'] })
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino.match(/void render_p\d+\(uint32_t/g)).toHaveLength(3)
    expect(ino).toContain('case 2: render_p0(')
    expect(ino).toContain('const uint8_t SLOT_PATTERN[PATTERN_COUNT] = { 0, 1, 0, 2 };')
  })

  it('leaves out the switch and the other set when Select is unwired', () => {
    const { nodes, edges } = graph({ wired: false, select: true })
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino).toContain('#define PATTERN_COUNT 2')
    expect(ino).not.toContain('showSet')
  })

  it('offsets weighted picks and button steps into the set', () => {
    const { nodes, edges } = graph({
      aProps: { patternWeights: { a0: 3 } }, show: { order: 'Random' },
      extra: [node('next', 'ButtonBank', { buttons: singleButtonRow(7) })],
      extraEdges: [edge('next', FIRST_BUTTON_HANDLE, 'show', 'patternNext')],
    })
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino).toContain('pgm_read_byte(&kPickWeight[SET_FIRST[showSet] + i])')
    expect(ino).toContain('const uint8_t n = SET_COUNT[showSet];')
    expect(ino).toContain('_selUpdate(_sel_show, SET_COUNT[showSet],')
  })

  it('emits no timed change when each set holds one pattern', () => {
    const { nodes, edges } = graph({ a: ['a0'], b: ['b0'] })
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino).not.toContain('now - phaseStart >= ')
    expect(ino).toContain('setWanted != showSet')
  })

  it('fades by slot when only one set listens', () => {
    const { nodes, edges } = graph({
      a: ['a0'], b: ['listening'], show: { audioReactive: true },
      extra: [node('mic', 'MicInput'), node('audio', 'Audio')], extraEdges: [edge('audio', 'audio', 'show', 'audio')],
    })
    const ino = generateShowSketch(nodes, edges, groups)
    expect(ino).toContain('SLOT_LISTENS[PATTERN_COUNT] PROGMEM = { 0, 1 };')
    expect(ino).toContain('* showListens)')
  })
})

describe('Pattern Set Switch checks', () => {
  it('passes a complete graph', () => {
    const { nodes, edges } = graph()
    expect(showEngineIssues(nodes, edges)).toEqual([])
    expect(validateGraph(nodes, edges, '', undefined, groups).errors).toEqual([])
  })

  it('refuses a Sequence and any other engine', () => {
    const sequence = graph({ show: { order: 'Sequence' } })
    expect(showEngineIssues(sequence.nodes, sequence.edges).map((issue) => issue.id)).toContain('sets-sequence')
    const player = graph()
    player.nodes.push(node('player', 'PatternMaster'))
    player.edges.push(edge('sets', 'patternset', 'player', 'patternset'))
    expect(showEngineIssues(player.nodes, player.edges).map((issue) => issue.id)).toContain('sets-engine')
    expect(patternSetSources(player.nodes, player.edges, 'player').collections).toEqual([])
  })

  it('names an empty side', () => {
    const { nodes, edges } = graph({ b: [] })
    expect(showEngineIssues(nodes, edges)).toMatchObject([{ id: 'sets-b-empty', severity: 'warning' }])
  })

  it('counts both sets against the pattern limit', () => {
    const many = (prefix: string) => Array.from({ length: 150 }, (_, index) => `${prefix}${index}`)
    const { nodes, edges } = graph({ a: many('x'), b: many('y') })
    expect(findPatternCountErrors(nodes, edges)).toHaveLength(1)
  })

  it('finds a Global name declared in both sets', () => {
    const clash = {
      one: { nodes: [node('code', 'Code', { globalCode: 'int phase = 0;', code: 'phase++;' }), node('end', 'GroupOutput')], edges: [edge('code', 'frame', 'end', 'frame')] },
      two: { nodes: [node('code2', 'Code', { globalCode: 'int phase = 5;', code: 'phase++;' }), node('end', 'GroupOutput')], edges: [edge('code2', 'frame', 'end', 'frame')] },
    } as unknown as GroupRegistry
    const live = graph({ a: ['one'], b: ['two'] })
    expect(codeGlobalValidationIssues(live.nodes, live.edges, clash)).toHaveLength(1)
  })
})
