// The chips a `gpioExpander` block may name and what each one's pins can do.
// A leaf, so blockSpecs.ts, the part-type registry and the expander reader
// (state/peripherals/gpioExpander.ts) share one table.

/**
 * What an expander chip's pins are. Behaviour is the chip's, so it lives here
 * with the driver and not in the part: a part says which chip its board
 * carries and which addresses its straps reach.
 */
export interface GpioExpanderChip {
  /** How many I/O pins the chip has. */
  pins: 8 | 16
  /** The chip's own name for each pin, by pin number. */
  pinLabels: readonly string[]
  /**
   * `switchable`: each input has a pull-up the sketch turns on. `always`: every
   * pin rests high through a weak pull-up that cannot be turned off.
   */
  pullUp: 'switchable' | 'always'
  /**
   * Whether an output drives its pin high as firmly as low. A quasi-bidirectional
   * port only sinks: high is the weak pull-up, enough for an active-low input
   * and not for a load that needs current at high.
   */
  drivesHigh: boolean
  /** Pins that cannot be read. */
  outputOnly: readonly number[]
  /** Every address the chip's address pins can select. */
  addresses: readonly number[]
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, index) => from + index)
const port = (prefix: string) => range(0, 8).map((bit) => `${prefix}${bit}`)

export const GPIO_EXPANDER_CHIPS = {
  // GPA7 and GPB7 are outputs only on current silicon (datasheet DS20001952, revision D).
  MCP23017: {
    pins: 16, pinLabels: [...port('GPA'), ...port('GPB')], pullUp: 'switchable', drivesHigh: true,
    outputOnly: [7, 15], addresses: range(0x20, 8),
  },
  PCF8574: {
    pins: 8, pinLabels: port('P'), pullUp: 'always', drivesHigh: false, outputOnly: [], addresses: range(0x20, 8),
  },
  // The same chip on the other half of the address space.
  PCF8574A: {
    pins: 8, pinLabels: port('P'), pullUp: 'always', drivesHigh: false, outputOnly: [], addresses: range(0x38, 8),
  },
} as const satisfies Record<string, GpioExpanderChip>

export type GpioExpanderDevice = keyof typeof GPIO_EXPANDER_CHIPS
export const GPIO_EXPANDER_DEVICES = Object.keys(GPIO_EXPANDER_CHIPS) as GpioExpanderDevice[]

/** Why a `gpioExpander` block cannot be used, or null when it can. */
export function gpioExpanderBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const chip = (GPIO_EXPANDER_CHIPS as Record<string, GpioExpanderChip>)[String(b.device)]
  if (!chip) return null // an unknown device is the part-type registry's finding
  const addresses = Array.isArray(b.i2cAddresses) ? b.i2cAddresses.map(Number) : []
  const outside = addresses.find((address) => !chip.addresses.includes(address))
  if (outside !== undefined) return `i2cAddresses: 0x${outside.toString(16)} is not an address a ${String(b.device)} can take`
  if (!addresses.includes(Number(b.defaultI2cAddress))) return 'defaultI2cAddress is not one of i2cAddresses'
  return null
}
