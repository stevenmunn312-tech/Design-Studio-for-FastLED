// @vitest-environment jsdom
/*
 * Page designs belong to the main graph: grouping, pasting into a group and
 * shared patterns leave them there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROOT_GRAPH_ID, useGraphStore, type GraphContent, type StudioEdge, type StudioNode,
} from '../graphStore'
import { createGroupFromSelection } from '../../components/Canvas/groupStatus'
import { withoutPhoneDesign } from '../displayNodeSync'
import { createDisplayDocument } from '../displays/displayEditor'
import { bundledPatternFromLibrary, parseLibraryBundle } from '../library/libraryBundle'
import { shareablePattern } from '../library/shareableContent'
import { NODE_LIBRARY, libraryDefaults } from '../nodeLibrary'
import { saveGroupToLibrary, usePatternLibrary, withRegisteredGroups, type SavedPattern } from '../patterns/patternLibrary'
import { useUiStore } from '../uiStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

const groupRef = (id: string, groupId: string): StudioNode => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'G', nodeType: 'Group', category: 'composite', properties: { groupId }, inputs: [], outputs: [] },
}) as StudioNode

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({
  id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle, type: 'glowEdge',
}) as StudioEdge

const LEVEL = { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.01 } }
const ON = { id: 'on', type: 'Toggle', label: 'On', properties: {} }

const store = () => useGraphStore.getState()
const nodeOf = (id: string) => store().nodes.find((entry) => entry.id === id)!
const documents = () => store().displayDocuments
const settle = () => vi.advanceTimersByTime(500)
/** The open graph's node ids, without the Board a loaded workspace gains. */
const ids = () => store().nodes.map((entry) => entry.id).filter((id) => id !== 'board-root')
const copies = () => store().nodes.filter((entry) => entry.data.nodeType === 'WebRemoteInput' && entry.id !== 'r')

function load(nodes: StudioNode[], edges: StudioEdge[] = [], displayDocuments = {}) {
  store().loadGraph(nodes, edges, { displayDocuments } as never)
  useGraphStore.temporal.getState().clear()
}

/** A remote driving the Gamma a SolidColor feeds. */
const loadScene = () => load(
  [node('r', 'WebRemoteInput', { controls: [LEVEL, ON] }), node('s', 'SolidColor'), node('correct', 'Gamma')],
  [edge('s', 'frame', 'correct', 'frame'), edge('r', 'remote:level', 'correct', 'gamma')],
)
const design = () => { store().createPhoneDesign('r'); settle() }

/** Open an empty group, as `enterGraph` does, without its debounced history. */
function openGroup() {
  const s = store()
  useGraphStore.setState({
    activeGraphId: 'g',
    graphs: { ...s.graphs, g: { id: 'g', name: 'G' } },
    graphData: { ...s.graphData, [ROOT_GRAPH_ID]: { nodes: s.nodes, edges: s.edges } },
    nodes: [],
    edges: [],
  })
}

/** A remote as a newer version or a hand-made file could hold it. */
function liveRemote(id: string): StudioNode {
  const remote = node(id, 'WebRemoteInput', {
    controls: [LEVEL], displayId: 'elsewhere', phoneLive: [{ id: 'name' }], widgetSources: { name: 'title' },
  })
  return { ...remote, data: { ...remote.data, inputs: [{ id: 'widget:name:value', label: 'Name', dataType: 'string' }] } }
}
const liveContent = (): GraphContent => ({
  nodes: [node('t', 'SolidColor'), liveRemote('r')],
  edges: [edge('t', 'frame', 'r', 'widget:name:value'), edge('r', 'remote:level', 't', 'brightness')],
})

const saved = (subgraph: GraphContent, groups?: Record<string, GraphContent>): SavedPattern => ({
  id: 'p', name: 'Shared', createdAt: 1, inputs: [], outputs: [], subgraph, ...(groups ? { groups } : {}),
})

function expectPlain(content: GraphContent) {
  const remote = content.nodes.find((entry) => entry.data.nodeType === 'WebRemoteInput')!
  for (const key of ['displayId', 'phoneLive', 'widgetSources']) expect(remote.data.properties).not.toHaveProperty(key)
  expect(remote.data.properties.controls).toMatchObject([{ id: 'level' }])
  expect(content.edges.map((entry) => entry.targetHandle)).not.toContain('widget:name:value')
  expect(content.edges.map((entry) => entry.sourceHandle)).toContain('remote:level')
}

beforeEach(() => {
  vi.useFakeTimers()
  useGraphStore.setState({
    activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {}, clipboard: null,
  })
  useUiStore.setState({ statusText: '' })
  loadScene()
})

