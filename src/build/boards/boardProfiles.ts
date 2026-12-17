import type { BuildTargetFamily } from '../buildProfile'
import { targetFamilyFromFqbn } from '../buildProfile'
import { BOARD_CAPABILITY_DATA, GENERATED_BOARD_PROFILES } from '../generated/boardCapabilityData'
import { boardI2cDefault } from './boardI2cDefaults'
import { boardPinSafetyOverride } from './boardPinSafetyOverrides'
import { CLASSIC_ESP32_RAM_BUDGET_BYTES, ESP32_S3_RAM_BUDGET_BYTES } from '../ramBudgets'
import { CUSTOM_BOARD_PROFILE_ID, type CustomBoardDefinition, type CustomBoardIssue } from './customBoard'
import type { BoardGpio } from './boardGpio'
import type { BoardI2cDefault } from './boardI2cDefaults'
import { resolveCustomBoard } from './customBoardProfile'
import type {
  BoardCapabilityData,
  BoardPeripheralPins,
  BoardPinSafety,
  BoardRenderAsset,
} from './boardCapabilities'

// Re-exported so consumers keep importing board types from this one module.
export type { BoardCapabilityData, BoardPeripheralPins, BoardPinSafety, BoardRenderAsset }

export type BoardProfileConfidence = 'manufacturer-verified' | 'pinout-verified' | 'visual-match-only' | 'user-defined'
export type BoardPinRole = 'gpio' | 'power-in' | 'power-out' | 'ground' | 'usb' | 'analog' | 'reserved'
export type BoardPinLabelAlign = 'left' | 'right' | 'top' | 'bottom'
export type BoardPinAvailability = 'available' | 'unavailable'

export interface PhysicalBoardPinAnchor {
  id: string
  x: number
  y: number
  labelAlign: BoardPinLabelAlign
}

export interface PhysicalBoardPinProfile {
  id: string
  label: string
  role: BoardPinRole
  anchorId: string
  availability?: BoardPinAvailability
  gpio?: number
  /**
   * Other core pin numbers for this same pad: the ATmega32U4's A6-A11 are
   * D4, D6, D8, D9, D10 and D12 again. A wire to an alias lands on this pad.
   */
  aliasGpios?: readonly number[]
  note?: string
  /** A power input's rated range, where it is not a 5 V pin. The power plan
   *  feeds a controller converter only into an input whose range admits it. */
  inputVoltage?: { min: number; max: number }
}

/**
 * Wired Ethernet built into the board. Art-Net and NTP time sync use it in
 * place of Wi-Fi, as they would an Ethernet module on the bench.
 */
export interface BoardOnboardEthernet {
  /** The PHY, as Arduino-ESP32's `eth_phy_type_t` names it. */
  phy: 'ETH_PHY_LAN8720'
  phyAddress: number
  mdcPin: number
  mdioPin: number
  /** Powers the PHY or its clock oscillator. */
  powerPin: number
  /** Arduino-ESP32's `eth_clock_mode_t`: where the 50 MHz RMII clock comes from. */
  clockMode: 'ETH_CLOCK_GPIO0_IN'
}

export interface PhysicalBoardProfile {
  id: string
  label: string
  manufacturer: string
  model: string
  revision: string
  targetFamilies: BuildTargetFamily[]
  compatibleFqbns: string[]
  dimensionsMm: { width: number; height: number }
  confidence: BoardProfileConfidence
  /** Module silkscreen drawn on the schematic board graphic. Defaults to
   *  `model`, which is only right when the model name *is* the module name. */
  moduleSilk?: string
  previewSvg: string
  notes: string[]
  caveats: string[]
  sourceSummary: string
  pinAnchors?: PhysicalBoardPinAnchor[]
  pins?: PhysicalBoardPinProfile[]
  /** False for a board with no USB connector: its power-in pin is the only
   *  way to power it, and it is flashed through a USB-to-serial adapter. */
  hasUsb?: boolean
  onboardEthernet?: BoardOnboardEthernet
  /**
   * GPIOs the board itself drives out at 5 V logic through its own buffer
   * (QuinLED's LED terminals, Sparkle Motion's SIG pads). LED data on these
   * needs no external level shifter.
   */
  levelShiftedOutputs?: readonly number[]
  processor?: string
  memory?: { flashMb: number; psramMb: number }
  /** Graph-owned internal-RAM allowance after board/core runtime overhead. */
  internalRamBudgetBytes?: number
  /** PSRAM interface positively identified for this exact physical board.
   *  Presence makes the Board node's automatic PSRAM policy safe to enable;
   *  memory capacity alone is not enough because the build must select the
   *  module's actual QSPI/OPI bus mode. */
  psramMode?: 'opi' | 'qspi'
  pinSafety?: BoardPinSafety
  /** Prose safety commentary from the imported manifest. Displayed, never parsed. */
  safetyNotes?: string[]
  peripheralPins?: BoardPeripheralPins
  /** Present once the board has been imported from the Blender asset set;
   *  absent while the profile is still on the generated `previewSvg` placeholder. */
  render?: BoardRenderAsset
  /** Effective project profile only; never inserted into the stock catalogue.
   * An empty GPIO table is explicit exposure, not missing stock pin advice. */
  custom?: {
    definition: CustomBoardDefinition
    /** The stock template whose build settings this board inherits. */
    referenceLabel: string
    gpio: BoardGpio
    /** Absent when the requested pair is not on this board's enabled pins. */
    defaultI2c?: BoardI2cDefault
  }
}

export type BoardPinStanding = 'safe' | 'caution' | 'reserved' | 'unknown'

export interface BoardPinVerdict {
  standing: BoardPinStanding
  /** Why it is not plainly safe. Absent for `safe`, and for `unknown`, where
   *  the honest answer is that this profile carries no safety data yet. */
  reason?: string
}

function boardSvg(label: string, accent: string, portLabel: string, badge: string): string {
  return `
<svg viewBox="0 0 260 148" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}">
  <defs>
    <linearGradient id="board-surface" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#12333a"/>
      <stop offset="100%" stop-color="#0b171d"/>
    </linearGradient>
  </defs>
  <rect x="18" y="18" width="224" height="112" rx="16" fill="url(#board-surface)" stroke="${accent}" stroke-width="3"/>
  <rect x="192" y="42" width="30" height="22" rx="5" fill="#d7e3ea" opacity="0.88"/>
  <rect x="54" y="38" width="54" height="34" rx="8" fill="#0f2731" stroke="${accent}" stroke-width="2" opacity="0.9"/>
  <rect x="118" y="38" width="54" height="34" rx="8" fill="#13222a" stroke="#7ee2cf" stroke-width="2" opacity="0.74"/>
  <rect x="58" y="86" width="110" height="18" rx="8" fill="#0b1115" stroke="#4d6772" stroke-width="2"/>
  <g fill="#b3c6cf">
    <circle cx="40" cy="40" r="3"/><circle cx="40" cy="56" r="3"/><circle cx="40" cy="72" r="3"/><circle cx="40" cy="88" r="3"/><circle cx="40" cy="104" r="3"/>
    <circle cx="220" cy="76" r="3"/><circle cx="220" cy="92" r="3"/><circle cx="220" cy="108" r="3"/>
  </g>
  <text x="32" y="122" fill="#eef6f8" font-size="13" font-family="system-ui, sans-serif">${label}</text>
  <text x="32" y="32" fill="${accent}" font-size="11" font-family="system-ui, sans-serif">${badge}</text>
  <text x="198" y="80" fill="#d8e5ea" font-size="9" font-family="system-ui, sans-serif">${portLabel}</text>
</svg>`.trim()
}

function verticalAnchors(
  prefix: string,
  side: 'left' | 'right',
  labels: readonly string[],
  x: number,
  yStart: number,
  step: number,
): PhysicalBoardPinAnchor[] {
  return labels.map((_, index) => ({
    id: `${prefix}-${index + 1}`,
    x,
    y: yStart + (index * step),
    labelAlign: side,
  }))
}

/** `pins` with each pad's other core numbers set, keyed by its own number. */
function withAliases(
  pins: PhysicalBoardPinProfile[],
  aliases: Readonly<Record<number, readonly number[]>>,
): PhysicalBoardPinProfile[] {
  return pins.map((entry) => (entry.gpio !== undefined && aliases[entry.gpio]
    ? { ...entry, aliasGpios: aliases[entry.gpio] }
    : entry))
}

/** Arduino's leonardo and micro variants: A6-A11 are pins 24-29. */
const ATMEGA32U4_ANALOG_ALIASES = { 4: [24], 6: [25], 8: [26], 9: [27], 10: [28], 12: [29] } as const

function pin(
  id: string,
  label: string,
  role: BoardPinRole,
  anchorId: string,
  availability?: BoardPinAvailability,
  gpio?: number,
  note?: string,
): PhysicalBoardPinProfile {
  return { id, label, role, anchorId, availability, gpio, note }
}

const DEVKITC_J1_LABELS = [
  '3V3', '3V3', 'RST', '4', '5', '6', '7', '15', '16', '17', '18',
  '8', '3', '46', '9', '10', '11', '12', '13', '14', '5V', 'G',
] as const

const DEVKITC_J3_LABELS = [
  'G', 'TX', 'RX', '1', '2', '42', '41', '40', '39', '38', '37',
  '36', '35', '0', '45', '48', '47', '21', '20', '19', 'G', 'G',
] as const

const DEVKITC_PIN_ANCHORS = [
  ...verticalAnchors('j1', 'left', DEVKITC_J1_LABELS, 30, 88, 18),
  ...verticalAnchors('j3', 'right', DEVKITC_J3_LABELS, 330, 88, 18),
]

const DEVKITC_PINS: PhysicalBoardPinProfile[] = [
  pin('j1-1', '3V3', 'power-out', 'j1-1'),
  pin('j1-2', '3V3', 'power-out', 'j1-2'),
  pin('j1-3', 'RST', 'reserved', 'j1-3', undefined, undefined, 'Board reset / EN'),
  pin('j1-4', 'GPIO4', 'gpio', 'j1-4', undefined, 4),
  pin('j1-5', 'GPIO5', 'gpio', 'j1-5', undefined, 5),
  pin('j1-6', 'GPIO6', 'gpio', 'j1-6', undefined, 6),
  pin('j1-7', 'GPIO7', 'gpio', 'j1-7', undefined, 7),
  pin('j1-8', 'GPIO15', 'gpio', 'j1-8', undefined, 15),
  pin('j1-9', 'GPIO16', 'gpio', 'j1-9', undefined, 16),
  pin('j1-10', 'GPIO17', 'gpio', 'j1-10', undefined, 17),
  pin('j1-11', 'GPIO18', 'gpio', 'j1-11', undefined, 18),
  pin('j1-12', 'GPIO8', 'gpio', 'j1-12', undefined, 8),
  pin('j1-13', 'GPIO3', 'gpio', 'j1-13', undefined, 3),
  pin('j1-14', 'GPIO46', 'gpio', 'j1-14', undefined, 46, 'Input-only / strapping pin'),
  pin('j1-15', 'GPIO9', 'gpio', 'j1-15', undefined, 9),
  pin('j1-16', 'GPIO10', 'gpio', 'j1-16', undefined, 10),
  pin('j1-17', 'GPIO11', 'gpio', 'j1-17', undefined, 11),
  pin('j1-18', 'GPIO12', 'gpio', 'j1-18', undefined, 12),
  pin('j1-19', 'GPIO13', 'gpio', 'j1-19', undefined, 13),
  pin('j1-20', 'GPIO14', 'gpio', 'j1-20', undefined, 14),
  pin('j1-21', '5V', 'power-in', 'j1-21'),
  pin('j1-22', 'GND', 'ground', 'j1-22'),
  pin('j3-1', 'GND', 'ground', 'j3-1'),
  pin('j3-2', 'U0TXD / GPIO43', 'gpio', 'j3-2', undefined, 43, 'UART0 TX'),
  pin('j3-3', 'U0RXD / GPIO44', 'gpio', 'j3-3', undefined, 44, 'UART0 RX'),
  pin('j3-4', 'GPIO1', 'gpio', 'j3-4', undefined, 1),
  pin('j3-5', 'GPIO2', 'gpio', 'j3-5', undefined, 2),
  pin('j3-6', 'GPIO42', 'gpio', 'j3-6', undefined, 42),
  pin('j3-7', 'GPIO41', 'gpio', 'j3-7', undefined, 41),
  pin('j3-8', 'GPIO40', 'gpio', 'j3-8', undefined, 40),
  pin('j3-9', 'GPIO39', 'gpio', 'j3-9', undefined, 39),
  pin('j3-10', 'GPIO38 / RGB LED', 'gpio', 'j3-10', undefined, 38),
  pin('j3-11', 'GPIO37', 'gpio', 'j3-11', undefined, 37, 'Unavailable on octal flash/PSRAM variants'),
  pin('j3-12', 'GPIO36', 'gpio', 'j3-12', undefined, 36, 'Unavailable on octal flash/PSRAM variants'),
  pin('j3-13', 'GPIO35', 'gpio', 'j3-13', undefined, 35, 'Unavailable on octal flash/PSRAM variants'),
  pin('j3-14', 'GPIO0 / BOOT', 'gpio', 'j3-14', undefined, 0, 'Boot-strapping pin'),
  pin('j3-15', 'GPIO45', 'gpio', 'j3-15', undefined, 45, 'Strapping pin'),
  pin('j3-16', 'GPIO48', 'gpio', 'j3-16', undefined, 48, 'Drove the on-board RGB LED on the initial revision; v1.1 uses GPIO38'),
  pin('j3-17', 'GPIO47', 'gpio', 'j3-17', undefined, 47),
  pin('j3-18', 'GPIO21', 'gpio', 'j3-18', undefined, 21),
  pin('j3-19', 'USB_D+ / GPIO20', 'gpio', 'j3-19', undefined, 20, 'Native USB D+'),
  pin('j3-20', 'USB_D- / GPIO19', 'gpio', 'j3-20', undefined, 19, 'Native USB D-'),
  pin('j3-21', 'GND', 'ground', 'j3-21'),
  pin('j3-22', 'GND', 'ground', 'j3-22'),
]

// Silkscreen order, USB at the bottom, confirmed against two physical boards
// and the board render. The previous map came from a single seller listing
// image: it ran GPIO1..GPIO18 straight down the left rail, exposed GPIO33/34
// (which this board doesn't break out), and totalled 43 entries on a board
// named 44-pin. Only two of its 43 positions matched the real header.
const GENERIC_N16R8_LEFT_LABELS = [
  '3V3', '3V3', 'RST', '4', '5', '6', '7', '15', '16', '17', '18',
  '8', '19', '20', '3', '46', '9', '10', '11', '12', '3V3', 'GND',
] as const

const GENERIC_N16R8_RIGHT_LABELS = [
  'GND', '1', '2', 'TX', 'RX', '42', '41', '40', '39', '38', '37',
  '36', '35', '0', '45', '48', '47', '21', '14', '13', '5VIN', 'GND',
] as const

const GENERIC_N16R8_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', GENERIC_N16R8_LEFT_LABELS, 30, 78, 16),
  ...verticalAnchors('right', 'right', GENERIC_N16R8_RIGHT_LABELS, 354, 86, 16),
]

const GENERIC_N16R8_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', '3V3', 'power-out', 'left-2'),
  pin('left-3', 'RST', 'reserved', 'left-3', undefined, undefined, 'Board reset / EN'),
  pin('left-4', 'GPIO4', 'gpio', 'left-4', undefined, 4),
  pin('left-5', 'GPIO5', 'gpio', 'left-5', undefined, 5),
  pin('left-6', 'GPIO6', 'gpio', 'left-6', undefined, 6),
  pin('left-7', 'GPIO7', 'gpio', 'left-7', undefined, 7),
  pin('left-8', 'GPIO15', 'gpio', 'left-8', undefined, 15),
  pin('left-9', 'GPIO16', 'gpio', 'left-9', undefined, 16),
  pin('left-10', 'GPIO17', 'gpio', 'left-10', undefined, 17),
  pin('left-11', 'GPIO18', 'gpio', 'left-11', undefined, 18),
  pin('left-12', 'GPIO8', 'gpio', 'left-12', undefined, 8),
  pin('left-13', 'USB_D- / GPIO19', 'gpio', 'left-13', undefined, 19, 'Native USB D-'),
  pin('left-14', 'USB_D+ / GPIO20', 'gpio', 'left-14', undefined, 20, 'Native USB D+'),
  pin('left-15', 'GPIO3', 'gpio', 'left-15', undefined, 3),
  pin('left-16', 'GPIO46', 'gpio', 'left-16', undefined, 46, 'Input-only / strapping pin'),
  pin('left-17', 'GPIO9', 'gpio', 'left-17', undefined, 9),
  pin('left-18', 'GPIO10', 'gpio', 'left-18', undefined, 10),
  pin('left-19', 'GPIO11', 'gpio', 'left-19', undefined, 11),
  pin('left-20', 'GPIO12', 'gpio', 'left-20', undefined, 12),
  pin('left-21', '3V3', 'power-out', 'left-21'),
  pin('left-22', 'GND', 'ground', 'left-22'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'GPIO1', 'gpio', 'right-2', undefined, 1),
  pin('right-3', 'GPIO2', 'gpio', 'right-3', undefined, 2),
  pin('right-4', 'TX / GPIO43', 'gpio', 'right-4', undefined, 43, 'UART0 TX'),
  pin('right-5', 'RX / GPIO44', 'gpio', 'right-5', undefined, 44, 'UART0 RX'),
  pin('right-6', 'GPIO42', 'gpio', 'right-6', undefined, 42),
  pin('right-7', 'GPIO41', 'gpio', 'right-7', undefined, 41),
  pin('right-8', 'GPIO40', 'gpio', 'right-8', undefined, 40),
  pin('right-9', 'GPIO39', 'gpio', 'right-9', undefined, 39),
  pin('right-10', 'GPIO38', 'gpio', 'right-10', undefined, 38),
  pin('right-11', 'GPIO37', 'gpio', 'right-11', 'unavailable', 37, 'Unavailable on N16R8 modules — octal PSRAM uses it'),
  pin('right-12', 'GPIO36', 'gpio', 'right-12', 'unavailable', 36, 'Unavailable on N16R8 modules — octal PSRAM uses it'),
  pin('right-13', 'GPIO35', 'gpio', 'right-13', 'unavailable', 35, 'Unavailable on N16R8 modules — octal PSRAM uses it'),
  pin('right-14', 'GPIO0 / BOOT', 'gpio', 'right-14', undefined, 0, 'Boot-strapping pin'),
  pin('right-15', 'GPIO45', 'gpio', 'right-15', undefined, 45, 'Strapping pin'),
  pin('right-16', 'GPIO48', 'gpio', 'right-16', undefined, 48, 'Drives the on-board RGB LED'),
  pin('right-17', 'GPIO47', 'gpio', 'right-17', undefined, 47),
  pin('right-18', 'GPIO21', 'gpio', 'right-18', undefined, 21),
  pin('right-19', 'GPIO14', 'gpio', 'right-19', undefined, 14),
  pin('right-20', 'GPIO13', 'gpio', 'right-20', undefined, 13),
  pin('right-21', '5VIN', 'power-in', 'right-21', undefined, undefined, 'Use this 5VIN label for controller power discussions'),
  pin('right-22', 'GND', 'ground', 'right-22'),
]

// 30-pin DOIT-style DevKit v1 (ESP32-WROOM-32D, silk "ESP-32D"), USB at the
// bottom. Two 15-pin rails; GPIO0 is deliberately absent — the BOOT button is
// its only connection on this board, so there is nothing to wire to.
const ESP32D_LEFT_LABELS = [
  'EN', '36', '39', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', 'GND', 'VIN',
] as const

const ESP32D_RIGHT_LABELS = [
  '23', '22', 'TX0', 'RX0', '21', '19', '18', '5', 'TX2', 'RX2', '4', '2', '15', 'GND', '3V3',
] as const

const ESP32D_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', ESP32D_LEFT_LABELS, 30, 90, 22),
  ...verticalAnchors('right', 'right', ESP32D_RIGHT_LABELS, 330, 90, 22),
]

const INPUT_ONLY_NOTE = 'Input-only; no internal pull resistor'

const ESP32D_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'EN', 'reserved', 'left-1', undefined, undefined, 'Board reset — pull low to reset'),
  pin('left-2', 'GPIO36 / VP', 'gpio', 'left-2', undefined, 36, INPUT_ONLY_NOTE),
  pin('left-3', 'GPIO39 / VN', 'gpio', 'left-3', undefined, 39, INPUT_ONLY_NOTE),
  pin('left-4', 'GPIO34', 'gpio', 'left-4', undefined, 34, INPUT_ONLY_NOTE),
  pin('left-5', 'GPIO35', 'gpio', 'left-5', undefined, 35, INPUT_ONLY_NOTE),
  pin('left-6', 'GPIO32', 'gpio', 'left-6', undefined, 32),
  pin('left-7', 'GPIO33', 'gpio', 'left-7', undefined, 33),
  pin('left-8', 'GPIO25', 'gpio', 'left-8', undefined, 25, 'DAC1'),
  pin('left-9', 'GPIO26', 'gpio', 'left-9', undefined, 26, 'DAC2'),
  pin('left-10', 'GPIO27', 'gpio', 'left-10', undefined, 27),
  pin('left-11', 'GPIO14', 'gpio', 'left-11', undefined, 14),
  pin('left-12', 'GPIO12', 'gpio', 'left-12', undefined, 12, 'Strapping pin — must be low at boot'),
  pin('left-13', 'GPIO13', 'gpio', 'left-13', undefined, 13),
  pin('left-14', 'GND', 'ground', 'left-14'),
  pin('left-15', 'VIN', 'power-in', 'left-15', undefined, undefined, '5 V input — bypasses the USB regulator'),
  pin('right-1', 'GPIO23', 'gpio', 'right-1', undefined, 23, 'VSPI MOSI'),
  pin('right-2', 'GPIO22', 'gpio', 'right-2', undefined, 22, 'I2C SCL'),
  pin('right-3', 'TX0 / GPIO1', 'gpio', 'right-3', undefined, 1, 'UART0 TX — used by the USB serial bridge'),
  pin('right-4', 'RX0 / GPIO3', 'gpio', 'right-4', undefined, 3, 'UART0 RX — used by the USB serial bridge'),
  pin('right-5', 'GPIO21', 'gpio', 'right-5', undefined, 21, 'I2C SDA'),
  pin('right-6', 'GPIO19', 'gpio', 'right-6', undefined, 19, 'VSPI MISO'),
  pin('right-7', 'GPIO18', 'gpio', 'right-7', undefined, 18, 'VSPI SCK'),
  pin('right-8', 'GPIO5', 'gpio', 'right-8', undefined, 5, 'VSPI SS / strapping pin'),
  pin('right-9', 'TX2 / GPIO17', 'gpio', 'right-9', undefined, 17, 'UART2 TX'),
  pin('right-10', 'RX2 / GPIO16', 'gpio', 'right-10', undefined, 16, 'UART2 RX'),
  pin('right-11', 'GPIO4', 'gpio', 'right-11', undefined, 4),
  pin('right-12', 'GPIO2', 'gpio', 'right-12', undefined, 2, 'Strapping pin; drives the on-board blue LED'),
  pin('right-13', 'GPIO15', 'gpio', 'right-13', undefined, 15, 'Strapping pin'),
  pin('right-14', 'GND', 'ground', 'right-14'),
  pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Regulated 3.3 V output — not enough for an LED strip'),
]

// Silkscreen order with USB at the bottom, matching every other board here.
// The map used to be stored in a different orientation, which the pinout
// preview compensated for with a per-board rotate special case; it was also
// scrambled — no rotation of the real board produces it.
const XIAO_PIN_ANCHORS: PhysicalBoardPinAnchor[] = [
  ...verticalAnchors('left', 'left', ['D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V'], 24, 92, 30),
  ...verticalAnchors('right', 'right', ['D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], 276, 92, 30),
  { id: 'bottom-1', x: 92, y: 344, labelAlign: 'bottom' },
  { id: 'bottom-2', x: 140, y: 344, labelAlign: 'bottom' },
  { id: 'bottom-3', x: 188, y: 344, labelAlign: 'bottom' },
  { id: 'bottom-4', x: 236, y: 344, labelAlign: 'bottom' },
]

const XIAO_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D7 / GPIO44', 'gpio', 'left-1', undefined, 44, 'UART RX'),
  pin('left-2', 'D8 / GPIO7', 'gpio', 'left-2', undefined, 7, 'SPI SCK'),
  pin('left-3', 'D9 / GPIO8', 'gpio', 'left-3', undefined, 8, 'SPI MISO'),
  pin('left-4', 'D10 / GPIO9', 'gpio', 'left-4', undefined, 9, 'SPI MOSI'),
  pin('left-5', '3V3', 'power-out', 'left-5', undefined, undefined, 'Regulated 3.3 V output'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB VBUS'),
  pin('right-1', 'D6 / GPIO43', 'gpio', 'right-1', undefined, 43, 'UART TX'),
  pin('right-2', 'D5 / GPIO6', 'gpio', 'right-2', undefined, 6, 'I2C SCL'),
  pin('right-3', 'D4 / GPIO5', 'gpio', 'right-3', undefined, 5, 'I2C SDA'),
  pin('right-4', 'D3 / GPIO4', 'gpio', 'right-4', undefined, 4),
  pin('right-5', 'D2 / GPIO3', 'gpio', 'right-5', undefined, 3),
  pin('right-6', 'D1 / GPIO2', 'gpio', 'right-6', undefined, 2),
  pin('right-7', 'D0 / GPIO1', 'gpio', 'right-7', undefined, 1),
  pin('bottom-1', 'GPIO42 / D11', 'gpio', 'bottom-1', undefined, 42, 'Underside pad; Sense expansion / mic CLK'),
  pin('bottom-2', 'GPIO41 / D12', 'gpio', 'bottom-2', undefined, 41, 'Underside pad; Sense expansion / mic DATA'),
  pin('bottom-3', 'GPIO40 / MTDO', 'gpio', 'bottom-3', undefined, 40, 'Underside pad'),
  pin('bottom-4', 'GPIO39 / MTCK', 'gpio', 'bottom-4', undefined, 39, 'Underside pad'),
]

// Generic 38-pin ESP32-WROOM-32 dev board (NodeMCU-32S style), USB at the
// bottom. Unlike the 30-pin ESP-32D, this layout brings the module's SPI-flash
// pins out to the header; they are listed so a wire to one is rejected rather
// than silently accepted.
const DEVKIT38_LEFT_LABELS = [
  '3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26',
  '27', '14', '12', 'GND', '13', '9', '10', '11', 'VIN',
] as const

const DEVKIT38_RIGHT_LABELS = [
  'GND', '23', '22', 'TX0', 'RX0', '21', 'GND', '19', '18', '5',
  'TX2', 'RX2', '4', '0', '2', '15', '8', '7', '6',
] as const

const DEVKIT38_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', DEVKIT38_LEFT_LABELS, 30, 78, 16),
  ...verticalAnchors('right', 'right', DEVKIT38_RIGHT_LABELS, 354, 78, 16),
]

const DEVKIT38_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', 'EN', 'reserved', 'left-2', undefined, undefined, 'Board reset / enable'),
  pin('left-3', 'VP / GPIO36', 'gpio', 'left-3', undefined, 36, 'Input-only; no internal pull resistor'),
  pin('left-4', 'VN / GPIO39', 'gpio', 'left-4', undefined, 39, 'Input-only; no internal pull resistor'),
  pin('left-5', 'GPIO34', 'gpio', 'left-5', undefined, 34, 'Input-only; no internal pull resistor'),
  pin('left-6', 'GPIO35', 'gpio', 'left-6', undefined, 35, 'Input-only; no internal pull resistor'),
  pin('left-7', 'GPIO32', 'gpio', 'left-7', undefined, 32),
  pin('left-8', 'GPIO33', 'gpio', 'left-8', undefined, 33),
  pin('left-9', 'GPIO25', 'gpio', 'left-9', undefined, 25, 'DAC1'),
  pin('left-10', 'GPIO26', 'gpio', 'left-10', undefined, 26, 'DAC2'),
  pin('left-11', 'GPIO27', 'gpio', 'left-11', undefined, 27),
  pin('left-12', 'GPIO14', 'gpio', 'left-12', undefined, 14),
  pin('left-13', 'GPIO12', 'gpio', 'left-13', undefined, 12, 'Strapping pin - must be low at boot'),
  pin('left-14', 'GND', 'ground', 'left-14'),
  pin('left-15', 'GPIO13', 'gpio', 'left-15', undefined, 13),
  pin('left-16', 'GPIO9', 'gpio', 'left-16', 'unavailable', 9, 'Wired to the module SPI flash - not usable as GPIO'),
  pin('left-17', 'GPIO10', 'gpio', 'left-17', 'unavailable', 10, 'Wired to the module SPI flash - not usable as GPIO'),
  pin('left-18', 'GPIO11', 'gpio', 'left-18', 'unavailable', 11, 'Wired to the module SPI flash - not usable as GPIO'),
  pin('left-19', 'VIN', 'power-in', 'left-19', undefined, undefined, '5 V input - bypasses the USB regulator'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'GPIO23', 'gpio', 'right-2', undefined, 23, 'VSPI MOSI'),
  pin('right-3', 'GPIO22', 'gpio', 'right-3', undefined, 22, 'I2C SCL'),
  pin('right-4', 'TX0 / GPIO1', 'gpio', 'right-4', undefined, 1, 'UART0 TX - used by the USB serial bridge'),
  pin('right-5', 'RX0 / GPIO3', 'gpio', 'right-5', undefined, 3, 'UART0 RX - used by the USB serial bridge'),
  pin('right-6', 'GPIO21', 'gpio', 'right-6', undefined, 21, 'I2C SDA'),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'GPIO19', 'gpio', 'right-8', undefined, 19, 'VSPI MISO'),
  pin('right-9', 'GPIO18', 'gpio', 'right-9', undefined, 18, 'VSPI SCK'),
  pin('right-10', 'GPIO5', 'gpio', 'right-10', undefined, 5, 'VSPI SS / strapping pin'),
  pin('right-11', 'TX2 / GPIO17', 'gpio', 'right-11', undefined, 17, 'UART2 TX'),
  pin('right-12', 'RX2 / GPIO16', 'gpio', 'right-12', undefined, 16, 'UART2 RX'),
  pin('right-13', 'GPIO4', 'gpio', 'right-13', undefined, 4),
  pin('right-14', 'GPIO0 / BOOT', 'gpio', 'right-14', undefined, 0, 'Boot-strapping pin'),
  pin('right-15', 'GPIO2', 'gpio', 'right-15', undefined, 2, 'Strapping pin; drives the on-board LED'),
  pin('right-16', 'GPIO15', 'gpio', 'right-16', undefined, 15, 'Strapping pin'),
  pin('right-17', 'GPIO8', 'gpio', 'right-17', 'unavailable', 8, 'Wired to the module SPI flash - not usable as GPIO'),
  pin('right-18', 'GPIO7', 'gpio', 'right-18', 'unavailable', 7, 'Wired to the module SPI flash - not usable as GPIO'),
  pin('right-19', 'GPIO6', 'gpio', 'right-19', 'unavailable', 6, 'Wired to the module SPI flash - not usable as GPIO'),
]

// LOLIN S3, 20 + 20 header, USB at the bottom. Rail order read out of the
// board model's own silkscreen text objects, which are plain GPIO numbers.
// GPIO35-37 are absent from the header entirely on this N16R8 board - octal
// PSRAM uses them.
const LOLIN_S3_LEFT_LABELS = [
  '3V3', '3V3', 'RST', '4', '5', '6', '7', '15', '16', '17',
  '18', '8', '3', '46', '9', '10', '11', '12', '5V', 'GND',
] as const

const LOLIN_S3_RIGHT_LABELS = [
  'GND', '1', '2', '43', '44', '42', '41', '40', '39', '38',
  '0', '45', '48', '47', '21', '14', '13', 'GND', 'GND', 'GND',
] as const

const LOLIN_S3_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', LOLIN_S3_LEFT_LABELS, 30, 78, 16),
  ...verticalAnchors('right', 'right', LOLIN_S3_RIGHT_LABELS, 354, 78, 16),
]

const LOLIN_S3_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', '3V3', 'power-out', 'left-2'),
  pin('left-3', 'RST', 'reserved', 'left-3', undefined, undefined, 'Board reset / EN'),
  pin('left-4', 'GPIO4', 'gpio', 'left-4', undefined, 4),
  pin('left-5', 'GPIO5', 'gpio', 'left-5', undefined, 5),
  pin('left-6', 'GPIO6', 'gpio', 'left-6', undefined, 6),
  pin('left-7', 'GPIO7', 'gpio', 'left-7', undefined, 7),
  pin('left-8', 'GPIO15', 'gpio', 'left-8', undefined, 15),
  pin('left-9', 'GPIO16', 'gpio', 'left-9', undefined, 16),
  pin('left-10', 'GPIO17', 'gpio', 'left-10', undefined, 17),
  pin('left-11', 'GPIO18', 'gpio', 'left-11', undefined, 18),
  pin('left-12', 'GPIO8', 'gpio', 'left-12', undefined, 8),
  pin('left-13', 'GPIO3', 'gpio', 'left-13', undefined, 3),
  pin('left-14', 'GPIO46', 'gpio', 'left-14', undefined, 46, 'Input-only; no internal pull resistor'),
  pin('left-15', 'GPIO9', 'gpio', 'left-15', undefined, 9),
  pin('left-16', 'GPIO10', 'gpio', 'left-16', undefined, 10),
  pin('left-17', 'GPIO11', 'gpio', 'left-17', undefined, 11),
  pin('left-18', 'GPIO12', 'gpio', 'left-18', undefined, 12),
  pin('left-19', '5V', 'power-in', 'left-19', undefined, undefined, '5 V input - bypasses the USB regulator'),
  pin('left-20', 'GND', 'ground', 'left-20'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'GPIO1', 'gpio', 'right-2', undefined, 1),
  pin('right-3', 'GPIO2', 'gpio', 'right-3', undefined, 2),
  pin('right-4', 'TX / GPIO43', 'gpio', 'right-4', undefined, 43, 'UART0 TX'),
  pin('right-5', 'RX / GPIO44', 'gpio', 'right-5', undefined, 44, 'UART0 RX'),
  pin('right-6', 'GPIO42', 'gpio', 'right-6', undefined, 42),
  pin('right-7', 'GPIO41', 'gpio', 'right-7', undefined, 41),
  pin('right-8', 'GPIO40', 'gpio', 'right-8', undefined, 40),
  pin('right-9', 'GPIO39', 'gpio', 'right-9', undefined, 39),
  pin('right-10', 'GPIO38', 'gpio', 'right-10', undefined, 38),
  pin('right-11', 'GPIO0 / BOOT', 'gpio', 'right-11', undefined, 0, 'Boot-strapping pin'),
  pin('right-12', 'GPIO45', 'gpio', 'right-12', undefined, 45, 'Strapping pin'),
  pin('right-13', 'GPIO48', 'gpio', 'right-13', undefined, 48, 'Drives the on-board RGB LED'),
  pin('right-14', 'GPIO47', 'gpio', 'right-14', undefined, 47),
  pin('right-15', 'GPIO21', 'gpio', 'right-15', undefined, 21),
  pin('right-16', 'GPIO14', 'gpio', 'right-16', undefined, 14),
  pin('right-17', 'GPIO13', 'gpio', 'right-17', undefined, 13),
  pin('right-18', 'GND', 'ground', 'right-18'),
  pin('right-19', 'GND', 'ground', 'right-19'),
  pin('right-20', 'GND', 'ground', 'right-20'),
]

// Component side, USB at the bottom: 5V, GND and 3V3 sit beside the USB-C
// connector, GPIO0 and GPIO21 at the antenna end. The widely shared pinout
// image shows the underside with USB at the top, and the first import copied
// it without turning it over, so both rails ran backwards.
const C3_SUPER_MINI_LEFT_LABELS = ['0', '1', '2', '3', '4', '3V3', 'GND', '5V'] as const
const C3_SUPER_MINI_RIGHT_LABELS = ['21', '20', '10', '9', '8', '7', '6', '5'] as const

const C3_SUPER_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', C3_SUPER_MINI_LEFT_LABELS, 24, 92, 30),
  ...verticalAnchors('right', 'right', C3_SUPER_MINI_RIGHT_LABELS, 276, 92, 30),
]

const C3_SUPER_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'GPIO0 / A0', 'gpio', 'left-1', undefined, 0),
  pin('left-2', 'GPIO1 / A1', 'gpio', 'left-2', undefined, 1),
  pin('left-3', 'GPIO2 / A2', 'gpio', 'left-3', undefined, 2, 'Strapping pin'),
  pin('left-4', 'GPIO3 / A3', 'gpio', 'left-4', undefined, 3),
  pin('left-5', 'GPIO4 / A4 / SCK', 'gpio', 'left-5', undefined, 4),
  pin('left-6', '3V3', 'power-out', 'left-6'),
  pin('left-7', 'GND', 'ground', 'left-7'),
  pin('left-8', '5V', 'power-in', 'left-8'),
  pin('right-1', 'GPIO21 / TX', 'gpio', 'right-1', undefined, 21, 'UART0 TX'),
  pin('right-2', 'GPIO20 / RX', 'gpio', 'right-2', undefined, 20, 'UART0 RX'),
  pin('right-3', 'GPIO10', 'gpio', 'right-3', undefined, 10),
  pin('right-4', 'GPIO9 / SCL / BOOT', 'gpio', 'right-4', undefined, 9, 'Strapping pin, wired to the BOOT button'),
  pin('right-5', 'GPIO8 / SDA', 'gpio', 'right-5', undefined, 8, 'Strapping pin; drives the on-board blue LED'),
  pin('right-6', 'GPIO7 / SS', 'gpio', 'right-6', undefined, 7),
  pin('right-7', 'GPIO6 / MOSI', 'gpio', 'right-7', undefined, 6),
  pin('right-8', 'GPIO5 / A5 / MISO', 'gpio', 'right-8', undefined, 5),
]

// Component side, USB-C at the bottom, from a photographed board and the
// maker's pinout: ten 2.54 mm castellations a side, 5V, GND and 3V3 beside the
// USB-C, and five interior through-holes (`inner-N`, top to bottom) that the
// first import folded onto the rails at a 1.27 mm pitch. Pins are GPIO numbers.
const C6_SUPER_MINI_LEFT_LABELS = ['8', '9', '14', '15', '18', '19', '20', '3V3', 'GND', '5V'] as const
const C6_SUPER_MINI_RIGHT_LABELS = ['7', '6', '5', '4', '3', '2', '1', '0', 'RX', 'TX'] as const

const C6_SUPER_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', C6_SUPER_MINI_LEFT_LABELS, 24, 80, 26),
  ...verticalAnchors('right', 'right', C6_SUPER_MINI_RIGHT_LABELS, 276, 80, 26),
  ...verticalAnchors('inner', 'left', ['13', '12'], 72, 80, 26),
  { id: 'inner-3', x: 128, y: 100, labelAlign: 'left' as const },
  { id: 'inner-4', x: 118, y: 140, labelAlign: 'left' as const },
  { id: 'inner-5', x: 228, y: 128, labelAlign: 'right' as const },
]

const C6_SUPER_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'GPIO8', 'gpio', 'left-1', undefined, 8, 'Strapping pin; drives the on-board RGB LED'),
  pin('left-2', 'GPIO9', 'gpio', 'left-2', undefined, 9, 'Strapping pin, wired to the BOOT button'),
  pin('left-3', 'GPIO14', 'gpio', 'left-3', undefined, 14),
  pin('left-4', 'GPIO15', 'gpio', 'left-4', undefined, 15, 'Strapping pin; drives the on-board LED'),
  pin('left-5', 'GPIO18', 'gpio', 'left-5', undefined, 18),
  pin('left-6', 'GPIO19', 'gpio', 'left-6', undefined, 19),
  pin('left-7', 'GPIO20', 'gpio', 'left-7', undefined, 20),
  pin('left-8', '3V3', 'power-out', 'left-8'),
  pin('left-9', 'GND', 'ground', 'left-9'),
  pin('left-10', '5V', 'power-in', 'left-10'),
  pin('right-1', 'GPIO7', 'gpio', 'right-1', undefined, 7),
  pin('right-2', 'GPIO6', 'gpio', 'right-2', undefined, 6),
  pin('right-3', 'GPIO5', 'gpio', 'right-3', undefined, 5, 'Strapping pin'),
  pin('right-4', 'GPIO4', 'gpio', 'right-4', undefined, 4, 'Strapping pin'),
  pin('right-5', 'GPIO3', 'gpio', 'right-5', undefined, 3),
  pin('right-6', 'GPIO2', 'gpio', 'right-6', undefined, 2),
  pin('right-7', 'GPIO1', 'gpio', 'right-7', undefined, 1),
  pin('right-8', 'GPIO0', 'gpio', 'right-8', undefined, 0),
  pin('right-9', 'RX / GPIO17', 'gpio', 'right-9', undefined, 17, 'UART0 RX'),
  pin('right-10', 'TX / GPIO16', 'gpio', 'right-10', undefined, 16, 'UART0 TX'),
  pin('inner-1', 'GPIO13', 'gpio', 'inner-1', undefined, 13, 'Native USB D+'),
  pin('inner-2', 'GPIO12', 'gpio', 'inner-2', undefined, 12, 'Native USB D-'),
  pin('inner-3', 'GPIO22', 'gpio', 'inner-3', undefined, 22, 'Default I2C SCL'),
  pin('inner-4', 'GPIO21', 'gpio', 'inner-4', undefined, 21),
  pin('inner-5', 'GPIO23', 'gpio', 'inner-5', undefined, 23, 'Default I2C SDA'),
]

// Component side, USB-C at the bottom, from a photographed board and the
// maker's pinout: nine 2.54 mm castellations a side and four interior
// through-holes (`inner-N`, top to bottom). Pins are GPIO numbers.
const H2_SUPER_MINI_LEFT_LABELS = ['9', '10', '11', '12', '13', '14', '3V3', 'GND', '5V'] as const
const H2_SUPER_MINI_RIGHT_LABELS = ['8', '5', '4', '3', '2', '1', '0', 'RX', 'TX'] as const

const H2_SUPER_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', H2_SUPER_MINI_LEFT_LABELS, 24, 84, 28),
  ...verticalAnchors('right', 'right', H2_SUPER_MINI_RIGHT_LABELS, 276, 84, 28),
  ...verticalAnchors('inner', 'right', ['27', '26'], 228, 84, 28),
  { id: 'inner-3', x: 154, y: 120, labelAlign: 'right' as const },
  { id: 'inner-4', x: 128, y: 120, labelAlign: 'left' as const },
]

const H2_SUPER_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'GPIO9', 'gpio', 'left-1', undefined, 9, 'Strapping pin, wired to the BOOT button'),
  pin('left-2', 'GPIO10', 'gpio', 'left-2', undefined, 10),
  pin('left-3', 'GPIO11', 'gpio', 'left-3', undefined, 11),
  pin('left-4', 'GPIO12', 'gpio', 'left-4', undefined, 12, 'Default I2C SDA'),
  pin('left-5', 'GPIO13', 'gpio', 'left-5', undefined, 13, 'Drives the on-board LED; 32 kHz crystal pin'),
  pin('left-6', 'GPIO14', 'gpio', 'left-6', undefined, 14, '32 kHz crystal pin'),
  pin('left-7', '3V3', 'power-out', 'left-7'),
  pin('left-8', 'GND', 'ground', 'left-8'),
  pin('left-9', '5V', 'power-in', 'left-9'),
  pin('right-1', 'GPIO8', 'gpio', 'right-1', undefined, 8, 'Strapping pin; drives the on-board RGB LED'),
  pin('right-2', 'GPIO5', 'gpio', 'right-2', undefined, 5),
  pin('right-3', 'GPIO4', 'gpio', 'right-3', undefined, 4),
  pin('right-4', 'GPIO3', 'gpio', 'right-4', undefined, 3),
  pin('right-5', 'GPIO2', 'gpio', 'right-5', undefined, 2),
  pin('right-6', 'GPIO1', 'gpio', 'right-6', undefined, 1),
  pin('right-7', 'GPIO0', 'gpio', 'right-7', undefined, 0),
  pin('right-8', 'RX / GPIO23', 'gpio', 'right-8', undefined, 23, 'UART0 RX'),
  pin('right-9', 'TX / GPIO24', 'gpio', 'right-9', undefined, 24, 'UART0 TX'),
  pin('inner-1', 'GPIO27', 'gpio', 'inner-1', undefined, 27, 'Native USB D+'),
  pin('inner-2', 'GPIO26', 'gpio', 'inner-2', undefined, 26, 'Native USB D-'),
  pin('inner-3', 'GPIO25', 'gpio', 'inner-3', undefined, 25, 'Strapping pin'),
  pin('inner-4', 'GPIO22', 'gpio', 'inner-4', undefined, 22, 'Default I2C SCL'),
]

// Espressif's J1 and J3, module end at the top. Checked against the user guide's
// header tables and the v1.4 schematic.
const C6_DEVKITC_J1_LABELS = [
  '3V3', 'RST', '4', '5', '6', '7', '0', '1', '8', '10', '11', '2', '3', '5V', 'G', 'NC',
] as const

const C6_DEVKITC_J3_LABELS = [
  'G', 'TX', 'RX', '15', '23', '22', '21', '20', '19', '18', '9', 'G', '13', '12', 'G', 'NC',
] as const

const C6_DEVKITC_PIN_ANCHORS = [
  ...verticalAnchors('j1', 'left', C6_DEVKITC_J1_LABELS, 30, 88, 18),
  ...verticalAnchors('j3', 'right', C6_DEVKITC_J3_LABELS, 330, 88, 18),
]

const C6_DEVKITC_PINS: PhysicalBoardPinProfile[] = [
  pin('j1-1', '3V3', 'power-out', 'j1-1'),
  pin('j1-2', 'RST', 'reserved', 'j1-2', undefined, undefined, 'Board reset / EN'),
  pin('j1-3', 'GPIO4', 'gpio', 'j1-3', undefined, 4, 'Strapping pin (MTMS)'),
  pin('j1-4', 'GPIO5', 'gpio', 'j1-4', undefined, 5, 'Strapping pin (MTDI)'),
  pin('j1-5', 'GPIO6', 'gpio', 'j1-5', undefined, 6),
  pin('j1-6', 'GPIO7', 'gpio', 'j1-6', undefined, 7),
  pin('j1-7', 'GPIO0', 'gpio', 'j1-7', undefined, 0),
  pin('j1-8', 'GPIO1', 'gpio', 'j1-8', undefined, 1),
  pin('j1-9', 'GPIO8', 'gpio', 'j1-9', undefined, 8, 'Strapping pin; drives the on-board RGB LED'),
  pin('j1-10', 'GPIO10', 'gpio', 'j1-10', undefined, 10),
  pin('j1-11', 'GPIO11', 'gpio', 'j1-11', undefined, 11),
  pin('j1-12', 'GPIO2', 'gpio', 'j1-12', undefined, 2),
  pin('j1-13', 'GPIO3', 'gpio', 'j1-13', undefined, 3),
  pin('j1-14', '5V', 'power-in', 'j1-14'),
  pin('j1-15', 'GND', 'ground', 'j1-15'),
  pin('j1-16', 'NC', 'reserved', 'j1-16', undefined, undefined, 'Not connected'),
  pin('j3-1', 'GND', 'ground', 'j3-1'),
  pin('j3-2', 'TX / GPIO16', 'gpio', 'j3-2', undefined, 16, 'UART0 TX to the USB-to-UART bridge'),
  pin('j3-3', 'RX / GPIO17', 'gpio', 'j3-3', undefined, 17, 'UART0 RX from the USB-to-UART bridge'),
  pin('j3-4', 'GPIO15', 'gpio', 'j3-4', undefined, 15, 'Strapping pin'),
  pin('j3-5', 'GPIO23 / SDA', 'gpio', 'j3-5', undefined, 23),
  pin('j3-6', 'GPIO22 / SCL', 'gpio', 'j3-6', undefined, 22),
  pin('j3-7', 'GPIO21', 'gpio', 'j3-7', undefined, 21),
  pin('j3-8', 'GPIO20', 'gpio', 'j3-8', undefined, 20),
  pin('j3-9', 'GPIO19', 'gpio', 'j3-9', undefined, 19),
  pin('j3-10', 'GPIO18', 'gpio', 'j3-10', undefined, 18),
  pin('j3-11', 'GPIO9 / BOOT', 'gpio', 'j3-11', undefined, 9, 'Boot-strapping pin, wired to the BOOT button'),
  pin('j3-12', 'GND', 'ground', 'j3-12'),
  pin('j3-13', 'USB_D+ / GPIO13', 'gpio', 'j3-13', undefined, 13, 'Native USB D+'),
  pin('j3-14', 'USB_D- / GPIO12', 'gpio', 'j3-14', undefined, 12, 'Native USB D-'),
  pin('j3-15', 'GND', 'ground', 'j3-15'),
  pin('j3-16', 'NC', 'reserved', 'j3-16', undefined, undefined, 'Not connected'),
]

// LOLIN's J2 and J3, antenna at the top. Checked against the V4.0.0 schematic:
// A0 is the ESP8266's ADC behind a 220k/100k divider, and 5V is USB VBUS with
// no diode between them.
const D1_MINI_LEFT_LABELS = ['RST', 'A0', 'D0', 'D5', 'D6', 'D7', 'D8', '3V3'] as const
const D1_MINI_RIGHT_LABELS = ['TX', 'RX', 'D1', 'D2', 'D3', 'D4', 'G', '5V'] as const

const D1_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', D1_MINI_LEFT_LABELS, 24, 92, 30),
  ...verticalAnchors('right', 'right', D1_MINI_RIGHT_LABELS, 276, 92, 30),
]

const D1_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'RST', 'reserved', 'left-1', undefined, undefined, 'Board reset'),
  pin('left-2', 'A0', 'analog', 'left-2', undefined, 17, 'Analog input only, 0 to 3.2 V through the on-board divider'),
  pin('left-3', 'D0 / GPIO16', 'gpio', 'left-3', undefined, 16, 'No interrupt or PWM'),
  pin('left-4', 'D5 / GPIO14 / SCK', 'gpio', 'left-4', undefined, 14),
  pin('left-5', 'D6 / GPIO12 / MISO', 'gpio', 'left-5', undefined, 12),
  pin('left-6', 'D7 / GPIO13 / MOSI', 'gpio', 'left-6', undefined, 13),
  pin('left-7', 'D8 / GPIO15', 'gpio', 'left-7', undefined, 15, 'Boot-strapping pin, pulled low'),
  pin('left-8', '3V3', 'power-out', 'left-8'),
  pin('right-1', 'TX / GPIO1', 'gpio', 'right-1', undefined, 1, 'UART0 TX'),
  pin('right-2', 'RX / GPIO3', 'gpio', 'right-2', undefined, 3, 'UART0 RX'),
  pin('right-3', 'D1 / GPIO5 / SCL', 'gpio', 'right-3', undefined, 5),
  pin('right-4', 'D2 / GPIO4 / SDA', 'gpio', 'right-4', undefined, 4),
  pin('right-5', 'D3 / GPIO0', 'gpio', 'right-5', undefined, 0, 'Boot-strapping pin, pulled high'),
  pin('right-6', 'D4 / GPIO2', 'gpio', 'right-6', undefined, 2, 'Boot-strapping pin, pulled high; drives the on-board LED'),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', '5V', 'power-in', 'right-8', undefined, undefined, 'USB VBUS, joined to the connector with no diode'),
]

// Raspberry Pi's pins 21-40 down the left and 20-1 down the right: the
// datasheet's USB-up drawing turned round so USB is at the bottom.
const PICO_W_LEFT_LABELS = [
  'GP16', 'GP17', 'GND', 'GP18', 'GP19', 'GP20', 'GND', 'GP21', 'GP22', 'RUN',
  'GP26', 'GP27', 'AGND', 'GP28', 'ADC_VREF', '3V3', '3V3_EN', 'GND', 'VSYS', 'VBUS',
] as const

const PICO_W_RIGHT_LABELS = [
  'GP15', 'GP14', 'GND', 'GP13', 'GP12', 'GP11', 'GND', 'GP10', 'GP9', 'GP8',
  'GP7', 'GP6', 'GND', 'GP5', 'GP4', 'GP3', 'GND', 'GP2', 'GP1', 'GP0',
] as const

const PICO_W_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', PICO_W_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', PICO_W_RIGHT_LABELS, 330, 88, 18),
]

const PICO_W_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'GP16', 'gpio', 'left-1', undefined, 16),
  pin('left-2', 'GP17', 'gpio', 'left-2', undefined, 17),
  pin('left-3', 'GND', 'ground', 'left-3'),
  pin('left-4', 'GP18', 'gpio', 'left-4', undefined, 18),
  pin('left-5', 'GP19', 'gpio', 'left-5', undefined, 19),
  pin('left-6', 'GP20', 'gpio', 'left-6', undefined, 20),
  pin('left-7', 'GND', 'ground', 'left-7'),
  pin('left-8', 'GP21', 'gpio', 'left-8', undefined, 21),
  pin('left-9', 'GP22', 'gpio', 'left-9', undefined, 22),
  pin('left-10', 'RUN', 'reserved', 'left-10', undefined, undefined, 'Board reset; pull low to reset'),
  pin('left-11', 'GP26 / A0', 'gpio', 'left-11', undefined, 26),
  pin('left-12', 'GP27 / A1', 'gpio', 'left-12', undefined, 27),
  pin('left-13', 'AGND', 'ground', 'left-13', undefined, undefined, 'Analog ground for the ADC'),
  pin('left-14', 'GP28 / A2', 'gpio', 'left-14', undefined, 28),
  pin('left-15', 'ADC_VREF', 'reserved', 'left-15', undefined, undefined, 'ADC reference voltage'),
  pin('left-16', '3V3', 'power-out', 'left-16'),
  pin('left-17', '3V3_EN', 'reserved', 'left-17', undefined, undefined, 'Pull low to switch the 3V3 regulator off'),
  pin('left-18', 'GND', 'ground', 'left-18'),
  pin('left-19', 'VSYS', 'power-in', 'left-19', undefined, undefined, 'System input, 1.8 to 5.5 V; VBUS feeds it through an on-board Schottky diode'),
  pin('left-20', 'VBUS', 'power-out', 'left-20', undefined, undefined, 'USB 5 V, present only while USB is connected'),
  pin('right-1', 'GP15', 'gpio', 'right-1', undefined, 15),
  pin('right-2', 'GP14', 'gpio', 'right-2', undefined, 14),
  pin('right-3', 'GND', 'ground', 'right-3'),
  pin('right-4', 'GP13', 'gpio', 'right-4', undefined, 13),
  pin('right-5', 'GP12', 'gpio', 'right-5', undefined, 12),
  pin('right-6', 'GP11', 'gpio', 'right-6', undefined, 11),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'GP10', 'gpio', 'right-8', undefined, 10),
  pin('right-9', 'GP9', 'gpio', 'right-9', undefined, 9),
  pin('right-10', 'GP8', 'gpio', 'right-10', undefined, 8),
  pin('right-11', 'GP7', 'gpio', 'right-11', undefined, 7),
  pin('right-12', 'GP6', 'gpio', 'right-12', undefined, 6),
  pin('right-13', 'GND', 'ground', 'right-13'),
  pin('right-14', 'GP5', 'gpio', 'right-14', undefined, 5),
  pin('right-15', 'GP4', 'gpio', 'right-15', undefined, 4),
  pin('right-16', 'GP3', 'gpio', 'right-16', undefined, 3),
  pin('right-17', 'GND', 'ground', 'right-17'),
  pin('right-18', 'GP2', 'gpio', 'right-18', undefined, 2),
  pin('right-19', 'GP1', 'gpio', 'right-19', undefined, 1),
  pin('right-20', 'GP0', 'gpio', 'right-20', undefined, 0),
]

// PJRC's card turned round so USB is at the bottom: 33-41 and 13-23 down the
// left, 32-24 and 12-0 down the right. The underside pads are not drawn.
const TEENSY_41_LEFT_LABELS = [
  '33', '34', '35', '36', '37', '38', '39', '40', '41', 'GND', '13', '14',
  '15', '16', '17', '18', '19', '20', '21', '22', '23', '3V3', 'GND', 'VIN',
] as const

const TEENSY_41_RIGHT_LABELS = [
  '32', '31', '30', '29', '28', '27', '26', '25', '24', '3V3', '12', '11',
  '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0', 'GND',
] as const

const TEENSY_41_RAIL_ANCHORS = [
  ...verticalAnchors('left', 'left', TEENSY_41_LEFT_LABELS, 30, 78, 16),
  ...verticalAnchors('right', 'right', TEENSY_41_RIGHT_LABELS, 330, 78, 16),
]

/** One Teensy rail: its numbered pins keep their own Arduino numbers. */
function teensyRail(
  side: 'left' | 'right',
  labels: readonly string[],
  vinRange = '3.6 to 5.5 V',
): PhysicalBoardPinProfile[] {
  return labels.map((label, index) => {
    const id = `${side}-${index + 1}`
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === 'AGND') return pin(id, 'AGND', 'reserved', id, undefined, undefined, 'Analog ground, for sensitive analog signals only')
    if (label === '3V3') return pin(id, '3V3', 'power-out', id)
    if (label === 'VIN') {
      return pin(id, 'VIN', 'power-in', id, undefined, undefined, `${vinRange}; joined to USB 5 V unless the VIN-VUSB pads are cut`)
    }
    // The Teensy 3.6's DAC pads are analog-only: the core numbers them 66 and 67.
    if (label === 'A21' || label === 'A22') {
      return pin(id, `${label} / DAC${label === 'A21' ? 0 : 1}`, 'analog', id, undefined, label === 'A21' ? 66 : 67, 'Analog only, 3.3 V')
    }
    const gpio = Number(label)
    return pin(id, `Pin ${label}`, 'gpio', id, undefined, gpio, gpio === 13 ? 'Drives the on-board LED' : undefined)
  })
}

/**
 * Teensy pads on the board's underside, each named `under-<pin>`. The Build
 * Diagram draws them on the Underside view beside the board; the schematic
 * puts them in a row below the rails.
 */
function teensyUnderside(pads: readonly (readonly [number, string, string])[], y: number) {
  const anchors: PhysicalBoardPinAnchor[] = pads.map(([gpio], index) => ({
    id: `under-${gpio}`,
    x: 30 + ((300 * index) / Math.max(1, pads.length - 1)),
    y,
    labelAlign: 'bottom',
  }))
  const pins = pads.map(([gpio, label, note]) => pin(`under-${gpio}`, label, 'gpio', `under-${gpio}`, undefined, gpio, note))
  return { anchors, pins }
}

// PJRC's Teensy 4.1 back card: the two QSPI memory footprints. 49, 50 and
// 52-54 are shared by both; each is drawn on the upper footprint, where a
// single PSRAM chip goes, and 51 is the lower footprint's chip select.
const TEENSY_41_MEMORY_NOTE = 'Underside pad of the QSPI memory footprints: free only with no PSRAM or flash chip fitted'
const TEENSY_41_UNDERSIDE = teensyUnderside([
  [48, 'Pin 48 / QSPI CS0', TEENSY_41_MEMORY_NOTE],
  [49, 'Pin 49 / QSPI D1', TEENSY_41_MEMORY_NOTE],
  [50, 'Pin 50 / QSPI D2', TEENSY_41_MEMORY_NOTE],
  [51, 'Pin 51 / QSPI CS1', TEENSY_41_MEMORY_NOTE],
  [52, 'Pin 52 / QSPI D0', TEENSY_41_MEMORY_NOTE],
  [53, 'Pin 53 / QSPI CLK', TEENSY_41_MEMORY_NOTE],
  [54, 'Pin 54 / QSPI D3', TEENSY_41_MEMORY_NOTE],
], 478)

const TEENSY_41_PINS: PhysicalBoardPinProfile[] = [
  ...teensyRail('left', TEENSY_41_LEFT_LABELS),
  ...teensyRail('right', TEENSY_41_RIGHT_LABELS),
  ...TEENSY_41_UNDERSIDE.pins,
]

// Arduino's JP2 and JP1 turned USB-down: JP2 (D1/TX to D12) down the left and
// JP1 (VIN to D13) down the right. Pins are GPIO numbers, which is why the
// helper builds this board with the core's GPIO numbering.
const NANO_ESP32_LEFT_LABELS = [
  'TX', 'RX', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12',
] as const

const NANO_ESP32_RIGHT_LABELS = [
  'VIN', 'GND', 'B1', 'VBUS', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'B0', '3V3', 'D13',
] as const

const NANO_ESP32_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', NANO_ESP32_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', NANO_ESP32_RIGHT_LABELS, 330, 88, 18),
]

const NANO_ESP32_ADC2 = 'ADC2: analog reads conflict with Wi-Fi'

const NANO_ESP32_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D1 / TX / GPIO43', 'gpio', 'left-1', undefined, 43, 'UART0 TX; Serial is the USB port'),
  pin('left-2', 'D0 / RX / GPIO44', 'gpio', 'left-2', undefined, 44, 'UART0 RX; Serial is the USB port'),
  pin('left-3', 'RST', 'reserved', 'left-3', undefined, undefined, 'Board reset'),
  pin('left-4', 'GND', 'ground', 'left-4'),
  pin('left-5', 'D2 / GPIO5', 'gpio', 'left-5', undefined, 5),
  pin('left-6', 'D3 / GPIO6', 'gpio', 'left-6', undefined, 6),
  pin('left-7', 'D4 / GPIO7', 'gpio', 'left-7', undefined, 7),
  pin('left-8', 'D5 / GPIO8', 'gpio', 'left-8', undefined, 8),
  pin('left-9', 'D6 / GPIO9', 'gpio', 'left-9', undefined, 9),
  pin('left-10', 'D7 / GPIO10', 'gpio', 'left-10', undefined, 10),
  pin('left-11', 'D8 / GPIO17', 'gpio', 'left-11', undefined, 17),
  pin('left-12', 'D9 / GPIO18', 'gpio', 'left-12', undefined, 18),
  pin('left-13', 'D10 / GPIO21', 'gpio', 'left-13', undefined, 21),
  pin('left-14', 'D11 / GPIO38', 'gpio', 'left-14', undefined, 38),
  pin('left-15', 'D12 / GPIO47', 'gpio', 'left-15', undefined, 47),
  {
    ...pin('right-1', 'VIN', 'power-in', 'right-1', undefined, undefined, '6 to 21 V into the on-board buck; there is no 5 V input'),
    inputVoltage: { min: 6, max: 21 },
  },
  pin('right-2', 'GND', 'ground', 'right-2'),
  pin('right-3', 'B1 / GPIO0', 'gpio', 'right-3', undefined, 0, 'BOOT strapping pin and the RGB LED green; outputs only'),
  pin('right-4', 'VBUS', 'power-out', 'right-4', undefined, undefined, 'USB 5 V, present only while USB is connected'),
  pin('right-5', 'A7 / GPIO14', 'gpio', 'right-5', undefined, 14, NANO_ESP32_ADC2),
  pin('right-6', 'A6 / GPIO13', 'gpio', 'right-6', undefined, 13, NANO_ESP32_ADC2),
  pin('right-7', 'A5 / GPIO12', 'gpio', 'right-7', undefined, 12, `Default I2C SCL; ${NANO_ESP32_ADC2}`),
  pin('right-8', 'A4 / GPIO11', 'gpio', 'right-8', undefined, 11, `Default I2C SDA; ${NANO_ESP32_ADC2}`),
  pin('right-9', 'A3 / GPIO4', 'gpio', 'right-9', undefined, 4),
  pin('right-10', 'A2 / GPIO3', 'gpio', 'right-10', undefined, 3),
  pin('right-11', 'A1 / GPIO2', 'gpio', 'right-11', undefined, 2),
  pin('right-12', 'A0 / GPIO1', 'gpio', 'right-12', undefined, 1),
  pin('right-13', 'B0 / GPIO46', 'gpio', 'right-13', undefined, 46, 'Strapping pin and the RGB LED red; outputs only'),
  pin('right-14', '3V3', 'power-out', 'right-14'),
  pin('right-15', 'D13 / GPIO48', 'gpio', 'right-15', undefined, 48, 'SCK; drives the amber LED_BUILTIN'),
]

// Wireless-Tag's pinout drawing, RJ45 at the bottom. Each rail starts with
// three pins of the flashing header: EN, GND, 3V3 on the left and TXD0, RXD0,
// IO0 on the right.
const WT32_ETH01_LEFT_LABELS = [
  'EN', 'GND', '3V3', 'EN', 'IO32', 'IO33', 'IO5', 'IO17', 'GND', '3V3', 'GND', '5V', 'LINK',
] as const

const WT32_ETH01_RIGHT_LABELS = [
  'TXD0', 'RXD0', 'IO0', 'GND', 'IO39', 'IO36', 'IO15', 'IO14', 'IO12', 'IO35', 'IO4', 'IO2', 'GND',
] as const

const WT32_ETH01_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', WT32_ETH01_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', WT32_ETH01_RIGHT_LABELS, 330, 88, 18),
]

const WT32_ETH01_3V3 = 'Regulator output when 5V is fed, or a 3.3 V input in its place; never both'

const WT32_ETH01_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'EN', 'reserved', 'left-1', undefined, undefined, 'Enable; pull low to reset'),
  pin('left-2', 'GND', 'ground', 'left-2'),
  pin('left-3', '3V3', 'power-out', 'left-3', undefined, undefined, WT32_ETH01_3V3),
  pin('left-4', 'EN', 'reserved', 'left-4', undefined, undefined, 'Enable; pull low to reset'),
  pin('left-5', 'IO32 / CFG', 'gpio', 'left-5', undefined, 32, 'Default I2C SCL'),
  pin('left-6', 'IO33 / 485_EN', 'gpio', 'left-6', undefined, 33, 'Default I2C SDA'),
  pin('left-7', 'IO5 / RXD', 'gpio', 'left-7', undefined, 5, 'Strapping pin; UART2 RX, drives the RXD LED'),
  pin('left-8', 'IO17 / TXD', 'gpio', 'left-8', undefined, 17, 'UART2 TX, drives the TXD LED'),
  pin('left-9', 'GND', 'ground', 'left-9'),
  pin('left-10', '3V3', 'power-out', 'left-10', undefined, undefined, WT32_ETH01_3V3),
  pin('left-11', 'GND', 'ground', 'left-11'),
  pin('left-12', '5V', 'power-in', 'left-12', undefined, undefined, '5 V into the AMS1117 regulator; the board has no USB'),
  pin('left-13', 'LINK', 'reserved', 'left-13', undefined, undefined, 'Ethernet link LED output'),
  pin('right-1', 'TXD0 / IO1', 'gpio', 'right-1', undefined, 1, 'UART0 TX: the flashing and Serial port'),
  pin('right-2', 'RXD0 / IO3', 'gpio', 'right-2', undefined, 3, 'UART0 RX: the flashing and Serial port'),
  pin('right-3', 'IO0', 'reserved', 'right-3', 'unavailable', 0, 'Ethernet clock input; hold it to GND at reset to flash'),
  pin('right-4', 'GND', 'ground', 'right-4'),
  pin('right-5', 'IO39', 'gpio', 'right-5', undefined, 39, 'Input only'),
  pin('right-6', 'IO36', 'gpio', 'right-6', undefined, 36, 'Input only'),
  pin('right-7', 'IO15', 'gpio', 'right-7', undefined, 15, 'Strapping pin'),
  pin('right-8', 'IO14', 'gpio', 'right-8', undefined, 14),
  pin('right-9', 'IO12', 'gpio', 'right-9', undefined, 12, 'Strapping pin; must be low at reset'),
  pin('right-10', 'IO35', 'gpio', 'right-10', undefined, 35, 'Input only'),
  pin('right-11', 'IO4', 'gpio', 'right-11', undefined, 4),
  pin('right-12', 'IO2', 'gpio', 'right-12', undefined, 2, 'Strapping pin'),
  pin('right-13', 'GND', 'ground', 'right-13'),
]

const QUINLED_DIG_UNO_LABELS = {
  left: ['VIN', 'GND', 'BUTTON', 'Q2', 'Q1', '3V3', 'A0', '1WIRE'],
  right: ['Q4', 'Q3', 'LED2', 'LED1', 'GND', 'V+', 'SDA', 'SCL'],
} as const

const QUINLED_DIG_UNO_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', QUINLED_DIG_UNO_LABELS.left, 30, 88, 18),
  ...verticalAnchors('right', 'right', QUINLED_DIG_UNO_LABELS.right, 330, 88, 18),
]

const QUINLED_DIG_UNO_PINS: PhysicalBoardPinProfile[] = [
  {
    ...pin('left-1', 'VIN 5-24V', 'power-in', 'left-1', undefined, undefined, 'Main fused LED and controller supply'),
    inputVoltage: { min: 5, max: 24 },
  },
  pin('left-2', 'GND', 'ground', 'left-2'),
  pin('left-3', 'Button / GPIO0', 'gpio', 'left-3', undefined, 0, 'Dedicated active-low button input with onboard pull-up; boot-strapping pin'),
  pin('left-4', 'Q2 / GPIO12', 'gpio', 'left-4', undefined, 12, 'External GPIO; may be pulled low'),
  pin('left-5', 'Q1 / GPIO15', 'gpio', 'left-5', undefined, 15, 'External GPIO; may be pulled low'),
  pin('left-6', '3V3', 'power-out', 'left-6'),
  pin('left-7', 'A0 / GPIO36', 'analog', 'left-7', undefined, 36, 'Analog input only; no internal pull resistor'),
  pin('left-8', '1-wire / GPIO13', 'gpio', 'left-8', undefined, 13, 'Optional onboard DS18B20 connection'),
  pin('right-1', 'Q4 / GPIO32', 'gpio', 'right-1', undefined, 32, 'External GPIO; may be pulled high'),
  pin('right-2', 'Q3 / GPIO2', 'gpio', 'right-2', undefined, 2, 'External GPIO; may be pulled high'),
  pin('right-3', 'LED2 / GPIO3', 'gpio', 'right-3', undefined, 3, 'Unidirectional level-shifted output; also UART0 RX'),
  pin('right-4', 'LED1 / GPIO16', 'gpio', 'right-4', undefined, 16, 'Unidirectional level-shifted output'),
  pin('right-5', 'LED GND', 'ground', 'right-5'),
  pin('right-6', 'LED V+', 'power-out', 'right-6', undefined, undefined, 'Fused pass-through of the 5-24 V main input'),
  pin('right-7', 'SDA / GPIO21', 'gpio', 'right-7', undefined, 21, 'Default I2C SDA'),
  pin('right-8', 'SCL / GPIO22', 'gpio', 'right-8', undefined, 22, 'Default I2C SCL'),
]

const QUINLED_DIG_QUAD_LABELS = {
  left: ['VIN', 'BUTTON', 'Q2', 'Q1', '3V3', 'A0', '1WIRE'],
  right: ['GND', 'Q4', 'Q3', 'LED4', 'LED3', 'LED2', 'LED1', 'LED GND', 'LED V+'],
} as const

const QUINLED_DIG_QUAD_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', QUINLED_DIG_QUAD_LABELS.left, 30, 78, 16),
  ...verticalAnchors('right', 'right', QUINLED_DIG_QUAD_LABELS.right, 330, 78, 16),
]

const QUINLED_DIG_QUAD_PINS: PhysicalBoardPinProfile[] = [
  {
    ...pin('left-1', 'VIN 5-24V', 'power-in', 'left-1', undefined, undefined, 'Dual high-current controller and LED supply'),
    inputVoltage: { min: 5, max: 24 },
  },
  pin('left-2', 'Button / GPIO0', 'gpio', 'left-2', undefined, 0, 'Dedicated active-low button input with onboard pull-up; boot-strapping pin'),
  pin('left-3', 'Q2 / GPIO12', 'gpio', 'left-3', undefined, 12, 'External GPIO; may be pulled low'),
  pin('left-4', 'Q1 / GPIO15', 'gpio', 'left-4', undefined, 15, 'External GPIO; the default I2C SCL. Shared with the level-shifted Q1R relay output, so Q1R cannot drive a relay while I2C is in use'),
  pin('left-5', '3V3', 'power-out', 'left-5'),
  pin('left-6', 'A0 / GPIO36', 'analog', 'left-6', undefined, 36, 'Analog input only; no internal pull resistor'),
  pin('left-7', '1-wire / GPIO13', 'gpio', 'left-7', undefined, 13, 'Onboard DS18B20 temperature sensor connection'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'Q4 / GPIO32', 'gpio', 'right-2', undefined, 32, 'External GPIO; may be pulled high. The default I2C SDA'),
  pin('right-3', 'Q3 / GPIO2', 'gpio', 'right-3', undefined, 2, 'External GPIO; may be pulled high'),
  pin('right-4', 'LED4 / GPIO4', 'gpio', 'right-4', undefined, 4, 'Unidirectional level-shifted output'),
  pin('right-5', 'LED3 / GPIO1', 'gpio', 'right-5', undefined, 1, 'Unidirectional level-shifted output; also UART0 TX'),
  pin('right-6', 'LED2 / GPIO3', 'gpio', 'right-6', undefined, 3, 'Unidirectional level-shifted output; also UART0 RX'),
  pin('right-7', 'LED1 / GPIO16', 'gpio', 'right-7', undefined, 16, 'Unidirectional level-shifted output'),
  pin('right-8', 'LED GND', 'ground', 'right-8'),
  pin('right-9', 'LED V+', 'power-out', 'right-9', undefined, undefined, 'Fused pass-through of the 5-24 V main input'),
]

// Adafruit's Eagle schematic for PID 6100. The 2x3 pad and the three screw
// terminals are the user connections; the microphone, IR receiver, NeoPixel
// and boot button are soldered on and are not pads.
const SPARKLE_MOTION_LABELS = {
  left: ['VIN', 'GND', '3V3', 'SDA', 'SCL', 'GPIO27', 'TX', 'RX', 'GPIO18'],
  right: ['SIG1', 'SIG2', 'SIG3', 'SIG4', 'V+', 'GND'],
} as const

const SPARKLE_MOTION_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', SPARKLE_MOTION_LABELS.left, 30, 72, 16),
  ...verticalAnchors('right', 'right', SPARKLE_MOTION_LABELS.right, 330, 88, 18),
]

const SPARKLE_MOTION_SHIFTED = 'Unidirectional 5 V output through a 74LVC2G34. It cannot be an input.'

const SPARKLE_MOTION_PINS: PhysicalBoardPinProfile[] = [
  {
    ...pin('left-1', 'VIN 5-24V', 'power-in', 'left-1', undefined, undefined, 'Barrel jack or USB-C PD, diode-OR\'d into the 5 A fuse'),
    inputVoltage: { min: 5, max: 24 },
  },
  pin('left-2', 'GND', 'ground', 'left-2'),
  pin('left-3', '3V3', 'power-out', 'left-3', undefined, undefined, 'Regulator output, 500 mA peak'),
  pin('left-4', 'SDA / GPIO14', 'gpio', 'left-4', undefined, 14, 'STEMMA QT SDA. The HUSB238 power-delivery chip is on this bus at 0x08'),
  pin('left-5', 'SCL / GPIO13', 'gpio', 'left-5', undefined, 13, 'STEMMA QT SCL'),
  pin('left-6', 'GPIO27 / JST', 'gpio', 'left-6', undefined, 27, 'JST analog or digital input. ADC2, so analog reads stop once Wi-Fi starts'),
  pin('left-7', 'TX / GPIO9', 'gpio', 'left-7', undefined, 9, 'Serial1 TX on the ESP32-MINI-1'),
  pin('left-8', 'RX / GPIO10', 'gpio', 'left-8', undefined, 10, 'Serial1 RX on the ESP32-MINI-1'),
  pin('left-9', 'GPIO18', 'gpio', 'left-9', undefined, 18),
  pin('right-1', 'SIG1 / GPIO21', 'gpio', 'right-1', undefined, 21, SPARKLE_MOTION_SHIFTED),
  pin('right-2', 'SIG2 / GPIO22', 'gpio', 'right-2', undefined, 22, SPARKLE_MOTION_SHIFTED),
  pin('right-3', 'SIG3 / GPIO19', 'gpio', 'right-3', undefined, 19, SPARKLE_MOTION_SHIFTED),
  pin('right-4', 'SIG4 / GPIO23', 'gpio', 'right-4', undefined, 23, SPARKLE_MOTION_SHIFTED),
  pin('right-5', 'V+', 'power-out', 'right-5', undefined, undefined, 'Fused pass-through of the 5-24 V input. All three + terminals are this rail'),
  pin('right-6', 'LED GND', 'ground', 'right-6', undefined, undefined, 'The three terminal grounds are this rail'),
]

// PID 6160. USB-C is the only supply. GPIO32 and GPIO33 are the level-shifted
// LED pads; the microphone uses GPIO9, GPIO10 and GPIO23 on the board itself.
const SPARKLE_MOTION_MINI_LABELS = {
  left: ['3V3', 'GND', 'TX', 'RX', 'GPIO27', 'GPIO14', 'SDA', 'SCL', 'GPIO13'],
  right: ['5V', 'SIG1', 'SIG2', 'GND'],
} as const

const SPARKLE_MOTION_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', SPARKLE_MOTION_MINI_LABELS.left, 30, 72, 16),
  ...verticalAnchors('right', 'right', SPARKLE_MOTION_MINI_LABELS.right, 330, 96, 20),
]

const SPARKLE_MOTION_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1', undefined, undefined, 'Regulator output from USB 5 V, 500 mA peak'),
  pin('left-2', 'GND', 'ground', 'left-2'),
  pin('left-3', 'TX / GPIO25', 'gpio', 'left-3', undefined, 25, 'Serial1 TX'),
  pin('left-4', 'RX / GPIO26', 'gpio', 'left-4', undefined, 26, 'Serial1 RX'),
  pin('left-5', 'GPIO27', 'gpio', 'left-5', undefined, 27, 'ADC2, so analog reads stop once Wi-Fi starts'),
  pin('left-6', 'GPIO14', 'gpio', 'left-6', undefined, 14, 'ADC2, so analog reads stop once Wi-Fi starts'),
  pin('left-7', 'SDA / GPIO19', 'gpio', 'left-7', undefined, 19, 'STEMMA QT SDA'),
  pin('left-8', 'SCL / GPIO22', 'gpio', 'left-8', undefined, 22, 'STEMMA QT SCL'),
  pin('left-9', 'GPIO13 / JST', 'gpio', 'left-9', undefined, 13, 'JST analog or digital input. ADC2, so analog reads stop once Wi-Fi starts'),
  pin('right-1', '5V', 'power-out', 'right-1', undefined, undefined, 'Fused USB 5 V for the LED pads. Power the board from USB-C'),
  pin('right-2', 'SIG1 / GPIO32', 'gpio', 'right-2', undefined, 32, SPARKLE_MOTION_SHIFTED),
  pin('right-3', 'SIG2 / GPIO33', 'gpio', 'right-3', undefined, 33, SPARKLE_MOTION_SHIFTED),
  pin('right-4', 'LED GND', 'ground', 'right-4'),
]

// Arduino's A000066 pinout turned so USB is at the bottom: the digital header
// (D0 at the top, then D8 to SCL after the gap) down the left, the analog and
// power headers (A5 at the top, NC last) down the right. Arduino numbers.
const UNO_R3_LEFT_LABELS = [
  'RX0', 'TX1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7',
  'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'GND', 'AREF', 'SDA', 'SCL',
] as const

const UNO_R3_RIGHT_LABELS = [
  'A5', 'A4', 'A3', 'A2', 'A1', 'A0',
  'VIN', 'GND', 'GND', '5V', '3V3', 'RST', 'IOREF', 'NC',
] as const

const UNO_R3_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', UNO_R3_LEFT_LABELS, 30, 78, 18),
  ...verticalAnchors('right', 'right', UNO_R3_RIGHT_LABELS, 330, 132, 18),
]

const ARDUINO_5V_OUT = 'Regulator output. Arduino advises against feeding it: power the board through USB, the jack or VIN'
const ARDUINO_VIN = 'Into the on-board 5 V regulator; Arduino recommends 7 to 12 V'

const UNO_R3_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D0 / RX', 'gpio', 'left-1', undefined, 0, 'Serial RX; shared with the USB bridge'),
  pin('left-2', 'D1 / TX', 'gpio', 'left-2', undefined, 1, 'Serial TX; shared with the USB bridge'),
  pin('left-3', 'D2', 'gpio', 'left-3', undefined, 2),
  pin('left-4', 'D3', 'gpio', 'left-4', undefined, 3, 'PWM'),
  pin('left-5', 'D4', 'gpio', 'left-5', undefined, 4),
  pin('left-6', 'D5', 'gpio', 'left-6', undefined, 5, 'PWM'),
  pin('left-7', 'D6', 'gpio', 'left-7', undefined, 6, 'PWM'),
  pin('left-8', 'D7', 'gpio', 'left-8', undefined, 7),
  pin('left-9', 'D8', 'gpio', 'left-9', undefined, 8),
  pin('left-10', 'D9', 'gpio', 'left-10', undefined, 9, 'PWM'),
  pin('left-11', 'D10 / SS', 'gpio', 'left-11', undefined, 10, 'PWM; SPI SS'),
  pin('left-12', 'D11 / MOSI', 'gpio', 'left-12', undefined, 11, 'PWM; SPI MOSI'),
  pin('left-13', 'D12 / MISO', 'gpio', 'left-13', undefined, 12, 'SPI MISO'),
  pin('left-14', 'D13 / SCK', 'gpio', 'left-14', undefined, 13, 'SPI SCK; drives the on-board L LED'),
  pin('left-15', 'GND', 'ground', 'left-15'),
  pin('left-16', 'AREF', 'reserved', 'left-16', undefined, undefined, 'Analog reference input'),
  pin('left-17', 'SDA', 'gpio', 'left-17', undefined, 18, 'The same signal as A4'),
  pin('left-18', 'SCL', 'gpio', 'left-18', undefined, 19, 'The same signal as A5'),
  pin('right-1', 'A5 / SCL', 'gpio', 'right-1', undefined, 19, 'Default I2C SCL'),
  pin('right-2', 'A4 / SDA', 'gpio', 'right-2', undefined, 18, 'Default I2C SDA'),
  pin('right-3', 'A3', 'gpio', 'right-3', undefined, 17),
  pin('right-4', 'A2', 'gpio', 'right-4', undefined, 16),
  pin('right-5', 'A1', 'gpio', 'right-5', undefined, 15),
  pin('right-6', 'A0', 'gpio', 'right-6', undefined, 14),
  { ...pin('right-7', 'VIN', 'power-in', 'right-7', undefined, undefined, ARDUINO_VIN), inputVoltage: { min: 7, max: 12 } },
  pin('right-8', 'GND', 'ground', 'right-8'),
  pin('right-9', 'GND', 'ground', 'right-9'),
  pin('right-10', '5V', 'power-out', 'right-10', undefined, undefined, ARDUINO_5V_OUT),
  pin('right-11', '3V3', 'power-out', 'right-11', undefined, undefined, '50 mA maximum'),
  pin('right-12', 'RST', 'reserved', 'right-12', undefined, undefined, 'Board reset'),
  pin('right-13', 'IOREF', 'reserved', 'right-13', undefined, undefined, 'Tells shields the 5 V logic level'),
  pin('right-14', 'NC', 'reserved', 'right-14', 'unavailable', undefined, 'Not connected'),
]

// Arduino's Nano pinout turned so USB is at the bottom: the D1/TX header down
// the left and the VIN header down the right, as on the Nano ESP32.
const NANO_LEFT_LABELS = [
  'D1', 'D0', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12',
] as const

const NANO_RIGHT_LABELS = [
  'VIN', 'GND', 'RST', '5V', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'AREF', '3V3', 'D13',
] as const

const NANO_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', NANO_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', NANO_RIGHT_LABELS, 330, 88, 18),
]

const NANO_ANALOG_ONLY = 'Analog input only: the ATmega328P has no digital I/O on ADC6 and ADC7'

const NANO_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D1 / TX', 'gpio', 'left-1', undefined, 1, 'Serial TX; shared with the USB bridge'),
  pin('left-2', 'D0 / RX', 'gpio', 'left-2', undefined, 0, 'Serial RX; shared with the USB bridge'),
  pin('left-3', 'RST', 'reserved', 'left-3', undefined, undefined, 'Board reset'),
  pin('left-4', 'GND', 'ground', 'left-4'),
  pin('left-5', 'D2', 'gpio', 'left-5', undefined, 2),
  pin('left-6', 'D3', 'gpio', 'left-6', undefined, 3, 'PWM'),
  pin('left-7', 'D4', 'gpio', 'left-7', undefined, 4),
  pin('left-8', 'D5', 'gpio', 'left-8', undefined, 5, 'PWM'),
  pin('left-9', 'D6', 'gpio', 'left-9', undefined, 6, 'PWM'),
  pin('left-10', 'D7', 'gpio', 'left-10', undefined, 7),
  pin('left-11', 'D8', 'gpio', 'left-11', undefined, 8),
  pin('left-12', 'D9', 'gpio', 'left-12', undefined, 9, 'PWM'),
  pin('left-13', 'D10 / SS', 'gpio', 'left-13', undefined, 10, 'PWM; SPI SS'),
  pin('left-14', 'D11 / MOSI', 'gpio', 'left-14', undefined, 11, 'PWM; SPI MOSI'),
  pin('left-15', 'D12 / MISO', 'gpio', 'left-15', undefined, 12, 'SPI MISO'),
  { ...pin('right-1', 'VIN', 'power-in', 'right-1', undefined, undefined, ARDUINO_VIN), inputVoltage: { min: 7, max: 12 } },
  pin('right-2', 'GND', 'ground', 'right-2'),
  pin('right-3', 'RST', 'reserved', 'right-3', undefined, undefined, 'Board reset'),
  pin('right-4', '5V', 'power-out', 'right-4', undefined, undefined, ARDUINO_5V_OUT),
  pin('right-5', 'A7', 'analog', 'right-5', undefined, 21, NANO_ANALOG_ONLY),
  pin('right-6', 'A6', 'analog', 'right-6', undefined, 20, NANO_ANALOG_ONLY),
  pin('right-7', 'A5 / SCL', 'gpio', 'right-7', undefined, 19, 'Default I2C SCL'),
  pin('right-8', 'A4 / SDA', 'gpio', 'right-8', undefined, 18, 'Default I2C SDA'),
  pin('right-9', 'A3', 'gpio', 'right-9', undefined, 17),
  pin('right-10', 'A2', 'gpio', 'right-10', undefined, 16),
  pin('right-11', 'A1', 'gpio', 'right-11', undefined, 15),
  pin('right-12', 'A0', 'gpio', 'right-12', undefined, 14),
  pin('right-13', 'AREF', 'reserved', 'right-13', undefined, undefined, 'Analog reference input'),
  pin('right-14', '3V3', 'power-out', 'right-14', undefined, undefined, 'From the USB bridge chip; a few tens of mA at most'),
  pin('right-15', 'D13 / SCK', 'gpio', 'right-15', undefined, 13, 'SPI SCK; drives the on-board L LED'),
]

// Arduino's A000067 pinout turned so USB is at the bottom. The top-edge
// digital headers run down the left (D21 at the top, SCL last), the analog and
// power headers down the right (A15 at the top, NC last), and the 36-pin
// double header for D22-D53 crosses the far end, read in pairs.
const MEGA_LEFT_LABELS = [
  'D21', 'D20', 'D19', 'D18', 'D17', 'D16', 'D15', 'D14',
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7',
  'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'GND', 'AREF', 'SDA', 'SCL',
] as const

const MEGA_RIGHT_LABELS = [
  'A15', 'A14', 'A13', 'A12', 'A11', 'A10', 'A9', 'A8',
  'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0',
  'VIN', 'GND', 'GND', '5V', '3V3', 'RST', 'IOREF', 'NC',
] as const

const MEGA_TOP_LABELS = [
  '5V', '5V',
  ...Array.from({ length: 32 }, (_, index) => `D${22 + index}`),
  'GND', 'GND',
] as const

const MEGA_PIN_ANCHORS: PhysicalBoardPinAnchor[] = [
  ...verticalAnchors('left', 'left', MEGA_LEFT_LABELS, 30, 40, 14),
  ...verticalAnchors('right', 'right', MEGA_RIGHT_LABELS, 330, 54, 14),
  ...MEGA_TOP_LABELS.map((_, index) => ({ id: `top-${index + 1}`, x: 92 + (index * 5), y: 16, labelAlign: 'top' as const })),
]

/** A Mega digital pin by its Arduino number, with what else the pin does. */
function megaDigital(id: string, gpio: number): PhysicalBoardPinProfile {
  const serial: Record<number, string> = {
    0: 'RX0', 1: 'TX0', 14: 'TX3', 15: 'RX3', 16: 'TX2', 17: 'RX2', 18: 'TX1', 19: 'RX1',
  }
  const notes: Record<number, string> = {
    0: 'Serial RX; shared with the USB bridge',
    1: 'Serial TX; shared with the USB bridge',
    13: 'PWM; drives the on-board L LED',
    20: 'Default I2C SDA',
    21: 'Default I2C SCL',
    50: 'SPI MISO',
    51: 'SPI MOSI',
    52: 'SPI SCK',
    53: 'SPI SS',
  }
  const alias = serial[gpio] ?? (gpio === 20 ? 'SDA' : gpio === 21 ? 'SCL' : undefined)
  const pwm = (gpio >= 2 && gpio <= 12) || (gpio >= 44 && gpio <= 46)
  return pin(id, alias ? `D${gpio} / ${alias}` : `D${gpio}`, 'gpio', id, undefined, gpio, notes[gpio] ?? (pwm ? 'PWM' : undefined))
}

const MEGA_PINS: PhysicalBoardPinProfile[] = [
  ...MEGA_LEFT_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `left-${index + 1}`
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === 'AREF') return pin(id, 'AREF', 'reserved', id, undefined, undefined, 'Analog reference input')
    if (label === 'SDA') return pin(id, 'SDA', 'gpio', id, undefined, 20, 'The same signal as D20')
    if (label === 'SCL') return pin(id, 'SCL', 'gpio', id, undefined, 21, 'The same signal as D21')
    return megaDigital(id, Number(label.slice(1)))
  }),
  ...MEGA_RIGHT_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `right-${index + 1}`
    if (label.startsWith('A')) return pin(id, label, 'gpio', id, undefined, 54 + Number(label.slice(1)))
    if (label === 'VIN') return { ...pin(id, 'VIN', 'power-in', id, undefined, undefined, ARDUINO_VIN), inputVoltage: { min: 7, max: 12 } }
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === '5V') return pin(id, '5V', 'power-out', id, undefined, undefined, ARDUINO_5V_OUT)
    if (label === '3V3') return pin(id, '3V3', 'power-out', id, undefined, undefined, '50 mA maximum')
    if (label === 'RST') return pin(id, 'RST', 'reserved', id, undefined, undefined, 'Board reset')
    if (label === 'IOREF') return pin(id, 'IOREF', 'reserved', id, undefined, undefined, 'Tells shields the 5 V logic level')
    return pin(id, 'NC', 'reserved', id, 'unavailable', undefined, 'Not connected')
  }),
  ...MEGA_TOP_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `top-${index + 1}`
    if (label === '5V') return pin(id, '5V', 'power-out', id, undefined, undefined, 'The same 5 V rail as the power header')
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    return megaDigital(id, Number(label.slice(1)))
  }),
]

// Espressif's J2 down the left and J3 down the right, antenna at the top: the
// same order as the generic 38-pin layout, with Espressif's own labels.
const DEVKITC_V4_LABELS: Record<string, string> = {
  'left-16': 'D2 / GPIO9',
  'left-17': 'D3 / GPIO10',
  'left-18': 'CMD / GPIO11',
  'right-11': 'GPIO17',
  'right-12': 'GPIO16',
  'right-17': 'D1 / GPIO8',
  'right-18': 'D0 / GPIO7',
  'right-19': 'CLK / GPIO6',
}

const DEVKITC_V4_PINS: PhysicalBoardPinProfile[] = DEVKIT38_PINS.map((entry) => {
  if (entry.id === 'left-19') return pin('left-19', '5V', 'power-in', 'left-19', undefined, undefined, 'Power the board from one source only: USB, 5V, or 3V3')
  const label = DEVKITC_V4_LABELS[entry.id]
  if (entry.id === 'right-11' || entry.id === 'right-12') return { ...entry, label, note: 'Reserved for PSRAM on WROVER modules' }
  return label ? { ...entry, label } : entry
})

const DEVKITC_V4_ADC2 = 'ADC2: analog reads conflict with Wi-Fi'

// The NodeMCU DevKit V1.0 drawing, antenna at the top: the flash pins down the
// left, the D pins down the right. Arduino numbers are GPIO numbers.
const NODEMCU_LEFT_LABELS = [
  'A0', 'RSV', 'RSV', 'SD3', 'SD2', 'SD1', 'CMD', 'SD0', 'CLK', 'GND', '3V3', 'EN', 'RST', 'GND', 'VIN',
] as const

const NODEMCU_RIGHT_LABELS = [
  'D0', 'D1', 'D2', 'D3', 'D4', '3V3', 'GND', 'D5', 'D6', 'D7', 'D8', 'RX', 'TX', 'GND', '3V3',
] as const

const NODEMCU_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', NODEMCU_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', NODEMCU_RIGHT_LABELS, 330, 88, 18),
]

const NODEMCU_FLASH = 'Wired to the on-board SPI flash; not usable as GPIO'

const NODEMCU_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'A0', 'analog', 'left-1', undefined, 17, 'Analog input only, 0 to 3.3 V through the on-board divider'),
  pin('left-2', 'RSV', 'reserved', 'left-2', 'unavailable', undefined, 'Reserved; not connected'),
  pin('left-3', 'RSV', 'reserved', 'left-3', 'unavailable', undefined, 'Reserved; not connected'),
  pin('left-4', 'SD3 / GPIO10', 'gpio', 'left-4', 'unavailable', 10, NODEMCU_FLASH),
  pin('left-5', 'SD2 / GPIO9', 'gpio', 'left-5', 'unavailable', 9, NODEMCU_FLASH),
  pin('left-6', 'SD1 / GPIO8', 'gpio', 'left-6', 'unavailable', 8, NODEMCU_FLASH),
  pin('left-7', 'CMD / GPIO11', 'gpio', 'left-7', 'unavailable', 11, NODEMCU_FLASH),
  pin('left-8', 'SD0 / GPIO7', 'gpio', 'left-8', 'unavailable', 7, NODEMCU_FLASH),
  pin('left-9', 'CLK / GPIO6', 'gpio', 'left-9', 'unavailable', 6, NODEMCU_FLASH),
  pin('left-10', 'GND', 'ground', 'left-10'),
  pin('left-11', '3V3', 'power-out', 'left-11'),
  pin('left-12', 'EN', 'reserved', 'left-12', undefined, undefined, 'Chip enable'),
  pin('left-13', 'RST', 'reserved', 'left-13', undefined, undefined, 'Board reset'),
  pin('left-14', 'GND', 'ground', 'left-14'),
  pin('left-15', 'VIN', 'power-in', 'left-15', undefined, undefined, '5 V into the 3.3 V regulator; USB reaches it through a Schottky diode'),
  pin('right-1', 'D0 / GPIO16', 'gpio', 'right-1', undefined, 16, 'No interrupt or PWM; deep-sleep wake'),
  pin('right-2', 'D1 / GPIO5 / SCL', 'gpio', 'right-2', undefined, 5),
  pin('right-3', 'D2 / GPIO4 / SDA', 'gpio', 'right-3', undefined, 4),
  pin('right-4', 'D3 / GPIO0', 'gpio', 'right-4', undefined, 0, 'Boot-strapping pin, pulled high; the FLASH button'),
  pin('right-5', 'D4 / GPIO2', 'gpio', 'right-5', undefined, 2, 'Boot-strapping pin, pulled high; drives the module LED'),
  pin('right-6', '3V3', 'power-out', 'right-6'),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'D5 / GPIO14 / SCK', 'gpio', 'right-8', undefined, 14),
  pin('right-9', 'D6 / GPIO12 / MISO', 'gpio', 'right-9', undefined, 12),
  pin('right-10', 'D7 / GPIO13 / MOSI', 'gpio', 'right-10', undefined, 13),
  pin('right-11', 'D8 / GPIO15', 'gpio', 'right-11', undefined, 15, 'Boot-strapping pin, pulled low'),
  pin('right-12', 'RX / GPIO3', 'gpio', 'right-12', undefined, 3, 'UART0 RX; shared with the USB bridge'),
  pin('right-13', 'TX / GPIO1', 'gpio', 'right-13', undefined, 1, 'UART0 TX; shared with the USB bridge'),
  pin('right-14', 'GND', 'ground', 'right-14'),
  pin('right-15', '3V3', 'power-out', 'right-15'),
]

// PJRC's Teensy 4.0 card turned round so USB is at the bottom: 13-23 down the
// left, 12-0 down the right. The underside pads are not drawn.
const TEENSY_40_LEFT_LABELS = [
  '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '3V3', 'GND', 'VIN',
] as const

const TEENSY_40_RIGHT_LABELS = [
  '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0', 'GND',
] as const

const TEENSY_40_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', TEENSY_40_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', TEENSY_40_RIGHT_LABELS, 330, 88, 18),
]

const TEENSY_40_PINS: PhysicalBoardPinProfile[] = [
  ...teensyRail('left', TEENSY_40_LEFT_LABELS),
  ...teensyRail('right', TEENSY_40_RIGHT_LABELS),
]

// PJRC's Teensy 4.0 back card: pins 24-33 at the end away from USB and the SD
// card pads, 34-39, near USB. The LC and 3.2 share the rails but not these.
const TEENSY_40_SD_NOTE = 'Underside pad, one of the SD card signals'
const TEENSY_40_UNDERSIDE = teensyUnderside([
  ...[24, 25, 26, 27, 28, 29, 30, 31, 32, 33].map((gpio) => [gpio, `Pin ${gpio}`, 'Underside pad'] as const),
  [34, 'Pin 34 / SD DAT1', TEENSY_40_SD_NOTE],
  [35, 'Pin 35 / SD DAT0', TEENSY_40_SD_NOTE],
  [36, 'Pin 36 / SD CLK', TEENSY_40_SD_NOTE],
  [37, 'Pin 37 / SD CMD', TEENSY_40_SD_NOTE],
  [38, 'Pin 38 / SD DAT3', TEENSY_40_SD_NOTE],
  [39, 'Pin 39 / SD DAT2', TEENSY_40_SD_NOTE],
], 360)

// PJRC's Teensy LC and 3.2 cards turned round so USB is at the bottom, the
// same 14 + 14 rails as the Teensy 4.0. The pad beside VIN is GND on the LC and
// AGND on the 3.2. End and underside pads are not drawn.
const TEENSY_LC_LEFT_LABELS = [
  '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '3V3', 'GND', 'VIN',
] as const
const TEENSY_32_LEFT_LABELS = [
  '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '3V3', 'AGND', 'VIN',
] as const

const TEENSY_LC_PINS: PhysicalBoardPinProfile[] = [
  ...teensyRail('left', TEENSY_LC_LEFT_LABELS, '3.7 to 5.5 V'),
  ...teensyRail('right', TEENSY_40_RIGHT_LABELS),
]
const TEENSY_32_PINS: PhysicalBoardPinProfile[] = [
  ...teensyRail('left', TEENSY_32_LEFT_LABELS, '3.6 to 6.0 V'),
  ...teensyRail('right', TEENSY_40_RIGHT_LABELS),
]

// PJRC's Teensy 3.6 card turned round so USB is at the bottom: 24 pads a side.
// The left rail runs 33-39, the A21 and A22 DAC pads and a ground before
// 13-23; the right rail carries 32-24 and a 3V3 above 12-0.
const TEENSY_36_LEFT_LABELS = [
  '33', '34', '35', '36', '37', '38', '39', 'A21', 'A22', 'GND',
  '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '3V3', 'AGND', 'VIN',
] as const
const TEENSY_36_RIGHT_LABELS = [
  '32', '31', '30', '29', '28', '27', '26', '25', '24', '3V3',
  '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0', 'GND',
] as const

const TEENSY_36_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', TEENSY_36_LEFT_LABELS, 30, 60, 12),
  ...verticalAnchors('right', 'right', TEENSY_36_RIGHT_LABELS, 330, 60, 12),
]
const TEENSY_36_PINS: PhysicalBoardPinProfile[] = [
  ...teensyRail('left', TEENSY_36_LEFT_LABELS, '3.6 to 6.0 V'),
  ...teensyRail('right', TEENSY_36_RIGHT_LABELS),
]

/** One reason for each pin from `first` to `last` inclusive. */
function pinsWithReason(first: number, last: number, reason: string): Record<number, string> {
  const entries: Record<number, string> = {}
  for (let gpio = first; gpio <= last; gpio += 1) entries[gpio] = reason
  return entries
}

// Shared Teensy 3.x and LC pin advice: Serial1, SPI and the default I2C bus
// on the drawn rails.
const TEENSY_3X_CAUTION: Record<number, string> = {
  0: 'Serial1 RX.',
  1: 'Serial1 TX.',
  10: 'SPI chip select.',
  11: 'SPI MOSI.',
  12: 'SPI MISO.',
  13: 'SPI SCK and the on-board LED.',
  18: 'Default I2C SDA.',
  19: 'Default I2C SCL.',
}

// Adafruit's Feather nRF52840 Express PrettyPins turned so USB is at the
// bottom: the 12-pin header (SDA at the top, BAT last) down the left, the
// 16-pin header (D2 at the top, RST last) down the right. Arduino numbers from
// the core's feather_nrf52840_express variant, not nRF port numbers.
const FEATHER_NRF52840_LABELS_LEFT = ['SDA', 'SCL', '5', '6', '9', '10', '11', '12', '13', 'USB', 'EN', 'BAT'] as const
const FEATHER_NRF52840_LABELS_RIGHT = [
  '2', 'TX', 'RX', 'MI', 'MO', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', 'AREF', '3V', 'RST',
] as const

const FEATHER_NRF52840_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_NRF52840_LABELS_LEFT, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_NRF52840_LABELS_RIGHT, 330, 88, 18),
]

const NRF_LOW_SPEED = 'Adafruit marks this a low-speed pin: fast signals here can disturb the radio'

const FEATHER_NRF52840_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'SDA / P0.12', 'gpio', 'left-1', undefined, 22, 'Default I2C SDA; no pull-up on the board'),
  pin('left-2', 'SCL / P0.11', 'gpio', 'left-2', undefined, 23, 'Default I2C SCL; no pull-up on the board'),
  pin('left-3', 'D5 / P1.08', 'gpio', 'left-3', undefined, 5),
  pin('left-4', 'D6 / P0.07', 'gpio', 'left-4', undefined, 6),
  pin('left-5', 'D9 / P0.26', 'gpio', 'left-5', undefined, 9),
  pin('left-6', 'D10 / P0.27', 'gpio', 'left-6', undefined, 10),
  pin('left-7', 'D11 / P0.06', 'gpio', 'left-7', undefined, 11),
  pin('left-8', 'D12 / P0.08', 'gpio', 'left-8', undefined, 12),
  pin('left-9', 'D13 / P1.09', 'gpio', 'left-9', undefined, 13),
  pin('left-10', 'USB', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
  pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
  pin('left-12', 'BAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
  pin('right-1', 'D2 / P0.10', 'gpio', 'right-1', undefined, 2, `NFC2 pad, set up as GPIO at the factory. ${NRF_LOW_SPEED}`),
  pin('right-2', 'TX / P0.25', 'gpio', 'right-2', undefined, 0, 'Serial1 TX'),
  pin('right-3', 'RX / P0.24', 'gpio', 'right-3', undefined, 1, 'Serial1 RX'),
  pin('right-4', 'MISO / P0.15', 'gpio', 'right-4', undefined, 24, 'SPI MISO'),
  pin('right-5', 'MOSI / P0.13', 'gpio', 'right-5', undefined, 25, 'SPI MOSI'),
  pin('right-6', 'SCK / P0.14', 'gpio', 'right-6', undefined, 26, 'SPI SCK'),
  pin('right-7', 'A5 / P0.03', 'gpio', 'right-7', undefined, 19, NRF_LOW_SPEED),
  pin('right-8', 'A4 / P0.02', 'gpio', 'right-8', undefined, 18, NRF_LOW_SPEED),
  pin('right-9', 'A3 / P0.28', 'gpio', 'right-9', undefined, 17, NRF_LOW_SPEED),
  pin('right-10', 'A2 / P0.30', 'gpio', 'right-10', undefined, 16, NRF_LOW_SPEED),
  pin('right-11', 'A1 / P0.05', 'gpio', 'right-11', undefined, 15),
  pin('right-12', 'A0 / P0.04', 'gpio', 'right-12', undefined, 14),
  pin('right-13', 'GND', 'ground', 'right-13'),
  pin('right-14', 'AREF / A7', 'gpio', 'right-14', undefined, 21, `Analog reference input, also A7. ${NRF_LOW_SPEED}`),
  pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Printed 3V'),
  pin('right-16', 'RST', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
]

// Seeed's XIAO nRF52840 front pinout turned so USB is at the bottom: D7-D10
// and the supply pads down the left, D6-D0 down the right, as on every XIAO.
// Arduino numbers from the non-mbed Seeeduino:nrf52 core, where D0 is 0.
const XIAO_NRF52840_LEFT_LABELS = ['D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V'] as const
const XIAO_NRF52840_RIGHT_LABELS = ['D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'] as const

const XIAO_NRF52840_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', XIAO_NRF52840_LEFT_LABELS, 30, 112, 32),
  ...verticalAnchors('right', 'right', XIAO_NRF52840_RIGHT_LABELS, 330, 112, 32),
]

const XIAO_NRF52840_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D7 / RX', 'gpio', 'left-1', undefined, 7, 'Serial1 RX'),
  pin('left-2', 'D8 / SCK', 'gpio', 'left-2', undefined, 8, 'SPI SCK'),
  pin('left-3', 'D9 / MISO', 'gpio', 'left-3', undefined, 9, 'SPI MISO'),
  pin('left-4', 'D10 / MOSI', 'gpio', 'left-4', undefined, 10, 'SPI MOSI'),
  pin('left-5', '3V3', 'power-out', 'left-5'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB 5 V (VBUS)'),
  pin('right-1', 'D6 / TX', 'gpio', 'right-1', undefined, 6, 'Serial1 TX'),
  pin('right-2', 'D5 / A5 / SCL', 'gpio', 'right-2', undefined, 5, 'Default I2C SCL'),
  pin('right-3', 'D4 / A4 / SDA', 'gpio', 'right-3', undefined, 4, 'Default I2C SDA'),
  pin('right-4', 'D3 / A3', 'gpio', 'right-4', undefined, 3),
  pin('right-5', 'D2 / A2', 'gpio', 'right-5', undefined, 2),
  pin('right-6', 'D1 / A1', 'gpio', 'right-6', undefined, 1),
  pin('right-7', 'D0 / A0', 'gpio', 'right-7', undefined, 0),
]

// Nordic's nRF52840 DK Arduino-shield headers in the Uno's order (P3 and P4
// down the left, P2 and the P1 power header down the right). The DK core
// numbers pins by port: P0.n is n and P1.n is 32 + n.
const NRF52840_DK_PINS: PhysicalBoardPinProfile[] = UNO_R3_PINS.map((entry) => {
  const digital = (n: number, gpio: number, port: string, note?: string) =>
    pin(entry.id, `D${n} / ${port}`, 'gpio', entry.anchorId, undefined, gpio, note)
  switch (entry.id) {
    case 'left-1': return digital(0, 33, 'P1.01', 'Serial1 RX')
    case 'left-2': return digital(1, 34, 'P1.02', 'Serial1 TX')
    case 'left-3': return digital(2, 35, 'P1.03')
    case 'left-4': return digital(3, 36, 'P1.04')
    case 'left-5': return digital(4, 37, 'P1.05')
    case 'left-6': return digital(5, 38, 'P1.06')
    case 'left-7': return digital(6, 39, 'P1.07')
    case 'left-8': return digital(7, 40, 'P1.08')
    case 'left-9': return digital(8, 42, 'P1.10')
    case 'left-10': return digital(9, 43, 'P1.11')
    case 'left-11': return digital(10, 44, 'P1.12')
    case 'left-12': return digital(11, 45, 'P1.13', 'SPI MOSI')
    case 'left-13': return digital(12, 46, 'P1.14', 'SPI MISO')
    case 'left-14': return digital(13, 47, 'P1.15', 'SPI SCK')
    case 'left-16': return pin('left-16', 'AREF / P0.02', 'gpio', 'left-16', undefined, 2, 'Analog reference input')
    case 'left-17': return pin('left-17', 'SDA / P0.26', 'gpio', 'left-17', undefined, 26, 'Default I2C SDA')
    case 'left-18': return pin('left-18', 'SCL / P0.27', 'gpio', 'left-18', undefined, 27, 'Default I2C SCL')
    case 'right-1': return pin('right-1', 'A5 / P0.31', 'gpio', 'right-1', undefined, 31)
    case 'right-2': return pin('right-2', 'A4 / P0.30', 'gpio', 'right-2', undefined, 30)
    case 'right-3': return pin('right-3', 'A3 / P0.29', 'gpio', 'right-3', undefined, 29)
    case 'right-4': return pin('right-4', 'A2 / P0.28', 'gpio', 'right-4', undefined, 28)
    case 'right-5': return pin('right-5', 'A1 / P0.04', 'gpio', 'right-5', undefined, 4)
    case 'right-6': return pin('right-6', 'A0 / P0.03', 'gpio', 'right-6', undefined, 3)
    case 'right-7': return pin('right-7', 'NC', 'reserved', 'right-7', 'unavailable', undefined, 'Not connected: the DK takes no supply through the shield header')
    case 'right-10': return pin('right-10', '5V', 'power-out', 'right-10', undefined, undefined, 'Output of the DK\'s 5 V boost regulator; not a supply input')
    case 'right-11': return pin('right-11', 'VDD', 'power-out', 'right-11', undefined, undefined, 'The DK\'s logic supply, normally 3 V')
    case 'right-13': return pin('right-13', 'VDD', 'power-out', 'right-13', undefined, undefined, 'In the IOREF position')
    case 'right-14': return pin('right-14', 'VDD', 'power-out', 'right-14')
    default: return entry
  }
})

// The CYD's three 4-pin JST connectors, each in its own pin order: CN1 (the
// I2C connector, listed first so the default bus lands on it), P3 (GPIO) and
// P1 (serial and power). GPIO22 is on both CN1 and P3. The 2-pin speaker
// connector P4 carries the amplifier's analog output, not GPIO.
const CYD_CONNECTORS = [
  ['cn1', ['GND', '22', '27', '3V3']],
  ['p3', ['GND', '35', '22', '21']],
  ['p1', ['VIN', 'TX', 'RX', 'GND']],
] as const

const CYD_PIN_ANCHORS: PhysicalBoardPinAnchor[] = CYD_CONNECTORS.flatMap(([prefix, labels], group) =>
  labels.map((_, index) => ({
    id: `${prefix}-${index + 1}`,
    x: 60 + (group * 90) + (index * 18),
    y: 344,
    labelAlign: 'bottom' as const,
  })))

const CYD_PINS: PhysicalBoardPinProfile[] = CYD_CONNECTORS.flatMap(([prefix, labels]) =>
  labels.map((label, index) => {
    const id = `${prefix}-${index + 1}`
    switch (label) {
      case 'GND': return pin(id, 'GND', 'ground', id)
      case '3V3': return pin(id, '3V3', 'power-out', id)
      case 'VIN': return pin(id, 'VIN', 'power-in', id, undefined, undefined, '5 V, the same supply as the USB socket')
      case 'TX': return pin(id, 'TX', 'gpio', id, undefined, 1, 'UART0 TX, shared with the USB-serial bridge')
      case 'RX': return pin(id, 'RX', 'gpio', id, undefined, 3, 'UART0 RX, shared with the USB-serial bridge')
      case '35': return pin(id, 'GPIO35', 'gpio', id, undefined, 35, 'Input only')
      case '21': return pin(id, 'GPIO21', 'gpio', id, undefined, 21, 'The fitted panel\'s backlight')
      default: return pin(id, `GPIO${label}`, 'gpio', id, undefined, Number(label))
    }
  }))

/** One rail of a Blue Pill-style STM32 board: port labels carry the core's
 *  Arduino numbers, supply and service pads keep their roles. Only the 5V pad
 *  named `supplyId` is the supply input; a second 5V pad is the same net. */
function stm32PillRail(
  side: 'left' | 'right',
  labels: readonly string[],
  gpioByLabel: Readonly<Record<string, number>>,
  notes: Readonly<Record<string, string>>,
  supplyId: string,
): PhysicalBoardPinProfile[] {
  return labels.map((label, index) => {
    const id = `${side}-${index + 1}`
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === '3V3') return pin(id, '3V3', 'power-out', id, undefined, undefined, 'Regulator output')
    if (label === '5V') {
      return id === supplyId
        ? pin(id, '5V', 'power-in', id, undefined, undefined, 'USB 5 V, into the 3.3 V regulator')
        : pin(id, '5V', 'power-out', id, undefined, undefined, 'The same 5 V net as the 5V pad beside the USB socket')
    }
    if (label === 'RST') return pin(id, 'RST', 'reserved', id, undefined, undefined, 'Board reset')
    if (label === 'VB') return pin(id, 'VBAT', 'reserved', id, undefined, undefined, 'Backup battery input for the RTC')
    return pin(id, `P${label}`, 'gpio', id, undefined, gpioByLabel[label], notes[label])
  })
}

// The STM32-base Blue Pill pinout (component side, USB at the bottom, SWD
// header at the top): VBAT, PC13-15, PA0-7 and PB0-1, 10-11 down the left,
// 3V3, GND and 5V then PB9 to PB12 down the right. PB12 is beside the USB.
const BLUE_PILL_LEFT_LABELS = [
  'VB', 'C13', 'C14', 'C15', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7',
  'B0', 'B1', 'B10', 'B11', 'RST', '3V3', 'GND', 'GND',
] as const
const BLUE_PILL_RIGHT_LABELS = [
  '3V3', 'GND', '5V', 'B9', 'B8', 'B7', 'B6', 'B5', 'B4', 'B3', 'A15', 'A12',
  'A11', 'A10', 'A9', 'A8', 'B15', 'B14', 'B13', 'B12',
] as const

/** STM32duino's PILL_F103Cx digital pin numbers. */
const BLUE_PILL_ARDUINO_PINS: Readonly<Record<string, number>> = {
  B9: 0, B8: 1, B7: 2, B6: 3, B5: 4, B4: 5, B3: 6, A15: 7, A12: 8, A11: 9, A10: 10, A9: 11, A8: 12,
  B15: 13, B14: 14, B13: 15, B12: 16, C13: 17, C14: 18, C15: 19,
  A0: 20, A1: 21, A2: 22, A3: 23, A4: 24, A5: 25, A6: 26, A7: 27, B0: 28, B1: 29, B10: 30, B11: 31,
}

const BLUE_PILL_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', BLUE_PILL_LEFT_LABELS, 30, 60, 15),
  ...verticalAnchors('right', 'right', BLUE_PILL_RIGHT_LABELS, 330, 60, 15),
]

const BLUE_PILL_PINS: PhysicalBoardPinProfile[] = [
  ...stm32PillRail('left', BLUE_PILL_LEFT_LABELS, BLUE_PILL_ARDUINO_PINS, {
    C13: 'Drives the on-board LED (active low); weak drive',
    C14: 'Wired to the 32.768 kHz crystal',
    C15: 'Wired to the 32.768 kHz crystal',
  }, 'right-3'),
  ...stm32PillRail('right', BLUE_PILL_RIGHT_LABELS, BLUE_PILL_ARDUINO_PINS, {
    B7: 'Default I2C SDA',
    B6: 'Default I2C SCL',
    A12: 'Native USB D+',
    A11: 'Native USB D-',
    A10: 'Serial RX',
    A9: 'Serial TX',
  }, 'right-3'),
]

// WeAct's STM32F4x1 v2.0+ pinout turned so USB is at the bottom: the same
// arrangement as the Blue Pill, with RST above PA0 and PB2 (BOOT1) above PB10.
const BLACK_PILL_LEFT_LABELS = [
  'VB', 'C13', 'C14', 'C15', 'RST', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7',
  'B0', 'B1', 'B2', 'B10', '3V3', 'GND', '5V',
] as const
const BLACK_PILL_RIGHT_LABELS = [
  '3V3', 'GND', '5V', 'B9', 'B8', 'B7', 'B6', 'B5', 'B4', 'B3', 'A15', 'A12',
  'A11', 'A10', 'A9', 'A8', 'B15', 'B14', 'B13', 'B12',
] as const

/** STM32duino's BLACKPILL_F411CE digital pin numbers. */
const BLACK_PILL_ARDUINO_PINS: Readonly<Record<string, number>> = {
  A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, A6: 6, A7: 7, A8: 8, A9: 9, A10: 10, A11: 11, A12: 12, A15: 15,
  B0: 16, B1: 17, B2: 18, B3: 19, B4: 20, B5: 21, B6: 22, B7: 23, B8: 24, B9: 25, B10: 26,
  B12: 27, B13: 28, B14: 29, B15: 30, C13: 31, C14: 32, C15: 33,
}

const BLACK_PILL_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', BLACK_PILL_LEFT_LABELS, 30, 60, 15),
  ...verticalAnchors('right', 'right', BLACK_PILL_RIGHT_LABELS, 330, 60, 15),
]

const BLACK_PILL_PINS: PhysicalBoardPinProfile[] = [
  ...stm32PillRail('left', BLACK_PILL_LEFT_LABELS, BLACK_PILL_ARDUINO_PINS, {
    C13: 'Drives the blue LED (active low); weak drive',
    C14: 'Wired to the 32.768 kHz crystal',
    C15: 'Wired to the 32.768 kHz crystal',
    A0: 'The KEY button; 3.3 V only on the F411',
    B2: 'BOOT1',
  }, 'left-20'),
  ...stm32PillRail('right', BLACK_PILL_RIGHT_LABELS, BLACK_PILL_ARDUINO_PINS, {
    B7: 'Default I2C SDA',
    B6: 'Default I2C SCL',
    B5: '3.3 V only on the F411',
    A12: 'Native USB D+',
    A11: 'Native USB D-',
    A10: 'Serial RX',
    A9: 'Serial TX',
  }, 'left-20'),
]

// ST's Zio connectors on the Nucleo-144 (UM1974 Table 17), each in pin order:
// CN8 and CN9 down the left, CN7 and CN10 down the right. A schematic, not the
// board's physical arrangement. Dn is Arduino pin n; A0-A8 are 78-86.
const NUCLEO_144_CN8 = [
  'NC', 'D43', 'IOREF', 'D44', 'RESET', 'D45', '3V3', 'D46', '5V', 'D47', 'GND', 'D48', 'GND', 'D49', 'VIN', 'D50',
] as const
const NUCLEO_144_CN9 = [
  'A0', 'D51', 'A1', 'D52', 'A2', 'D53', 'A3', 'D54', 'A4', 'D55', 'A5', 'GND', 'D72', 'D56', 'D71', 'D57',
  'D70', 'D58', 'D69', 'D59', 'D68', 'D60', 'GND', 'D61', 'D67', 'D62', 'D66', 'D63', 'D65', 'D64',
] as const
const NUCLEO_144_CN7 = [
  'D16', 'D15', 'D17', 'D14', 'D18', 'AREF', 'D19', 'GND', 'D20', 'D13',
  'D21', 'D12', 'D22', 'D11', 'D23', 'D10', 'D24', 'D9', 'D25', 'D8',
] as const
const NUCLEO_144_CN10 = [
  'AVDD', 'D7', 'AGND', 'D6', 'GND', 'D5', 'A6', 'D4', 'A7', 'D3', 'A8', 'D2', 'D26', 'D1', 'D27', 'D0', 'GND',
  'D42', 'D28', 'D41', 'D29', 'GND', 'D30', 'D40', 'D31', 'D39', 'GND', 'D38', 'D32', 'D37', 'D33', 'D36', 'D34', 'D35',
] as const

function zioAnchors(
  connectors: readonly (readonly [string, readonly string[]])[],
  side: 'left' | 'right',
  x: number,
): PhysicalBoardPinAnchor[] {
  let row = 0
  return connectors.flatMap(([prefix, labels]) => {
    const anchors = labels.map((_, index) => ({
      id: `${prefix}-${index + 1}`,
      x,
      y: 40 + ((row + index) * 7),
      labelAlign: side,
    }))
    row += labels.length + 2
    return anchors
  })
}



function zioPins(prefix: string, labels: readonly string[]): PhysicalBoardPinProfile[] {
  return labels.map((label, index) => {
    const id = `${prefix}-${index + 1}`
    switch (label) {
      case 'GND': return pin(id, 'GND', 'ground', id)
      case 'NC': return pin(id, 'NC', 'reserved', id, 'unavailable', undefined, 'Not connected')
      case 'IOREF': return pin(id, 'IOREF', 'reserved', id, undefined, undefined, 'Tells shields the 3.3 V logic level')
      case 'RESET': return pin(id, 'RESET', 'reserved', id, undefined, undefined, 'Board reset')
      case '3V3': return pin(id, '3V3', 'power-out', id, undefined, undefined, '500 mA maximum')
      case '5V': return pin(id, '5V', 'power-out', id, undefined, undefined, 'Output, 500 mA maximum: power the board through USB, VIN or E5V')
      case 'VIN': return { ...pin(id, 'VIN', 'power-in', id, undefined, undefined, '7 to 12 V into the on-board regulator'), inputVoltage: { min: 7, max: 12 } }
      case 'AREF': return pin(id, 'AREF', 'reserved', id, undefined, undefined, 'Analog reference input')
      case 'AVDD': return pin(id, 'AVDD', 'reserved', id, undefined, undefined, 'Analog supply')
      case 'AGND': return pin(id, 'AGND', 'reserved', id, undefined, undefined, 'Analog ground')
      case 'D72': return pin(id, 'D72', 'reserved', id, 'unavailable', undefined, 'Not connected on this board')
      case 'D71': return pin(id, 'D71', 'reserved', id, 'unavailable', undefined, 'Connected to PA7 (D11) only when JP6 is closed, which also joins it to the Ethernet PHY')
      default: break
    }
    const analog = /^A(\d)$/.exec(label)
    if (analog) return pin(id, label, 'gpio', id, undefined, 78 + Number(analog[1]))
    const gpio = Number(label.slice(1))
    const note: Record<number, string> = {
      10: 'SPI SS', 11: 'SPI MOSI', 12: 'SPI MISO', 13: 'SPI SCK', 14: 'Default I2C SDA', 15: 'Default I2C SCL',
      31: 'Also on CN9 as D56 (PE2)', 56: 'Also on CN10 as D31 (PE2)', 33: 'Drives the green LED LD1',
    }
    return pin(id, label, 'gpio', id, undefined, gpio, note[gpio])
  })
}

// ST's morpho connectors on the Nucleo-144 (UM1974 Table 21, the column for the
// F429ZI and F439ZI), each in pin order: CN11 is the 2x35 header along the
// left edge and CN12 the one along the right, pin 1 at the ST-LINK end, odd
// pins in the left column. Most signals are also on a Zio connector; the rest
// (Ethernet, USB OTG, SWD, the crystals) are reserved in the pin safety below.
const NUCLEO_144_CN11 = [
  'PC10', 'PC11', 'PC12', 'PD2', 'VDD', 'E5V', 'BOOT0', 'GND', 'PF6', '-',
  'PF7', 'IOREF', 'PA13', 'RESET', 'PA14', '+3.3V', 'PA15', '+5V', 'GND', 'GND',
  'PB7', 'GND', 'PC13', 'VIN', 'PC14', '-', 'PC15', 'PA0', 'PH0', 'PA1',
  'PH1', 'PA4', 'VBAT', 'PB0', 'PC2', 'PC1', 'PC3', 'PC0', 'PD4', 'PD3',
  'PD5', 'PG2', 'PD6', 'PG3', 'PD7', 'PE2', 'PE3', 'PE4', 'GND', 'PE5',
  'PF1', 'PF2', 'PF0', 'PF8', 'PD1', 'PF9', 'PD0', 'PG1', 'PG0', 'GND',
  'PE1', 'PE6', 'PG9', 'PG15', 'PG12', 'PG10', '-', 'PG13', 'PD9', 'PG11',
] as const
const NUCLEO_144_CN12 = [
  'PC9', 'PC8', 'PB8', 'PC6', 'PB9', 'PC5', 'AVDD', 'U5V', 'GND', 'PD8',
  'PA5', 'PA12', 'PA6', 'PA11', 'PA7', 'PB12', 'PB6', 'PB11', 'PC7', 'GND',
  'PA9', 'PB2', 'PA8', 'PB1', 'PB10', 'PB15', 'PB4', 'PB14', 'PB5', 'PB13',
  'PB3', 'AGND', 'PA10', 'PC4', 'PA2', 'PF5', 'PA3', 'PF4', 'GND', 'PE8',
  'PD13', 'PF10', 'PD12', 'PE7', 'PD11', 'PD14', 'PE10', 'PD15', 'PE12', 'PF14',
  'PE14', 'PE9', 'PE15', 'GND', 'PE13', 'PE11', 'PF13', 'PF3', 'PF12', 'PF15',
  'PG14', 'PF11', 'GND', 'PE0', 'PD10', 'PG8', 'PG7', 'PG5', 'PG4', 'PG6',
] as const
/** STM32duino's NUCLEO_F4x9ZI digitalPin[] index for each morpho port pin: its first Arduino number. */
const NUCLEO_144_PORT_PINS: Readonly<Record<string, number>> = {
  PG9: 0, PG14: 1, PF15: 2, PE13: 3, PF14: 4, PE11: 5, PE9: 6, PF13: 7,
  PF12: 8, PD15: 9, PD14: 10, PA7: 11, PA6: 12, PA5: 13, PB9: 14, PB8: 15,
  PC6: 16, PB15: 17, PB13: 18, PB12: 19, PA15: 20, PC7: 21, PB5: 22, PB3: 23,
  PA4: 24, PB4: 25, PB6: 26, PB2: 27, PD13: 28, PD12: 29, PD11: 30, PE2: 31,
  PA0: 32, PB0: 33, PE0: 34, PB11: 35, PB10: 36, PE15: 37, PE14: 38, PE12: 39,
  PE10: 40, PE7: 41, PE8: 42, PC8: 43, PC9: 44, PC10: 45, PC11: 46, PC12: 47,
  PD2: 48, PG2: 49, PG3: 50, PD7: 51, PD6: 52, PD5: 53, PD4: 54, PD3: 55,
  PE4: 57, PE5: 58, PE6: 59, PE3: 60, PF8: 61, PF7: 62, PF9: 63, PG1: 64,
  PG0: 65, PD1: 66, PD0: 67, PF0: 68, PF1: 69, PF2: 70, PB7: 73, PB14: 74,
  PC13: 75, PD9: 76, PD8: 77, PA3: 78, PC0: 79, PC3: 80, PF3: 81, PF5: 82,
  PF10: 83, PB1: 84, PC2: 85, PF4: 86, PF6: 87, PA1: 88, PA2: 89, PA8: 90,
  PA9: 91, PA10: 92, PA11: 93, PA12: 94, PA13: 95, PA14: 96, PC1: 97, PC4: 98,
  PC5: 99, PC14: 100, PC15: 101, PD10: 102, PE1: 103, PF11: 104, PG4: 105, PG5: 106,
  PG6: 107, PG7: 108, PG8: 109, PG10: 110, PG11: 111, PG12: 112, PG13: 113, PG15: 114,
  PH0: 115, PH1: 116,
}

function morphoAnchors(prefix: string, labels: readonly string[], side: 'left' | 'right', x: number): PhysicalBoardPinAnchor[] {
  return labels.map((_, index) => ({
    id: `${prefix}-${index + 1}`,
    x: x + ((index % 2) * 8),
    y: 40 + (Math.floor(index / 2) * 7),
    labelAlign: side,
  }))
}

const NUCLEO_144_ZIO_GPIOS: ReadonlySet<number> = new Set(
  [...NUCLEO_144_CN8, ...NUCLEO_144_CN9, ...NUCLEO_144_CN7, ...NUCLEO_144_CN10].flatMap((label) => {
    const analog = /^A(\d)$/.exec(label)
    if (analog) return [78 + Number(analog[1])]
    return /^D\d+$/.test(label) ? [Number(label.slice(1))] : []
  }),
)

function morphoPins(prefix: string, labels: readonly string[]): PhysicalBoardPinProfile[] {
  return labels.map((label, index) => {
    const id = `${prefix}-${index + 1}`
    switch (label) {
      case 'GND': return pin(id, 'GND', 'ground', id)
      case '-': return pin(id, 'NC', 'reserved', id, 'unavailable', undefined, 'Not connected')
      case 'IOREF': return pin(id, 'IOREF', 'reserved', id, undefined, undefined, 'Tells shields the 3.3 V logic level')
      case 'RESET': return pin(id, 'RESET', 'reserved', id, undefined, undefined, 'Board reset')
      case '+3.3V': return pin(id, '3V3', 'power-out', id, undefined, undefined, 'The same 3.3 V output as the Zio 3V3 pin')
      case '+5V': return pin(id, '5V', 'power-out', id, undefined, undefined, 'The same 5 V output as the Zio 5V pin')
      case 'VIN': return pin(id, 'VIN', 'reserved', id, undefined, undefined, 'The same VIN as the Zio pin, 7 to 12 V: feed the board through one of them')
      case 'E5V': return pin(id, 'E5V', 'reserved', id, undefined, undefined, 'External 5 V supply input (UM1974)')
      case 'U5V': return pin(id, 'U5V', 'reserved', id, undefined, undefined, '5 V from the ST-LINK USB socket')
      case 'VDD': return pin(id, 'VDD', 'reserved', id, undefined, undefined, 'The microcontroller supply, 3.3 V')
      case 'BOOT0': return pin(id, 'BOOT0', 'reserved', id, undefined, undefined, 'Boot mode select; leave it unconnected')
      case 'VBAT': return pin(id, 'VBAT', 'reserved', id, undefined, undefined, 'Backup battery supply for the real-time clock')
      case 'AVDD': return pin(id, 'AVDD', 'reserved', id, undefined, undefined, 'Analog supply')
      case 'AGND': return pin(id, 'AGND', 'reserved', id, undefined, undefined, 'Analog ground')
      default: break
    }
    const gpio = NUCLEO_144_PORT_PINS[label]
    const name = gpio >= 78 && gpio <= 86 ? `A${gpio - 78}` : `D${gpio}`
    const note = NUCLEO_144_ZIO_GPIOS.has(gpio) ? `The same signal as Zio ${name}` : undefined
    return pin(id, `${name} / ${label}`, 'gpio', id, undefined, gpio, note)
  })
}

const NUCLEO_144_PINS: PhysicalBoardPinProfile[] = [
  ...zioPins('cn8', NUCLEO_144_CN8),
  ...zioPins('cn9', NUCLEO_144_CN9),
  ...zioPins('cn7', NUCLEO_144_CN7),
  ...zioPins('cn10', NUCLEO_144_CN10),
  ...morphoPins('cn11', NUCLEO_144_CN11),
  ...morphoPins('cn12', NUCLEO_144_CN12),
]

const NUCLEO_144_PIN_ANCHORS = [
  ...zioAnchors([['cn8', NUCLEO_144_CN8], ['cn9', NUCLEO_144_CN9]], 'left', 30),
  ...zioAnchors([['cn7', NUCLEO_144_CN7], ['cn10', NUCLEO_144_CN10]], 'right', 330),
  ...morphoAnchors('cn11', NUCLEO_144_CN11, 'left', 6),
  ...morphoAnchors('cn12', NUCLEO_144_CN12, 'right', 346),
]

const NUCLEO_144_PIN_SAFETY: BoardPinSafety = {
  safeGeneralPurpose: [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 19, 21, 22, 24, 25, 26, 28, 29, 30,
    34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55,
    65, 66, 67, 68, 69, 70, 78, 79, 80, 81, 82, 83, 84, 85, 86,
    // Free on the morpho headers only.
    87, 102, 103, 104, 105, 106, 109, 110, 112, 114,
  ],
  useWithCaution: {
    10: 'SPI SS.',
    11: 'SPI MOSI; also the Ethernet PHY\'s RMII_DV when JP6 is closed.',
    12: 'SPI MISO.',
    13: 'SPI SCK.',
    14: 'Default I2C SDA.',
    15: 'Default I2C SCL.',
    18: 'I2S clock; also Ethernet TXD1 when JP7 is closed.',
    23: 'SWO trace, wired to the ST-LINK.',
    31: 'PE2, also on CN9 as D56.',
    33: 'Green LED LD1.',
    56: 'PE2, also on CN10 as D31.',
  },
  boardReservedOrNotExposed: {
    71: 'Not connected unless JP6 is closed.',
    72: 'Not connected.',
    73: 'Blue LED LD2.',
    74: 'Red LED LD3.',
    75: 'User button B1.',
    76: 'ST-LINK virtual COM port (Serial).',
    77: 'ST-LINK virtual COM port (Serial).',
    88: 'Ethernet RMII, morpho header only.',
    89: 'Ethernet RMII, morpho header only.',
    ...pinsWithReason(90, 94, 'USB OTG, morpho header only.'),
    95: 'SWD.',
    96: 'SWD.',
    97: 'Ethernet RMII, morpho header only.',
    98: 'Ethernet RMII, morpho header only.',
    99: 'Ethernet RMII, morpho header only.',
    100: '32.768 kHz crystal.',
    101: '32.768 kHz crystal.',
    107: 'USB OTG power switch.',
    108: 'USB OTG over-current input.',
    111: 'Ethernet RMII, morpho header only.',
    113: 'Ethernet RMII, morpho header only.',
    115: 'ST-LINK clock input.',
    116: 'ST-LINK clock input.',
  },
}

// Seeed's front pinout turned round so USB is at the bottom: D7-D10 and the
// supply pads down the left, D6-D0 down the right. Pins are GPIO numbers.
const XIAO_C3_LEFT_LABELS = ['D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V'] as const
const XIAO_C3_RIGHT_LABELS = ['D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'] as const

const XIAO_C3_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', XIAO_C3_LEFT_LABELS, 30, 112, 32),
  ...verticalAnchors('right', 'right', XIAO_C3_RIGHT_LABELS, 330, 112, 32),
]

const XIAO_C3_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D7 / GPIO20 / RX', 'gpio', 'left-1', undefined, 20, 'UART RX'),
  pin('left-2', 'D8 / GPIO8 / SCK', 'gpio', 'left-2', undefined, 8, 'Strapping pin; SPI SCK'),
  pin('left-3', 'D9 / GPIO9 / MISO', 'gpio', 'left-3', undefined, 9, 'Strapping pin and the BOOT button; SPI MISO'),
  pin('left-4', 'D10 / GPIO10 / MOSI', 'gpio', 'left-4', undefined, 10, 'SPI MOSI'),
  pin('left-5', '3V3', 'power-out', 'left-5'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB 5 V. Seeed asks for a diode in series when feeding it from another supply'),
  pin('right-1', 'D6 / GPIO21 / TX', 'gpio', 'right-1', undefined, 21, 'UART TX'),
  pin('right-2', 'D5 / GPIO7 / SCL', 'gpio', 'right-2', undefined, 7, 'Default I2C SCL'),
  pin('right-3', 'D4 / GPIO6 / SDA', 'gpio', 'right-3', undefined, 6, 'Default I2C SDA'),
  pin('right-4', 'D3 / GPIO5 / A3', 'gpio', 'right-4', undefined, 5, 'ADC2: Seeed calls its analog reads unreliable'),
  pin('right-5', 'D2 / GPIO4 / A2', 'gpio', 'right-5', undefined, 4),
  pin('right-6', 'D1 / GPIO3 / A1', 'gpio', 'right-6', undefined, 3),
  pin('right-7', 'D0 / GPIO2 / A0', 'gpio', 'right-7', undefined, 2, 'Strapping pin'),
]

// Adafruit's ESP32-S3 Feather pinout turned round so USB is at the bottom. The
// 12-pin header (SDA at the top, VBAT last) runs down the left, level with the
// first twelve pads of the 16-pin header (TXD0 at the top, RESET last) on the
// right. Pins are GPIO numbers.
const FEATHER_S3_LEFT_LABELS = ['SDA', 'SCL', 'D5', 'D6', 'D9', 'D10', 'D11', 'D12', 'D13', 'VBUS', 'EN', 'VBAT'] as const
const FEATHER_S3_RIGHT_LABELS = [
  'TXD0', 'TX', 'RX', 'MISO', 'MOSI', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', '3V3', '3V3', 'RESET',
] as const

const FEATHER_S3_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_S3_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_S3_RIGHT_LABELS, 330, 88, 18),
]

const FEATHER_S3_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'SDA / GPIO3', 'gpio', 'left-1', undefined, 3, 'Default I2C SDA, shared with STEMMA QT; 5 kΩ pull-up'),
  pin('left-2', 'SCL / GPIO4', 'gpio', 'left-2', undefined, 4, 'Default I2C SCL, shared with STEMMA QT; 5 kΩ pull-up'),
  pin('left-3', 'D5 / GPIO5', 'gpio', 'left-3', undefined, 5),
  pin('left-4', 'D6 / GPIO6', 'gpio', 'left-4', undefined, 6),
  pin('left-5', 'D9 / GPIO9', 'gpio', 'left-5', undefined, 9),
  pin('left-6', 'D10 / GPIO10', 'gpio', 'left-6', undefined, 10),
  pin('left-7', 'D11 / GPIO11', 'gpio', 'left-7', undefined, 11),
  pin('left-8', 'D12 / GPIO12', 'gpio', 'left-8', undefined, 12),
  pin('left-9', 'D13 / GPIO13', 'gpio', 'left-9', undefined, 13, 'Drives the red LED'),
  pin('left-10', 'VBUS', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
  pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
  pin('left-12', 'VBAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
  pin('right-1', 'TXD0 / GPIO43', 'gpio', 'right-1', undefined, 43, 'Debug UART TX'),
  pin('right-2', 'TX / GPIO39', 'gpio', 'right-2', undefined, 39, 'Serial1 TX'),
  pin('right-3', 'RX / GPIO38', 'gpio', 'right-3', undefined, 38, 'Serial1 RX'),
  pin('right-4', 'MISO / GPIO37', 'gpio', 'right-4', undefined, 37),
  pin('right-5', 'MOSI / GPIO35', 'gpio', 'right-5', undefined, 35),
  pin('right-6', 'SCK / GPIO36', 'gpio', 'right-6', undefined, 36),
  pin('right-7', 'A5 / GPIO8', 'gpio', 'right-7', undefined, 8),
  pin('right-8', 'A4 / GPIO14', 'gpio', 'right-8', undefined, 14),
  pin('right-9', 'A3 / GPIO15', 'gpio', 'right-9', undefined, 15),
  pin('right-10', 'A2 / GPIO16', 'gpio', 'right-10', undefined, 16),
  pin('right-11', 'A1 / GPIO17', 'gpio', 'right-11', undefined, 17),
  pin('right-12', 'A0 / GPIO18', 'gpio', 'right-12', undefined, 18),
  pin('right-13', 'GND', 'ground', 'right-13'),
  pin('right-14', '3V3', 'power-out', 'right-14'),
  pin('right-15', '3V3', 'power-out', 'right-15'),
  pin('right-16', 'RESET', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
]

// LOLIN's V2.1.0 pinout: the D1 Mini footprint, rails 22.86 mm apart. Pins
// are GPIO numbers; the silkscreen prints the bare number.
const LOLIN_C3_MINI_LEFT_LABELS = ['EN', '3', '2', '1', '0', '4', '5', '3V3'] as const
const LOLIN_C3_MINI_RIGHT_LABELS = ['TX', 'RX', '10', '8', '7', '6', 'GND', 'VBUS'] as const

const LOLIN_C3_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', LOLIN_C3_MINI_LEFT_LABELS, 24, 92, 30),
  ...verticalAnchors('right', 'right', LOLIN_C3_MINI_RIGHT_LABELS, 276, 92, 30),
]

const LOLIN_C3_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'EN', 'reserved', 'left-1', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-2', 'GPIO3 / A3', 'gpio', 'left-2', undefined, 3),
  pin('left-3', 'GPIO2 / A2', 'gpio', 'left-3', undefined, 2, 'Strapping pin'),
  pin('left-4', 'GPIO1 / A1', 'gpio', 'left-4', undefined, 1),
  pin('left-5', 'GPIO0 / A0', 'gpio', 'left-5', undefined, 0),
  pin('left-6', 'GPIO4 / A4', 'gpio', 'left-6', undefined, 4),
  pin('left-7', 'GPIO5 / A5', 'gpio', 'left-7', undefined, 5, 'ADC2: analog reads conflict with Wi-Fi'),
  pin('left-8', '3V3', 'power-out', 'left-8'),
  pin('right-1', 'TX / GPIO21', 'gpio', 'right-1', undefined, 21, 'UART0 TX'),
  pin('right-2', 'RX / GPIO20', 'gpio', 'right-2', undefined, 20, 'UART0 RX'),
  pin('right-3', 'GPIO10 / SCL', 'gpio', 'right-3', undefined, 10, 'Default I2C SCL'),
  pin('right-4', 'GPIO8 / SDA', 'gpio', 'right-4', undefined, 8, 'Strapping pin; default I2C SDA'),
  pin('right-5', 'GPIO7', 'gpio', 'right-5', undefined, 7, 'Drives the on-board WS2812B'),
  pin('right-6', 'GPIO6', 'gpio', 'right-6', undefined, 6),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'VBUS', 'power-in', 'right-8', undefined, undefined, 'USB 5 V. Do not feed it while USB is plugged in'),
]

// Espressif's J1 down the left and J3 down the right, USB at the bottom.
const C3_DEVKITM_LEFT_LABELS = [
  'GND', '3V3', '3V3', 'IO2', 'IO3', 'GND', 'RST', 'GND', 'IO0', 'IO1', 'IO10', 'GND', '5V', '5V', 'GND',
] as const
const C3_DEVKITM_RIGHT_LABELS = [
  'GND', 'TX', 'RX', 'GND', 'IO9', 'IO8', 'GND', 'IO7', 'IO6', 'IO5', 'IO4', 'GND', 'IO18', 'IO19', 'GND',
] as const

const C3_DEVKITM_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', C3_DEVKITM_LEFT_LABELS, 30, 60, 16),
  ...verticalAnchors('right', 'right', C3_DEVKITM_RIGHT_LABELS, 330, 60, 16),
]

const C3_DEVKITM_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'GND', 'ground', 'left-1'),
  pin('left-2', '3V3', 'power-out', 'left-2'),
  pin('left-3', '3V3', 'power-out', 'left-3'),
  pin('left-4', 'IO2', 'gpio', 'left-4', undefined, 2, 'Strapping pin'),
  pin('left-5', 'IO3', 'gpio', 'left-5', undefined, 3),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', 'RST', 'reserved', 'left-7', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-8', 'GND', 'ground', 'left-8'),
  pin('left-9', 'IO0', 'gpio', 'left-9', undefined, 0),
  pin('left-10', 'IO1', 'gpio', 'left-10', undefined, 1),
  pin('left-11', 'IO10', 'gpio', 'left-11', undefined, 10),
  pin('left-12', 'GND', 'ground', 'left-12'),
  pin('left-13', '5V', 'power-out', 'left-13', undefined, undefined, 'The same 5 V net as the pin below'),
  pin('left-14', '5V', 'power-in', 'left-14', undefined, undefined, 'Use one supply only: USB, this pin or 3V3'),
  pin('left-15', 'GND', 'ground', 'left-15'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'TX / IO21', 'gpio', 'right-2', undefined, 21, 'UART0 TX, used by the USB bridge'),
  pin('right-3', 'RX / IO20', 'gpio', 'right-3', undefined, 20, 'UART0 RX, used by the USB bridge'),
  pin('right-4', 'GND', 'ground', 'right-4'),
  pin('right-5', 'IO9', 'gpio', 'right-5', undefined, 9, 'Strapping pin and the BOOT button; default I2C SCL'),
  pin('right-6', 'IO8', 'gpio', 'right-6', undefined, 8, 'Strapping pin; drives the on-board RGB LED; default I2C SDA'),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'IO7', 'gpio', 'right-8', undefined, 7, 'SPI SS'),
  pin('right-9', 'IO6', 'gpio', 'right-9', undefined, 6, 'SPI MOSI'),
  pin('right-10', 'IO5', 'gpio', 'right-10', undefined, 5, 'SPI MISO; ADC2: analog reads conflict with Wi-Fi'),
  pin('right-11', 'IO4', 'gpio', 'right-11', undefined, 4, 'SPI SCK'),
  pin('right-12', 'GND', 'ground', 'right-12'),
  pin('right-13', 'IO18', 'gpio', 'right-13', undefined, 18, 'Native USB D-; free, as the board USB goes through a USB-UART bridge'),
  pin('right-14', 'IO19', 'gpio', 'right-14', undefined, 19, 'Native USB D+; free, as the board USB goes through a USB-UART bridge'),
  pin('right-15', 'GND', 'ground', 'right-15'),
]

// Seeed's XIAO ESP32C6 front pinout turned so USB is at the bottom, as the
// XIAO ESP32C3's. Pins are GPIO numbers.
const XIAO_C6_LEFT_LABELS = ['D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V'] as const
const XIAO_C6_RIGHT_LABELS = ['D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'] as const

const XIAO_C6_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', XIAO_C6_LEFT_LABELS, 30, 112, 32),
  ...verticalAnchors('right', 'right', XIAO_C6_RIGHT_LABELS, 330, 112, 32),
]

const XIAO_C6_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D7 / GPIO17 / RX', 'gpio', 'left-1', undefined, 17, 'UART0 RX'),
  pin('left-2', 'D8 / GPIO19 / SCK', 'gpio', 'left-2', undefined, 19, 'SPI SCK'),
  pin('left-3', 'D9 / GPIO20 / MISO', 'gpio', 'left-3', undefined, 20, 'SPI MISO'),
  pin('left-4', 'D10 / GPIO18 / MOSI', 'gpio', 'left-4', undefined, 18, 'SPI MOSI'),
  pin('left-5', '3V3', 'power-out', 'left-5'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB 5 V. Do not feed it while USB is plugged in'),
  pin('right-1', 'D6 / GPIO16 / TX', 'gpio', 'right-1', undefined, 16, 'UART0 TX'),
  pin('right-2', 'D5 / GPIO23 / SCL', 'gpio', 'right-2', undefined, 23, 'Default I2C SCL'),
  pin('right-3', 'D4 / GPIO22 / SDA', 'gpio', 'right-3', undefined, 22, 'Default I2C SDA'),
  pin('right-4', 'D3 / GPIO21', 'gpio', 'right-4', undefined, 21),
  pin('right-5', 'D2 / GPIO2 / A2', 'gpio', 'right-5', undefined, 2),
  pin('right-6', 'D1 / GPIO1 / A1', 'gpio', 'right-6', undefined, 1),
  pin('right-7', 'D0 / GPIO0 / A0', 'gpio', 'right-7', undefined, 0),
]

// The UNO R4 boards keep the R3 shield layout. The last power-header pad is
// BOOT rather than NC, D0 and D1 are Serial1 rather than the USB serial, A0 is
// a DAC, A1 to A3 reach the op-amp, and VIN takes 6 to 24 V through a buck
// converter.
const UNO_R4_VIN = 'Into the on-board buck converter; Arduino recommends 6 to 24 V'

function unoR4Pins(peripheralNotes: Record<number, string>): PhysicalBoardPinProfile[] {
  return UNO_R3_PINS.map((entry) => {
    switch (entry.id) {
      case 'left-1': return pin('left-1', 'D0 / RX', 'gpio', 'left-1', undefined, 0, 'Serial1 RX; separate from the USB serial')
      case 'left-2': return pin('left-2', 'D1 / TX', 'gpio', 'left-2', undefined, 1, 'Serial1 TX; separate from the USB serial')
      case 'right-3': return pin('right-3', 'A3', 'gpio', 'right-3', undefined, 17, 'Op-amp output')
      case 'right-4': return pin('right-4', 'A2', 'gpio', 'right-4', undefined, 16, 'Op-amp inverting input')
      case 'right-5': return pin('right-5', 'A1', 'gpio', 'right-5', undefined, 15, 'Op-amp non-inverting input')
      case 'right-6': return pin('right-6', 'A0 / DAC', 'gpio', 'right-6', undefined, 14, '12-bit DAC output')
      case 'right-7': return { ...pin('right-7', 'VIN', 'power-in', 'right-7', undefined, undefined, UNO_R4_VIN), inputVoltage: { min: 6, max: 24 } }
      case 'right-10': return pin('right-10', '5V', 'power-out', 'right-10', undefined, undefined, 'Regulator output: power the board through USB, the jack or VIN')
      case 'right-11': return pin('right-11', '3V3', 'power-out', 'right-11')
      case 'right-14': return pin('right-14', 'BOOT', 'reserved', 'right-14', undefined, undefined, 'Bootloader entry')
      default: {
        const extra = entry.gpio === undefined ? undefined : peripheralNotes[entry.gpio]
        if (!extra) return entry
        return { ...entry, note: entry.note ? `${entry.note}; ${extra}` : extra }
      }
    }
  })
}

// CAN0 needs an external transceiver on either board.
const UNO_R4_MINIMA_PINS = unoR4Pins({ 4: 'CAN0', 5: 'CAN0' })
const UNO_R4_WIFI_PINS = unoR4Pins({ 10: 'CAN0 TX', 13: 'CAN0 RX' })

const UNO_R4_PIN_SAFETY: BoardPinSafety = {
  safeGeneralPurpose: [2, 3, 4, 5, 6, 7, 8, 9],
  useWithCaution: {
    0: 'Serial1 RX.',
    1: 'Serial1 TX.',
    13: 'Drives the on-board L LED.',
    14: 'The DAC output.',
    18: 'Default I2C SDA.',
    19: 'Default I2C SCL.',
  },
  boardReservedOrNotExposed: {},
}

// Adafruit's ESP32 Feather V2 pinout turned so USB is at the bottom: the
// 12-pin header (SDA at the top, BAT last) down the left, level with the first
// twelve pads of the 16-pin header (D37 at the top, RESET last) on the right.
const FEATHER_V2_LEFT_LABELS = ['SDA', 'SCL', 'D14', 'D32', 'D15', 'D33', 'D27', 'D12', 'D13', 'USB', 'EN', 'BAT'] as const
const FEATHER_V2_RIGHT_LABELS = [
  'D37', 'TX', 'RX', 'MI', 'MO', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', 'NC', '3V', 'RST',
] as const

const FEATHER_V2_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_V2_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_V2_RIGHT_LABELS, 330, 88, 18),
]

const FEATHER_V2_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'SDA / GPIO22', 'gpio', 'left-1', undefined, 22, 'Default I2C SDA, shared with STEMMA QT'),
  pin('left-2', 'SCL / GPIO20', 'gpio', 'left-2', undefined, 20, 'Default I2C SCL, shared with STEMMA QT'),
  pin('left-3', 'D14 / GPIO14', 'gpio', 'left-3', undefined, 14, 'Outputs PWM at boot; ADC2'),
  pin('left-4', 'D32 / GPIO32', 'gpio', 'left-4', undefined, 32),
  pin('left-5', 'D15 / GPIO15', 'gpio', 'left-5', undefined, 15, 'Strapping pin; outputs PWM at boot'),
  pin('left-6', 'D33 / GPIO33', 'gpio', 'left-6', undefined, 33),
  pin('left-7', 'D27 / GPIO27', 'gpio', 'left-7', undefined, 27),
  pin('left-8', 'D12 / GPIO12', 'gpio', 'left-8', undefined, 12, 'Strapping pin that sets the flash voltage: must be low at reset'),
  pin('left-9', 'D13 / GPIO13', 'gpio', 'left-9', undefined, 13, 'Drives the red LED'),
  pin('left-10', 'USB', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
  pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
  pin('left-12', 'BAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
  pin('right-1', 'D37 / GPIO37', 'gpio', 'right-1', undefined, 37, 'Input-only'),
  pin('right-2', 'TX / GPIO8', 'gpio', 'right-2', undefined, 8, 'Serial1 TX'),
  pin('right-3', 'RX / GPIO7', 'gpio', 'right-3', undefined, 7, 'Serial1 RX'),
  pin('right-4', 'MISO / GPIO21', 'gpio', 'right-4', undefined, 21),
  pin('right-5', 'MOSI / GPIO19', 'gpio', 'right-5', undefined, 19),
  pin('right-6', 'SCK / GPIO5', 'gpio', 'right-6', undefined, 5, 'Strapping pin'),
  pin('right-7', 'A5 / GPIO4', 'gpio', 'right-7', undefined, 4, 'ADC2'),
  pin('right-8', 'A4 / GPIO36', 'gpio', 'right-8', undefined, 36, 'Input-only'),
  pin('right-9', 'A3 / GPIO39', 'gpio', 'right-9', undefined, 39, 'Input-only'),
  pin('right-10', 'A2 / GPIO34', 'gpio', 'right-10', undefined, 34, 'Input-only'),
  pin('right-11', 'A1 / GPIO25', 'gpio', 'right-11', undefined, 25, 'DAC1; ADC2'),
  pin('right-12', 'A0 / GPIO26', 'gpio', 'right-12', undefined, 26, 'DAC2; ADC2'),
  pin('right-13', 'GND', 'ground', 'right-13'),
  pin('right-14', 'NC', 'reserved', 'right-14', 'unavailable', undefined, 'Not connected'),
  pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Printed 3V'),
  pin('right-16', 'RESET', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
]

// Espressif's ESP32-S2-DevKitC-1 J1 down the left and J3 down the right, the
// UART and native USB ports at the bottom. Pins are GPIO numbers.
const S2_DEVKITC_LEFT_LABELS = [
  '3V3', '3V3', 'RST', '4', '5', '6', '7', '15', '16', '17', '18',
  '8', '3', '46', '9', '10', '11', '12', '13', '14', '5V', 'G',
] as const
const S2_DEVKITC_RIGHT_LABELS = [
  'G', 'TX', 'RX', '1', '2', '42', '41', '40', '39', '38', '37',
  '36', '35', '0', '45', '34', '33', '21', '20', '19', 'G', 'G',
] as const

const S2_DEVKITC_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', S2_DEVKITC_LEFT_LABELS, 30, 40, 13),
  ...verticalAnchors('right', 'right', S2_DEVKITC_RIGHT_LABELS, 330, 40, 13),
]

const S2_ADC2 = 'ADC2: analog reads conflict with Wi-Fi'

const S2_DEVKITC_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', '3V3', 'power-out', 'left-2'),
  pin('left-3', 'RST', 'reserved', 'left-3', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-4', 'GPIO4', 'gpio', 'left-4', undefined, 4),
  pin('left-5', 'GPIO5', 'gpio', 'left-5', undefined, 5),
  pin('left-6', 'GPIO6', 'gpio', 'left-6', undefined, 6),
  pin('left-7', 'GPIO7', 'gpio', 'left-7', undefined, 7),
  pin('left-8', 'GPIO15', 'gpio', 'left-8', undefined, 15, S2_ADC2),
  pin('left-9', 'GPIO16', 'gpio', 'left-9', undefined, 16, S2_ADC2),
  pin('left-10', 'GPIO17', 'gpio', 'left-10', undefined, 17, `DAC 1; ${S2_ADC2}`),
  pin('left-11', 'GPIO18', 'gpio', 'left-11', undefined, 18, `Drives the on-board RGB LED; DAC 2; ${S2_ADC2}`),
  pin('left-12', 'GPIO8 / SDA', 'gpio', 'left-12', undefined, 8, 'Default I2C SDA'),
  pin('left-13', 'GPIO3', 'gpio', 'left-13', undefined, 3),
  pin('left-14', 'GPIO46', 'gpio', 'left-14', undefined, 46, 'Strapping pin; input-only with no internal pull resistor'),
  pin('left-15', 'GPIO9 / SCL', 'gpio', 'left-15', undefined, 9, 'Default I2C SCL'),
  pin('left-16', 'GPIO10', 'gpio', 'left-16', undefined, 10),
  pin('left-17', 'GPIO11', 'gpio', 'left-17', undefined, 11, S2_ADC2),
  pin('left-18', 'GPIO12', 'gpio', 'left-18', undefined, 12, S2_ADC2),
  pin('left-19', 'GPIO13', 'gpio', 'left-19', undefined, 13, S2_ADC2),
  pin('left-20', 'GPIO14', 'gpio', 'left-20', undefined, 14, S2_ADC2),
  pin('left-21', '5V', 'power-in', 'left-21', undefined, undefined, 'Use one supply only: USB, this pin or 3V3'),
  pin('left-22', 'GND', 'ground', 'left-22'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'TX / GPIO43', 'gpio', 'right-2', undefined, 43, 'UART0 TX, used by the USB bridge'),
  pin('right-3', 'RX / GPIO44', 'gpio', 'right-3', undefined, 44, 'UART0 RX, used by the USB bridge'),
  pin('right-4', 'GPIO1', 'gpio', 'right-4', undefined, 1),
  pin('right-5', 'GPIO2', 'gpio', 'right-5', undefined, 2),
  pin('right-6', 'GPIO42', 'gpio', 'right-6', undefined, 42, 'JTAG MTMS'),
  pin('right-7', 'GPIO41', 'gpio', 'right-7', undefined, 41, 'JTAG MTDI'),
  pin('right-8', 'GPIO40', 'gpio', 'right-8', undefined, 40, 'JTAG MTDO'),
  pin('right-9', 'GPIO39', 'gpio', 'right-9', undefined, 39, 'JTAG MTCK'),
  pin('right-10', 'GPIO38', 'gpio', 'right-10', undefined, 38),
  pin('right-11', 'GPIO37', 'gpio', 'right-11', undefined, 37),
  pin('right-12', 'GPIO36', 'gpio', 'right-12', undefined, 36, 'SPI SCK'),
  pin('right-13', 'GPIO35', 'gpio', 'right-13', undefined, 35, 'SPI MOSI'),
  pin('right-14', 'GPIO0', 'gpio', 'right-14', undefined, 0, 'Strapping pin and the BOOT button'),
  pin('right-15', 'GPIO45', 'gpio', 'right-15', undefined, 45, 'Strapping pin that sets the flash voltage'),
  pin('right-16', 'GPIO34', 'gpio', 'right-16', undefined, 34, 'SPI SS'),
  pin('right-17', 'GPIO33', 'gpio', 'right-17', undefined, 33),
  pin('right-18', 'GPIO21', 'gpio', 'right-18', undefined, 21),
  pin('right-19', 'GPIO20', 'gpio', 'right-19', undefined, 20, 'Native USB D+'),
  pin('right-20', 'GPIO19', 'gpio', 'right-20', undefined, 19, 'Native USB D-'),
  pin('right-21', 'GND', 'ground', 'right-21'),
  pin('right-22', 'GND', 'ground', 'right-22'),
]

// Espressif's ESP32-C6-DevKitM-1 J1 down the left and J3 down the right.
const C6_DEVKITM_LEFT_LABELS = [
  '3V3', 'RST', '2', '3', '4', '5', '0', '1', '8', '6', '7', '14', 'GND', '5V', 'GND',
] as const
const C6_DEVKITM_RIGHT_LABELS = [
  'GND', 'TX', 'RX', '23', '22', '21', '20', '19', '18', '15', '9', 'GND', '13', '12', 'GND',
] as const

const C6_DEVKITM_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', C6_DEVKITM_LEFT_LABELS, 30, 60, 16),
  ...verticalAnchors('right', 'right', C6_DEVKITM_RIGHT_LABELS, 330, 60, 16),
]

const C6_DEVKITM_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', 'RST', 'reserved', 'left-2', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-3', 'GPIO2', 'gpio', 'left-3', undefined, 2),
  pin('left-4', 'GPIO3', 'gpio', 'left-4', undefined, 3),
  pin('left-5', 'GPIO4', 'gpio', 'left-5', undefined, 4, 'Strapping pin; JTAG MTMS'),
  pin('left-6', 'GPIO5', 'gpio', 'left-6', undefined, 5, 'Strapping pin; JTAG MTDI'),
  pin('left-7', 'GPIO0', 'gpio', 'left-7', undefined, 0),
  pin('left-8', 'GPIO1', 'gpio', 'left-8', undefined, 1),
  pin('left-9', 'GPIO8', 'gpio', 'left-9', undefined, 8, 'Strapping pin; drives the on-board RGB LED'),
  pin('left-10', 'GPIO6', 'gpio', 'left-10', undefined, 6),
  pin('left-11', 'GPIO7', 'gpio', 'left-11', undefined, 7),
  pin('left-12', 'GPIO14', 'gpio', 'left-12', undefined, 14),
  pin('left-13', 'GND', 'ground', 'left-13'),
  pin('left-14', '5V', 'power-in', 'left-14', undefined, undefined, 'Use one supply only: USB, this pin or 3V3'),
  pin('left-15', 'GND', 'ground', 'left-15'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'TX / GPIO16', 'gpio', 'right-2', undefined, 16, 'UART0 TX, used by the USB bridge'),
  pin('right-3', 'RX / GPIO17', 'gpio', 'right-3', undefined, 17, 'UART0 RX, used by the USB bridge'),
  pin('right-4', 'GPIO23 / SDA', 'gpio', 'right-4', undefined, 23, 'Default I2C SDA'),
  pin('right-5', 'GPIO22 / SCL', 'gpio', 'right-5', undefined, 22, 'Default I2C SCL'),
  pin('right-6', 'GPIO21', 'gpio', 'right-6', undefined, 21, 'SPI SCK'),
  pin('right-7', 'GPIO20', 'gpio', 'right-7', undefined, 20, 'SPI MISO'),
  pin('right-8', 'GPIO19', 'gpio', 'right-8', undefined, 19, 'SPI MOSI'),
  pin('right-9', 'GPIO18', 'gpio', 'right-9', undefined, 18, 'SPI SS'),
  pin('right-10', 'GPIO15', 'gpio', 'right-10', undefined, 15, 'Strapping pin'),
  pin('right-11', 'GPIO9', 'gpio', 'right-11', undefined, 9, 'Strapping pin and the BOOT button'),
  pin('right-12', 'GND', 'ground', 'right-12'),
  pin('right-13', 'GPIO13', 'gpio', 'right-13', undefined, 13, 'Native USB D+'),
  pin('right-14', 'GPIO12', 'gpio', 'right-14', undefined, 12, 'Native USB D-'),
  pin('right-15', 'GND', 'ground', 'right-15'),
]

// Espressif's ESP32-H2-DevKitM-1 J1 down the left and J3 down the right.
const H2_DEVKITM_LEFT_LABELS = [
  '3V3', 'RST', '0', '1', '2', '3', '13', '14', '4', '5', 'NC', 'VBAT', 'G', '5V', 'G',
] as const
const H2_DEVKITM_RIGHT_LABELS = [
  'G', 'TX', 'RX', '10', '11', '25', '12', '8', '22', 'G', '9', 'G', '27', '26', 'G',
] as const

const H2_DEVKITM_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', H2_DEVKITM_LEFT_LABELS, 30, 60, 16),
  ...verticalAnchors('right', 'right', H2_DEVKITM_RIGHT_LABELS, 330, 60, 16),
]

const H2_DEVKITM_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', '3V3', 'power-out', 'left-1'),
  pin('left-2', 'RST', 'reserved', 'left-2', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-3', 'GPIO0', 'gpio', 'left-3', undefined, 0),
  pin('left-4', 'GPIO1', 'gpio', 'left-4', undefined, 1),
  pin('left-5', 'GPIO2', 'gpio', 'left-5', undefined, 2, 'JTAG MTMS'),
  pin('left-6', 'GPIO3', 'gpio', 'left-6', undefined, 3, 'JTAG MTDO'),
  pin('left-7', 'GPIO13', 'gpio', 'left-7', undefined, 13, '32 kHz crystal on boards from PW-2024-02'),
  pin('left-8', 'GPIO14', 'gpio', 'left-8', undefined, 14, '32 kHz crystal on boards from PW-2024-02'),
  pin('left-9', 'GPIO4', 'gpio', 'left-9', undefined, 4, 'JTAG MTCK'),
  pin('left-10', 'GPIO5', 'gpio', 'left-10', undefined, 5, 'JTAG MTDI'),
  pin('left-11', 'NC', 'reserved', 'left-11', 'unavailable', undefined, 'Not connected'),
  pin('left-12', 'VBAT', 'reserved', 'left-12', undefined, undefined, '3.3 V supply or battery input; not a 5 V input'),
  pin('left-13', 'GND', 'ground', 'left-13'),
  pin('left-14', '5V', 'power-in', 'left-14', undefined, undefined, 'Use one supply only: USB, this pin or 3V3'),
  pin('left-15', 'GND', 'ground', 'left-15'),
  pin('right-1', 'GND', 'ground', 'right-1'),
  pin('right-2', 'TX / GPIO24', 'gpio', 'right-2', undefined, 24, 'UART0 TX, used by the USB bridge'),
  pin('right-3', 'RX / GPIO23', 'gpio', 'right-3', undefined, 23, 'UART0 RX, used by the USB bridge'),
  pin('right-4', 'GPIO10', 'gpio', 'right-4', undefined, 10),
  pin('right-5', 'GPIO11', 'gpio', 'right-5', undefined, 11),
  pin('right-6', 'GPIO25', 'gpio', 'right-6', undefined, 25, 'Strapping pin; must not float at reset'),
  pin('right-7', 'GPIO12 / SDA', 'gpio', 'right-7', undefined, 12, 'Default I2C SDA'),
  pin('right-8', 'GPIO8', 'gpio', 'right-8', undefined, 8, 'Strapping pin; drives the on-board RGB LED'),
  pin('right-9', 'GPIO22 / SCL', 'gpio', 'right-9', undefined, 22, 'Default I2C SCL'),
  pin('right-10', 'GND', 'ground', 'right-10'),
  pin('right-11', 'GPIO9', 'gpio', 'right-11', undefined, 9, 'Strapping pin and the BOOT button'),
  pin('right-12', 'GND', 'ground', 'right-12'),
  pin('right-13', 'GPIO27', 'gpio', 'right-13', undefined, 27, 'Native USB D+'),
  pin('right-14', 'GPIO26', 'gpio', 'right-14', undefined, 26, 'Native USB D-'),
  pin('right-15', 'GND', 'ground', 'right-15'),
]

// Adafruit's ESP32-S2 Feather pinout turned so USB is at the bottom: the
// 12-pin header (SDA at the top, BAT last) down the left, level with the first
// twelve pads of the 16-pin header (DB at the top, RST last) on the right.
const FEATHER_S2_LEFT_LABELS = ['SDA', 'SCL', '5', '6', '9', '10', '11', '12', '13', 'USB', 'EN', 'BAT'] as const
const FEATHER_S2_RIGHT_LABELS = [
  'DB', 'TX', 'RX', 'MI', 'MO', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', '3V', '3V', 'RST',
] as const

const FEATHER_S2_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_S2_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_S2_RIGHT_LABELS, 330, 88, 18),
]

const FEATHER_S2_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'SDA / GPIO3', 'gpio', 'left-1', undefined, 3, 'Default I2C SDA, shared with STEMMA QT; 5 kΩ pull-up'),
  pin('left-2', 'SCL / GPIO4', 'gpio', 'left-2', undefined, 4, 'Default I2C SCL, shared with STEMMA QT; 5 kΩ pull-up'),
  pin('left-3', 'D5 / GPIO5', 'gpio', 'left-3', undefined, 5),
  pin('left-4', 'D6 / GPIO6', 'gpio', 'left-4', undefined, 6),
  pin('left-5', 'D9 / GPIO9', 'gpio', 'left-5', undefined, 9),
  pin('left-6', 'D10 / GPIO10', 'gpio', 'left-6', undefined, 10),
  pin('left-7', 'D11 / GPIO11', 'gpio', 'left-7', undefined, 11, S2_ADC2),
  pin('left-8', 'D12 / GPIO12', 'gpio', 'left-8', undefined, 12, S2_ADC2),
  pin('left-9', 'D13 / GPIO13', 'gpio', 'left-9', undefined, 13, 'Drives the red LED'),
  pin('left-10', 'USB', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
  pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
  pin('left-12', 'BAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
  pin('right-1', 'DB / GPIO43', 'gpio', 'right-1', undefined, 43, 'Debug UART TX'),
  pin('right-2', 'TX / GPIO39', 'gpio', 'right-2', undefined, 39, 'Serial1 TX; JTAG MTCK'),
  pin('right-3', 'RX / GPIO38', 'gpio', 'right-3', undefined, 38, 'Serial1 RX'),
  pin('right-4', 'MISO / GPIO37', 'gpio', 'right-4', undefined, 37),
  pin('right-5', 'MOSI / GPIO35', 'gpio', 'right-5', undefined, 35),
  pin('right-6', 'SCK / GPIO36', 'gpio', 'right-6', undefined, 36),
  pin('right-7', 'A5 / GPIO8', 'gpio', 'right-7', undefined, 8),
  pin('right-8', 'A4 / GPIO14', 'gpio', 'right-8', undefined, 14, S2_ADC2),
  pin('right-9', 'A3 / GPIO15', 'gpio', 'right-9', undefined, 15, S2_ADC2),
  pin('right-10', 'A2 / GPIO16', 'gpio', 'right-10', undefined, 16, S2_ADC2),
  pin('right-11', 'A1 / GPIO17', 'gpio', 'right-11', undefined, 17, `DAC 1; ${S2_ADC2}`),
  pin('right-12', 'A0 / GPIO18', 'gpio', 'right-12', undefined, 18, `DAC 2; ${S2_ADC2}`),
  pin('right-13', 'GND', 'ground', 'right-13'),
  pin('right-14', '3V3', 'power-out', 'right-14', undefined, undefined, 'Printed 3V'),
  pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Printed 3V'),
  pin('right-16', 'RESET', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
]

// Adafruit's QT Py ESP32-S2 turned so USB is at the bottom: the XIAO
// footprint, seven castellated pads a side. Pins are GPIO numbers.
const QT_PY_S2_LEFT_LABELS = ['RX', 'SCK', 'MI', 'MO', '3V', 'GND', '5V'] as const
const QT_PY_S2_RIGHT_LABELS = ['TX', 'SCL', 'SDA', 'A3', 'A2', 'A1', 'A0'] as const

const QT_PY_S2_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', QT_PY_S2_LEFT_LABELS, 30, 112, 32),
  ...verticalAnchors('right', 'right', QT_PY_S2_RIGHT_LABELS, 330, 112, 32),
]

const QT_PY_S2_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'RX / GPIO16', 'gpio', 'left-1', undefined, 16, `Serial1 RX; ${S2_ADC2}`),
  pin('left-2', 'SCK / GPIO36', 'gpio', 'left-2', undefined, 36),
  pin('left-3', 'MISO / GPIO37', 'gpio', 'left-3', undefined, 37),
  pin('left-4', 'MOSI / GPIO35', 'gpio', 'left-4', undefined, 35),
  pin('left-5', '3V3', 'power-out', 'left-5', undefined, undefined, 'Printed 3V'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB 5 V through a diode; keep the draw near 500 mA'),
  pin('right-1', 'TX / GPIO5', 'gpio', 'right-1', undefined, 5, 'Serial1 TX'),
  pin('right-2', 'SCL / GPIO6', 'gpio', 'right-2', undefined, 6, 'Default I2C SCL; no pull-up fitted'),
  pin('right-3', 'SDA / GPIO7', 'gpio', 'right-3', undefined, 7, 'Default I2C SDA; no pull-up fitted'),
  pin('right-4', 'A3 / GPIO8', 'gpio', 'right-4', undefined, 8),
  pin('right-5', 'A2 / GPIO9', 'gpio', 'right-5', undefined, 9),
  pin('right-6', 'A1 / GPIO17', 'gpio', 'right-6', undefined, 17, `DAC 1; ${S2_ADC2}`),
  pin('right-7', 'A0 / GPIO18', 'gpio', 'right-7', undefined, 18, `DAC 2; ${S2_ADC2}`),
]

// Adafruit's Feather HUZZAH ESP8266 turned so USB is at the bottom: the
// 12-pin header (SDA at the top, BAT last) down the left, level with the first
// twelve pads of the 16-pin header (CHPD at the top, RST last) on the right.
// Pins are GPIO numbers; the SPI pins appear on both headers.
const HUZZAH_LEFT_LABELS = ['SDA', 'SCL', '2', '16', '0', '15', '13', '12', '14', 'USB', 'EN', 'BAT'] as const
const HUZZAH_RIGHT_LABELS = [
  'CHPD', 'TX', 'RX', 'MISO', 'MOSI', 'SCK', 'NC', 'NC', 'NC', 'NC', 'NC', 'A', 'GND', 'NC', '3V', 'RST',
] as const

const HUZZAH_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', HUZZAH_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', HUZZAH_RIGHT_LABELS, 330, 88, 18),
]

function huzzahNc(id: string): PhysicalBoardPinProfile {
  return pin(id, 'NC', 'reserved', id, 'unavailable', undefined, 'Not connected')
}

const HUZZAH_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'SDA / GPIO4', 'gpio', 'left-1', undefined, 4, 'Default I2C SDA'),
  pin('left-2', 'SCL / GPIO5', 'gpio', 'left-2', undefined, 5, 'Default I2C SCL'),
  pin('left-3', 'GPIO2', 'gpio', 'left-3', undefined, 2, 'Boot-strapping pin, pulled high; drives the blue LED'),
  pin('left-4', 'GPIO16', 'gpio', 'left-4', undefined, 16, 'Deep-sleep wake; no interrupt or PWM'),
  pin('left-5', 'GPIO0', 'gpio', 'left-5', undefined, 0, 'Boot-strapping pin: low at power-up enters the bootloader; drives the red LED'),
  pin('left-6', 'GPIO15', 'gpio', 'left-6', undefined, 15, 'Boot-strapping pin, pulled low'),
  pin('left-7', 'MOSI / GPIO13', 'gpio', 'left-7', undefined, 13, 'The same signal as MOSI on the right header'),
  pin('left-8', 'MISO / GPIO12', 'gpio', 'left-8', undefined, 12, 'The same signal as MISO on the right header'),
  pin('left-9', 'SCK / GPIO14', 'gpio', 'left-9', undefined, 14, 'The same signal as SCK on the right header'),
  pin('left-10', 'USB', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
  pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
  pin('left-12', 'BAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
  pin('right-1', 'CHPD', 'reserved', 'right-1', undefined, undefined, 'Chip enable, pulled high; pull low to reset'),
  pin('right-2', 'TX / GPIO1', 'gpio', 'right-2', undefined, 1, 'Serial TX; shared with the USB bridge'),
  pin('right-3', 'RX / GPIO3', 'gpio', 'right-3', undefined, 3, 'Serial RX; shared with the USB bridge'),
  pin('right-4', 'MISO / GPIO12', 'gpio', 'right-4', undefined, 12, 'SPI MISO'),
  pin('right-5', 'MOSI / GPIO13', 'gpio', 'right-5', undefined, 13, 'SPI MOSI'),
  pin('right-6', 'SCK / GPIO14', 'gpio', 'right-6', undefined, 14, 'SPI SCK'),
  huzzahNc('right-7'),
  huzzahNc('right-8'),
  huzzahNc('right-9'),
  huzzahNc('right-10'),
  huzzahNc('right-11'),
  pin('right-12', 'A0', 'analog', 'right-12', undefined, 17, 'Analog input only, 0 to 1.0 V'),
  pin('right-13', 'GND', 'ground', 'right-13'),
  huzzahNc('right-14'),
  pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Printed 3V; keep the draw under 250 mA'),
  pin('right-16', 'RST', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
]

// LOLIN's S2 Mini v1.0.0: four 8-pad columns, two a side 2.54 mm apart, the
// D1 Mini outline. Outer columns are `left-N` and `right-N`, inner columns
// `leftin-N` and `rightin-N`, each numbered from the top with USB at the
// bottom. Pins are GPIO numbers, as printed on the board.
const S2_MINI_LEFT_LABELS = ['EN', '3', '5', '7', '9', '11', '12', '3V3'] as const
const S2_MINI_LEFT_INNER_LABELS = ['1', '2', '4', '6', '8', '10', '13', '14'] as const
const S2_MINI_RIGHT_INNER_LABELS = ['40', '38', '36', '34', '21', '17', 'GND', '15'] as const
const S2_MINI_RIGHT_LABELS = ['39', '37', '35', '33', '18', '16', 'GND', 'VBUS'] as const

const S2_MINI_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', S2_MINI_LEFT_LABELS, 24, 92, 30),
  ...verticalAnchors('leftin', 'left', S2_MINI_LEFT_INNER_LABELS, 60, 92, 30),
  ...verticalAnchors('rightin', 'right', S2_MINI_RIGHT_INNER_LABELS, 240, 92, 30),
  ...verticalAnchors('right', 'right', S2_MINI_RIGHT_LABELS, 276, 92, 30),
]

const S2_MINI_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'EN', 'reserved', 'left-1', undefined, undefined, 'Chip enable; pull low to reset'),
  pin('left-2', 'GPIO3', 'gpio', 'left-2', undefined, 3),
  pin('left-3', 'GPIO5', 'gpio', 'left-3', undefined, 5),
  pin('left-4', 'GPIO7', 'gpio', 'left-4', undefined, 7, 'SPI SCK'),
  pin('left-5', 'GPIO9', 'gpio', 'left-5', undefined, 9, 'SPI MISO'),
  pin('left-6', 'GPIO11', 'gpio', 'left-6', undefined, 11, `SPI MOSI; ${S2_ADC2}`),
  pin('left-7', 'GPIO12', 'gpio', 'left-7', undefined, 12, `SPI SS; ${S2_ADC2}. Early boards print 12 and 13 swapped`),
  pin('left-8', '3V3', 'power-out', 'left-8'),
  pin('leftin-1', 'GPIO1', 'gpio', 'leftin-1', undefined, 1),
  pin('leftin-2', 'GPIO2', 'gpio', 'leftin-2', undefined, 2),
  pin('leftin-3', 'GPIO4', 'gpio', 'leftin-3', undefined, 4),
  pin('leftin-4', 'GPIO6', 'gpio', 'leftin-4', undefined, 6),
  pin('leftin-5', 'GPIO8', 'gpio', 'leftin-5', undefined, 8),
  pin('leftin-6', 'GPIO10', 'gpio', 'leftin-6', undefined, 10),
  pin('leftin-7', 'GPIO13', 'gpio', 'leftin-7', undefined, 13, `${S2_ADC2}. Early boards print 12 and 13 swapped`),
  pin('leftin-8', 'GPIO14', 'gpio', 'leftin-8', undefined, 14, S2_ADC2),
  pin('rightin-1', 'GPIO40', 'gpio', 'rightin-1', undefined, 40, 'JTAG MTDO'),
  pin('rightin-2', 'GPIO38', 'gpio', 'rightin-2', undefined, 38),
  pin('rightin-3', 'GPIO36', 'gpio', 'rightin-3', undefined, 36),
  pin('rightin-4', 'GPIO34', 'gpio', 'rightin-4', undefined, 34),
  pin('rightin-5', 'GPIO21', 'gpio', 'rightin-5', undefined, 21),
  pin('rightin-6', 'GPIO17', 'gpio', 'rightin-6', undefined, 17, `DAC 1; ${S2_ADC2}`),
  pin('rightin-7', 'GND', 'ground', 'rightin-7'),
  pin('rightin-8', 'GPIO15', 'gpio', 'rightin-8', undefined, 15, 'Drives the blue LED'),
  pin('right-1', 'GPIO39', 'gpio', 'right-1', undefined, 39, 'Serial TX; JTAG MTCK'),
  pin('right-2', 'GPIO37', 'gpio', 'right-2', undefined, 37, 'Serial RX'),
  pin('right-3', 'GPIO35 / SCL', 'gpio', 'right-3', undefined, 35, 'Default I2C SCL'),
  pin('right-4', 'GPIO33 / SDA', 'gpio', 'right-4', undefined, 33, 'Default I2C SDA'),
  pin('right-5', 'GPIO18', 'gpio', 'right-5', undefined, 18, `DAC 2; ${S2_ADC2}`),
  pin('right-6', 'GPIO16', 'gpio', 'right-6', undefined, 16, S2_ADC2),
  pin('right-7', 'GND', 'ground', 'right-7'),
  pin('right-8', 'VBUS', 'power-in', 'right-8', undefined, undefined, 'USB 5 V, joined to the connector with no diode. Do not feed it while USB is plugged in'),
]

// The blue WEMOS D1 R2 with Uno-style labels (the core's d1 variant), on the
// Uno R3 shield layout. Several shield positions carry the same GPIO, so the
// labels give both. Pins are GPIO numbers.
const D1_R2_LEFT_LABELS = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7',
  'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'GND', 'AREF', 'SDA', 'SCL',
] as const
const D1_R2_RIGHT_LABELS = [
  'A5', 'A4', 'A3', 'A2', 'A1', 'A0',
  'VIN', 'GND', 'GND', '5V', '3V3', 'RST', 'IOREF', 'NC',
] as const

const D1_R2_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', D1_R2_LEFT_LABELS, 30, 78, 18),
  ...verticalAnchors('right', 'right', D1_R2_RIGHT_LABELS, 330, 132, 18),
]

const D1_R2_SAME = (other: string) => `The same GPIO as ${other}`

function d1R2Unconnected(id: string, label: string): PhysicalBoardPinProfile {
  return pin(id, label, 'reserved', id, 'unavailable', undefined, 'Not connected on this board')
}

const D1_R2_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D0 / RX / GPIO3', 'gpio', 'left-1', undefined, 3, 'Serial RX; shared with the USB bridge'),
  pin('left-2', 'D1 / TX / GPIO1', 'gpio', 'left-2', undefined, 1, 'Serial TX; shared with the USB bridge'),
  pin('left-3', 'D2 / GPIO16', 'gpio', 'left-3', undefined, 16, 'Deep-sleep wake; no interrupt or PWM'),
  pin('left-4', 'D3 / D15 / SCL / GPIO5', 'gpio', 'left-4', undefined, 5, 'Default I2C SCL'),
  pin('left-5', 'D4 / D14 / SDA / GPIO4', 'gpio', 'left-5', undefined, 4, 'Default I2C SDA'),
  pin('left-6', 'D5 / D13 / SCK / GPIO14', 'gpio', 'left-6', undefined, 14, 'SPI SCK'),
  pin('left-7', 'D6 / D12 / MISO / GPIO12', 'gpio', 'left-7', undefined, 12, 'SPI MISO'),
  pin('left-8', 'D7 / D11 / MOSI / GPIO13', 'gpio', 'left-8', undefined, 13, 'SPI MOSI'),
  pin('left-9', 'D8 / GPIO0', 'gpio', 'left-9', undefined, 0, 'Boot-strapping pin, pulled high: low at reset enters the bootloader'),
  pin('left-10', 'D9 / GPIO2', 'gpio', 'left-10', undefined, 2, 'Boot-strapping pin, pulled high; drives the on-board LED'),
  pin('left-11', 'D10 / SS / GPIO15', 'gpio', 'left-11', undefined, 15, 'Boot-strapping pin, pulled low'),
  pin('left-12', 'D11 / MOSI / GPIO13', 'gpio', 'left-12', undefined, 13, D1_R2_SAME('D7')),
  pin('left-13', 'D12 / MISO / GPIO12', 'gpio', 'left-13', undefined, 12, D1_R2_SAME('D6')),
  pin('left-14', 'D13 / SCK / GPIO14', 'gpio', 'left-14', undefined, 14, D1_R2_SAME('D5')),
  pin('left-15', 'GND', 'ground', 'left-15'),
  d1R2Unconnected('left-16', 'AREF'),
  pin('left-17', 'SDA / GPIO4', 'gpio', 'left-17', undefined, 4, D1_R2_SAME('D4')),
  pin('left-18', 'SCL / GPIO5', 'gpio', 'left-18', undefined, 5, D1_R2_SAME('D3')),
  d1R2Unconnected('right-1', 'A5'),
  d1R2Unconnected('right-2', 'A4'),
  d1R2Unconnected('right-3', 'A3'),
  d1R2Unconnected('right-4', 'A2'),
  d1R2Unconnected('right-5', 'A1'),
  pin('right-6', 'A0', 'analog', 'right-6', undefined, 17, 'The only analog input, 0 to about 3.2 V through the on-board divider'),
  { ...pin('right-7', 'VIN', 'power-in', 'right-7', undefined, undefined, 'Into the on-board 5 V regulator; WEMOS lists 9 to 24 V, sellers 7 to 12 V'), inputVoltage: { min: 9, max: 12 } },
  pin('right-8', 'GND', 'ground', 'right-8'),
  pin('right-9', 'GND', 'ground', 'right-9'),
  pin('right-10', '5V', 'power-out', 'right-10', undefined, undefined, 'Regulator output: power the board through USB, the jack or VIN'),
  pin('right-11', '3V3', 'power-out', 'right-11'),
  pin('right-12', 'RST', 'reserved', 'right-12', undefined, undefined, 'Board reset'),
  pin('right-13', 'IOREF', 'reserved', 'right-13', undefined, undefined, 'Shield logic-level reference'),
  d1R2Unconnected('right-14', 'NC'),
]

// Adafruit's Grand Central M4 has the Mega's footprint and is drawn with the
// Mega's anchors. Its numbering differs: A0-A7 are Arduino pins 67-74 and
// A8-A15 are 54-61, D0/D1 are Serial1 rather than the USB serial, and its
// last two power-header pads are NC then IOREF (read from Adafruit's photo).
const GRAND_CENTRAL_RIGHT_LABELS = [
  'A15', 'A14', 'A13', 'A12', 'A11', 'A10', 'A9', 'A8',
  'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0',
  'VIN', 'GND', 'GND', '5V', '3V3', 'RST', 'NC', 'IOREF',
] as const

function grandCentralDigital(id: string, gpio: number): PhysicalBoardPinProfile {
  const alias: Record<number, string> = {
    0: 'RX1', 1: 'TX1', 14: 'TX4', 15: 'RX4', 16: 'TX3', 17: 'RX3', 18: 'TX2', 19: 'RX2',
    20: 'SDA', 21: 'SCL', 24: 'SCL1', 25: 'SDA1', 50: 'MISO', 51: 'MOSI', 52: 'SCK', 53: 'SS',
  }
  const notes: Record<number, string> = {
    0: 'Serial1 RX; separate from the USB serial',
    1: 'Serial1 TX; separate from the USB serial',
    13: 'Drives the on-board L LED',
    14: 'Serial4 TX; I2S SCK',
    15: 'Serial4 RX; I2S MCK',
    16: 'Serial3 TX',
    17: 'Serial3 RX',
    18: 'Serial2 TX',
    19: 'Serial2 RX',
    20: 'Default I2C SDA; no pull-up fitted',
    21: 'Default I2C SCL; no pull-up fitted',
    24: 'Second I2C bus SCL',
    25: 'Second I2C bus SDA',
    31: 'I2S SDI',
    32: 'I2S SDO',
    33: 'I2S FS',
    50: 'SPI MISO, also on the ICSP header',
    51: 'SPI MOSI, also on the ICSP header',
    52: 'SPI SCK, also on the ICSP header',
    53: 'SPI SS',
  }
  const label = alias[gpio] ? `D${gpio} / ${alias[gpio]}` : `D${gpio}`
  return pin(id, label, 'gpio', id, undefined, gpio, notes[gpio])
}

// The fitted 2x3 ICSP header in the middle of the board, in Adafruit's SPI
// header pinout: 1 MISO, 2 5V, 3 SCK, 4 MOSI, 5 RESET, 6 GND. Its SPI lines
// are D50-D52 again (PD11, PD09, PD08), which the core numbers 64, 66 and 65.
const GRAND_CENTRAL_ICSP_ANCHORS: PhysicalBoardPinAnchor[] = [1, 2, 3, 4, 5, 6].map((n) => ({
  id: `icsp-${n}`,
  x: 150 + (Math.floor((n - 1) / 2) * 20),
  y: 200 + (((n - 1) % 2) * 10),
  labelAlign: 'bottom',
}))

const GRAND_CENTRAL_ICSP_PINS: PhysicalBoardPinProfile[] = [
  pin('icsp-1', 'D64 / MISO', 'gpio', 'icsp-1', undefined, 64, 'ICSP header; the same line as D50'),
  pin('icsp-2', '5V', 'power-out', 'icsp-2', undefined, undefined, 'The same 5 V rail as the power header'),
  pin('icsp-3', 'D66 / SCK', 'gpio', 'icsp-3', undefined, 66, 'ICSP header; the same line as D52'),
  pin('icsp-4', 'D65 / MOSI', 'gpio', 'icsp-4', undefined, 65, 'ICSP header; the same line as D51'),
  pin('icsp-5', 'RESET', 'reserved', 'icsp-5', undefined, undefined, 'Board reset'),
  pin('icsp-6', 'GND', 'ground', 'icsp-6'),
]

const GRAND_CENTRAL_PINS: PhysicalBoardPinProfile[] = [
  ...MEGA_LEFT_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `left-${index + 1}`
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === 'AREF') return pin(id, 'AREF', 'reserved', id, undefined, undefined, 'Tied to 3.3 V by a jumper on the underside')
    if (label === 'SDA') return pin(id, 'SDA', 'gpio', id, undefined, 20, 'The same signal as D20')
    if (label === 'SCL') return pin(id, 'SCL', 'gpio', id, undefined, 21, 'The same signal as D21')
    return grandCentralDigital(id, Number(label.slice(1)))
  }),
  ...GRAND_CENTRAL_RIGHT_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `right-${index + 1}`
    if (label.startsWith('A')) {
      const channel = Number(label.slice(1))
      const gpio = channel < 8 ? 67 + channel : 46 + channel
      const note = channel === 0 ? 'DAC0 output' : channel === 1 ? 'DAC1 output' : undefined
      return pin(id, label, 'gpio', id, undefined, gpio, note)
    }
    if (label === 'VIN') return { ...pin(id, 'VIN', 'power-in', id, undefined, undefined, 'The barrel jack or USB, whichever is higher; Adafruit rates the jack 6 to 12 V'), inputVoltage: { min: 6, max: 12 } }
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    if (label === '5V') return pin(id, '5V', 'power-out', id, undefined, undefined, 'Regulator output: power the board through USB, the jack or VIN')
    if (label === '3V3') return pin(id, '3V3', 'power-out', id, undefined, undefined, '500 mA peak')
    if (label === 'RST') return pin(id, 'RST', 'reserved', id, undefined, undefined, 'Board reset')
    if (label === 'IOREF') return pin(id, 'IOREF', 'reserved', id, undefined, undefined, 'Tells shields the 3.3 V logic level')
    return pin(id, 'NC', 'reserved', id, 'unavailable', undefined, 'Not connected')
  }),
  ...MEGA_TOP_LABELS.map((label, index): PhysicalBoardPinProfile => {
    const id = `top-${index + 1}`
    if (label === '5V') return pin(id, '5V', 'power-out', id, undefined, undefined, 'The same 5 V rail as the power header')
    if (label === 'GND') return pin(id, 'GND', 'ground', id)
    return grandCentralDigital(id, Number(label.slice(1)))
  }),
]

// Adafruit's Feather M0 Express and M4 Express turned so USB is at the bottom:
// the 12-pin header (SDA at the top, BAT last) down the left, level with the
// first twelve pads of the 16-pin header on the right. Arduino pin numbers.
const FEATHER_SAMD_LEFT_LABELS = ['SDA', 'SCL', '5', '6', '9', '10', '11', '12', '13', 'USB', 'EN', 'BAT'] as const
const FEATHER_M0_RIGHT_LABELS = [
  'GND', 'TX', 'RX', 'MI', 'MO', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', 'AREF', '3V', 'RST',
] as const
const FEATHER_M4_RIGHT_LABELS = [
  '4', 'TX', 'RX', 'MI', 'MO', 'SCK', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'GND', 'AREF', '3V', 'RST',
] as const

const FEATHER_M0_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_SAMD_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_M0_RIGHT_LABELS, 330, 88, 18),
]
const FEATHER_M4_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', FEATHER_SAMD_LEFT_LABELS, 30, 88, 18),
  ...verticalAnchors('right', 'right', FEATHER_M4_RIGHT_LABELS, 330, 88, 18),
]

interface FeatherSamdNumbers {
  sda: number
  scl: number
  miso: number
  mosi: number
  sck: number
  d9Note?: string
  a1Note?: string
}

function featherSamdPins(n: FeatherSamdNumbers, firstRight: PhysicalBoardPinProfile): PhysicalBoardPinProfile[] {
  return [
    pin('left-1', 'SDA', 'gpio', 'left-1', undefined, n.sda, 'Default I2C SDA; no pull-up fitted'),
    pin('left-2', 'SCL', 'gpio', 'left-2', undefined, n.scl, 'Default I2C SCL; no pull-up fitted'),
    pin('left-3', 'D5', 'gpio', 'left-3', undefined, 5),
    pin('left-4', 'D6', 'gpio', 'left-4', undefined, 6),
    pin('left-5', 'D9', 'gpio', 'left-5', undefined, 9, n.d9Note),
    pin('left-6', 'D10', 'gpio', 'left-6', undefined, 10),
    pin('left-7', 'D11', 'gpio', 'left-7', undefined, 11),
    pin('left-8', 'D12', 'gpio', 'left-8', undefined, 12),
    pin('left-9', 'D13', 'gpio', 'left-9', undefined, 13, 'Drives the red LED'),
    pin('left-10', 'USB', 'power-in', 'left-10', undefined, undefined, 'USB 5 V. Feed regulated 5 V here only while USB is unplugged'),
    pin('left-11', 'EN', 'reserved', 'left-11', undefined, undefined, 'Pull low to switch the 3.3 V regulator off'),
    pin('left-12', 'BAT', 'power-out', 'left-12', undefined, undefined, 'LiPo battery rail from the JST connector; not a 5 V input'),
    firstRight,
    pin('right-2', 'TX', 'gpio', 'right-2', undefined, 1, 'Serial1 TX'),
    pin('right-3', 'RX', 'gpio', 'right-3', undefined, 0, 'Serial1 RX'),
    pin('right-4', 'MISO', 'gpio', 'right-4', undefined, n.miso, 'SPI MISO'),
    pin('right-5', 'MOSI', 'gpio', 'right-5', undefined, n.mosi, 'SPI MOSI'),
    pin('right-6', 'SCK', 'gpio', 'right-6', undefined, n.sck, 'SPI SCK'),
    pin('right-7', 'A5', 'gpio', 'right-7', undefined, 19),
    pin('right-8', 'A4', 'gpio', 'right-8', undefined, 18),
    pin('right-9', 'A3', 'gpio', 'right-9', undefined, 17),
    pin('right-10', 'A2', 'gpio', 'right-10', undefined, 16),
    pin('right-11', 'A1', 'gpio', 'right-11', undefined, 15, n.a1Note),
    pin('right-12', 'A0', 'gpio', 'right-12', undefined, 14, 'True DAC output'),
    pin('right-13', 'GND', 'ground', 'right-13'),
    pin('right-14', 'AREF', 'reserved', 'right-14', undefined, undefined, 'Analog reference; 3.3 V at most'),
    pin('right-15', '3V3', 'power-out', 'right-15', undefined, undefined, 'Printed 3V; 500 mA peak'),
    pin('right-16', 'RESET', 'reserved', 'right-16', undefined, undefined, 'Board reset'),
  ]
}

const FEATHER_M0_PINS = featherSamdPins(
  { sda: 26, scl: 27, miso: 28, mosi: 29, sck: 30, d9Note: 'Also reads the battery through a divider (A7)' },
  pin('right-1', 'GND', 'ground', 'right-1'),
)
const FEATHER_M4_PINS = featherSamdPins(
  { sda: 21, scl: 22, miso: 23, mosi: 24, sck: 25, a1Note: 'Second DAC output' },
  pin('right-1', 'D4', 'gpio', 'right-1', undefined, 4),
)

// Adafruit's QT Py SAMD21 turned so USB is at the bottom, as the QT Py ESP32-S2.
// Arduino pin numbers: A0 is pin 0.
const QT_PY_M0_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', ['RX', 'SCK', 'MI', 'MO', '3V', 'GND', '5V'], 30, 112, 32),
  ...verticalAnchors('right', 'right', ['TX', 'SCL', 'SDA', 'A3', 'A2', 'A1', 'A0'], 330, 112, 32),
]

const QT_PY_M0_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'RX / D7', 'gpio', 'left-1', undefined, 7, 'Serial1 RX'),
  pin('left-2', 'SCK / D8', 'gpio', 'left-2', undefined, 8, 'SPI SCK'),
  pin('left-3', 'MISO / D9', 'gpio', 'left-3', undefined, 9, 'SPI MISO'),
  pin('left-4', 'MOSI / D10', 'gpio', 'left-4', undefined, 10, 'SPI MOSI'),
  pin('left-5', '3V3', 'power-out', 'left-5', undefined, undefined, 'Printed 3V; 500 mA'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', '5V', 'power-in', 'left-7', undefined, undefined, 'USB 5 V; feed it only through a diode, about 500 mA'),
  pin('right-1', 'TX / D6', 'gpio', 'right-1', undefined, 6, 'Serial1 TX'),
  pin('right-2', 'SCL / D5', 'gpio', 'right-2', undefined, 5, 'Default I2C SCL, shared with STEMMA QT'),
  pin('right-3', 'SDA / D4', 'gpio', 'right-3', undefined, 4, 'Default I2C SDA, shared with STEMMA QT'),
  pin('right-4', 'A3', 'gpio', 'right-4', undefined, 3),
  pin('right-5', 'A2', 'gpio', 'right-5', undefined, 2),
  pin('right-6', 'A1', 'gpio', 'right-6', undefined, 1, 'Also the analog reference input'),
  pin('right-7', 'A0', 'gpio', 'right-7', undefined, 0, 'True DAC output'),
]

// The Nano Every and Nano 33 IoT keep the classic Nano's header order; their
// core numbering, power pins and limits differ.
function nanoVariantPins(overrides: Record<string, PhysicalBoardPinProfile>): PhysicalBoardPinProfile[] {
  return NANO_PINS.map((entry) => overrides[entry.id] ?? entry)
}

const NANO_EVERY_PINS = nanoVariantPins({
  'left-1': pin('left-1', 'D1 / TX', 'gpio', 'left-1', undefined, 1, 'Serial1 TX; separate from the USB serial'),
  'left-2': pin('left-2', 'D0 / RX', 'gpio', 'left-2', undefined, 0, 'Serial1 RX; separate from the USB serial'),
  'left-11': pin('left-11', 'D8 / SS', 'gpio', 'left-11', undefined, 8, 'SPI SS'),
  'left-13': pin('left-13', 'D10', 'gpio', 'left-13', undefined, 10, 'PWM'),
  'right-1': { ...pin('right-1', 'VIN', 'power-in', 'right-1', undefined, undefined, 'Into the on-board 5 V converter; Arduino gives 7 to 21 V'), inputVoltage: { min: 7, max: 21 } },
  'right-4': pin('right-4', '5V', 'power-out', 'right-4', undefined, undefined, 'Converter output: power the board through USB or VIN'),
  'right-5': pin('right-5', 'A7', 'gpio', 'right-5', undefined, 21, 'Analog, and usable as digital I/O on this board'),
  'right-6': pin('right-6', 'A6', 'gpio', 'right-6', undefined, 20, 'Analog, and usable as digital I/O on this board'),
  'right-7': pin('right-7', 'A5 / SCL', 'gpio', 'right-7', undefined, 23, 'Default I2C SCL (core pin 23); as an analog input this pad is A5, pin 19'),
  'right-8': pin('right-8', 'A4 / SDA', 'gpio', 'right-8', undefined, 22, 'Default I2C SDA (core pin 22); as an analog input this pad is A4, pin 18'),
  'right-14': pin('right-14', '3V3', 'power-out', 'right-14', undefined, undefined, 'Keep the draw under 200 mA'),
})

const NANO_33_IOT_PINS = nanoVariantPins({
  'left-1': pin('left-1', 'D1 / TX', 'gpio', 'left-1', undefined, 1, 'Serial1 TX; separate from the USB serial'),
  'left-2': pin('left-2', 'D0 / RX', 'gpio', 'left-2', undefined, 0, 'Serial1 RX; separate from the USB serial'),
  'left-13': pin('left-13', 'D10', 'gpio', 'left-13', undefined, 10, 'PWM'),
  'left-15': pin('left-15', 'D12 / MISO', 'gpio', 'left-15', undefined, 12, 'PWM; SPI MISO'),
  'right-1': { ...pin('right-1', 'VIN', 'power-in', 'right-1', undefined, undefined, 'Into the on-board 3.3 V converter; Arduino gives up to 21 V'), inputVoltage: { min: 5, max: 21 } },
  'right-4': pin('right-4', '5V', 'reserved', 'right-4', 'unavailable', undefined, 'Not powered: joined to USB 5 V only when the SJ1 solder bridge is closed'),
  'right-5': pin('right-5', 'A7', 'gpio', 'right-5', undefined, 21, 'Analog, and usable as digital I/O on this board'),
  'right-6': pin('right-6', 'A6', 'gpio', 'right-6', undefined, 20, 'Analog, and usable as digital I/O on this board'),
  'right-7': pin('right-7', 'A5 / SCL', 'gpio', 'right-7', undefined, 19, 'Default I2C SCL, with an on-board pull-up'),
  'right-8': pin('right-8', 'A4 / SDA', 'gpio', 'right-8', undefined, 18, 'Default I2C SDA, with an on-board pull-up'),
  'right-12': pin('right-12', 'A0', 'gpio', 'right-12', undefined, 14, 'DAC output'),
  'right-14': pin('right-14', '3V3', 'power-out', 'right-14'),
})

// The Arduino Zero on the Uno R3 shield layout. A4 and A5 are plain analog
// pins; SDA and SCL beside AREF are their own pins, 20 and 21; SPI is on the
// ICSP header only; the last power-header pad is ATN.
const ZERO_PINS: PhysicalBoardPinProfile[] = UNO_R3_PINS.map((entry) => {
  switch (entry.id) {
    case 'left-1': return pin('left-1', 'D0 / RX', 'gpio', 'left-1', undefined, 0, 'Serial1 RX; FastLED maps this pin differently, so avoid it for LED data')
    case 'left-2': return pin('left-2', 'D1 / TX', 'gpio', 'left-2', undefined, 1, 'Serial1 TX; FastLED maps this pin differently, so avoid it for LED data')
    case 'left-3': return pin('left-3', 'D2', 'gpio', 'left-3', undefined, 2, 'FastLED maps this pin differently, so avoid it for LED data')
    case 'left-5': return pin('left-5', 'D4', 'gpio', 'left-5', undefined, 4, 'PWM; FastLED maps this pin differently, so avoid it for LED data')
    case 'left-11': return pin('left-11', 'D10', 'gpio', 'left-11', undefined, 10, 'PWM')
    case 'left-12': return pin('left-12', 'D11', 'gpio', 'left-12', undefined, 11, 'PWM')
    case 'left-13': return pin('left-13', 'D12', 'gpio', 'left-13', undefined, 12, 'PWM')
    case 'left-14': return pin('left-14', 'D13', 'gpio', 'left-14', undefined, 13, 'PWM; drives the on-board L LED')
    case 'left-16': return pin('left-16', 'AREF', 'reserved', 'left-16', undefined, undefined, 'Analog reference; 3.3 V at most')
    case 'left-17': return pin('left-17', 'SDA', 'gpio', 'left-17', undefined, 20, 'Default I2C SDA')
    case 'left-18': return pin('left-18', 'SCL', 'gpio', 'left-18', undefined, 21, 'Default I2C SCL')
    case 'right-1': return pin('right-1', 'A5', 'gpio', 'right-1', undefined, 19)
    case 'right-2': return pin('right-2', 'A4', 'gpio', 'right-2', undefined, 18)
    case 'right-6': return pin('right-6', 'A0 / DAC', 'gpio', 'right-6', undefined, 14, '10-bit DAC output')
    case 'right-7': return { ...pin('right-7', 'VIN', 'power-in', 'right-7', undefined, undefined, 'Into the on-board regulator; Arduino recommends 7 to 12 V'), inputVoltage: { min: 7, max: 12 } }
    case 'right-10': return pin('right-10', '5V', 'power-out', 'right-10', undefined, undefined, 'Regulator output: power the board through USB, the jack or VIN')
    case 'right-11': return pin('right-11', '3V3', 'power-out', 'right-11')
    case 'right-13': return pin('right-13', 'IOREF', 'reserved', 'right-13', undefined, undefined, 'Tells shields the 3.3 V logic level')
    case 'right-14': return pin('right-14', 'ATN', 'reserved', 'right-14', 'unavailable', undefined, 'Not for general use')
    default: return entry
  }
})

// The ATmega32U4 boards number A0-A5 as pins 18-23, put I2C on D2 and D3,
// carry SPI on pins 14-16, and keep the USB serial off D0/D1 (Serial1).
const LEONARDO_PINS: PhysicalBoardPinProfile[] = UNO_R3_PINS.map((entry) => {
  switch (entry.id) {
    case 'left-1': return pin('left-1', 'D0 / RX', 'gpio', 'left-1', undefined, 0, 'Serial1 RX; separate from the USB serial')
    case 'left-2': return pin('left-2', 'D1 / TX', 'gpio', 'left-2', undefined, 1, 'Serial1 TX; separate from the USB serial')
    case 'left-3': return pin('left-3', 'D2 / SDA', 'gpio', 'left-3', undefined, 2, 'Default I2C SDA')
    case 'left-4': return pin('left-4', 'D3 / SCL', 'gpio', 'left-4', undefined, 3, 'PWM; default I2C SCL')
    case 'left-5': return pin('left-5', 'D4 / A6', 'gpio', 'left-5', undefined, 4)
    case 'left-7': return pin('left-7', 'D6 / A7', 'gpio', 'left-7', undefined, 6, 'PWM')
    case 'left-9': return pin('left-9', 'D8 / A8', 'gpio', 'left-9', undefined, 8)
    case 'left-10': return pin('left-10', 'D9 / A9', 'gpio', 'left-10', undefined, 9, 'PWM')
    case 'left-11': return pin('left-11', 'D10 / A10', 'gpio', 'left-11', undefined, 10, 'PWM')
    case 'left-12': return pin('left-12', 'D11', 'gpio', 'left-12', undefined, 11, 'PWM')
    case 'left-13': return pin('left-13', 'D12 / A11', 'gpio', 'left-13', undefined, 12)
    case 'left-14': return pin('left-14', 'D13', 'gpio', 'left-14', undefined, 13, 'PWM; drives the on-board L LED')
    case 'left-17': return pin('left-17', 'SDA', 'gpio', 'left-17', undefined, 2, 'The same signal as D2')
    case 'left-18': return pin('left-18', 'SCL', 'gpio', 'left-18', undefined, 3, 'The same signal as D3')
    case 'right-1': return pin('right-1', 'A5', 'gpio', 'right-1', undefined, 23)
    case 'right-2': return pin('right-2', 'A4', 'gpio', 'right-2', undefined, 22)
    case 'right-3': return pin('right-3', 'A3', 'gpio', 'right-3', undefined, 21)
    case 'right-4': return pin('right-4', 'A2', 'gpio', 'right-4', undefined, 20)
    case 'right-5': return pin('right-5', 'A1', 'gpio', 'right-5', undefined, 19)
    case 'right-6': return pin('right-6', 'A0', 'gpio', 'right-6', undefined, 18)
    default: return entry
  }
})

// Arduino's Micro turned so USB is at the bottom: J5 down the left (MOSI at
// the far end, D12 by the USB) and J6 down the right (SCK at the far end, D13
// by the USB). Arduino pin numbers.
const MICRO_LEFT_LABELS = [
  'D16', 'D17', 'D1', 'D0', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12',
] as const
const MICRO_RIGHT_LABELS = [
  'D15', 'D14', 'VIN', 'GND', 'RST', '5V', 'NC', 'NC', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'AREF', '3V3', 'D13',
] as const

const MICRO_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', MICRO_LEFT_LABELS, 30, 60, 16),
  ...verticalAnchors('right', 'right', MICRO_RIGHT_LABELS, 330, 60, 16),
]

const MICRO_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D16 / MOSI', 'gpio', 'left-1', undefined, 16, 'SPI MOSI'),
  pin('left-2', 'D17 / SS', 'gpio', 'left-2', undefined, 17, 'SPI SS; also lights the RX LED with USB traffic'),
  pin('left-3', 'D1 / TX', 'gpio', 'left-3', undefined, 1, 'Serial1 TX; separate from the USB serial'),
  pin('left-4', 'D0 / RX', 'gpio', 'left-4', undefined, 0, 'Serial1 RX; separate from the USB serial'),
  pin('left-5', 'RST', 'reserved', 'left-5', undefined, undefined, 'Board reset'),
  pin('left-6', 'GND', 'ground', 'left-6'),
  pin('left-7', 'D2 / SDA', 'gpio', 'left-7', undefined, 2, 'Default I2C SDA'),
  pin('left-8', 'D3 / SCL', 'gpio', 'left-8', undefined, 3, 'PWM; default I2C SCL'),
  pin('left-9', 'D4 / A6', 'gpio', 'left-9', undefined, 4),
  pin('left-10', 'D5', 'gpio', 'left-10', undefined, 5, 'PWM'),
  pin('left-11', 'D6 / A7', 'gpio', 'left-11', undefined, 6, 'PWM'),
  pin('left-12', 'D7', 'gpio', 'left-12', undefined, 7),
  pin('left-13', 'D8 / A8', 'gpio', 'left-13', undefined, 8),
  pin('left-14', 'D9 / A9', 'gpio', 'left-14', undefined, 9, 'PWM'),
  pin('left-15', 'D10 / A10', 'gpio', 'left-15', undefined, 10, 'PWM'),
  pin('left-16', 'D11', 'gpio', 'left-16', undefined, 11, 'PWM'),
  pin('left-17', 'D12 / A11', 'gpio', 'left-17', undefined, 12),
  pin('right-1', 'D15 / SCK', 'gpio', 'right-1', undefined, 15, 'SPI SCK'),
  pin('right-2', 'D14 / MISO', 'gpio', 'right-2', undefined, 14, 'SPI MISO'),
  { ...pin('right-3', 'VIN', 'power-in', 'right-3', undefined, undefined, 'Into the on-board 5 V regulator; keep it within 7 to 9 V, the narrower of Arduino\'s figures'), inputVoltage: { min: 7, max: 9 } },
  pin('right-4', 'GND', 'ground', 'right-4'),
  pin('right-5', 'RST', 'reserved', 'right-5', undefined, undefined, 'Board reset'),
  pin('right-6', '5V', 'power-out', 'right-6', undefined, undefined, 'Regulator output: power the board through USB or VIN'),
  pin('right-7', 'NC', 'reserved', 'right-7', 'unavailable', undefined, 'Not connected'),
  pin('right-8', 'NC', 'reserved', 'right-8', 'unavailable', undefined, 'Not connected'),
  pin('right-9', 'A5', 'gpio', 'right-9', undefined, 23),
  pin('right-10', 'A4', 'gpio', 'right-10', undefined, 22),
  pin('right-11', 'A3', 'gpio', 'right-11', undefined, 21),
  pin('right-12', 'A2', 'gpio', 'right-12', undefined, 20),
  pin('right-13', 'A1', 'gpio', 'right-13', undefined, 19),
  pin('right-14', 'A0', 'gpio', 'right-14', undefined, 18),
  pin('right-15', 'AREF', 'reserved', 'right-15', undefined, undefined, 'Analog reference input'),
  pin('right-16', '3V3', 'power-out', 'right-16', undefined, undefined, '50 mA maximum'),
  pin('right-17', 'D13', 'gpio', 'right-17', undefined, 13, 'PWM; drives the on-board L LED'),
]

// SparkFun's Pro Micro turned so USB is at the bottom: D10 to RAW down the
// left (RAW by the USB), D9 to TX down the right. Arduino pin numbers.
const PRO_MICRO_LEFT_LABELS = ['D10', 'D16', 'D14', 'D15', 'A0', 'A1', 'A2', 'A3', 'VCC', 'RST', 'GND', 'RAW'] as const
const PRO_MICRO_RIGHT_LABELS = ['D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'GND', 'RX', 'TX'] as const

const PRO_MICRO_PIN_ANCHORS = [
  ...verticalAnchors('left', 'left', PRO_MICRO_LEFT_LABELS, 30, 88, 22),
  ...verticalAnchors('right', 'right', PRO_MICRO_RIGHT_LABELS, 330, 88, 22),
]

const PRO_MICRO_PINS: PhysicalBoardPinProfile[] = [
  pin('left-1', 'D10 / A10', 'gpio', 'left-1', undefined, 10, 'PWM'),
  pin('left-2', 'D16 / MOSI', 'gpio', 'left-2', undefined, 16, 'SPI MOSI'),
  pin('left-3', 'D14 / MISO', 'gpio', 'left-3', undefined, 14, 'SPI MISO'),
  pin('left-4', 'D15 / SCK', 'gpio', 'left-4', undefined, 15, 'SPI SCK'),
  pin('left-5', 'A0', 'gpio', 'left-5', undefined, 18),
  pin('left-6', 'A1', 'gpio', 'left-6', undefined, 19),
  pin('left-7', 'A2', 'gpio', 'left-7', undefined, 20),
  pin('left-8', 'A3', 'gpio', 'left-8', undefined, 21),
  pin('left-9', 'VCC', 'power-out', 'left-9', undefined, undefined, 'Regulated 5 V; feed it only from a clean, regulated 5 V supply'),
  pin('left-10', 'RST', 'reserved', 'left-10', undefined, undefined, 'Board reset'),
  pin('left-11', 'GND', 'ground', 'left-11'),
  { ...pin('left-12', 'RAW', 'power-in', 'left-12', undefined, undefined, 'Into the on-board 5 V regulator; SparkFun advises 6 to 12 V'), inputVoltage: { min: 6, max: 12 } },
  pin('right-1', 'D9 / A9', 'gpio', 'right-1', undefined, 9, 'PWM'),
  pin('right-2', 'D8 / A8', 'gpio', 'right-2', undefined, 8),
  pin('right-3', 'D7', 'gpio', 'right-3', undefined, 7),
  pin('right-4', 'D6 / A7', 'gpio', 'right-4', undefined, 6, 'PWM'),
  pin('right-5', 'D5', 'gpio', 'right-5', undefined, 5, 'PWM'),
  pin('right-6', 'D4 / A6', 'gpio', 'right-6', undefined, 4),
  pin('right-7', 'D3 / SCL', 'gpio', 'right-7', undefined, 3, 'PWM; default I2C SCL'),
  pin('right-8', 'D2 / SDA', 'gpio', 'right-8', undefined, 2, 'Default I2C SDA'),
  pin('right-9', 'GND', 'ground', 'right-9'),
  pin('right-10', 'GND', 'ground', 'right-10'),
  pin('right-11', 'D0 / RX', 'gpio', 'right-11', undefined, 0, 'Serial1 RX; printed RXI'),
  pin('right-12', 'D1 / TX', 'gpio', 'right-12', undefined, 1, 'Serial1 TX; printed TXO'),
]

const ATMEGA32U4_PIN_SAFETY: BoardPinSafety = {
  safeGeneralPurpose: [4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 19, 20, 21, 22, 23],
  useWithCaution: {
    0: 'Serial1 RX.',
    1: 'Serial1 TX.',
    2: 'Default I2C SDA.',
    3: 'Default I2C SCL.',
    13: 'Drives the on-board L LED.',
    14: 'SPI MISO.',
    15: 'SPI SCK.',
    16: 'SPI MOSI.',
    17: 'SPI SS; lights the RX LED.',
  },
  boardReservedOrNotExposed: {},
}

const AUTHORED_PROFILES: PhysicalBoardProfile[] = [
  {
    id: 'generic-esp32-s3-n16r8-44pin-dual-usbc',
    label: 'Generic ESP32-S3 N16R8, 44-pin dual USB-C',
    manufacturer: 'Generic / AliExpress',
    model: 'ESP32-S3 N16R8 44-pin dual USB-C',
    revision: 'YD-ESP32-23 v1.3 style, 22 + 22 header',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:esp32s3'],
    dimensionsMm: { width: 63.5, height: 28 },
    confidence: 'pinout-verified',
    // N16R8 is the module part number: 16MB flash, 8MB octal PSRAM.
    // Recorded because the generic `esp32:esp32:esp32s3` FQBN resolves to
    // PlatformIO's stock DevKitC-1 id, whose manifest is the *N8* variant —
    // so without this the build, and the capacity meter reading it, target
    // 8MB on a 16MB part. Confirmed on the bench with esptool.
    memory: { flashMb: 16, psramMb: 8 },
    // ESP32-S3 has substantially more usable internal SRAM than classic
    // ESP32. Keep room for the Arduino core, Wi-Fi and generator libraries;
    // this allowance is for the allocations estimateFirmwareRam owns.
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    psramMode: 'opi',
    moduleSilk: 'ESP32-S3-WROOM',
    previewSvg: boardSvg('Generic ESP32-S3 N16R8', '#ffd166', 'USB-C', 'Pinout verified'),
    notes: [
      'Use the physical board\'s 5VIN label for controller power discussions in Build Diagram.',
      'GPIO35, GPIO36, and GPIO37 are unavailable because octal PSRAM consumes them on N16R8 modules.',
      'GPIO19 and GPIO20 are the native USB pair and sit on the left rail on this board.',
    ],
    caveats: [
      'USB power sharing, 5VIN backfeed protection, regulator current, and jumper behaviour remain unverified.',
      'Generic sellers ship several layouts under this name; this is the 22 + 22 dual-USB-C board whose silkscreen runs 3V3, 3V3, RST, 4, 5, 6, 7 down the left rail.',
    ],
    sourceSummary: 'Header order read from the board render and confirmed against two physical boards; power-path behaviour still treated as uncertain.',
    // The classic ESP32 defaults (26/25/22) are not header pins on this S3
    // board. Use three exposed, unencumbered GPIOs instead. The ESP32-S3 GPIO
    // matrix can route I2S to these pins; keeping the microphone on its separate
    // 39/40/41 trio also lets both audio devices coexist.
    peripheralPins: {
      inmp441: { wsLrclk: 39, sckBclk: 40, sdDout: 41 },
      max98357: { bclk: 17, lrc: 18, din: 16 },
    },
    pinAnchors: GENERIC_N16R8_PIN_ANCHORS,
    pins: GENERIC_N16R8_PINS,
  },
  {
    id: 'espressif-esp32-s3-devkitc-1',
    label: 'Espressif ESP32-S3-DevKitC-1',
    manufacturer: 'Espressif',
    model: 'ESP32-S3-DevKitC-1',
    revision: 'v1.1, ESP32-S3-WROOM-1-N8R8',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:esp32s3'],
    // Espressif's v1.1 mechanical drawing: 25.40 mm wide, 62.74 mm to the
    // connector mounting edge. The previous 54 x 28 matched no revision and
    // would have mis-sized the board on a true-relative-scale diagram.
    dimensionsMm: { width: 62.74, height: 25.4 },
    confidence: 'manufacturer-verified',
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-S3-WROOM-1',
    previewSvg: boardSvg('Espressif DevKitC-1', '#58d68d', 'USB', 'Manufacturer verified'),
    notes: [
      'Use the exact DevKitC-1 revision and memory variant when reviewing available pins.',
      'The official header tables expose both direct power pins and USB-powered entry paths.',
      'Header order and visible aliases were cross-checked against the user-supplied USB-down ESP32-S3-DevKitC-1 pinout reference.',
    ],
    caveats: [],
    sourceSummary: 'Official board family documentation reviewed for pinout and power-path expectations.',
    pinAnchors: DEVKITC_PIN_ANCHORS,
    pins: DEVKITC_PINS,
  },
  {
    id: 'esp32-generic-devkit-38pin',
    label: 'Generic ESP32 DevKit, 38-pin',
    manufacturer: 'Generic / NodeMCU-32S style',
    model: 'ESP32-WROOM-32 development board',
    revision: '38-pin generic layout',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32', 'esp32:esp32:nodemcu-32s'],
    dimensionsMm: { width: 55, height: 28 },
    confidence: 'pinout-verified',
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-WROOM-32',
    previewSvg: boardSvg('Generic ESP32 38-pin', '#8ad0ff', 'USB-C', 'Pinout verified'),
    notes: [
      'Two 19-pin rails. Unlike the 30-pin board this layout brings GPIO6-GPIO11 out to the header, but they are wired to the module SPI flash and cannot be used.',
      'GPIO34-36 and GPIO39 are input-only with no internal pull resistor - they cannot drive LED data.',
      'The 3V3 rail comes off the on-board regulator and is not a supply for LED strips; feed strips from your own 5 V supply and share ground.',
    ],
    caveats: [
      'Component placement varies between sellers under this layout; the header order and dimensions are the verified part.',
      'Regulator headroom, VIN backfeed protection, and USB power sharing are unverified on generic clones of this board.',
    ],
    sourceSummary: 'Header order and dimensions taken from the board render package; component placement treated as seller-variable.',
    pinAnchors: DEVKIT38_PIN_ANCHORS,
    pins: DEVKIT38_PINS,
  },
  {
    id: 'esp32-devkit-v1-30pin-esp32d',
    label: 'ESP32 DevKit v1, 30-pin (ESP-32D)',
    manufacturer: 'DOIT / generic',
    model: 'ESP32-WROOM-32D',
    revision: '30-pin DevKit v1',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32doit-devkit-v1', 'esp32:esp32:esp32'],
    dimensionsMm: { width: 51.5, height: 28.5 },
    confidence: 'pinout-verified',
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    previewSvg: boardSvg('ESP32 DevKit v1 (ESP-32D)', '#7ee2cf', 'USB', 'Pinout verified'),
    notes: [
      'Two 15-pin rails; GPIO0 has no header pad, so the BOOT button is its only connection.',
      'GPIO34-36 and GPIO39 are input-only with no internal pull resistor — they cannot drive LED data.',
      'The 3V3 rail comes off the on-board regulator and is not a supply for LED strips; feed strips from your own 5 V supply and share ground.',
    ],
    caveats: [
      'Regulator headroom, VIN backfeed protection, and USB power sharing are unverified on generic clones of this board.',
      'Header map read from the user-supplied ESP-32D pinout image and confirmed against the physical board\'s 15 + 15 rails.',
    ],
    sourceSummary: 'Header order taken from the user-supplied ESP-32D pinout image; pin count confirmed against the physical board.',
    /*
     * Hardware-validated on this board, 2026-08-18: BCLK 27, LRC 26, DIN 25,
     * checked pad-to-pin with a meter and confirmed by a clean 440 Hz tone
     * through a MAX98357A on exactly these pins.
     *
     * The generated data carries no amp pinout for this board at all, and the
     * 38-pin profiles carry 27/14/22 — which is what an amplifier here
     * inherited when the board changed, GPIO14 included, a pad this board's own
     * safety map flags. Measured pins beat imported ones (`hand-authored pin
     * maps win`, see the generated file's header).
     *
     * GPIO25/26 are also this chip's DAC pins. Not a conflict: one Amplifier is
     * either an I2S module or an analog one taking line level from that DAC,
     * never both at once.
     */
    peripheralPins: { max98357: { bclk: 27, lrc: 26, din: 25 } },
    pinAnchors: ESP32D_PIN_ANCHORS,
    pins: ESP32D_PINS,
  },
  {
    id: 'lolin-s3-40pin-dual-usbc',
    label: 'LOLIN S3, 40-pin dual USB-C',
    manufacturer: 'WEMOS / LOLIN',
    model: 'LOLIN S3 (ESP32-S3-WROOM-1 N16R8)',
    revision: '40-pin dual USB-C',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:esp32s3'],
    dimensionsMm: { width: 70, height: 25.4 },
    confidence: 'pinout-verified',
    // N16R8 is the module part number: 16MB flash, 8MB octal PSRAM.
    // Recorded because the generic `esp32:esp32:esp32s3` FQBN resolves to
    // PlatformIO's stock DevKitC-1 id, whose manifest is the *N8* variant —
    // so without this the build, and the capacity meter reading it, target
    // 8MB on a 16MB part. Confirmed on the bench with esptool.
    memory: { flashMb: 16, psramMb: 8 },
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    psramMode: 'opi',
    moduleSilk: 'ESP32-S3-WROOM',
    previewSvg: boardSvg('LOLIN S3', '#c9a0ff', 'USB-C', 'Pinout verified'),
    notes: [
      'Two 20-pin rails with two USB-C ports: OTG on the left, UART on the right.',
      'GPIO35, GPIO36 and GPIO37 are not on the header at all - octal PSRAM uses them on N16R8 modules.',
      'GPIO46 is input-only with no internal pull resistor, so it cannot drive LED data.',
    ],
    caveats: [
      'Not hardware-validated by this project. The header order comes from the board model rather than a board in hand.',
    ],
    sourceSummary: 'Rail order read from the board model silkscreen; pad geometry projected from the model through its render camera.',
    pinAnchors: LOLIN_S3_PIN_ANCHORS,
    pins: LOLIN_S3_PINS,
  },
  {
    id: 'seeed-xiao-esp32s3',
    label: 'Seeed Studio XIAO ESP32S3',
    manufacturer: 'Seeed Studio',
    model: 'XIAO ESP32S3',
    revision: 'manufacturer profile',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:esp32s3'],
    // Seeed's figures: 21.0 mm along the rails, 17.8 mm across them.
    dimensionsMm: { width: 21, height: 17.8 },
    confidence: 'manufacturer-verified',
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-S3',
    previewSvg: boardSvg('Seeed XIAO ESP32S3', '#7aa2ff', 'USB-C', 'Compact layout'),
    notes: [
      'Compact board geometry changes cable clearances and connector access in tight installations.',
      'GPIO41 and GPIO42 are available through the compact expansion pads used by the Sense microphone path.',
    ],
    caveats: [],
    sourceSummary: 'Official board family documentation reviewed for the compact pinout and power entry.',
    pinAnchors: XIAO_PIN_ANCHORS,
    pins: XIAO_PINS,
  },
  {
    id: 'esp32-c3-super-mini',
    label: 'ESP32-C3 Super Mini',
    manufacturer: 'Generic multi-vendor clone family',
    model: 'ESP32-C3 Super Mini',
    revision: 'Common 18 x 22.52 mm ceramic-antenna layout',
    targetFamilies: ['esp32-c3'],
    compatibleFqbns: ['esp32:esp32:esp32c3'],
    dimensionsMm: { width: 18, height: 22.52 },
    confidence: 'pinout-verified',
    moduleSilk: 'ESP32-C3FN4',
    previewSvg: boardSvg('ESP32-C3 Super Mini', '#7ee2cf', 'USB-C', 'Pinout verified'),
    notes: [
      '5V, GND and 3V3 are the three left pads beside the USB-C connector.',
      'GPIO18 and GPIO19 carry native USB and are not on either rail.',
    ],
    caveats: [
      'Not hardware-validated by this project. Sellers change the regulator, antenna, LED polarity and silkscreen under this name.',
    ],
    sourceSummary: 'Rail order checked against a photographed board and the common underside pinout turned over; dimensions from the Super Mini manual.',
    pinAnchors: C3_SUPER_MINI_PIN_ANCHORS,
    pins: C3_SUPER_MINI_PINS,
  },
  {
    id: 'esp32-c6-super-mini',
    label: 'ESP32-C6 Super Mini',
    manufacturer: 'Generic multi-vendor clone family',
    model: 'ESP32-C6 Super Mini',
    revision: 'Common 18 x 25.4 mm ceramic-antenna layout, ESP32-C6FH4',
    targetFamilies: ['esp32-c6'],
    compatibleFqbns: ['esp32:esp32:esp32c6'],
    // Ten castellations at 2.54 mm need a 25.4 mm board; listings that give
    // 22.5 mm repeat the C3 Super Mini's figure.
    dimensionsMm: { width: 18, height: 25.4 },
    confidence: 'pinout-verified',
    moduleSilk: 'ESP32-C6',
    previewSvg: boardSvg('ESP32-C6 Super Mini', '#7ee2cf', 'USB-C', 'Pinout verified'),
    notes: [
      'Pins are GPIO numbers. 5V, GND and 3V3 are the three left pads beside the USB-C connector.',
      'GPIO12, GPIO13, GPIO21, GPIO22 and GPIO23 are through-holes inside the board, not on the edge rails.',
      'GPIO12 and GPIO13 carry native USB, the upload port.',
    ],
    caveats: [
      'Not hardware-validated by this project. Sellers change the regulator, antenna, LED and silkscreen under this name.',
    ],
    sourceSummary: "Rail order and interior pads checked against a component-side photo and the maker's pinout; the interior pad positions are read from them to a few tenths of a millimetre.",
    pinAnchors: C6_SUPER_MINI_PIN_ANCHORS,
    pins: C6_SUPER_MINI_PINS,
  },
  {
    id: 'esp32-h2-super-mini',
    label: 'ESP32-H2 Super Mini',
    manufacturer: 'Generic multi-vendor clone family',
    model: 'ESP32-H2 Super Mini',
    revision: 'Common 18 x 23.4 mm ceramic-antenna layout, ESP32-H2FH4',
    targetFamilies: ['esp32-h2'],
    compatibleFqbns: ['esp32:esp32:esp32h2'],
    // Measured from a square-on photo against its own 2.54 mm pitch.
    dimensionsMm: { width: 18, height: 23.4 },
    confidence: 'pinout-verified',
    moduleSilk: 'ESP32-H2',
    previewSvg: boardSvg('ESP32-H2 Super Mini', '#7ee2cf', 'USB-C', 'Pinout verified'),
    notes: [
      'The ESP32-H2 has Bluetooth LE and 802.15.4 (Thread, Zigbee) but no Wi-Fi.',
      'Pins are GPIO numbers. 5V, GND and 3V3 are the three left pads beside the USB-C connector.',
      'GPIO22, GPIO25, GPIO26 and GPIO27 are through-holes inside the board, not on the edge rails.',
      'GPIO26 and GPIO27 carry native USB, the upload port.',
    ],
    caveats: [
      'Not hardware-validated by this project. Sellers change the regulator, antenna, LED and silkscreen under this name.',
    ],
    sourceSummary: "Rail order and interior pads checked against a component-side photo and the maker's pinout; positions measured from the photo against the 2.54 mm pitch.",
    pinAnchors: H2_SUPER_MINI_PIN_ANCHORS,
    pins: H2_SUPER_MINI_PINS,
  },
  {
    id: 'esp32-c6-devkitc-1',
    label: 'Espressif ESP32-C6-DevKitC-1',
    manufacturer: 'Espressif',
    model: 'ESP32-C6-DevKitC-1',
    revision: 'v1.2 carrier, ESP32-C6-WROOM-1 module',
    targetFamilies: ['esp32-c6'],
    compatibleFqbns: ['esp32:esp32:esp32c6'],
    dimensionsMm: { width: 25.4, height: 51.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C6-WROOM-1',
    previewSvg: boardSvg('ESP32-C6-DevKitC-1', '#58d68d', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Two USB-C ports: UART through the USB-to-UART bridge on the left, native USB on GPIO12 and GPIO13 on the right.',
      'Power it from one source only: a USB port, the 5V and GND pins, or the 3V3 and GND pins.',
    ],
    caveats: [],
    sourceSummary: "Espressif's user guide header tables, v1.2 mechanical drawing and v1.4 schematic.",
    pinAnchors: C6_DEVKITC_PIN_ANCHORS,
    pins: C6_DEVKITC_PINS,
  },
  {
    id: 'esp8266-lolin-d1-mini',
    label: 'ESP8266 LOLIN D1 Mini',
    manufacturer: 'LOLIN / WEMOS',
    model: 'D1 Mini',
    revision: 'V4.0.0',
    targetFamilies: ['esp8266'],
    compatibleFqbns: ['esp8266:esp8266:d1_mini'],
    // LOLIN's V4.0.0 drawing.
    dimensionsMm: { width: 25.4, height: 34.3 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP8266EX',
    previewSvg: boardSvg('LOLIN D1 Mini', '#8ad0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers are GPIO numbers, so D4 is pin 2; the printed D labels are aliases.',
      'The 5V pin is USB VBUS. Do not feed it while USB is plugged in.',
    ],
    caveats: [],
    sourceSummary: "LOLIN's V4.0.0 product page, schematic and dimension drawing.",
    pinAnchors: D1_MINI_PIN_ANCHORS,
    pins: D1_MINI_PINS,
  },
  {
    id: 'raspberry-pi-pico-w',
    label: 'Raspberry Pi Pico W / WH',
    manufacturer: 'Raspberry Pi',
    model: 'Pico W / WH',
    revision: 'RP2040 with CYW43439 wireless',
    targetFamilies: ['rp2040'],
    compatibleFqbns: ['rp2040:rp2040:rpipicow'],
    dimensionsMm: { width: 21, height: 51 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'RP2040',
    previewSvg: boardSvg('Raspberry Pi Pico W', '#70cf63', 'USB', 'Manufacturer verified'),
    notes: [
      'Feed an external 5 V supply into VSYS, not VBUS: the on-board diode keeps it off the USB host.',
      'GP23, GP24, GP25 and GP29 drive the wireless chip and are not on the header.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Raspberry Pi's Pico W datasheet and pinout.",
    pinAnchors: PICO_W_PIN_ANCHORS,
    pins: PICO_W_PINS,
  },
  {
    id: 'teensy-4-1',
    label: 'Teensy 4.1',
    manufacturer: 'PJRC',
    model: 'Teensy 4.1',
    revision: 'IMXRT1062',
    targetFamilies: ['teensy'],
    compatibleFqbns: ['teensy:avr:teensy41'],
    dimensionsMm: { width: 17.78, height: 60.96 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'IMXRT1062',
    previewSvg: boardSvg('Teensy 4.1', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'VIN and USB 5 V are joined until the pads between them on the underside are cut.',
      'The QSPI memory pads (48-54) are on the underside, drawn in the Underside view. The Ethernet and USB host headers are not drawn.',
    ],
    caveats: [],
    sourceSummary: "PJRC's Teensy 4.1 pinout cards, front and back, and product page.",
    pinAnchors: [...TEENSY_41_RAIL_ANCHORS, ...TEENSY_41_UNDERSIDE.anchors],
    pins: TEENSY_41_PINS,
  },
  {
    id: 'arduino-nano-esp32',
    label: 'Arduino Nano ESP32',
    manufacturer: 'Arduino',
    model: 'Nano ESP32 (ABX00083)',
    revision: 'u-blox NORA-W106-10B, USB-C',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:nano_nora'],
    dimensionsMm: { width: 18, height: 45 },
    confidence: 'manufacturer-verified',
    // NORA-W106-10B: 8 MB octal PSRAM in the module, 16 MB GD25B128 flash on
    // the board. The board definition enables the PSRAM without a menu.
    memory: { flashMb: 16, psramMb: 8 },
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    psramMode: 'opi',
    moduleSilk: 'NORA-W106',
    previewSvg: boardSvg('Arduino Nano ESP32', '#4fc3c8', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed D and A numbers are aliases: Studio builds with GPIO numbering, so D6 is GPIO9.',
      'Serial is the USB port; D0 and D1 are a free UART.',
      'VIN takes 6 to 21 V into the on-board buck. There is no 5 V input, and VBUS carries USB 5 V only while USB is connected.',
    ],
    caveats: [],
    sourceSummary: "Arduino's ABX00083 datasheet, top-view pinout and the core's pins_arduino.h.",
    pinAnchors: NANO_ESP32_PIN_ANCHORS,
    pins: NANO_ESP32_PINS,
  },
  {
    id: 'wt32-eth01',
    label: 'WT32-ETH01',
    manufacturer: 'Wireless-Tag',
    model: 'WT32-ETH01',
    revision: 'WT32-S1 module, LAN8720A PHY, RJ45',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:wt32-eth01'],
    dimensionsMm: { width: 25, height: 55 },
    confidence: 'manufacturer-verified',
    memory: { flashMb: 4, psramMb: 0 },
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'WT32-S1',
    hasUsb: false,
    // The core's wt32-eth01 variant: PHY address 1, MDC 23, MDIO 18, and
    // GPIO16 enabling the oscillator whose clock enters on GPIO0.
    onboardEthernet: {
      phy: 'ETH_PHY_LAN8720', phyAddress: 1, mdcPin: 23, mdioPin: 18, powerPin: 16, clockMode: 'ETH_CLOCK_GPIO0_IN',
    },
    previewSvg: boardSvg('WT32-ETH01', '#4fc3c8', 'RJ45', 'Manufacturer verified'),
    notes: [
      'Ethernet is built in: every network node (Art-Net, sACN, DDP, Web Remote, NTP...) uses its RJ45 port and needs no Wi-Fi credentials.',
      'There is no USB. Power it through 5V, or 3V3 instead, never both. Flash it through a USB-to-serial adapter on TXD0, RXD0 and GND, holding IO0 to GND at reset.',
      'IO35, IO36 and IO39 are input-only. IO0 carries the Ethernet clock and is for flashing only.',
    ],
    caveats: [],
    sourceSummary: "Wireless-Tag's WT32-ETH01 datasheet V1.1 and pinout drawing, and the core's wt32-eth01 variant.",
    pinAnchors: WT32_ETH01_PIN_ANCHORS,
    pins: WT32_ETH01_PINS,
  },
  {
    id: 'quinled-dig-uno',
    label: 'QuinLED Dig-Uno v3.1',
    manufacturer: 'Intermittent Technology',
    model: 'QuinLED Dig-Uno',
    revision: 'Pre-assembled v3.1 with socketed QuinLED-ESP32',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32'],
    dimensionsMm: { width: 48.523, height: 39.37 },
    confidence: 'manufacturer-verified',
    memory: { flashMb: 4, psramMb: 0 },
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'QuinLED-ESP32',
    previewSvg: boardSvg('QuinLED Dig-Uno', '#8c72d6', 'USB-C', 'Manufacturer verified'),
    notes: [
      'LED1 is GPIO16 and LED2 is GPIO3. Both terminal outputs are level-shifted to about 5.12 V and cannot be inputs.',
      'Feed 5-24 V through VIN. LED V+ passes that input voltage through the onboard fuse; match it to the LEDs.',
      'Q1-Q4, Button, A0, 1-wire and the GPIO21/GPIO22 I2C bus remain exposed on headers.',
    ],
    caveats: [
      'This profile covers the base pre-assembled v3.1 board with a standard QuinLED-ESP32, not the AE+ expansion or Ethernet variant.',
    ],
    sourceSummary: "QuinLED's v3/v3.1 pinout, dimension drawing, pre-assembled specifications and firmware profile.",
    levelShiftedOutputs: [16, 3],
    pinAnchors: QUINLED_DIG_UNO_PIN_ANCHORS,
    pins: QUINLED_DIG_UNO_PINS,
  },
  {
    id: 'quinled-dig-quad',
    label: 'QuinLED Dig-Quad v3.1',
    manufacturer: 'Intermittent Technology',
    model: 'QuinLED Dig-Quad',
    revision: 'Pre-assembled v3.1 with socketed QuinLED-ESP32',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32'],
    dimensionsMm: { width: 100.394, height: 48.209 },
    confidence: 'manufacturer-verified',
    memory: { flashMb: 4, psramMb: 0 },
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'QuinLED-ESP32',
    previewSvg: boardSvg('QuinLED Dig-Quad', '#8c72d6', 'USB-C', 'Manufacturer verified'),
    notes: [
      'LED1-LED4 are GPIO16, GPIO3, GPIO1 and GPIO4. All four terminal outputs are level-shifted to about 5.12 V and cannot be inputs.',
      'Feed 5-24 V through the dual high-current input. Seven V+ and seven GND outputs distribute power through five ATO fuses; match input voltage to the LEDs.',
      'Q1-Q4, Button, A0 and 1-wire are on the two pin headers; no header carries GPIO21/GPIO22. I2C parts default to Q4 (GPIO32) for SDA and Q1 (GPIO15) for SCL, and Q1 also drives the level-shifted Q1R relay output, so Q1R cannot drive a relay while I2C is in use.',
    ],
    caveats: [
      'This profile covers the base pre-assembled v3.1 board with a standard QuinLED-ESP32, not an Ethernet or antenna expansion variant.',
    ],
    sourceSummary: "QuinLED's v3/v3.1 pinout, dimension drawing, pre-assembled specifications and front render.",
    levelShiftedOutputs: [16, 3, 1, 4],
    pinAnchors: QUINLED_DIG_QUAD_PIN_ANCHORS,
    pins: QUINLED_DIG_QUAD_PINS,
  },
  {
    id: 'adafruit-sparkle-motion',
    label: 'Adafruit Sparkle Motion',
    manufacturer: 'Adafruit',
    model: 'Sparkle Motion',
    revision: 'PID 6100, ESP32-MINI-1, PCB antenna',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32'],
    // Eagle dimension layer of Adafruit's published board file. The shop page's
    // 33 by 45 mm is the short marketing figure.
    dimensionsMm: { width: 50.8, height: 33.147 },
    confidence: 'manufacturer-verified',
    memory: { flashMb: 4, psramMb: 0 },
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    processor: 'ESP32-MINI-1',
    moduleSilk: 'ESP32-MINI-1',
    previewSvg: boardSvg('Sparkle Motion', '#e85d4c', 'USB-C', 'Manufacturer verified'),
    notes: [
      'SIG1 to SIG4 are GPIO21, GPIO22, GPIO19 and GPIO23. All four are 5 V outputs through a 74LVC2G34 and cannot be inputs.',
      'Feed 5-24 V from the barrel jack or from USB-C PD. The slide switch selects 5, 12 or 20 V. The + terminals pass that voltage through a 5 A fuse.',
      'STEMMA QT is SDA GPIO14 and SCL GPIO13. The HUSB238 power-delivery chip sits on that bus at 0x08.',
      'The onboard ICS-43434 microphone, IR receiver, NeoPixel and boot button are soldered to the board and are not header pads.',
    ],
    caveats: [
      'This profile is the PCB-antenna board, product 6100. The external-antenna board 6167 uses the same pinout.',
      'On macOS, plug in through a hub and a USB-A to USB-C cable. A direct USB-C port treats the board as a power-delivery device and the serial port does not appear.',
      'The Build Diagram uses the generic schematic until a measured render exists, so wires do not land on the real terminals.',
    ],
    sourceSummary: "Adafruit's PID 6100 schematic, learn-guide pinout and Eagle board outline.",
    peripheralPins: {
      inmp441: { wsLrclk: 27, sckBclk: 18, sdDout: 9 },
      fastLedData: {
        recommendedDefault: 21,
        commonAlternatives: [22, 19, 23],
        selectionNote: 'SIG1 to SIG4 are the four 5 V level-shifted LED outputs: GPIO21, GPIO22, GPIO19 and GPIO23.',
      },
    },
    levelShiftedOutputs: [21, 22, 19, 23],
    pinAnchors: SPARKLE_MOTION_PIN_ANCHORS,
    pins: SPARKLE_MOTION_PINS,
  },
  {
    id: 'adafruit-sparkle-motion-mini',
    label: 'Adafruit Sparkle Motion Mini',
    manufacturer: 'Adafruit',
    model: 'Sparkle Motion Mini',
    revision: 'PID 6160, ESP32-MINI-1',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32'],
    // Eagle dimension layer. The shop page's 31.6 by 19.8 by 7.3 mm includes
    // the USB-C shell; the PCB outline is 30.48 by 19.749 mm.
    dimensionsMm: { width: 30.48, height: 19.749 },
    confidence: 'manufacturer-verified',
    memory: { flashMb: 4, psramMb: 0 },
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    processor: 'ESP32-MINI-1',
    moduleSilk: 'ESP32-MINI-1',
    previewSvg: boardSvg('Sparkle Motion Mini', '#e85d4c', 'USB-C', 'Manufacturer verified'),
    notes: [
      'The two LED pads are GPIO32 and GPIO33, level-shifted to 5 V. They cannot be inputs.',
      'Power comes from USB-C only, rated 5 V at 4 A through a resetting fuse. The 5 V pad feeds the LEDs from that rail.',
      'STEMMA QT is SDA GPIO19 and SCL GPIO22.',
      'The onboard ICS-43434 microphone, NeoPixel and boot button are soldered to the board and are not header pads.',
    ],
    caveats: [
      'This profile is product 6160, without a terminal block fitted. Product 6314 is the same board with the 4-pin block soldered on.',
      'The Build Diagram uses the generic schematic until a measured render exists, so wires do not land on the real terminals.',
    ],
    sourceSummary: "Adafruit's PID 6160 schematic, learn-guide pinout and Eagle board outline.",
    peripheralPins: {
      inmp441: { wsLrclk: 14, sckBclk: 27, sdDout: 25 },
      fastLedData: {
        recommendedDefault: 32,
        commonAlternatives: [33],
        selectionNote: 'GPIO32 and GPIO33 are the two 5 V level-shifted LED pads.',
      },
    },
    levelShiftedOutputs: [32, 33],
    pinAnchors: SPARKLE_MOTION_MINI_PIN_ANCHORS,
    pins: SPARKLE_MOTION_MINI_PINS,
  },
  {
    id: 'arduino-uno-r3-dip',
    label: 'Arduino Uno R3',
    manufacturer: 'Arduino',
    model: 'UNO R3 (A000066)',
    revision: 'R3, socketed ATmega328P',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:uno'],
    dimensionsMm: { width: 53.4, height: 68.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega328P',
    previewSvg: boardSvg('Arduino Uno R3', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'SDA and SCL beside AREF are the same signals as A4 and A5.',
      'Power it through USB, the barrel jack or VIN (7 to 12 V). The 5V pin is the regulator output.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a USB-B socket in the same place.',
    ],
    sourceSummary: "Arduino's A000066 datasheet, full pinout and the AVR core's standard variant.",
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: UNO_R3_PINS,
  },
  {
    id: 'arduino-uno-r3-smd',
    label: 'Arduino Uno R3 SMD',
    manufacturer: 'Arduino',
    model: 'UNO R3 SMD (A000073)',
    revision: 'R3, surface-mount ATmega328P',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:uno'],
    dimensionsMm: { width: 53.4, height: 68.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega328P',
    previewSvg: boardSvg('Arduino Uno R3 SMD', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'SDA and SCL beside AREF are the same signals as A4 and A5.',
      'Power it through USB, the barrel jack or VIN (7 to 12 V). The 5V pin is the regulator output.',
      'The same board and headers as the Uno R3; only the microcontroller package differs.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a USB-B socket in the same place.',
    ],
    sourceSummary: "Arduino's A000073 product page, the Uno R3 full pinout and the AVR core's standard variant.",
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: UNO_R3_PINS,
  },
  {
    id: 'arduino-nano-classic',
    label: 'Arduino Nano',
    manufacturer: 'Arduino',
    model: 'Nano (A000005)',
    revision: 'ATmega328P, classic',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:nano'],
    dimensionsMm: { width: 18, height: 45 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega328P',
    previewSvg: boardSvg('Arduino Nano', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'A6 and A7 are analog inputs only.',
      'Power it through USB or VIN (7 to 12 V). The 5V pin is the regulator output.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Mini-B socket in the same place.',
      'Clones with a CH340 USB bridge use the same header.',
    ],
    sourceSummary: "Arduino's A000005 datasheet, full pinout, schematic and the AVR core's eightanaloginputs variant.",
    pinAnchors: NANO_PIN_ANCHORS,
    pins: NANO_PINS,
  },
  {
    id: 'arduino-mega-2560-rev3',
    label: 'Arduino Mega 2560 Rev3',
    manufacturer: 'Arduino',
    model: 'Mega 2560 Rev3 (A000067)',
    revision: 'Rev3, ATmega2560',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:mega'],
    dimensionsMm: { width: 53.3, height: 101.52 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega2560',
    previewSvg: boardSvg('Arduino Mega 2560', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'A0-A15 are Arduino pins 54-69. SDA and SCL beside AREF are the same signals as D20 and D21.',
      'Power it through USB, the barrel jack or VIN (7 to 12 V). The 5V pins are the regulator output.',
    ],
    caveats: ['The board picture shows USB-C; the real board has a USB-B socket in the same place.'],
    sourceSummary: "Arduino's A000067 datasheet, full pinout and the AVR core's mega variant.",
    pinSafety: {
      safeGeneralPurpose: [
        2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
        ...Array.from({ length: 28 }, (_, index) => 22 + index),
      ],
      useWithCaution: {
        0: 'Serial RX, shared with the USB bridge used for uploads.',
        1: 'Serial TX, shared with the USB bridge used for uploads.',
        13: 'Also drives the on-board L LED.',
        14: 'Serial3 TX.',
        15: 'Serial3 RX.',
        16: 'Serial2 TX.',
        17: 'Serial2 RX.',
        18: 'Serial1 TX.',
        19: 'Serial1 RX.',
        20: 'Default I2C SDA.',
        21: 'Default I2C SCL.',
        50: 'SPI MISO.',
        51: 'SPI MOSI.',
        52: 'SPI SCK.',
        53: 'SPI SS.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 7] },
    },
    pinAnchors: MEGA_PIN_ANCHORS,
    pins: MEGA_PINS,
  },
  {
    id: 'espressif-esp32-devkitc-v4-38pin',
    label: 'Espressif ESP32-DevKitC V4',
    manufacturer: 'Espressif',
    model: 'ESP32-DevKitC V4',
    revision: 'V4, 38-pin, WROOM-32E or WROVER-E module',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32', 'esp32:esp32:esp32wrover'],
    dimensionsMm: { width: 28, height: 55 },
    confidence: 'manufacturer-verified',
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-WROOM-32E',
    previewSvg: boardSvg('ESP32-DevKitC V4', '#58d68d', 'USB', 'Manufacturer verified'),
    notes: [
      'D0-D3, CMD and CLK (GPIO6-GPIO11) are wired to the module flash and cannot be used.',
      'GPIO34-36 and GPIO39 are input-only with no internal pull resistor, so they cannot drive LED data.',
      'GPIO16 and GPIO17 belong to the PSRAM on WROVER modules.',
      'Power it from one source only: USB, the 5V pin, or the 3V3 pin.',
    ],
    caveats: [
      'The board picture shows USB-C; Espressif ships it with Micro-USB in the same place.',
    ],
    sourceSummary: "Espressif's DevKitC V4 user guide header tables and schematic.",
    pinSafety: {
      safeGeneralPurpose: [18, 19, 21, 22, 23, 32, 33],
      useWithCaution: {
        0: 'Strapping pin and the BOOT button: held low at reset, the chip waits for a download.',
        1: 'UART0 TX, used by the USB bridge.',
        2: 'Strapping pin: must not be held high at reset.',
        3: 'UART0 RX, used by the USB bridge.',
        4: DEVKITC_V4_ADC2,
        5: 'Strapping pin.',
        12: 'Strapping pin that sets the flash voltage: must be low at reset.',
        13: DEVKITC_V4_ADC2,
        14: DEVKITC_V4_ADC2,
        15: 'Strapping pin.',
        16: 'Reserved for PSRAM on WROVER modules.',
        17: 'Reserved for PSRAM on WROVER modules.',
        25: DEVKITC_V4_ADC2,
        26: DEVKITC_V4_ADC2,
        27: DEVKITC_V4_ADC2,
        34: 'Input-only; no internal pull resistor.',
        35: 'Input-only; no internal pull resistor.',
        36: 'Input-only; no internal pull resistor.',
        39: 'Input-only; no internal pull resistor.',
      },
      boardReservedOrNotExposed: {
        6: 'Module SPI flash.',
        7: 'Module SPI flash.',
        8: 'Module SPI flash.',
        9: 'Module SPI flash.',
        10: 'Module SPI flash.',
        11: 'Module SPI flash.',
      },
    },
    pinAnchors: DEVKIT38_PIN_ANCHORS,
    pins: DEVKITC_V4_PINS,
  },
  {
    id: 'raspberry-pi-pico',
    label: 'Raspberry Pi Pico / Pico H',
    manufacturer: 'Raspberry Pi',
    model: 'Pico / Pico H',
    revision: 'RP2040',
    targetFamilies: ['rp2040'],
    compatibleFqbns: ['rp2040:rp2040:rpipico'],
    dimensionsMm: { width: 21, height: 51 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'RP2040',
    previewSvg: boardSvg('Raspberry Pi Pico', '#70cf63', 'USB', 'Manufacturer verified'),
    notes: [
      'Feed an external 5 V supply into VSYS, not VBUS: the on-board diode keeps it off the USB host.',
      'GP23, GP24, GP25 and GP29 run the regulator mode, VBUS sense, the LED and VSYS sense, and are not on the header.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Raspberry Pi's Pico datasheet and pinout.",
    // The same 40-pin header as the Pico W.
    pinAnchors: PICO_W_PIN_ANCHORS,
    pins: PICO_W_PINS,
  },
  {
    id: 'raspberry-pi-pico-2',
    label: 'Raspberry Pi Pico 2 / 2 H',
    manufacturer: 'Raspberry Pi',
    model: 'Pico 2 / Pico 2 H',
    revision: 'RP2350',
    targetFamilies: ['rp2040'],
    compatibleFqbns: ['rp2040:rp2040:rpipico2'],
    dimensionsMm: { width: 21, height: 51 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'RP2350',
    previewSvg: boardSvg('Raspberry Pi Pico 2', '#70cf63', 'USB', 'Manufacturer verified'),
    notes: [
      'Feed an external 5 V supply into VSYS, not VBUS: the on-board diode keeps it off the USB host.',
      'GP23, GP24, GP25 and GP29 run the regulator mode, VBUS sense, the LED and VSYS sense, and are not on the header.',
      'Early RP2350 chips (stepping A2, erratum E9; fixed in A4) can hold a GPIO input high against the internal pull-down. On those, wire buttons to a pull-up or add an external pull-down of 8.2 kΩ or less.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Raspberry Pi's Pico 2 datasheet and pinout, and the RP2350 datasheet errata.",
    // The Pico's 40-pin header, pad for pad.
    pinAnchors: PICO_W_PIN_ANCHORS,
    pins: PICO_W_PINS,
  },
  {
    id: 'raspberry-pi-pico-2-w',
    label: 'Raspberry Pi Pico 2 W / 2 WH',
    manufacturer: 'Raspberry Pi',
    model: 'Pico 2 W / Pico 2 WH',
    revision: 'RP2350 with CYW43439 wireless',
    targetFamilies: ['rp2040'],
    compatibleFqbns: ['rp2040:rp2040:rpipico2w'],
    dimensionsMm: { width: 21, height: 51 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'RP2350',
    previewSvg: boardSvg('Raspberry Pi Pico 2 W', '#70cf63', 'USB', 'Manufacturer verified'),
    notes: [
      'Feed an external 5 V supply into VSYS, not VBUS: the on-board diode keeps it off the USB host.',
      'GP23, GP24, GP25 and GP29 drive the wireless chip and are not on the header.',
      'Early RP2350 chips (stepping A2, erratum E9; fixed in A4) can hold a GPIO input high against the internal pull-down. On those, wire buttons to a pull-up or add an external pull-down of 8.2 kΩ or less.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Raspberry Pi's Pico 2 W datasheet and pinout, and the RP2350 datasheet errata.",
    pinAnchors: PICO_W_PIN_ANCHORS,
    pins: PICO_W_PINS,
  },
  {
    id: 'teensy-4-0',
    label: 'Teensy 4.0',
    manufacturer: 'PJRC',
    model: 'Teensy 4.0',
    revision: 'IMXRT1062',
    targetFamilies: ['teensy'],
    compatibleFqbns: ['teensy:avr:teensy40'],
    dimensionsMm: { width: 17.78, height: 35.56 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'IMXRT1062',
    previewSvg: boardSvg('Teensy 4.0', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'VIN and USB 5 V are joined until the pads between them on the underside are cut.',
      'Pins 24-33 and the SD card pads (34-39) are on the underside, drawn in the Underside view.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "PJRC's Teensy 4.0 pinout cards, front and back, and product page.",
    pinAnchors: [...TEENSY_40_PIN_ANCHORS, ...TEENSY_40_UNDERSIDE.anchors],
    pins: [...TEENSY_40_PINS, ...TEENSY_40_UNDERSIDE.pins],
  },
  {
    id: 'teensy-lc',
    label: 'Teensy LC',
    manufacturer: 'PJRC',
    model: 'Teensy LC',
    revision: 'MKL26Z64',
    targetFamilies: ['teensy'],
    compatibleFqbns: ['teensy:avr:teensyLC'],
    dimensionsMm: { width: 17.78, height: 35.56 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'MKL26Z64',
    previewSvg: boardSvg('Teensy LC', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'The 3V3 pad supplies 100 mA at most.',
      'Pins 5, 16, 17 and 21 drive 20 mA; the others 5 mA.',
      'A buffered copy of pin 17 at VIN level, for 5 V LED data, is on a pad at the board\'s far end and is not drawn.',
      'VIN and USB 5 V are joined until the pads between them on the underside are cut.',
      'The underside pads (24, 25) and the end pads are not drawn.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "PJRC's Teensy LC pinout cards, product page and technical specifications, and the core's pin definitions.",
    pinSafety: {
      safeGeneralPurpose: [2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 20, 21, 22, 23],
      useWithCaution: TEENSY_3X_CAUTION,
      boardReservedOrNotExposed: {
        24: 'Underside pad.',
        25: 'Underside pad.',
        26: 'DAC pad at the board\'s far end.',
      },
    },
    pinAnchors: TEENSY_40_PIN_ANCHORS,
    pins: TEENSY_LC_PINS,
  },
  {
    id: 'teensy-3-2',
    label: 'Teensy 3.2',
    manufacturer: 'PJRC',
    model: 'Teensy 3.2',
    revision: 'MK20DX256',
    targetFamilies: ['teensy'],
    compatibleFqbns: ['teensy:avr:teensy31'],
    dimensionsMm: { width: 17.78, height: 35.56 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'MK20DX256',
    previewSvg: boardSvg('Teensy 3.2', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V. Digital pins are 5 V tolerant; the analog-only pins are not.',
      'The 3V3 pad supplies 250 mA at most.',
      'Pins drive about 10 mA each.',
      'AGND is the analog ground, for sensitive analog signals only.',
      'VIN and USB 5 V are joined until the pads between them on the underside are cut.',
      'The underside pads (24-33, A10-A13) and the end pads (A14/DAC, VBAT) are not drawn.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "PJRC's Teensy 3.2 pinout cards, product page and technical specifications, and the core's pin definitions.",
    pinSafety: {
      safeGeneralPurpose: [2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 20, 21, 22, 23],
      useWithCaution: TEENSY_3X_CAUTION,
      boardReservedOrNotExposed: {
        ...pinsWithReason(24, 33, 'Underside pad.'),
        ...pinsWithReason(34, 37, 'Analog-only underside pad.'),
        40: 'Analog-only DAC pad at the board\'s far end.',
      },
    },
    pinAnchors: TEENSY_40_PIN_ANCHORS,
    pins: TEENSY_32_PINS,
  },
  {
    id: 'teensy-3-6',
    label: 'Teensy 3.6',
    manufacturer: 'PJRC',
    model: 'Teensy 3.6',
    revision: 'MK66FX1M0',
    targetFamilies: ['teensy'],
    compatibleFqbns: ['teensy:avr:teensy36'],
    dimensionsMm: { width: 17.78, height: 60.96 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'MK66FX1M0',
    previewSvg: boardSvg('Teensy 3.6', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'The 3V3 pads supply 250 mA at most.',
      'Pins drive about 10 mA each.',
      'AGND is the analog ground, for sensitive analog signals only.',
      'VIN and USB 5 V are joined until the pads between them on the underside are cut.',
      'The underside pads (40-57, A10, A11) and the interior pads are not drawn.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "PJRC's Teensy 3.6 pinout cards, product page and technical specifications, and the core's pin definitions.",
    pinSafety: {
      safeGeneralPurpose: [2, 5, 6, 7, 8, 9, 14, 15, 16, 17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 35, 36, 39],
      useWithCaution: {
        ...TEENSY_3X_CAUTION,
        3: 'Wire2 SCL and CAN0 TX.',
        4: 'Wire2 SDA and CAN0 RX.',
        31: 'Serial4 RX.',
        32: 'Serial4 TX.',
        33: 'Serial5 TX and CAN1 TX.',
        34: 'Serial5 RX and CAN1 RX.',
        37: 'Wire1 SCL.',
        38: 'Wire1 SDA.',
      },
      boardReservedOrNotExposed: {
        ...pinsWithReason(40, 57, 'Underside pad.'),
        64: 'Analog-only underside pad (A10).',
        65: 'Analog-only underside pad (A11).',
      },
    },
    pinAnchors: TEENSY_36_PIN_ANCHORS,
    pins: TEENSY_36_PINS,
  },
  {
    id: 'adafruit-feather-nrf52840-express',
    label: 'Adafruit Feather nRF52840 Express',
    manufacturer: 'Adafruit',
    model: 'Feather nRF52840 Express',
    revision: 'Product 4062',
    targetFamilies: ['nrf52'],
    compatibleFqbns: ['adafruit:nrf52:feather52840'],
    dimensionsMm: { width: 23, height: 51 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'nRF52840',
    previewSvg: boardSvg('Feather nRF52840', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'Pin numbers are the core\'s Arduino numbers, not nRF port numbers: A0 is 14 and SDA is 22.',
      'D13 has no LED on this Feather; the red LED is pin 3 and the NeoPixel pin 8.',
      'The I2C pins have no pull-ups on the board.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Adafruit's Feather nRF52840 Express pinout (PrettyPins) and guide, and the core's feather_nrf52840_express variant.",
    pinSafety: {
      safeGeneralPurpose: [5, 6, 9, 10, 11, 12, 13, 14, 15],
      useWithCaution: {
        0: 'Serial1 TX.',
        1: 'Serial1 RX.',
        2: 'NFC2 pad, set up as GPIO at the factory; a low-speed pin.',
        16: 'Low-speed pin; fast signals can disturb the radio.',
        17: 'Low-speed pin; fast signals can disturb the radio.',
        18: 'Low-speed pin; fast signals can disturb the radio.',
        19: 'Low-speed pin; fast signals can disturb the radio.',
        21: 'AREF pad; a low-speed pin.',
        22: 'Default I2C SDA.',
        23: 'Default I2C SCL.',
        24: 'SPI MISO.',
        25: 'SPI MOSI.',
        26: 'SPI SCK.',
      },
      boardReservedOrNotExposed: {
        3: 'Red LED.',
        4: 'Blue connection LED.',
        7: 'User switch.',
        8: 'On-board NeoPixel.',
        20: 'Battery voltage divider (A6).',
        ...pinsWithReason(27, 32, 'Integrated QSPI flash.'),
        33: 'NFC1, an underside test point only.',
        34: 'NeoPixel power switch.',
      },
    },
    pinAnchors: FEATHER_NRF52840_PIN_ANCHORS,
    pins: FEATHER_NRF52840_PINS,
  },
  {
    id: 'seeed-xiao-nrf52840',
    label: 'Seeed Studio XIAO nRF52840',
    manufacturer: 'Seeed Studio',
    model: 'XIAO nRF52840',
    revision: 'XIAO BLE',
    targetFamilies: ['nrf52'],
    compatibleFqbns: ['Seeeduino:nrf52:xiaonRF52840'],
    // Seeed's figures: 21.0 mm along the rails, 17.8 mm across them.
    dimensionsMm: { width: 17.8, height: 21 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'nRF52840',
    previewSvg: boardSvg('Seeed XIAO nRF52840', '#7aa2ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant.',
      'Pin numbers follow the non-mbed Seeeduino nRF52 core, where D0 is 0 and D10 is 10; the mbed core numbers D6-D10 differently.',
      'The battery pads, NFC pads and reset pad on the underside are not drawn.',
    ],
    caveats: [],
    sourceSummary: "Seeed's XIAO nRF52840 wiki pinouts and the Seeeduino nRF52 core's Seeed_XIAO_nRF52840 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 2, 3, 8, 9, 10],
      useWithCaution: {
        4: 'Default I2C SDA.',
        5: 'Default I2C SCL.',
        6: 'Serial1 TX.',
        7: 'Serial1 RX.',
      },
      boardReservedOrNotExposed: {
        11: 'Red LED.',
        12: 'Blue LED.',
        13: 'Green LED.',
        14: 'Battery-read enable.',
        ...pinsWithReason(15, 21, 'On-board only: the Sense model\'s IMU and microphone.'),
        22: 'Charge-current select.',
        23: 'Charge status.',
        ...pinsWithReason(24, 29, 'Integrated QSPI flash.'),
        30: 'NFC1, an underside pad.',
        31: 'NFC2, an underside pad.',
        32: 'Battery voltage sense.',
      },
    },
    pinAnchors: XIAO_NRF52840_PIN_ANCHORS,
    pins: XIAO_NRF52840_PINS,
  },
  {
    id: 'nordic-nrf52840-dk',
    label: 'Nordic nRF52840 DK',
    manufacturer: 'Nordic Semiconductor',
    model: 'nRF52840 DK',
    revision: 'PCA10056',
    targetFamilies: ['nrf52'],
    compatibleFqbns: ['adafruit:nrf52:pca10056'],
    dimensionsMm: { width: 63.5, height: 101.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'nRF52840',
    previewSvg: boardSvg('nRF52840 DK', '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Logic runs at VDD, normally 3 V from USB; pins are not 5 V tolerant.',
      'Pin numbers are nRF port numbers: P0.n is n and P1.n is 32 + n, so Arduino D0 (P1.01) is 33.',
      'Only the Arduino-shield headers are drawn. P5, P6, P24 and the through-hole connectors also carry GPIO, mostly wired to the buttons, LEDs, QSPI flash, crystal and debug UART.',
      'The 5V pin is the output of the DK\'s boost regulator. Power the DK through USB, its battery connector or VIN on P20.',
      'Plugging in a shield switches pull-ups onto SDA and SCL.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has Micro-USB sockets.',
      'The board picture places the shield headers and mounting holes from Nordic\'s pinout diagram, which gives no dimensions, so they are close but not exact.',
    ],
    sourceSummary: "Nordic's nRF52840 DK hardware user guide v1.0.0 and the Adafruit nRF52 core's pca10056 variant.",
    pinSafety: {
      safeGeneralPurpose: [3, 4, 28, 29, 30, 31, 35, 36, 37, 38, 39, 40, 42, 43, 44],
      useWithCaution: {
        2: 'AREF pad.',
        26: 'Default I2C SDA.',
        27: 'Default I2C SCL.',
        33: 'Serial1 RX.',
        34: 'Serial1 TX.',
        45: 'SPI MOSI.',
        46: 'SPI MISO.',
        47: 'SPI SCK.',
        9: 'NFC antenna pad by default.',
        10: 'NFC antenna pad by default.',
        11: 'Button 1.',
        12: 'Button 2.',
        13: 'LED 1, active low.',
        14: 'LED 2, active low.',
        15: 'LED 3, active low.',
        16: 'LED 4, active low.',
        24: 'Button 3.',
        25: 'Button 4.',
      },
      boardReservedOrNotExposed: {
        0: '32.768 kHz crystal.',
        1: '32.768 kHz crystal.',
        5: 'Debug UART to the J-Link interface chip.',
        6: 'Debug UART to the J-Link interface chip.',
        7: 'Debug UART to the J-Link interface chip.',
        8: 'Debug UART to the J-Link interface chip.',
        17: 'Integrated QSPI flash.',
        18: 'Reset.',
        ...pinsWithReason(19, 23, 'Integrated QSPI flash.'),
      },
    },
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: NRF52840_DK_PINS,
  },
  {
    id: 'stm32-blue-pill-f103c8',
    label: 'STM32F103C8T6 Blue Pill',
    manufacturer: 'Generic',
    model: 'Blue Pill',
    revision: 'STM32F103C8T6',
    targetFamilies: ['unknown'],
    compatibleFqbns: ['STMicroelectronics:stm32:bluepill_f103c8'],
    dimensionsMm: { width: 23, height: 53 },
    confidence: 'pinout-verified',
    moduleSilk: 'STM32F103C8',
    previewSvg: boardSvg('Blue Pill', '#7aa2ff', 'USB', 'Pinout verified'),
    notes: [
      'Signals are 3.3 V. PA8-PA15, PB2-PB4 and PB6-PB15 are 5 V tolerant; PA0-PA7, PB0, PB1, PB5 and PC13-PC15 are not.',
      'Pin numbers are STM32duino\'s Blue Pill numbers: PB9 is 0 and PA0 is 20.',
      'PC13-PC15 can sink or source only a few milliamps.',
      'PA13 and PA14 (SWD) are on the 4-pin header at the far end, not the rails.',
    ],
    caveats: [
      'A clone board, not a maker\'s product: chips, USB pull-up resistor and flash size vary between sellers.',
      'The board picture shows USB-C; the usual board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "The STM32-base Blue Pill pinout and STM32duino's PILL_F103Cx variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 4, 12, 13, 14, 15, 16, 20, 21, 22, 23, 28, 29, 30, 31],
      useWithCaution: {
        2: 'Default I2C SDA.',
        3: 'Default I2C SCL.',
        5: 'PB4, shared with JTAG.',
        6: 'PB3, shared with JTAG.',
        7: 'PA15, shared with JTAG.',
        8: 'Native USB D+.',
        9: 'Native USB D-.',
        10: 'Serial RX.',
        11: 'Serial TX.',
        17: 'On-board LED; weak drive.',
        18: '32.768 kHz crystal.',
        19: '32.768 kHz crystal.',
        24: 'SPI SS.',
        25: 'SPI SCK.',
        26: 'SPI MISO.',
        27: 'SPI MOSI.',
      },
      boardReservedOrNotExposed: {
        32: 'PB2, the BOOT1 jumper.',
        33: 'PA13, SWDIO on the debug header.',
        34: 'PA14, SWCLK on the debug header.',
      },
    },
    pinAnchors: BLUE_PILL_PIN_ANCHORS,
    pins: BLUE_PILL_PINS,
  },
  {
    id: 'weact-black-pill-f411ce',
    label: 'WeAct Black Pill V2 STM32F411CEU6',
    manufacturer: 'WeAct Studio',
    model: 'Black Pill V2',
    revision: 'STM32F411CEU6, v2.0+',
    targetFamilies: ['unknown'],
    compatibleFqbns: ['STMicroelectronics:stm32:blackpill_f411ce'],
    dimensionsMm: { width: 20.78, height: 52.81 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'STM32F411CE',
    previewSvg: boardSvg('Black Pill F411', '#7aa2ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V. WeAct marks every pin 5 V tolerant except PA0 and PB5.',
      'Pin numbers are STM32duino\'s Black Pill numbers: PA0 is 0 and PB0 is 16.',
      'PA13 and PA14 (SWD) are on the 4-pin header at the far end, not the rails.',
    ],
    caveats: [],
    sourceSummary: "WeAct's STM32F4x1 v2.0+ pinout diagram and README, and STM32duino's BLACKPILL_F411CE variant.",
    pinSafety: {
      safeGeneralPurpose: [1, 2, 3, 8, 16, 17, 21, 24, 25, 26, 27, 28, 29, 30],
      useWithCaution: {
        0: 'The KEY button.',
        4: 'SPI SS and the footprint for the optional SPI flash.',
        5: 'SPI SCK and the optional SPI flash.',
        6: 'SPI MISO and the optional SPI flash.',
        7: 'SPI MOSI and the optional SPI flash.',
        9: 'Serial TX.',
        10: 'Serial RX.',
        11: 'Native USB D-.',
        12: 'Native USB D+.',
        15: 'PA15, shared with JTAG.',
        18: 'PB2, BOOT1.',
        19: 'PB3, shared with JTAG.',
        20: 'PB4, shared with JTAG.',
        22: 'Default I2C SCL.',
        23: 'Default I2C SDA.',
        31: 'Blue LED; weak drive.',
        32: '32.768 kHz crystal.',
        33: '32.768 kHz crystal.',
      },
      boardReservedOrNotExposed: {
        13: 'PA13, SWDIO on the debug header.',
        14: 'PA14, SWCLK on the debug header.',
        34: '25 MHz crystal.',
        35: '25 MHz crystal.',
      },
    },
    pinAnchors: BLACK_PILL_PIN_ANCHORS,
    pins: BLACK_PILL_PINS,
  },
  {
    id: 'esp32-2432s028r',
    label: 'ESP32-2432S028R integrated touch display',
    manufacturer: 'Sunton / generic CYD',
    model: 'ESP32-2432S028R',
    revision: 'ST7789 panel',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:esp32'],
    dimensionsMm: { width: 50, height: 86 },
    confidence: 'pinout-verified',
    moduleSilk: 'ESP32-WROOM-32',
    previewSvg: boardSvg('ESP32-2432S028R', '#7aa2ff', 'USB', 'Pinout verified'),
    notes: [
      'The three 4-pin JST connectors are drawn as their own groups: CN1, P3 and P1.',
      'GPIO22 is on both P3 and CN1.',
      'The speaker connector P4 carries the amplifier\'s analog output and is not drawn.',
    ],
    caveats: [
      'A clone board, not a maker\'s product: revisions differ in USB sockets and panel driver.',
    ],
    sourceSummary: "The ESP32 Cheap Yellow Display community pin reference (PINS.md), the Arduino-ESP32 core's jczn_2432s028r variant, and bench measurements.",
    pinAnchors: CYD_PIN_ANCHORS,
    pins: CYD_PINS,
  },
  ...(['f429zi', 'f439zi'] as const).map((variant): PhysicalBoardProfile => ({
    id: `stm32-nucleo-${variant}`,
    label: `STM32 Nucleo ${variant.toUpperCase()}`,
    manufacturer: 'STMicroelectronics',
    model: `NUCLEO-${variant.toUpperCase()}`,
    revision: 'MB1137',
    targetFamilies: ['unknown'],
    compatibleFqbns: [`STMicroelectronics:stm32:nucleo_${variant}`],
    dimensionsMm: { width: 70, height: 133.34 },
    confidence: 'manufacturer-verified',
    moduleSilk: `STM32${variant.toUpperCase()}`,
    previewSvg: boardSvg(`Nucleo ${variant.toUpperCase()}`, '#7aa2ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V; do not drive them from a 5 V shield.',
      'Pin numbers are the Zio labels: D0 is 0 and A0 is 78.',
      'The morpho headers along both long edges carry every Zio signal again, ten more free pins, and Ethernet, USB OTG, the LEDs, the user button and the ST-LINK serial port, which are reserved.',
      'The 5V and 3V3 pins are outputs. Power the board through USB, VIN (7 to 12 V) or E5V.',
      ...(variant === 'f439zi' ? ['The F439ZI is the F429ZI with a crypto and hash unit; the pins are the same.'] : []),
    ],
    caveats: [
      'The board picture shows USB-C for the ST-LINK and USB OTG sockets; the real board has Micro-USB sockets in the same places.',
    ],
    sourceSummary: "ST's UM1974 Nucleo-144 user manual (Tables 17 and 21) and STM32duino's NUCLEO_F4x9ZI variant.",
    pinSafety: NUCLEO_144_PIN_SAFETY,
    pinAnchors: NUCLEO_144_PIN_ANCHORS,
    pins: NUCLEO_144_PINS,
  })),
  {
    id: 'seeed-xiao-esp32c3',
    label: 'Seeed Studio XIAO ESP32C3',
    manufacturer: 'Seeed Studio',
    model: 'XIAO ESP32C3',
    revision: 'Rev 1.3',
    targetFamilies: ['esp32-c3'],
    compatibleFqbns: ['esp32:esp32:XIAO_ESP32C3'],
    // Seeed's figures: 21.0 mm along the rails, 17.8 mm across them.
    dimensionsMm: { width: 17.8, height: 21 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C3',
    previewSvg: boardSvg('Seeed XIAO ESP32C3', '#7aa2ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed D numbers are aliases: Studio builds with GPIO numbering, so D10 is GPIO10 and D0 is GPIO2.',
      'GPIO18 and GPIO19 carry native USB and are not on either rail.',
      'Fit the U.FL antenna before using Wi-Fi.',
    ],
    caveats: [],
    sourceSummary: "Seeed's XIAO ESP32C3 pinout, Rev 1.3 schematic and the core's XIAO_ESP32C3 variant.",
    pinSafety: {
      safeGeneralPurpose: [3, 4, 10],
      useWithCaution: {
        2: 'Strapping pin sampled at reset.',
        5: 'ADC2: Seeed calls its analog reads unreliable.',
        6: 'Default I2C SDA.',
        7: 'Default I2C SCL.',
        8: 'Strapping pin; SPI SCK.',
        9: 'Strapping pin and the BOOT button; SPI MISO.',
        20: 'UART RX.',
        21: 'UART TX.',
      },
      boardReservedOrNotExposed: {
        18: 'Native USB D-.',
        19: 'Native USB D+.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 3, sckBclk: 4, sdDout: 5 },
      fastLedData: { recommendedDefault: 10, commonAlternatives: [3, 4] },
    },
    pinAnchors: XIAO_C3_PIN_ANCHORS,
    pins: XIAO_C3_PINS,
  },
  {
    id: 'esp8266-nodemcu-v2-amica',
    label: 'ESP8266 NodeMCU v2 (Amica)',
    manufacturer: 'NodeMCU / Amica',
    model: 'NodeMCU DevKit V1.0',
    revision: 'V1.0, sold as v2, CP2102 bridge',
    targetFamilies: ['esp8266'],
    compatibleFqbns: ['esp8266:esp8266:nodemcuv2', 'esp8266:esp8266:generic'],
    dimensionsMm: { width: 25.4, height: 48.26 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP-12E',
    previewSvg: boardSvg('NodeMCU v2', '#8ad0ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers are GPIO numbers, so D4 is pin 2; the printed D labels are aliases.',
      'SD0-SD3, CMD and CLK are wired to the module flash and cannot be used.',
      'The wider LoLin "v3" board has a different header and is not this profile.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: 'The NodeMCU DevKit V1.0 schematic and pin map.',
    pinSafety: {
      safeGeneralPurpose: [4, 5, 12, 13, 14],
      useWithCaution: {
        0: 'Strapping pin: must be high at boot. Also the FLASH button.',
        1: 'UART0 TX, used by the USB bridge.',
        2: 'Strapping pin: must be high at boot. Also the module LED.',
        3: 'UART0 RX, used by the USB bridge.',
        15: 'Strapping pin: must be low at boot.',
        16: 'No interrupt or PWM; the deep-sleep wake pin.',
      },
      boardReservedOrNotExposed: {
        6: 'Module SPI flash.',
        7: 'Module SPI flash.',
        8: 'Module SPI flash.',
        9: 'Module SPI flash.',
        10: 'Module SPI flash.',
        11: 'Module SPI flash.',
      },
    },
    pinAnchors: NODEMCU_PIN_ANCHORS,
    pins: NODEMCU_PINS,
  },
  {
    id: 'adafruit-feather-esp32-s3',
    label: 'Adafruit Feather ESP32-S3',
    manufacturer: 'Adafruit',
    model: 'ESP32-S3 Feather',
    revision: 'PID 5323 (8 MB flash) or 5477 (4 MB flash, 2 MB PSRAM)',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:adafruit_feather_esp32s3'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    internalRamBudgetBytes: ESP32_S3_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-S3',
    previewSvg: boardSvg('Feather ESP32-S3', '#c9a0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed names are aliases: Studio builds with GPIO numbering, so A0 is GPIO18 and D5 is GPIO5.',
      'GPIO33 drives the on-board NeoPixel and GPIO21 powers it; GPIO7 powers the STEMMA QT port.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [],
    sourceSummary: "Adafruit's ESP32-S3 Feather learn-guide pinout and product page.",
    pinSafety: {
      safeGeneralPurpose: [5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 35, 36, 37, 38, 39],
      useWithCaution: {
        3: 'Default I2C SDA and STEMMA QT, with a 5 kΩ pull-up.',
        4: 'Default I2C SCL and STEMMA QT, with a 5 kΩ pull-up.',
        13: 'Also drives the red LED.',
        43: 'Debug UART TX.',
      },
      boardReservedOrNotExposed: {
        0: 'The BOOT button.',
        7: 'Switches STEMMA QT power.',
        19: 'Native USB D-.',
        20: 'Native USB D+.',
        21: 'Switches NeoPixel power.',
        33: 'On-board NeoPixel data.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 10, sckBclk: 11, sdDout: 12 },
      fastLedData: { recommendedDefault: 5, commonAlternatives: [6, 9] },
    },
    pinAnchors: FEATHER_S3_PIN_ANCHORS,
    pins: FEATHER_S3_PINS,
  },
  {
    id: 'lolin-c3-mini',
    label: 'LOLIN C3 Mini',
    manufacturer: 'WEMOS / LOLIN',
    model: 'C3 Mini',
    revision: 'V2.1.0 (ceramic antenna, WS2812B on GPIO7)',
    targetFamilies: ['esp32-c3'],
    compatibleFqbns: ['esp32:esp32:lolin_c3_mini'],
    // LOLIN's figures: 34.3 mm along the rails, 25.4 mm across them.
    dimensionsMm: { width: 25.4, height: 34.3 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C3FH4',
    previewSvg: boardSvg('LOLIN C3 Mini', '#8ad0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Pins are GPIO numbers, as printed on the board.',
      'GPIO7 drives the on-board WS2812B; GPIO9 is the BOOT button and GPIO18/GPIO19 carry native USB, and none of the three is on a rail.',
      'The older V1.0.0 board has a PCB antenna that needs Wi-Fi transmit power cut to 8.5 dBm, and a plain LED on GPIO7.',
    ],
    caveats: [],
    sourceSummary: "LOLIN's C3 Mini V2.1.0 product page and pinout, and the core's lolin_c3_mini variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 3, 4, 6, 10],
      useWithCaution: {
        2: 'Strapping pin.',
        5: 'ADC2: analog reads conflict with Wi-Fi.',
        7: 'Drives the on-board WS2812B.',
        8: 'Strapping pin; default I2C SDA.',
        20: 'UART0 RX.',
        21: 'UART0 TX.',
      },
      boardReservedOrNotExposed: {
        9: 'Strapping pin and the BOOT button.',
        18: 'Native USB D-.',
        19: 'Native USB D+.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 6, sckBclk: 4, sdDout: 5 },
      fastLedData: { recommendedDefault: 10, commonAlternatives: [3, 4, 6] },
    },
    pinAnchors: LOLIN_C3_MINI_PIN_ANCHORS,
    pins: LOLIN_C3_MINI_PINS,
  },
  {
    id: 'esp32-c3-devkitm-1',
    label: 'Espressif ESP32-C3-DevKitM-1',
    manufacturer: 'Espressif',
    model: 'ESP32-C3-DevKitM-1',
    revision: 'Rev 1.0, ESP32-C3-MINI-1 module',
    targetFamilies: ['esp32-c3'],
    compatibleFqbns: ['esp32:esp32:esp32c3'],
    dimensionsMm: { width: 25.4, height: 38.91 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C3-MINI-1',
    previewSvg: boardSvg('ESP32-C3-DevKitM-1', '#58d68d', 'USB', 'Manufacturer verified'),
    notes: [
      'GPIO8 drives the on-board addressable RGB LED and is a strapping pin.',
      'GPIO11 to GPIO17 are not broken out.',
      'Power it from one source only: USB, the 5V pins, or the 3V3 pins.',
    ],
    caveats: [
      'The board picture shows USB-C; Espressif ships it with Micro-USB in the same place.',
    ],
    sourceSummary: "Espressif's ESP32-C3-DevKitM-1 user guide header tables, and the core's esp32c3 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 3, 10],
      useWithCaution: {
        2: 'Strapping pin.',
        4: 'SPI SCK.',
        5: 'SPI MISO; ADC2: analog reads conflict with Wi-Fi.',
        6: 'SPI MOSI.',
        7: 'SPI SS.',
        8: 'Strapping pin; drives the on-board RGB LED; default I2C SDA.',
        9: 'Strapping pin and the BOOT button; default I2C SCL.',
        18: 'Native USB D-.',
        19: 'Native USB D+.',
        20: 'UART0 RX, used by the USB bridge.',
        21: 'UART0 TX, used by the USB bridge.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      inmp441: { wsLrclk: 6, sckBclk: 4, sdDout: 5 },
      fastLedData: { recommendedDefault: 10, commonAlternatives: [3, 1, 0] },
    },
    pinAnchors: C3_DEVKITM_PIN_ANCHORS,
    pins: C3_DEVKITM_PINS,
  },
  {
    id: 'seeed-xiao-esp32c6',
    label: 'Seeed Studio XIAO ESP32C6',
    manufacturer: 'Seeed Studio',
    model: 'XIAO ESP32C6',
    revision: 'ESP32-C6 with RF switch and U.FL',
    targetFamilies: ['esp32-c6'],
    compatibleFqbns: ['esp32:esp32:XIAO_ESP32C6'],
    // Seeed's figures: 21.0 mm along the rails, 17.8 mm across them.
    dimensionsMm: { width: 17.8, height: 21 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C6',
    previewSvg: boardSvg('Seeed XIAO ESP32C6', '#7aa2ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed D numbers are aliases: Studio builds with GPIO numbering, so D10 is GPIO18 and D0 is GPIO0.',
      'GPIO3 enables the RF switch and GPIO14 picks the ceramic or U.FL antenna; neither is on a rail.',
      'GPIO15 drives the user LED and GPIO9 is the BOOT button.',
      'The battery pads are on the underside and are not drawn.',
    ],
    caveats: [],
    sourceSummary: "Seeed's XIAO ESP32C6 getting-started pinout and the core's XIAO_ESP32C6 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 2, 18, 19, 20, 21],
      useWithCaution: {
        16: 'UART0 TX.',
        17: 'UART0 RX.',
        22: 'Default I2C SDA.',
        23: 'Default I2C SCL.',
      },
      boardReservedOrNotExposed: {
        3: 'Enables the RF switch.',
        9: 'Strapping pin and the BOOT button.',
        12: 'Native USB D-.',
        13: 'Native USB D+.',
        14: 'Selects the ceramic or U.FL antenna.',
        15: 'Drives the user LED.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 1, commonAlternatives: [0, 2, 21] },
    },
    pinAnchors: XIAO_C6_PIN_ANCHORS,
    pins: XIAO_C6_PINS,
  },
  {
    id: 'arduino-uno-r4-minima',
    label: 'Arduino UNO R4 Minima',
    manufacturer: 'Arduino',
    model: 'UNO R4 Minima (ABX00080)',
    revision: 'Renesas RA4M1',
    targetFamilies: ['renesas'],
    compatibleFqbns: ['arduino:renesas_uno:minima'],
    dimensionsMm: { width: 53.34, height: 68.58 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'R7FA4M1AB3CFM',
    previewSvg: boardSvg('Arduino UNO R4 Minima', '#4fc3c8', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 8 mA.',
      'SDA and SCL beside AREF are the same signals as A4 and A5.',
      'Power it through USB-C, the barrel jack or VIN (6 to 24 V).',
    ],
    caveats: [],
    sourceSummary: "Arduino's ABX00080 datasheet and full pinout, and the Renesas core's MINIMA variant.",
    pinSafety: UNO_R4_PIN_SAFETY,
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 9, 10] },
    },
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: UNO_R4_MINIMA_PINS,
  },
  {
    id: 'arduino-uno-r4-wifi',
    label: 'Arduino UNO R4 WiFi',
    manufacturer: 'Arduino',
    model: 'UNO R4 WiFi (ABX00087)',
    revision: 'Renesas RA4M1 with an ESP32-S3 radio',
    targetFamilies: ['renesas'],
    compatibleFqbns: ['arduino:renesas_uno:unor4wifi'],
    dimensionsMm: { width: 53.34, height: 68.58 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'R7FA4M1AB3CFM',
    previewSvg: boardSvg('Arduino UNO R4 WiFi', '#4fc3c8', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 8 mA.',
      'SDA and SCL beside AREF are the same signals as A4 and A5. The Qwiic connector is a separate 3.3 V bus, Wire1.',
      'The 12x8 LED matrix and the ESP32-S3 use RA4M1 pins that are not on the headers.',
      'Power it through USB-C, the barrel jack or VIN (6 to 24 V).',
    ],
    caveats: [],
    sourceSummary: "Arduino's ABX00087 datasheet and full pinout, and the Renesas core's UNOWIFIR4 variant.",
    pinSafety: {
      ...UNO_R4_PIN_SAFETY,
      useWithCaution: {
        ...UNO_R4_PIN_SAFETY.useWithCaution,
        10: 'CAN0 TX.',
        13: 'Drives the on-board L LED; CAN0 RX.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 9] },
    },
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: UNO_R4_WIFI_PINS,
  },
  {
    id: 'adafruit-feather-esp32-v2',
    label: 'Adafruit ESP32 Feather V2',
    manufacturer: 'Adafruit',
    model: 'ESP32 Feather V2 (PID 5400)',
    revision: 'ESP32-PICO-MINI-02, 8 MB flash, 2 MB PSRAM',
    targetFamilies: ['esp32'],
    compatibleFqbns: ['esp32:esp32:adafruit_feather_esp32_v2', 'esp32:esp32:esp32'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    internalRamBudgetBytes: CLASSIC_ESP32_RAM_BUDGET_BYTES,
    moduleSilk: 'ESP32-PICO-MINI-02',
    previewSvg: boardSvg('ESP32 Feather V2', '#c9a0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed names are aliases: Studio builds with GPIO numbering, so A0 is GPIO26 and D27 is GPIO27.',
      'GPIO0 drives the on-board NeoPixel and GPIO2 powers it and the STEMMA QT port; GPIO38 is the user button and GPIO35 reads the battery.',
      'GPIO34, 36, 37 and 39 are input-only with no internal pull resistor, so they cannot drive LED data.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [],
    sourceSummary: "Adafruit's ESP32 Feather V2 learn-guide pinout, its PCB files, and the core's adafruit_feather_esp32_v2 variant.",
    pinSafety: {
      safeGeneralPurpose: [19, 21, 25, 26, 27, 32, 33],
      useWithCaution: {
        4: 'ADC2: analog reads conflict with Wi-Fi.',
        5: 'Strapping pin; SPI SCK.',
        7: 'Serial1 RX.',
        8: 'Serial1 TX.',
        12: 'Strapping pin that sets the flash voltage: must be low at reset.',
        13: 'Drives the red LED.',
        14: 'Outputs PWM at boot.',
        15: 'Strapping pin; outputs PWM at boot.',
        20: 'Default I2C SCL and STEMMA QT.',
        22: 'Default I2C SDA and STEMMA QT.',
        34: 'Input-only; no internal pull resistor.',
        36: 'Input-only; no internal pull resistor.',
        37: 'Input-only; no internal pull resistor.',
        39: 'Input-only; no internal pull resistor.',
      },
      boardReservedOrNotExposed: {
        0: 'On-board NeoPixel data; strapping pin.',
        2: 'Switches NeoPixel and STEMMA QT power; strapping pin.',
        35: 'Battery monitor divider.',
        38: 'The user button.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 32, sckBclk: 14, sdDout: 33 },
      fastLedData: { recommendedDefault: 27, commonAlternatives: [32, 33, 26] },
    },
    pinAnchors: FEATHER_V2_PIN_ANCHORS,
    pins: FEATHER_V2_PINS,
  },
  {
    id: 'espressif-esp32-s2-devkitc-1',
    label: 'Espressif ESP32-S2-DevKitC-1',
    manufacturer: 'Espressif',
    model: 'ESP32-S2-DevKitC-1',
    revision: 'ESP32-S2-SOLO-2 module (N8R2: 8 MB flash, 2 MB PSRAM)',
    targetFamilies: ['esp32-s2'],
    compatibleFqbns: ['esp32:esp32:esp32s2'],
    dimensionsMm: { width: 25.4, height: 62.74 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-S2-SOLO-2',
    previewSvg: boardSvg('ESP32-S2-DevKitC-1', '#58d68d', 'USB', 'Manufacturer verified'),
    notes: [
      'GPIO18 drives the on-board RGB LED.',
      'GPIO26 to GPIO32 belong to the module flash and PSRAM and are not on the headers.',
      'The left USB port goes through a USB-UART bridge and is the upload port; the right one is native USB on GPIO19 and GPIO20.',
      'Power it from one source only: USB, the 5V pin, or the 3V3 pins.',
    ],
    caveats: [
      'The board picture shows USB-C; Espressif ships it with two Micro-USB sockets in the same places.',
    ],
    sourceSummary: "Espressif's ESP32-S2-DevKitC-1 user guide header tables, and the core's esp32s2 variant.",
    pinSafety: {
      safeGeneralPurpose: [1, 2, 3, 4, 5, 6, 7, 10, 21, 33, 34, 35, 36, 37, 38],
      useWithCaution: {
        0: 'Strapping pin and the BOOT button.',
        8: 'Default I2C SDA.',
        9: 'Default I2C SCL.',
        11: S2_ADC2,
        12: S2_ADC2,
        13: S2_ADC2,
        14: S2_ADC2,
        15: S2_ADC2,
        16: S2_ADC2,
        17: `DAC 1; ${S2_ADC2}.`,
        18: 'Drives the on-board RGB LED.',
        19: 'Native USB D-.',
        20: 'Native USB D+.',
        39: 'Default JTAG pin.',
        40: 'Default JTAG pin.',
        41: 'Default JTAG pin.',
        42: 'Default JTAG pin.',
        43: 'UART0 TX, used by the USB bridge.',
        44: 'UART0 RX, used by the USB bridge.',
        45: 'Strapping pin that sets the flash voltage.',
        46: 'Strapping pin; input-only with no internal pull resistor.',
      },
      boardReservedOrNotExposed: {
        26: 'Module flash and PSRAM.',
        27: 'Module flash and PSRAM.',
        28: 'Module flash and PSRAM.',
        29: 'Module flash and PSRAM.',
        30: 'Module flash and PSRAM.',
        31: 'Module flash and PSRAM.',
        32: 'Module flash and PSRAM.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 33, sckBclk: 34, sdDout: 35 },
      fastLedData: { recommendedDefault: 21, commonAlternatives: [16, 17, 38] },
    },
    pinAnchors: S2_DEVKITC_PIN_ANCHORS,
    pins: S2_DEVKITC_PINS,
  },
  {
    id: 'esp32-c6-devkitm-1',
    label: 'Espressif ESP32-C6-DevKitM-1',
    manufacturer: 'Espressif',
    model: 'ESP32-C6-DevKitM-1',
    revision: 'ESP32-C6-MINI-1 module (ESP32-C6FH4, 4 MB flash)',
    targetFamilies: ['esp32-c6'],
    compatibleFqbns: ['esp32:esp32:esp32c6'],
    dimensionsMm: { width: 25.4, height: 48.26 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-C6-MINI-1',
    previewSvg: boardSvg('ESP32-C6-DevKitM-1', '#58d68d', 'USB-C', 'Manufacturer verified'),
    notes: [
      'GPIO8 drives the on-board RGB LED and is a strapping pin.',
      'The left USB-C port goes through a USB-UART bridge and is the upload port; the right one is native USB on GPIO12 and GPIO13.',
      'Power it from one source only: USB, the 5V pin, or 3V3. Remove the J5 jumper before feeding 3V3.',
    ],
    caveats: [],
    sourceSummary: "Espressif's ESP32-C6-DevKitM-1 user guide header tables, and the core's esp32c6 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 2, 3, 6, 7, 14],
      useWithCaution: {
        4: 'Strapping pin; JTAG.',
        5: 'Strapping pin; JTAG.',
        8: 'Strapping pin; drives the on-board RGB LED.',
        9: 'Strapping pin and the BOOT button.',
        12: 'Native USB D-.',
        13: 'Native USB D+.',
        15: 'Strapping pin.',
        16: 'UART0 TX, used by the USB bridge.',
        17: 'UART0 RX, used by the USB bridge.',
        18: 'SPI SS.',
        19: 'SPI MOSI.',
        20: 'SPI MISO.',
        21: 'SPI SCK.',
        22: 'Default I2C SCL.',
        23: 'Default I2C SDA.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      inmp441: { wsLrclk: 7, sckBclk: 6, sdDout: 2 },
      fastLedData: { recommendedDefault: 14, commonAlternatives: [0, 1, 3] },
    },
    pinAnchors: C6_DEVKITM_PIN_ANCHORS,
    pins: C6_DEVKITM_PINS,
  },
  {
    id: 'esp32-h2-devkitm-1',
    label: 'Espressif ESP32-H2-DevKitM-1',
    manufacturer: 'Espressif',
    model: 'ESP32-H2-DevKitM-1',
    revision: 'ESP32-H2-MINI-1 module (ESP32-H2FH4, 4 MB flash), 32 kHz crystal fitted',
    targetFamilies: ['esp32-h2'],
    compatibleFqbns: ['esp32:esp32:esp32h2'],
    dimensionsMm: { width: 25.4, height: 48.26 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-H2-MINI-1',
    previewSvg: boardSvg('ESP32-H2-DevKitM-1', '#58d68d', 'USB-C', 'Manufacturer verified'),
    notes: [
      'The ESP32-H2 has Bluetooth LE and 802.15.4 (Thread, Zigbee) but no Wi-Fi.',
      'GPIO8 drives the on-board RGB LED and is a strapping pin.',
      'The left USB-C port goes through a USB-UART bridge and is the upload port; the right one is native USB on GPIO26 and GPIO27.',
      'Power it from one source only: USB, the 5V pin, or 3V3. Remove the J5 jumper before feeding 3V3.',
    ],
    caveats: [],
    sourceSummary: "Espressif's ESP32-H2-DevKitM-1 user guide header tables, and the core's esp32h2 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 10, 11],
      useWithCaution: {
        2: 'Default JTAG pin.',
        3: 'Default JTAG pin.',
        4: 'Default JTAG pin.',
        5: 'Default JTAG pin.',
        8: 'Strapping pin; drives the on-board RGB LED.',
        9: 'Strapping pin and the BOOT button.',
        12: 'Default I2C SDA.',
        13: '32 kHz crystal on current boards.',
        14: '32 kHz crystal on current boards.',
        22: 'Default I2C SCL.',
        23: 'UART0 RX, used by the USB bridge.',
        24: 'UART0 TX, used by the USB bridge.',
        25: 'Strapping pin; must not float at reset.',
        26: 'Native USB D-.',
        27: 'Native USB D+.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 10, commonAlternatives: [11, 0, 1] },
    },
    pinAnchors: H2_DEVKITM_PIN_ANCHORS,
    pins: H2_DEVKITM_PINS,
  },
  {
    id: 'adafruit-feather-esp32-s2',
    label: 'Adafruit Feather ESP32-S2',
    manufacturer: 'Adafruit',
    model: 'ESP32-S2 Feather',
    revision: 'PID 5000, or 5303 with a BME280 (Rev C)',
    targetFamilies: ['esp32-s2'],
    compatibleFqbns: ['esp32:esp32:adafruit_feather_esp32s2'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-S2-MINI-1',
    previewSvg: boardSvg('Feather ESP32-S2', '#c9a0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed names are aliases: Studio builds with GPIO numbering, so A0 is GPIO18 and D5 is GPIO5.',
      'GPIO33 drives the on-board NeoPixel and GPIO21 powers it; GPIO7 powers the STEMMA QT port and the I2C pull-ups.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [
      "The board picture's headers are correct, but its component side is simplified: it leaves out the STEMMA QT connector and places the buttons and battery jack loosely.",
    ],
    sourceSummary: "Adafruit's ESP32-S2 Feather learn-guide pinout, its Rev C PCB files, and the core's adafruit_feather_esp32s2 variant.",
    pinSafety: {
      safeGeneralPurpose: [5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 35, 36, 37, 38, 39],
      useWithCaution: {
        3: 'Default I2C SDA and STEMMA QT, with a 5 kΩ pull-up.',
        4: 'Default I2C SCL and STEMMA QT, with a 5 kΩ pull-up.',
        13: 'Also drives the red LED.',
        43: 'Debug UART TX.',
      },
      boardReservedOrNotExposed: {
        0: 'The BOOT button.',
        7: 'Switches STEMMA QT and I2C pull-up power.',
        19: 'Native USB D-.',
        20: 'Native USB D+.',
        21: 'Switches NeoPixel power.',
        33: 'On-board NeoPixel data.',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 10, sckBclk: 11, sdDout: 12 },
      fastLedData: { recommendedDefault: 5, commonAlternatives: [6, 9, 8] },
    },
    pinAnchors: FEATHER_S2_PIN_ANCHORS,
    pins: FEATHER_S2_PINS,
  },
  {
    id: 'adafruit-qt-py-esp32-s2',
    label: 'Adafruit QT Py ESP32-S2',
    manufacturer: 'Adafruit',
    model: 'QT Py ESP32-S2 (PID 5325)',
    revision: 'Rev C, 4 MB flash, 2 MB PSRAM',
    targetFamilies: ['esp32-s2'],
    compatibleFqbns: ['esp32:esp32:adafruit_qtpy_esp32s2'],
    // Adafruit's figures, USB connector included.
    dimensionsMm: { width: 17.9, height: 21.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-S2',
    previewSvg: boardSvg('QT Py ESP32-S2', '#c9a0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Printed names are aliases: Studio builds with GPIO numbering, so A0 is GPIO18 and TX is GPIO5.',
      'The STEMMA QT port is a second I2C bus (Wire1) on GPIO41 and GPIO40, not on the castellated pads.',
      'GPIO39 drives the on-board NeoPixel and GPIO38 powers it.',
      'The battery pads are on the underside and are not drawn.',
    ],
    caveats: [
      "The board picture's pads are correct, but it draws the chip and crystal on the top; the real board carries them underneath.",
    ],
    sourceSummary: "Adafruit's QT Py ESP32-S2 learn-guide pinout, its Rev C PCB files, and the core's adafruit_qtpy_esp32s2 variant.",
    pinSafety: {
      safeGeneralPurpose: [5, 8, 9, 16, 35, 36, 37],
      useWithCaution: {
        6: 'Default I2C SCL; no pull-up fitted.',
        7: 'Default I2C SDA; no pull-up fitted.',
        17: 'DAC 1; ADC2.',
        18: 'DAC 2; ADC2.',
      },
      boardReservedOrNotExposed: {
        0: 'The BOOT button.',
        19: 'Native USB D-.',
        20: 'Native USB D+.',
        38: 'Switches NeoPixel power.',
        39: 'On-board NeoPixel data.',
        40: 'STEMMA QT SCL (Wire1).',
        41: 'STEMMA QT SDA (Wire1).',
      },
    },
    peripheralPins: {
      inmp441: { wsLrclk: 35, sckBclk: 36, sdDout: 37 },
      fastLedData: { recommendedDefault: 8, commonAlternatives: [9, 17, 5] },
    },
    pinAnchors: QT_PY_S2_PIN_ANCHORS,
    pins: QT_PY_S2_PINS,
  },
  {
    id: 'esp8266-adafruit-feather-huzzah',
    label: 'Adafruit Feather HUZZAH ESP8266',
    manufacturer: 'Adafruit',
    model: 'Feather HUZZAH ESP8266 (PID 2821)',
    revision: 'Rev G',
    targetFamilies: ['esp8266'],
    compatibleFqbns: ['esp8266:esp8266:huzzah'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP8266MOD',
    previewSvg: boardSvg('Feather HUZZAH', '#c9a0ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers are GPIO numbers. A0 reads 0 to 1.0 V.',
      'GPIO6 to GPIO11 belong to the module flash and are not on the headers.',
      'Each pin is rated 12 mA. Signals are 3.3 V.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Adafruit's Feather HUZZAH ESP8266 learn-guide pinout and Rev G PCB files, and the core's adafruit variant.",
    pinSafety: {
      safeGeneralPurpose: [4, 5, 12, 13, 14],
      useWithCaution: {
        0: 'Boot-strapping pin: low at power-up enters the bootloader; drives the red LED.',
        1: 'Serial TX, shared with the USB bridge.',
        2: 'Boot-strapping pin, pulled high; drives the blue LED.',
        3: 'Serial RX, shared with the USB bridge.',
        15: 'Boot-strapping pin, pulled low.',
        16: 'Deep-sleep wake; no interrupt or PWM.',
      },
      boardReservedOrNotExposed: {
        6: 'Module SPI flash.',
        7: 'Module SPI flash.',
        8: 'Module SPI flash.',
        9: 'Module SPI flash.',
        10: 'Module SPI flash.',
        11: 'Module SPI flash.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 14, commonAlternatives: [12, 13, 5] },
    },
    pinAnchors: HUZZAH_PIN_ANCHORS,
    pins: HUZZAH_PINS,
  },
  {
    id: 'lolin-s2-mini',
    label: 'LOLIN S2 Mini',
    manufacturer: 'WEMOS / LOLIN',
    model: 'S2 Mini',
    revision: 'V1.0.0, ESP32-S2FN4R2 (4 MB flash, 2 MB PSRAM)',
    targetFamilies: ['esp32-s2'],
    compatibleFqbns: ['esp32:esp32:lolin_s2_mini'],
    // LOLIN's figures: 34.3 mm along the rails, 25.4 mm across them.
    dimensionsMm: { width: 25.4, height: 34.3 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP32-S2FN4R2',
    previewSvg: boardSvg('LOLIN S2 Mini', '#8ad0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Pins are GPIO numbers, as printed on the board.',
      'Each side has two columns of eight pads; the inner columns sit 2.54 mm in from the outer ones.',
      'Early boards print 12 and 13 swapped: the outer-left pad is GPIO12 whatever its label says.',
      'GPIO0 is the BOOT button and GPIO19/GPIO20 carry native USB; none of the three is on a header.',
    ],
    caveats: [],
    sourceSummary: "LOLIN's S2 Mini V1.0.0 page, pinout and schematic, and the core's lolin_s2_mini variant.",
    pinSafety: {
      safeGeneralPurpose: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 21, 34, 36, 38],
      useWithCaution: {
        11: S2_ADC2,
        12: S2_ADC2,
        13: S2_ADC2,
        14: S2_ADC2,
        15: 'Drives the blue LED.',
        17: `DAC 1; ${S2_ADC2}.`,
        18: `DAC 2; ${S2_ADC2}.`,
        33: 'Default I2C SDA.',
        35: 'Default I2C SCL.',
        37: 'Serial RX.',
        39: 'Serial TX; default JTAG pin.',
        40: 'Default JTAG pin.',
      },
      boardReservedOrNotExposed: {
        0: 'The BOOT button.',
        19: 'Native USB D-.',
        20: 'Native USB D+.',
        26: 'In-package flash and PSRAM.',
        27: 'In-package flash and PSRAM.',
        28: 'In-package flash and PSRAM.',
        29: 'In-package flash and PSRAM.',
        30: 'In-package flash and PSRAM.',
        31: 'In-package flash and PSRAM.',
        32: 'In-package flash and PSRAM.',
        45: 'Strapping pin; not on a header.',
        46: 'Strapping pin; not on a header.',
      },
    },
    peripheralPins: {
      max98357: { bclk: 17, lrc: 18, din: 16 },
      fastLedData: { recommendedDefault: 21, commonAlternatives: [16, 34, 36] },
    },
    pinAnchors: S2_MINI_PIN_ANCHORS,
    pins: S2_MINI_PINS,
  },
  {
    id: 'esp8266-wemos-d1-r2',
    label: 'WEMOS D1 R2',
    manufacturer: 'WEMOS',
    model: 'D1 R2 (Uno-style labels)',
    revision: 'ESP-12 module, CH340 USB bridge',
    targetFamilies: ['esp8266'],
    compatibleFqbns: ['esp8266:esp8266:d1', 'esp8266:esp8266:d1_mini'],
    dimensionsMm: { width: 53.4, height: 68.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ESP-12E',
    previewSvg: boardSvg('WEMOS D1 R2', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Studio builds with GPIO numbering. The printed D numbers follow the Uno, and several share a GPIO: D5 and D13 are both GPIO14.',
      'A1 to A5, AREF and NC are not connected; A0 is the only analog input.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [
      'This is the board with Uno-style labels (D0/RX to D15). The black V2.x board labels its headers D0 to D8 in the D1 Mini manner and puts different GPIOs at some positions; check the silkscreen.',
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "The ESP8266 core's d1 variant, a D1 R2 clone schematic with the same nets, and WEMOS's published D1 R2 figures.",
    pinSafety: {
      safeGeneralPurpose: [4, 5, 12, 13, 14],
      useWithCaution: {
        0: 'Boot-strapping pin, pulled high: low at reset enters the bootloader.',
        1: 'Serial TX, shared with the USB bridge.',
        2: 'Boot-strapping pin, pulled high; drives the on-board LED.',
        3: 'Serial RX, shared with the USB bridge.',
        15: 'Boot-strapping pin, pulled low.',
        16: 'Deep-sleep wake; no interrupt or PWM.',
      },
      boardReservedOrNotExposed: {
        6: 'Module SPI flash.',
        7: 'Module SPI flash.',
        8: 'Module SPI flash.',
        9: 'Module SPI flash.',
        10: 'Module SPI flash.',
        11: 'Module SPI flash.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 14, commonAlternatives: [12, 13, 4] },
    },
    pinAnchors: D1_R2_PIN_ANCHORS,
    pins: D1_R2_PINS,
  },
  {
    id: 'arduino-nano-every',
    label: 'Arduino Nano Every',
    manufacturer: 'Arduino',
    model: 'Nano Every (ABX00028)',
    revision: 'ATmega4809 with a SAMD11 USB bridge',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:megaavr:nona4809'],
    dimensionsMm: { width: 18, height: 45 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATMEGA4809',
    previewSvg: boardSvg('Arduino Nano Every', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA, 40 mA at most.',
      'The I2C bus is core pins 22 and 23 on the A4 and A5 pads; A4 and A5 as analog inputs are pins 18 and 19.',
      'A6 and A7 work as digital pins too, unlike on the classic Nano.',
      'Power it through USB or VIN (7 to 21 V).',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Arduino's ABX00028 datasheet and full pinout, and the megaAVR core's nona4809 variant.",
    pinSafety: {
      safeGeneralPurpose: [2, 4, 5, 6, 7, 9, 10, 14, 15, 16, 17],
      useWithCaution: {
        0: 'Serial1 RX.',
        1: 'Serial1 TX.',
        8: 'SPI SS.',
        11: 'SPI MOSI.',
        12: 'SPI MISO.',
        13: 'SPI SCK; drives the on-board L LED.',
        22: 'Default I2C SDA.',
        23: 'Default I2C SCL.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 9, 10] },
    },
    pinAnchors: NANO_PIN_ANCHORS,
    pins: withAliases(NANO_EVERY_PINS, { 22: [18], 23: [19] }),
  },
  {
    id: 'arduino-nano-33-iot',
    label: 'Arduino Nano 33 IoT',
    manufacturer: 'Arduino',
    model: 'Nano 33 IoT (ABX00027)',
    revision: 'SAMD21G18A with a NINA-W102 radio',
    targetFamilies: ['samd'],
    compatibleFqbns: ['arduino:samd:nano_33_iot'],
    dimensionsMm: { width: 18, height: 45 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'SAMD21G18A',
    previewSvg: boardSvg('Arduino Nano 33 IoT', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant. Each pin is rated 7 mA.',
      'The 5V pin carries nothing unless the SJ1 solder bridge is closed; power the board through USB or VIN.',
      'A4 and A5 carry I2C with on-board pull-ups; Arduino advises against using them as analog inputs.',
      'A 3.3 V data line is marginal for 5 V LEDs: fit a level shifter.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Arduino's ABX00027 datasheet and full pinout, and the SAMD core's nano_33_iot variant.",
    pinSafety: {
      safeGeneralPurpose: [2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 16, 17, 20, 21],
      useWithCaution: {
        0: 'Serial1 RX.',
        1: 'Serial1 TX.',
        11: 'SPI MOSI.',
        12: 'SPI MISO.',
        13: 'SPI SCK; drives the on-board L LED.',
        14: 'DAC output.',
        18: 'Default I2C SDA, with an on-board pull-up.',
        19: 'Default I2C SCL, with an on-board pull-up.',
      },
      boardReservedOrNotExposed: {},
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 9, 10] },
    },
    pinAnchors: NANO_PIN_ANCHORS,
    pins: NANO_33_IOT_PINS,
  },
  {
    id: 'arduino-zero',
    label: 'Arduino Zero',
    manufacturer: 'Arduino',
    model: 'Zero (ABX00003)',
    revision: 'ATSAMD21G18A with an EDBG debugger',
    targetFamilies: ['samd'],
    compatibleFqbns: ['arduino:samd:arduino_zero_native'],
    dimensionsMm: { width: 53.3, height: 68.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATSAMD21G18A',
    previewSvg: boardSvg('Arduino Zero', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant. Each pin is rated 7 mA.',
      'SDA and SCL beside AREF are their own pins, 20 and 21; A4 and A5 are plain analog pins.',
      'SPI is on the ICSP header only, not on D10-D13.',
      "FastLED's pin table for this board swaps D0/D1 and D2/D4; use D5-D9 for LED data.",
      'Power it through either USB port, the barrel jack or VIN (7 to 12 V recommended).',
    ],
    caveats: [
      'The board picture shows one USB-C socket; the real board has two Micro-USB sockets, Programming and Native, on that edge.',
    ],
    sourceSummary: "Arduino's ABX00003 product page and full pinout, and the SAMD core's arduino_zero variant.",
    pinSafety: {
      safeGeneralPurpose: [3, 5, 6, 7, 8, 9, 10, 11, 12, 15, 16, 17, 18, 19],
      useWithCaution: {
        0: "Serial1 RX; FastLED's pin table maps it differently.",
        1: "Serial1 TX; FastLED's pin table maps it differently.",
        2: "FastLED's pin table maps it differently.",
        4: "FastLED's pin table maps it differently.",
        13: 'Drives the on-board L LED.',
        14: '10-bit DAC output.',
        20: 'Default I2C SDA.',
        21: 'Default I2C SCL.',
      },
      boardReservedOrNotExposed: {
        22: 'ICSP SPI MISO.',
        23: 'ICSP SPI MOSI.',
        24: 'ICSP SPI SCK.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 7, 8, 9] },
    },
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: ZERO_PINS,
  },
  {
    id: 'adafruit-feather-m0-express',
    label: 'Adafruit Feather M0 Express',
    manufacturer: 'Adafruit',
    model: 'Feather M0 Express (PID 3403)',
    revision: 'ATSAMD21G18, 2 MB SPI flash',
    targetFamilies: ['samd'],
    compatibleFqbns: ['adafruit:samd:adafruit_feather_m0_express'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATSAMD21G18A',
    previewSvg: boardSvg('Feather M0 Express', '#c9a0ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers: A0 is 14, SDA is 26 and SCL is 27.',
      'Pin 8 drives the on-board NeoPixel; pins 2-4 and 38 run the SPI flash. None is on a header.',
      "FastLED's own pin table for this board is wrong for pins 0, 1 and 26-30; use D5, D6 or D10-D12 for LED data.",
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Adafruit's Feather M0 Express learn-guide pinout and PCB files, and the Adafruit SAMD core's feather_m0_express variant.",
    pinSafety: {
      safeGeneralPurpose: [5, 6, 10, 11, 12, 15, 16, 17, 18, 19],
      useWithCaution: {
        0: 'Serial1 RX.',
        1: 'Serial1 TX.',
        9: 'Also reads the battery through a divider.',
        13: 'Drives the red LED.',
        14: 'True DAC output.',
        26: 'Default I2C SDA; no pull-up fitted.',
        27: 'Default I2C SCL; no pull-up fitted.',
        28: 'SPI MISO.',
        29: 'SPI MOSI.',
        30: 'SPI SCK.',
      },
      boardReservedOrNotExposed: {
        2: 'SPI flash.',
        3: 'SPI flash.',
        4: 'SPI flash.',
        8: 'On-board NeoPixel data.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 5, commonAlternatives: [6, 10, 11, 12] },
    },
    pinAnchors: FEATHER_M0_PIN_ANCHORS,
    pins: FEATHER_M0_PINS,
  },
  {
    id: 'adafruit-feather-m4-express',
    label: 'Adafruit Feather M4 Express',
    manufacturer: 'Adafruit',
    model: 'Feather M4 Express (PID 3857)',
    revision: 'ATSAMD51J19, 2 MB QSPI flash',
    targetFamilies: ['samd'],
    compatibleFqbns: ['adafruit:samd:adafruit_feather_m4'],
    // Feather specification: 0.9 by 2.0 inches.
    dimensionsMm: { width: 22.86, height: 50.8 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATSAMD51J19A',
    previewSvg: boardSvg('Feather M4 Express', '#c9a0ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers: A0 is 14, SDA is 21 and SCL is 22. There is no D2, D3 or D7.',
      'Pin 8 drives the on-board NeoPixel and pin 20 (A6) reads the battery; neither is on a header.',
      'Signals are 3.3 V and are not 5 V tolerant.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Adafruit's Feather M4 Express learn-guide pinout and PCB files, and the Adafruit SAMD core's feather_m4 variant.",
    pinSafety: {
      safeGeneralPurpose: [4, 5, 6, 9, 10, 11, 12, 16, 17, 18, 19],
      useWithCaution: {
        0: 'Serial1 RX.',
        1: 'Serial1 TX.',
        13: 'Drives the red LED.',
        14: 'DAC0 output.',
        15: 'DAC1 output.',
        21: 'Default I2C SDA; no pull-up fitted.',
        22: 'Default I2C SCL; no pull-up fitted.',
        23: 'SPI MISO.',
        24: 'SPI MOSI.',
        25: 'SPI SCK.',
      },
      boardReservedOrNotExposed: {
        8: 'On-board NeoPixel data.',
        20: 'Battery divider (A6).',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 5, commonAlternatives: [6, 9, 10, 11] },
    },
    pinAnchors: FEATHER_M4_PIN_ANCHORS,
    pins: FEATHER_M4_PINS,
  },
  {
    id: 'adafruit-qt-py-m0',
    label: 'Adafruit QT Py SAMD21',
    manufacturer: 'Adafruit',
    model: 'QT Py SAMD21 (PID 4600)',
    revision: 'ATSAMD21E18',
    targetFamilies: ['samd'],
    compatibleFqbns: ['adafruit:samd:adafruit_qtpy_m0'],
    dimensionsMm: { width: 17.78, height: 20.7 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATSAMD21E18A',
    previewSvg: boardSvg('QT Py SAMD21', '#c9a0ff', 'USB-C', 'Manufacturer verified'),
    notes: [
      'Arduino pin numbers: A0 is pin 0, SDA is 4 and SCL is 5.',
      'Pin 11 drives the on-board NeoPixel and pin 12 powers it; neither is on a pad.',
      'Signals are 3.3 V.',
    ],
    caveats: [],
    sourceSummary: "Adafruit's QT Py learn-guide pinout and PCB files, and the Adafruit SAMD core's qtpy_m0 variant.",
    pinSafety: {
      safeGeneralPurpose: [0, 1, 2, 3],
      useWithCaution: {
        4: 'Default I2C SDA, shared with STEMMA QT.',
        5: 'Default I2C SCL, shared with STEMMA QT.',
        6: 'Serial1 TX.',
        7: 'Serial1 RX.',
        8: 'SPI SCK.',
        9: 'SPI MISO.',
        10: 'SPI MOSI.',
      },
      boardReservedOrNotExposed: {
        11: 'On-board NeoPixel data.',
        12: 'Switches NeoPixel power.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 3, commonAlternatives: [2, 1, 0] },
    },
    pinAnchors: QT_PY_M0_PIN_ANCHORS,
    pins: QT_PY_M0_PINS,
  },
  {
    id: 'adafruit-grand-central-m4',
    label: 'Adafruit Grand Central M4 Express',
    manufacturer: 'Adafruit',
    model: 'Grand Central M4 Express (PID 4064)',
    revision: 'ATSAMD51P20, 8 MB QSPI flash, microSD',
    targetFamilies: ['samd'],
    compatibleFqbns: ['adafruit:samd:adafruit_grandcentral_m4'],
    dimensionsMm: { width: 53.3, height: 101.5 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATSAMD51P20A',
    previewSvg: boardSvg('Grand Central M4', '#c9a0ff', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 3.3 V and are not 5 V tolerant, unlike the Mega it is shaped like.',
      'Arduino numbers differ from the Mega: A0-A7 are pins 67-74 and A8-A15 are pins 54-61.',
      'The NeoPixel (pin 88), the microSD card (pins 80-83) and the QSPI flash are wired on the board and not on the headers.',
      'Power it through USB, the barrel jack (6 to 12 V) or VIN.',
    ],
    caveats: [
      "The order of the power header's last two pads (NC, then IOREF) is read from Adafruit's photograph.",
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Adafruit's Grand Central M4 learn-guide pinout, SPI header pinout and photograph, and the Adafruit SAMD core's grand_central_m4 variant.",
    pinSafety: {
      safeGeneralPurpose: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 22, 23, 44, 45, 46, 47, 48, 49],
      useWithCaution: {
        0: 'Serial1 RX.',
        1: 'Serial1 TX.',
        13: 'Drives the on-board L LED.',
        14: 'Serial4 TX; I2S SCK.',
        15: 'Serial4 RX; I2S MCK.',
        16: 'Serial3 TX.',
        17: 'Serial3 RX.',
        18: 'Serial2 TX.',
        19: 'Serial2 RX.',
        20: 'Default I2C SDA; no pull-up fitted.',
        21: 'Default I2C SCL; no pull-up fitted.',
        24: 'Second I2C bus SCL.',
        25: 'Second I2C bus SDA.',
        50: 'SPI MISO.',
        51: 'SPI MOSI.',
        52: 'SPI SCK.',
        53: 'SPI SS.',
        67: 'DAC0 output.',
        68: 'DAC1 output.',
      },
      boardReservedOrNotExposed: {
        80: 'microSD card MISO.',
        81: 'microSD card SCK.',
        82: 'microSD card MOSI.',
        83: 'microSD card select.',
        88: 'On-board NeoPixel data.',
      },
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [4, 5, 7, 8, 9] },
    },
    pinAnchors: [...MEGA_PIN_ANCHORS, ...GRAND_CENTRAL_ICSP_ANCHORS],
    pins: [...withAliases(GRAND_CENTRAL_PINS, { 20: [62], 21: [63] }), ...GRAND_CENTRAL_ICSP_PINS],
  },
  {
    id: 'arduino-leonardo',
    label: 'Arduino Leonardo',
    manufacturer: 'Arduino',
    model: 'Leonardo (A000057)',
    revision: 'Rev3, ATmega32U4',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:leonardo'],
    dimensionsMm: { width: 53.3, height: 68.6 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega32U4',
    previewSvg: boardSvg('Arduino Leonardo', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'Unlike the Uno, I2C is D2 and D3 (repeated beside AREF), A0-A5 are pins 18-23, and SPI is on the ICSP header only.',
      'D0 and D1 are Serial1; the USB serial is the chip\'s own USB.',
      'Power it through USB, the barrel jack or VIN (7 to 12 V).',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Arduino's A000057 datasheet, full pinout and reference design, and the AVR core's leonardo variant.",
    pinSafety: ATMEGA32U4_PIN_SAFETY,
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 7, 9, 10] },
    },
    pinAnchors: UNO_R3_PIN_ANCHORS,
    pins: withAliases(LEONARDO_PINS, ATMEGA32U4_ANALOG_ALIASES),
  },
  {
    id: 'arduino-micro',
    label: 'Arduino Micro',
    manufacturer: 'Arduino',
    model: 'Micro (A000053)',
    revision: 'ATmega32U4',
    targetFamilies: ['avr'],
    compatibleFqbns: ['arduino:avr:micro'],
    dimensionsMm: { width: 17.78, height: 48.26 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega32U4',
    previewSvg: boardSvg('Arduino Micro', '#4fc3c8', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. Each pin is rated 20 mA.',
      'I2C is D2 and D3, A0-A5 are pins 18-23, and SPI is D14-D16 on the far end of the headers.',
      'D0 and D1 are Serial1; the USB serial is the chip\'s own USB.',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "Arduino's A000053 datasheet, pinout and reference design, and the AVR core's micro variant.",
    pinSafety: ATMEGA32U4_PIN_SAFETY,
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 7, 9, 10] },
    },
    pinAnchors: MICRO_PIN_ANCHORS,
    pins: withAliases(MICRO_PINS, ATMEGA32U4_ANALOG_ALIASES),
  },
  {
    id: 'sparkfun-pro-micro-5v',
    label: 'SparkFun Pro Micro 5V',
    manufacturer: 'SparkFun',
    model: 'Pro Micro 5V/16MHz (DEV-12640)',
    revision: 'ATmega32U4 at 16 MHz',
    targetFamilies: ['avr'],
    compatibleFqbns: ['SparkFun:avr:promicro'],
    dimensionsMm: { width: 17.78, height: 33.02 },
    confidence: 'manufacturer-verified',
    moduleSilk: 'ATmega32U4',
    previewSvg: boardSvg('Pro Micro 5V', '#e7473c', 'USB', 'Manufacturer verified'),
    notes: [
      'Signals are 5 V. I2C is D2 and D3, A0-A3 are pins 18-21, and SPI is D14-D16.',
      'D11-D13, A4, A5 and the on-board LEDs are not broken out.',
      'Studio builds it for the 16 MHz part; the 3.3 V, 8 MHz Pro Micro is a different board.',
      'Power it through USB or RAW (6 to 12 V).',
    ],
    caveats: [
      'The board picture shows USB-C; the real board has a Micro-USB socket in the same place.',
    ],
    sourceSummary: "SparkFun's Pro Micro hookup guide, graphical datasheet and PCB files, and SparkFun's promicro variant.",
    pinSafety: {
      ...ATMEGA32U4_PIN_SAFETY,
      safeGeneralPurpose: [4, 5, 6, 7, 8, 9, 10, 18, 19, 20, 21],
    },
    peripheralPins: {
      fastLedData: { recommendedDefault: 6, commonAlternatives: [5, 7, 9, 10] },
    },
    pinAnchors: PRO_MICRO_PIN_ANCHORS,
    pins: withAliases(PRO_MICRO_PINS, ATMEGA32U4_ANALOG_ALIASES),
  },
]

/**
 * The authored profiles with imported capability data merged on.
 *
 * The authored side wins for anything it declares: its pin maps and anchors are
 * hand-checked, test-covered, and for several boards confirmed against a board
 * in hand, so the import adds capability data rather than overwriting geometry.
 * Capability data for an id with no authored profile is ignored — a render and
 * a pin-safety list are not enough to build a usable profile without the pin
 * map, so those boards wait until one is authored.
 */
/**
 * Curated peripheral pinouts that land on the board's own I2C bus, dropped.
 *
 * The importer already keeps the curated set disjoint — it prefers the
 * microphone and discards an amplifier or LED default that overlaps it — but
 * it cannot see `BOARD_I2C_DEFAULTS`, which lives here rather than in the
 * board manifests. So a trio could be curated onto SDA or SCL, and the
 * generic 38-pin DevKit's was: MAX98357 DIN on GPIO 22, which is that board's
 * SCL. Fine alone, and refused by pin validation the moment any I2C part is
 * present — an OLED, or the DS3231 the app also ships.
 *
 * Dropping the whole entry rather than moving one pin is the same answer the
 * importer gives for the microphone overlap, and it is the right one: with no
 * curated pinout, `PART_PIN_PLANS.Amplifier` falls through to three plain
 * digital lines from the pool, which its own comment already calls the honest
 * request. ESP32 I2S routes through the GPIO matrix, so a curated trio is a
 * tidy suggestion, never a hardware constraint.
 *
 * The amplifier only, because that is where the importer's own precedence
 * already puts the cost: it prefers the microphone and discards whatever
 * overlaps it. Treating the board's bus as claimed *before* the amplifier
 * extends that same order by one claim rather than inventing a new policy —
 * and a curated microphone stays curated, since a board with no I2C part on it
 * has nothing to collide with.
 */
function withoutI2cBusCollisions(
  profileId: string,
  pins: BoardPeripheralPins | undefined,
): BoardPeripheralPins | undefined {
  if (!pins) return pins
  const bus = boardI2cDefault(profileId)
  if (!bus) return pins
  const busPins = new Set([bus.sda.arduinoPin, bus.scl.arduinoPin])
  const collides = (entry: Record<string, number> | undefined) =>
    !!entry && Object.values(entry).some((pin) => busPins.has(pin))
  if (!collides(pins.max98357)) return pins
  const kept = { ...pins }
  delete kept.max98357
  return kept
}

const MERGED_AUTHORED: PhysicalBoardProfile[] = AUTHORED_PROFILES.map((profile) => {
  const imported: BoardCapabilityData | undefined = BOARD_CAPABILITY_DATA[profile.id]
  const authored = boardPinSafetyOverride(profile.id)
  if (!imported && !authored) return profile
  return {
    ...profile,
    processor: profile.processor ?? imported?.processor,
    memory: profile.memory ?? imported?.memory,
    internalRamBudgetBytes: profile.internalRamBudgetBytes
      ?? authored?.internalRamBudgetBytes ?? imported?.internalRamBudgetBytes,
    pinSafety: profile.pinSafety ?? authored?.pinSafety ?? imported?.pinSafety,
    peripheralPins: withoutI2cBusCollisions(profile.id, profile.peripheralPins ?? imported?.peripheralPins),
    render: profile.render ?? imported?.render,
    safetyNotes: profile.safetyNotes ?? authored?.safetyNotes ?? imported?.safetyNotes,
  }
})

/**
 * Generated profiles for boards nobody has authored a profile for, appended
 * after the authored ones so an authored profile always wins on id collision.
 *
 * `targetFamilies` is derived here rather than in the generator so it stays in
 * lockstep with every other consumer of `targetFamilyFromFqbn`, and the preview
 * SVG is the same placeholder the authored profiles use — the imported render
 * is a separate, richer asset shown by the pinout view. Sparse source pin maps
 * remain sparse: unresolved labels have no GPIO number and stay neutral.
 */
const IMPORTED_PROFILES: PhysicalBoardProfile[] = GENERATED_BOARD_PROFILES
  .filter((generated) => !AUTHORED_PROFILES.some((p) => p.id === generated.id))
  .map((generated) => {
    const families = [...new Set(generated.compatibleFqbns.map(targetFamilyFromFqbn))]
    const capability: BoardCapabilityData = BOARD_CAPABILITY_DATA[generated.id] ?? {}
    const authored = boardPinSafetyOverride(generated.id)
    return {
      ...generated,
      targetFamilies: families,
      // Imported maps have not been checked against a board in hand, and the
      // caveat the generator attaches says so.
      confidence: 'visual-match-only' as BoardProfileConfidence,
      previewSvg: boardSvg(generated.label, '#7aa2ff', 'USB', 'Imported'),
      pinAnchors: generated.pinAnchors as PhysicalBoardPinAnchor[],
      pins: generated.pins as PhysicalBoardPinProfile[],
      processor: capability.processor,
      memory: capability.memory,
      internalRamBudgetBytes: authored?.internalRamBudgetBytes ?? capability.internalRamBudgetBytes,
      pinSafety: authored?.pinSafety ?? capability.pinSafety,
      peripheralPins: withoutI2cBusCollisions(generated.id, capability.peripheralPins),
      render: capability.render,
      safetyNotes: authored?.safetyNotes ?? capability.safetyNotes,
    }
  })

/** Imported board ids that have no profile at all — no authored map, no usable generated one. */
export const UNMAPPED_CAPABILITY_IDS: string[] = Object.keys(BOARD_CAPABILITY_DATA)
  .filter((id) => !AUTHORED_PROFILES.some((p) => p.id === id))
  .filter((id) => !IMPORTED_PROFILES.some((p) => p.id === id))
  .sort()

export const BOARD_PROFILES: PhysicalBoardProfile[] = [...MERGED_AUTHORED, ...IMPORTED_PROFILES]

export interface BoardProfileFamily {
  id: string
  label: string
}

const BOARD_PROFILE_FAMILY_DEFINITIONS: readonly BoardProfileFamily[] = [
  { id: 'esp32', label: 'ESP32' },
  { id: 'esp32-s2', label: 'ESP32-S2' },
  { id: 'esp32-s3', label: 'ESP32-S3' },
  { id: 'esp32-c3', label: 'ESP32-C3' },
  { id: 'esp32-c6', label: 'ESP32-C6' },
  { id: 'esp32-h2', label: 'ESP32-H2' },
  { id: 'esp8266', label: 'ESP8266' },
  { id: 'teensy', label: 'Teensy' },
  { id: 'rp', label: 'RP2040 / RP2350' },
  { id: 'samd', label: 'SAMD' },
  { id: 'stm32', label: 'STM32' },
  { id: 'avr', label: 'Arduino AVR / megaAVR' },
  { id: 'sam', label: 'Arduino SAM' },
  { id: 'renesas', label: 'Arduino Renesas' },
  { id: 'nrf52', label: 'nRF52' },
  { id: 'other', label: 'Other' },
]

const ESP32_VARIANT_FAMILY_IDS: readonly BuildTargetFamily[] = [
  'esp32-s2',
  'esp32-s3',
  'esp32-c3',
  'esp32-c6',
  'esp32-h2',
]

/** Controller family used by the Board node's first selector. ESP32 variants
 * stay separate because their pinouts and peripheral capabilities differ. */
export function boardProfileFamilyId(profile: PhysicalBoardProfile): string {
  const fqbn = profile.compatibleFqbns[0]?.toLowerCase() ?? ''
  if (fqbn.startsWith('esp32:')) {
    return ESP32_VARIANT_FAMILY_IDS.find((family) => profile.targetFamilies.includes(family)) ?? 'esp32'
  }
  if (fqbn.startsWith('esp8266:')) return 'esp8266'
  if (fqbn.startsWith('teensy:')) return 'teensy'
  if (fqbn.startsWith('rp2040:') || fqbn.includes('nanorp2040')) return 'rp'
  if (fqbn.startsWith('stmicroelectronics:stm32:')) return 'stm32'
  if (fqbn.includes(':samd:')) return 'samd'
  if (fqbn.includes(':sam:')) return 'sam'
  if (fqbn.includes('renesas_uno')) return 'renesas'
  if (fqbn.includes(':nrf52:') || fqbn.includes('nrf52840') || fqbn.includes('nano33ble')) return 'nrf52'
  if (fqbn.includes(':avr:') || fqbn.includes(':megaavr:')) return 'avr'
  return 'other'
}

/** Only expose families that currently contain at least one physical board. */
export const BOARD_PROFILE_FAMILIES: readonly BoardProfileFamily[] =
  BOARD_PROFILE_FAMILY_DEFINITIONS.filter((family) =>
    BOARD_PROFILES.some((profile) => boardProfileFamilyId(profile) === family.id))

export function boardProfilesForFamily(familyId: string): PhysicalBoardProfile[] {
  return BOARD_PROFILES.filter((profile) => boardProfileFamilyId(profile) === familyId)
}

/**
 * Profiles that bring out header pins but can give no positive pin advice for
 * them — a data gap to fill upstream in the board asset, or in
 * `boardPinSafetyOverrides.ts` when the asset cannot carry it.
 *
 * Two shapes of gap, and the second one hid for as long as it existed: a
 * profile whose safety data lists no known-good pin, and a profile carrying no
 * safety data *at all*. Only the first was reported, so the CYD — the one
 * board in the catalogue whose package has no `pinSafetySummary` — read as
 * complete while `assignPartPins` silently fell through to the chip-level GPIO
 * table and offered pins the board does not bring out.
 */
export function lacksPinAdvice(profile: PhysicalBoardProfile): boolean {
  // A board such as MatrixPortal can intentionally expose no general-purpose
  // header rail. An empty allowlist is complete data in that case, not a gap.
  if ((profile.pins?.length ?? 0) === 0) return false
  return !profile.pinSafety || profile.pinSafety.safeGeneralPurpose.length === 0
}

export const UNLISTED_SAFETY_IDS: string[] = BOARD_PROFILES
  .filter(lacksPinAdvice)
  .map((p) => p.id)
  .sort()

export function boardProfileById(id: string): PhysicalBoardProfile | undefined {
  return BOARD_PROFILES.find((profile) => profile.id === id)
}

/**
 * The module's flash size in MB, when the chosen board profile records one.
 *
 * `undefined` means "nothing recorded" — the build then uses the PlatformIO
 * board id's own manifest, which is what every board without a documented
 * module size has always done. Never guessed: telling an N8 part it has 16MB
 * produces an image it cannot boot.
 */
export function selectedBoardFlashMb(nodes: readonly {
  data: { nodeType: string; properties: Record<string, unknown> }
}[]): number | undefined {
  return selectedPhysicalBoardProfile(nodes)?.memory?.flashMb
}

export interface BoardSelectionResolution {
  kind: 'stock' | 'custom' | 'none'
  profile?: PhysicalBoardProfile
  /** Always empty for a stock board. A custom board with definition issues
   *  may have no profile; it never falls back to another board. */
  issues: CustomBoardIssue[]
}

const NO_BOARD: BoardSelectionResolution = { kind: 'none', issues: [] }

/** Resolve a Board node's properties to the stock or project-custom board. */
export function resolveBoardSelection(properties: Record<string, unknown>): BoardSelectionResolution {
  const profileId = properties.profileId
  if (profileId === CUSTOM_BOARD_PROFILE_ID) {
    return { kind: 'custom', ...resolveCustomBoard(properties.customBoard, boardProfileById) }
  }
  if (typeof profileId !== 'string' || !profileId) return NO_BOARD
  return { kind: 'stock', profile: boardProfileById(profileId), issues: [] }
}

export function selectedBoardResolution(nodes: readonly {
  data: { nodeType?: unknown; properties?: unknown }
}[]): BoardSelectionResolution {
  const board = nodes.find((node) => node.data.nodeType === 'Board')
  const properties = board?.data.properties
  if (!properties || typeof properties !== 'object') return NO_BOARD
  return resolveBoardSelection(properties as Record<string, unknown>)
}

/**
 * Whether a board drives its pins at 5 V: the AVR Arduinos and the UNO R4.
 * Every other family here is 3.3 V.
 */
export function fqbnHasFiveVoltLogic(fqbn: string): boolean {
  return fqbn.includes(':avr:') || fqbn.includes(':megaavr:') || fqbn.startsWith('arduino:renesas_uno:')
}

/**
 * The voltage a board's GPIO and ADC work at, from its profile when there is
 * one and otherwise from the selected FQBN. A part read against that level, a
 * potentiometer, is powered from the same rail; a 3.3 V-only part cannot take
 * a line from a 5 V board.
 */
export function boardLogicVolts(profile: Pick<PhysicalBoardProfile, 'compatibleFqbns'> | undefined, fqbn = ''): 5 | 3.3 {
  const fqbns = profile?.compatibleFqbns.length ? profile.compatibleFqbns : [fqbn]
  return fqbns.some(fqbnHasFiveVoltLogic) ? 5 : 3.3
}

/** The board chosen on the active graph: a stock profile or the project's
 *  custom board, resolved. Stable for unchanged Board properties, so it is
 *  safe inside store selectors. */
export function selectedPhysicalBoardProfile(nodes: readonly {
  data: { nodeType?: unknown; properties?: unknown }
}[]): PhysicalBoardProfile | undefined {
  return selectedBoardResolution(nodes).profile
}

export function compatibleBoardProfilesForFqbn(fqbn: string): PhysicalBoardProfile[] {
  const targetFamily = targetFamilyFromFqbn(fqbn)
  return BOARD_PROFILES.filter((profile) =>
    profile.compatibleFqbns.includes(fqbn) || profile.targetFamilies.includes(targetFamily))
}

export function isBoardProfileCompatibleWithFqbn(profileId: string | undefined, fqbn: string): boolean {
  const profile = profileId ? boardProfileById(profileId) : undefined
  return !!profile && boardProfileMatchesFqbn(profile, fqbn)
}

/** Whether a resolved profile (stock or custom) builds for this upload target. */
export function boardProfileMatchesFqbn(profile: PhysicalBoardProfile, fqbn: string): boolean {
  if (profile.compatibleFqbns.includes(fqbn)) return true
  return profile.targetFamilies.includes(targetFamilyFromFqbn(fqbn))
}

/** The exact board name ("Espressif ESP32-S3-DevKitC-1") while the Board
 *  node's profile builds for this upload target, so a surface naming the
 *  target says what the Hardware tab says rather than the generic FQBN label
 *  ("ESP32-S3"). Undefined with no profile chosen or one for another target. */
export function exactBoardLabel(nodes: readonly {
  data: { nodeType?: unknown; properties?: unknown }
}[], fqbn: string): string | undefined {
  const profile = selectedPhysicalBoardProfile(nodes)
  return profile && boardProfileMatchesFqbn(profile, fqbn) ? profile.label : undefined
}

/** What the board's pin data rests on, for printed and exported records. A
 *  custom board is the user's own schematic and never claims verification. */
export function boardDataProvenance(profile: PhysicalBoardProfile): string {
  return profile.custom
    ? `${profile.sourceSummary}; build settings from ${profile.custom.referenceLabel}`
    : profile.confidence.replace(/-/g, ' ')
}

export function boardPinForGpio(
  profile: PhysicalBoardProfile | undefined,
  gpio: number,
): PhysicalBoardPinProfile | undefined {
  const pins = profile?.pins
  return pins?.find((pin) => pin.gpio === gpio) ?? pins?.find((pin) => pin.aliasGpios?.includes(gpio))
}

/**
 * Whether `gpio` is usable on this board, and why not when it isn't.
 *
 * Returns `unknown` — never `safe` — for a profile with no `pinSafety`, so a
 * board that hasn't been imported yet can't be mistaken for one that has been
 * checked. Callers should treat `unknown` as "fall back to chip-level rules".
 */
export function boardPinVerdict(
  profile: PhysicalBoardProfile | undefined,
  gpio: number,
): BoardPinVerdict {
  const safety = profile?.pinSafety
  if (!safety) return { standing: 'unknown' }
  const reserved = safety.boardReservedOrNotExposed[gpio]
  if (reserved !== undefined) return { standing: 'reserved', reason: reserved }
  const caution = safety.useWithCaution[gpio]
  if (caution !== undefined) return { standing: 'caution', reason: caution }
  if (safety.safeGeneralPurpose.includes(gpio)) return { standing: 'safe' }
  return { standing: 'unknown' }
}

/** Every GPIO this profile names in a peripheral starting point. */
function peripheralPinEntries(pins: BoardPeripheralPins): Array<[string, number]> {
  const entries: Array<[string, number]> = []
  if (pins.inmp441) {
    entries.push(['INMP441 WS', pins.inmp441.wsLrclk])
    entries.push(['INMP441 SCK', pins.inmp441.sckBclk])
    entries.push(['INMP441 SD', pins.inmp441.sdDout])
  }
  if (pins.max98357) {
    entries.push(['MAX98357 BCLK', pins.max98357.bclk])
    entries.push(['MAX98357 LRC', pins.max98357.lrc])
    entries.push(['MAX98357 DIN', pins.max98357.din])
  }
  if (pins.fastLedData) entries.push(['FastLED data', pins.fastLedData.recommendedDefault])
  return entries
}

export function validateBoardProfiles(profiles: PhysicalBoardProfile[] = BOARD_PROFILES): string[] {
  const issues: string[] = []
  const ids = new Set<string>()
  for (const profile of profiles) {
    if (ids.has(profile.id)) issues.push(`Duplicate board profile id "${profile.id}"`)
    ids.add(profile.id)
    if (!profile.previewSvg.trim()) issues.push(`${profile.id}: missing preview SVG`)
    if (profile.compatibleFqbns.length === 0) issues.push(`${profile.id}: missing compatible FQBNs`)
    if (profile.internalRamBudgetBytes !== undefined
      && (!Number.isInteger(profile.internalRamBudgetBytes) || profile.internalRamBudgetBytes <= 0)) {
      issues.push(`${profile.id}: internal RAM budget must be a positive whole number of bytes`)
    }
    for (const fqbn of profile.compatibleFqbns) {
      const family = targetFamilyFromFqbn(fqbn)
      if (!profile.targetFamilies.includes(family)) {
        issues.push(`${profile.id}: FQBN "${fqbn}" does not match target family list`)
      }
    }
    const anchorsById = new Map<string, PhysicalBoardPinAnchor>()
    for (const anchor of profile.pinAnchors ?? []) {
      if (anchorsById.has(anchor.id)) issues.push(`${profile.id}: duplicate pin anchor "${anchor.id}"`)
      anchorsById.set(anchor.id, anchor)
    }
    const pinIds = new Set<string>()
    for (const pin of profile.pins ?? []) {
      if (pinIds.has(pin.id)) issues.push(`${profile.id}: duplicate pin id "${pin.id}"`)
      if (!anchorsById.has(pin.anchorId)) issues.push(`${profile.id}: missing pin anchor "${pin.anchorId}" for pin "${pin.id}"`)
      pinIds.add(pin.id)
    }

    // A pin cannot be both freely usable and unreachable. Left unchecked this
    // reads as "safe" at every call site, which is the exact failure the
    // safety data exists to prevent.
    const safety = profile.pinSafety
    if (safety) {
      const exposedGpios = new Set(
        (profile.pins ?? []).flatMap((pin) => pin.gpio === undefined ? [] : [pin.gpio]))
      for (const gpio of safety.safeGeneralPurpose) {
        if ((profile.pins?.length ?? 0) > 0 && !exposedGpios.has(gpio)) {
          issues.push(`${profile.id}: GPIO${gpio} is marked safe but has no board pin`)
        }
        if (safety.boardReservedOrNotExposed[gpio] !== undefined) {
          issues.push(`${profile.id}: GPIO${gpio} is listed as both safe and board-reserved`)
        }
        if (safety.useWithCaution[gpio] !== undefined) {
          issues.push(`${profile.id}: GPIO${gpio} is listed as both safe and use-with-caution`)
        }
      }
      for (const gpio of Object.keys(safety.useWithCaution).map(Number)) {
        if (safety.boardReservedOrNotExposed[gpio] !== undefined) {
          issues.push(`${profile.id}: GPIO${gpio} is listed as both use-with-caution and board-reserved`)
        }
      }
    }

    // The peripheral starting points are handed out as working defaults, so
    // they have to actually work together on one board.
    if (profile.peripheralPins) {
      const entries = peripheralPinEntries(profile.peripheralPins)
      const seen = new Map<number, string>()
      for (const [role, gpio] of entries) {
        const taken = seen.get(gpio)
        if (taken) {
          issues.push(`${profile.id}: GPIO${gpio} is the starting point for both ${taken} and ${role}`)
        }
        seen.set(gpio, role)
        const verdict = boardPinVerdict(profile, gpio)
        if (verdict.standing === 'reserved') {
          issues.push(`${profile.id}: ${role} starts on GPIO${gpio}, which is board-reserved (${verdict.reason})`)
        }
        // Only meaningful against a real allowlist. Some boards ship a safety
        // section with cautions and reservations but no list of good pins —
        // there is nothing to check "unmentioned" against, and every pin would
        // be flagged. The gap itself is reported by UNLISTED_SAFETY_IDS.
        if (verdict.standing === 'unknown' && (safety?.safeGeneralPurpose.length ?? 0) > 0) {
          issues.push(`${profile.id}: ${role} starts on GPIO${gpio}, which the safety summary does not mention`)
        }
      }
    }
  }
  return issues
}
