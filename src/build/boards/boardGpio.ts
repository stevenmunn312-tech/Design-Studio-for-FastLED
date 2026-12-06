/**
 * `touch` is the chip's own capacitive sensing: an ESP32, S2 or S3 pad read
 * with `touchRead`, with nothing but a wire or a piece of foil on it. No other
 * family has it, so a pin is touch-capable only where its table says so.
 */
export type GpioCapability = 'digitalInput' | 'digitalOutput' | 'analogInput' | 'pullup' | 'touch'

/** How a message names the role a pin cannot take. */
export function capabilityLabel(capability: GpioCapability): string {
  if (capability === 'analogInput') return 'analog input'
  if (capability === 'touch') return 'touch sensing'
  return capability === 'digitalInput' ? 'digital input' : 'digital output'
}
export const MAX_PIN_NUMBER = 255

/**
 * "This line is not driven from a GPIO."
 *
 * The same 255 as the range's top end, and deliberately so: it is the value
 * the generated firmware already guards on (`if (rst != 255)`), so a line the
 * module ties on its own PCB — an integrated board's hard-wired panel reset,
 * an always-on backlight — is stated with the number the sketch understands
 * rather than a second convention. Only pin properties the firmware actually
 * guards may carry it; `pinPropertyIsUnwired` in nodeLibrary.ts says which.
 */
export const NO_PIN = MAX_PIN_NUMBER

export interface PinNote {
  pin: number
  /** Human-facing board label such as A0. Numeric values remain the values
   *  emitted into the generated Arduino sketch. */
  label?: string
  note?: string
  /** A caveat worth surfacing in graph validation (ADC2/Wi-Fi, boot straps). */
  warning?: string
  /** A caveat that applies only when the pad is used as an analog input. */
  analogWarning?: string
  /**
   * The pad's ADC is ADC2, which the Wi-Fi driver takes over: an analog read
   * fails only while the radio is up, so the caveat depends on the graph.
   */
  radioAdc?: boolean
  capabilities?: readonly GpioCapability[]
}

export interface BoardGpio {
  /** Usable Arduino pin numbers. The picker filters this list by the
   *  capability required by the property being edited. */
  recommended: PinNote[]
  /** Known board/core pin numbers which must not be used for general GPIO
   *  (integrated flash, USB, debug, or other on-board wiring). */
  caution: PinNote[]
  /** Highest numeric Arduino alias. Optional for legacy custom-board tables. */
  maxPin?: number
}

const DIGITAL: readonly GpioCapability[] = ['digitalInput', 'digitalOutput', 'pullup']
const ANALOG_ONLY: readonly GpioCapability[] = ['analogInput']

const range = (start: number, end: number): number[] =>
  Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => start + index)

interface BoardPinsOptions {
  digital: readonly number[]
  analog?: readonly number[]
  analogOnly?: readonly number[]
  inputOnly?: readonly number[]
  noPullup?: readonly number[]
  /** Pads wired to the chip's capacitive touch sensor. */
  touch?: readonly number[]
  labels?: Readonly<Record<number, string>>
  notes?: Readonly<Record<number, string>>
  warnings?: Readonly<Record<number, string>>
  analogWarnings?: Readonly<Record<number, string>>
  unavailable?: Readonly<Record<number, string>>
}

function boardPins({
  digital,
  analog = [],
  analogOnly = [],
  inputOnly = [],
  noPullup = [],
  touch = [],
  labels = {},
  notes = {},
  warnings = {},
  analogWarnings = {},
  unavailable = {},
}: BoardPinsOptions): BoardGpio {
  const analogSet = new Set(analog)
  const analogOnlySet = new Set(analogOnly)
  const inputOnlySet = new Set(inputOnly)
  const noPullupSet = new Set(noPullup)
  const touchSet = new Set(touch)
  const usable = [...new Set([...digital, ...analogOnly])].sort((a, b) => a - b)
  const recommended = usable.map((pin): PinNote => {
    let capabilities: readonly GpioCapability[]
    if (analogOnlySet.has(pin)) {
      capabilities = ANALOG_ONLY
    } else if (inputOnlySet.has(pin)) {
      capabilities = [
        'digitalInput',
        ...(analogSet.has(pin) ? ['analogInput' as const] : []),
        ...(!noPullupSet.has(pin) ? ['pullup' as const] : []),
      ]
    } else {
      capabilities = [
        ...DIGITAL,
        ...(analogSet.has(pin) ? ['analogInput' as const] : []),
      ].filter((capability) => capability !== 'pullup' || !noPullupSet.has(pin))
    }
    if (touchSet.has(pin) && !analogOnlySet.has(pin)) capabilities = [...capabilities, 'touch']
    return {
      pin,
      label: labels[pin],
      note: notes[pin],
      warning: warnings[pin],
      analogWarning: analogWarnings[pin],
      ...(analogWarnings[pin] === ADC2_WIFI ? { radioAdc: true } : {}),
      capabilities,
    }
  })
  const caution = Object.entries(unavailable)
    .map(([pin, note]): PinNote => ({ pin: Number(pin), note, capabilities: [] }))
    .sort((a, b) => a.pin - b.pin)
  const maxPin = Math.max(0, ...recommended.map((pin) => pin.pin), ...caution.map((pin) => pin.pin))
  return { recommended, caution, maxPin }
}

