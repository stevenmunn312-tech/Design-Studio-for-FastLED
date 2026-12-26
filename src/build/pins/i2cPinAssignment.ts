import type { StudioNode } from '../../state/graphStore'
import { collectPinUses } from '../hardwareManifest'
import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import { profileI2cDefault } from '../boards/boardI2cDefaults'
import { boardOffersPins } from '../boards/boardPinPolicy'
import { assignPartPins, type PartPinAssignment, type PartPinRequest } from '../parts/partPinAssignment'
import { busAssignmentFor, type BusRole } from './busTopology'
import { fixedSpiPins, spiPinsUnreachable, unreachableSpiReason, type BoardSpiPins } from '../boards/boardSpiPins'
import { isSpiPanel, panelPinsOnBus, spiBusInUse } from './sharedSpiBus'
import { powerSwitchPwmHz } from '../../state/peripherals/powerSwitch'

/** Use the collector's transport rules, including RTC mode and OLED module. */
export function i2cPinUses(nodes: StudioNode[], fqbn = '') {
  return collectPinUses(nodes, fqbn).filter((use) =>
    (use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)).kind === 'i2c')
}

/** Board SDA/SCL are shared by I2C devices, but never by unrelated hardware. */
export function assignBoardI2cPins(
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  nodes: StudioNode[],
  movingBus = false,
): PartPinAssignment {
  const defaults = profileI2cDefault(profile)
  if (!defaults) return { ok: false, reason: 'Choose SDA and SCL pins in the board settings first.' }
  const pins = { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
  if (pins.sdaPin === pins.sclPin || !boardOffersPins(profile, pins)) {
    return { ok: false, reason: 'Choose two different, enabled SDA and SCL pins in the board settings.' }
  }
  const conflict = collectPinUses(nodes, fqbn).find((use) => {
    if (use.pin !== pins.sdaPin && use.pin !== pins.sclPin) return false
    const bus = use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)
    return bus.kind !== 'i2c' || (!movingBus && bus.role !== (use.pin === pins.sdaPin ? 'sda' : 'scl'))
  })
  if (conflict) return {
    ok: false,
    reason: `GPIO ${conflict.pin} is needed for I2C but is used by ${conflict.label}. Move that hardware pin first.`,
  }
  return { ok: true, pins }
}

/**
 * A panel on a board whose `SPI` cannot be moved: its clock and data lines go
 * on the core's own pins, which only another SPI part may share.
 */
function assignFixedSpiPins(
  profile: PhysicalBoardProfile,
  fqbn: string,
  nodes: StudioNode[],
  spi: BoardSpiPins,
  requests: readonly PartPinRequest[],
): PartPinAssignment {
  if (spiPinsUnreachable(profile, spi)) return { ok: false, reason: unreachableSpiReason(profile, spi) }
  const byKey: Record<string, { pin: number; role: BusRole }> = {
    sckPin: { pin: spi.sck, role: 'sck' },
    mosiPin: { pin: spi.mosi, role: 'mosi' },
    misoPin: { pin: spi.miso, role: 'miso' },
  }
  const wanted = requests.flatMap((request) => (request.key in byKey ? [{ key: request.key, ...byKey[request.key] }] : []))
  const uses = collectPinUses(nodes, fqbn)
  for (const line of wanted) {
    const conflict = uses.find((use) => {
      if (use.pin !== line.pin) return false
      const bus = use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)
      return bus.kind !== 'spi' || bus.role !== line.role
    })
    if (conflict) return {
      ok: false,
      reason: `GPIO ${line.pin} is needed for SPI but is used by ${conflict.label}. Move that hardware pin first.`,
    }
  }
  return { ok: true, pins: Object.fromEntries(wanted.map((line) => [line.key, line.pin])) }
}

/**
 * The pins a board suggests for a part, or free ones when another part already
 * holds one of them. Only an ESP32 can route these lines to other pins; on any
 * other chip the suggestion stands and Checks names the conflict.
 */
export function suggestedPinsOrFree(
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  nodes: StudioNode[],
  suggested: Record<string, number>,
  requests: readonly PartPinRequest[],
): PartPinAssignment {
  const taken = new Set(collectPinUses(nodes, fqbn).map((use) => use.pin))
  const clash = Object.values(suggested).some((pin) => taken.has(pin))
  return clash && fqbn.startsWith('esp32:')
    ? assignPartPins(profile, fqbn, nodes, requests)
    : { ok: true, pins: suggested }
}

/** Shared assignment for shelf availability and creation of inputs and fixtures. */
export function assignHardwarePartPins(
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  nodes: StudioNode[],
  requests: readonly PartPinRequest[],
  nodeType: string,
  properties: Record<string, unknown>,
): PartPinAssignment {
  // A board that dims asks for pins that can; an eFuse only switches.
  const dims = nodeType === 'PowerSwitchOutput' && powerSwitchPwmHz(properties.partId) !== null
  if (dims) requests = requests.map((request) => ({ ...request, pwm: request.capability === 'digitalOutput' }))
  const probe: StudioNode = {
    id: '__new-part', position: { x: 0, y: 0 },
    data: {
      nodeType, label: nodeType, category: 'hardware', inputs: [], outputs: [],
      properties: { ...properties, sdaPin: 0, sclPin: 1 },
    },
  }
  const panel = isSpiPanel(probe)
  const spi = panel ? fixedSpiPins(profile) : undefined
  const shared = panel ? spiBusInUse(nodes, profile) : null
  if (!spi && !shared && i2cPinUses([probe], fqbn).length === 0) return assignPartPins(profile, fqbn, nodes, requests)
  const bus = spi && profile
    ? assignFixedSpiPins(profile, fqbn, nodes, spi, requests)
    : shared
      ? { ok: true as const, pins: Object.fromEntries(
          Object.entries(panelPinsOnBus(shared)).filter(([key]) => requests.some((request) => request.key === key))) }
      : assignBoardI2cPins(profile, fqbn, nodes)
  if (!bus.ok) return bus
  const remaining = requests.filter((request) => !(request.key in bus.pins))
  const assigned = assignPartPins(profile, fqbn, [
    ...nodes, { ...probe, data: { ...probe.data, properties: { ...properties, ...bus.pins } } },
  ], remaining)
  return assigned.ok ? { ok: true, pins: { ...assigned.pins, ...bus.pins } } : assigned
}
