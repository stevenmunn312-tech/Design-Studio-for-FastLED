// @vitest-environment jsdom
import { buildGraphDiagnostics } from '../../utils/validateGraph'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useGraphStore, getGroupRegistry, matrixTileLayout, ROOT_GRAPH_ID, canAddNodeType, clearStashedGraphHistory, enterDisplayHistoryScope, leaveDisplayHistoryScope, reachableGroupRegistry, rootGraphNodes } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import { evaluateGraph } from '../graphEvaluator'
import type { StudioNode, StudioEdge } from '../graphStore'
import { useUiStore } from '../uiStore'
import { captureWorkspace } from '../workspacePersistence'
import { clearPatternContentTrustForTests, reloadKnownContentForTests } from '../patterns/patternTrust'
import { useNodeDefaults } from '../nodeDefaults'
import { STARTER_TEMPLATES, buildBoardAwareStarter } from '../patterns/starterTemplates'
import { addDisplayWidget, createDisplayDocument, removeDisplayWidget, updateDisplayWidget } from '../displays/displayEditor'
import { applyDisplayTemplate } from '../displays/displayTemplates'
import {
  displayDocumentPorts,
  TOUCH_CONTROL_ADD_DATA_TYPE,
  TOUCH_CONTROL_ADD_HANDLE,
  TOUCH_CONTROL_ADD_LABEL,
} from '../displays/displayRegistry'

// ── Helpers ───────────────────────────────────────────────────────────────────

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

function edge(id: string, source: string, sh: string, target: string, th: string): StudioEdge {
  return { id, source, target, sourceHandle: sh, targetHandle: th } as unknown as StudioEdge
}

function reset(nodes: StudioNode[] = [], edges: StudioEdge[] = []) {
  useGraphStore.setState({
    nodes, edges, selectedNodeId: null, clipboard: null,
    activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {},
    buildProfile: undefined,
    trusted: true,
    performanceDeck: { pins: [], scenes: [], midiBindings: [], keyBindings: [] },
    displayDocuments: {},
    panicActive: false,
    panicRestoreValues: null,
  })
  useUiStore.setState({ fitViewRequest: { nonce: 0 } })
  // Per-graph stashes outlive a bare setState, so drop them between tests the
  // way a real workspace load would.
  clearStashedGraphHistory()
}

// ── Tests ─────────────────────────────────────────────────────────────────────

/**
 * The Touch node's trailing socket, present whenever it has a screen design to
 * put a control on. Named here so these expectations read as "the widget ports
 * plus the invitation" rather than spelling it out four times.
 */
const ADD_CONTROL_PORT = {
  id: TOUCH_CONTROL_ADD_HANDLE,
  label: TOUCH_CONTROL_ADD_LABEL,
  dataType: TOUCH_CONTROL_ADD_DATA_TYPE,
}

