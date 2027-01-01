// Manual pattern order: nothing but a control changes the pattern, in the
// preview, in both generated sketches and on the node.
import { beforeEach, describe, expect, it } from 'vitest'
import { singleButtonRow, FIRST_BUTTON_HANDLE } from '../../player/buttonBank'
import { evaluateGraph, resetEvaluatorState } from '../../graphEvaluator'
import { generateShowSketch } from '../../../codegen/showGenerator'
import { buildShowPlayer } from '../../../utils/showUpload'
import { showEngineIssues } from '../../../utils/showControlValidation'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY, showsDisabledProperties } from '../../nodeLibrary'
import type { GroupRegistry } from '../../graphEvaluator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { AUTO_CHANGE_TIMING } from '../patternSlideshow'
import { exposedNodeInputs } from '../../propertyInputs'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const IDS = ['a', 'b', 'c']
const GROUPS = Object.fromEntries(IDS.map((id, index) => [id, {
  nodes: [node('fill', 'SolidColor', { r: 0, g: 0, b: 60 * (index + 1) }), node('end', 'GroupOutput')],
  edges: [edge('fill', 'frame', 'end', 'frame')],
}])) as unknown as GroupRegistry

/** Everything that changes a pattern by itself, switched on. */
const PUSHY = { minTime: 1, maxTime: 1, transitionSec: 0, beatTransitions: true, energyPacing: true, dwellsAndBursts: true }

