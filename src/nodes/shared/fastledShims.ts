// FastLED fixed-point helper shims, shared by the live-preview evaluator and the
// C++ generator so an ANIMartRIX-style formula behaves the same in the browser
// preview and on-device.
//
// On-device these (sin8, cos8, beatsin8, …) are native FastLED functions taking
// uint8_t/uint16_t and returning the same. The preview runs exact ports of the
// same integer code (lib8tion.ts), so a formula gives the same bytes on both
// sides. beatsin8/16 are the one place the sketch does not call FastLED's own:
// that reads `millis()`, and a formula's beat follows its clock `t` instead, in
// the preview and on the board, so Master Speed and a Restart entry move it.

import { scale16, sin16 as sin16Exact, sin8 as sin8Exact } from './lib8tion'

/** Wrap to the uint8_t domain (0–255) the way a C++ cast would. */
function u8(x: number): number { return ((Math.floor(x) % 256) + 256) % 256 }
/** Wrap to the uint16_t domain (0–65535). */
function u16(x: number): number { return ((Math.floor(x) % 65536) + 65536) % 65536 }
function clampByte(x: number): number { return Math.max(0, Math.min(255, x)) }
/** FastLED `scale8` (FASTLED_SCALE8_FIXED, the default): `i * (1 + scale) >> 8`,
 *  so 255 scaled by 255 stays 255. The board runs this one, so the preview must. */
function fixedScale8(i: number, scale: number): number { return (u8(i) * (u8(scale) + 1)) >> 8 }

/** FastLED `beat88`: a 16-bit phase from the clock, for a BPM already in Q8.8.
 *  The clock is `t` in whole milliseconds, taken as the board takes it from
 *  its float: `(uint32_t)(t * 1000.0f)`. `timebase` is in milliseconds. */
export function beat88(tSeconds: number, bpm88: number, timebase = 0): number {
  const now = Math.floor(Math.fround(Math.fround(tSeconds) * 1000)) % 4294967296
  const ms = (((now - Math.floor(timebase)) % 4294967296) + 4294967296) % 4294967296
  const msBpm = (ms * u16(bpm88)) % 4294967296
  const product = (msBpm * 280) % 4294967296
  return Math.floor(product / 65536) & 0xffff
}

/** FastLED `beat16`: `beat88`, with a plain BPM under 256 shifted into Q8.8 first. */
export function beat16(tSeconds: number, bpm: number, timebase = 0): number {
  let b = u16(bpm)
  if (b < 256) b <<= 8
  return beat88(tSeconds, b, timebase)
}

/** FastLED `beatsin88`: a 16-bit sine at a Q8.8 BPM, within `lowest..highest`. */
export function beatsin88(tSeconds: number, bpm88: number, lowest = 0, highest = 65535, timebase = 0, phase = 0): number {
  const low = u16(lowest), high = u16(highest)
  const wave = sin16Exact(u16(beat88(tSeconds, bpm88, timebase) + phase)) + 32768
  const result = u16(low + scale16(wave, u16(high - low)))
  return result > high ? high : result
}

// ── byte-domain wave / easing primitives (mirror FastLED's lib8tion) ──────────
/** Triangle wave on the uint8 domain (0→0, 128→255, 255→1). */
function triwave8b(input: number): number {
  const v = u8(input)
  let out = u8(v << 1)
  if (v & 0x80) out = 255 - out
  return clampByte(out)
}
/** Quadratic ease in/out on 0–255 (FastLED ease8InOutQuad). */
function easeInOutQuad8(input: number): number {
  const i = u8(input)
  let j = i
  if (j & 0x80) j = 255 - j
  const jj = fixedScale8(j, j)
  let jj2 = jj << 1
  if (i & 0x80) jj2 = 255 - jj2
  return clampByte(jj2)
}
/** Cubic ease in/out on 0–255 — smoothstep 3x²−2x³ (FastLED ease8InOutCubic). */
function easeInOutCubic8(input: number): number {
  const i = u8(input)
  const ii = fixedScale8(i, i)
  const iii = fixedScale8(ii, i)
  let r1 = 3 * ii - 2 * iii
  if (r1 > 255) r1 = 255
  return clampByte(r1)
}

