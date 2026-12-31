import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import WebRemoteBody from '../WebRemoteBody'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { normalizeWebRemoteControls } from '../../../../state/peripherals/webRemote'
import { readWebRemoteControl, resetWebRemoteRuntime } from '../../../../state/peripherals/webRemoteRuntime'
import { RANGE_TRAVEL_STEPS, rangePosition } from '../../../../state/rangeScale'
import { useUiStore } from '../../../../state/uiStore'

const remeasure = vi.hoisted(() => vi.fn())

// React Flow's <Handle> needs flow context; a plain stand-in is enough here.
vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  return {
    ...actual,
    useUpdateNodeInternals: () => remeasure,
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

describe('Web Remote folding', () => {
  const sliders = (count: number) => Array.from({ length: count }, (_, i) =>
    ({ id: `s${i}`, type: 'Slider', label: `Level ${i}`, properties: {} }))
  const wire = (port: string) => ({ id: `e-${port}`, source: 'remote', sourceHandle: port, target: 'x', targetHandle: 'value' })
  const load = (count: number, wired: string[] = []) => useGraphStore.setState({
    nodes: [remote(sliders(count))], edges: wired.map(wire), activeGraphId: ROOT_GRAPH_ID, graphData: {}, trusted: true,
  } as never)
  const handles = (container: HTMLElement) => [...container.querySelectorAll('[data-handle]')]
    .map((handle) => handle.getAttribute('data-handle'))

  beforeEach(() => useUiStore.setState({ webRemoteShownUnwired: {} }))
  afterEach(() => resetWebRemoteRuntime())

  it('shows wired rows and folds the rest behind Show 8 unwired', () => {
    load(9, ['remote:s4'])
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toEqual(['remote:s4', 'add-control'])
    const fold = screen.getByRole('button', { name: 'Show 8 unwired' })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    const nodes = useGraphStore.getState().nodes
    remeasure.mockClear()
    fireEvent.click(fold)
    expect(handles(view.container)).toHaveLength(10)
    expect(screen.getByRole('button', { name: 'Hide unwired' }).getAttribute('aria-expanded')).toBe('true')
    expect(remeasure).toHaveBeenCalledWith('remote')
    // A view choice, not part of the graph: nothing there to undo.
    expect(useGraphStore.getState().nodes).toBe(nodes)
  })

  it('draws every row of a remote with 8 controls and offers no fold', () => {
    load(8)
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toHaveLength(9)
    expect(screen.queryByRole('button', { name: /unwired/ })).toBeNull()
  })

  it('unfolds a row when it is wired and folds it when the wire goes, remeasuring both times', () => {
    load(9)
    const view = render(<WebRemoteBody nodeId="remote" />)
    remeasure.mockClear()
    act(() => useGraphStore.setState({ edges: [wire('remote:s2')] as never }))
    expect(handles(view.container)).toEqual(['remote:s2', 'add-control'])
    expect(remeasure).toHaveBeenCalledWith('remote')
    remeasure.mockClear()
    act(() => useGraphStore.setState({ edges: [] }))
    expect(handles(view.container)).toEqual(['add-control'])
    expect(remeasure).toHaveBeenCalledWith('remote')
  })

  it('shows every row in Edit, with no fold button', () => {
    load(9)
    const view = render(<WebRemoteBody nodeId="remote" />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(handles(view.container)).toHaveLength(10)
    expect(screen.queryByRole('button', { name: /unwired/ })).toBeNull()
  })

  it('shows a control just added from the Add menu rather than folding it away', () => {
    load(8)
    const view = render(<WebRemoteBody nodeId="remote" />)
    fireEvent.change(screen.getByLabelText('Add a control of type'), { target: { value: 'Toggle' } })
    expect(handles(view.container)).toContain('remote:toggle')
    expect(screen.getByRole('button', { name: 'Hide unwired' })).toBeTruthy()
  })
})

describe('Web Remote Dial', () => {
  beforeEach(() => useGraphStore.setState({
    nodes: [remote([])], edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {}, trusted: true,
  } as never))
  afterEach(() => resetWebRemoteRuntime())

  it('offers a Dial in the Add menu and draws it as a slider', () => {
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.change(screen.getByLabelText('Add a control of type'), { target: { value: 'Dial' } })
    const [dial] = savedControls()
    expect(dial.type).toBe('Dial')
    expect((screen.getByLabelText(dial.label) as HTMLInputElement).type).toBe('range')
  })

  it('lets a Dial\'s scale be chosen in Edit', () => {
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.change(screen.getByLabelText('Add a control of type'), { target: { value: 'Dial' } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText(`${savedControls()[0].label} scale`), { target: { value: 'log' } })
    expect(savedControls()[0].properties.scale).toBe('log')
  })
})
