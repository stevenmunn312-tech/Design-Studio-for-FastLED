/*
 * Which outputs drive LEDs, how many, and the supply current they can draw.
 * Split from validateGraph.ts, which still exports all of it.
 */
import type { StudioNode } from '../state/graphStore'
import { outputLedTotal } from '../state/output/ledOutputForm'
import { recommendedSupplyCurrentMa } from '../build/power/powerSupplySizing'
import {
  boardFamily,
  defaultPowerCapMa,
  ledLoads,
  supplyCoverage,
  supplySegments,
  type SupplyCoverage,
} from '../build/power/powerCap'
import type { BuildTargetFamily } from '../build/buildProfile'
import { controllerSettings } from '../build/controllerSettings'

export interface PowerEstimate {
  ledCount: number
  /** Worst-case draw if every LED shows full-white at once, in mA. */
  worstCaseMa: number
  /** `volts`/`milliamps` × configured cap, or null when `powerLimit` is off. */
  configuredMa: number | null
  /** Worst-case draw rounded up to a sane PSU-shopping figure. */
  recommendedMa: number
  /** Standard continuous supply size at the LEDs' voltage, including electrical-plan headroom. */
  requiredSupplyMa: number
  requiredSupplyWattage: number
  /** The LEDs' supply voltage, derived from their chipset. */
  supplyVolts: number
  /** The board family whose controller draw the supply figures subtract. */
  family: BuildTargetFamily
  /** What the user's own supplies allow, or null when none feeds the LEDs. */
  supply: SupplyCoverage | null
  /** The cap ticking the Board sets: from the supply when there is one, else the full-white figure. */
  defaultCapMa: number
  /** True once a configured cap exists and falls short of a sane safety margin
   *  below worst case (see `POWER_CAP_MIN_COVERAGE`) — not simply "any cap
   *  below the theoretical full-white max", since FastLED's power capping is
   *  designed to auto-dim in that everyday case and a cap can never clear a
   *  100%-of-worst-case bar without being pointless. */
  exceedsConfigured: boolean
}

// A configured power cap almost never needs to cover a full-white-everywhere
// moment — that's the scenario FastLED's power capping exists to auto-dim
// gracefully, and real patterns rarely hit it. A cap at or above this fraction
// of the theoretical worst case is treated as a deliberate, adequate safety
// margin rather than a misconfiguration to keep flagging.
const POWER_CAP_MIN_COVERAGE = 2 / 3

/** Nodes that drive physical LEDs, in every form. */
export function ledDrivingOutputs(nodes: StudioNode[]): StudioNode[] {
  return nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
}

/** LEDs on one output: a panel's grid, or a chain's length. Every estimate that
 *  costs LEDs — power draw, firmware RAM — counts through here, so a string or
 *  a ring can never be silently priced at zero the way it was while only a
 *  width x height grid was understood. */
export function outputLedCount(node: StudioNode): number {
  return outputLedTotal(node.data.properties as Record<string, unknown>)
}

export function estimatePowerLoad(nodes: StudioNode[], fqbn?: string): PowerEstimate | null {
  // Every LED output and enabled Stereo VU Meter (two physical runs). A VU
  // fixture alone is still real load: omitting it made Board claim no supply
  // was needed for the exact standalone topology the generator supports.
  const loads = ledLoads(nodes)
  if (loads.length === 0) return null
  const ledCount = loads.reduce((sum, load) => sum + load.leds, 0)
  const controller = controllerSettings(nodes)
  // Each load draws at its own chipset's voltage (the figure the Build
  // Diagram's electrical plan uses too). The supply, cap and warnings work in
  // one voltage, the controller's, so mixed rails are summed as power and
  // read back as current at that voltage.
  const worstCaseMa = loads.reduce((sum, load) => sum + load.fullWhiteMw, 0) / controller.volts
  const configuredMa = controller.powerLimit ? controller.milliamps : null
  const recommendedMa = Math.ceil(worstCaseMa / 100) * 100
  // The supply to buy is sized for the uncapped full-white load, never from
  // the firmware cap: a cap that is changed, cleared or never flashed must
  // not overload a supply that was bought for it.
  const requiredSupplyMa = recommendedSupplyCurrentMa(worstCaseMa)
  const family = boardFamily(nodes, fqbn)
  return {
    ledCount,
    worstCaseMa,
    configuredMa,
    recommendedMa,
    requiredSupplyMa,
    requiredSupplyWattage: Number(((requiredSupplyMa / 1000) * controller.volts).toFixed(1)),
    supplyVolts: controller.volts,
    family,
    supply: supplyCoverage(supplySegments(nodes), worstCaseMa, family, controller.volts),
    defaultCapMa: defaultPowerCapMa(nodes, family, recommendedMa),
    exceedsConfigured: configuredMa != null && configuredMa < worstCaseMa * POWER_CAP_MIN_COVERAGE,
  }
}
