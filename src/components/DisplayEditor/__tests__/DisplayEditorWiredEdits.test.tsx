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
