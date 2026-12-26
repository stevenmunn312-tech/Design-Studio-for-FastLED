// Starting pins for a part added in the hardware view.
//
// The generalisation of `nextFreeLedDataPin`: a part needs one or more pins,
// each possibly with a capability its role demands, and none of them may
// collide with a pin the graph already claims. This is what makes a part
// attached-by-construction to a known board — the property the whole two-view
// design rests on, since every pin bug found during hardware validation existed
// because a hardware node could be created with no board anywhere.

import type { StudioNode } from '../../state/graphStore'
import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import {
  pinSupports,
  pinWarningForCapability,
  type GpioCapability,
  type PinNote,
} from '../boards/boardGpio'
import { boardHasExplicitPinPool, boardPinTable } from '../boards/boardPinPolicy'
import { collectPinUses, type HardwarePinUse } from '../hardwareManifest'
import { profileI2cDefault } from '../boards/boardI2cDefaults'
import { pinCanDim } from '../boards/boardPwmPins'

/** One pin a part needs, and what it has to be able to do. */
export interface PartPinRequest {
  /** The node property this pin lands in — `pin`, `pinA`, `i2sSck`, … */
  key: string
  /**
   * The capability the role demands. Omit for a plain digital line.
   *
   * `analogInput` is the one that bites: a potentiometer on a pin with no ADC
   * reads garbage silently, and the pin numbers differ per chip — GPIO34 is
   * ADC1 on a classic ESP32 and has no ADC at all on an S3, which is exactly
   * how the old hardcoded default came to be wrong.
   */
  capability?: GpioCapability
  /**
   * Pins to try before the board's pool order, best first: the pin the part
   * already holds, or the board's own suggestion for this role. Each must
   * still be free, unreserved, capable and one the pool offers, so a
   * preference can only reorder the pool, never widen it.
   */
  preferred?: readonly number[]
  /** A dimmed output: pins `analogWrite` can dim are tried first. */
  pwm?: boolean
}

/** What a part's pins resolved to, or why they could not. */
export type PartPinAssignment =
  | { ok: true; pins: Record<string, number> }
  | { ok: false; reason: string }

function pinNotesByNumber(profile: PhysicalBoardProfile | undefined, fqbn: string): Map<number, PinNote> {
  const table = boardPinTable(profile, fqbn)
  return new Map((table?.recommended ?? []).map((note) => [note.pin, note]))
}

/**
 * Whether `pin` can do `capability` on this board.
 *
 * An unknown pin is allowed for digital roles and refused for `analogInput`.
 * That asymmetry is deliberate: almost every exposed pin can do digital, so
 * refusing unknowns there would leave boards with no pins at all, while
 * *guessing* that an unknown pin has an ADC is how a potentiometer ends up
 * reading nothing. Silence is cheaper than a wrong answer only in the second
 * case.
 */
function pinCan(notes: Map<number, PinNote>, pin: number, capability?: GpioCapability): boolean {
  if (!capability) return true
  const note = notes.get(pin)
  if (!note) return capability !== 'analogInput' && capability !== 'touch'
  return pinSupports(note, capability)
}

/**
 * Pins for a new part on this board, in preference order, skipping everything
 * the graph already uses.
 *
 * Preference mirrors `nextFreeLedDataPin`: the board profile's own safe
 * general-purpose pool first, then whatever its FQBN GPIO table recommends —
 * a profile knows which pads are actually broken out, and an FQBN only names a
 * chip, so a XIAO and a DevKitC-1 look identical to the table while only the
 * profile knows the difference.
 *
 * All-or-nothing: an encoder that can only place two of its three pins is not
 * half-added, because a part with a silently missing pin is worse than an
 * action that explains why it is unavailable.
 */
export interface PartPinOptions {
  /**
   * Whether the graph brings the Wi-Fi radio up, which takes ADC2 away from
   * analog reads. Only a caller holding the whole graph knows; left out, an
   * ADC2 pad is offered last for an analog role, as if the radio might be on.
   */
  wifiRadio?: boolean
}

/**
 * Analog pads the board brings out beyond its pool. The pool is safe
 * general-purpose pins, and on many boards (an Uno, a Pico) none of those has
 * an ADC: the analog header is listed on the pin map only.
 *
 * A pad the safety review cautions about is left out, since a boot strap must
 * not be picked automatically, unless it cannot drive anything (a classic
 * ESP32's GPIO34-39, ADC1) or the board has no other analog pin at all (an
 * ESP32-C6-DevKitC-1, whose every ADC pad carries a note).
 */
