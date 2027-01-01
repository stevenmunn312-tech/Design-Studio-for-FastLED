import { describe, it, expect, beforeEach, vi } from 'vitest'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import { act, render, fireEvent, within, waitFor } from '@testing-library/react'
import type { NodeProps, Node } from '@xyflow/react'
import StudioNode from '../StudioNode'
import { connectTouchControl, useGraphStore } from '../../../state/graphStore'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { useDisplayRuntimeStore } from '../../../state/displays/displayRuntimeStore'
import type { StudioNode as StudioNodeT, StudioNodeData } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { useMusicStore } from '../../../state/player/musicStore'
import { usePreviewStore } from '../../../state/previewStore'
import { useAudioStore } from '../../../state/audio/audioStore'
import { useNodeDefaults } from '../../../state/nodeDefaults'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import { TOUCH_CONTROL_ADD_DATA_TYPE, TOUCH_CONTROL_ADD_HANDLE } from '../../../state/displays/displayRegistry'
import { BOARD_PROFILES } from '../../../build/boards/boardProfiles'
import { MIC_NO_BOARD_MESSAGE, micUnsupportedMessage } from '../../../build/pins/micPinDefaults'

// React Flow's <Handle> needs flow context; keep a lightweight DOM stand-in so
// node-body tests can also assert the absolute port geometry.
vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  return {
    ...actual,
    useUpdateNodeInternals: () => vi.fn(),
    Handle: ({ type, id, style, className, ...rest }: { type: string; id: string; style?: React.CSSProperties } & React.HTMLAttributes<HTMLSpanElement>) => (
      <span data-handle={`${type}:${id}`} style={style} {...rest} className={`react-flow__handle ${className ?? ''}`} />
    ),
  }
})

// jsdom doesn't implement pointer capture; EncoderInputWidget calls it on
// every drag/tap, so tests simulating those gestures need a harmless stub.
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
}

/** Expand every collapsed property group on a rendered node (they start folded). */
function openAllGroups(container: HTMLElement) {
  for (const header of container.querySelectorAll('button[aria-expanded="false"]:not([aria-haspopup])')) {
    fireEvent.click(header)
  }
}

function makeNode(nodeType: string, props: Record<string, unknown>): StudioNodeT {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id: 'n1', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType, category: def.category, properties: props, inputs: def.inputs, outputs: def.outputs },
  } as unknown as StudioNodeT
}

