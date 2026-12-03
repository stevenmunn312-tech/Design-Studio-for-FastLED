// Moving a whole keypad between the controller and a GPIO expander.
//
// A keypad's rows and columns must all be on one carrier: the sketch scans
// either controller pins or one expander's port, never a mix
// (`expanderPinIssues` refuses a split keypad). Moving its eight lines one
// picker at a time passes through seven refused states, so the hardware panel
// moves them together, and these two functions say where each line lands.

import type { StudioNode } from '../../state/graphStore'
import { keypadColKeys, keypadRowKeys } from '../../state/peripherals/keypad'
import { expanderPinUses, gpioExpanderChip } from '../../state/peripherals/gpioExpander'
import { isPartPinRef, type PartPinRef } from '../parts/partReferences'
import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import { assignPartPins, type PartPinRequest } from '../parts/partPinAssignment'

const KEYPAD = 'KeypadInput'

/** The keypad's row and column pin properties, in wiring order. */
function keypadLineKeys(properties: Record<string, unknown>): string[] {
  return [...keypadRowKeys(properties.partId), ...keypadColKeys(properties.partId)]
}

/**
 * Every row and column of a keypad on one expander: the pin each line takes,
 * or null when the expander lacks enough free pins it can read.
 *
 * A line already on that expander keeps its pin while the pin is still sound;
 * the rest take the lowest free pins. Every line is read with a pull-up, so a
 * pin the chip can only drive (an MCP23017's GPA7 and GPB7) is never offered.
 */
export function keypadPinsOnExpander(
  nodes: readonly StudioNode[],
  keypadId: string,
  expanderId: string,
): Record<string, PartPinRef> | null {
  const keypad = nodes.find((node) => node.id === keypadId && node.data.nodeType === KEYPAD)
  const expander = nodes.find((node) => node.id === expanderId)
  const chip = expander ? gpioExpanderChip(expander.data.properties as Record<string, unknown>) : null
  if (!keypad || !chip) return null
  const properties = keypad.data.properties as Record<string, unknown>
  const keys = keypadLineKeys(properties)
  const taken = new Set(expanderPinUses(nodes)
    .filter((use) => use.nodeId !== keypadId && use.expanderId === expanderId)
    .map((use) => use.pin))
  const readable = (pin: number) => Number.isInteger(pin) && pin >= 0 && pin < chip.pins
    && !chip.outputOnly.includes(pin) && !taken.has(pin)

  const pins: Record<string, PartPinRef> = {}
  const claimed = new Set<number>()
  for (const key of keys) {
    const value = properties[key]
    if (isPartPinRef(value) && value.part === expanderId && readable(value.pin) && !claimed.has(value.pin)) {
      pins[key] = { part: expanderId, pin: value.pin }
      claimed.add(value.pin)
    }
  }
  for (const key of keys) {
    if (pins[key]) continue
    const pin = Array.from({ length: chip.pins }, (_, index) => index).find((index) => readable(index) && !claimed.has(index))
    if (pin === undefined) return null
    pins[key] = { part: expanderId, pin }
    claimed.add(pin)
  }
  return pins
}

/**
 * Every row and column of a keypad on the controller: the GPIO each line
 * takes, or null when the board has too few free pins that can do the job.
 *
 * A line already on a controller pin keeps it. The rest are placed the way a
 * new part's pins are (`assignPartPins`): the board's own safe pool first,
 * clean pins before cautioned ones, nothing the graph already holds. A row is
 * read on the controller's pull-up, so it asks for a pin that has one; a
 * column is driven.
 */
export function keypadPinsOnBoard(
  nodes: StudioNode[],
  keypadId: string,
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
): Record<string, number> | null {
  const keypad = nodes.find((node) => node.id === keypadId && node.data.nodeType === KEYPAD)
  if (!keypad) return null
  const properties = keypad.data.properties as Record<string, unknown>
  const rows = keypadRowKeys(properties.partId)
  const kept: Record<string, number> = {}
  const requests: PartPinRequest[] = []
  for (const key of keypadLineKeys(properties)) {
    const value = properties[key]
    if (typeof value === 'number') kept[key] = value
    else requests.push({ key, capability: rows.includes(key) ? 'pullup' : 'digitalOutput' })
  }
  // The kept lines are controller pins already, so the graph's own uses hold them.
  const assigned = assignPartPins(profile, fqbn, nodes, requests)
  return assigned.ok ? { ...kept, ...assigned.pins } : null
}