function analogLabels(pins: readonly number[], start = 0): Record<number, string> {
  return Object.fromEntries(pins.map((pin, index) => [pin, `A${index + start}`]))
}

const ADC2_WIFI = 'ADC2 shares hardware with Wi-Fi — analogRead may fail while Wi-Fi is active'

/**
 * Return only caveats that apply to the role this pin is performing.
 *
 * `wifiRadio` is whether the graph brings the Wi-Fi radio up. Only a caller
 * that has the graph knows; left out, an ADC2 caveat is kept, since the radio
 * may yet be added. With the radio known to be off, an ADC2 pad reads like
 * any other.
 */
export function pinWarningForCapability(
  pin: PinNote,
  capability?: GpioCapability,
  context: { wifiRadio?: boolean } = {},
): string | undefined {
  const analogCaveat = capability === 'analogInput' && !(pin.radioAdc && context.wifiRadio === false)
  const warnings = [
    pin.warning,
    analogCaveat ? pin.analogWarning : undefined,
  ].filter((warning): warning is string => Boolean(warning))
  return warnings.length > 0 ? warnings.join('. ') : undefined
}

const ESP32_S3_ANALOG = range(1, 20)
/** TOUCH1 to TOUCH14 are GPIO1 to GPIO14 on both the S2 and the S3. */
const ESP32_S2_S3_TOUCH = range(1, 14)

const ESP32_S3_GPIO = boardPins({
  digital: [...range(0, 21), ...range(33, 48)],
  analog: ESP32_S3_ANALOG,
  touch: ESP32_S2_S3_TOUCH,
  inputOnly: [46],
  noPullup: [46],
  notes: {
    19: 'Native USB D− on boards using USB-OTG',
    20: 'Native USB D+ on boards using USB-OTG',
    39: 'Common I2S WS default',
    40: 'Common I2S SCK default',
    41: 'Common I2S SD default',
    43: 'Default UART0 TX',
    44: 'Default UART0 RX',
    46: 'Input-only; no internal pull resistor',
  },
  warnings: {
    0: 'Boot-strapping pin — must be high at boot',
    3: 'Strapping pin — check the required boot level',
    ...Object.fromEntries(range(33, 37).map((pin) => [pin, 'Often connected to octal flash/PSRAM — check your module'])),
    45: 'Strapping pin — check the required boot level',
    46: 'Strapping pin and input-only',
  },
  analogWarnings: Object.fromEntries(range(11, 20).map((pin) => [pin, ADC2_WIFI])),
  unavailable: {
    ...Object.fromEntries(range(22, 25).map((pin) => [pin, 'Not present as general GPIO on ESP32-S3'])),
    ...Object.fromEntries(range(26, 32).map((pin) => [pin, 'Connected to integrated flash/PSRAM on common modules'])),
  },
})

const ESP32_PINS: BoardPinsOptions = {
  digital: [0, 1, 2, 3, 4, 5, ...range(12, 19), 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39],
  analog: [0, 2, 4, ...range(12, 15), 25, 26, 27, ...range(32, 39)],
  // T0 to T9, in GPIO order: T1 is GPIO0, T0 is GPIO4, T9 is GPIO32.
  touch: [0, 2, 4, 12, 13, 14, 15, 27, 32, 33],
  inputOnly: [34, 35, 36, 39],
  noPullup: [34, 35, 36, 39],
  notes: {
    1: 'Default UART0 TX',
    3: 'Default UART0 RX',
    34: 'Input-only; no internal pull resistor',
    35: 'Input-only; no internal pull resistor',
    36: 'Input-only; no internal pull resistor',
    39: 'Input-only; no internal pull resistor',
  },
  warnings: {
    0: 'Boot-strapping pin — must be high at boot',
    2: 'Strapping pin; often tied to the onboard LED',
    12: 'Strapping pin sets flash voltage — usually must be low at boot',
    15: 'Strapping pin — check the required boot level',
  },
  analogWarnings: Object.fromEntries([0, 2, 4, ...range(12, 15), 25, 26, 27].map((pin) => [pin, ADC2_WIFI])),
  unavailable: Object.fromEntries([
    ...range(6, 11).map((pin) => [pin, 'Connected to integrated SPI flash — not usable']),
    ...[20, 24, 28, 29, 30, 31, 37, 38].map((pin) => [pin, 'Not broken out on most ESP32 modules']),
  ]),
}

