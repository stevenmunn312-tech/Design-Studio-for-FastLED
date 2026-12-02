import { partById, type PartGpioExpanderSpec } from '../../build/parts/partCatalogue'
import { GPIO_EXPANDER_CHIPS, type GpioExpanderChip, type GpioExpanderDevice } from '../../build/parts/manifest/gpioExpanderBlock'
import { isPartPinRef, type PartPinRef } from '../../build/parts/partReferences'
import type { StudioNode } from '../graphStore'
import { buttonRead } from './button'
import { digitalSensorSpec } from './digitalSensor'
import { encoderUsesPullup } from './encoder'
import { keypadColKeys, keypadRowKeys, keypadSpec } from './keypad'
import { motionActiveLevel } from './motionSensor'
import { relayActiveHigh, relayPinKeys } from './relayModule'
import { touchButtonTransport } from './touchButton'

/**
 * A GPIO expander on the board's I2C bus (MCP23017, PCF8574): a bench part
 * whose pins other parts are wired to in place of the controller's.
 *
 * A part on an expander names the pin as `{ part, pin }` in the property that
 * would hold a GPIO number (build/parts/partReferences.ts): `part` is the
 * expander node's id and `pin` the chip's pin number. Nothing else about the
 * part changes.
 *
 * An expander is read once a frame and written once a frame, so it carries
 * only parts that are slow and level-driven: a switch, a sensor's digital
 * output, a relay, a button. `EXPANDER_CONSUMERS` is that list, with what each asks of
 * its pin. Anything timed (LED data, PWM, an encoder's quadrature, an echo
 * pulse, an IR receiver's bursts) stays on the controller; a reference there
 * is not resolved, and the node is held as it was before expanders existed.
 *
 * A matrix keypad is the one part that is not read from the frame's one read.
 * Its scan drives a column and reads the rows, column by column, so the
 * sketch talks to the expander itself for it each frame
 * (`_gpxKeypad_<id>` in codegen/peripherals/gpioExpanderCpp.ts). For that the
 * whole keypad has to be on one expander: `keypadExpanderId`.
 *
 * A part may have only some of its pins here. An encoder's switch can sit on
 * an expander while its two quadrature lines stay on the controller, and a
 * joystick's switch while its axes go to the controller or an external ADC
 * (adcExpander.ts).
 *
 * What a chip's pins can do is the chip's (`GPIO_EXPANDER_CHIPS`). The part
 * says which chip its board carries and which addresses its straps reach.
 */
export const GPIO_EXPANDER_NODE_TYPE = 'GpioExpander'

/** The part's expander block; null for no part or one this version lacks. */
export function gpioExpanderSpec(partId: unknown): PartGpioExpanderSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.gpioExpander ?? null : null
}

/** The chip an expander node's part carries, or null when it has none this version drives. */
export function gpioExpanderChip(properties: Record<string, unknown>): (GpioExpanderChip & { device: GpioExpanderDevice }) | null {
  const device = gpioExpanderSpec(properties.partId)?.device as GpioExpanderDevice | undefined
  const chip = device ? GPIO_EXPANDER_CHIPS[device] : undefined
  return chip && device ? { ...chip, device } : null
}

export function formatGpioExpanderAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function gpioExpanderAddressOptions(partId: unknown): string[] {
  return gpioExpanderSpec(partId)?.i2cAddresses.map(formatGpioExpanderAddress) ?? []
}

/** The address this node answers on, or null when the part cannot be strapped to it. */
export function gpioExpanderAddress(properties: Record<string, unknown>): number | null {
  const spec = gpioExpanderSpec(properties.partId)
  if (!spec) return null
  const raw = properties.i2cAddress
  if (raw === undefined || raw === null || raw === '') return spec.defaultI2cAddress
  const text = typeof raw === 'string' ? raw.trim() : ''
  const value = typeof raw === 'number' ? raw
    : /^(?:0x)?[0-9a-f]{2}$/i.test(text) ? Number.parseInt(text, 16) : NaN
  return Number.isInteger(value) && spec.i2cAddresses.includes(value) ? value : null
}

/** The expanders in `nodes`. */
export function gpioExpanders<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === GPIO_EXPANDER_NODE_TYPE)
}

/** What one part asks of one expander pin. */
export interface ExpanderPinRequest {
  /**
   * Where the pin is named: a property, or for a pin inside one, its path as
   * `findPartReferences` writes it (`buttons[2].pin`).
   */
  key: string
  /** The pin as saved, where `key` is a path and not a property of its own. */
  value?: unknown
  /** The pad the wire leaves the part from, for messages. */
  label: string
  mode: 'input' | 'output'
  /** An input that relies on the pin's own pull-up. */
  pullUp: boolean
  /** The level an output rests at before the graph first sets it. */
  restHigh: boolean
  /** An output that must source current when high, which a sink-only port cannot. */
  needsHighDrive: boolean
}

