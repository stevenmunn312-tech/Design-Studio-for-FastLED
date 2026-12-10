import { describe, expect, it } from 'vitest'
import { sketches as COMPILE_FIXTURES } from '../../test-utils/displayCompileSketches'

/**
 * A slider's or bar's fill must be rounded at least as much as its track.
 *
 * With a squarer fill, LVGL 9 clips the fill to the track's rounded corners
 * by drawing it into an ARGB8888 layer the size of the whole fill, not just
 * the rows being redrawn. A 288 x 32 slider takes a 37 KB block from the
 * 64 KB LVGL pool, and when fast redraws left no free block that big the
 * draw loop retried for ever: the board froze silently (bench, 2026-12-08,
 * landscape CYD). Asserted over every display compile fixture that makes a
 * bar, so a new bar-shaped widget path is held to it too.
 */

const FIXTURES = Object.keys(COMPILE_FIXTURES)
  .filter((name) => /lv_(slider|bar)_create\(/.test(COMPILE_FIXTURES[name]))
  .sort()

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('LVGL bar fills', () => {
  it('has fixtures that make sliders or bars', () => {
    expect(FIXTURES.length).toBeGreaterThan(0)
  })

  it.each(FIXTURES)('rounds every fill like its track in %s', (name) => {
    const sketch = COMPILE_FIXTURES[name]
    const frame = /lv_style_set_radius\(&(\w+_frame), (\d+)\);/.exec(sketch)
    expect(frame, 'frame style radius').not.toBeNull()
    const trackRadius = Number(frame![2])
    const bars = [...sketch.matchAll(/^\s*(\S+) = lv_(?:slider|bar)_create\(/gm)].map((match) => match[1])
    expect(bars.length).toBeGreaterThan(0)
    for (const bar of bars) {
      const fill = new RegExp(`lv_obj_set_style_radius\\(${escape(bar)}, (\\d+), LV_PART_INDICATOR\\);`).exec(sketch)
      expect(fill, `${bar} fill radius`).not.toBeNull()
      expect(Number(fill![1])).toBeGreaterThanOrEqual(trackRadius)
    }
  })
})
