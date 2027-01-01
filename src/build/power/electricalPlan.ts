import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import { formatCurrentMa } from './powerFormat'
import type { BuildProfile } from '../buildProfile'
import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import { railConverterFor } from './ledRailSource'
import {
  DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT,
  ELECTRICAL_RULESET_VERSION,
  recommendConductor,
  recommendFuse,
  standardFuseRatingFor,
  type ConductorRecommendation,
  type FuseRecommendation,
} from './electricalRules'
import {
  deratedCurrentMa,
  ENCLOSURE_AMBIENT_C,
  inputCurrentForOutputMa,
  powerConverterModuleFor,
  ratedInputCurrentMa,
  sourceVoltageIssue,
  type PowerConverterModule,
} from '../../state/peripherals/powerConverter'
import {
  DEFAULT_SUPPLY_HEADROOM_PERCENT,
  recommendedSupplyCurrentMa,
} from './powerSupplySizing'
import { batteryOutputConverterSpec, batteryModuleSpec, protectionPads } from '../../state/peripherals/battery'
import { batterySourceFor, planBattery, type BatteryPlan } from './batteryPlan'
import { planProtectedSwitches } from './protectedSwitchPlan'
import { planPwmLoads, stripDrawsBySupply } from './pwmLoadPlan'
import { buttonLampRecommendations } from './buttonLampPlan'
import {
  planSourceLabel,
  planSourceSizingVoltage,
  sourceWindowIssues,
  type PlanSource,
} from './planSource'
import { partById, type PartPowerConverterSpec } from '../parts/partCatalogue'
import { ledClockPin } from '../ledLines'
import { ledFullWhiteDraw } from './ledDraw'
import { backupDataInput, injectionCapacitorFor, railNetLabel } from './ledRail'
import { resolveLedProduct } from '../../state/output/ledProduct'
import { sizingCurrentMa, supplyCeilingMa } from './supplyCeiling'
import { CONTROLLER_DRAW_MA } from '../buildProfile'
import { SUPPLY_CAP_FRACTION } from './powerCap'
import type { MainsPlan } from './mainsBanks'

const DEFAULT_LED_DENSITY_PER_METER = 60
const DEFAULT_FEED_CABLE_LENGTH_MM = 500
const MAX_END_FEED_CURRENT_MA = 5000
const MAX_CENTER_FEED_CURRENT_MA = 10000
/** Supply terminal to fuse block. Kept short: this run carries the whole zone. */
const DEFAULT_TRUNK_LENGTH_MM = 500
/** The trunk's share of the drop, on top of each branch's own allowance. */
const MAX_TRUNK_VOLTAGE_DROP_V = 0.1
// The largest single 5 V supplies in common use for LED installations are
// around 100 A. A supply zone never exceeds this after headroom.
const MAX_RECOMMENDED_SUPPLY_CURRENT_MA = 100000
const STANDARD_CONNECTOR_RATINGS_MA = [3000, 5000, 7500, 10000, 15000, 20000, 30000, 45000, 60000] as const

export type ElectricalPlanSeverity = 'blocking' | 'warning' | 'info'

export interface ElectricalPlanIssue {
  id: string
  severity: ElectricalPlanSeverity
  title: string
  detail: string
}

/** The one blocker the Readiness card reports itself, as "Exact board". */
export const EXACT_BOARD_ISSUE_ID = 'exact-board'

/**
 * Blockers the user has to fix in the build itself, listed under "Fix before
 * building". The missing exact board is left out: Readiness already names it.
 */
export function planProblems(plan: Pick<ElectricalPlanSummary, 'blockers'>): ElectricalPlanIssue[] {
  return plan.blockers.filter((issue) => issue.id !== EXACT_BOARD_ISSUE_ID)
}

export interface OutputElectricalPlan {
  itemId: string
  title: string
  topology: string
  feedLocation: string
  pixelCount: number
  nominalVoltage: number
  physicalLengthMm: number
  estimatedDensityPerMeter: number
  estimatedPitchMm: number
  currentPerMeterMa: number
  /** Full-white draw of one LED at `nominalVoltage` (`ledFullWhiteDraw`). */
  currentPerLedMa: number
  designCurrentMa: number
  /** A firmware brightness limit. It lowers running power; it never sizes hardware. */
  operatingCurrentCapMa?: number
  recommendedSupplyCurrentMa: number
  recommendedSupplyWattage: number
  recommendedFeedCount: number
  pixelsPerFeed: number
  branchDesignCurrentMa: number
  conductor?: ConductorRecommendation
  connectorMinimumMa?: number
  fuse: FuseRecommendation
  injectionPointsMm: number[]
  injections: PowerInjectionPlan[]
  injectionUnresolvedReason?: string
  /** The Power Supply that feeds it, when one is on the bench and no rail converter makes the rail. */
  supplyItemId?: string
}

export type PowerInjectionRole = 'start' | 'center' | 'end'

export interface PowerInjectionPlan {
  id: string
  itemId: string
  outputTitle: string
  role: PowerInjectionRole
  /**
   * Distance along an assumed 60 LEDs/m strip. Only an estimate for a strip,
   * and meaningless for a matrix or panel, whose chain folds back on itself:
   * name a feed to a builder with `injectionLocation` instead.
   */
  positionMm: number
  /** 1-based LED along the data chain (from DIN) that this feed lands on. */
  ledIndex: number
  pixelCount: number
  /** Full-white draw of the LEDs on this feed. */
  designCurrentMa: number
  /** What the feed's wire, connector and fuse carry: full white, or its supply's ceiling when lower. */
  sizingCurrentMa: number
  maximumCurrentMa: number
  conductor?: ConductorRecommendation
  connectorMinimumMa?: number
  fuse: FuseRecommendation
  supplyId?: string
}

export interface SupplyRecommendation {
  id: string
  /** The LED rail this zone makes: 5 V, or 12 V for WS2811 and WS2815. A zone never mixes rails. */
  voltage: number
  designCurrentMa: number
  recommendedCurrentMa: number
  recommendedWattage: number
  outputIds: string[]
  outputTitles: string[]
  injectionIds: string[]
  /**
   * The run from the supply's positive terminal to its fuse blocks. It
   * carries every branch at once at full white, and is protected by one main
   * fuse at the supply.
   */
  trunk: SupplyTrunkPlan
  /**
   * The most current this zone's source can deliver (`supplyCeilingMa`), or
   * absent when nothing limits it. Hardware is sized to it when it is below
   * full white.
   */
  ceilingMa?: number
  /** Present when this 5 V zone is made by an SD-series rail converter. */
  converter?: RailConverterSupplyPlan
  /**
   * The controller buck's rated input, when it is fed from this zone's supply
   * (a 12 V LED supply also powering the controller through an LM2596). It is
   * taken at the supply terminal through its own fuse, so it adds to the
   * supply's recommendation but not to the trunk.
   */
  controllerInputMa?: number
  /**
   * Plain LED strips on this zone's own supply (a Power Switch's, by Powered
   * by), every channel full. Each takes its own fused lead at the supply
   * terminal, so it is not on the trunk; the LEDs' cap leaves room for it.
   */
  stripLoadMa?: number
  /**
   * The user's own supply for this zone. A zone never mixes supplies: two
   * supplies on one zone would be paralleled through its trunk.
   */
  ownedSupply?: OwnedSupplyPlan
}

export interface SupplyTrunkPlan {
  /** The zone's full-white load. */
  designCurrentMa: number
  /** What the trunk and main fuse carry: full white, or the zone's ceiling when lower. */
  sizingCurrentMa: number
  oneWayLengthMm: number
  conductor?: ConductorRecommendation
  mainFuse: FuseRecommendation
}

export interface ElectricalPlanTotals {
  designCurrentMa: number
  /** A firmware brightness limit. It lowers running power; it never sizes hardware. */
  operatingCurrentCapMa?: number
  recommendedSupplyCurrentMa: number
  recommendedSupplyWattage: number
  recommendedSupplyCount: number
  perSupplyCurrentMa: number
  nominalVoltage: number
  headroomPercent: number
  supplies: SupplyRecommendation[]
  /** Shared upstream DC source when rail converters replace 5 V PSUs. */
  source?: DcSourceRecommendation
}

export interface DcSourceRecommendation {
  voltage: number
  designCurrentMa: number
  recommendedCurrentMa: number
  recommendedWattage: number
  /** The user's own supply feeding the rail converters, when the LED outputs name one. */
  ownedSupply?: OwnedSupplyPlan
}

export interface RailConverterSupplyPlan {
  itemId: string
  partId: string
  label: string
  sourceVoltage: number
  outputVoltage: number
  ratedCurrentMa: number
  deratedCurrentMa: number
  plannedOutputCurrentMa: number
  inputCurrentMa: number
  inputConductor?: ConductorRecommendation
  inputFuse: FuseRecommendation
  isolated: boolean
  adjustable: boolean
  outputCurrentLimit: PartPowerConverterSpec['outputCurrentLimit']
  source: PlanSource
  terminals: string[]
  integrated: boolean
}

export interface ElectricalPlanSummary {
  status: 'blocked' | 'calculated'
  requirementsCalculatedText: string
  powerReadyText: string
  powerReadyPasses: boolean
  blockers: ElectricalPlanIssue[]
  warnings: ElectricalPlanIssue[]
  outputs: OutputElectricalPlan[]
  totals?: ElectricalPlanTotals
  battery?: BatteryPlan
  /** The AC side, when a supply bank is switched or a contactor is on the bench. */
  mains?: MainsPlan
  controllerPowerPath?: string
  controllerSupply?: ControllerSupplyPlan
  recommendations: string[]
  unresolved: string[]
  assumptionsUsed: string[]
  ruleSetVersion: string
}

