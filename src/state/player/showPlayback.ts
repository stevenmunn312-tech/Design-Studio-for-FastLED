import { create } from 'zustand'
import type { ShowFile } from '../../types/showFile'
import type { PatternEntryPolicy } from '../patterns/patternPick'
import type { createShowRenderContext, renderShowFrame } from './showPreview'

// Bridges a PerformanceGenerator node's live show playback to the evaluator.
// The node body publishes the show it holds and its position here; the
// generator's evaluate handler reads this each pass (via getState, so the
// per-frame posMs updates don't re-render subscribers) and draws the show on
// its Show wire, so the LED output and any frame node between see it.

interface ShowPlaybackState {
  /** The PerformanceGenerator node currently driving the main preview, or null. */
  nodeId: string | null
  show: ShowFile | null
  posMs: number
  useGroupInputs: boolean
  /** Each collection position's entry policy as the device plays it
   *  (showEntryPolicies.ts), worked out by the body that publishes the show. */
  entry: readonly PatternEntryPolicy[]
  playing: boolean
  setPlayback: (
    p: Partial<Pick<ShowPlaybackState, 'nodeId' | 'show' | 'posMs' | 'useGroupInputs' | 'entry' | 'playing'>>,
  ) => void
  /** Release the main preview if this node currently owns it. */
  clearPlayback: (nodeId: string) => void
}

export const useShowPlayback = create<ShowPlaybackState>()((set) => ({
  nodeId: null,
  show: null,
  posMs: 0,
  useGroupInputs: false,
  entry: [],
  playing: false,
  setPlayback: (p) => set(p),
  clearPlayback: (nodeId) =>
    set((s) =>
      s.nodeId === nodeId || s.nodeId === null
        ? { nodeId: null, show: null, posMs: 0, entry: [], playing: false }
        : s,
    ),
}))

/**
 * The show renderer, registered by showPreview.ts as it loads. The evaluator
 * cannot import it: showPreview renders pattern groups through graphEvaluator,
 * which loads the generator's handler, and that cycle breaks whichever module
 * loads first. Whatever publishes a show (the node body) has loaded it.
 */
export interface ShowRenderer {
  renderShowFrame: typeof renderShowFrame
  createShowRenderContext: typeof createShowRenderContext
}

let renderer: ShowRenderer | null = null

export function registerShowRenderer(next: ShowRenderer): void {
  renderer = next
}

export function showRenderer(): ShowRenderer | null {
  return renderer
}

/**
 * A pass that draws the show at its own position, keyed by the pass's
 * instance prefix: a recording steps the show frame by frame while the live
 * preview keeps playing at the transport's position. Read by the generator's
 * evaluate handler; anything else reads `posMs`.
 */
const passPositions = new Map<string, number>()

export function setShowPassPosition(instancePrefix: string, posMs: number | null): void {
  if (posMs === null) passPositions.delete(instancePrefix)
  else passPositions.set(instancePrefix, posMs)
}

export function showPassPosition(instancePrefix: string): number | undefined {
  return passPositions.get(instancePrefix)
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { useShowPlayback?: typeof useShowPlayback }).useShowPlayback = useShowPlayback
}