afterEach(() => {
  settle()
  vi.useRealTimers()
})

describe('grouping a selection with a Web Remote', () => {
  it('leaves a designed remote in the main graph, and one undo restores everything', () => {
    design()
    const before = structuredClone({
      nodes: store().nodes, edges: store().edges, graphData: store().graphData, documents: documents(),
    })
    const groupId = store().createGroup('G', ['r', 's', 'correct'])
    const group = `groupnode-${groupId}`
    expect(ids()).toEqual(['r', group])
    expect(store().graphData[groupId].nodes.map((entry) => entry.data.nodeType))
      .toEqual(['SolidColor', 'Gamma', 'GroupInput', 'GroupOutput'])
    expect(store().edges).toMatchObject([
      { source: 'r', sourceHandle: 'remote:level', target: group, targetHandle: 'param0' },
    ])
    expect(store().graphData[groupId].edges.find((entry) => entry.target === 'correct' && entry.targetHandle === 'gamma'))
      .toBeDefined()
    expect(documents()).toEqual(before.documents)

    settle()
    useGraphStore.temporal.getState().undo()
    expect({ nodes: store().nodes, edges: store().edges, graphData: store().graphData, documents: documents() })
      .toEqual(before)
  })

  it('still groups a remote with no design', () => {
    const groupId = store().createGroup('G', ['r', 's', 'correct'])
    expect(ids()).toEqual([`groupnode-${groupId}`])
    expect(store().graphData[groupId].nodes.map((entry) => entry.id)).toContain('r')
  })

  it('changes nothing for a selection of designed remotes alone, and says why', async () => {
    design()
    const { nodes, edges, graphData } = store()
    store().createGroup('G', ['r'])
    expect([store().nodes, store().edges, store().graphData]).toEqual([nodes, edges, graphData])
    await createGroupFromSelection('G', ['r'], { saveToLibrary: true } as never)
    expect(store().nodes).toBe(nodes)
    expect(useUiStore.getState().statusText).toMatch(/^Nothing to group: Web Remote .*page design/)
  })

  it('reports a designed remote as left out, not as grouped', async () => {
    design()
    await createGroupFromSelection('G', ['r', 's', 'correct'], { saveToLibrary: false } as never)
    expect(useUiStore.getState().statusText).toMatch(/^Grouped 2 nodes .*Left out Web Remote: .*page design/)
  })

  it('saves a group made from it without the remote', () => {
    design()
    const groupId = store().createGroup('G', ['r', 's', 'correct'])
    usePatternLibrary.setState({ patterns: [] })
    expect(saveGroupToLibrary(`groupnode-${groupId}`)).not.toBeNull()
    expect(usePatternLibrary.getState().patterns[0].subgraph.nodes.map((entry) => entry.data.nodeType))
      .not.toContain('WebRemoteInput')
  })

  it('saves a group that holds a designed remote without its design or live inputs', () => {
    useGraphStore.setState({
      graphData: { g: liveContent() },
      nodes: [groupRef('grp', 'g')],
      edges: [],
    })
    usePatternLibrary.setState({ patterns: [] })
    saveGroupToLibrary('grp')
    expectPlain(usePatternLibrary.getState().patterns[0].subgraph)
  })
})

describe('copying a designed remote', () => {
  /** Seven panels, so the project has all eight designs. */
  function fillDesigns() {
    const ids = Array.from({ length: 7 }, (_, i) => `d${i}`)
    useGraphStore.setState((s) => ({
      nodes: [...s.nodes, ...ids.map((id) => node(id, 'TransportDisplay', { displayId: id }))],
      displayDocuments: {
        ...s.displayDocuments,
        ...Object.fromEntries(ids.map((id) => [id, createDisplayDocument(id, 240, 320)])),
      },
    }))
  }

  it.each([['with room for another page', false], ['with no room for another page', true]])(
    'pastes into a group with its controls and no design, %s',
    async (_name, full) => {
      design()
      if (full) fillDesigns()
      const held = documents()
      store().copyNode('r')
      openGroup()
      const setStatus = vi.spyOn(useUiStore.getState(), 'setStatus')
      store().pasteNode({ x: 0, y: 0 })
      await Promise.resolve()
      const [copy] = copies()
      expect(copy.data.properties.controls).toEqual(
        store().graphData[ROOT_GRAPH_ID].nodes.find((entry) => entry.id === 'r')!.data.properties.controls)
      expect(copy.data.properties).not.toHaveProperty('displayId')
      expect((copy.data.outputs as { id: string }[]).map((port) => port.id)).toContain('remote:level')
      expect(documents()).toEqual(held)
      expect(setStatus).not.toHaveBeenCalled()
      setStatus.mockRestore()
    },
  )

  it('pastes into a group without live inputs or their wires', () => {
    useGraphStore.setState({ clipboard: { ...liveContent(), fromUntrusted: false } })
    openGroup()
    store().pasteNode({ x: 0, y: 0 })
    expect(copies()[0].data.inputs).toEqual([])
    expectPlain({ nodes: store().nodes, edges: store().edges })
  })

  it('copies in the main graph with its own design', () => {
    design()
    store().copyNode('r')
    store().pasteNode({ x: 200, y: 0 })
    const [copy] = copies()
    expect(copy.data.properties.displayId).toBe(copy.id)
    expect(documents()[copy.id]).toEqual({ ...documents().r, displayId: copy.id })
  })
})

