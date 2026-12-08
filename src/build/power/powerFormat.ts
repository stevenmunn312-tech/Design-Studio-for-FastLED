/**
 * How the Build Diagram, its exports and the electrical plan print power figures.
 *
 * Every figure here is an estimate from rated values and a rule set, so it is
 * printed to the precision it has: three significant figures for a current, a
 * power or a voltage, two for a calculated drop below a volt. One unit per
 * range: a 7.5 A fuse is "7.5 A" in every list and "7.5A" on its drawn cap,
 * never "7500 mA" beside it, and no figure reads "122.88 A" or "0.157 V".
 */

/** Rounds to `figures` significant figures without exponent notation. */
function significant(value: number, figures: number): number {
  if (value === 0 || !Number.isFinite(value)) return value
  const magnitude = Math.floor(Math.log10(Math.abs(value)))
  const scale = 10 ** (figures - 1 - magnitude)
  return Math.round(value * scale) / scale
}

/** Prints a rounded number with no float noise (0.30000000000000004) and no trailing zeros. */
function plain(value: number): string {
  return String(Number(value.toPrecision(12)))
}

/**
 * A current given in milliamps: "157 mA" below one amp, "7.5 A", "15.4 A",
 * "123 A" above. `compact` drops the space for a label drawn on a part, such as
 * a fuse cap, where the figure has to fit the part ("7.5A").
 */
export function formatCurrentMa(valueMa: number, { compact = false }: { compact?: boolean } = {}): string {
  if (!Number.isFinite(valueMa)) return 'Unknown'
  const rounded = significant(valueMa, 3)
  const gap = compact ? '' : ' '
  // 999.6 mA rounds up to an amp: print it as one.
  return Math.abs(rounded) >= 1000 ? `${plain(significant(rounded / 1000, 3))}${gap}A` : `${plain(rounded)}${gap}mA`
}

/** A voltage: two significant figures below a volt ("0.16 V", a calculated drop), three above ("3.3 V", "12.6 V"). */
export function formatVolts(volts: number): string {
  if (!Number.isFinite(volts)) return 'Unknown'
  return `${plain(significant(volts, Math.abs(volts) < 1 ? 2 : 3))} V`
}

/** A power: three significant figures ("100 W", "18.4 W", "1.2 kW"). */
export function formatWatts(watts: number): string {
  if (!Number.isFinite(watts)) return 'Unknown'
  const rounded = significant(watts, 3)
  return Math.abs(rounded) >= 1000 ? `${plain(significant(rounded / 1000, 3))} kW` : `${plain(rounded)} W`
}
