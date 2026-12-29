/*
 * Group and sub-graph bookkeeping: which graphs a node refers to, what is
 * reachable, and dropping graph data nothing refers to.
 * Split from graphStore.ts, which still exports the public names.
 */
import { isHardwareNodeType } from '../build/hardware'
import { type GraphContent, type GraphMeta, type GraphState, ROOT_GRAPH_ID, type StudioEdge, type StudioNode } from './graphStoreTypes'

// Scene-level sources that are not bench parts but still stay in the parent
// graph when a selection is encapsulated: each is one resource the whole scene
// shares, so a reusable pattern that sealed one inside could not be dropped
// twice.
//
// Every *hardware* part is excluded too, but derived rather than listed. The
// hand-written version of this set named MatrixOutput, MicInput, LineInput and
// Board and silently missed the other nine — grouping a selection containing a
// Pot Input or an Info Display sealed a bench part inside a pattern group,
// which is exactly where the root-graph-only invariant says hardware can never
// live. Deriving it from ownership means a new part joins by being registered
// as hardware, which is the one place it cannot be forgotten.
const GROUP_EXCLUDED_SCENE_TYPES = new Set(['Audio', 'DMXInput', 'MusicLibrary'])

/**
 * Node types a `createGroup` selection leaves behind in the parent graph, and
 * that a saved library pattern must never carry.
 *
 * Hardware parts belong to the bench and so to the root graph; the scene
 * sources above belong to the scene. Neither can be sealed inside a pattern
 * meant to be dropped into any workspace, on any board.
 */
export function isGroupExcludedNodeType(nodeType: string): boolean {
  return isHardwareNodeType(nodeType) || GROUP_EXCLUDED_SCENE_TYPES.has(nodeType)
}

// ── Orphaned-subgraph cleanup ────────────────────────────────────────────────
// Deleting a Group node removes the node but not its stashed subgraph, so
// `graphData` would otherwise accumulate unreachable pattern groups for the
// whole session — and persist them into the project autosave. A subgraph is
// alive while a Group node or PatternCollection references it from the active
// graph, a stashed subgraph, the clipboard, or an undo/redo snapshot (so an
// undoable Group deletion keeps its subgraph restorable).

function collectGraphRefs(nodes: StudioNode[], into: string[]): void {
  for (const node of nodes) {
    const props = node.data?.properties as { groupId?: unknown; patternIds?: unknown } | undefined
    if (typeof props?.groupId === 'string') into.push(props.groupId)
    if (Array.isArray(props?.patternIds)) {
      for (const id of props.patternIds) if (typeof id === 'string') into.push(id)
    }
  }
}

/** Whether the groups `nodes` place reach the graph `target`, directly or
 *  through the groups and collections inside them. */
export function graphReaches(graphData: Record<string, GraphContent>, nodes: StudioNode[], target: string): boolean {
  const queue: string[] = []
  collectGraphRefs(nodes, queue)
  const seen = new Set<string>()
  while (queue.length) {
    const id = queue.pop()!
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    const content = graphData[id]
    if (content) collectGraphRefs(content.nodes, queue)
  }
  return false
}

/** Compute the pruned `graphData`/`graphs`, or null when nothing is orphaned.
 *  `extraNodeLists` supplies node arrays outside the workspace itself (undo
 *  snapshots, clipboard) whose references must also be treated as live. */
export function pruneOrphanGraphData(
  s: Pick<GraphState, 'nodes' | 'graphData' | 'graphs' | 'activeGraphId'>,
  extraNodeLists: StudioNode[][],
): Pick<GraphState, 'graphData' | 'graphs'> | null {
  const queue: string[] = [ROOT_GRAPH_ID, s.activeGraphId]
  collectGraphRefs(s.nodes, queue)
  for (const nodes of extraNodeLists) collectGraphRefs(nodes, queue)
  const reachable = new Set<string>()
  while (queue.length) {
    const id = queue.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    const content = s.graphData[id]
    if (content) collectGraphRefs(content.nodes, queue)
  }
  const orphans = Object.keys(s.graphData).filter((id) => !reachable.has(id))
  if (orphans.length === 0) return null
  const graphData = { ...s.graphData }
  const graphs = { ...s.graphs }
  for (const id of orphans) {
    delete graphData[id]
    delete graphs[id]
  }
  return { graphData, graphs }
}

