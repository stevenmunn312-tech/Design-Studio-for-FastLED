import { NO_PIN } from '../../build/boards/boardGpio'
import { partById, type PartI2cMultiplexerSpec } from '../../build/parts/partCatalogue'
import {
  I2C_MULTIPLEXER_CHIPS, type I2cMultiplexerChip, type I2cMultiplexerDevice,
} from '../../build/parts/manifest/i2cMultiplexerBlock'
import { I2C_BUS_PROPERTY, isPartBusRef, type PartBusRef } from '../../build/parts/partReferences'
import { oledTransportFor } from '../displays/oledSurface'
import type { StudioNode } from '../graphStore'
import { distanceSensorTransport } from './distanceSensor'
import { environmentTransport } from './environmentSensor'
import { lightSensorTransport } from './lightSensor'
import { protectedSwitchSpec } from './powerSwitch'

/**
 * An I2C multiplexer on the board's I2C bus (TCA9548A): a bench part whose
 * channels are separate downstream buses. Two parts that answer on one fixed
 * address (two OLEDs, two laser distance sensors) each go on a channel of
 * their own.
 *
 * A part on a channel names it as `{ part, channel }` in its `i2cBus` property
 * (build/parts/partReferences.ts): `part` is the multiplexer node's id. Its
 * SDA and SCL then go to that channel's pads and not to the controller, so it
 * claims no controller pins; its own `sdaPin` and `sclPin` are kept and not
 * read.
 *
 * The sketch opens one channel at a time across every multiplexer on the bus,
 * before each run of transfers to a part behind one
 * (codegen/peripherals/i2cMultiplexerCpp.ts). A part on the controller's own
 * bus is reachable whichever channel is open, which is why a part behind a
 * multiplexer may not share an address with one in front of it.
 *
 * `MUX_CONSUMERS` lists the parts whose every transfer the sketch can put a
 * channel in front of: the clock module, PWM driver, GPIO expander, external
 * ADC and protected switch among them. Any other part naming a channel is
 * held as it was before multiplexers existed.
 *
 * A multiplexer may itself sit on another's channel. The sketch then opens
 * the outer channel before it tells the inner chip anything, and the bus
 * pins are the outermost multiplexer's (`muxChannelPath`). A multiplexer
 * behind itself, through any number of others, is the `loop` finding, and a
 * part behind a multiplexer that cannot be reached is the `upstream` one.
 * Every multiplexer needs an address of its own, wherever it sits, because
 * the sketch names each chip by its address.
 */
export const I2C_MULTIPLEXER_NODE_TYPE = 'I2cMultiplexer'

/** The part's multiplexer block; null for no part or one this version lacks. */
export function i2cMultiplexerSpec(partId: unknown): PartI2cMultiplexerSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.i2cMultiplexer ?? null : null
}

/** The chip a multiplexer node's part carries, or null when it has none this version drives. */
export function i2cMultiplexerChip(properties: Record<string, unknown>): (I2cMultiplexerChip & { device: I2cMultiplexerDevice }) | null {
  const device = i2cMultiplexerSpec(properties.partId)?.device as I2cMultiplexerDevice | undefined
  const chip = device ? I2C_MULTIPLEXER_CHIPS[device] : undefined
  return chip && device ? { ...chip, device } : null
}

export function formatI2cMultiplexerAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function i2cMultiplexerAddressOptions(partId: unknown): string[] {
  return i2cMultiplexerSpec(partId)?.i2cAddresses.map(formatI2cMultiplexerAddress) ?? []
}

/** The address this node answers on, or null when the part cannot be strapped to it. */
export function i2cMultiplexerAddress(properties: Record<string, unknown>): number | null {
  const spec = i2cMultiplexerSpec(properties.partId)
  if (!spec) return null
  const raw = properties.i2cAddress
  if (raw === undefined || raw === null || raw === '') return spec.defaultI2cAddress
  const text = typeof raw === 'string' ? raw.trim() : ''
  const value = typeof raw === 'number' ? raw
    : /^(?:0x)?[0-9a-f]{2}$/i.test(text) ? Number.parseInt(text, 16) : NaN
  return Number.isInteger(value) && spec.i2cAddresses.includes(value) ? value : null
}

/**
 * The GPIO wired to the board's RESET pad, or null when it is left on No GPIO
 * (`NO_PIN`). The pad is active low and the boards pull it up, so an
 * unwired one never resets the chip.
 */
export function i2cMultiplexerResetPin(properties: Record<string, unknown>): number | null {
  const raw = properties.resetPin
  if (raw === undefined || raw === null || raw === '' || raw === NO_PIN) return null
  const value = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10)
  return Number.isInteger(value) && value >= 0 && value < NO_PIN ? value : null
}

