// A fixed-layout Touch node's outputs follow the wire into its panel's Display
// input, however that wire is moved or removed.
import { describe, it, expect, beforeEach } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioEdge, type StudioNode } from '../graphStore'

const PART = 'st7789v-xpt2046-touch-240x320'
const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
const store = () => useGraphStore.getState()
const ports = (id: string) => (store().nodes.find((n) => n.id === id)!.data.outputs as Array<{ id: string }>).map((p) => p.id)

describe('Touch outputs follow the Display wire', () => {
  beforeEach(() => {
    store().loadGraph(
      [
        node('player', 'PatternMaster'),
        node('panel', 'TransportDisplay', { partId: PART, tftLayout: 'Auto' }),
        node('touch', 'TouchInput', { panelId: 'panel' }),
        node('panel2', 'TransportDisplay', { partId: PART, tftLayout: 'Auto' }),
        node('touch2', 'TouchInput', { panelId: 'panel2' }),
      ],
      [edge('show', 'player', 'display', 'panel', 'display'), edge('press', 'touch', 'playPause', 'player', 'playPause')],
      { graphData: {}, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, activeGraphId: ROOT_GRAPH_ID },
    )
    expect(ports('touch')).toContain('playPause')
  })

  it('drops them on Disconnect All from the source', () => {
    store().disconnectNode('player')
    expect(ports('touch')).not.toContain('playPause')
  })

  it('drops them when the panel input is disconnected', () => {
    store().disconnectInput('panel', 'display')
    expect(ports('touch')).not.toContain('playPause')
  })

  it('moves them when the wire is re-routed to another panel', () => {
    const show = store().edges.find((e) => e.id === 'show')!
    store().reconnectNoodle(show, { source: 'player', sourceHandle: 'display', target: 'panel2', targetHandle: 'display' })
    expect(ports('touch2')).toContain('playPause')
    expect(ports('touch')).not.toContain('playPause')
  })
})
