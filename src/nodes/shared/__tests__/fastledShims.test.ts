import { describe, it, expect } from 'vitest'
import { makeShims, usesShims, SHIM_NAMES, CPP_SHIM_HELPERS } from '../fastledShims'

describe('makeShims', () => {
  const s = makeShims(0)

  it('sin8 follows a sine centred at 128', () => {
    expect(s.sin8(0)).toBe(128)    // sin(0)   → mid
    expect(s.sin8(64)).toBe(255)   // sin(π/2) → peak
    expect(s.sin8(128)).toBe(128)  // sin(π)   → mid
    expect(s.sin8(192)).toBe(1)    // sin(3π/2)→ trough: FastLED's table bottoms at 1
  })

  // FastLED 3.10.10 sin8_C (platforms/shared/trig8.h), worked by hand from its
  // b_m16_interleave table: one value inside each section of each quadrant.
  it('sin8 is FastLED’s table, not a rounded sine', () => {
    expect([8, 24, 40, 56].map((x) => s.sin8(x))).toEqual([152, 197, 231, 250])
    expect([72, 100, 120].map((x) => s.sin8(x))).toEqual([250, 207, 152])
    expect([136, 200, 248].map((x) => s.sin8(x))).toEqual([104, 6, 104])
  })

  it('sin16 is FastLED’s eight-section approximation', () => {
    expect(s.sin16(0)).toBe(0)
    expect(s.sin16(16384)).toBe(32645)
    expect(s.sin16(49152)).toBe(-32645)
  })

  it('cos8 leads sin8 by a quarter turn', () => {
    expect(s.cos8(0)).toBe(255)    // cos(0) → peak
    expect(s.cos8(64)).toBe(128)
  })

  it('sin8 wraps its argument at 256', () => {
    expect(s.sin8(256)).toBe(s.sin8(0))
    expect(s.sin8(320)).toBe(s.sin8(64))
  })

  it('scale8 is the fixed FastLED scale (v*(1+s) >> 8)', () => {
    expect(s.scale8(255, 128)).toBe(128)
    expect(s.scale8(255, 255)).toBe(255)
    expect(s.scale8(0, 200)).toBe(0)
  })

  it('qadd8 / qsub8 saturate at the byte bounds', () => {
    expect(s.qadd8(200, 100)).toBe(255)
    expect(s.qadd8(10, 20)).toBe(30)
    expect(s.qsub8(50, 100)).toBe(0)
    expect(s.qsub8(100, 40)).toBe(60)
  })

  it('beatsin8 sits mid-range at t=0 and respects lo/hi', () => {
    expect(makeShims(0).beatsin8(60)).toBe(128)        // mid of 0..255
    expect(makeShims(0).beatsin8(60, 0, 100)).toBe(50) // mid of 0..100
  })

  // FastLED's beat88 and beatsin bodies by hand: 250 ms at 60 BPM is
  // (250 * 15360 * 280) >> 16 = 16406, a quarter turn and a little.
  it('beatsin16 scales and clamps as FastLED does', () => {
    expect(makeShims(0).beatsin16(60)).toBe(32768)
    // sin16(16406) + 32768 = 65409, scale16 by 1000: 65409 * 1001 >> 16 = 999.
    expect(makeShims(0.25).beatsin16(60, 0, 1000)).toBe(999)
    // A range that wraps (hi below lo) is held at hi, as on the board.
    expect(makeShims(0.25).beatsin8(60, 200, 100)).toBe(100)
  })

  it('beatsin8 advances with time', () => {
    // Quarter beat at 60bpm = 0.25s → sine peak.
    expect(makeShims(0.25).beatsin8(60, 0, 100)).toBe(100)
  })

  it('triwave8 ramps up then down across the byte domain', () => {
    expect(s.triwave8(0)).toBe(0)
    expect(s.triwave8(64)).toBe(128)
    expect(s.triwave8(128)).toBe(255)   // peak at the midpoint
    expect(s.triwave8(192)).toBe(127)
    expect(s.triwave8(255)).toBe(1)
  })

  it('quadwave8 / cubicwave8 keep the triangle endpoints', () => {
    expect(s.quadwave8(0)).toBe(0)
    expect(s.quadwave8(128)).toBe(255)
    expect(s.cubicwave8(0)).toBe(0)
    expect(s.cubicwave8(128)).toBe(255)
  })

  it('ease8InOutCubic is smoothstep (0→0, 128→128, 255→255)', () => {
    expect(s.ease8InOutCubic(0)).toBe(0)
    expect(s.ease8InOutCubic(128)).toBe(128)
    expect(s.ease8InOutCubic(255)).toBe(255)
  })

  it('ease8InOutQuad pins the endpoints', () => {
    expect(s.ease8InOutQuad(0)).toBe(0)
    expect(s.ease8InOutQuad(255)).toBe(255)
  })

  it('blend8 mixes two bytes by a 0–255 fraction', () => {
    expect(s.blend8(0, 255, 0)).toBe(0)
    expect(s.blend8(0, 255, 255)).toBe(255)
    expect(s.blend8(0, 255, 128)).toBe(128)
  })

  it('lerp8by8 interpolates up and down', () => {
    expect(s.lerp8by8(0, 255, 128)).toBe(128)
    expect(s.lerp8by8(100, 200, 128)).toBe(150)
    expect(s.lerp8by8(200, 100, 128)).toBe(150)
  })

  it('lerp16by16 interpolates over the 16-bit domain', () => {
    expect(s.lerp16by16(0, 65535, 32768)).toBe(32767)
    expect(s.lerp16by16(0, 1000, 65535)).toBe(999)
  })

  it('sqrt16 is an integer square root', () => {
    expect(s.sqrt16(256)).toBe(16)
    expect(s.sqrt16(255)).toBe(15)
    expect(s.sqrt16(65535)).toBe(255)
  })

  it('nscale8 scales a byte like scale8', () => {
    expect(s.nscale8(255, 128)).toBe(128)
    expect(s.nscale8(255, 255)).toBe(255)
  })
})

describe('usesShims', () => {
  it('detects shim usage', () => {
    expect(usesShims('sin8(r*200)')).toBe(true)
    expect(usesShims('beatsin16(60)')).toBe(true)
  })
  it('is false for plain Math expressions', () => {
    expect(usesShims('sin(x*6+t)*0.5+0.5')).toBe(false)
  })
})

describe('CPP_SHIM_HELPERS', () => {
  it('defines a float wrapper for every shim', () => {
    for (const name of SHIM_NAMES) {
      expect(CPP_SHIM_HELPERS).toContain(`_f${name}(`)
    }
  })
})
