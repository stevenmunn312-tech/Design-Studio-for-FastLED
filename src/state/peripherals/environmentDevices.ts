// The chips an Environment Sensor can be, and the driver each is read with.
//
// A leaf module with no imports: the part type registry reads the chip names
// while the part catalogue is still loading, so this cannot import either.
// Names sharing a driver share a protocol, so a part naming any of them is
// data. The drivers are in src/codegen/peripherals/environmentSensorCpp.ts.

export type EnvironmentDriver = 'bme280' | 'bmp280' | 'aht2x' | 'sht3x' | 'sht4x'

export const ENVIRONMENT_DRIVER_BY_DEVICE: Readonly<Record<string, EnvironmentDriver>> = {
  BME280: 'bme280',
  BMP280: 'bmp280',
  AHT20: 'aht2x', AHT21: 'aht2x',
  SHT30: 'sht3x', SHT31: 'sht3x', SHT35: 'sht3x',
  SHT40: 'sht4x', SHT41: 'sht4x', SHT45: 'sht4x',
}

/** The chip names an Environment Sensor part may carry (the type's devices list in partTypes.ts). */
export const ENVIRONMENT_SENSOR_DEVICES: readonly string[] = Object.keys(ENVIRONMENT_DRIVER_BY_DEVICE)

const RANGE_PAIRS = [
  ['temperatureMinC', 'temperatureMaxC'],
  ['humidityMinPercent', 'humidityMaxPercent'],
  ['pressureMinHpa', 'pressureMaxHpa'],
] as const

/**
 * Why an environment block cannot be used, or null. A range carries both
 * limits or neither, in order, and the ranges present are the quantities the
 * chip measures: a BMP280 has no humidity, an AHT or SHT no pressure.
 */
export function environmentSensorBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  for (const [min, max] of RANGE_PAIRS) {
    if ((b[min] === undefined) !== (b[max] === undefined)) return `${min} and ${max} go together`
    const low = b[min]
    const high = b[max]
    if (typeof low === 'number' && typeof high === 'number' && high <= low) return `${max} must be above ${min}`
  }
  const driver = ENVIRONMENT_DRIVER_BY_DEVICE[String(b.device)]
  if (!driver) return null
  const barometer = driver === 'bme280' || driver === 'bmp280'
  if ((b.humidityMinPercent !== undefined) !== (driver !== 'bmp280')) {
    return driver === 'bmp280' ? 'a BMP280 measures no humidity, so it has no humidity range' : 'needs its humidity range'
  }
  if ((b.pressureMinHpa !== undefined) !== barometer) {
    return barometer ? 'needs its pressure range' : `${String(b.device)} measures no pressure, so it has no pressure range`
  }
  return null
}
