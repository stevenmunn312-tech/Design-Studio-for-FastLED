import { partById, type PartMotionVectorSpec } from '../../build/parts/partCatalogue'
import { partIdOrDefault } from './partSpec'
import { MOTION_VECTOR_DRIVER_BY_DEVICE, type MotionVectorDriver } from './motionVectorDevices'

export const MPU6050_PART_ID = 'gy-521-mpu6050-module'

/** The part's motion block; `null` for an unknown part (a missing id is the default part). */
export function motionVectorSpec(partId: unknown): PartMotionVectorSpec | null {
  return partById(partIdOrDefault(partId, MPU6050_PART_ID))?.motionVectorSensor ?? null
}

/** The driver a part's chip is read with; null for an unknown part or an unknown chip. */
export function motionVectorDriver(partId: unknown): MotionVectorDriver | null {
  const device = motionVectorSpec(partId)?.device
  return device ? MOTION_VECTOR_DRIVER_BY_DEVICE[device] ?? null : null
}

/** Whether the part's chip has a gyroscope: one that has states its range. */
export function motionVectorMeasuresGyro(spec: PartMotionVectorSpec | null): boolean {
  return spec?.gyroRangeDps !== undefined
}

export function formatMotionVectorAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function motionVectorAddressOptions(partId: unknown): string[] {
  return motionVectorSpec(partId)?.i2cAddresses.map(formatMotionVectorAddress) ?? []
}

/** The address this node answers on, or `null` when the part cannot be strapped to it. */
export function motionVectorAddress(props: Record<string, unknown>): number | null {
  const spec = motionVectorSpec(props.partId)
  if (!spec) return null
  const raw = props.i2cAddress
  if (raw === undefined || raw === null || raw === '') return spec.defaultI2cAddress
  const value = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 16)
  return Number.isInteger(value) && spec.i2cAddresses.includes(value) ? value : null
}

/** The six measurements, in the order the node's outputs declare them. */
export const MOTION_VECTOR_AXES = ['accelX', 'accelY', 'accelZ', 'gyroX', 'gyroY', 'gyroZ'] as const
export type MotionVectorAxis = (typeof MOTION_VECTOR_AXES)[number]

export function motionVectorPreviewKey(nodeId: string, axis: MotionVectorAxis): string {
  return `${nodeId}:motion:${axis}`
}

/** Where each preview slider starts: lying flat, so gravity is +1 g on Z and nothing is turning. */
export function motionVectorPreviewDefault(partId: unknown, axis: MotionVectorAxis): number {
  if (axis !== 'accelZ') return 0.5
  const range = motionVectorSpec(partId)?.accelRangeG
  if (range === undefined) return 0.5
  return (1 + range) / (2 * range)
}

/** Maps a 0-1 slider onto the sensor's full-scale range: g for the accelerometer, degrees per second for the gyro. */
export function motionVectorPreviewReading(partId: unknown, axis: MotionVectorAxis, fraction: number): number {
  const spec = motionVectorSpec(partId)
  if (!spec) return 0
  const range = axis.startsWith('accel') ? spec.accelRangeG : spec.gyroRangeDps
  // A chip with no gyroscope reads 0 there, as it does in the sketch.
  if (range === undefined) return 0
  const clamped = Math.max(0, Math.min(1, Number(fraction) || 0))
  return -range + clamped * 2 * range
}

/**
 * How hard the sensor is being shaken, in g: how far the acceleration's size
 * is from the 1 g of gravity at rest. Lying still in any orientation reads 0.
 * Wired straight into a bool input it reads true from 0.5 g, a firm shake,
 * so "shake to change pattern" needs no Expression or Compare.
 */
export function motionVectorShake(x: number, y: number, z: number): number {
  return Math.abs(Math.sqrt(x * x + y * y + z * z) - 1)
}

/** The same in C++, over three float expressions. */
export function motionVectorShakeCpp(x: string, y: string, z: string): string {
  return `fabsf(sqrtf(${x} * ${x} + ${y} * ${y} + ${z} * ${z}) - 1.0f)`
}
