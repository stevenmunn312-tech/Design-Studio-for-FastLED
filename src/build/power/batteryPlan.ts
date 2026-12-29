import type { HardwareManifest, HardwareManifestItem } from '../hardwareManifest'
import { formatCurrentMa } from './powerFormat'
import { partById, type PartBatteryModuleSpec } from '../parts/partCatalogue'
import {
  batteryCellSpec,
  batteryModuleSpecFor,
  BATTERY_MODULE_CHARGE_ONLY,
  packFacts,
  packWindow,
  protectionPads,
  prospectiveShortCircuitA,
  type BatteryPackFacts,
  type BatterySourceWindow,
} from '../../state/peripherals/battery'
import { recommendConductor, recommendFuse, recommendFuseClass, standardFuseRatingFor, type ConductorRecommendation, type FuseClassRule, type FuseRecommendation } from './electricalRules'
import type { ElectricalPlanIssue, ElectricalPlanTotals, ControllerSupplyPlan, OutputElectricalPlan } from './electricalPlan'
import { sourceWindowIssues, type PlanSource } from './planSource'
import { converterRoles, powerConverterModules } from '../../state/peripherals/powerConverter'

export interface BatteryPlanModule {
  itemId: string
  partId: string
  label: string
  spec: PartBatteryModuleSpec
}

export interface BatteryPlan {
  packItemId: string
  pack: BatteryPackFacts
  modules: BatteryPlanModule[]
  window: BatterySourceWindow
  dischargeDesignCurrentMa: number
  mainFuse: FuseRecommendation
  mainFuseClass?: FuseClassRule
  prospectiveShortCircuitA?: number
  trunkConductor?: ConductorRecommendation
  limitedBy: string
  runtimeHours?: number
  limitedRuntimeHours?: number
  charger?: BatteryPlanModule
  protection?: BatteryPlanModule
  balance?: BatteryPlanModule
  output?: BatteryPlanModule
}

export interface BatteryPlanResult {
  source?: Extract<PlanSource, { kind: 'battery' }>
  battery?: BatteryPlan
  blockers: ElectricalPlanIssue[]
  warnings: ElectricalPlanIssue[]
  recommendations: string[]
}

function modulesFor(manifest: HardwareManifest): BatteryPlanModule[] {
  return manifest.items.flatMap((item) => {
    if (item.kind !== 'battery-module') return []
    const partId = String(item.facts.partId ?? '')
    const spec = batteryModuleSpecFor(partId, item.facts.use)
    return spec ? [{ itemId: item.id, partId, label: item.title, spec }] : []
  })
}

function packItems(manifest: HardwareManifest): HardwareManifestItem[] {
  return manifest.items.filter((item) => item.kind === 'battery-pack')
}

export function batterySourceFor(manifest: HardwareManifest): Extract<PlanSource, { kind: 'battery' }> | undefined {
  const item = packItems(manifest).find((candidate) => candidate.supported)
  if (!item) return undefined
  const pack = packFacts(item.facts.partId, item.facts.series, item.facts.parallel)
  if (!pack) return undefined
  const modules = modulesFor(manifest)
  const protection = modules.find((module) => module.spec.protection)?.spec.protection
  const charger = modules.find((module) => module.spec.charger)?.spec.charger
  const window = packWindow(pack, protection, charger)
  return window ? { kind: 'battery', packItemId: item.id, ...window } : undefined
}

function issue(id: string, severity: 'blocking' | 'warning', title: string, detail: string): ElectricalPlanIssue {
  return { id, severity, title, detail }
}

function formatCurrent(valueMa: number): string {
  return formatCurrentMa(valueMa)
}