describe('graphStore — grouping', () => {
  beforeEach(() => reset())

  it('createGroup moves selected nodes into a group and leaves a Group node', () => {
    reset(
      [node('sc', 'SolidColor', { r: 0, g: 0, b: 255 }), node('bm', 'BrightnessMod'), node('out', 'MatrixOutput')],
      [edge('e1', 'sc', 'frame', 'bm', 'frame'), edge('e2', 'bm', 'frame', 'out', 'frame')],
    )
    const gid = useGraphStore.getState().createGroup('Fade', ['sc', 'bm'])
    const s = useGraphStore.getState()

    // Root no longer holds the selected nodes, but gains a Group node.
    expect(s.nodes.find((n) => n.id === 'sc')).toBeUndefined()
    expect(s.nodes.find((n) => n.id === 'bm')).toBeUndefined()
    const groupNode = s.nodes.find((n) => n.data.nodeType === 'Group')!
    expect(groupNode).toBeTruthy()
    expect(groupNode.data.properties.groupId).toBe(gid)

    // The group's subgraph holds the originals + an auto-added GroupOutput.
    expect(s.graphData[gid].nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['sc', 'bm']))
    expect(s.graphData[gid].nodes.some((n) => n.data.nodeType === 'GroupOutput')).toBe(true)

    // The external consumer is rewired from bm to the Group node.
    expect(s.edges.some((e) => e.source === groupNode.id && e.target === 'out')).toBe(true)
  })

  it('getGroupRegistry exposes created groups', () => {
    reset([node('sc', 'SolidColor', { r: 0, g: 255, b: 0 })], [])
    const gid = useGraphStore.getState().createGroup('Solid', ['sc'])
    const reg = getGroupRegistry()
    expect(reg[gid]).toBeTruthy()
    expect(reg[gid].nodes.some((n) => n.data.nodeType === 'GroupOutput')).toBe(true)
  })

  it('addNode with centreOnDrop lifts the node by half its measured height', () => {
    reset()
    const n = node('bd', 'BeatDetect')
    n.position = { x: 40, y: 200 }
    useGraphStore.getState().addNode(n, true)
    // Before measurement, the node stays where it was dropped (top-left at y).
    expect(useGraphStore.getState().nodes.find((x) => x.id === 'bd')!.position.y).toBe(200)
    // React Flow measures the node → dimensions change carries its real height.
    useGraphStore.getState().onNodesChange([
      { id: 'bd', type: 'dimensions', dimensions: { width: 180, height: 140 }, setAttributes: true },
    ])
    // It settles centred on the drop point: y = 200 - 140/2.
    expect(useGraphStore.getState().nodes.find((x) => x.id === 'bd')!.position.y).toBe(130)
  })

  it('addNode without centreOnDrop leaves the node at its dropped position', () => {
    reset()
    const n = node('bd', 'BeatDetect')
    n.position = { x: 40, y: 200 }
    useGraphStore.getState().addNode(n)
    useGraphStore.getState().onNodesChange([
      { id: 'bd', type: 'dimensions', dimensions: { width: 180, height: 140 }, setAttributes: true },
    ])
    expect(useGraphStore.getState().nodes.find((x) => x.id === 'bd')!.position.y).toBe(200)
  })

  it('addNode selects the new node so dim mode focuses it', () => {
    reset([{ ...node('old', 'Noise'), selected: true }])
    useGraphStore.getState().selectNode('old')

    useGraphStore.getState().addNode(node('added', 'SolidColor'))

    const s = useGraphStore.getState()
    expect(s.selectedNodeId).toBe('added')
    expect(s.nodes.find((n) => n.id === 'added')!.selected).toBe(true)
    expect(s.nodes.find((n) => n.id === 'old')!.selected).toBe(false)
  })

  it('duplicateNode selects the duplicate so it stays visible above dimmed nodes', () => {
    reset([{ ...node('first', 'SolidColor'), selected: true }])
    useGraphStore.getState().selectNode('first')

    useGraphStore.getState().duplicateNode('first')

    const s = useGraphStore.getState()
    const duplicate = s.nodes.find((n) => n.id !== 'first')!
    expect(s.selectedNodeId).toBe(duplicate.id)
    expect(duplicate.selected).toBe(true)
    expect(s.nodes.find((n) => n.id === 'first')!.selected).toBe(false)
  })

  it('pasteNode focuses the pasted copy for signal-path dimming', () => {
    reset([{ ...node('source', 'SolidColor'), selected: true }])
    useGraphStore.getState().selectNode('source')
    useGraphStore.getState().copyNode('source')
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })

    const s = useGraphStore.getState()
    const pasted = s.nodes.find((n) => n.id !== 'source')!
    expect(s.selectedNodeId).toBe(pasted.id)
    expect(pasted.selected).toBe(true)
  })

  it('clears a stale selectedNodeId when React Flow removes the selected node', () => {
    reset([node('a', 'SolidColor'), node('b', 'Noise')])
    useGraphStore.getState().selectNode('a')

    useGraphStore.getState().onNodesChange([
      { id: 'a', type: 'remove' },
    ])

    const s = useGraphStore.getState()
    expect(s.nodes.map((n) => n.id)).toEqual(['b'])
    expect(s.selectedNodeId).toBeNull()
  })

  it('allows only one MicInput node on the canvas', () => {
    const nodeType = 'MicInput'
    reset([node('existing', nodeType)])
    useGraphStore.getState().addNode(node('added', nodeType))
    useGraphStore.getState().duplicateNode('existing')
    useGraphStore.getState().copyNode('existing')
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })

    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === nodeType)).toHaveLength(1)
  })

  it('allows multiple MatrixOutput routes on the canvas', () => {
    reset([node('existing', 'MatrixOutput')])
    useGraphStore.getState().addNode(node('added', 'MatrixOutput'))
    useGraphStore.getState().duplicateNode('existing')
    useGraphStore.getState().copyNode('existing')
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })

    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'MatrixOutput')).toHaveLength(4)
  })

  it('copySelection + pasteNode duplicates a multi-node selection with its internal wiring', () => {
    reset(
      [
        { ...node('sc', 'SolidColor'), position: { x: 0, y: 0 }, selected: true },
        { ...node('bm', 'BrightnessMod'), position: { x: 200, y: 0 }, selected: true },
        { ...node('out', 'MatrixOutput'), position: { x: 400, y: 0 }, selected: false },
      ],
      [
        edge('e1', 'sc', 'frame', 'bm', 'frame'),
        edge('e2', 'bm', 'frame', 'out', 'frame'),
      ],
    )
    useGraphStore.getState().copySelection()
    expect(useGraphStore.getState().clipboard!.nodes).toHaveLength(2)
    expect(useGraphStore.getState().clipboard!.edges).toHaveLength(1)

    useGraphStore.getState().pasteNode({ x: 1000, y: 1000 })
    const s = useGraphStore.getState()

    // Originals are untouched; two new nodes were added.
    expect(s.nodes).toHaveLength(5)
    const pastedSc = s.nodes.find((n) => n.data.nodeType === 'SolidColor' && n.id !== 'sc')!
    const pastedBm = s.nodes.find((n) => n.data.nodeType === 'BrightnessMod' && n.id !== 'bm')!
    expect(pastedSc).toBeTruthy()
    expect(pastedBm).toBeTruthy()

    // The internal edge was recreated between the new node ids, not the old ones.
    const pastedEdge = s.edges.find((e) => e.source === pastedSc.id && e.target === pastedBm.id)
    expect(pastedEdge).toBeTruthy()
    // The boundary edge to MatrixOutput was not copied.
    expect(s.edges.some((e) => e.source === pastedBm.id)).toBe(false)

    // The pasted copies are selected and the originals were deselected.
    expect(pastedSc.selected).toBe(true)
    expect(s.nodes.find((n) => n.id === 'sc')!.selected).toBe(false)
  })

  it('still allows multiple ordinary nodes', () => {
    reset([node('first', 'SolidColor')])
    useGraphStore.getState().addNode(node('second', 'SolidColor'))
    useGraphStore.getState().duplicateNode('first')

    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'SolidColor')).toHaveLength(3)
  })

  it('gives each pattern its own ids when several are dropped in one synchronous burst', () => {
    reset()
    const saved = (id: string) => ({
      id, name: id,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node(`inner-${id}`, 'SolidColor')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern)

    // The library's multi-select "Add to canvas" loops instantiatePattern, so
    // every drop shares one Date.now() stamp.
    ;['a', 'b', 'c'].forEach((id, i) =>
      useGraphStore.getState().instantiatePattern(saved(id), { x: i * 24, y: i * 18 }))

    const s = useGraphStore.getState()
    const groupNodes = s.nodes.filter((n) => n.data.nodeType === 'Group')
    const nodeIds = groupNodes.map((n) => n.id)
    const groupIds = groupNodes.map((n) => (n.data.properties as { groupId: string }).groupId)

    expect(groupNodes).toHaveLength(3)
    expect(new Set(nodeIds).size).toBe(3)
    expect(new Set(groupIds).size).toBe(3)
    // Each group keeps its own subgraph rather than clobbering the last one.
    expect(Object.keys(s.graphData).filter((id) => groupIds.includes(id))).toHaveLength(3)
    expect(groupIds.map((id) => s.graphs[id]?.sourcePatternId).sort()).toEqual(['a', 'b', 'c'])
  })

  it('instantiatePattern with centreOnDrop lifts the Group node by half its measured height', () => {
    reset()
    const saved = {
      id: 'p1', name: 'MyPattern',
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern
    useGraphStore.getState().instantiatePattern(saved, { x: 40, y: 300 }, true)
    const gn = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'Group')!
    expect(gn.position.y).toBe(300) // unmeasured: stays at drop point
    useGraphStore.getState().onNodesChange([
      { id: gn.id, type: 'dimensions', dimensions: { width: 180, height: 120 }, setAttributes: true },
    ])
    expect(useGraphStore.getState().nodes.find((n) => n.id === gn.id)!.position.y).toBe(240)
    const groupId = (gn.data.properties as { groupId?: string }).groupId!
    expect(useGraphStore.getState().graphs[groupId]).toMatchObject({
      id: groupId,
      name: 'MyPattern',
      sourcePatternId: 'p1',
    })
  })

  it('createCollectionFromPatterns adds a populated Pattern Collection node', () => {
    reset()
    const saved = [
      {
        id: 'p1',
        name: 'Aurora',
        createdAt: 1,
        inputs: [],
        outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        subgraph: { nodes: [node('a', 'SolidColor'), node('out-a', 'GroupOutput')], edges: [] },
      },
      {
        id: 'p2',
        name: 'Pulse',
        createdAt: 2,
        inputs: [],
        outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
        subgraph: { nodes: [node('b', 'Noise'), node('out-b', 'GroupOutput')], edges: [] },
      },
    ] as import('../patterns/patternLibrary').SavedPattern[]

    useGraphStore.getState().createCollectionFromPatterns(saved, { x: 120, y: 180 }, { patternSections: { stale: ['drop'] } }, true)

    const s = useGraphStore.getState()
    const coll = s.nodes.find((n) => n.data.nodeType === 'PatternCollection')!
    expect(coll).toBeTruthy()
    expect(coll.position).toEqual({ x: 120, y: 180 })
    const props = coll.data.properties as { patternIds: string[]; patternSections: Record<string, string[]> }
    expect(props.patternIds).toHaveLength(2)
    expect(props.patternSections).toEqual({})
    expect(props.patternIds.every((id) => s.graphData[id] && s.graphs[id])).toBe(true)
    expect(props.patternIds.map((id) => s.graphs[id].sourcePatternId)).toEqual(['p1', 'p2'])
    expect(s.graphData[props.patternIds[0]].nodes).not.toBe(saved[0].subgraph.nodes)
  })

  it('removeEdge unplugs a single noodle', () => {
    reset(
      [node('sc', 'SolidColor', {}), node('out', 'MatrixOutput', {})],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().removeEdge('e1')
    expect(useGraphStore.getState().edges).toHaveLength(0)
  })

  it('reconnectNoodle re-routes an edge to a new target', () => {
    reset(
      [node('sc', 'SolidColor', {}), node('inv', 'Invert', {}), node('out', 'MatrixOutput', {})],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    const old = useGraphStore.getState().edges[0]
    // Re-route sc's output from out to inv's frame input.
    useGraphStore.getState().reconnectNoodle(old, {
      source: 'sc', sourceHandle: 'frame', target: 'inv', targetHandle: 'frame',
    })
    const e = useGraphStore.getState().edges
    expect(e).toHaveLength(1)
    expect(e[0].target).toBe('inv')
    expect(e[0].targetHandle).toBe('frame')
  })

  it('onConnect replaces an existing noodle on the same input slot', () => {
    reset(
      [node('a', 'SolidColor', {}), node('b', 'Noise', {}), node('out', 'MatrixOutput', {})],
      [edge('e1', 'a', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().onConnect({
      source: 'b', sourceHandle: 'frame', target: 'out', targetHandle: 'frame',
    })
    const e = useGraphStore.getState().edges
    expect(e).toHaveLength(1)
    expect(e[0].source).toBe('b')
    expect(e[0].target).toBe('out')
    expect(e[0].targetHandle).toBe('frame')
  })


  it('fits a screen design when its panel is rotated', () => {
    reset([
      node('panel', 'TransportDisplay', {
        partId: 'st7789v-xpt2046-touch-240x320',
        tftRotation: '90',
        displayId: 'screen',
      }),
    ])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('screen', 240, 320))

    useGraphStore.getState().updateNodeProperty('panel', 'tftRotation', '0')
    expect(useGraphStore.getState().displayDocuments.screen).toMatchObject({
      designSize: { width: 240, height: 320 },
      orientation: '0',
    })
  })

  it('reconnectNoodle replaces the noodle already occupying the destination input', () => {
    reset(
      [node('a', 'SolidColor', {}), node('b', 'Noise', {}), node('c', 'Image', {}), node('out', 'MatrixOutput', {})],
      [edge('e1', 'a', 'frame', 'out', 'frame'), edge('e2', 'b', 'frame', 'c', 'frame')],
    )
    const moving = useGraphStore.getState().edges.find((e) => e.id === 'e2')!
    useGraphStore.getState().reconnectNoodle(moving, {
      source: 'b', sourceHandle: 'frame', target: 'out', targetHandle: 'frame',
    })
    const e = useGraphStore.getState().edges
    expect(e).toHaveLength(1)
    expect(e[0].source).toBe('b')
    expect(e[0].target).toBe('out')
    expect(e[0].targetHandle).toBe('frame')
  })

  it('createGroup exposes incoming edges as group parameters', () => {
    reset(
      [
        node('c', 'Clamp', { value: 0.5, min: 0, max: 1 }),
        node('sc', 'SolidColor', { r: 255, g: 255, b: 255 }),
        node('bm', 'BrightnessMod'),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e1', 'sc', 'frame', 'bm', 'frame'),
        edge('e2', 'c', 'result', 'bm', 'brightness'),
        edge('e3', 'bm', 'frame', 'out', 'frame'),
      ],
    )
    // Group sc + bm; the Clamp→bm.brightness edge crosses the boundary → param.
    const gid = useGraphStore.getState().createGroup('Dim', ['sc', 'bm'])
    const s = useGraphStore.getState()
    const groupNode = s.nodes.find((n) => n.data.nodeType === 'Group')!
    expect((groupNode.data.inputs as unknown[]).length).toBe(1)
    // The external Clamp now feeds the group's exposed param port.
    expect(s.edges.some((e) => e.source === 'c' && e.target === groupNode.id)).toBe(true)
    // The subgraph gained a GroupInput node carrying that param inward.
    expect(s.graphData[gid].nodes.some((n) => n.data.nodeType === 'GroupInput')).toBe(true)
  })

  it('createGroup shares one input port between selected inputs fed by the same output', () => {
    reset(
      [
        node('audio', 'Audio', { sourceId: 'kind:microphone' }),
        node('f1', 'FFTAnalyzer'), node('f2', 'FFTAnalyzer'), node('f3', 'FFTAnalyzer'),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e1', 'audio', 'audio', 'f1', 'audio'),
        edge('e2', 'audio', 'audio', 'f2', 'audio'),
        edge('e3', 'audio', 'audio', 'f3', 'audio'),
        edge('e4', 'f1', 'bass', 'out', 'brightness'),
      ],
    )
    const gid = useGraphStore.getState().createGroup('Three', ['f1', 'f2', 'f3'])
    const s = useGraphStore.getState()
    const groupNode = s.nodes.find((n) => n.data.nodeType === 'Group')!
    // One port, one cable from Audio, but all three analysers are still fed.
    expect((groupNode.data.inputs as unknown[]).length).toBe(1)
    expect(s.edges.filter((e) => e.source === 'audio' && e.target === groupNode.id)).toHaveLength(1)
    const sub = s.graphData[gid]
    const inputs = sub.nodes.filter((n) => n.data.nodeType === 'GroupInput')
    expect(inputs).toHaveLength(1)
    expect(sub.edges.filter((e) => e.source === inputs[0].id).map((e) => e.target).sort())
      .toEqual(['f1', 'f2', 'f3'])
  })

  it('leaves MatrixOutput and signal sources behind when grouping', () => {
    reset(
      [
        node('mic', 'MicInput'),
        node('audio', 'Audio', { sourceId: 'mic' }),
        node('fft', 'FFTAnalyzer'),
        node('sp', 'SpectrumVisualizer', { style: 'Three Band' }),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e1', 'audio', 'audio', 'fft', 'audio'),
        edge('e2', 'fft', 'bass', 'sp', 'bass'),
        edge('e3', 'sp', 'frame', 'out', 'frame'),
      ],
    )
    // "Select all" then group — the singletons must stay in the parent graph.
    const gid = useGraphStore.getState().createGroup('Spectrum', ['mic', 'audio', 'fft', 'sp', 'out'])
    const s = useGraphStore.getState()

    expect(s.nodes.find((n) => n.id === 'mic')).toBeTruthy()   // source left behind
    expect(s.nodes.find((n) => n.id === 'audio')).toBeTruthy() // capability left behind
    expect(s.nodes.find((n) => n.id === 'out')).toBeTruthy()   // output left behind
    expect(s.nodes.find((n) => n.id === 'fft')).toBeUndefined() // sealed in the group
    const groupNode = s.nodes.find((n) => n.data.nodeType === 'Group')!

    // Audio now feeds the group via an exposed audio param; the group feeds out.
    expect(s.edges.some((e) => e.source === 'audio' && e.target === groupNode.id)).toBe(true)
    expect(s.edges.some((e) => e.source === groupNode.id && e.target === 'out')).toBe(true)
    expect(s.graphData[gid].nodes.some((n) => n.data.nodeType === 'GroupInput')).toBe(true)
  })

  it('leaves every bench part behind when grouping, not just the four once listed', () => {
    // The exclusion set used to be hand-written and named MatrixOutput,
    // MicInput, LineInput and Board only, so grouping a selection containing
    // any other part sealed it inside a pattern group — the one place the
    // root-graph-only invariant says hardware can never live.
    const parts = ['PotInput', 'EncoderInput', 'ButtonBank', 'TouchButtonInput', 'RtcModule',
      'MotionInput', 'LightInput', 'SegmentDisplay', 'InfoDisplay']
    reset([node('sc', 'SolidColor'), ...parts.map((type) => node(type.toLowerCase(), type))])

    const gid = useGraphStore.getState().createGroup('Everything', ['sc', ...parts.map((t) => t.toLowerCase())])
    const s = useGraphStore.getState()

    for (const type of parts) {
      expect(s.nodes.find((n) => n.id === type.toLowerCase())).toBeTruthy()
      expect(s.graphData[gid].nodes.some((n) => n.data.nodeType === type)).toBe(false)
    }
    expect(s.graphData[gid].nodes.some((n) => n.data.nodeType === 'SolidColor')).toBe(true)
  })

  it('refuses to paste a bench part into a pattern group', () => {
    reset([node('sc', 'SolidColor'), node('pot', 'PotInput'), node('oled', 'InfoDisplay')])
    const gid = useGraphStore.getState().createGroup('Blue', ['sc'])

    useGraphStore.setState({ nodes: useGraphStore.getState().nodes.map((n) => ({ ...n, selected: n.id !== `groupnode-${gid}` })) })
    useGraphStore.getState().copySelection()
    useGraphStore.getState().enterGraph(gid)
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })

    const inGroup = useGraphStore.getState().nodes
    expect(inGroup.some((n) => n.data.nodeType === 'PotInput')).toBe(false)
    expect(inGroup.some((n) => n.data.nodeType === 'InfoDisplay')).toBe(false)

    // The same clipboard still pastes in the root graph, where the bench is.
    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })
    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'InfoDisplay')).toHaveLength(2)
  })

  it('refuses to paste a group into its own subgraph, directly or through a nested group', () => {
    reset([node('sc', 'SolidColor')])
    const outer = useGraphStore.getState().createGroup('Blue', ['sc'])
    const groupNodeId = `groupnode-${outer}`
    useGraphStore.setState({ nodes: useGraphStore.getState().nodes.map((n) => ({ ...n, selected: n.id === groupNodeId })) })
    useGraphStore.getState().copySelection()

    useGraphStore.getState().enterGraph(outer)
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })
    expect(useGraphStore.getState().nodes.some((n) => n.data.nodeType === 'Group')).toBe(false)

    // One level down: a group inside the outer one still reaches it.
    const solid = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'SolidColor')!
    const inner = useGraphStore.getState().createGroup('Inner', [solid.id])
    useGraphStore.getState().enterGraph(inner)
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })
    expect(useGraphStore.getState().nodes.some((n) => n.data.nodeType === 'Group')).toBe(false)

    // The root graph still takes the copy.
    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    useGraphStore.getState().pasteNode({ x: 100, y: 100 })
    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'Group')).toHaveLength(2)
  })

  it('keeps an outside wire working: a wired group input cannot take a role, and a role reverts to its own port', () => {
    reset(
      [node('c', 'Clamp', { value: 0.5, min: 0, max: 1 }), node('sc', 'SolidColor'), node('bm', 'BrightnessMod'), node('out', 'MatrixOutput')],
      [
        edge('e1', 'c', 'result', 'bm', 'brightness'),
        edge('e2', 'sc', 'frame', 'bm', 'frame'),
        edge('e3', 'bm', 'frame', 'out', 'frame'),
      ],
    )
    const gid = useGraphStore.getState().createGroup('Dim', ['sc', 'bm'])
    useGraphStore.getState().enterGraph(gid)
    const input = () => useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'GroupInput' && !['speed', 'reactivity', 'palette'].includes(String(n.data.properties.paramId)))!
    const port = String(input().data.properties.paramId)
    const id = input().id

    useGraphStore.getState().setGroupInputRole(id, 'speed')
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)!.data.properties.paramId).toBe(port)

    // Unwired outside, the role takes; clearing it returns the port's own id.
    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    useGraphStore.setState({ edges: useGraphStore.getState().edges.filter((e) => e.source !== 'c') })
    useGraphStore.getState().enterGraph(gid)
    useGraphStore.getState().setGroupInputRole(id, 'speed')
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)!.data.properties.paramId).toBe('speed')
    useGraphStore.getState().setGroupInputRole(id, '')
    const restored = useGraphStore.getState().nodes.find((n) => n.id === id)!.data.properties
    expect(restored.paramId).toBe(port)
    expect(restored.portId).toBeUndefined()
  })


  it('enterGraph swaps the active graph and back', async () => {
    reset([node('sc', 'SolidColor', { r: 0, g: 0, b: 255 })], [])
    const gid = useGraphStore.getState().createGroup('Blue', ['sc'])

    useGraphStore.getState().enterGraph(gid)
    await Promise.resolve()
    let s = useGraphStore.getState()
    expect(s.activeGraphId).toBe(gid)
    expect(s.nodes.some((n) => n.data.nodeType === 'GroupOutput')).toBe(true)
    expect(s.graphData[ROOT_GRAPH_ID]).toBeTruthy()   // root stashed
    expect(useUiStore.getState().fitViewRequest).toEqual({ nonce: 1, nodeIds: undefined })

    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    await Promise.resolve()
    s = useGraphStore.getState()
    expect(s.activeGraphId).toBe(ROOT_GRAPH_ID)
    expect(s.nodes.some((n) => n.data.nodeType === 'Group')).toBe(true)
    expect(useUiStore.getState().fitViewRequest).toEqual({ nonce: 2, nodeIds: undefined })
  })

  it('keeps the parent graph\'s undo history across a round trip into a group', async () => {
    reset([node('sc', 'SolidColor', { r: 0, g: 0, b: 255 })], [])
    const gid = useGraphStore.getState().createGroup('Blue', ['sc'])
    const rootBefore = useGraphStore.getState().nodes
    useGraphStore.temporal.getState().clear()
    useGraphStore.temporal.setState({ pastStates: [{ nodes: rootBefore, edges: [] }], futureStates: [] })

    useGraphStore.getState().enterGraph(gid)
    await Promise.resolve()
    // The group starts with its own (empty) history rather than inheriting the
    // parent's — a parent step must never be applied to a subgraph.
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)

    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    await Promise.resolve()
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)
    expect(useGraphStore.temporal.getState().pastStates[0].nodes).toBe(rootBefore)
  })

  it('restores a group\'s own history when it is re-entered', async () => {
    reset([node('sc', 'SolidColor', { r: 0, g: 0, b: 255 })], [])
    const gid = useGraphStore.getState().createGroup('Blue', ['sc'])
    useGraphStore.temporal.getState().clear()

    useGraphStore.getState().enterGraph(gid)
    await Promise.resolve()
    const insideBefore = useGraphStore.getState().nodes
    useGraphStore.temporal.setState({ pastStates: [{ nodes: insideBefore, edges: [] }], futureStates: [] })

    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    await Promise.resolve()
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)

    useGraphStore.getState().enterGraph(gid)
    await Promise.resolve()
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)
    expect(useGraphStore.temporal.getState().pastStates[0].nodes).toBe(insideBefore)
  })

  it('does not collect a subgraph that only a stashed history step still references', async () => {
    reset([node('a', 'SolidColor', { r: 255, g: 0, b: 0 }), node('b', 'SolidColor', { r: 0, g: 255, b: 0 })], [])
    const groupA = useGraphStore.getState().createGroup('A', ['a'])
    const groupB = useGraphStore.getState().createGroup('B', ['b'])
    const bNodeId = useGraphStore.getState().nodes.find((n) =>
      (n.data.properties as { groupId?: string }).groupId === groupB)!.id

    // A root-level undo step that still holds B's Group node...
    useGraphStore.temporal.setState({
      pastStates: [{ nodes: useGraphStore.getState().nodes, edges: [] }],
      futureStates: [],
    })

    // ...is stashed when we step into A, and B's node is then removed from the
    // parked root graph. The stashed step is B's only remaining reference.
    useGraphStore.getState().enterGraph(groupA)
    await Promise.resolve()
    useGraphStore.setState((s) => ({
      graphData: {
        ...s.graphData,
        [ROOT_GRAPH_ID]: {
          nodes: (s.graphData[ROOT_GRAPH_ID]?.nodes ?? []).filter((n) => n.id !== bNodeId),
          edges: s.graphData[ROOT_GRAPH_ID]?.edges ?? [],
        },
      },
    }))
    useGraphStore.getState().pruneOrphanGraphs()

    expect(useGraphStore.getState().graphData[groupB]).toBeTruthy()
  })

  it('clears stashed group history when a new workspace is loaded', async () => {
    reset([node('sc', 'SolidColor', { r: 0, g: 0, b: 255 })], [])
    const gid = useGraphStore.getState().createGroup('Blue', ['sc'])
    const stale = useGraphStore.getState().nodes
    useGraphStore.temporal.setState({ pastStates: [{ nodes: stale, edges: [] }], futureStates: [] })

    // Root's stack is stashed on the way in.
    useGraphStore.getState().enterGraph(gid)
    await Promise.resolve()

    // A workspace load invalidates every graph's history, stash included.
    useGraphStore.getState().loadGraph([node('fresh', 'SolidColor')], [])
    useGraphStore.temporal.getState().clear()

    // Returning to root must not resurrect the previous workspace's steps.
    useGraphStore.setState({ activeGraphId: gid, graphs: {
      [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
      [gid]: { id: gid, name: 'Blue' },
    } })
    useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
    await Promise.resolve()
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
  })

  it('a grouped pipeline still renders the same frame through evaluateGraph', () => {
    reset(
      [node('sc', 'SolidColor', { r: 0, g: 0, b: 255 }), node('out', 'MatrixOutput')],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().createGroup('Blue', ['sc'])
    const s = useGraphStore.getState()
    const frame = evaluateGraph(s.nodes, s.edges, 0, 4, 4, getGroupRegistry())
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 255 })
  })

  it('ungroupNode restores the grouped nodes, rewires the boundary edges, and drops the wrapper subgraph', () => {
    const clamp = { ...node('c', 'Clamp', { value: 0.5, min: 0, max: 1 }), position: { x: -180, y: 100 } }
    const solid = { ...node('sc', 'SolidColor', { r: 0, g: 0, b: 255 }), position: { x: 20, y: 40 } }
    const mod = { ...node('bm', 'BrightnessMod'), position: { x: 140, y: 120 } }
    const out = { ...node('out', 'MatrixOutput'), position: { x: 620, y: 100 } }
    reset(
      [clamp, solid, mod, out],
      [
        edge('e1', 'sc', 'frame', 'bm', 'frame'),
        edge('e2', 'c', 'result', 'bm', 'brightness'),
        edge('e3', 'bm', 'frame', 'out', 'frame'),
      ],
    )

    const gid = useGraphStore.getState().createGroup('Dim', ['sc', 'bm'])
    const groupId = `groupnode-${gid}`
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((n) => n.id === groupId ? { ...n, position: { x: 300, y: 400 } } : n),
    }))

    expect(useGraphStore.getState().ungroupNode(groupId)).toBe(true)
    const s = useGraphStore.getState()

    expect(s.nodes.some((n) => n.id === groupId)).toBe(false)
    expect(s.graphData[gid]).toBeUndefined()
    expect(s.graphs[gid]).toBeUndefined()
    expect(s.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'sc', sourceHandle: 'frame', target: 'bm', targetHandle: 'frame' }),
      expect.objectContaining({ source: 'c', sourceHandle: 'result', target: 'bm', targetHandle: 'brightness' }),
      expect.objectContaining({ source: 'bm', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }),
    ]))
    expect(s.nodes.find((n) => n.id === 'sc')!.position).toEqual({ x: 240, y: 360 })
    expect(s.nodes.find((n) => n.id === 'bm')!.position).toEqual({ x: 360, y: 440 })
  })

  it('auto-exposes unconnected speed/reactivity ports as show-input roles, multiplied against the original slider value', () => {
    reset([node('n', 'Noise', { speed: 0.5, scale: 0.5, palette: 'rainbow' })], [])
    const gid = useGraphStore.getState().createGroup('Wavy', ['n'])
    const sub = useGraphStore.getState().graphData[gid]

    // One shared "speed" GroupInput was minted, plus a Math(multiply) feeding
    // Noise's speed port — no "energy" role since Noise has no energy port.
    const speedInputs = sub.nodes.filter(
      (n) => n.data.nodeType === 'GroupInput' && (n.data.properties as { paramId?: string }).paramId === 'speed',
    )
    expect(speedInputs).toHaveLength(1)
    expect(sub.nodes.some((n) => n.data.properties?.paramId === 'reactivity')).toBe(false)

    const mul = sub.nodes.find((n) => n.data.nodeType === 'Math')!
    expect(mul).toBeTruthy()
    expect(mul.data.properties.mathOp).toBe('multiply')
    expect(mul.data.properties.a).toBe(0.5)   // the node's own slider value, preserved
    expect(sub.edges.some((e) => e.source === speedInputs[0].id && e.target === mul.id && e.targetHandle === 'b')).toBe(true)
    expect(sub.edges.some((e) => e.source === mul.id && e.target === 'n' && e.targetHandle === 'speed')).toBe(true)

    // Standalone (undriven) behaviour is unchanged: GroupInput resolves to null,
    // the multiplier's `b` falls back to its identity default (1), so speed*1 = speed.
    const frameA = evaluateGraph(sub.nodes, sub.edges.concat(
      [{ id: 'e-out', source: 'n', sourceHandle: 'frame', target: sub.nodes.find((n) => n.data.nodeType === 'GroupOutput')!.id, targetHandle: 'frame' } as StudioEdge],
    ), 5, 4, 4, {})
    expect(frameA).toBeTruthy()
  })

  it('auto-exposes an audio pattern\'s unconnected reactivity port as the reactivity role', () => {
    reset([node('rings', 'BassRings', { bass: 0.5, reactivity: 0.6, speed: 0.5, palette: 'lava' })], [])
    const gid = useGraphStore.getState().createGroup('Rings', ['rings'])
    const sub = useGraphStore.getState().graphData[gid]
    const role = sub.nodes.find((n) => n.data.nodeType === 'GroupInput' && n.data.properties?.paramId === 'reactivity')
    expect(role).toBeTruthy()
    expect(sub.nodes.some((n) => n.data.properties?.paramId === 'energy')).toBe(false)
    const mul = sub.nodes.find((n) => n.data.nodeType === 'Math' && sub.edges.some((e) => e.source === n.id && e.targetHandle === 'reactivity'))!
    expect(mul.data.properties.a).toBe(0.6)
    expect(sub.edges.some((e) => e.source === role!.id && e.target === mul.id && e.targetHandle === 'b')).toBe(true)
  })

  it('leaves an already-wired speed port alone instead of auto-exposing it', () => {
    reset(
      [node('wave', 'Sin'), node('n', 'Noise', { speed: 0.5, scale: 0.5, palette: 'rainbow' })],
      [edge('e1', 'wave', 'result', 'n', 'speed')],
    )
    const gid = useGraphStore.getState().createGroup('Wavy', ['wave', 'n'])
    const sub = useGraphStore.getState().graphData[gid]
    expect(sub.nodes.some((n) => n.data.nodeType === 'GroupInput')).toBe(false)
    expect(sub.nodes.some((n) => n.data.nodeType === 'Math')).toBe(false)
    // The original wire from Sin into Noise's speed port survives untouched.
    expect(sub.edges.some((e) => e.source === 'wave' && e.sourceHandle === 'result' && e.target === 'n' && e.targetHandle === 'speed')).toBe(true)
  })

  it('exposes an opted-in palette as a shared show-input role, replacing (not multiplying) the palette', () => {
    reset([node('n', 'Noise', { speed: 0.5, scale: 0.5, palette: 'rainbow' })], [])
    const gid = useGraphStore.getState().createGroup('Wavy', ['n'], { exposePaletteNodeIds: ['n'] })
    const sub = useGraphStore.getState().graphData[gid]
    const paletteInput = sub.nodes.find(
      (n) => n.data.nodeType === 'GroupInput' && (n.data.properties as { paramId?: string }).paramId === 'palette',
    )
    expect(paletteInput).toBeTruthy()
    expect((paletteInput!.data.outputs as { dataType?: string }[])[0].dataType).toBe('palette')
    expect(sub.edges.some((e) => e.source === paletteInput!.id && e.target === 'n' && e.targetHandle === 'paletteIn')).toBe(true)
  })

  it('does not auto-expose a palette unless explicitly opted in', () => {
    reset([node('n', 'Noise', { speed: 0.5, scale: 0.5, palette: 'rainbow' })], [])
    const gid = useGraphStore.getState().createGroup('Wavy', ['n'])
    const sub = useGraphStore.getState().graphData[gid]
    expect(sub.nodes.some((n) => n.data.properties?.paramId === 'palette')).toBe(false)
  })

  it('ungroupNode strips auto-generated group helper nodes back out of the canvas', () => {
    reset([node('n', 'Noise', { speed: 0.5, scale: 0.5, palette: 'rainbow' })], [])
    const gid = useGraphStore.getState().createGroup('Wavy', ['n'])

    expect(useGraphStore.getState().ungroupNode(`groupnode-${gid}`)).toBe(true)

    const types = useGraphStore.getState().nodes.map((n) => n.data.nodeType)
    expect(types).toEqual(['Noise'])
  })

  it('ungroupNode remaps colliding internal ids from instantiated patterns', () => {
    reset([node('sc', 'SolidColor'), node('out', 'MatrixOutput')], [])
    const saved = {
      id: 'pat-1', name: 'Blue', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: {
        nodes: [node('sc', 'SolidColor', { r: 0, g: 0, b: 255 }), node('go', 'GroupOutput')],
        edges: [edge('inner', 'sc', 'frame', 'go', 'frame')],
      },
    } as unknown as import('../patterns/patternLibrary').SavedPattern

    useGraphStore.getState().instantiatePattern(saved, { x: 240, y: 120 })
    const group = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'Group')!
    useGraphStore.getState().onConnect({
      source: group.id, sourceHandle: 'frame', target: 'out', targetHandle: 'frame',
    })

    expect(useGraphStore.getState().ungroupNode(group.id)).toBe(true)

    const s = useGraphStore.getState()
    const ids = s.nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(s.nodes.filter((n) => n.data.nodeType === 'SolidColor')).toHaveLength(2)
    expect(s.nodes.some((n) => n.id !== 'sc' && n.id.startsWith('sc-'))).toBe(true)
    expect(s.edges.find((e) => e.target === 'out' && e.targetHandle === 'frame')!.source).not.toBe('sc')
  })

  it('saveGroupToLibrary saves a Group node and returns its name', async () => {
    const { saveGroupToLibrary } = await import('../patterns/patternLibrary')
    const { usePatternLibrary } = await import('../patterns/patternLibrary')
    reset([node('sc', 'SolidColor', { r: 1, g: 2, b: 3 })], [])
    const gid = useGraphStore.getState().createGroup('MyPattern', ['sc'])
    usePatternLibrary.setState({ patterns: [] })
    const result = saveGroupToLibrary(`groupnode-${gid}`)
    expect(result).toEqual({ name: 'MyPattern', replaced: false })
    expect(usePatternLibrary.getState().patterns.some((p) => p.name === 'MyPattern')).toBe(true)
  })

  it('saveGroupToLibrary strips a bench part an older group still carries', async () => {
    const { saveGroupToLibrary, usePatternLibrary } = await import('../patterns/patternLibrary')
    // createGroup leaves parts behind now, but a group built before that rule
    // — or restored from an older workspace — can still hold one, and a
    // pattern is the artefact that travels to a bench with different parts.
    reset([node('sc', 'SolidColor')], [])
    const gid = useGraphStore.getState().createGroup('Legacy', ['sc'])
    useGraphStore.setState((state) => ({
      graphData: {
        ...state.graphData,
        [gid]: {
          nodes: [...state.graphData[gid].nodes, node('pot', 'PotInput')],
          edges: [...state.graphData[gid].edges, edge('e-pot', 'pot', 'value', 'sc', 'r')],
        },
      },
    }))
    usePatternLibrary.setState({ patterns: [] })

    saveGroupToLibrary(`groupnode-${gid}`)
    const saved = usePatternLibrary.getState().patterns.find((p) => p.name === 'Legacy')!
    expect(saved.subgraph.nodes.some((n) => n.data.nodeType === 'PotInput')).toBe(false)
    expect(saved.subgraph.edges.some((e) => e.id === 'e-pot')).toBe(false)
    expect(saved.subgraph.nodes.some((n) => n.data.nodeType === 'SolidColor')).toBe(true)
  })
})

