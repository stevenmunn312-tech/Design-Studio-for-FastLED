import type { StudioNode } from '../../state/graphStore'
import {
  ADC_EXPANDER_NODE_TYPE, adcConversions, adcExpanderAddress, adcExpanderChip, adcExpanderRailVolts, adcExpanders,
} from '../../state/peripherals/adcExpander'
import {
  GPIO_EXPANDER_NODE_TYPE, expanderPinMasks, gpioExpanderAddress, gpioExpanderChip, gpioExpanders, keypadExpanderId,
} from '../../state/peripherals/gpioExpander'
import {
  i2cMultiplexerAddress, i2cMultiplexerLinks, i2cMultiplexers, muxChannelPath, muxChannelRef, type I2cMuxLink,
} from '../../state/peripherals/i2cMultiplexer'
import { safeId } from '../cppLiterals'
import type { AdcExpanderEmit } from './adcExpanderCpp'
import type { GpioExpanderEmit } from './gpioExpanderCpp'
import { i2cBusSelectCpp } from './i2cMultiplexerCpp'

/*
 * What a sketch emits for the parts other parts are wired through: a GPIO
 * expander, an external ADC and an I2C multiplexer. None of them has ports,
 * so none is reached by walking the graph: each is found in the whole node
 * list and emitted only while a part the sketch keeps is wired to it. The
 * ordinary sketch and the control graph of a show build both ask here, so the
 * two cannot disagree about which provider a sketch carries.
 */

const props = (node: Pick<StudioNode, 'data'>) => node.data.properties as Record<string, unknown>

/**
 * The GPIO expanders a sketch drives: those with a pin taken by one of `kept`,
 * the parts the sketch reads or writes. `nodes` is the whole graph.
 */
export function gpioExpanderEmitsFor(
  nodes: readonly StudioNode[], kept: readonly StudioNode[],
): (GpioExpanderEmit & ProviderOnBus)[] {
  const expanders = gpioExpanders(nodes)
  const users = [...expanders, ...kept.filter((node) => node.data.nodeType !== GPIO_EXPANDER_NODE_TYPE)]
  return expanders.flatMap((expander) => {
    const chip = gpioExpanderChip(props(expander))
    const address = gpioExpanderAddress(props(expander))
    const masks = expanderPinMasks(users, expander.id)
    if (!chip || address === null || (masks.inputMask | masks.outputMask) === 0) return []
    // A keypad the sketch keeps is scanned through this expander.
    const keypad = kept.some((node) => node.data.nodeType === 'KeypadInput' && keypadExpanderId(props(node)) === expander.id)
    return [{ ...onBus(nodes, expander), id: safeId(expander.id), device: chip.device, address, ...masks, ...(keypad ? { keypad } : {}) }]
  })
}

/** The external ADCs a sketch converts: those with a channel taken by one of `kept`. */
export function adcExpanderEmitsFor(
  nodes: readonly StudioNode[], kept: readonly StudioNode[],
): (AdcExpanderEmit & ProviderOnBus)[] {
  const adcs = adcExpanders(nodes)
  const users = [...adcs, ...kept.filter((node) => node.data.nodeType !== ADC_EXPANDER_NODE_TYPE)]
  return adcs.flatMap((adc) => {
    const chip = adcExpanderChip(props(adc))
    const address = adcExpanderAddress(props(adc))
    const railVolts = adcExpanderRailVolts(nodes, adc)
    const conversions = adcConversions(users, adc.id, railVolts)
    if (!chip || address === null || conversions.length === 0) return []
    return [{ ...onBus(nodes, adc), id: safeId(adc.id), device: chip.device, address, railVolts, conversions }]
  })
}

/** A provider the sketch drives, with the multiplexer channel it is behind, if any. */
export interface ProviderOnBus {
  node: StudioNode
  /** Null on the controller's own bus. */
  bus: I2cBusBehind | null
  select?: string
}

function onBus(nodes: readonly StudioNode[], node: StudioNode): ProviderOnBus {
  const bus = i2cBusBehind(nodes, node)
  return { node, bus, ...(bus ? { select: bus.select } : {}) }
}

/** The multiplexer channel a part is behind, as the sketch opens it; null for a part on the controller's own bus. */
export interface I2cBusBehind {
  /** The multiplexer's address, for the helper that opens channels. */
  address: number
  /** `_i2cBus(0x70, 2);` */
  select: string
  /**
   * The multiplexer whose SDA and SCL are the bus's pins: the outermost on
   * the way, which for a multiplexer on the controller's bus is its own.
   */
  multiplexer: StudioNode
  /** Every multiplexer the sketch can address, for its helper (`i2cMultiplexerGlobalsCpp`). */
  links: ReadonlyMap<number, I2cMuxLink>
}

export function i2cBusBehind(nodes: readonly StudioNode[], node: Pick<StudioNode, 'id' | 'data'>): I2cBusBehind | null {
  const bus = muxChannelRef(props(node))
  const muxes = i2cMultiplexers(nodes)
  const own = bus ? muxes.find((entry) => entry.id === bus.part) : undefined
  const address = own ? i2cMultiplexerAddress(props(own)) : null
  if (!bus || !own || address === null) return null
  const outermost = muxChannelPath(nodes, node)?.[0]?.muxId
  const multiplexer = muxes.find((entry) => entry.id === outermost) ?? own
  return { address, select: i2cBusSelectCpp(address, bus.channel), multiplexer, links: i2cMultiplexerLinks(nodes) }
}
