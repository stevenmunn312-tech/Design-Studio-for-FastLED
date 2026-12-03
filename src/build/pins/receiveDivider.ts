import { irReceiverNeedsDivider } from '../../state/peripherals/irModules'
import { distanceEchoNeedsDivider, distanceSensorTransport } from '../../state/peripherals/distanceSensor'
import { rs485NeedsReceiveDivider } from '../../state/peripherals/dmxTransceiver'

/** Shared by the Build Diagram and Hardware pin captions. */
const SOURCES: Record<string, { propertyKey: string; pads: readonly string[] }> = {
  'dmx-input': { propertyKey: 'dmxRxPin', pads: ['RO'] },
  'distance-input': { propertyKey: 'echoPin', pads: ['Echo', 'ECHO'] },
  'ir-input': { propertyKey: 'pin', pads: ['S'] },
}

/**
 * The line a part drives to 5 V and the pads it leaves from, or null when the
 * part's own output is already 3.3 V logic. Whether the divider is fitted also
 * needs the board: see `receiveDividerFitted`.
 */
export function receiveDividerSource(kind: string, partId: unknown, transport?: unknown) {
  if (kind === 'ir-input' && !irReceiverNeedsDivider(partId)) return null
  // A transceiver whose RO already swings to 3.3 V needs none.
  if (kind === 'dmx-input' && !rs485NeedsReceiveDivider(partId)) return null
  if (transport === 'i2c') return null
  // A module whose Echo already swings to 3.3 V needs none either.
  if (kind === 'distance-input' && !distanceEchoNeedsDivider(partId)) return null
  return SOURCES[kind] ?? null
}

/**
 * Whether a 5 V output needs the 1 kΩ / 2 kΩ divider before this board's pin.
 * A 5 V-logic board (AVR, Uno R4) takes 5 V on its inputs, and there the
 * divider's 3.3 V sits barely above the input-high threshold of 0.6 × VCC.
 */
export function receiveDividerFitted(logicVolts: number): boolean {
  return logicVolts < 4.5
}

/** Identify the assigned GPIO that must not be wired straight to a 5 V output on this board. */
export function dividedInputPinKey(nodeType: string, properties: Record<string, unknown>, logicVolts: number): string | null {
  if (!receiveDividerFitted(logicVolts)) return null
  const kind = ({
    DmxTransceiver: 'dmx-input',
    DistanceInput: 'distance-input',
    IRRemoteInput: 'ir-input',
  } as Record<string, string>)[nodeType]
  if (!kind) return null
  const transport = nodeType === 'DistanceInput'
    ? distanceSensorTransport(properties.partId)
    : undefined
  return receiveDividerSource(kind, properties.partId, transport)?.propertyKey ?? null
}
