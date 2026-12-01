import { partById, type PartPotentiometerSpec } from '../../build/parts/partCatalogue'

/**
 * Which potentiometer a Potentiometer node is.
 *
 * The node's value is the position of the knob or slider, 0 to 1. A linear
 * track's wiper voltage is that position. An audio (log) track is not: its
 * wiper is at about 10% of the supply at half travel, so read raw, the first
 * half of the turn would do almost nothing. The part's `potentiometer` block
 * names the taper, and the firmware turns the wiper level back into position.
 * The preview's slider is already the position, so the two agree.
 */

/** The catalogued contract, or null for the uncatalogued (linear) module. */
export function potentiometerSpec(props: Record<string, unknown>): PartPotentiometerSpec | null {
  return partById(String(props.partId ?? ''))?.potentiometer ?? null
}

/**
 * The curve base of a standard audio taper: the wiper is at 10% of the track
 * at half travel, which is (b^x - 1) / (b - 1) with b = 81.
 */
const LOG_TAPER_BASE = 81

/** The wiper level (0-1) a track of this taper gives at `position` (0-1). */
export function potWiperLevel(taper: PartPotentiometerSpec['taper'], position: number): number {
  const x = Math.max(0, Math.min(1, position))
  if (taper === 'log') return (LOG_TAPER_BASE ** x - 1) / (LOG_TAPER_BASE - 1)
  if (taper === 'reverse-log') return 1 - (LOG_TAPER_BASE ** (1 - x) - 1) / (LOG_TAPER_BASE - 1)
  return x
}

/** The position (0-1) a wiper level (0-1) stands for: the inverse of `potWiperLevel`. */
export function potPosition(taper: PartPotentiometerSpec['taper'], level: number): number {
  const y = Math.max(0, Math.min(1, level))
  const inverse = (value: number) => Math.log(1 + value * (LOG_TAPER_BASE - 1)) / Math.log(LOG_TAPER_BASE)
  if (taper === 'log') return inverse(y)
  if (taper === 'reverse-log') return 1 - inverse(1 - y)
  return y
}

/**
 * C++ for the node's value from `levelExpr`, the 0-1 analog level. A linear
 * or uncatalogued pot is the level itself, so nothing is added for it.
 */
export function potPositionCpp(props: Record<string, unknown>, levelExpr: string): string {
  const taper = potentiometerSpec(props)?.taper ?? 'linear'
  const scale = `${LOG_TAPER_BASE - 1}.0f`
  const lnBase = `${Math.log(LOG_TAPER_BASE).toFixed(6)}f`
  if (taper === 'log') return `(logf(1.0f + (${levelExpr}) * ${scale}) / ${lnBase})`
  if (taper === 'reverse-log') return `(1.0f - logf(1.0f + (1.0f - (${levelExpr})) * ${scale}) / ${lnBase})`
  return levelExpr
}

function formatOhms(ohms: number): string {
  return ohms >= 1000 ? `${Number((ohms / 1000).toFixed(1))} kΩ` : `${ohms} Ω`
}

/** One line for the shelf and the part menu. */
export function potentiometerSummary(spec: PartPotentiometerSpec): string {
  const taper = spec.taper === 'linear' ? 'linear' : spec.taper === 'log' ? 'audio (log) taper' : 'reverse-log taper'
  return `${formatOhms(spec.resistanceOhms)} ${taper} ${spec.travel === 'slide' ? 'slider' : 'knob'}`
}
