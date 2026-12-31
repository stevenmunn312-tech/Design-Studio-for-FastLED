import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { getViewportForBounds } from '@xyflow/react'
import type { ReactNode } from 'react'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import NodeGraphCanvas from '../NodeGraphCanvas'
import { useEscapeLayer } from '../../../hooks/useEscapeLayer'
import { ROOT_GRAPH_ID, useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useAudioStore } from '../../../state/audio/audioStore'
import { useFirstProjectGuide } from '../../../state/firstProjectGuideStore'
import type { DisplayWidgetType } from '../../../state/displays/displayDocument'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { libraryDefaults } from '../../../state/nodeLibrary'
import { TOUCH_CONTROL_ADD_HANDLE } from '../../../state/displays/displayRegistry'

const fitViewMock = vi.fn().mockResolvedValue(undefined)
const screenToFlowPositionMock = ({ x, y }: { x: number; y: number }) => ({ x, y })
const flowToScreenPositionMock = ({ x, y }: { x: number; y: number }) => ({ x, y })
const getNodeMock = vi.fn()
const getInternalNodeMock = () => undefined
const getNodesBoundsMock = vi.fn()
const setCenterMock = vi.fn()
const setViewportMock = vi.fn().mockResolvedValue(true)
const getZoomMock = () => 1
const startAudioMock = vi.fn(async () => {})
const stopAudioMock = vi.fn()
const { runTidyMock } = vi.hoisted(() => ({ runTidyMock: vi.fn() }))
let reactFlowProps: Record<string, unknown> = {}
let canvasContextMenuProps: Record<string, unknown> = {}
let nodeContextMenuProps: Record<string, unknown> = {}

vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  return {
    ...actual,
    ReactFlowProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    ReactFlow: (props: { children: ReactNode }) => {
      reactFlowProps = props as unknown as Record<string, unknown>
      return <div data-testid="react-flow">{props.children}</div>
    },
    Background: () => null,
    Controls: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    MiniMap: () => null,
    useReactFlow: () => ({
      screenToFlowPosition: screenToFlowPositionMock,
      flowToScreenPosition: flowToScreenPositionMock,
      getNode: getNodeMock,
      getInternalNode: getInternalNodeMock,
      getNodesBounds: getNodesBoundsMock,
      setCenter: setCenterMock,
      setViewport: setViewportMock,
      getZoom: getZoomMock,
      fitView: fitViewMock,
    }),
  }
})

vi.mock('../StudioNode', () => ({ default: () => null }))
vi.mock('../GlowEdge', () => ({ default: () => null }))
vi.mock('../GroupControls', () => ({ default: () => null }))
vi.mock('../NodeContextMenu', () => ({
  default: (props: Record<string, unknown>) => {
    nodeContextMenuProps = props
    return <div data-testid="node-context-menu" />
  },
}))
vi.mock('../CanvasContextMenu', () => ({
  default: (props: Record<string, unknown>) => {
    canvasContextMenuProps = props
    return <div data-testid="canvas-context-menu" />
  },
}))
vi.mock('../../../audio/interactionSfx', () => ({
  playNoodleConnectSfx: vi.fn(),
  playNoodleDisconnectSfx: vi.fn(),
}))
vi.mock('../../../utils/tidyGraph', () => ({ runTidy: runTidyMock }))