const input = (key: string, label: string, pullUp: boolean): ExpanderPinRequest =>
  ({ key, label, mode: 'input', pullUp, restHigh: false, needsHighDrive: false })

/**
 * The parts an expander may carry, and what each of their pins asks of it. One
 * table, read by the resolver, the validator, the Build Diagram and the
 * sketch, so a part cannot be offered an expander pin its firmware never reads.
 */
const EXPANDER_CONSUMERS: Readonly<Record<string, (properties: Record<string, unknown>) => ExpanderPinRequest[]>> = {
  // One request for each row, by its place in the saved list.
  ButtonBank: (properties) => (Array.isArray(properties.buttons) ? properties.buttons : []).flatMap((row, index) => {
    if (!row || typeof row !== 'object') return []
    const entry = row as { pin?: unknown; pullup?: unknown; label?: unknown }
    return [{
      ...input(buttonRowExpanderKey(index), String(entry.label ?? `Button ${index + 1}`), buttonRead(properties, entry.pullup !== false).pullup),
      value: entry.pin,
    }]
  }),
  DigitalSensorInput: (properties) => {
    const spec = digitalSensorSpec(properties.partId)
    return spec ? [input('pin', 'signal', spec.pullUp === 'internal')] : []
  },
  // A touch module drives its output both ways. A bare electrode is read by
  // the controller's own touch hardware and cannot leave it.
  TouchButtonInput: (properties) => touchButtonTransport(properties.partId) === 'module' ? [input('pin', 'SIG', false)] : [],
  // The push switch only: quadrature is decoded faster than an expander is read.
  EncoderInput: (properties) => [input('pinSW', 'SW', encoderUsesPullup(properties))],
  // The push switch, which closes to ground; the axes are analog.
  JoystickInput: () => [input('swPin', 'SW', true)],
  // Every row and column line. Each rests high on a pull-up; the scan pulls
  // one column low at a time and reads the rows.
  KeypadInput: (properties) => {
    const spec = keypadSpec(properties.partId)
    if (!spec) return []
    return [
      ...keypadRowKeys(properties.partId).map((key, index) => input(key, spec.rowLabels[index] ?? `R${index + 1}`, true)),
      ...keypadColKeys(properties.partId).map((key, index) => input(key, spec.columnLabels[index] ?? `C${index + 1}`, true)),
    ]
  },
  // A PIR drives its output both ways, so no pull-up.
  MotionInput: (properties) => motionActiveLevel(properties.partId) === null ? [] : [input('pin', 'OUT', false)],
  RelayOutput: (properties) => {
    const activeHigh = relayActiveHigh(properties.partId)
    return relayPinKeys(properties.partId).map((key, index) => ({
      key, label: `IN${index + 1}`, mode: 'output' as const, pullUp: false,
      // Idle is the level that leaves the relay off.
      restHigh: !activeHigh, needsHighDrive: activeHigh,
    }))
  },
}

/**
 * The expander a keypad is scanned through: the one every one of its row and
 * column lines is on. Null for a keypad on controller pins, and for one that
 * is split (some lines on an expander and some not, or on two expanders),
 * which `expanderPinIssues` refuses.
 */
export function keypadExpanderId(properties: Record<string, unknown>): string | null {
  const lines = [...keypadRowKeys(properties.partId), ...keypadColKeys(properties.partId)].map((key) => properties[key])
  const first = lines[0]
  if (!isPartPinRef(first)) return null
  return lines.every((line) => isPartPinRef(line) && line.part === first.part) ? first.part : null
}

/** A keypad with a line on an expander but not all of them on one: the first such line, or null. */
function keypadSplitLine(properties: Record<string, unknown>): { key: string; ref: PartPinRef } | null {
  if (keypadExpanderId(properties) !== null) return null
  for (const key of [...keypadRowKeys(properties.partId), ...keypadColKeys(properties.partId)]) {
    const value = properties[key]
    if (isPartPinRef(value)) return { key, ref: value }
  }
  return null
}

/** The key of a Button row's pin, by the row's place in the saved `buttons` list. */
export function buttonRowExpanderKey(index: number): string {
  return `buttons[${index}].pin`
}

/** Whether a node type may have pins on an expander at all. */
export function canUseExpanderPins(nodeType: string): boolean {
  return nodeType in EXPANDER_CONSUMERS
}

/** What a node's pins ask of whatever carries them, whether or not any is on an expander. */
export function expanderPinRequests(nodeType: string, properties: Record<string, unknown>): ExpanderPinRequest[] {
  return EXPANDER_CONSUMERS[nodeType]?.(properties) ?? []
}

/** One pin of one expander, taken by one part. */
export interface ExpanderPinUse extends ExpanderPinRequest {
  expanderId: string
  pin: number
  nodeId: string
  nodeType: string
}

/**
 * Every expander pin the graph's parts name, in graph order, whether or not
 * the reference is sound (`expanderPinIssues` judges that).
 */
