// The motion chips an Accel & Gyro node can be, and the driver each is read with.
//
// A leaf module with no imports, for the same reason as environmentDevices.ts:
// the part type registry reads the chip names while the catalogue is loading.
// The drivers are in src/codegen/peripherals/motionVectorCpp.ts. Names that
// share a driver share its registers.

export type MotionVectorDriver = 'mpu6050' | 'lsm6ds' | 'lis3dh'

export const MOTION_VECTOR_DRIVER_BY_DEVICE: Readonly<Record<string, MotionVectorDriver>> = {
  'MPU-6050': 'mpu6050',
  // ST's six-axis family: the same control and output registers throughout.
  LSM6DS3: 'lsm6ds',
  'LSM6DS3TR-C': 'lsm6ds',
  LSM6DSO: 'lsm6ds',
  LSM6DSOX: 'lsm6ds',
  // Three-axis accelerometers: no gyroscope.
  LIS3DH: 'lis3dh',
  LIS2DH12: 'lis3dh',
}

/** The chip names an Accel & Gyro part may carry (the type's devices list in partTypes.ts). */
export const MOTION_VECTOR_DEVICES: readonly string[] = Object.keys(MOTION_VECTOR_DRIVER_BY_DEVICE)

/** The drivers whose chip has no gyroscope: its three rotation outputs read 0. */
const ACCEL_ONLY: ReadonlySet<MotionVectorDriver> = new Set(['lis3dh'])

export function motionVectorDriverHasGyro(driver: MotionVectorDriver): boolean {
  return !ACCEL_ONLY.has(driver)
}

export const MOTION_VECTOR_ACCEL_RANGES_G: readonly number[] = [2, 4, 8, 16]
export const MOTION_VECTOR_GYRO_RANGES_DPS: readonly number[] = [250, 500, 1000, 2000]

/**
 * Why a `motionVectorSensor` block cannot be used, or null when it can. Every
 * driver sets its full scale from a fixed list of codes, so a range outside
 * the list has no setting. A chip with a gyroscope states its range; one
 * without leaves it out, and a part must not claim a gyroscope its chip lacks.
 */
export function motionVectorBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const driver = MOTION_VECTOR_DRIVER_BY_DEVICE[String(b.device)]
  if (!driver) return null // an unknown device is the part-type registry's finding
  if (!MOTION_VECTOR_ACCEL_RANGES_G.includes(Number(b.accelRangeG))) return `accelRangeG must be one of ${MOTION_VECTOR_ACCEL_RANGES_G.join(', ')}`
  if (!motionVectorDriverHasGyro(driver)) {
    return b.gyroRangeDps === undefined ? null : `gyroRangeDps: a ${String(b.device)} has no gyroscope`
  }
  if (!MOTION_VECTOR_GYRO_RANGES_DPS.includes(Number(b.gyroRangeDps))) return `gyroRangeDps must be one of ${MOTION_VECTOR_GYRO_RANGES_DPS.join(', ')}`
  return null
}
