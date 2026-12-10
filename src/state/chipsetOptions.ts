/*
 * Palette names and the LED chipset, colour order, correction and white point
 * lists the inspector offers and codegen sanitises against. Split from
 * nodeLibrary.ts, which still exports all of it.
 */
import { CHIPSET_OPTIONS, CLOCKED_CHIPSETS } from './output/chipsetOptions'
import { STUDIO_PALETTES } from './palettes/paletteCatalog'

/** Named palettes a `palette` property can select. */
export const PALETTES = STUDIO_PALETTES

/**
 * The chipsets the dropdown offers — every addressable part, and not HUB75.
 *
 * HUB75 is a `form`, not a wire protocol you might pick for a strip
 * (src/state/output/ledOutputForm.ts): choosing the HUB75 panel form is what makes an
 * output a scan panel, and the chipset editor is disabled there. Sanitisation
 * still runs against the full `CHIPSET_OPTIONS` because generated HUB75 paths
 * persist that implied driver value alongside the explicit form.
 */
export const ADDRESSABLE_CHIPSET_OPTIONS = CHIPSET_OPTIONS.filter((chipset) => chipset !== 'HUB75')

/** SPI (clocked) chipsets — need a `clockPin` alongside the data pin, and the
 *  FASTLED_OVERCLOCK define doesn't apply to them. */
export const SPI_CHIPSETS = CLOCKED_CHIPSETS

export const CLOCKLESS_CHIPSET_OPTIONS = ADDRESSABLE_CHIPSET_OPTIONS.filter(
  (chipset) => !SPI_CHIPSETS.has(chipset),
)

export const STEREO_VU_DATA_PIN_KEYS = ['leftDataPin', 'rightDataPin'] as const

export const STEREO_VU_CLOCK_PIN_KEYS = ['leftClockPin', 'rightClockPin'] as const

/**
 * The GPIO properties a Stereo VU Meter actually drives: both rails' data
 * pins, plus both clock pins only when the chipset is clocked. The bench, the
 * manifest and pin retargeting all read this, so a clockless fixture never
 * reserves or shows a clock line it does not wire — the way the OLED Display
 * reserves only the wires its module has.
 */
export function stereoVuPinKeys(properties: Record<string, unknown>): readonly string[] {
  return SPI_CHIPSETS.has(String(properties.chipset ?? 'WS2812B'))
    ? [...STEREO_VU_DATA_PIN_KEYS, ...STEREO_VU_CLOCK_PIN_KEYS]
    : STEREO_VU_DATA_PIN_KEYS
}

/** HUB75 scan-panel matrices (docs/design/hub75-output.md) — driven
 *  over a 13-14 signal ribbon via a DMA library, not a FastLED addLeds<>() pin
 *  pair, so they're neither a clockless nor an SPI chipset in the sense above. */
export const HUB75_CHIPSET = 'HUB75'

export const COLOR_ORDER_OPTIONS = ['GRB', 'RGB', 'BGR', 'BRG', 'GBR', 'RBG'] as const

/** FastLED.setCorrection profiles ('none' = leave colours uncorrected). */
export const CORRECTION_OPTIONS = ['none', 'TypicalLEDStrip', 'TypicalPixelString'] as const

/** FastLED.setTemperature white points ('none' = UncorrectedTemperature).
 *  Each name is a `ColorTemperature` enumerator in FastLED's color.h. */
export const WHITE_POINT_OPTIONS = [
  'none', 'Candle', 'Tungsten40W', 'Tungsten100W', 'Halogen', 'HighNoonSun',
  'OvercastSky', 'ClearBlueSky', 'WarmFluorescent', 'CoolWhiteFluorescent',
] as const
