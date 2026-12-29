// @vitest-environment jsdom
// What a person can do to the graph while PANIC has it blacked out, and whether
// their own values survive it.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, clearStashedGraphHistory, rootGraphNodes } from '../graphStore'
import type { StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import { captureWorkspace } from '../workspacePersistence'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern', properties,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

const store = () => useGraphStore.getState()
const settle = async () => { await Promise.resolve(); await Promise.resolve() }
/** Let a history step land. */
const commit = () => vi.advanceTimersByTime(400)

/** Every node with `id` in a set of graphs, wherever it lives. */
function valueIn(
  s: { nodes: StudioNode[]; graphData?: Record<string, { nodes: StudioNode[] }>; activeGraphId?: string },
  id: string,
  key: string,
): unknown {
  const stored = Object.entries(s.graphData ?? {})
    .filter(([graphId]) => graphId !== s.activeGraphId)
    .flatMap(([, graph]) => graph.nodes)
  return [...s.nodes, ...stored].find((n) => n.id === id)?.data.properties[key]
}
const live = (id: string, key: string) => valueIn(store(), id, key)
const saved = (id: string, key: string) => valueIn(captureWorkspace(store()), id, key)

async function panicWithPin(id: string, key: string) {
  store().pinProperty(id, key)
  commit()
  store().panic()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  useGraphStore.setState({
    nodes: [node('sc', 'SolidColor', { r: 10, g: 20, b: 30 }), node('out', 'MatrixOutput', { brightness: 200 })],
    edges: [], selectedNodeId: null, clipboard: null,
    activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {},
    trusted: true,
    performanceDeck: { pins: [], scenes: [], midiBindings: [], keyBindings: [] },
    displayDocuments: {},
    panicActive: false,
    panicRestoreValues: null,
  })
  clearStashedGraphHistory()
  useGraphStore.temporal.getState().clear()
})

afterEach(() => vi.useRealTimers())

describe('grouping while PANIC is active', () => {
  it('keeps the grouped node\'s value through Restore and in a save', async () => {
    await panicWithPin('sc', 'r')
    store().createGroup('Fade', ['sc'])
    expect(saved('sc', 'r')).toBe(10)
    expect(live('out', 'brightness')).toBe(0)
    store().restorePanic()
    expect(live('sc', 'r')).toBe(10)
    expect(live('out', 'brightness')).toBe(200)
  })

  it('keeps a pinned speed that moves onto the group multiplier', async () => {
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('pl', 'Plasma', { speed: 0.8 })] }))
    await panicWithPin('pl', 'speed')
    const groupId = store().createGroup('Fade', ['pl'])
    store().restorePanic()
    const multiplier = store().graphData[groupId].nodes.find((n) => n.id.startsWith('groupmul-'))!
    expect(multiplier.data.properties.a).toBe(0.8)
    expect(live('pl', 'speed')).toBe(0.8)
  })

  it('keeps the value of a node brought back out by ungrouping', async () => {
    const groupId = store().createGroup('Fade', ['sc'])
    store().enterGraph(groupId)
    commit()
    await panicWithPin('sc', 'r')
    store().enterGraph(ROOT_GRAPH_ID)
    const group = store().nodes.find((n) => n.data.nodeType === 'Group')!
    expect(store().ungroupNode(group.id)).toBe(true)
    expect(saved('sc', 'r')).toBe(10)
    expect(live('sc', 'r')).toBe(0)
    store().restorePanic()
    expect(live('sc', 'r')).toBe(10)
  })

  it('keeps a pinned speed folded back from a multiplier by ungrouping', async () => {
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('pl', 'Plasma', { speed: 0.8 })] }))
    await panicWithPin('pl', 'speed')
    store().createGroup('Fade', ['pl'])
    commit()
    store().ungroupNode(store().nodes.find((n) => n.data.nodeType === 'Group')!.id)
    expect(saved('pl', 'speed')).toBe(0.8)
    store().restorePanic()
    expect(live('pl', 'speed')).toBe(0.8)
  })
})

describe('deleting while PANIC is active', () => {
  it('restores cleanly, and undo brings the node back with its own value', async () => {
    await panicWithPin('sc', 'r')
    store().deleteNode('sc')
    commit()
    store().restorePanic()
    await settle()
    expect(live('sc', 'r')).toBeUndefined()
    expect(live('out', 'brightness')).toBe(200)
    useGraphStore.temporal.getState().undo()
    expect(live('sc', 'r')).toBe(10)
    expect(live('out', 'brightness')).toBe(200)
  })
})