function analogPadPins(
  profile: PhysicalBoardProfile | undefined,
  notes: Map<number, PinNote>,
  pool: readonly number[],
): number[] {
  const cautioned = profile?.pinSafety?.useWithCaution ?? {}
  const pads = (profile?.pins ?? [])
    .filter((pad) => pad.availability !== 'unavailable')
    .flatMap((pad) => (pad.gpio === undefined ? [] : [pad.gpio]))
  const analog = [...new Set([...pads, ...Object.keys(cautioned).map(Number)])]
    .filter((pin) => {
      const note = notes.get(pin)
      return !!note && !pool.includes(pin) && pinSupports(note, 'analogInput')
    })
    .sort((a, b) => a - b)
  const plain = analog.filter((pin) =>
    !(String(pin) in cautioned) || !pinSupports(notes.get(pin)!, 'digitalOutput'))
  return plain.length > 0 || pool.some((pin) => pinCan(notes, pin, 'analogInput')) ? plain : analog
}

export function assignPartPins(
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  nodes: StudioNode[],
  requests: readonly PartPinRequest[],
  options: PartPinOptions = {},
): PartPinAssignment {
  const uses = collectPinUses(nodes)
  const taken = new Set(uses.map((use) => use.pin))
  const reserved = new Set(
    Object.keys(profile?.pinSafety?.boardReservedOrNotExposed ?? {}).map((key) => Number(key)),
  )
  const notes = pinNotesByNumber(profile, fqbn)

  /*
   * The profile's pool is an *allowlist*, not a preference: `BoardPinSafety`
   * is explicit that a pin absent from it reports as unknown, never safe,
   * because a map derived from the chip alone "will happily recommend a pin
   * nobody can reach with a jumper wire" — the XIAO's underside pads being the
   * case that motivated it. So the FQBN table is a fallback for profiles that
   * carry no safety data at all, never a second chance for pins one excluded.
   * A custom board's pool is always explicit, so an empty one stays empty.
   */
  const pool = profile?.pinSafety?.safeGeneralPurpose
  const candidates: number[] = boardHasExplicitPinPool(profile)
    ? [...(pool ?? [])]
    : (boardPinTable(profile, fqbn)?.recommended ?? []).map((note) => note.pin)

  const pins: Record<string, number> = {}
  // Analog is the stricter capability: every analog-capable pin can also drive
  // a digital line, but not the reverse. Assigning digital first on a mixed
  // part (the XC4630's two sampled touch electrodes plus eleven strobes) lets
  // the strobes eat the ADC pins and then reports "no analog pin" on a board
  // that still had two. Analog first is the same order `assignPartPins` already
  // uses within a capability — clean, then warned — one level up.
  const ordered = [...requests].sort((left, right) => (
    Number(left.capability === 'analogInput' ? 0 : 1)
    - Number(right.capability === 'analogInput' ? 0 : 1)
  ))
  const analogPads = boardHasExplicitPinPool(profile) ? analogPadPins(profile, notes, candidates) : []
  // An analog role takes the I2C pair last, so a later sensor still has its bus.
  const bus = profileI2cDefault(profile)
  const busPins = new Set(bus ? [bus.sda.arduinoPin, bus.scl.arduinoPin] : [])
  const context = { wifiRadio: options.wifiRadio }
  for (const request of ordered) {
    // An analog input may also take the analog pads the pool leaves out,
    // after the pool's own pins.
    const analog = request.capability === 'analogInput'
    const pinsFor = analog
      ? [...candidates, ...analogPads].sort((a, b) => Number(busPins.has(a)) - Number(busPins.has(b)))
      : candidates
    // A caveat is role-specific. ADC2 is a poor automatic choice for an
    // analog input while Wi-Fi is active, but it is an ordinary GPIO for I2S,
    // SPI, and LED data. Keep applicable caveats last without penalising a
    // perfectly safe digital use of the same pad.
    const clean = pinsFor.filter((pin) => {
      const note = notes.get(pin)
      return !note || !pinWarningForCapability(note, request.capability, context)
    })
    const warned = pinsFor.filter((pin) => {
      const note = notes.get(pin)
      return Boolean(note && pinWarningForCapability(note, request.capability, context))
    })
    const preferred = (request.preferred ?? []).filter((pin) => pinsFor.includes(pin))
    // A pin that cannot dim still switches, so it is a last resort, not refused.
    const ordered = [...preferred, ...clean, ...warned]
      .sort((a, b) => (request.pwm ? Number(!pinCanDim(profile, a)) - Number(!pinCanDim(profile, b)) : 0))
    const pin = ordered.find((candidate) =>
      Number.isFinite(candidate)
      && !taken.has(candidate)
      && !reserved.has(candidate)
      && pinCan(notes, candidate, request.capability))
    if (pin === undefined) {
      return {
        ok: false,
        reason: noPinReason({
          profile, notes, reserved, uses, request, requestCount: requests.length,
          pool: analog && pool?.length ? [...new Set([...pool, ...analogPads])] : pool,
        }),
      }
    }
    pins[request.key] = pin
    // Claim it within this request too, so a part's own pins never collide.
    taken.add(pin)
  }
  return { ok: true, pins }
}

