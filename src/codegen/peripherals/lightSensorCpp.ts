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
import { sanitizePin } from '../hardwarePins'
import { ANALOG_FULL_SCALE_CPP, analogLevelCpp } from '../helpers/analogReadCpp'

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
 * register 0x14 (command 0xA0 | register). Medium gain (25x) and 100 ms
 * integration suit a room: about 0.16 lux a count, saturating near 6000 lux.
 * Lux is the usual two-channel estimate, counts per lux = 100 ms x 25 / 408.
 */
const TSL2591_HELPER_CPP: readonly string[] = [
  '// TSL2591 light sensor: medium gain, 100 ms integration, over I2C.',
  'static void _tslBegin(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA1); Wire.write((uint8_t)0x10); Wire.endTransmission();  // 25x gain, 100 ms',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA0); Wire.write((uint8_t)0x03); Wire.endTransmission();  // power on, ALS on',
  '}',
  'static bool _tslRead(uint8_t addr, float &lux) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xB4);',
  '  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)addr, 4) != 4) { lux = 0.0f; return false; }',
  '  uint16_t full = (uint16_t)Wire.read(); full |= (uint16_t)Wire.read() << 8;',
  '  uint16_t ir = (uint16_t)Wire.read(); ir |= (uint16_t)Wire.read() << 8;',
  '  // 36863 is a full count at 100 ms: the reading is clipped, so report the top of the range.',
  '  if (full >= 36863) { lux = 6000.0f; return true; }',
  '  lux = full == 0 ? 0.0f : ((float)full - (float)ir) * (1.0f - (float)ir / (float)full) / 6.1275f;',
  '  if (lux < 0.0f) lux = 0.0f;',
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
    return [
      ...ANALOG_FULL_SCALE_CPP,
      `  float ${local('level')} = ${analogLevelCpp(sanitizePin(props.pin, 4))};`,
      `  float ${local('lux')} = 0.0f;`,
    ]
  }
  const address = lightSensorAddressCpp(props)
  const maxLux = lightSensorMaxLux(props.maxLux).toFixed(1)
  const { prefix, readEveryMs } = DRIVERS[driver]
  // The BH1750's timer keeps the name sketches have always carried.
  const timer = `${driver === 'bh1750' ? '_bhLast' : '_luxLast'}_${nodeId.replace(/[^a-zA-Z0-9_]/g, '_')}`
  return [
    `  static float ${local('lux')} = 0.0f;`,
    `  static uint32_t ${timer} = 0;`,
    `  if (${timer} == 0 || (uint32_t)(millis() - ${timer}) >= ${readEveryMs}u) {`,
    `    ${timer} = millis();`,
    `    ${prefix}Read(${address}, ${local('lux')});`,
    '  }',
    `  float ${local('level')} = constrain(${local('lux')} / ${maxLux}f, 0.0f, 1.0f);`,
  ]
}
