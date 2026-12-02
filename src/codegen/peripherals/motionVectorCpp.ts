import { sanitizePin } from '../hardwarePins'
import {
  formatMotionVectorAddress, motionVectorAddress, motionVectorDriver, motionVectorShakeCpp, motionVectorSpec,
} from '../../state/peripherals/motionVector'
import type { MotionVectorDriver } from '../../state/peripherals/motionVectorDevices'

/*
 * Accelerometer and gyroscope reads, straight off the registers over the
 * shared `Wire` bus. No library. One driver per chip family, each its own
 * helper block; a sketch carries only the blocks of the chips it reads.
 *
 * Every driver has the same two calls: `Begin(addr, accelCode, gyroCode)`
 * writes the full-scale ranges and starts the chip, and
 * `Read(addr, accelLsb, gyroLsb, out)` fills six floats, accel X/Y/Z in g and
 * gyro X/Y/Z in degrees per second, from counts over LSB per unit. A chip with
 * no gyroscope ignores the gyro arguments and leaves those three at 0.
 *
 * A sensor that does not answer sets `connected` false and keeps its last good
 * values, and is retried once a second rather than on every frame.
 */

/*
 * MPU-6050. Setup wakes the chip (PWR_MGMT_1 0x6B: clear SLEEP, take the gyro
 * X PLL as the clock) and writes the ranges. One 14-byte burst from
 * ACCEL_XOUT_H (0x3B) holds accel X/Y/Z, temperature and gyro X/Y/Z as
 * big-endian signed 16-bit counts, 32768 counts for full scale.
 */
export const MOTION_VECTOR_HELPER_CPP: readonly string[] = [
  '// MPU-6050 accelerometer and gyroscope over the shared I2C bus.',
  'static bool _mpuWrite(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _mpuBegin(uint8_t addr, uint8_t accelCode, uint8_t gyroCode) {',
  '  return _mpuWrite(addr, 0x6B, 0x01) && _mpuWrite(addr, 0x1C, (uint8_t)(accelCode << 3)) && _mpuWrite(addr, 0x1B, (uint8_t)(gyroCode << 3));',
  '}',
  'static bool _mpuRead(uint8_t addr, float accelLsb, float gyroLsb, float *out) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x3B);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 14) != 14) return false;',
  '  uint8_t b[14];',
  '  for (uint8_t i = 0; i < 14; ++i) b[i] = Wire.read();',
  '  for (uint8_t i = 0; i < 3; ++i) out[i] = (float)(int16_t)(((uint16_t)b[i * 2] << 8) | b[i * 2 + 1]) / accelLsb;',
  '  for (uint8_t i = 0; i < 3; ++i) out[3 + i] = (float)(int16_t)(((uint16_t)b[8 + i * 2] << 8) | b[9 + i * 2]) / gyroLsb;',
  '  return true;',
  '}',
]

/*
 * LSM6DS3 family. CTRL3_C (0x12) keeps the two halves of a count from
 * different samples (block data update) and steps the register address on a
 * burst. CTRL1_XL (0x10) and CTRL2_G (0x11) each take 104 samples a second in
 * the top four bits and the full-scale code in bits 3:2. One 12-byte burst
 * from OUTX_L_G (0x22) holds gyro X/Y/Z then accel X/Y/Z, little-endian.
 */
