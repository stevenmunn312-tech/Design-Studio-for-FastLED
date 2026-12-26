/**
 * The `SPI` pins of every board whose sketch cannot choose them.
 *
 * Only the ESP32 cores route SPI to any pin (`SPI.begin(sck, miso, mosi)`).
 * Elsewhere the sketch calls a plain `SPI.begin()`, so a panel wired to any
 * other pair never hears it. The ESP8266 does take pins, but `SPI.pins`
 * accepts only the HSPI pair (its other set is on the flash lines).
 */
import { boardPinVerdict, type PhysicalBoardProfile } from './boardProfiles'
import { boardLacksPad } from './boardPinPolicy'

export interface BoardSpiPins {
  sck: number
  mosi: number
  miso: number
}

const pins = (sck: number, mosi: number, miso: number): BoardSpiPins => ({ sck, mosi, miso })

const AVR_ISP = pins(13, 11, 12)
const ATMEGA32U4 = pins(15, 16, 14)
const RP2040_SPI0 = pins(18, 19, 16)
const TEENSY = pins(13, 11, 12)
const ESP8266_HSPI = pins(14, 13, 12)
const NUCLEO_144 = pins(13, 11, 12)

/** Read from each core's variant definition (`PIN_SPI_SCK`, `_MOSI`, `_MISO`),
 * in the Arduino pin numbers sketches use. */
export const BOARD_SPI_PINS: Readonly<Record<string, BoardSpiPins>> = {
  'arduino-uno-r3-dip': AVR_ISP,
  'arduino-uno-r3-smd': AVR_ISP,
  'arduino-nano-classic': AVR_ISP,
  'arduino-mega-2560-rev3': pins(52, 51, 50),
  'arduino-leonardo': ATMEGA32U4,
  'arduino-micro': ATMEGA32U4,
  'sparkfun-pro-micro-5v': ATMEGA32U4,
  'arduino-nano-every': pins(13, 11, 12),
  'arduino-uno-r4-minima': pins(13, 11, 12),
  'arduino-uno-r4-wifi': pins(13, 11, 12),
  'arduino-zero': pins(24, 23, 22),
  'arduino-nano-33-iot': pins(13, 11, 12),
  'adafruit-feather-m0-express': pins(30, 29, 28),
  'adafruit-feather-m4-express': pins(25, 24, 23),
  'adafruit-grand-central-m4': pins(65, 66, 64),
  'adafruit-qt-py-m0': pins(8, 10, 9),
  'adafruit-matrixportal-m4': pins(34, 36, 35),
  'raspberry-pi-pico': RP2040_SPI0,
  'raspberry-pi-pico-w': RP2040_SPI0,
  'raspberry-pi-pico-2': RP2040_SPI0,
  'raspberry-pi-pico-2-w': RP2040_SPI0,
  'teensy-lc': TEENSY,
  'teensy-3-2': TEENSY,
  'teensy-3-6': TEENSY,
  'teensy-4-0': TEENSY,
  'teensy-4-1': TEENSY,
  'adafruit-feather-nrf52840-express': pins(26, 25, 24),
  'nordic-nrf52840-dk': pins(47, 45, 46),
  'seeed-xiao-nrf52840': pins(8, 10, 9),
  'stm32-blue-pill-f103c8': pins(25, 27, 26),
  'weact-black-pill-f411ce': pins(5, 7, 6),
  'stm32-nucleo-f429zi': NUCLEO_144,
  'stm32-nucleo-f439zi': NUCLEO_144,
  'esp8266-nodemcu-v2-amica': ESP8266_HSPI,
  'esp8266-lolin-d1-mini': ESP8266_HSPI,
  'esp8266-wemos-d1-r2': ESP8266_HSPI,
  'esp8266-adafruit-feather-huzzah': ESP8266_HSPI,
}

/** The pair the selected board's `SPI` is fixed to, or undefined where the
 * sketch chooses (every ESP32, so every custom board). */
export function fixedSpiPins(profile: { id: string } | undefined): BoardSpiPins | undefined {
  return profile ? BOARD_SPI_PINS[profile.id] : undefined
}

/** Whether the board leaves that pair off its headers (a MatrixPortal has no
 * header rail at all; an Arduino Zero has SPI on its ICSP header only). */
export function spiPinsUnreachable(profile: PhysicalBoardProfile, spi: BoardSpiPins): boolean {
  if ((profile.pins?.length ?? 0) === 0) return true
  return [spi.sck, spi.mosi].some((pin) =>
    boardLacksPad(profile, pin) || boardPinVerdict(profile, pin).standing === 'reserved')
}

/** Why a panel cannot be wired to a board that leaves its SPI pins off. */
export function unreachableSpiReason(profile: PhysicalBoardProfile, spi: BoardSpiPins): string {
  return `The ${profile.label} drives SPI only on GPIO ${spi.sck} (SCK) and GPIO ${spi.mosi} (MOSI), `
    + 'and does not bring them out to its headers, so an SPI panel cannot be wired to it.'
}
