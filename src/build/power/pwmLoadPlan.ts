import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import {
  pwmDriverMosfetAdvice, pwmStripIssues, pwmStrips, pwmStripsSupplyCurrentIssue, pwmStripSupplyId, pwmStripSupplyVoltageIssue,
  type PwmLedLoad, type PwmLoadIssue, type PwmLoadSupply, type PwmStrip,
} from '../../state/peripherals/pwmLedLoad'
import type { ElectricalPlanIssue } from './electricalPlan'
import { supplyFeedsRail } from './ledRail'
import { DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, recommendConductor, standardFuseRatingFor } from './electricalRules'
import { recommendedSupplyCurrentMa } from './powerSupplySizing'

/**
 * The electrical plan's part for the plain LED strips on a Power Switch or a
 * PWM Driver.
 *
 * A strip is not a node, so the plan works from what the manifest carries for
 * it: the part, the length fitted and the supply it names. From those it
 * checks the strips against the board (the same findings Graph Health shows,
 * `pwmStripIssues`) and says what their own supply, fuse and wire must be,
 * and on a PWM Driver the MOSFET each lead switches through. That is advice
 * beside the LED outputs' zones, not a zone of its own: a plain strip has no
 * data line, no injection points and no firmware cap. A Power Switch's
 * strips share the board's one load supply, so they are sized together.
 *
 * A strip that names a bench supply (Powered by) is checked against it
 * (`pwmStripSupplyVoltageIssue`), and its draw is counted on that supply: the
 * LEDs' cap leaves room for it (`supplySegments`), the strips on a supply
 * together are held to its rating (`pwmStripsSupplyCurrentIssue`), and the
 * plan adds them to the zone and source checks (`stripDrawsBySupply`). One
 * that names none has its own supply, off the bench.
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

/** The node type behind each manifest kind that can carry strips. */
const STRIP_ITEM_NODE_TYPES: Readonly<Record<string, string>> = {
  'power-switch-output': 'PowerSwitchOutput',
  'pwm-driver-output': 'PwmDriverOutput',
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/**
 * The node properties a strip item's checks read, rebuilt from its facts. A
 * strip's Powered by holds the supply's item id here, not its node id, which
 * is what the plan finds the supply by.
 */
function stripProperties(item: HardwareManifestItem): Record<string, unknown> {
  const supplies = list(item.facts.stripSupplies)
  return {
    partId: item.facts.partId,
    poweredBy: supplies[0] ?? '',
    strips: list(item.facts.stripParts).map((partId, index) => ({
      partId,
      lengthM: list(item.facts.stripLengthsM)[index],
      firstChannel: list(item.facts.stripFirstChannels)[index],
      poweredBy: supplies[index] ?? '',
    })),
  }
}

/** The strips an item carries, rebuilt from its facts, with the bench supply item each names; none for any other item. */
function itemStrips(item: HardwareManifestItem): { nodeType: string; properties: Record<string, unknown>; strips: Array<PwmStrip & { load: PwmLedLoad; supplyItemId: string }> } | null {
  const nodeType = STRIP_ITEM_NODE_TYPES[item.kind]
  if (!nodeType) return null
  const properties = stripProperties(item)
  const strips = pwmStrips(nodeType, properties).flatMap((strip) => strip.load
    ? [{ ...strip, load: strip.load, supplyItemId: pwmStripSupplyId(nodeType, properties, strip) }]
    : [])
  return { nodeType, properties, strips }
}

/**
 * The plain strips on each bench supply, by supply item id: their draw with
 * every channel full, in mA, how many strips make it, and the boards carrying
 * them as a sentence names them ("PWM Driver's 2 strips"). A strip at another
 * voltage than its supply is refused, so it is left out of the supply's load.
 */
export function stripDrawsBySupply(manifest: HardwareManifest): Map<string, { drawMa: number; strips: number; titles: string[] }> {
  const draws = new Map<string, { drawMa: number; strips: number; titles: string[] }>()
  for (const item of manifest.items) {
    const counted = new Map<string, number>()
    for (const strip of itemStrips(item)?.strips ?? []) {
      const supply = benchSupply(manifest, strip.supplyItemId)
      if (!supply || !supplyFeedsRail(supply.voltage, strip.load.volts)) continue
      const entry = draws.get(strip.supplyItemId) ?? { drawMa: 0, strips: 0, titles: [] }
      entry.drawMa += Math.ceil(strip.load.amps * 1000)
      entry.strips += 1
      draws.set(strip.supplyItemId, entry)
      counted.set(strip.supplyItemId, (counted.get(strip.supplyItemId) ?? 0) + 1)
    }
    for (const [supplyItemId, count] of counted) {
      draws.get(supplyItemId)!.titles.push(count === 1 ? `${item.title}'s strip` : `${item.title}'s ${count} strips`)
    }
  }
  return draws
}

const amps = (milliamps: number) => `${Number((milliamps / 1000).toFixed(milliamps < 10000 ? 1 : 0))} A`

/**
 * What a strip's supply, fuse and feed wire must be, in one sentence: its own
 * supply, or the bench supply it names, which `shared` is. A Power Switch's
 * strips come together, one load supply for the board.
 */
export function pwmLoadSizing(title: string, loads: readonly PwmLedLoad[], shared?: PwmLoadSupply): string {
  const volts = loads[0].volts
  const drawMa = Math.ceil(loads.reduce((sum, load) => sum + load.amps, 0) * 1000)
  const watts = loads.reduce((sum, load) => sum + load.watts, 0)
  const one = loads.length === 1
  const supplyMa = recommendedSupplyCurrentMa(drawMa)
  const fuseMa = standardFuseRatingFor(drawMa)
  const wire = recommendConductor({
    // The wire carries the fuse that protects it, not just the load: sized to
    // the load alone, a fault between the two ratings never blows the fuse.
    designCurrentMa: fuseMa ?? Math.ceil(drawMa / 0.75), oneWayLengthMm: FEED_LENGTH_MM, circuitVoltage: volts,
    allowedVoltageDropPercent: DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT, material: 'copper', ambientC: AMBIENT_C, bundledCircuits: 1,
  })
  const named = loads.map((load) => `${load.lengthM} m of ${load.label}`).join(' and ')
  const draw = `${title}: ${named} ${one ? 'draws' : 'draw'} ${amps(drawMa)} at ${volts} V with every channel full (${Math.round(watts)} W). `
  const lead = one ? 'the strip\'s + lead' : 'the strips\' shared + lead'
  if (shared) {
    return draw
      + `Take ${one ? 'it' : 'them'} from ${shared.name} at the supply terminal`
      + `${fuseMa ? `, through a ${amps(fuseMa)} fuse on ${lead}` : ''}`
      + `${wire ? `, with AWG ${wire.awg} wire for a feed up to ${FEED_LENGTH_MM / 1000} m` : ''}. `
      + `Nothing limits ${one ? 'the strip' : 'the strips'}, so the LEDs' power cap leaves ${one ? 'its' : 'their'} draw spare on ${shared.name}.`
  }
  return draw
    + `Give ${one ? 'it' : 'them'} a ${volts} V supply rated ${amps(supplyMa)} or more`
    + `${fuseMa ? `, a ${amps(fuseMa)} fuse on ${lead}` : ''}`
    + `${wire ? `, and AWG ${wire.awg} wire for a feed up to ${FEED_LENGTH_MM / 1000} m` : ''}. `
    + 'This supply is separate from the addressable LEDs\' and is not counted with theirs; join its negative to the common ground.'
}

export function planPwmLoads(manifest: HardwareManifest): PwmLoadPlan {
  const blockers: ElectricalPlanIssue[] = []
  const warnings: ElectricalPlanIssue[] = []
  const recommendations: string[] = []
  const push = (id: string, title: string, issue: PwmLoadIssue) => {
    (issue.blocking ? blockers : warnings).push({
      id, severity: issue.blocking ? 'blocking' : 'warning', title, detail: `${issue.detail} ${issue.fix}`,
    })
  }
  for (const item of manifest.items) {
    const carried = itemStrips(item)
    if (!carried || carried.strips.length === 0) continue
    const { nodeType, properties, strips } = carried
    const issues = pwmStripIssues(nodeType, properties)
    for (const issue of issues) push(`${item.id}:strip${issue.strip}-${issue.id}`, item.title, issue)
    for (const strip of strips) {
      const shared = benchSupply(manifest, strip.supplyItemId)
      const mismatch = shared ? pwmStripSupplyVoltageIssue(strip.load, shared) : null
      if (mismatch) push(`${item.id}:strip${strip.number}-${mismatch.id}`, item.title, mismatch)
    }
    const name = (strip: PwmStrip) => (strips.length > 1 ? `${item.title}, strip ${strip.number}` : item.title)
    if (nodeType === 'PowerSwitchOutput') {
      // One load supply for the board: the strips are sized together.
      recommendations.push(pwmLoadSizing(item.title, strips.map((strip) => strip.load), benchSupply(manifest, strips[0].supplyItemId)))
      continue
    }
    for (const strip of strips) {
      recommendations.push(pwmLoadSizing(name(strip), [strip.load], benchSupply(manifest, strip.supplyItemId)))
      // A driver's outputs are logic level: each lead needs its own MOSFET, unless the leads do not fit.
      if (!issues.some((issue) => issue.strip === strip.number && (issue.id === 'board' || issue.id === 'overlap'))) {
        recommendations.push(`${name(strip)}: ${pwmDriverMosfetAdvice(strip, strip.load)}`)
      }
    }
  }
  // The strips on one supply, every board's together, against its rating.
  for (const [supplyItemId, draw] of stripDrawsBySupply(manifest)) {
    const supply = benchSupply(manifest, supplyItemId)!
    const other = manifest.items.find((item) => item.id === supplyItemId)?.otherBoards
    const issue = pwmStripsSupplyCurrentIssue(supply, draw.drawMa + Math.ceil(other?.stripMa ?? 0), draw.strips + (other?.strips ?? 0))
    if (issue) push(`${supplyItemId}:strips-${issue.id}`, supply.name, issue)
  }
  return { blockers, warnings, recommendations }
}