describe('copying while PANIC is active', () => {
  const copies = () => store().nodes.filter((n) => n.data.nodeType === 'SolidColor' && n.id !== 'sc')

  it('gives a duplicate the real value', async () => {
    await panicWithPin('sc', 'r')
    store().duplicateNode('sc')
    expect(copies().map((n) => n.data.properties.r)).toEqual([10])
    expect(live('sc', 'r')).toBe(0)
  })

  it('gives a duplicated selection the real value', async () => {
    await panicWithPin('sc', 'r')
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: n.id === 'sc' })) }))
    store().duplicateSelection()
    expect(copies().map((n) => n.data.properties.r)).toEqual([10])
  })

  it('pastes the real value, from Copy and from Copy selection', async () => {
    await panicWithPin('sc', 'r')
    store().copyNode('sc')
    store().pasteNode({ x: 0, y: 0 })
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: n.id === 'sc' })) }))
    store().copySelection()
    store().pasteNode({ x: 0, y: 0 })
    expect(copies().map((n) => n.data.properties.r)).toEqual([10, 10])
  })
})

describe('switching graph while PANIC is active', () => {
  it('saves and restores the real values from inside a group and back', async () => {
    const groupId = store().createGroup('Fade', ['sc'])
    commit()
    store().enterGraph(groupId)
    await panicWithPin('sc', 'r')
    store().enterGraph(ROOT_GRAPH_ID)
    expect(saved('sc', 'r')).toBe(10)
    expect(saved('out', 'brightness')).toBe(200)
    store().enterGraph(groupId)
    store().restorePanic()
    expect(live('sc', 'r')).toBe(10)
    store().enterGraph(ROOT_GRAPH_ID)
    expect(live('out', 'brightness')).toBe(200)
  })
})

describe('editing and sharing while PANIC is active', () => {
  it('keeps an inspector edit to a blacked-out property through Restore', async () => {
    await panicWithPin('sc', 'r')
    store().updateNodeProperty('sc', 'r', 77)
    expect(live('sc', 'r')).toBe(0)
    expect(saved('sc', 'r')).toBe(77)
    store().restorePanic()
    expect(live('sc', 'r')).toBe(77)
  })

  it('leaves an edit to any other property alone', async () => {
    await panicWithPin('sc', 'r')
    store().updateNodeProperties('sc', { r: 5, g: 99 })
    expect(live('sc', 'g')).toBe(99)
    expect(live('sc', 'r')).toBe(0)
    store().restorePanic()
    expect(live('sc', 'r')).toBe(5)
    expect(live('sc', 'g')).toBe(99)
  })

  it('holds an edit to a root part made while a group is open', () => {
    useGraphStore.setState({ nodes: [...store().nodes, node('board', 'Board', { brightness: 90 })] })
    store().createGroup('Fade', ['sc'])
    const group = store().nodes.find((n) => n.data.nodeType === 'Group')!
    const brightness = () => rootGraphNodes(store()).find((n) => n.id === 'board')!.data.properties.brightness
    store().enterGraph((group.data.properties as { groupId: string }).groupId)
    store().panic()
    store().updateNodeProperty('board', 'brightness', 200)
    expect(brightness()).toBe(0)
    store().restorePanic()
    expect(brightness()).toBe(200)
  })

  it('saves a group to the library with its own values, not the blackout', async () => {
    const { saveGroupToLibrary, usePatternLibrary } = await import('../patterns/patternLibrary')
    store().createGroup('Fade', ['sc'])
    const group = store().nodes.find((n) => n.data.nodeType === 'Group')!
    const groupId = (group.data.properties as { groupId: string }).groupId
    store().enterGraph(groupId)
    await panicWithPin('sc', 'r')
    expect(live('sc', 'r')).toBe(0)
    store().enterGraph(ROOT_GRAPH_ID)
    saveGroupToLibrary(group.id)
    const pattern = usePatternLibrary.getState().patterns.find((entry) => entry.name === 'Fade')!
    expect(pattern.subgraph.nodes.find((n) => n.id === 'sc')?.data.properties.r).toBe(10)
  })
})