const ESP32_GPIO = boardPins(ESP32_PINS)

// WROVER modules wire GPIO16/17 to the on-package PSRAM, so the pads exist on
// the header and still cannot be used. This is exactly the distinction the
// plain-ESP32 table cannot make: same silicon, same silkscreen, two pins fewer.
const ESP32_WROVER_GPIO = boardPins({
  ...ESP32_PINS,
  digital: ESP32_PINS.digital.filter((pin) => pin !== 16 && pin !== 17),
  unavailable: {
    ...ESP32_PINS.unavailable,
    16: 'Reserved for the WROVER module’s PSRAM — not usable',
    17: 'Reserved for the WROVER module’s PSRAM — not usable',
  },
})

// 30-pin DOIT-style DevKit v1 around an ESP32-WROOM-32D module (silk "ESP-32D").
// Its two 15-pin rails carry the classic ESP32's usable pads with one exception:
// GPIO0 has no header pad — the BOOT button is its only connection — so it is
// listed as caution here even though the silicon itself supports it.
const ESP32_DEVKIT_V1_GPIO = boardPins({
  ...ESP32_PINS,
  digital: (ESP32_PINS.digital).filter((pin) => pin !== 0),
  analog: (ESP32_PINS.analog ?? []).filter((pin) => pin !== 0),
  notes: {
    ...ESP32_PINS.notes,
    16: 'UART2 RX on this header',
    17: 'UART2 TX on this header',
  },
  warnings: {
    ...ESP32_PINS.warnings,
    2: 'Strapping pin; drives the on-board blue LED',
  },
  unavailable: Object.fromEntries([
    [0, 'Wired to the BOOT button only — no header pad on the 30-pin DevKit v1'],
    ...range(6, 11).map((pin) => [pin, 'Connected to the module\'s integrated SPI flash — not on the header']),
    ...[20, 24, 28, 29, 30, 31, 37, 38].map((pin) => [pin, 'Not bonded out on the WROOM-32D module']),
  ]),
})

// Wireless-Tag WT32-ETH01. The LAN8720A takes ten of the classic ESP32's pins
// over RMII; GPIO0 is on the header but carries the PHY's 50 MHz clock.
const WT32_ETH01_ETHERNET: Readonly<Record<number, string>> = {
  0: 'Carries the Ethernet PHY\'s 50 MHz clock — the header pad is for flashing only',
  16: 'Enables the Ethernet clock oscillator — not on the header',
  18: 'Ethernet PHY MDIO — not on the header',
  19: 'Ethernet RMII TXD0 — not on the header',
  21: 'Ethernet RMII TX_EN — not on the header',
  22: 'Ethernet RMII TXD1 — not on the header',
  23: 'Ethernet PHY MDC — not on the header',
  25: 'Ethernet RMII RXD0 — not on the header',
  26: 'Ethernet RMII RXD1 — not on the header',
  27: 'Ethernet RMII CRS_DV — not on the header',
}

const WT32_ETH01_GPIO = boardPins({
  ...ESP32_PINS,
  digital: [1, 2, 3, 4, 5, 12, 14, 15, 17, 32, 33, 35, 36, 39],
  analog: [2, 4, 12, 14, 15, 32, 33, 35, 36, 39],
  inputOnly: [35, 36, 39],
  noPullup: [35, 36, 39],
  notes: {
    ...ESP32_PINS.notes,
    5: 'UART2 RX; drives the RXD LED',
    17: 'UART2 TX; drives the TXD LED',
    32: 'Default I2C SCL; CFG in Wireless-Tag\'s AT firmware',
    33: 'Default I2C SDA; 485_EN in Wireless-Tag\'s AT firmware',
  },
  warnings: {
    2: 'Strapping pin; must not be held high at reset',
    5: 'Strapping pin',
    12: 'Strapping pin sets flash voltage — must be low at reset',
    15: 'Strapping pin — check the required boot level',
  },
  analogWarnings: Object.fromEntries([2, 4, 12, 14, 15].map((pin) => [pin, ADC2_WIFI])),
  unavailable: {
    ...ESP32_PINS.unavailable,
    ...WT32_ETH01_ETHERNET,
    ...Object.fromEntries([13, 34].map((pin) => [pin, 'Not on the WT32-ETH01 header'])),
  },
})

