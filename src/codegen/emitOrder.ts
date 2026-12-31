import type { StudioNode, StudioEdge } from '../state/graphStore'
import { NODE_LIBRARY, isSinkDefinition } from '../state/nodeLibrary'
import { BOARD_LINK_OUT_NODE_TYPE } from '../build/boardLinks'
import { parseDisplayWidgetPortId } from '../state/displays/displayRegistry'
import { isPhoneLiveInput } from '../state/displays/phoneLive'

/** Topological sort: dependencies before dependents */
export function topoSort(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const parents = new Map<string, string[]>()
  for (const n of nodes) parents.set(n.id, [])
  for (const e of edges) {
    if (e.source && e.target) parents.get(e.target)?.push(e.source)
  }

  const visited = new Set<string>()
  const result: StudioNode[] = []

  function visit(id: string) {
    if (visited.has(id)) return
    visited.add(id)
    for (const p of parents.get(id) ?? []) visit(p)
    const n = nodeMap.get(id)
    if (n) result.push(n)
  }

  for (const n of nodes) visit(n.id)
  return result
}

/*
 * Widget wires are left out of the ordering, both ways; a panel's own inputs
 * are not.
 *
 * Custom widget outputs are sampled before evaluation and their input wires
 * publish after it, so treating both as one graph vertex invents a cycle for
 * ordinary slider -> Math -> readout/set wiring on the same panel. With an
 * LED output on the panel's Display input, a control that set anything feeding
 * that output closed the same false cycle, and whichever node the sort had
 * already entered was emitted ahead of what it reads.
 *
 * This used to drop *every* edge into a panel, on the reasoning that a
 * display has no outputs and so cannot be a cycle's source. That stopped
 * being true when the document node was folded into the panel and the widget
 * outputs moved onto it — and the over-broad filter took `display` and
 * `enabled` with it. A source feeding nothing but a panel then had no reason
 * to be ordered before it, so an RTC driving a fixed Clock layout emitted its
 * value *after* the block that reads it: a sketch naming an undeclared
 * variable, which every text-level test reads as correct.
 *
 * A Web Remote's page is the same vertex twice over: its controls are read
 * before the graph and its live items after it, the Display input included, so
 * no wire into one orders anything.
 *
 * A genuine feedback loop cannot be ordered at all: `findSignalLoops` finds it
 * over these same edges, and the deploy gate blocks it.
 */
export function orderingEdges(nodes: StudioNode[], edges: StudioEdge[]): StudioEdge[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  return statusPanelsBeforeTheirOutputs(nodeMap, edges
    .filter((edge) => {
      const type = nodeMap.get(edge.target)?.data.nodeType
      return !isPhoneLiveInput(type, edge.targetHandle)
        && (type !== 'TransportDisplay' || !parseDisplayWidgetPortId(String(edge.targetHandle ?? '')))
    })
    /*
     * A Touch node emits nothing of its own.
     *
     * The bundle its `controls` output names is declared inside the emit case
     * of the *panel* it belongs to, because the pins are the panel's. Ordering
     * a consumer after the Touch node therefore guarantees nothing: the panel
     * can still land later, and the reader then names a variable that does not
     * exist yet. Wiring a Touch node straight into an LED output's Controls is
     * a supported shape, and it emitted exactly that until this rewrite - the
     * existing fixtures all happened to route through a Player Controls node, whose own
     * node does emit, which is why it went unnoticed.
     */
    .map((edge) => {
      const source = nodeMap.get(String(edge.source ?? ''))
      if (source?.data.nodeType !== 'TouchInput') return edge
      const panelId = String((source.data.properties as Record<string, unknown>).panelId ?? '')
      return nodeMap.has(panelId) ? { ...edge, source: panelId } : edge
    })
    .filter((edge) => (
      nodeMap.get(edge.source)?.data.nodeType !== 'TransportDisplay'
        || !parseDisplayWidgetPortId(String(edge.sourceHandle ?? ''))
    )))
}

/**
 * A touch panel can show an LED output's status and control that same output,
 * which is what the LED Performance screen wires up. That is no loop: the
 * controls are latched in globals, so the panel reads those, and what the panel
 * needs declared before it is only what feeds the output's Enabled and
 * Brightness. The panel then comes before the output it controls.
 */
function statusPanelsBeforeTheirOutputs(nodeMap: Map<string, StudioNode>, edges: StudioEdge[]): StudioEdge[] {
  const isStatusWire = (edge: StudioEdge) => edge.targetHandle === 'display'
    && nodeMap.get(edge.target)?.data.nodeType === 'TransportDisplay'
    && nodeMap.get(edge.source)?.data.nodeType === 'MatrixOutput'
  if (!edges.some(isStatusWire)) return edges
  const readers = new Map<string, string[]>()
  for (const edge of edges) {
    if (isStatusWire(edge)) continue
    readers.set(edge.source, [...(readers.get(edge.source) ?? []), edge.target])
  }
  const reaches = (from: string, to: string) => {
    const seen = new Set([from])
    for (const id of seen) for (const next of readers.get(id) ?? []) seen.add(next)
    return seen.has(to)
  }
  return edges.flatMap((edge) => {
    if (!isStatusWire(edge) || !reaches(edge.target, edge.source)) return [edge]
    return edges
      .filter((wire) => wire.target === edge.source && (wire.targetHandle === 'enabled' || wire.targetHandle === 'brightness'))
      .map((wire) => ({ ...wire, id: `${wire.id}-${edge.id}`, target: edge.target, targetHandle: 'display' }))
  })
}

