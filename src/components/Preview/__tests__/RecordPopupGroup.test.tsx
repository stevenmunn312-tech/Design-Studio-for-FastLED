// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const exported: Uint8ClampedArray[] = []
vi.mock('../recordRenderer', () => ({
  createRecordRenderer: () => ({ render: (bytes: Uint8ClampedArray) => { exported.push(bytes); return bytes }, dispose: () => {} }),
}))
vi.mock('../../../utils/gifWorkerClient', () => ({
  encodeGifInWorker: async (o: { frameAt: (i: number) => unknown }) => { o.frameAt(0); return null },
}))

import RecordPopup from '../RecordPopup'
import { useGraphStore, type StudioNode } from '../../../state/graphStore'
import { ROOT_GRAPH_ID } from '../../../state/graphStoreTypes'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  // GroupOutput is not in the library.
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def?.category ?? 'output', properties: { ...(def ? libraryDefaults(nodeType) : {}), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

afterEach(cleanup)

describe('RecordPopup with a pattern group open', () => {
  it('exports at the root Board brightness', async () => {
    useGraphStore.setState({
      activeGraphId: 'g',
      graphData: { [ROOT_GRAPH_ID]: { nodes: [node('board', 'Board', { brightness: 64 })], edges: [] } },
      nodes: [node('solid', 'SolidColor', { r: 255, g: 255, b: 255 }), node('gout', 'GroupOutput')],
      edges: [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'gout', targetHandle: 'frame' }],
      trusted: true,
    })
    render(<RecordPopup onClose={() => {}} />)
    fireEvent.click(screen.getByRole('checkbox', { name: /Warm up/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Seamless loop/ }))
    fireEvent.click(screen.getByRole('button', { name: /^(Export|Record|Save|Download)/ }))
    await waitFor(() => expect(exported.length).toBe(1), { timeout: 10_000 })
    expect(exported[0][0]).toBe(64)
  })
})
