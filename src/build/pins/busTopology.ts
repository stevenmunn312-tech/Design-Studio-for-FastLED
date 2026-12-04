import { pwmDriverAddress } from '../../state/peripherals/pwmDriver'
import { gpioExpanderAddress } from '../../state/peripherals/gpioExpander'
import { adcExpanderAddress } from '../../state/peripherals/adcExpander'
import { i2cMultiplexerAddress } from '../../state/peripherals/i2cMultiplexer'
import { powerMonitorAddress } from '../../state/peripherals/powerMonitor'
import { touchPadAddress } from '../../state/peripherals/touchPad'
import { motionVectorAddress } from '../../state/peripherals/motionVector'
import { environmentAddress } from '../../state/peripherals/environmentSensor'
import { lightSensorAddress } from '../../state/peripherals/lightSensor'
import { distanceSensorAddress } from '../../state/peripherals/distanceSensor'
import { rtcSpec } from '../../state/peripherals/rtcModule'
import { protectedSwitchSpec } from '../../state/peripherals/powerSwitch'

/**
 * Each I2C part that owns its address parsing. One table, so a part added
 * with a resolver cannot be left answering through the generic branch below.
 */
const PART_ADDRESS_RESOLVERS: Readonly<Record<string, (props: Record<string, unknown>) => number | null>> = {
  PwmDriverOutput: pwmDriverAddress,
  GpioExpander: gpioExpanderAddress,
  AdcExpander: adcExpanderAddress,
  I2cMultiplexer: i2cMultiplexerAddress,
  PowerMonitorInput: powerMonitorAddress,
  TouchPadInput: touchPadAddress,
  MotionVectorInput: motionVectorAddress,
  EnvironmentInput: environmentAddress,
  LightInput: lightSensorAddress,
  DistanceInput: distanceSensorAddress,
  // The chip's own fixed address, from the part's rtc block.
  RtcModule: (props) => rtcSpec(props.partId)?.i2cAddress ?? null,
  // A protected switch's current-limit rheostat, fixed by the board's strap.
  PowerSwitchOutput: (props) => protectedSwitchSpec(props.partId)?.currentLimit.i2cAddress ?? null,
}

// What a claimed GPIO actually *is*, so validation can tell a shared bus from a
// collision.
//
// The rule this replaces was "a GPIO claimed twice is an error", with one
// narrow exemption for mirrored LED outputs. That held while every part owned
// its pins outright. It stops holding the moment a build has two I2C devices —
// an RTC and an OLED share SDA and SCL by design, and a validator that calls
// that a fault teaches the user to ignore it, which is worse than not checking.
//
// Bus *instance* is derived from the pins rather than declared. Two SPI devices
// are on the same bus when they share a clock line; two I2C devices are on the
// same bus when they share both SDA and SCL. Deriving it means a board model
// that gains a second SPI host needs no change here, and it cannot disagree
// with the wiring the user actually entered.

/**
 * The electrical contract a pin use belongs to.
 *
 * `softspi` is a clock and data pair the firmware toggles with `digitalWrite`
 * (the SPI OLEDs and the MAX7219). Two such parts may share the pair, but not
 * with a part on the board's SPI host (`spi`): once the host starts, it owns
 * those pins. ESP32 core 3 then refuses `digitalWrite` on them without a
 * word, and an AVR's SPI hardware overrides the port, so the part stays dark.
 */
export type BusKind = 'i2c' | 'spi' | 'softspi' | 'i2s' | 'led' | 'none'

/**
 * What the pin does within that contract.
 *
 * `exclusive` is everything a peer may not co-drive: chip selects, reset,
 * data/command, backlight, interrupt lines, a button, a potentiometer.
 */
export type BusRole = 'sda' | 'scl' | 'sck' | 'mosi' | 'miso' | 'cs' | 'exclusive'

/** Roles a second device on the same bus may legitimately also drive. */
const SHAREABLE_ROLES: ReadonlySet<BusRole> = new Set<BusRole>(['sda', 'scl', 'sck', 'mosi', 'miso'])

export function isShareableRole(role: BusRole): boolean {
  return SHAREABLE_ROLES.has(role)
}

export interface BusAssignment {
  kind: BusKind
  role: BusRole
}

/**
 * Bus role per node type and pin property.
 *
 * Keyed by property rather than declared on the port, because these are
 * hardware fields with no port — an SD card carries no signal edge, and a
 * display's reset line never will. Adding a display part means adding rows
 * here; nothing else in this module needs to change.
 */
