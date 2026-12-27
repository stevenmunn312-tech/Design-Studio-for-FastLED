// The LED rail an output runs on against what feeds it, for every LED output and Stereo VU Meter,
// a named product or Custom. LEDs on the wrong rail do not light (12 V strip on
// 5 V) or are damaged (5 V strip on 12 V), so both are errors (tone:
// docs/development/patterns/validation-and-deploy.md). The electrical plan
// blocks the same builds; these cards say it where the user is editing.

import type { StudioNode } from '../state/graphStore'
import { powerSupplies, powerSupplyName, powerSupplyRating, supplyForLoad } from '../state/peripherals/powerSupply'
import { DEFAULT_SOURCE_VOLTAGE, converterRoleFor, powerConverterModuleFor } from '../state/peripherals/powerConverter'
import { converterSourceFor } from '../state/peripherals/pdTrigger'
import { supplyFeedsRail } from '../build/power/ledRail'
import { railConverterFor } from '../build/power/ledRailSource'
import { ledProductOf } from '../state/output/ledProduct'
import { ledSupplyVolts } from '../build/controllerSettings'
import type { GraphDiagnostic } from './validateGraph'

function volts(value: number): string {
  return `${Number(value.toFixed(2))} V`
}

/** What a mismatch does to the LEDs, in the direction it runs. */
function consequence(needed: number, given: number): string {
  return needed > given ? 'The LEDs will not light.' : 'That voltage can damage the LEDs.'
}

/**
 * The converters on the bench that make an LED rail, with the voltage they
 * make and the source they take: a single PD trigger's, else the typed one, as
 * the manifest reads it. A controller buck (an LM2596 powering the board)
 * makes no LED rail.
 */
function ledRailConverters(nodes: readonly StudioNode[]): Array<{ node: StudioNode; label: string; outputV: number; sourceV: number }> {
  const upstream = converterSourceFor(nodes)
  return nodes.flatMap((node) => {
    if (node.data.nodeType !== 'PowerConverter') return []
    const props = node.data.properties as Record<string, unknown>
    const module = powerConverterModuleFor(props.partId)
    if (!module || converterRoleFor(module.spec, props.feeds) !== 'led-rail') return []
    const sourceV = upstream.kind === 'pd-trigger' ? upstream.voltage : Number(props.sourceVoltage ?? DEFAULT_SOURCE_VOLTAGE)
    return [{ node, label: module.label, outputV: module.spec.outputSetV, sourceV }]
  })
}

function railList(converters: ReadonlyArray<{ outputV: number }>, join: string): string {
  return [...new Set(converters.map((converter) => volts(converter.outputV)))].join(join)
}

/** The rail diagnostics for one LED load (an LED output or a Stereo VU Meter), given every node. */
export function ledRailDiagnostics(
  node: StudioNode,
  nodes: readonly StudioNode[],
  label: string,
): GraphDiagnostic[] {
  const props = node.data.properties as Record<string, unknown>
  const needed = ledSupplyVolts(props.chipset ?? 'WS2812B', props.partId, props.supplyVolts)
  // A product says what it is; a Custom output is its chipset.
  const name = ledProductOf(props)?.label ?? `${label} (${String(props.chipset ?? 'WS2812B')})`
  const base = { nodeIds: [node.id], nodeLabel: label }

  // A rail converter that makes this output's voltage makes its rail, and the
  // user's supply then sits upstream of it. Without one the output runs from
  // its own supply directly (build/power/ledRailSource.ts).
  const converters = ledRailConverters(nodes)
  const supply = powerSupplies(nodes).length > 0 ? supplyForLoad(nodes, props) : undefined
  const rating = supply ? powerSupplyRating(supply.data.properties as Record<string, unknown>) : undefined
  const battery = nodes.some((candidate) => candidate.data.nodeType === 'BatteryPack')
  if (railConverterFor(needed, converters, battery ? undefined : rating?.voltage)) return []

  // A battery build has no supply to run from directly: only a converter
  // making this voltage would light these LEDs.
  if (converters.length > 0 && battery) {
    const nearest = converters[0]
    return [{
      ...base,
      id: `${node.id}-led-rail-converter`, severity: 'error', category: 'power',
      title: `${name} cannot run from the ${nearest.label}`,
      message: `${name} needs ${volts(needed)}, and the converters on the battery make ${railList(converters, ' and ')}. ${consequence(needed, nearest.outputV)}`,
      fix: `Add a converter that makes ${volts(needed)}, or choose LEDs made for ${railList(converters, ' or ')}.`,
    }]
  }

  if (!supply || !rating) return []
  if (supplyFeedsRail(rating.voltage, needed)) return []
  const supplyName = powerSupplyName(nodes, supply)
  // The user may have meant a converter to make this rail: say which rails
  // the converters do make.
  if (converters.length > 0) {
    return [{
      ...base,
      id: `${node.id}-led-rail-converter`, severity: 'error', category: 'power',
      title: `${name} cannot run from ${supplyName}`,
      message: `${name} needs ${volts(needed)}. ${supplyName} is a ${volts(rating.voltage)} supply, and the converters on the bench make ${railList(converters, ' and ')}. ${consequence(needed, rating.voltage)}`,
      fix: `Power ${label} from a ${volts(needed)} supply under Powered by, add a converter that makes ${volts(needed)}, or choose LEDs made for ${railList(converters, ' or ')}.`,
      propertyKey: 'poweredBy',
    }]
  }
  return [{
    ...base,
    id: `${node.id}-led-supply-voltage`, severity: 'error', category: 'power',
    title: `${name} cannot run from ${supplyName}`,
    message: `${name} ${needed > rating.voltage ? 'needs' : 'runs from'} ${volts(needed)}, and ${supplyName} is a ${volts(rating.voltage)} supply. ${consequence(needed, rating.voltage)}`,
    fix: `Power ${label} from a ${volts(needed)} supply: change the supply's voltage, or choose another under Powered by.`,
    propertyKey: 'poweredBy',
  }]
}
