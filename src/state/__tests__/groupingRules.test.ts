import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearStashedGraphHistory, enterDisplayHistoryScope, leaveDisplayHistoryScope, rootGraphNodes,
  ROOT_GRAPH_ID, useGraphStore, type StudioEdge, type StudioNode,
} from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import { useUiStore } from '../uiStore'

const store = () => useGraphStore.getState()
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))
/** Longer than the history debounce, so the last edit is its own step. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 450))

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def.category,
      properties: { ...def.defaultProperties, ...properties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

const wire = (source: string, target: string) => ({
  id: `${source}-${target}`, source, sourceHandle: 'frame', target, targetHandle: 'frame',
}) as StudioEdge

const types = () => store().nodes.map((entry) => entry.data.nodeType)

beforeEach(async () => {
  useGraphStore.setState({ clipboard: null })
  useUiStore.setState({ statusText: '' })
  store().loadGraph([], [])
  clearStashedGraphHistory()
  await tick()
})

describe('grouping nodes with others between them', () => {
  const chain = () => store().loadGraph(
    [node('s', 'SolidColor'), node('a', 'Mirror'), node('b', 'Mirror'), node('c', 'Mirror'), node('o', 'MatrixOutput')],
    [wire('s', 'a'), wire('a', 'b'), wire('b', 'c'), wire('c', 'o')],
  )

  it('is refused, changing nothing and saying why', async () => {
    chain()
    const { nodes, edges, graphData } = store()
    expect(store().createGroup('G', ['a', 'c'])).toBe('')
    expect(store().nodes).toBe(nodes)
    expect(store().edges).toBe(edges)
    expect(store().graphData).toBe(graphData)
    await tick()
    expect(useUiStore.getState().statusText).toContain('nodes in between')
  })

  it('goes ahead once the nodes between are selected too', () => {
    chain()
    expect(store().createGroup('G', ['a', 'b', 'c'])).not.toBe('')
    expect(types()).toContain('Group')
  })
})

describe('the ports of an open group', () => {
  async function openGroup() {
    store().loadGraph(
      [node('s', 'SolidColor'), node('a', 'Mirror'), node('o', 'MatrixOutput')],
      [wire('s', 'a'), wire('a', 'o')],
    )
    store().enterGraph(store().createGroup('G', ['s', 'a']))
    await tick()
    store().addGroupInput()
    store().selectAllNodes()
  }
  const ports = () => types().filter((type) => type === 'GroupInput' || type === 'GroupOutput').sort()

  it('stay where they are when everything inside is grouped', async () => {
    await openGroup()
    const inner = store().createGroup('Inner', store().nodes.map((entry) => entry.id))
    expect(ports()).toEqual(['GroupInput', 'GroupOutput'])
    expect(types()).not.toContain('SolidColor')
    expect(store().graphData[inner].nodes.filter((entry) => entry.data.nodeType === 'GroupOutput')).toHaveLength(1)
  })

  it('are never duplicated or pasted', async () => {
    await openGroup()
    store().duplicateSelection()
    store().selectAllNodes()
    store().copySelection()
    store().pasteNode({ x: 0, y: 0 })
    store().duplicateNode(store().nodes.find((entry) => entry.data.nodeType === 'GroupOutput')!.id)
    expect(ports()).toEqual(['GroupInput', 'GroupOutput'])
    expect(types().filter((type) => type === 'SolidColor')).toHaveLength(4)
  })
})

describe('undoing the removal of a group after visiting elsewhere', () => {
  const away = {
    'another group': async (other: string) => {
      store().enterGraph(other)
      await tick()
      store().enterGraph(ROOT_GRAPH_ID)
      await tick()
    },
    'the screen designer': async () => {
      enterDisplayHistoryScope('screen')
      leaveDisplayHistoryScope('screen')
      await tick()
    },
  }

  for (const [place, visit] of Object.entries(away)) {
    for (const action of ['ungroup', 'clearCollection'] as const) {
      it(`${action}, then ${place}, brings the group's contents back`, async () => {
        store().loadGraph([node('s', 'SolidColor'), node('s2', 'SolidColor')], [])
        await tick()
        const other = store().createGroup('Other', ['s2'])
        await settle()
        const groupId = store().createGroup('Mine', ['s'])
        await settle()
        const groupNode = store().nodes.find((entry) => entry.data.properties.groupId === groupId)!
        if (action === 'ungroup') {
          store().ungroupNode(groupNode.id)
        } else {
          store().addNode(node('col', 'PatternCollection', { patternIds: [] }))
          await settle()
          store().addToCollection('col', groupNode.id)
          await settle()
          store().clearCollection('col')
        }
        await settle()
        expect(store().graphData[groupId]).toBeUndefined()
        await visit(other)
        useGraphStore.temporal.getState().undo()
        await tick()
        const refs = rootGraphNodes(store()).flatMap((entry) => (
          [entry.data.properties.groupId, ...((entry.data.properties.patternIds as string[]) ?? [])]))
        expect(refs).toContain(groupId)
        expect(store().graphData[groupId].nodes.map((entry) => entry.data.nodeType)).toContain('SolidColor')
        expect(store().graphs[groupId].name).toBe('Mine')
      })
    }
  }
})

describe('loading a damaged music library', () => {
  it('leaves the bad entries out and finishes the load', () => {
    expect(() => store().loadGraph([node('s', 'SolidColor')], [], { musicLibrary: [null] as never })).not.toThrow()
    expect(types()).toContain('SolidColor')
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
  })
})