function renderNode(n: StudioNodeT, options?: { board?: boolean }) {
  const nodes = [n]
  if (n.data.nodeType === 'MicInput' && options?.board !== false) {
    const fqbn = useUploadStore.getState().selectedFqbn
    const profile = BOARD_PROFILES.find((entry) => entry.compatibleFqbns.includes(fqbn))
    if (profile) {
      nodes.push({ ...makeNode('Board', { profileId: profile.id }), id: 'board' })
    }
  }
  useGraphStore.setState({ nodes, edges: [] })
  const props = { id: n.id, data: n.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
  return render(<StudioNode {...props} />)
}

describe('StudioNode', () => {
  it('edits a Schedule Trigger time with a time picker', () => {
    const { container } = renderNode(makeNode('ScheduleTrigger', { ...libraryDefaults('ScheduleTrigger'), start: '7:05' }))
    openAllGroups(container)
    const start = container.querySelector('input[aria-label="start value"]') as HTMLInputElement
    expect(start.type).toBe('time')
    // A hand-edited one-digit hour still reaches the picker, which needs two.
    expect(start.value).toBe('07:05')
    fireEvent.change(start, { target: { value: '21:30:15' } })
    expect(useGraphStore.getState().nodes.find((node) => node.id === 'n1')!.data.properties.start).toBe('21:30:15')
  })

  it('shows a symmetry group as words while storing its code', () => {
    const { container } = renderNode(makeNode('TileSymmetry', { ...libraryDefaults('TileSymmetry') }))
    openAllGroups(container)
    const group = container.querySelector('select[aria-label="group value"]') as HTMLSelectElement
    const options = Array.from(group.options)
    expect(options.find((option) => option.value === 'p4m')?.textContent).toBe('p4m: square, mirrors + quarter turns')
    expect(options.map((option) => option.value)).toContain('p6m')
    fireEvent.change(group, { target: { value: 'p6' } })
    expect(useGraphStore.getState().nodes.find((node) => node.id === 'n1')!.data.properties.group).toBe('p6')
  })

  it('slides Color Trails\' Trail length along a log scale and stores seconds', () => {
    const { container } = renderNode(makeNode('ColorTrails', { ...libraryDefaults('ColorTrails'), trailLength: 14.8051 }))
    openAllGroups(container)
    const slider = container.querySelector('input[type="range"][aria-label^="trail length"]') as HTMLInputElement
    expect(slider).not.toBeNull()
    // The bundled 14.8 s trail sits seven tenths of the way along, not an eighth.
    expect(Number(slider.value) / Number(slider.max)).toBeCloseTo(0.705, 2)
    expect(slider.getAttribute('aria-valuetext')).toBe('14.8051')
    fireEvent.change(slider, { target: { value: String(Number(slider.max) / 3) } })
    const stored = useGraphStore.getState().nodes.find((node) => node.id === 'n1')!.data.properties.trailLength
    // A third of the way along three decades is a decade up: about 1 s.
    expect(stored).toBe(1.1)
  })

  it('adds Beat Transitions to the timing controls of an existing Music Player', () => {
    const { container } = renderNode(makeNode('PatternMaster', { minTime: 4, maxTime: 12 }))
    const header = within(container).getByRole('button', { name: /timing/i })
    if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header)
    const checkbox = within(header.parentElement!).getByRole('checkbox', { name: 'Beat Transitions' }) as HTMLInputElement
    expect(within(header.parentElement!).getByText('Beat Transitions')).toBeTruthy()
    expect(checkbox.checked).toBe(false)
    fireEvent.click(checkbox)
    expect(useGraphStore.getState().nodes.find((node) => node.id === 'n1')!.data.properties.beatTransitions).toBe(true)
  })

  it('shows On and Off sockets and Start on for Toggle', () => {
    const { container, getByText } = renderNode(makeNode('Trigger', { ...libraryDefaults('Trigger'), triggerOp: 'toggle' }))
    expect(container.querySelector('[data-handle="target:on"]')).not.toBeNull()
    expect(container.querySelector('[data-handle="target:off"]')).not.toBeNull()
    expect(container.querySelector('[data-handle="target:trigger"]')).not.toBeNull()
    expect(getByText('Start on')).toBeTruthy()
  })

  it('keeps unused On and Off sockets out of other Trigger variants', () => {
    const { container } = renderNode(makeNode('Trigger', libraryDefaults('Trigger')))
    expect(container.querySelector('[data-handle="target:on"]')).toBeNull()
    expect(container.querySelector('[data-handle="target:off"]')).toBeNull()
  })
  beforeEach(() => {
    useGraphStore.setState({
      nodes: [], edges: [],
      performanceDeck: { pins: [], scenes: [], midiBindings: [], keyBindings: [] },
    })
    useMusicStore.setState({ entries: [] })
    usePreviewStore.setState({ outputs: new Map() })
    useAudioStore.setState({ active: false, bass: 0, mids: 0, treble: 0, beat: false, bpm: 120, spectrum: Array(16).fill(0) })
    useNodeDefaults.setState({ overrides: {}, micOverridesByFqbn: {} })
    useUiStore.setState({ uiEffectsEnabled: true, connectionDrag: null })
    // Default board matches the app's own default (ESP32-S3, which has a GPIO
    // table) so pin-picker tests aren't sensitive to another test's selection.
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    useHardwareInputStore.setState({ button: new Map(), pot: new Map(), encoder: new Map() })
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
    // Collapsible property-group open/closed state is persisted per node type
    // across a whole browser session; reset it so tests don't leak into each
    // other (a group opened in one test would start already-open in the next).
    localStorage.clear()
  })

  it('offers Music Player pattern order for existing nodes and saves a sequential choice', () => {
    const { getByText, getByLabelText } = renderNode(makeNode('PatternMaster', {}))
    fireEvent.click(getByText('Playback'))
    const order = getByLabelText('Pattern Order value') as HTMLSelectElement
    expect(order.value).toBe('Random')
    expect(Array.from(order.options, (option) => option.value)).toEqual(['Random', 'Sequential', 'Sequence', 'Manual'])
    fireEvent.change(order, { target: { value: 'Sequential' } })
    expect(useGraphStore.getState().nodes[0].data.properties.order).toBe('Sequential')
  })

  /*
   * A Touch node draws the controls its panel's screen design publishes.
   *
   * Those ports are minted onto the node by the store, never declared in
   * `NODE_LIBRARY`, which carries the `controls` bundle alone. Reading the
   * library here drew a Touch node with nothing but Controls on it while the
   * saved workspace, the wiring and the generators all had the named ports —
   * so the only symptom was that a slider on the glass could not be wired to
   * anything, with the bundle's refusal ("playercontrols cannot drive a float
   * property") standing in as the explanation.
   */
  it('draws the widget outputs its panel design publishes, not just the bundle', () => {
    const touch = makeNode('TouchInput', { panelId: 'panel' })
    const { getByText, queryByText } = renderNode({
      ...touch,
      data: {
        ...touch.data,
        outputs: [
          ...(touch.data.outputs as { id: string; label: string; dataType: string }[]),
          { id: 'widget:slider:out', label: 'Speed Output', dataType: 'float' },
          { id: 'widget:slider-2:out', label: 'Brightness Output', dataType: 'float' },
        ],
      },
    } as unknown as StudioNodeT)

    expect(getByText('Controls')).toBeTruthy()
    expect(getByText('Speed Output')).toBeTruthy()
    expect(getByText('Brightness Output')).toBeTruthy()
    expect(queryByText('Volume Output')).toBeNull()
  })

  it('renders the node label and port labels', () => {
    const { getByText } = renderNode(makeNode('SolidColor', { r: 255, g: 0, b: 128 }))
    expect(getByText('Solid Color')).toBeTruthy()   // header
    expect(getByText('Color')).toBeTruthy()          // input port label
  })

  it('names the board an output belongs to once the project has two', () => {
    const output = { ...makeNode('MatrixOutput', { ...libraryDefaults('MatrixOutput'), boardId: 'board-2' }), id: 'out' } as StudioNodeT
    const boards = [
      { ...makeNode('Board', { profileId: '' }), id: 'board-root' },
      { ...makeNode('Board', { profileId: '' }), id: 'board-2' },
    ] as StudioNodeT[]
    useGraphStore.setState({ nodes: [boards[0], output], edges: [] })
    const props = { id: output.id, data: output.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const view = render(<StudioNode {...props} />)
    expect(view.queryByText('BOARD 2')).toBeNull()
    act(() => { useGraphStore.setState({ nodes: [...boards, output] }) })
    expect(view.getByText('BOARD 2')).toBeTruthy()
  })

  it('draws every channel on the selected relay module', () => {
    // NODE_LIBRARY declares the one-channel default. The selected physical
    // module is what determines the real port count on this instance.
    const view = renderNode(makeNode('RelayOutput', { partId: 'relay-module-8ch-5v' }))

    for (let channel = 1; channel <= 8; channel += 1) {
      expect(view.getByRole('button', {
        name: new RegExp(`Connect to Relay Module Channel ${channel} input`),
      })).toBeTruthy()
      expect(view.container.querySelector(`[data-handle="target:channel${channel}"]`)).toBeTruthy()
    }
  })

  it('draws all PWM channels and edits the shared address and frequency', () => {
    const view = renderNode(makeNode('PwmDriverOutput', libraryDefaults('PwmDriverOutput')))
    for (let channel = 0; channel < 16; channel += 1) {
      expect(view.getByRole('button', {
        name: new RegExp(`Connect to PWM Driver Channel ${channel} input, float`),
      })).toBeTruthy()
      expect(view.container.querySelector(`[data-handle="target:channel${channel}"]`)).toBeTruthy()
    }
    expect(view.container.querySelector('[data-handle^="source:"]')).toBeNull()
    // Physical pins have one editor on the bench; chip settings live here.
    expect(view.queryByLabelText('sdaPin value')).toBeNull()
    expect(view.queryByLabelText('sclPin value')).toBeNull()
    const address = view.getByLabelText('I2C address value') as HTMLSelectElement
    expect(address.options).toHaveLength(48)
    expect([address.options[0].value, address.options[47].value]).toEqual(['0x40', '0x6F'])
    fireEvent.change(address, { target: { value: '0x41' } })
    const frequency = view.getByLabelText('PWM (Hz) value') as HTMLInputElement
    expect([frequency.min, frequency.max]).toEqual(['24', '1526'])
    fireEvent.change(frequency, { target: { value: '50' } })
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({ i2cAddress: '0x41', pwmHz: 50 })
  })

  it('draws an On socket and a Level field for every lettered channel of a multi-channel power switch', () => {
    const defaults = libraryDefaults('PowerSwitchOutput')
    const view = renderNode(makeNode('PowerSwitchOutput', { ...defaults, partId: 'monkmakes-mosfetti' }))
    for (const [index, letter] of ['A', 'B', 'C', 'D'].entries()) {
      const n = index === 0 ? '' : String(index + 1)
      expect(view.container.querySelector(`[data-handle="target:on${n}"]`)).toBeTruthy()
      // Level is a property input: a field on the node, its socket drawn on demand.
      expect(view.getByLabelText(`level ${letter} value`)).toBeTruthy()
    }
    expect(view.container.querySelector('[data-handle="target:on5"]')).toBeNull()
  })

  it('shows a one-channel power switch no Level rows for channels it does not have', () => {
    const defaults = libraryDefaults('PowerSwitchOutput')
    const view = renderNode(makeNode('PowerSwitchOutput', { ...defaults, partId: 'lr7843-mosfet-module' }))
    expect(view.getByLabelText('level value')).toBeTruthy()
    expect(view.queryByLabelText(/level 2|level B/)).toBeNull()
    expect(view.container.querySelector('[data-handle="target:on2"]')).toBeNull()
  })

  it('exposes Juggle property sockets from the menu and context menu, preserving their type colours', () => {
    const n = makeNode('Juggle', { speed: 0.5, count: 4, palette: 'rainbow' })
    useGraphStore.setState({ nodes: [n], edges: [] })
    function ConnectedNode() {
      const current = useGraphStore((s) => s.nodes[0])
      return <StudioNode {...({ id: current.id, data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)
    expect(view.container.querySelector('[data-handle="target:count"]')).toBeNull()
    expect(view.container.querySelector('[data-handle="source:frame"]')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    fireEvent.click(view.getByRole('menuitem', { name: /Expose input: Count/ }))
    const handle = view.container.querySelector('[data-handle="target:count"]') as HTMLElement
    expect(handle).toBeTruthy()
    expect(handle.parentElement?.contains(view.getByLabelText('count value'))).toBe(true)
    const color = handle.style.background
    fireEvent.contextMenu(view.getByLabelText('speed value'))
    fireEvent.click(view.getByRole('menuitem', { name: /Expose input: Speed/ }))
    expect(view.container.querySelector('[data-handle="target:speed"]')).toBeTruthy()
    act(() => useGraphStore.setState({ edges: [{ id: 'count-wire', source: 'knob', sourceHandle: 'value', target: n.id, targetHandle: 'count' }] }))
    expect((view.container.querySelector('[data-handle="target:count"]') as HTMLElement).style.background).toBe(color)
    expect((view.getByLabelText('count value') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    // A wired socket has no Hide: the wire would go with it. What it offers
    // instead is where the value comes from and a way to pull it.
    expect(view.queryByRole('menuitem', { name: /Hide input: Count/ })).toBeNull()
    expect(view.getByRole('menuitem', { name: /Show what drives Count/ })).toBeTruthy()
    expect(view.getByRole('menuitem', { name: /Disconnect Count/ })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('menu')).toBeNull()
  })

  it('keeps Blend frame ports visible while Opacity is an optional property input', () => {
    const n = makeNode('Blend', { blendMode: 'normal', amount: 0.5 })
    useGraphStore.setState({ nodes: [n], edges: [] })
    function ConnectedNode() {
      const current = useGraphStore((s) => s.nodes[0])
      return <StudioNode {...({ id: current.id, data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)

    expect(view.container.querySelector('[data-handle="target:a"]')).toBeTruthy()
    expect(view.container.querySelector('[data-handle="target:b"]')).toBeTruthy()
    expect(view.container.querySelector('[data-handle="source:frame"]')).toBeTruthy()
    expect(view.container.querySelector('[data-handle="target:amount"]')).toBeNull()

    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    fireEvent.click(view.getByRole('menuitem', { name: /Expose input: Opacity/ }))
    expect(view.container.querySelector('[data-handle="target:amount"]')).toBeTruthy()

    act(() => {
      useGraphStore.setState({
        nodes: [{ ...n, data: { ...n.data, exposedInputs: [] } }],
        edges: [{ id: 'amount-wire', source: 'knob', sourceHandle: 'value', target: n.id, targetHandle: 'amount' }],
      })
    })
    expect(view.container.querySelector('[data-handle="target:amount"]')).toBeTruthy()
  })

  it('marks compatible and incompatible targets during an output drag without changing base port colours', () => {
    const n = makeNode('MatrixOutput', { form: 'matrix', width: 16, height: 16, enabled: true, outputBrightness: 1 })
    useGraphStore.setState({ nodes: [n], edges: [] })
    useUiStore.setState({
      connectionDrag: {
        sourceNodeId: 'solid',
        sourceNodeType: 'SolidColor',
        sourcePortId: 'frame',
        sourceDataType: 'frame',
      },
    })
    const view = renderNode(n)
    const frame = view.container.querySelector('[data-handle="target:frame"]') as HTMLElement
    const frameColor = frame.style.background

    expect(frame.className).toContain('connectionCompatible')
    expect(frame.getAttribute('aria-label')).toContain('Compatible frame target')

    useUiStore.setState({
      connectionDrag: {
        sourceNodeId: 'button',
        sourceNodeType: 'ButtonBank',
        sourcePortId: FIRST_BUTTON_HANDLE,
        sourceDataType: 'bool',
      },
    })
    view.rerender(<StudioNode {...({ id: n.id, data: n.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />)
    const blocked = view.container.querySelector('[data-handle="target:frame"]') as HTMLElement

    expect(blocked.className).toContain('connectionBlocked')
    expect(blocked.style.background).toBe(frameColor)
    expect(blocked.getAttribute('aria-label')).toContain('bool cannot connect to frame')

    // On/off belongs on Enabled, and nowhere near Brightness.
    openAllGroups(view.container)
    const row = (port: string) => view.container.querySelector(`[data-property-input="${n.id}|${port}"]`) as HTMLElement
    expect(row('enabled').className).toContain('connectionCompatible')
    expect(row('brightness').className).toContain('connectionBlocked')
  })

  /*
   * Geometry Field's knobs became property inputs, and the row renderer is
   * generic — it reads the registry rather than a list of node types — so this
   * asserts the registry change reaches the canvas, and that a knob belonging
   * to another formulaType is still a drop target (the wire is allowed; it
   * just draws dark until the variant changes).
   */
  it('offers the chosen field\'s knobs as drop targets and hides the other fields\' rows', () => {
    const n = makeNode('GeometryField', { formulaType: 'fibonacciSpiral', turns: 3, density: 12 })
    useGraphStore.setState({ nodes: [n], edges: [] })
    const view = renderNode(n)
    openAllGroups(view.container)
    for (const key of ['turns', 'tightness', 'speed']) {
      expect(view.container.querySelector(`[data-property-input="${n.id}|${key}"]`), key).toBeTruthy()
    }
    // A row the chosen field does not read is hidden rather than greyed, and
    // its group goes with it.
    for (const key of ['density', 'freqA', 'thickness']) {
      expect(view.container.querySelector(`[data-property-input="${n.id}|${key}"]`), key).toBeNull()
    }
    // No group header for another field (the geometry picker names them all).
    expect(view.queryByRole('button', { name: /Golden Tiling/ })).toBeNull()
    expect(view.queryByRole('button', { name: /Lissajous/ })).toBeNull()
    view.unmount()

    // Exposing the socket keeps its row, disabled, so a wire has a handle.
    n.data.exposedInputs = ['density']
    const exposed = renderNode(n)
    openAllGroups(exposed.container)
    expect(exposed.container.querySelector(`[data-property-input="${n.id}|density"]`)).toBeTruthy()
    expect((exposed.getByLabelText('density value') as HTMLInputElement).disabled).toBe(true)
  })

  it('warns on normalized float sources that need Map Range for a wider property target', () => {
    const n = makeNode('Juggle', { speed: 0.5, count: 4, palette: 'rainbow' })
    useGraphStore.setState({ nodes: [n], edges: [] })
    useUiStore.setState({
      connectionDrag: {
        sourceNodeId: 'pot',
        sourceNodeType: 'PotInput',
        sourcePortId: 'value',
        sourceDataType: 'float',
      },
    })
    const view = renderNode(n)
    const countRow = view.container.querySelector(`[data-property-input="${n.id}|count"]`) as HTMLElement

    expect(countRow.className).toContain('connectionNeedsAdapter')
    expect(countRow.title).toContain('Use Map Range')
    expect(countRow.title).toContain('1–8')
  })

  it('offers a wired property its source and a disconnect, and tags the row as a drop target', () => {
    const n = makeNode('Juggle', { speed: 0.5, count: 4 })
    const pot = { ...makeNode('PotInput', { pin: 34 }), id: 'pot', data: { ...makeNode('PotInput', { pin: 34 }).data, label: 'Speed knob' } }
    useGraphStore.setState({ nodes: [pot, n], edges: [
      { id: 'count-wire', source: 'pot', sourceHandle: 'value', target: n.id, targetHandle: 'count' },
    ] })
    function ConnectedNode() {
      const current = useGraphStore((s) => s.nodes[1])
      return <StudioNode {...({ id: current.id, data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)
    // The row is a drop target whether or not its socket is showing, which is
    // what lets a noodle dropped on it expose and connect in one gesture.
    const row = view.container.querySelector(`[data-property-input="${n.id}|count"]`) as HTMLElement
    expect(row).toBeTruthy()
    expect(row.getAttribute('data-property-type')).toBe('float')
    expect(row.title).toContain('Speed knob · value')

    fireEvent.contextMenu(row)
    expect(view.getByRole('menuitem', { name: /Show what drives Count/ }).textContent)
      .toContain('Speed knob · value')
    fireEvent.click(view.getByRole('menuitem', { name: /Disconnect Count/ }))
    expect(useGraphStore.getState().edges).toEqual([])
    expect((view.getByLabelText('count value') as HTMLInputElement).disabled).toBe(false)
  })

  it('keeps a touch-driven property adjustable from the graph', () => {
    // A pot on Count is read-only because the wire is the only source. A
    // Touch widget is a control that also lives in this app, so the slider
    // stays a remote for it — otherwise wiring Density leaves no way to set it
    // without opening the screen designer and switching to Run.
    const formula = { ...makeNode('GeometryField', { formulaType: 'goldenTiling', density: 12 }), id: 'ff' }
    const panel = { ...makeNode('TransportDisplay', { tftLayout: 'Custom design', displayId: 'screen' }), id: 'panel' }
    const touch = { ...makeNode('TouchInput', { panelId: 'panel' }), id: 'touch' }
    useGraphStore.getState().loadGraph([panel, touch, formula], [], {
      nodes: [panel, touch, formula],
      edges: [],
      displayDocuments: { screen: createDisplayDocument('screen', 240, 320) },
    } as never)
    connectTouchControl('touch', 'ff', 'density')
    const current = useGraphStore.getState().nodes.find((node) => node.id === 'ff')!
    function ConnectedNode() {
      const node = useGraphStore((s) => s.nodes.find((entry) => entry.id === 'ff') ?? current)
      return <StudioNode {...({ id: node.id, data: node.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)
    const slider = view.getByLabelText('density value') as HTMLInputElement
    expect(slider.disabled).toBe(false)
    fireEvent.change(slider, { target: { value: '8' } })
    const widgetId = useGraphStore.getState().displayDocuments.screen.widgets[0].id
    expect(useDisplayRuntimeStore.getState().sampleDisplayWidgetOutput('screen', widgetId, 1)).toBe(8)
    expect(useGraphStore.getState().nodes.find((node) => node.id === 'ff')?.data.properties.density).toBe(8)
  })

  it('offers the place-on-screen shortcut only where it would do something', () => {
    // The row hint is the whole discovery surface for a modifier nobody would
    // guess at, so it is named while the noodle is in the air — and only when
    // the drag's own panel is the one the live overlay is showing, since
    // advertising it anywhere else would promise a placement the gate refuses.
    const formula = { ...makeNode('GeometryField', { formulaType: 'goldenTiling', density: 12 }), id: 'ff' }
    const panel = { ...makeNode('TransportDisplay', { tftLayout: 'Custom design', displayId: 'screen' }), id: 'panel' }
    const touch = { ...makeNode('TouchInput', { panelId: 'panel' }), id: 'touch' }
    useGraphStore.getState().loadGraph([panel, touch, formula], [], {
      nodes: [panel, touch, formula],
      edges: [],
      displayDocuments: { screen: createDisplayDocument('screen', 240, 320) },
    } as never)
    const drag = {
      sourceNodeId: 'touch',
      sourceNodeType: 'TouchInput',
      sourcePortId: TOUCH_CONTROL_ADD_HANDLE,
      sourceDataType: TOUCH_CONTROL_ADD_DATA_TYPE,
    }
    const current = useGraphStore.getState().nodes.find((node) => node.id === 'ff')!
    const props = { id: 'ff', data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>

    useUiStore.setState({ connectionDrag: { ...drag, canPlaceOnVisibleScreen: true } })
    const view = render(<StudioNode {...props} />)
    openAllGroups(view.container)
    const row = () => view.container.querySelector('[data-property-input="ff|density"]') as HTMLElement
    expect(row().title).toContain('Creates a Slider for Density')
    expect(row().title).toContain('Hold Ctrl')

    // Same drop, no visible glass of its own: the control still gets made, so
    // the hint still says what it will make — it just stops promising more.
    useUiStore.setState({ connectionDrag: { ...drag, canPlaceOnVisibleScreen: false } })
    view.rerender(<StudioNode {...props} />)
    expect(row().title).toContain('Creates a Slider for Density')
    expect(row().title).not.toContain('Hold Ctrl')
    useUiStore.setState({ connectionDrag: null })
  })

  it('keeps connected optional inputs on loaded and collapsed nodes', () => {
    const n = makeNode('Juggle', { speed: 0.5, count: 4 })
    n.data.exposedInputs = []
    useGraphStore.setState({ nodes: [n], edges: [{ id: 'count-wire', source: 'knob', sourceHandle: 'value', target: n.id, targetHandle: 'count' }] })
    const props = { id: n.id, data: n.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const view = render(<StudioNode {...props} />)
    expect(view.container.querySelectorAll('[data-handle="target:count"]')).toHaveLength(1)
    view.rerender(<StudioNode {...props} data={{ ...n.data, minimized: true }} />)
    const handle = view.container.querySelector('[data-handle="target:count"]') as HTMLElement
    expect(handle).toBeTruthy()
    expect(handle.style.top).toBe('50%')
  })

  /*
   * An action input is a press with no property behind it, so it has no field
   * row to carry its socket the way an exposed property does. Exposing one has
   * to draw it as a port row of its own: filtering it out of the always-drawn
   * rows and drawing it nowhere else left the Palette Bank, whose only inputs
   * are Next and Previous, with no input sockets at all.
   */
  it('draws the Palette Bank Next and Previous sockets by default, each on its own port row', () => {
    const view = renderNode(makeNode('PaletteBank', { palettes: ['ocean', 'lava'] }))
    for (const [port, label] of [['next', 'Next'], ['previous', 'Previous']]) {
      const handles = view.container.querySelectorAll(`[data-handle="target:${port}"]`)
      expect(handles, port).toHaveLength(1)
      const row = handles[0].parentElement as HTMLElement
      expect(within(row).getByText(label)).toBeTruthy()
      // Still a landing spot for the Touch node's add-control socket.
      expect(row.getAttribute('data-property-input')).toBe(`n1|${port}`)
    }
  })

  it('shows select options by name rather than by their stored ids', () => {
    const trigger = renderNode(makeNode('Trigger', { triggerOp: 'oneShot' }))
    const operation = trigger.getByLabelText('operation value') as HTMLSelectElement
    expect(operation.value).toBe('oneShot')
    expect(operation.selectedOptions[0].textContent).toBe('One Shot')
    expect([...operation.options].map((option) => option.textContent)).toContain('Pulse Divider')
    trigger.unmount()

    const harmony = renderNode(makeNode('HarmonyPalette', { harmony: 'splitComplementary' }))
    expect((harmony.getByLabelText('harmony value') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Split complementary')
  })

  it('draws a Gradient Sampler\'s two colours as swatches that write their channel triples', () => {
    const view = renderNode(makeNode('GradientSampler', { t: 0, rA: 0, gA: 200, bA: 255, rB: 255, gB: 0, bB: 255, mixMode: 'rgb' }))
    const keys = [...view.container.querySelectorAll('[class*="propKey"]')].map((key) => key.textContent ?? '')
    expect(keys).toEqual(expect.arrayContaining(['color A', 'color B']))
    for (const raw of ['red A', 'green A', 'blue B']) expect(keys).not.toContain(raw)
    const colorB = view.getByLabelText('Gradient Sampler color B') as HTMLInputElement
    expect(colorB.value).toBe('#ff00ff')
    fireEvent.change(colorB, { target: { value: '#102030' } })
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({ rB: 16, gB: 32, bB: 48, rA: 0, gA: 200, bA: 255 })
  })

  it('runs the HSV → RGB Hue slider to 255 on the 0–255 wheel', () => {
    const degrees = renderNode(makeNode('HSVToRGB', { hueUnits: 'degrees', h: 200 }))
    expect((degrees.getByLabelText('hue value') as HTMLInputElement).max).toBe('360')
    degrees.unmount()
    const bytes = renderNode(makeNode('HSVToRGB', { hueUnits: 'bytes', h: 200 }))
    expect((bytes.getByLabelText('hue value') as HTMLInputElement).max).toBe('255')
    expect((bytes.getByLabelText('hue units value') as HTMLSelectElement).selectedOptions[0].textContent).toBe('0–255 wheel')
  })

  it('keeps the Palette Bank palette list off the generic property rows', () => {
    // As a text row the array read `ocean,lava`, and typing into it emptied the bank.
    const view = renderNode(makeNode('PaletteBank', { palettes: ['ocean', 'lava'], blend: 16 }))
    const keys = [...view.container.querySelectorAll('[class*="propKey"]')].map((key) => key.textContent ?? '')
    expect(keys).not.toContain('palettes')
    expect(view.container.querySelector('input[value="ocean,lava"]')).toBeNull()
  })

  it('draws an exposed action input while it is exposed or wired, and not otherwise', () => {
    const n = makeNode('PaletteBank', { palettes: ['ocean', 'lava'] })
    useGraphStore.setState({ nodes: [n], edges: [] })
    function ConnectedNode() {
      const current = useGraphStore((s) => s.nodes[0])
      return <StudioNode {...({ id: current.id, data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)

    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    fireEvent.click(view.getByRole('menuitem', { name: /Hide action: Previous/ }))
    expect(view.container.querySelector('[data-handle="target:previous"]')).toBeNull()
    expect(view.container.querySelector('[data-handle="target:next"]')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    fireEvent.click(view.getByRole('menuitem', { name: /Expose action: Previous/ }))
    expect(view.container.querySelector('[data-handle="target:previous"]')).toBeTruthy()

    // An edge overrides the list, exactly as it does for a property socket.
    act(() => {
      useGraphStore.setState({
        nodes: [{ ...n, data: { ...n.data, exposedInputs: [] } }],
        edges: [{ id: 'next-wire', source: 'btn', sourceHandle: FIRST_BUTTON_HANDLE, target: n.id, targetHandle: 'next' }],
      })
    })
    expect(view.container.querySelector('[data-handle="target:next"]')).toBeTruthy()
    expect(view.container.querySelector('[data-handle="target:previous"]')).toBeNull()
  })

  it('keeps an LED output action hidden until it is exposed, then gives it a socket', () => {
    const n = makeNode('MatrixOutput', { form: 'matrix', width: 16, height: 16, enabled: true, outputBrightness: 1 })
    useGraphStore.setState({ nodes: [n], edges: [] })
    function ConnectedNode() {
      const current = useGraphStore((s) => s.nodes[0])
      return <StudioNode {...({ id: current.id, data: current.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />
    }
    const view = render(<ConnectedNode />)
    expect(view.container.querySelector('[data-handle="target:ledToggle"]')).toBeNull()

    fireEvent.click(view.getByRole('button', { name: 'Expose input…' }))
    fireEvent.click(view.getByRole('menuitem', { name: /Expose action: Toggle blackout/ }))
    expect(view.container.querySelectorAll('[data-handle="target:ledToggle"]')).toHaveLength(1)
    expect(view.container.querySelector('[data-handle="target:brightnessUp"]')).toBeNull()
  })

  it('shows the active clock layout instead of unrelated display choices', () => {
    const rtc = { ...makeNode('RTCInput', {}), id: 'rtc' }
    const panel = { ...makeNode('TransportDisplay', { tftLayout: 'Now Playing' }), id: 'panel' }
    useGraphStore.setState({
      nodes: [rtc, panel],
      edges: [{
        id: 'clock-screen', source: rtc.id, sourceHandle: 'display',
        target: panel.id, targetHandle: 'display',
      } as never],
    })
    const props = { id: panel.id, data: panel.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const view = render(<StudioNode {...props} />)
    const layout = view.getByLabelText('layout value') as HTMLSelectElement

    expect(layout.value).toBe('Clock')
    expect([...layout.options].map((option) => option.value)).toEqual(['Clock', 'Diagnostics', 'Custom design'])

    fireEvent.change(layout, { target: { value: 'Diagnostics' } })
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === panel.id)?.data.properties.tftLayout)
      .toBe('Diagnostics')
  })

  /*
   * Every layout stays selectable, the panel's own design among them.
   *
   * Opening a design used to lock the dropdown for good, so a panel that had
   * ever had one could never show a fixed layout again. Now the dropdown
   * decides: a fixed layout sets the design aside, Custom design brings it
   * back as it was.
   */
  it('keeps every layout selectable on a panel with a screen design, and sets the design aside', () => {
    const player = { ...makeNode('PatternMaster', {}), id: 'player' }
    const panel = {
      ...makeNode('TransportDisplay', { tftLayout: 'Custom design', displayId: 'design' }),
      id: 'panel',
    }
    useGraphStore.setState({
      nodes: [player, panel],
      edges: [{
        id: 'player-screen', source: player.id, sourceHandle: 'display',
        target: panel.id, targetHandle: 'display',
      } as never],
    })
    const props = { id: panel.id, data: panel.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const view = render(<StudioNode {...props} />)
    const layout = view.getByLabelText('layout value') as HTMLSelectElement

    expect(layout.disabled).toBe(false)
    expect(layout.value).toBe('Custom design')
    expect([...layout.options].map((option) => option.value))
      .toEqual(['Now Playing', 'Fixed Transport', 'Diagnostics', 'Custom design'])

    fireEvent.change(layout, { target: { value: 'Fixed Transport' } })
    const properties = useGraphStore.getState().nodes.find((entry) => entry.id === panel.id)!.data.properties
    expect(properties.tftLayout).toBe('Fixed Transport')
    // Set aside, not deleted: choosing Custom design again brings it back.
    expect(properties.displayId).toBe('design')
  })

  it('leaves the fixed layout editable on a panel with no screen design', () => {
    const player = { ...makeNode('PatternMaster', {}), id: 'player' }
    const panel = {
      ...makeNode('TransportDisplay', { tftLayout: 'Now Playing', displayId: '' }),
      id: 'panel',
    }
    useGraphStore.setState({
      nodes: [player, panel],
      edges: [{
        id: 'player-screen', source: player.id, sourceHandle: 'display',
        target: panel.id, targetHandle: 'display',
      } as never],
    })
    const props = { id: panel.id, data: panel.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const view = render(<StudioNode {...props} />)

    expect((view.getByLabelText('layout value') as HTMLSelectElement).disabled).toBe(false)
  })

  it('minimizes to the header and node type, preserves port handles, restores, and deletes', () => {
    const node = makeNode('SolidColor', { r: 255, g: 0, b: 128 })
    const view = renderNode(node)

    fireEvent.click(view.getByRole('button', { name: 'Minimize Solid Color node' }))
    const minimized = useGraphStore.getState().nodes[0]
    expect(minimized.data.minimized).toBe(true)

    view.rerender(<StudioNode {...({ id: minimized.id, data: minimized.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />)
    expect(view.queryByText('Color')).toBeNull()
    expect(view.getByText('FRAME · SHAPES & TEXT')).toBeTruthy()
    expect(view.getByLabelText('Node type: FRAME · SHAPES & TEXT')).toBeTruthy()
    expect(view.getByText('Fills the matrix with one color.')).toBeTruthy()
    expect(view.container.querySelector('[data-handle="source:frame"]')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: 'Restore Solid Color node' }))
    const restored = useGraphStore.getState().nodes[0]
    expect(restored.data.minimized).toBe(false)

    view.rerender(<StudioNode {...({ id: restored.id, data: restored.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>)} />)
    expect(view.getByText('Color')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: 'Delete Solid Color node' }))
    expect(useGraphStore.getState().nodes).toHaveLength(0)
  })

  it('keeps the controller board delete control disabled', () => {
    const { getByRole } = renderNode(makeNode('Board', { profileId: '' }))
    expect((getByRole('button', { name: 'Delete Board node' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('renders named Button Bank rows and a trailing connection socket', () => {
    const { getByText, getByRole, container } = renderNode(makeNode('ButtonBank', {
      buttons: [{ id: 'play', label: 'Play / Pause', pin: 12, pullup: true }],
    }))

    expect(getByText('Play / Pause')).toBeTruthy()
    expect(getByText('GPIO 12')).toBeTruthy()
    expect(getByText('Add button…')).toBeTruthy()
    expect(getByRole('button', { name: 'Press Play / Pause' })).toBeTruthy()
    const button = container.querySelector('[data-handle="source:button-play"]') as HTMLElement
    const trailing = container.querySelector('[data-handle="source:add-button"]') as HTMLElement
    expect(button).toBeTruthy()
    expect(trailing).toBeTruthy()
    // Both are bool sockets: the vocabulary's small square (portSymbols.ts).
    expect(button.style.width).toBe('10px')
    expect(button.style.height).toBe('10px')
    expect(trailing.style.width).toBe('10px')
    expect(trailing.style.height).toBe('10px')
    expect(trailing.style.backgroundColor).toBe(button.style.backgroundColor)
  })

  it('draws the transport rows and keeps the rest behind Expose input', () => {
    const { container, getByText } = renderNode(makeNode('ControlMap', {}))
    for (const port of ['controlsIn', 'playPause', 'previous', 'next', 'volume']) {
      expect(container.querySelector(`[data-handle="target:${port}"]`), port).toBeTruthy()
    }
    expect(container.querySelector('[data-handle="target:patternNext"]')).toBeNull()
    expect(getByText('Expose input…')).toBeTruthy()
  })

  it('visually distinguishes Player Controls button and potentiometer sockets', () => {
    const { container } = renderNode(makeNode('ControlMap', {}))
    const button = container.querySelector('[data-handle="target:playPause"]') as HTMLElement
    const potentiometer = container.querySelector('[data-handle="target:volume"]') as HTMLElement

    expect(button.title).toBe('Play / Pause · bool')
    expect(potentiometer.title).toBe('Volume · float')
    // Colour and shape both differ: bool is a small square, float a circle.
    expect(button.style.backgroundColor).not.toBe(potentiometer.style.backgroundColor)
    expect(button.style.borderRadius).toBe('1px')
    expect(potentiometer.style.borderRadius).toBe('50%')
  })

  it('previews with the computer microphone when no microphone is on the bench', () => {
    const { getByText, getByRole, queryByText } = renderNode(makeNode('Audio', { sourceId: '' }))
    expect(getByText('Previewing with the computer’s microphone.')).toBeTruthy()
    expect(getByText('Add a microphone on the Hardware tab so the board can hear the room too.')).toBeTruthy()
    expect(queryByText('Audio reactivity is disabled.')).toBeNull()
    const source = getByRole('combobox', { name: 'Audio source' }) as HTMLSelectElement
    expect(source.value).toBe('kind:microphone')
    expect([...source.options].map((option) => option.text)).toEqual([
      'Microphone',
      'Line Input',
      'Audio Decoder',
    ])
    expect([...source.options].every((option) => !option.disabled)).toBe(true)
  })

  it('keeps an unavailable source selected and explains how to enable it', async () => {
    const audio = makeNode('Audio', { sourceId: '' })
    const { getByRole, getByText, queryByText } = renderNode(audio)
    const source = getByRole('combobox', { name: 'Audio source' }) as HTMLSelectElement

    fireEvent.change(source, { target: { value: 'kind:decoder' } })
    await waitFor(() => expect(source.value).toBe('kind:decoder'))
    expect(getByText('Audio reactivity is disabled.')).toBeTruthy()

    fireEvent.change(source, { target: { value: 'kind:microphone' } })
    await waitFor(() => expect(source.value).toBe('kind:microphone'))
    expect(getByText('Previewing with the computer’s microphone.')).toBeTruthy()

    const selectedAudio = useGraphStore.getState().nodes.find((node) => node.id === audio.id)!
    const mic = { ...makeNode('MicInput', { partId: 'inmp441-i2s-microphone' }), id: 'mic' } as StudioNodeT
    act(() => useGraphStore.setState({ nodes: [selectedAudio, mic], edges: [] }))

    await waitFor(() => {
      expect([...source.options].map((option) => option.text)).toContain('Microphone - INMP441')
      expect(queryByText('Previewing with the computer’s microphone.')).toBeNull()
    })
  })

  it('resolves the default Microphone choice when hardware is already attached', () => {
    const audio = makeNode('Audio', { sourceId: 'kind:microphone' })
    const mic = { ...makeNode('MicInput', { partId: 'inmp441-i2s-microphone' }), id: 'mic' } as StudioNodeT
    useGraphStore.setState({ nodes: [audio, mic], edges: [] })
    const props = { id: audio.id, data: audio.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { getByRole, getByLabelText } = render(<StudioNode {...props} />)

    expect((getByRole('combobox', { name: 'Audio source' }) as HTMLSelectElement).value).toBe('kind:microphone')
    expect([...((getByRole('combobox', { name: 'Audio source' }) as HTMLSelectElement).options)].map((option) => option.text)).toContain('Microphone - INMP441')
    expect(getByLabelText('Audio source routing').textContent).toContain('In appComputer microphone')
    expect(getByLabelText('Audio source routing').textContent).toContain('ExternalINMP441 on hardware')
    expect(getByLabelText('Microphone gain')).toBeTruthy()
  })

  it('shows that Audio Decoder maps the in-app player to the hardware player', () => {
    const audio = makeNode('Audio', { sourceId: 'kind:decoder' })
    const sd = { ...makeNode('SDCard', {}), id: 'sd' } as StudioNodeT
    const amp = { ...makeNode('Amplifier', {}), id: 'amp' } as StudioNodeT
    const player = { ...makeNode('PatternMaster', {}), id: 'player' } as StudioNodeT
    useGraphStore.setState({ nodes: [audio, sd, amp, player], edges: [] })
    const props = { id: audio.id, data: audio.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { getByLabelText } = render(<StudioNode {...props} />)

    expect(getByLabelText('Audio source routing').textContent).toContain('In appIn-app Music Player')
    expect(getByLabelText('Audio source routing').textContent).toContain('ExternalMusic Player on hardware')
  })

  it('incorporates the selected microphone controls into Audio', () => {
    const audio = { ...makeNode('Audio', { sourceId: 'mic' }), id: 'audio' } as StudioNodeT
    const mic = {
      ...makeNode('MicInput', { partId: 'inmp441-i2s-microphone', gain: 1, serialDebug: false }),
      id: 'mic',
    } as StudioNodeT
    const profile = BOARD_PROFILES.find((entry) => entry.compatibleFqbns.includes(useUploadStore.getState().selectedFqbn))!
    const board = { ...makeNode('Board', { profileId: profile.id }), id: 'board' } as StudioNodeT
    useGraphStore.setState({ nodes: [audio, mic, board], edges: [] })
    const props = { id: audio.id, data: audio.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { getByRole, getByLabelText } = render(<StudioNode {...props} />)

    expect(getByRole('img', { name: /microphone/i })).toBeTruthy()
    fireEvent.change(getByLabelText('Microphone gain'), { target: { value: '3.4' } })
    expect((getByLabelText('Microphone noise gate') as HTMLInputElement).value).toBe('500')
    fireEvent.change(getByLabelText('Microphone noise gate'), { target: { value: '1200' } })
    fireEvent.click(getByLabelText('Microphone serial debug'))

    const saved = useGraphStore.getState().nodes.find((node) => node.id === 'mic')
    expect(saved?.data.properties).toMatchObject({ gain: 3.4, noiseGate: 1200, serialDebug: true })
  })

  it('gives a selected line input the shared level controls on Audio', () => {
    const audio = { ...makeNode('Audio', { sourceId: 'line' }), id: 'audio' } as StudioNodeT
    const line = { ...makeNode('LineInput', { gain: 1, noiseGate: 500 }), id: 'line' } as StudioNodeT
    useGraphStore.setState({ nodes: [audio, line], edges: [] })
    const props = { id: audio.id, data: audio.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { getByLabelText, queryByLabelText } = render(<StudioNode {...props} />)

    fireEvent.change(getByLabelText('Line input noise gate'), { target: { value: '800' } })
    expect(queryByLabelText('Set microphone default')).toBeNull()
    const saved = useGraphStore.getState().nodes.find((node) => node.id === 'line')
    expect(saved?.data.properties).toMatchObject({ noiseGate: 800 })
  })

  it('shows a colour swatch for r/g/b properties', () => {
    const { container } = renderNode(makeNode('SolidColor', { r: 255, g: 0, b: 128 }))
    const color = container.querySelector('input[type="color"]') as HTMLInputElement
    expect(color).toBeTruthy()
    expect(color.value).toBe('#ff0080')
  })

  it('pinning a property from its row adds it to the performance deck; clicking again unpins it', () => {
    const { container, getByLabelText } = renderNode(makeNode('Shape', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, filled: false, edge: '#ff0000' }))
    openAllGroups(container)
    const pinBtn = getByLabelText('Pin size to Control Deck')
    fireEvent.click(pinBtn)
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(1)
    expect(useGraphStore.getState().performanceDeck.pins[0]).toMatchObject({ nodeId: 'n1', propertyKey: 'size' })

    const unpinBtn = getByLabelText('Unpin size from Control Deck')
    fireEvent.click(unpinBtn)
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(0)
  })

  it('does not show a pin affordance for a wired (connection-driven) property', () => {
    useGraphStore.setState({
      nodes: [makeNode('Shape', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, filled: false, edge: '#ff0000' })],
      edges: [{ id: 'e1', source: 'src', target: 'n1', sourceHandle: 'value', targetHandle: 'size' } as never],
    })
    const props = { id: 'n1', data: useGraphStore.getState().nodes[0].data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { queryByLabelText } = render(<StudioNode {...props} />)
    expect(queryByLabelText('Pin size to Control Deck')).toBeNull()
  })

  it('editing a plain number field updates the node property in the store', () => {
    // Line's end points in pixels are free numeric/expression inputs.
    const { container } = renderNode(makeNode('Line', { units: 'pixels', x1: 0, y1: 0, x2: 7, y2: 7 }))
    const num = container.querySelector('input[aria-label="x1 value or expression"]') as HTMLInputElement
    expect(num).toBeTruthy()
    fireEvent.change(num, { target: { value: '5' } })
    expect(useGraphStore.getState().nodes[0].data.properties.x1).toBe(5)
  })

  it('draws Line ends as 0–1 sliders until Units is Pixels', () => {
    const { container } = renderNode(makeNode('Line', { units: 'normalized', x1: 0, y1: 0, x2: 1, y2: 1 }))
    expect(container.querySelector('input[aria-label="x1 value or expression"]')).toBeNull()
  })

  it('stores dimension expressions and marks invalid source without erasing it', () => {
    const initial = renderNode(makeNode('Random', { min: 0, max: 1 }))
    const max = initial.getByLabelText('max value or expression') as HTMLInputElement

    fireEvent.change(max, { target: { value: 'h - 2' } })
    expect(useGraphStore.getState().nodes[0].data.properties.max).toBe('h - 2')
    initial.unmount()

    const valid = renderNode(makeNode('Random', { min: 0, max: 'h - 2' }))
    const validMax = valid.getByLabelText('max value or expression') as HTMLInputElement
    expect(validMax.getAttribute('aria-invalid')).toBeNull()
    expect(validMax.closest('[title]')?.getAttribute('title')).toContain('h - 2 = 14')
    valid.unmount()

    const invalid = renderNode(makeNode('Random', { min: 0, max: 'h +' }))
    expect((invalid.getByLabelText('max value or expression') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true')
  })

  it('shows colour swatches for Shape fill/edge and updates the hex property', () => {
    const { container } = renderNode(makeNode('Shape', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, filled: true, fill: '#00ff00', edge: '#ff0000' }))
    openAllGroups(container)
    const colors = Array.from(container.querySelectorAll('input[type="color"]')) as HTMLInputElement[]
    expect(colors).toHaveLength(2)
    expect(colors[0].value).toBe('#00ff00')
    expect(colors[1].value).toBe('#ff0000')
    fireEvent.change(colors[0], { target: { value: '#112233' } })
    expect(useGraphStore.getState().nodes[0].data.properties.fill).toBe('#112233')
  })

  it('shows Math a/b as inline text fields and writes numeric values back', () => {
    const { container } = renderNode(makeNode('Math', { mathOp: 'add' }))
    const textInputs = Array.from(container.querySelectorAll('input[type="text"]')) as HTMLInputElement[]
    expect(textInputs).toHaveLength(2)
    expect(textInputs.map((input) => input.value)).toEqual(['0', '0'])
    fireEvent.change(textInputs[0], { target: { value: '2.5' } })
    expect(useGraphStore.getState().nodes[0].data.properties.a).toBe(2.5)
  })

  it('renders a slider for speed and updates the property', () => {
    const { container, getByLabelText } = renderNode(makeNode('Noise', { speed: 1, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    const range = getByLabelText('speed value') as HTMLInputElement
    expect(range.type).toBe('range')
    expect(range.min).toBe('0')
    expect(range.max).toBe('1')   // speed is now a normalised 0–1 slider
    fireEvent.change(range, { target: { value: '0.5' } })
    expect(useGraphStore.getState().nodes[0].data.properties.speed).toBe(0.5)
  })

  it('temporarily accepts validated keyboard input after a slider double-click', () => {
    const { container, getByLabelText } = renderNode(makeNode('Noise', { speed: 0.5, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    const range = getByLabelText('speed value') as HTMLInputElement

    fireEvent.doubleClick(range)
    const editor = getByLabelText('speed value') as HTMLInputElement
    expect(editor.type).toBe('text')
    expect(editor.value).toBe('0.5')

    fireEvent.change(editor, { target: { value: '0.73' } })
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(useGraphStore.getState().nodes[0].data.properties.speed).toBe(0.73)
    expect(container.querySelector('input[type="range"]')).toBeTruthy()
  })

  it('opens the slider editor from the keyboard with Enter', () => {
    const { container, getByLabelText } = renderNode(makeNode('Noise', { speed: 0.5, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    fireEvent.keyDown(getByLabelText('speed value'), { key: 'Enter' })
    const editor = getByLabelText('speed value') as HTMLInputElement
    expect(editor.type).toBe('text')
    fireEvent.change(editor, { target: { value: '0.25' } })
    fireEvent.blur(editor)
    expect(useGraphStore.getState().nodes[0].data.properties.speed).toBe(0.25)
    expect(container.querySelector('input[type="range"]')).toBeTruthy()
  })

  it('keeps Control Deck pin buttons out of the Tab order', () => {
    const { container } = renderNode(makeNode('Noise', { speed: 0.5, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    const pins = container.querySelectorAll('button[aria-label$="to Control Deck"]')
    expect(pins.length).toBeGreaterThan(0)
    for (const pin of pins) expect(pin.getAttribute('tabindex')).toBe('-1')
  })

  it('rejects invalid, out-of-range, and off-step slider keyboard input', () => {
    const { container, getByLabelText } = renderNode(makeNode('Noise', { speed: 0.5, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    fireEvent.doubleClick(getByLabelText('speed value'))
    const editor = getByLabelText('speed value') as HTMLInputElement

    for (const badValue of ['not a number', '2', '0.735']) {
      fireEvent.change(editor, { target: { value: badValue } })
      fireEvent.keyDown(editor, { key: 'Enter' })
      expect(editor.getAttribute('aria-invalid')).toBe('true')
      expect(useGraphStore.getState().nodes[0].data.properties.speed).toBe(0.5)
    }
  })

  it('renders FastLED MicInput gain and noise gate without the retired custom conditioner controls', () => {
    const { container } = renderNode(makeNode('MicInput', {
      gain: 1,
      i2sWs: 39,
      i2sSck: 40,
      i2sSd: 41,
      channel: 'Left',
      serialDebug: false,
    }))
    fireEvent.click(within(container).getByText('Levels'))
    expect(container.querySelectorAll('input[type="range"]')).toHaveLength(2)
    expect(container.textContent).toContain('noise gate')
    expect(container.textContent).not.toContain('AGC')
    expect(within(container).queryByText('I2S Pins')).toBeNull()
    expect(within(container).queryByLabelText('channel value')).toBeNull()
    expect(useGraphStore.getState().nodes[0].data.properties).not.toHaveProperty('agc')
  })

  it('keeps a pinned "set default" override in sync with later pin edits', () => {
    // Regression test: "Set Default" used to snapshot properties once at
    // check-time, so editing a pin like MicInput's i2sWs afterwards left the
    // saved default stale at the old value.
    const first = renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
    }))
    const checkbox = first.container.querySelector(
      '[title="Remember these settings as the default for new Microphone nodes"] input[type="checkbox"]'
    ) as HTMLInputElement
    expect(checkbox).toBeTruthy()
    fireEvent.click(checkbox)
    expect(useNodeDefaults.getState().micOverridesByFqbn['esp32:esp32:esp32s3']?.i2sWs).toBe(39)
    first.unmount()

    // React Flow re-renders the node with fresh store data after an edit —
    // simulate that by rendering again with the pin changed.
    renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 5, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
    }))
    expect(useNodeDefaults.getState().micOverridesByFqbn['esp32:esp32:esp32s3']?.i2sWs).toBe(5)
  })

  it('disables a microphone node and shows the board message on an incompatible board', () => {
    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    const mic = renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
    }))

    expect(mic.getByText(micUnsupportedMessage(undefined))).toBeTruthy()
    expect(mic.getByText(/INMP441 microphone does not work/)).toBeTruthy()
    expect(Array.from(mic.container.querySelectorAll('input, select')).every((control) => (
      (control as HTMLInputElement | HTMLSelectElement).disabled
    ))).toBe(true)
    expect(mic.container.querySelector('[data-handle="source:audio"]')?.getAttribute('aria-disabled')).toBe('true')
  })

  // The board is what refuses, so the banner has to name the module the node
  // actually carries. A fixed "the inmp441 microphone..." was right while the
  // app offered one module and sends the owner of either other module looking
  // at their wiring instead of their board.
  it('names the module the node carries in the board message', () => {
    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    const mic = renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
      partId: 'ics-43434-i2s-microphone',
    }))

    expect(mic.getByText(/ICS-43434 microphone does not work/)).toBeTruthy()
    expect(mic.queryByText(/INMP441/)).toBeNull()
  })

  it('disables an INMP441 node and says when no board is selected', () => {
    const mic = renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
    }), { board: false })

    expect(mic.getByText(MIC_NO_BOARD_MESSAGE)).toBeTruthy()
    expect(Array.from(mic.container.querySelectorAll('input, select')).every((control) => (
      (control as HTMLInputElement | HTMLSelectElement).disabled
    ))).toBe(true)
    expect(mic.container.querySelector('[data-handle="source:audio"]')?.getAttribute('aria-disabled')).toBe('true')
  })

  it('anchors connection handles to their port rows', () => {
    const { container } = renderNode(makeNode('FFTAnalyzer', { bands: 24, gain: 1, smoothing: 0.72 }))
    const audio = container.querySelector('[data-handle="target:audio"]') as HTMLElement
    const bass = container.querySelector('[data-handle="source:bass"]') as HTMLElement
    const mids = container.querySelector('[data-handle="source:mids"]') as HTMLElement

    // Handles follow the real row layout instead of duplicating preview/widget
    // heights in TypeScript, so any body content can change without drift.
    expect(audio.parentElement?.className).toContain('portRow')
    expect(bass.parentElement?.className).toContain('portRow')
    expect(mids.parentElement?.className).toContain('portRow')
    expect(audio.style.top).toBe('50%')
    expect(bass.style.top).toBe('50%')
    expect(mids.style.top).toBe('50%')
    expect(audio.style.left).toBe('-8px')
    expect(bass.style.right).toBe('-8px')
  })

  it('names connection handles and gives each node one Tab stop for its ports', () => {
    const n = makeNode('FFTAnalyzer', { bands: 24, gain: 1, smoothing: 0.72 })
    useGraphStore.setState({ nodes: [n], edges: [] })
    const props = { id: n.id, data: n.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    // React Flow wraps each node in `.react-flow__node`; the arrow keys walk
    // the ports inside it.
    const { container, getByRole } = render(<div className="react-flow__node"><StudioNode {...props} /></div>)
    const input = getByRole('button', { name: /Connect to FFT Analyzer Audio input/ })
    const output = getByRole('button', { name: /Connect from FFT Analyzer Bass output/ })
    const ports = Array.from(container.querySelectorAll<HTMLElement>('[role="button"][data-handle]'))
    expect(ports).toHaveLength(4)

    // Tab walks the properties plus one stop for the ports: the first port.
    expect(input.getAttribute('tabindex')).toBe('0')
    expect(ports.filter((port) => port.getAttribute('tabindex') === '0')).toEqual([input])

    // From there the arrow keys step through the node's ports and wrap.
    input.focus()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(ports[1])
    fireEvent.keyDown(ports[1], { key: 'End' })
    expect(document.activeElement).toBe(ports[3])
    fireEvent.keyDown(ports[3], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(ports[0])
    fireEvent.keyDown(ports[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(ports[3])

    const click = vi.spyOn(output as HTMLElement, 'click')
    fireEvent.keyDown(output, { key: 'Enter' })
    expect(click).toHaveBeenCalledOnce()
  })

  it('programmatically labels common property controls', () => {
    const noise = renderNode(makeNode('Noise', { speed: 1, scale: 1, palette: 'rainbow', seed: 0 }))
    openAllGroups(noise.container)
    expect(noise.getByLabelText('speed value')).toBeTruthy()
    expect(noise.getByLabelText('scale value')).toBeTruthy()
    expect(noise.getByLabelText('palette value')).toBeTruthy()
    noise.unmount()

    const shape = renderNode(makeNode('Shape', {
      shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, wrap: false, filled: true, fill: '#00ff00', edge: '#ff0000',
    }))
    openAllGroups(shape.container)
    expect(shape.getByLabelText('filled')).toBeTruthy()
    expect(shape.getByLabelText('fill color')).toBeTruthy()
    expect(shape.getByLabelText('size value')).toBeTruthy()
  })

  it('labels freeform node editors', () => {
    expect(renderNode(makeNode('Comment', { text: 'Note' })).getByLabelText('Comment comment text')).toBeTruthy()
    const code = renderNode(makeNode('Code', { globalCode: '', code: '' }))
    expect(code.getByLabelText('Code global code')).toBeTruthy()
    expect(code.getByLabelText('Code loop code')).toBeTruthy()
  })

  it('disables wired AudioFlow sliders but keeps their live values visible', () => {
    const speedSrc = { ...makeNode('Wave', { waveform: 'sawtooth', unipolar: true, frequency: 1 }), id: 'speedSrc' } as StudioNodeT
    const scaleSrc = { ...makeNode('Wave', { waveform: 'sawtooth', unipolar: true, frequency: 1 }), id: 'scaleSrc' } as StudioNodeT
    const af = makeNode('AudioFlow', { speed: 0.5, scale: 0.5, palette: 'party' })
    useGraphStore.setState({
      nodes: [speedSrc, scaleSrc, af],
      edges: [
        { id: 'e1', source: speedSrc.id, target: af.id, sourceHandle: 'result', targetHandle: 'speed' } as never,
        { id: 'e2', source: scaleSrc.id, target: af.id, sourceHandle: 'result', targetHandle: 'scale' } as never,
      ],
    })
    usePreviewStore.setState({
      outputs: new Map([
        [speedSrc.id, { result: 0.17 }],
        [scaleSrc.id, { result: 0.83 }],
      ]),
    })
    const props = { id: af.id, data: af.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { container, getByText } = render(<StudioNode {...props} />)
    const sliders = Array.from(container.querySelectorAll('input[type="range"]')) as HTMLInputElement[]
    expect(getByText('speed')).toBeTruthy()
    expect(getByText('scale')).toBeTruthy()
    // Counted by what is *wired* rather than by the node's total slider count:
    // this node also carries its audio bands as fields now, and the rule under
    // test is about the two with a cable on them, not about how many rows the
    // node happens to draw.
    const wired = sliders.filter((slider) => slider.disabled)
    expect(wired).toHaveLength(2)
    expect(wired.map((slider) => slider.value)).toEqual(expect.arrayContaining(['0.17', '0.83']))
    // And the unwired ones stay operable, which is the other half of the rule.
    expect(sliders.some((slider) => !slider.disabled)).toBe(true)
  })

  it('disables a wired Math input field and shows the live upstream value', () => {
    const src = { ...makeNode('Wave', { waveform: 'sawtooth', unipolar: true, frequency: 1 }), id: 'src' } as StudioNodeT
    const math = makeNode('Math', { mathOp: 'add', a: 0, b: 0 })
    useGraphStore.setState({
      nodes: [src, math],
      edges: [
        { id: 'e1', source: src.id, target: math.id, sourceHandle: 'result', targetHandle: 'a' } as never,
      ],
    })
    usePreviewStore.setState({
      outputs: new Map([
        [src.id, { result: 0.17 }],
      ]),
    })
    const props = { id: math.id, data: math.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { container } = render(<StudioNode {...props} />)
    const textInputs = Array.from(container.querySelectorAll('input[type="text"]')) as HTMLInputElement[]
    expect(textInputs).toHaveLength(2)
    expect(textInputs[0].disabled).toBe(true)
    expect(textInputs[0].value).toBe('0.17')
    expect(textInputs[1].disabled).toBe(false)
  })

  it('renders a waveform preview scope for a Wave node', () => {
    const { container } = renderNode(makeNode('Wave', { amplitude: 1, frequency: 1, phase: 0, waveform: 'sine' }))
    const poly = container.querySelector('svg polyline') as SVGPolylineElement
    expect(poly).toBeTruthy()
    // 64 sampled points → 64 "x,y" pairs.
    expect(poly.getAttribute('points')!.trim().split(/\s+/).length).toBe(64)
  })

  it('renders shape scopes for Noise LFO and Envelope too', () => {
    for (const [type, props] of [['NoiseSignal', { speed: 0.4, min: 0, max: 1, octaves: 2, seed: 3 }], ['Envelope', { attack: 0.3, decay: 1 }]] as const) {
      const { container, unmount } = renderNode(makeNode(type, props))
      const poly = container.querySelector('svg polyline') as SVGPolylineElement
      expect(poly, type).toBeTruthy()
      expect(poly.getAttribute('points')!.trim().split(/\s+/).length, type).toBe(64)
      unmount()
    }
  })

  it('renders live band meters and bounded controls for an FFT Analyzer', () => {
    const { container, getByText } = renderNode(makeNode('FFTAnalyzer', { bands: 24, gain: 1, smoothing: 0.72, tilt: 0 }))
    expect(getByText('LOW')).toBeTruthy()
    expect(getByText('MID')).toBeTruthy()
    expect(getByText('HIGH')).toBeTruthy()
    // Mic off + test signal off → SILENT, with an on-node Test toggle to animate it.
    expect(getByText('SILENT')).toBeTruthy()
    expect(getByText('Test Off')).toBeTruthy()
    expect(container.querySelector('[aria-label="Live FFT analysis"]')).toBeTruthy()
    const sliders = Array.from(container.querySelectorAll('input[type="range"]')) as HTMLInputElement[]
    expect(sliders).toHaveLength(4)
    expect(sliders[0].min).toBe('8')
    expect(sliders[1].max).toBe('4')
    expect(sliders[2].max).toBe('0.95')
    expect(sliders[3].max).toBe('1')
  })

  it('keeps an unwired FFT Analyzer visually silent even when the mic is active', () => {
    useAudioStore.setState({
      active: true,
      bass: 0.6,
      mids: 0.3,
      treble: 0.1,
      spectrum: Array(16).fill(0.8),
      micActive: true,
      micBass: 0.6,
      micMids: 0.3,
      micTreble: 0.1,
      micSpectrum: Array(16).fill(0.8),
    })
    usePreviewStore.setState({ outputs: new Map([['n1', { bass: 0, mids: 0, treble: 0 }]]) })
    const { getByText } = renderNode(makeNode('FFTAnalyzer', { bands: 24, gain: 1, smoothing: 0.72, tilt: 0 }))
    expect(getByText('SILENT')).toBeTruthy()
  })

  it('renders a frame thumbnail (not a wave scope) for a frame node', () => {
    const { container } = renderNode(makeNode('SolidColor', { r: 1, g: 2, b: 3 }))
    expect(container.querySelector('svg polyline')).toBeNull()  // not a wave scope
    expect(container.querySelectorAll('svg > g')).toHaveLength(16 * 16)
  })

  it('sizes the frame preview to the matrix aspect ratio', () => {
    const solid = makeNode('SolidColor', { r: 1, g: 2, b: 3 })
    const mo = { ...makeNode('MatrixOutput', { width: 16, height: 8 }), id: 'mo' } as StudioNodeT
    useGraphStore.setState({ nodes: [solid, mo], edges: [] })
    const props = { id: solid.id, data: solid.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { container } = render(<StudioNode {...props} />)
    // height = bodyContentWidth(224) × gridH/gridW = 224 × 8/16 = 112px
    // The SVG grid fills its wrapper via CSS (100% height); the explicit pixel
    // height is set inline on that wrapper, not on the SVG itself.
    const wrapper = container.querySelector('svg')!.parentElement as HTMLElement
    expect(wrapper.style.height).toBe('112px')
  })

  it('renders a dropdown for palette with the preset options', () => {
    const { container } = renderNode(makeNode('Noise', { speed: 1, scale: 1, palette: 'rainbow' }))
    openAllGroups(container)
    // Library defaults are backfilled onto saved nodes, so the node also grows
    // a `noiseType` dropdown — pick the one holding the palette value.
    const selects = [...container.querySelectorAll('select')] as HTMLSelectElement[]
    const select = selects.find((s) => [...s.options].some((o) => o.value === 'rainbow'))!
    expect(select).toBeTruthy()
    expect(select.value).toBe('rainbow')
    const opts = Array.from(select.options).map((o) => o.value)
    expect(opts).toContain('ocean')
    expect(opts).toContain('party')
    expect(opts).toContain('synthwave')
    fireEvent.change(select, { target: { value: 'ocean' } })
    expect(useGraphStore.getState().nodes[0].data.properties.palette).toBe('ocean')
  })

  it('toggling a boolean property renders a checkbox and updates the store', () => {
    // Shape renders more than one checkbox (wrap + filled), so target the
    // "filled" property row specifically rather than the first checkbox in
    // the node.
    const { container, getByText } = renderNode(makeNode('Shape', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, filled: false, edge: '#ff0000' }))
    openAllGroups(container)
    const row = getByText('filled').closest('div') as HTMLElement
    const check = row.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(check).toBeTruthy()
    expect(check.checked).toBe(false)
    fireEvent.click(check)
    expect(useGraphStore.getState().nodes[0].data.properties.filled).toBe(true)
  })

  it('embeds the library UI (drop zone) in the MusicLibrary node', async () => {
    useMusicStore.setState({ entries: [] })
    const { findByText } = renderNode(makeNode('MusicLibrary', {}))
    expect(await findByText('Drop MP3s here or click to browse')).toBeTruthy()
  })

  it('lists loaded music with its status on the MusicLibrary node', async () => {
    useMusicStore.setState({
      entries: [
        { id: 'a', file: { name: 'one.mp3' } as File, analysis: null, show: null, status: 'done' },
        { id: 'b', file: { name: 'two.mp3' } as File, analysis: null, show: null, status: 'pending' },
      ],
    })
    const { findByText } = renderNode(makeNode('MusicLibrary', {}))
    expect(await findByText('one.mp3')).toBeTruthy()
    expect(await findByText('two.mp3')).toBeTruthy()
    expect(await findByText('Ready')).toBeTruthy()    // done badge
    expect(await findByText('Pending')).toBeTruthy()  // pending badge
  })

  describe('LED output forms', () => {
    // One node, several physical forms. The header has to say which, and the
    // preview has to be shaped like it — a row of cells standing in for a ring
    // is a picture of a part the user did not buy.

    it('titles itself after the form it is in', () => {
      for (const [form, label] of [
        ['strip', 'LED String'],
        ['matrix', 'LED Matrix'],
        ['ring', 'LED Ring'],
        ['corkscrew', 'LED Corkscrew'],
        ['hub75', 'HUB75 Panel'],
      ] as const) {
        const { container, unmount } = renderNode(makeNode('MatrixOutput', { form, ledCount: 24 }))
        expect(within(container).getByText(label)).toBeTruthy()
        unmount()
      }
    })

    // Property groups start collapsed, so open every one and read the key
    // column — what a form offers, not merely what is expanded by default.
    const offeredKeys = (container: HTMLElement) => {
      for (const button of container.querySelectorAll('button')) fireEvent.click(button)
      return [...container.querySelectorAll('[class*="propKey"]')].map((key) => key.textContent ?? '')
    }

    // Forty-six properties, thirteen of which a string has. The rest used to
    // render greyed, which at that ratio is not context but noise.
    it('offers a string only the properties a string has', () => {
      const { container } = renderNode(makeNode('MatrixOutput', { form: 'strip', ledCount: 60 }))
      const keys = offeredKeys(container)

      expect(keys).toContain('LED count')
      expect(keys).toContain('chipset')
      for (const dead of ['serpentine', 'render resolution', 'custom map', 'tiles X', 'width', 'height', 'hub75R1Pin', 'hub75ClkPin']) {
        expect(keys, dead).not.toContain(dead)
      }
      // A string has no grid, so the whole Layout group goes with it.
      expect(within(container).queryByText('Layout')).toBeNull()
    })

    it('does not expose a panel\'s HUB75 wiring in the graph view', () => {
      const { container } = renderNode(makeNode('MatrixOutput', { form: 'hub75', width: 64, height: 32 }))
      const keys = offeredKeys(container)

      expect(keys).not.toContain('hub75R1Pin')
      expect(keys).not.toContain('hub75ClkPin')
      expect(within(container).queryByTitle('Pin assignments are owned by the hardware view')).toBeNull()
      // …and not the addressable-chain settings a scan panel has no use for.
      expect(keys).not.toContain('LED count')
      expect(keys).not.toContain('color order')
      expect(keys).not.toContain('dataPin')
    })

    // What the output physically is comes from the part on the bench, so the
    // node cannot retype a matrix into a ring — you remove that part in the
    // hardware view and add the one you want. A dropdown here let the graph
    // claim a part the bench did not have.
    it('offers no way to change the form', () => {
      const { container } = renderNode(makeNode('MatrixOutput', { form: 'matrix', width: 16, height: 16 }))

      const selects = [...container.querySelectorAll('select')]
      for (const select of selects) {
        const options = [...select.querySelectorAll('option')].map((o) => o.textContent)
        expect(options).not.toContain('ring')
        expect(options).not.toContain('hub75')
      }
      expect(within(container).queryByText('Form')).toBeNull()
    })

    it('draws a ring as a circle of LEDs, not a row of cells', () => {
      const { container } = renderNode(makeNode('MatrixOutput', {
        form: 'ring', ledCount: 12, ringStartAngle: 0, ringDirection: 'cw',
      }))
      // The package, not the bloom around it: the last shape in each emitter.
      const rects = Array.from(
        container.querySelectorAll('svg[viewBox="0 0 1 1"] > g > rect:last-child'),
      )
      expect(rects).toHaveLength(12)
      const centres = rects.map((rect) => ({
        x: Number(rect.getAttribute('x')) + (Number(rect.getAttribute('width')) / 2),
        y: Number(rect.getAttribute('y')) + (Number(rect.getAttribute('height')) / 2),
      }))
      // LED 0 at 12 o'clock, and every LED the same distance from the centre.
      expect(centres[0].x).toBeCloseTo(0.5, 5)
      expect(centres[0].y).toBeLessThan(0.2)
      const radii = centres.map((c) => Math.hypot(c.x - 0.5, c.y - 0.5))
      for (const radius of radii) expect(radius).toBeCloseTo(radii[0], 5)
    })

    it('draws a string as one row of its own length', () => {
      const { container } = renderNode(makeNode('MatrixOutput', { form: 'strip', ledCount: 30 }))
      const svg = container.querySelector('svg[viewBox="0 0 30 1"]')
      expect(svg).toBeTruthy()
      expect(svg!.querySelectorAll(':scope > g')).toHaveLength(30)
      expect((svg!.parentElement as HTMLElement).style.height).toBe('8px')

      // A string uses the same discrete, centred emitter geometry as source
      // thumbnails and the hardware bay. Full-cell packages merge adjacent
      // LEDs into solid bands and make one frame look different at its sink.
      const core = svg!.querySelector(':scope > g > rect:last-child')!
      expect(core.getAttribute('x')).toBe('0.25')
      expect(core.getAttribute('width')).toBe('0.5')
    })

    it('uses the same capped thumbnail geometry for a long string as frame source nodes', () => {
      const { container } = renderNode(makeNode('MatrixOutput', { form: 'strip', ledCount: 261 }))
      const svg = container.querySelector('svg[viewBox="0 0 128 1"]')
      expect(svg).toBeTruthy()
      expect(svg!.querySelectorAll(':scope > g')).toHaveLength(128)
      expect((svg!.parentElement as HTMLElement).style.height).toBe('8px')
    })

    it('offers and previews dedicated corkscrew geometry', () => {
      const { container } = renderNode(makeNode('MatrixOutput', {
        form: 'corkscrew', ledCount: 30, corkscrewTurns: 3,
        corkscrewStartAngle: 0, corkscrewDirection: 'cw',
        corkscrewDiameterMm: 100, corkscrewHeightMm: 300,
      }))
      const helix = container.querySelector('svg[viewBox="0 0 1 1"]')
      expect(helix).toBeTruthy()
      expect(helix!.querySelector('polyline')).toBeTruthy()
      expect(helix!.querySelectorAll(':scope > g')).toHaveLength(30)

      const keys = offeredKeys(container)
      expect(keys).toEqual(expect.arrayContaining([
        'LED count', 'turns', 'start angle (°)', 'direction', 'diameter (mm)', 'height (mm)',
      ]))
      expect(keys).not.toEqual(expect.arrayContaining(['width', 'height', 'layout', 'serpentine']))

    })

    it('offers a grid size only to the forms that have a grid', () => {
      const grid = renderNode(makeNode('MatrixOutput', { form: 'matrix', width: 16, height: 16 }))
      fireEvent.click(within(grid.container).getByText('Layout'))
      expect(within(grid.container).getByLabelText(/matrix size/i)).toBeTruthy()
      grid.unmount()

      // A string is a length, edited as `ledCount`; a 16 x 16 dropdown on it
      // would be a control for a dimension it does not have — and since none of
      // the Layout group applies to a chain, the group itself is not offered.
      const run = renderNode(makeNode('MatrixOutput', { form: 'strip', ledCount: 60 }))
      expect(within(run.container).queryByText('Layout')).toBeNull()
      expect(within(run.container).queryByLabelText(/matrix size/i)).toBeNull()
    })

    it('leaves the power cap and overclock to the Board', () => {
      // The power cap and overclock are the Board's, so the LED output has no
      // Power group and none of those rows. Its `brightness` row is the
      // output's own `outputBrightness` dimmer, not FastLED's master level.
      const { container } = renderNode(makeNode('MatrixOutput', libraryDefaults('MatrixOutput')))
      expect(within(container).queryByRole('button', { name: /^power/i })).toBeNull()
      const keys = [...container.querySelectorAll('[class*="propKey"]')].map((key) => key.textContent ?? '')
      for (const key of ['overclock', 'powerLimit', 'milliamps']) expect(keys).not.toContain(key)
    })
  })

  it('folds Touch bounds into a collapsible Calibration group', async () => {
    const { container } = renderNode(makeNode('TouchInput', {
      panelId: 'panel',
      touchXMin: 200, touchXMax: 3900, touchYMin: 200, touchYMax: 3900,
      touchFlipX: false, touchFlipY: false,
    }))
    // The action stays on the node. The six raw readings start folded.
    // TouchCalibrationBody is lazy, so wait for the import before asserting.
    expect(await within(container).findByRole('button', { name: 'Calibrate touch' }, { timeout: 5000 })).toBeTruthy()
    const header = within(container).getByRole('button', { name: /calibration/i })
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(within(container).queryByText('X min')).toBeNull()

    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('true')
    const keys = [...header.parentElement!.querySelectorAll('[class*="propKey"]')]
      .map((key) => key.textContent ?? '')
    expect(keys).toEqual(['X min', 'X max', 'Y min', 'Y max', 'flip X', 'flip Y'])
  })

  it('embeds an empty show monitor in the Performance Generator node', async () => {
    const node = makeNode('PerformanceGenerator', {
      beatIntensity: 0.8,
      energySensitivity: 0.7,
      transitionSec: 0.5,
      paletteMode: 'mood',
      fixedPalette: 'rainbow',
    })
    // PerformanceGeneratorBody is lazy, and waiting on its text raced the
    // dynamic import: the window was widened to 5s once already and a single
    // extra test file in the parallel run was enough to lose again. Importing
    // the module first is not a longer wait, it is no wait at all — `lazy`
    // resolves from the module cache on the next microtask, so no timeout here
    // has to be guessed at.
    await import('../bodies/PerformanceGeneratorBody')
    const { container, findByText } = renderNode(node)
    expect(await findByText(
      'Analyse music in a Music Library node, then preview the timed show here.',
    )).toBeTruthy()
    expect((container.firstElementChild as HTMLElement).style.width).toBe('300px')
    // paletteMode/fixedPalette live in the collapsible "Palette" group; the
    // fixed palette row only exists once the mode asks for one.
    fireEvent.click(within(container).getByText('Palette'))
    const selectValues = (root: HTMLElement) =>
      Array.from(root.querySelectorAll('select'), (select) => (select as HTMLSelectElement).value)
    expect(selectValues(container)).toEqual(['mood'])

    // Group state is shared per node type, so only open what is still folded.
    const fixed = renderNode({ ...node, id: 'n2', data: { ...node.data, properties: { ...node.data.properties, paletteMode: 'fixed' } } })
    openAllGroups(fixed.container)
    expect(selectValues(fixed.container)).toEqual(['fixed', 'rainbow'])
    expect((fixed.container.querySelectorAll('select')[1] as HTMLSelectElement).disabled).toBe(false)
  })

  it('keeps the live Performance Generator ports and drops the one that really did go', () => {
    const node = makeNode('PerformanceGenerator', {
      beatIntensity: 0.8,
      energySensitivity: 0.7,
      transitionSec: 0.5,
      paletteMode: 'mood',
      fixedPalette: 'rainbow',
    })
    node.data.inputs = [
      { id: 'music', label: 'Music', dataType: 'music' },
      { id: 'patternset', label: 'Patterns', dataType: 'patternset' },
    ]
    // An old save declaring both: `shows`, which went with the SD Card to the
    // hardware view and is gone for good, and `frame`, which is live again —
    // it is how a show says which LED output it plays on. The live library
    // definition decides, not the save.
    node.data.outputs = [
      { id: 'frame', label: 'Frame', dataType: 'frame' },
      { id: 'shows', label: 'Shows', dataType: 'shows' },
    ]

    const { container } = renderNode(node)

    expect(container.querySelector('[data-handle="source:frame"]')).toBeTruthy()
    expect(container.querySelector('[data-handle="source:shows"]')).toBeNull()
    expect(container.querySelector('[data-handle="target:transitions"]')).toBeTruthy()
    // Music went when the Music Library became portless.
    expect(container.querySelector('[data-handle="target:music"]')).toBeNull()
  })

  it('embeds a live beat/BPM widget in the Beat Detect node', () => {
    usePreviewStore.setState({
      outputs: new Map([
        ['mic', { audio: {
          active: true, micActive: true, beat: true, bpm: 132,
          micBass: 0.8, micMids: 0, micTreble: 0,
          spectrum: Array(16).fill(0), detectorSpectrum: Array(16).fill(0),
        } }],
        ['n1', { beat: true, bpm: 132, flux: 0.18, onset: 0.09, threshold: 0.05, contrast: 1.8, cooldownMs: 210 }],
      ]),
    })
    useAudioStore.setState({
      active: true,
      bass: 0.8,
      mids: 0,
      treble: 0,
      beat: true,
      bpm: 132,
      spectrum: Array(16).fill(0),
      detectorSpectrum: Array(16).fill(0),
    })
    const mic = { ...makeNode('MicInput', {}), id: 'mic' } as StudioNodeT
    const beat = makeNode('BeatDetect', { threshold: 0.08, attack: 0.2, decay: 0.05 })
    useGraphStore.setState({
      nodes: [mic, beat],
      edges: [
        { id: 'e-audio', source: 'mic', sourceHandle: 'audio', target: 'n1', targetHandle: 'audio' } as never,
      ],
    })
    const props = { id: beat.id, data: beat.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
    const { getByLabelText, getByText } = render(<StudioNode {...props} />)
    expect(getByLabelText('Beat detector status')).toBeTruthy()
    expect(getByText('BEAT')).toBeTruthy()
    expect(getByText('132 BPM')).toBeTruthy()
    expect(getByText('LIVE')).toBeTruthy()
  })

  // A Button's rows and PotInput/EncoderInput render a live interactive
  // widget (ButtonBankBody, HardwareInputBody) instead of a fixed value, so
  // their button/value/position ports actually respond in preview.
  it('renders a live widget on hardware-input nodes', () => {
    expect(renderNode(makeNode('ButtonBank', { buttons: singleButtonRow(0) }))
      .getByRole('button', { name: 'Press Button 1' })).toBeTruthy()
    expect(renderNode(makeNode('PotInput', { pin: 34 }))
      .getByText('0.50')).toBeTruthy()
    expect(renderNode(makeNode('EncoderInput', { pinA: 32, pinB: 33, pinSW: 25, pullup: true }))
      .getByText('0')).toBeTruthy()
  })

  // A PIR holds its line high for seconds, so its stand-in latches.
  it('latches the Motion Sensor stand-in on and off with single clicks', () => {
    const motion = makeNode('MotionInput', { pin: 5 })
    const { getByRole } = renderNode(motion)
    const toggle = getByRole('button', { name: 'motion' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle)
    expect(useHardwareInputStore.getState().button.get(motion.id)).toBe(true)
    expect(getByRole('button', { name: 'MOTION' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(getByRole('button', { name: 'MOTION' }))
    expect(useHardwareInputStore.getState().button.get(motion.id)).toBe(false)
  })

  it('keeps hardware-input widgets visible when UI FX are off', () => {
    useUiStore.setState({ uiEffectsEnabled: false })

    expect(renderNode(makeNode('ButtonBank', { buttons: singleButtonRow(0) }))
      .getByRole('button', { name: 'Press Button 1' })).toBeTruthy()
    expect(renderNode(makeNode('PotInput', { pin: 34 }))
      .getByText('0.50')).toBeTruthy()
    expect(renderNode(makeNode('EncoderInput', { pinA: 32, pinB: 33, pinSW: 25, pullup: true }))
      .getByText('0')).toBeTruthy()
  })

  it('resetOnPress zeros the encoder position on a tap (no drag)', () => {
    // The dial reads clicks: twenty quadrature steps are five.
    useHardwareInputStore.setState({ encoder: new Map([['n1', { position: 20, pressed: false }]]) })
    const { getByTitle, getByText } = renderNode(
      makeNode('EncoderInput', { pinA: 32, pinB: 33, pinSW: 25, pullup: true, resetOnPress: true })
    )
    expect(getByText('5')).toBeTruthy()
    const dial = getByTitle('Drag to turn, click to press. Arrow keys turn, Space or Enter presses')
    fireEvent.pointerDown(dial, { clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(dial, { clientY: 100, pointerId: 1 })
    expect(getByText('0')).toBeTruthy()
  })

  it('does not expose hardware-owned GPIO assignments in the graph view', () => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    const withTable = renderNode(makeNode('MicInput', {
      gain: 1, i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Left', serialDebug: false,
    }))
    expect(within(withTable.container).queryByTitle('Pin assignments are owned by the hardware view')).toBeNull()
    expect(withTable.container.querySelector('select[aria-label="I2S WS value"]')).toBeNull()
    withTable.unmount()

    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    const unoPot = renderNode(makeNode('PotInput', { pin: 14 }))
    expect(within(unoPot.container).queryByTitle('Pin assignments are owned by the hardware view')).toBeNull()
  })

  it('flags the preview-only fallback on MidiInput, and only there', () => {
    const midi = renderNode(makeNode('MidiInput', { note: 60, cc: 1 }))
    expect(midi.getByText(/preview-only/)).toBeTruthy()
    midi.unmount()
    // An ordinary node carries no fallback note. (Scoped to this render's own
    // container — getByText/queryByText search the whole shared document.)
    const solid = renderNode(makeNode('SolidColor', { r: 1, g: 2, b: 3 }))
    expect(solid.container.textContent).not.toMatch(/preview stub|preview-only/)
  })

  it('renders a live RTC readout plus the preview-vs-firmware clock note', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 27, 14, 5, 9, 250))
    try {
      const rtc = renderNode(makeNode('RTCInput', {}))
      expect(rtc.getByText('PREVIEW CLOCK')).toBeTruthy()
      expect(rtc.getByText('14:05:09')).toBeTruthy()
      expect(rtc.getByText('Mon 2026-07-27')).toBeTruthy()
      expect(rtc.getByText('COMPILE TIME')).toBeTruthy()
      rtc.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  // Fourteen outputs fold to the common five; a wire keeps a folded one drawn.
  it('folds the Clock to its common outputs until all are asked for', () => {
    const node = { ...makeNode('RTCInput', {}), id: 'rtc-fold' }
    const view = renderNode(node)
    const sockets = () => [...view.container.querySelectorAll('[data-handle^="source:"]')]
      .map((handle) => handle.getAttribute('data-handle'))
    expect(sockets()).toEqual(['source:display', 'source:dateTime', 'source:valid', 'source:hour', 'source:minute'])
    fireEvent.click(view.getByRole('button', { name: '9 more outputs' }))
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'rtc-fold')?.data.showAllOutputs).toBe(true)
    view.unmount()

    const shown = renderNode({ ...node, data: { ...node.data, showAllOutputs: true } })
    expect(shown.container.querySelectorAll('[data-handle^="source:"]')).toHaveLength(14)
    expect(shown.getByRole('button', { name: 'Fewer outputs' }).getAttribute('aria-expanded')).toBe('true')
    shown.unmount()

    const wired = renderNode(node)
    act(() => useGraphStore.setState({ edges: [{ id: 'e-wk', source: 'rtc-fold', sourceHandle: 'weekend', target: 'x', targetHandle: 'value' }] }))
    expect([...wired.container.querySelectorAll('[data-handle^="source:"]')].map((handle) => handle.getAttribute('data-handle')))
      .toContain('source:weekend')
    expect(wired.getByRole('button', { name: '8 more outputs' })).toBeTruthy()
    act(() => useGraphStore.setState({ edges: [] }))
  })

  // The canvas draws a minimized node's sockets itself, by the body's rule.
  it('folds a long Web Remote\'s unwired sockets on a minimized node', () => {
    const controls = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, type: 'Slider', label: `Level ${i}`, properties: {} }))
    const node = { ...makeNode('WebRemoteInput', { controls }), id: 'remote-fold' }
    node.data.minimized = true
    const view = renderNode(node)
    const sockets = () => [...view.container.querySelectorAll('[data-handle^="source:"]')]
      .map((handle) => handle.getAttribute('data-handle'))
    expect(sockets()).toEqual(['source:add-control'])
    act(() => useGraphStore.setState({ edges: [{ id: 'e-s3', source: 'remote-fold', sourceHandle: 'remote:s3', target: 'x', targetHandle: 'value' }] }))
    expect(sockets()).toEqual(['source:remote:s3', 'source:add-control'])
    act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote-fold', true))
    expect(sockets()).toHaveLength(10)
    act(() => {
      useUiStore.getState().setWebRemoteUnwiredShown('remote-fold', false)
      useGraphStore.setState({ edges: [] })
    })
  })

  it('folds the live inputs of a minimized Web Remote with its controls', () => {
    const controls = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, type: 'Slider', label: `Level ${i}`, properties: {} }))
    const node = { ...makeNode('WebRemoteInput', { controls }), id: 'remote-live' }
    node.data.minimized = true
    node.data.inputs = ['a', 'b'].map((id) => ({ id: `widget:${id}:value`, label: id, dataType: 'float' }))
    const view = renderNode(node)
    const sockets = () => [...view.container.querySelectorAll('[data-handle^="target:"]')]
      .map((handle) => handle.getAttribute('data-handle'))
    expect(sockets()).toEqual([])
    act(() => useGraphStore.setState({ edges: [{ id: 'e-b', source: 'x', sourceHandle: 'value', target: 'remote-live', targetHandle: 'widget:b:value' }] }))
    expect(sockets()).toEqual(['target:widget:b:value'])
    act(() => useUiStore.getState().setWebRemoteUnwiredShown('remote-live', true))
    expect(sockets()).toEqual(['target:widget:a:value', 'target:widget:b:value'])
    act(() => {
      useUiStore.getState().setWebRemoteUnwiredShown('remote-live', false)
      useGraphStore.setState({ edges: [] })
    })
  })

  // The readout follows the node's configured source, so an unusable Manual
  // seed reads as broken here rather than only after a flash.
  it('shows a Manual RTC seed as invalid when it is not a real date', () => {
    const rtc = renderNode(makeNode('RTCInput', {
      timeSource: 'Manual', startYear: 2026, startMonth: 2, startDay: 30,
      startHour: 12, startMinute: 0, startSecond: 0,
    }))
    expect(rtc.getByText('CLOCK INVALID')).toBeTruthy()
    expect(rtc.getByText('--:--:--')).toBeTruthy()
  })

  it('labels the DS3231 preview as simulated hardware time', () => {
    const rtc = renderNode(makeNode('RTCInput', { timeSource: 'DS3231' }))
    // The module is the bench's: the Clock carries no pins, and offers to add one.
    expect(rtc.getByText('DS3231 / I2C')).toBeTruthy()
    expect(rtc.getByText(/No clock module on the bench yet/)).toBeTruthy()
    expect(rtc.queryByLabelText('SDA pin value')).toBeNull()
    // The module joins the board's I2C bus, so the bench needs a board.
    act(() => useGraphStore.setState((state) => ({
      nodes: [...state.nodes, { ...makeNode('Board', { profileId: 'esp32-generic-devkit-38pin' }), id: 'board' }],
    })))
    act(() => { fireEvent.click(rtc.getByRole('button', { name: 'Add clock module' })) })
    const module = useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'RtcModule')
    expect(module?.hidden).toBe(true)
    expect(rtc.getByText(/Preview simulates a healthy module/)).toBeTruthy()
    expect(rtc.queryByText(/default SDA\/SCL pins/i)).toBeNull()
    expect(rtc.queryByTitle('Pin assignments are owned by the hardware view')).toBeNull()
    expect(rtc.getByRole('button', { name: 'Set from computer' })).toBeTruthy()
  })

  it('renders RTC published preview outputs without a snapshot loop', () => {
    usePreviewStore.setState({
      outputs: new Map([['n1', {
        valid: true,
        synced: true,
        stale: false,
        hour: 7,
        minute: 8,
        second: 9,
        weekday: 2,
        day: 3,
        month: 4,
        year: 2026,
        secondsOfDay: 25689,
        weekend: false,
      }]]),
    })
    const rtc = renderNode(makeNode('RTCInput', { timeSource: 'DS3231' }))
    expect(rtc.getByText('07:08:09')).toBeTruthy()
    expect(rtc.getByText('Tue 2026-04-03')).toBeTruthy()
  })

  it('a bundled node header reflects the selected variant', () => {
    const { getAllByText } = renderNode(makeNode('Math', { mathOp: 'multiply', a: 1, b: 2 }))
    // Not the generic "Math"; the operation picker names it too.
    expect(getAllByText('Multiply').some((element) => element.tagName !== 'OPTION')).toBe(true)
  })

  // The Transition's `direction` only applies to a wipe or push, so its row
  // is hidden for crossfade/dissolve — and with `axis` hidden too, the whole
  // "Direction" group goes.
  const directionSelect = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('select')).find((s) =>
      Array.from(s.options).some((o) => o.value === 'right')) as HTMLSelectElement | undefined

  it('hides Transition direction unless the type is a wipe', () => {
    const off = renderNode(makeNode('Transition', { transitionType: 'crossfade', t: 0.5, direction: 'right' }))
    expect(within(off.container).queryByText('Direction')).toBeNull()
    expect(directionSelect(off.container)).toBeUndefined()
    off.unmount()
    const on = renderNode(makeNode('Transition', { transitionType: 'wipe', t: 0.5, direction: 'right' }))
    fireEvent.click(within(on.container).getByText('Direction'))
    expect(directionSelect(on.container)!.disabled).toBe(false)
  })

  it('draws one Transition progress row and leaves the type to the picker cards', () => {
    const view = renderNode(makeNode('Transition', libraryDefaults('Transition')))
    const keys = [...view.container.querySelectorAll('[class*="propKey"]')].map((key) => key.textContent ?? '')
    expect(keys.filter((key) => key === 't')).toHaveLength(1)
    expect(keys).not.toContain('transitionType')
    expect(view.queryByLabelText('Scrub transition progress')).toBeNull()
  })

  it('updates a Custom Palette top preview immediately from direct stop edits', async () => {
    const node = makeNode('CustomPalette', {
      colors: ['#000000', '#ffffff'],
      positions: [0, 1],
    })
    const { findByLabelText, getByTestId } = renderNode(node)
    // Wait for the lazy-loaded palette editor to mount before reading initial state.
    const colorInput = await findByLabelText('Stop 1 color')
    const before = getByTestId('palette-preview-strip').style.background

    fireEvent.change(colorInput, { target: { value: '#ff0000' } })

    await waitFor(() => {
      expect(getByTestId('palette-preview-strip').style.background).not.toBe(before)
    })
    expect(getByTestId('palette-preview-strip').style.background).toContain('rgb(255, 0, 0)')
  })

  // GroupInput is minted programmatically (no NODE_LIBRARY entry), so build it
  // directly. Its `paramId` is edited via a role dropdown, not a text field.
  const groupInput = (paramId: string): StudioNodeT => ({
    id: 'n1', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'In', nodeType: 'GroupInput', category: 'composite', properties: { paramId }, inputs: [], outputs: [{ id: 'out', dataType: 'float' }] },
  } as unknown as StudioNodeT)

  it('shows a role dropdown (not a text field) for a GroupInput and writes the role to paramId', () => {
    const { container, getByText } = renderNode(groupInput('param0'))
    expect(getByText('role')).toBeTruthy()
    expect(container.querySelector('input[type="text"]')).toBeNull()   // no raw paramId field
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.value).toBe('')   // param0 isn't a role → "— input —"
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'reactivity', 'speed', 'palette'])
    fireEvent.change(select, { target: { value: 'speed' } })
    expect(useGraphStore.getState().nodes[0].data.properties.paramId).toBe('speed')
  })

  it('reflects an existing role and reverts to a plain input id', () => {
    const { container } = renderNode(groupInput('reactivity'))
    const select = container.querySelector('select') as HTMLSelectElement
    expect(select.value).toBe('reactivity')
    fireEvent.change(select, { target: { value: '' } })   // back to a plain input
    expect(useGraphStore.getState().nodes[0].data.properties.paramId).toBe('param0')
  })
})
