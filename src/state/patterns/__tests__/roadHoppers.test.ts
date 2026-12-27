// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { handleRunRequest, type RunRequest } from '../../codeSandbox.worker'
import { transpileSections } from '../../codeSandboxRuntime'
import { codeInputNames } from '../../codeInputs'
import { useSeededRandom } from '../../../test-utils/seededRandom'
import { ROAD_HOPPERS_GLOBAL, ROAD_HOPPERS_LOOP } from '../roadHoppersCode'

// Runs the pattern's own C++ through the Code node's sandbox, frame by frame,
// and reads its crossing tally back out of the first pixel.
function play(seconds: number, drive: number, beatEvery: number, W = 32, H = 32) {
  const loop = `${ROAD_HOPPERS_LOOP}\nleds[0] = CRGB(rhCrossed % 256, rhRunOver % 256, 0);`
  const { globalBody, body } = transpileSections(ROAD_HOPPERS_GLOBAL, loop)
  const inputs = codeInputNames(ROAD_HOPPERS_GLOBAL)
  let pixels = new Uint8ClampedArray(0)
  let frogPixels = 0
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30
    const phase = beatEvery > 0 ? (t % beatEvery) / beatEvery : 1
    const request: RunRequest = {
      id: i + 1, cacheKey: `road-${drive}-${beatEvery}-${W}`, globalBody, body, t, W, H,
      a: Math.max(0, 0.7 * (1 - phase * 5)), b: drive, inputs, seed: null,
    }
    const result = handleRunRequest(request)
    expect(result.error).toBeNull()
    pixels = result.pixels
    for (let p = 3; p < pixels.length; p += 3) if (pixels[p + 1] > 150 && pixels[p] < 120 && pixels[p + 2] < 100) frogPixels++
  }
  return { crossed: pixels[0], runOver: pixels[1], frogPixels }
}

describe('Road Hoppers', () => {
  useSeededRandom()

  it('binds both inputs: the Global section names no a or b of its own', () => {
    expect(codeInputNames(ROAD_HOPPERS_GLOBAL)).toEqual(['a', 'b'])
  })

  it('gets more than half of its frogs across, on a steady beat and with no beat at all', () => {
    for (const [drive, beatEvery] of [[0.5, 0.5], [0.9, 0.4], [0.3, 0]]) {
      const { crossed, runOver } = play(150, drive, beatEvery)
      expect(crossed, `drive ${drive}, beat ${beatEvery}`).toBeGreaterThan(5)
      expect(crossed / (crossed + runOver), `drive ${drive}, beat ${beatEvery}`).toBeGreaterThan(0.55)
    }
  }, 30_000)

  it('sends more frogs out when the music drives harder', () => {
    const calm = play(40, 0.1, 0.6)
    const driving = play(40, 0.9, 0.6)
    expect(driving.frogPixels).toBeGreaterThan(calm.frogPixels * 1.5)
  }, 30_000)

  it('scales its cells to a 16x16 panel', () => {
    const { crossed, runOver } = play(90, 0.6, 0.5, 16, 16)
    expect(crossed).toBeGreaterThan(3)
    expect(crossed / Math.max(1, crossed + runOver)).toBeGreaterThan(0.55)
  }, 30_000)
})