const ESP32_S2_GPIO = boardPins({
  digital: [...range(0, 21), ...range(33, 46)],
  analog: range(1, 20),
  touch: ESP32_S2_S3_TOUCH,
  inputOnly: [46],
  noPullup: [46],
  notes: { 46: 'Input-only; no internal pull resistor' },
  warnings: {
    0: 'Boot-strapping pin — check the required boot level',
    ...Object.fromEntries(range(39, 42).map((pin) => [pin, 'Default JTAG pin — avoid when hardware debugging'])),
    45: 'Strapping pin — check the required boot level',
    46: 'Strapping pin and input-only',
  },
  analogWarnings: Object.fromEntries(range(11, 20).map((pin) => [pin, ADC2_WIFI])),
  unavailable: Object.fromEntries(range(22, 32).map((pin) => [
    pin,
    pin >= 26 ? 'Connected to integrated flash/PSRAM on common modules' : 'Not present on ESP32-S2',
  ])),
})

const ESP32_C3_GPIO = boardPins({
  digital: [...range(0, 10), ...range(18, 21)],
  analog: range(0, 5),
  warnings: {
    2: 'Strapping pin — check the required boot level',
    8: 'Strapping pin — check the required boot level',
    9: 'Boot-strapping pin — check the required boot level',
  },
  analogWarnings: { 5: ADC2_WIFI },
  notes: {
    18: 'Native USB D− on boards using USB-JTAG',
    19: 'Native USB D+ on boards using USB-JTAG',
  },
  unavailable: {
    // VDD_SPI: it powers the SPI flash, and is a GPIO only once the
    // VDD_SPI_AS_GPIO eFuse is burned, which no stock C3 board ships with.
    11: 'VDD_SPI: powers the SPI flash unless an eFuse makes it a GPIO',
    ...Object.fromEntries(range(12, 17).map((pin) => [pin, 'Connected to integrated SPI flash on common modules'])),
  },
})

const ESP32_C6_GPIO = boardPins({
  digital: range(0, 23),
  analog: range(0, 6),
  warnings: {
    4: 'Strapping pin — check the required boot level',
    5: 'Strapping pin — check the required boot level',
    8: 'Strapping pin — check the required boot level',
    9: 'Boot-strapping pin — check the required boot level',
    15: 'Strapping pin — check the required boot level',
  },
  notes: { 12: 'Native USB D−', 13: 'Native USB D+' },
  unavailable: Object.fromEntries(range(24, 30).map((pin) => [pin, 'Connected to integrated SPI flash on common modules'])),
})

const ESP32_H2_GPIO = boardPins({
  digital: [...range(0, 14), ...range(22, 27)],
  analog: range(1, 5),
  warnings: {
    2: 'Strapping pin — check the required boot level',
    3: 'Strapping pin — check the required boot level',
    8: 'Strapping pin — check the required boot level',
    9: 'Boot-strapping pin — check the required boot level',
    25: 'Strapping pin — check the required boot level',
  },
  notes: { 26: 'USB-JTAG D−', 27: 'USB-JTAG D+' },
  unavailable: Object.fromEntries(range(15, 21).map((pin) => [pin, 'Connected to integrated SPI flash on common modules'])),
})

const ESP8266_GPIO = boardPins({
  digital: [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16],
  analogOnly: [17],
  labels: { 17: 'A0' },
  notes: { 16: 'D0 — no interrupt/PWM support', 17: 'A0 — analog input only' },
  warnings: {
    0: 'Boot-strapping pin (D3) — must be high at boot',
    2: 'Boot-strapping pin (D4) — must be high at boot',
    15: 'Boot-strapping pin (D8) — must be low at boot',
  },
  unavailable: Object.fromEntries(range(6, 11).map((pin) => [pin, 'Connected to integrated SPI flash — not usable'])),
})

const UNO_GPIO = boardPins({
  digital: range(0, 19),
  analog: range(14, 19),
  labels: analogLabels(range(14, 19)),
})
const NANO_GPIO = boardPins({
  digital: range(0, 19),
  analog: range(14, 19),
  analogOnly: [20, 21],
  labels: analogLabels(range(14, 21)),
  notes: { 20: 'A6 — analog input only', 21: 'A7 — analog input only' },
})
const LEONARDO_ANALOG = range(18, 29)
const LEONARDO_GPIO = boardPins({
  digital: range(0, 29),
  analog: LEONARDO_ANALOG,
  labels: analogLabels(LEONARDO_ANALOG),
  notes: {
    24: 'A6 alias of D4',
    25: 'A7 alias of D6',
    26: 'A8 alias of D8',
    27: 'A9 alias of D9',
    28: 'A10 alias of D10',
    29: 'A11 alias of D12',
  },
  unavailable: { 30: 'TX LED pin — not exposed as a normal header pin' },
})
const MEGA_GPIO = boardPins({
  digital: range(0, 69),
  analog: range(54, 69),
  labels: analogLabels(range(54, 69)),
})
const NANO_EVERY_GPIO = boardPins({
  digital: range(0, 21),
  analog: range(14, 21),
  labels: analogLabels(range(14, 21)),
})

