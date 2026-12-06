import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import NodeContextMenu from '../NodeContextMenu'
import { useGraphStore } from '../../../state/graphStore'
import { useNodePresets } from '../../../state/nodePresets'
import { usePatternLibrary } from '../../../state/patterns/patternLibrary'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { useUiStore } from '../../../state/uiStore'

const runTidyMock = vi.hoisted(() => vi.fn())
vi.mock('../../../utils/tidyGraph', () => ({ runTidy: runTidyMock }))

function seedSelectedNodes() {
  const solid = NODE_LIBRARY.find((n) => n.type === 'SolidColor')!
  const output = NODE_LIBRARY.find((n) => n.type === 'MatrixOutput')!
  useGraphStore.setState({
    nodes: [
      {
        id: 'solid',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          label: solid.label,
          nodeType: solid.type,
          category: solid.category,
          properties: {},
          inputs: solid.inputs,
          outputs: solid.outputs,
        },
        selected: true,
      },
      {
        id: 'output',
        type: 'studioNode',
        position: { x: 240, y: 0 },
        data: {
          label: output.label,
          nodeType: output.type,
          category: output.category,
          properties: {},
          inputs: output.inputs,
          outputs: output.outputs,
        },
        selected: true,
      },
    ],
    edges: [],
    selectedNodeId: 'solid',
  })
}

describe('NodeContextMenu', () => {
  beforeEach(() => {
    localStorage.clear()
    useNodePresets.setState({ presets: [] })
    usePatternLibrary.setState({ patterns: [] })
    runTidyMock.mockClear()
    seedSelectedNodes()
  })

  it('renders for a selected node without triggering a render loop', () => {
    const { getByText } = render(
      <NodeContextMenu
        nodeId="solid"
        x={120}
        y={140}
        onClose={() => {}}
      />
    )

    expect(getByText('Copy 2 Nodes')).toBeTruthy()
    expect(getByText('Duplicate 2 Nodes')).toBeTruthy()
    expect(getByText('Disconnect All')).toBeTruthy()
    expect(getByText('Minimize All')).toBeTruthy()
    expect(getByText('Group 2 Nodes…')).toBeTruthy()
    expect(getByText('Delete 2 Nodes')).toBeTruthy()
  })

  it('copies, duplicates and deletes the whole multi-selection it was opened on', () => {
    const view = render(<NodeContextMenu nodeId="solid" x={120} y={140} onClose={() => {}} />)
    fireEvent.click(view.getByText('Copy 2 Nodes'))
    expect(useGraphStore.getState().clipboard?.nodes.map((node) => node.id).sort()).toEqual(['output', 'solid'])
    view.unmount()

    const solid = NODE_LIBRARY.find((n) => n.type === 'SolidColor')!
    const extra = {
      id: 'solid-2',
      type: 'studioNode',
      position: { x: 0, y: 200 },
      data: { label: solid.label, nodeType: solid.type, category: solid.category, properties: {}, inputs: solid.inputs, outputs: solid.outputs },
      selected: true,
    }
    useGraphStore.setState((s) => ({
      nodes: [...s.nodes.map((node) => ({ ...node, selected: node.id === 'solid' })), extra],
    }))
    const duplicate = render(<NodeContextMenu nodeId="solid" x={120} y={140} onClose={() => {}} />)
    fireEvent.click(duplicate.getByText('Duplicate 2 Nodes'))
    expect(useGraphStore.getState().nodes.filter((node) => node.data.nodeType === 'SolidColor')).toHaveLength(4)
    duplicate.unmount()

    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((node) => ({ ...node, selected: node.id === 'solid' || node.id === 'solid-2' })),
    }))
    const remove = render(<NodeContextMenu nodeId="solid-2" x={120} y={140} onClose={() => {}} />)
    fireEvent.click(remove.getByText('Delete 2 Nodes'))
    const left = useGraphStore.getState().nodes.map((node) => node.id)
    expect(left).not.toContain('solid')
    expect(left).not.toContain('solid-2')
    expect(left).toContain('output')
  })

  it('keeps single-node actions when the node is outside the selection', () => {
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((node) => ({ ...node, selected: node.id === 'output' })) }))
    const single = render(<NodeContextMenu nodeId="solid" x={120} y={140} onClose={() => {}} />)
    expect(single.getByText('Copy')).toBeTruthy()
    expect(single.getByText('Delete')).toBeTruthy()
  })

  it('opens the selected node reference from its context menu', () => {
    useUiStore.setState({ helpOpen: false, helpNodeReference: { selectedType: 'Plasma', search: 'Plasma', expandedCategory: 'pattern' } })
    const close = vi.fn()
    const view = render(<NodeContextMenu nodeId="solid" x={120} y={140} onClose={close} />)
    fireEvent.click(view.getByRole('button', { name: 'Help for this node' }))
    expect(useUiStore.getState().helpOpen).toBe(true)
    expect(useUiStore.getState().helpTab).toBe('nodes')
    expect(useUiStore.getState().helpNodeReference.selectedType).toBe('SolidColor')
    expect(useUiStore.getState().helpNodeReference.search).toBe('')
    expect(useUiStore.getState().helpNodeReference.expandedCategory).toBe('pattern')
    expect(close).toHaveBeenCalledOnce()
  })

  it('minimizes and maximizes every node, tidying the whole graph after each resize', async () => {
    const view = render(
      <NodeContextMenu
        nodeId="solid"
        x={120}
        y={140}
        onClose={() => {}}
      />
    )

    fireEvent.click(view.getByText('Minimize All'))
    expect(useGraphStore.getState().nodes.every((node) => node.data.minimized === true)).toBe(true)
    expect(view.getByText('Maximize All')).toBeTruthy()
    await waitFor(() => expect(runTidyMock).toHaveBeenCalledWith({ scope: 'all' }))

    fireEvent.click(view.getByText('Maximize All'))
    expect(useGraphStore.getState().nodes.every((node) => node.data.minimized === false)).toBe(true)
    expect(view.getByText('Minimize All')).toBeTruthy()
    await waitFor(() => expect(runTidyMock).toHaveBeenCalledTimes(2))
  })

  it('deletes an LED output and its hardware counterpart', () => {
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((node) => ({ ...node, selected: node.id === 'output' })) }))
    const { getByText } = render(
      <NodeContextMenu
        nodeId="output"
        x={120}
        y={140}
        onClose={() => {}}
      />
    )

    fireEvent.click(getByText('Delete'))

    expect(useGraphStore.getState().nodes.map((node) => node.id)).toEqual(['solid'])
  })

  it('loads a saved node preset from the menu', () => {
    useNodePresets.getState().savePreset('SolidColor', 'Hot pink', { r: 255, g: 0, b: 180 })
    const { getByText } = render(
      <NodeContextMenu
        nodeId="solid"
        x={120}
        y={140}
        onClose={() => {}}
      />
    )

    expect(getByText('Save Preset…')).toBeTruthy()
    expect(getByText('Randomize Look')).toBeTruthy()
    expect(getByText('Mutate')).toBeTruthy()
    expect(getByText('Reset')).toBeTruthy()
    fireEvent.click(getByText('Hot pink'))

    expect(useGraphStore.getState().nodes[0].data.properties).toEqual({ r: 255, g: 0, b: 180 })
  })
})
