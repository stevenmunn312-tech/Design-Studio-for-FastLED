import { TOUCH_CONTROL_ADD_HANDLE } from '../../../state/displays/displayRegistry'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import DisplayEditor from '../DisplayEditor'
import LiveTouchScreen from '../LiveTouchScreen'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { connectTouchControl, useGraphStore } from '../../../state/graphStore'
import { useDisplayRuntimeStore } from '../../../state/displays/displayRuntimeStore'
import { useUiStore } from '../../../state/uiStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioNode } from '../../../state/graphStore'

function renderEditor() {
  return render(
    <>
      <DisplayEditor />
      <LiveTouchScreen />
    </>,
  )
}

describe('DisplayEditor', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useGraphStore.temporal.getState().clear()
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
    useUiStore.setState({
      workspaceMode: 'graph',
      designWorkspaceView: { kind: 'display', displayId: 'panel' },
      liveTouchScreenDisplayId: null,
      fitViewRequest: { nonce: 0 },
    })
  })

  it('opens the separate display surface and adds a registry-backed widget', () => {
    const view = renderEditor()

    expect(view.getByRole('region', { name: 'Display editor for panel' })).toBeTruthy()
    expect(view.getByText('320 × 240')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))

    expect(useGraphStore.getState().displayDocuments.panel.widgets[0]).toMatchObject({
      id: 'button',
      type: 'Button',
      properties: { text: 'Button' },
    })
    expect(view.getByRole('button', { name: /Button, Button\. Position/ })).toBeTruthy()
    expect(view.getByText('Sends on/off when touched')).toBeTruthy()
  })

  /*
   * Opt in, not opt out: a caption is drawn *inside* the widget's box, so on
   * by default would re-lay-out every design saved before it existed and put
   * the word "Slider" on the glass the moment one is placed.
   */
  it('offers Show Label on every widget, off until the author asks', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    fireEvent.change(view.getByLabelText('Label'), { target: { value: 'Volume' } })

    const checkbox = view.getByRole('checkbox', { name: 'Show Label' })
    expect((checkbox as HTMLInputElement).checked).toBe(false)
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].properties.showLabel).toBeUndefined()
    expect(view.queryByText('Volume')).toBeNull()

    fireEvent.click(checkbox)
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].properties.showLabel).toBe(true)
    expect(view.getByText('Volume')).toBeTruthy()
  })

  it('says what each port does in the inspector without covering the design canvas', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Toggle widget' }))

    expect(view.container.querySelector('[data-display-port-id]')).toBeNull()
    const connections = within(view.getByRole('list', { name: 'Connections' }))
    expect(connections.getByText('Sends on/off when touched')).toBeTruthy()
    expect(connections.getByText('Can be set to on/off by the graph')).toBeTruthy()
    expect(connections.getAllByText('Not connected')).toHaveLength(2)
  })

  /*
   * Appearance and Connection are separate sections, so an author can tell
   * which settings only restyle a widget and which decide what it does.
   */
  it('separates how a widget looks from what it is connected to', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))

    const appearance = within(view.getByRole('region', { name: 'Appearance' }))
    const connection = within(view.getByRole('region', { name: 'Connection' }))
    expect(appearance.getByLabelText('Label')).toBeTruthy()
    expect(appearance.queryByLabelText('Minimum')).toBeNull()
    expect(connection.getByLabelText('Minimum')).toBeTruthy()
    expect(connection.getByLabelText('Maximum')).toBeTruthy()
    expect(view.queryByText(/graph-facing/)).toBeNull()
  })

  it('nudges the selected widget on the document grid without touching graph nodes', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    const widget = view.getByRole('button', { name: /Button, Button\. Position/ })
    fireEvent.keyDown(widget, { key: 'ArrowRight' })
    fireEvent.keyDown(widget, { key: 'ArrowDown', shiftKey: true })

    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].bounds).toMatchObject({ x: 8, y: 1 })
  })

  it('multi-selects, aligns, copies, pastes, and deletes widgets as a group', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }), { ctrlKey: true })

    expect(view.getByRole('heading', { name: '2 widgets' })).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Left' }))
    expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.bounds!.x)).toEqual([0, 0])

    fireEvent.click(view.getByRole('button', { name: 'Copy' }))
    fireEvent.click(view.getByRole('button', { name: 'Paste' }))
    expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.id)).toEqual([
      'button', 'text', 'button-2', 'text-2',
    ])

    fireEvent.click(view.getByRole('button', { name: 'Delete widgets' }))
    expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.id)).toEqual(['button', 'text'])
  })

  it('announces validation changes and associates each issue with its widgets', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Toggle widget' }))
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }), { ctrlKey: true })
    fireEvent.click(view.getByRole('button', { name: 'Left' }))

    const message = 'Button is under Toggle, so a touch where they overlap reaches only Toggle.'
    const validation = view.getByRole('status', { name: 'Display validation status' })
    expect(validation.textContent).toContain(`1 layout issue. ${message}`)
    const button = view.getByRole('button', { name: /Button, Button\. Position/ })
    const toggle = view.getByRole('button', { name: /Toggle, Toggle\. Position/ })
    expect(button.getAttribute('aria-invalid')).toBe('true')
    expect(toggle.getAttribute('aria-invalid')).toBe('true')
    expect(button.getAttribute('aria-describedby')).toBe('display-widget-issues-button')
    expect(view.getByText(message, { selector: '#display-widget-issues-button' })).toBeTruthy()
    fireEvent.click(button)
    expect(view.getByRole('status', { name: 'Display editor announcements' }).textContent).toContain(
      `1 validation issue: ${message}`,
    )
  })

  it('lets a reading sit over a control, since only controls take a touch', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }), { ctrlKey: true })
    fireEvent.click(view.getByRole('button', { name: 'Left' }))
    expect(view.getByRole('status', { name: 'Display validation status' }).textContent).toContain('Layout valid.')
  })

  /*
   * Delete on a wired control takes it off the screen and no further: the wire
   * was drawn in another workspace, on another undo stack, and one keystroke
   * here must not be able to cut it. Deleting the group entry is the real
   * removal, and that one still asks before taking the connection with it.
   */
  it('returns a wired widget to Connected, and only destroys it on a second delete', async () => {
    const screen = {
      id: 'screen', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Display Panel', nodeType: 'TransportDisplay', category: 'output',
        properties: { tftLayout: 'Custom design', displayId: 'panel' }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    const touch = {
      id: 'touch', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Touch', nodeType: 'TouchInput', category: 'input',
        properties: { panelId: 'screen' }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    useGraphStore.setState({ nodes: [screen, touch] })
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    useUiStore.setState({ requestConfirm: confirm })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    useGraphStore.setState({
      edges: [{
        id: 'wired', source: 'touch', sourceHandle: 'widget:button:out',
        target: 'sink', targetHandle: 'x',
      }],
    })
    fireEvent.click(view.getByRole('button', { name: 'Delete widget' }))

    // Off the screen, still in the document, still wired — and nothing was
    // asked, because nothing was destroyed.
    await waitFor(() => expect(
      useGraphStore.getState().displayDocuments.panel.widgets[0].bounds,
    ).toBeUndefined())
    expect(confirm).not.toHaveBeenCalled()
    expect(useGraphStore.getState().edges).toHaveLength(1)
    const remove = () => view.getByRole('button', { name: 'Delete Button and its connection' })

    fireEvent.click(remove())
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(useGraphStore.getState().displayDocuments.panel.widgets).toHaveLength(1)
    expect(useGraphStore.getState().edges).toHaveLength(1)

    fireEvent.click(remove())
    await waitFor(() => expect(useGraphStore.getState().displayDocuments.panel.widgets).toHaveLength(0))
    expect(useGraphStore.getState().edges).toEqual([])
  })

  it('inserts a template as ordinary widgets and selects what it added', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'screen', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          label: 'Display Panel', nodeType: 'TransportDisplay', category: 'output',
          properties: { tftLayout: 'Custom design', displayId: 'panel' }, inputs: [], outputs: [],
        },
      } as unknown as StudioNode, {
        id: 'touch', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          label: 'Touch', nodeType: 'TouchInput', category: 'input',
          properties: { panelId: 'screen' }, inputs: [], outputs: [],
        },
      } as unknown as StudioNode],
    })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Insert Minimal Transport template' }))

    const document = useGraphStore.getState().displayDocuments.panel
    expect(document.widgets.map((widget) => widget.id)).toEqual([
      'text', 'text-2', 'button', 'toggle', 'button-2', 'slider',
    ])
    const screen = useGraphStore.getState().nodes.find((node) => node.id === 'screen')!
    const touch = useGraphStore.getState().nodes.find((node) => node.id === 'touch')!
    expect((screen.data.outputs as { id: string }[]).map((port) => port.id)).toEqual([])
    expect((touch.data.outputs as { id: string }[]).map((port) => port.id))
      .toEqual(['controls', 'widget:button:out', 'widget:toggle:out', 'widget:button-2:out',
        'widget:slider:out', TOUCH_CONTROL_ADD_HANDLE])
    expect(view.getByRole('status', { name: 'Display editor announcements' }).textContent).toContain(
      'Minimal Transport template inserted with 5 widgets.',
    )
    expect(view.getByRole('button', { name: /Button, Previous\. Position/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps every portrait template control visible and interactive in Run mode', () => {
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 240, 320))
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Insert Pattern Deck template' }))
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))

    expect(useUiStore.getState()).toMatchObject({
      designWorkspaceView: { kind: 'graph' },
      liveTouchScreenDisplayId: 'panel',
    })
    expect(screen.getByRole('button', { name: 'Previous run preview' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirm run preview' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Next run preview' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Shuffle run preview' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Auto advance run preview' })).toBeTruthy()
  })

  it('renders a template control inside its saved border-box footprint', () => {
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 240, 320))
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Insert Minimal Transport template' }))
    const play = view.getByRole('button', { name: /Toggle, Play\. Position/ })
    expect(play.className).toContain('widget')
    expect(play.querySelector('img')).toBeTruthy()
  })

  it('identifies Progress widgets for the fixed-height track treatment', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Progress widget' }))
    expect(view.getByRole('button', { name: /Progress, Progress. Position/ }).getAttribute('data-widget-type')).toBe('Progress')
  })

  const libraryNode = (id: string, nodeType: string, properties: Record<string, unknown>): StudioNode => {
    const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
    return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    } } as unknown as StudioNode
  }
  // One node: the panel carries the design, so there is no document node to
  // mount and no cable between them. `tft` is the panel and `panel` is the id
  // of the screen drawn on it.
  const panelNode = () => libraryNode('tft', 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'panel',
  })

  /*
   * The designer half of wire-first controls.
   *
   * The Connected group is derived from absent bounds, so the one fact that
   * keeps a control off the screen is the same fact that puts it in the
   * group — there is no pending list to keep in step, and placing it is the
   * only thing that can take it out.
   */
  it('states the size limits of the panel the design is drawn for', () => {
    useGraphStore.setState({ nodes: [panelNode()], edges: [] })
    const view = renderEditor()
    const note = view.getByLabelText('Panel size limits').textContent ?? ''
    expect(note).toMatch(/This 2\.\d-inch panel shows \d+\.\d pixels per millimetre\./)
    expect(note).toMatch(/Make controls at least \d+ px \([\d.]+ mm\) across and \d+ px apart, and text \d+ px or larger\./)
  })

  it('draws a wired control at the property it drives, not at its own start', () => {
    useGraphStore.setState({
      nodes: [
        panelNode(),
        libraryNode('touch', 'TouchInput', { panelId: 'tft' }),
        libraryNode('juggle', 'Juggle', { count: 4 }),
        libraryNode('matrix', 'MatrixOutput', { enabled: true }),
      ],
      edges: [],
    })
    expect(connectTouchControl('touch', 'juggle', 'count').ok).toBe(true)
    expect(connectTouchControl('touch', 'matrix', 'enabled').ok).toBe(true)

    const view = renderEditor()
    for (const place of view.getAllByRole('button', { name: /^Place .* on the screen$/ })) fireEvent.click(place)

    const [slider] = useGraphStore.getState().displayDocuments.panel.widgets
    const min = Number(slider.properties.min)
    const max = Number(slider.properties.max)
    const track = view.container.querySelector<HTMLElement>('[data-widget-type="Slider"] [style*="--widget-fill"]')!
    expect(track.style.getPropertyValue('--widget-fill')).toBe(`${((4 - min) / (max - min)) * 100}%`)
    expect(view.container.querySelector('[data-widget-type="Toggle"]')?.getAttribute('data-widget-state')).toBe('active')
  })

  it('lists a control created by wiring it, says what it drives, and places it', () => {
    useGraphStore.setState({
      nodes: [
        panelNode(),
        libraryNode('touch', 'TouchInput', { panelId: 'tft' }),
        libraryNode('juggle', 'Juggle', { count: 4 }),
      ],
      edges: [],
    })
    expect(connectTouchControl('touch', 'juggle', 'count').ok).toBe(true)

    const view = renderEditor()
    const entry = view.getByRole('button', { name: /^Place .* on the screen$/ })
    // Captioned by its destination: a screen with three sliders waiting is
    // read by what each one drives, not by its type.
    // Named after its property, captioned with the node — the caption does not
    // repeat "Count" in a column this narrow. The full destination is on the
    // caption's own title, and it is the readable label rather than the key.
    expect(entry.textContent).toBe('CountJuggle')
    expect(entry.querySelector('small')?.getAttribute('title')).toBe('Juggle · Count')
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].bounds).toBeUndefined()

    fireEvent.click(entry)

    expect(useGraphStore.getState().displayDocuments.panel.widgets[0]).toMatchObject({
      type: 'Slider',
      // Its range came from the property when the wire landed, and placing it
      // does not re-derive anything.
      properties: { min: 1, max: 8, step: 1 },
      bounds: { x: 0, y: 0 },
    })
    expect(view.queryByRole('button', { name: /^Place .* on the screen$/ })).toBeNull()
    expect(view.queryByRole('heading', { name: 'Connected' })).toBeNull()
  })

  /*
   * The widget half of the one inert predicate. Only two of its three causes
   * can appear here — a widget nobody placed has no pixels to dim — and that
   * falls out of what is on the screen rather than from a rule.
   */
  it('dims a placed control that is driving nothing, and lights it when wired', () => {
    useGraphStore.setState({
      nodes: [
        panelNode(),
        libraryNode('touch', 'TouchInput', { panelId: 'tft' }),
        libraryNode('juggle', 'Juggle', { count: 4 }),
      ],
      edges: [],
    })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))

    const slider = () => view.getByRole('button', { name: /Slider, Slider\. Position/ })
    expect(slider().className).toMatch(/inertWidget/)
    expect(slider().getAttribute('title')).toContain('nothing is wired')

    act(() => useGraphStore.setState({
      edges: [{
        id: 'wired', source: 'touch', sourceHandle: 'widget:slider:out',
        target: 'juggle', targetHandle: 'count',
      }],
    }))
    expect(slider().className).not.toMatch(/inertWidget/)
    expect(slider().getAttribute('title')).toBeNull()
  })

  /*
   * A readout is not a control and can never be inert for want of a wire — a
   * bound one deliberately mints no port at all. Applying the rule to every
   * widget would report most of a finished screen as broken.
   */
  it('leaves a widget that is not a control alone', () => {
    useGraphStore.setState({ nodes: [panelNode(), libraryNode('touch', 'TouchInput', { panelId: 'tft' })], edges: [] })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))

    expect(view.getByRole('button', { name: /Text, Text\. Position/ }).className)
      .not.toMatch(/inertWidget/)
  })

  it('names what a wired control drives and routes to that wiring in Graph', () => {
    useGraphStore.setState({
      nodes: [
        panelNode(),
        libraryNode('touch', 'TouchInput', { panelId: 'tft' }),
        libraryNode('juggle', 'Juggle', { count: 4 }),
      ],
      edges: [],
    })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    const connections = () => within(view.getByRole('list', { name: 'Connections' }))
    expect(connections().getAllByText('Not connected').length).toBeGreaterThan(0)
    expect(view.getByRole('button', { name: 'Wire it in Graph' })).toBeTruthy()

    act(() => useGraphStore.setState({
      edges: [{
        id: 'slider-to-count',
        source: 'touch',
        sourceHandle: 'widget:slider:out',
        target: 'juggle',
        targetHandle: 'count',
      }],
    }))
    expect(connections().getByText('to Juggle · Count')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: 'Show wiring in Graph' }))
    expect(useUiStore.getState().locatedEdgeIds).toEqual(['slider-to-count'])
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })
  })

  it('settles typed numbers on blur, keeps Minimum at or below Maximum, and keeps a widget on the screen', () => {
    useGraphStore.setState({ nodes: [panelNode()], edges: [] })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    const slider = () => useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.type === 'Slider')!

    const maximum = view.getByLabelText('Maximum')
    fireEvent.change(maximum, { target: { value: '5' } })
    fireEvent.blur(maximum)
    const minimum = view.getByLabelText('Minimum')
    fireEvent.change(minimum, { target: { value: '9' } })
    // Out of range while typing: nothing lands until the field settles.
    expect(slider().properties.min).not.toBe(9)
    fireEvent.blur(minimum)
    expect(slider().properties.min).toBe(5)

    const x = view.getByLabelText('x')
    fireEvent.change(x, { target: { value: '5000' } })
    fireEvent.blur(x)
    const bounds = slider().bounds!
    expect(bounds.x + bounds.width).toBe(useGraphStore.getState().displayDocuments.panel.designSize.width)
  })

  it('offers an explicit repair to match a configured slider to its single target range', () => {
    useGraphStore.setState({
      nodes: [
        panelNode(),
        libraryNode('touch', 'TouchInput', { panelId: 'tft' }),
        libraryNode('juggle', 'Juggle', { count: 4 }),
      ],
      edges: [],
    })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    fireEvent.change(view.getByLabelText('Minimum'), { target: { value: '-2' } })
    fireEvent.change(view.getByLabelText('Maximum'), { target: { value: '2' } })
    fireEvent.change(view.getByLabelText('Step'), { target: { value: '0.5' } })

    act(() => useGraphStore.setState({
      edges: [{
        id: 'slider-to-count',
        source: 'touch',
        sourceHandle: 'widget:slider:out',
        target: 'juggle',
        targetHandle: 'count',
      }],
    }))

    fireEvent.click(view.getByRole('button', { name: /Match target range/ }))

    const slider = useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.id === 'slider')!
    expect(slider.properties).toMatchObject({ min: 1, max: 8, step: 1 })
    expect(view.queryByRole('button', { name: /Match target range/ })).toBeNull()
  })

  it('switches a design between portrait and landscape, retaining a valid layout', () => {
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 240, 320))
    useGraphStore.setState({ nodes: [panelNode()] })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Insert LED Performance template' }))
    fireEvent.click(view.getByRole('button', { name: 'Landscape' }))

    expect(useGraphStore.getState().displayDocuments.panel).toMatchObject({
      designSize: { width: 320, height: 240 }, orientation: '90',
    })
    expect(view.getByText('320 × 240')).toBeTruthy()
    expect(view.getByRole('status', { name: 'Display validation status' }).textContent).toContain('Layout valid.')

    fireEvent.click(view.getByRole('button', { name: 'Portrait' }))
    expect(useGraphStore.getState().displayDocuments.panel).toMatchObject({
      designSize: { width: 240, height: 320 }, orientation: '0',
    })
  })

  /*
   * Rotation belongs to the panel. Writing it onto the document — which is what
   * this used to do — left a landscape design attached to a portrait panel,
   * because nothing reads a document's `tftRotation`.
   */
  it('rotates the panel a mounted design is plugged into, and sizes the design from it', () => {
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 240, 320))
    useGraphStore.setState({ nodes: [panelNode()], edges: [] })
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Landscape' }))

    const panel = () => useGraphStore.getState().nodes.find((node) => node.id === 'tft')
    expect(panel()?.data.properties.tftRotation).toBe('90')
    expect(useGraphStore.getState().displayDocuments.panel).toMatchObject({
      designSize: { width: 320, height: 240 }, orientation: '90',
    })

    fireEvent.click(view.getByRole('button', { name: 'Portrait' }))
    expect(panel()?.data.properties.tftRotation).toBe('0')
    expect(useGraphStore.getState().displayDocuments.panel).toMatchObject({
      designSize: { width: 240, height: 320 }, orientation: '0',
    })
  })

  it('names the panel it is drawn for and offers the way back to it', () => {
    // The panel states the size, so the editor should not leave the author to
    // find it again on the canvas (HW-07).
    useGraphStore.setState({ nodes: [panelNode()], edges: [] })
    const view = renderEditor()

    const back = view.getByRole('button', { name: 'TFT Display' })
    fireEvent.click(back)

    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })
    expect(useGraphStore.getState().selectedNodeId).toBe('tft')
  })

  // There is no unmounted state to test: a design belongs to the panel it was
  // drawn on, so the way back to that panel is always there.
  it('always names the panel it belongs to', () => {
    useGraphStore.setState({ nodes: [panelNode()], edges: [] })
    const view = renderEditor()
    expect(view.getByRole('button', { name: 'TFT Display' })).toBeTruthy()
  })

  it('shows the pack artwork on the widget palette and the template list', () => {
    const view = renderEditor()

    const slider = view.getByRole('button', { name: 'Add Slider widget' })
    expect(slider.querySelector('img')?.getAttribute('src')).toBe('/display-assets/widgets/slider.svg')
    const template = view.getByRole('button', { name: 'Insert Pattern Deck template' })
    expect(template.querySelector('img')?.getAttribute('src'))
      .toBe('/display-assets/templates/pattern-deck.svg')
  })

  it('switches the sidebar icon set and applies it to added controls and templates', () => {
    const view = renderEditor()

    fireEvent.change(view.getByLabelText('Icon theme'), { target: { value: 'theme:03-synthwave' } })
    const previous = view.getByRole('button', { name: 'Add Synthwave Sunset Previous Track control' })
    expect(previous.querySelector('img')?.getAttribute('src'))
      .toBe('/display-assets/controls/03-synthwave/previous.svg')

    fireEvent.click(previous)
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0]).toMatchObject({
      type: 'Button',
      label: 'Previous track',
      properties: { assetId: 'control:03-synthwave:previous', presentation: 'icon' },
    })

    const shuffle = view.getByRole('button', { name: 'Add Synthwave Sunset Shuffle control' })
    expect(shuffle.querySelector('img')?.getAttribute('src'))
      .toBe('/display-assets/controls/03-synthwave/shuffle.svg')
    fireEvent.click(shuffle)
    expect(useGraphStore.getState().displayDocuments.panel.widgets[1]).toMatchObject({
      type: 'Toggle',
      label: 'Shuffle',
      properties: { assetId: 'control:03-synthwave:shuffle', presentation: 'icon' },
    })

    fireEvent.click(view.getByRole('button', { name: 'Insert Minimal Transport template' }))
    const templateControls = useGraphStore.getState().displayDocuments.panel.widgets.slice(3, 6)
    expect(templateControls.map((widget) => widget.properties.assetId)).toEqual([
      'control:03-synthwave:previous',
      'control:03-synthwave:play-pause',
      'control:03-synthwave:next',
    ])
  })

  it('applies a pack theme and paints a baked background', () => {
    const view = renderEditor()

    fireEvent.change(view.getByLabelText('Theme'), { target: { value: 'theme:03-synthwave' } })
    const themed = useGraphStore.getState().displayDocuments.panel.theme
    expect(themed.accentColor).toBe('#ff3ca6')
    expect(themed.background).toEqual({
      kind: 'gradient', startColor: '#321452', endColor: '#11091f', direction: 'vertical',
    })
    expect(view.getByRole('status', { name: 'Display editor announcements' }).textContent)
      .toContain('Synthwave Sunset theme applied.')

    fireEvent.change(view.getByLabelText('Background'), { target: { value: 'background:03-synthwave:320x240' } })
    expect(useGraphStore.getState().displayDocuments.panel.theme.background)
      .toEqual({ kind: 'image', assetId: 'background:03-synthwave:320x240' })
    expect(view.getByTestId('display-screen').getAttribute('style'))
      .toContain('display-assets/backgrounds/03-synthwave/320x240.svg')

    // A themed screen keeps wearing art when the palette changes under it.
    fireEvent.change(view.getByLabelText('Theme'), { target: { value: 'theme:07-aurora' } })
    expect(useGraphStore.getState().displayDocuments.panel.theme.background)
      .toEqual({ kind: 'image', assetId: 'background:07-aurora:320x240' })
  })

  it('returns to the graph through the breadcrumb', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Graph' }))
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })
  })

  it('keeps design editing separate from the interactive run preview', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Toggle widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    const before = structuredClone(useGraphStore.getState().displayDocuments.panel)

    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))

    expect(useUiStore.getState()).toMatchObject({
      designWorkspaceView: { kind: 'graph' },
      liveTouchScreenDisplayId: 'panel',
    })
    expect(view.queryByRole('complementary', { name: 'Widget palette' })).toBeNull()
    expect(view.queryByRole('complementary', { name: 'Widget inspector' })).toBeNull()
    // The bar is a handle, not a caption: it carries the two actions and
    // nothing else, and the dialog's own name is what says which panel this
    // is. A title here only narrows the screen it is floating above.
    const overlay = screen.getByRole('dialog', { name: /touch screen/i })
    expect(overlay.querySelector('header')?.textContent).toBe('Edit design×')
    const button = screen.getByRole('button', { name: 'Button run preview' })
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    expect(button.getAttribute('aria-pressed')).toBe('true')
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    expect(button.getAttribute('aria-pressed')).toBe('false')

    const toggle = screen.getByRole('switch', { name: 'Toggle run preview' })
    expect(toggle.getAttribute('data-widget-state')).toBe('inactive')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(toggle.getAttribute('data-widget-state')).toBe('active')

    const runtime = useDisplayRuntimeStore.getState()
    expect(runtime.readDisplayWidget('panel', 'button')).toMatchObject({ touchValue: false, touchOwned: false })
    expect(runtime.readDisplayWidget('panel', 'toggle')).toMatchObject({ touchValue: true, touchOwned: false })

    const slider = screen.getByRole('slider', { name: 'Slider run preview' })
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(slider.getAttribute('aria-valuenow')).toBe('0.01')
    expect(runtime.readDisplayWidget('panel', 'slider')).toMatchObject({ touchValue: 0.01, touchOwned: false })
    fireEvent.pointerDown(slider, { button: 0, pointerId: 2, clientX: 0, clientY: 0 })
    expect(runtime.readDisplayWidget('panel', 'slider')?.touchOwned).toBe(true)
    fireEvent.pointerUp(slider, { button: 0, pointerId: 2 })
    expect(runtime.readDisplayWidget('panel', 'slider')?.touchOwned).toBe(false)
    expect(slider.getAttribute('style')).toContain('--widget-state-surface')
    expect(slider.getAttribute('style')).toContain('--widget-hit-inset-y: 0px')
    expect(useGraphStore.getState().displayDocuments.panel).toEqual(before)

    fireEvent.click(screen.getByRole('button', { name: 'Edit design' }))
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'display', displayId: 'panel' })
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('panel', 'toggle')).toMatchObject({
      touchValue: true, touchOwned: false,
    })
    expect(view.getByRole('complementary', { name: 'Widget palette' })).toBeTruthy()
    expect(view.getByRole('button', { name: /Button, Button\. Position/ })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: /touch screen/i })).toBeNull()
  })

  it('closes the live touch overlay without wiping finger values', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Toggle widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Toggle run preview' }))

    fireEvent.click(screen.getByRole('button', { name: 'Close touch screen' }))
    expect(useUiStore.getState().liveTouchScreenDisplayId).toBeNull()
    expect(screen.queryByRole('dialog', { name: /touch screen/i })).toBeNull()
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('panel', 'toggle')).toMatchObject({
      touchValue: true, touchOwned: false,
    })
  })

  it('lets touch own a synchronized control until release, then shows the wired value', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Toggle widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))
    const toggle = screen.getByRole('switch', { name: 'Toggle run preview' })
    const runtime = useDisplayRuntimeStore.getState()
    runtime.publishDisplayRoleValue('panel', 'toggle', 'set', false)

    fireEvent.pointerDown(toggle, { button: 0, pointerId: 7 })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(runtime.readDisplayWidget('panel', 'toggle')).toMatchObject({
      touchValue: true, touchOwned: true,
    })

    fireEvent.pointerUp(toggle, { button: 0, pointerId: 7 })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(runtime.readDisplayWidget('panel', 'toggle')?.touchOwned).toBe(false)
  })

  it('repaints a passive readout when the graph publishes its value role', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Numeric Readout widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))

    expect(screen.getByText('42.0')).toBeTruthy()
    act(() => useDisplayRuntimeStore.getState()
      .publishDisplayRoleValue('panel', 'numeric-readout', 'value', 0.625))
    expect(screen.getByText('0.6')).toBeTruthy()
  })
  it('draws one screen at a time and adds widgets to the screen being drawn', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add screen' }))
    const tabs = within(view.getByRole('tablist', { name: 'Screens of this design' }))
    expect(tabs.getByRole('tab', { name: 'Screen 2' }).getAttribute('aria-selected')).toBe('true')
    // The new screen is empty: the first screen's button is not drawn on it.
    expect(view.queryByRole('button', { name: /Button, Button\. Position/ })).toBeNull()
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))

    const document = useGraphStore.getState().displayDocuments.panel
    expect(document.screens.map((entry) => entry.name)).toEqual(['Main', 'Screen 2'])
    expect(document.widgets.map((widget) => widget.screenId)).toEqual(['main', document.screens[1].id])

    fireEvent.click(tabs.getByRole('tab', { name: /Main/ }))
    expect(view.getByRole('button', { name: /Button, Button\. Position/ })).toBeTruthy()
    // A button on Main can go to the other screen.
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }))
    fireEvent.change(view.getByLabelText('Go to screen'), { target: { value: document.screens[1].id } })
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].properties.goTo).toBe(document.screens[1].id)
  })

  it('moves the live screen when a Go to screen button is tapped', () => {
    let document = createDisplayDocument('panel', 320, 240)
    useGraphStore.getState().setDisplayDocument(document)
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add screen' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    document = useGraphStore.getState().displayDocuments.panel
    useGraphStore.getState().setDisplayDocument({
      ...document,
      widgets: document.widgets.map((widget) => widget.type === 'Button'
        ? { ...widget, properties: { ...widget.properties, goTo: document.screens[1].id } }
        : widget),
    })
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))
    expect(screen.queryByRole('slider', { name: 'Slider run preview' })).toBeNull()
    const button = screen.getByRole('button', { name: 'Button run preview' })
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 })
    expect(useDisplayRuntimeStore.getState().activeDisplayScreen('panel')).toBe(document.screens[1].id)
    expect(screen.getByRole('slider', { name: 'Slider run preview' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Button run preview' })).toBeNull()
  })
  it('types into a Text Entry on the live screen and confirms with Enter', () => {
    const view = renderEditor()
    fireEvent.click(view.getByRole('button', { name: 'Add Text Entry widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Try it live' }))
    fireEvent.click(screen.getByRole('textbox', { name: 'Text Entry run preview' }))
    const field = screen.getByRole('textbox', { name: 'Text Entry text' })
    fireEvent.change(field, { target: { value: 'Porch' } })
    // Nothing reaches the output until it is confirmed.
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('panel', 'text-entry')?.touchValue).toBeUndefined()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('panel', 'text-entry')?.touchValue).toBe('Porch')
    expect(screen.queryByRole('textbox', { name: 'Text Entry text' })).toBeNull()
    expect(screen.getByText('Porch')).toBeTruthy()

    fireEvent.click(screen.getByRole('textbox', { name: 'Text Entry run preview' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Text Entry text' }), { target: { value: 'Gone' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Text Entry text' }), { key: 'Escape' })
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('panel', 'text-entry')?.touchValue).toBe('Porch')
  })
})
