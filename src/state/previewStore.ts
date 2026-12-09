import { create } from 'zustand'
import { signalVisual, type SignalVisual } from '../utils/signalVisual'

// Latest per-node output ports, published by the LEDPreview render loop from a
// single evaluation pass and consumed by each node's top-of-node preview.
// Keyed by node id → { portId: value } (frames, colors, palettes, …).
interface PreviewState {
  outputs: Map<string, Record<string, unknown>>
  signals: Map<string, SignalVisual>
  /** The Board's master brightness (0-255), published beside the outputs.
   *
   *  Every frame here is raw, routed one included. The evaluator's buffers are
   *  pooled and shared, so dimming them at publish time would corrupt the next
   *  pass and darken the edge-signal lighting too. `HardwareLedPreview` scales
   *  by this on paint instead — one place for every LED preview, so a source
   *  node and the output it feeds cannot disagree about how bright a frame is,
   *  and neither can be dimmed twice. */
  brightness: number
  setOutputs: (outputs: Map<string, Record<string, unknown>>, brightness?: number) => void
  /** Publish the hot Stereo VU presentation without rebuilding every node's
   * preview snapshot. The VU renderer owns this value (it is not pooled), so it
   * is safe to retain directly until the next meter frame. */
  setStereoVu: (nodeId: string, vu: unknown) => void
  clear: () => void
}

type RGB = { r: number; g: number; b: number }
type Frame = RGB[][]

function isFrame(v: unknown): v is Frame {
  return Array.isArray(v) && Array.isArray((v as unknown[])[0])
}

// The evaluator's frames come from a recycling pool and are only valid until
// two evaluation passes later, and a route's frame is reused and dimmed in
// place, but this store's consumers (node thumbnails, edge
// lighting) read them asynchronously after publish. Copy each published frame
// into a store-owned buffer, one per port, rewritten in place.
//
// The buffer keeps its identity from publish to publish. Nothing needs it to
// change: every frame consumer paints from `subscribe`, which runs on each
// publish whatever the values are, and a selector on a node's ports then
// re-renders only when something other than pixels changed.
const frameCopies = new Map<string, Frame>()

function blankCopy(W: number, H: number): Frame {
  return Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 0, g: 0, b: 0 })))
}

function copyFrameForStore(key: string, src: Frame): Frame {
  const H = src.length
  const W = src[0]?.length ?? 0
  let dst = frameCopies.get(key)
  // Carried forward from the last publish: already the store's own.
  if (dst === src) return dst
  if (!dst || dst.length !== H || (dst[0]?.length ?? 0) !== W) {
    dst = blankCopy(W, H)
    frameCopies.set(key, dst)
  }
  for (let y = 0; y < H; y++) {
    const s = src[y], d = dst[y]
    for (let x = 0; x < W; x++) {
      const sp = s[x], dp = d[x]
      dp.r = sp.r; dp.g = sp.g; dp.b = sp.b
    }
  }
  return dst
}

function samePortValues(a: Record<string, unknown> | undefined, b: Record<string, unknown>): boolean {
  if (!a) return false
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  for (const key of bKeys) {
    if (!Object.is(a[key], b[key])) return false
  }
  return true
}

export const usePreviewStore = create<PreviewState>((set) => ({
  outputs: new Map(),
  signals: new Map(),
  brightness: 255,
  clear: () => {
    frameCopies.clear()
    set({ outputs: new Map(), signals: new Map(), brightness: 255 })
  },
  setStereoVu: (nodeId, vu) => set((state) => {
    const previous = state.outputs.get(nodeId)
    if (previous?.vu === vu) return state
    const outputs = new Map(state.outputs)
    outputs.set(nodeId, { ...previous, vu })
    return { outputs }
  }),
  setOutputs: (outputs, brightness) => set((state) => {
    const stableOutputs = new Map<string, Record<string, unknown>>()
    const signals = new Map<string, SignalVisual>()
    for (const [nodeId, ports] of outputs) {
      // Snapshot pooled frames into store-owned buffers (see frameCopies).
      let snapshotted: Record<string, unknown> | null = null
      for (const [portId, value] of Object.entries(ports)) {
        if (!isFrame(value)) continue
        if (!snapshotted) snapshotted = { ...ports }
        snapshotted[portId] = copyFrameForStore(`${nodeId}:${portId}`, value)
      }
      const nextRaw = snapshotted ?? ports
      const previousPorts = state.outputs.get(nodeId)
      const nextPorts = previousPorts && samePortValues(previousPorts, nextRaw) ? previousPorts : nextRaw
      stableOutputs.set(nodeId, nextPorts)
      for (const [portId, value] of Object.entries(nextPorts)) {
        const visual = signalVisual(value)
        if (!visual) continue
        const key = `${nodeId}:${portId}`
        const previous = state.signals.get(key)
        // Preserve object identity when the sampled light is unchanged. Edge
        // components can then subscribe to one signal without re-rendering for
        // every unrelated 60 fps preview-store publish.
        signals.set(
          key,
          previous && previous.color === visual.color && previous.energy === visual.energy
            ? previous
            : visual,
        )
      }
    }
    // Forget the copy buffers of nodes that no longer publish (deleted, or
    // gone with a graph switch) — otherwise frameCopies retains a full
    // frame buffer per abandoned node-port for the rest of the session.
    // Hot-only publishes carry the previous outputs forward, so every live
    // node is present in `outputs` on every call.
    for (const key of frameCopies.keys()) {
      const nodeId = key.slice(0, key.lastIndexOf(':'))
      if (!outputs.has(nodeId)) frameCopies.delete(key)
    }
    return {
      outputs: stableOutputs,
      signals,
      brightness: brightness == null ? state.brightness : Math.max(0, Math.min(255, brightness)),
    }
  }),
}))
