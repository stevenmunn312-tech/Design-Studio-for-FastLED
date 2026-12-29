// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import CanvasContextMenu from '../CanvasContextMenu'
import { useGraphStore } from '../../../state/graphStore'

const pick = (nodeType: string, properties: Record<string, unknown>) => {
  useGraphStore.setState({
    nodes: [{ id: 'src', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'My pattern', nodeType, category: 'composite', properties, inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }] } }] as never,
    edges: [],
  })
  const view = render(<CanvasContextMenu x={0} y={0} flowPosition={{ x: 0, y: 0 }} connectFrom={{ nodeId: 'src', handleId: 'frame', dataType: 'frame' }} onClose={() => {}} />)
  fireEvent.change(view.getByRole('textbox'), { target: { value: 'Pattern Collection' } })
  fireEvent.click(view.baseElement.querySelector('button[data-node-type="PatternCollection"]')!)
  view.unmount()
  return useGraphStore.getState()
}

describe('dragging onto empty canvas and picking Pattern Collection', () => {
  it('absorbs a Group instead of wiring it', () => {
    const state = pick('Group', { groupId: 'graph-1' })
    const collection = state.nodes.find((n) => n.data.nodeType === 'PatternCollection')!
    expect(collection.data.properties.patternIds).toEqual(['graph-1'])
    expect(state.edges).toEqual([])
  })

  it('leaves any other source unwired', () => {
    const state = pick('SolidColor', {})
    expect(state.nodes.some((n) => n.data.nodeType === 'PatternCollection')).toBe(true)
    expect(state.edges).toEqual([])
  })
})
