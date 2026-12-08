import type { GroupRegistry } from '../../state/graphEvaluator'
import type { ShowFile } from '../../types/showFile'
import { renderShowFrame, type ShowRenderContext } from '../../state/player/showPreview'
import { bakedFrameAt } from '../../state/player/performanceBakeStore'
import type { PatternEntryPolicy } from '../../state/patterns/patternPick'

interface ShowPlaybackPreview {
  nodeId: string | null
  show: ShowFile | null
  posMs: number
  useGroupInputs: boolean
  /** Entry policy per collection position as the device plays it; absent restarts. */
  entry?: readonly PatternEntryPolicy[]
}

// PerformanceGenerator has no `frame` graph port (a firmware-facing one would
// be misleading — a normal sketch has no audio transport to drive it; see the
// node definition comment in nodeLibrary.ts). Instead, its body publishes the
// show it holds to the main LED preview, the only place a show is drawn
// (PerformanceGeneratorBody → showPlayback.ts's `setPlayback`); this just
// renders whatever that store currently holds over the graph's own terminal
// frame, once per evaluated pass.
//
// `context` is the show render state the frame steps (showPreview.ts). The
// main LED preview uses the default; any other caller rendering the same show
// in the same frames (a second output, a recording) passes its own, or the
// patterns would step twice a frame and the entry clocks would fight.
export function applyShowPlaybackSignal(
  frame: ReturnType<typeof renderShowFrame>,
  playback: ShowPlaybackPreview,
  W: number,
  H: number,
  groups: GroupRegistry,
  trusted = true,
  context?: ShowRenderContext,
): ReturnType<typeof renderShowFrame> {
  if (!playback.show || !playback.nodeId) return frame

  const baked = trusted || !playback.show.patternSet?.length
    ? bakedFrameAt(playback.nodeId, playback.posMs)
    : null
  return baked
    ?? renderShowFrame(playback.show, playback.posMs, W, H, groups, playback.useGroupInputs, trusted, playback.entry, context)
}
