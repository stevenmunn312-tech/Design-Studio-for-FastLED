import {
  formatLightSensorAddress,
  LIGHT_DRIVER_BY_DEVICE,
  lightSensorAddress,
  lightSensorDevice,
  lightSensorMaxLux,
  lightSensorTransport,
  BH1750_DEFAULT_ADDRESS,
  type LightDriver,
} from '../../state/peripherals/lightSensor'
import { analogPinLevelCpp } from '../hardwarePins'

/**
 * BH1750 support uses the chip's small command protocol directly. Continuous
 * high-resolution mode produces a fresh 16-bit sample in at most 180 ms and
 * the datasheet's 1.2 divisor converts that sample to lux.
 */
export const LIGHT_SENSOR_HELPER_CPP: readonly string[] = [
  '// BH1750 ambient light sensor: continuous high-resolution readings over I2C.',
  'static void _bh1750Begin(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x01); Wire.endTransmission();  // power on',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x10); Wire.endTransmission();  // continuous high resolution',
  '}',
  'static bool _bh1750Read(uint8_t addr, float &lux) {',
  '  if (Wire.requestFrom((int)addr, 2) != 2) { lux = 0.0f; return false; }',
  '  uint16_t raw = ((uint16_t)Wire.read() << 8) | (uint16_t)Wire.read();',
  '  lux = (float)raw / 1.2f;',
  '  return true;',
  '}',
]

/**
 * VEML7700: a 16-bit count at command code 0x04, low byte first. Set to gain
 * 1/8 and 100 ms integration, its widest range, where the datasheet's
 * resolution is 0.4608 lux a count. Above about 1000 lux the sensor reads low,
 * and Vishay's application note gives the polynomial that corrects it.
 */
const VEML7700_HELPER_CPP: readonly string[] = [
  '// VEML7700 ambient light sensor: gain 1/8, 100 ms integration, over I2C.',
  'static void _vemlBegin(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x10); Wire.endTransmission();',
  '}',
  'static bool _vemlRead(uint8_t addr, float &lux) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x04);',
  '  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)addr, 2) != 2) { lux = 0.0f; return false; }',
  '  uint16_t raw = (uint16_t)Wire.read(); raw |= (uint16_t)Wire.read() << 8;',
  '  float x = (float)raw * 0.4608f;',
  '  lux = (((6.0135e-13f * x - 9.3924e-9f) * x + 8.1488e-5f) * x + 1.0023f) * x;',
  '  return true;',
  '}',
]

/**
 * TSL2591: two 16-bit channels, visible plus infrared and infrared alone, from
 * register 0x14 (command 0xA0 | register), integrated for 100 ms. The gain
 * steps to the light, so one sensor reads from a dark room to direct sun:
 * 1x, 25x, 428x and 9876x (control register 0x01, bits 5:4). A count of 33000
 * or more steps it down one place; a count that would stay under 22000 at the
 * next gain steps it up. Each step disables and re-enables the ALS, so the next
 * read (150 ms on) is a whole integration at the new gain, and the last good
 * reading is held over a clipped one. Lux is the usual two-channel estimate,
 * counts per lux = 100 ms x gain / 408. Clipped at 1x, about 88000 lux, it
 * reports that top of its range.
 */
const TSL2591_HELPER_CPP: readonly string[] = [
  '// TSL2591 light sensor: 100 ms integration over I2C, its gain stepped to the light.',
  'static const float _tslCountsPerLux[4] = {0.2451f, 6.1275f, 104.9020f, 2420.5882f};  // 100 ms x gain / 408',
  'static void _tslSetGain(uint8_t addr, uint8_t gain) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA0); Wire.write((uint8_t)0x01); Wire.endTransmission();  // ALS off',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA1); Wire.write((uint8_t)(gain << 4)); Wire.endTransmission();  // gain, 100 ms',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA0); Wire.write((uint8_t)0x03); Wire.endTransmission();  // power and ALS on',
  '}',
  'static void _tslBegin(uint8_t addr) {',
  '  _tslSetGain(addr, 1);',
  '}',
  'static bool _tslRead(uint8_t addr, float &lux, uint8_t &gain) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xB4);',
  '  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)addr, 4) != 4) { lux = 0.0f; return false; }',
  '  uint16_t full = (uint16_t)Wire.read(); full |= (uint16_t)Wire.read() << 8;',
  '  uint16_t ir = (uint16_t)Wire.read(); ir |= (uint16_t)Wire.read() << 8;',
  '  // 36863 is a full count at 100 ms: a clipped reading keeps the last good one,',
  '  // except at 1x, where it is the top of the range.',
  '  if (full < 36863) {',
  '    lux = full == 0 ? 0.0f : ((float)full - (float)ir) * (1.0f - (float)ir / (float)full) / _tslCountsPerLux[gain];',
  '    if (lux < 0.0f) lux = 0.0f;',
  '  } else if (gain == 0) {',
  '    lux = 88000.0f;',
  '  }',
  '  if (full >= 33000 && gain > 0) _tslSetGain(addr, --gain);',
  '  else if (gain < 3 && (float)full * (_tslCountsPerLux[gain + 1] / _tslCountsPerLux[gain]) < 22000.0f) _tslSetGain(addr, ++gain);',
  '  return true;',
  '}',
]

