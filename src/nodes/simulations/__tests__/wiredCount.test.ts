import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { Frame } from '../../../state/palettes/ledColor'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

/** The frame after 60 passes at `before`, then one at `after`. */
function frames(type: string, before: number, after: number): [Frame, Frame] {
  resetEvaluatorState()
  const edges = [{ id: 'e', source: 'm', sourceHandle: 'result', target: 'n', targetHandle: 'count' } as StudioEdge]
  const run = (tick: number, count: number) => evaluateGraphFull(
    [node('m', 'Math', { mathOp: 'add', a: count, b: 0 }), node('n', type, { seed: 7 })],
    edges, tick, 32, 32, {}, true, true, '', null, tick,
  ).outputs.get('n')!.frame as Frame
  let last = run(0, before)
  for (let tick = 1; tick < 60; tick++) last = run(tick, before)
  const held = JSON.parse(JSON.stringify(last)) as Frame
  return [held, run(60, after)]
}

const light = (frame: Frame) => frame.flat().reduce((sum, p) => sum + p.r + p.g + p.b, 0)
const changed = (a: Frame, b: Frame) => a.flat().filter((p, i) => JSON.stringify(p) !== JSON.stringify(b.flat()[i])).length

beforeEach(() => resetEvaluatorState())

describe('a wired Count moving by one', () => {
  it('keeps the Flow Field trail', () => {
    const [before, after] = frames('FlowField', 40, 41)
    expect(light(after)).toBeGreaterThan(light(before) / 2)
  })

  it.each(['Starfield', 'Boids'])('keeps the %s that were already there', (type) => {
    const [, steady] = frames(type, 40, 40)
    const [, grown] = frames(type, 40, 41)
    // One more star or boid, not a new population.
    expect(changed(steady, grown)).toBeLessThan(12)
  })
})