/** Drop the subgraphs in `ids` from `graphData`/`graphs` unless another Group
 *  or PatternCollection still references them. Several Group nodes can share
 *  one subgraph (copies of a group), so removing one reference must not delete
 *  content the others still run. Undo snapshots are deliberately ignored here:
 *  history restores `graphData` with the nodes, and other orphans are left to
 *  the debounced sweep. `nodes` is the active graph after the edit. */
export function releaseGraphs(
  s: Pick<GraphState, 'graphData' | 'graphs' | 'activeGraphId' | 'clipboard'>,
  nodes: StudioNode[],
  ids: string[],
): Pick<GraphState, 'graphData' | 'graphs'> {
  const pruned = pruneOrphanGraphData(
    { nodes, graphData: s.graphData, graphs: s.graphs, activeGraphId: s.activeGraphId },
    s.clipboard ? [s.clipboard.nodes] : [],
  )
  const graphData = { ...s.graphData }
  const graphs = { ...s.graphs }
  for (const id of ids) {
    if (pruned && !(id in pruned.graphData)) {
      delete graphData[id]
      delete graphs[id]
    }
  }
  return { graphData, graphs }
}

/** The ports of a group, as nodes inside it. Each belongs to its one group, so
 *  no canvas gesture copies it or seals it inside another group. */
export function isGroupBoundaryNodeType(nodeType: string): boolean {
  return nodeType === 'GroupInput' || nodeType === 'GroupOutput'
}

/** Whether a wire leaves the selected nodes and comes back to them through
 *  nodes outside. Grouping those would make the Group and the nodes between
 *  feed each other, and nothing in that loop could be drawn. */
export function selectionWouldLoop(edges: StudioEdge[], selected: ReadonlySet<string>): boolean {
  const queue = edges.filter((e) => selected.has(e.source) && !selected.has(e.target)).map((e) => e.target)
  const seen = new Set<string>()
  while (queue.length) {
    const id = queue.pop()!
    if (selected.has(id)) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const edge of edges) if (edge.source === id) queue.push(edge.target)
  }
  return false
}

/**
 * Ids of the nodes that leave the project with the Groups or collections in
 * `removed`: those their subgraphs hold that nothing still reachable holds too.
 * Copies of a group share one subgraph, and ids repeat between instances of a
 * saved pattern. `remaining` is the open graph after the removal.
 */
export function nodeIdsLostWith(
  s: Pick<GraphState, 'graphData' | 'activeGraphId'>,
  removed: StudioNode[],
  remaining: StudioNode[],
): Set<string> {
  const idsIn = (contents: GraphContent[]) => contents.flatMap((content) => content.nodes.map((node) => node.id))
  const lost = new Set(idsIn(Object.values(reachableGroupRegistry(removed, s.graphData))))
  if (lost.size === 0) return lost
  const all = { ...s.graphData, [s.activeGraphId]: { nodes: remaining, edges: [] } }
  const roots = [...(all[ROOT_GRAPH_ID]?.nodes ?? []), ...remaining]
  for (const id of [...roots.map((node) => node.id), ...idsIn(Object.values(reachableGroupRegistry(roots, all)))]) {
    lost.delete(id)
  }
  return lost
}

/** The port a group's speed or reactivity multiplier drives, keyed by the
 *  multiplier's node id, for the multipliers ungrouping can do away with. Each
 *  works out to one number there, which its consumers can hold as their own
 *  setting. One the user built on, by wiring a signal in, changing the sum or
 *  feeding anything else, is their work and stays. `isBound` says whether a
 *  wire outside the group feeds that GroupInput. */
