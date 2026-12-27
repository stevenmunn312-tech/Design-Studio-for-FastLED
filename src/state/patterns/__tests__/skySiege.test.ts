// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { handleRunRequest, type RunRequest } from '../../codeSandbox.worker'
import { transpileSections } from '../../codeSandboxRuntime'
import { codeInputNames } from '../../codeInputs'
import { useSeededRandom } from '../../../test-utils/seededRandom'
import { SKY_SIEGE_GLOBAL, SKY_SIEGE_LOOP } from '../skySiegeCode'

// Runs the pattern's own C++ through the Code node's sandbox, frame by frame,
// and reads its tallies back out of the first pixels.
function play(seconds: number, drive: number, beatEvery: number, W = 32, H = 32) {
  const tally = 'int ssTally[4] = {ssCleared, ssLanded, ssCannonLost, ssTotal};\n'
    + 'for (int i = 0; i < 4; i++) leds[i] = CRGB(ssTally[i] % 256, (int)(ssTally[i] / 256), 0);'
  const { globalBody, body } = transpileSections(SKY_SIEGE_GLOBAL, `${SKY_SIEGE_LOOP}\n${tally}`)
  const inputs = codeInputNames(SKY_SIEGE_GLOBAL)
  let pixels = new Uint8ClampedArray(0)
  let biggestFleet = 0
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30
    const phase = beatEvery > 0 ? (t % beatEvery) / beatEvery : 1
    const request: RunRequest = {
      id: i + 1, cacheKey: `siege-${drive}-${beatEvery}-${W}`, globalBody, body, t, W, H,
      a: beatEvery > 0 ? Math.max(0, 0.7 * (1 - phase * 5)) : 0, b: drive, inputs, seed: null,
    }
    const result = handleRunRequest(request)
    expect(result.error).toBeNull()
    pixels = result.pixels
    biggestFleet = Math.max(biggestFleet, pixels[9] + 256 * pixels[10])
  }
  const value = (k: number) => pixels[k * 3] + 256 * pixels[k * 3 + 1]
  return { cleared: value(0), landed: value(1), cannonLost: value(2), biggestFleet }
}

describe('Sky Siege', () => {
  useSeededRandom()

  it('binds both inputs: the Global section names no a or b of its own', () => {
    expect(codeInputNames(SKY_SIEGE_GLOBAL)).toEqual(['a', 'b'])
  })

  it('clears wave after wave on a steady beat and with no beat at all', () => {
    for (const [drive, beatEvery] of [[0.5, 0.5], [0.9, 0.4], [0.2, 0]]) {
      const { cleared, landed } = play(150, drive, beatEvery)
      expect(cleared, `drive ${drive}, beat ${beatEvery}`).toBeGreaterThanOrEqual(4)
      expect(landed, `drive ${drive}, beat ${beatEvery}`).toBeLessThan(cleared)
    }
  }, 30_000)

  it('sends a bigger fleet when the music drives harder', () => {
    // The first wave already follows the drive, so a few seconds settle it.
    expect(play(5, 0.9, 0.5).biggestFleet).toBeGreaterThan(play(5, 0.1, 0.5).biggestFleet)
  }, 30_000)

  it('scales to a 16x16 panel and a 64x64 one', () => {
    expect(play(90, 0.6, 0.5, 16, 16).cleared).toBeGreaterThanOrEqual(4)
    expect(play(60, 0.6, 0.5, 64, 64).cleared).toBeGreaterThanOrEqual(1)
  }, 30_000)
})
