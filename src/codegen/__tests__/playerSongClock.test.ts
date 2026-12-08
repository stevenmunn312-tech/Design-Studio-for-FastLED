import { describe, expect, it } from 'vitest'
import { SONG_CLOCK_SLACK_MS, generatePlayerSketch } from '../playerSketchGenerator'
import type { PatternRenderers } from '../showGenerator'
import { compileCppSnippet } from '../../test-utils/cppSnippet'

/*
 * The SD player's show clock. It was ESP32-audioI2S 3.0.12's
 * getAudioCurrentTime() * 1000, and that call returns whole seconds,
 * recomputed every 500 ms (computeAudioTime in the pinned Audio.cpp), so
 * events, transitions, ramps and pattern motion moved once a second. The
 * player now keeps a millis() song clock, as the Bluetooth and radio players
 * do, and only leans on the library's position when they drift apart.
 */

const RENDERERS: PatternRenderers = {
  buffers: [], helpers: [], params: [], count: 2,
  functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
}

const musicPlayer = () => generatePlayerSketch({}, RENDERERS, { genericPlayer: true })
const showPlayer = () => generatePlayerSketch({}, RENDERERS, { preferredTrack: 'Song' })

function stepLines(sketch: string): string[] {
  const lines = sketch.split('\n')
  const first = lines.indexOf('void songClockStep() {')
  const last = lines.indexOf('}', first)
  expect(first).toBeGreaterThan(-1)
  return [
    'static uint32_t _songClockMs = 0, _songClockTickMs = 0;',
    'static bool _songClockLive = false, _songClockHeld = false;',
    ...lines.slice(first + 1, last),
  ]
}

/**
 * ESP32-audioI2S 3.0.12 as the loop sees it: playing advances the decoded
 * position, which runs about 186 ms ahead of the speaker (the I2S DMA queue),
 * and getAudioCurrentTime() is that position rounded to whole seconds, taken
 * only every 500 ms while it decodes.
 */
function decoder() {
  const lib = {
    running: true, decoding: true, bitRate: 128000, decodedMs: 0, reported: 0, sinceRefresh: 0,
    isRunning: () => lib.running,
    getBitRate: () => lib.bitRate,
    getAudioCurrentTime: () => lib.reported,
    advance(dt: number) {
      if (!lib.running || !lib.decoding) return
      lib.decodedMs += dt
      lib.sinceRefresh += dt
      if (lib.sinceRefresh > 500) {
        lib.sinceRefresh = 0
        lib.reported = Math.round((lib.decodedMs + 186) / 1000)
      }
    },
  }
  return lib
}

function run(periodMs: number, untilMs: number, script: (ms: number, lib: ReturnType<typeof decoder>) => void = () => {}) {
  const step = compileCppSnippet(stepLines(showPlayer()), ['audio', 'SONG_CLOCK_SLACK_MS'], ['_songClockMs'])
  const lib = decoder()
  const out: Array<{ ms: number; clock: number; reported: number; played: number }> = []
  for (let ms = 0; ms <= untilMs; ms += periodMs) {
    script(ms, lib)
    const clock = Number(step(ms, { audio: lib as never, SONG_CLOCK_SLACK_MS })._songClockMs)
    out.push({ ms, clock, reported: lib.reported * 1000, played: lib.decodedMs })
    lib.advance(periodMs)
  }
  return out
}

describe('the SD player song clock', () => {
  it('reads the song clock in both card players, not the whole-second library position', () => {
    for (const sketch of [musicPlayer(), showPlayer()]) {
      const loop = sketch.slice(sketch.indexOf('void loop() {'))
      expect(loop).toContain('songClockStep();')
      expect(loop).toMatch(/uint32_t posMs = (?:audioEnded \? showDurationMs : )?_songClockMs;/)
      expect(loop).not.toContain('audio.getAudioCurrentTime() * 1000')
      expect(loop.indexOf('songClockStep();')).toBeLessThan(loop.indexOf('uint32_t posMs ='))
      // Every track starts it again.
      const start = sketch.slice(sketch.indexOf('bool startPlayback() {'))
      expect(start.slice(0, start.indexOf('\n}\n'))).toContain('songClockReset();')
    }
  })

  it('leaves the Bluetooth sink on its own millis() clock', () => {
    const sketch = generatePlayerSketch({}, RENDERERS, { genericPlayer: true, bluetooth: { name: 'Lights' } })
    expect(sketch).not.toContain('songClockStep')
    expect(sketch).toContain('uint32_t posMs = audio.getAudioCurrentTime() * 1000;')
  })

  it('moves every pass, where the library position moved once a second', () => {
    const out = run(7, 12000)
    // The first pass sees the decoder live and counts from there.
    for (const { ms, clock } of out) expect(clock).toBe(ms)
    const second = out.filter(({ ms }) => ms >= 5000 && ms < 6000)
    expect(new Set(second.map(({ clock }) => clock)).size).toBe(second.length)
    expect(new Set(second.map(({ reported }) => reported)).size).toBeLessThanOrEqual(2)
  })

  it('waits for the first decoded frame, and holds through a pause without a jump after it', () => {
    const out = run(10, 8000, (ms, lib) => {
      lib.bitRate = ms < 300 ? 0 : 128000      // a big ID3 tag still being read
      lib.decoding = ms >= 300
      lib.running = !(ms >= 3000 && ms < 5000)  // paused for two seconds
    })
    expect(out.find(({ ms }) => ms === 290)!.clock).toBe(0)
    const at = (ms: number) => out.find((row) => row.ms === ms)!.clock
    expect(at(3000)).toBe(at(4990))
    expect(at(5100) - at(5000)).toBe(100)
    // Within a pass of the audio actually played, throughout.
    for (const { clock, played } of out) expect(Math.abs(clock - played)).toBeLessThanOrEqual(10)
  })

  it('waits for a decoder that stalled, never steps back, and rejoins it', () => {
    const out = run(10, 12000, (ms, lib) => { lib.decoding = !(ms >= 4000 && ms < 7000) })
    for (let i = 1; i < out.length; i++) expect(out[i].clock).toBeGreaterThanOrEqual(out[i - 1].clock)
    // The stall: the clock may run on only as far as the bound.
    const stalled = out.filter(({ ms }) => ms >= 4000 && ms < 7000)
    for (const { clock, reported } of stalled) expect(clock).toBeLessThanOrEqual(reported + SONG_CLOCK_SLACK_MS)
    expect(stalled.at(-1)!.clock).toBeLessThan(stalled.at(-1)!.ms)
    // Once the library has caught up, the clock runs from where it waited,
    // within the library's own second of the audio rather than a bound ahead.
    const end = out.at(-1)!
    expect(Math.abs(end.clock - end.played)).toBeLessThan(1000)
  })

  it('catches up with a decoder that ran ahead', () => {
    const out = run(10, 6000, (ms, lib) => { if (ms === 2000) lib.decodedMs += 5000 })
    const after = out.find(({ ms }) => ms === 3000)!
    expect(after.clock).toBeGreaterThanOrEqual(after.reported - SONG_CLOCK_SLACK_MS)
    expect(after.clock).toBeGreaterThan(6000)
  })
})
