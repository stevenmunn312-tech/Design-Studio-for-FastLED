// The lux chips a Light Sensor can be, and the driver each is read with.
//
// A leaf module with no imports, for the same reason as environmentDevices.ts:
// the part type registry reads the chip names while the catalogue is loading.
// The drivers are in src/codegen/peripherals/lightSensorCpp.ts. A part with no
// `lightSensor` block is an LDR divider, read as a raw analog level.

export type LightDriver = 'bh1750' | 'veml7700' | 'tsl2591'

export const LIGHT_DRIVER_BY_DEVICE: Readonly<Record<string, LightDriver>> = {
  BH1750FVI: 'bh1750',
  VEML7700: 'veml7700',
  TSL2591: 'tsl2591',
}

/** The chip names a Light Sensor part may carry (the type's devices list in partTypes.ts). */
export const LIGHT_SENSOR_DEVICES: readonly string[] = Object.keys(LIGHT_DRIVER_BY_DEVICE)
