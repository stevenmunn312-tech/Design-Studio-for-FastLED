import { describe, expect, it } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioEdge, type StudioNode } from '../graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge

describe('a touch panel whose part this version does not have', () => {
  it('keeps the Touch wires and their ports on load and reload', () => {
    const load = (nodes: StudioNode[], edges: StudioEdge[]) => useGraphStore.getState().loadGraph(nodes, edges, {
      graphData: {}, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, activeGraphId: ROOT_GRAPH_ID, trusted: true,
    })
    load(
      [
        node('player', 'PatternMaster'),
        node('panel', 'TransportDisplay', { partId: 'not-a-real-part', tftLayout: 'Auto' }),
        node('touch', 'TouchInput', { panelId: 'panel' }),
      ],
      [
        edge('show', 'player', 'display', 'panel', 'display'),
        edge('press', 'touch', 'playPause', 'player', 'playPause'),
      ],
    )
    const check = () => {
      const state = useGraphStore.getState()
      expect(state.edges.map((entry) => entry.id)).toContain('press')
      const ports = state.nodes.find((entry) => entry.id === 'touch')!.data.outputs as { id: string }[]
      expect(ports.map((port) => port.id)).toContain('playPause')
    }
    check()
    load(useGraphStore.getState().nodes, useGraphStore.getState().edges)
    check()
  })
})
