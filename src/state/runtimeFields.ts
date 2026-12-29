// React Flow decorates the nodes and edges it is given with what it learns
// while the canvas runs: what is selected, what is being dragged, how big a
// node measured. None of that is project content. Left in, a save changes
// whenever someone clicks, and a share link or bundled pattern carries the
// last selection of whoever made it.
//
// `stripRuntimeFields` is the one place that removes them, applied wherever a
// workspace is copied for persistence (`cloneWorkspace`, so autosave, project
// files, recovery snapshots and imports) and where a share link is built.
// Kept: `position` and everything the app itself sets, `style` (an edge's
// colour) and `reconnectable` included. Node `width`/`height` are dropped
// because no node here is user-resizable: they only ever hold a measurement.
//
// Transient nodes (the Debug node, `state/debug/debugNode.ts`) are runtime
// content in the same sense, so they and every edge touching them are dropped
// here too: a diagnostic session never reaches a save, autosave or share link.

import { withoutTransientNodes } from './debug/debugNode'

const NODE_RUNTIME_KEYS = [
  'selected', 'dragging', 'resizing', 'measured', 'width', 'height', 'positionAbsolute', 'internals', 'zIndex',
] as const
const EDGE_RUNTIME_KEYS = ['selected', 'zIndex'] as const

function without<T extends object>(value: T, keys: readonly string[]): T {
  if (!keys.some((key) => key in value)) return value
  const copy = { ...value } as Record<string, unknown>
  for (const key of keys) delete copy[key]
  return copy as T
}

interface GraphParts<N extends object, E extends object> { nodes: N[]; edges: E[] }

// Properties older versions saved on nodes that nothing reads now: the Wi-Fi
// name and password are kept in the browser (peripherals/networkCredentials.ts),
// so no loaded or saved project holds them.
const RETIRED_PROPERTIES = ['wifiSsid', 'wifiPassword'] as const

function withoutRetired<N extends object>(node: N): N {
  const data = (node as { data?: { properties?: Record<string, unknown> } } | null)?.data
  const properties = data?.properties
  if (!properties || !RETIRED_PROPERTIES.some((key) => key in properties)) return node
  return { ...node, data: { ...data, properties: without(properties, RETIRED_PROPERTIES) } }
}

/** A workspace without retired properties, for one that is loaded without
 *  being copied through `stripRuntimeFields`. Returned as it is when it has
 *  none. */
export function withoutRetiredProperties<W extends { nodes: object[]; graphData?: Record<string, { nodes: object[] }> }>(
  workspace: W,
): W {
  const clean = <G extends { nodes: object[] }>(graph: G): G => {
    if (!Array.isArray(graph?.nodes)) return graph
    const nodes = graph.nodes.map(withoutRetired)
    return nodes.some((node, i) => node !== graph.nodes[i]) ? { ...graph, nodes } : graph
  }
  const root = clean(workspace)
  const entries = Object.entries(workspace.graphData ?? {})
  const graphs = entries.map(([id, graph]) => [id, clean(graph)] as const)
  if (graphs.every(([, graph], i) => graph === entries[i][1])) return root
  return { ...root, graphData: Object.fromEntries(graphs) }
}

/** A graph's nodes and edges without runtime fields or transient nodes.
 *  Objects that carry none are returned as they are, and the input is never
 *  changed. */
export function stripRuntimeGraph<N extends object, E extends object, G extends GraphParts<N, E>>(graph: G): G {
  const { nodes, edges } = withoutTransientNodes(graph.nodes, graph.edges)
  return {
    ...graph,
    nodes: nodes.map((node) => withoutRetired(without(node, NODE_RUNTIME_KEYS))),
    edges: edges.map((edge) => without(edge, EDGE_RUNTIME_KEYS)),
  }
}

/** A workspace (root graph and every stored sub-graph) without runtime fields. */
export function stripRuntimeFields<W extends { nodes: object[]; edges: object[]; graphData?: Record<string, GraphParts<object, object>> }>(
  workspace: W,
): W {
  const stripped = stripRuntimeGraph(workspace)
  if (!workspace.graphData) return stripped
  return {
    ...stripped,
    graphData: Object.fromEntries(
      Object.entries(workspace.graphData).map(([id, graph]) => [id, stripRuntimeGraph(graph)]),
    ),
  }
}
