import { partById } from '../../build/parts/partCatalogue'
import type { PartRs485Spec } from '../../build/parts/partCatalogue'
import type { StudioNode } from '../graphStore'
import { clampDmxUniverse } from './dmx'
import { partIdOrDefault } from './partSpec'

// The RS-485 transceiver a DMX512 input is wired through.
//
// `DMXInput` is a library node with three firmware sources, and only one of
// them is hardware: Art-Net and sACN arrive over the network and need no part,
// while DMX512 arrives on an XLR cable and needs a transceiver between the
// cable and a UART. So the transceiver is a bench part of its own
// (`DmxTransceiver`, hidden on the canvas, no ports), the way Audio reads a
// Microphone and a Clock set to DS3231 reads the DS3231: the DMX node keeps the
// source choice and the outputs, and the part carries only which module it is
// and its three GPIOs. The UART comes from the allocator
// (build/pins/uartAssignment.ts), never from the user.
//
// The default module is the common "C25B" MAX485 board. What differs between
// boards (supply, the level RO swings to, a fitted terminator) is the part's
// `rs485` block, read from the node's own `partId`; the DMX512 receive path
// is the same for every one of them.

export const DMX_TRANSCEIVER_PART_ID = 'max485-rs485-module'
export const DMX_TRANSCEIVER_NODE_TYPE = 'DmxTransceiver'

/** A receive output above this swings past what a 3.3 V controller pin takes. */
const RX_DIVIDER_ABOVE_V = 3.6

/** The part's rs485 block; `null` for an unknown part (a missing id is the default part). */
export function rs485Spec(partId: unknown): PartRs485Spec | null {
  return partById(partIdOrDefault(partId, DMX_TRANSCEIVER_PART_ID))?.rs485 ?? null
}

/**
 * Whether RO needs the 1 kΩ / 2 kΩ divider before a 3.3 V RX pin. An unknown
 * part is judged as needing it, because the divider costs nothing on a 3.3 V
 * output and omitting it can destroy a pin.
 */
export function rs485NeedsReceiveDivider(partId: unknown): boolean {
  const spec = rs485Spec(partId)
  return spec === null || spec.rxLogicVolts > RX_DIVIDER_ABOVE_V
}

/** The Build Diagram's wording for how RO reaches the controller. */
export function rs485RxLevelFact(spec: PartRs485Spec, dividerFitted: boolean): string {
  if (spec.rxLogicVolts > RX_DIVIDER_ABOVE_V && dividerFitted) {
    return `RO to RX through 1 kΩ, RX to GND through 2 kΩ (${spec.rxLogicVolts} V down to 3.3 V)`
  }
  return `RO to RX directly (${spec.rxLogicVolts} V logic${spec.rxLogicVolts > RX_DIVIDER_ABOVE_V ? ', a 5 V board input' : ''})`
}

/** The Build Diagram's wording for the bus terminator. */
export function rs485TerminationFact(spec: PartRs485Spec): string {
  return spec.terminationFitted
    ? `120 Ω fitted${spec.terminationRef ? ` (${spec.terminationRef})` : ''}: keep only on the last device in the chain`
    : 'none fitted: add 120 Ω across A and B on the last device in the chain'
}

/** The transceiver on the bench: the provider every DMX512 input on the board reads. */
export function dmxTransceiverIn<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T | null {
  return nodes.find((node) => node.data.nodeType === DMX_TRANSCEIVER_NODE_TYPE) ?? null
}

/** The DMX nodes in `nodes` whose firmware source is the wired DMX512 line. */
export function dmx512Inputs<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === 'DMXInput'
    && dmxUsesTransceiver(node.data.properties as Record<string, unknown>))
}

/** The DMX node's firmware sources: two network protocols and the wire. */
export const DMX_INPUT_MODES = ['Art-Net', 'sACN', 'DMX512'] as const
export type DmxInputMode = typeof DMX_INPUT_MODES[number]

export function dmxInputMode(properties: Record<string, unknown>): DmxInputMode {
  const mode = String(properties.inputMode ?? 'Art-Net')
  return (DMX_INPUT_MODES as readonly string[]).includes(mode) ? mode as DmxInputMode : 'Art-Net'
}

/** Whether this DMX node's firmware source is the wired DMX512 receiver. */
export function dmxUsesTransceiver(properties: Record<string, unknown>): boolean {
  return dmxInputMode(properties) === 'DMX512'
}

/** Whether this DMX node receives over the network (Art-Net or sACN): the
 *  modes that need Wi-Fi or Ethernet in firmware and a UDP listener in the
 *  preview helper, so both are held until the workspace is trusted. */
export function dmxUsesNetwork(properties: Record<string, unknown>): boolean {
  return !dmxUsesTransceiver(properties)
}

/** The protocol a network-mode node listens for, or null for the wire. */
export function dmxNetworkProtocol(properties: Record<string, unknown>): 'Art-Net' | 'sACN' | null {
  const mode = dmxInputMode(properties)
  return mode === 'DMX512' ? null : mode
}

/** Each protocol's registered UDP port; the `udpPort` property defaults to it. */
export const DMX_PROTOCOL_PORTS = { 'Art-Net': 6454, sACN: 5568 } as const

/** The UDP port a network-mode node listens on, in the helper and the
 *  sketch: the user's `udpPort`, except that the other protocol's
 *  registered port (the library default, or a value left behind by a switch)
 *  reads as this protocol's own, so changing the mode changes the port. */
export function dmxListenPort(properties: Record<string, unknown>): number {
  const protocol = dmxNetworkProtocol(properties) ?? 'Art-Net'
  const own = DMX_PROTOCOL_PORTS[protocol]
  const raw = Math.round(Number(properties.udpPort))
  if (!Number.isFinite(raw) || raw < 1 || raw > 65535) return own
  const other = protocol === 'sACN' ? DMX_PROTOCOL_PORTS['Art-Net'] : DMX_PROTOCOL_PORTS.sACN
  return raw === other ? own : raw
}

/** The universe a node listens to, in the helper, the preview and the sketch.
 *  sACN numbers universes from 1 and senders never send 0, so the Art-Net
 *  default of 0 reads as 1 in sACN mode. Left at 0, the sketch joined universe
 *  1's multicast group but kept only packets for universe 0, and heard nothing. */
export function dmxListenUniverse(properties: Record<string, unknown>): number {
  const universe = clampDmxUniverse(properties.universe ?? 0)
  return dmxNetworkProtocol(properties) === 'sACN' ? Math.max(1, universe) : universe
}

/** The E1.31 multicast group for a universe: 239.255.<hi>.<lo>. */
export function sacnMulticastGroup(universe: number): [number, number, number, number] {
  const u = Math.max(1, Math.min(63999, Math.round(universe)))
  return [239, 255, (u >> 8) & 0xff, u & 0xff]
}