/**
 * A converter feeding the controller from a 12/24 V source, in place of USB.
 * Its source-side fuse and wire are sized for the converter's full rated
 * output rather than an estimated load, so a 5 V module added to the
 * controller later cannot outgrow them.
 */
export interface ControllerSupplyPlan {
  itemId: string
  partId: string
  label: string
  sourceVoltage: number
  outputVoltage: number
  continuousCurrentMa: number
  adjustable: boolean
  /** The board pin its output lands on (5V, 5VIN or VIN, as the board prints it). */
  powerInPinLabel?: string
  powerInAnchorId?: string
  inputCurrentMa: number
  inputConductor?: ConductorRecommendation
  inputFuse: FuseRecommendation
  source: PlanSource
  terminals: string[]
  /** The LED supply zone its source is, when the converter shares the LEDs' supply. */
  sourceSupplyId?: string
}

/** A Power Supply on the bench: the rating typed off its label. */
export interface OwnedSupplyPlan {
  itemId: string
  title: string
  voltage: number
  ratedCurrentMa: number
  wattage: number
  /** The catalogue supply this is, when the user chose an exact part rather than typing a label's figures. */
  partId?: string
  /** What other boards of the project run from it. */
  otherBoards?: { ledMw: number; stripMa: number; strips: number }
}

/** Full white other boards' LEDs put on a shared supply, in mA at its voltage. */
function otherBoardsLedMa(supply: OwnedSupplyPlan): number {
  return Math.round((supply.otherBoards?.ledMw ?? 0) / supply.voltage)
}

function formatRuleCurrent(valueMa: number): string {
  return formatCurrentMa(valueMa)
}

/** Upstream sources are specified in whole amps; converter loads already include output headroom. */
function recommendedSupplyCurrentMaForSource(designCurrentMa: number): number {
  return Math.ceil(designCurrentMa / 1000) * 1000
}

function connectorMinimumForLoad(designCurrentMa: number): number | undefined {
  const required = Math.ceil(designCurrentMa / 0.75)
  return STANDARD_CONNECTOR_RATINGS_MA.find((rating) => rating >= required)
}

/** Current a zone must deliver so the design load keeps the supply headroom. */
function headroomMa(designCurrentMa: number): number {
  return Math.ceil((designCurrentMa * (100 + DEFAULT_SUPPLY_HEADROOM_PERCENT)) / 100)
}

/** Largest design current whose headroom still fits inside one zone ceiling. */
function maxZoneDesignCurrentMa(ceilingMa: number): number {
  if (!Number.isFinite(ceilingMa) || ceilingMa <= 0) return 0
  return Math.floor((ceilingMa * 100) / (100 + DEFAULT_SUPPLY_HEADROOM_PERCENT))
}

function zoneAccepts(designMa: number, addedMa: number, ceilingMa: number): boolean {
  return headroomMa(designMa + addedMa) <= ceilingMa
}

/**
 * The feeds for a run of pixels. Their number comes from the whole LEDs each
 * feed can carry, not from the total current, so the feeds always add up to the
 * run. Returns undefined when even one pixel exceeds the budget.
 */
function feedLayout(
  pixelCount: number,
  maPerPixel: number,
  endMa: number,
  centerMa: number,
): { roles: PowerInjectionRole[], pixels: number[] } | undefined {
  const endPixels = Math.floor(endMa / maPerPixel)
  const centerPixels = Math.floor(centerMa / maPerPixel)
  if (endPixels < 1 || pixelCount < 1) return undefined

  let roles: PowerInjectionRole[]
  let pixels: number[]
  if (pixelCount <= endPixels) {
    roles = ['start']
    pixels = [pixelCount]
  } else if (pixelCount <= endPixels * 2) {
    const first = Math.ceil(pixelCount / 2)
    roles = ['start', 'end']
    pixels = [first, pixelCount - first]
  } else if (centerPixels < 1) {
    return undefined
  } else {
    const centerCount = Math.ceil((pixelCount - (endPixels * 2)) / centerPixels)
    roles = ['start', ...Array.from({ length: centerCount }, () => 'center' as const), 'end']
    const capacities = roles.map((role) => role === 'center' ? centerPixels : endPixels)
    const total = capacities.reduce((sum, value) => sum + value, 0)
    if (total < pixelCount) return undefined
    const allocations = capacities.map((capacity) => Math.floor((pixelCount * capacity) / total))
    let remaining = pixelCount - allocations.reduce((sum, value) => sum + value, 0)
    while (remaining > 0) {
      const index = allocations.findIndex((value, candidate) => value < capacities[candidate])
      if (index < 0) return undefined
      allocations[index] += 1
      remaining -= 1
    }
    if (allocations.some((count) => count < 1)) return undefined
    pixels = allocations
  }
  return { roles, pixels }
}

/**
 * Where a feed lands, in words a builder can find on any output form: the LED
 * counted along the data chain from DIN. A distance would need the real pitch
 * and a straight run; a 16 x 16 panel is 16 cm across, not 4 m of strip.
 */
export function injectionLocation(injection: Pick<PowerInjectionPlan, 'ledIndex'>): string {
  return `LED ${injection.ledIndex}`
}

function calculateInjections(
  itemId: string,
  outputTitle: string,
  pixelCount: number,
  maPerPixel: number,
  physicalLengthMm: number,
  nominalVoltage: number,
  ceilingMa: number | null,
): PowerInjectionPlan[]
function calculateInjections(
  itemId: string,
  outputTitle: string,
  pixelCount: number,
  maPerPixel: number,
  physicalLengthMm: number,
  nominalVoltage: number,
  ceilingMa: number | null,
  maxFeedDesignMa: number,
): PowerInjectionPlan[] | undefined
function calculateInjections(
  itemId: string,
  outputTitle: string,
  pixelCount: number,
  maPerPixel: number,
  physicalLengthMm: number,
  nominalVoltage: number,
  ceilingMa: number | null,
  maxFeedDesignMa?: number,
): PowerInjectionPlan[] | undefined {
  // A converter zone smaller than a center feed lowers the ordinary 5 A / 10 A.
  const binding = maxFeedDesignMa != null && maxFeedDesignMa < MAX_CENTER_FEED_CURRENT_MA
  const endLimit = binding ? Math.min(MAX_END_FEED_CURRENT_MA, maxFeedDesignMa) : MAX_END_FEED_CURRENT_MA
  const centerLimit = binding ? Math.min(MAX_CENTER_FEED_CURRENT_MA, maxFeedDesignMa) : MAX_CENTER_FEED_CURRENT_MA
  const layout = feedLayout(pixelCount, maPerPixel, endLimit, centerLimit)
  if (!layout) return undefined
  const { roles, pixels } = layout
  return roles.map((role, index) => {
    const designCurrentMa = pixels[index] * maPerPixel
    // A feed is never wired heavier than its supply can drive.
    const sizingMa = sizingCurrentMa(designCurrentMa, ceilingMa)
    const connectorMinimumMa = connectorMinimumForLoad(sizingMa)
    const conductor = recommendConductor({
      // Size the wire to carry the fuse that will protect it, so a standard
      // rating always fits between the load's minimum and the wire's ampacity.
      designCurrentMa: standardFuseRatingFor(sizingMa) ?? Math.ceil(sizingMa / 0.75),
      oneWayLengthMm: DEFAULT_FEED_CABLE_LENGTH_MM,
      circuitVoltage: nominalVoltage,
      allowedVoltageDropPercent: DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT,
      material: 'copper',
      ambientC: 30,
      bundledCircuits: 1,
    })
    const fuse = conductor && connectorMinimumMa
      ? recommendFuse(sizingMa, conductor.deratedAmpacityMa, connectorMinimumMa)
      : {
          minimumLoadRatingMa: Math.ceil(sizingMa / 0.75),
          maximumProtectiveRatingMa: 0,
          unresolvedReason: 'No reviewed branch conductor and connector combination meets this generated route.',
        }
    return {
      id: `${itemId}:feed-${index + 1}`,
      itemId,
      outputTitle,
      role,
      positionMm: roles.length <= 1 ? 0 : Math.round((physicalLengthMm * index) / (roles.length - 1)),
      ledIndex: roles.length <= 1 ? 1 : 1 + Math.round(((pixelCount - 1) * index) / (roles.length - 1)),
      pixelCount: pixels[index],
      designCurrentMa,
      sizingCurrentMa: sizingMa,
      maximumCurrentMa: role === 'center' ? centerLimit : endLimit,
      conductor,
      connectorMinimumMa,
      fuse,
    }
  })
}

interface RailConverterContext {
  itemId: string
  module: PowerConverterModule
  sourceVoltage: number
  deratedCurrentMa: number
  source: PlanSource
  integrated: boolean
}

function inputProtection(inputCurrentMa: number, sourceVoltage: number) {
  const conductor = inputCurrentMa > 0
    ? recommendConductor({
        designCurrentMa: standardFuseRatingFor(inputCurrentMa) ?? Math.ceil(inputCurrentMa / 0.75),
        oneWayLengthMm: DEFAULT_FEED_CABLE_LENGTH_MM,
        circuitVoltage: sourceVoltage,
        allowedVoltageDropPercent: DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT,
        material: 'copper',
        ambientC: 30,
        bundledCircuits: 1,
      })
    : undefined
  const fuse = conductor
    ? recommendFuse(inputCurrentMa, conductor.deratedAmpacityMa, conductor.deratedAmpacityMa)
    : {
        minimumLoadRatingMa: Math.ceil(inputCurrentMa / 0.75),
        maximumProtectiveRatingMa: 0,
        unresolvedReason: 'Set a valid source voltage to size the input fuse.',
      }
  return { conductor, fuse }
}

/**
 * What a USB-C PD trigger on the bench means for the plan. It is the upstream
 * source the converters share, and they take the voltage it requests, so what
 * they draw from it has to fit its rating. These are warnings: a trigger may be
 * feeding something the plan cannot see.
 */
