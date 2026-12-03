// The chips an `i2cMultiplexer` block may name. A leaf, so blockSpecs.ts, the
// part-type registry and the multiplexer reader
// (state/peripherals/i2cMultiplexer.ts) share one table.

/** What an I2C multiplexer chip offers. Behaviour is the chip's, so it lives here with the driver. */
export interface I2cMultiplexerChip {
  /** How many downstream buses the chip switches. */
  channels: 4 | 8
  /** Every address the chip's address pins can select. */
  addresses: readonly number[]
}

const ADDRESSES = [0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x76, 0x77] as const

/*
 * One driver serves all three: the chip has a single control register, written
 * with no register number, in which bit n connects channel n.
 */
export const I2C_MULTIPLEXER_CHIPS = {
  TCA9548A: { channels: 8, addresses: ADDRESSES },
  // The NXP part the TCA9548A is a second source of.
  PCA9548A: { channels: 8, addresses: ADDRESSES },
  // The four-channel part: the same register, with its upper four bits unused.
  TCA9546A: { channels: 4, addresses: ADDRESSES },
} as const satisfies Record<string, I2cMultiplexerChip>

/**
 * The chip's own names for one channel's two lines, SD0 and SC0 for channel
 * 0, the same on all three chips. A multiplexer part prints them on its
 * pads, which is where the Build Diagram lands the wires of a part behind it.
 */
export function i2cMultiplexerChannelPinLabels(channel: number): { sda: string; scl: string } {
  return { sda: `SD${channel}`, scl: `SC${channel}` }
}

export type I2cMultiplexerDevice = keyof typeof I2C_MULTIPLEXER_CHIPS
export const I2C_MULTIPLEXER_DEVICES = Object.keys(I2C_MULTIPLEXER_CHIPS) as I2cMultiplexerDevice[]

/** Why an `i2cMultiplexer` block cannot be used, or null when it can. */
export function i2cMultiplexerBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const chip = (I2C_MULTIPLEXER_CHIPS as Record<string, I2cMultiplexerChip>)[String(b.device)]
  if (!chip) return null // an unknown device is the part-type registry's finding
  const addresses = Array.isArray(b.i2cAddresses) ? b.i2cAddresses.map(Number) : []
  const outside = addresses.find((address) => !chip.addresses.includes(address))
  if (outside !== undefined) return `i2cAddresses: 0x${outside.toString(16)} is not an address a ${String(b.device)} can take`
  if (!addresses.includes(Number(b.defaultI2cAddress))) return 'defaultI2cAddress is not one of i2cAddresses'
  return null
}
