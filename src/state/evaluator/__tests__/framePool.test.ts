import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraph, evaluateGraphFull, getEvaluatorMemoryStats, resetEvaluatorState } from '../../graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'

/*
 * The frame pool recycled only when the live preview's evaluateGraphFull
 * advanced it, so a thumbnail bake, a pattern rating or an unbaked show,
 * which render through evaluateGraph, kept every frame they ever drew.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'pattern',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}

const nodes = [node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8 })]
const edges = [{ id: 'e', source: 'fill', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }] as StudioEdge[]
const inUse = () => getEvaluatorMemoryStats().pool.inUse

describe('frame pool', () => {
  beforeEach(() => resetEvaluatorState())

  it('recycles frames drawn outside the live preview', () => {
    for (let i = 0; i < 4; i++) evaluateGraph(nodes, edges, i, 8, 8)
    const settled = inUse()
    expect(settled).toBeGreaterThan(0)
    for (let i = 4; i < 200; i++) evaluateGraph(nodes, edges, i, 8, 8)
    expect(inUse()).toBe(settled)
  })

  it('hands the caller of evaluateGraph a frame of its own to keep', () => {
    const first = evaluateGraph(nodes, edges, 0, 8, 8)!
    const kept = JSON.stringify(first)
    const other = [node('fill', 'SolidColor', { r: 0, g: 0, b: 255 }), nodes[1]]
    for (let i = 1; i < 6; i++) {
      evaluateGraph(other, edges, i, 8, 8)
      evaluateGraphFull(other, edges, i, 8, 8)
    }
    expect(JSON.stringify(first)).toBe(kept)
  })
})
