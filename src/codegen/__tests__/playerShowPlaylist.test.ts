import { describe, expect, it } from 'vitest'
import { generatePlayerSketch, showTrackOrder } from '../playerSketchGenerator'
import type { PatternRenderers } from '../showGenerator'

/*
 * The Performance SD player used to open one song: the sketch named the
 * library's first ready song, its startPlayback() never read the track index,
 * and only the Music Player moved on at the end of a track. It now plays the
 * build's songs in order from the preferred one, each with its own show, and
 * Next and the end of a song move through them as the Music Player does.
 */

const RENDERERS: PatternRenderers = {
  buffers: [], helpers: [], params: [], count: 2,
  functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
}

const performance = (opts: Parameters<typeof generatePlayerSketch>[2] = {}) =>
  generatePlayerSketch({}, RENDERERS, opts)

const startPlayback = (sketch: string) => {
  const from = sketch.indexOf('bool startPlayback() {')
  return sketch.slice(from, sketch.indexOf('\n}\n', from))
}
const loopOf = (sketch: string) => sketch.slice(sketch.indexOf('void loop() {'))

describe('showTrackOrder', () => {
  it('starts at the preferred song and keeps the library order from there', () => {
    expect(showTrackOrder('B', ['A', 'B', 'C'])).toEqual(['B', 'C', 'A'])
    expect(showTrackOrder('X', ['A', 'B'])).toEqual(['X', 'A', 'B'])
    expect(showTrackOrder('', ['A', 'A', 'B'])).toEqual(['A', 'B'])
    expect(showTrackOrder('A', [])).toEqual(['A'])
  })
})

describe('the Performance SD player playlist', () => {
  it('compiles the build\'s songs, preferred first', () => {
    const sketch = performance({ preferredTrack: 'B', tracks: ['A', 'B', 'C'] })
    expect(sketch).toContain('static const char* const SHOW_TRACKS[] = { "B", "C", "A" };')
    expect(sketch).toContain('#define SHOW_TRACK_COUNT 3')
  })

  it('opens the song the track index names, with its own show, and remembers it', () => {
    const start = startPlayback(performance({ preferredTrack: 'B', tracks: ['A', 'B'] }))
    expect(start).toContain('uint16_t index = (uint16_t)((genericTrackIndex + tries) % SHOW_TRACK_COUNT);')
    expect(start).toContain('String show = String("/shows/") + SHOW_TRACKS[index] + ".show";')
    expect(start).toContain('loadShowFile(show.c_str());')
    expect(start).toContain('genericTrackIndex = index;')
  })

  it('moves to the next song after drawing the last show frame', () => {
    const loop = loopOf(performance({ preferredTrack: 'B', tracks: ['A', 'B'] }))
    const advance = loop.indexOf('if (audioEnded && showTailDrawn) {')
    expect(advance).toBeGreaterThan(-1)
    expect(loop.slice(advance)).toMatch(/^if \(audioEnded && showTailDrawn\) \{\n {4}showTailDrawn = false;\n {4}genericTrackIndex\+\+;\n {4}playbackReady = startPlayback\(\);/)
    // The tail frame still dispatches up to the show's own duration.
    expect(loop).toContain('uint32_t posMs = audioEnded ? showDurationMs : _songClockMs;')
    // And a track the library gave up on is skipped, as the Music Player does.
    expect(loop).toContain('track stopped before it played, skipping it')
  })

  it('steps Next and Previous through the build\'s songs, not every MP3 on the card', () => {
    const sketch = performance({
      preferredTrack: 'B', tracks: ['A', 'B'],
      controls: {
        bindings: { next: { kind: 'button', pin: 2, pullup: true } },
        debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05, repeatDelayMs: 400, repeatIntervalMs: 120,
      },
    })
    const change = sketch.slice(sketch.indexOf('void changePlayerTrack(int8_t direction) {'))
    expect(change.slice(0, change.indexOf('\n}\n'))).toContain('uint16_t count = SHOW_TRACK_COUNT;')
  })

  it('starts each song\'s show clean of the last song\'s timers', () => {
    const start = startPlayback(performance({ preferredTrack: 'B', ramps: true }))
    expect(start).toContain('transDurMs = 0.0f;')
    expect(start).toContain('burstIntensity = 0.0f;')
    expect(start).toContain('rampBrightness.from = rampBrightness.to; rampBrightness.t = 0; rampBrightness.rampMs = 0;')
  })

  it('walks the card from the track index when it names no song', () => {
    const start = startPlayback(performance())
    expect(start).not.toContain('SHOW_TRACKS')
    expect(start).toContain('uint16_t index = (uint16_t)((genericTrackIndex + i) % total);')
  })

  it('compiles none of it for the Music Player', () => {
    const sketch = generatePlayerSketch({}, RENDERERS, { genericPlayer: true, preferredTrack: 'B', tracks: ['A'] })
    expect(sketch).not.toContain('SHOW_TRACKS')
    expect(sketch).not.toContain('showTailDrawn')
    expect(startPlayback(sketch)).not.toContain('transDurMs = 0.0f;')
  })
})
