// The LED rail an output runs on against what feeds it, for every LED output,
// a named product or Custom. LEDs on the wrong rail do not light (12 V strip on
// 5 V) or are damaged (5 V strip on 12 V), so both are errors (tone:
// docs/development/patterns/validation-and-deploy.md). The electrical plan
// blocks the same builds; these cards say it where the user is editing.

import type { StudioNode } from '../state/graphStore'
import { powerSupplies, powerSupplyName, powerSupplyRating, supplyForLoad } from '../state/peripherals/powerSupply'
import { converterRoleFor, powerConverterModuleFor } from '../state/peripherals/powerConverter'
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
 * make. A controller buck (an LM2596 powering the board) makes no LED rail.
 */
function ledRailConverters(nodes: readonly StudioNode[]): Array<{ node: StudioNode; label: string; outputV: number }> {
  return nodes.flatMap((node) => {
    if (node.data.nodeType !== 'PowerConverter') return []
    const props = node.data.properties as Record<string, unknown>
    const module = powerConverterModuleFor(props.partId)
    if (!module || converterRoleFor(module.spec, props.feeds) !== 'led-rail') return []
    return [{ node, label: module.label, outputV: module.spec.outputSetV }]
  })
}

/** The rail diagnostics for one LED output node, given every node. */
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

  // A rail converter makes the LED rail itself; the user's supply then sits
  // upstream of it, so the converter's output is what the LEDs meet.
  const converters = ledRailConverters(nodes)
  if (converters.length > 0) {
    const wrong = converters.find((converter) => converter.outputV !== needed)
    if (!wrong) return []
    return [{
      ...base,
      id: `${node.id}-led-rail-converter`, severity: 'error', category: 'power',
      title: `${name} cannot run from the ${wrong.label}`,
      message: `${name} needs ${volts(needed)}, and the ${wrong.label} makes a ${volts(wrong.outputV)} LED rail. ${consequence(needed, wrong.outputV)}`,
      fix: needed > wrong.outputV
        ? `Remove the ${wrong.label} and power ${label} straight from a ${volts(needed)} supply, or choose LEDs made for ${volts(wrong.outputV)}.`
        : `Choose LEDs made for ${volts(wrong.outputV)}, or power ${label} from a ${volts(needed)} rail.`,
    }]
  }

  const supply = powerSupplies(nodes).length > 0 ? supplyForLoad(nodes, props) : undefined
  if (!supply) return []
  const rating = powerSupplyRating(supply.data.properties as Record<string, unknown>)
  if (rating.voltage === needed) return []
  const supplyName = powerSupplyName(nodes, supply)
  return [{
    ...base,
    id: `${node.id}-led-supply-voltage`, severity: 'error', category: 'power',
    title: `${name} cannot run from ${supplyName}`,
    message: `${name} ${needed > rating.voltage ? 'needs' : 'runs from'} ${volts(needed)}, and ${supplyName} is a ${volts(rating.voltage)} supply. ${consequence(needed, rating.voltage)}`,
    fix: `Power ${label} from a ${volts(needed)} supply: change the supply's voltage, or choose another under Powered by.`,
    propertyKey: 'poweredBy',
  }]
}
