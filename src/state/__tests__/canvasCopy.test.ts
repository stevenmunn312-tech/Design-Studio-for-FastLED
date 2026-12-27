import { beforeEach, describe, expect, it } from 'vitest'
import { useGraphStore, type StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'

const store = () => useGraphStore.getState()

function node(id: string, nodeType: string): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def.category,
      properties: { ...def.defaultProperties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

const count = (nodeType: string) => store().nodes.filter((entry) => entry.data.nodeType === nodeType).length
const boardId = () => store().nodes.find((entry) => entry.data.nodeType === 'Board')!.id
const selectedTypes = () => store().nodes.filter((entry) => entry.selected).map((entry) => entry.data.nodeType)

describe('copy gestures and the hidden bench parts', () => {
  beforeEach(() => {
    useGraphStore.setState({ clipboard: null })
    store().loadGraph([node('s', 'SolidColor'), node('o', 'MatrixOutput'), node('a', 'Amplifier')], [])
  })

  it('selects what the canvas shows, never the Board or a bench-only part', () => {
    store().focusNode(boardId())
    store().selectAllNodes()
    expect(selectedTypes()).toEqual(['SolidColor', 'MatrixOutput'])
  })

  it('duplicates a selection without the Board, keeping the LED output as single duplicate does', () => {
    store().selectAllNodes()
    store().duplicateSelection()
    expect(count('Board')).toBe(1)
    expect(count('Amplifier')).toBe(1)
    expect(count('MatrixOutput')).toBe(2)
    expect(count('SolidColor')).toBe(2)
  })

  it('pastes a copied selection without the Board', () => {
    store().selectAllNodes()
    store().copySelection()
    store().pasteNode({ x: 100, y: 100 })
    expect(count('Board')).toBe(1)
    expect(count('Amplifier')).toBe(1)
    expect(count('MatrixOutput')).toBe(2)
  })

  it('refuses to duplicate or copy the Board by itself', () => {
    store().duplicateNode(boardId())
    store().copyNode(boardId())
    expect(count('Board')).toBe(1)
    expect(store().clipboard).toBeNull()
  })

  it('does not paste a Board a clipboard already holds', () => {
    const board = store().nodes.find((entry) => entry.data.nodeType === 'Board')!
    useGraphStore.setState({ clipboard: { nodes: [board], edges: [] } })
    store().pasteNode({ x: 0, y: 0 })
    expect(count('Board')).toBe(1)
  })
})