describe('graphStore — a group inside a group in the pattern library', () => {
  it('carries the inner group into another project', async () => {
    const { collectionPatternMatchesLibrary, saveGroupToLibrary, usePatternLibrary, withRegisteredGroups } = await import('../patterns/patternLibrary')
    reset([node('sc', 'SolidColor', { r: 1, g: 2, b: 3 })], [])
    const inner = useGraphStore.getState().createGroup('Inner', ['sc'])
    const outer = useGraphStore.getState().createGroup('Outer', [`groupnode-${inner}`])
    usePatternLibrary.setState({ patterns: [] })
    saveGroupToLibrary(`groupnode-${outer}`)
    const saved = usePatternLibrary.getState().patterns.find((p) => p.name === 'Outer')!
    expect(Object.keys(saved.groups ?? {})).toEqual([inner])

    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().instantiatePattern(withRegisteredGroups(saved), { x: 0, y: 0 })
    const s = useGraphStore.getState()
    const placed = s.nodes.find((n) => n.data.nodeType === 'Group')!
    const outerGraph = s.graphData[String(placed.data.properties.groupId)]
    const innerNode = outerGraph.nodes.find((n) => n.data.nodeType === 'Group')!
    const innerId = String(innerNode.data.properties.groupId)
    expect(s.graphData[innerId].nodes.find((n) => n.data.nodeType === 'SolidColor')?.data.properties).toMatchObject({ r: 1, g: 2, b: 3 })
    expect(s.graphs[innerId]?.name).toBe('Inner')
    expect(s.trusted).toBe(true)
    expect(collectionPatternMatchesLibrary(outerGraph, saved, s.graphData)).toBe(true)
  })

  it('adds no groups field to a pattern without one', async () => {
    const { saveGroupToLibrary, usePatternLibrary } = await import('../patterns/patternLibrary')
    reset([node('sc', 'SolidColor')], [])
    const gid = useGraphStore.getState().createGroup('Plain', ['sc'])
    usePatternLibrary.setState({ patterns: [] })
    saveGroupToLibrary(`groupnode-${gid}`)
    expect(usePatternLibrary.getState().patterns.find((p) => p.name === 'Plain')).not.toHaveProperty('groups')
  })
})

describe('graphStore — board-aware microphone wiring', () => {
  beforeEach(() => {
    reset()
    useNodeDefaults.setState({ micOverridesByFqbn: {} })
  })

  it('retargets an existing MicInput to a board common pinout', () => {
    reset([node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41, gain: 2 })])

    expect(useGraphStore.getState().retargetHardwarePins('teensy:avr:teensy40')).toBe(1)
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({
      i2sWs: 20, i2sSck: 21, i2sSd: 8, gain: 2,
    })
  })

  it('uses pins previously set as the default for that particular board', () => {
    useNodeDefaults.getState().setDefault('MicInput', {
      i2sWs: 2, i2sSck: 3, i2sSd: 4, gain: 1,
    }, 'teensy:avr:teensy40')
    reset([node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41, gain: 2 })])

    expect(useGraphStore.getState().retargetHardwarePins('teensy:avr:teensy40')).toBe(1)
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({
      i2sWs: 2, i2sSck: 3, i2sSd: 4, gain: 2,
    })
  })

  it('moves a wired starter onto the new board\'s pins when the board changes', () => {
    // The SD show starter on a classic ESP32 puts the LED data lead on GPIO 13,
    // which on an S3 is the SD card's MISO. Keeping a wired output's pin
    // through the change left the two on one pin.
    const esp32 = node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' })
    const starter = STARTER_TEMPLATES.find((entry) => entry.id === 'music-sync-sd-show')!
    const built = buildBoardAwareStarter(starter, [esp32], 'esp32:esp32:esp32')
    reset(built.nodes, built.edges)
    useGraphStore.getState().updateNodeProperty('board', 'profileId', 'espressif-esp32-s3-devkitc-1')

    useGraphStore.getState().retargetHardwarePins('esp32:esp32:esp32s3', 'esp32-generic-devkit-38pin')

    const pins = buildGraphDiagnostics(useGraphStore.getState().nodes, useGraphStore.getState().edges)
      .filter((issue) => issue.category === 'pins')
    expect(pins).toEqual([])
    const output = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'MatrixOutput')!
    const card = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'SDCard')!
    expect(output.data.properties.dataPin).not.toBe(card.data.properties.sdMisoPin)
  })

  /*
   * Each board keeps its own LED pin. Arriving on a board for the first time
   * takes that board's pin; an edit there is that board's; going back to a
   * board puts back whatever it had, the app's pick or the user's.
   */
  describe.each([
    ['set by hand', true],
    ['picked by the app', false],
  ])('an LED data pin on the ESP32 %s', (_, byHand) => {
    const ESP32 = 'esp32-generic-devkit-38pin'
    const S3 = 'espressif-esp32-s3-devkitc-1'
    const dataPin = () => useGraphStore.getState().nodes.find((n) => n.id === 'out')!.data.properties.dataPin
    const switchTo = (to: string, from: string) => {
      useGraphStore.getState().updateNodeProperty('board', 'profileId', to)
      useGraphStore.getState().retargetHardwarePins(to === S3 ? 'esp32:esp32:esp32s3' : 'esp32:esp32:esp32', from)
    }

    it('takes the S3 pin, keeps an S3 edit for the S3, and gives the ESP32 its 13 back', () => {
      const output = node('out', 'MatrixOutput', {
        form: 'strip', ledCount: 60, chipset: 'WS2812B', dataPin: 13,
        ...(byHand ? {} : { assignedPins: { dataPin: 13 } }),
        assignedPinsBoard: ESP32,
      })
      reset([node('board', 'Board', { profileId: ESP32 }), node('solid', 'SolidColor'), output],
        [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as StudioEdge])

      switchTo(S3, ESP32)
      expect(dataPin()).toBe(1)

      useGraphStore.getState().updateNodeProperty('out', 'dataPin', 4)
      switchTo(ESP32, S3)
      expect(dataPin()).toBe(13)

      switchTo(S3, ESP32)
      expect(dataPin()).toBe(4)
    })
  })

  it('leaves visible pin values alone when the target board is incompatible', () => {
    reset([node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41 })])

    expect(useGraphStore.getState().retargetHardwarePins('arduino:avr:uno')).toBe(0)
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({
      i2sWs: 39, i2sSck: 40, i2sSd: 41,
    })
  })
})

describe('graphStore — loadGraph normalization', () => {
  beforeEach(() => reset())

  const dataOf = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)!.data

  it('refreshes saved categories from the node library on load', () => {
    const mic = node('mic', 'MicInput')
    mic.data.category = 'pattern'
    const music = node('lib', 'MusicLibrary')
    music.data.category = 'input'
    useGraphStore.getState().loadGraph([mic, music], [])
    expect(dataOf('mic').category).toBe('input')
    expect(dataOf('lib').category).toBe('show')
  })

  it('does not reinterpret retired pre-v1 node types', () => {
    const animated = node('animated', 'AnimatedImage', { playbackRate: 2 })
    const string = node('string', 'LedStringOutput', { ledCount: 120 })

    useGraphStore.getState().loadGraph([animated, string], [])

    expect(dataOf('animated')).toMatchObject({
      nodeType: 'AnimatedImage',
      properties: { playbackRate: 2 },
    })
    expect(dataOf('string')).toMatchObject({
      nodeType: 'LedStringOutput',
      properties: { ledCount: 120 },
    })
    expect(dataOf('string').properties).not.toHaveProperty('form')
  })

  it('does not infer the Board from the retired build-profile field', () => {
    useGraphStore.getState().loadGraph([node('out', 'MatrixOutput')], [], {
      nodes: [], edges: [],
      buildProfile: { version: 1, physicalBoardProfileId: 'espressif-esp32-s3-devkitc-1' },
    } as never)
    const board = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'Board')!
    expect(board.data.properties.profileId).toBe('esp32-generic-devkit-38pin')
    expect(board.data.properties.psramPolicy).toBe('auto')
    expect(board.data.properties.serialRoute).toBe('auto')
    expect(useGraphStore.getState().buildProfile).not.toHaveProperty('physicalBoardProfileId')
  })

  it('grows and names a Button Bank output when its trailing socket is connected', () => {
    // Player Controls mints a port only once that job has been assigned, so
    // this drop needs a real target port to name the bank's row after. The
    // case where *neither* end can name itself is covered in
    // playerControlAssignments.test.ts.
    reset([
      node('bank', 'ButtonBank', { buttons: [] }),
      node('controls', 'ControlMap', { controls: ['playPause'] }),
    ])

    useGraphStore.getState().onConnect({
      source: 'bank', sourceHandle: 'add-button', target: 'controls', targetHandle: 'playPause',
    })

    const state = useGraphStore.getState()
    const bank = state.nodes.find((candidate) => candidate.id === 'bank')!
    const buttons = bank.data.properties.buttons as Array<{ id: string; label: string; pullup: boolean }>
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toMatchObject({ label: 'Play / Pause', pullup: true })
    expect(bank.data.outputs).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: `button-${buttons[0].id}`, label: 'Play / Pause' }),
      expect.objectContaining({ id: 'add-button', label: 'Add button…' }),
    ]))
    expect(state.edges).toContainEqual(expect.objectContaining({
      source: 'bank', sourceHandle: `button-${buttons[0].id}`, target: 'controls', targetHandle: 'playPause',
    }))
  })

  it('retains a Button Bank row after its noodle is disconnected', () => {
    const buttons = [{ id: 'next', label: 'Next', pin: 12, pullup: true }]
    reset(
      [node('bank', 'ButtonBank', { buttons }), node('controls', 'ControlMap')],
      [edge('bank-next', 'bank', 'button-next', 'controls', 'next')],
    )

    useGraphStore.getState().removeEdge('bank-next')

    expect(useGraphStore.getState().nodes.find((candidate) => candidate.id === 'bank')?.data.properties.buttons)
      .toEqual(buttons)
  })

  it('removes a Button Bank row and every noodle fed by it explicitly', () => {
    const buttons = [
      { id: 'play', label: 'Play', pin: 12, pullup: true },
      { id: 'next', label: 'Next', pin: 13, pullup: true },
    ]
    reset(
      [node('bank', 'ButtonBank', { buttons }), node('controls', 'ControlMap')],
      [
        edge('bank-play', 'bank', 'button-play', 'controls', 'playPause'),
        edge('bank-next', 'bank', 'button-next', 'controls', 'next'),
      ],
    )

    useGraphStore.getState().removeButtonBankEntry('bank', 'play')

    const state = useGraphStore.getState()
    expect(state.nodes.find((candidate) => candidate.id === 'bank')?.data.properties.buttons)
      .toEqual([buttons[1]])
    expect(state.edges.map((connection) => connection.id)).toEqual(['bank-next'])
  })

  it('keeps the named board and strips retired controller booleans', () => {
    const board = node('board-root', 'Board', {
      profileId: 'esp32-generic-devkit-38pin',
      usePsram: true,
      usbCdcOnBoot: true,
    })
    useGraphStore.getState().loadGraph([board], [], {
      nodes: [], edges: [],
      buildProfile: { version: 1 },
    } as never)
    expect(dataOf('board-root').properties.profileId).toBe('esp32-generic-devkit-38pin')
    expect(dataOf('board-root').properties).not.toHaveProperty('usePsram')
    expect(dataOf('board-root').properties).not.toHaveProperty('usbCdcOnBoot')
  })

  it('does not migrate pre-v1 MicInput properties on load', () => {
    const mic = node('mic', 'MicInput', { sampleRate: 44100, gain: 1 })
    useGraphStore.getState().loadGraph([mic], [])
    expect(dataOf('mic').properties.sampleRate).toBe(44100)
    expect(dataOf('mic').properties.gain).toBe(1)
  })

  it('does not backfill retired hardware pin shapes on load', () => {
    const board = node('board-root', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' })
    const rtc = node('rtc', 'RTCInput', { timeSource: 'DS3231' })
    const sd = node('sd', 'SDCard', { sdCsPin: 10 })
    const amplifier = node('amp', 'Amplifier', { i2sBclk: 26, i2sLrc: 25, i2sDout: 22 })
    useGraphStore.getState().loadGraph([board, rtc, sd, amplifier], [])

    expect(dataOf('rtc').properties).toEqual({ timeSource: 'DS3231' })
    expect(dataOf('sd').properties).toEqual({ sdCsPin: 10 })
    expect(dataOf('amp').properties).toEqual({ i2sBclk: 26, i2sLrc: 25, i2sDout: 22 })
  })

  it('does not backfill retired effect property shapes on load', () => {
    const hue = node('ah', 'AudioHue', { bass: 0.5, mids: 0.5, treble: 0.5 })
    const circle = node('c', 'Circle', { radius: 6 })
    const clock = node('clk', 'ClockDisplay', { radius: 6 })
    const vu = node('vu', 'StereoVuMeter', { leftLedCount: 16, rightLedCount: 16 })
    useGraphStore.getState().loadGraph([hue, circle, clock, vu], [])

    expect(dataOf('ah').properties).toEqual({ bass: 0.5, mids: 0.5, treble: 0.5 })
    expect(dataOf('c').properties).toEqual({ radius: 6 })
    expect(dataOf('clk').properties).toEqual({ radius: 6 })
    expect(dataOf('vu').properties).not.toHaveProperty('_ledCountCustom')
  })

  it('does not reinterpret retired LED-output shape spellings', () => {
    const output = node('out', 'MatrixOutput', {
      chipset: 'HUB75', layout: 'strip', width: 16, height: 8,
    })
    useGraphStore.getState().loadGraph([output], [])

    expect(dataOf('out').properties).toEqual({
      chipset: 'HUB75', layout: 'strip', width: 16, height: 8,
    })
  })

  it('refreshes saved ports from the node library on load', () => {
    const perf = node('pg', 'PerformanceGenerator')
    perf.data.inputs = [
      { id: 'legacy', label: 'Legacy', dataType: 'float' },
      { id: 'patternset', label: 'Patterns', dataType: 'patternset' },
    ]
    perf.data.outputs = [
      { id: 'shows', label: 'Shows', dataType: 'shows' },
    ]
    const master = node('pm', 'PatternMaster')
    master.data.inputs = [
      { id: 'patternset', label: 'Patterns', dataType: 'patternset' },
      { id: 'beat', label: 'Beat', dataType: 'bool' },
    ]

    useGraphStore.getState().loadGraph([perf, master], [])

    expect(dataOf('pg').inputs).toEqual(
      NODE_LIBRARY.find((n) => n.type === 'PerformanceGenerator')!.inputs,
    )
    expect(dataOf('pg').outputs).toEqual(
      NODE_LIBRARY.find((n) => n.type === 'PerformanceGenerator')!.outputs,
    )
    expect(dataOf('pm').inputs).toEqual(
      NODE_LIBRARY.find((n) => n.type === 'PatternMaster')!.inputs,
    )
  })

  // Regression: a reload that dropped graphData wiped every group's subgraph,
  // so instantiated patterns showed no preview. loadGraph must restore it.
  it('restores group subgraphs and metadata so groups survive a reload', () => {
    const sub = {
      nodes: [node('inner', 'SolidColor', { r: 255, g: 0, b: 0 }), node('go', 'GroupOutput')],
      edges: [edge('ie', 'inner', 'frame', 'go', 'frame')],
    }
    useGraphStore.getState().loadGraph(
      [node('grp', 'Group', { groupId: 'grp-1' }), node('out', 'MatrixOutput')],
      [edge('e', 'grp', 'frame', 'out', 'frame')],
      {
        graphData: { 'grp-1': sub },
        graphs: { 'grp-1': { id: 'grp-1', name: 'My Pattern' } },
        activeGraphId: ROOT_GRAPH_ID,
      },
    )
    const s = useGraphStore.getState()
    expect(s.graphData['grp-1'].nodes).toHaveLength(2)
    expect(s.graphs['grp-1'].name).toBe('My Pattern')
    // The registry the preview/evaluator reads now includes the group again.
    expect(getGroupRegistry()['grp-1']).toBeDefined()
  })
})

