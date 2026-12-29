import { describe, it, expect, beforeEach } from 'vitest'
import { clearPatternContentTrustForTests } from '../../../../state/patterns/patternTrust'
import { render, screen } from '@testing-library/react'
import DmxInputBody from '../DmxInputBody'
import { useGraphStore, ROOT_GRAPH_ID } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import type { StudioNode } from '../../../../state/graphStore'

// The listener itself (and its trust gate) is NetworkInputListeners'; the body
// only says why nothing is running.

function dmxNode(id: string, properties: Record<string, unknown>): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === 'DMXInput')
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'DMX / Art-Net', nodeType: 'DMXInput', category: def?.category ?? 'input',
      properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

function reset(trusted: boolean) {
  // An untrusted project is one holding something this machine has not seen,
  // so forget the listener a trusted run may already have remembered.
  if (!trusted) clearPatternContentTrustForTests()
  useGraphStore.setState({
    nodes: [dmxNode('dmx', { inputMode: 'Art-Net', udpPort: 6454, universe: 0 })],
    edges: [], selectedNodeId: null, activeGraphId: ROOT_GRAPH_ID, trusted,
  } as never)
}

describe('DmxInputBody untrusted note', () => {
  beforeEach(() => reset(false))

  it('explains on the node why no listener is running', () => {
    render(<DmxInputBody nodeId="dmx" />)
    expect(screen.getByText(/LISTENER HELD — UNTRUSTED/)).toBeTruthy()
    expect(screen.getByText(/made on another computer/)).toBeTruthy()
  })
})
