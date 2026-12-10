/*
 * Reading and writing the root graph from any scope. Hardware lives on the
 * root graph, so hardware-wide reads use `rootGraphNodes` / `rootGraphEdges`
 * and hardware writes go through `withRootNodes` / `withRootContent`, whichever
 * graph is open.
 * Split from graphStore.ts, which still exports the public names.
 */
import { buttonBankOutputs } from './player/buttonBank'
import { WEB_REMOTE_NODE_TYPE, webRemoteOutputs } from './peripherals/webRemote'
import { type GraphScope, type GraphState, ROOT_GRAPH_ID, type StudioEdge, type StudioNode } from './graphStoreTypes'

/**
 * The root graph's content, whichever graph is currently active.
 *
 * Hardware lives only in the root graph — the Board node, every LED output,
 * every peripheral — because those types are excluded from grouping in the
 * first place. So a hardware question asked against `nodes` gets the right
 * answer only while the root graph happens to be the active one: step into a
 * pattern group and the bench appears empty, the board unchosen, and the
 * project's brightness and power caps fall back to their defaults. Every
 * surface that asks a project-wide hardware question reads through these.
 */
const NO_NODES: StudioNode[] = []

const NO_EDGES: StudioEdge[] = []

export function rootGraphNodes(s: GraphScope): StudioNode[] {
  if (s.activeGraphId === ROOT_GRAPH_ID) return s.nodes
  return s.graphData[ROOT_GRAPH_ID]?.nodes ?? NO_NODES
}

export function rootGraphEdges(s: GraphScope): StudioEdge[] {
  if (s.activeGraphId === ROOT_GRAPH_ID) return s.edges
  return s.graphData[ROOT_GRAPH_ID]?.edges ?? NO_EDGES
}

export function withRootNodes(s: GraphScope, nodes: StudioNode[]): Partial<GraphState> {
  return withRootContent(s, { nodes })
}

/**
 * Undo covers these edits: `graphData` is part of the tracked history slice
 * (see `HistorySlice`), so a hardware change made from inside a group takes
 * its turn in the same stack as the group's own edits, in the order the user
 * made them. Leaving the group and coming back retires those steps — see
 * `restoreStashedHistory` for why.
 */
export function withRootContent(
  s: GraphScope,
  content: { nodes?: StudioNode[]; edges?: StudioEdge[] },
): Partial<GraphState> {
  if (s.activeGraphId === ROOT_GRAPH_ID) return content
  const root = s.graphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] }
  return { graphData: { ...s.graphData, [ROOT_GRAPH_ID]: { ...root, ...content } } }
}

/**
 * Every node a performance-deck pin can name: the open graph and, from inside
 * a group, the root graph beneath it. A pin records a node id, and that node
 * lives in exactly one of the two, so a scene recall or a panic made inside a
 * group still reaches the Board it means to dim.
 */
export function deckNodes(s: GraphScope): StudioNode[] {
  const root = rootGraphNodes(s)
  return root === s.nodes ? s.nodes : [...s.nodes, ...root]
}

/** The current value of every deck pin, read from whichever graph holds
 *  the pinned node, so a scene saved from inside a group keeps its root pins. */
export function pinnedValues(s: GraphScope & Pick<GraphState, 'performanceDeck'>): Record<string, unknown> {
  const nodes = deckNodes(s)
  const values: Record<string, unknown> = {}
  for (const pin of s.performanceDeck.pins) {
    const node = nodes.find((n) => n.id === pin.nodeId)
    if (node) values[pin.id] = node.data.properties[pin.propertyKey]
  }
  return values
}

/** Map `edit` over both node sets `deckNodes` reads, writing each back to
 *  the graph it came from. */
export function editDeckNodes(s: GraphScope, edit: (nodes: StudioNode[]) => StudioNode[]): Partial<GraphState> {
  const root = rootGraphNodes(s)
  if (root === s.nodes) return { nodes: edit(s.nodes) }
  return { nodes: edit(s.nodes), ...withRootNodes(s, edit(root)) }
}

/**
 * Apply a property edit to `id` wherever it lives: the active graph normally,
 * the root graph when the id belongs to hardware the user is editing from
 * inside a group.
 */
export function editNodeIn(
  s: GraphScope,
  id: string,
  edit: (properties: Record<string, unknown>) => Record<string, unknown>,
): Partial<GraphState> {
  const apply = (nodes: StudioNode[]) => nodes.map((n) => {
    if (n.id !== id) return n
    const properties = edit(n.data.properties)
    return {
      ...n,
      data: {
        ...n.data,
        properties,
        ...(n.data.nodeType === 'ButtonBank' ? { outputs: buttonBankOutputs(properties.buttons) } : {}),
        ...(n.data.nodeType === WEB_REMOTE_NODE_TYPE ? { outputs: webRemoteOutputs(properties.controls) } : {}),
      },
    }
  })
  if (s.nodes.some((n) => n.id === id)) return { nodes: apply(s.nodes) }
  const root = rootGraphNodes(s)
  if (root === s.nodes || !root.some((n) => n.id === id)) return { nodes: s.nodes }
  return withRootNodes(s, apply(root))
}

export function editedWithRoot(
  s: GraphScope,
  edited: Partial<GraphState>,
  root: StudioNode[],
  syncedRoot: StudioNode[],
  resized: Partial<GraphState>,
): Partial<GraphState> {
  if (s.activeGraphId === ROOT_GRAPH_ID) return { ...edited, nodes: syncedRoot, ...resized }
  if (!edited.graphData && syncedRoot === root) return edited
  const graphData = edited.graphData ?? s.graphData
  const rootContent = graphData[ROOT_GRAPH_ID] ?? { nodes: root, edges: [] }
  return {
    ...edited,
    ...resized,
    graphData: {
      ...graphData,
      [ROOT_GRAPH_ID]: { ...rootContent, nodes: syncedRoot },
    },
  }
}
