import { describe, expect, it } from 'vitest'
import { evaluateGraphFull } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../state/graphStore'

const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((entry) => entry.type === type)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d.label, nodeType: type, category: d.category,
    properties: { ...libraryDefaults(type), ...properties }, inputs: d.inputs, outputs: d.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('Music Player Volume in preview', () => {
  const edges = [edge('pm', 'frame', 'out', 'frame'), edge('pm', 'display', 'si', 'display')]
  const volumeAt = (volume: number, tick: number) => evaluateGraphFull(
    [node('pm', 'PatternMaster', { volume }), node('out', 'MatrixOutput', { width: 8, height: 8 }), node('si', 'SongInfo')],
    edges, tick, 8, 8, {}, true, true, '', null, tick,
  ).outputs.get('si')?.volume

  it('follows the unwired field, at the start and when it changes', () => {
    expect(volumeAt(0.2, 60)).toBeCloseTo(0.2)
    expect(volumeAt(0.7, 61)).toBeCloseTo(0.7)
    expect(volumeAt(1, 62)).toBeCloseTo(1)
  })
})
