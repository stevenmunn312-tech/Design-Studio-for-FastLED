import { create } from 'zustand'
import type { ShowFile } from '../../types/showFile'
import type { PatternEntryPolicy } from '../patterns/patternPick'

// Bridges a PerformanceGenerator node's live show playback to the main LED
// preview, the only place a show is drawn. The node body publishes the show it
// holds and its position here; LEDPreview reads this each frame (via getState, so the
// per-frame posMs updates don't re-render subscribers) and renders the show in
// the big preview canvas.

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

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { useShowPlayback?: typeof useShowPlayback }).useShowPlayback = useShowPlayback
}