const DRIVERS: Readonly<Record<LightDriver, { helper: readonly string[]; prefix: string; readEveryMs: number }>> = {
  // The BH1750 converts in at most 180 ms; the other two integrate for 100 ms.
  bh1750: { helper: LIGHT_SENSOR_HELPER_CPP, prefix: '_bh1750', readEveryMs: 180 },
  veml7700: { helper: VEML7700_HELPER_CPP, prefix: '_veml', readEveryMs: 150 },
  tsl2591: { helper: TSL2591_HELPER_CPP, prefix: '_tsl', readEveryMs: 150 },
}

/** The driver a node's part is read with; null for an LDR, an unknown part or an unknown chip. */
export function lightSensorDriver(props: Record<string, unknown>): LightDriver | null {
  if (lightSensorTransport(props.partId) !== 'i2c') return null
  const device = lightSensorDevice(props.partId)
  return device ? LIGHT_DRIVER_BY_DEVICE[device] ?? null : null
}

/** The driver code for exactly the lux chips a sketch reads, each a whole block, each once. */
export function lightSensorHelperBlocksCpp(sensors: readonly Record<string, unknown>[]): string[] {
  const used = new Set(sensors.flatMap((props) => {
    const driver = lightSensorDriver(props)
    return driver ? [driver] : []
  }))
  return (Object.keys(DRIVERS) as LightDriver[]).filter((driver) => used.has(driver)).map((driver) => DRIVERS[driver].helper.join('\n'))
}

export function lightSensorAddressCpp(props: Record<string, unknown>): string {
  return formatLightSensorAddress(lightSensorAddress(props) ?? BH1750_DEFAULT_ADDRESS)
}

export function lightSensorSetupCpp(props: Record<string, unknown>): string[] {
  const driver = lightSensorDriver(props)
  if (!driver) return []
  return [`  ${DRIVERS[driver].prefix}Begin(${lightSensorAddressCpp(props)});`]
}

export function lightSensorLoopCpp(
  props: Record<string, unknown>,
  nodeId: string,
  local: (port: 'level' | 'lux') => string,
): string[] {
  const driver = lightSensorDriver(props)
  if (!driver) {
    const pin = analogPinLevelCpp(props.pin, 4)
    return [
      ...pin.prelude,
      `  float ${local('level')} = ${pin.level};`,
      `  float ${local('lux')} = 0.0f;`,
    ]
  }
  const address = lightSensorAddressCpp(props)
  const maxLux = lightSensorMaxLux(props.maxLux).toFixed(1)
  const { prefix, readEveryMs } = DRIVERS[driver]
  const safeId = nodeId.replace(/[^a-zA-Z0-9_]/g, '_')
  // The BH1750's timer keeps the name sketches have always carried.
  const timer = `${driver === 'bh1750' ? '_bhLast' : '_luxLast'}_${safeId}`
  // A TSL2591 keeps the gain it has stepped to per sensor: two on a multiplexer share an address.
  const gain = `_tslGain_${safeId}`
  return [
    `  static float ${local('lux')} = 0.0f;`,
    `  static uint32_t ${timer} = 0;`,
    ...(driver === 'tsl2591' ? [`  static uint8_t ${gain} = 1;  // _tslBegin starts at 25x`] : []),
    `  if (${timer} == 0 || (uint32_t)(millis() - ${timer}) >= ${readEveryMs}u) {`,
    `    ${timer} = millis();`,
    `    ${prefix}Read(${address}, ${local('lux')}${driver === 'tsl2591' ? `, ${gain}` : ''});`,
    '  }',
    `  float ${local('level')} = constrain(${local('lux')} / ${maxLux}f, 0.0f, 1.0f);`,
  ]
}
