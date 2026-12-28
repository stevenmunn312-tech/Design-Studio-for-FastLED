/**
 * Where a `playercontrols` bundle lands.
 *
 * A bundle leaves a source's Controls output and may pass through any number
 * of Player Controls nodes (into Controls In, out of Controls) before it
 * reaches something that acts on it. The generators, the connection-time
 * picker, validation and the preview all ask this one walk, so none can see a
 * different end for the same wire.
 */
import type { PlayerControlDestination } from './playerControlAssignments'

export interface ControlChainNode {
  id: string
  data: { nodeType: string }
}

export interface ControlChainEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/**
 * What a `playercontrols` chain can end at.
 *
 * One union, shared with the connection-time picker: `playerControlAssignments`
 * names which of these act on each function, this walk names which of them a
 * given bundle reaches, and the picker intersects the two. Declaring the
 * kinds twice would let a new destination reach the generators while the
 * picker went on offering it nothing.
 */
export type ControlChainSink = PlayerControlDestination

/** The node types a chain can end at, and what each of them is. */
export const CONTROL_CHAIN_SINKS: Record<string, ControlChainSink | undefined> = {
  PatternMaster: 'player',
  PerformanceGenerator: 'performance',
  MatrixOutput: 'output',
  PatternSlideshow: 'engine',
}

/**
 * Every node a control bundle lands on, following Player Controls links.
 *
 * One walk for all of them, because "does this wire go anywhere" is one
 * question with several answers now. A panel wired to an LED output is serviced
 * by a normal sketch; one wired to Music Player is serviced by the SD player;
 * one wired to a Pattern Slideshow browses that show's collection; one wired
 * to several is serviced by whichever generator the graph selects. Answering
 * only the player half is what made a touch panel look unroutable in a plain
 * sketch for as long as an LED output had nothing to receive it on.
 */
export function controlChainDestinations(
  sourceId: string,
  edges: readonly ControlChainEdge[],
  byId: ReadonlyMap<string, ControlChainNode>,
): Set<string> {
  const found = new Set<string>()
  const pending = [sourceId]
  const seen = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    for (const edge of edges) {
      if (edge.source !== id || edge.sourceHandle !== 'controls') continue
      const target = byId.get(edge.target)
      if (!target) continue
      if (target.data.nodeType === 'ControlMap' && edge.targetHandle === 'controlsIn') pending.push(target.id)
      else if (edge.targetHandle === 'controls' && CONTROL_CHAIN_SINKS[target.data.nodeType]) found.add(target.id)
    }
  }
  return found
}
