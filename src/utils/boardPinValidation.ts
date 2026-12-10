/*
 * Pin rules: conflicts between nodes, deliberate sharing, I2C strap addresses,
 * and whether the selected board can do what each pin is asked to. Split from
 * validateGraph.ts, which still exports all of it.
 */
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { SPI_CHIPSETS } from '../state/nodeLibrary'
import { outputLedTotal } from '../state/output/ledOutputForm'
import { outputMirrorLeaders, outputRoutes } from '../state/output/outputRouting'
import { boardGpioInfo } from '../state/upload/uploadStore'
import { boardLacksPad, boardPinTable } from '../build/boards/boardPinPolicy'
import { capabilityLabel, MAX_PIN_NUMBER, pinSupports } from '../build/boards/boardGpio'
import { collectPinUses, type HardwarePinUse } from '../build/hardwareManifest'
import { boardSparePins } from '../build/parts/partPinAssignment'
import {
  findPinCollisions,
  findI2cAddressCollisions,
  pinCollisionMessage,
  addressCollisionMessage,
  busAssignmentFor,
  formatI2cAddress,
  i2cAddressFor,
  type AddressCollision,
} from '../build/pins/busTopology'
import { boardPinVerdict, selectedBoardResolution, selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { integratedPinsFor } from '../build/boards/integratedBoardHardware'
import type { PhysicalBoardProfile } from '../build/boards/boardProfiles'
import { pinWarningForCapability } from '../build/boards/boardGpio'
import { wifiRadioUsedIn } from '../build/wifiRadio'
import { partI2cAddressFacts } from '../build/parts/partI2cAddress'

/**
 * Pin uses that are a shared GPIO on purpose, as `nodeId:propertyKey` keys.
 *
 * LED outputs wired in parallel share a data pin deliberately — that is what
 * makes them one controller driving two panels — so the mirror's data pin is
 * dropped and the GPIO reads as the single assignment it is. A clocked chipset
 * (APA102, WS2801, HD108) carries its clock down the same cable, so a mirror
 * on the leader's clock pin is the same single assignment and is dropped too;
 * a mirror naming a different clock pin keeps its claim, since that pin is
 * not the shared one. Every other pin on those nodes still collides normally.
 *
 * Shared by both pin-collision walks (`findPinConflicts` for deploy validation,
 * `buildGraphDiagnostics` for the Graph Health drawer). They are separate
 * loops over the same data and have already drifted once: exempting only the
 * first left the drawer still calling a deliberately shared pin an error.
 */
export function deliberatelySharedPinUses(nodes: StudioNode[], edges: StudioEdge[]): Set<string> {
  const routes = outputRoutes(nodes)
  const leaders = outputMirrorLeaders(routes, edges)
  const byId = new Map(routes.map((route) => [route.id, route]))
  const shared = new Set<string>()
  for (const route of routes) {
    const leader = byId.get(leaders.get(route.id) ?? route.id)
    if (!leader || leader.id === route.id) continue
    shared.add(`${route.id}:dataPin`)
    const props = route.node.data.properties as Record<string, unknown>
    const leaderProps = leader.node.data.properties as Record<string, unknown>
    if (SPI_CHIPSETS.has(String(props.chipset ?? 'WS2812B')) && props.clockPin === leaderProps.clockPin) {
      shared.add(`${route.id}:clockPin`)
    }
  }
  return shared
}

/**
 * I2C devices in the graph, paired with the pin uses that place them on a bus.
 *
 * Address collisions need the node as well as its pins, so this is assembled
 * once and handed to the shared checker rather than re-derived by each walk.
 */
export function i2cDevices(nodes: StudioNode[]) {
  const uses = collectPinUses(nodes)
  return nodes
    .map((node) => ({
      nodeId: node.id,
      nodeType: node.data.nodeType,
      props: node.data.properties as Record<string, unknown>,
      uses: uses.filter((use) =>
        use.nodeId === node.id && busAssignmentFor(use.nodeType, use.propertyKey).kind === 'i2c'),
    }))
    .filter((device) => device.uses.length > 0)
}

/** The addresses the devices on one SDA/SCL pair answer to, each device's own counted once. */
function i2cBusAddresses(nodes: StudioNode[], sda: number, scl: number, except?: string): Set<number> {
  const role = (use: HardwarePinUse) => (use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)).role
  const used = new Set<number>()
  for (const device of i2cDevices(nodes)) {
    if (device.nodeId === except) continue
    if (device.uses.find((use) => role(use) === 'sda')?.pin !== sda) continue
    if (device.uses.find((use) => role(use) === 'scl')?.pin !== scl) continue
    const address = i2cAddressFor(device.nodeType, device.props)
    if (address !== null) used.add(address)
  }
  return used
}

