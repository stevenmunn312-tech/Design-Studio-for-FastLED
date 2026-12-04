// The LED chipsets this app can drive. Chipset strings are interpolated into
// C++ template arguments, so every generator sanitises against this closed
// list, and a part's `ledOutput.chipset` is checked against it too
// (build/parts/partTypes.ts). Kept in its own module so the part registry can
// read it without importing the whole node library.
//
// 'SK6812-RGBW' is the one non-literal entry: codegen maps it to `SK6812` +
// `.setRgbw(...)` in the output's RGBW mode. HUB75 is a form's implied driver,
// not a wire protocol to pick for a strip (see nodeLibrary's
// ADDRESSABLE_CHIPSET_OPTIONS).
export const CHIPSET_OPTIONS = [
  'WS2812B', 'WS2811', 'WS2815', 'SK6812', 'SK6812-RGBW', 'WS2816', 'SM16824E',
  // FastLED's own controllers, each a literal template name. WS2814 is RGBW: its
  // controller sends four channels itself, with no `.setRgbw()` to add.
  'WS2813', 'WS2814', 'WS2818', 'UCS1903B', 'UCS2903',
  'NEOPIXEL', 'APA102', 'APA102HD', 'WS2801', 'HD108', 'HUB75',
] as const

/** The chipset whose white diode follows the output's `rgbwMode`. */
export const RGBW_CHIPSET = 'SK6812-RGBW'

/**
 * How an SK6812-RGBW output fills its white diode from each RGB pixel: one of
 * FastLED's RGBW modes (`fl/gfx/rgbw.h`). The graph works in RGB throughout;
 * the strip's controller converts each pixel as it sends it.
 * - exact: W takes the grey part, min(R, G, B), and leaves the colour.
 * - boosted: W runs at three times the grey part, for brighter whites and pastels.
 * - max: RGB stays whole and W adds the grey part on top: brightest, paler.
 * - off: W stays dark, so the strip lights like an RGB one.
 */
export const RGBW_MODE_OPTIONS = ['exact', 'boosted', 'max', 'off'] as const
export type RgbwMode = typeof RGBW_MODE_OPTIONS[number]
export const DEFAULT_RGBW_MODE: RgbwMode = 'exact'
export const RGBW_MODE_LABELS: Readonly<Record<RgbwMode, string>> = {
  exact: 'Exact colours',
  boosted: 'Boosted white',
  max: 'Brightest',
  off: 'RGB only',
}
