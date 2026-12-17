import { boardPinVerdict, type PhysicalBoardProfile } from './boardProfiles'
import { BOARD_GPIO_BY_FQBN, type BoardGpio, type GpioCapability } from './boardGpio'

const DIGITAL_IO: readonly GpioCapability[] = ['digitalInput', 'digitalOutput', 'pullup']

/**
 * The GPIO table pin advice reads for the selected board.
 *
 * A custom board's table already combines its exposed slots, the module's
 * reviewed constraints and the chip's capabilities, so it replaces the target
 * table outright — even when it is empty.
 *
 * A stock profile can also expose a pad the generic module table calls
 * unavailable. ESP32-MINI-1 brings GPIO9 and GPIO10 out to a header, while
 * the classic ESP32 table marks GPIO6-11 as flash because that is true of a
 * WROOM module, and both boards share `esp32:esp32:esp32`. A pin this profile
 * exposes and does not reserve is a real pad, so the picker and the chip
 * check treat it as ordinary digital GPIO.
 *
 * The reverse holds too: a pin the chip table offers can be one this profile
 * reserves. The ESP32-S3 table only warns that GPIO33-37 are often octal
 * flash/PSRAM, but the DevKitC-1 profile names its N8R8 module, on which
 * GPIO35-37 are taken. The profile's reason replaces the generic warning and
 * the pin moves to the caution list with no capabilities, where the board
 * pinout already shows it as not available.
 *
 * And a chip pin the board never brings out (`boardLacksPad`: a XIAO
 * ESP32-S3's GPIO10-21, a CYD's on-board LED lines) leaves the picker the same
 * way, so it stops offering what the Build Diagram draws as not on the board.
 */
export function boardPinTable(profile: PhysicalBoardProfile | undefined, fqbn: string): BoardGpio | undefined {
  if (profile?.custom) return profile.custom.gpio
  const table = BOARD_GPIO_BY_FQBN[fqbn]
  if (!table || !profile?.pins?.length) return table
  // A signal on two pads (a Nucleo's Zio and morpho headers) is one GPIO.
  const rescued = profile.pins.filter((pin, index, pins) => {
    if (pin.gpio === undefined || pin.availability === 'unavailable') return false
    if (pins.findIndex((other) => other.gpio === pin.gpio) !== index) return false
    if (!table.caution.some((note) => note.pin === pin.gpio)) return false
    const standing = boardPinVerdict(profile, pin.gpio).standing
    return standing === 'safe' || standing === 'caution'
  })
  const reserved = table.recommended.flatMap((note) => {
    const verdict = boardPinVerdict(profile, note.pin)
    if (verdict.standing === 'reserved') return [{ pin: note.pin, note: verdict.reason, capabilities: [] }]
    if (boardLacksPad(profile, note.pin)) return [{ pin: note.pin, note: noPadReason(profile), capabilities: [] }]
    return []
  })
  if (rescued.length === 0 && reserved.length === 0) return table
  const rescuedGpios = new Set(rescued.map((pin) => pin.gpio))
  const reservedGpios = new Set(reserved.map((note) => note.pin))
  return {
    recommended: [
      ...table.recommended.filter((note) => !reservedGpios.has(note.pin)),
      ...rescued.map((pin) => ({
        pin: pin.gpio as number,
        label: pin.label,
        note: pin.note,
        capabilities: DIGITAL_IO,
      })),
    ].sort((left, right) => left.pin - right.pin),
    caution: [
      ...table.caution.filter((note) => !rescuedGpios.has(note.pin)),
      ...reserved,
    ].sort((left, right) => left.pin - right.pin),
    maxPin: table.maxPin,
  }
}

/**
 * Whether a stock board leaves this chip pin off its header.
 *
 * True only when both reviewed records agree the pin is not there: the
 * profile's pin safety (its pool) does not name it at all, and its physical
 * pin map has no available pad carrying it, which is the map the Build Diagram
 * draws from ("NOT ON BOARD"). A pin the safety review names stays with that
 * review's verdict, and a board with no pool or no pin map makes no claim.
 * A custom board's table is already only its own pads.
 */
export function boardLacksPad(profile: PhysicalBoardProfile | undefined, gpio: number): boolean {
  if (!profile || profile.custom || !boardHasExplicitPinPool(profile)) return false
  const pins = profile.pins ?? []
  if (!pins.some((pin) => pin.gpio !== undefined)) return false
  if (boardPinVerdict(profile, gpio).standing !== 'unknown') return false
  return !pins.some((pin) => (pin.gpio === gpio || pin.aliasGpios?.includes(gpio)) && pin.availability !== 'unavailable')
}

/** Why `boardLacksPad` withdrew a pin, in the picker's and the validator's words. */
export function noPadReason(profile: PhysicalBoardProfile): string {
  return `Not brought out to a header pin or pad on the ${profile.label}.`
}

/**
 * Whether the profile states its pin pool exhaustively.
 *
 * A stock profile with an empty safe list keeps its historical meaning —
 * unknown exposure, so callers fall back to the chip table. A custom board's
 * pool is always explicit: an empty one means no pin, never every pin.
 */
export function boardHasExplicitPinPool(profile: PhysicalBoardProfile | undefined): boolean {
  return !!profile?.custom || !!profile?.pinSafety?.safeGeneralPurpose.length
}

/**
 * Whether a preferred starting assignment (a peripheral's default bus or the
 * chip's I2S/SD defaults) can be used on this board as it stands.
 *
 * Stock defaults were reviewed against their own boards. On a custom board a
 * default is only a suggestion until every pin is one of its enabled GPIOs;
 * otherwise the caller allocates from the pool or reports the missing pads.
 */
export function boardOffersPins(
  profile: PhysicalBoardProfile | undefined,
  /** Pin property values, such as `{ sdaPin, sclPin }`. */
  pins: object,
): boolean {
  const table = profile?.custom?.gpio
  if (!table) return true
  return Object.values(pins).every((pin) => table.recommended.some((note) => note.pin === pin))
}
