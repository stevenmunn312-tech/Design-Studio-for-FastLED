import { boardLogicVolts, selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { partById, type PartAdcExpanderSpec } from '../../build/parts/partCatalogue'
import { ADC_EXPANDER_CHIPS, type AdcExpanderChip, type AdcExpanderDevice } from '../../build/parts/manifest/adcExpanderBlock'
import { isPartPinRef, type PartPinRef } from '../../build/parts/partReferences'
import type { StudioNode } from '../graphStore'
import { analogSensorSpec } from './analogSensor'
import { lightSensorTransport } from './lightSensor'

/**
 * An external ADC on the board's I2C bus (ADS1115, ADS1015): a bench part
 * whose inputs carry the analog parts a board has no pin for. An ESP8266 has
 * one analog pin and an ESP32's ADC2 pins stop working under Wi-Fi.
 *
 * A part on it names the input as `{ part, pin }` in the property that would
 * hold a GPIO number, as a part on a GPIO expander does
 * (state/peripherals/gpioExpander.ts): `part` is the ADC node's id and `pin`
 * the channel.
 *
 * The sketch converts one channel a frame, so with four in use each updates
 * every fourth frame. That suits a knob or a slow sensor, and `ADC_CONSUMERS`
 * lists only those. A joystick stays on the controller.
 *
 * A reading is reported as a level from 0 to 1 of the rail the ADC runs from
 * (`adcExpanderRailVolts`), as a controller's own analog pin reports one of
 * its logic rail, so a part reads the same on either and its calibration in
 * volts still holds. A potentiometer on it is powered from that rail too.
 */
export const ADC_EXPANDER_NODE_TYPE = 'AdcExpander'

/**
 * The rail an ADC runs from, in volts, and so the voltage a level of 1 stands
 * for: the rail its part names, else the controller's logic rail. The chip
 * takes 2 to 5.5 V, but its bus lines see the controller's level, so on the
 * logic rail no level shifter is needed (`adcRailIssues` warns otherwise).
 */
export function adcExpanderRailVolts(nodes: readonly Pick<StudioNode, 'data'>[], adc: Pick<StudioNode, 'data'>, fqbn = ''): 5 | 3.3 {
  const rail = partById(String((adc.data.properties as Record<string, unknown>).partId ?? ''))?.supplyRail
  if (rail === 'v5') return 5
  if (rail === 'v3v3') return 3.3
  return boardLogicVolts(selectedPhysicalBoardProfile(nodes), fqbn)
}

/** The part's ADC block; null for no part or one this version lacks. */
export function adcExpanderSpec(partId: unknown): PartAdcExpanderSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.adcExpander ?? null : null
}

/** The chip an ADC node's part carries, or null when it has none this version drives. */
export function adcExpanderChip(properties: Record<string, unknown>): (AdcExpanderChip & { device: AdcExpanderDevice }) | null {
  const device = adcExpanderSpec(properties.partId)?.device as AdcExpanderDevice | undefined
  const chip = device ? ADC_EXPANDER_CHIPS[device] : undefined
  return chip && device ? { ...chip, device } : null
}

export function formatAdcExpanderAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function adcExpanderAddressOptions(partId: unknown): string[] {
  return adcExpanderSpec(partId)?.i2cAddresses.map(formatAdcExpanderAddress) ?? []
}

/** The address this node answers on, or null when the part cannot be strapped to it. */
export function adcExpanderAddress(properties: Record<string, unknown>): number | null {
  const spec = adcExpanderSpec(properties.partId)
  if (!spec) return null
  const raw = properties.i2cAddress
  if (raw === undefined || raw === null || raw === '') return spec.defaultI2cAddress
  const text = typeof raw === 'string' ? raw.trim() : ''
  const value = typeof raw === 'number' ? raw
    : /^(?:0x)?[0-9a-f]{2}$/i.test(text) ? Number.parseInt(text, 16) : NaN
  return Number.isInteger(value) && spec.i2cAddresses.includes(value) ? value : null
}

