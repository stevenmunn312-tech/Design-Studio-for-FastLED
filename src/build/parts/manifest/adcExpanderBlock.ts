// The chips an `adcExpander` block may name. A leaf, so blockSpecs.ts, the
// part-type registry and the ADC reader (state/peripherals/adcExpander.ts)
// share one table.

/** What an external ADC chip offers. Behaviour is the chip's, so it lives here with the driver. */
export interface AdcExpanderChip {
  /** How many single-ended inputs the chip has. */
  channels: number
  /** The chip's own name for each input, by channel number. */
  channelLabels: readonly string[]
  /** Every address the chip's address pin can select. */
  addresses: readonly number[]
  /**
   * The data-rate bits (config register bits 7:5) for the chip's fastest
   * rate: a conversion is then over well inside one frame.
   */
  fastestRateBits: number
}

const INPUTS = ['A0', 'A1', 'A2', 'A3'] as const
const ADDRESSES = [0x48, 0x49, 0x4a, 0x4b] as const

export const ADC_EXPANDER_CHIPS = {
  // 16 bits, 860 samples a second at most.
  ADS1115: { channels: 4, channelLabels: INPUTS, addresses: ADDRESSES, fastestRateBits: 7 },
  // The 12-bit part: the same registers, its result left-aligned in the same 16 bits.
  ADS1015: { channels: 4, channelLabels: INPUTS, addresses: ADDRESSES, fastestRateBits: 7 },
} as const satisfies Record<string, AdcExpanderChip>

export type AdcExpanderDevice = keyof typeof ADC_EXPANDER_CHIPS
export const ADC_EXPANDER_DEVICES = Object.keys(ADC_EXPANDER_CHIPS) as AdcExpanderDevice[]

/** Why an `adcExpander` block cannot be used, or null when it can. */
export function adcExpanderBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const chip = (ADC_EXPANDER_CHIPS as Record<string, AdcExpanderChip>)[String(b.device)]
  if (!chip) return null // an unknown device is the part-type registry's finding
  const addresses = Array.isArray(b.i2cAddresses) ? b.i2cAddresses.map(Number) : []
  const outside = addresses.find((address) => !chip.addresses.includes(address))
  if (outside !== undefined) return `i2cAddresses: 0x${outside.toString(16)} is not an address a ${String(b.device)} can take`
  if (!addresses.includes(Number(b.defaultI2cAddress))) return 'defaultI2cAddress is not one of i2cAddresses'
  return null
}
