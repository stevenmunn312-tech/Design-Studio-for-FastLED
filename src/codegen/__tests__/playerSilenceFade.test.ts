import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../playerSketchGenerator'
import { silenceFadeStep, silenceFadeTarget } from '../../state/player/playerDynamics'
import { compileCppSnippet } from '../../test-utils/cppSnippet'

/*
 * The Music Player's silence fade once moved a fixed share of the way each
 * pass: on a board looping at 200 Hz it faded three times as fast as the
 * preview at 60. Both now step by the 60 Hz frames the track moved.
 */

function fadeLines(): string[] {
  const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [], audioReactive: [true] }
  const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true, decoderTap: true }).split('\n')
  const first = sketch.findIndex((line) => line.includes('float audioEnergy = constrain('))
  const last = sketch.findIndex((line, i) => i > first && line.includes('audioFade += '))
  expect(first).toBeGreaterThan(-1)
  expect(last).toBeGreaterThan(first)
  return sketch.slice(first, last + 1)
}

describe('Music Player silence fade', () => {
  it('moves as far at any loop rate, and as far as the preview', () => {
    const lines = fadeLines()
    // The sketch's band levels, all equal, so the mean is the level itself.
    const run = (periodMs: number) => {
      const step = compileCppSnippet(lines, ['_audioBass', '_audioMids', '_audioTreble', 'posMs'], ['audioFade'])
      let preview = 0, fade = 0, lastMs = 0
      for (let posMs = 0; posMs <= 1500; posMs += periodMs) {
        const level = posMs < 1000 ? 0.6 : 0.0
        fade = Number(step(posMs, { _audioBass: level, _audioMids: level, _audioTreble: level, posMs }).audioFade)
        preview = silenceFadeStep(preview, silenceFadeTarget(level), (posMs - lastMs) * 0.06)
        lastMs = posMs
        expect(fade).toBeCloseTo(preview, 4)
      }
      return fade
    }
    // Both periods land on the change at 1 s and the end at 1.5 s.
    const at50 = run(20), at200 = run(5)
    // Within one 20 ms step of each other; a per-pass step left 0.01 at 200 Hz.
    expect(Math.abs(at200 - at50)).toBeLessThan(0.02)
    expect(at200).toBeGreaterThan(0.2)
  })
})