describe('graphStore — Math operation change', () => {
  beforeEach(() => reset())

  it('moves an untouched operand to the new operation\'s identity and keeps an edited one', () => {
    reset([node('m', 'Math', { mathOp: 'add', a: 0, b: 0.25 })])
    useGraphStore.getState().updateNodeProperty('m', 'mathOp', 'multiply')
    expect(useGraphStore.getState().nodes[0].data.properties).toEqual({ mathOp: 'multiply', a: 1, b: 0.25 })
  })
})

describe('graphStore — LED output chipset change', () => {
  beforeEach(() => reset())

  it('returns a data rate the new chipset cannot use to its default', () => {
    reset([node('out', 'MatrixOutput', { chipset: 'HD108', dataRateMhz: 40 })])
    useGraphStore.getState().updateNodeProperty('out', 'chipset', 'APA102')
    expect(useGraphStore.getState().nodes[0].data.properties.dataRateMhz).toBe(0)
  })

  it('keeps a chosen rate the new chipset also offers', () => {
    reset([node('out', 'MatrixOutput', { chipset: 'APA102', dataRateMhz: 12 })])
    useGraphStore.getState().updateNodeProperty('out', 'chipset', 'APA102HD')
    expect(useGraphStore.getState().nodes[0].data.properties.dataRateMhz).toBe(12)
  })
})

describe('graphStore — Stereo VU sizing', () => {
  beforeEach(() => reset())

  it('tracks its target matrix height on both rails until either count is customised', () => {
    reset([
      node('out', 'MatrixOutput', { form: 'matrix', width: 16, height: 24 }),
      node('vu', 'StereoVuMeter', { targetOutputId: 'out', leftLedCount: 24, rightLedCount: 24, _ledCountCustom: false }),
    ])

    useGraphStore.getState().updateNodeProperty('out', 'height', 32)
    const synced = useGraphStore.getState().nodes.find((entry) => entry.id === 'vu')!.data.properties
    expect(synced.leftLedCount).toBe(32)
    expect(synced.rightLedCount).toBe(32)

    // Typing one rail's length makes the pair custom: the other rail keeps the
    // length it had and neither follows the matrix again.
    useGraphStore.getState().updateNodeProperty('vu', 'rightLedCount', 20)
    useGraphStore.getState().updateNodeProperties('out', { width: 64, height: 64 })
    const properties = useGraphStore.getState().nodes.find((entry) => entry.id === 'vu')!.data.properties
    expect(properties.leftLedCount).toBe(32)
    expect(properties.rightLedCount).toBe(20)
    expect(properties._ledCountCustom).toBe(true)
  })

  it('uses 16 LEDs per rail when its target is removed', () => {
    reset([node('vu', 'StereoVuMeter', { targetOutputId: '', leftLedCount: 60, rightLedCount: 60, _ledCountCustom: false })])
    useGraphStore.getState().updateNodeProperty('vu', 'targetOutputId', '')
    expect(useGraphStore.getState().nodes[0].data.properties.leftLedCount).toBe(16)
    expect(useGraphStore.getState().nodes[0].data.properties.rightLedCount).toBe(16)
  })

  it('allows several fixtures on one board', () => {
    reset([node('vu-a', 'StereoVuMeter', { targetOutputId: '' })])
    expect(canAddNodeType(useGraphStore.getState().nodes, 'StereoVuMeter')).toBe(true)
    expect(canAddNodeType(useGraphStore.getState().nodes, 'Audio')).toBe(true)
  })
})

