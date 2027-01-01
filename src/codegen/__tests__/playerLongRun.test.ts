import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../playerSketchGenerator'
import type { PatternRenderers } from '../showGenerator'

/*
 * A player left running for weeks: millis() passes 2^31 (24.8 days) and wraps
 * at 2^32, and millisecond counts outgrow a float. The emitted arithmetic is
 * transcribed with the widths C++ gives it.
 */

const RENDERERS: PatternRenderers = {
  buffers: [], helpers: [], params: [], count: 2,
  functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
}

const network = { include: '#include <WiFi.h>\n#define FLS_NET_SUPPORTED 1', bootstrap: 'void _netEnsureConnected() {}\nbool _netConnected() { return true; }', setup: [] }
const page = { port: 80, mdnsName: null, hostName: 'fastled-radio', wired: false, accessCode: 'secret-123' }

describe('radio station page access code over a long run', () => {
  const sketch = generatePlayerSketch({}, RENDERERS, {
    genericPlayer: true, decoderTap: true,
    radio: { stations: [{ name: 'Jazz', url: 'http://jazz.example.com/live' }], card: false, page, network },
  })
  const guard = sketch.match(/static bool _radioCodeOk\(\) \{[\s\S]*?\n {2}if \((.*)\) return false;\n/)![1]
  const refused = new Function('millis', '_radioCodeLockMs', '_radioCodeLocked', `return ${guard
    .replace(/\(int32_t\)\(millis\(\) - _radioCodeLockMs\)/g, '((millis - _radioCodeLockMs) | 0)')
    .replace(/millis\(\) - _radioCodeLockMs/g, '((millis - _radioCodeLockMs) >>> 0)')}`) as
    (millis: number, lockMs: number, locked: boolean) => boolean

  it('takes a code when none was ever wrong, however long the board has run', () => {
    for (const millis of [5000, 2 ** 31 + 5000, 2 ** 32 - 1]) expect(refused(millis, 0, false)).toBe(false)
  })

  it('locks out for two seconds after a wrong code, across the millis() wrap', () => {
    const at = 2 ** 32 - 500
    expect(refused(at + 100, at, true)).toBe(true)
    expect(refused((at + 1999) % 2 ** 32, at, true)).toBe(true)
    expect(refused((at + 2000) % 2 ** 32, at, true)).toBe(false)
    expect(refused((at + 2 ** 31 + 5000) % 2 ** 32, at, true)).toBe(false)
  })
})

describe('Bluetooth show clock on a stream days long', () => {
  it('still advances by the frame time after a week with no track change', () => {
    const sketch = generatePlayerSketch({}, RENDERERS, { genericPlayer: true, decoderTap: true, bluetooth: { name: 'Lights' } })
    const expr = sketch.match(/uint32_t posMs = (.*);/)![1]
    const posMs = (elapsed: number) => {
      if (expr === 'audio.positionMs()') {
        expect(sketch).toContain('uint32_t positionMs() { return _elapsedMs; }')
        return elapsed
      }
      expect(expr).toBe('audio.getAudioCurrentTime() * 1000')
      return Math.trunc(Math.fround(Math.fround(Math.fround(elapsed) / 1000) * 1000))
    }
    const week = 7 * 24 * 3600 * 1000
    for (let frame = 0; frame < 20; frame++) expect(posMs(week + (frame + 1) * 16) - posMs(week + frame * 16)).toBe(16)
  })
})

describe('pattern entry clock when the position goes back', () => {
  it('starts again from the new position instead of wrapping to a huge value', () => {
    const sketch = generatePlayerSketch({}, {
      ...RENDERERS, entryReset: [true, true],
      functions: ['void render_p0(uint32_t ms, bool entry) { (void)ms; }', 'void render_p1(uint32_t ms, bool entry) { (void)ms; }'],
    }, { preferredTrack: 'Song' })
    const clock = sketch.slice(sketch.indexOf('static float entryClock('), sketch.indexOf('static void commitEntrySlot'))
    const rebase = clock.includes('if ((int32_t)(now - s.epoch) < 0) s.epoch = now;')
    // uint32_t ms = now - s.epoch, on a new song's clock 16 ms in.
    const now = 16
    const epoch = rebase && ((now - 90_000) | 0) < 0 ? now : 90_000
    expect((now - epoch) >>> 0).toBe(0)
    expect(clock.indexOf("if ((int32_t)(now - s.epoch) < 0)")).toBeLessThan(clock.indexOf('uint32_t ms ='))
  })
})

describe('show titles in the player sketch', () => {
  it('writes them as C++ literals, not JSON', () => {
    const sketch = generatePlayerSketch({}, RENDERERS, { preferredTrack: 'Tab\tand\u0001 "quote"', tracks: ['Plain Song'] })
    const line = sketch.split('\n').find((text) => text.includes('SHOW_TRACKS[] ='))!
    expect(line).not.toContain('\\u')
    expect(line).toContain('\\"quote\\"')
    expect(line).toContain('"Plain Song"')
  })
})

describe('beat-counted Sequence holds in the SD player', () => {
  it('counts no beat heard during the incoming transition', () => {
    const sketch = generatePlayerSketch({}, RENDERERS, {
      genericPlayer: true, patternOrder: 'Sequence',
      patternTiming: { autoChange: true, minTime: 4, maxTime: 12, transitionSec: 1, beatTransitions: true, energyPacing: false, dwellsAndBursts: false },
      sequence: [
        { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1 },
        { index: 1, hold: 4, transition: 'wipe', transitionSec: 1 },
      ],
    })
    expect(sketch).toContain('} else if (!seqTransitioning && beatEdge) seqBeats++;')
    expect(sketch).not.toContain('} else if (beatEdge) seqBeats++;')
  })
})
