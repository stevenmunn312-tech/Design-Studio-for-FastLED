import { APA102_FAMILY } from '../../state/output/chipsetOptions'

/**
 * What an LED output's rail voltage changes in the build, beyond the current
 * it draws (`ledFullWhiteDraw`): which chipsets the Build Diagram
 * plans, the extra wire a WS2815 needs, and the capacitor rated for the rail.
 *
 * Import-free apart from the chipset voltage rule, so the manifest, the
 * electrical plan, the exports and the sheet all read one answer.
 */

/**
 * One-wire chipsets the Build Diagram plans, by the rail they run from. A
 * 12 V or 24 V strip runs from its own LED rail, while its data line stays a 5 V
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
  'WS2813',
  'WS2814',
  'WS2818',
  'UCS1903B',
  'UCS2903',
  'SK6822',
  'APA106',
])

/**
 * Whether the Build Diagram plans an LED output of this chipset: the one-wire
 * ones above, and the 5 V APA102 family, whose clock line is wired as its data
 * line is (`ledLines`). WS2801 and HD108 wiring is not reviewed.
 */
export function ledChipsetPlanned(chipset: string): boolean {
  return PLANNED_ONE_WIRE_CHIPSETS.has(chipset) || APA102_FAMILY.has(chipset)
}

/**
 * The rails a chipset's strips are sold for, the usual one first. A WS2811 IC
 * drives one LED at 5 V, three in series at 12 V and six at 24 V, so its rail
 * is a fact about the strip in hand, which a Custom output states. Every other
 * chipset has one rail. A named product carries its own voltage instead.
 */
const CHIPSET_RAIL_VOLTS: Readonly<Record<string, readonly number[]>> = {
  WS2811: [12, 5, 24],
  WS2815: [12],
  // WS2814 is the 24 V RGBW strip IC, also sold at 12 V. WS2818 is the WS2811
  // with a backup data line, and the UCS parts drive pixel modules and tubes.
  WS2814: [24, 12],
  WS2818: [12, 24],
  UCS1903B: [12, 5, 24],
  UCS2903: [12, 24],
}
const FIVE_VOLT_ONLY: readonly number[] = [5]

/** The supply voltages a Custom output of this chipset may choose, the usual one first. */
export function ledRailOptionsVolts(chipset: unknown): readonly number[] {
  return CHIPSET_RAIL_VOLTS[String(chipset)] ?? FIVE_VOLT_ONLY
}

/**
 * The rail a Custom output runs from: its `supplyVolts` when the chipset is
 * sold at that voltage, else the chipset's usual rail. So 0, a missing value
 * and a voltage left behind by another chipset all mean the usual one.
 */
export function customLedRailVolts(chipset: unknown, supplyVolts?: unknown): number {
  const options = ledRailOptionsVolts(chipset)
  const chosen = Number(supplyVolts)
  return options.includes(chosen) ? chosen : options[0]
}

/**
 * How far a supply may sit from the LEDs' nominal rail and still be that rail.
 * The WS2812B datasheet cited by the bundled matrix and ring parts gives an
 * operating VDD of 4.5 to 5.5 V, ten percent either side of 5 V, and 5 V
 * supplies are often labelled or trimmed to 5.1 to 5.25 V. The same share is
 * taken of the 12 V and 24 V rails, which keeps 5, 12 and 24 V far apart.
 */
export const LED_RAIL_TOLERANCE = 0.1

/** Whether a supply of `supplyVolts` is the rail LEDs rated `railVolts` run from. */
export function supplyFeedsRail(supplyVolts: number, railVolts: number): boolean {
  // The small slack keeps 5.5 V on the 5 V side of its own limit.
  return Math.abs(supplyVolts - railVolts) <= railVolts * LED_RAIL_TOLERANCE + 1e-9
}

/**
 * A WS2815, WS2813 or WS2818 pixel has a backup data input (BI) beside DI, so one dead pixel
 * does not darken the rest of the run. At the strip's first pixel there is no
 * earlier pixel to feed BI, and the maker ties it to ground there.
 */
const BACKUP_DATA_CHIPSETS: ReadonlySet<string> = new Set(['WS2815', 'WS2813', 'WS2818'])

/** The backup data pad to tie to ground at the strip's input, or undefined. */
export function backupDataInput(chipset: unknown): string | undefined {
  return BACKUP_DATA_CHIPSETS.has(String(chipset)) ? 'BI' : undefined
}

/** The net a rail is drawn and named as: `+5V`, `+12V`, `+24V`. */
export function railNetLabel(volts: number): string {
  return `+${Number(volts.toFixed(1))}V`
}

/**
 * The name of the LED rail when every output runs above 5 V, so no LED zone
 * makes the 5 V the level shifter needs; undefined when any output is 5 V or
 * there is none. Two high rails are named together: `+12V / +24V`.
 */
export function ledHighRailLabel(outputVolts: readonly number[]): string | undefined {
  if (outputVolts.length === 0 || outputVolts.some((volts) => volts <= 5.5)) return undefined
  return [...new Set(outputVolts)].sort((a, b) => a - b).map(railNetLabel).join(' / ')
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
 * anything up to 12 V and 50 V up to 24 V (the common two-times margin). Above
 * 24 V there is no reviewed part, and the plan says so rather than naming one.
 */
export function injectionCapacitorFor(railVolts: number): InjectionCapacitor | undefined {
  if (railVolts <= 5.5) return { partNumber: 'Panasonic EEU-FR0J102B', ratedVolts: 6.3, rating: '1000 µF, 6.3 V' }
  if (railVolts <= 12.5) return { partNumber: 'Panasonic EEU-FR1E102', ratedVolts: 25, rating: '1000 µF, 25 V' }
  if (railVolts <= 25) return { partNumber: 'Panasonic EEU-FR1H102', ratedVolts: 50, rating: '1000 µF, 50 V' }
  return undefined
}
