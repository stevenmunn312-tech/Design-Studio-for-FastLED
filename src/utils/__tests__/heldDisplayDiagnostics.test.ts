import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('a held TFT panel wired to a player', () => {
  const nodes = () => [
    node('player', 'PatternMaster'),
    node('tft', 'TransportDisplay', { partId: 'future-tft-panel-from-a-newer-version' }),
    node('out', 'MatrixOutput'),
  ]
  const edges = () => [
    edge('player', 'display', 'tft', 'display'),
    edge('player', 'frame', 'out', 'frame'),
  ]

  it('Graph Health reports the held part instead of throwing', () => {
    const diagnostics = buildGraphDiagnostics(nodes(), edges())
    expect(diagnostics.some((entry) => entry.id === 'tft-unknown-part')).toBe(true)
  })

  it('validateGraph reports the held part instead of throwing', () => {
    const result = validateGraph(nodes(), edges())
    expect(result.errors.some((message) => message.includes('future-tft-panel-from-a-newer-version'))).toBe(true)
  })
})