export const MOTION_VECTOR_LSM6DS_HELPER_CPP: readonly string[] = [
  '// LSM6DS3-family accelerometer and gyroscope over the shared I2C bus.',
  'static bool _lsmWrite(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _lsmBegin(uint8_t addr, uint8_t accelCode, uint8_t gyroCode) {',
  '  return _lsmWrite(addr, 0x12, 0x44) && _lsmWrite(addr, 0x10, (uint8_t)(0x40 | (accelCode << 2))) && _lsmWrite(addr, 0x11, (uint8_t)(0x40 | (gyroCode << 2)));',
  '}',
  'static bool _lsmRead(uint8_t addr, float accelLsb, float gyroLsb, float *out) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x22);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 12) != 12) return false;',
  '  uint8_t b[12];',
  '  for (uint8_t i = 0; i < 12; ++i) b[i] = Wire.read();',
  '  for (uint8_t i = 0; i < 3; ++i) out[i] = (float)(int16_t)(((uint16_t)b[7 + i * 2] << 8) | b[6 + i * 2]) / accelLsb;',
  '  for (uint8_t i = 0; i < 3; ++i) out[3 + i] = (float)(int16_t)(((uint16_t)b[1 + i * 2] << 8) | b[i * 2]) / gyroLsb;',
  '  return true;',
  '}',
]

/*
 * LIS3DH and LIS2DH12: three axes of acceleration, no gyroscope. CTRL_REG1
 * (0x20) takes 100 samples a second with all three axes on. CTRL_REG4 (0x23)
 * sets block data update, the full-scale code in bits 5:4 and high-resolution
 * mode. One 6-byte burst from OUT_X_L (0x28, with bit 7 set so the address
 * steps) holds X/Y/Z, little-endian, as 12 bits left-aligned in 16.
 */
export const MOTION_VECTOR_LIS3DH_HELPER_CPP: readonly string[] = [
  '// LIS3DH accelerometer over the shared I2C bus.',
  'static bool _lisWrite(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _lisBegin(uint8_t addr, uint8_t accelCode, uint8_t) {',
  '  return _lisWrite(addr, 0x20, 0x57) && _lisWrite(addr, 0x23, (uint8_t)(0x88 | (accelCode << 4)));',
  '}',
  'static bool _lisRead(uint8_t addr, float accelLsb, float, float *out) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0xA8);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 6) != 6) return false;',
  '  uint8_t b[6];',
  '  for (uint8_t i = 0; i < 6; ++i) b[i] = Wire.read();',
  '  for (uint8_t i = 0; i < 3; ++i) out[i] = (float)(int16_t)(((uint16_t)b[1 + i * 2] << 8) | b[i * 2]) / accelLsb;',
  '  return true;',
  '}',
]

interface MotionDriverCpp {
  helper: readonly string[]
  prefix: string
  /** The full-scale select code for an accelerometer range in g. */
  accelCode: Readonly<Record<number, number>>
  /** The same for a gyroscope range in degrees per second; empty for a chip with none. */
  gyroCode: Readonly<Record<number, number>>
  /** 16-bit counts per g at a range. */
  accelLsb: (rangeG: number) => number
  /** 16-bit counts per degree per second at a range. */
  gyroLsb: (rangeDps: number) => number
}

const DRIVERS: Readonly<Record<MotionVectorDriver, MotionDriverCpp>> = {
  // 16384 LSB/g at 2 g and 131 LSB/deg/s at 250: full scale is the whole count range.
  mpu6050: {
    helper: MOTION_VECTOR_HELPER_CPP, prefix: '_mpu',
    accelCode: { 2: 0, 4: 1, 8: 2, 16: 3 }, gyroCode: { 250: 0, 500: 1, 1000: 2, 2000: 3 },
    accelLsb: (rangeG) => 32768 / rangeG, gyroLsb: (rangeDps) => 32768 / rangeDps,
  },
  // The accelerometer's codes are not in order: 16 g is 01. The gyroscope
  // gives 8.75 mdps a count at 250 deg/s, a little more than its nominal range.
  lsm6ds: {
    helper: MOTION_VECTOR_LSM6DS_HELPER_CPP, prefix: '_lsm',
    accelCode: { 2: 0, 16: 1, 4: 2, 8: 3 }, gyroCode: { 250: 0, 500: 1, 1000: 2, 2000: 3 },
    accelLsb: (rangeG) => 32768 / rangeG, gyroLsb: (rangeDps) => 1000 / (8.75 * (rangeDps / 250)),
  },
  // High-resolution mode: 1, 2 and 4 mg a 12-bit count at 2, 4 and 8 g, and 12 mg at 16 g.
  lis3dh: {
    helper: MOTION_VECTOR_LIS3DH_HELPER_CPP, prefix: '_lis',
    accelCode: { 2: 0, 4: 1, 8: 2, 16: 3 }, gyroCode: {},
    accelLsb: (rangeG) => 16000 / ({ 2: 1, 4: 2, 8: 4, 16: 12 }[rangeG] ?? 1), gyroLsb: () => 1,
  },
}