function graph(engine: 'PatternMaster' | 'PatternSlideshow', properties: Record<string, unknown> = {}, press: boolean | null = null, extra: StudioEdge[] = []) {
  return {
    nodes: [
      node('coll', 'PatternCollection', { patternIds: IDS, patternWeights: { a: 0 } }),
      node('show', engine, { order: 'Manual', ...PUSHY, ...properties }),
      node('pulse', 'Compare', { a: press ? 1 : 0, b: 0.5 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5, outputGamma: 1 }),
      ...(engine === 'PatternMaster' ? [node('sd', 'SDCard'), node('amp', 'Amplifier')] : []),
    ],
    edges: [
      edge('coll', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
      ...(press === null ? [] : [edge('pulse', 'result', 'show', 'patternNext')]), ...extra,
    ],
  }
}

describe.each(['PatternMaster', 'PatternSlideshow'] as const)('Manual order on %s', (engine) => {
  beforeEach(() => { resetEvaluatorState() })

  it('holds the first pattern until a press, then the one it lands on', () => {
    const blue = (seconds: number, press: boolean) => {
      const { nodes, edges } = graph(engine, {}, press)
      return evaluateGraph(nodes, edges, seconds * 60, 4, 4, GROUPS)![0][0].b
    }
    // The first, though its weight is 0, and long past every hold.
    for (let t = 0; t < 30; t++) expect(blue(t, false)).toBe(60)
    blue(30, true)
    expect(blue(30.1, false)).toBe(120)
    for (let t = 31; t < 60; t++) expect(blue(t, false)).toBe(120)
  })

  it('greys the timing it does not use, and keeps those rows on the node', () => {
    const definition = NODE_LIBRARY.find((entry) => entry.type === engine)!
    for (const key of AUTO_CHANGE_TIMING) {
      expect(definition.defaultProperties, key).toHaveProperty(key)
      expect(isPropertyEnabled(engine, key, { order: 'Manual', audioReactive: true }), key).toBe(false)
      expect(isPropertyEnabled(engine, key, { order: 'Random', audioReactive: true }), key).toBe(true)
      expect(showsDisabledProperties(engine, key), key).toBe(true)
    }
    expect(isPropertyEnabled(engine, 'transitionSec', { order: 'Manual' })).toBe(true)
  })

  it('draws Previous and Next Pattern, and folds them again in another order', () => {
    const drawn = (order: string, exposed?: string[], wired: string[] = []) =>
      exposedNodeInputs(engine, exposed, new Set(wired), { order }).map((port) => port.id)
        .filter((id) => id === 'patternPrevious' || id === 'patternNext')
    expect(drawn('Manual')).toEqual(['patternPrevious', 'patternNext'])
    expect(drawn('Manual', [])).toEqual(['patternPrevious', 'patternNext'])
    expect(drawn('Random')).toEqual([])
    expect(drawn('Random', [], ['patternNext'])).toEqual(['patternNext'])
  })

  it('warns when nothing can change the pattern', () => {
    const warned = (press: boolean | null, extra: StudioEdge[] = [], more: StudioNode[] = [], order = 'Manual') => {
      const { nodes, edges } = graph(engine, { order }, press, extra)
      return showEngineIssues([...nodes, ...more], edges).some((issue) => issue.id === 'show-manual-order')
    }
    expect(warned(null)).toBe(true)
    expect(warned(null, [], [], 'Random')).toBe(false)
    expect(warned(false)).toBe(false)
    // Player Controls counts only with a pattern row wired.
    const controls = node('controls', 'ControlMap')
    const bundle = edge('controls', 'controls', 'show', 'controls')
    expect(warned(null, [bundle, edge('pulse', 'result', 'controls', 'ledToggle')], [controls])).toBe(true)
    expect(warned(null, [bundle, edge('pulse', 'result', 'controls', 'patternPrevious')], [controls])).toBe(false)
  })
})

describe('Manual order in the sketch', () => {
  const button = node('button', 'ButtonBank', { buttons: singleButtonRow(4) })
  const next = edge('button', FIRST_BUTTON_HANDLE, 'show', 'patternNext')
  const wiredHold = edge('pulse', 'result', 'show', 'minTime')

  const sketch = (engine: 'PatternMaster' | 'PatternSlideshow', properties: Record<string, unknown>, wires: StudioEdge[]) => {
    const { nodes, edges } = graph(engine, properties, null, wires)
    return engine === 'PatternSlideshow'
      ? generateShowSketch([...nodes, button], edges, GROUPS)
      : buildShowPlayer([...nodes, button], edges, GROUPS, {
        patternSet: IDS, bakedAudio: false, genericPlayer: true, preferredTrack: '',
      })
  }

  it.each([0, 1.5])('steps a slideshow from the button alone (transition %s)', (transitionSec) => {
    const cpp = sketch('PatternSlideshow', { transitionSec, audioReactive: true }, [next, wiredHold])
    expect(cpp).toContain('_selUpdate(_sel_show')
    expect(cpp).toMatch(/static uint8_t\s+cur = 0/)
    for (const auto of ['minHold', 'paceHoldMs', 'beatEdge', 'patternPick(', 'n_pulse', 'random8(PATTERN_COUNT']) expect(cpp).not.toContain(auto)
    expect(cpp.includes('compositeTransition(')).toBe(transitionSec > 0)
  })

  it.each([0, 1.5])('steps a Music Player from the button alone (transition %s)', (transitionSec) => {
    const cpp = sketch('PatternMaster', { transitionSec }, [next, wiredHold])
    expect(cpp).toContain('// Manual order: only a control moves the cursor')
    expect(cpp).toContain('patternId = nextPattern;')
    for (const auto of ['minHold', 'rotatedAtMs', 'beatEdge', 'patternPick(', 'n_pulse', 'patternId = (uint8_t)random']) expect(cpp).not.toContain(auto)
    expect(cpp.includes('compositeTransition(')).toBe(transitionSec > 0)
  })

  it.each(['PatternMaster', 'PatternSlideshow'] as const)('compiles no transition into %s with nothing to step it', (engine) => {
    const cpp = sketch(engine, { transitionSec: 1.5 }, [])
    expect(cpp).not.toContain('compositeTransition(')
    expect(cpp).not.toContain('only a control moves the cursor')
  })
})
