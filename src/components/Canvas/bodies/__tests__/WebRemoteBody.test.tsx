import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import WebRemoteBody from '../WebRemoteBody'
import AppDialogHost from '../../../AppDialog/AppDialogHost'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { DISPLAY_DOCUMENT_LIMITS, type DisplayDocument, type DisplayWidget } from '../../../../state/displays/displayDocument'
import { createDisplayDocument } from '../../../../state/displays/displayEditor'
import { createPhoneDocument } from '../../../../state/displays/phoneDocument'
import { normalizeWebRemoteControls } from '../../../../state/peripherals/webRemote'
import { readWebRemoteControl, resetWebRemoteRuntime } from '../../../../state/peripherals/webRemoteRuntime'
import { RANGE_TRAVEL_STEPS, rangePosition } from '../../../../state/rangeScale'
import { useUiStore } from '../../../../state/uiStore'

const remeasure = vi.hoisted(() => vi.fn())
const findBoardAddress = vi.hoisted(() => vi.fn())
vi.mock('../../../../utils/backendClient', async (orig) => ({
  ...await orig<typeof import('../../../../utils/backendClient')>(), findBoardAddress,
}))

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

describe('Web Remote page design', () => {
  const toggles = (count: number) => Array.from({ length: count }, (_, i) => (
    { id: `t${i}`, type: 'Toggle' as const, label: `Lamp ${i}`, properties: {} }))
  const wire = (port: string) => ({ id: `e-${port}`, source: 'remote', sourceHandle: port, target: 'x', targetHandle: 'value' })
  const store = () => useGraphStore.getState()
  const page = () => store().displayDocuments.remote
  const button = (name: string) => screen.getByRole('button', { name })
  const labels = () => screen.queryAllByText(/^Controls · /).map((heading) => heading.textContent)
  const handles = (container: HTMLElement) => [...container.querySelectorAll('[data-handle]')]
    .map((handle) => handle.getAttribute('data-handle'))

  function load(count: number, options: { document?: DisplayDocument; wired?: string[] } = {}) {
    const node = remote(toggles(count))
    if (options.document) node.data.properties.displayId = 'remote'
    store().loadGraph([node], (options.wired ?? []).map(wire) as never,
      { displayDocuments: options.document ? { remote: options.document } : {} } as never)
    useGraphStore.temporal.getState().clear()
  }

  /** Screens Main and Sound; `on` says which control is where. */
  function designed(count: number, on: Record<string, string>): DisplayDocument {
    const base = createPhoneDocument('remote', toggles(count))
    return {
      ...base,
      screens: [{ id: 'main', name: 'Main' }, { id: 'sound', name: 'Sound' }],
      widgets: base.widgets.map((widget, index) => (on[widget.id]
        ? { ...widget, screenId: on[widget.id], bounds: { x: 0, y: index * 56, width: 96, height: 48 } } : widget)),
    }
  }

  beforeEach(() => {
    useUiStore.setState({ webRemoteShownUnwired: {}, appDialog: null })
    useUiStore.getState().closeDisplayWorkspace()
  })
  afterEach(() => resetWebRemoteRuntime())

  it('offers Design page on a remote in the main graph and not inside a group', () => {
    load(1)
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(button('Design page')).toBeTruthy()
    expect(labels()).toEqual([])
    act(() => useGraphStore.setState((s) => ({
      activeGraphId: 'g', graphs: { ...s.graphs, g: { id: 'g', name: 'G' } },
      graphData: { ...s.graphData, [ROOT_GRAPH_ID]: { nodes: [], edges: [] } },
    }) as never))
    expect(handles(view.container)).toEqual(['remote:t0', 'add-control'])
    expect(screen.queryByRole('button', { name: /Design page|Edit page/ })).toBeNull()
    expect(button('Phone preview')).toBeTruthy()
  })

  it('makes the page in one undo step and opens the designer', () => {
    vi.useFakeTimers()
    try {
      load(2)
      render(<WebRemoteBody nodeId="remote" />)
      fireEvent.click(button('Design page'))
      expect(page().widgets.map(({ id, bounds }) => [id, bounds])).toEqual([['t0', undefined], ['t1', undefined]])
      expect(useUiStore.getState().designWorkspaceView).toMatchObject({ kind: 'display', displayId: 'remote' })
      act(() => { vi.advanceTimersByTime(1000) })
      expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)
      act(() => useGraphStore.temporal.getState().undo())
      expect(page()).toBeUndefined()
      expect(button('Design page')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows Edit page, Phone preview and Edit once designed, with controls grouped by screen', () => {
    load(4, { document: designed(4, { t0: 'sound', t1: 'main', t3: 'main' }) })
    const view = render(<WebRemoteBody nodeId="remote" />)
    const toolbar = ['Edit page', 'Phone preview', 'Edit']
    expect(screen.getAllByRole('button').map((entry) => entry.textContent).filter((text) => toolbar.includes(text!)))
      .toEqual(toolbar)
    expect(screen.queryByRole('button', { name: 'Design page' })).toBeNull()
    expect(labels()).toEqual(['Controls · Main', 'Controls · Sound', 'Controls · Not placed'])
    expect(screen.getByText('4 of 32')).toBeTruthy()
    expect(handles(view.container)).toEqual(['remote:t1', 'remote:t3', 'remote:t0', 'remote:t2', 'add-control'])
    const before = page()
    fireEvent.click(button('Edit page'))
    expect(useUiStore.getState().designWorkspaceView).toMatchObject({ kind: 'display', displayId: 'remote' })
    expect(page()).toBe(before)
  })

  it('folds unwired rows of every group and measures sockets again when a group moves', () => {
    load(9, { document: designed(9, { t0: 'main', t1: 'sound', t2: 'sound' }), wired: ['remote:t2'] })
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toEqual(['remote:t2', 'add-control'])
    // A screen with nothing drawn has no heading.
    expect(labels()).toEqual(['Controls · Sound'])
    fireEvent.click(button('Show 8 unwired'))
    expect(handles(view.container)).toHaveLength(10)
    expect(labels()).toEqual(['Controls · Main', 'Controls · Sound', 'Controls · Not placed'])
    remeasure.mockClear()
    // Same row order, but t1 is now under the first heading.
    act(() => store().setDisplayDocument(designed(9, { t0: 'main', t1: 'main', t2: 'sound' })))
    expect(remeasure).toHaveBeenCalledWith('remote')
    expect(store().edges.map((edge) => edge.sourceHandle)).toEqual(['remote:t2'])
  })

  it('edits the page from the node: rename, remove and add', () => {
    load(2, { document: designed(2, { t0: 'main' }) })
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.click(button('Edit'))
    const name = screen.getByLabelText('Lamp 0 name')
    fireEvent.change(name, { target: { value: 'Porch' } })
    fireEvent.blur(name)
    fireEvent.click(button('Remove Lamp 1'))
    fireEvent.change(screen.getByLabelText('Add a control of type'), { target: { value: 'Dial' } })
    expect(page().widgets.map(({ id, label }) => [id, label])).toEqual([['t0', 'Porch'], ['dial', savedControls()[1].label]])
    expect(savedControls().map(({ id }) => id)).toEqual(['t0', 'dial'])
    expect(labels()).toEqual(['Controls · Main', 'Controls · Not placed'])
  })

  it('offers no control to a page with all its widgets, and says why', () => {
    const document = designed(1, {})
    const boxes = Array.from({ length: DISPLAY_DOCUMENT_LIMITS.widgetsPerDocument - 1 }, (_, i) => (
      { id: `box${i}`, type: 'Container' as const, label: `box${i}`, screenId: 'main', bounds: { x: 0, y: 0, width: 96, height: 48 }, properties: {} }))
    load(1, { document: { ...document, widgets: [...document.widgets, ...boxes] } })
    render(<WebRemoteBody nodeId="remote" />)
    expect(screen.queryByLabelText('Add a control of type')).toBeNull()
    expect(screen.getByText(/all 64 of its widgets/)).toBeTruthy()
  })

  it('says on the node why there is no room for another page', () => {
    const ids = Array.from({ length: DISPLAY_DOCUMENT_LIMITS.documents }, (_, i) => `d${i}`)
    const panel = NODE_LIBRARY.find((entry) => entry.type === 'TransportDisplay')!
    const panels = ids.map((id) => ({ ...remote([]), id, data: { ...remote([]).data, nodeType: 'TransportDisplay', label: panel.label,
      properties: { partId: 'st7789v-xpt2046-touch-240x320', displayId: id } } }))
    store().loadGraph([remote(toggles(1)), ...panels] as never, [],
      { displayDocuments: Object.fromEntries(ids.map((id) => [id, createDisplayDocument(id, 240, 320)])) } as never)
    render(<WebRemoteBody nodeId="remote" />)
    expect(screen.queryByText(/No room for another page/)).toBeNull()
    fireEvent.click(button('Design page'))
    expect(screen.getByText(/No room for another page design/)).toBeTruthy()
    expect(page()).toBeUndefined()
    expect(useUiStore.getState().designWorkspaceView.kind).toBe('graph')
    act(() => store().removeNodeCompletely('d0'))
    expect(screen.queryByText(/No room for another page/)).toBeNull()
    // Room gone again by someone else's design: the old refusal stays answered.
    act(() => useGraphStore.setState((state) => ({
      nodes: [...state.nodes, { ...panels[1], id: 'late', data: { ...panels[1].data, properties: { displayId: 'late' } } }],
      displayDocuments: { ...state.displayDocuments, late: createDisplayDocument('late', 240, 320) },
    })))
    expect(screen.queryByText(/No room for another page/)).toBeNull()
  })

  it('shows the total when every control is folded away', () => {
    load(9, { document: designed(9, { t0: 'main' }) })
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toEqual(['add-control'])
    expect(screen.getByText('9 of 32')).toBeTruthy()
    fireEvent.click(button('Show 9 unwired'))
    expect(screen.getAllByText('9 of 32')).toHaveLength(1)
  })

  /** A page of `count` controls with a Gauge, a Chart and a title reading the clock. */
  const live = (count: number): DisplayDocument => {
    const base = designed(count, {})
    const item = (id: string, type: DisplayWidget['type'], source?: string): DisplayWidget => (
      { id, type, label: id, properties: { ...(source ? { source } : {}) } })
    return { ...base, widgets: [...base.widgets, item('gauge', 'Arc Gauge'), item('chart', 'Chart'), item('title', 'Text', 'time')] }
  }
  const into = (targetHandle: string) => (
    { id: `in-${targetHandle}`, source: 'x', sourceHandle: 'result', target: 'remote', targetHandle })
  const LIVE = ['display', 'widget:gauge:value', 'widget:chart:value']

  it('draws an input for each live item over the controls, with none for one that reads the source', () => {
    load(2, { document: live(2) })
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toEqual([...LIVE, 'remote:t0', 'remote:t1', 'add-control'])
    expect(screen.getByText('Live items').nextSibling?.textContent).toBe('3 of 16')
    expect(screen.queryByText('title')).toBeNull()
  })

  it('folds live rows with a long control list, never a wired one, and draws all in Edit', () => {
    load(9, { document: live(9) })
    act(() => useGraphStore.setState({ edges: [into('widget:chart:value')] as never }))
    const view = render(<WebRemoteBody nodeId="remote" />)
    expect(handles(view.container)).toEqual(['widget:chart:value', 'add-control'])
    remeasure.mockClear()
    fireEvent.click(button('Show 11 unwired'))
    expect(handles(view.container)).toHaveLength(13)
    expect(remeasure).toHaveBeenCalledWith('remote')
    fireEvent.click(button('Hide unwired'))
    fireEvent.click(button('Edit'))
    expect(handles(view.container)).toHaveLength(13)
  })

  it('says how many live wires go with the page design', async () => {
    load(2, { document: live(2) })
    act(() => useGraphStore.setState({ edges: [into('display'), into('widget:gauge:value')] as never }))
    render(<><WebRemoteBody nodeId="remote" /><AppDialogHost /></>)
    fireEvent.click(button('Edit'))
    fireEvent.click(button('Remove page design'))
    expect(screen.getByRole('dialog').textContent).toContain('2 wires into its live items go too. The controls and their wires stay.')
    await act(async () => { fireEvent.click(button('Remove design')) })
    expect(store().edges).toEqual([])
    expect(screen.queryByText('Live items')).toBeNull()
  })

  it('asks before removing the page design', async () => {
    load(2, { document: designed(2, { t0: 'main' }), wired: ['remote:t1'] })
    render(<><WebRemoteBody nodeId="remote" /><AppDialogHost /></>)
    fireEvent.click(button('Edit'))
    const opener = button('Remove page design')
    const before = page()
    opener.focus()
    fireEvent.click(opener)
    expect(screen.getByRole('dialog').textContent).toContain('The layout and its screens go, and the phone gets the plain list page again. '
      + 'The controls and their wires stay. Undo brings the design back.')
    expect(screen.getByRole('dialog').textContent).not.toMatch(/live/i)
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true))
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(page()).toBe(before)

    fireEvent.click(opener)
    await act(async () => { fireEvent.click(button('Remove design')) })
    expect(page()).toBeUndefined()
    expect(savedControls().map(({ id }) => id)).toEqual(['t0', 't1'])
    expect(store().edges.map((edge) => edge.sourceHandle)).toEqual(['remote:t1'])
    expect(labels()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Remove page design' })).toBeNull()
    // The button is gone, so focus goes to the one that takes its place.
    expect(document.activeElement).toBe(button('Design page'))
  })

  it('opens Phone preview from the node and closes it', () => {
    load(1, { document: designed(1, { t0: 'main' }) })
    render(<WebRemoteBody nodeId="remote" />)
    fireEvent.click(button('Phone preview'))
    expect(screen.getByRole('dialog', { name: 'Phone preview' })).toBeTruthy()
    fireEvent.click(button('Close'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Web Remote address by number', () => {
  const board = (network: Record<string, unknown>) => ({
    id: 'board-root', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Board', nodeType: 'Board', category: 'output', properties: network, inputs: [], outputs: [] },
  }) as unknown as StudioNode
  const show = (network: Record<string, unknown> = {}) => {
    useGraphStore.setState({ nodes: [board(network), remote([])], edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {}, trusted: true })
    render(<WebRemoteBody nodeId="remote" />)
  }
  beforeEach(() => { findBoardAddress.mockReset() })

  it('finds the number behind the .local name when asked, and not before', async () => {
    findBoardAddress.mockResolvedValue({ address: '10.0.0.7' })
    show({ wifiHostname: 'lamp' })
    expect(findBoardAddress).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Find address' }))
    expect(await screen.findByText('http://10.0.0.7')).toBeTruthy()
    expect(findBoardAddress).toHaveBeenCalledWith('lamp.local')
    expect(screen.getByText('http://lamp.local')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Find again' })).toBeTruthy()
    // Another name is another board, so the number goes.
    act(() => { useGraphStore.setState({ nodes: [board({ wifiHostname: 'desk' }), remote([])] }) })
    expect(screen.queryByText('http://10.0.0.7')).toBeNull()
  })

  it('says why when no board answers, and lets you ask again', async () => {
    findBoardAddress.mockResolvedValue({ error: 'No board on this network answers to lamp.local.' })
    show({ wifiHostname: 'lamp' })
    fireEvent.click(screen.getByRole('button', { name: 'Find address' }))
    expect((await screen.findByRole('alert')).textContent).toContain('answers to lamp.local')
    expect((screen.getByRole('button', { name: 'Find address' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows a fixed address at once, with nothing to find', () => {
    show({ wifiHostname: 'lamp', useDhcp: false, staticIp: '192.168.1.50', staticGateway: '192.168.1.1', staticSubnet: '255.255.255.0' })
    expect(screen.getByText('http://192.168.1.50')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Find address' })).toBeNull()
  })
})
