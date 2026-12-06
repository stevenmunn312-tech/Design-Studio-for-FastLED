import { describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import type { Node, NodeProps } from '@xyflow/react'
import StudioNode from '../StudioNode'
import PatternCollectionBody from '../bodies/PatternCollectionBody'
import { useGraphStore } from '../../../state/graphStore'
import type { StudioNode as StudioNodeT, StudioNodeData } from '../../../state/graphStore'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'

const { dimsCalls } = vi.hoisted(() => ({ dimsCalls: { count: 0 } }))

vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  return {
    ...actual,
    useUpdateNodeInternals: () => vi.fn(),
    Handle: ({ type, id }: { type: string; id: string }) => <span data-handle={`${type}:${id}`} />,
  }
})

vi.mock('../../../state/output/outputRouting', async (orig) => {
  const actual = await orig<typeof import('../../../state/output/outputRouting')>()
  return {
    ...actual,
    compositionDims: (...args: Parameters<typeof actual.compositionDims>) => {
      dimsCalls.count += 1
      return actual.compositionDims(...args)
    },
  }
})

function makeNode(id: string, nodeType: string, properties: unknown): StudioNodeT {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType, category: def.category, properties, inputs: def.inputs, outputs: def.outputs },
  } as unknown as StudioNodeT
}

function renderNode(node: StudioNodeT) {
  const props = { id: node.id, data: node.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
  return render(<StudioNode {...props} />)
}

describe('StudioNode guard', () => {
  it('reads a Pattern Collection whose pattern list is not a list as empty', () => {
    const collection = makeNode('collection', 'PatternCollection', { patternIds: 'not-a-list' })
    useGraphStore.setState({ nodes: [collection], edges: [] })
    const view = render(<PatternCollectionBody nodeId="collection" />)
    expect(view.container.textContent).toContain('Choose saved patterns')
  })

  it('shows a notice in place of a node that throws, instead of taking the canvas down', () => {
    const broken = makeNode('broken', 'SolidColor', null)
    useGraphStore.setState({ nodes: [broken], edges: [] })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const view = renderNode(broken)
    error.mockRestore()
    expect(view.getByRole('alert').textContent).toContain('Solid Color stopped working.')
  })

  it('works out the project matrix size once per graph change, not once per node selector', () => {
    const a = makeNode('a', 'SolidColor', {})
    const b = makeNode('b', 'SolidColor', {})
    useGraphStore.setState({ nodes: [a, b], edges: [] })
    renderNode(a)
    renderNode(b)
    dimsCalls.count = 0
    act(() => useGraphStore.setState({ selectedNodeId: 'a' }))
    expect(dimsCalls.count).toBe(0)
    act(() => useGraphStore.setState((s) => ({ nodes: [...s.nodes] })))
    expect(dimsCalls.count).toBe(1)
  })
})
