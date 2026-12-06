import workletUrl from './hopCapture.worklet?worker&url'
import { HOP_PLANES, HOP_SIZE, HopClock } from './hopAssembler'

/**
 * A live audio source's contiguous 512-sample hops, from an AudioWorklet.
 * See `hopAssembler.ts` for why. `openHopTap` resolves `null` wherever the
 * worklet cannot run (no `AudioWorkletNode`, no `audioWorklet`, `addModule`
 * rejecting, a context that is not a real one); callers then keep sampling an
 * AnalyserNode once per animation frame.
 */
export interface HopTap {
  /** Connect the audio to analyse into this node. */
  readonly input: AudioNode
  /** Stop delivery and release the nodes. */
  close(): void
}

/** Called once per hop, in order. `planar` is mono, left, right; `timeMs` is the
 *  hop's end on the wall clock (`performance.now()` timebase). */
export type HopListener = (planar: Float32Array, timeMs: number) => void

const loaded = new WeakMap<object, Promise<void>>()

function loadModule(context: AudioContext): Promise<void> {
  let pending = loaded.get(context)
  if (!pending) {
    pending = context.audioWorklet.addModule(workletUrl)
    loaded.set(context, pending)
    // A failed load is retried by the next context, never cached as success.
    pending.catch(() => loaded.delete(context))
  }
  return pending
}

export async function openHopTap(context: AudioContext | null, onHop: HopListener): Promise<HopTap | null> {
  if (!context || typeof AudioWorkletNode === 'undefined' || !context.audioWorklet) return null
  try {
    await loadModule(context)
    const node = new AudioWorkletNode(context, 'hop-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    })
    // A node nothing pulls on is never rendered: give it a silent path to the
    // destination. The worklet writes no output, and the gain is zero besides.
    const mute = context.createGain()
    mute.gain.value = 0
    node.connect(mute)
    mute.connect(context.destination)
    const clock = new HopClock()
    const sampleRate = context.sampleRate
    let open = true
    node.port.onmessage = (event: MessageEvent<{ hop: Float32Array; endFrame: number }>) => {
      if (!open) return
      const { hop, endFrame } = event.data
      if (!(hop instanceof Float32Array) || hop.length !== HOP_PLANES * HOP_SIZE) return
      onHop(hop, clock.at((endFrame / sampleRate) * 1000, performance.now()))
    }
    return {
      input: node,
      close() {
        open = false
        node.port.onmessage = null
        node.disconnect()
        mute.disconnect()
      },
    }
  } catch {
    return null
  }
}
