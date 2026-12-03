import { sanitizePin } from '../hardwarePins'
import {
  TOUCH_PAD_PAD_COUNT, formatTouchPadAddress, touchPadAddress, touchPadChip, touchPadPadIndex, touchPadPadPort, touchPadSpec,
  touchPadGainIndex, touchPadThreshold,
} from '../../state/peripherals/touchPad'
import type { TouchPadDriver } from '../../state/peripherals/touchPadDevices'

/** The per-electrode outputs to publish: those in `ports`, or every one when unknown. */
export function touchPadPadsRead(ports?: ReadonlySet<string>): number[] {
  if (!ports) return Array.from({ length: TOUCH_PAD_PAD_COUNT }, (_, electrode) => electrode)
  return [...ports].map(touchPadPadIndex).filter((electrode): electrode is number => electrode !== null)
    .sort((a, b) => a - b)
}

/*
 * MPR121 touch reads, straight off the registers over the shared `Wire` bus.
 *
 * No library. Begin soft-resets the chip (0x80 <- 0x63), reads CONFIG2 (0x5D) and
 * accepts it only if it holds the 0x24 reset value, which proves an MPR121 is
 * answering. It then stops the chip (ECR 0x5E <- 0x00), writes the baseline
 * filter, debounce, configuration, auto-configuration limits and the touch and
 * release thresholds for every electrode, and starts it with all twelve electrodes
 * enabled (ECR <- 0x8F). Those values are the ones Adafruit's library ships.
 *
 * One two-byte read from 0x00 holds the touch status: bit n is electrode n.
 *
 * A sensor that does not answer sets `connected` false, reads as untouched, and is
 * retried once a second rather than on every frame. `electrode` is the lowest
 * touched electrode and keeps its last value after release.
 */
export const TOUCH_PAD_HELPER_CPP: readonly string[] = [
  '// MPR121 capacitive touch controller over the shared I2C bus.',
  'static bool _mprWrite(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _mprBegin(uint8_t addr, uint8_t touch, uint8_t release) {',
  '  if (!_mprWrite(addr, 0x80, 0x63)) return false;',
  '  delay(2);',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x5D);',
  '  if (Wire.endTransmission() != 0 || Wire.requestFrom((int)addr, 1) != 1 || Wire.read() != 0x24) return false;',
  '  static const uint8_t cfg[] = {',
  '    0x2B, 0x01, 0x2C, 0x01, 0x2D, 0x0E, 0x2E, 0x00, 0x2F, 0x01, 0x30, 0x05, 0x31, 0x01, 0x32, 0x00,',
  '    0x33, 0x00, 0x34, 0x00, 0x35, 0x00, 0x5B, 0x00, 0x5C, 0x10, 0x5D, 0x20,',
  '    0x7B, 0x0B, 0x7D, 200, 0x7E, 130, 0x7F, 180};',
  '  bool ok = _mprWrite(addr, 0x5E, 0x00);',
  '  for (uint8_t i = 0; i < sizeof(cfg); i += 2) ok = ok && _mprWrite(addr, cfg[i], cfg[i + 1]);',
  '  for (uint8_t i = 0; i < 12; ++i) ok = ok && _mprWrite(addr, 0x41 + 2 * i, touch) && _mprWrite(addr, 0x42 + 2 * i, release);',
  '  return ok && _mprWrite(addr, 0x5E, 0x8F);',
  '}',
  'static bool _mprRead(uint8_t addr, uint16_t *touched) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x00);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 2) != 2) return false;',
  '  uint8_t lo = Wire.read();',
  '  uint8_t hi = Wire.read();',
  '  *touched = (uint16_t)((((uint16_t)hi << 8) | lo) & 0x0FFF);',
  '  return true;',
  '}',
]

/*
 * CAP1188: eight electrodes, each with an LED output. Begin accepts the chip
 * only if its product id (0xFD) reads 0x50. It then lets more than one
 * electrode be touched at once (0x2A <- 0x00; the chip blocks a second touch
 * by default), links each LED to its own electrode (0x72 <- 0xFF) and writes
 * the touch threshold for every electrode (0x30 to 0x37, seven bits). The chip
 * has no release threshold: an electrode releases at a fixed fraction of its
 * touch threshold, so its slot carries the main control value instead: the
 * gain (the node's Sensitivity) in bits 7:6, 1x to 8x.
 *
 * The touch status (0x03) holds bit n for electrode n, and a bit stays set
 * until the interrupt flag in the main control register (0x00) is cleared. So
 * each read is followed by that clear, written with the same gain so it holds,
 * and a bit is still set at the next read only while its electrode is still
 * touched.
 */
