import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import WebRemoteBody from '../WebRemoteBody'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { normalizeWebRemoteControls } from '../../../../state/peripherals/webRemote'
import { readWebRemoteControl, resetWebRemoteRuntime } from '../../../../state/peripherals/webRemoteRuntime'
import { RANGE_TRAVEL_STEPS, rangePosition } from '../../../../state/rangeScale'

// React Flow's <Handle> needs flow context; a plain stand-in is enough here.
vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  return {
    ...actual,
    useUpdateNodeInternals: () => vi.fn(),
    Handle: ({ id }: { id: string }) => <span data-handle={id} />,
  }
})

function remote(controls: unknown[]): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'WebRemoteInput')!
  return {
    id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType: 'WebRemoteInput', category: def.category, properties: { controls }, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const savedControls = () => normalizeWebRemoteControls(
  (rootGraphNodes(useGraphStore.getState()).find((node) => node.id === 'remote')!.data.properties as Record<string, unknown>).controls,
)

describe('Web Remote body', () => {
  beforeEach(() => {
    useGraphStore.setState({
      nodes: [remote([
        { id: 'trail', type: 'Slider', label: 'Trail', properties: { min: 0.1, max: 120, step: 0.1, initial: 14.4, scale: 'log' } },
      ])],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {}, trusted: true,
    } as never)
  })

  afterEach(() => resetWebRemoteRuntime())

  it('slides a log control along its travel and holds seconds', () => {
    render(<WebRemoteBody nodeId="remote" />)
    const slider = screen.getByLabelText('Trail') as HTMLInputElement
    expect(slider.max).toBe(String(RANGE_TRAVEL_STEPS))
    expect(Number(slider.value)).toBe(Math.round(rangePosition(14.4, 0.1, 120, 'log') * RANGE_TRAVEL_STEPS))
    fireEvent.change(slider, { target: { value: String(RANGE_TRAVEL_STEPS / 2) } })
    expect(readWebRemoteControl('remote', 'trail', 0)).toBe(3.5)
  })

  it('copies the address it shows', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    try {
      render(<WebRemoteBody nodeId="remote" />)
      const address = screen.getByText(/^http:\/\/.+\.local$/).textContent
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
      expect(await screen.findByText('Copied')).toBeTruthy()
      expect(writeText).toHaveBeenCalledExactlyOnceWith(address)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lets a slider\'s scale be chosen in Edit, and keeps it with the control', () => {
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const scale = screen.getByLabelText('Trail scale') as HTMLSelectElement
    expect(scale.value).toBe('log')
    fireEvent.change(scale, { target: { value: 'linear' } })
    expect(savedControls()[0].properties.scale).toBe('linear')
  })
})

describe('Web Remote text fields', () => {
  it('abandons a typed draft on Escape', () => {
    useGraphStore.setState({
      nodes: [remote([{ id: 'c1', type: 'Button', label: 'Go', properties: { text: 'old' } }])],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {}, trusted: true,
    } as never)
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const field = screen.getByLabelText('Go button text') as HTMLInputElement
    field.focus()
    fireEvent.change(field, { target: { value: 'typed' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(savedControls()[0].properties.text).toBe('old')
    expect(field.value).toBe('old')
  })
})
