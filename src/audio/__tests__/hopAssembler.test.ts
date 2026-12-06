import { describe, expect, it } from 'vitest'
import { HOP_PLANES, HOP_SIZE, HopAssembler, HopClock, foldBeat, hopPlanes } from '../hopAssembler'

/** A mono ramp of `count` samples starting at `start`, as three equal planes. */
function ramp(start: number, count: number): Float32Array[] {
  const plane = Float32Array.from({ length: count }, (_, i) => start + i)
  return [plane, plane.map(v => -v), plane.map(v => v * 2)]
}

describe('HopAssembler', () => {
  it('yields contiguous hops and drops no sample across uneven quanta', () => {
    const hops: Float32Array[] = []
    const assembler = new HopAssembler(HOP_PLANES, HOP_SIZE, hop => hops.push(hop))
    let next = 0
    // 128-sample render quanta, a short one and a long one: nothing lines up
    // with the hop size, which is what a frame-rate sampler cannot cope with.
    for (const size of [128, 128, 100, 128, 300, 7, 128, 128, 128, 128, 128, 90, 128, 128, 128]) {
      assembler.push(ramp(next, size), size)
      next += size
    }
    expect(hops.length).toBe(Math.floor(next / HOP_SIZE))
    hops.forEach((hop, h) => {
      const { mono, left, right } = hopPlanes(hop)
      for (let i = 0; i < HOP_SIZE; i++) {
        const expected = h * HOP_SIZE + i
        expect(mono[i]).toBe(expected)
        expect(left[i]).toBe(-expected)
        expect(right[i]).toBe(expected * 2)
      }
    })
  })

  it('hands each hop its own array and reports where in the quantum it ended', () => {
    const seen: Array<[Float32Array, number]> = []
    const assembler = new HopAssembler(1, 4, (hop, consumed) => seen.push([hop, consumed]))
    assembler.push([[1, 2, 3]], 3)
    assembler.push([[4, 5, 6, 7, 8, 9]], 6)
    expect(seen.map(([, consumed]) => consumed)).toEqual([1, 5])
    expect(Array.from(seen[0][0])).toEqual([1, 2, 3, 4])
    expect(Array.from(seen[1][0])).toEqual([5, 6, 7, 8])
    expect(seen[0][0].buffer).not.toBe(seen[1][0].buffer)
  })
})

describe('HopClock', () => {
  it('follows the audio clock between hops and re-anchors after a stall', () => {
    const clock = new HopClock(250)
    expect(clock.at(1000, 5000)).toBe(5000)
    expect(clock.at(1010.7, 5011)).toBeCloseTo(5010.7)
    expect(clock.at(1021.3, 5900)).toBe(5900)
    expect(clock.at(1032, 5910.7)).toBeCloseTo(5910.7)
  })
})

describe('foldBeat', () => {
  it('keeps a beat found in an earlier hop of the same frame', () => {
    let fold = foldBeat(null, { beat: true, beatConfidence: 0.7 })
    fold = foldBeat(fold, { beat: false, beatConfidence: 0.1 })
    expect(fold).toEqual({ beat: true, beatConfidence: 0.7 })
    fold = foldBeat(fold, { beat: true, beatConfidence: 0.5 })
    expect(fold).toEqual({ beat: true, beatConfidence: 0.7 })
  })

  it('reports the latest confidence when no hop had a beat', () => {
    const fold = foldBeat(foldBeat(null, { beat: false, beatConfidence: 0.2 }), { beat: false, beatConfidence: 0.3 })
    expect(fold).toEqual({ beat: false, beatConfidence: 0.3 })
  })
})
