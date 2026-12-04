import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import DmxFixtureBody from '../DmxFixtureBody'
import { useGraphStore, ROOT_GRAPH_ID } from '../../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../../state/nodeLibrary'
import type { StudioNode } from '../../../../state/graphStore'

// The fixture's channels and universe, read off the canvas: the address to set
// on the fixture itself, and whose network carries one sent over it.

function fixture(properties: Record<string, unknown>): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'DmxFixture')!
  return {
    id: 'par', type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: 'DMX Fixture', nodeType: 'DmxFixture', category: def.category,
      properties: { ...libraryDefaults('DmxFixture'), ...properties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

function load(properties: Record<string, unknown>) {
  useGraphStore.setState({
    nodes: [fixture(properties)], edges: [], selectedNodeId: null, activeGraphId: ROOT_GRAPH_ID, trusted: true,
  } as never)
}

describe('DmxFixtureBody', () => {
  it('names the channels a line fixture takes', () => {
    load({ address: 5, channelCount: 7 })
    render(<DmxFixtureBody nodeId="par" />)
    expect(screen.getByText('DMX 5–11 on the DMX line')).toBeTruthy()
    expect(screen.queryByText(/Joins|Wi-Fi/)).toBeNull()
  })

  it('names the universe of a network fixture, and whose network carries it', () => {
    load({ address: 1, channelCount: 1, sendOver: 'sACN', universe: 0 })
    render(<DmxFixtureBody nodeId="par" />)
    expect(screen.getByText('DMX 1 on sACN universe 1')).toBeTruthy()
    expect(screen.getByText(/Joins|Wi-Fi/)).toBeTruthy()
  })

  it('says whether an Art-Net fixture is broadcast or sent to one node', () => {
    load({ address: 3, channelCount: 1, sendOver: 'Art-Net', universe: 2 })
    const first = render(<DmxFixtureBody nodeId="par" />)
    expect(screen.getByText('DMX 3 on Art-Net universe 2, broadcast')).toBeTruthy()
    first.unmount()
    load({ address: 3, channelCount: 1, sendOver: 'Art-Net', universe: 2, sendTo: ' 192.168.1.60 ' })
    render(<DmxFixtureBody nodeId="par" />)
    expect(screen.getByText('DMX 3 on Art-Net universe 2, to 192.168.1.60')).toBeTruthy()
  })
})