const BUS_ASSIGNMENTS: Record<string, Record<string, BusAssignment>> = {
  GpioExpander: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  AdcExpander: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  I2cMultiplexer: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
    resetPin: { kind: 'none', role: 'exclusive' },
  },
  RtcModule: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  PowerMonitorInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  EnvironmentInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  MotionVectorInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  TouchPadInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  DistanceInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
    xshutPin: { kind: 'none', role: 'exclusive' },
  },
  PwmDriverOutput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  // Only a protected switch claims these: its rheostat joins the board's bus.
  PowerSwitchOutput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  LightInput: {
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  // An SPI OLED's clock and data are bit-banged (`softspi`): another OLED or
  // a MAX7219 may share them, a part on the board's SPI host may not. Its
  // select, data/command and reset lines are its own. Three
  // exclusive pins rather than one is what separates a four-wire panel from a
  // two-wire module.
  //
  // Both transports are declared because one node covers both modules. Only the
  // chosen one contributes pin uses — `collectPinUses` asks the part which it
  // is — so the unused set here never fires rather than fabricating a claim.
  InfoDisplay: {
    sckPin: { kind: 'softspi', role: 'sck' },
    mosiPin: { kind: 'softspi', role: 'mosi' },
    csPin: { kind: 'softspi', role: 'cs' },
    dcPin: { kind: 'spi', role: 'exclusive' },
    resetPin: { kind: 'spi', role: 'exclusive' },
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  TransportDisplay: {
    sckPin: { kind: 'spi', role: 'sck' },
    mosiPin: { kind: 'spi', role: 'mosi' },
    misoPin: { kind: 'spi', role: 'miso' },
    csPin: { kind: 'spi', role: 'cs' },
    dcPin: { kind: 'spi', role: 'exclusive' },
    resetPin: { kind: 'spi', role: 'exclusive' },
    backlightPin: { kind: 'spi', role: 'exclusive' },
    // The touch header is a second describable SPI bus. Giving it the same
    // pin values as the display joins the buses; different clock/data values
    // keep it separate. Select and interrupt remain device-owned either way.
    touchCsPin: { kind: 'spi', role: 'cs' },
    touchIrqPin: { kind: 'spi', role: 'exclusive' },
    touchSckPin: { kind: 'spi', role: 'sck' },
    touchMosiPin: { kind: 'spi', role: 'mosi' },
    touchMisoPin: { kind: 'spi', role: 'miso' },
  },
  // Display (the document node) has no pins of its own — the panel it is
  // wired to owns the bus.
  // A TM1637 has two wires and no addresses, so it is not I2C however much the
  // pin count suggests it. Two modules cannot share a pair — each needs its
  // own — which is exactly what an exclusive role means.
  SegmentDisplay: {
    clkPin: { kind: 'none', role: 'exclusive' },
    dioPin: { kind: 'none', role: 'exclusive' },
    // MAX7219 lines. Its clock and data are a bit-banged shift-register bus
    // that an SPI OLED may share, which is why they cannot be judged by property
    // name alone — the same `clkPin` is exclusive on a TM1637. A pin use
    // carries its resolved role from collectPinUses for exactly this case.
    dinPin: { kind: 'softspi', role: 'mosi' },
    csPin: { kind: 'softspi', role: 'cs' },
    // An HT16K33 backpack, on the board's I2C bus.
    sdaPin: { kind: 'i2c', role: 'sda' },
    sclPin: { kind: 'i2c', role: 'scl' },
  },
  SDCard: {
    sdCsPin: { kind: 'spi', role: 'cs' },
    sdSckPin: { kind: 'spi', role: 'sck' },
    sdMosiPin: { kind: 'spi', role: 'mosi' },
    sdMisoPin: { kind: 'spi', role: 'miso' },
  },
  // I2S lines stay exclusive. A capture and a playback peripheral can share a
  // clock on some parts, but the generated firmware configures each peripheral
  // independently and has never been tested driving one shared clock — so the
  // model says exclusive until a bench result says otherwise. Claiming a
  // sharing capability the firmware does not implement is the failure mode
  // this whole module exists to avoid.
  MicInput: {
    i2sWs: { kind: 'i2s', role: 'exclusive' },
    i2sSck: { kind: 'i2s', role: 'exclusive' },
    i2sSd: { kind: 'i2s', role: 'exclusive' },
  },
  LineInput: {
    i2sMclk: { kind: 'i2s', role: 'exclusive' },
    i2sBclk: { kind: 'i2s', role: 'exclusive' },
    i2sLrclk: { kind: 'i2s', role: 'exclusive' },
    i2sDout: { kind: 'i2s', role: 'exclusive' },
  },
  Amplifier: {
    i2sBclk: { kind: 'i2s', role: 'exclusive' },
    i2sLrc: { kind: 'i2s', role: 'exclusive' },
    i2sDout: { kind: 'i2s', role: 'exclusive' },
  },
}

/**
 * A device's fixed I2C address, where the part has one.
 *
 * Fixed rather than a user field, following the part-options rule that a
 * dropdown is offered only where a choice genuinely exists: a DS3231 answers on
 * 0x68 and nothing the user does changes that. A part whose address *is*
 * strappable declares an `i2cAddress` property and is read from `props` here —
 * the SSD1306 OLED, whose 0x3C/0x3D is a solder blob on the module.
 *
 * A part carries the property whether or not its chosen module is on I2C, so an
 * SPI OLED still answers here. That is harmless: `findI2cAddressCollisions`
 * only judges a device that contributed SDA and SCL pin uses, and an SPI module
 * contributes neither.
 */
export function i2cAddressFor(nodeType: string, props: Record<string, unknown>): number | null {
  // A part with its own address resolver answers through it, so the collision
  // walk reads exactly what the firmware and the part's own validation read.
  // `Number('5A')` is NaN: an unprefixed hex pick, which the part resolvers
  // parse, was invisible here and two touch pads on one address went unseen.
  const resolver = PART_ADDRESS_RESOLVERS[nodeType]
  if (resolver) return resolver(props)
  // A strappable part carries its own setting; the fixed-address parts below
  // ignore it because nothing the user does changes what they answer to.
  const configured = Number(props.i2cAddress)
  if (Number.isInteger(configured) && configured >= 0x08 && configured <= 0x77) return configured
  return null
}

/** The bus contract for one pin use, or a plain exclusive claim. */
export function busAssignmentFor(nodeType: string, propertyKey: string): BusAssignment {
  const assignment = BUS_ASSIGNMENTS[nodeType]?.[propertyKey]
  if (assignment) return assignment
  // LED data and clock lines are their own thing: FastLED drives them directly
  // rather than through a shared SPI peripheral, so a second device on the same
  // pins is a collision even for an SPI chipset.
  if (nodeType === 'MatrixOutput' || nodeType === 'StereoVuMeter') {
    return { kind: 'led', role: 'exclusive' }
  }
  return { kind: 'none', role: 'exclusive' }
}

/** The minimum a pin use has to carry for this module to judge it. */
export interface BusPinUse {
  label: string
  nodeId: string
  nodeType: string
  propertyKey: string
  pin: number
  /**
   * Role resolved by the collector, where the property name alone cannot say.
   *
   * A `SegmentDisplay`'s `clkPin` is an exclusive two-wire clock on a TM1637
   * and a shareable shift-register clock on a MAX7219. Only the node's chosen
   * module distinguishes them, and `collectPinUses` is the walk that has it.
   */
  bus?: BusAssignment
}

export type PinCollisionReason =
  /** Neither use may share the pin with anything. */
  | 'exclusive'
  /** One use is a shareable bus line, the other is not — or they disagree on
   *  which kind of bus it is. */
  | 'mixed-role'
  /** Both are chip selects on the same SPI bus. */
  | 'duplicate-cs'
  /** A clock or data line the firmware toggles by hand, on a pin the board's SPI host drives. */
  | 'bit-banged'

export interface PinCollision {
  pin: number
  reason: PinCollisionReason
  uses: BusPinUse[]
}

export interface AddressCollision {
  address: number
  /** The SDA/SCL pair the colliding devices share. */
  sda: number
  scl: number
  uses: BusPinUse[]
}

/**
 * Every genuine pin collision in `uses`.
 *
 * `exempt` holds `nodeId:propertyKey` keys the caller has already decided are
 * deliberately shared — today, a mirrored LED output's data pin.
 *
 * The one walk both `findPinConflicts` and `buildGraphDiagnostics` call. They
 * were separate loops over the same data once and drifted, leaving the Graph
 * Health drawer calling a deliberately shared pin an error after deploy
 * validation had stopped doing so.
 */
export function findPinCollisions(
  uses: readonly BusPinUse[],
  exempt: ReadonlySet<string> = new Set(),
): PinCollision[] {
  const byPin = new Map<number, BusPinUse[]>()
  for (const use of uses) {
    if (exempt.has(`${use.nodeId}:${use.propertyKey}`)) continue
    const list = byPin.get(use.pin)
    if (list) list.push(use)
    else byPin.set(use.pin, [use])
  }

  const collisions: PinCollision[] = []
  for (const [pin, pinUses] of [...byPin].sort(([a], [b]) => a - b)) {
    if (pinUses.length < 2) continue
    const assignments = pinUses.map((use) => use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey))

    const allShareable = assignments.every((a) => isShareableRole(a.role))
    if (!allShareable) {
      // A shareable line meeting an exclusive one is not the same fault as two
      // exclusive claims, and the repair differs: move the exclusive pin, or
      // rethink the wiring entirely.
      const anyShareable = assignments.some((a) => isShareableRole(a.role))
      const allCs = assignments.every((a) => a.role === 'cs')
      collisions.push({
        pin,
        reason: allCs ? 'duplicate-cs' : anyShareable ? 'mixed-role' : 'exclusive',
        uses: pinUses,
      })
      continue
    }

    // Every use is a shareable line. They still have to agree on which bus and
    // which line: SPI clock and I2C clock on one pin is two peripherals fighting
    // over it, not one shared bus.
    const sameKind = assignments.every((a) => a.kind === assignments[0].kind)
    const sameRole = assignments.every((a) => a.role === assignments[0].role)
    if (!sameKind || !sameRole) {
      const kinds = new Set(assignments.map((a) => a.kind))
      const bitBanged = sameRole && kinds.size === 2 && kinds.has('spi') && kinds.has('softspi')
      collisions.push({ pin, reason: bitBanged ? 'bit-banged' : 'mixed-role', uses: pinUses })
    }
  }
  return collisions
}