/**
 * One device in an address clash that its own straps can move to an address
 * nothing on the bus answers to, and that address. Later devices are moved
 * before the first, which is usually the one the rest were wired around.
 */
export function freeStrapAddress(nodes: StudioNode[], collision: AddressCollision): { nodeId: string; address: string } | null {
  const used = i2cBusAddresses(nodes, collision.sda, collision.scl)
  const ids = [...new Set(collision.uses.map((use) => use.nodeId))]
  for (const nodeId of [...ids.slice(1), ids[0]]) {
    const node = nodes.find((entry) => entry.id === nodeId)
    if (!node) continue
    const props = node.data.properties as Record<string, unknown>
    const facts = partI2cAddressFacts(node.data.nodeType, props.partId)
    for (const candidate of facts?.addresses ?? []) {
      if (used.has(candidate)) continue
      const address = formatI2cAddress(candidate)
      // Only an address the part's own resolver reads back is offered.
      if (i2cAddressFor(node.data.nodeType, { ...props, i2cAddress: address }) !== candidate) continue
      return { nodeId, address }
    }
  }
  return null
}

/**
 * Whether `address` is still a strap position `nodeId`'s part offers and no
 * other device on its bus answers to: the re-check the Graph Health repair
 * makes before it writes, since the card may be older than the graph.
 */
export function i2cStrapAddressAvailable(nodes: StudioNode[], nodeId: string, address: string): boolean {
  const node = nodes.find((entry) => entry.id === nodeId)
  if (!node) return false
  const props = node.data.properties as Record<string, unknown>
  const value = i2cAddressFor(node.data.nodeType, { ...props, i2cAddress: address })
  if (value === null || value === i2cAddressFor(node.data.nodeType, props)) return false
  if (!partI2cAddressFacts(node.data.nodeType, props.partId)?.addresses.includes(value)) return false
  const device = i2cDevices(nodes).find((entry) => entry.nodeId === nodeId)
  const role = (use: HardwarePinUse) => (use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)).role
  const sda = device?.uses.find((use) => role(use) === 'sda')?.pin
  const scl = device?.uses.find((use) => role(use) === 'scl')?.pin
  if (sda === undefined || scl === undefined) return false
  return !i2cBusAddresses(nodes, sda, scl, nodeId).has(value)
}

/**
 * Pin faults for deploy validation.
 *
 * Bus-aware since displays made sharing normal: two I2C clients may share SDA
 * and SCL, and two SPI clients may share SCK/MOSI/MISO, so the old "any GPIO
 * claimed twice" rule would have reported correct wiring as broken. What each
 * pin *is* lives in build/pins/busTopology.ts; this function only formats the
 * verdict.
 */
export function findPinConflicts(nodes: StudioNode[], edges: StudioEdge[] = [], selectedFqbn = ''): string[] {
  const shared = deliberatelySharedPinUses(nodes, edges)
  const uses = collectPinUses(nodes, selectedFqbn)
  const conflicts = findPinCollisions(uses, shared).map(pinCollisionMessage)
  const addresses = findI2cAddressCollisions(i2cDevices(nodes))
    .filter((collision) => collision.uses.some((use) => use.nodeType !== 'DistanceInput'))
    .map(addressCollisionMessage)
  return [...conflicts, ...addresses].sort()
}