function pdTriggerWarnings(
  manifest: HardwareManifest,
  upstreamCurrentMa: number,
): ElectricalPlanIssue[] {
  const triggers = manifest.primaryItems.filter((item) => item.kind === 'pd-trigger' && item.supported)
  if (triggers.length === 0) return []
  if (triggers.length > 1) {
    return [{
      id: 'pd-trigger-count',
      severity: 'warning',
      title: 'USB-C PD trigger',
      detail: `${triggers.length} PD triggers are on the bench. Converters share one upstream source, so the plan cannot tell which one feeds them; keep one, or check each converter's source voltage by hand.`,
    }]
  }
  const trigger = triggers[0]
  // The one trigger is the converters' source: they take its voltage in the
  // manifest (converterSourceFor), so there is no second value to disagree.
  const issues: ElectricalPlanIssue[] = []
  const ratedMa = Number.parseFloat(String(trigger.facts.maxCurrent)) * 1000
  if (Number.isFinite(ratedMa) && upstreamCurrentMa > ratedMa) {
    issues.push({
      id: 'pd-trigger-current',
      severity: 'warning',
      title: 'USB-C PD trigger',
      detail: `The converters would draw about ${formatRuleCurrent(upstreamCurrentMa)} from the trigger, which is rated ${String(trigger.facts.maxCurrent)}. Split the load, or use a source built for it.`,
    })
  }
  return issues
}

/**
 * The LED-rail converters on the bench, one context for each model. Each makes
 * one rail, and an output takes the one that makes its voltage
 * (`railConverterFor`), so a 5 V and a 12 V converter can share a build. Two
 * models that make the same voltage are refused: the zones on that rail would
 * not share one input range and current rating.
 */
function planRailConverters(
  manifest: HardwareManifest,
  blockers: ElectricalPlanIssue[],
  warnings: ElectricalPlanIssue[],
  batterySource?: Extract<PlanSource, { kind: 'battery' }>,
): RailConverterContext[] {
  const explicitItems = manifest.primaryItems.filter((item) =>
    item.kind === 'power-converter' && item.facts.role === 'led-rail')
  const batteryOutput = manifest.primaryItems.find((item) => {
    if (item.kind !== 'battery-module') return false
    return Boolean(batteryModuleSpec(item.facts.partId)?.output)
  })
  const items = explicitItems.length > 0 ? explicitItems : batteryOutput ? [batteryOutput] : []
  if (items.length === 0) return []

  const moduleFor = (item: HardwareManifestItem) => item.kind === 'battery-module'
    ? (() => {
        const partId = String(item.facts.partId ?? '')
        const spec = batteryModuleSpec(partId)
        const converter = spec ? batteryOutputConverterSpec(spec) : undefined
        return converter ? { partId, label: partById(partId)?.label ?? item.title, spec: converter } : undefined
      })()
    : powerConverterModuleFor(item.facts.partId)
  // The first item of each model stands for it.
  const models = new Map<string, { item: HardwareManifestItem; module: PowerConverterModule }>()
  for (const item of items) {
    const module = moduleFor(item)
    if (!module || module.spec.role !== 'led-rail' || models.has(module.partId)) continue
    models.set(module.partId, { item, module })
  }
  const byRail = new Map<number, PowerConverterModule[]>()
  for (const { module } of models.values()) {
    byRail.set(module.spec.outputSetV, [...(byRail.get(module.spec.outputSetV) ?? []), module])
  }
  for (const [volts, modules] of byRail) {
    if (modules.length < 2) continue
    blockers.push({
      id: 'rail-converter-part-types',
      severity: 'blocking',
      title: 'LED rail conversion',
      detail: `${modules.map((module) => module.label).join(' and ')} both make the ${volts} V LED rail. Use one model for each rail so every zone on it has the same input range and current rating.`,
    })
  }
  const sourceVoltages = [...new Set(items.map((candidate) => Number(candidate.facts.sourceVoltage)))]
  if (!batterySource && sourceVoltages.length > 1) {
    blockers.push({
      id: 'rail-converter-source-voltages',
      severity: 'blocking',
      title: 'LED rail conversion',
      detail: 'Rail converters share one upstream DC source, so give every rail converter the same source voltage.',
    })
  }
  for (const candidate of items) {
    const candidateModule = moduleFor(candidate)
    if (!candidateModule) continue
    if (batterySource) {
      for (const issue of sourceWindowIssues(candidate.id, candidateModule.label, candidateModule.spec, batterySource)) {
        ;(issue.severity === 'blocking' ? blockers : warnings).push(issue)
      }
    } else {
      const sourceVoltage = Number(candidate.facts.sourceVoltage)
      const issue = sourceVoltageIssue(candidateModule.spec, sourceVoltage)
      if (!issue) continue
      blockers.push({
        id: `${candidate.id}:source-voltage`,
        severity: 'blocking',
        title: candidateModule.label,
        detail: issue,
      })
    }
  }
  return [...models.values()].map(({ item, module }) => {
    const source: PlanSource = batterySource ?? { kind: 'fixed', voltage: Number(item.facts.sourceVoltage) }
    return {
      itemId: item.id,
      module,
      sourceVoltage: planSourceSizingVoltage(source),
      deratedCurrentMa: deratedCurrentMa(module.spec),
      source,
      integrated: item.kind === 'battery-module',
    }
  })
}

/** A rail converter's own output limit, the ceiling of every zone it makes. */
function railConverterCeilingMa(railConverter: RailConverterContext): number | null {
  return supplyCeilingMa({
    converter: {
      ratedCurrentMa: railConverter.module.spec.continuousCurrentMa,
      outputCurrentLimit: railConverter.module.spec.outputCurrentLimit,
    },
  })
}

/** The Power Supplies on the bench, by manifest item id. */
function ownedSupplyPlans(manifest: HardwareManifest): Map<string, OwnedSupplyPlan> {
  return new Map(manifest.primaryItems
    .filter((item) => item.kind === 'power-supply')
    .map((item) => [item.id, {
      itemId: item.id,
      title: item.title,
      voltage: Number(item.facts.voltage),
      ratedCurrentMa: Number(item.facts.ratedCurrentMa),
      wattage: Number(item.facts.wattage),
      ...(typeof item.facts.partId === 'string' ? { partId: item.facts.partId } : {}),
      ...(item.otherBoards ? { otherBoards: item.otherBoards } : {}),
    }]))
}

function zoneCapacityDetail(
  output: OutputElectricalPlan,
  injection: PowerInjectionPlan,
  ceilingMa: number,
  railConverter?: RailConverterContext,
): string {
  const budget = maxZoneDesignCurrentMa(ceilingMa)
  if (!railConverter) {
    return `${output.title}'s ${injection.role} feed draws ${formatRuleCurrent(injection.designCurrentMa)}, which is more than one supply zone can carry (${formatRuleCurrent(ceilingMa)}).`
  }
  const zone = `One ${railConverter.module.label} zone supplies ${formatRuleCurrent(railConverter.deratedCurrentMa)} at ${ENCLOSURE_AMBIENT_C} °C`
  if (budget < output.currentPerLedMa) {
    return `${output.title} draws ${formatRuleCurrent(output.designCurrentMa)} at full white. ${zone}, and ${DEFAULT_SUPPLY_HEADROOM_PERCENT}% headroom on one pixel is ${formatRuleCurrent(headroomMa(output.currentPerLedMa))}. That feed cannot be split into a valid isolated zone.`
  }
  return `${output.title}'s ${injection.role} feed draws ${formatRuleCurrent(injection.designCurrentMa)}. ${zone}, and ${DEFAULT_SUPPLY_HEADROOM_PERCENT}% headroom leaves ${formatRuleCurrent(budget)}. Converter outputs are not paralleled, so this feed is not assigned to a zone.`
}

/**
 * Packs the feeds into supply zones (one PSU, or one converter output, each).
 *
 * An output's own +5 V copper joins every feed along it, so feeds of one
 * output on two zones would parallel those supplies through the strip. An
 * output therefore takes one zone whenever it fits one. Only an output larger
 * than a zone spans several, each a run of consecutive feeds, and the plan then
 * names the LED after which the strip's +5 V has to be cut.
 */
