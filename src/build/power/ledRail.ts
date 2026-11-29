/**
 * What an LED output's rail voltage changes in the build, beyond the current
 * it draws (`ledFullWhiteDraw`): which one-wire chipsets the Build Diagram
 * plans, the extra wire a WS2815 needs, and the capacitor rated for the rail.
 *
 * Import-free apart from the chipset voltage rule, so the manifest, the
 * electrical plan, the exports and the sheet all read one answer.
 */

/**
 * One-wire chipsets the Build Diagram plans, by the rail they run from. The
 * 12 V pair runs from a 12 V LED rail, while their data line stays a 5 V
 * logic signal: the IC regulates its own logic supply down, so the same
 * 5 V-powered level shifter conditions the data either way.
 */
export const PLANNED_ONE_WIRE_CHIPSETS: ReadonlySet<string> = new Set([
  'WS2812B',
  'SK6812',
  'SK6812-RGBW',
  'NEOPIXEL',
  'WS2811',
  'WS2815',
])

/**
 * A WS2815 pixel has a backup data input (BI) beside DI, so one dead pixel
 * does not darken the rest of the run. At the strip's first pixel there is no
 * earlier pixel to feed BI, and the maker ties it to ground there.
 */
const BACKUP_DATA_CHIPSETS: ReadonlySet<string> = new Set(['WS2815'])

/** The backup data pad to tie to ground at the strip's input, or undefined. */
export function backupDataInput(chipset: unknown): string | undefined {
  return BACKUP_DATA_CHIPSETS.has(String(chipset)) ? 'BI' : undefined
}

/** The net a rail is drawn and named as: `+5V`, `+12V`. */
export function railNetLabel(volts: number): string {
  return `+${Number(volts.toFixed(1))}V`
}

export interface InjectionCapacitor {
  /** The manufacturer part number. */
  partNumber: string
  /** Rated voltage; at least twice the rail it sits across. */
  ratedVolts: number
  /** "1000 µF, 25 V" */
  rating: string
}

/**
 * The bulk capacitor fitted after each branch fuse. A 6.3 V part across a
 * 12 V rail fails short, so the rating follows the rail: 6.3 V on 5 V, 25 V on
 * anything up to 12 V (the common two-times margin). Above 12 V there is no
 * reviewed part, and the plan says so rather than naming one.
 */
export function injectionCapacitorFor(railVolts: number): InjectionCapacitor | undefined {
  if (railVolts <= 5.5) return { partNumber: 'Panasonic EEU-FR0J102B', ratedVolts: 6.3, rating: '1000 µF, 6.3 V' }
  if (railVolts <= 12.5) return { partNumber: 'Panasonic EEU-FR1E102', ratedVolts: 25, rating: '1000 µF, 25 V' }
  return undefined
}