/**
 * Parallel runs share one array, so the leader's length is the one that reaches
 * the wire and a shorter run lights only the first part of it.
 *
 * A **warning**, not an error, because uneven parallel runs are a real build:
 * eight strips forming a star with four of them half length is exactly this
 * shape, and taking a prefix is what the designer wants there. Worth saying out
 * loud — it is also what an accidental size typo looks like — but never worth
 * blocking an upload over, so the copy describes the behaviour rather than
 * demanding a fix.
 */
export function findMirroredOutputMismatches(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  const routes = outputRoutes(nodes)
  const leaders = outputMirrorLeaders(routes, edges)
  const byId = new Map(routes.map((route) => [route.id, route]))
  const issues: string[] = []
  for (const route of routes) {
    const leaderId = leaders.get(route.id)
    if (!leaderId || leaderId === route.id) continue
    const leader = byId.get(leaderId)
    if (!leader) continue
    const mine = outputLedTotal(route.node.data.properties as Record<string, unknown>)
    const theirs = outputLedTotal(leader.node.data.properties as Record<string, unknown>)
    if (mine !== theirs) {
      const shorter = mine < theirs ? route.label : leader.label
      issues.push(`${route.label} (${mine} LEDs) and ${leader.label} (${theirs} LEDs) are wired in parallel on GPIO ${route.dataPin}, so both carry the same data and ${shorter} lights only the first ${Math.min(mine, theirs)} pixels of it. Intended for uneven runs; match their lengths or split the pin if it is not.`)
    }
  }
  return issues.sort()
}

export function isValidPinNumber(pin: number): boolean {
  return Number.isInteger(pin) && pin >= 0 && pin <= MAX_PIN_NUMBER
}

export function findPinRangeWarnings(nodes: StudioNode[]): string[] {
  const warnings = collectPinUses(nodes)
    .filter((use) => !isValidPinNumber(use.pin))
    .map((use) => use.pin === -1
      ? `${use.label} has no GPIO assigned yet, so it does nothing on the board. Pick one in its hardware panel.`
      : `${use.label} is set to ${use.pin}, which isn't a valid Arduino pin number (expected a whole number from 0–${MAX_PIN_NUMBER})`)
  return warnings.sort()
}

export interface BoardPinCompatibility {
  errors: string[]
  warnings: string[]
}

/**
 * Problems with the project's own custom board definition.
 *
 * A definition or GPIO-map problem blocks firmware: an unreadable or
 * unsupported map has no trustworthy pins, and the board never falls back to
 * another one. An unresolved default I2C pair or controller power method is a
 * warning: generated pin numbers stay as assigned, existing parts on missing
 * pads are reported by the exact-board check, and power belongs to the
 * electrical plan.
 */
export function findCustomBoardIssues(nodes: StudioNode[]): BoardPinCompatibility {
  const resolution = selectedBoardResolution(nodes)
  if (resolution.kind !== 'custom') return { errors: [], warnings: [] }
  const message = (text: string) => `Custom board: ${text}`
  return {
    errors: resolution.issues
      .filter((issue) => issue.scope === 'definition' || issue.scope === 'gpio')
      .map((issue) => message(issue.message)),
    warnings: resolution.issues
      .filter((issue) => issue.scope === 'i2c' || issue.scope === 'power')
      .map((issue) => message(issue.message)),
  }
}

/** The exact board a Board node names, stock or custom, if it resolves. */
export function selectedBoardProfile(nodes: StudioNode[]): PhysicalBoardProfile | undefined {
  return selectedPhysicalBoardProfile(nodes)
}