/** The multiplexers in `nodes`. */
export function i2cMultiplexers<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === I2C_MULTIPLEXER_NODE_TYPE)
}

/**
 * The parts a multiplexer channel may carry, and whether this one is on I2C
 * at all. One table, read by the resolver, the validator, the Hardware tab and
 * the sketch. Each is a part the sketch opens the channel for before every
 * transfer: most at the head of their own setup and loop lines, the rest
 * where they talk (`OPENS_OWN_CHANNEL`).
 */
const MUX_CONSUMERS: Readonly<Record<string, (properties: Record<string, unknown>) => boolean>> = {
  InfoDisplay: (properties) => oledTransportFor(partById(String(properties.partId ?? ''))?.display?.interface) === 'i2c',
  EnvironmentInput: (properties) => environmentTransport(properties.partId) === 'i2c',
  LightInput: (properties) => lightSensorTransport(properties.partId) === 'i2c',
  DistanceInput: (properties) => distanceSensorTransport(properties.partId) === 'i2c',
  MotionVectorInput: () => true,
  TouchPadInput: () => true,
  PowerMonitorInput: () => true,
  PwmDriverOutput: () => true,
  GpioExpander: () => true,
  AdcExpander: () => true,
  RtcModule: () => true,
  // A bare MOSFET board has nothing on the bus; a protected switch has its rheostat.
  PowerSwitchOutput: (properties) => protectedSwitchSpec(properties.partId) !== null,
  // Its only transfers are the channel writes, which open the way to it first.
  I2cMultiplexer: () => true,
}

/**
 * The parts whose transfers are not their own loop lines, so each opens its
 * channel where it talks: an expander's poll before the graph and its flush
 * after it, a keypad scan through an expander, an ADC's poll, the clock
 * module's read and set (called from a Clock and from the serial set
 * command), and a protected switch's limit, written once in setup.
 */
const OPENS_OWN_CHANNEL: ReadonlySet<string> = new Set(['GpioExpander', 'AdcExpander', 'RtcModule', 'PowerSwitchOutput', 'I2cMultiplexer'])

/** Whether this part may sit on a multiplexer channel. */
export function mayUseI2cMultiplexer(nodeType: string, properties: Record<string, unknown>): boolean {
  return MUX_CONSUMERS[nodeType]?.(properties) ?? false
}

/** Whether the sketch opens this part's channel at the head of its loop lines (not where the part opens it itself). */
export function opensChannelAtLoopLines(nodeType: string): boolean {
  return !OPENS_OWN_CHANNEL.has(nodeType)
}

/** One part on one channel of one multiplexer. */
export interface MuxChannelUse {
  muxId: string
  channel: number
  nodeId: string
  nodeType: string
}

/** The channel a node names, whether or not it is sound; null for the controller's own bus. */
export function muxChannelRef(properties: Record<string, unknown>): PartBusRef | null {
  const value = properties[I2C_BUS_PROPERTY]
  return isPartBusRef(value) ? value : null
}

/** Every channel the graph's parts name, in graph order, sound or not. */
export function muxChannelUses(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): MuxChannelUse[] {
  const uses: MuxChannelUse[] = []
  for (const node of nodes) {
    const properties = node.data.properties as Record<string, unknown>
    if (!mayUseI2cMultiplexer(node.data.nodeType, properties)) continue
    const ref = muxChannelRef(properties)
    if (ref) uses.push({ muxId: ref.part, channel: ref.channel, nodeId: node.id, nodeType: node.data.nodeType })
  }
  return uses
}

export type MuxChannelIssueId = 'missing' | 'range' | 'loop' | 'upstream'

export interface MuxChannelIssue {
  id: MuxChannelIssueId
  nodeId: string
  muxId: string
  channel: number
}

/**
 * What is wrong with the channels the graph names: a multiplexer that is not
 * there, has no chip this version drives or no address its straps reach; a
 * channel the chip does not have; a multiplexer behind itself (`loop`); and a
 * multiplexer that is itself behind a channel that cannot be opened
 * (`upstream`). Addresses that clash are the validator's finding, with every
 * other I2C address (utils/validateGraph.ts).
 */