/** A board's spare pins: its allowlist, less anything it reserves. */
export function boardSparePins(
  profile: PhysicalBoardProfile | undefined,
  claimed: ReadonlySet<number>,
): number[] | null {
  if (!boardHasExplicitPinPool(profile)) return null
  const pool = profile?.pinSafety?.safeGeneralPurpose ?? []
  const reserved = profile?.pinSafety?.boardReservedOrNotExposed ?? {}
  return pool.filter((pin) => !(String(pin) in reserved) && !claimed.has(pin))
}

/** "GPIO 22 by Button, GPIO 27 by Real Time Clock SDA" */
function holderList(pins: readonly number[], uses: readonly HardwarePinUse[]): string {
  return pins.map((pin) => {
    // Pins handed out earlier in a retarget pass arrive as stand-in nodes;
    // they have no name worth repeating.
    const holder = uses.find((use) => use.pin === pin && !use.nodeId.startsWith('__claimed-'))
    return holder ? `GPIO ${pin} by ${holder.label}` : `GPIO ${pin}`
  }).join(', ')
}

/**
 * Why a part cannot be placed, in the board's own words.
 *
 * A profile that states its pad allowlist knows exactly which pins exist, so
 * it can say the board is full and who is holding the pins. A CYD brings out
 * two, and "No free GPIO on this board" read as a fault rather than a count.
 * Without that allowlist the pool came from the chip table, which is not a
 * claim about the board, so the message stays general.
 */
function noPinReason({ profile, pool, notes, reserved, uses, request, requestCount }: {
  profile: PhysicalBoardProfile | undefined
  pool: readonly number[] | undefined
  notes: Map<number, PinNote>
  reserved: ReadonlySet<number>
  uses: readonly HardwarePinUse[]
  request: PartPinRequest
  requestCount: number
}): string {
  const analog = request.capability === 'analogInput'
  if (profile?.custom && !pool?.length) {
    return `The ${profile.label} has no enabled general-purpose GPIO. Edit the custom board to expose one.`
  }
  if (!profile || !pool || pool.length === 0) {
    if (request.capability === 'touch') return 'No free touch-sensing pin on this board'
    return analog ? 'No free analog-capable pin on this board' : 'No free GPIO on this board'
  }
  const board = `The ${profile.label}`
  const taken = new Set(uses.map((use) => use.pin))
  const usable = pool.filter((pin) => !reserved.has(pin) && pinCan(notes, pin, request.capability))
  if (analog && usable.length === 0) return `${board} has no pin listed as analog-capable`
  // Only an ESP32, S2 or S3 senses touch on its own pins; any board reads a touch module.
  if (request.capability === 'touch' && usable.length === 0) {
    return `${board} has no touch-sensing pins. Use a touch module (such as a TTP223 board) instead.`
  }
  const spare = usable.filter((pin) => !taken.has(pin))
  const inUse = usable.filter((pin) => taken.has(pin))
  if (spare.length === 0) {
    return `${board} is full: its ${analog ? 'analog-capable ' : ''}spare pins are all in use `
      + `(${holderList(inUse, uses)}). Remove a part to free one.`
  }
  // Some pins are left, just not enough for every line this part needs.
  const left = spare.length === 1 ? '1 spare pin' : `${spare.length} spare pins`
  return `${board} has ${left} left (${spare.map((pin) => `GPIO ${pin}`).join(', ')}) `
    + `and this part needs ${requestCount}. Remove a part to free more.`
}
