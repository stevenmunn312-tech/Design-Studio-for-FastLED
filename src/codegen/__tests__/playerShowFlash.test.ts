import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../playerSketchGenerator'
import { beatFlashAt } from '../../state/player/showPreview'
import type { ShowFile } from '../../types/showFile'
import { compileCppSnippet } from '../../test-utils/cppSnippet'

/*
 * The show-file player's beat flash. It used to set a level on BEAT_FLASH and
 * multiply it by exp(-16 / decayMs) every loop pass, so it decayed with the
 * frame rate (three times as fast at 180 Hz as at 60) where the preview decays
 * it on the song clock. Both now read it from the events at a song position.
 */

const CMD_BEAT_FLASH = 4

function flashLines(): string[] {
  const lines = generatePlayerSketch().split('\n')
  const first = lines.indexOf('float showFlashAt(uint32_t ms) {')
  const last = lines.findIndex((line, i) => i > first && line.startsWith('  return flash'))
  expect(first).toBeGreaterThan(-1)
  expect(last).toBeGreaterThan(first)
  return lines.slice(first + 1, last)
}

const show = {
  version: 1, songTitle: 'Song', durationMs: 4000, bpm: 120,
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
    { t: 500, cmd: 'BEAT_FLASH', params: { intensity: 200, decay: 255 } },
    { t: 600, cmd: 'BEAT_FLASH', params: { intensity: 90, decay: 0 } },
    { t: 600, cmd: 'SET_SPEED', params: { value: 1.2 } },
    { t: 1000, cmd: 'BEAT_FLASH', params: { intensity: 255, decay: 128 } },
    { t: 3200, cmd: 'SET_PATTERN', params: { name: 'Fire' } },
  ],
} as unknown as ShowFile

// The device's event table: BEAT_FLASH carries intensity then decay.
const deviceEvents = show.events.map((event) => ({
  t: event.t,
  cmd: event.cmd === 'BEAT_FLASH' ? CMD_BEAT_FLASH : 0,
  params: event.cmd === 'BEAT_FLASH' ? [Number(event.params.intensity), Number(event.params.decay)] : [0],
}))

describe('the show-file beat flash', () => {
  it('reads the flash at the song position, as the preview does', () => {
    const flashAt = compileCppSnippet(flashLines(), ['ms', 'eventIdx', 'showEvents', 'CMD_BEAT_FLASH'], ['flash'])
    for (let ms = 0; ms <= 4000; ms += 13) {
      const eventIdx = deviceEvents.filter((event) => event.t <= ms).length
      const device = Math.min(1, Number(flashAt(ms, { ms, eventIdx, showEvents: deviceEvents as never, CMD_BEAT_FLASH }).flash))
      expect(device).toBeCloseTo(beatFlashAt(show, ms), 6)
    }
  })

  it('keeps no level that a loop pass decays', () => {
    const sketch = generatePlayerSketch()
    expect(sketch).not.toMatch(/flashLevel \*=|flashDecay/)
    expect(sketch).toContain('float flashLevel = showFlashAt(posMs);')
    // The horizon and decay range are the preview's.
    expect(sketch).toContain('if (age > 2000) break;')
  })

  it('compiles no flash for a Music Player, which has no show', () => {
    expect(generatePlayerSketch({}, undefined, { genericPlayer: true })).not.toContain('showFlashAt')
  })
})
