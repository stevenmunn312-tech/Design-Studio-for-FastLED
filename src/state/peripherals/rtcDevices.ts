// The clock chips an RTC module can carry, and what the driver needs of each.
//
// A leaf module with no imports, for the same reason as environmentDevices.ts:
// the part type registry reads the chip names while the catalogue is loading.
// The drivers are in src/codegen/peripherals/rtcCpp.ts.

export interface RtcChip {
  /** The one address the chip answers on; none of these can be strapped. */
  address: number
  /** The last year its registers hold: a century bit takes it past 2099. */
  lastYear: number
}

export const RTC_CHIPS: Readonly<Record<string, RtcChip>> = {
  DS3231: { address: 0x68, lastYear: 2199 },
  DS1307: { address: 0x68, lastYear: 2099 },
  PCF8523: { address: 0x68, lastYear: 2099 },
  PCF8563: { address: 0x51, lastYear: 2199 },
}

/** The chip names an RTC module part may carry (the type's devices list in partTypes.ts). */
export const RTC_DEVICES: readonly string[] = Object.keys(RTC_CHIPS)

/** The chip a sketch reads when no module, or one with no known chip, is on the bench. */
export const DEFAULT_RTC_DEVICE = 'DS3231'

/** Why an `rtc` block cannot be used, or null when it can. */
export function rtcBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const chip = RTC_CHIPS[String(b.device)]
  if (!chip) return null // an unknown device is the part-type registry's finding
  const address = typeof b.i2cAddress === 'string' ? Number.parseInt(b.i2cAddress, 16) : Number(b.i2cAddress)
  return address === chip.address ? null : `i2cAddress: a ${String(b.device)} answers on 0x${chip.address.toString(16)} only`
}
