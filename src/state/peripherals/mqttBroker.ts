/**
 * The MQTT broker a board publishes to, kept on this machine.
 *
 * The address and login sit beside the board's Wi-Fi name and password
 * (networkCredentials.ts) under the Board's node id, never in the project. So
 * a project someone shares holds no broker password, and it cannot name a
 * broker either: a sketch built from it reaches only the broker this machine
 * was given. The firmware embeds the login in plain text, as it does the
 * Wi-Fi password, and sends it unencrypted: there is no TLS.
 *
 * The problem texts complete a sentence that starts with whose the setting is
 * ("Board's MQTT broker address ..."), like wifiCredentialValidation.ts.
 */
import type { StudioNode } from '../graphStore'
import { boardNetworkCredentialsIn } from './boardNetwork'
import type { NetworkCredentials } from './networkCredentials'

export const MQTT_DEFAULT_PORT = 1883
/** The longest DNS name. */
export const MQTT_HOST_MAX = 253
/** Generous for a broker account, and it bounds what the sketch embeds. */
export const MQTT_LOGIN_MAX_BYTES = 128

export interface MqttBroker {
  /** A hostname or IPv4 address; empty when none is set on this machine. */
  host: string
  port: number
  /** Empty for a broker that takes anonymous clients. */
  username: string
  password: string
}

const bytes = (value: string) => new TextEncoder().encode(value).length

/** A stored port as a real one: anything else reads as the default. */
export function mqttPortOf(value: unknown): number {
  const port = typeof value === 'number' ? value : value === '' || value == null ? NaN : Number(value)
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : MQTT_DEFAULT_PORT
}

export function mqttBrokerOf(credentials: NetworkCredentials): MqttBroker {
  return {
    host: (credentials.mqttHost ?? '').trim(),
    port: mqttPortOf(credentials.mqttPort),
    username: credentials.mqttUser ?? '',
    password: credentials.mqttPassword ?? '',
  }
}

/** The broker the sketch built from `nodes` publishes to. */
export function mqttBrokerIn(nodes: readonly Pick<StudioNode, 'id' | 'data'>[]): MqttBroker {
  return mqttBrokerOf(boardNetworkCredentialsIn(nodes))
}

/**
 * Why a typed broker address cannot be used, or null. It is a name or an
 * IPv4 address and nothing else: the port has its own field, and a scheme or
 * a path would only be guessed at.
 */
export function mqttHostProblem(host: string): string | null {
  if (!host) return null
  if (host.length > MQTT_HOST_MAX) return `is longer than ${MQTT_HOST_MAX} characters`
  if (/:\/\//.test(host)) return 'is a name or an IP address only, with no mqtt:// in front'
  if (host.includes(':')) return 'is a name or an IPv4 address only: the port has its own field'
  if (!/^[A-Za-z0-9.-]+$/.test(host)) return 'can hold only letters, digits, dots and hyphens'
  if (/^[.-]|[.-]$/.test(host) || host.includes('..')) return 'cannot start or end with a dot or hyphen, or hold two dots together'
  return null
}

/** Why a broker user name or password cannot be sent, or null. Empty is no login. */
export function mqttLoginProblem(value: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return 'holds a character that cannot be typed, such as a line break'
  const length = bytes(value)
  if (length > MQTT_LOGIN_MAX_BYTES) return `is ${length} bytes long, and at most ${MQTT_LOGIN_MAX_BYTES} are sent`
  return null
}

/** Whether a sketch can connect with these settings: an address, and nothing wrong with any field. */
export function mqttBrokerUsable(broker: MqttBroker): boolean {
  return broker.host !== ''
    && mqttHostProblem(broker.host) === null
    && mqttLoginProblem(broker.username) === null
    && mqttLoginProblem(broker.password) === null
}
