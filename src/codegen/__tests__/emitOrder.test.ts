import { describe, expect, it } from 'vitest'
import { reachableFromOutputs } from '../emitOrder'
import { generateCpp } from '../cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const def = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def.label, nodeType: type, category: def.category,
      properties: { ...libraryDefaults(type), ...properties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as StudioNode
}
const edge = (source: string, target: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle: 'frame', target, targetHandle: 'frame' }) as StudioEdge

describe('a build with no LED output', () => {
  const nodes = [node('p', 'Plasma'), node('s', 'StreamOutput'), node('parked', 'Code', { code: 'THIS IS NOT CPP(' })]
  const edges = [edge('p', 's')]

  it('keeps only what feeds its other outputs', () => {
    expect(reachableFromOutputs(nodes, edges).map((n) => n.id)).toEqual(['p', 's'])
    expect(generateCpp(nodes, edges)).not.toContain('THIS IS NOT CPP(')
  })

  it('leaves a graph with no output of any kind alone', () => {
    const bare = [node('p', 'Plasma'), node('parked', 'Code')]
    expect(reachableFromOutputs(bare, [])).toEqual(bare)
  })
})