const TEENSY_41_ANALOG = [...range(14, 27), ...range(38, 41)]
const TEENSY_40_ANALOG = range(14, 27)
// Listed in A-number order, which `analogLabels` relies on (core pins_arduino.h):
// on the 3.5/3.6 A10-A11 are 64-65, A12-A20 are 31-39, A21-A22 the DAC pads
// 66-67 and A23-A24 are 49-50; on the 3.2 A10-A14 come before A15-A20.
const TEENSY_36_ANALOG = [...range(14, 23), 64, 65, ...range(31, 39), 66, 67, 49, 50]
const TEENSY_32_ANALOG = [...range(14, 23), ...range(34, 37), 40, ...range(26, 31)]
const TEENSY_30_ANALOG = [...range(14, 23), ...range(34, 37)]
const TEENSY_LC_ANALOG = range(14, 26)
const teensy = (lastDigital: number, analog: readonly number[]) => boardPins({
  digital: range(0, lastDigital),
  analog: analog.filter((pin) => pin <= lastDigital),
  analogOnly: analog.filter((pin) => pin > lastDigital),
  labels: analogLabels(analog),
})

const PICO_GPIO = boardPins({
  digital: [...range(0, 22), ...range(26, 28)],
  analog: range(26, 28),
  labels: analogLabels(range(26, 28)),
  unavailable: {
    23: 'Used internally for the on-board power supply',
    24: 'Used internally for VBUS sensing',
    25: 'Connected to the on-board LED, not exposed on the headers',
    29: 'ADC3 is used for VSYS monitoring and is not exposed on the headers',
  },
})
const KB2040_GPIO = boardPins({
  digital: [...range(0, 10), 12, 13, ...range(18, 20), ...range(26, 29)],
  analog: range(26, 29),
  labels: analogLabels(range(26, 29)),
  unavailable: {
    11: 'Not exposed on the KB2040',
    17: 'Connected to the on-board NeoPixel',
    21: 'Not exposed on the KB2040',
    22: 'Not exposed on the KB2040',
    23: 'Not exposed on the KB2040',
    24: 'Not exposed on the KB2040',
    25: 'Not exposed on the KB2040',
  },
})

const NANO_33_IOT_GPIO = boardPins({
  digital: range(0, 21),
  analog: range(14, 21),
  labels: analogLabels(range(14, 21)),
  unavailable: Object.fromEntries(range(22, 30).map((pin) => [pin, 'Wired internally to the NINA Wi-Fi module'])),
})
const ZERO_GPIO = boardPins({
  digital: range(0, 24),
  analog: range(14, 19),
  labels: analogLabels(range(14, 19)),
  unavailable: {
    25: 'RX LED connection',
    26: 'TX LED connection',
    27: 'USB host-enable connection',
    28: 'Native USB D−',
    29: 'Native USB D+',
    30: 'EDBG serial TX connection',
    31: 'EDBG serial RX connection',
  },
})