function groupSupplies(
  outputs: OutputElectricalPlan[],
  blockers: ElectricalPlanIssue[],
  warnings: ElectricalPlanIssue[],
  converterFor: (output: OutputElectricalPlan) => RailConverterContext | undefined,
  ownedSupplies: ReadonlyMap<string, OwnedSupplyPlan>,
): SupplyRecommendation[] {
  const supplies: SupplyRecommendation[] = []
  // The converter making each zone, or none for a zone on a supply directly.
  const zoneConverters = new Map<SupplyRecommendation, RailConverterContext | undefined>()
  const newZone = (output: OutputElectricalPlan): SupplyRecommendation => {
    const railConverter = converterFor(output)
    const ownedSupply = output.supplyItemId ? ownedSupplies.get(output.supplyItemId) : undefined
    const ceilingMa = railConverter ? railConverterCeilingMa(railConverter) : supplyCeilingMa({ ownedSupply })
    const supply: SupplyRecommendation = {
      ...(ownedSupply ? { ownedSupply } : {}),
      ...(ceilingMa != null ? { ceilingMa } : {}),
      id: `supply-${supplies.length + 1}`,
      voltage: railConverter ? railConverter.module.spec.outputSetV : output.nominalVoltage,
      designCurrentMa: 0,
      recommendedCurrentMa: 0,
      recommendedWattage: 0,
      outputIds: [],
      outputTitles: [],
      injectionIds: [],
      trunk: { designCurrentMa: 0, sizingCurrentMa: 0, oneWayLengthMm: DEFAULT_TRUNK_LENGTH_MM, mainFuse: { minimumLoadRatingMa: 0, maximumProtectiveRatingMa: 0 } },
    }
    supplies.push(supply)
    zoneConverters.set(supply, railConverter)
    return supply
  }
  const assign = (supply: SupplyRecommendation, output: OutputElectricalPlan, injection: PowerInjectionPlan) => {
    const railConverter = zoneConverters.get(supply)
    supply.designCurrentMa += injection.designCurrentMa
    supply.recommendedCurrentMa = railConverter
      ? railConverter.deratedCurrentMa
      : recommendedSupplyCurrentMa(supply.designCurrentMa)
    supply.recommendedWattage = Number(((supply.recommendedCurrentMa / 1000) * supply.voltage).toFixed(1))
    if (!supply.outputIds.includes(output.itemId)) supply.outputIds.push(output.itemId)
    if (!supply.outputTitles.includes(output.title)) supply.outputTitles.push(output.title)
    supply.injectionIds.push(injection.id)
    injection.supplyId = supply.id
  }
  for (const output of outputs) {
    const railConverter = converterFor(output)
    // A converter zone is packed to the converter's derated output and a
    // recommended zone to the largest common supply. The user's own supply is
    // one physical zone, whatever it carries.
    const groupCeilingMa = railConverter?.deratedCurrentMa
      ?? (output.supplyItemId ? Number.POSITIVE_INFINITY : MAX_RECOMMENDED_SUPPLY_CURRENT_MA)
    const outputMa = output.injections.reduce((sum, injection) => sum + injection.designCurrentMa, 0)
    // Only zones on this output's own supply and rail: zones never mix
    // supplies, and a 5 V strip on a 12 V zone would burn out.
    const zoneVoltage = railConverter ? railConverter.module.spec.outputSetV : output.nominalVoltage
    const ownZone = (candidate: SupplyRecommendation) => candidate.ownedSupply?.itemId === output.supplyItemId
      && candidate.voltage === zoneVoltage
      && zoneConverters.get(candidate)?.itemId === railConverter?.itemId
    const whole = supplies.find((candidate) => ownZone(candidate) && zoneAccepts(candidate.designCurrentMa, outputMa, groupCeilingMa))
      ?? (zoneAccepts(0, outputMa, groupCeilingMa) ? newZone(output) : undefined)
    if (whole) {
      for (const injection of output.injections) assign(whole, output, injection)
      continue
    }
    // Larger than one zone: consecutive feeds share a zone, and a zone this
    // output has left is never returned to, so each zone holds one run of it.
    let current: SupplyRecommendation | undefined
    const used = new Set<SupplyRecommendation>()
    const cutsAfterLed: number[] = []
    let refused = false
    let ledsBefore = 0
    for (const injection of output.injections) {
      if (!current || !zoneAccepts(current.designCurrentMa, injection.designCurrentMa, groupCeilingMa)) {
        // The fit check only sees zones that already exist. A new zone has to
        // pass the same ceiling; otherwise one module is recommended for a
        // load it cannot carry.
        const next = supplies.find((candidate) => !used.has(candidate) && ownZone(candidate)
          && zoneAccepts(candidate.designCurrentMa, injection.designCurrentMa, groupCeilingMa))
          ?? (zoneAccepts(0, injection.designCurrentMa, groupCeilingMa) ? newZone(output) : undefined)
        if (!next) {
          if (!refused) {
            refused = true
            blockers.push({
              id: `${output.itemId}:converter-zone-capacity`,
              severity: 'blocking',
              title: railConverter?.module.label ?? 'Supply zone',
              detail: zoneCapacityDetail(output, injection, groupCeilingMa, railConverter),
            })
          }
          ledsBefore += injection.pixelCount
          continue
        }
        if (current && ledsBefore > 0) cutsAfterLed.push(ledsBefore)
        current = next
        used.add(next)
      }
      assign(current, output, injection)
      ledsBefore += injection.pixelCount
    }
    if (cutsAfterLed.length > 0) {
      const places = cutsAfterLed.map((led) => `LED ${led}`)
      const list = places.length > 1 ? `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}` : places[0]
      warnings.push({
        id: `${output.itemId}:supply-zone-cuts`,
        severity: 'warning',
        title: output.title,
        detail: `${output.title} draws more than one supply zone can carry, so it is fed from ${used.size} zones. Cut its +${output.nominalVoltage} V line after ${list} (counted along the data chain) and leave data and ground joined. Left uncut, the strip's own copper connects those supplies in parallel.`,
      })
    }
  }
  for (const supply of supplies) {
    const ceilingMa = supply.ceilingMa ?? null
    supply.trunk = planTrunk(supply.designCurrentMa, sizingCurrentMa(supply.designCurrentMa, ceilingMa), supply.voltage)
    const railConverter = zoneConverters.get(supply)
    if (railConverter) {
      // Size the input from the headroom-adjusted load, held to the
      // converter's own output limit when it has one: a limited converter
      // cannot draw more from its source than that limit allows.
      const neededOutputCurrentMa = headroomMa(supply.designCurrentMa)
      if (neededOutputCurrentMa > railConverter.deratedCurrentMa) {
        blockers.push({
          id: `${supply.id}:converter-zone-capacity`,
          severity: 'blocking',
          title: railConverter.module.label,
          detail: `${railConverter.module.label} zone ${supply.id.replace('supply-', '')} would need ${formatRuleCurrent(neededOutputCurrentMa)} with ${DEFAULT_SUPPLY_HEADROOM_PERCENT}% headroom, above the ${formatRuleCurrent(railConverter.deratedCurrentMa)} it can supply at ${ENCLOSURE_AMBIENT_C} °C.`,
        })
      }
      const plannedOutputCurrentMa = sizingCurrentMa(neededOutputCurrentMa, ceilingMa)
      const inputCurrentMa = inputCurrentForOutputMa(
        railConverter.module.spec,
        railConverter.sourceVoltage,
        plannedOutputCurrentMa,
      )
      const input = inputProtection(inputCurrentMa, railConverter.sourceVoltage)
      supply.converter = {
        itemId: railConverter.itemId,
        partId: railConverter.module.partId,
        label: railConverter.module.label,
        sourceVoltage: railConverter.sourceVoltage,
        outputVoltage: railConverter.module.spec.outputSetV,
        ratedCurrentMa: railConverter.module.spec.continuousCurrentMa,
        deratedCurrentMa: railConverter.deratedCurrentMa,
        plannedOutputCurrentMa,
        inputCurrentMa,
        inputConductor: input.conductor,
        inputFuse: input.fuse,
        isolated: railConverter.module.spec.isolated,
        adjustable: railConverter.module.spec.adjustable,
        outputCurrentLimit: railConverter.module.spec.outputCurrentLimit,
        source: railConverter.source,
        terminals: railConverter.module.spec.terminals,
        integrated: railConverter.integrated,
      }
    }
  }
  // FastLED's power cap is one figure for the whole board, so it cannot keep
  // one of several supplies inside its rating when the bright pixels land on
  // that supply's segment. Advice only: the wiring is sized to the supply.
  const ownedZones = supplies.filter((supply) => supply.ownedSupply)
  if (new Set(ownedZones.map((supply) => supply.ownedSupply!.itemId)).size > 1) {
    for (const supply of ownedZones) {
      const owned = supply.ownedSupply!
      const otherMa = otherBoardsLedMa(owned)
      const loadMa = supply.designCurrentMa + otherMa
      if (loadMa <= owned.ratedCurrentMa) continue
      const shared = otherMa > 0 ? `, and LEDs on other boards ${formatRuleCurrent(otherMa)} more` : ''
      warnings.push({
        id: `${owned.itemId}:segment-undersized`,
        severity: 'warning',
        title: owned.title,
        detail: `${supply.outputTitles.join(', ')} ${supply.outputTitles.length === 1 ? 'draws' : 'draw'} ${formatRuleCurrent(supply.designCurrentMa)} at full white${shared}, more than ${owned.title}'s ${formatRuleCurrent(owned.ratedCurrentMa)}. The power cap is shared by the whole board, so it cannot keep this supply inside its rating when its segment is bright. Use a ${owned.voltage} V ${formatRuleCurrent(recommendedSupplyCurrentMa(loadMa))} supply for this segment. The wiring is sized for the ${formatRuleCurrent(owned.ratedCurrentMa)} supply, so it stays safe either way.`,
      })
    }
  }
  return supplies
}

/**
 * A controller buck on the LEDs' own supply: a 12 V LED build powers its
 * controller from the same 12 V supply through an LM2596. The buck is taken
 * at the supply terminal through its own fuse, so its rated input adds to the
 * first zone of its source voltage but not to that zone's trunk. A buck set to
 * another voltage than a 12 V LED rail is probably a typing slip, so it is a
 * warning: the user may also have a second source.
 */
function shareLedSupplyWithController(
  controllerSupply: ControllerSupplyPlan,
  supplies: SupplyRecommendation[],
  warnings: ElectricalPlanIssue[],
): void {
  const zone = supplies.find((supply) => supply.voltage === controllerSupply.sourceVoltage && !supply.converter)
  if (zone) {
    zone.controllerInputMa = controllerSupply.inputCurrentMa
    zone.recommendedCurrentMa = recommendedSupplyCurrentMa(zone.designCurrentMa + controllerSupply.inputCurrentMa)
    zone.recommendedWattage = Number(((zone.recommendedCurrentMa / 1000) * zone.voltage).toFixed(1))
    controllerSupply.sourceSupplyId = zone.id
    return
  }
  const highRail = supplies.find((supply) => supply.voltage > 5 && !supply.converter)
  if (highRail) {
    warnings.push({
      id: `${controllerSupply.itemId}:led-rail-source`,
      severity: 'warning',
      title: controllerSupply.label,
      detail: `The ${controllerSupply.label} is set to a ${controllerSupply.sourceVoltage} V source, and the LEDs run from ${highRail.voltage} V. If it is fed from the LED supply, set its source voltage to ${highRail.voltage} V so the plan sizes that supply for it too.`,
    })
  }
}

