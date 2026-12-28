// The names of the patterns a rotating engine holds, for the panels that say
// which one is playing.
//
// Separate from `bakeBrowserThumbnails` on purpose, and this is the whole
// point of the file. A name is metadata: reading it evaluates nothing, so it
// needs no trust decision, costs a few bytes rather than a flash budget, and
// survives a collection too large to picture. Baking pictures is none of those
// things. While the two travelled together, a Show Status panel with no OLED
// beside it had no name table at all and reported blanks, and an over-budget
// collection lost its names along with its thumbnails.

import type { StudioNode, StudioEdge } from '../state/graphStore'
import { DISPLAY_SOURCE_NODE_TYPES } from '../state/displays/displaySignal'
import { enginePatternIds } from '../state/patterns/patternSets'

/** Pattern names in collection order, per rotating-engine node id. */
export type PatternNames = Record<string, string[]>

/**
 * One engine's patterns, named, a name a slot. A pattern with no name is
 * called by its id. A Home Assistant light's effect list reads this as well,
 * on the canvas and in the sketch, so both list the same names.
 */
export function enginePatternNames(
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  graphNames: Record<string, { name?: string }>,
  engineId: string,
): string[] {
  return enginePatternIds(nodes, edges, engineId).map((id) => graphNames[id]?.name ?? id)
}

/**
 * Every Music Player and Pattern Slideshow's collection, named.
 *
 * Keyed by the engine rather than by the panel, the same way the baked
 * thumbnails are: the engine owns the collection, and two panels reading one
 * show must name the same patterns.
 */
export function collectionPatternNames(
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  graphNames: Record<string, { name?: string }> = {},
  sourceIds?: ReadonlySet<string>,
): PatternNames {
  const out: PatternNames = {}
  for (const node of nodes) {
    const kind = DISPLAY_SOURCE_NODE_TYPES[node.data.nodeType]
    if (kind !== 'player' && kind !== 'slideshow') continue
    if (sourceIds && !sourceIds.has(node.id)) continue
    out[node.id] = enginePatternNames(nodes, edges, graphNames, node.id)
  }
  return out
}
