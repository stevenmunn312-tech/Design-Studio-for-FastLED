/**
 * Which pins `analogWrite` can dim, on the boards where only some can.
 *
 * On any other pin of these boards `analogWrite` just switches the pin fully on
 * or off. A board missing here either dims on every output (ESP32, ESP8266,
 * RP2040, nRF52840) or has no verified list (Nano 33 IoT, MatrixPortal M4), and
 * no claim is made about it.
 */
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)

const AVR_328 = [3, 5, 6, 9, 10, 11]
const ATMEGA32U4 = [3, 5, 6, 9, 10, 11, 13]
const TEENSY_4 = [...range(0, 15), 18, 19, ...range(22, 25), 28, 29, ...range(33, 39)]
const NUCLEO_144 = [3, 5, 6, ...range(9, 18), 20, 21, 22, 23, 25, 26, 28, 29, 32, 33, 35, 36, 38, 39, 40,
  42, 43, 44, 58, 59, 61, 62, 63, 71, 72, 73, 77, 83, ...range(86, 92)]

/** From each core's `digitalPinHasPWM`, or the pin's timer in the variant table. */
export const BOARD_PWM_PINS: Readonly<Record<string, readonly number[]>> = {
  'arduino-uno-r3-dip': AVR_328,
  'arduino-uno-r3-smd': AVR_328,
  'arduino-nano-classic': AVR_328,
  'arduino-mega-2560-rev3': [...range(2, 13), 44, 45, 46],
  'arduino-leonardo': ATMEGA32U4,
  'arduino-micro': ATMEGA32U4,
  'sparkfun-pro-micro-5v': [3, 5, 6, 9, 10],
  'arduino-nano-every': [3, 5, 6, 9, 10],
  'arduino-uno-r4-minima': AVR_328,
  'arduino-uno-r4-wifi': AVR_328,
  'arduino-zero': [...range(3, 13), 15, 16, ...range(38, 41)],
  'adafruit-feather-m0-express': [...range(3, 6), ...range(8, 13), 15, 16, ...range(20, 23), 40],
  'adafruit-feather-m4-express': [0, 1, 4, 5, 6, ...range(9, 13), ...range(16, 19), 21, 22],
  'adafruit-grand-central-m4': [...range(2, 10), 12, 13, 14, 18, 19, ...range(23, 28), 30, 31, 34, 35, 38, 39,
    ...range(59, 63), 69, 87],
  'adafruit-qt-py-m0': [...range(2, 10), ...range(14, 17)],
  'teensy-lc': [3, 4, 6, 9, 10, 16, 17, 20, 22, 23],
  'teensy-3-2': [...range(3, 6), 9, 10, ...range(20, 23), 25, 32],
  'teensy-3-6': [...range(2, 10), 14, 16, 17, ...range(20, 23), 29, 30, ...range(35, 38)],
  'teensy-4-0': TEENSY_4,
  'teensy-4-1': [...range(0, 15), 18, 19, ...range(22, 25), 28, 29, 33, 36, 37, ...range(42, 47), 51, 54],
  'stm32-blue-pill-f103c8': [...range(0, 7), 9, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, ...range(26, 31)],
  'weact-black-pill-f411ce': [0, 1, 2, 3, ...range(5, 11), 15, 16, 17, ...range(19, 26), 28, 29, 30],
  'stm32-nucleo-f429zi': NUCLEO_144,
  'stm32-nucleo-f439zi': NUCLEO_144,
}

/** Whether `analogWrite` dims `pin` on this board, as far as is known. */
export function pinCanDim(profile: { id: string } | undefined, pin: number): boolean {
  const pins = profile ? BOARD_PWM_PINS[profile.id] : undefined
  return !pins || pins.includes(pin)
}