function planTrunk(designCurrentMa: number, sizingMa: number, nominalVoltage: number): SupplyTrunkPlan {
  const conductor = recommendConductor({
    // Coordinated like a branch: the wire carries the main fuse's rating.
    designCurrentMa: standardFuseRatingFor(sizingMa) ?? Math.ceil(sizingMa / 0.75),
    oneWayLengthMm: DEFAULT_TRUNK_LENGTH_MM,
    circuitVoltage: nominalVoltage,
    allowedVoltageDropPercent: (MAX_TRUNK_VOLTAGE_DROP_V / nominalVoltage) * 100,
    material: 'copper',
    ambientC: 30,
    bundledCircuits: 1,
  })
  const mainFuse = conductor
    // A bolted lug on the trunk is rated with the cable, so the wire is the limit.
    ? recommendFuse(sizingMa, conductor.deratedAmpacityMa, conductor.deratedAmpacityMa)
    : {
        minimumLoadRatingMa: Math.ceil(sizingMa / 0.75),
        maximumProtectiveRatingMa: 0,
        unresolvedReason: "No conductor in the reviewed table carries this zone's main fuse; split the zone across more supplies.",
      }
  return { designCurrentMa, sizingCurrentMa: sizingMa, oneWayLengthMm: DEFAULT_TRUNK_LENGTH_MM, conductor, mainFuse }
}

function planControllerSupply(
  manifest: HardwareManifest,
  exactBoard: PhysicalBoardProfile | undefined,
  blockers: ElectricalPlanIssue[],
  warnings: ElectricalPlanIssue[],
  batterySource?: Extract<PlanSource, { kind: 'battery' }>,
): ControllerSupplyPlan | undefined {
  const converters = manifest.primaryItems.filter((item) =>
    item.kind === 'power-converter' && item.facts.role === 'controller')
  if (converters.length === 0) return undefined
  if (converters.length > 1) {
    blockers.push({
      id: 'controller-converter-count',
      severity: 'blocking',
      title: 'Controller power',
      detail: `${converters.length} converters are set to power the controller. A board takes one supply on its 5 V input; remove the extra ones.`,
    })
  }
  const item = converters[0]
  const module = powerConverterModuleFor(item.facts.partId)
  if (!module) return undefined
  const { spec } = module
  const source: PlanSource = batterySource ?? { kind: 'fixed', voltage: Number(item.facts.sourceVoltage) }
  const sourceVoltage = planSourceSizingVoltage(source)
  if (batterySource) {
    for (const issue of sourceWindowIssues(item.id, module.label, spec, batterySource)) {
      ;(issue.severity === 'blocking' ? blockers : warnings).push(issue)
    }
  } else {
    const sourceIssue = sourceVoltageIssue(spec, sourceVoltage)
    if (sourceIssue) blockers.push({ id: `${item.id}:source-voltage`, severity: 'blocking', title: module.label, detail: sourceIssue })
  }
  const powerIn = exactBoard?.pins?.find((pin) => pin.role === 'power-in')
  if (exactBoard && !powerIn) {
    blockers.push({
      id: `${item.id}:no-power-input`,
      severity: 'blocking',
      title: module.label,
      detail: `${exactBoard.label} has no 5 V input pin in its profile, so there is nowhere safe to land the converter's output. Power the controller over USB instead.`,
    })
  }
  const inputRange = powerIn?.inputVoltage
  if (exactBoard && powerIn && inputRange && (spec.outputSetV < inputRange.min || spec.outputSetV > inputRange.max)) {
    blockers.push({
      id: `${item.id}:power-input-voltage`,
      severity: 'blocking',
      title: module.label,
      detail: `${exactBoard.label}'s ${powerIn.label} takes ${inputRange.min} to ${inputRange.max} V, so the ${module.label}'s ${spec.outputSetV} V output cannot feed it. Power the controller over USB instead.`,
    })
  }
  if (exactBoard?.custom) {
    blockers.push({
      id: `${item.id}:custom-board-power-path`,
      severity: 'blocking',
      title: exactBoard.label,
      detail: "This custom board's supply pads are user-declared, so Studio does not plan a converter into an unverified input. Power it as declared in the custom board setup, or choose a board whose power path is verified.",
    })
  }
  if (exactBoard?.confidence === 'pinout-verified') {
    blockers.push({
      id: `${item.id}:board-power-path`,
      severity: 'blocking',
      title: exactBoard.label,
      detail: "This profile's pinout is verified but its onboard power path is not, so feeding its 5 V pin from a converter is unconfirmed. Power it over USB instead, or choose a board whose power path is verified.",
    })
  }
  const inputCurrentMa = Number.isFinite(sourceVoltage) && sourceVoltage > 0
    ? ratedInputCurrentMa(spec, sourceVoltage)
    : 0
  const input = inputProtection(inputCurrentMa, sourceVoltage)
  return {
    itemId: item.id,
    partId: module.partId,
    label: module.label,
    sourceVoltage,
    outputVoltage: spec.outputSetV,
    continuousCurrentMa: spec.continuousCurrentMa,
    adjustable: spec.adjustable,
    powerInPinLabel: powerIn?.label,
    powerInAnchorId: powerIn?.anchorId,
    inputCurrentMa,
    inputConductor: input.conductor,
    inputFuse: input.fuse,
    source,
    terminals: spec.terminals,
  }
}

/**
 * How a custom board is powered, exactly as the user declared it. A pad
 * printed VIN is not a rated input, and a board that did not declare USB is
 * not given a USB-C connector it may not have.
 */
function customControllerPower(board: PhysicalBoardProfile): { path: string; recommendation: string; unresolved?: string } {
  const power = board.custom?.definition.controllerPower
  if (power === 'usb') {
    return {
      path: 'USB power (user-declared, controller only)',
      recommendation: 'Power the controller through its USB connector; do not route LED load through the controller board.',
    }
  }
  if (power === 'external') {
    const input = board.pins?.find((pin) => pin.role === 'power-in')
    return {
      path: input
        ? `External supply into ${input.label} (user-declared; input rating unverified)`
        : 'External supply (user-declared; no supply input pad defined)',
      recommendation: 'Power the controller from its declared external supply after checking the board’s own input rating; do not route LED load through the controller board.',
      unresolved: input ? undefined : 'Custom board: external controller power is declared, but no supply input pad is defined.',
    }
  }
  return {
    path: 'Unresolved — choose USB or external supply in the custom board setup',
    recommendation: 'Choose how the controller is powered in the custom board setup; do not route LED load through the controller board.',
    unresolved: 'Custom board: the controller power method is unresolved.',
  }
}

/**
 * A stock board with no USB connector is powered through its power-in pin or
 * not at all, so the plan names that pin rather than a USB lead.
 */
function powerPinControllerPower(board: PhysicalBoardProfile): { path: string; recommendation: string } {
  const input = board.pins?.find((pin) => pin.role === 'power-in')?.label ?? '5 V input'
  return {
    path: `Regulated 5 V supply into the board's ${input} pin (the board has no USB)`,
    recommendation: `Power the controller from a regulated 5 V supply into its ${input} pin, since it has no USB; do not route LED load through the controller board.`,
  }
}

function controllerSupplyRecommendations(supply: ControllerSupplyPlan, boardHasUsb: boolean): string[] {
  return [
    ...(supply.adjustable
      ? [`Set the ${supply.label} to ${supply.outputVoltage} V with a meter before it is connected to the controller: it ships at an arbitrary output.`]
      : []),
    `Keep the controller and every 5 V module on its pin under the converter's ${formatRuleCurrent(supply.continuousCurrentMa)} continuous rating.`,
    `Fuse the converter's input at the ${planSourceLabel(supply.source)}${supply.inputFuse.ratingMa ? ` (${formatRuleCurrent(supply.inputFuse.ratingMa)})` : ''}; its negative joins the common ground.`,
    ...(boardHasUsb
      ? ["Do not plug in USB while the converter powers the board unless the board's documentation says its 5 V pin is diode-isolated from USB; two supplies on one rail can back-feed the computer."]
      : []),
  ]
}