describe('graphStore — custom display documents', () => {
  const displayDocument = {
    schemaVersion: 1 as const,
    displayId: 'panel',
    designSize: { width: 320, height: 240 },
    orientation: '0' as const,
    gridSize: 8,
    theme: {
      background: { kind: 'solid' as const, color: '#000000' },
      surfaceColor: '#111111', textColor: '#ffffff', accentColor: '#00aaff',
      warningColor: '#ffaa00', successColor: '#00aa66', inactiveColor: '#777777', disabledColor: '#333333',
      font: 'sans' as const, fontSize: 16, cornerRadius: 4, borderWidth: 1,
    },
    screens: [{ id: 'main', name: 'Main' }],
    widgets: [],
  }

  beforeEach(() => reset())

  /*
   * Which widgets read the panel's source, derived onto the node.
   *
   * Evaluation and all three generators work from the node, and a bound widget
   * has no port to carry the fact — so this is the one projection that tells
   * them. One direction only: the document is the truth and this is rewritten on
   * every edit, so the two cannot drift. The roles come from the widget's own
   * ports rather than being assumed to be `value`, because a Slider shows its
   * reading on `set`.
   */
  it('projects bound widgets onto the panel and touch node, dropping sockets they no longer need', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
    ])
    let document = addDisplayWidget(createDisplayDocument('panel'), 'Text')
    document = addDisplayWidget(document, 'Slider')
    useGraphStore.getState().setDisplayDocument(document)
    const panel = () => useGraphStore.getState().nodes.find((entry) => entry.id === 'screen')!.data as unknown as {
      properties: Record<string, unknown>
      inputs: { id: string }[]
      outputs: { id: string }[]
    }
    const touch = () => useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!.data as unknown as {
      outputs: { id: string }[]
    }
    expect(panel().properties.widgetSources).toEqual({})
    expect(panel().inputs.map((port) => port.id))
      .toEqual(['display', 'enabled', 'widget:text:value', 'widget:slider:set'])
    expect(panel().outputs.map((port) => port.id)).toEqual([])
    expect(touch().outputs.map((port) => port.id))
      .toEqual(['controls', 'widget:slider:out', TOUCH_CONTROL_ADD_HANDLE])

    useGraphStore.getState().setDisplayDocument({
      ...document,
      widgets: document.widgets.map((widget) => ({
        ...widget,
        properties: { ...widget.properties, source: widget.type === 'Text' ? 'title' : 'progress' },
      })),
    })
    expect(panel().properties.widgetSources).toEqual({
      text: { field: 'title', roles: ['value'] },
      slider: { field: 'progress', roles: ['set'] },
    })
    expect(panel().inputs.map((port) => port.id)).toEqual(['display', 'enabled'])
    // The control still publishes what a finger did to it: binding decides where
    // a reading comes from, not whether a control reports itself.
    expect(touch().outputs.map((port) => port.id))
      .toEqual(['controls', 'widget:slider:out', TOUCH_CONTROL_ADD_HANDLE])
  })

  it('projects fixed-layout touch outputs from the panel actually on the glass', () => {
    const panel = node('screen', 'TransportDisplay', {
      partId: 'st7789v-xpt2046-touch-240x320',
      tftLayout: 'Fixed Transport',
    })
    const touch = node('touch', 'TouchInput', { panelId: 'screen' })
    const player = node('player', 'PatternMaster')
    useGraphStore.getState().loadGraph(
      [panel, touch, player],
      [edge('display', 'player', 'display', 'screen', 'display')],
    )

    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')?.data.outputs)
      .toEqual([
        { id: 'controls', label: 'Controls', dataType: 'playercontrols' },
        { id: 'previous', label: 'Previous', dataType: 'bool' },
        { id: 'playPause', label: 'Play / Pause', dataType: 'bool' },
        { id: 'next', label: 'Next', dataType: 'bool' },
        { id: 'volume', label: 'Volume', dataType: 'float' },
      ])

    useGraphStore.getState().loadGraph([panel, touch], [])
    // No screen design, so no invitation to add a control to one.
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')?.data.outputs)
      .toEqual([{ id: 'controls', label: 'Controls', dataType: 'playercontrols' }])
  })

  it('defaults missing workspace data to an empty registry and normalizes loaded data', () => {
    useGraphStore.getState().loadGraph([], [])
    expect(useGraphStore.getState().displayDocuments).toEqual({})

    useGraphStore.getState().loadGraph([node('screen', 'TransportDisplay', { displayId: 'panel' })], [], {
      displayDocuments: {
        untrustedKey: { ...displayDocument, orientation: 'invalid' as never },
        old: { ...displayDocument, schemaVersion: 2 as never, displayId: 'old' },
      },
    })
    expect(Object.keys(useGraphStore.getState().displayDocuments)).toEqual(['panel'])
    expect(useGraphStore.getState().displayDocuments.panel.orientation).toBe('0')
  })

  it('drops a loaded display document whose physical Display node was orphaned', () => {
    useGraphStore.getState().loadGraph([node('screen', 'TransportDisplay', { displayId: 'panel' })], [], {
      displayDocuments: {
        panel: displayDocument,
        orphan: { ...displayDocument, displayId: 'orphan' },
      },
    })

    // A document is a hardware part's declarative payload, not a standalone
    // canvas artifact. Retaining an unowned import would make it persist
    // forever despite there being no part that can render or generate it.
    expect(useGraphStore.getState().displayDocuments).toEqual({ panel: displayDocument })
  })

  it('adds and removes a document through undo-aware store actions', () => {
    vi.useFakeTimers()
    try {
      useGraphStore.temporal.getState().clear()
      useGraphStore.getState().setDisplayDocument(displayDocument)
      vi.advanceTimersByTime(400)
      expect(useGraphStore.getState().displayDocuments.panel).toEqual(displayDocument)
      expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

      useGraphStore.temporal.getState().undo()
      expect(useGraphStore.getState().displayDocuments).toEqual({})
      useGraphStore.temporal.getState().redo()
      expect(useGraphStore.getState().displayDocuments.panel).toEqual(displayDocument)

      useGraphStore.getState().removeDisplayDocument('panel')
      vi.advanceTimersByTime(400)
      expect(useGraphStore.getState().displayDocuments).toEqual({})
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps undo history isolated per display document and away from the graph', () => {
    vi.useFakeTimers()
    const secondDocument = { ...displayDocument, displayId: 'panel-b' }
    try {
      useGraphStore.temporal.getState().pause()
      useGraphStore.setState({
        displayDocuments: { panel: displayDocument, 'panel-b': secondDocument },
      })
      useGraphStore.temporal.getState().resume()
      useGraphStore.temporal.getState().clear()

      enterDisplayHistoryScope('panel')
      useGraphStore.getState().setDisplayDocument({ ...displayDocument, gridSize: 12 })
      leaveDisplayHistoryScope('panel')

      enterDisplayHistoryScope('panel-b')
      expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
      useGraphStore.getState().setDisplayDocument({ ...secondDocument, gridSize: 16 })
      leaveDisplayHistoryScope('panel-b')

      enterDisplayHistoryScope('panel')
      expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)
      useGraphStore.temporal.getState().undo()
      expect(useGraphStore.getState().displayDocuments.panel.gridSize).toBe(8)
      expect(useGraphStore.getState().displayDocuments['panel-b'].gridSize).toBe(16)
      expect(useGraphStore.getState().nodes).toEqual([])
    } finally {
      leaveDisplayHistoryScope('panel')
      clearStashedGraphHistory()
      vi.useRealTimers()
    }
  })

  it('keeps a display document, its node ports, and its edges in step when undoing and redoing a template', () => {
    vi.useFakeTimers()
    try {
      reset([
        node('screen', 'TransportDisplay', { displayId: 'panel' }),
        node('touch', 'TouchInput', { panelId: 'screen' }),
        node('board', 'Board', { brightness: 100 }),
        node('source', 'TextValue'),
        node('sink', 'Not'),
      ])
      const original = addDisplayWidget(createDisplayDocument('panel'), 'Text')
      useGraphStore.getState().setDisplayDocument(original)
      useGraphStore.setState({
        edges: [edge('text-wire', 'source', 'text', 'screen', 'widget:text:value')],
      })
      const expectProjection = (document: typeof original, edgeIds: string[]) => {
        const state = useGraphStore.getState()
        const screen = state.nodes.find((entry) => entry.id === 'screen')!
        const touch = state.nodes.find((entry) => entry.id === 'touch')!
        const widgetPorts = displayDocumentPorts(document)
        expect(state.displayDocuments.panel).toEqual(document)
        expect(screen.data.inputs).toEqual([
          { id: 'display', label: 'Display', dataType: 'display' },
          { id: 'enabled', label: 'Enabled', dataType: 'bool' },
          ...widgetPorts.inputs,
        ])
        expect(screen.data.outputs).toEqual([])
        expect(touch.data.outputs).toEqual([
          { id: 'controls', label: 'Controls', dataType: 'playercontrols' },
          ...widgetPorts.outputs,
          ADD_CONTROL_PORT,
        ])
        expect(state.edges.map((entry) => entry.id)).toEqual(edgeIds)
      }
      vi.advanceTimersByTime(400)
      useGraphStore.temporal.getState().clear()

      enterDisplayHistoryScope('panel')
      const templated = applyDisplayTemplate(original, 'pattern-deck')
      useGraphStore.getState().setDisplayDocument(templated)
      useGraphStore.setState({
        edges: [
          ...useGraphStore.getState().edges,
          edge('shuffle-wire', 'touch', 'widget:toggle:out', 'sink', 'x'),
        ],
      })
      vi.advanceTimersByTime(400)
      leaveDisplayHistoryScope('panel')

      // Keep an ordinary graph step alive while the display-specific stack is
      // reopened. Its snapshot carries the template-era projection that used
      // to be paired with the current document unchanged during the rebase.
      useGraphStore.getState().updateNodeProperty('board', 'brightness', 120)
      vi.advanceTimersByTime(400)
      enterDisplayHistoryScope('panel')

      useGraphStore.temporal.getState().undo()
      expectProjection(original, ['text-wire'])

      leaveDisplayHistoryScope('panel')
      expectProjection(original, ['text-wire'])

      useGraphStore.temporal.getState().undo()
      expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'board')?.data.properties.brightness).toBe(100)
      expectProjection(original, ['text-wire'])
      useGraphStore.temporal.getState().redo()
      expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'board')?.data.properties.brightness).toBe(120)
      expectProjection(original, ['text-wire'])

      enterDisplayHistoryScope('panel')
      useGraphStore.temporal.getState().redo()
      expectProjection(templated, ['text-wire', 'shuffle-wire'])

      leaveDisplayHistoryScope('panel')
      expectProjection(templated, ['text-wire', 'shuffle-wire'])
    } finally {
      leaveDisplayHistoryScope('panel')
      clearStashedGraphHistory()
      vi.useRealTimers()
    }
  })

  /*
   * A design belongs to its panel, and its widget ports have to survive the two
   * things that happen constantly: reopening the workspace, and editing the
   * design. The port sync used to replace a node's whole port set with its
   * widget ports, which stripped the identity ports and the edge filter then
   * dropped their cables. The panel's own Display and Enabled inputs are the
   * ones at stake now.
   */
  it('keeps a panel’s own inputs and its widget ports across a load and an edit', () => {
    useGraphStore.getState().loadGraph(
      [node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', displayId: 'panel' }),
        node('touch', 'TouchInput', { panelId: 'tft' }),
        node('rtc', 'RTCInput', {})],
      [edge('feed', 'rtc', 'display', 'tft', 'display')],
    )
    const fed = () => useGraphStore.getState().edges.some((entry) => entry.id === 'feed')
    expect(fed()).toBe(true)

    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('panel'), 'Slider'))
    expect(fed()).toBe(true)
    const panel = useGraphStore.getState().nodes.find((entry) => entry.id === 'tft')!
    // A Slider is synchronized, so it contributes an input as well as an output.
    expect((panel.data.inputs as { id: string }[]).map((port) => port.id))
      .toEqual(['display', 'enabled', 'widget:slider:set'])
    expect((panel.data.outputs as { id: string }[]).map((port) => port.id)).toEqual([])
    const touch = useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!
    expect((touch.data.outputs as { id: string }[]).map((port) => port.id))
      .toEqual(['controls', 'widget:slider:out', TOUCH_CONTROL_ADD_HANDLE])
  })

  it('derives stable outer-node ports and keeps cables across label edits', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
    ])
    let document = addDisplayWidget(createDisplayDocument('panel'), 'Text')
    document = addDisplayWidget(document, 'Toggle')
    useGraphStore.getState().setDisplayDocument(document)

    let screen = useGraphStore.getState().nodes[0]
    // The panel's own content and Enabled inputs lead, and the widget ports
    // follow them. Replacing the whole set with widget ports dropped the wires
    // feeding those inputs, on load and on every edit.
    expect(screen.data.inputs).toEqual([
      { id: 'display', label: 'Display', dataType: 'display' },
      { id: 'enabled', label: 'Enabled', dataType: 'bool' },
      { id: 'widget:text:value', label: 'Text', dataType: 'string' },
      { id: 'widget:toggle:set', label: 'Toggle Set', dataType: 'bool' },
    ])
    let touch = useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!
    expect(screen.data.outputs).toEqual([])
    expect(touch.data.outputs).toEqual([
      { id: 'controls', label: 'Controls', dataType: 'playercontrols' },
      { id: 'widget:toggle:out', label: 'Toggle Output', dataType: 'bool' },
      ADD_CONTROL_PORT,
    ])

    useGraphStore.setState({
      edges: [
        edge('text-wire', 'source', 'text', 'screen', 'widget:text:value'),
        edge('toggle-wire', 'touch', 'widget:toggle:out', 'sink', 'x'),
      ],
    })
    document = updateDisplayWidget(document, 'toggle', (widget) => ({ ...widget, label: 'Blackout' }))
    useGraphStore.getState().setDisplayDocument(document)

    screen = useGraphStore.getState().nodes[0]
    touch = useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!
    expect(touch.data.outputs).toContainEqual({
      id: 'widget:toggle:out', label: 'Blackout Output', dataType: 'bool',
    })
    expect(useGraphStore.getState().edges.map((entry) => entry.id)).toEqual(['text-wire', 'toggle-wire'])
  })

  it('adopts a target property range for a fresh touch slider on first connection', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
      node('juggle', 'Juggle', { speed: 0.5, count: 4, palette: 'rainbow' }),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('panel'), 'Slider'))

    useGraphStore.getState().onConnect({
      source: 'touch',
      sourceHandle: 'widget:slider:out',
      target: 'juggle',
      targetHandle: 'count',
    })

    const slider = useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.id === 'slider')!
    expect(slider.label).toBe('Count')
    expect(slider.properties).toMatchObject({ min: 1, max: 8, step: 1 })
    const touch = useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!
    expect(touch.data.outputs).toContainEqual({
      id: 'widget:slider:out',
      label: 'Count Output',
      dataType: 'float',
    })
    expect(useGraphStore.getState().edges).toHaveLength(1)
  })

  it('starts a fresh Colour Picker at the colour of the input it is wired to', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
      node('fill', 'SolidColor', { r: 0, g: 0, b: 128 }),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('panel'), 'Colour Picker'))

    useGraphStore.getState().onConnect({
      source: 'touch',
      sourceHandle: 'widget:colour-picker:out',
      target: 'fill',
      targetHandle: 'color',
    })

    const picker = useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.id === 'colour-picker')!
    expect(picker.label).toBe('Color')
    // Navy: blue, fully saturated, at half brightness.
    expect(picker.properties).toMatchObject({ initial: 240, saturation: 1, brightness: 0.5 })
    expect(useGraphStore.getState().edges).toHaveLength(1)
  })

  it('preserves a configured touch slider domain when connected to a property', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
      node('juggle', 'Juggle', { speed: 0.5, count: 4, palette: 'rainbow' }),
    ])
    const document = updateDisplayWidget(
      addDisplayWidget(createDisplayDocument('panel'), 'Slider'),
      'slider',
      (widget) => ({
        ...widget,
        label: 'Manual Rate',
        properties: { ...widget.properties, min: -2, max: 2, step: 0.5 },
      }),
    )
    useGraphStore.getState().setDisplayDocument(document)

    useGraphStore.getState().onConnect({
      source: 'touch',
      sourceHandle: 'widget:slider:out',
      target: 'juggle',
      targetHandle: 'count',
    })

    const slider = useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.id === 'slider')!
    expect(slider.label).toBe('Manual Rate')
    expect(slider.properties).toMatchObject({ min: -2, max: 2, step: 0.5 })
  })

  it('does not adopt a new range when a touch slider is already shared', () => {
    reset([
      node('screen', 'TransportDisplay', { displayId: 'panel' }),
      node('touch', 'TouchInput', { panelId: 'screen' }),
      node('juggle-a', 'Juggle', { speed: 0.5, count: 4, palette: 'rainbow' }),
      node('juggle-b', 'Juggle', { speed: 0.5, count: 4, palette: 'rainbow' }),
    ], [
      edge('existing', 'touch', 'widget:slider:out', 'juggle-a', 'speed'),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('panel'), 'Slider'))

    useGraphStore.getState().onConnect({
      source: 'touch',
      sourceHandle: 'widget:slider:out',
      target: 'juggle-b',
      targetHandle: 'count',
    })

    const slider = useGraphStore.getState().displayDocuments.panel.widgets.find((widget) => widget.id === 'slider')!
    expect(slider.label).toBe('Slider')
    expect(slider.properties).toMatchObject({ min: 0, max: 1, step: 0.01 })
    const edgeIds = useGraphStore.getState().edges.map((entry) => entry.id)
    expect(edgeIds).toContain('existing')
    expect(edgeIds).toHaveLength(2)
  })

  it('removes disappeared widget cables in the same undo step as the document edit', () => {
    vi.useFakeTimers()
    try {
      reset([
        node('screen', 'TransportDisplay', { displayId: 'panel' }),
        node('touch', 'TouchInput', { panelId: 'screen' }),
      ])
      let document = addDisplayWidget(createDisplayDocument('panel'), 'Text')
      document = addDisplayWidget(document, 'Button')
      useGraphStore.getState().setDisplayDocument(document)
      useGraphStore.setState({
        edges: [
          edge('text-wire', 'source', 'text', 'screen', 'widget:text:value'),
          edge('button-wire', 'touch', 'widget:button:out', 'sink', 'x'),
        ],
      })
      vi.advanceTimersByTime(400)
      useGraphStore.temporal.getState().clear()

      useGraphStore.getState().setDisplayDocument(removeDisplayWidget(document, 'text'))
      vi.advanceTimersByTime(400)
      expect(useGraphStore.getState().edges.map((entry) => entry.id)).toEqual(['button-wire'])
      expect((useGraphStore.getState().nodes[0].data.inputs as { id: string }[]).map((port) => port.id))
        .toEqual(['display', 'enabled'])

      useGraphStore.temporal.getState().undo()
      expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.id)).toEqual(['text', 'button'])
      expect(useGraphStore.getState().edges.map((entry) => entry.id)).toEqual(['text-wire', 'button-wire'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('restores a removed wired widget, its derived port, and its cable after leaving and reopening the display undo scope', () => {
    vi.useFakeTimers()
    try {
      reset([
        node('screen', 'TransportDisplay', { displayId: 'panel' }),
        node('touch', 'TouchInput', { panelId: 'screen' }),
        node('source', 'TextValue'),
        node('sink', 'Not'),
      ])
      let document = addDisplayWidget(createDisplayDocument('panel'), 'Text')
      document = addDisplayWidget(document, 'Button')
      useGraphStore.getState().setDisplayDocument(document)
      useGraphStore.setState({
        edges: [
          edge('text-wire', 'source', 'text', 'screen', 'widget:text:value'),
          edge('button-wire', 'touch', 'widget:button:out', 'sink', 'x'),
        ],
      })
      vi.advanceTimersByTime(400)
      useGraphStore.temporal.getState().clear()

      enterDisplayHistoryScope('panel')
      useGraphStore.getState().setDisplayDocument(removeDisplayWidget(document, 'text'))
      vi.advanceTimersByTime(400)
      leaveDisplayHistoryScope('panel')

      enterDisplayHistoryScope('panel')
      useGraphStore.temporal.getState().undo()
      expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.id)).toEqual(['text', 'button'])
      expect(useGraphStore.getState().nodes[0].data.inputs).toContainEqual({
        id: 'widget:text:value', label: 'Text', dataType: 'string',
      })
      expect(useGraphStore.getState().edges.map((entry) => entry.id)).toEqual(['text-wire', 'button-wire'])

      useGraphStore.temporal.getState().redo()
      expect(useGraphStore.getState().displayDocuments.panel.widgets.map((widget) => widget.id)).toEqual(['button'])
      expect((useGraphStore.getState().nodes[0].data.inputs as { id: string }[]).map((port) => port.id))
        .toEqual(['display', 'enabled'])
      expect(useGraphStore.getState().edges.map((entry) => entry.id)).toEqual(['button-wire'])
    } finally {
      leaveDisplayHistoryScope('panel')
      clearStashedGraphHistory()
      vi.useRealTimers()
    }
  })

  it('does not carry a cable across an in-place widget port-type change', () => {
    reset([node('screen', 'TransportDisplay', { displayId: 'panel' })])
    const document = addDisplayWidget(createDisplayDocument('panel'), 'Text')
    useGraphStore.getState().setDisplayDocument(document)
    useGraphStore.setState({ edges: [edge('wire', 'source', 'text', 'screen', 'widget:text:value')] })

    useGraphStore.getState().setDisplayDocument({
      ...document,
      widgets: document.widgets.map((widget) => ({
        ...widget,
        type: 'Numeric Readout',
        properties: { decimals: 1, prefix: '', suffix: '', min: 0, max: 100 },
      })),
    })
    expect(useGraphStore.getState().nodes[0].data.inputs).toContainEqual({
      id: 'widget:text:value', label: 'Text', dataType: 'float',
    })
    expect(useGraphStore.getState().edges).toEqual([])
  })

  it('gives duplicated custom-display nodes independent documents', () => {
    reset([node('screen', 'TransportDisplay', { displayId: 'panel' })])
    const document = addDisplayWidget(createDisplayDocument('panel'), 'Button')
    useGraphStore.getState().setDisplayDocument(document)
    useGraphStore.getState().duplicateNode('screen')

    const state = useGraphStore.getState()
    const copy = state.nodes.find((entry) => entry.id !== 'screen')!
    const copyDisplayId = String(copy.data.properties.displayId)
    expect(copyDisplayId).toBe(copy.id)
    expect(state.displayDocuments[copyDisplayId]).toEqual({ ...document, displayId: copyDisplayId })
    expect(state.displayDocuments[copyDisplayId]).not.toBe(document)
  })

  it('removes a custom display document with its physical node', () => {
    reset([node('screen', 'TransportDisplay', { displayId: 'panel' })])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel'))
    useGraphStore.getState().removeNodeCompletely('screen')
    expect(useGraphStore.getState().nodes).toEqual([])
    expect(useGraphStore.getState().displayDocuments).toEqual({})
  })

  /* The canvas Delete key reaches the store as React Flow remove changes. */
  it.each([
    ['the Delete key', (ids: string[]) => {
      useGraphStore.getState().onNodesChange(ids.map((id) => ({ type: 'remove' as const, id })))
    }],
    ['Delete Selected', (ids: string[]) => {
      useGraphStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: ids.includes(n.id) })) }))
      useGraphStore.getState().deleteSelection()
    }],
  ])('%s disconnects hardware parts but leaves them on the bench', (_name, remove) => {
    reset(
      [node('screen', 'TransportDisplay', { displayId: 'panel' }), node('glass', 'TouchInput', { panelId: 'screen' }),
        node('board', 'Board'), node('pot', 'PotInput', { pin: 34 }), node('sc', 'SolidColor', { r: 1 }), node('player', 'PatternMaster')],
      [edge('ctl', 'glass', 'controls', 'player', 'controls'), edge('knob', 'pot', 'value', 'sc', 'r')],
    )
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel'))
    useGraphStore.getState().pinProperty('sc', 'r')
    useGraphStore.getState().pinProperty('pot', 'pin')
    useGraphStore.getState().selectNode('sc')
    remove(['screen', 'glass', 'board', 'pot', 'sc'])

    const state = useGraphStore.getState()
    expect(state.nodes.map((entry) => entry.id).sort()).toEqual(['board', 'glass', 'player', 'pot', 'screen'])
    expect(state.edges).toEqual([])
    expect(state.displayDocuments.panel).toBeTruthy()
    // The deleted node's pin goes; the part still on the bench keeps its own.
    expect(state.performanceDeck.pins.map((pin) => pin.nodeId)).toEqual(['pot'])
    expect(state.selectedNodeId).toBeNull()
  })

  it('removes a panel with its Touch node and design from the bench', () => {
    reset([node('screen', 'TransportDisplay', { displayId: 'panel' }), node('glass', 'TouchInput', { panelId: 'screen' }),
      node('other', 'TouchInput', { panelId: 'elsewhere' })])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel'))
    useGraphStore.getState().removeNodeCompletely('screen')
    expect(useGraphStore.getState().nodes.map((entry) => entry.id)).toEqual(['other'])
    expect(useGraphStore.getState().displayDocuments).toEqual({})
  })

  const glass = {
    partId: 'st7789v-xpt2046-touch-240x320',
    tftRotation: '0',
    tftLayout: 'Custom design',
  }

  it('lets a same-size panel show a design another panel names', () => {
    reset([
      node('a', 'TransportDisplay', { ...glass, displayId: 'design-a' }),
      node('b', 'TransportDisplay', { ...glass, displayId: 'design-b' }),
    ])
    const shared = addDisplayWidget(createDisplayDocument('design-a', 240, 320), 'Button')
    useGraphStore.getState().setDisplayDocument(shared)
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('design-b', 240, 320))

    useGraphStore.getState().adoptScreenDesign('b', 'design-a')

    const state = useGraphStore.getState()
    expect(state.nodes.find((entry) => entry.id === 'b')!.data.properties.displayId).toBe('design-a')
    expect(state.nodes.find((entry) => entry.id === 'b')!.data.properties.tftLayout).toBe('Custom design')
    expect(state.nodes.find((entry) => entry.id === 'a')!.data.properties.displayId).toBe('design-a')
    expect(state.displayDocuments['design-b']).toBeUndefined()
    expect(state.displayDocuments['design-a'].widgets.map((widget) => widget.id)).toEqual(['button'])
  })

  it('leaves a panel alone when the design is a different size', () => {
    reset([
      node('a', 'TransportDisplay', { ...glass, displayId: 'tall' }),
      node('b', 'TransportDisplay', {
        partId: 'st7789-tft-240x240', tftRotation: '0', tftLayout: 'Custom design', displayId: 'square',
      }),
    ])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('tall', 240, 320))
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('square', 240, 240))

    useGraphStore.getState().adoptScreenDesign('b', 'tall')

    const state = useGraphStore.getState()
    expect(state.nodes.find((entry) => entry.id === 'b')!.data.properties.displayId).toBe('square')
    expect(state.displayDocuments.tall).toBeTruthy()
    expect(state.displayDocuments.square).toBeTruthy()
  })

  it('keeps a shared design until the last panel that names it is removed', () => {
    const part = { ...glass, displayId: 'shared' }
    reset([
      node('a', 'TransportDisplay', part),
      node('b', 'TransportDisplay', part),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('shared', 240, 320), 'Text'))

    useGraphStore.getState().removeNodeCompletely('a')
    expect(useGraphStore.getState().nodes.map((entry) => entry.id)).toEqual(['b'])
    expect(useGraphStore.getState().displayDocuments.shared.widgets.map((widget) => widget.id)).toEqual(['text'])

    useGraphStore.getState().removeNodeCompletely('b')
    expect(useGraphStore.getState().nodes).toEqual([])
    expect(useGraphStore.getState().displayDocuments).toEqual({})
  })

  it('copies one shared panel off the design and leaves the others on it', () => {
    const part = { ...glass, displayId: 'shared' }
    reset([
      node('a', 'TransportDisplay', part),
      node('b', 'TransportDisplay', part),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('shared', 240, 320), 'Button'))

    useGraphStore.getState().detachScreenDesign('b')

    const state = useGraphStore.getState()
    expect(state.nodes.find((entry) => entry.id === 'a')!.data.properties.displayId).toBe('shared')
    expect(state.nodes.find((entry) => entry.id === 'b')!.data.properties.displayId).toBe('b')
    expect(state.displayDocuments.shared.widgets.map((widget) => widget.id)).toEqual(['button'])
    expect(state.displayDocuments.b.widgets.map((widget) => widget.id)).toEqual(['button'])
    expect(state.displayDocuments.b).not.toBe(state.displayDocuments.shared)

    useGraphStore.getState().detachScreenDesign('a')
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'a')!.data.properties.displayId).toBe('shared')
  })

  it('still copies a design when a shared panel is duplicated', () => {
    const part = { ...glass, displayId: 'shared' }
    reset([
      node('a', 'TransportDisplay', part),
      node('b', 'TransportDisplay', part),
    ])
    useGraphStore.getState().setDisplayDocument(addDisplayWidget(createDisplayDocument('shared', 240, 320), 'Button'))

    useGraphStore.getState().duplicateNode('a')

    const state = useGraphStore.getState()
    const copy = state.nodes.find((entry) => entry.id !== 'a' && entry.id !== 'b')!
    const copyId = String(copy.data.properties.displayId)
    expect(copyId).toBe(copy.id)
    expect(state.nodes.find((entry) => entry.id === 'a')!.data.properties.displayId).toBe('shared')
    expect(state.nodes.find((entry) => entry.id === 'b')!.data.properties.displayId).toBe('shared')
    expect(state.displayDocuments.shared.widgets.map((widget) => widget.id)).toEqual(['button'])
    expect(state.displayDocuments[copyId].widgets.map((widget) => widget.id)).toEqual(['button'])
    expect(state.displayDocuments[copyId]).not.toBe(state.displayDocuments.shared)
  })

  it('does not re-fit a design while another panel names it', () => {
    const part = { ...glass, displayId: 'shared' }
    reset([
      node('a', 'TransportDisplay', part),
      node('b', 'TransportDisplay', part),
    ])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('shared', 240, 320, '0'))

    useGraphStore.getState().updateNodeProperty('a', 'tftRotation', '90')

    const document = useGraphStore.getState().displayDocuments.shared
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'a')!.data.properties.tftRotation).toBe('90')
    expect(document.designSize).toEqual({ width: 240, height: 320 })
    expect(document.orientation).toBe('0')
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'b')!.data.properties.tftRotation).toBe('0')
  })
})

