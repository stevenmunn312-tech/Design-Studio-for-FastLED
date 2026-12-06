/**
 * Contiguous analysis hops from Web Audio's render quanta.
 *
 * The firmware analyses every contiguous 512-sample block. The browser used to
 * ask an AnalyserNode for "the latest 512 samples" once per animation frame,
 * which skips audio at a frame faster than a hop and repeats it at a slower
 * one, so a 30 fps or throttled tab analysed a different signal from the
 * device. An AudioWorklet sees every 128-frame quantum; this assembler turns
 * them into hops with no sample dropped or repeated, however the quanta fall.
 */

/** Samples per analysis hop; the analyzer's FFT size (`MIC_FFT_SIZE`). */
export const HOP_SIZE = 512

/** Planes in a hop, in order: mono downmix, left, right. */
export const HOP_PLANES = 3

export type HopHandler = (hop: Float32Array, consumed: number) => void

/**
 * Collects planar quanta into hops. A hop is one Float32Array holding each
 * plane's `hopSize` samples back to back. The handler owns the array it is
 * given (it is a fresh allocation, so it can be transferred); `consumed` is how
 * many samples of the quantum being pushed were used to finish the hop.
 */
export class HopAssembler {
  private buffer: Float32Array
  private filled = 0

  constructor(
    private readonly planes: number,
    private readonly hopSize: number,
    private readonly onHop: HopHandler,
  ) {
    this.buffer = new Float32Array(planes * hopSize)
  }

  /** Append one quantum; `planes[p]` holds its `length` samples of plane p. */
  push(planes: readonly ArrayLike<number>[], length: number): void {
    let offset = 0
    while (offset < length) {
      const take = Math.min(length - offset, this.hopSize - this.filled)
      for (let p = 0; p < this.planes; p++) {
        const source = planes[p]
        const base = p * this.hopSize + this.filled
        for (let i = 0; i < take; i++) this.buffer[base + i] = source[offset + i]
      }
      this.filled += take
      offset += take
      if (this.filled === this.hopSize) {
        const hop = this.buffer
        this.buffer = new Float32Array(this.planes * this.hopSize)
        this.filled = 0
        this.onHop(hop, offset)
      }
    }
  }
}

/**
 * Maps audio-clock time to the wall clock the analysers and the display delay
 * use. The first hop anchors the two; a stall (suspended context, a long
 * main-thread pause) that moves them apart re-anchors so the offset never
 * accumulates.
 */
export class HopClock {
  private offset: number | null = null

  constructor(private readonly maxDriftMs = 250) {}

  at(audioMs: number, wallMs: number): number {
    const mapped = this.offset === null ? Number.NaN : audioMs + this.offset
    if (!Number.isFinite(mapped) || Math.abs(mapped - wallMs) > this.maxDriftMs) {
      this.offset = wallMs - audioMs
      return wallMs
    }
    return mapped
  }

  reset(): void {
    this.offset = null
  }
}

/** Views of one hop's planes. */
export function hopPlanes(hop: Float32Array, hopSize = HOP_SIZE): { mono: Float32Array; left: Float32Array; right: Float32Array } {
  return {
    mono: hop.subarray(0, hopSize),
    left: hop.subarray(hopSize, 2 * hopSize),
    right: hop.subarray(2 * hopSize, 3 * hopSize),
  }
}

export interface BeatFold {
  beat: boolean
  beatConfidence: number
}

/**
 * Several hops can finish between two published frames. Their analysis state
 * is already exact; what a frame must not lose is a beat found in an earlier
 * hop, so the frame reports a beat if any hop had one, with the strongest
 * confidence among the hops that did.
 */
export function foldBeat(pending: BeatFold | null, next: BeatFold): BeatFold {
  if (!pending) return { beat: next.beat, beatConfidence: next.beatConfidence }
  if (next.beat && pending.beat) return { beat: true, beatConfidence: Math.max(pending.beatConfidence, next.beatConfidence) }
  if (next.beat) return { beat: true, beatConfidence: next.beatConfidence }
  if (pending.beat) return pending
  return { beat: false, beatConfidence: next.beatConfidence }
}
