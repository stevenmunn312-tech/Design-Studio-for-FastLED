// Which Pattern Collections feed a show engine, read straight or through a
// Pattern Set Switch.
//
// The preview, build mode, both generators' lookups, validation and the
// thumbnail and name tables all ask here, so none can see a different list.
//
// A live switch (Select wired, a pattern on both sides) puts both collections
// in one list, A's patterns then B's. Each position in that list is a slot,
// and a set is a run of slots. A pattern held by both collections takes a slot
// in each but is compiled once. With Select unwired the switch picks its side
// when the sketch is built, and only that side is in the list.
//
// Structural and dependency-free, because buildMode.ts is.

export const PATTERN_SET_SWITCH_TYPE = 'PatternSetSwitch'

/** The one engine that plays through a switch. */
const SWITCHED_ENGINE = 'PatternSlideshow'

interface SetNode {
  id: string
  data: { nodeType?: unknown; properties?: unknown }
}
interface SetEdge {
  source: string
  target: string
  targetHandle?: string | null
}

export interface PatternSetRanges {
  switchId: string
  /** First slot of A and of B. */
  start: readonly [number, number]
  /** Patterns in A and in B, both at least 1. */
  count: readonly [number, number]
}

export interface PatternSetSources<T> {
  /** The collections in play, in slot order. */
  collections: T[]
  /** Set only for a live switch. */
  sets: PatternSetRanges | null
}

const isType = (node: SetNode | undefined, type: string) => node?.data.nodeType === type

export function collectionPatternIds(node: SetNode | undefined): string[] {
  const ids = (node?.data.properties as { patternIds?: unknown } | undefined)?.patternIds
  return Array.isArray(ids) ? ids as string[] : []
}

export function patternSetSources<T extends SetNode>(
  nodes: readonly T[], edges: readonly SetEdge[], engineId: string,
): PatternSetSources<T> {
  const wiredTo = (id: string, port: string): T | undefined => {
    const edge = edges.find((entry) => entry.target === id && entry.targetHandle === port)
    return edge && nodes.find((node) => node.id === edge.source)
  }
  const source = wiredTo(engineId, 'patternset')
  if (source && isType(source, 'PatternCollection')) return { collections: [source], sets: null }
  if (!source || !isType(source, PATTERN_SET_SWITCH_TYPE)
    || !isType(nodes.find((node) => node.id === engineId), SWITCHED_ENGINE)) return { collections: [], sets: null }

  const side = (port: 'a' | 'b') => {
    const node = wiredTo(source.id, port)
    return isType(node, 'PatternCollection') ? node : undefined
  }
  const a = side('a')
  const b = side('b')
  const count = [collectionPatternIds(a).length, collectionPatternIds(b).length] as const
  if (a && b && count[0] > 0 && count[1] > 0
    && edges.some((edge) => edge.target === source.id && edge.targetHandle === 'select')) {
    return { collections: [a, b], sets: { switchId: source.id, start: [0, count[0]], count } }
  }
  // An empty side falls back to the other, as Frame Switch does.
  const picksB = (source.data.properties as { select?: unknown } | undefined)?.select === true
  const chosen = picksB ? (count[1] > 0 ? b : a ?? b) : (count[0] > 0 ? a : b ?? a)
  return { collections: chosen ? [chosen] : [], sets: null }
}

/** Every slot's pattern id, in order. */
export function enginePatternIds(nodes: readonly SetNode[], edges: readonly SetEdge[], engineId: string): string[] {
  return patternSetSources(nodes, edges, engineId).collections.flatMap(collectionPatternIds)
}

/**
 * Collections a Pattern Set Switch leaves out of the sketch: the side not
 * chosen while Select is unwired. A collection wired anywhere else still counts.
 */
export function unbuiltCollectionIds(nodes: readonly SetNode[], edges: readonly SetEdge[]): Set<string> {
  const switches = new Map(nodes.filter((node) => isType(node, PATTERN_SET_SWITCH_TYPE)).map((node) => [node.id, node]))
  if (switches.size === 0) return new Set()
  const built = new Set(edges.filter((edge) => edge.targetHandle === 'patternset')
    .flatMap((edge) => patternSetSources(nodes, edges, edge.target).collections.map((node) => node.id)))
  return new Set(edges
    .filter((edge) => switches.has(edge.target) && (edge.targetHandle === 'a' || edge.targetHandle === 'b') && !built.has(edge.source))
    .map((edge) => edge.source))
}

/** The set a slot belongs to: 0 for A, 1 for B. */
export function patternSetOf(sets: Pick<PatternSetRanges, 'start'>, slot: number): 0 | 1 {
  return slot >= sets.start[1] ? 1 : 0
}
