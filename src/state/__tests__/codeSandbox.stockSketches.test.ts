// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { handleRunRequest, type RunRequest } from '../codeSandbox.worker'
import { transpileSections } from '../codeSandboxRuntime'
import { codeInputNames } from '../codeInputs'
import { beat88, beatsin88 } from '../../nodes/shared/fastledShims'

// FastLED's own example sketches, unedited (fixtures/fastled-examples, MIT),
// pasted whole into the Global section with `loop();` as the Loop section:
// the way someone arriving from FastLED first tries the Code node.

const W = 8, H = 8
let nextId = 1

function sketch(name: string): string {
  return readFileSync(resolve(__dirname, 'fixtures/fastled-examples', `${name}.ino`), 'utf8')
}

function run(globalCode: string, code: string, t: number) {
  const { globalBody, body } = transpileSections(globalCode, code)
  const req: RunRequest = {
    id: nextId++, cacheKey: globalCode + ' ' + code, globalBody, body, t, W, H, a: 0, b: 0,
    inputs: codeInputNames(globalCode), seed: null,
  }
  return handleRunRequest(req)
}

function litCount(pixels: Uint8ClampedArray): number {
  let lit = 0
  for (let i = 0; i < pixels.length; i += 3) if (pixels[i] || pixels[i + 1] || pixels[i + 2]) lit++
  return lit
}

/** Run a sketch for `seconds` at 50 frames a second; returns the last frame. */
function play(name: string, seconds: number, from = 0): Uint8ClampedArray {
  const globalCode = sketch(name)
  let pixels = new Uint8ClampedArray(W * H * 3)
  for (let frame = 0; frame <= seconds * 50; frame++) {
    const res = run(globalCode, 'loop();', from + frame / 50)
    expect(res.error).toBeNull()
    pixels = res.pixels
  }
  return pixels
}

describe('FastLED example sketches in the Code node preview', () => {
  it.each(['Pride2015', 'Pacifica', 'Noise', 'Blur'])('runs %s whole, without an error', (name) => {
    expect(litCount(play(name, 1))).toBeGreaterThan(0)
  })

  it('runs DemoReel100 whole, through its pattern list and every pattern', () => {
    const globalCode = sketch('DemoReel100')
    // Ten seconds a pattern, six patterns: sample each one's slot.
    for (let slot = 0; slot < 6; slot++) {
      let lit = 0
      for (let frame = 0; frame < 40; frame++) {
        const res = run(globalCode, 'loop();', slot * 10 + 1 + frame / 50)
        expect(res.error).toBeNull()
        lit = Math.max(lit, litCount(res.pixels))
      }
      expect(lit).toBeGreaterThan(0)
    }
  })

  it('shows the bpm pattern in FastLED PartyColors_p, not the Studio party palette', () => {
    const globalCode = 'uint8_t gHue = 0;'
    const code = 'leds[0] = ColorFromPalette(PartyColors_p, 0, 255); leds[1] = ColorFromPalette(PartyColors_p, 16, 255);'
    const { pixels } = run(globalCode, code, 0)
    expect([...pixels.slice(0, 6)]).toEqual([0x55, 0x00, 0xAB, 0x84, 0x00, 0x7C])
  })
})

describe('the beat generators the preview shares with FastLED', () => {
  // beat88 is `(millis * bpm88 * 280) >> 16` in 32 bits.
  it('beat88 follows the board arithmetic, wrap included', () => {
    expect(beat88(1, 256)).toBe((1000 * 256 * 280) >>> 16)
    expect(beat88(0.5, 87)).toBe((500 * 87 * 280) >>> 16)
    expect(beat88(100, 30720)).toBe(Number((BigInt(100000) * BigInt(30720) * BigInt(280) & BigInt(0xffffffff)) >> BigInt(16)) & 0xffff)
  })

  it('beatsin88 stays inside its range and reaches both ends', () => {
    let low = Infinity, high = -Infinity
    for (let ms = 0; ms < 60000; ms += 7) {
      const v = beatsin88(ms / 1000, 341, 96, 224)
      low = Math.min(low, v); high = Math.max(high, v)
    }
    expect(low).toBe(96)
    expect(high).toBeGreaterThanOrEqual(223)
    expect(high).toBeLessThanOrEqual(224)
  })
})

describe('Code node preview vocabulary added for stock sketches', () => {
  const one = (code: string, t = 0, globalCode = '') => run(globalCode, code, t)

  it('blur1d spreads a lit pixel into its neighbours as the Blur node does', () => {
    const res = one('fill_solid(leds, NUM_LEDS, CRGB::Black); leds[3] = CRGB(200, 0, 0); blur1d(leds, NUM_LEDS, 128);')
    expect(res.error).toBeNull()
    // keep = 127, seep = 64: scale8(200, 127) = 100, scale8(200, 64) = 50.
    expect([res.pixels[6], res.pixels[9], res.pixels[12]]).toEqual([50, 100, 50])
  })

  it('blur2d spreads across rows and columns', () => {
    const res = one('fill_solid(leds, NUM_LEDS, CRGB::Black); leds[XY(3, 3)] = CRGB(200, 0, 0); blur2d(leds, WIDTH, HEIGHT, 128);')
    expect(res.error).toBeNull()
    const at = (x: number, y: number) => res.pixels[(y * W + x) * 3]
    expect(at(3, 3)).toBeGreaterThan(at(2, 3))
    expect(at(2, 3)).toBeGreaterThan(0)
    expect(at(3, 2)).toBeGreaterThan(0)
    expect(at(2, 2)).toBeGreaterThan(0)
  })

  it('reads the long channel names, the fl:: prefix and a flash palette table', () => {
    const globalCode = 'const TProgmemPalette16 flag_p FL_PROGMEM = { CRGB::Red, CRGB::Gray, CRGB::Blue, CRGB::Black };'
    const res = one('fl::CRGB c = ColorFromPalette(flag_p, 0); leds[0] = c; leds[1] = fl::CRGB(c.red, c.green + 7, c.blue);', 0, globalCode)
    expect(res.error).toBeNull()
    expect([...res.pixels.slice(0, 6)]).toEqual([255, 0, 0, 255, 7, 0])
  })

  it('polls a CEveryNMillis timer object', () => {
    const globalCode = 'CEveryNMillis tick(100); uint8_t hits = 0;'
    const code = 'if (tick) { hits++; } leds[0] = CRGB(hits, 0, 0);'
    expect(one(code, 0, globalCode).pixels[0]).toBe(0)
    expect(one(code, 0.05, globalCode).pixels[0]).toBe(0)
    expect(one(code, 0.1, globalCode).pixels[0]).toBe(1)
    expect(one(code, 0.15, globalCode).pixels[0]).toBe(1)
    expect(one(code, 0.2, globalCode).pixels[0]).toBe(2)
  })

  it('has the small lib8tion helpers the examples call', () => {
    const res = one([
      'random16_add_entropy(random());',
      'leds[0] = CRGB(dim8_raw(128), addmod8(5, 4, 7), scale16(32768, 32768) >> 8);',
      'leds[1] = CRGB(cos16(0) >> 8, inoise8(1000, 2000, 3000), GET_MILLIS() == millis() ? 9 : 0);',
    ].join('\n'))
    expect(res.error).toBeNull()
    expect([...res.pixels.slice(0, 3)]).toEqual([64, 2, 64])
    expect(res.pixels[3]).toBe(127)
    expect(res.pixels[5]).toBe(9)
  })
})