export const TOUCH_PAD_CAP1188_HELPER_CPP: readonly string[] = [
  '// CAP1188 capacitive touch controller over the shared I2C bus.',
  'static bool _capWrite(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _capBegin(uint8_t addr, uint8_t touch, uint8_t control) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xFD);',
  '  if (Wire.endTransmission() != 0 || Wire.requestFrom((int)addr, 1) != 1 || Wire.read() != 0x50) return false;',
  '  bool ok = _capWrite(addr, 0x2A, 0x00) && _capWrite(addr, 0x72, 0xFF);',
  '  for (uint8_t i = 0; i < 8; ++i) ok = ok && _capWrite(addr, 0x30 + i, touch);',
  '  return ok && _capWrite(addr, 0x00, control);',
  '}',
  'static bool _capRead(uint8_t addr, uint16_t *touched, uint8_t control) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x03);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 1) != 1) return false;',
  '  *touched = (uint16_t)Wire.read();',
  '  return _capWrite(addr, 0x00, control);',
  '}',
]

const DRIVERS: Readonly<Record<TouchPadDriver, { helper: readonly string[]; prefix: string }>> = {
  mpr121: { helper: TOUCH_PAD_HELPER_CPP, prefix: '_mpr' },
  cap1188: { helper: TOUCH_PAD_CAP1188_HELPER_CPP, prefix: '_cap' },
}

/** The driver code for exactly the touch controllers a sketch reads, each a whole block, each once. */
export function touchPadHelperBlocksCpp(sensors: readonly Record<string, unknown>[]): string[] {
  const used = new Set(sensors.flatMap((props) => {
    const chip = touchPadChip(props.partId)
    return chip ? [chip.driver] : []
  }))
  return (Object.keys(DRIVERS) as TouchPadDriver[]).filter((driver) => used.has(driver)).map((driver) => DRIVERS[driver].helper.join('\n'))
}

export function touchPadAddressCpp(props: Record<string, unknown>): string {
  const spec = touchPadSpec(props.partId)
  if (!spec) return ''
  return formatTouchPadAddress(touchPadAddress(props) ?? spec.defaultI2cAddress)
}

export function touchPadSetupCpp(props: Record<string, unknown>): string {
  return `  Wire.begin(${sanitizePin(props.sdaPin, 21)}, ${sanitizePin(props.sclPin, 22)});  // ${touchPadSpec(props.partId)?.device ?? 'Touch pad'} I2C bus`
}

/**
 * `pads` are the per-electrode outputs to publish: only the ones something
 * reads, so an unwired Pad costs nothing.
 */
export function touchPadLoopCpp(
  props: Record<string, unknown>,
  id: string,
  local: (port: string) => string,
  pads: readonly number[] = [],
): string[] {
  const address = touchPadAddressCpp(props)
  const touch = touchPadThreshold(props, 'touch')
  const release = touchPadThreshold(props, 'release')
  const chip = touchPadChip(props.partId)
  if (touch === null || release === null || !chip) return []
  const p = DRIVERS[chip.driver].prefix
  // A CAP1188 takes its main control value (gain in bits 7:6) where an MPR121 takes its release threshold.
  const control = `0x${(touchPadGainIndex(props) << 6).toString(16).padStart(2, '0').toUpperCase()}`
  const second = chip.driver === 'cap1188' ? control : String(release)
  const readExtra = chip.driver === 'cap1188' ? `, ${control}` : ''
  return [
    `  static bool ${p}Ready_${id} = false, ${p}Tried_${id} = false; static uint32_t ${p}T_${id} = 0;`,
    `  static uint16_t ${p}Bits_${id} = 0; static float ${p}Last_${id} = 0.0f;`,
    `  if (!${p}Ready_${id} && (!${p}Tried_${id} || millis() - ${p}T_${id} >= 1000)) {`,
    `    ${p}Tried_${id} = true; ${p}T_${id} = millis();`,
    `    ${p}Ready_${id} = ${p}Begin(${address}, ${touch}, ${second});`,
    '  }',
    `  if (${p}Ready_${id} && !${p}Read(${address}, &${p}Bits_${id}${readExtra})) ${p}Ready_${id} = false;`,
    `  if (!${p}Ready_${id}) ${p}Bits_${id} = 0;`,
    `  uint8_t ${p}N_${id} = 0; int8_t ${p}First_${id} = -1;`,
    `  for (uint8_t i = 0; i < ${chip.electrodes}; ++i) if (${p}Bits_${id} & (1u << i)) { if (${p}First_${id} < 0) ${p}First_${id} = (int8_t)i; ++${p}N_${id}; }`,
    `  if (${p}First_${id} >= 0) ${p}Last_${id} = (float)${p}First_${id};`,
    `  float ${local('electrode')} = ${p}Last_${id};`,
    `  bool ${local('touched')} = ${p}N_${id} > 0;`,
    `  float ${local('count')} = (float)${p}N_${id};`,
    `  bool ${local('connected')} = ${p}Ready_${id};`,
    ...pads.map((electrode) => `  bool ${local(touchPadPadPort(electrode))} = (${p}Bits_${id} & (1u << ${electrode})) != 0;`),
  ]
}