function endSentence(text = ''): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * Pin checks the FQBN cannot make.
 *
 * `findBoardPinCompatibility` above validates against the *chip*, which is why
 * a Seeed XIAO and an ESP32-S3-DevKitC-1 look identical to it — both are
 * `esp32:esp32:esp32s3`. The XIAO reaches GPIO39-42 only through underside
 * pads, so a microphone on GPIO39 passes every chip-level rule and still
 * cannot be wired. The Board node's profile is the only thing that knows.
 *
 * Silent when no Board node is present, when its profile carries no safety
 * data, or when a pin's standing is `unknown` — an allowlist is not exhaustive,
 * so absence is not evidence against a pin. The one exception is a pin the
 * board's physical pin map has no pad for as well (`boardLacksPad`): two
 * reviewed records agreeing it is not there is the Build Diagram's NOT ON
 * BOARD, and the upload gate must say the same.
 *
 * And silent for a board's own fitted hardware. A CYD's panel pins are
 * reserved *for* the panel, not denied *to* it: reporting them would make
 * every graph on that board unbuildable over wiring nobody chose and nobody
 * can change. `integratedPinsFor` is the same question `pinRetarget.ownedNow`
 * asks before every other rule, asked here rather than answered a second way.
 */
export function findExactBoardPinIssues(nodes: StudioNode[]): BoardPinCompatibility {
  return pinFindingMessages(exactBoardPinFindings(nodes))
}

/**
 * One pin check's verdict on one pin use, with the use it is about.
 *
 * The cards and repairs are built from these fields, never by matching a
 * part's label against the start of the message: two parts whose labels share
 * a prefix ("Button" and "Button 2") made "Move to a free pin" move the wrong
 * one.
 */
export interface BoardPinFinding {
  message: string
  nodeId: string
  propertyKey: string
  pin: number
  /** The pin is the board's own SDA/SCL default or another pin the board, not the part, owns. */
  boardDefault: boolean
}

export interface BoardPinFindings {
  errors: BoardPinFinding[]
  warnings: BoardPinFinding[]
}

function pinFindingMessages(findings: BoardPinFindings): BoardPinCompatibility {
  return {
    errors: findings.errors.map((finding) => finding.message),
    warnings: findings.warnings.map((finding) => finding.message),
  }
}

function pinFinding(use: HardwarePinUse, message: string): BoardPinFinding {
  return { message, nodeId: use.nodeId, propertyKey: use.propertyKey, pin: use.pin, boardDefault: use.boardDefault === true }
}

const byMessage = (a: BoardPinFinding, b: BoardPinFinding) => (a.message < b.message ? -1 : a.message > b.message ? 1 : 0)

/** `findExactBoardPinIssues`, with the pin use each finding is about. */
export function exactBoardPinFindings(nodes: StudioNode[]): BoardPinFindings {
  const profile = selectedBoardProfile(nodes)
  const errors: BoardPinFinding[] = []
  const warnings: BoardPinFinding[] = []
  if (!profile?.pinSafety) return { errors, warnings }
  const isOwnFittedPin = ownFittedPinTest(nodes, profile.id)
  const uses = collectPinUses(nodes)
  // A part left on a reserved pin after a board change is there because the
  // allocator had nowhere to move it. Saying so turns "pick another pin" into
  // the real repair when there is no other pin to pick.
  const spare = boardSparePins(profile, new Set(uses.map((use) => use.pin)))
  const full = spare !== null && spare.length === 0
    ? ` The ${profile.label} has no spare pin to move it to, so remove a part to free one.`
    : ''
  for (const use of uses) {
    if (!isValidPinNumber(use.pin)) continue
    if (isOwnFittedPin(use.nodeId, use.propertyKey, use.pin)) continue
    const verdict = boardPinVerdict(profile, use.pin)
    if (verdict.standing === 'reserved') {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which isn't available on a ${profile.label}: ${full ? endSentence(verdict.reason) + full : verdict.reason}`))
    } else if (verdict.standing === 'caution') {
      warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin} on a ${profile.label}: ${verdict.reason}`))
    } else if (boardLacksPad(profile, use.pin)) {
      // The chip has the pin but this board's pin map shows no header or pad
      // for it, which the Build Diagram draws as NOT ON BOARD. A warning, not
      // a blocker: several maps are still missing real pins (Teensy bottom
      // pads, Pro Micro, Nucleo-144 morpho, Grand Central), so the map may be
      // what is wrong. Reported, never rewritten: a saved project keeps its pin.
      warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which the ${profile.label} pin map does not show as a header pin or pad. Check the board before wiring it.`))
    }
  }
  return { errors, warnings }
}