describe('NodeGraphCanvas start screen', () => {
  const visibleNodeTypes = () =>
    useGraphStore.getState().nodes
      .filter((node) => node.data.nodeType !== 'Board')
      .map((node) => node.data.nodeType)

  beforeEach(() => {
    vi.clearAllMocks()
    getNodeMock.mockReturnValue(undefined)
    getNodesBoundsMock.mockReturnValue({ x: 0, y: 0, width: 100, height: 600 })
    Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: vi.fn(() => []) })
    reactFlowProps = {}
    canvasContextMenuProps = {}
    localStorage.clear()
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.temporal.getState().clear()
    useFirstProjectGuide.setState({ visible: false, stripHeight: 0 })
    useUiStore.setState({
      sidebarOpen: false,
      previewPanelOpen: false,
      uiEffectsEnabled: false,
      reducedMotion: false,
      templatesOpen: false,
      lastStartChoice: null,
      fitViewRequest: { nonce: 0 },
      statusText: 'Ready',
      statusLevel: 'idle',
      testSignal: false,
      connectionDrag: null,
    })
    startAudioMock.mockClear()
    stopAudioMock.mockClear()
    useAudioStore.setState({ startAudio: startAudioMock, stopAudio: stopAudioMock })
  })

  it('launches the juggle starter from the empty-canvas start screen', async () => {
    const { getByRole } = render(<NodeGraphCanvas />)

    fireEvent.click(getByRole('button', { name: 'Start with Juggle' }))

    await waitFor(() => {
      expect(visibleNodeTypes()).toHaveLength(3)
    })
    expect(useUiStore.getState().lastStartChoice).toBe('juggle')
    expect(useUiStore.getState().fitViewRequest.nodeIds).toHaveLength(3)
    expect(useGraphStore.getState().nodes.some((node) => node.data.nodeType === 'Comment')).toBe(true)
    await waitFor(() => {
      expect(runTidyMock).toHaveBeenCalledOnce()
    })
    await waitFor(() => {
      expect(fitViewMock).toHaveBeenCalled()
    })
  })

  it('leaves Ctrl+K alone while a dialog is open', () => {
    const Dialog = () => { useEscapeLayer(() => {}); return null }
    const { queryByTestId } = render(<><NodeGraphCanvas /><Dialog /></>)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(queryByTestId('canvas-context-menu')).toBeNull()
  })

  it('keeps Tab for focus navigation and opens node search with Ctrl+K', () => {
    const { getByRole, queryByTestId, getByTestId } = render(<NodeGraphCanvas />)
    const startButton = getByRole('button', { name: 'Start with Juggle' })

    fireEvent.keyDown(startButton, { key: 'Tab' })
    expect(queryByTestId('canvas-context-menu')).toBeNull()

    fireEvent.keyDown(startButton, { key: 'k', ctrlKey: true })
    expect(getByTestId('canvas-context-menu')).toBeTruthy()
    expect(canvasContextMenuProps.startInPicker).toBe(true)
    expect(canvasContextMenuProps.flowPosition).toEqual(useUiStore.getState().viewCenter)
  })

  it('opens the node menu on a focused node and the canvas menu on the graph with Shift+F10', () => {
    const { queryByTestId, getByTestId } = render(<NodeGraphCanvas />)
    const onKeyDownCapture = reactFlowProps.onKeyDownCapture as (event: unknown) => void
    const canvas = document.createElement('div')
    const node = document.createElement('div')
    node.className = 'react-flow__node'
    node.dataset.id = 'solid'
    node.getBoundingClientRect = () => ({ left: 300, top: 200, right: 400, bottom: 260, width: 100, height: 60, x: 300, y: 200, toJSON: () => ({}) })
    const field = document.createElement('input')
    node.appendChild(field)
    canvas.appendChild(node)
    const press = (target: HTMLElement, init: { key: string; shiftKey?: boolean }) => {
      const preventDefault = vi.fn()
      act(() => onKeyDownCapture({ ...init, shiftKey: !!init.shiftKey, target, currentTarget: canvas, preventDefault }))
      return preventDefault
    }

    expect(press(field, { key: 'F10', shiftKey: true })).not.toHaveBeenCalled()
    expect(queryByTestId('node-context-menu')).toBeNull()

    expect(press(node, { key: 'F10', shiftKey: true })).toHaveBeenCalled()
    expect(getByTestId('node-context-menu')).toBeTruthy()
    expect(nodeContextMenuProps).toMatchObject({ nodeId: 'solid', x: 316, y: 216 })

    press(canvas, { key: 'ContextMenu' })
    expect(queryByTestId('node-context-menu')).toBeNull()
    expect(getByTestId('canvas-context-menu')).toBeTruthy()
    expect(canvasContextMenuProps.flowPosition).toEqual(useUiStore.getState().viewCenter)
    expect(canvasContextMenuProps.startInPicker).toBeFalsy()
  })

  it('gives the graph, nodes, and connections descriptive accessible names', async () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'source',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          nodeType: 'SolidColor', label: 'Solid Color', category: 'pattern', properties: {}, inputs: [],
          outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        },
      },
      {
        id: 'output',
        type: 'studioNode',
        position: { x: 300, y: 0 },
        data: {
          nodeType: 'MatrixOutput', label: 'Matrix Output', category: 'output', properties: {},
          inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], outputs: [],
        },
      },
    ], [{
      id: 'edge',
      source: 'source',
      sourceHandle: 'frame',
      target: 'output',
      targetHandle: 'frame',
      type: 'glowEdge',
    }])

    render(<NodeGraphCanvas />)

    expect(reactFlowProps['aria-label']).toBe('Node graph editor')
    expect(reactFlowProps.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'source', ariaLabel: 'Solid Color node. 1 input, 1 output.' }),
      // Frame and Controls. Enabled and Brightness are property inputs: they
      // are fields until exposed, and counting sockets nobody can see sends a
      // keyboard user hunting for two that are not there. The one output is
      // Display — what this fixture is doing, for a status screen.
      expect.objectContaining({ id: 'output', ariaLabel: 'LED Matrix node. 2 inputs, 1 output.' }),
    ]))
    expect(reactFlowProps.edges).toEqual([
      expect.objectContaining({
        ariaLabel: 'Connection from Solid Color Frame output to LED Matrix Frame input.',
      }),
    ])
    // A saved graph that uses one of those sockets still announces it, the
    // same rule that keeps a wired socket drawn.
    useGraphStore.setState({ edges: [...useGraphStore.getState().edges, {
      id: 'dim', source: 'source', sourceHandle: 'frame', target: 'output', targetHandle: 'brightness',
    }] })
    await waitFor(() => expect(reactFlowProps.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'output', ariaLabel: 'LED Matrix node. 3 inputs, 1 output.' }),
    ])))
  })

  it('counts only the sockets a folded Web Remote draws', async () => {
    const outputs = [
      ...Array.from({ length: 9 }, (_, i) => ({ id: `remote:s${i}`, label: `Level ${i}`, dataType: 'float' })),
      { id: TOUCH_CONTROL_ADD_HANDLE, label: 'Add control…', dataType: 'newcontrol' },
    ]
    useGraphStore.setState({ nodes: [{
      id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType: 'WebRemoteInput', label: 'Web Remote', category: 'input', properties: {}, inputs: [], outputs },
    }], edges: [] } as never)
    render(<NodeGraphCanvas />)
    const named = (ariaLabel: string) => expect.arrayContaining([expect.objectContaining({ id: 'remote', ariaLabel })])
    expect(reactFlowProps.nodes).toEqual(named('Web Remote node. 0 inputs, 1 output.'))
    act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote', true))
    await waitFor(() => expect(reactFlowProps.nodes).toEqual(named('Web Remote node. 0 inputs, 10 outputs.')))
    act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote', false))
  })

  it('does not count the Add control socket of a Web Remote whose page is full', async () => {
    const base = createPhoneDocument('page', [])
    const full = {
      ...base,
      widgets: Array.from({ length: 64 }, (_, i) => ({ id: `w${i}`, type: 'Text' as const, label: 'x', properties: {} })),
    }
    const outputs = [
      { id: 'remote:s0', label: 'Level', dataType: 'float' },
      { id: TOUCH_CONTROL_ADD_HANDLE, label: 'Add control…', dataType: 'newcontrol' },
    ]
    useGraphStore.setState({ nodes: [{
      id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType: 'WebRemoteInput', label: 'Web Remote', category: 'input', properties: { displayId: 'page' }, inputs: [], outputs },
    }], edges: [], displayDocuments: { page: full } } as never)
    render(<NodeGraphCanvas />)
    const named = (ariaLabel: string) => expect.arrayContaining([expect.objectContaining({ id: 'remote', ariaLabel })])
    expect(reactFlowProps.nodes).toEqual(named('Web Remote node. 0 inputs, 1 output.'))
    act(() => useGraphStore.setState({ displayDocuments: { page: base } }))
    await waitFor(() => expect(reactFlowProps.nodes).toEqual(named('Web Remote node. 0 inputs, 2 outputs.')))
  })

  it('counts the Add control socket of a grouped Web Remote that still names a full page', () => {
    const full = {
      ...createPhoneDocument('page', []),
      widgets: Array.from({ length: 64 }, (_, i) => ({ id: `w${i}`, type: 'Text' as const, label: 'x', properties: {} })),
    }
    const outputs = [{ id: TOUCH_CONTROL_ADD_HANDLE, label: 'Add control…', dataType: 'newcontrol' }]
    // Designs belong to the main graph: the body gives a grouped remote no page.
    useGraphStore.setState({ nodes: [{
      id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType: 'WebRemoteInput', label: 'Web Remote', category: 'input', properties: { displayId: 'page' }, inputs: [], outputs },
    }], edges: [], activeGraphId: 'group', savedGraphs: { [ROOT_GRAPH_ID]: { nodes: [], edges: [] } }, displayDocuments: { page: full } } as never)
    render(<NodeGraphCanvas />)
    expect(reactFlowProps.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'remote', ariaLabel: 'Web Remote node. 0 inputs, 1 output.' }),
    ]))
    useGraphStore.setState({ activeGraphId: ROOT_GRAPH_ID, savedGraphs: {} } as never)
  })

  describe('a connection made with two clicks', () => {
    const socketOf = (nodeId: string, id: string, side: string) => {
      const socket = document.createElement('div')
      socket.className = `react-flow__handle ${side}`
      socket.setAttribute('data-nodeid', nodeId)
      socket.setAttribute('data-handleid', id)
      return socket
    }
    const start = (nodeId: string, handleId: string) => (
      reactFlowProps.onClickConnectStart as (event: object, params: object) => void)({}, { nodeId, handleId, handleType: 'source' })
    const end = (target: Element) => (reactFlowProps.onClickConnectEnd as (event: object) => void)({ target })
    const status = () => useUiStore.getState().statusText

    it.each([
      ['Group', { groupId: 'g' }],
      ['Juggle', {}],
    ])('keeps what a Pattern Collection said about a %s', (nodeType, properties) => {
      const node = (id: string, type: string, props: object) => ({
        id, type: 'studioNode', position: { x: 0, y: 0 },
        data: { nodeType: type, label: type, category: 'pattern', properties: props, inputs: [], outputs: [] },
      })
      useGraphStore.setState({
        nodes: [node('from', nodeType, properties), node('all', 'PatternCollection', { patterns: [] })],
        edges: [], graphs: { g: { id: 'g', name: 'Mine' } }, graphData: { g: { nodes: [], edges: [] } },
      } as never)
      render(<NodeGraphCanvas />)
      act(() => {
        start('from', 'frame')
        ;(reactFlowProps.onConnect as (connection: object) => void)(
          { source: 'from', sourceHandle: 'frame', target: 'all', targetHandle: 'pattern' })
      })
      const said = status()
      expect(said).not.toMatch(/^Choose/)
      act(() => end(socketOf('all', 'pattern', 'target')))
      expect(status()).toBe(said)
    })

    it('says nothing when the same socket is clicked again to cancel', () => {
      render(<NodeGraphCanvas />)
      act(() => start('from', 'frame'))
      const said = status()
      act(() => end(socketOf('from', 'frame', 'source')))
      expect(status()).toBe(said)
    })
  })

  describe('live inputs of a Web Remote page', () => {
    const node = (id: string, nodeType: string, properties = {}) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType, label: nodeType, category: 'input', properties, inputs: [], outputs: [] },
    })
    const wire = (id: string, targetHandle: string) => (
      { id, source: 'words', sourceHandle: 'text', target: 'remote', targetHandle })
    /** `gauges` live items, and two Texts that are only headings until wired. */
    const load = (gauges: number, edges: object[] = [], controls: object[] = []) => {
      const base = createPhoneDocument('remote', controls as never)
      const widget = (id: string, type: DisplayWidgetType) => ({ id, type, label: id, properties: {} })
      useGraphStore.getState().loadGraph(
        [node('remote', 'WebRemoteInput', { displayId: 'remote', controls }), node('words', 'FormatNumber')] as never, edges as never,
        { displayDocuments: { remote: {
          ...base,
          widgets: [...base.widgets, ...Array.from({ length: gauges }, (_, i) => widget(`g${i}`, 'Arc Gauge')),
            widget('one', 'Text'), widget('two', 'Text')],
        } } } as never)
      getNodeMock.mockImplementation(((id: string) => useGraphStore.getState().nodes.find((entry) => entry.id === id)) as never)
      render(<NodeGraphCanvas />)
    }
    const valid = (targetHandle: string) => (reactFlowProps.isValidConnection as (connection: object) => boolean)(
      { source: 'words', sourceHandle: 'text', target: 'remote', targetHandle })
    const from = { nodeId: 'words', id: 'text', type: 'source' }
    const onto = (id: string) => ({ nodeId: 'remote', id, type: 'target' })
    const status = () => useUiStore.getState().statusText
    const FULL = 'This page has all 16 live items it can hold. Remove or disconnect one first.'

    it('refuses the wire that would make a 17th live item, and says why whichever end is dragged', () => {
      load(16)
      expect(valid('widget:one:value')).toBe(false)
      const drop = (fromHandle: object, toHandle: object) => {
        useUiStore.setState({ statusText: '' })
        ;(reactFlowProps.onConnectEnd as (event: MouseEvent, state: object) => void)(
          new MouseEvent('mouseup'), { isValid: false, fromHandle, toHandle })
        return status()
      }
      expect(drop(from, onto('widget:one:value'))).toBe(FULL)
      expect(drop(onto('widget:one:value'), from)).toBe(FULL)
      // The wrong type is still told as that.
      expect(drop(from, onto('widget:g0:value'))).not.toBe(FULL)
    })

    it('says why when the wire is made with two clicks', () => {
      load(16)
      const socket = document.createElement('div')
      socket.className = 'react-flow__handle target'
      socket.setAttribute('data-nodeid', 'remote')
      socket.setAttribute('data-handleid', 'widget:one:value')
      ;(reactFlowProps.onClickConnectStart as (event: object, params: object) => void)(
        {}, { nodeId: 'words', handleId: 'text', handleType: 'source' })
      ;(reactFlowProps.onClickConnectEnd as (event: object) => void)({ target: socket })
      expect(status()).toBe(FULL)
    })

    it('unplugs a noodle of the wrong type dropped on a full page, as anywhere else', () => {
      load(16)
      const words = useGraphStore.getState().nodes.find(({ id }) => id === 'words')!
      ;(words.data.outputs as object[]).push({ id: 'number', label: 'Number', dataType: 'float' })
      act(() => useGraphStore.getState().onConnect(
        { source: 'words', sourceHandle: 'number', target: 'x', targetHandle: 'y' }))
      const [edge] = useGraphStore.getState().edges
      act(() => {
        (reactFlowProps.onReconnectStart as (event: object, edge: object) => void)({}, edge)
        ;(reactFlowProps.onReconnectEnd as (event: MouseEvent, edge: object, fixed: string, state: object) => void)(
          new MouseEvent('mouseup'), edge, 'source', { isValid: false, toHandle: onto('widget:one:value') })
      })
      expect(useGraphStore.getState().edges).toEqual([])
      expect(status()).toBe('Noodle unplugged')
    })

    it('lets a wired Text move its wire to another on a full page', () => {
      load(15, [wire('w', 'widget:one:value')])
      expect(valid('widget:two:value')).toBe(false)
      act(() => (reactFlowProps.onReconnectStart as (event: object, edge: object) => void)({}, useGraphStore.getState().edges[0]))
      expect(valid('widget:two:value')).toBe(true)
    })

    it('leaves a noodle where it was when a full page refuses its move', () => {
      load(16)
      act(() => useGraphStore.getState().onConnect(
        { source: 'words', sourceHandle: 'value', target: 'x', targetHandle: 'y' }))
      const [edge] = useGraphStore.getState().edges
      act(() => {
        (reactFlowProps.onReconnectStart as (event: object, edge: object) => void)({}, edge)
        ;(reactFlowProps.onReconnectEnd as (event: MouseEvent, edge: object, fixed: string, state: object) => void)(
          new MouseEvent('mouseup'), edge, 'source', { isValid: false, toHandle: onto('widget:one:value') })
      })
      expect(useGraphStore.getState().edges).toEqual([edge])
      expect(status()).toBe(FULL)
    })

    it('counts the live inputs a folded remote draws', async () => {
      const controls = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, type: 'Slider', label: `S${i}`, properties: {} }))
      load(3, [wire('w', 'widget:one:value')], controls)
      const spoken = () => (reactFlowProps.nodes as { id: string; ariaLabel: string }[]).find(({ id }) => id === 'remote')!.ariaLabel
      expect(spoken()).toBe('Web Remote node. 1 input, 1 output.')
      act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote', true))
      await waitFor(() => expect(spoken()).toBe('Web Remote node. 5 inputs, 10 outputs.'))
      act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote', false))
    })
  })

  it('folds a selected microphone source into its Audio node', () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'mic', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          nodeType: 'MicInput', label: 'Microphone', category: 'input',
          properties: { partId: 'inmp441-i2s-microphone', gain: 1 }, inputs: [],
          outputs: [{ id: 'audio', label: 'Audio', dataType: 'audio' }],
        },
      },
      {
        id: 'audio', type: 'studioNode', position: { x: 260, y: 0 },
        data: {
          nodeType: 'Audio', label: 'Audio', category: 'input', properties: { sourceId: 'mic' }, inputs: [],
          outputs: [{ id: 'audio', label: 'Audio', dataType: 'audio' }],
        },
      },
    ], [])

    render(<NodeGraphCanvas />)

    const renderedIds = (reactFlowProps.nodes as Array<{ id: string }>).map((node) => node.id)
    expect(renderedIds).toContain('audio')
    expect(renderedIds).not.toContain('mic')
  })

  it('launches the audio first patch against the default classic ESP32 board', async () => {
    useUiStore.setState({ testSignal: true })
    localStorage.setItem('design-studio-for-fastled-test-signal', 'true')
    const { getByRole } = render(<NodeGraphCanvas />)

    fireEvent.click(getByRole('button', { name: 'Audio-reactive demo' }))

    await waitFor(() => expect(startAudioMock).toHaveBeenCalledOnce())
    expect(stopAudioMock).not.toHaveBeenCalled()
    expect(visibleNodeTypes()).toEqual(
      expect.arrayContaining(['MicInput', 'SpectrumVisualizer', 'MatrixOutput', 'Comment']),
    )
    expect(useUiStore.getState().testSignal).toBe(false)
    expect(localStorage.getItem('design-studio-for-fastled-test-signal')).toBe('false')
  })

  it('centres fit frame in the space between differently sized side panels', async () => {
    useGraphStore.getState().loadGraph([{
      id: 'tall-node',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      width: 100,
      height: 600,
      data: {
        nodeType: 'Comment', label: 'Tall node', category: 'note', properties: {}, inputs: [], outputs: [],
      },
    }], [])
    useUiStore.setState({
      sidebarOpen: true,
      sidebarWidth: 300,
      previewPanelOpen: true,
      previewWidth: 500,
    })
    useFirstProjectGuide.setState({ visible: true, stripHeight: 96 })
    const { getByRole, getByTestId } = render(<NodeGraphCanvas />)
    const wrapper = getByTestId('react-flow').parentElement as HTMLDivElement
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1400, bottom: 800, width: 1400, height: 800,
      toJSON: () => ({}),
    })

    fireEvent.click(getByRole('button', { name: 'Fit frame' }))

    const expected = getViewportForBounds(
      { x: 0, y: 0, width: 100, height: 600 },
      600,
      688,
      0.2,
      2,
      '32px',
    )

    await waitFor(() => {
      expect(setViewportMock).toHaveBeenCalledWith(
        { ...expected, x: expected.x + 300 },
        expect.objectContaining({ duration: 260 }),
      )
    })

    expect(reactFlowProps.fitViewOptions).toEqual(expect.objectContaining({
      padding: {
        top: '32px',
        right: '532px',
        bottom: '144px',
        left: '332px',
      },
    }))
    expect(wrapper.style.getPropertyValue('--canvas-bottom-inset')).toBe('112px')
  })

  it('opens the starter gallery without offering a redundant blank-canvas action', () => {
    const { getByRole, queryByRole } = render(<NodeGraphCanvas />)

    expect(queryByRole('button', { name: 'Blank canvas' })).toBeNull()

    fireEvent.click(getByRole('button', { name: 'Open the Start Gallery' }))
    expect(useUiStore.getState().templatesOpen).toBe(true)
  })

  it('unplugs a connected Field Noise speed input when its input handle is dragged to empty canvas', () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'src',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          nodeType: 'Wave',
          label: 'Wave',
          category: 'signal',
          properties: { waveform: 'sawtooth', unipolar: true, frequency: 1 },
          inputs: [],
          outputs: [{ id: 'result', label: 'Result', dataType: 'float' }],
        },
      },
      {
        id: 'field',
        type: 'studioNode',
        position: { x: 260, y: 0 },
        data: {
          nodeType: 'FieldNoise',
          label: 'Field Noise',
          category: 'field',
          properties: { speed: 0.25, scale: 0.3, octaves: 4 },
          inputs: [
            { id: 'speed', label: 'Speed', dataType: 'float' },
            { id: 'scale', label: 'Scale', dataType: 'float' },
          ],
          outputs: [{ id: 'field', label: 'Field', dataType: 'field' }],
        },
      },
    ], [
      {
        id: 'e-speed',
        source: 'src',
        sourceHandle: 'result',
        target: 'field',
        targetHandle: 'speed',
        type: 'glowEdge',
        reconnectable: 'target',
      },
    ])

    render(<NodeGraphCanvas />)

    const onConnectStart = reactFlowProps.onConnectStart as (event: unknown, params: { nodeId: string; handleId: string; handleType: string }) => void
    const onConnectEnd = reactFlowProps.onConnectEnd as (event: MouseEvent, state: { toHandle: null }) => void
    onConnectStart({}, { nodeId: 'field', handleId: 'speed', handleType: 'target' })
    onConnectEnd(new MouseEvent('mouseup', { clientX: 10, clientY: 10 }), { toHandle: null })

    expect(useGraphStore.getState().edges).toEqual([])
    expect(useUiStore.getState().statusText).toBe('Noodle unplugged')
  })

  /*
   * A property's socket is hidden until it is exposed, so React Flow has
   * nothing to end the connection on — the row itself is the target, and
   * StudioNode tags it for this. Exposing and connecting land in one tick, so
   * the history burst makes them one undo step.
   */
  it('exposes and connects a property input when a noodle is dropped on its row', () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'pot', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          nodeType: 'PotInput', label: 'Pot', category: 'input', properties: { pin: 34 },
          inputs: [], outputs: [{ id: 'value', label: 'Value', dataType: 'float' }],
        },
      },
      {
        id: 'juggle', type: 'studioNode', position: { x: 260, y: 0 },
        data: {
          nodeType: 'Juggle', label: 'Juggle', category: 'pattern',
          properties: { speed: 0.5, count: 4, fade: 0.22, palette: 'rainbow' },
          inputs: [
            { id: 'speed', label: 'Speed', dataType: 'float' },
            { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
            { id: 'count', label: 'Count', dataType: 'float' },
          ],
          outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        },
      },
      {
        id: 'toggle', type: 'studioNode', position: { x: 0, y: 200 },
        data: {
          nodeType: 'Trigger', label: 'Toggle', category: 'math', properties: { triggerOp: 'toggle' },
          inputs: [], outputs: [{ id: 'out', label: 'Out', dataType: 'bool' }],
        },
      },
    ], [])
    getNodeMock.mockImplementation((id: string) =>
      useGraphStore.getState().nodes.find((node) => node.id === id))

    render(<NodeGraphCanvas />)
    const onConnectStart = reactFlowProps.onConnectStart as (event: unknown, params: { nodeId: string; handleId: string; handleType: string }) => void
    const onConnectEnd = reactFlowProps.onConnectEnd as (event: MouseEvent, state: { toHandle: null }) => void
    const row = document.createElement('div')
    row.setAttribute('data-property-input', 'juggle|count')
    row.setAttribute('data-property-type', 'float')
    document.body.appendChild(row)
    const pointer = vi.spyOn(document, 'elementsFromPoint').mockReturnValue([row])

    onConnectStart({}, { nodeId: 'pot', handleId: 'value', handleType: 'source' })
    expect(useUiStore.getState().connectionDrag).toEqual({
      sourceNodeId: 'pot',
      sourceNodeType: 'PotInput',
      sourcePortId: 'value',
      sourceDataType: 'float',
      sourceRange: { min: 0, max: 1 },
      // A Pot has no screen of its own, so the place-on-drop shortcut has
      // nowhere to go and the hint must not offer it.
      canPlaceOnVisibleScreen: false,
    })
    onConnectEnd(new MouseEvent('mouseup', { clientX: 30, clientY: 30 }), { toHandle: null })
    expect(useUiStore.getState().connectionDrag).toBeNull()

    const juggle = useGraphStore.getState().nodes.find((node) => node.id === 'juggle')
    expect(juggle?.data.exposedInputs).toEqual(['count'])
    expect(useGraphStore.getState().edges).toMatchObject([
      { source: 'pot', sourceHandle: 'value', target: 'juggle', targetHandle: 'count' },
    ])

    // The input end of that noodle, dragged on to another hidden row, moves there.
    row.setAttribute('data-property-input', 'juggle|speed')
    act(() => {
      ;(reactFlowProps.onReconnectStart as (event: MouseEvent, edge: unknown) => void)(
        new MouseEvent('mousedown'), useGraphStore.getState().edges[0])
      ;(reactFlowProps.onReconnectEnd as (event: MouseEvent, edge: unknown, fixedEnd: string) => void)(
        new MouseEvent('mouseup', { clientX: 30, clientY: 30 }), useGraphStore.getState().edges[0], 'source')
    })
    expect(useGraphStore.getState().edges).toMatchObject([
      { source: 'pot', sourceHandle: 'value', target: 'juggle', targetHandle: 'speed' },
    ])
    expect(useGraphStore.getState().nodes.find((node) => node.id === 'juggle')?.data.exposedInputs).toContain('speed')

    // A palette cannot drive a number, and saying so beats wiring it anyway.
    row.setAttribute('data-property-input', 'juggle|paletteIn')
    row.setAttribute('data-property-type', 'palette')
    onConnectStart({}, { nodeId: 'pot', handleId: 'value', handleType: 'source' })
    onConnectEnd(new MouseEvent('mouseup', { clientX: 30, clientY: 30 }), { toHandle: null })
    expect(useGraphStore.getState().edges).toHaveLength(1)
    expect(useUiStore.getState().statusText).toContain('cannot connect')

    // Nor can an on/off wire set one, and the row stays unexposed.
    row.setAttribute('data-property-input', 'juggle|size')
    row.setAttribute('data-property-type', 'float')
    onConnectStart({}, { nodeId: 'toggle', handleId: 'out', handleType: 'source' })
    onConnectEnd(new MouseEvent('mouseup', { clientX: 30, clientY: 30 }), { toHandle: null })
    expect(useGraphStore.getState().edges).toHaveLength(1)
    expect(useUiStore.getState().statusText).toBe('An on/off wire cannot set a number.')

    pointer.mockRestore()
    row.remove()
  })

  /*
   * The wire-first control gesture, end to end through the canvas: a noodle
   * from the Touch node's trailing socket dropped on a property row. The plain
   * drop leaves the control in the Connected group; the same drop with Ctrl
   * held places it, but only because the live touch overlay is showing this
   * very panel. The store owns that second gate — what is asserted here is
   * that the canvas reads the modifier off the drop at all, which nothing else
   * covers.
   */
  it('places a wired touch control on the screen being watched when Ctrl is held', () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'panel', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          nodeType: 'TransportDisplay', label: 'Panel', category: 'output',
          properties: { ...libraryDefaults('TransportDisplay'), tftLayout: 'Custom design', displayId: 'screen' },
          inputs: [], outputs: [],
        },
      },
      {
        id: 'touch', type: 'studioNode', position: { x: 0, y: 200 },
        data: {
          nodeType: 'TouchInput', label: 'Touch', category: 'input',
          properties: { ...libraryDefaults('TouchInput'), panelId: 'panel' },
          inputs: [], outputs: [],
        },
      },
      {
        id: 'juggle', type: 'studioNode', position: { x: 260, y: 0 },
        data: {
          nodeType: 'Juggle', label: 'Juggle', category: 'pattern',
          properties: { speed: 0.5, count: 4, fade: 0.22, palette: 'rainbow' },
          inputs: [
            { id: 'speed', label: 'Speed', dataType: 'float' },
            { id: 'count', label: 'Count', dataType: 'float' },
          ],
          outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        },
      },
    ], [], {
      nodes: [], edges: [],
      displayDocuments: { screen: createDisplayDocument('screen', 240, 320) },
    } as never)
    getNodeMock.mockImplementation((id: string) =>
      useGraphStore.getState().nodes.find((node) => node.id === id))
    useUiStore.getState().openLiveTouchScreen('screen')

    render(<NodeGraphCanvas />)
    const onConnectStart = reactFlowProps.onConnectStart as (event: unknown, params: { nodeId: string; handleId: string; handleType: string }) => void
    const onConnectEnd = reactFlowProps.onConnectEnd as (event: MouseEvent, state: { toHandle: null }) => void
    const row = document.createElement('div')
    row.setAttribute('data-property-input', 'juggle|count')
    row.setAttribute('data-property-type', 'float')
    document.body.appendChild(row)
    const pointer = vi.spyOn(document, 'elementsFromPoint').mockReturnValue([row])
    const design = () => useGraphStore.getState().displayDocuments.screen

    // The drag knows a Ctrl-drop has somewhere to land, which is what the row
    // hint reads to offer the shortcut.
    onConnectStart({}, { nodeId: 'touch', handleId: TOUCH_CONTROL_ADD_HANDLE, handleType: 'source' })
    expect(useUiStore.getState().connectionDrag?.canPlaceOnVisibleScreen).toBe(true)

    // Plain drop: connected, waiting.
    onConnectEnd(new MouseEvent('mouseup', { clientX: 30, clientY: 30 }), { toHandle: null })
    expect(design().widgets).toHaveLength(1)
    expect(design().widgets[0].bounds).toBeUndefined()
    expect(useUiStore.getState().statusText).toContain('place it in the screen designer')

    // Ctrl drop on a second property: placed, and said so.
    row.setAttribute('data-property-input', 'juggle|speed')
    onConnectStart({}, { nodeId: 'touch', handleId: TOUCH_CONTROL_ADD_HANDLE, handleType: 'source' })
    onConnectEnd(
      new MouseEvent('mouseup', { clientX: 30, clientY: 30, ctrlKey: true }),
      { toHandle: null },
    )
    expect(design().widgets).toHaveLength(2)
    expect(design().widgets[1].bounds).toBeDefined()
    expect(useUiStore.getState().statusText).toContain('placed on the screen')

    pointer.mockRestore()
    row.remove()
    useUiStore.getState().closeLiveTouchScreen()
  })

  it('tidies after an existing loose node is spliced into a connection', () => {
    useGraphStore.getState().loadGraph([
      {
        id: 'source', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          nodeType: 'SolidColor', label: 'Solid Color', category: 'pattern', properties: {}, inputs: [],
          outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        },
      },
      {
        id: 'invert', type: 'studioNode', position: { x: 300, y: 0 },
        data: {
          nodeType: 'Invert', label: 'Invert', category: 'composite', properties: {},
          inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
          outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        },
      },
      {
        id: 'output', type: 'studioNode', position: { x: 600, y: 0 },
        data: {
          nodeType: 'MatrixOutput', label: 'Matrix Output', category: 'output', properties: {},
          inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], outputs: [],
        },
      },
    ], [{
      id: 'edge', source: 'source', sourceHandle: 'frame', target: 'output', targetHandle: 'frame',
      type: 'glowEdge',
    }])
    getNodeMock.mockImplementation((id: string) => useGraphStore.getState().nodes.find((node) => node.id === id))

    render(<NodeGraphCanvas />)

    const onNodeDragStop = reactFlowProps.onNodeDragStop as (event: unknown, node: ReturnType<typeof getNodeMock>) => void
    onNodeDragStop({}, useGraphStore.getState().nodes.find((node) => node.id === 'invert'))

    expect(useGraphStore.getState().edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'source', target: 'invert' }),
      expect.objectContaining({ source: 'invert', target: 'output' }),
    ]))
    expect(runTidyMock).toHaveBeenCalledOnce()
  })

  it('hands React Flow the same node and edge objects for everything one change did not touch', () => {
    const frame = { id: 'frame', label: 'Frame', dataType: 'frame' as const }
    useGraphStore.getState().loadGraph([
      {
        id: 'a', type: 'studioNode', position: { x: 0, y: 0 },
        data: { nodeType: 'SolidColor', label: 'Solid Color', category: 'pattern', properties: {}, inputs: [], outputs: [frame] },
      },
      {
        id: 'b', type: 'studioNode', position: { x: 300, y: 0 },
        data: { nodeType: 'Invert', label: 'Invert', category: 'composite', properties: {}, inputs: [frame], outputs: [frame] },
      },
      {
        id: 'c', type: 'studioNode', position: { x: 600, y: 0 },
        data: { nodeType: 'SolidColor', label: 'Solid Color', category: 'pattern', properties: {}, inputs: [], outputs: [frame] },
      },
    ], [{ id: 'ab', source: 'a', sourceHandle: 'frame', target: 'b', targetHandle: 'frame', type: 'glowEdge' }])
    render(<NodeGraphCanvas />)
    const nodesBefore = reactFlowProps.nodes as Array<{ id: string }>
    const edgesBefore = reactFlowProps.edges as Array<{ id: string }>

    act(() => useGraphStore.getState().updateNodeProperty('c', 'r', 12))

    const nodesAfter = reactFlowProps.nodes as Array<{ id: string }>
    const edgesAfter = reactFlowProps.edges as Array<{ id: string }>
    expect(nodesAfter).not.toBe(nodesBefore)
    expect(nodesAfter.find((node) => node.id === 'a')).toBe(nodesBefore.find((node) => node.id === 'a'))
    expect(nodesAfter.find((node) => node.id === 'b')).toBe(nodesBefore.find((node) => node.id === 'b'))
    expect(nodesAfter.find((node) => node.id === 'c')).not.toBe(nodesBefore.find((node) => node.id === 'c'))
    expect(edgesAfter[0]).toBe(edgesBefore[0])
  })

  it('opens a panel’s screen design on double-click only while Custom design is chosen', () => {
    const bare = {
      id: 'tft', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Display Panel', nodeType: 'TransportDisplay', category: 'output',
        properties: { displayId: '' }, inputs: [], outputs: [],
      },
    }
    useGraphStore.getState().loadGraph([bare as never], [])
    useUiStore.setState({ designWorkspaceView: { kind: 'graph' } })
    render(<NodeGraphCanvas />)
    const onNodeDoubleClick = reactFlowProps.onNodeDoubleClick as (event: unknown, node: unknown) => void

    onNodeDoubleClick({}, bare)
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })
    expect(useUiStore.getState().statusText)
      .toBe('Set the panel Layout to Custom design to create or edit its screen design')

    // A design set aside for a fixed layout does not open either.
    const aside = { ...bare, data: { ...bare.data, properties: { tftLayout: 'Now Playing', displayId: 'panel' } } }
    useGraphStore.getState().loadGraph([aside as never], [])
    onNodeDoubleClick({}, aside)
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })

    const drawn = { ...bare, data: { ...bare.data, properties: { tftLayout: 'Custom design', displayId: 'panel' } } }
    useGraphStore.getState().loadGraph([drawn as never], [])
    onNodeDoubleClick({}, drawn)
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'display', displayId: 'panel' })
  })

  it('says a range mismatch as the wire lands, not only at deploy', () => {
    // Already wrong, and no later wiring makes it right — unlike everything
    // else Graph Health reports, which can be transiently true mid-patch.
    const fft = {
      id: 'fft', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'FFT Analyzer', nodeType: 'FFTAnalyzer', category: 'audio', properties: {},
        inputs: [], outputs: [{ id: 'bass', label: 'Bass', dataType: 'float' }],
      },
    }
    const fire = {
      id: 'fire', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Fire', nodeType: 'Fire', category: 'pattern', properties: { fireStyle: 'fire2012' },
        inputs: [{ id: 'sparking', label: 'Sparking', dataType: 'float' }], outputs: [],
      },
    }
    useGraphStore.getState().loadGraph([fft as never, fire as never], [])
    render(<NodeGraphCanvas />)

    const onConnect = reactFlowProps.onConnect as (connection: unknown) => void
    onConnect({ source: 'fft', sourceHandle: 'bass', target: 'fire', targetHandle: 'sparking' })

    expect(useUiStore.getState().statusText)
      .toBe('Fire Sparking reads 0–255, not 0–1 — insert a Map Range with Out 0–255')
  })

  it('stays quiet for a wire that needs no scaling', () => {
    const fft = {
      id: 'fft', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'FFT Analyzer', nodeType: 'FFTAnalyzer', category: 'audio', properties: {},
        inputs: [], outputs: [{ id: 'bass', label: 'Bass', dataType: 'float' }],
      },
    }
    const plasma = {
      id: 'plasma', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Plasma', nodeType: 'Plasma', category: 'pattern', properties: {},
        inputs: [{ id: 'speed', label: 'Speed', dataType: 'float' }], outputs: [],
      },
    }
    useGraphStore.getState().loadGraph([fft as never, plasma as never], [])
    useUiStore.setState({ statusText: 'Ready' })
    render(<NodeGraphCanvas />)

    const onConnect = reactFlowProps.onConnect as (connection: unknown) => void
    onConnect({ source: 'fft', sourceHandle: 'bass', target: 'plasma', targetHandle: 'speed' })

    expect(useUiStore.getState().statusText).toBe('Ready')
  })

  it('says which port is waiting and what it connected, for a keyboard connection', () => {
    const fft = {
      id: 'fft', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'FFT Analyzer', nodeType: 'FFTAnalyzer', category: 'audio', properties: {},
        inputs: [], outputs: [{ id: 'bass', label: 'Bass', dataType: 'float' }],
      },
    }
    const plasma = {
      id: 'plasma', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Plasma', nodeType: 'Plasma', category: 'pattern', properties: {},
        inputs: [{ id: 'speed', label: 'Speed', dataType: 'float' }], outputs: [],
      },
    }
    useGraphStore.getState().loadGraph([fft as never, plasma as never], [])
    render(<NodeGraphCanvas />)

    const start = reactFlowProps.onClickConnectStart as (event: unknown, params: unknown) => void
    start({}, { nodeId: 'fft', handleId: 'bass', handleType: 'source' })
    expect(useUiStore.getState().statusText).toBe('Choose a destination port for FFT Analyzer Bass')

    const onConnect = reactFlowProps.onConnect as (connection: unknown) => void
    onConnect({ source: 'fft', sourceHandle: 'bass', target: 'plasma', targetHandle: 'speed' })
    expect(useUiStore.getState().statusText).toBe('Connected FFT Analyzer Bass to Plasma Speed')
  })
})
