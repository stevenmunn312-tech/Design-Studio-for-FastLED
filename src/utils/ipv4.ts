/**
 * A dotted IPv4 address typed into a property, such as 192.168.1.50: four
 * decimal parts of 0 to 255, nothing else. Null for anything that is not
 * one, a part left empty or a stray character included.
 *
 * One rule for the sketch's literals, the validator and the Art-Net target.
 */
export type Ipv4 = [number, number, number, number]

export function parseIpv4(value: unknown): Ipv4 | null {
  const text = String(value ?? '').trim()
  const parts = text.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return null
  const nums = parts.map(Number)
  return nums.every((num) => num <= 255) ? nums as Ipv4 : null
}

export function formatIpv4(ip: readonly number[]): string {
  return ip.join('.')
}