export function foldableGroupMultipliers(
  sub: GraphContent,
  isBound: (groupInput: StudioNode) => boolean,
): Map<string, { value: number; consumers: StudioEdge[] }> {
  const byId = new Map(sub.nodes.map((node) => [node.id, node]))
  const foldable = new Map<string, { value: number; consumers: StudioEdge[] }>()
  for (const node of sub.nodes) {
    if (node.data.nodeType !== 'Math' || !node.id.startsWith('groupmul-')) continue
    const consumers = sub.edges.filter((edge) => edge.source === node.id)
    const unchanged = node.data.properties.mathOp === 'multiply'
      && sub.edges.filter((edge) => edge.target === node.id).every((edge) => {
        const source = byId.get(edge.source)
        return edge.targetHandle === 'b' && source?.data.nodeType === 'GroupInput' && !isBound(source)
      })
      && consumers.every((edge) => {
        const type = byId.get(edge.target)?.data.nodeType
        return (edge.targetHandle === 'speed' || edge.targetHandle === 'reactivity') && type !== 'GroupOutput'
      })
    // A multiplier that drives nothing has no effect to keep.
    if (unchanged || consumers.length === 0) {
      const value = Number(node.data.properties.a ?? 1) * Number(node.data.properties.b ?? 1)
      foldable.set(node.id, { value, consumers })
    }
  }
  return foldable
}

/** Show roles a GroupInput's `paramId` can name; any other id is an ordinary
 *  input fed through the Group node's port of the same id. */
export const GROUP_INPUT_ROLES = ['reactivity', 'speed', 'palette'] as const

export function isGroupInputRole(paramId: string): boolean {
  return (GROUP_INPUT_ROLES as readonly string[]).includes(paramId)
}

/** Whether a wire outside the subgraph `groupId` feeds its Group port `portId`,
 *  in any graph that places that group. The active graph's content is the
 *  live `nodes`/`edges`; every other graph's is in `graphData`. */
export function groupPortWiredOutside(
  s: Pick<GraphState, 'nodes' | 'edges' | 'graphData' | 'activeGraphId'>,
  groupId: string,
  portId: string,
): boolean {
  const graphs: GraphContent[] = [
    { nodes: s.nodes, edges: s.edges },
    ...Object.entries(s.graphData).filter(([id]) => id !== s.activeGraphId).map(([, content]) => content),
  ]
  return graphs.some((content) => {
    const instances = new Set(content.nodes
      .filter((n) => n.data.nodeType === 'Group' && String(n.data.properties.groupId ?? '') === groupId)
      .map((n) => n.id))
    return instances.size > 0
      && content.edges.some((e) => instances.has(e.target!) && (e.targetHandle ?? '') === portId)
  })
}

/** Every group (recursively) reachable from `nodes` via Group/PatternCollection
 *  references, scoped to `graphData` — the registry an export needs to carry
 *  alongside `nodes` so nested Group instances resolve to the right content
 *  instead of being silently unresolvable. Mirrors `pruneOrphanGraphData`'s
 *  traversal but returns the positive registry rather than the orphan set. */
export function reachableGroupRegistry(
  nodes: StudioNode[],
  graphData: Record<string, GraphContent>,
): Record<string, GraphContent> {
  const queue: string[] = []
  collectGraphRefs(nodes, queue)
  const reachable = new Set<string>()
  const result: Record<string, GraphContent> = {}
  while (queue.length) {
    const id = queue.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    const content = graphData[id]
    if (content) {
      result[id] = content
      collectGraphRefs(content.nodes, queue)
    }
  }
  return result
}

export function uniqueGroupId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 1
  while (used.has(candidate)) candidate = `${base}-${suffix++}`
  used.add(candidate)
  return candidate
}

/** A Pattern Collection's per-pattern settings, each keyed by group id. */
const GROUP_KEYED_PROPERTIES = ['patternSections', 'patternWeights', 'patternEnergy', 'patternEntry']

