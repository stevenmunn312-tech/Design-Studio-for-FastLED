// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { handleRunRequest, type RunRequest } from '../../codeSandbox.worker'
import { transpileSections } from '../../codeSandboxRuntime'
import { codeInputNames } from '../../codeInputs'
import { useSeededRandom } from '../../../test-utils/seededRandom'
import { MAZE_GRAZER_GLOBAL, MAZE_GRAZER_LOOP } from '../mazeGrazerCode'

// Runs the pattern's own C++ through the Code node's sandbox, frame by frame,
// and reads its tallies back out of the first pixels.
function play(seconds: number, drive: number, beatEvery: number, W = 32, H = 32) {
  const tally = 'int mgTally[4] = {mgLevels, mgCaught, mgEaten, mgCount};\n'
    + 'for (int i = 0; i < 4; i++) leds[i] = CRGB(mgTally[i] % 256, (int)(mgTally[i] / 256), 0);'
  const { globalBody, body } = transpileSections(MAZE_GRAZER_GLOBAL, `${MAZE_GRAZER_LOOP}\n${tally}`)
  const inputs = codeInputNames(MAZE_GRAZER_GLOBAL)
  let pixels = new Uint8ClampedArray(0)
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30
    const phase = beatEvery > 0 ? (t % beatEvery) / beatEvery : 1
    const request: RunRequest = {
      id: i + 1, cacheKey: `maze-${drive}-${beatEvery}-${W}`, globalBody, body, t, W, H,
      a: beatEvery > 0 ? Math.max(0, 0.7 * (1 - phase * 5)) : 0, b: drive, inputs, seed: null,
    }
    const result = handleRunRequest(request)
    expect(result.error).toBeNull()
    pixels = result.pixels
  }
  const value = (k: number) => pixels[k * 3] + 256 * pixels[k * 3 + 1]
  return { levels: value(0), caught: value(1), eaten: value(2), hunters: value(3) }
}

describe('Maze Grazer', () => {
  useSeededRandom()

  it('binds both inputs: the Global section names no a or b of its own', () => {
    expect(codeInputNames(MAZE_GRAZER_GLOBAL)).toEqual(['a', 'b'])
  })

  it('clears maze after maze on a steady beat and with no beat at all', () => {
    for (const [drive, beatEvery] of [[0.5, 0.5], [0.9, 0.4], [0.2, 0]]) {
      const { levels } = play(240, drive, beatEvery)
      expect(levels, `drive ${drive}, beat ${beatEvery}`).toBeGreaterThanOrEqual(2)
    }
  }, 60_000)

  it('lets more hunters out when the music drives harder', () => {
    expect(play(2, 0.9, 0.5).hunters).toBeGreaterThan(play(2, 0.1, 0.5).hunters)
  }, 30_000)

  it('scales to a 16x16 panel and a 64x64 one', () => {
    expect(play(150, 0.6, 0.5, 16, 16).levels).toBeGreaterThanOrEqual(2)
    expect(play(150, 0.6, 0.5, 64, 64).levels).toBeGreaterThanOrEqual(1)
  }, 60_000)
})
