import { partById, type PartButtonSpec } from '../../build/parts/partCatalogue'
import { lampFeed, type LampFeed } from '../../build/parts/manifest/lampBlock'

/**
 * Which push button a Button node is.
 *
 * A node that names no part is the module the app has always drawn: a contact
 * the user wires either to ground with the pin pulled up, or to the supply
 * with their own pull-down, which is each row's Internal pull-up toggle. A
 * part's `button` block changes two things about that. A normally closed
 * contact reads the other way round, and a module that carries its own
 * resistor drives the pin itself, so it is read plainly at the level it
 * prints. Firmware, pin requests and the player all read `buttonRead`.
 */

/** The catalogued contract, or null for the uncatalogued module. */
export function buttonSpec(props: Record<string, unknown>): PartButtonSpec | null {
  return partById(String(props.partId ?? ''))?.button ?? null
}

export interface ButtonRead {
  /** Whether the pin is read through INPUT_PULLUP. */
  pullup: boolean
  /** The level the pin reads while the button is pressed. */
  pressedLevel: 'low' | 'high'
}

/** How one row of a Button node is read, given that row's pull-up toggle. */
export function buttonRead(props: Record<string, unknown>, rowPullup: boolean): ButtonRead {
  const spec = buttonSpec(props)
  if (spec?.output === 'active-low') return { pullup: false, pressedLevel: 'low' }
  if (spec?.output === 'active-high') return { pullup: false, pressedLevel: 'high' }
  // A contact closes to ground under a pull-up, or to the supply over a pull-down.
  const closedLevel = rowPullup ? 'low' : 'high'
  const openLevel = rowPullup ? 'high' : 'low'
  // A normally closed contact is closed at rest and opens when pressed.
  return { pullup: rowPullup, pressedLevel: spec?.contact === 'nc' ? openLevel : closedLevel }
}

/** Whether the row's pull-up toggle means anything: a module with its own resistor ignores it. */
export function buttonRowPullupApplies(props: Record<string, unknown>): boolean {
  return (buttonSpec(props)?.output ?? 'contact') === 'contact'
}

/** One line for the shelf and the part menu. */
export function buttonSummary(spec: PartButtonSpec): string {
  if (spec.output === 'contact') return spec.contact === 'nc' ? 'Normally closed contact' : 'Normally open contact'
  return `Module output, ${spec.output === 'active-low' ? 'low' : 'high'} when pressed`
}

/**
 * How a lit button's lamp is fed, or null for a button with no lamp. One per
 * row: every row of a Button node is the part it names.
 */
export function buttonLamp(partId: unknown): LampFeed | null {
  const lamp = partById(String(partId ?? ''))?.lamp
  return lamp ? lampFeed(lamp) : null
}
