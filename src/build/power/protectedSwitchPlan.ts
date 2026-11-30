import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import type { ElectricalPlanIssue } from './electricalPlan'

/**
 * The electrical plan's part for a protected high-side switch (an eFuse on
 * the Power Switch node).
 *
 * The switch's load is not a node, so the plan works from what the manifest
 * carries for it: the rail voltage and load current the user states, and the
 * current limit the sketch sets, as the band it can really trip in once the
 * rheostat's tolerance and the eFuse's own spread are allowed for
 * (`protectedSwitchLimitAt`). The plan sizes from the top of that band and
 * warns from the bottom of it, so it never reads the limit as narrower or
 * kinder than the part is.
 *
 * The limit is a protective trip inside the module, not a fuse for the
 * supply: it is written by the sketch, and until then (or if the write
 * fails) the board holds its power-up value. The recommendations say so, and
 * the supply keeps its own fuse sized for its own wire.
 */
export interface ProtectedSwitchPlan {
  blockers: ElectricalPlanIssue[]
  warnings: ElectricalPlanIssue[]
  recommendations: string[]
}

/** A protected switch's numbers as the manifest carries them, or null for any other item. */
export interface ProtectedSwitchFacts {
  limitNominalA: number
  limitLowA: number
  limitHighA: number
  loadCurrentA: number
  loadVoltage: number
  loadSupplyMinV: number
  loadSupplyMaxV: number
}

const NUMBER_FACTS = ['limitNominalA', 'limitLowA', 'limitHighA', 'loadCurrentA', 'loadVoltage', 'loadSupplyMinV', 'loadSupplyMaxV'] as const

export function protectedSwitchFacts(item: HardwareManifestItem): ProtectedSwitchFacts | null {
  if (item.kind !== 'power-switch-output') return null
  const values = NUMBER_FACTS.map((key) => item.facts[key])
  if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) return null
  return Object.fromEntries(NUMBER_FACTS.map((key, index) => [key, values[index]])) as unknown as ProtectedSwitchFacts
}

const amps = (value: number) => `${(Math.round(value * 10) / 10).toFixed(1)} A`
const volts = (value: number) => `${Math.round(value * 10) / 10} V`

/** One switch's findings: the rail it is given, then the load against its limit. */
export function protectedSwitchIssues(item: HardwareManifestItem, facts: ProtectedSwitchFacts): ElectricalPlanIssue[] {
  const issues: ElectricalPlanIssue[] = []
  if (facts.loadVoltage < facts.loadSupplyMinV || facts.loadVoltage > facts.loadSupplyMaxV) {
    issues.push({
      id: `${item.id}:protected-switch-voltage`,
      severity: 'blocking',
      title: item.title,
      detail: `The load rail is set to ${volts(facts.loadVoltage)}, outside the ${volts(facts.loadSupplyMinV)} to ${volts(facts.loadSupplyMaxV)} this switch accepts on VIN.`,
    })
  }
  if (facts.loadCurrentA <= 0) {
    issues.push({
      id: `${item.id}:protected-switch-load`,
      severity: 'warning',
      title: item.title,
      detail: 'Enter the load current so the plan can check it against the current limit.',
    })
  } else if (facts.loadCurrentA > facts.limitHighA) {
    issues.push({
      id: `${item.id}:protected-switch-over-limit`,
      severity: 'blocking',
      title: item.title,
      detail: `The load draws ${amps(facts.loadCurrentA)}, above the most this switch's ${amps(facts.limitNominalA)} limit can pass (${amps(facts.limitHighA)}): it will trip every time the load turns on.`,
    })
  } else if (facts.loadCurrentA > facts.limitLowA) {
    issues.push({
      id: `${item.id}:protected-switch-near-limit`,
      severity: 'warning',
      title: item.title,
      detail: `The load draws ${amps(facts.loadCurrentA)}, and this switch's ${amps(facts.limitNominalA)} limit can trip from ${amps(facts.limitLowA)}: raise the limit or move the load to a MOSFET board.`,
    })
  }
  return issues
}

export function planProtectedSwitches(manifest: HardwareManifest): ProtectedSwitchPlan {
  const blockers: ElectricalPlanIssue[] = []
  const warnings: ElectricalPlanIssue[] = []
  const recommendations: string[] = []
  for (const item of manifest.items) {
    const facts = protectedSwitchFacts(item)
    if (!facts) continue
    for (const issue of protectedSwitchIssues(item, facts)) (issue.severity === 'blocking' ? blockers : warnings).push(issue)
    recommendations.push(
      `${item.title}: size the wires from VIN to the load for ${amps(facts.limitHighA)}, the most its limit can pass, and keep the supply's own fuse sized for the supply's wire. The limit is written by the sketch at start; until then the board holds its power-up limit.`,
    )
  }
  return { blockers, warnings, recommendations }
}