/**
 * I2C devices sharing a bus and an address.
 *
 * Sharing SDA and SCL is correct; answering to the same address on them is not,
 * and it is the one I2C fault that looks exactly like a wiring problem from the
 * outside. Devices on different SDA/SCL pairs are different buses and may reuse
 * an address freely.
 */
export function findI2cAddressCollisions(
  devices: readonly { nodeId: string; nodeType: string; props: Record<string, unknown>; uses: readonly BusPinUse[] }[],
): AddressCollision[] {
  const byBusAddress = new Map<string, { address: number; sda: number; scl: number; uses: BusPinUse[] }>()

  for (const device of devices) {
    const address = i2cAddressFor(device.nodeType, device.props)
    if (address === null) continue
    const role = (use: BusPinUse) => use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)
    const sda = device.uses.find((use) => role(use).role === 'sda')
    const scl = device.uses.find((use) => role(use).role === 'scl')
    if (!sda || !scl) continue

    const key = `${sda.pin}:${scl.pin}:${address}`
    const entry = byBusAddress.get(key)
    if (entry) entry.uses.push(sda)
    else byBusAddress.set(key, { address, sda: sda.pin, scl: scl.pin, uses: [sda] })
  }

  return [...byBusAddress.values()]
    .filter((entry) => entry.uses.length > 1)
    
    .sort((a, b) => a.address - b.address)
}

