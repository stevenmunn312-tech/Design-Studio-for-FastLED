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
  // Through-hole and 5050 one-wire LEDs; FastLED drives both with one timing.
  'SK6822', 'APA106',
  'NEOPIXEL', 'APA102', 'APA102HD', 'WS2801', 'HD108',
  // The APA102 family's other parts: SK9822 and HD107, each with an HD
  // (5-bit gamma) controller as APA102HD is to APA102.
  'SK9822', 'SK9822HD', 'HD107', 'HD107HD', 'HUB75',
] as const

/**
 * Clocked (SPI) chipsets: each needs a clock pin beside its data pin, takes a
 * data rate, and ignores FASTLED_OVERCLOCK. The one list every reader shares.
 */
export const CLOCKED_CHIPSETS: ReadonlySet<string> = new Set([
  'APA102', 'APA102HD', 'WS2801', 'HD108', 'SK9822', 'SK9822HD', 'HD107', 'HD107HD',
])

/**
 * The APA102 family: APA102 framing, a 5-bit per-pixel brightness field, and
 * a clock each LED regenerates, which is why long runs lose data at high rates.
 */
export const APA102_FAMILY: ReadonlySet<string> = new Set([
  'APA102', 'APA102HD', 'SK9822', 'SK9822HD', 'HD107', 'HD107HD',
])

/** The chipset whose white diode follows the output's `rgbwMode`. */
export const RGBW_CHIPSET = 'SK6812-RGBW'

/**
 * How an SK6812-RGBW output fills its white diode from each RGB pixel: one of
 * FastLED's RGBW modes (`fl/gfx/rgbw.h`). The graph works in RGB throughout;
 * the strip's controller converts each pixel as it sends it.
 * - exact: W takes the grey part, min(R, G, B), and leaves the colour.
 * - white: only W lights, at each pixel's brightness (RGBW_WHITE_LUMA); the
 *   frame is shown as a black-and-white picture on the white LEDs.
 * - boosted: W runs at three times the grey part, for brighter whites and pastels.
 * - max: RGB stays whole and W adds the grey part on top: brightest, paler.
 * - off: W stays dark, so the strip lights like an RGB one.
 */
export const RGBW_MODE_OPTIONS = ['exact', 'white', 'boosted', 'max', 'off'] as const
export type RgbwMode = typeof RGBW_MODE_OPTIONS[number]
export const DEFAULT_RGBW_MODE: RgbwMode = 'exact'
export const RGBW_MODE_LABELS: Readonly<Record<RgbwMode, string>> = {
  exact: 'Exact colours',
  white: 'White only',
  boosted: 'Boosted white',
  max: 'Brightest',
  off: 'RGB only',
}

/**
 * White only's brightness weights for red, green and blue, out of 256: Rec. 709
 * luma, rounded so they sum to 256 and full white stays full. The firmware's
 * conversion (rgbwSetupCpp) and the preview (whiteOnlyFrame) both read these.
 */
export const RGBW_WHITE_LUMA = { r: 54, g: 183, b: 19 } as const