/** The driver code for exactly the motion chips a sketch reads, each a whole block, each once. */
export function motionVectorHelperBlocksCpp(sensors: readonly Record<string, unknown>[]): string[] {
  const used = new Set(sensors.flatMap((props) => {
    const driver = motionVectorDriver(props.partId)
    return driver ? [driver] : []
  }))
  return (Object.keys(DRIVERS) as MotionVectorDriver[]).filter((driver) => used.has(driver)).map((driver) => DRIVERS[driver].helper.join('\n'))
}

export function motionVectorAddressCpp(props: Record<string, unknown>): string {
  const spec = motionVectorSpec(props.partId)
  if (!spec) return ''
  return formatMotionVectorAddress(motionVectorAddress(props) ?? spec.defaultI2cAddress)
}

export function motionVectorSetupCpp(props: Record<string, unknown>): string {
  return `  Wire.begin(${sanitizePin(props.sdaPin, 21)}, ${sanitizePin(props.sclPin, 22)});  // ${motionVectorSpec(props.partId)?.device ?? 'Motion sensor'} I2C bus`
}

export function motionVectorLoopCpp(
  props: Record<string, unknown>,
  id: string,
  local: (port: 'accelX' | 'accelY' | 'accelZ' | 'gyroX' | 'gyroY' | 'gyroZ' | 'shake' | 'connected') => string,
): string[] {
  const spec = motionVectorSpec(props.partId)
  const kind = motionVectorDriver(props.partId)
  if (!spec || !kind) return []
  const driver = DRIVERS[kind]
  const p = driver.prefix
  const address = motionVectorAddressCpp(props)
  const gyroRange = spec.gyroRangeDps
  const accelLsb = driver.accelLsb(spec.accelRangeG).toFixed(1)
  const gyroLsb = gyroRange === undefined ? '1.0' : driver.gyroLsb(gyroRange).toFixed(3)
  const accelCode = driver.accelCode[spec.accelRangeG] ?? 0
  const gyroCode = gyroRange === undefined ? 0 : driver.gyroCode[gyroRange] ?? 0
  return [
    `  static bool ${p}Ready_${id} = false, ${p}Tried_${id} = false; static uint32_t ${p}T_${id} = 0;`,
    `  static float ${p}V_${id}[6] = {0.0f, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f};`,
    `  if (!${p}Ready_${id} && (!${p}Tried_${id} || millis() - ${p}T_${id} >= 1000)) {`,
    `    ${p}Tried_${id} = true; ${p}T_${id} = millis();`,
    `    ${p}Ready_${id} = ${p}Begin(${address}, ${accelCode}, ${gyroCode});`,
    '  }',
    `  if (${p}Ready_${id} && !${p}Read(${address}, ${accelLsb}f, ${gyroLsb}f, ${p}V_${id})) ${p}Ready_${id} = false;`,
    `  float ${local('accelX')} = ${p}V_${id}[0], ${local('accelY')} = ${p}V_${id}[1], ${local('accelZ')} = ${p}V_${id}[2];`,
    `  float ${local('gyroX')} = ${p}V_${id}[3], ${local('gyroY')} = ${p}V_${id}[4], ${local('gyroZ')} = ${p}V_${id}[5];`,
    `  float ${local('shake')} = ${motionVectorShakeCpp(`${p}V_${id}[0]`, `${p}V_${id}[1]`, `${p}V_${id}[2]`)};`,
    `  bool ${local('connected')} = ${p}Ready_${id};`,
  ]
}
