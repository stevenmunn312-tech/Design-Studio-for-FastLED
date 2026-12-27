import { partById, type PartPowerSupplySpec } from '../../build/parts/partCatalogue'
import { sharedSupplyInfo } from '../../build/power/sharedSupply'

/**
 * A power supply on the bench: one node per physical supply. It is either the
 * user's own, rated with the figures off its label (no `partId`), or an exact
 * catalogue part (`partId` naming a part with a `powerSupply` block), whose
 * output and rated current are the datasheet's and are not typed.
 *
 * Config only, like the DC-DC converter: no ports and no firmware. The Build
 * Diagram reads its rating, and each LED output names the supply that feeds it
 * through `poweredBy`.
 */

export const POWER_SUPPLY_NODE_TYPE = 'PowerSupply'

/** Bounds the rating fields accept: every common LED supply sits inside them. */
export const POWER_SUPPLY_VOLTAGE = { min: 3, max: 48, step: 0.1, default: 5 } as const
export const POWER_SUPPLY_CURRENT_A = { min: 0.5, max: 200, step: 0.1, default: 10 } as const

/** The LED loads that draw from a supply: what `poweredBy` is set on. */
export const SUPPLY_POWERED_NODE_TYPES: ReadonlySet<string> = new Set(['MatrixOutput', 'StereoVuMeter'])

interface NodeLike {
  id: string
  data: { nodeType: string; label?: unknown; properties: Record<string, unknown> }
}

export interface PowerSupplyRating {
  voltage: number
  ratedCurrentA: number
  wattage: number
}

function bounded(value: unknown, range: { min: number; max: number; default: number }): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(range.min, Math.min(range.max, parsed)) : range.default
}

export interface PowerSupplyPart {
  partId: string
  label: string
  spec: PartPowerSupplySpec
}

/**
 * The catalogue supply a node names. Null for the user's own supply (no or an
 * empty `partId`) and for a part this version does not have, which
 * `partResolution` holds; the node's own figures then stand.
 */
export function powerSupplyPart(props: Record<string, unknown>): PowerSupplyPart | null {
  const id = typeof props.partId === 'string' ? props.partId.trim() : ''
  if (id === '') return null
  const entry = partById(id)
  return entry?.powerSupply ? { partId: entry.partId, label: entry.label, spec: entry.powerSupply } : null
}

/**
 * The figures choosing a catalogue supply writes into the node, so the
 * fields read the part's rating and a part later missing leaves them sane.
 */
export function powerSupplyPartFacts(partId: unknown): { voltage: number; ratedCurrentA: number } | null {
  const part = powerSupplyPart({ partId })
  return part ? { voltage: part.spec.outputV, ratedCurrentA: part.spec.ratedCurrentMa / 1000 } : null
}

/**
 * The rating the plan sizes to: a catalogue part's datasheet output and rated
 * current, else the figures as typed. Both are held inside the field bounds,
 * with the wattage they imply.
 */
export function powerSupplyRating(props: Record<string, unknown>): PowerSupplyRating {
  const facts = powerSupplyPart(props) ? powerSupplyPartFacts(props.partId) : null
  const voltage = bounded(facts?.voltage ?? props.voltage, POWER_SUPPLY_VOLTAGE)
  const ratedCurrentA = bounded(facts?.ratedCurrentA ?? props.ratedCurrentA, POWER_SUPPLY_CURRENT_A)
  return { voltage, ratedCurrentA, wattage: Number((voltage * ratedCurrentA).toFixed(1)) }
}

/** "5 V 10 A (50 W)": how every surface names a rating. */
export function powerSupplyRatingLabel(rating: PowerSupplyRating): string {
  return `${Number(rating.voltage.toFixed(2))} V ${Number(rating.ratedCurrentA.toFixed(2))} A (${rating.wattage} W)`
}

/** The supplies on the bench, in graph order. */
export function powerSupplies<T extends NodeLike>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === POWER_SUPPLY_NODE_TYPE)
}

/**
 * What a supply is called wherever several can be told apart: its label, with
 * its place among the supplies sharing that label when the label repeats
 * ("Power Supply 2"). Two supplies added from the shelf share a label.
 */
export function powerSupplyName<T extends NodeLike>(nodes: readonly T[], supply: T): string {
  const label = String(supply.data.label ?? 'Power Supply')
  const namesake = powerSupplies(nodes).filter((node) => String(node.data.label ?? 'Power Supply') === label)
  return namesake.length > 1 ? `${label} ${namesake.indexOf(supply) + 1}` : label
}

/**
 * The supply that feeds an LED load: the one its `poweredBy` names, else the
 * first on the bench that is not only switched from this board. With one supply there is nothing to choose, and a choice
 * left pointing at a removed supply falls back the same way.
 */
export function supplyForLoad<T extends NodeLike>(
  nodes: readonly T[],
  loadProps: Record<string, unknown>,
): T | undefined {
  const supplies = powerSupplies(nodes)
  // Another board's supply that a part here only switches feeds nothing here
  // (build/boardPartition.ts), so it is never the fallback.
  return supplies.find((supply) => supply.id === loadProps.poweredBy)
    ?? supplies.find((supply) => !sharedSupplyInfo(supply)?.switchedOnly)
}

/**
 * The bench supply a plain LED strip on a Power Switch runs from: only the one
 * its `poweredBy` names. Unlike an LED output it has no default: a strip that
 * names none has its own supply, off the bench, as it always had.
 */
export function stripSupplyFor<T extends NodeLike>(
  nodes: readonly T[],
  switchProps: Record<string, unknown>,
): T | undefined {
  const id = typeof switchProps.poweredBy === 'string' ? switchProps.poweredBy : ''
  return id ? powerSupplies(nodes).find((supply) => supply.id === id) : undefined
}
