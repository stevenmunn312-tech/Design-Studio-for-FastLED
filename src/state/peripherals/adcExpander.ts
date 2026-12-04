import { boardLogicVolts, selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { partById, type PartAdcExpanderSpec } from '../../build/parts/partCatalogue'
import { ADC_EXPANDER_CHIPS, type AdcExpanderChip, type AdcExpanderDevice } from '../../build/parts/manifest/adcExpanderBlock'
import { isPartPinRef, type PartPinRef } from '../../build/parts/partReferences'
import type { StudioNode } from '../graphStore'
import { ANALOG_SENSOR_NODE_TYPE, analogSensorSpec } from './analogSensor'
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
 *
 * A differential analog sensor (its part's `analogSensor.differential`) has
 * two signal pads, S+ and S-, in `pin` and `negPin`. Only an ADC reads it,
 * across one of the chip's input pairs (`differentialPairs`), so `negPin` is
 * never a controller pin. Its level is the part's own `adcRange`, 0 at
 * `minVolts` and 1 at `maxVolts`, which may be negative (`adcConversions`).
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
  /**
   * A differential pair's side: `positive` is read against `negative`, never
   * against ground, so neither is a controller pin.
   */
  pair?: 'positive' | 'negative'
}

/** The property that holds a differential sensor's S- input. */
export const ADC_NEGATIVE_PIN_KEY = 'negPin'

/**
 * The parts an external ADC may carry, and which of their pins. One table,
 * read by the resolver, the validator, the Build Diagram and the sketch.
 */
const ADC_CONSUMERS: Readonly<Record<string, (properties: Record<string, unknown>) => AdcChannelRequest[]>> = {
  PotInput: () => [{ key: 'pin', label: 'wiper' }],
  AnalogSensorInput: (properties) => {
    const spec = analogSensorSpec(properties.partId)
    if (!spec) return []
    return spec.differential
      ? [{ key: 'pin', label: 'S+', pair: 'positive' }, { key: ADC_NEGATIVE_PIN_KEY, label: 'S-', pair: 'negative' }]
      : [{ key: 'pin', label: 'signal' }]
  },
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

export type AdcChannelIssueId = 'missing' | 'range' | 'shared' | 'pair'

export interface AdcChannelIssue {
  id: AdcChannelIssueId
  nodeIds: string[]
  adcId: string
  channel: number
  key: string
}

/** The negative inputs `chip` can read `positive` against, in MUX order. */
export function adcPairPartners(chip: Pick<AdcExpanderChip, 'differentialPairs'>, positive: number): number[] {
  return chip.differentialPairs.filter(([p]) => p === positive).map(([, negative]) => negative)
}

/** The MUX code of a pair, or -1 when `chip` cannot read `positive` against `negative`. */
export function adcPairIndex(chip: Pick<AdcExpanderChip, 'differentialPairs'>, positive: number, negative: number): number {
  return chip.differentialPairs.findIndex(([p, n]) => p === positive && n === negative)
}

/**
 * What is wrong with the ADC channels the graph names: an ADC that is not
 * there or has no chip this version drives, a channel the chip does not have,
 * two parts on one channel, and a differential sensor whose S+ and S- are not
 * one of the chip's pairs (each side is then faulty).
 */
export function adcChannelIssues(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): AdcChannelIssue[] {
  const issues: AdcChannelIssue[] = []
  const chips = new Map(adcExpanders(nodes).map((node) => [node.id, adcExpanderChip(node.data.properties as Record<string, unknown>)]))
  const taken = new Map<string, AdcChannelUse>()
  const uses = adcChannelUses(nodes)
  for (const use of uses) {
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
  for (const use of uses) {
    if (use.pair === undefined || issues.some((issue) => issue.nodeIds.includes(use.nodeId) && issue.key === use.key)) continue
    const node = nodes.find((entry) => entry.id === use.nodeId)
    const properties = (node?.data.properties ?? {}) as Record<string, unknown>
    const positive = use.pair === 'positive' ? { part: use.adcId, pin: use.channel } : properties.pin
    const negative = use.pair === 'negative' ? { part: use.adcId, pin: use.channel } : properties[ADC_NEGATIVE_PIN_KEY]
    const chip = chips.get(use.adcId)
    const paired = chip && isPartPinRef(positive) && isPartPinRef(negative) && positive.part === negative.part
      && adcPairIndex(chip, positive.pin, negative.pin) >= 0
    if (!paired) issues.push({ id: 'pair', nodeIds: [use.nodeId], adcId: use.adcId, channel: use.channel, key: use.key })
  }
  return issues
}

/**
 * Why a node's analog line cannot be a controller pin, or null when it can:
 * a differential sensor reads S+ against S-, which only an ADC pair does.
 */
export function adcControllerPinRefusal(nodeType: string, properties: Record<string, unknown>, key: string): string | null {
  const request = adcChannelRequests(nodeType, properties).find((entry) => entry.key === key)
  return request?.pair ? 'needs an ADC input pair' : null
}

/**
 * Why an input of an ADC cannot take this line, or null when it can. S+ needs
 * an input with a partner the chip pairs it with, free of other parts; S- must
 * be a partner of S+, on S+'s ADC. `taken` holds `adcId:channel` of the inputs
 * other parts use.
 */
export function adcInputRefusal(
  nodeType: string, properties: Record<string, unknown>, key: string,
  adcId: string, chip: Pick<AdcExpanderChip, 'differentialPairs'>, channel: number, taken: ReadonlySet<string>,
): string | null {
  const request = adcChannelRequests(nodeType, properties).find((entry) => entry.key === key)
  if (request?.pair === 'positive') {
    return adcPairPartners(chip, channel).some((negative) => !taken.has(`${adcId}:${negative}`)) ? null : 'no free S- input pairs with it'
  }
  if (request?.pair === 'negative') {
    const positive = properties.pin
    if (!isPartPinRef(positive) || positive.part !== adcId) return 'S+ is on another part'
    return adcPairPartners(chip, positive.pin).includes(channel) ? null : `does not pair with S+`
  }
  return null
}

/**
 * The properties to write when S+ of a differential sensor moves to `value`:
 * on an ADC, S- moves to the first free input that pairs with it there;
 * anywhere else S- is cleared. For any other line, the value alone.
 */
export function adcPinUpdates(
  nodes: readonly Pick<StudioNode, 'id' | 'data'>[], node: Pick<StudioNode, 'id' | 'data'>, key: string, value: unknown,
): Record<string, unknown> {
  const properties = node.data.properties as Record<string, unknown>
  const request = adcChannelRequests(node.data.nodeType, properties).find((entry) => entry.key === key)
  if (request?.pair !== 'positive') return { [key]: value }
  const adc = isPartPinRef(value) ? nodes.find((entry) => entry.id === value.part) : undefined
  const chip = adc ? adcExpanderChip(adc.data.properties as Record<string, unknown>) : null
  if (!isPartPinRef(value) || !chip) return { [key]: value, [ADC_NEGATIVE_PIN_KEY]: undefined }
  const taken = new Set(adcChannelUses(nodes).filter((use) => use.nodeId !== node.id).map((use) => `${use.adcId}:${use.channel}`))
  const negative = adcPairPartners(chip, value.pin).find((channel) => !taken.has(`${value.part}:${channel}`))
  return { [key]: value, [ADC_NEGATIVE_PIN_KEY]: negative === undefined ? undefined : { part: value.part, pin: negative } }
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

/** One conversion the sketch runs on an ADC: an input against ground, or a pair. */
export interface AdcConversion {
  /** The input a part reads the level of: the input itself, or a pair's positive one. */
  channel: number
  /** A pair's negative input; null for an input read against ground. */
  negChannel: number | null
  /**
   * The most the input must read, in volts either way of zero. The sketch
   * takes the narrowest gain whose range holds it, for the finest steps.
   */
  needVolts: number
  /**
   * For a pair: the volts a level of 0 and of 1 stand for, the part's
   * `adcRange`. Null for an input against ground, whose level is its volts
   * over the ADC's rail.
   */
  span: { minVolts: number; maxVolts: number } | null
}

/**
 * The volts an input against ground must read. A potentiometer, a joystick
 * axis or a light sensor may reach the whole rail. An analog sensor's reading
 * stops changing at the top of its calibration curve or of its range, so the
 * input need read no higher than the voltage that maps there.
 */
function groundedNeedVolts(nodeType: string, properties: Record<string, unknown>, railVolts: number): number {
  const spec = nodeType === ANALOG_SENSOR_NODE_TYPE ? analogSensorSpec(properties.partId) : null
  if (!spec) return railVolts
  const { minVolts, maxVolts } = spec.adcRange
  const top = Math.min(maxVolts, spec.curve[spec.curve.length - 1].volts)
  return railVolts * Math.min(1, Math.max(0, (top - minVolts) / (maxVolts - minVolts)))
}

/**
 * The conversions the sketch runs on one ADC, in input order: each sound use,
 * and each sound pair once. An input with anything wrong with it is not read,
 * nor a pair either of whose inputs is.
 */
export function adcConversions(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], adcId: string, railVolts: number): AdcConversion[] {
  const faulty = new Set(adcChannelIssues(nodes).filter((issue) => issue.adcId === adcId).map((issue) => issue.channel))
  const conversions = new Map<number, AdcConversion>()
  for (const use of adcChannelUses(nodes)) {
    if (use.adcId !== adcId || use.pair === 'negative' || faulty.has(use.channel) || conversions.has(use.channel)) continue
    const properties = (nodes.find((node) => node.id === use.nodeId)?.data.properties ?? {}) as Record<string, unknown>
    if (use.pair === 'positive') {
      const negative = properties[ADC_NEGATIVE_PIN_KEY]
      const spec = analogSensorSpec(properties.partId)
      if (!isPartPinRef(negative) || faulty.has(negative.pin) || !spec) continue
      const { minVolts, maxVolts } = spec.adcRange
      conversions.set(use.channel, {
        channel: use.channel, negChannel: negative.pin,
        needVolts: Math.max(Math.abs(minVolts), Math.abs(maxVolts)), span: { minVolts, maxVolts },
      })
    } else {
      conversions.set(use.channel, {
        channel: use.channel, negChannel: null, needVolts: groundedNeedVolts(use.nodeType, properties, railVolts), span: null,
      })
    }
  }
  return [...conversions.values()].sort((left, right) => left.channel - right.channel)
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
      const range = analogSensorSpec(properties.partId)?.adcRange
      // A pair's signal may swing either way; its size is what the inputs see.
      const maxVolts = range && Math.max(Math.abs(range.minVolts), range.maxVolts)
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
