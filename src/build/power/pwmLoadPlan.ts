import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import { pwmDriverMosfetAdvice, pwmLoadSupplyIssues, pwmStripIssues, pwmStripLoad, type PwmLedLoad, type PwmLoadSupply } from '../../state/peripherals/pwmLedLoad'
import type { ElectricalPlanIssue } from './electricalPlan'
import { DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, recommendConductor, standardFuseRatingFor } from './electricalRules'
import { recommendedSupplyCurrentMa } from './powerSupplySizing'

/**
 * The electrical plan's part for a plain LED strip on a Power Switch or a PWM
 * Driver.
 *
 * The strip is not a node, so the plan works from what the manifest carries
 * for it: the part the node names and the length fitted. From those it checks
 * the strip against the board (the same findings Graph Health shows,
 * `pwmStripIssues`) and says what the strip's own supply, fuse and wire must
 * be, and on a PWM Driver the MOSFET each lead switches through. That is advice beside the LED outputs' zones, not a zone of its own: a
 * plain strip has no data line, no injection points and no firmware cap.
 *
 * A strip that names a bench supply (Powered by) is checked against it
 * (`pwmLoadSupplyIssues`), and its draw is counted on that supply: the LEDs'
 * cap leaves room for it (`supplySegments`), and the plan adds it to the
 * zone and source checks (`stripDrawsBySupply`). One that names none has its
 * own supply, off the bench.
 */
export interface PwmLoadPlan {
  blockers: ElectricalPlanIssue[]
  warnings: ElectricalPlanIssue[]
  recommendations: string[]
}

/** How far the supply is assumed to be from the strip when sizing its feed wire. */
const FEED_LENGTH_MM = 2000
const AMBIENT_C = 30

/** The bench supply a strip shares, as the strip checks read it. */
function benchSupply(manifest: HardwareManifest, itemId: unknown): PwmLoadSupply | undefined {
  const item = typeof itemId === 'string' ? manifest.primaryItems.find((candidate) => candidate.id === itemId && candidate.kind === 'power-supply') : undefined
  return item ? { name: item.title, voltage: Number(item.facts.voltage), ratedCurrentMa: Number(item.facts.ratedCurrentMa) } : undefined
}

/**
 * The plain strips on each bench supply, by supply item id: their draw with
 * every channel full, in mA, and the switches carrying them. A strip at another
 * voltage than its supply is refused, so it is left out of the supply's load.
 */
export function stripDrawsBySupply(manifest: HardwareManifest): Map<string, { drawMa: number; titles: string[] }> {
  const draws = new Map<string, { drawMa: number; titles: string[] }>()
  for (const item of manifest.items) {
    const load = pwmLoadOf(item)
    const supplyId = item.facts.stripSupplyItemId
    const supply = load ? benchSupply(manifest, supplyId) : undefined
    if (!load || !supply || supply.voltage !== load.volts) continue
    const entry = draws.get(String(supplyId)) ?? { drawMa: 0, titles: [] }
    entry.drawMa += Math.ceil(load.amps * 1000)
    entry.titles.push(item.title)
    draws.set(String(supplyId), entry)
  }
  return draws
}

/** The node type behind each manifest kind that can carry a strip. */
const STRIP_ITEM_NODE_TYPES: Readonly<Record<string, string>> = {
  'power-switch-output': 'PowerSwitchOutput',
  'pwm-driver-output': 'PwmDriverOutput',
}

/** The node properties a strip item's checks read, rebuilt from its facts. */
function stripProperties(item: HardwareManifestItem): Record<string, unknown> {
  return {
    partId: item.facts.partId, loadPartId: item.facts.loadPartId,
    loadLengthM: item.facts.loadLengthM, loadFirstChannel: item.facts.loadFirstChannel,
  }
}

/** The strip a power switch or PWM driver item carries, rebuilt from its facts; null for any other item. */
export function pwmLoadOf(item: HardwareManifestItem): PwmLedLoad | null {
  if (!STRIP_ITEM_NODE_TYPES[item.kind]) return null
  return pwmStripLoad(stripProperties(item))
}

const amps = (milliamps: number) => `${Number((milliamps / 1000).toFixed(milliamps < 10000 ? 1 : 0))} A`

/**
 * What the strip's supply, fuse and feed wire must be, in one sentence: its own
 * supply, or the bench supply it names, which `shared` is.
 */
export function pwmLoadSizing(title: string, load: PwmLedLoad, shared?: PwmLoadSupply): string {
  const drawMa = Math.ceil(load.amps * 1000)
  const supplyMa = recommendedSupplyCurrentMa(drawMa)
  const fuseMa = standardFuseRatingFor(drawMa)
  const wire = recommendConductor({
    designCurrentMa: drawMa, oneWayLengthMm: FEED_LENGTH_MM, circuitVoltage: load.volts,
    allowedVoltageDropPercent: DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, material: 'copper', ambientC: AMBIENT_C, bundledCircuits: 1,
  })
  const draw = `${title}: ${load.lengthM} m of ${load.label} draws ${amps(drawMa)} at ${load.volts} V with every channel full (${Math.round(load.watts)} W). `
  if (shared) {
    return draw
      + `Take it from ${shared.name} at the supply terminal`
      + `${fuseMa ? `, through a ${amps(fuseMa)} fuse on the strip's + lead` : ''}`
      + `${wire ? `, with AWG ${wire.awg} wire for a feed up to ${FEED_LENGTH_MM / 1000} m` : ''}. `
      + `Nothing limits the strip, so the LEDs' power cap leaves its draw spare on ${shared.name}.`
  }
  return draw
    + `Give it a ${load.volts} V supply rated ${amps(supplyMa)} or more`
    + `${fuseMa ? `, a ${amps(fuseMa)} fuse on the strip's + lead` : ''}`
    + `${wire ? `, and AWG ${wire.awg} wire for a feed up to ${FEED_LENGTH_MM / 1000} m` : ''}. `
    + 'This supply is separate from the addressable LEDs\' and is not counted with theirs; join its negative to the common ground.'
}

export function planPwmLoads(manifest: HardwareManifest): PwmLoadPlan {
  const blockers: ElectricalPlanIssue[] = []
  const warnings: ElectricalPlanIssue[] = []
  const recommendations: string[] = []
  for (const item of manifest.items) {
    const load = pwmLoadOf(item)
    if (!load) continue
    const properties = stripProperties(item)
    const issues = pwmStripIssues(STRIP_ITEM_NODE_TYPES[item.kind], properties, load)
    for (const issue of issues) {
      (issue.blocking ? blockers : warnings).push({
        id: `${item.id}:strip-${issue.id}`,
        severity: issue.blocking ? 'blocking' : 'warning',
        title: item.title,
        detail: `${issue.detail} ${issue.fix}`,
      })
    }
    const shared = benchSupply(manifest, item.facts.stripSupplyItemId)
    for (const issue of shared ? pwmLoadSupplyIssues(load, shared) : []) {
      (issue.blocking ? blockers : warnings).push({
        id: `${item.id}:strip-${issue.id}`,
        severity: issue.blocking ? 'blocking' : 'warning',
        title: item.title,
        detail: `${issue.detail} ${issue.fix}`,
      })
    }
    recommendations.push(pwmLoadSizing(item.title, load, shared))
    // A driver's outputs are logic level: each lead needs its own MOSFET, unless the leads do not fit.
    if (item.kind === 'pwm-driver-output' && !issues.some((issue) => issue.id === 'board')) {
      recommendations.push(`${item.title}: ${pwmDriverMosfetAdvice(properties, load)}`)
    }
  }
  return { blockers, warnings, recommendations }
}
