// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import NetworkInputListeners from '../NetworkInputListeners'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { useDdpStore } from '../../../state/peripherals/ddpStore'
import { useDmxStore } from '../../../state/peripherals/dmxStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { clearPatternContentTrustForTests } from '../../../state/patterns/patternTrust'

// No node body is rendered anywhere here: the listeners must not need one, as
// none is mounted on the Hardware and Upload tabs.

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'input', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const ddp = { configure: vi.fn(async () => {}), stop: vi.fn(async () => {}) }
const dmx = { configure: vi.fn(async () => {}), stop: vi.fn(async () => {}) }

const load = (nodes: StudioNode[], trusted = true) => {
  if (!trusted) clearPatternContentTrustForTests()
  useGraphStore.setState({ nodes, edges: [], graphData: {}, activeGraphId: ROOT_GRAPH_ID, trusted } as never)
}

describe('NetworkInputListeners', () => {
  beforeEach(() => {
    useDdpStore.setState(ddp)
    useDmxStore.setState(dmx)
    for (const fn of [ddp.configure, ddp.stop, dmx.configure, dmx.stop]) fn.mockClear()
  })
  afterEach(cleanup)

  it('keeps the DDP feed when one of two nodes is deleted, and stops it with the last', () => {
    load([node('a', 'DdpInput'), node('b', 'DdpInput')])
    render(<NetworkInputListeners />)
    expect(ddp.configure).toHaveBeenCalledWith({ listenPort: 4048, pixelCount: 256 })
    act(() => load([node('b', 'DdpInput')]))
    expect(ddp.stop).not.toHaveBeenCalled()
    act(() => load([]))
    expect(ddp.stop).toHaveBeenCalledTimes(1)
  })

  it('rebinds on a new port without stopping first', () => {
    load([node('a', 'DdpInput')])
    render(<NetworkInputListeners />)
    act(() => load([node('a', 'DdpInput', { udpPort: 5000 })]))
    expect(ddp.configure).toHaveBeenLastCalledWith({ listenPort: 5000, pixelCount: 256 })
    expect(ddp.stop).not.toHaveBeenCalled()
  })

  it('opens the DMX listener once trusted, and hears a node inside a group', () => {
    load([node('g', 'Group', { groupId: 'g1' })])
    useGraphStore.setState({
      graphData: { g1: { nodes: [node('d', 'DMXInput', { inputMode: 'Art-Net', udpPort: 6454, universe: 0 })], edges: [] } },
    } as never)
    render(<NetworkInputListeners />)
    expect(dmx.configure).toHaveBeenCalledWith({ listenPort: 6454, universe: 0, protocol: 'Art-Net' })
  })

  it('opens nothing for an untrusted project, on a port the project chose', () => {
    load([node('d', 'DMXInput', { inputMode: 'Art-Net', udpPort: 22 }), node('a', 'DdpInput', { udpPort: 22 })], false)
    render(<NetworkInputListeners />)
    expect(dmx.configure).not.toHaveBeenCalled()
    expect(ddp.configure).not.toHaveBeenCalled()
  })

  it('asks again when the helper comes up', () => {
    useUploadStore.setState({ helper: null } as never)
    load([node('a', 'DdpInput')])
    render(<NetworkInputListeners />)
    ddp.configure.mockClear()
    act(() => useUploadStore.setState({ helper: { ok: true } } as never))
    expect(ddp.configure).toHaveBeenCalledTimes(1)
  })
})
