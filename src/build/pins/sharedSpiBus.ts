// One SPI bus for every part the sketch drives through the `SPI` object.
//
// The generated sketch starts that object once (`codegen/helpers/spiBusCpp.ts`),
// so an SD card and a colour panel must share clock and data lines and differ
// only in chip select. On an ESP32 any pins can be those lines: whichever part
// is there first decides, and the next one joins it. A board whose `SPI` cannot
// be moved has its own rule (`boards/boardSpiPins.ts`).

import { tftTransportForProps, transportDisplayPinKeysForProps } from '../../state/nodeLibrary'
import type { StudioNode } from '../../state/graphStore'
import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import { boardOffersPins } from '../boards/boardPinPolicy'
import { fixedSpiPins } from '../boards/boardSpiPins'
import { integratedPinsFor } from '../boards/integratedBoardHardware'
import { collectPinUses } from '../hardwareManifest'
import { assignPartPins } from '../parts/partPinAssignment'
import type { SdSpiPins } from './sdPinDefaults'

export interface SharedSpiBus {
  sck: number
  mosi: number
  /** Null for a panel that wires no data-out line. */
  miso: number | null
}

/** Whether a node is a colour panel the sketch drives over `SPI`. */
export function isSpiPanel(node: StudioNode): boolean {
  return node.data.nodeType === 'TransportDisplay' && tftTransportForProps(node.data.properties) === 'spi'
}

/** The bus one part is on with these properties, or null when it is on none it can share. */
export function spiBusOf(
  node: StudioNode,
  properties: Record<string, unknown>,
  profile: PhysicalBoardProfile | undefined,
): SharedSpiBus | null {
  // A soldered part (a CYD's panel or card slot) is on tracks, not on pins
  // another part can be wired to.
  if (profile && integratedPinsFor(node.data.nodeType, properties, profile.id)) return null
  const pin = (key: string) => (typeof properties[key] === 'number' ? properties[key] as number : null)
  const card = node.data.nodeType === 'SDCard'
  if (!card && !isSpiPanel(node)) return null
  const sck = pin(card ? 'sdSckPin' : 'sckPin')
  const mosi = pin(card ? 'sdMosiPin' : 'mosiPin')
  if (sck === null || mosi === null) return null
  const hasMiso = card || transportDisplayPinKeysForProps(node.data.properties).includes('misoPin')
  const bus = { sck, mosi, miso: hasMiso ? pin(card ? 'sdMisoPin' : 'misoPin') : null }
  return boardOffersPins(profile, bus.miso === null ? { sck, mosi } : bus) ? bus : null
}

/** The bus a new card or panel should join, or null when it is the first. */
export function spiBusInUse(nodes: readonly StudioNode[], profile: PhysicalBoardProfile | undefined): SharedSpiBus | null {
  if (fixedSpiPins(profile)) return null
  for (const node of nodes) {
    const bus = spiBusOf(node, node.data.properties, profile)
    if (bus) return bus
  }
  return null
}

/** A panel's bus lines on `bus`. A missing MISO is left for the caller to place. */
export function panelPinsOnBus(bus: SharedSpiBus): Record<string, number> {
  return { sckPin: bus.sck, mosiPin: bus.mosi, ...(bus.miso === null ? {} : { misoPin: bus.miso }) }
}

/**
 * An SD card's pins on `bus`: the shared lines, with a select of its own. The
 * board's usual card pins serve for the select, and for MISO when the bus has
 * none, unless something in `nodes` holds them.
 */
export function cardPinsOnBus(
  bus: SharedSpiBus,
  usual: SdSpiPins,
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  nodes: StudioNode[],
): SdSpiPins {
  const taken = new Set([...collectPinUses(nodes, fqbn).map((use) => use.pin), bus.sck, bus.mosi])
  const missing = [
    ...(taken.has(usual.cs) ? [{ key: 'cs' }] : []),
    ...(bus.miso === null && taken.has(usual.miso) ? [{ key: 'miso', capability: 'digitalInput' as const }] : []),
  ]
  const placed = missing.length > 0 ? assignPartPins(profile, fqbn, nodes, missing) : { ok: true as const, pins: {} }
  // With no pin left the usual ones stand, and the pin checks name the clash.
  return { ...usual, sck: bus.sck, mosi: bus.mosi, ...(bus.miso === null ? {} : { miso: bus.miso }), ...(placed.ok ? placed.pins : {}) }
}