const FEATHER_M0_GPIO = boardPins({
  digital: range(0, 24),
  analog: range(14, 19),
  analogOnly: [44, 45],
  labels: { ...analogLabels(range(14, 19)), 44: 'A6', 45: 'A7' },
  unavailable: {
    25: 'RX LED connection',
    26: 'TX LED connection',
    27: 'USB host-enable connection',
    28: 'Native USB D−',
    29: 'Native USB D+',
  },
})
// The Express variant: D2-D4 run the SPI flash and D8 the NeoPixel, none on
// a header; I2C is 26/27 and SPI 28-30 (MISO, MOSI, SCK).
const FEATHER_M0_EXPRESS_GPIO = boardPins({
  digital: [0, 1, 5, 6, 9, 10, 11, 12, 13, ...range(14, 19), 26, 27, 28, 29, 30],
  analog: range(14, 19),
  labels: { ...analogLabels(range(14, 19)), 26: 'SDA', 27: 'SCL', 28: 'MISO', 29: 'MOSI', 30: 'SCK' },
  unavailable: {
    2: 'Connected to integrated SPI flash',
    3: 'Connected to integrated SPI flash',
    4: 'Connected to integrated SPI flash',
    8: 'Connected to the on-board NeoPixel',
  },
})
const QTPY_M0_ANALOG = [0, 1, 2, 3, 6, 7, 8, 9, 10]
const QTPY_M0_GPIO = boardPins({
  digital: range(0, 10),
  analog: QTPY_M0_ANALOG,
  labels: analogLabels(QTPY_M0_ANALOG),
  unavailable: {
    11: 'Connected to the on-board NeoPixel',
    14: 'Connected to integrated SPI flash',
    15: 'Connected to integrated SPI flash',
    16: 'Connected to integrated SPI flash',
    17: 'Connected to integrated SPI flash',
    18: 'USB host-enable connection',
    19: 'Native USB D−',
    20: 'Native USB D+',
  },
})
const FEATHER_M4_GPIO = boardPins({
  digital: range(0, 25).filter((pin) => pin !== 8),
  analog: range(14, 19),
  labels: analogLabels(range(14, 19)),
  unavailable: {
    8: 'Connected to the on-board NeoPixel',
    28: 'USB host-enable connection',
    29: 'Native USB D−',
    30: 'Native USB D+',
    ...Object.fromEntries(range(34, 39).map((pin) => [pin, 'Connected to integrated QSPI flash'])),
  },
})
const GRAND_CENTRAL_ANALOG = [...range(67, 74), ...range(54, 61), 12, 13, 9]
const GRAND_CENTRAL_GPIO = boardPins({
  digital: range(0, 74),
  analog: GRAND_CENTRAL_ANALOG,
  labels: analogLabels(GRAND_CENTRAL_ANALOG),
})
const MATRIX_PORTAL_GPIO = boardPins({
  digital: [...range(0, 26), 34, 35, 36, 48, 49, 50],
  analog: range(22, 26),
  labels: analogLabels(range(22, 26)),
  notes: {
    ...Object.fromEntries([...range(7, 12), ...range(14, 21)].map((pin) => [pin, 'Wired to the HUB75 matrix connector'])),
    13: 'Connected to the red LED',
  },
  unavailable: {
    27: 'Wired to the on-board ESP32 Wi-Fi coprocessor',
    28: 'Wired to the on-board ESP32 Wi-Fi coprocessor',
    29: 'Wired to the on-board ESP32 Wi-Fi coprocessor',
    30: 'Wired to the on-board ESP32 Wi-Fi coprocessor',
    31: 'Wired to the on-board ESP32 Wi-Fi coprocessor',
    33: 'Wi-Fi coprocessor chip select',
    ...Object.fromEntries(range(41, 46).map((pin) => [pin, 'Connected to integrated QSPI flash'])),
  },
})

