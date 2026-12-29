// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import type { Node, NodeProps } from '@xyflow/react'
import StudioNode from '../StudioNode'
import { useGraphStore, type StudioNodeData } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { useNodeDefaults } from '../../../state/nodeDefaults'

vi.mock('@xyflow/react', async (orig) => ({
  ...(await orig<typeof import('@xyflow/react')>()),
  useUpdateNodeInternals: () => vi.fn(),
  Handle: () => <span />,
}))

function node(id: string, nodeType: string, properties: Record<string, unknown>) {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType, category: def.category, properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs },
  }
}

function Live({ id }: { id: string }) {
  const live = useGraphStore((s) => s.nodes.find((n) => n.id === id))!
  const props = { id, data: live.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
  return <div data-testid={id}><StudioNode {...props} /></div>
}

const stored = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)!.data.properties

describe('StudioNode fields', () => {
  beforeEach(() => {
    localStorage.clear()
    useNodeDefaults.setState({ overrides: {}, ownerByType: {} })
  })

  it('keeps the decimal point while an expression field is typed', () => {
    useGraphStore.setState({ nodes: [node('m', 'Math', { a: 3 })] as never, edges: [] })
    const view = render(<Live id="m" />)
    const field = () => view.getByLabelText('a value or expression') as HTMLInputElement
    for (const ch of ['0', '.', '5']) {
      fireEvent.change(field(), { target: { value: ch === '0' ? ch : `${field().value}${ch}` } })
    }
    expect(stored('m').a).toBe(0.5)
    expect(field().value).toBe('0.5')
  })

  it('saves and follows only the LED output "set default" was ticked on', async () => {
    useGraphStore.setState({ nodes: [node('a', 'MatrixOutput', { dataPin: 5 }), node('b', 'MatrixOutput', { dataPin: 18 })] as never, edges: [] })
    const view = render(<><Live id="a" /><Live id="b" /></>)
    const box = (id: string) => view.getByTestId(id).querySelector('input[aria-label^="Use these settings as the default"]') as HTMLInputElement
    const saved = () => useNodeDefaults.getState().overrides.MatrixOutput?.dataPin
    await act(async () => { fireEvent.click(box('a')) })
    expect(saved()).toBe(5)
    expect(box('b').checked).toBe(false)

    await act(async () => { useGraphStore.getState().updateNodeProperty('b', 'dataPin', 19) })
    expect(saved()).toBe(5)
    await act(async () => { useGraphStore.getState().updateNodeProperty('a', 'dataPin', 6) })
    expect(saved()).toBe(6)
  })
})
