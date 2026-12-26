import { type GraphState, ROOT_GRAPH_ID, type StudioNode } from './graphStoreTypes'

type PanicValues = NonNullable<GraphState['panicRestoreValues']>
type GraphRecords = GraphState['graphData']

/**
 * PANIC blacks out by writing zeros into the graph's own properties, so while
 * it is active the graph is not the person's work: that is the graph with
 * `panicRestoreValues` put back. This is the one place they are put back, for
 * Restore, for every save (`captureWorkspace`) and for undo history.
 *
 * Results are remembered per input object. Undo history compares nodes and
 * graphs by identity, so an untouched one must come back as the same object
 * each time or every selection change during PANIC would be an undo step.
 */
class PanicRestorer {
  private readonly byNode = new Map<string, { entries: PanicValues; data: WeakMap<StudioNode['data'], StudioNode['data']> }>()
  private readonly nodeResults = new WeakMap<StudioNode, StudioNode>()
  private readonly listResults = new WeakMap<StudioNode[], StudioNode[]>()
  private readonly recordResults = new WeakMap<GraphRecords, GraphRecords>()

  constructor(values: PanicValues) {
    for (const entry of values) {
      const key = this.key(entry.graphId, entry.nodeId)
      const known = this.byNode.get(key)
      if (known) known.entries.push(entry)
      else this.byNode.set(key, { entries: [entry], data: new WeakMap() })
    }
  }

  private key(graphId: string, nodeId: string): string {
    return JSON.stringify([graphId, nodeId])
  }

  private node(node: StudioNode, graphId: string): StudioNode {
    const target = this.byNode.get(this.key(graphId, node.id))
    if (!target) return node
    const known = this.nodeResults.get(node)
    if (known) return known
    let data = target.data.get(node.data)
    if (!data) {
      const properties = { ...node.data.properties }
      for (const entry of target.entries) properties[entry.propertyKey] = entry.value
      data = { ...node.data, properties }
      target.data.set(node.data, data)
    }
    const restored = { ...node, data }
    this.nodeResults.set(node, restored)
    return restored
  }

  nodes(nodes: StudioNode[], graphId: string): StudioNode[] {
    const known = this.listResults.get(nodes)
    if (known) return known
    const mapped = nodes.map((node) => this.node(node, graphId))
    const restored = mapped.some((node, index) => node !== nodes[index]) ? mapped : nodes
    this.listResults.set(nodes, restored)
    return restored
  }

  graphData(graphData: GraphRecords): GraphRecords {
    const known = this.recordResults.get(graphData)
    if (known) return known
    let restored = graphData
    for (const [id, graph] of Object.entries(graphData)) {
      const nodes = this.nodes(graph.nodes, id)
      if (nodes !== graph.nodes) restored = { ...restored, [id]: { ...graph, nodes } }
    }
    this.recordResults.set(graphData, restored)
    return restored
  }
}

const restorers = new WeakMap<PanicValues, PanicRestorer>()

/** `state` with PANIC's zeros replaced by the values it holds for Restore. */
export function withPanicRestored<S extends {
  nodes: StudioNode[]
  graphData?: GraphRecords
  activeGraphId?: string
  panicRestoreValues?: PanicValues | null
}>(state: S): S {
  const values = state.panicRestoreValues
  if (!values || values.length === 0) return state
  let restorer = restorers.get(values)
  if (!restorer) restorers.set(values, restorer = new PanicRestorer(values))
  return {
    ...state,
    nodes: restorer.nodes(state.nodes, state.activeGraphId ?? ROOT_GRAPH_ID),
    ...(state.graphData ? { graphData: restorer.graphData(state.graphData) } : {}),
  }
}