const BLUE_PILL_GPIO = boardPins({
  digital: range(0, 32),
  analog: range(20, 29),
  labels: analogLabels(range(20, 29)),
  notes: { 8: 'Native USB D+', 9: 'Native USB D−', 17: 'On-board LED (PC13)' },
  warnings: { 32: 'BOOT1 pin — check the required boot level' },
  unavailable: { 33: 'SWDIO debug pin', 34: 'SWCLK debug pin' },
})
const BLACK_PILL_GPIO = boardPins({
  digital: range(0, 33),
  analog: [...range(0, 7), 16, 17],
  labels: analogLabels([...range(0, 7), 16, 17]),
  notes: {
    0: 'KEY button (PA0)',
    11: 'Native USB D−',
    12: 'Native USB D+',
    13: 'SWDIO debug pin (PA13)',
    14: 'SWCLK debug pin (PA14)',
    31: 'On-board LED (PC13)',
  },
  warnings: { 18: 'BOOT1 pin — check the required boot level' },
  unavailable: { 34: 'External oscillator pin', 35: 'External oscillator pin' },
})
const NUCLEO_ANALOG = [78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 11, 12, 13, 24, 32, 61, 62, 63, 33, 88, 89, 97, 98, 99]
const NUCLEO_F4X9_GPIO = boardPins({
  digital: range(0, 116).filter((pin) => pin !== 71 && pin !== 72),
  analog: NUCLEO_ANALOG,
  labels: analogLabels(NUCLEO_ANALOG),
  notes: {
    56: 'Alias of pin 31 (PE2)',
  },
  unavailable: {
    71: 'Connected to PA7 (pin 11) only when JP6 is closed',
    72: 'Not connected on the Nucleo F4x9ZI variant',
  },
})
const UNO_R4_GPIO = boardPins({
  digital: range(0, 19),
  analog: range(14, 19),
  labels: analogLabels(range(14, 19)),
})
// The DK core numbers pins by nRF port (P0.n is n, P1.n is 32 + n).
const NRF52840_DK_GPIO = boardPins({
  digital: range(0, 47).filter((pin) => ![0, 1, 5, 6, 7, 8, 17, 18, 19, 20, 21, 22, 23].includes(pin)),
  analog: [3, 4, 28, 29, 30, 31],
  labels: analogLabels([3, 4, 28, 29, 30, 31]),
  notes: {
    9: 'NFC1 pin when NFC is enabled',
    10: 'NFC2 pin when NFC is enabled',
    11: 'Button 1',
    12: 'Button 2',
    13: 'LED 1',
    14: 'LED 2',
    15: 'LED 3',
    16: 'LED 4',
    24: 'Button 3',
    25: 'Button 4',
  },
  unavailable: {
    0: 'Connected to the 32.768 kHz crystal',
    1: 'Connected to the 32.768 kHz crystal',
    5: 'Debug UART to the J-Link interface chip',
    6: 'Debug UART to the J-Link interface chip',
    7: 'Debug UART to the J-Link interface chip',
    8: 'Debug UART to the J-Link interface chip',
    17: 'Connected to integrated QSPI flash chip select',
    18: 'Reset',
    19: 'Connected to integrated QSPI flash clock',
    20: 'Connected to integrated QSPI flash IO0',
    21: 'Connected to integrated QSPI flash IO1',
    22: 'Connected to integrated QSPI flash IO2',
    23: 'Connected to integrated QSPI flash IO3',
  },
})
// The Feather core numbers pins as Arduino D numbers: A0 is 14, SDA is 22.
const FEATHER_NRF52840_GPIO = boardPins({
  digital: range(0, 26).filter((pin) => ![3, 4, 7, 8, 20].includes(pin)),
  analog: range(14, 21),
  labels: analogLabels(range(14, 21)),
  notes: { 2: 'NFC2 pad, set up as GPIO at the factory' },
  unavailable: {
    3: 'Connected to the red LED',
    4: 'Connected to the blue connection LED',
    7: 'Connected to the user switch',
    8: 'Connected to the on-board NeoPixel',
    20: 'Battery voltage divider (A6)',
    ...Object.fromEntries(range(27, 32).map((pin) => [pin, 'Connected to integrated QSPI flash'])),
    33: 'NFC1, an underside test point only',
    34: 'NeoPixel power switch',
  },
})
// The non-mbed XIAO core numbers its pads D0-D10 as 0-10; the rest are on the board.
const XIAO_NRF52840_GPIO = boardPins({
  digital: range(0, 10),
  analog: range(0, 5),
  labels: analogLabels(range(0, 5)),
  unavailable: {
    11: 'Connected to the red LED',
    12: 'Connected to the blue LED',
    13: 'Connected to the green LED',
    14: 'Battery-read enable',
    ...Object.fromEntries(range(15, 21).map((pin) => [pin, 'On-board only: the Sense model\'s IMU and microphone'])),
    22: 'Charge-current select',
    23: 'Charge status',
    ...Object.fromEntries(range(24, 29).map((pin) => [pin, 'Connected to integrated QSPI flash'])),
    30: 'NFC1, an underside pad',
    31: 'NFC2, an underside pad',
    32: 'Battery voltage sense',
  },
})

/** Complete capability catalogue for every built-in board. Custom boards are
 * intentionally absent and retain a conservative numeric fallback. */
