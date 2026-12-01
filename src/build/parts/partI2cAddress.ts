// The I2C address a part ships strapped to, and what a node's `i2cAddress`
// becomes when its part changes.
//
// A node keeps one `i2cAddress` property whatever part it names. Two parts of
// one type can ship on different addresses (Adafruit's BME280 answers on 0x77,
// a GY-BME280 on 0x76), and both list the other as a strap option, so an
// address carried over from the last part passes validation and reads the
// wrong chip. The part's own default is the only safe starting point.

import { partById } from './partCatalogue'
import { partTypeById } from './partTypes'

export interface PartI2cAddressFacts {
  defaultAddress: number
  addresses: readonly number[]
}

/** Every address message and stored property uses this form. */
function formatAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

function parseAddress(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const parsed = Number.parseInt(value, 16)
  return Number.isInteger(parsed) ? parsed : null
}

/** The address facts in the block `nodeType` reads from `partId`; null when the part has none. */
export function partI2cAddressFacts(nodeType: string, partId: unknown): PartI2cAddressFacts | null {
  const block = partTypeById(nodeType)?.block
  if (!block || typeof partId !== 'string' || !partId) return null
  const spec = (partById(partId) as Record<string, unknown> | undefined)?.[block]
  if (typeof spec !== 'object' || spec === null) return null
  const { defaultI2cAddress, i2cAddresses } = spec as { defaultI2cAddress?: unknown; i2cAddresses?: unknown }
  if (typeof defaultI2cAddress !== 'number') return null
  const addresses = Array.isArray(i2cAddresses) ? i2cAddresses.filter((entry): entry is number => typeof entry === 'number') : []
  return { defaultAddress: defaultI2cAddress, addresses: addresses.length ? addresses : [defaultI2cAddress] }
}

/** The `i2cAddress` a node starts with when it is created naming `partId`; undefined to leave the node's own default. */
export function i2cAddressForNewPart(nodeType: string, partId: unknown): string | undefined {
  const facts = partI2cAddressFacts(nodeType, partId)
  return facts ? formatAddress(facts.defaultAddress) : undefined
}

/**
 * The `i2cAddress` a node takes when its part changes from `previousPartId` to
 * `nextPartId`, or undefined to leave it alone.
 *
 * The new part's default, unless the address was moved off the old part's
 * default by hand and the new part can also be strapped to it: that is a
 * choice about the bus (two sensors side by side), not about the part.
 */
export function i2cAddressAfterPartChange(
  nodeType: string,
  previousPartId: unknown,
  nextPartId: unknown,
  current: unknown,
): string | undefined {
  const next = partI2cAddressFacts(nodeType, nextPartId)
  if (!next) return undefined
  const previous = partI2cAddressFacts(nodeType, previousPartId)
  const address = parseAddress(current)
  const setByHand = previous !== null && address !== null && address !== previous.defaultAddress
  if (setByHand && next.addresses.includes(address)) return undefined
  return formatAddress(next.defaultAddress)
}