/** The shim names exposed inside a formula sandbox. Kept in one place so the
 *  JS sandbox, the C++ helpers and the C++ printer (formulaLang.ts) stay in sync. */
export const SHIM_NAMES = [
  'sin8', 'cos8', 'sin16', 'beatsin8', 'beatsin16', 'scale8', 'qadd8', 'qsub8',
  'triwave8', 'quadwave8', 'cubicwave8', 'ease8InOutQuad', 'ease8InOutCubic',
  'blend8', 'lerp8by8', 'lerp16by16', 'sqrt16', 'nscale8',
] as const

/** Fewest and most arguments each shim takes in a formula. The C++ helpers have
 *  fixed signatures, so any other count would not compile. */
export const SHIM_ARITY: Readonly<Record<(typeof SHIM_NAMES)[number], readonly [number, number]>> = {
  sin8: [1, 1], cos8: [1, 1], sin16: [1, 1], beatsin8: [1, 3], beatsin16: [1, 3], scale8: [2, 2],
  qadd8: [2, 2], qsub8: [2, 2], triwave8: [1, 1], quadwave8: [1, 1], cubicwave8: [1, 1],
  ease8InOutQuad: [1, 1], ease8InOutCubic: [1, 1], blend8: [3, 3], lerp8by8: [3, 3], lerp16by16: [3, 3],
  sqrt16: [1, 1], nscale8: [2, 2],
}

export type ShimTable = Record<(typeof SHIM_NAMES)[number], (...args: number[]) => number>

/** Build the JS shim table for a given time `t` (seconds). beatsin8/16 read `t`,
 *  the rest are pure — so this is cheap to call once per frame and reuse. */
export function makeShims(t: number): ShimTable {
  return {
    sin8:  (x) => sin8Exact(u8(x)),
    cos8:  (x) => sin8Exact(u8(x) + 64),
    sin16: (x) => sin16Exact(u16(x)),
    // FastLED's beatsin8/16 line for line: the BPM and range are cast to bytes
    // / words as the board's `_fbeatsin8` casts them, the sum wraps in its
    // type, and a result past `hi` is held at `hi`.
    beatsin8:  (bpm, lo = 0, hi = 255)   => {
      const low = u8(lo), high = u8(hi)
      const result = u8(low + fixedScale8(sin8Exact(beat16(t, u8(bpm)) >> 8), u8(high - low)))
      return result > high ? high : result
    },
    beatsin16: (bpm, lo = 0, hi = 65535) => {
      const low = u16(lo), high = u16(hi)
      const wave = sin16Exact(beat16(t, u16(bpm))) + 32768
      const result = u16(low + scale16(wave, u16(high - low)))
      return result > high ? high : result
    },
    scale8: (v, s) => fixedScale8(v, s),
    qadd8:  (a, b) => Math.min(255, u8(a) + u8(b)),
    qsub8:  (a, b) => Math.max(0, u8(a) - u8(b)),
    triwave8:   (x) => triwave8b(x),
    quadwave8:  (x) => easeInOutQuad8(triwave8b(x)),
    cubicwave8: (x) => easeInOutCubic8(triwave8b(x)),
    ease8InOutQuad:  (x) => easeInOutQuad8(x),
    ease8InOutCubic: (x) => easeInOutCubic8(x),
    // blend8(a, b, amountOfB): mix two bytes, as FastLED's blend8_16bit does
    // on every board with room for it (platforms/shared/math8.h): the amount
    // widened by 257 to sixteen bits, then rounded.
    blend8: (a, b, amt) => {
      a = u8(a); b = u8(b); amt = u8(amt)
      return clampByte((a * 65536 + (b - a) * amt * 257 + 0x8000) >> 16)
    },
    // lerp8by8(a, b, frac): interpolate a→b by a 0–255 fraction.
    lerp8by8: (a, b, frac) => {
      a = u8(a); b = u8(b); frac = u8(frac)
      return b > a ? clampByte(a + fixedScale8(b - a, frac)) : clampByte(a - fixedScale8(a - b, frac))
    },
    // lerp16by16(a, b, frac): interpolate a→b by a 0–65535 fraction.
    lerp16by16: (a, b, frac) => {
      a = u16(a); b = u16(b); frac = u16(frac)
      return b > a ? a + Math.floor((b - a) * frac / 65536) : a - Math.floor((a - b) * frac / 65536)
    },
    sqrt16:  (x) => Math.floor(Math.sqrt(u16(x))),
    nscale8: (v, s) => fixedScale8(v, s),
  }
}

