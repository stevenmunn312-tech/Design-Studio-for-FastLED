// The lamp in an illuminated push button, and how the build feeds it.
//
// A lamp is always on in this version: the Build Diagram wires its terminals
// to a supply rail and ground, and no pin drives it. The rules here are pure,
// so the manifest validator refuses a lamp the readers could not feed, and the
// Build Diagram, the connection list, the BOM and the electrical plan all feed
// it the same way (`lampFeed`).

/** The supply rails a lamp can take, lowest first, with their volts. */
const LAMP_RAILS = [
  { rail: 'v3v3', volts: 3.3 },
  { rail: 'v5', volts: 5 },
  { rail: 'v12', volts: 12 },
  { rail: 'v24', volts: 24 },
] as const

export type LampRail = (typeof LAMP_RAILS)[number]['rail']

/**
 * The series resistors the Build Diagram has a picture of, smallest first.
 * A bare LED takes the smallest that holds it at or under its rated current,
 * so the drawn colour bands are the value to fit.
 */
export const LAMP_SERIES_OHMS = [330, 1000, 2000, 4700] as const

/** A series resistor's value as the Build Diagram prints it: 330 Ω, 1 kΩ, 4.7 kΩ. */
export function ohmsLabel(ohms: number): string {
  return ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`
}

/** The rail a bare LED is fed from through its series resistor. */
const BARE_LED_RAIL = LAMP_RAILS[1]

/** The highest forward voltage a bare LED may have and still leave the resistor a volt. */
export const BARE_LED_MAX_FORWARD_VOLTS = 4

/** The block as a manifest carries it (`PartLampSpec`). */
export interface LampBlock {
  kind: 'rated' | 'bare-led'
  volts: number
  currentMa: number
  positivePad: string
  negativePad: string
}

/** How one lamp is fed on this build. */
export interface LampFeed {
  rail: LampRail
  railVolts: number
  /** The series resistor the build adds, or null when the lamp runs straight off its rail. */
  seriesOhms: (typeof LAMP_SERIES_OHMS)[number] | null
  /** What one lamp draws as fed, in mA: never more than its rating. */
  currentMa: number
  positivePad: string
  negativePad: string
}

/**
 * How a lamp is fed, or null when it cannot be.
 *
 * A rated lamp (an LED with its own resistor, or a bulb) takes the highest
 * rail that does not exceed its rating: a 6 V lamp runs a little dim on 5 V,
 * where 12 V would burn it out. Its draw is taken at its rating. A bare LED
 * runs from 5 V through the smallest pictured resistor that keeps it at or
 * under its rated current, and draws what that resistor lets through.
 */
export function lampFeed(lamp: LampBlock): LampFeed | null {
  const pads = { positivePad: lamp.positivePad, negativePad: lamp.negativePad }
  if (lamp.kind === 'rated') {
    const fit = [...LAMP_RAILS].reverse().find((entry) => entry.volts <= lamp.volts)
    return fit ? { rail: fit.rail, railVolts: fit.volts, seriesOhms: null, currentMa: lamp.currentMa, ...pads } : null
  }
  if (lamp.volts > BARE_LED_MAX_FORWARD_VOLTS) return null
  const headroom = BARE_LED_RAIL.volts - lamp.volts
  const minimumOhms = (headroom * 1000) / lamp.currentMa
  const seriesOhms = LAMP_SERIES_OHMS.find((ohms) => ohms >= minimumOhms)
  if (seriesOhms === undefined) return null
  const currentMa = Math.round(((headroom * 1000) / seriesOhms) * 10) / 10
  return { rail: BARE_LED_RAIL.rail, railVolts: BARE_LED_RAIL.volts, seriesOhms, currentMa, ...pads }
}

/**
 * Why a part's lamp cannot be used, or null when it can. The lamp sits beside
 * a bare contact: a module that drives its own output also takes a supply of
 * its own, and this version draws one supply wire per part.
 */
export function lampBlockIssue(lamp: LampBlock, part: { button?: unknown; supplyRail?: unknown; pinLabelsLeftToRight?: unknown }): string | null {
  const button = part.button as { output?: unknown } | undefined
  if (button?.output !== 'contact') return 'only a bare-contact button (button.output "contact") carries a lamp in this version'
  if (part.supplyRail !== 'none') return 'a lit button takes its lamp supply from the lamp block, so its supplyRail is "none"'
  const pads = Array.isArray(part.pinLabelsLeftToRight) ? part.pinLabelsLeftToRight : []
  if (lamp.positivePad === lamp.negativePad) return 'positivePad and negativePad are the same pad'
  for (const pad of [lamp.positivePad, lamp.negativePad]) {
    if (!pads.includes(pad)) return `pad "${pad}" is not in pinLabelsLeftToRight`
  }
  if (lampFeed(lamp)) return null
  return lamp.kind === 'rated'
    ? `a rated lamp below ${LAMP_RAILS[0].volts} V has no rail to run from; describe a bare LED as kind "bare-led"`
    : lamp.volts > BARE_LED_MAX_FORWARD_VOLTS
      ? `a bare LED's forward voltage is at most ${BARE_LED_MAX_FORWARD_VOLTS} V on the 5 V rail`
      : `no pictured resistor (${LAMP_SERIES_OHMS.join(', ')} ohm) holds it under ${lamp.currentMa} mA`
}
