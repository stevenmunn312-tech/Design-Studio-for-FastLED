import { describe, expect, it } from 'vitest'
import { sequenceRolesCpp, sequenceTableCpp } from '../player/patternSequenceCpp'
import { generateShowSketch } from '../showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { PatternStep } from '../../state/patterns/patternSequence'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'pattern',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as unknown as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const groups: GroupRegistry = {
  g0: { nodes: [node('a', 'SolidColor', { r: 0, g: 0, b: 255 }), node('go', 'GroupOutput')], edges: [edge('a', 'frame', 'go', 'frame')] },
  g1: { nodes: [node('b', 'Rainbow'), node('go', 'GroupOutput')], edges: [edge('b', 'frame', 'go', 'frame')] },
} as unknown as GroupRegistry

const step = (index: number): PatternStep => ({ index, hold: 1, transitionSec: 0, transition: 'cut' })

describe('sequence step table', () => {
  it('counts more than 255 steps without wrapping', () => {
    const steps = Array.from({ length: 300 }, (_, i) => step(i % 2))
    const table = sequenceTableCpp(steps)
    expect(table).toContain('static const uint16_t SEQ_COUNT = 300;')
    expect(table).not.toContain('uint8_t SEQ_COUNT')
  })

  it('walks the show sequence with a 16-bit step cursor', () => {
    const sequence = [
      { patternId: 'g0', hold: 4, transitionSec: 1, transition: 'crossfade' },
      { patternId: 'g1', hold: 4, transitionSec: 1, transition: 'crossfade' },
    ]
    const nodes = [
      node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }),
      node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1, order: 'Sequence', sequence }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    const sketch = generateShowSketch(nodes, [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')], groups)
    expect(sketch).toContain('static const uint16_t SEQ_COUNT = 2;')
    expect(sketch).toContain('static uint16_t seqStep = 0;')
    expect(sketch).toContain('seqStep = (uint16_t)(nextStep % SEQ_COUNT);')
    expect(sketch).toContain('seqStep = (uint16_t)((seqStep + 1) % SEQ_COUNT);')
    expect(sketch).not.toMatch(/uint8_t seqStep|\(uint8_t\)\(\(seqStep/)
  })
})

// A pattern whose red channel is its `speed` group input.
const speedPattern = () => ({
  nodes: [
    { ...node('gi', 'GroupInput', { paramId: 'speed', role: 'speed' }), data: {
      ...node('gi', 'GroupInput', { paramId: 'speed', role: 'speed' }).data,
      outputs: [{ id: 'out', label: 'Speed', dataType: 'float' }],
    } },
    node('m', 'Math', { mathOp: 'multiply', b: 100 }), node('sc', 'SolidColor', { r: 10, g: 0, b: 0 }), node('go', 'GroupOutput'),
  ],
  edges: [edge('gi', 'out', 'm', 'a'), edge('m', 'result', 'sc', 'r'), edge('sc', 'frame', 'go', 'frame')],
})

describe('sequence step values in the sketch', () => {
  const base = { hold: 4, transition: 'crossfade', transitionSec: 0 }

  it('emits nothing for a sequence that sets no input', () => {
    const roles = sequenceRolesCpp([{ ...base, index: 0 }], [])
    expect(roles.globals).toEqual([])
    expect(roles.service('now', '  ')).toEqual([])
  })

  it('holds a value from the step that sets it, NAN where a step leaves it', () => {
    const roles = sequenceRolesCpp([{ ...base, index: 0 }, { ...base, index: 1, speed: 2 }, { ...base, index: 0, speed: 0.5 }], ['speed'])
    expect(roles.globals).toContain('static const float seqRoleTo_speed[] PROGMEM = { NAN, 2.0f, 0.5f };')
    // The opening value is the one a full loop leaves behind.
    expect(roles.globals).toContain('static float seqRole_speed = 0.5f;')
    // No step ramps, so nothing remembers where a ramp began.
    expect(roles.globals.join('\n')).not.toMatch(/seqRoleFrom|seqRampMs/)
    expect(roles.service('now', '  ')).toEqual([
      '  { const float to = pgm_read_float(&seqRoleTo_speed[seqStep]); if (!isnan(to)) seqRole_speed = to; }',
    ])
  })

  it('ramps from the value the step began with', () => {
    const roles = sequenceRolesCpp([{ ...base, index: 0, speed: 0 }, { ...base, index: 1, speed: 2, rampSec: 1.5 }], ['speed'])
    expect(roles.globals).toContain('static const uint32_t seqRampMs[] PROGMEM = { 0, 1500 };')
    const service = roles.service('posMs', '').join('\n')
    expect(service).toContain('if (seqRoleStep != seqStep || seqRoleAt != seqAt) {')
    expect(service).toContain('seqRoleFrom_speed = seqRole_speed;')
    expect(service).toContain('const uint32_t seqRampAt = (uint32_t)(posMs - seqAt);')
  })

  const show = (sequence: unknown[]) => {
    const nodes = [
      node('pc', 'PatternCollection', { patternIds: ['s0', 's1'] }),
      node('pm', 'PatternSlideshow', { order: 'Sequence', sequence }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    return generateShowSketch(nodes, [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')],
      { s0: speedPattern(), s1: speedPattern() } as unknown as GroupRegistry)
  }

  it('passes a step Speed to the slideshow patterns that read it', () => {
    const sketch = show([{ ...base, patternId: 's0' }, { ...base, patternId: 's1', speed: 2, energyValue: 0.4, params: { glow: 1 } }])
    expect(sketch).toContain('void render_p0(uint32_t ms, float speed) {')
    expect(sketch).toContain('case 1: render_p1(ms, seqRole_speed); break;')
    expect(sketch).toContain('static const float seqRoleTo_speed[] PROGMEM = { NAN, 2.0f };')
    // The values are declared above the dispatch that reads them, and settled before the patterns draw.
    expect(sketch.indexOf('static float seqRole_speed')).toBeLessThan(sketch.indexOf('void renderPattern('))
    expect(sketch.indexOf('seqRole_speed = to;')).toBeGreaterThan(sketch.indexOf('void loop()'))
    // No pattern reads Energy or `glow`, so the sketch keeps neither.
    expect(sketch).not.toMatch(/seqRole(To)?_(reactivity|glow)/)
  })

  it('leaves a sequence with no step values as it was', () => {
    const sketch = show([{ ...base, patternId: 's0' }, { ...base, patternId: 's1' }])
    expect(sketch).not.toContain('seqRole')
    expect(sketch).toContain('void render_p0(uint32_t ms) {')
  })
})
