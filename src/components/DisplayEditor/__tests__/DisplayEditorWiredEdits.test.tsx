// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../DisplayEditor'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const panel = (id: string) => node(id, 'TransportDisplay', { tftLayout: 'Custom design', displayId: 'panel' })

const flush = () => act(() => { vi.advanceTimersByTime(1000) })

describe('DisplayEditor edits around wires and history', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    HTMLElement.prototype.setPointerCapture = () => {}
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useUiStore.setState({ workspaceMode: 'graph', designWorkspaceView: { kind: 'display', displayId: 'panel' } })
  })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('keeps Redo when a widget is clicked without being moved', () => {
    const view = render(<DisplayEditor />)
    flush()
    useGraphStore.temporal.getState().clear()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    flush()
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    flush()
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()
    const past = useGraphStore.temporal.getState().pastStates.length
    expect(useGraphStore.temporal.getState().futureStates).toHaveLength(1)

    const widget = view.getByRole('button', { name: /Button, Button\. Position/ })
    fireEvent.pointerDown(widget, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerUp(widget, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    flush()

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(past)
    expect(useGraphStore.temporal.getState().futureStates).toHaveLength(1)
  })

  const commitNumber = (field: HTMLElement, value: string) => {
    fireEvent.change(field, { target: { value } })
    fireEvent.blur(field)
  }

  it('shows an unset Starts at as the minimum the control rests at', () => {
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    commitNumber(view.getByRole('spinbutton', { name: 'Maximum' }), '100')
    commitNumber(view.getByRole('spinbutton', { name: 'Minimum' }), '-50')
    expect((view.getByRole('spinbutton', { name: 'Starts at' }) as HTMLInputElement).value).toBe('-50')
  })

  it('shows a Starts at outside the range as the value the control rests at', () => {
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    commitNumber(view.getByRole('spinbutton', { name: 'Maximum' }), '100')
    commitNumber(view.getByRole('spinbutton', { name: 'Starts at' }), '80')
    commitNumber(view.getByRole('spinbutton', { name: 'Maximum' }), '50')
    expect((view.getByRole('spinbutton', { name: 'Starts at' }) as HTMLInputElement).value).toBe('50')
  })

  it('keeps a control wired to two inputs when deleting its screen', async () => {
    useGraphStore.setState({ nodes: [panel('one'), node('touch', 'TouchInput', { panelId: 'one' })] })
    const confirm = vi.fn().mockResolvedValue(true)
    useUiStore.setState({ requestConfirm: confirm })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add screen' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    act(() => {
      useGraphStore.setState({
        nodes: [...useGraphStore.getState().nodes, node('p', 'MusicPlayer', {})],
        edges: ['next', 'previous'].map((handle) => (
          { id: handle, source: 'touch', sourceHandle: 'widget:button:out', target: 'p', targetHandle: handle } as StudioEdge
        )),
      })
    })
    expect(view.getByRole('button', { name: /Button, Button\. Position/ }).getAttribute('title')).toBeNull()
    fireEvent.pointerDown(view.getByTestId('display-screen'))

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete screen' })) })

    const widgets = useGraphStore.getState().displayDocuments.panel.widgets
    expect(widgets.map((widget) => widget.id)).toEqual(['button'])
    expect(widgets[0].bounds).toBeUndefined()
    expect(view.getByText('Drives more than one input')).toBeTruthy()
  })

  it('counts the wire into the Screen input when deleting down to one screen', async () => {
    useGraphStore.setState({ nodes: [panel('one')] })
    const confirm = vi.fn().mockResolvedValue(false)
    useUiStore.setState({ requestConfirm: confirm })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add screen' }))
    act(() => {
      useGraphStore.setState({
        edges: [{ id: 'wired', source: 'src', sourceHandle: 'out', target: 'one', targetHandle: 'screen' } as StudioEdge],
      })
    })

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete screen' })) })

    expect(confirm.mock.calls[0][0].message).toContain('1 connection into it will be removed.')
    expect(useGraphStore.getState().displayDocuments.panel.screens).toHaveLength(2)
  })

  it('drops a half-typed bound when another widget is clicked', () => {
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }))
    const field = view.getByRole('spinbutton', { name: 'x' })
    act(() => { field.focus() })
    fireEvent.change(field, { target: { value: '500' } })
    const xOfText = () => useGraphStore.getState().displayDocuments.panel.widgets.find((w) => w.id === 'text')!.bounds!.x
    const before = xOfText()

    const text = view.getByRole('button', { name: /Text, Text\. Position/ })
    fireEvent.pointerDown(text, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    act(() => { text.focus() })
    fireEvent.pointerUp(text, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })

    expect(xOfText()).toBe(before)
  })

  it('shows the undone screen name, and leaving the field keeps it', () => {
    const view = render(<DisplayEditor />)
    flush()
    useGraphStore.temporal.getState().clear()
    const field = () => view.getByLabelText('Name') as HTMLInputElement
    const original = field().value
    fireEvent.change(field(), { target: { value: 'Renamed' } })
    fireEvent.blur(field())
    flush()
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()

    expect(field().value).toBe(original)
    fireEvent.blur(field())
    expect(useGraphStore.getState().displayDocuments.panel.screens?.[0]?.name ?? original).toBe(original)
  })

  it('counts the wires into readings when deleting their screen', async () => {
    useGraphStore.setState({ nodes: [panel('one')] })
    const confirm = vi.fn().mockResolvedValue(false)
    useUiStore.setState({ requestConfirm: confirm })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add screen' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Numeric Readout widget' }))
    act(() => {
      useGraphStore.setState({
        edges: [{ id: 'wired', source: 'src', sourceHandle: 'out', target: 'one', targetHandle: 'widget:numeric-readout:value' } as StudioEdge],
      })
    })
    fireEvent.click(view.getByTestId('display-screen'))
    fireEvent.pointerDown(view.getByTestId('display-screen'))

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete screen' })) })

    expect(confirm.mock.calls[0][0].message).toContain('1 connection to it will be removed too.')
  })

  it('says when a change of Reads removes the wire into the widget, and only then', () => {
    useGraphStore.setState({ nodes: [panel('one'), node('out', 'MatrixOutput', {})] })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Numeric Readout widget' }))
    act(() => {
      useGraphStore.setState({
        edges: [
          { id: 'source', source: 'out', sourceHandle: 'display', target: 'one', targetHandle: 'display' },
          { id: 'wired', source: 'src', sourceHandle: 'out', target: 'one', targetHandle: 'widget:numeric-readout:value' },
        ] as StudioEdge[],
      })
    })
    flush()
    useGraphStore.temporal.getState().clear()
    const wires = () => useGraphStore.getState().edges.map((edge) => edge.id).sort()
    const reads = () => view.getByRole('combobox', { name: /Reads/ }) as HTMLSelectElement
    const removed = '1 connection was removed with the input it used. Undo brings it back.'
    const fromGraph = reads().value

    fireEvent.change(reads(), { target: { value: 'level' } })
    expect(wires()).toEqual(['source'])
    expect(view.getAllByText(removed)).toHaveLength(2)
    flush()
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()
    expect(wires()).toEqual(['source', 'wired'])

    // The panel's Display input stays, so giving up a field removes nothing.
    act(() => { useGraphStore.setState({ edges: useGraphStore.getState().edges.filter((edge) => edge.id === 'source') }) })
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: /^Numeric Readout, .*Position/ }))
    fireEvent.change(reads(), { target: { value: 'level' } })
    fireEvent.change(reads(), { target: { value: fromGraph } })
    expect(wires()).toEqual(['source'])
    expect(view.queryByText(removed)).toBeNull()
  })

  it('does not call a shared design wired on one panel unconnected', () => {
    useGraphStore.setState({ nodes: [panel('one'), panel('two'), node('touch', 'TouchInput', { panelId: 'two' })] })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    const widget = () => view.getByRole('button', { name: /Button, Button\. Position/ })
    expect(widget().getAttribute('title')).toContain('nothing is wired')
    act(() => {
      useGraphStore.setState({
        nodes: [...useGraphStore.getState().nodes, node('p', 'MusicPlayer', {})],
        edges: [{ id: 'wired', source: 'touch', sourceHandle: 'widget:button:out', target: 'p', targetHandle: 'next' } as StudioEdge],
      })
    })
    expect(widget().getAttribute('title')).toBeNull()
  })

  it('asks before pruning a wire into the second panel showing the design', async () => {
    useGraphStore.setState({ nodes: [panel('one'), panel('two')] })
    const confirm = vi.fn().mockResolvedValue(false)
    useUiStore.setState({ requestConfirm: confirm })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Numeric Readout widget' }))
    act(() => {
      useGraphStore.setState({
        edges: [{ id: 'wired', source: 'src', sourceHandle: 'out', target: 'two', targetHandle: 'widget:numeric-readout:value' } as StudioEdge],
      })
    })

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete widget' })) })

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(useGraphStore.getState().edges).toHaveLength(1)
    expect(useGraphStore.getState().displayDocuments.panel.widgets).toHaveLength(1)
  })

  it('returns a control wired from the second panel to Connected', async () => {
    useGraphStore.setState({ nodes: [panel('one'), panel('two'), node('touch', 'TouchInput', { panelId: 'two' })] })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    act(() => {
      useGraphStore.setState({
        edges: [{ id: 'wired', source: 'touch', sourceHandle: 'widget:button:out', target: 'p', targetHandle: 'next' } as StudioEdge],
      })
    })

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete widget' })) })

    const widgets = useGraphStore.getState().displayDocuments.panel.widgets
    expect(widgets).toHaveLength(1)
    expect(widgets[0].bounds).toBeUndefined()
    expect(useGraphStore.getState().edges).toHaveLength(1)
  })
})