/** The external ADCs in `nodes`. */
export function adcExpanders<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === ADC_EXPANDER_NODE_TYPE)
}

/** One analog line of a part that an ADC channel may carry. */
export interface AdcChannelRequest {
  /** The property that names the pin. */
  key: string
  /** The pad the wire leaves the part from, for messages. */
  label: string
}

/**
 * The parts an external ADC may carry, and which of their pins. One table,
 * read by the resolver, the validator, the Build Diagram and the sketch.
 */
const ADC_CONSUMERS: Readonly<Record<string, (properties: Record<string, unknown>) => AdcChannelRequest[]>> = {
  PotInput: () => [{ key: 'pin', label: 'wiper' }],
  AnalogSensorInput: (properties) => analogSensorSpec(properties.partId) ? [{ key: 'pin', label: 'signal' }] : [],
  // Only a sensor read as a voltage; a lux sensor is on the bus itself.
  LightInput: (properties) => lightSensorTransport(properties.partId) === 'i2c' ? [] : [{ key: 'pin', label: 'signal' }],
  // Each axis on a channel of its own; the push switch is digital (gpioExpander.ts).
  JoystickInput: () => [{ key: 'xPin', label: 'VRx' }, { key: 'yPin', label: 'VRy' }],
}

/** A node's analog lines, whether or not any is on an external ADC. */
export function adcChannelRequests(nodeType: string, properties: Record<string, unknown>): AdcChannelRequest[] {
  return ADC_CONSUMERS[nodeType]?.(properties) ?? []
}

/** One channel of one ADC, taken by one part. */
export interface AdcChannelUse extends AdcChannelRequest {
  adcId: string
  channel: number
  nodeId: string
  nodeType: string
}

/** Every ADC channel the graph's parts name, in graph order, sound or not. */
export function adcChannelUses(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): AdcChannelUse[] {
  const uses: AdcChannelUse[] = []
  for (const node of nodes) {
    const properties = node.data.properties as Record<string, unknown>
    for (const request of adcChannelRequests(node.data.nodeType, properties)) {
      const value = properties[request.key]
      if (!isPartPinRef(value)) continue
      uses.push({ ...request, adcId: value.part, channel: value.pin, nodeId: node.id, nodeType: node.data.nodeType })
    }
  }
  return uses
}

export type AdcChannelIssueId = 'missing' | 'range' | 'shared'

export interface AdcChannelIssue {
  id: AdcChannelIssueId
  nodeIds: string[]
  adcId: string
  channel: number
  key: string
}

/**
 * What is wrong with the ADC channels the graph names: an ADC that is not
 * there or has no chip this version drives, a channel the chip does not have,
 * and two parts on one channel.
 */
export function adcChannelIssues(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): AdcChannelIssue[] {
  const issues: AdcChannelIssue[] = []
  const chips = new Map(adcExpanders(nodes).map((node) => [node.id, adcExpanderChip(node.data.properties as Record<string, unknown>)]))
  const taken = new Map<string, AdcChannelUse>()
  for (const use of adcChannelUses(nodes)) {
    const issue = (id: AdcChannelIssueId, nodeIds = [use.nodeId]) =>
      issues.push({ id, nodeIds, adcId: use.adcId, channel: use.channel, key: use.key })
    const chip = chips.get(use.adcId)
    if (!chip) { issue('missing'); continue }
    if (!Number.isInteger(use.channel) || use.channel < 0 || use.channel >= chip.channels) { issue('range'); continue }
    const slot = `${use.adcId}:${use.channel}`
    const first = taken.get(slot)
    if (first) issue('shared', [first.nodeId, use.nodeId])
    else taken.set(slot, use)
  }
  return issues
}

/**
 * Whether a `{ part, pin }` in `key` of this node is a channel the sketch
 * reads: the node is a part an ADC may carry, the property is one of its
 * analog lines, the reference names an ADC, and nothing is wrong with it.
 */
