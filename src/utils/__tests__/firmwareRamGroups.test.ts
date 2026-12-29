import { describe, expect, it } from 'vitest'
import type { GroupRegistry } from '../../state/evaluator/types'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { estimateFirmwareRam } from '../firmwareRamEstimate'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}, outputs: string[] = []): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: outputs.map((port) => ({ id: port })) },
  } as unknown as StudioNode
}

function edge(source: string, target: string, port = 'frame'): StudioEdge {
  return { id: `${source}-${target}`, source, sourceHandle: port, target, targetHandle: port } as unknown as StudioEdge
}

const out = node('out', 'MatrixOutput', { width: 16, height: 16, dataPin: 3, chipset: 'WS2812B' })
const inner = [node('sc', 'SolidColor'), node('fb', 'FrameFeedback', { delayFrames: 3 }), node('blur', 'Blur2D')]
const innerEdges = [edge('sc', 'fb'), edge('fb', 'blur')]
const group = (id: string, groupId: string) => node(id, 'Group', { groupId }, ['frame'])

const registry = {
  inner: { nodes: [...inner, node('go', 'GroupOutput')], edges: [...innerEdges, edge('blur', 'go')] },
  outer: { nodes: [group('g', 'inner'), node('go', 'GroupOutput')], edges: [edge('g', 'go')] },
} as unknown as GroupRegistry

describe('RAM estimate with Group nodes on the canvas', () => {
  const flat = estimateFirmwareRam([...inner, out], [...innerEdges, edge('blur', 'out')])!

  it.each(['inner', 'outer'])('counts the buffers inside the %s group as if they were on the canvas', (groupId) => {
    const grouped = estimateFirmwareRam([group('g', groupId), out], [edge('g', 'out')], undefined, registry)!
    expect(grouped).toEqual(flat)
  })

  it('counts each placed copy of a group', () => {
    const nodes = [group('g1', 'inner'), group('g2', 'inner'), node('add', 'Blend'), out]
    const edges = [
      { ...edge('g1', 'add'), targetHandle: 'a' },
      { ...edge('g2', 'add'), targetHandle: 'b' },
      edge('add', 'out'),
    ]
    const two = estimateFirmwareRam(nodes, edges, undefined, registry)!
    expect(two.statefulBytes).toBe(2 * flat.statefulBytes)
  })
})