export function expanderPinUses(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): ExpanderPinUse[] {
  const uses: ExpanderPinUse[] = []
  for (const node of nodes) {
    const properties = node.data.properties as Record<string, unknown>
    for (const request of expanderPinRequests(node.data.nodeType, properties)) {
      const value = 'value' in request ? request.value : properties[request.key]
      if (!isPartPinRef(value)) continue
      uses.push({ ...request, expanderId: value.part, pin: value.pin, nodeId: node.id, nodeType: node.data.nodeType })
    }
  }
  return uses
}

export type ExpanderPinIssueId = 'missing' | 'range' | 'output-only' | 'sink-only' | 'shared' | 'split'

export interface ExpanderPinIssue {
  id: ExpanderPinIssueId
  /** The parts at fault. */
  nodeIds: string[]
  expanderId: string
  pin: number
  key: string
}

/**
 * What is wrong with the expander pins the graph names: an expander that is
 * not there or has no chip this version drives, a pin the chip does not have,
 * an input on a pin that cannot be read, a load that needs current at high on
 * a port that only sinks, two parts on one pin, and a keypad that is not
 * wholly on one expander.
 */
export function expanderPinIssues(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): ExpanderPinIssue[] {
  const issues: ExpanderPinIssue[] = []
  const chips = new Map(gpioExpanders(nodes).map((node) => [node.id, gpioExpanderChip(node.data.properties as Record<string, unknown>)]))
  const taken = new Map<string, ExpanderPinUse>()
  for (const use of expanderPinUses(nodes)) {
    const issue = (id: ExpanderPinIssueId, nodeIds = [use.nodeId]) =>
      issues.push({ id, nodeIds, expanderId: use.expanderId, pin: use.pin, key: use.key })
    const chip = chips.get(use.expanderId)
    if (!chip) { issue('missing'); continue }
    if (!Number.isInteger(use.pin) || use.pin < 0 || use.pin >= chip.pins) { issue('range'); continue }
    if (use.mode === 'input' && chip.outputOnly.includes(use.pin)) issue('output-only')
    if (use.needsHighDrive && !chip.drivesHigh) issue('sink-only')
    const slot = `${use.expanderId}:${use.pin}`
    const first = taken.get(slot)
    if (first) issue('shared', [first.nodeId, use.nodeId])
    else taken.set(slot, use)
  }
  for (const node of nodes) {
    if (node.data.nodeType !== 'KeypadInput') continue
    const split = keypadSplitLine(node.data.properties as Record<string, unknown>)
    if (split) issues.push({ id: 'split', nodeIds: [node.id], expanderId: split.ref.part, pin: split.ref.pin, key: split.key })
  }
  return issues
}

/**
 * Whether a `{ part, pin }` in `key` of this node is a pin the sketch drives:
 * the node is a part an expander may carry, the property is one of its pins,
 * and the reference has no finding against it. A reference that fails is left
 * to the unresolved-node gate (build/parts/partResolution.ts).
 */
export function resolvesExpanderPin(
  nodes: readonly Pick<StudioNode, 'id' | 'data'>[],
  node: Pick<StudioNode, 'id' | 'data'>,
  key: string,
  ref: PartPinRef,
): boolean {
  const properties = node.data.properties as Record<string, unknown>
  if (!expanderPinRequests(node.data.nodeType, properties).some((request) => request.key === key)) return false
  return !expanderPinIssues(nodes).some((issue) =>
    issue.nodeIds.includes(node.id) && issue.key === key && issue.expanderId === ref.part && issue.pin === ref.pin)
}

/** A chip's own name for a pin, or the bare number for a chip this version lacks. */
export function gpioExpanderPinLabel(properties: Record<string, unknown>, pin: number): string {
  return gpioExpanderChip(properties)?.pinLabels[pin] ?? `pin ${pin}`
}

/** One expander's pins as the sketch sets them up: masks by pin number. */
export interface ExpanderPinMasks {
  inputMask: number
  pullUpMask: number
  outputMask: number
  outputRestMask: number
}

/** The masks for one expander from the sound uses on it. */
export function expanderPinMasks(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], expanderId: string): ExpanderPinMasks {
  const masks: ExpanderPinMasks = { inputMask: 0, pullUpMask: 0, outputMask: 0, outputRestMask: 0 }
  const faulty = new Set(expanderPinIssues(nodes).filter((issue) => issue.expanderId === expanderId).map((issue) => issue.pin))
  for (const use of expanderPinUses(nodes)) {
    if (use.expanderId !== expanderId || faulty.has(use.pin)) continue
    const bit = 1 << use.pin
    if (use.mode === 'input') {
      masks.inputMask |= bit
      if (use.pullUp) masks.pullUpMask |= bit
    } else {
      masks.outputMask |= bit
      if (use.restHigh) masks.outputRestMask |= bit
    }
  }
  return masks
}