/** Hex form used in every user-facing address message. */
export function formatI2cAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

/**
 * What the user should change, named per fault.
 *
 * "GPIO 21 is assigned to more than one pin" describes the collision without
 * helping anyone repair it, which is how a validation message becomes noise.
 */
export function pinCollisionFix(reason: PinCollisionReason): string {
  switch (reason) {
    case 'duplicate-cs':
      return 'Give each device on the bus its own chip-select pin — the select line is how the board picks which one it is talking to.'
    case 'mixed-role':
      return 'One of these is a shared bus line and the other is not, so they cannot share the pin. Move the non-bus role to a free GPIO.'
    case 'bit-banged':
      return 'An OLED or MAX7219 clocks its own data and cannot use the pins a colour panel, SD card or Ethernet module drives. Give its clock and data their own GPIOs.'
    case 'exclusive':
      return 'Assign a unique GPIO number to every listed hardware role.'
  }
}

export function pinCollisionTitle(collision: PinCollision): string {
  switch (collision.reason) {
    case 'duplicate-cs':
      return `GPIO ${collision.pin} is the chip select for two devices`
    case 'mixed-role':
      return `GPIO ${collision.pin} mixes a shared bus line with another role`
    case 'bit-banged':
      return `GPIO ${collision.pin} is shared with the SPI bus by a part that cannot use it`
    case 'exclusive':
      return `GPIO ${collision.pin} is assigned twice`
  }
}

/** One-line form for the deploy-validation list. */
export function pinCollisionMessage(collision: PinCollision): string {
  const labels = collision.uses.map((use) => use.label).join(', ')
  switch (collision.reason) {
    case 'duplicate-cs':
      return `GPIO ${collision.pin} is the chip select for more than one device: ${labels}`
    case 'mixed-role':
      return `GPIO ${collision.pin} mixes a shared bus line with another role: ${labels}`
    case 'bit-banged':
      return `GPIO ${collision.pin} is on the SPI bus, which an OLED or MAX7219 cannot share: ${labels}`
    case 'exclusive':
      return `GPIO ${collision.pin} is assigned to more than one pin: ${labels}`
  }
}

export function addressCollisionMessage(collision: AddressCollision): string {
  const labels = collision.uses.map((use) => use.label.replace(/ SDA$/, '')).join(', ')
  return `I2C address ${formatI2cAddress(collision.address)} answers for more than one device on SDA ${collision.sda} / SCL ${collision.scl}: ${labels}`
}
