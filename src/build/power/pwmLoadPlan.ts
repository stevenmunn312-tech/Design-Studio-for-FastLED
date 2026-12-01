import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import { pwmLoadIssues, powerSwitchLoad, type PwmLedLoad } from '../../state/peripherals/pwmLedLoad'
import type { ElectricalPlanIssue } from './electricalPlan'
import { DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, recommendConductor, standardFuseRatingFor } from './electricalRules'
import { recommendedSupplyCurrentMa } from './powerSupplySizing'

/**
 * The electrical plan's part for a plain LED strip on a Power Switch.
 *
 * The strip is not a node, so the plan works from what the manifest carries
 * for it: the part the node names and the length fitted. From those it checks
 * the strip against the switch board (the same findings Graph Health shows,
 * `pwmLoadIssues`) and says what the strip's own supply, fuse and wire must
 * be. That is advice beside the LED outputs' zones, not a zone of its own: a
 * plain strip has no data line, no injection points and no firmware cap, and
 * its supply is not counted with the addressable LEDs' supplies.
 */
export interface PwmLoadPlan {
  blockers: ElectricalPlanIssue[]
  warnings: ElectricalPlanIssue[]
  recommendations: string[]
}

/** How far the supply is assumed to be from the strip when sizing its feed wire. */
const FEED_LENGTH_MM = 2000
const AMBIENT_C = 30

/** The strip a power switch item carries, rebuilt from its facts; null for any other item. */
export function pwmLoadOf(item: HardwareManifestItem): PwmLedLoad | null {
  if (item.kind !== 'power-switch-output') return null
  return powerSwitchLoad({ loadPartId: item.facts.loadPartId, loadLengthM: item.facts.loadLengthM })
}

const amps = (milliamps: number) => `${Number((milliamps / 1000).toFixed(milliamps < 10000 ? 1 : 0))} A`

/** What the strip's own supply, fuse and feed wire must be, in one sentence. */
export function pwmLoadSizing(title: string, load: PwmLedLoad): string {
  const drawMa = Math.ceil(load.amps * 1000)
  const supplyMa = recommendedSupplyCurrentMa(drawMa)
  const fuseMa = standardFuseRatingFor(drawMa)
  const wire = recommendConductor({
    designCurrentMa: drawMa, oneWayLengthMm: FEED_LENGTH_MM, circuitVoltage: load.volts,
    allowedVoltageDropPercent: DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, material: 'copper', ambientC: AMBIENT_C, bundledCircuits: 1,
  })
  return `${title}: ${load.lengthM} m of ${load.label} draws ${amps(drawMa)} at ${load.volts} V with every channel full (${Math.round(load.watts)} W). `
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
    for (const issue of pwmLoadIssues(item.facts.partId, load)) {
      (issue.blocking ? blockers : warnings).push({
        id: `${item.id}:strip-${issue.id}`,
        severity: issue.blocking ? 'blocking' : 'warning',
        title: item.title,
        detail: `${issue.detail} ${issue.fix}`,
      })
    }
    recommendations.push(pwmLoadSizing(item.title, load))
  }
  return { blockers, warnings, recommendations }
}
