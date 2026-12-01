import type { NodePort } from '../../types'
import { buzzerInputs } from '../../state/peripherals/buzzer'
import { DMX_FIXTURE_NODE_TYPE, dmxFixtureInputs, dmxFixturePartMissing } from '../../state/peripherals/dmxFixture'
import { keypadOutputs } from '../../state/peripherals/keypad'
import { powerSwitchInputs, powerSwitchOutputs } from '../../state/peripherals/powerSwitch'
import { relayInputs } from '../../state/peripherals/relayModule'
import { unknownPartId } from './partResolution'

/**
 * Inputs that follow the selected board rather than the node type: a relay
 * module's channels, a MOSFET switch's On/Level pairs, a passive buzzer's
 * Pitch. Null for every other node, whose inputs are its library definition's.
 *
 * Every place that draws, normalises or creates one of these nodes asks here,
 * so a board with more channels cannot gain ports in one view and not another.
 * Pass the node's properties where it has them: a MOSFET switch carrying an
 * RGB strip trades its first three channels' ports for the strip's.
 *
 * Null as well for a part this version does not have: its channel count is
 * unknown, and deriving one (a single relay channel) dropped the real ports and
 * their wires on load. Callers then keep the node's saved ports, which are the
 * only truth there is (`keepsSavedPorts`).
 */
export function partDerivedInputs(nodeType: string, partId: unknown, properties?: Record<string, unknown>): NodePort[] | null {
  if (unknownPartId(nodeType, { partId }) !== null) return null
  if (nodeType === 'RelayOutput') return relayInputs(partId)
  if (nodeType === 'PowerSwitchOutput') return powerSwitchInputs(partId, properties)
  if (nodeType === 'BuzzerOutput') return buzzerInputs(partId)
  // A DMX fixture's channels follow the fixture part it names, or its channel count. A caller
  // with no properties cannot know either, and a part this version lacks keeps its saved ports.
  if (nodeType === DMX_FIXTURE_NODE_TYPE) return properties ? dmxFixtureInputs(properties) : null
  return null
}

/**
 * Outputs that follow the selected part: a keypad's keys, labelled with what
 * each is printed with. Null for every other node, whose outputs are its
 * library definition's, and for a part this version does not have (its keys are
 * unknown, so its saved outputs are kept as they are).
 */
export function partDerivedOutputs(nodeType: string, partId: unknown): NodePort[] | null {
  if (unknownPartId(nodeType, { partId }) !== null) return null
  if (nodeType === 'KeypadInput') return keypadOutputs(partId)
  // A protected switch publishes Fault and Power Good; a bare MOSFET board publishes nothing.
  if (nodeType === 'PowerSwitchOutput') return powerSwitchOutputs(partId)
  return null
}

/**
 * True when a part-backed node names a part this version does not have, so its
 * ports are whatever the file saved rather than anything derived or looked up.
 */
export function keepsSavedPorts(nodeType: string, properties: Record<string, unknown> | undefined): boolean {
  if (nodeType === DMX_FIXTURE_NODE_TYPE) return properties !== undefined && dmxFixturePartMissing(properties)
  return PART_BACKED_PORT_TYPES.has(nodeType) && unknownPartId(nodeType, properties) !== null
}

const PART_BACKED_PORT_TYPES: ReadonlySet<string> = new Set(['RelayOutput', 'PowerSwitchOutput', 'BuzzerOutput', 'KeypadInput'])