export function planBattery(
  manifest: HardwareManifest,
  totals: ElectricalPlanTotals | undefined,
  controllerSupply: ControllerSupplyPlan | undefined,
  outputs: readonly Pick<OutputElectricalPlan, 'nominalVoltage' | 'designCurrentMa' | 'operatingCurrentCapMa'>[],
): BatteryPlanResult {
  const packs = packItems(manifest)
  const modules = modulesFor(manifest)
  const blockers: ElectricalPlanIssue[] = []
  const warnings: ElectricalPlanIssue[] = []
  const recommendations: string[] = []

  if (packs.length > 1) {
    blockers.push(issue('battery-pack-count', 'blocking', 'Battery pack', `${packs.length} battery packs are on the bench. Keep one shared DC source.`))
  }
  if (packs.length === 0) {
    if (modules.length > 0) warnings.push(issue('battery-module-orphan', 'warning', 'Pack electronics', 'Pack electronics are on the bench without a battery pack.'))
    return { blockers, warnings, recommendations }
  }

  const packItem = packs.find((candidate) => candidate.supported)
  if (!packItem) return { blockers, warnings, recommendations }
  const pack = packFacts(packItem.facts.partId, packItem.facts.series, packItem.facts.parallel)
  const cell = batteryCellSpec(packItem.facts.partId)
  if (!pack || !cell) return { blockers, warnings, recommendations }

  const providers = (functionName: keyof Pick<PartBatteryModuleSpec, 'protection' | 'balance' | 'charger' | 'output'>) =>
    modules.filter((module) => Boolean(module.spec[functionName]))
  const duplicateFunctions = (['protection', 'balance', 'charger', 'output'] as const)
    .map((functionName) => ({ functionName, count: providers(functionName).length }))
    .filter(({ count }) => count > 1)
  if (duplicateFunctions.length > 0) {
    blockers.push(issue('battery-function-count', 'blocking', 'Pack electronics', `${duplicateFunctions.map(({ functionName, count }) => `${count} boards provide ${functionName}`).join('; ')}. Keep one provider for each pack function.`))
  }

  const protection = providers('protection')[0]
  const balance = providers('balance')[0]
  const charger = providers('charger')[0]
  const output = providers('output')[0]
  if (!protection) blockers.push(issue('battery-no-protection', 'blocking', 'Battery protection', 'No board protects the pack. Add a protection board matched to its series count and chemistry.'))
  if (protection && (protection.spec.protection?.port !== 'common' || protection.spec.protection?.switchedLine !== 'negative')) {
    blockers.push(issue('battery-protection-unsupported', 'blocking', protection.label, 'Only common-port, negative-switched protection is planned. This board needs a different wiring model.'))
  }
  if (pack.series > 1 && !balance) warnings.push(issue('battery-no-balance', 'warning', 'Cell balancing', `${pack.series} cells are in series, but no board balances them.`))

  for (const module of modules) {
    if (module.spec.series !== pack.series) {
      blockers.push(issue(`battery-${module.partId}-series`, 'blocking', module.label, `${module.spec.series}S board does not match the ${pack.series}S pack.`))
    }
    if (!module.spec.chemistries.includes(cell.chemistry)) {
      blockers.push(issue(`battery-${module.partId}-chemistry`, 'blocking', module.label, `Board does not support ${cell.chemistry} cells.`))
    }
  }

  const window = packWindow(pack, protection?.spec.protection, charger?.spec.charger)!
  const source: Extract<PlanSource, { kind: 'battery' }> = { kind: 'battery', packItemId: packItem.id, ...window }
  if (protection?.spec.protection && protection.spec.protection.overDischargeV < cell.dischargeCutoffV) {
    warnings.push(issue('battery-cutoff-below-cell', 'warning', protection.label, `${protection.spec.protection.overDischargeV} V protection cutoff is below the cell's ${cell.dischargeCutoffV} V rated cutoff.`))
  }

  if (charger?.spec.charger) {
    if (charger.spec.charger.chargeVPerCell > cell.chargeV) {
      blockers.push(issue('battery-charger-voltage', 'blocking', charger.label, `${charger.spec.charger.chargeVPerCell} V/cell charger exceeds the cell's ${cell.chargeV} V charge limit.`))
    }
    const chargeLimit = Math.min(pack.maxChargeMa, protection?.spec.protection?.continuousChargeMa ?? Number.POSITIVE_INFINITY)
    if (charger.spec.charger.maxChargeMa > chargeLimit) {
      blockers.push(issue('battery-charge-current', 'blocking', charger.label, `${formatCurrent(charger.spec.charger.maxChargeMa)} charge current exceeds the ${formatCurrent(chargeLimit)} protected pack limit.`))
    }
  }
  if (protection?.spec.protection && !protection.spec.protection.temperatureSensor) {
    warnings.push(issue('battery-charge-temperature', 'warning', protection.label, 'Protection board has no temperature sensor. Charge only within the cell temperature range.'))
  }

  const hasLedLoad = (totals?.designCurrentMa ?? 0) > 0
  const hasRail = Boolean(output || manifest.primaryItems.some((item) => item.kind === 'power-converter' && item.facts.role === 'led-rail'))
  if (hasLedLoad && !hasRail) blockers.push(issue('battery-led-without-rail', 'blocking', 'LED rail', 'Battery pack and LED outputs need a 5 V rail converter or a board with a 5 V output.'))
  if (!controllerSupply && !output) {
    // Name the converters that can feed the controller from this pack, so
    // the warning says what to add rather than only what is missing.
    const fitting = powerConverterModules()
      .filter((candidate) => converterRoles(candidate.spec).includes('controller')
        && !sourceWindowIssues(candidate.partId, candidate.label, candidate.spec, source).some((entry) => entry.severity === 'blocking'))
      .map((candidate) => candidate.label)
    warnings.push(issue('battery-controller-usb', 'warning', 'Controller power', `Battery is present, but no battery-fed controller converter or module output is on the bench. Controller remains on USB.${fitting.length > 0 ? ` To run it from this pack, add a ${fitting.join(' or ')} set to feed the controller.` : ''}`))
  }
  if (!hasLedLoad && !controllerSupply) warnings.push(issue('battery-no-load', 'warning', 'Battery load', 'Battery pack is present, but no planned load draws from it.'))
  if (manifest.primaryItems.some((item) => item.kind === 'pd-trigger')) warnings.push(issue('pd-trigger-battery', 'warning', 'Power source', 'USB-C PD trigger and battery pack are both present. Battery pack is used as the DC source.'))

  const dischargeDesignCurrentMa = (totals?.supplies ?? []).reduce((sum, supply) => sum + (supply.converter?.inputCurrentMa ?? 0), 0)
    + (controllerSupply?.inputCurrentMa ?? 0)
  // The charger taps +BATT, on the load side of the main fuse, so charge current flows back through it.
  const fuseDesignCurrentMa = Math.max(dischargeDesignCurrentMa, charger?.spec.charger?.maxChargeMa ?? 0)
  const protectionLimit = protection?.spec.protection?.continuousDischargeMa ?? 0
  const cellLimit = pack.maxContinuousDischargeMa
  const pathLimit = Math.min(protectionLimit || Number.POSITIVE_INFINITY, cellLimit)
  const mainFuseRating = standardFuseRatingFor(fuseDesignCurrentMa)
  const conductor = mainFuseRating ? recommendConductor({
    designCurrentMa: mainFuseRating,
    oneWayLengthMm: 500,
    circuitVoltage: window.minV,
    allowedVoltageDropPercent: 5,
    material: 'copper',
    ambientC: 30,
    bundledCircuits: 1,
  }) : undefined
  const mainFuse = conductor
    ? recommendFuse(fuseDesignCurrentMa, conductor.deratedAmpacityMa, pathLimit)
    : { minimumLoadRatingMa: Math.ceil(fuseDesignCurrentMa / 0.75), maximumProtectiveRatingMa: pathLimit, unresolvedReason: 'No reviewed conductor carries the battery main fuse.' }
  if (fuseDesignCurrentMa > 0 && !mainFuse.ratingMa) {
    blockers.push(issue('battery-main-fuse', 'blocking', 'Battery main fuse', mainFuse.unresolvedReason ?? 'No standard fuse fits the protected pack path.'))
  }
  const prospectiveCurrentA = prospectiveShortCircuitA(pack)
  const mainFuseClass = mainFuse.ratingMa && prospectiveCurrentA
    ? recommendFuseClass(mainFuse.ratingMa, window.ceilingV, prospectiveCurrentA)
    : undefined
  if (mainFuse.ratingMa && prospectiveCurrentA && !mainFuseClass) {
    blockers.push(issue('battery-fuse-interrupt', 'blocking', 'Battery main fuse', `No reviewed fuse class covers a ${formatCurrent(mainFuse.ratingMa)} fuse at ${window.ceilingV} V DC with at least ${prospectiveCurrentA} A interrupting capacity.`))
  }
  if (mainFuse.ratingMa && !prospectiveCurrentA) {
    warnings.push(issue('battery-fuse-interrupt-unknown', 'warning', 'Battery main fuse', `The battery cell's catalogue entry has no usable internal resistance, so the fuse interrupt rating was not checked against the pack's prospective short-circuit current.`))
  }

  const converterEfficiencies = (totals?.supplies ?? []).map((supply) => {
    const partId = supply.converter?.partId
    return partId ? partById(partId)?.powerConverter?.typicalEfficiency : undefined
  }).filter((value): value is number => typeof value === 'number')
  const efficiency = converterEfficiencies.length > 0 ? Math.min(...converterEfficiencies) : output?.spec.output?.typicalEfficiency
  // Power is summed output by output: an amp at 12 V is not an amp at 5 V.
  const fullWhiteOutputW = outputs.reduce((sum, led) => sum + (led.designCurrentMa / 1000) * led.nominalVoltage, 0)
  const runtimeHours = fullWhiteOutputW > 0 && efficiency
    ? Number((pack.energyWh / (fullWhiteOutputW / efficiency)).toFixed(2))
    : undefined
  const limitedOutputW = outputs.reduce((sum, led) => sum + ((led.operatingCurrentCapMa ?? 0) / 1000) * led.nominalVoltage, 0)
  const limitedRuntimeHours = limitedOutputW > 0 && efficiency
    ? Number((pack.energyWh / (limitedOutputW / efficiency)).toFixed(2))
    : undefined
  if (runtimeHours !== undefined && runtimeHours < 2) {
    warnings.push(issue('battery-discharge-rate', 'warning', 'Battery runtime', `Full white empties the rated pack in at most about ${runtimeHours} h. Use enough capacity for at least 2 h.`))
  }

  const outputTerminals = output && protection && output.itemId === protection.itemId
    ? output.spec.output?.terminals ?? []
    : []
  const pads = protection?.spec.protection
    ? protectionPads(protection.spec.protection.powerTerminals, outputTerminals)
    : undefined
  const cellPositive = pads?.cellPositive ?? 'B+'
  const cellNegative = pads?.cellNegative ?? 'B-'
  const protectedPositive = pads?.protectedPositive ?? cellPositive
  const protectedNegative = pads?.protectedNegative ?? 'P-'
  recommendations.push(
    protectedPositive === cellPositive
      ? `Put the battery main fuse on ${cellPositive} as close to the cells as the holder allows.`
      : `Land pack B+ on ${cellPositive}. Put the battery main fuse on ${protectedPositive}, then run it to the +BATT bus.`,
    `Use protection ${protectedNegative} as the one 0 V net. Nothing except the protection board and its B0 sense lead may touch ${cellNegative}.`,
  )
  if (pack.series > 1) recommendations.push('Connect balance leads in the board\'s printed B0-to-BS order, verify each step with a meter, then plug in the harness last.')
  const chargerSpec = charger?.spec.charger
  if (chargerSpec?.inputProtocols.includes('USB-C')) recommendations.push(`Use a USB-C PD charger rated at least ${chargerSpec.inputMaxW} W${chargerSpec.inputMaxW >= 100 ? ' and a 5 A e-marked cable' : ''}.`)
  const chargesOnly = charger && manifest.items.some((item) => item.id === charger.itemId && item.facts.use === BATTERY_MODULE_CHARGE_ONLY)
  if (chargesOnly && chargerSpec) {
    recommendations.push(`${charger.label} only charges: connect its ${chargerSpec.batteryTerminals[0]} to +BATT and its ${chargerSpec.batteryTerminals[1]} to protection ${protectedNegative}, and leave its own protected output pads unconnected.`)
  }
  if (chargerSpec?.bidirectional) recommendations.push(`${charger.label}'s USB-C port can discharge the pack; do not use that path for the LED load.`)
  if (balance?.spec.balance?.standbyMa) recommendations.push(`${balance.label} draws about ${balance.spec.balance.standbyMa} mA on standby; include that drain in storage plans.`)
  if (dischargeDesignCurrentMa > 30000) recommendations.push('Pack current exceeds 30 A. Have a professional with high-power, low-voltage experience check the build.')
  if (runtimeHours !== undefined) recommendations.push(`Full-white runtime is at most about ${runtimeHours} h from rated cell energy.${limitedRuntimeHours !== undefined ? ` Configured running limit gives about ${limitedRuntimeHours} h.` : ''}`)

  return {
    source,
    battery: {
      packItemId: packItem.id,
      pack,
      modules,
      window,
      dischargeDesignCurrentMa,
      mainFuse,
      mainFuseClass,
      prospectiveShortCircuitA: prospectiveCurrentA,
      trunkConductor: conductor,
      limitedBy: protectionLimit <= cellLimit && protection ? protection.label : `${pack.parallel} parallel cell${pack.parallel === 1 ? '' : 's'}`,
      runtimeHours,
      limitedRuntimeHours,
      charger,
      protection,
      balance,
      output,
    },
    blockers,
    warnings,
    recommendations,
  }
}