export function muxChannelIssues(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): MuxChannelIssue[] {
  const issues: MuxChannelIssue[] = []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const chips = new Map(i2cMultiplexers(nodes).map((node) => {
    const properties = node.data.properties as Record<string, unknown>
    return [node.id, i2cMultiplexerAddress(properties) === null ? null : i2cMultiplexerChip(properties)]
  }))
  const linkFault = (muxId: string, channel: number): 'missing' | 'range' | null => {
    const chip = chips.get(muxId)
    if (!chip) return 'missing'
    return Number.isInteger(channel) && channel >= 0 && channel < chip.channels ? null : 'range'
  }
  // What stops `muxId` being reached from the controller's bus, walking
  // outwards: a way back to the part the walk started from, or a link
  // further out that is broken or loops without it.
  const reach = (muxId: string, start: string, seen: Set<string>): 'loop' | 'upstream' | null => {
    if (muxId === start) return 'loop'
    if (seen.has(muxId)) return 'upstream'
    seen.add(muxId)
    const mux = byId.get(muxId)
    const ref = mux ? muxChannelRef(mux.data.properties as Record<string, unknown>) : null
    if (!ref) return null
    return linkFault(ref.part, ref.channel) ? 'upstream' : reach(ref.part, start, seen)
  }
  for (const use of muxChannelUses(nodes)) {
    const id = linkFault(use.muxId, use.channel) ?? reach(use.muxId, use.nodeId, new Set())
    if (id) issues.push({ id, nodeId: use.nodeId, muxId: use.muxId, channel: use.channel })
  }
  return issues
}

/** One channel on the way to a part: open `channel` of the multiplexer `muxId`. */
export interface MuxHop {
  muxId: string
  channel: number
}

/**
 * The channels the sketch opens to reach a node, outermost first: one for a
 * part on a multiplexer on the controller's bus, more behind a multiplexer
 * that is itself on a channel. Null on the controller's own bus, and for a
 * channel that cannot be opened (`muxChannelIssues`).
 */
export function muxChannelPath(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], node: Pick<StudioNode, 'id' | 'data'>): MuxHop[] | null {
  if (!resolvesMuxChannel(nodes, node)) return null
  const byId = new Map(nodes.map((entry) => [entry.id, entry]))
  const path: MuxHop[] = []
  let current: Pick<StudioNode, 'id' | 'data'> | undefined = node
  // Resolved, so the walk ends; the bound only guards a graph changed under it.
  for (let step = 0; current && step <= nodes.length; step++) {
    const ref = muxChannelRef(current.data.properties as Record<string, unknown>)
    if (!ref) break
    path.unshift({ muxId: ref.part, channel: ref.channel })
    current = byId.get(ref.part)
  }
  return path
}

/**
 * Whether `nodeId` sits behind the multiplexer `muxId`, through any number of
 * channels. A multiplexer may not go on a channel of itself or of one behind
 * it: the Hardware tab leaves those channels out.
 */
export function sitsBehindMux(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], nodeId: string, muxId: string): boolean {
  const byId = new Map(nodes.map((entry) => [entry.id, entry]))
  const seen = new Set<string>()
  for (let at = byId.get(nodeId); at && !seen.has(at.id);) {
    seen.add(at.id)
    const ref = muxChannelRef(at.data.properties as Record<string, unknown>)
    if (!ref) return false
    if (ref.part === muxId) return true
    at = byId.get(ref.part)
  }
  return false
}

/** Where a multiplexer sits, for the sketch: its RESET GPIO and the channel it is behind. */
export interface I2cMuxLink {
  resetPin: number | null
  /** The multiplexer and channel it is on; null on the controller's own bus. */
  parent: { address: number; channel: number } | null
}

/**
 * Every multiplexer the sketch can address, by its address: those with an
 * address their pads reach, on the controller's bus or a channel that opens.
 */
export function i2cMultiplexerLinks(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): Map<number, I2cMuxLink> {
  const links = new Map<number, I2cMuxLink>()
  const byId = new Map(nodes.map((entry) => [entry.id, entry]))
  const faulty = new Set(muxChannelIssues(nodes).map((issue) => issue.nodeId))
  for (const node of i2cMultiplexers(nodes)) {
    const properties = node.data.properties as Record<string, unknown>
    const address = i2cMultiplexerAddress(properties)
    if (address === null || faulty.has(node.id)) continue
    const ref = muxChannelRef(properties)
    const parentNode = ref ? byId.get(ref.part) : undefined
    const parentAddress = parentNode ? i2cMultiplexerAddress(parentNode.data.properties as Record<string, unknown>) : null
    links.set(address, {
      resetPin: i2cMultiplexerResetPin(properties),
      parent: ref && parentAddress !== null ? { address: parentAddress, channel: ref.channel } : null,
    })
  }
  return links
}

/**
 * Whether this node's `i2cBus` is a channel the sketch opens: the node is a
 * part a multiplexer may carry, the value names a multiplexer and one of its
 * channels, and nothing is wrong with either.
 */
export function resolvesMuxChannel(
  nodes: readonly Pick<StudioNode, 'id' | 'data'>[],
  node: Pick<StudioNode, 'id' | 'data'>,
): boolean {
  const properties = node.data.properties as Record<string, unknown>
  if (!mayUseI2cMultiplexer(node.data.nodeType, properties) || !muxChannelRef(properties)) return false
  return !muxChannelIssues(nodes).some((issue) => issue.nodeId === node.id)
}