export function remapGroupRefs(content: GraphContent, idMap: Map<string, string>): GraphContent {
  return {
    nodes: content.nodes.map((node) => {
      const props = node.data?.properties as Record<string, unknown> | undefined
      if (!props) return node
      const groupId = typeof props.groupId === 'string' ? idMap.get(props.groupId) : undefined
      const patternIds = Array.isArray(props.patternIds)
        ? props.patternIds.map((id) => (typeof id === 'string' && idMap.has(id) ? idMap.get(id) : id))
        : undefined
      const keyed = Object.fromEntries(GROUP_KEYED_PROPERTIES.flatMap((key) => {
        const map = props[key]
        if (!map || typeof map !== 'object') return []
        return [[key, Object.fromEntries(Object.entries(map).map(([id, value]) => [idMap.get(id) ?? id, value]))]]
      }))
      if (!groupId && !patternIds && Object.keys(keyed).length === 0) return node
      return {
        ...node,
        data: {
          ...node.data,
          properties: {
            ...props,
            ...(groupId ? { groupId } : {}),
            ...(patternIds ? { patternIds } : {}),
            ...keyed,
          },
        },
      }
    }),
    edges: content.edges,
  }
}

type CarriedContent = NonNullable<NonNullable<GraphState['clipboard']>['carried']>

/** The groups, names and screen designs `nodes` refer to, for the clipboard:
 *  another project has none of them. */
export function carriedContent(s: GraphState, nodes: StudioNode[]): CarriedContent {
  const groups = reachableGroupRegistry(nodes, s.graphData)
  const displayIds = new Set(nodes.map((node) => String(node.data.properties?.displayId ?? '')))
  return {
    workspaceLoadCount: s.workspaceLoadCount,
    groups,
    graphs: Object.fromEntries(Object.entries(s.graphs).filter(([id]) => id in groups)),
    displayDocuments: Object.fromEntries(
      Object.entries(s.displayDocuments).filter(([id]) => displayIds.has(id))),
  }
}

/** Whether two graphs hold the same work, whatever is selected or measured. */
function sameGraphWork(a: GraphContent, b: GraphContent): boolean {
  const work = (content: GraphContent) => JSON.stringify([
    content.nodes.map((node) => [node.id, node.data.nodeType, node.data.properties]),
    content.edges.map((edge) => [edge.source, edge.sourceHandle, edge.target, edge.targetHandle]),
  ])
  return work(a) === work(b)
}

/**
 * What a paste has to add for the groups its nodes refer to.
 *
 * In the project it was copied from, a pasted Group is another use of the same
 * group, so only one deleted since is put back. In another project the groups
 * arrive with it, under new ids where that project already uses them. A project
 * that already holds every one unchanged (the same one, reopened) is linked to
 * its own.
 */
export function installCarriedGroups(
  s: GraphState,
  nodes: StudioNode[],
  carried: CarriedContent | undefined,
): { nodes: StudioNode[]; groups: Record<string, GraphContent>; graphs: Record<string, GraphMeta> } {
  const needed = carried ? reachableGroupRegistry(nodes, carried.groups) : {}
  const live = (id: string): GraphContent | undefined => (
    id === s.activeGraphId ? { nodes: s.nodes, edges: s.edges } : s.graphData[id])
  const ids = Object.keys(needed)
  const sameProject = carried?.workspaceLoadCount === s.workspaceLoadCount
    || ids.every((id) => { const own = live(id); return !!own && sameGraphWork(own, needed[id]) })
  const used = new Set([...Object.keys(s.graphs), ...Object.keys(s.graphData), s.activeGraphId])
  const idMap = new Map<string, string>()
  for (const id of ids) {
    if (sameProject && live(id)) continue
    idMap.set(id, sameProject ? id : uniqueGroupId(id, used))
  }
  const groups: Record<string, GraphContent> = {}
  const graphs: Record<string, GraphMeta> = {}
  for (const [id, nextId] of idMap) {
    groups[nextId] = remapGroupRefs(structuredClone(needed[id]), idMap)
    graphs[nextId] = { ...carried!.graphs[id], id: nextId, name: carried!.graphs[id]?.name ?? 'Group' }
  }
  return { nodes: remapGroupRefs({ nodes, edges: [] }, idMap).nodes, groups, graphs }
}