export function resolvesAdcChannel(
  nodes: readonly Pick<StudioNode, 'id' | 'data'>[],
  node: Pick<StudioNode, 'id' | 'data'>,
  key: string,
  ref: PartPinRef,
): boolean {
  const properties = node.data.properties as Record<string, unknown>
  if (!adcChannelRequests(node.data.nodeType, properties).some((request) => request.key === key)) return false
  return !adcChannelIssues(nodes).some((issue) =>
    issue.nodeIds.includes(node.id) && issue.key === key && issue.adcId === ref.part && issue.channel === ref.pin)
}

/** The channels of one ADC the sketch converts, in order: the sound uses on it. */
export function adcConvertedChannels(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], adcId: string): number[] {
  const faulty = new Set(adcChannelIssues(nodes).filter((issue) => issue.adcId === adcId).map((issue) => issue.channel))
  return [...new Set(adcChannelUses(nodes)
    .filter((use) => use.adcId === adcId && !faulty.has(use.channel))
    .map((use) => use.channel))].sort((left, right) => left - right)
}

export type AdcRailIssueId = 'logic' | 'sensor' | 'axes'

export interface AdcRailIssue {
  id: AdcRailIssueId
  /** The ADC the issue is about; for `axes`, the first ADC an axis is on. */
  adcId: string
  /** The ADC first, then the part, where both are concerned. */
  nodeIds: string[]
  /** The ADC's rail. */
  railVolts: 5 | 3.3
  /** The controller's logic rail. */
  logicVolts: 5 | 3.3
  /** For `sensor`: the most the part can put on the input. */
  maxVolts?: number
}

/**
 * Where an ADC's rail does not suit what is wired to it. Warnings, never
 * blockers: the part may already be wired round it, and each has a plain fix.
 *
 * - `logic`: the ADC's part names a rail other than the controller's logic
 *   rail, so its SDA and SCL work at another level than the controller's.
 * - `sensor`: an analog sensor on one of its inputs can output more than the
 *   ADC's rail; the reading clips there, and an input past its supply can
 *   damage the chip.
 * - `axes`: a joystick's two axes are read against different rails (one on
 *   the ADC, one on the controller or another ADC). The stick has one supply,
 *   so one axis stops short of full scale or overdrives its input.
 *
 * A potentiometer alone needs no check: it takes the rail of what reads it.
 */
export function adcRailIssues(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], fqbn = ''): AdcRailIssue[] {
  const logicVolts = boardLogicVolts(selectedPhysicalBoardProfile(nodes), fqbn)
  const rails = new Map(adcExpanders(nodes).map((adc) => [adc.id, adcExpanderRailVolts(nodes, adc, fqbn)]))
  const issues: AdcRailIssue[] = []
  for (const [adcId, railVolts] of rails) {
    if (railVolts !== logicVolts) issues.push({ id: 'logic', adcId, nodeIds: [adcId], railVolts, logicVolts })
  }
  for (const node of nodes) {
    const properties = node.data.properties as Record<string, unknown>
    if (node.data.nodeType === 'AnalogSensorInput' && isPartPinRef(properties.pin)) {
      const railVolts = rails.get(properties.pin.part)
      const maxVolts = analogSensorSpec(properties.partId)?.adcRange.maxVolts
      if (railVolts !== undefined && maxVolts !== undefined && maxVolts > railVolts) {
        issues.push({ id: 'sensor', adcId: properties.pin.part, nodeIds: [properties.pin.part, node.id], railVolts, logicVolts, maxVolts })
      }
    }
    if (node.data.nodeType === 'JoystickInput') {
      // What reads each axis: an ADC on the bench, else the controller.
      const adcIds = [properties.xPin, properties.yPin].map((wiper) => (isPartPinRef(wiper) && rails.has(wiper.part) ? wiper.part : null))
      const [x, y] = adcIds.map((adcId) => (adcId === null ? logicVolts : rails.get(adcId) ?? logicVolts))
      const adcId = adcIds.find((id) => id !== null)
      if (adcId && x !== y) {
        issues.push({ id: 'axes', adcId, nodeIds: [adcId, node.id], railVolts: rails.get(adcId) ?? logicVolts, logicVolts })
      }
    }
  }
  return issues
}