export function calculateElectricalPlan(
  manifest: HardwareManifest,
  _buildProfile: BuildProfile,
  exactBoard?: PhysicalBoardProfile,
): ElectricalPlanSummary {
  const blockers: ElectricalPlanIssue[] = []
  const warnings: ElectricalPlanIssue[] = []
  const batterySource = batterySourceFor(manifest)

  if (!exactBoard) {
    blockers.push({
      id: EXACT_BOARD_ISSUE_ID,
      severity: 'blocking',
      title: 'Exact board profile',
      detail: 'Confirm the exact physical controller board so GPIO labels and connector positions are trustworthy.',
    })
  }

  for (const item of manifest.unsupportedItems) {
    blockers.push({
      id: `unsupported:${item.id}`,
      severity: 'blocking',
      title: item.title,
      // Only an LED output is refused for its chipset; every other item says
      // why in its own reasons (a missing pin, an unknown part, a voltage the
      // part cannot take).
      detail: item.kind === 'matrix-output' && !Array.isArray(item.facts.unknownParts)
        ? `${item.subtitle}. Select a supported chipset (such as WS2812B, SK6812, WS2811, WS2815, WS2814 or APA102) or add a reviewed physical profile before exporting a build reference.`
        : item.reasons?.join(' ') || `${item.subtitle}.`,
    })
  }

  const railConverters = planRailConverters(manifest, blockers, warnings, batterySource)
  const outputItems = manifest.primaryItems.filter((item) => item.kind === 'matrix-output')
  const outputPlans: OutputElectricalPlan[] = []
  const outputConverters = new Map<string, RailConverterContext>()
  const ownedSupplies = ownedSupplyPlans(manifest)

  for (const item of outputItems) {
    // The same chipset-aware figure the Board and Checks read, so all three
    // agree. A HUB75 form is a scan panel whatever chipset it still carries.
    // The manifest's `nominalVoltage` is the output's resolved rail, a Custom output's choice included.
    const draw = ledFullWhiteDraw(item.facts.chipset ?? 'WS2812B', item.facts.form, item.facts.ledPartId, item.facts.nominalVoltage)
    const nominalVoltage = draw.volts
    // The converter that makes this output's rail, or none: then the output
    // sits on its own supply directly (ledRailSource.ts). Behind a converter
    // the supply sits upstream of it, so the output is not drawn on it.
    const namedSupply = ownedSupplies.get(String(item.facts.supplyItemId ?? ''))
    const railConverter = railConverterFor(
      nominalVoltage,
      railConverters.map((converter) => ({ converter, outputV: converter.module.spec.outputSetV, sourceV: converter.sourceVoltage })),
      batterySource ? undefined : namedSupply?.voltage,
    )?.converter
    if (railConverter) outputConverters.set(item.id, railConverter)
    const ownedSupply = railConverter ? undefined : namedSupply
    // A battery build has no supply to put an output on directly, so an
    // output no converter makes the rail for has nothing to run from.
    if (!railConverter && batterySource && railConverters.length > 0) {
      const rails = [...new Set(railConverters.map((converter) => converter.module.spec.outputSetV))]
      const railVolts = Math.max(...rails)
      blockers.push({
        id: `${item.id}:rail-voltage`,
        severity: 'blocking',
        title: item.title,
        detail: `${item.title} runs from ${nominalVoltage} V, and the converters on the battery make ${rails.map((volts) => `${volts} V`).join(' and ')}. ${nominalVoltage > railVolts ? 'The LEDs will not light.' : 'That voltage can damage the LEDs.'} Add a converter that makes ${nominalVoltage} V, or use LEDs made for ${rails.map((volts) => `${volts} V`).join(' or ')}.`,
      })
    }
    if (ownedSupply && ownedSupply.voltage !== nominalVoltage) {
      blockers.push({
        id: `${item.id}:supply-voltage`,
        severity: 'blocking',
        title: item.title,
        detail: `${item.title} runs from ${nominalVoltage} V, and ${ownedSupply.title} is a ${ownedSupply.voltage} V supply. Power it from a ${nominalVoltage} V supply, or choose one under Powered by.`,
      })
    }

    const pixelCount = Math.max(1, Number(item.facts.pixelCount ?? 0))
    // A named product states its pixel spacing; a Custom output assumes 60/m.
    const productPitchMm = resolveLedProduct(item.facts.ledPartId)?.spec.pitchMm
    const densityPerMeter = productPitchMm ? 1000 / productPitchMm : DEFAULT_LED_DENSITY_PER_METER
    const pitchMm = 1000 / densityPerMeter
    const physicalLengthMm = Math.round((pixelCount / densityPerMeter) * 1000)
    const designCurrentMa = pixelCount * draw.maPerLed
    const zoneBudgetMa = railConverter ? maxZoneDesignCurrentMa(railConverter.deratedCurrentMa) : undefined
    const ceilingMa = railConverter ? railConverterCeilingMa(railConverter) : supplyCeilingMa({ ownedSupply })
    const injections = (zoneBudgetMa != null
      ? calculateInjections(item.id, item.title, pixelCount, draw.maPerLed, physicalLengthMm, nominalVoltage, ceilingMa, zoneBudgetMa)
      : undefined)
      ?? calculateInjections(item.id, item.title, pixelCount, draw.maPerLed, physicalLengthMm, nominalVoltage, ceilingMa)
    const recommendedFeedCount = injections.length
    const pixelsPerFeed = Math.max(...injections.map((injection) => injection.pixelCount))
    const branchDesignCurrentMa = Math.max(...injections.map((injection) => injection.designCurrentMa))
    const largestInjection = [...injections].sort((a, b) => b.designCurrentMa - a.designCurrentMa)[0]
    const connectorMinimumMa = largestInjection.connectorMinimumMa
    const conductor = largestInjection.conductor
    const fuse = largestInjection.fuse
    const operatingCurrentCapSource = item.facts.desiredCurrentCapMa
    const operatingCurrentCapMa = typeof operatingCurrentCapSource === 'number' && Number.isFinite(operatingCurrentCapSource)
      ? Math.max(0, Math.round(operatingCurrentCapSource))
      : undefined
    // The firmware limit never sizes hardware: a limit that is changed,
    // cleared or never flashed must not overload the trunk or its fuse. The
    // supply's own ceiling does (supplyCeilingMa), since no more can flow.
    const recommendedSupplyMa = recommendedSupplyCurrentMa(designCurrentMa)
    const recommendedSupplyWattage = Number(((recommendedSupplyMa / 1000) * nominalVoltage).toFixed(1))

    outputPlans.push({
      itemId: item.id,
      title: item.title,
      topology: String(item.facts.layout ?? 'matrix'),
      feedLocation: 'distributed',
      pixelCount,
      nominalVoltage,
      physicalLengthMm,
      estimatedDensityPerMeter: Math.round(densityPerMeter),
      estimatedPitchMm: Number(pitchMm.toFixed(1)),
      currentPerMeterMa: Math.round(densityPerMeter * draw.maPerLed),
      currentPerLedMa: draw.maPerLed,
      designCurrentMa,
      operatingCurrentCapMa,
      recommendedSupplyCurrentMa: recommendedSupplyMa,
      recommendedSupplyWattage,
      recommendedFeedCount,
      pixelsPerFeed,
      branchDesignCurrentMa,
      conductor,
      connectorMinimumMa,
      fuse,
      injectionPointsMm: injections.map((injection) => injection.positionMm),
      injections,
      ...(ownedSupply ? { supplyItemId: ownedSupply.itemId } : {}),
    })
  }

  // A converter no output takes makes a rail nothing runs from.
  for (const converter of railConverters) {
    if (outputPlans.length === 0 || [...outputConverters.values()].includes(converter)) continue
    warnings.push({
      id: `${converter.itemId}:rail-unused`,
      severity: 'warning',
      title: converter.module.label,
      detail: `The ${converter.module.label} makes a ${converter.module.spec.outputSetV} V LED rail, and no LED output runs from ${converter.module.spec.outputSetV} V. Remove it, or check each output's LED voltage.`,
    })
  }
  // Rail converters share one upstream source (a blocker says so otherwise),
  // so the first stands for it in the checks against that source.
  const railConverter = railConverters[0]

  const controllerSupply = planControllerSupply(manifest, exactBoard, blockers, warnings, batterySource)
  if (!batterySource && controllerSupply && railConverter && controllerSupply.sourceVoltage !== railConverter.sourceVoltage) {
    blockers.push({
      id: 'converter-source-voltage-mismatch',
      severity: 'blocking',
      title: 'Shared DC source',
      detail: `The controller converter is set to ${controllerSupply.sourceVoltage} V and the LED rail converter to ${railConverter.sourceVoltage} V. They share one upstream source, so set both to the same voltage.`,
    })
  }

  // With a rail converter the user's supply sits upstream of it as the shared
  // DC source. Each converter zone's ceiling is the converter; the supply is
  // checked against the source voltage and the converters' combined draw.
  const upstreamSupplies = railConverter && !batterySource
    ? [...new Set(outputItems.filter((item) => outputConverters.has(item.id)).map((item) => String(item.facts.supplyItemId ?? '')))]
        .map((id) => ownedSupplies.get(id))
        .filter((supply): supply is OwnedSupplyPlan => Boolean(supply))
    : []
  for (const supply of upstreamSupplies) {
    if (!railConverter || supply.voltage === railConverter.sourceVoltage) continue
    blockers.push({
      id: `${supply.itemId}:source-voltage`,
      severity: 'blocking',
      title: supply.title,
      detail: `${supply.title} is a ${supply.voltage} V supply, and the ${railConverter.module.label} is set to a ${railConverter.sourceVoltage} V source. Set the converter's source voltage to ${supply.voltage} V, or power it from a ${railConverter.sourceVoltage} V supply.`,
    })
  }
  const upstreamSupply = upstreamSupplies.length === 1 ? upstreamSupplies[0] : undefined

  const totals = outputPlans.length > 0
    ? (() => {
      const nominalVoltage = outputPlans[0].nominalVoltage
      const designCurrentMa = outputPlans.reduce((sum, plan) => sum + plan.designCurrentMa, 0)
      const supplies = groupSupplies(outputPlans, blockers, warnings, (output) => outputConverters.get(output.itemId), ownedSupplies)
      if (controllerSupply && !railConverter && !batterySource) {
        shareLedSupplyWithController(controllerSupply, supplies, warnings)
      }
      const recommendedSupplyCurrentMa = supplies.reduce((sum, supply) => sum + supply.recommendedCurrentMa, 0)
      const recommendedSupplyCount = supplies.length
      const perSupplyCurrentMa = supplies.length > 0
        ? Math.max(...supplies.map((supply) => supply.recommendedCurrentMa))
        : 0
      const cappedCurrents = outputPlans
        .map((plan) => plan.operatingCurrentCapMa)
        .filter((entry): entry is number => typeof entry === 'number')
      const sourceInputCurrentMa = supplies.reduce((sum, supply) => sum + (supply.converter?.inputCurrentMa ?? 0), 0)
        + (railConverter && controllerSupply && controllerSupply.sourceVoltage === railConverter.sourceVoltage
          ? controllerSupply.inputCurrentMa
          : 0)
      const source = railConverter && !batterySource && supplies.some((supply) => supply.converter)
        ? {
            voltage: railConverter.sourceVoltage,
            designCurrentMa: sourceInputCurrentMa,
            recommendedCurrentMa: recommendedSupplyCurrentMaForSource(sourceInputCurrentMa),
            recommendedWattage: Number(((recommendedSupplyCurrentMaForSource(sourceInputCurrentMa) / 1000) * railConverter.sourceVoltage).toFixed(1)),
            ...(upstreamSupply ? { ownedSupply: upstreamSupply } : {}),
          }
        : undefined
      return {
        designCurrentMa,
        operatingCurrentCapMa: cappedCurrents.length > 0 ? cappedCurrents.reduce((sum, value) => sum + value, 0) : undefined,
        recommendedSupplyCurrentMa,
        // Summed per zone: a 5 V zone and a 12 V zone are not the same watt per amp.
        recommendedSupplyWattage: Number(supplies.reduce((sum, supply) => sum + supply.recommendedWattage, 0).toFixed(1)),
        recommendedSupplyCount,
        perSupplyCurrentMa,
        nominalVoltage,
        headroomPercent: DEFAULT_SUPPLY_HEADROOM_PERCENT,
        supplies,
        source,
      }
    })()
    : undefined

  const source = totals?.source
  // LEDs straight on the converters' own supply draw from it beside them: a
  // 24 V strip on the supply that also feeds a 24 V to 5 V converter.
  const directOnSource = source?.ownedSupply
    ? (totals?.supplies ?? []).filter((supply) => !supply.converter && supply.ownedSupply?.itemId === source.ownedSupply!.itemId)
    : []
  // Plain strips named on a bench supply (pwmLoadPlan.ts): on one of its LED
  // zones, and on the converters' source when it is that supply.
  const stripDraws = stripDrawsBySupply(manifest)
  for (const [supplyItemId, strips] of stripDraws) {
    const zone = (totals?.supplies ?? []).find((supply) => !supply.converter && supply.ownedSupply?.itemId === supplyItemId)
    if (zone) zone.stripLoadMa = strips.drawMa
  }
  const stripsOnSource = source?.ownedSupply ? stripDraws.get(source.ownedSupply.itemId) : undefined
  // A shared source also carries what other boards run straight from it.
  const otherLedOnSource = source?.ownedSupply ? otherBoardsLedMa(source.ownedSupply) : 0
  const otherStripOnSource = Math.ceil(source?.ownedSupply?.otherBoards?.stripMa ?? 0)
  const sourceDrawMa = (source?.designCurrentMa ?? 0)
    + otherLedOnSource + otherStripOnSource
    + directOnSource.reduce((sum, supply) => sum + supply.designCurrentMa, 0)
    + (stripsOnSource?.drawMa ?? 0)
  if (source?.ownedSupply && source.ownedSupply.voltage === source.voltage && sourceDrawMa > source.ownedSupply.ratedCurrentMa) {
    const beside = [
      ...directOnSource.flatMap((supply) => supply.outputTitles),
      ...(stripsOnSource?.titles ?? []),
      ...(otherLedOnSource + otherStripOnSource > 0 ? ['loads on other boards'] : []),
    ]
    const loads = beside.length > 0
      ? `The converters and ${beside.join(', ')} draw`
      : 'The converters draw'
    warnings.push({
      id: `${source.ownedSupply.itemId}:source-undersized`,
      severity: 'warning',
      title: source.ownedSupply.title,
      detail: `${loads} up to ${formatRuleCurrent(sourceDrawMa)} from ${source.ownedSupply.title}, which is rated ${formatRuleCurrent(source.ownedSupply.ratedCurrentMa)}. Use a ${source.voltage} V ${formatRuleCurrent(recommendedSupplyCurrentMaForSource(sourceDrawMa))} supply, or lower the power cap so the LEDs stay inside it.`,
    })
  }

  if (!batterySource) {
    warnings.push(...pdTriggerWarnings(
      manifest,
      (totals?.source?.designCurrentMa ?? 0) || (controllerSupply?.inputCurrentMa ?? 0),
    ))
  }

  const batteryResult = planBattery(manifest, totals, controllerSupply, outputPlans)
  blockers.push(...batteryResult.blockers)
  warnings.push(...batteryResult.warnings)
  // A protected switch's load against its limit (build/power/protectedSwitchPlan.ts).
  const protectedSwitchResult = planProtectedSwitches(manifest)
  blockers.push(...protectedSwitchResult.blockers)
  warnings.push(...protectedSwitchResult.warnings)
  // A plain LED strip on a Power Switch against its board, and its own supply (build/power/pwmLoadPlan.ts).
  const pwmLoadResult = planPwmLoads(manifest)
  blockers.push(...pwmLoadResult.blockers)
  warnings.push(...pwmLoadResult.warnings)

  // The AC side: switched supply banks and their breakers (mainsBanks.ts).
  const mains = manifest.mains
  for (const issue of mains?.issues ?? []) {
    const planIssue: ElectricalPlanIssue = { id: issue.id, severity: issue.severity, title: issue.title, detail: `${issue.message} ${issue.fix}` }
    ;(issue.severity === 'blocking' ? blockers : warnings).push(planIssue)
  }

  const unresolved = outputPlans.flatMap((output) => [
    ...output.injections.flatMap((injection) => [
      injection.conductor ? undefined : `${output.title} ${injection.role} feed: no reviewed conductor size meets the generated branch load.`,
      injection.fuse.unresolvedReason ? `${output.title} ${injection.role} feed: ${injection.fuse.unresolvedReason}` : undefined,
    ]),
  ].filter((entry): entry is string => !!entry))
  for (const supply of totals?.supplies ?? []) {
    const zone = supply.id.replace('supply-', 'PSU zone ')
    if (!supply.trunk.conductor) unresolved.push(`${zone} trunk: no reviewed conductor carries the zone's main fuse.`)
    else if (supply.trunk.mainFuse.unresolvedReason) unresolved.push(`${zone} main fuse: ${supply.trunk.mainFuse.unresolvedReason}`)
    if (supply.converter && !supply.converter.inputConductor) {
      unresolved.push(`${zone} converter input: no reviewed conductor carries its source-side fuse.`)
    } else if (supply.converter?.inputFuse.unresolvedReason) {
      unresolved.push(`${zone} converter input fuse: ${supply.converter.inputFuse.unresolvedReason}`)
    }
  }
  const customPower = exactBoard?.custom ? customControllerPower(exactBoard) : undefined
  if (customPower?.unresolved) unresolved.push(customPower.unresolved)
  const boardPower = customPower ?? (exactBoard?.hasUsb === false ? powerPinControllerPower(exactBoard) : undefined)
  const status: ElectricalPlanSummary['status'] = blockers.length > 0 ? 'blocked' : 'calculated'
  const powerReadyPasses = blockers.length === 0 && unresolved.length === 0
  const exactBoardMissing = blockers.some((issue) => issue.id === EXACT_BOARD_ISSUE_ID)
  const problemCount = planProblems({ blockers }).length
  const requirementsCalculatedText = exactBoardMissing
    ? 'waiting for exact-board confirmation'
    : `generated from graph with ${ELECTRICAL_RULESET_VERSION}`
  const powerReadyText = exactBoardMissing
    ? 'waiting for exact-board confirmation'
    : problemCount > 0
      ? `blocked by ${problemCount} power-plan problem${problemCount === 1 ? '' : 's'} listed under Fix before building`
      : powerReadyPasses
        ? 'recommended supply, protection, distribution, and branch wiring generated'
        : 'generated plan contains an unsupported electrical route'

  // The LED rails the zones make, lowest first: what the capacitors and the
  // level shifter's supply are chosen from.
  const railVoltages = [...new Set((totals?.supplies ?? []).map((supply) => supply.voltage))].sort((a, b) => a - b)
  const highRails = railVoltages.filter((volts) => volts > 5.5)
  const highRailText = highRails.map((volts) => `${volts} V`).join(' or ')
  // A 5 V-logic board has no level shifter: its outputs say so in `dataLine` (hardwareManifest.ts).
  const levelShifted = !outputItems.some((item) => item.facts.dataLine !== undefined)
  const clockedOutputs = outputItems.filter((item) => ledClockPin(item) !== undefined)
  const ledLineText = clockedOutputs.length > 0 ? 'LED data line and each LED clock line' : 'LED data route'
  const batteryProtection = batteryResult.battery?.protection
  const batteryOutput = batteryResult.battery?.output
  const batteryProtectedNegative = batteryProtection?.spec.protection
    ? protectionPads(
      batteryProtection.spec.protection.powerTerminals,
      batteryOutput && batteryOutput.itemId === batteryProtection.itemId ? batteryOutput.spec.output?.terminals ?? [] : [],
    ).protectedNegative ?? 'P-'
    : 'P-'
  // The converters the zones are made from: every one on the bench before any
  // output exists, so the advice is there while the build is laid out.
  const zoneConverters = outputPlans.length > 0
    ? railConverters.filter((converter) => [...outputConverters.values()].includes(converter))
    : railConverters
  const recommendations = [
    controllerSupply
      ? `Power the controller from the ${controllerSupply.label} into its ${controllerSupply.powerInPinLabel ?? '5 V input'} pin; do not route LED load through the controller board.`
      : batteryResult.battery?.output
        ? `Power the controller from the ${batteryResult.battery.output.label}'s 5 V output; do not route LED load through the controller board.`
      : boardPower?.recommendation ?? 'Power the controller through its USB-C connector; do not route LED load through the controller board.',
    ...(controllerSupply ? controllerSupplyRecommendations(controllerSupply, exactBoard?.hasUsb !== false) : []),
    ...zoneConverters.flatMap((converter) => [
      `Use one ${converter.module.label} per ${converter.module.spec.outputSetV} V distribution zone; never parallel converter outputs.`,
      `At ${ENCLOSURE_AMBIENT_C} °C, plan each ${converter.module.label} for no more than ${formatRuleCurrent(converter.deratedCurrentMa)} continuous output.`,
    ]),
    ...(zoneConverters.some((converter) => converter.module.spec.isolated)
      ? [batterySource
          ? 'Bond each isolated converter output -V to common ground at its fuse block. Bond FG to a metal enclosure; battery power has no protective earth.'
          : 'Bond every isolated converter output -V to the common ground at its fuse-block distribution point; connect FG to protective earth or the metal enclosure.']
      : []),
    ...(zoneConverters.some((converter) => !converter.module.spec.isolated)
      ? [batterySource
          ? `Connect every converter input and output negative to the protected ${batteryProtectedNegative} common-negative net.`
          : 'Join each converter IN- and OUT- to the supply negative and the common LED ground.']
      : []),
    ...zoneConverters.map((converter) =>
      `Set each ${zoneConverters.length > 1 ? converter.module.label : 'converter'} to ${converter.module.spec.outputSetV} V with a meter before connecting LEDs, and keep its perforated case uncovered with airflow.`),
    ...(levelShifted ? [
      'Join controller, microphone, level shifter, supply, and LED grounds at the common distribution ground.',
      `Use one level-shifter channel and one 330 ohm series resistor for each ${ledLineText}.`,
    ] : [
      'Join controller, microphone, supply, and LED grounds at the common distribution ground.',
      `Use one 330 ohm series resistor for each ${ledLineText}. The controller's 5 V pins drive the LED ${clockedOutputs.length > 0 ? 'lines' : 'data'} directly, with no level shifter.`,
    ]),
    ...railVoltages.map((volts) => {
      const capacitor = injectionCapacitorFor(volts)
      return capacitor
        ? `Install one good-quality, correctly polarized ${capacitor.rating.replace('µ', 'u')} low-ESR electrolytic capacitor across ${railNetLabel(volts)} and GND after every branch fuse${railVoltages.length > 1 ? ` on the ${volts} V zones` : ''}, before the feed or power-injection connection.`
        : `No reviewed bulk capacitor is rated for the ${volts} V rail; choose a 1000 uF low-ESR electrolytic rated for at least twice that voltage.`
    }),
    ...(highRails.length > 0 ? [
      ...(levelShifted ? [`Power the level shifter from a 5 V rail (the controller's 5 V pin, or a 5 V zone), never from the ${highRailText} LED rail: its supply is 5 V logic. The LED data line stays 5 V logic on a ${highRailText} strip.`] : []),
      ...(!controllerSupply && !batteryResult.battery?.output && exactBoard?.custom == null
        ? [`Power the controller over USB, or from the ${highRailText} supply through a buck converter set to 5 V (Power Conversion on the Hardware shelf). Never connect ${highRailText} to the controller's 5 V or VIN pin.`]
        : []),
    ] : []),
    "Fit each supply's main fuse on its positive lead, as close to the supply terminal as the fuse holder allows, before the trunk reaches the fuse block.",
    'Reducing global brightness lowers operating power without changing the worst-case wiring recommendation.',
    'Trunks, fuses and branch wiring are sized for the most current that can flow: the full-white load, or the rating of your own supply when that is lower. A FastLED current limit lowers running power and heat; it never sizes hardware.',
    ...batteryResult.recommendations,
    ...protectedSwitchResult.recommendations,
    ...pwmLoadResult.recommendations,
    ...buttonLampRecommendations(manifest.items),
    ...(mains?.recommendations ?? []),
  ]
  for (const output of outputPlans) {
    const item = outputItems.find((candidate) => candidate.id === output.itemId)
    const ledsPerPixel = Number(item?.facts.ledsPerPixel ?? 1)
    recommendations.push(
      `${output.title}: provide ${output.recommendedFeedCount} fused power feeds, no more than about ${output.pixelsPerFeed} pixels per feed${ledsPerPixel > 1 ? ` (each pixel is a ${ledsPerPixel}-LED segment drawing ${output.currentPerLedMa} mA at full white)` : ''}.`,
    )
    if (item && ledClockPin(item)) {
      recommendations.push(
        `${output.title}: data goes to DI and clock to CI at the strip's input end; the order of the pads varies between makers, so follow the strip's own print. Run the two wires side by side, short and equal in length. If the far LEDs flicker, lower Data Rate.`,
      )
    }
    const backup = backupDataInput(item?.facts.chipset)
    if (backup) {
      recommendations.push(
        `${output.title}: the data goes to DI. Tie ${backup}, the backup data input, to GND at the strip's first pixel; left floating it can pick up noise.`,
      )
    }
    if (output.operatingCurrentCapMa != null) {
      recommendations.push(
        `${output.title}: configured ${formatRuleCurrent(output.operatingCurrentCapMa)} software limit; the limit does not size the hardware.`,
      )
    }
    if (output.conductor && output.connectorMinimumMa && output.fuse.ratingMa) {
      recommendations.push(
        `${output.title}: feed sizes vary by location; use the per-feed conductor, connector, and fuse ratings shown in the connection plan.`,
      )
    }
  }

  const assumptionsUsed = [
    "Full-white load per LED follows its chipset (60 mA for a 5 V RGB LED, 25 mA for a 12 V WS2815 pixel, 60 mA for a 12 V WS2811 pixel of three LEDs) or a named product's own datasheet maximum. Wiring and protection carry that load, or the rating of the supply or current-limited converter feeding it when that is lower; a configured firmware cap does not reduce any recommendation.",
    `${DEFAULT_LED_DENSITY_PER_METER} LEDs/m is assumed when an output names no LED product; ${DEFAULT_FEED_CABLE_LENGTH_MM} mm one-way copper feeds are used throughout.`,
    `Start and end feeds are limited to ${formatRuleCurrent(MAX_END_FEED_CURRENT_MA)}; centre feeds may carry up to ${formatRuleCurrent(MAX_CENTER_FEED_CURRENT_MA)} before splitting in both directions.`,
    zoneConverters.length > 0
      ? `Supply groups are packed from uncapped full-white loads into ${zoneConverters.map((converter) => converter.module.label).join(' and ')} converters at ${ENCLOSURE_AMBIENT_C} °C with ${DEFAULT_SUPPLY_HEADROOM_PERCENT}% headroom; a feed larger than one zone is split across isolated converters, and separate converter outputs must not be paralleled.`
      : `Supply groups are packed from uncapped full-white loads, up to approximately ${formatRuleCurrent(MAX_RECOMMENDED_SUPPLY_CURRENT_MA)} continuous each; a supply you entered is one zone whatever it carries; positive rails from separate PSU zones must not be paralleled.`,
    `Supply sizing targets ${DEFAULT_SUPPLY_HEADROOM_PERCENT}% headroom, then rounds up to whole-amp sizes up to 10 A and 10 A sizes above that.`,
    `Branch conductor voltage drop is limited to ${DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT}% of the rail (${(railVoltages.length > 0 ? railVoltages : [5]).map((volts) => `${(volts * DEFAULT_ALLOWED_VOLTAGE_DROP_PERCENT) / 100} V at ${volts} V`).join(', ')}) over the complete ${DEFAULT_FEED_CABLE_LENGTH_MM} mm one-way feed circuit.`,
    `Each supply's trunk to its fuse block is ${DEFAULT_TRUNK_LENGTH_MM} mm one way, sized for the uncapped sum of its branches (or the supply's rating when lower) and a further ${MAX_TRUNK_VOLTAGE_DROP_V} V of drop.`,
    'Conductor ampacities are NFPA 70 (2023) Table 310.16, 90 C copper, 30 C ambient.',
    `The default power cap is ${Math.round(SUPPLY_CAP_FRACTION * 100)}% of your supplies' combined rating less the controller's own draw, taken as ${CONTROLLER_DRAW_MA[manifest.targetFamily]} mA for ${manifest.targetFamily === 'unknown' ? 'an unknown board' : `the ${manifest.targetFamily} family`} with any radio running; displays, amplifiers and other modules on the same rail are separate loads.`,
    ...(mains?.assumptions ?? []),
  ]

  for (const trigger of manifest.primaryItems.filter((item) => item.kind === 'pd-trigger' && item.supported)) {
    recommendations.push(
      `Set the ${trigger.title} to ${String(trigger.facts.requestedVoltage)} V with its button or solder pads before connecting anything: its output is at that voltage as soon as the charger is plugged in, and the charger must support USB PD. Check the polarity on its silkscreen.`,
    )
  }

  if (exactBoard?.confidence === 'pinout-verified' && !controllerSupply) {
    warnings.push({
      id: 'board-power-confidence',
      severity: 'warning',
      title: exactBoard.label,
      detail: 'Use USB-C for the controller and keep external LED power off the board because this profile has a verified pinout but an unverified onboard power path.',
    })
  }

  return {
    status,
    requirementsCalculatedText,
    powerReadyText,
    powerReadyPasses,
    blockers,
    warnings,
    outputs: outputPlans,
    totals,
    battery: batteryResult.battery,
    ...(mains && mains.banks.length + mains.coils.length > 0 ? { mains } : {}),
    controllerPowerPath: !exactBoard
      ? undefined
      : controllerSupply
        ? `${controllerSupply.label}, ${planSourceLabel(controllerSupply.source)} to ${controllerSupply.outputVoltage} V, into the board's ${controllerSupply.powerInPinLabel ?? '5 V input'} pin`
        : batteryResult.battery?.output
          ? `${batteryResult.battery.output.label} 5 V output from the battery pack`
        : boardPower?.path ?? 'USB-C power (controller only)',
    controllerSupply,
    recommendations,
    unresolved,
    assumptionsUsed,
    ruleSetVersion: ELECTRICAL_RULESET_VERSION,
  }
}