/** C++ float-wrapper definitions for the shims, so a formula like
 *  `sin8(r * 200 + t) / 255` does float division (matching the JS preview)
 *  rather than integer division on a `uint8_t` result. Emitted once when any
 *  field / formula node is present. */
export const CPP_SHIM_HELPERS = [
  '// FastLED helper shims wrapped to float so formula expressions stay floating-point.',
  'float _fsin8(float x){ return sin8((uint8_t)x); }',
  'float _fcos8(float x){ return cos8((uint8_t)x); }',
  'float _fsin16(float x){ return sin16((uint16_t)x); }',
  // FastLED's beatsin8/16 bodies on the formula's clock `t` (the printer passes
  // it first) in place of millis(), which neither Master Speed nor a Restart
  // entry moves.
  'float _fbeatsin8(float t, float bpm, float lo = 0, float hi = 255){ uint8_t l=(uint8_t)lo, h=(uint8_t)hi; uint16_t beat=(uint16_t)(((uint32_t)(t*1000.0f)*((uint32_t)(uint8_t)bpm<<8)*280UL)>>16); uint8_t r=l+scale8(sin8((uint8_t)(beat>>8)), (uint8_t)(h-l)); return r>h?h:r; }',
  'float _fbeatsin16(float t, float bpm, float lo = 0, float hi = 65535){ uint16_t l=(uint16_t)lo, h=(uint16_t)hi, q=(uint16_t)bpm; if(q<256) q<<=8; uint16_t beat=(uint16_t)(((uint32_t)(t*1000.0f)*(uint32_t)q*280UL)>>16); uint16_t r=l+scale16((uint16_t)(sin16(beat)+32768), (uint16_t)(h-l)); return r>h?h:r; }',
  'float _fscale8(float v, float s){ return scale8((uint8_t)v, (uint8_t)s); }',
  'float _fqadd8(float a, float b){ return qadd8((uint8_t)a, (uint8_t)b); }',
  'float _fqsub8(float a, float b){ return qsub8((uint8_t)a, (uint8_t)b); }',
  'float _ftriwave8(float x){ return triwave8((uint8_t)x); }',
  'float _fquadwave8(float x){ return quadwave8((uint8_t)x); }',
  'float _fcubicwave8(float x){ return cubicwave8((uint8_t)x); }',
  'float _fease8InOutQuad(float x){ return ease8InOutQuad((uint8_t)x); }',
  'float _fease8InOutCubic(float x){ return ease8InOutCubic((uint8_t)x); }',
  'float _fblend8(float a, float b, float amt){ return blend8((uint8_t)a, (uint8_t)b, (uint8_t)amt); }',
  'float _flerp8by8(float a, float b, float frac){ return lerp8by8((uint8_t)a, (uint8_t)b, (uint8_t)frac); }',
  'float _flerp16by16(float a, float b, float frac){ return lerp16by16((uint16_t)a, (uint16_t)b, (uint16_t)frac); }',
  'float _fsqrt16(float x){ return sqrt16((uint16_t)x); }',
  'float _fnscale8(float v, float s){ return scale8((uint8_t)v, (uint8_t)s); }',
].join('\n')

/** Whether a formula references any shim — used to gate emitting the helpers. */
export function usesShims(expr: string): boolean {
  return SHIM_NAMES.some((name) => new RegExp(`\\b${name}\\s*\\(`).test(expr))
}