/**
 * Each feedback loop among `nodes`, as the nodes on it. A loop would make the
 * sketch read a variable before declaring it.
 */
export function findSignalLoops(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[][] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const parents = new Map<string, string[]>()
  for (const edge of orderingEdges(nodes, edges)) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue
    parents.set(edge.target, [...(parents.get(edge.target) ?? []), edge.source])
  }
  const done = new Set<string>()
  const path: string[] = []
  const loops: StudioNode[][] = []
  function visit(id: string) {
    const at = path.indexOf(id)
    if (at >= 0) {
      loops.push(path.slice(at).map((entry) => nodeMap.get(entry)!))
      return
    }
    if (done.has(id)) return
    path.push(id)
    for (const parent of parents.get(id) ?? []) visit(parent)
    path.pop()
    done.add(id)
  }
  for (const n of nodes) visit(n.id)
  return loops
}

/**
 * Auxiliary displays, which are codegen terminals in their own right rather
 * than steps toward an LED frame.
 *
 * Derived rather than listed. A workbench-owned part that carries signal but
 * publishes no output port is, by definition, something the graph feeds and
 * nothing reads — which is exactly what a terminal is. Listing them instead
 * meant a new display could be added everywhere else and still be pruned out
 * of the sketch, dark on a board that compiled and uploaded cleanly.
 */
/*
 * Every terminal in the library.
 *
 * Ordinary sinks are inputs with no outputs. Output-category nodes with inputs
 * remain terminals when they publish touch intent, so displays, `MatrixOutput`
 * and Master Speed all arrive here without being named. The rule was narrower once — workbench-owned parts
 * only — and a sink outside that class would be walked back from nothing and
 * pruned out of the sketch along with everything feeding it, which is how a
 * configured display used to vanish from a build.
 */
export const TERMINAL_NODE_TYPES = new Set([
  ...NODE_LIBRARY
    .filter(isSinkDefinition)
    .map((def) => def.type),
  // A value this board sends over a board link: nothing on this board reads
  // it, so without being a root it and its sources would be pruned.
  BOARD_LINK_OUT_NODE_TYPE,
])

/**
 * The Web Remotes whose page shows something the graph feeds, by a wire of its
 * own or the Display source. Such a page is a place the graph ends, as a
 * screen is; a remote without one is only a source of controls.
 */
export function phoneLiveRemotes(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): StudioNode[] {
  return nodes.filter((node) => edges.some((edge) => (
    edge.target === node.id && isPhoneLiveInput(node.data.nodeType, edge.targetHandle))))
}

/**
 * Keep only the nodes that can actually reach an LED output.
 *
 * `topoSort` walks the whole canvas, and `emit()` ran over every node it
 * returned — so a parked pattern or an abandoned branch still got a
 * `buf_`/`field_` global *and* its full render code in `loop()`, executing
 * every frame after `FastLED.show()` on pixels nothing displays. Walking
 * backward from the outputs first makes the sketch contain only what feeds
 * them, which is also the assumption `estimateFirmwareRam` already documents
 * (src/utils/validateGraph.ts).
 *
 * Every MatrixOutput is a root, mirrors included — an output with nothing
 * wired into it still has to be set up. A build with no LED output (a stream,
 * a panel, a switched strip) is walked back from its other terminals. With no
 * terminal at all there is nothing to walk back from, so the graph is left
 * alone and validation reports it.
 */
export function reachableFromOutputs(nodes: StudioNode[], edges: StudioEdge[], sink = 'MatrixOutput'): StudioNode[] {
  const outputs = nodes.filter((n) => n.data.nodeType === sink)
  const terminals = [...nodes.filter((n) => TERMINAL_NODE_TYPES.has(n.data.nodeType)), ...phoneLiveRemotes(nodes, edges)]
  if (outputs.length === 0 && terminals.length === 0) return nodes
  // Board carries no ports — it is the target authority codegen reads as
  // configuration (selectedPhysicalBoardProfile), so it is never "unreachable".
  //
  // An auxiliary display is a root too. It is never upstream of an LED output
  // and never will be, so walking back only from MatrixOutput would prune a
  // configured display and everything feeding it straight out of the sketch —
  // the part would sit dark on a board that compiled and uploaded cleanly,
  // which is the failure the display plan rules out.
  const roots = [
    ...outputs,
    ...nodes.filter((n) => n.data.nodeType === 'Board'),
    ...terminals,
    // No explicit root for the custom Display document node: it has no
    // physical existence of its own any more (see the panel/document split in
    // docs/design/displays.md#panel-ownership), so an
    // unwired one correctly has nothing to draw with. A screen design is the
    // panel's own property now rather than a node wired into it, so there is
    // no mount edge to follow: the panel is already a root above, and its
    // design comes with it.
  ]

  const sources = new Map<string, string[]>()
  for (const e of edges) {
    if (!e.source || !e.target) continue
    const list = sources.get(e.target)
    if (list) list.push(e.source)
    else sources.set(e.target, [e.source])
  }

  const keep = new Set<string>()
  const stack = roots.map((n) => n.id)
  while (stack.length) {
    const id = stack.pop()!
    if (keep.has(id)) continue
    keep.add(id)
    for (const src of sources.get(id) ?? []) stack.push(src)
  }
  return nodes.filter((n) => keep.has(n.id))
}
