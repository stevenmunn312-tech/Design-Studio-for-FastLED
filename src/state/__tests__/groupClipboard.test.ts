import { beforeEach, describe, expect, it } from 'vitest'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../graphStore'
import { createDisplayDocument } from '../displays/displayEditor'

const store = () => useGraphStore.getState()
const authored = () => store().nodes.filter((entry) => entry.data.nodeType !== 'Board')

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const GROUP = {
  nodes: [node('fire', 'SolidColor', { r: 9 }), node('inner', 'Group', { groupId: 'deep' })],
  edges: [],
}
const DEEP = { nodes: [node('noise', 'Noise', { scale: 3 })], edges: [] }

function loadWithGroup(trusted = true) {
  store().loadGraph([node('g', 'Group', { groupId: 'group-1' })], [], {
    graphData: structuredClone({ 'group-1': GROUP, deep: DEEP }),
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, 'group-1': { id: 'group-1', name: 'Fire' }, deep: { id: 'deep', name: 'Deep' } },
    activeGraphId: ROOT_GRAPH_ID,
    trusted,
  })
}

const pastedGroupId = () => String(authored().at(-1)!.data.properties.groupId)

describe('groups on the clipboard and in history', () => {
  beforeEach(() => {
    useGraphStore.setState({ clipboard: null })
    loadWithGroup()
  })

  it('takes a group and what it holds to another project', () => {
    store().copyNode('g')
    store().loadGraph([], [])
    store().pasteNode({ x: 0, y: 0 })
    const id = pastedGroupId()
    expect(store().graphs[id].name).toBe('Fire')
    expect(store().graphData[id].nodes.map((entry) => entry.id)).toEqual(['fire', 'inner'])
    expect(store().graphData.deep.nodes[0].data.properties.scale).toBe(3)
  })

  it('gives a pasted group a new id where the project uses the old one for other work', () => {
    store().copyNode('g')
    store().loadGraph([node('mine', 'Group', { groupId: 'group-1' })], [], {
      graphData: { 'group-1': { nodes: [node('own', 'Noise')], edges: [] } },
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, 'group-1': { id: 'group-1', name: 'Mine' } },
      activeGraphId: ROOT_GRAPH_ID,
    })
    store().pasteNode({ x: 0, y: 0 })
    expect(pastedGroupId()).not.toBe('group-1')
    expect(store().graphData['group-1'].nodes.map((entry) => entry.id)).toEqual(['own'])
    expect(store().graphData[pastedGroupId()].nodes[0].id).toBe('fire')
  })

  it('shares the group when pasted in its own project', () => {
    store().copyNode('g')
    store().pasteNode({ x: 0, y: 0 })
    expect(pastedGroupId()).toBe('group-1')
    expect(Object.keys(store().graphData)).toHaveLength(2)
  })

  it('does not carry unknown code inside a group into a trusted project', () => {
    const formula = { nodes: [node('f', 'FormulaPattern', { formula: `sin(x * ${Math.random()})` })], edges: [] }
    store().loadGraph([node('g', 'Group', { groupId: 'group-1' })], [], {
      graphData: { 'group-1': formula },
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, 'group-1': { id: 'group-1', name: 'Code' } },
      activeGraphId: ROOT_GRAPH_ID,
      trusted: false,
    })
    store().copyNode('g')
    store().loadGraph([], [])
    expect(store().trusted).toBe(true)
    store().pasteNode({ x: 0, y: 0 })
    expect(store().trusted).toBe(false)
  })

  it('can open a group that undo brought back', () => {
    store().ungroupNode('g')
    expect(store().graphs['group-1']).toBeUndefined()
    useGraphStore.temporal.getState().undo()
    expect(store().graphs['group-1'].name).toBe('Fire')
    store().enterGraph('group-1')
    expect(store().activeGraphId).toBe('group-1')
  })

  it('does not count a drawn node\'s size as an edit to undo', async () => {
    const history = () => useGraphStore.temporal.getState()
    const measure = () => store().onNodesChange([{ id: 'fire', type: 'dimensions', dimensions: { width: 240, height: 80 } }])
    store().ungroupNode('g')
    measure()
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(store().nodes.find((entry) => entry.id === 'fire')!.measured?.width).toBe(240)
    expect(history().pastStates).toHaveLength(1)
    history().undo()
    expect(store().nodes.some((entry) => entry.id === 'g')).toBe(true)
  })

  it('repairs a save whose group lost its name entry', () => {
    store().loadGraph([node('g', 'Group', { groupId: 'group-1' })], [], {
      graphData: { 'group-1': DEEP },
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
      activeGraphId: ROOT_GRAPH_ID,
    })
    store().enterGraph('group-1')
    expect(store().activeGraphId).toBe('group-1')
  })
})

describe('copies of a display panel', () => {
  const panel = () => node('panel', 'TransportDisplay', { displayId: 'design' })
  const touch = () => node('touch', 'TouchInput', { panelId: 'panel' })

  it('takes the design along and points the copied touch layer at the copied panel', () => {
    const document = createDisplayDocument('design')
    store().loadGraph([panel(), touch()], [], {
      graphData: {}, graphs: {}, activeGraphId: ROOT_GRAPH_ID, displayDocuments: { design: document },
    })
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((entry) => ({ ...entry, selected: entry.data.nodeType !== 'Board' })) }))
    store().copySelection()
    store().loadGraph([], [])
    store().pasteNode({ x: 0, y: 0 })
    const copy = authored().find((entry) => entry.data.nodeType === 'TransportDisplay')!
    expect(copy.data.properties.displayId).toBe(copy.id)
    expect(store().displayDocuments[copy.id]).toBeTruthy()
    const glass = authored().find((entry) => entry.data.nodeType === 'TouchInput')!
    expect(glass.data.properties.panelId).toBe(copy.id)
  })

  it('names no design when there is none to copy', () => {
    store().loadGraph([], [])
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('panel', 'TransportDisplay', {})] }))
    store().copyNode('panel')
    store().pasteNode({ x: 0, y: 0 })
    expect('displayId' in authored().at(-1)!.data.properties).toBe(false)
  })
})