// The trust rule (docs/development/patterns/graph-and-nodes.md): imported,
// shared or pattern-dropped content
// must not run FormulaPattern/FieldFormula/Code preview logic until the user
// explicitly trusts it. `loadGraph` itself just honours whatever `trusted`
// value its caller passes (the load paths in App.tsx/MenuBar.tsx are the ones
// responsible for forcing `false` on untrusted content) — these tests cover
// loadGraph's own defaulting plus the pattern-drop actions that must always
// force the workspace untrusted regardless of the current state.
describe('graphStore — hardware while a group is open', () => {
  beforeEach(() => reset())

  // Hardware only ever lives in the root graph, so every hardware question and
  // every hardware edit has to reach past whichever group is active.
  function enterAGroup(rootNodes: StudioNode[]) {
    reset(rootNodes)
    useGraphStore.setState({
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        g1: { id: 'g1', name: 'Pattern' },
      },
      graphData: { g1: { nodes: [node('inner', 'SolidColor')], edges: [] } },
    })
    useGraphStore.getState().enterGraph('g1')
  }

  it('still finds the board from inside a group', () => {
    enterAGroup([node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' })])
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(['inner'])
    expect(rootGraphNodes(useGraphStore.getState()).map((n) => n.id)).toEqual(['board-root'])
  })

  it('edits a hardware part in the root graph rather than silently doing nothing', () => {
    enterAGroup([node('board-root', 'Board', { profileId: '' })])
    useGraphStore.getState().updateNodeProperty('board-root', 'profileId', 'espressif-esp32-s3-devkitc-1')

    const board = rootGraphNodes(useGraphStore.getState()).find((n) => n.id === 'board-root')!
    expect(board.data.properties.profileId).toBe('espressif-esp32-s3-devkitc-1')
    // The group's own content is untouched.
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(['inner'])
  })

  it('adds a part to the bench, not into the open group', () => {
    enterAGroup([node('board-root', 'Board')])
    useGraphStore.getState().addNode(node('out', 'MatrixOutput', { width: 16, height: 16 }))

    expect(rootGraphNodes(useGraphStore.getState()).map((n) => n.id)).toEqual(['board-root', 'out'])
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(['inner'])
  })

  it('removes a part from the bench while a group is open', () => {
    enterAGroup([node('board-root', 'Board'), node('out', 'MatrixOutput')])
    useGraphStore.getState().removeNodeCompletely('out')

    expect(rootGraphNodes(useGraphStore.getState()).map((n) => n.id)).toEqual(['board-root'])
  })

  it('keeps a shared design until its last panel is removed from inside a group', () => {
    const part = {
      partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'shared',
    }
    enterAGroup([
      node('a', 'TransportDisplay', part),
      node('b', 'TransportDisplay', part),
    ])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('shared', 240, 320))

    useGraphStore.getState().removeNodeCompletely('a')
    expect(useGraphStore.getState().displayDocuments.shared).toBeTruthy()
    expect(useGraphStore.getState().nodes.map((entry) => entry.id)).toEqual(['inner'])

    useGraphStore.getState().removeNodeCompletely('b')
    expect(useGraphStore.getState().displayDocuments).toEqual({})
    expect(rootGraphNodes(useGraphStore.getState())).toEqual([])
  })

  it('turns a VU meter standalone when its selected matrix is removed', () => {
    reset([
      node('out', 'MatrixOutput'),
      node('vu', 'StereoVuMeter', { targetOutputId: 'out', leftLedCount: 16, rightLedCount: 16 }),
    ])

    useGraphStore.getState().removeNodeCompletely('out')

    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'vu')?.data.properties.targetOutputId)
      .toBe('')
  })

  it('leaves a non-hardware node added inside a group in that group', () => {
    enterAGroup([node('board-root', 'Board')])
    useGraphStore.getState().addNode(node('plasma', 'Plasma'))

    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(['inner', 'plasma'])
    expect(rootGraphNodes(useGraphStore.getState()).map((n) => n.id)).toEqual(['board-root'])
  })
})

describe('graphStore — undoing a hardware edit made inside a group', () => {
  let gid = ''

  beforeEach(() => {
    vi.useFakeTimers()
    reset([
      node('board-root', 'Board', { profileId: '', brightness: 200 }),
      node('sc', 'SolidColor', { r: 0 }),
    ])
    gid = useGraphStore.getState().createGroup('P', ['sc'])
    useGraphStore.getState().enterGraph(gid)
    // Flush the debounced push the setup itself queued, then start each test
    // from an empty stack so it counts only its own steps.
    vi.advanceTimersByTime(400)
    useGraphStore.temporal.getState().clear()
  })
  afterEach(() => vi.useRealTimers())

  // `enterGraph` finishes in a microtask (restoring that graph's own stacks and
  // resuming tracking), which a synchronous test body never lets run.
  const enter = async (id: string) => {
    useGraphStore.getState().enterGraph(id)
    await Promise.resolve()
    vi.advanceTimersByTime(400)
  }

  const board = () => rootGraphNodes(useGraphStore.getState()).find((n) => n.id === 'board-root')!

  it('undoes a hardware property edit without leaving the group', () => {
    useGraphStore.getState().updateNodeProperty('board-root', 'brightness', 40)
    vi.advanceTimersByTime(400)
    expect(board().data.properties.brightness).toBe(40)
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

    useGraphStore.temporal.getState().undo()
    expect(board().data.properties.brightness).toBe(200)
    expect(useGraphStore.getState().activeGraphId).toBe(gid)

    useGraphStore.temporal.getState().redo()
    expect(board().data.properties.brightness).toBe(40)
  })

  it('collapses a hardware slider drag into one step, like any other edit', () => {
    for (let v = 1; v <= 5; v++) {
      useGraphStore.getState().updateNodeProperty('board-root', 'brightness', v * 10)
      vi.advanceTimersByTime(100)
    }
    vi.advanceTimersByTime(400)

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)
    useGraphStore.temporal.getState().undo()
    expect(board().data.properties.brightness).toBe(200)
  })

  it('interleaves hardware and group edits in one history', () => {
    useGraphStore.getState().updateNodeProperty('board-root', 'brightness', 40)
    vi.advanceTimersByTime(400)
    useGraphStore.getState().updateNodeProperty('sc', 'r', 9)
    vi.advanceTimersByTime(400)

    const temporal = useGraphStore.temporal.getState()
    temporal.undo()
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(0)
    expect(board().data.properties.brightness).toBe(40)

    temporal.undo()
    expect(board().data.properties.brightness).toBe(200)
  })

  it('undoes a part added to the bench from inside the group', () => {
    useGraphStore.getState().addNode(node('out', 'MatrixOutput', { width: 16, height: 16 }))
    vi.advanceTimersByTime(400)
    expect(rootGraphNodes(useGraphStore.getState()).some((n) => n.id === 'out')).toBe(true)

    useGraphStore.temporal.getState().undo()
    expect(rootGraphNodes(useGraphStore.getState()).some((n) => n.id === 'out')).toBe(false)
  })

  it('never rolls back the parent graph a later visit has moved on from', async () => {
    // The step recorded here remembers the root as it stood now; the user then
    // leaves, edits the root directly, and comes back. Undoing must not put
    // the root back to that stale memory.
    useGraphStore.getState().updateNodeProperty('board-root', 'brightness', 40)
    vi.advanceTimersByTime(400)

    await enter(ROOT_GRAPH_ID)
    useGraphStore.getState().addNode(node('out', 'MatrixOutput'))
    vi.advanceTimersByTime(400)
    await enter(gid)

    useGraphStore.temporal.getState().undo()
    expect(rootGraphNodes(useGraphStore.getState()).some((n) => n.id === 'out')).toBe(true)
  })
})