export const BOARD_GPIO_BY_FQBN: Readonly<Record<string, BoardGpio>> = {
  'esp32:esp32:esp32s3': ESP32_S3_GPIO,
  'esp32:esp32:esp32': ESP32_GPIO,
  // Named boards that also have a physical profile in the Board node. Each
  // maps to its chip's table; the header differences live in the profile.
  'esp32:esp32:nodemcu-32s': ESP32_GPIO,
  'esp32:esp32:esp32wrover': ESP32_WROVER_GPIO,
  'esp32:esp32:lolin_s2_mini': ESP32_S2_GPIO,
  'esp32:esp32:lolin_s3': ESP32_S3_GPIO,
  'esp32:esp32:nano_nora': ESP32_S3_GPIO,
  'esp32:esp32:adafruit_feather_esp32s2': ESP32_S2_GPIO,
  'esp32:esp32:adafruit_feather_esp32s3': ESP32_S3_GPIO,
  'esp32:esp32:adafruit_qtpy_esp32s2': ESP32_S2_GPIO,
  'esp32:esp32:adafruit_feather_esp32_v2': ESP32_GPIO,
  'esp32:esp32:lolin_c3_mini': ESP32_C3_GPIO,
  'esp32:esp32:XIAO_ESP32C3': ESP32_C3_GPIO,
  'esp32:esp32:XIAO_ESP32C6': ESP32_C6_GPIO,
  'esp32:esp32:esp32doit-devkit-v1': ESP32_DEVKIT_V1_GPIO,
  'esp32:esp32:wt32-eth01': WT32_ETH01_GPIO,
  'esp32:esp32:esp32s2': ESP32_S2_GPIO,
  'esp32:esp32:esp32c3': ESP32_C3_GPIO,
  'esp32:esp32:esp32c6': ESP32_C6_GPIO,
  'esp32:esp32:esp32h2': ESP32_H2_GPIO,
  'esp8266:esp8266:nodemcuv2': ESP8266_GPIO,
  'esp8266:esp8266:huzzah': ESP8266_GPIO,
  'esp8266:esp8266:d1_mini': ESP8266_GPIO,
  'esp8266:esp8266:generic': ESP8266_GPIO,
  'esp8266:esp8266:d1': ESP8266_GPIO,
  'arduino:avr:uno': UNO_GPIO,
  'arduino:avr:nano': NANO_GPIO,
  'arduino:avr:leonardo': LEONARDO_GPIO,
  'arduino:avr:micro': LEONARDO_GPIO,
  'SparkFun:avr:promicro': LEONARDO_GPIO,
  'arduino:avr:mega': MEGA_GPIO,
  'arduino:megaavr:nona4809': NANO_EVERY_GPIO,
  'teensy:avr:teensy41': teensy(54, TEENSY_41_ANALOG),
  'teensy:avr:teensy40': teensy(39, TEENSY_40_ANALOG),
  'teensy:avr:teensyMM': teensy(45, TEENSY_40_ANALOG),
  'teensy:avr:teensy36': teensy(63, TEENSY_36_ANALOG),
  'teensy:avr:teensy35': teensy(63, TEENSY_36_ANALOG),
  'teensy:avr:teensy31': teensy(33, TEENSY_32_ANALOG),
  'teensy:avr:teensy30': teensy(33, TEENSY_30_ANALOG),
  'teensy:avr:teensyLC': teensy(26, TEENSY_LC_ANALOG),
  'rp2040:rp2040:rpipico': PICO_GPIO,
  'rp2040:rp2040:rpipico2': PICO_GPIO,
  'rp2040:rp2040:rpipicow': PICO_GPIO,
  'rp2040:rp2040:rpipico2w': PICO_GPIO,
  'rp2040:rp2040:adafruit_kb2040': KB2040_GPIO,
  'arduino:samd:nano_33_iot': NANO_33_IOT_GPIO,
  'arduino:samd:arduino_zero_native': ZERO_GPIO,
  'adafruit:samd:adafruit_feather_m0': FEATHER_M0_GPIO,
  'adafruit:samd:adafruit_feather_m0_express': FEATHER_M0_EXPRESS_GPIO,
  'adafruit:samd:adafruit_qtpy_m0': QTPY_M0_GPIO,
  'adafruit:samd:adafruit_feather_m4': FEATHER_M4_GPIO,
  'adafruit:samd:adafruit_grandcentral_m4': GRAND_CENTRAL_GPIO,
  'adafruit:samd:adafruit_matrixportal_m4': MATRIX_PORTAL_GPIO,
  'STMicroelectronics:stm32:bluepill_f103c8': BLUE_PILL_GPIO,
  'STMicroelectronics:stm32:blackpill_f411ce': BLACK_PILL_GPIO,
  'STMicroelectronics:stm32:nucleo_f429zi': NUCLEO_F4X9_GPIO,
  'STMicroelectronics:stm32:nucleo_f439zi': NUCLEO_F4X9_GPIO,
  'arduino:renesas_uno:unor4wifi': UNO_R4_GPIO,
  'arduino:renesas_uno:minima': UNO_R4_GPIO,
  'adafruit:nrf52:pca10056': NRF52840_DK_GPIO,
  'adafruit:nrf52:feather52840': FEATHER_NRF52840_GPIO,
  'Seeeduino:nrf52:xiaonRF52840': XIAO_NRF52840_GPIO,
}

export function pinSupports(pin: PinNote, capability: GpioCapability): boolean {
  // Custom-board tables saved before capability modeling only contained a
  // curated recommended list. Preserve that list's former permissive behavior.
  // Touch is never assumed: a pin with no capability list has no known touch pad.
  return pin.capabilities?.includes(capability) ?? capability !== 'touch'
}

export function pinDisplayLabel(pin: PinNote): string {
  return pin.label ? `${pin.label} (${pin.pin})` : `Pin ${pin.pin}`
}