/** Checks every generated pin role against the selected board's Arduino pin
 * table. Custom boards without a table keep the numeric-only fallback. */
/**
 * Whether a pin use is a board's own fitted wiring on `profileId`. Neither the
 * exact profile nor the chip table may report one: there is no other pin to
 * choose, so a caveat on it can only be read as a repair nobody can make.
 */
function ownFittedPinTest(nodes: StudioNode[], profileId: string | undefined) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return (nodeId: string, propertyKey: string, pin: number): boolean => {
    const node = byId.get(nodeId)
    if (!node || !profileId) return false
    const fitted = integratedPinsFor(
      String(node.data.nodeType),
      node.data.properties as Record<string, unknown>,
      profileId,
    )
    return fitted?.[propertyKey] === pin
  }
}

export function findBoardPinCompatibility(nodes: StudioNode[], selectedFqbn: string): BoardPinCompatibility {
  return pinFindingMessages(boardPinCompatibilityFindings(nodes, selectedFqbn))
}

/** `findBoardPinCompatibility`, with the pin use each finding is about. */
export function boardPinCompatibilityFindings(nodes: StudioNode[], selectedFqbn: string): BoardPinFindings {
  const profile = selectedBoardProfile(nodes)
  const gpio = profile
    ? boardPinTable(profile, selectedFqbn)
    : (selectedFqbn ? boardGpioInfo(selectedFqbn) : undefined)
  if (!gpio) return { errors: [], warnings: [] }
  const errors: BoardPinFinding[] = []
  const warnings: BoardPinFinding[] = []
  const isOwnFittedPin = ownFittedPinTest(nodes, profile?.id)
  // An ADC2 pin is only a problem for an analog read while the radio is up.
  const radio = wifiRadioUsedIn(nodes)
  for (const use of collectPinUses(nodes)) {
    if (!isValidPinNumber(use.pin) || !use.requirement) continue
    if (isOwnFittedPin(use.nodeId, use.propertyKey, use.pin)) continue
    // A part left on the board's audited SDA/SCL pair (`boardI2cDefaults.ts`)
    // is on pads the board itself documents for I2C; that record wins over the
    // chip table the way it wins over imported pin data. A pair the user moved
    // is checked like any other output line.
    if (use.boardDefault && busAssignmentFor(use.nodeType, use.propertyKey).kind === 'i2c') continue
    // A pin the chip offers but the exact board reserves is
    // `findExactBoardPinIssues`' error, in the board's own words.
    // `boardPinTable` withdraws it so the picker stops offering it; reporting
    // that withdrawal here as well would say it twice.
    if (profile && boardPinVerdict(profile, use.pin).standing === 'reserved'
      && !boardGpioInfo(selectedFqbn)?.caution.some((pin) => pin.pin === use.pin)) continue
    // Likewise a pin the board has no pad for, unless the chip itself cannot
    // use it (an ESP32's flash lines): that stays an error here, or the
    // no-pad warning would be all that stood before a build that fails.
    if (boardLacksPad(profile, use.pin)
      && !boardGpioInfo(selectedFqbn)?.caution.some((pin) => pin.pin === use.pin)) continue
    const unavailable = gpio.caution.find((pin) => pin.pin === use.pin)
    if (unavailable) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which is unavailable on the selected board: ${unavailable.note}`))
      continue
    }
    const pin = gpio.recommended.find((candidate) => candidate.pin === use.pin)
    if (!pin) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which isn't listed as a usable pin on the selected board`))
      continue
    }
    if (!pinSupports(pin, use.requirement.capability)) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which doesn't support ${capabilityLabel(use.requirement.capability)} on the selected board`))
      continue
    }
    if (use.requirement.pullup && !pinSupports(pin, 'pullup')) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which has no internal pull-up on the selected board`))
      continue
    }
    const warning = pinWarningForCapability(pin, use.requirement.capability, { wifiRadio: radio })
    if (warning) warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin}: ${warning}`))
  }
  return { errors: errors.sort(byMessage), warnings: warnings.sort(byMessage) }
}