describe('graphStore — trust boundary', () => {
  beforeEach(() => {
    reset()
    clearPatternContentTrustForTests()
  })

  it('loadGraph defaults to trusted when the workspace omits the field (legacy/local data)', () => {
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor')], [])
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('loadGraph keeps content from elsewhere untrusted while it holds unknown code', () => {
    useGraphStore.getState().loadGraph([node('f', 'FormulaPattern', { formula: 'x' })], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('opens content from elsewhere trusted when nothing in it needs trusting', () => {
    // A shared or imported project made of ordinary nodes has nothing to hold
    // back, so it is not held back.
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor')], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('remembers code made in a trusted project, so it is known in every later project', () => {
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor')], [])
    useGraphStore.setState({ nodes: [...useGraphStore.getState().nodes, node('f', 'FormulaPattern', { formula: 'mine' })] })
    // The same code arriving later from a file (or a saved pattern) is the
    // user's own, wherever it sits on the canvas.
    const moved = { ...node('f2', 'FormulaPattern', { formula: 'mine' }), position: { x: 400, y: 90 } }
    useGraphStore.getState().loadGraph([moved], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('remembers what the user trusts, for good, across projects and reloads', () => {
    const theirs = node('f', 'Code', { code: 'return x' })
    useGraphStore.getState().loadGraph([theirs], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(false)
    useGraphStore.getState().setTrusted(true)

    reloadKnownContentForTests()
    useGraphStore.getState().loadGraph([node('other', 'SolidColor'), { ...theirs, id: 'again' }], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('does not carry trust over to code that has been changed', () => {
    useGraphStore.getState().loadGraph([node('f', 'Code', { code: 'return x' })], [], { trusted: false })
    useGraphStore.getState().setTrusted(true)
    useGraphStore.getState().loadGraph([node('f', 'Code', { code: 'fetch(evil)' })], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('becomes trusted again once the unknown code is removed', () => {
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor'), node('f', 'Code', { code: '?' })], [], { trusted: false })
    expect(useGraphStore.getState().trusted).toBe(false)
    useGraphStore.setState({ nodes: useGraphStore.getState().nodes.filter((n) => n.id !== 'f') })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('does not launder unknown code through the clipboard into a trusted project', () => {
    useGraphStore.getState().loadGraph([node('f', 'Code', { code: 'theirs' })], [], { trusted: false })
    useGraphStore.getState().copyNode('f')
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor')], [])
    expect(useGraphStore.getState().trusted).toBe(true)
    useGraphStore.getState().pasteNode({ x: 0, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('loadGraph honours an explicit trusted:true from its caller', () => {
    useGraphStore.setState({ trusted: false })
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor')], [], { trusted: true })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('instantiatePattern forces the workspace untrusted even if it was already trusted', () => {
    expect(useGraphStore.getState().trusted).toBe(true)
    const saved = {
      id: 'p1', name: 'MyPattern', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('f', 'FormulaPattern')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern
    useGraphStore.getState().instantiatePattern(saved, { x: 0, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('createCollectionFromPatterns forces the workspace untrusted', () => {
    expect(useGraphStore.getState().trusted).toBe(true)
    const saved = [{
      id: 'p1', name: 'Aurora', createdAt: 1,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('a', 'FieldFormula'), node('out-a', 'GroupOutput')], edges: [] },
    }] as import('../patterns/patternLibrary').SavedPattern[]
    useGraphStore.getState().createCollectionFromPatterns(saved, { x: 0, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('addPatternToCollection forces the workspace untrusted', () => {
    reset([node('coll', 'PatternCollection', { patternIds: [] })], [])
    const saved = {
      id: 'p1', name: 'Aurora', createdAt: 1,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('a', 'FieldFormula'), node('out-a', 'GroupOutput')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern
    expect(useGraphStore.getState().trusted).toBe(true)
    useGraphStore.getState().addPatternToCollection('coll', saved)
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  it('remembers an explicitly-trusted pattern so dropping it again does not re-force untrusted', () => {
    const saved = {
      id: 'p1', name: 'MyPattern', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('a', 'FormulaPattern')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern

    useGraphStore.getState().instantiatePattern(saved, { x: 0, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(false)

    // "Trust and run": approves the workspace and remembers this pattern's content.
    useGraphStore.getState().setTrusted(true)
    expect(useGraphStore.getState().trusted).toBe(true)

    // Dropping the exact same saved pattern again should no longer re-untrust.
    useGraphStore.getState().instantiatePattern(saved, { x: 100, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(true)
  })

  it('still forces untrusted for a pattern whose content differs from any previously-trusted one', () => {
    const savedA = {
      id: 'p1', name: 'MyPattern', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('a', 'FormulaPattern')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern
    const savedB = {
      id: 'p2', name: 'OtherPattern', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('b', 'Code')], edges: [] },
    } as unknown as import('../patterns/patternLibrary').SavedPattern

    useGraphStore.getState().instantiatePattern(savedA, { x: 0, y: 0 })
    useGraphStore.getState().setTrusted(true)

    useGraphStore.getState().instantiatePattern(savedB, { x: 100, y: 0 })
    expect(useGraphStore.getState().trusted).toBe(false)
  })

  /*
   * A pattern of ordinary nodes behaves identically trusted or not, so adding
   * one must not untrust the workspace. It used to, which left a project of
   * the user's own saved patterns unable to prepare display images for the
   * capacity check, with no banner anywhere offering to trust it back.
   */
  it('keeps the workspace trusted for patterns with nothing trust holds back', () => {
    reset([node('coll', 'PatternCollection', { patternIds: [] })], [])
    const ordinary = [{
      id: 'p1', name: 'Aurora', createdAt: 1,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('a', 'SolidColor'), node('out-a', 'GroupOutput')], edges: [] },
    }] as import('../patterns/patternLibrary').SavedPattern[]
    useGraphStore.getState().instantiatePattern(ordinary[0], { x: 0, y: 0 })
    useGraphStore.getState().createCollectionFromPatterns(ordinary, { x: 0, y: 0 })
    useGraphStore.getState().addPatternToCollection('coll', ordinary[0])
    useGraphStore.getState().addPatternsToCollection('coll', ordinary)
    expect(useGraphStore.getState().trusted).toBe(true)
  })
})

describe('graphStore — splice & spread', () => {
  beforeEach(() => reset())

  const at = (n: StudioNode, x: number, y = 0): StudioNode => ({ ...n, position: { x, y } })

  it('insertNodeOnEdge rewires source → new → target and drops the old edge', () => {
    reset(
      [at(node('sc', 'SolidColor', { r: 0, g: 0, b: 255 }), 0), at(node('out', 'MatrixOutput'), 600)],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().insertNodeOnEdge(node('inv', 'Invert'), 'e1', 'frame', 'frame')
    const s = useGraphStore.getState()
    expect(s.nodes.some((n) => n.id === 'inv')).toBe(true)
    expect(s.edges.some((e) => e.id === 'e1')).toBe(false)
    expect(s.edges.some((e) => e.source === 'sc' && e.target === 'inv' && e.targetHandle === 'frame')).toBe(true)
    expect(s.edges.some((e) => e.source === 'inv' && e.target === 'out' && e.targetHandle === 'frame')).toBe(true)
  })

  it('Blend declares A as its frame-noodle splice input', () => {
    const blend = NODE_LIBRARY.find((n) => n.type === 'Blend')!
    expect(blend.spliceInput).toBe('a')
    expect(blend.inputs.find((p) => p.id === blend.spliceInput)?.dataType).toBe('frame')
    expect(blend.outputs.some((p) => p.dataType === 'frame')).toBe(true)
  })

  it('inserts Blend between frame nodes through its A input', () => {
    reset(
      [at(node('sc', 'SolidColor'), 0), at(node('out', 'MatrixOutput'), 600)],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().insertNodeOnEdge(node('blend', 'Blend'), 'e1', 'a', 'frame')
    const s = useGraphStore.getState()
    expect(s.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'sc', sourceHandle: 'frame', target: 'blend', targetHandle: 'a' }),
      expect.objectContaining({ source: 'blend', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }),
    ]))
    expect(s.edges.some((e) => e.target === 'blend' && e.targetHandle === 'b')).toBe(false)
  })

  it('splices an existing unconnected node into a noodle without duplicating it', () => {
    reset(
      [at(node('sc', 'SolidColor'), 0), at(node('inv', 'Invert'), 300), at(node('out', 'MatrixOutput'), 600)],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().spliceNodeOnEdge('inv', 'e1', 'frame', 'frame')
    const s = useGraphStore.getState()
    expect(s.nodes.filter((n) => n.id === 'inv')).toHaveLength(1)
    expect(s.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'sc', target: 'inv', targetHandle: 'frame' }),
      expect.objectContaining({ source: 'inv', sourceHandle: 'frame', target: 'out' }),
    ]))
    expect(s.edges.some((e) => e.id === 'e1')).toBe(false)
  })

  it('does not splice a canvas node that already has a connection', () => {
    reset(
      [at(node('sc', 'SolidColor'), 0), at(node('inv', 'Invert'), 300), at(node('out', 'MatrixOutput'), 600)],
      [edge('e1', 'sc', 'frame', 'out', 'frame'), edge('existing', 'sc', 'frame', 'inv', 'frame')],
    )
    useGraphStore.getState().spliceNodeOnEdge('inv', 'e1', 'frame', 'frame')
    expect(useGraphStore.getState().edges.map((e) => e.id)).toEqual(['e1', 'existing'])
  })

  it('spreadNodes pushes a cramped target node rightward, leaving roomy ones alone', () => {
    reset(
      [at(node('sc', 'SolidColor'), 0), at(node('bm', 'BrightnessMod'), 30), at(node('out', 'MatrixOutput'), 1000)],
      [edge('e1', 'sc', 'frame', 'bm', 'frame'), edge('e2', 'bm', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().spreadNodes()
    const pos = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)!.position.x
    // bm was 30px from sc (overlapping) → pushed clear of sc's right edge + gap.
    expect(pos('bm')).toBeGreaterThanOrEqual(180 + 60)
    // out already had ample room → untouched.
    expect(pos('out')).toBe(1000)
  })

  it('spreadNodes leaves a vertically stacked pair alone', () => {
    reset(
      [at(node('sc', 'SolidColor'), 0, 0), at(node('out', 'MatrixOutput'), 0, 300)],
      [edge('e1', 'sc', 'frame', 'out', 'frame')],
    )
    useGraphStore.getState().spreadNodes()
    // Same column but well separated vertically → the noodle is fine, no nudge.
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'out')!.position.x).toBe(0)
  })
})

describe('graphStore — collection section tags', () => {
  beforeEach(() => reset())

  const sections = (collId: string, groupId: string) =>
    (useGraphStore.getState().nodes.find((n) => n.id === collId)!.data.properties as { patternSections?: Record<string, string[]> })
      .patternSections?.[groupId]

  it('togglePatternSection adds and removes a section, pruning the empty entry', () => {
    reset([node('coll', 'PatternCollection', { patternIds: ['g1'], patternSections: {} })])
    const toggle = useGraphStore.getState().togglePatternSection

    toggle('coll', 'g1', 'drop')
    expect(sections('coll', 'g1')).toEqual(['drop'])

    toggle('coll', 'g1', 'chorus')
    expect(sections('coll', 'g1')).toEqual(['drop', 'chorus'])

    toggle('coll', 'g1', 'drop')        // remove
    expect(sections('coll', 'g1')).toEqual(['chorus'])

    toggle('coll', 'g1', 'chorus')      // now empty → entry pruned
    expect(sections('coll', 'g1')).toBeUndefined()
  })

  it('setPatternSections bulk-sets the "all" chip and clears back to any on re-toggle', () => {
    reset([node('coll', 'PatternCollection', { patternIds: ['g1'], patternSections: {} })])
    const setAll = useGraphStore.getState().setPatternSections
    const allSections = ['intro', 'verse', 'buildup', 'drop', 'chorus', 'bridge', 'outro']

    setAll('coll', 'g1', allSections)
    expect(sections('coll', 'g1')).toEqual(allSections)

    setAll('coll', 'g1', [])   // clearing back to "any" prunes the entry
    expect(sections('coll', 'g1')).toBeUndefined()
  })

  it('removeFromCollection drops the pattern and its section tags', () => {
    reset([node('coll', 'PatternCollection', { patternIds: ['g1', 'g2'], patternSections: { g1: ['drop'], g2: ['verse'] } })])
    useGraphStore.setState((s) => ({ graphData: { ...s.graphData, g1: { nodes: [], edges: [] } } }))

    useGraphStore.getState().removeFromCollection('coll', 'g1')
    const props = useGraphStore.getState().nodes.find((n) => n.id === 'coll')!.data.properties as { patternIds: string[]; patternSections: Record<string, string[]> }
    expect(props.patternIds).toEqual(['g2'])
    expect(props.patternSections).toEqual({ g2: ['verse'] })
  })
})

describe('graphStore — group input roles', () => {
  beforeEach(() => reset())

  const groupInput = (id: string, paramId: string, dataType = 'float'): StudioNode => ({
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'In', nodeType: 'GroupInput', category: 'composite', properties: { paramId }, inputs: [], outputs: [{ id: 'out', dataType }] },
  } as unknown as StudioNode)
  const outType = (id: string) =>
    (useGraphStore.getState().nodes.find((n) => n.id === id)!.data.outputs as { dataType?: string }[])[0].dataType

  it('addGroupInput is a no-op at the root graph', () => {
    reset([node('sc', 'SolidColor')])
    useGraphStore.getState().addGroupInput()
    expect(useGraphStore.getState().nodes).toHaveLength(1)
  })

  it('addGroupInput adds a role-defaulted GroupInput inside a group and selects it', () => {
    reset([])
    useGraphStore.setState({ activeGraphId: 'g1', graphs: { g1: { id: 'g1', name: 'P' } } as never })
    useGraphStore.getState().addGroupInput()
    const s = useGraphStore.getState()
    const gi = s.nodes.find((n) => n.data.nodeType === 'GroupInput')!
    expect(gi.data.properties.paramId).toBe('reactivity')
    expect(s.selectedNodeId).toBe(gi.id)
  })

  it('setGroupInputRole keeps float edges for float roles but retypes + unwires for palette', () => {
    reset([groupInput('gi', 'reactivity'), node('bm', 'BrightnessMod')], [edge('e', 'gi', 'out', 'bm', 'brightness')])

    useGraphStore.getState().setGroupInputRole('gi', 'speed')   // float → float
    expect(useGraphStore.getState().nodes[0].data.properties.paramId).toBe('speed')
    expect(outType('gi')).toBe('float')
    expect(useGraphStore.getState().edges).toHaveLength(1)      // edge kept

    useGraphStore.getState().setGroupInputRole('gi', 'palette') // float → palette
    expect(outType('gi')).toBe('palette')
    expect(useGraphStore.getState().edges).toHaveLength(0)      // mismatched edge dropped
  })

  it('setGroupInputRole maps the empty role back to a plain input id', () => {
    reset([groupInput('gi', 'palette', 'palette')])
    useGraphStore.getState().setGroupInputRole('gi', '')
    expect(useGraphStore.getState().nodes[0].data.properties.paramId).toBe('param0')
    expect(outType('gi')).toBe('float')
  })
})

describe('graphStore — undo coalescing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    reset([node('sc', 'SolidColor', { r: 0 })])
    // reset() itself flows through the debounced handleSet — flush that
    // pending call before starting the burst under test, else its stale
    // pre-reset pastState leaks into the burst's snapshot.
    vi.advanceTimersByTime(400)
    useGraphStore.temporal.getState().clear()
  })
  afterEach(() => vi.useRealTimers())

  it('collapses a burst of updateNodeProperty calls (a slider drag) into one undo step', () => {
    // Simulate a slider firing onChange on every tick of a drag.
    for (let r = 1; r <= 10; r++) {
      useGraphStore.getState().updateNodeProperty('sc', 'r', r)
      vi.advanceTimersByTime(100) // well under the 400ms debounce window
    }
    vi.advanceTimersByTime(400) // let the trailing debounce fire

    expect(useGraphStore.getState().nodes[0].data.properties.r).toBe(10)
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

    useGraphStore.temporal.getState().undo()
    // Undo restores the value from *before the whole burst*, not just the last tick.
    expect(useGraphStore.getState().nodes[0].data.properties.r).toBe(0)
  })

  it('records separate undo steps for edits separated by a pause', () => {
    useGraphStore.getState().updateNodeProperty('sc', 'r', 1)
    vi.advanceTimersByTime(400)
    useGraphStore.getState().updateNodeProperty('sc', 'r', 2)
    vi.advanceTimersByTime(400)

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(2)
  })

  it('a single Undo after a drag restores the pre-drag position', () => {
    const { onNodesChange } = useGraphStore.getState()
    // Simulate React Flow's per-pointer-move onNodesChange calls during a drag.
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 10, y: 0 }, dragging: true }])
    vi.advanceTimersByTime(16)
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 30, y: 0 }, dragging: true }])
    vi.advanceTimersByTime(16)
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 50, y: 0 }, dragging: false }])
    vi.advanceTimersByTime(400)

    expect(useGraphStore.getState().nodes[0].position).toEqual({ x: 50, y: 0 })
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

    useGraphStore.temporal.getState().undo()
    expect(useGraphStore.getState().nodes[0].position).toEqual({ x: 0, y: 0 })
  })

  it('selecting a node with no drag does not create an undo entry', () => {
    const { onNodesChange } = useGraphStore.getState()
    onNodesChange([{ id: 'sc', type: 'select', selected: true }])
    vi.advanceTimersByTime(400)

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
  })

  it('a single Undo after click-to-select then drag restores position (selection stays untracked)', () => {
    const { onNodesChange } = useGraphStore.getState()
    onNodesChange([{ id: 'sc', type: 'select', selected: true }])
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 10, y: 0 }, dragging: true }])
    vi.advanceTimersByTime(16)
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 50, y: 0 }, dragging: false }])
    vi.advanceTimersByTime(400)

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

    useGraphStore.temporal.getState().undo()
    expect(useGraphStore.getState().nodes[0].position).toEqual({ x: 0, y: 0 })
  })

  it('folds two drags separated by a short pause into one undo step', () => {
    const { onNodesChange } = useGraphStore.getState()
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 10, y: 0 }, dragging: true }])
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 20, y: 0 }, dragging: false }])
    vi.advanceTimersByTime(100) // well under the 400ms debounce window
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 30, y: 0 }, dragging: true }])
    onNodesChange([{ id: 'sc', type: 'position', position: { x: 40, y: 0 }, dragging: false }])
    vi.advanceTimersByTime(400)

    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(1)

    useGraphStore.temporal.getState().undo()
    expect(useGraphStore.getState().nodes[0].position).toEqual({ x: 0, y: 0 })
  })
})

describe('matrixTileLayout', () => {
  it('is null when there is no MatrixOutput, or layout is not panels, or there is only one tile', () => {
    expect(matrixTileLayout([])).toBeNull()
    expect(matrixTileLayout([node('out', 'MatrixOutput', { layout: 'matrix', tilesX: 4, tilesY: 4 })])).toBeNull()
    expect(matrixTileLayout([node('out', 'MatrixOutput', { layout: 'panels', tilesX: 1, tilesY: 1 })])).toBeNull()
  })

  it('returns the clamped tile grid for a panels layout', () => {
    const nodes = [node('out', 'MatrixOutput', { layout: 'panels', tilesX: 2, tilesY: 3 })]
    expect(matrixTileLayout(nodes)).toEqual({ tilesX: 2, tilesY: 3 })
    expect(matrixTileLayout([node('out', 'MatrixOutput', { layout: 'panels', tilesX: 99, tilesY: 0 })]))
      .toEqual({ tilesX: 16, tilesY: 1 })
  })
})

describe('graphStore — orphaned subgraph pruning', () => {
  beforeEach(() => {
    reset()
    useGraphStore.temporal.getState().clear()
  })

  function makeGroup(): { gid: string; groupNodeId: string } {
    reset([node('sc', 'SolidColor', { r: 255, g: 0, b: 0 })])
    const gid = useGraphStore.getState().createGroup('P', ['sc'])
    const groupNode = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'Group')!
    return { gid, groupNodeId: groupNode.id }
  }

  it('drops a deleted Group node\'s subgraph once nothing references it', () => {
    const { gid, groupNodeId } = makeGroup()
    useGraphStore.getState().deleteNode(groupNodeId)
    useGraphStore.temporal.getState().clear()   // the deletion has aged out of undo
    useGraphStore.getState().pruneOrphanGraphs()
    const s = useGraphStore.getState()
    expect(s.graphData[gid]).toBeUndefined()
    expect(s.graphs[gid]).toBeUndefined()
  })

  it('keeps a deleted Group\'s subgraph while an undo snapshot references it', () => {
    const { gid, groupNodeId } = makeGroup()
    const preDelete = useGraphStore.getState().nodes
    useGraphStore.getState().deleteNode(groupNodeId)
    useGraphStore.temporal.setState({ pastStates: [{ nodes: preDelete, edges: [] }], futureStates: [] })
    useGraphStore.getState().pruneOrphanGraphs()
    expect(useGraphStore.getState().graphData[gid]).toBeTruthy()
  })

  it('keeps a subgraph referenced only from the clipboard', () => {
    const { gid, groupNodeId } = makeGroup()
    useGraphStore.getState().copyNode(groupNodeId)
    useGraphStore.getState().deleteNode(groupNodeId)
    useGraphStore.temporal.getState().clear()
    useGraphStore.getState().pruneOrphanGraphs()
    expect(useGraphStore.getState().graphData[gid]).toBeTruthy()
  })

  it('keeps collection patterns and nested group references, drops the rest', () => {
    reset([node('coll', 'PatternCollection', { patternIds: ['g1'] })])
    useGraphStore.setState((s) => ({
      graphData: {
        // g1 is collected; its subgraph nests a Group referencing g2.
        g1: { nodes: [node('inner', 'Group', { groupId: 'g2' })], edges: [] },
        g2: { nodes: [], edges: [] },
        zombie: { nodes: [], edges: [] },
      },
      graphs: {
        ...s.graphs,
        g1: { id: 'g1', name: 'A' },
        g2: { id: 'g2', name: 'B' },
        zombie: { id: 'zombie', name: 'Z' },
      },
    }))
    useGraphStore.getState().pruneOrphanGraphs()
    const s = useGraphStore.getState()
    expect(s.graphData.g1).toBeTruthy()
    expect(s.graphData.g2).toBeTruthy()
    expect(s.graphData.zombie).toBeUndefined()
    expect(s.graphs.zombie).toBeUndefined()
  })

  it('loadGraph sweeps subgraphs nothing in the loaded workspace references', () => {
    useGraphStore.getState().loadGraph(
      [node('out', 'MatrixOutput')],
      [],
      {
        graphData: { zombie: { nodes: [], edges: [] } },
        graphs: { zombie: { id: 'zombie', name: 'Z' } },
        activeGraphId: ROOT_GRAPH_ID,
      },
    )
    const s = useGraphStore.getState()
    expect(s.graphData.zombie).toBeUndefined()
    expect(s.graphs.zombie).toBeUndefined()
  })
})

describe('reachableGroupRegistry', () => {
  it('collects a group referenced directly by a node list', () => {
    const nodes = [node('g', 'Group', { groupId: 'g1' })]
    const graphData = { g1: { nodes: [node('sc', 'SolidColor')], edges: [] } }

    expect(reachableGroupRegistry(nodes, graphData)).toEqual({ g1: graphData.g1 })
  })

  it('recurses into nested Group references', () => {
    const nodes = [node('g', 'Group', { groupId: 'g1' })]
    const graphData = {
      g1: { nodes: [node('inner', 'Group', { groupId: 'g2' })], edges: [] },
      g2: { nodes: [node('sc', 'SolidColor')], edges: [] },
    }

    expect(reachableGroupRegistry(nodes, graphData)).toEqual(graphData)
  })

  it('follows PatternCollection patternIds too', () => {
    const nodes = [node('coll', 'PatternCollection', { patternIds: ['g1', 'g2'] })]
    const graphData = {
      g1: { nodes: [], edges: [] },
      g2: { nodes: [], edges: [] },
    }

    expect(reachableGroupRegistry(nodes, graphData)).toEqual(graphData)
  })

  it('omits groups nothing in the given node list references', () => {
    const nodes = [node('g', 'Group', { groupId: 'g1' })]
    const graphData = {
      g1: { nodes: [], edges: [] },
      unrelated: { nodes: [], edges: [] },
    }

    expect(reachableGroupRegistry(nodes, graphData)).toEqual({ g1: graphData.g1 })
  })

  it('returns an empty registry when nothing is referenced', () => {
    expect(reachableGroupRegistry([node('sc', 'SolidColor')], { orphan: { nodes: [], edges: [] } })).toEqual({})
  })
})

