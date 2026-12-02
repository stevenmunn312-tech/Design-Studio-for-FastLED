import { partById, type PartEnvironmentSensorSpec } from '../../build/parts/partCatalogue'
import { partIdOrDefault } from './partSpec'

export const BME280_PART_ID = 'adafruit-bme280-environment-sensor'
export const BME280_DEFAULT_ADDRESS = 0x77
export const BME280_ADDRESSES = [0x76, 0x77] as const

import { ENVIRONMENT_DRIVER_BY_DEVICE, environmentDriverIsGpio } from './environmentDevices'

export {
  ENVIRONMENT_DRIVER_BY_DEVICE, ENVIRONMENT_SENSOR_DEVICES, environmentSensorBlockIssue, type EnvironmentDriver,
} from './environmentDevices'

export type EnvironmentTransport = 'i2c' | 'gpio'

/**
 * How a part's chip is wired: on the I2C bus, or (a DHT22) on one data pin of
 * its own, named by the node's `pin`. Null for an unknown part.
 */
export function environmentTransport(partId: unknown): EnvironmentTransport | null {
  const spec = environmentSensorSpec(partId)
  if (!spec) return null
  return environmentDriverIsGpio(ENVIRONMENT_DRIVER_BY_DEVICE[spec.device]) ? 'gpio' : 'i2c'
}

/** The pin properties the chosen part wires. */
export function environmentPinKeys(partId: unknown): string[] {
  return environmentTransport(partId) === 'gpio' ? ['pin'] : ['sdaPin', 'sclPin']
}

/** Which of the three quantities a block measures. Temperature always. */
export function environmentMeasures(spec: PartEnvironmentSensorSpec | null): { humidity: boolean; pressure: boolean } {
  return {
    humidity: spec?.humidityMinPercent !== undefined && spec.humidityMaxPercent !== undefined,
    pressure: spec?.pressureMinHpa !== undefined && spec.pressureMaxHpa !== undefined,
  }
}

/** The part's environment block; `null` for an unknown part (a missing id is the default part). */
export function environmentSensorSpec(partId: unknown): PartEnvironmentSensorSpec | null {
  return partById(partIdOrDefault(partId, BME280_PART_ID))?.environmentSensor ?? null
}

export function formatEnvironmentAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function environmentAddressOptions(partId: unknown): string[] {
  return environmentSensorSpec(partId)?.i2cAddresses?.map(formatEnvironmentAddress) ?? []
}

export function environmentAddress(props: Record<string, unknown>): number | null {
  const spec = environmentSensorSpec(props.partId)
  if (!spec?.i2cAddresses) return null
  const raw = typeof props.i2cAddress === 'number'
    ? props.i2cAddress
    : Number.parseInt(String(props.i2cAddress ?? ''), 16)
  return Number.isInteger(raw) && spec.i2cAddresses.includes(raw) ? raw : null
}

export type EnvironmentReading = {
  temperature: number
  humidity: number
  pressure: number
}

export function environmentPreviewDefaults(partId: unknown): EnvironmentReading {
  const spec = environmentSensorSpec(partId)
  if (!spec) return { temperature: 0.5, humidity: 0.5, pressure: 0.5 }
  return {
    temperature: (22 - spec.temperatureMinC) / (spec.temperatureMaxC - spec.temperatureMinC),
    humidity: 0.5,
    pressure: spec.pressureMinHpa !== undefined && spec.pressureMaxHpa !== undefined
      ? (1013.25 - spec.pressureMinHpa) / (spec.pressureMaxHpa - spec.pressureMinHpa)
      : 0.5,
  }
}

export function environmentPreviewKey(nodeId: string, field: keyof EnvironmentReading): string {
  return `${nodeId}:environment:${field}`
}

export function environmentPreviewReading(
  partId: unknown,
  temperature: number,
  humidity: number,
  pressure: number,
): EnvironmentReading {
  const spec = environmentSensorSpec(partId)
  if (!spec) return { temperature: 0, humidity: 0, pressure: 0 }
  const scaled = (value: number, min: number, max: number) => {
    const fraction = Math.max(0, Math.min(1, Number(value) || 0))
    return min + fraction * (max - min)
  }
  return {
    temperature: scaled(temperature, spec.temperatureMinC, spec.temperatureMaxC),
    // A quantity the chip does not measure reads 0, as it does in the sketch.
    humidity: spec.humidityMinPercent !== undefined && spec.humidityMaxPercent !== undefined
      ? scaled(humidity, spec.humidityMinPercent, spec.humidityMaxPercent) : 0,
    pressure: spec.pressureMinHpa !== undefined && spec.pressureMaxHpa !== undefined
      ? scaled(pressure, spec.pressureMinHpa, spec.pressureMaxHpa) : 0,
  }
}
