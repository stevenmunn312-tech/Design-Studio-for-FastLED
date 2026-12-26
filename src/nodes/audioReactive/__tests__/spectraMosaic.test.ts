import { describe, expect, it } from 'vitest'
import { evaluateGraphFull } from '../../../state/graphEvaluator'
import { generateCpp } from '../../../codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

describe('Spectra Mosaic with a negative band', () => {
  const nodes = [
    node('mosaic', 'SpectraMosaic', 'pattern', { ...libraryDefaults('SpectraMosaic'), bass: -5 }),
    node('out', 'MatrixOutput', 'output', { width: 8, height: 8 }),
  ]
  const edges = [{ id: 'e', source: 'mosaic', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }] as unknown as StudioEdge[]

  it('goes to black and no further on both sides', () => {
    const frame = evaluateGraphFull(nodes, edges, 0, 8, 8).frame!
    for (const px of frame.flat()) {
      expect(Math.min(px.r, px.g, px.b)).toBeGreaterThanOrEqual(0)
    }
    expect(generateCpp(nodes, edges)).toContain('float _v=fl::max(0.0f,fl::min(1.0f,0.15f+')
  })
})