describe('graphStore — performance control deck', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    reset([
      node('sc', 'SolidColor', { r: 10 }),
      node('out', 'MatrixOutput', { brightness: 200 }),
    ])
    vi.advanceTimersByTime(400)
    useGraphStore.temporal.getState().clear()
  })
  afterEach(() => vi.useRealTimers())

  it('pinProperty adds a pin derived from the node\'s current value, unpinProperty removes it', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    let pins = useGraphStore.getState().performanceDeck.pins
    expect(pins).toHaveLength(1)
    expect(pins[0]).toMatchObject({ nodeId: 'sc', propertyKey: 'r' })

    // Pinning the same node+property again is a no-op, not a duplicate.
    useGraphStore.getState().pinProperty('sc', 'r')
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(1)

    useGraphStore.getState().unpinProperty(pins[0].id)
    pins = useGraphStore.getState().performanceDeck.pins
    expect(pins).toHaveLength(0)
  })

  it('MatrixOutput.brightness is pinnable via pinProperty (regression: not blocked like nodePresets)', () => {
    useGraphStore.getState().pinProperty('out', 'brightness')
    const pins = useGraphStore.getState().performanceDeck.pins
    expect(pins).toHaveLength(1)
    expect(pins[0].propertyKey).toBe('brightness')
  })

  it('saveScene snapshots current pin values; recallScene restores them in one undo-free step', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    const pinId = useGraphStore.getState().performanceDeck.pins[0].id

    const sceneId = useGraphStore.getState().saveScene('Scene A')
    expect(useGraphStore.getState().performanceDeck.scenes[0].values[pinId]).toBe(10)

    useGraphStore.getState().updateNodeProperty('sc', 'r', 99)
    vi.advanceTimersByTime(400)
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(99)

    const pastBefore = useGraphStore.temporal.getState().pastStates.length
    useGraphStore.getState().recallScene(sceneId)
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(10)
    // recallScene is excluded from undo entirely — no new history entry.
    expect(useGraphStore.temporal.getState().pastStates.length).toBe(pastBefore)
  })

  it('updateScene overwrites an existing scene; deleteScene removes it', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    const sceneId = useGraphStore.getState().saveScene('Scene A')
    useGraphStore.getState().updateNodeProperty('sc', 'r', 42)
    vi.advanceTimersByTime(400)
    useGraphStore.getState().updateScene(sceneId)
    const pinId = useGraphStore.getState().performanceDeck.pins[0].id
    expect(useGraphStore.getState().performanceDeck.scenes[0].values[pinId]).toBe(42)

    useGraphStore.getState().deleteScene(sceneId)
    expect(useGraphStore.getState().performanceDeck.scenes).toHaveLength(0)
  })

  it('deleting a pinned node drops its pin (deleteNode and deleteSelection)', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(1)
    useGraphStore.getState().deleteNode('sc')
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(0)

    reset([node('sc2', 'SolidColor', { r: 1 })])
    useGraphStore.getState().pinProperty('sc2', 'r')
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: true })) }))
    useGraphStore.getState().deleteSelection()
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(0)
  })

  const live = (id: string, key: string) =>
    useGraphStore.getState().nodes.find((n) => n.id === id)!.data.properties[key]
  /** Let the pause around a panic end, as it does before any real edit. */
  const settle = async () => { await Promise.resolve(); await Promise.resolve() }

  it('a save during panic keeps the values Restore would put back', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    useGraphStore.getState().panic()
    const saved = captureWorkspace(useGraphStore.getState())
    expect(live('out', 'brightness')).toBe(0)
    expect(saved.nodes.find((n) => n.id === 'out')!.data.properties.brightness).toBe(200)
    expect(saved.nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(10)
    expect(saved).not.toHaveProperty('panicRestoreValues')
  })

  it('undo and redo across a panic never bring its zeros back', async () => {
    useGraphStore.getState().panic()
    await settle()
    useGraphStore.getState().updateNodeProperty('sc', 'g', 77)
    vi.advanceTimersByTime(400)
    useGraphStore.getState().restorePanic()
    await settle()

    useGraphStore.temporal.getState().undo()
    expect(live('sc', 'g')).not.toBe(77)
    expect(live('out', 'brightness')).toBe(200)
    useGraphStore.temporal.getState().redo()
    expect(live('sc', 'g')).toBe(77)
    expect(live('out', 'brightness')).toBe(200)
  })

  it('undo during panic stays dark, and Restore still works', async () => {
    useGraphStore.getState().updateNodeProperty('sc', 'g', 77)
    vi.advanceTimersByTime(400)
    useGraphStore.getState().panic()
    await settle()
    useGraphStore.temporal.getState().undo()
    expect(live('sc', 'g')).not.toBe(77)
    expect(useGraphStore.getState().panicActive).toBe(true)
    expect(live('out', 'brightness')).toBe(0)
    useGraphStore.getState().restorePanic()
    expect(live('out', 'brightness')).toBe(200)
  })

  it('selecting a node during panic is not an undo step', async () => {
    useGraphStore.getState().panic()
    await settle()
    const before = useGraphStore.temporal.getState().pastStates.length
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: true })) }))
    vi.advanceTimersByTime(400)
    expect(useGraphStore.temporal.getState().pastStates.length).toBe(before)
  })

  it('panic zeros pinned numeric/boolean properties plus MatrixOutput.brightness, restorePanic reverses it, both excluded from undo', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    const pastBefore = useGraphStore.temporal.getState().pastStates.length

    useGraphStore.getState().panic()
    let s = useGraphStore.getState()
    expect(s.panicActive).toBe(true)
    expect(s.nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(0)
    // MatrixOutput.brightness always goes dark on panic, pinned or not.
    expect(s.nodes.find((n) => n.id === 'out')!.data.properties.brightness).toBe(0)
    expect(useGraphStore.temporal.getState().pastStates.length).toBe(pastBefore)

    // Re-entrant: a second panic while already active is a no-op, not an
    // overwrite of the restore snapshot.
    useGraphStore.getState().panic()
    expect(useGraphStore.getState().panicRestoreValues).toEqual(s.panicRestoreValues)

    useGraphStore.getState().restorePanic()
    s = useGraphStore.getState()
    expect(s.panicActive).toBe(false)
    expect(s.nodes.find((n) => n.id === 'sc')!.data.properties.r).toBe(10)
    expect(s.nodes.find((n) => n.id === 'out')!.data.properties.brightness).toBe(200)
    expect(useGraphStore.temporal.getState().pastStates.length).toBe(pastBefore)
  })

  it('addMidiBinding replaces any existing binding for the same target; removeMidiBinding deletes it', () => {
    useGraphStore.getState().pinProperty('sc', 'r')
    const pinId = useGraphStore.getState().performanceDeck.pins[0].id
    useGraphStore.getState().addMidiBinding({ target: { kind: 'pin', pinId }, message: 'cc', channel: 0, number: 1 })
    useGraphStore.getState().addMidiBinding({ target: { kind: 'pin', pinId }, message: 'cc', channel: 0, number: 74 })
    const bindings = useGraphStore.getState().performanceDeck.midiBindings
    expect(bindings).toHaveLength(1)
    expect(bindings[0].number).toBe(74)

    useGraphStore.getState().removeMidiBinding(bindings[0].id)
    expect(useGraphStore.getState().performanceDeck.midiBindings).toHaveLength(0)
  })

  it('addKeyBinding replaces any existing binding for the same combo; removeKeyBinding deletes it', () => {
    useGraphStore.getState().addKeyBinding({ combo: 'F7', action: { type: 'panic' } })
    useGraphStore.getState().addKeyBinding({ combo: 'F7', action: { type: 'pinNudge', pinId: 'p1', delta: 1 } })
    const bindings = useGraphStore.getState().performanceDeck.keyBindings
    expect(bindings).toHaveLength(1)
    expect(bindings[0].action).toEqual({ type: 'pinNudge', pinId: 'p1', delta: 1 })

    useGraphStore.getState().removeKeyBinding(bindings[0].id)
    expect(useGraphStore.getState().performanceDeck.keyBindings).toHaveLength(0)
  })

  it('loadGraph on a workspace with no performanceDeck key produces a blank deck without throwing (migration)', () => {
    expect(() =>
      useGraphStore.getState().loadGraph([node('out2', 'MatrixOutput')], [], {
        activeGraphId: ROOT_GRAPH_ID,
      })
    ).not.toThrow()
    const s = useGraphStore.getState()
    expect(s.performanceDeck).toEqual({ pins: [], scenes: [], midiBindings: [], keyBindings: [] })
  })

  it('loadGraph passes through a well-formed performanceDeck from the workspace', () => {
    useGraphStore.getState().loadGraph([node('sc3', 'SolidColor', { r: 5 })], [], {
      activeGraphId: ROOT_GRAPH_ID,
      performanceDeck: {
        pins: [{ id: 'pin-x', nodeId: 'sc3', propertyKey: 'r', label: 'R', kind: 'knob', createdAt: 0 }],
        scenes: [],
        midiBindings: [],
        keyBindings: [],
      },
    })
    expect(useGraphStore.getState().performanceDeck.pins).toHaveLength(1)
  })
})

describe('graphStore — duplicateSelection', () => {
  beforeEach(() => {
    reset()
    useGraphStore.temporal.getState().clear()
  })

  it('duplicates every selected node and the edges wiring them together', () => {
    reset(
      [
        { ...node('sc', 'SolidColor', { r: 1, g: 2, b: 3 }), selected: true },
        { ...node('bm', 'BrightnessMod'), selected: true },
        node('spare', 'SolidColor'),
      ],
      [edge('e1', 'sc', 'frame', 'bm', 'frame')],
    )

    useGraphStore.getState().duplicateSelection()

    const s = useGraphStore.getState()
    expect(s.nodes).toHaveLength(5)
    expect(new Set(s.nodes.map((n) => n.id)).size).toBe(5)
    // The internal edge is duplicated; the copies are wired to each other.
    expect(s.edges).toHaveLength(2)
    const copies = s.nodes.filter((n) => n.selected)
    expect(copies).toHaveLength(2)
    const copyIds = new Set(copies.map((n) => n.id))
    const newEdge = s.edges.find((e) => e.id !== 'e1')!
    expect(copyIds.has(newEdge.source!)).toBe(true)
    expect(copyIds.has(newEdge.target!)).toBe(true)
    // Originals are deselected so the duplicates are what the user now drags.
    expect(s.nodes.filter((n) => n.id === 'sc' || n.id === 'bm').every((n) => !n.selected)).toBe(true)
  })

  it('skips scene-level singletons rather than refusing the whole gesture', () => {
    reset([
      { ...node('mic', 'MicInput'), selected: true },
      { ...node('sc', 'SolidColor'), selected: true },
    ])

    useGraphStore.getState().duplicateSelection()

    const s = useGraphStore.getState()
    expect(s.nodes.filter((n) => n.data.nodeType === 'MicInput')).toHaveLength(1)
    expect(s.nodes.filter((n) => n.data.nodeType === 'SolidColor')).toHaveLength(2)
  })

  it('does not let two selected copies of a singleton both slip through', () => {
    // Neither can be duplicated: one already exists, and the budget must not
    // be re-checked against a stale snapshot per node.
    reset([
      { ...node('sc-a', 'SolidColor'), selected: true },
      { ...node('sc-b', 'SolidColor'), selected: true },
      { ...node('mic', 'MicInput'), selected: true },
    ])

    useGraphStore.getState().duplicateSelection()

    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'MicInput')).toHaveLength(1)
    expect(useGraphStore.getState().nodes.filter((n) => n.data.nodeType === 'SolidColor')).toHaveLength(4)
  })

  it('is a no-op with an empty selection', () => {
    reset([node('sc', 'SolidColor')])
    useGraphStore.getState().duplicateSelection()
    expect(useGraphStore.getState().nodes).toHaveLength(1)
  })
})

describe('focusNode', () => {
  function node(id: string, selected = false): StudioNode {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 }, selected,
      data: { label: id, nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
    } as unknown as StudioNode
  }

  it('makes its target the only selected node', () => {
    // Reported from the bench: clicking a hardware part centred the graph on
    // its node while the previously-clicked node stayed React-Flow-selected,
    // kept RF's own elevation, and went on obscuring it.
    useGraphStore.getState().loadGraph([node('a', true), node('b')], [])
    useGraphStore.getState().focusNode('b')
    const { nodes, selectedNodeId } = useGraphStore.getState()
    expect(selectedNodeId).toBe('b')
    expect(nodes.find((n) => n.id === 'a')!.selected).toBe(false)
    expect(nodes.find((n) => n.id === 'b')!.selected).toBe(true)
  })

  it('leaves the array alone when the flags already agree', () => {
    useGraphStore.getState().loadGraph([node('a'), node('b', true)], [])
    const before = useGraphStore.getState().nodes
    useGraphStore.getState().focusNode('b')
    expect(useGraphStore.getState().nodes).toBe(before)
  })

  it('is not what selectNode does', () => {
    // selectNode must stay non-exclusive: onNodeClick fires for ctrl-click
    // too, so collapsing the selection there would break multi-select.
    useGraphStore.getState().loadGraph([node('a', true), node('b', true)], [])
    useGraphStore.getState().selectNode('b')
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'a')!.selected).toBe(true)
  })
})


describe('typed group boundaries', () => {
  beforeEach(() => reset())

  it('retains distinct frame, float and bool outputs and their fanout when ungrouped', () => {
    const edges = [edge('redOut', 'red', 'frame', 'outA', 'frame'), edge('blueOut', 'blue', 'frame', 'outB', 'frame'),
      edge('numberOut', 'value', 'result', 'outA', 'brightness'), edge('numberFanout', 'value', 'result', 'outB', 'brightness'),
      edge('boolOut', 'pulse', 'pulse', 'outA', 'enabled')]
    reset([node('red', 'SolidColor'), node('blue', 'SolidColor'), node('value', 'Math'), node('pulse', 'Interval'),
      node('outA', 'MatrixOutput'), node('outB', 'MatrixOutput')], edges)
    useGraphStore.getState().createGroup('Mixed', ['red', 'blue', 'value', 'pulse'])
    const grouped = useGraphStore.getState()
    const instance = grouped.nodes.find((entry) => entry.data.nodeType === 'Group')!
    expect(instance.data.outputs).toHaveLength(4)
    const outputs = instance.data.outputs as { id: string; dataType: string }[]
    expect(outputs.map((port) => port.dataType).sort()).toEqual(['bool', 'float', 'frame', 'frame'])
    const numbers = grouped.edges.filter((entry) => entry.targetHandle === 'brightness')
    expect(numbers).toHaveLength(2)
    expect(numbers[0].sourceHandle).toBe(numbers[1].sourceHandle)
    expect(useGraphStore.getState().ungroupNode(instance.id)).toBe(true)
    const signature = (entry: StudioEdge) => [entry.source, entry.sourceHandle, entry.target, entry.targetHandle].join(':')
    expect(useGraphStore.getState().edges.map(signature).sort()).toEqual(edges.map(signature).sort())
  })

  it('exposes a disconnected scalar selection without inventing a frame', () => {
    reset([node('value', 'Math')])
    useGraphStore.getState().createGroup('Number', ['value'])
    const instance = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Group')!
    expect(instance.data.outputs).toEqual([{ id: 'out0', label: 'Result', dataType: 'float' }])
    const definition = getGroupRegistry()[String(instance.data.properties.groupId)]
    expect(buildGraphDiagnostics(definition.nodes, definition.edges, { target: 'group' })
      .filter((issue) => issue.title === 'Group Output has no input')).toEqual([])
  })

  it('keeps a shared subgraph when one of two copies is ungrouped', () => {
    reset([node('value', 'Math')])
    const gid = useGraphStore.getState().createGroup('Number', ['value'])
    const first = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Group')!
    const copy = { ...first, id: 'copy-of-group', position: { x: first.position.x + 200, y: first.position.y } }
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, copy] }))

    expect(useGraphStore.getState().ungroupNode(first.id)).toBe(true)
    expect(useGraphStore.getState().graphData[gid]).toBeDefined()
    expect(useGraphStore.getState().graphs[gid]).toBeDefined()

    expect(useGraphStore.getState().ungroupNode('copy-of-group')).toBe(true)
    expect(useGraphStore.getState().graphData[gid]).toBeUndefined()
  })

  it('keeps a subgraph still used by a Group when it leaves a collection', () => {
    reset([node('value', 'Math')])
    const gid = useGraphStore.getState().createGroup('Number', ['value'])
    const group = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Group')!
    useGraphStore.setState((s) => ({
      nodes: [...s.nodes, node('coll', 'PatternCollection', { patternIds: [gid] })],
    }))
    useGraphStore.getState().removeFromCollection('coll', gid)
    expect(useGraphStore.getState().graphData[gid]).toBeDefined()
    expect(useGraphStore.getState().nodes.some((entry) => entry.id === group.id)).toBe(true)

    useGraphStore.setState((s) => ({
      nodes: [...s.nodes, node('coll2', 'PatternCollection', { patternIds: [gid] })],
    }))
    useGraphStore.getState().clearCollection('coll2')
    expect(useGraphStore.getState().graphData[gid]).toBeDefined()
  })

  it('keeps computed input provenance inside a nested Player Controls', async () => {
    const { evaluateGraphFull, resetEvaluatorState } = await import('../graphEvaluator')
    resetEvaluatorState()
    reset([node('timer', 'Interval', { interval: 0.5 }), node('map', 'ControlMap', { controls: ['ledToggle'], debounceMs: 50 }),
      node('out', 'MatrixOutput')], [edge('pulse', 'timer', 'pulse', 'map', 'ledToggle'), edge('bundle', 'map', 'controls', 'out', 'controls')])
    useGraphStore.getState().createGroup('Actions', ['map'])
    const first = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Group')!
    useGraphStore.getState().createGroup('Nested actions', [first.id])
    const { nodes, edges } = useGraphStore.getState()
    const groups = getGroupRegistry()
    const instance = nodes.find((entry) => entry.data.nodeType === 'Group')!
    evaluateGraphFull(nodes, edges, 0, 1, 1, groups)
    const outputs = evaluateGraphFull(nodes, edges, 30, 1, 1, groups).outputs.get(instance.id)!
    expect(Object.values(outputs)).toContainEqual(expect.objectContaining({ ledToggle: true }))
    resetEvaluatorState()
  })
})