describe('withoutPhoneDesign', () => {
  it('drops the design and live inputs, restores the library inputs and leaves the node alone', () => {
    const remote = liveRemote('r')
    const held = structuredClone(remote)
    const plain = withoutPhoneDesign(remote)
    expect(plain.data.inputs).toEqual([])
    expect(Object.keys(plain.data.properties).sort()).toEqual(['controls', 'title'])
    expect(remote).toEqual(held)
  })

  it('returns a list remote and other nodes untouched', () => {
    for (const entry of [node('r', 'WebRemoteInput'), node('t', 'TransportDisplay', { displayId: 't' })]) {
      expect(withoutPhoneDesign(entry)).toBe(entry)
    }
  })
})

describe('shared patterns', () => {
  it('leave displayId out and keep the controls, without changing the project', () => {
    design()
    const held = nodeOf('r')
    const copy = structuredClone(held)
    const { subgraph } = shareablePattern({ nodes: store().nodes, edges: store().edges }, {})
    const shared = subgraph.nodes.find((entry) => entry.id === 'r')!
    expect(shared.data.properties).not.toHaveProperty('displayId')
    expect(shared.data.properties.controls).toEqual(held.data.properties.controls)
    expect(nodeOf('r')).toBe(held)
    expect(held).toEqual(copy)
  })

  it('leave live inputs out, in the pattern and in its groups', () => {
    const shared = shareablePattern(
      { nodes: [...liveContent().nodes, groupRef('grp', 'g')], edges: liveContent().edges },
      { g: liveContent() },
    )
    expectPlain(shared.subgraph)
    expectPlain(shared.groups.g)
  })

  it('leave them out of an exported library pattern', () => {
    const bundled = bundledPatternFromLibrary(saved(liveContent()), {})
    expectPlain(bundled.subgraph)
  })

  it('arrive without them from a file that carries them', () => {
    const parsed = parseLibraryBundle(JSON.stringify({
      kind: 'fastled-library',
      version: 1,
      patterns: [saved(
        { nodes: [...liveContent().nodes, groupRef('grp', 'g')], edges: liveContent().edges },
        { g: liveContent() },
      )],
    }))
    const { bundle } = parsed as Extract<typeof parsed, { bundle: unknown }>
    const [pattern] = bundle.patterns!
    expectPlain(pattern.subgraph)
    expectPlain(pattern.groups!.g)
  })

  it.each([
    ['dropped on the canvas', (pattern: SavedPattern) => store().instantiatePattern(pattern, { x: 0, y: 0 })],
    ['made into a collection', (pattern: SavedPattern) => store().createCollectionFromPatterns([pattern], { x: 0, y: 0 })],
    ['added to a collection', (pattern: SavedPattern) => {
      store().createCollectionFromPatterns([saved({ nodes: [], edges: [] })], { x: 0, y: 0 })
      store().addPatternToCollection(store().nodes.at(-1)!.id, pattern)
    }],
    ['added to a collection with others', (pattern: SavedPattern) => {
      store().createCollectionFromPatterns([saved({ nodes: [], edges: [] })], { x: 0, y: 0 })
      store().addPatternsToCollection(store().nodes.at(-1)!.id, [pattern])
    }],
    ['used to update a collection', (pattern: SavedPattern) => {
      store().createCollectionFromPatterns([saved({ nodes: [], edges: [] })], { x: 0, y: 0 })
      const collection = store().nodes.at(-1)!
      const [groupId] = collection.data.properties.patternIds as string[]
      store().updateCollectionPatternFromLibrary(collection.id, groupId, pattern)
    }],
  ])('put no design or live inputs into a group when %s', (_how, place) => {
    useGraphStore.setState({ graphData: {} })
    place(withRegisteredGroups(saved(liveContent(), { inner: liveContent() })))
    const placed = Object.values(store().graphData).filter((content) => content.nodes.length > 0)
    expect(placed).toHaveLength(2)
    for (const content of placed) expectPlain(content)
  })
})
