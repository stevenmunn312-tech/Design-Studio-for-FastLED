/**
 * A Board's wireless updates: whether it takes new sketches over the network,
 * and what the upload needs to reach it. The switch is a Board property; the
 * update password and the typed address are kept on this machine with the
 * Wi-Fi password, so a shared project can neither carry the password nor
 * choose where a program holding the Wi-Fi password is sent.
 * See docs/design/wireless-updates.md.
 */
import type { StudioNode } from '../graphStore'
import { parseIpv4 } from '../../utils/ipv4'
import { boardNetworkCredentialsKey, boardNetworkIdentity, networkBoardIn } from './boardNetwork'
import { getNetworkCredentials } from './networkCredentials'
import { webRemoteMdnsName } from './webRemote'

export const WIRELESS_PASSWORD_MIN = 12
export const WIRELESS_PASSWORD_MAX = 64

/** Whether the switch is on for this node, which only a Board carries. */
export function boardTakesWirelessUpdates(node: Pick<StudioNode, 'data'>): boolean {
  return node.data.nodeType === 'Board'
    && (node.data.properties as Record<string, unknown> | undefined)?.wirelessUpdates === true
}

/** Whether the board `nodes` belong to takes wireless updates. */
export function wirelessUpdatesIn(nodes: readonly Pick<StudioNode, 'data'>[]): boolean {
  return nodes.some(boardTakesWirelessUpdates)
}

/**
 * Why a password cannot guard updates, or null. The floor is higher than the
 * radio page's: one recorded Digest login can be guessed at offline.
 */
export function wirelessPasswordProblem(password: string | undefined): string | null {
  if (!password) return 'is empty'
  if (password.length < WIRELESS_PASSWORD_MIN) return `is shorter than ${WIRELESS_PASSWORD_MIN} characters`
  if (password.length > WIRELESS_PASSWORD_MAX) return `is longer than ${WIRELESS_PASSWORD_MAX} characters`
  if (!/^[\x21-\x7e]+$/.test(password)) return 'can hold only printable characters without spaces'
  return null
}

/** 20 letters and digits, none easily misread, about 115 bits. */
export function newWirelessPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  // Bytes at or past the last whole multiple would favour the first letters.
  const limit = 256 - (256 % alphabet.length)
  let out = ''
  while (out.length < 20) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte < limit && out.length < 20) out += alphabet[byte % alphabet.length]
    }
  }
  return out
}

/** Why a typed address cannot be used, or null. Empty means "use the board's name". */
export function wirelessAddressProblem(address: string | undefined): string | null {
  const value = (address ?? '').trim()
  if (!value) return null
  if (parseIpv4(value)) return null
  // Four numbers that are not an address are a mistyped one, not a name.
  if (/^[\d.]+$/.test(value)) return 'is not an IP address'
  if (value.length > 253 || !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/.test(value)) return 'can be an IP address or a host name'
  return null
}

export interface WirelessTarget {
  host: string
  password: string
}

/**
 * Where the board `nodes` belong to is updated: the address typed on this
 * machine, else its static IP, else its name on the local network. Null while
 * the switch is off or either setting cannot be used.
 */
export function wirelessTargetIn(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): WirelessTarget | null {
  const board = networkBoardIn(nodes)
  if (!board || !boardTakesWirelessUpdates(board)) return null
  const { otaPassword, otaAddress } = getNetworkCredentials(boardNetworkCredentialsKey(board))
  if (!otaPassword || wirelessPasswordProblem(otaPassword) || wirelessAddressProblem(otaAddress)) return null
  return { host: otaAddress?.trim() || wirelessDefaultHost(board), password: otaPassword }
}

/** The address used when none is typed. */
export function wirelessDefaultHost(board: Pick<StudioNode, 'id' | 'data'>): string {
  const identity = boardNetworkIdentity(board)
  // The firmware uses the static address only when all three parts are valid.
  if (!identity.useDhcp && parseIpv4(identity.staticIp) && parseIpv4(identity.staticGateway)
    && parseIpv4(identity.staticSubnet)) return identity.staticIp
  return `${webRemoteMdnsName(identity.hostname)}.local`
}
