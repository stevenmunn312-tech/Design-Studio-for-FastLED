/**
 * The sketch's one network connection, shared by every generator.
 *
 * Art-Net receive and NTP time sync call `_netEnsureConnected()` and
 * `_netConnected()` and never ask which link answers them. This module decides
 * the link once for a graph: the selected board's own Ethernet port, the W5500
 * module on the bench, or Wi-Fi. Whichever it is, the board joins as itself:
 * hostname, addressing and Wi-Fi credentials are the Board's
 * (state/peripherals/boardNetwork.ts), never a network node's. The normal
 * sketch, the generative show and the SD player all emit the same three
 * pieces, so a Clock synced by NTP keeps real time in whichever firmware it is
 * built into. See docs/design/wired-ethernet.md and
 * docs/design/dmx-artnet-input.md for the one-connection rule.
 */

import type { StudioNode } from '../../state/graphStore'
import { libraryDefaults } from '../../state/nodeLibrary'
import {
  boardNetworkCredentialsIn, boardNetworkIdentity, networkBoardIn,
} from '../../state/peripherals/boardNetwork'
import { DEFAULT_ETHERNET_PART_ID, wiredNetworkIn, type WiredNetwork } from '../../state/peripherals/ethernetModule'
import { dmxUsesNetwork } from '../../state/peripherals/dmxTransceiver'
import { dmxFixtureUsesNetwork } from '../../state/peripherals/dmxFixture'
import { streamUsesNetwork } from '../../nodes/output/frameStream'
import { partById } from '../../build/parts/partCatalogue'
import { cppStringLiteral } from '../cppLiterals'
import { sanitizePin } from '../hardwarePins'
import { boardSyncsClock } from './boardSyncCpp'
import { musicPlayerSource } from '../../state/upload/buildMode'
import {
  ETHERNET_INCLUDES_CPP, ONBOARD_ETHERNET_INCLUDES_CPP, ethernetBootstrapCpp, onboardEthernetBootstrapCpp,
} from './ethernetCpp'

export interface NetworkSketchEmit {
  /**
   * One block: the platform headers and `FLS_NET_SUPPORTED`. Kept as a single
   * string so a caller that dedupes includes by line cannot drop one of its
   * preprocessor lines against another block's.
   */
  include: string
  /** File scope: `_netEnsureConnected()` and `_netConnected()`. */
  bootstrap: string
  /** `setup()` lines: a wired link starts before any socket opens on it. */
  setup: string[]
}

/**
 * Art-Net or sACN receive or send, DDP, a network Frame Stream, NTP time
 * sync, the Web Remote's page, a Music Player streaming internet radio and a
 * Board whose clock sync is on are the users of the network.
 */
export function usesNetwork(node: Pick<StudioNode, 'data'>): boolean {
  const props = node.data.properties as Record<string, unknown>
  return (node.data.nodeType === 'DMXInput' && dmxUsesNetwork(props))
    || dmxFixtureUsesNetwork(node)
    || node.data.nodeType === 'WebRemoteInput'
    || node.data.nodeType === 'DdpInput'
    || (node.data.nodeType === 'PatternMaster' && musicPlayerSource(node) === 'Internet Radio')
    || (node.data.nodeType === 'StreamOutput' && streamUsesNetwork(props))
    || (node.data.nodeType === 'RTCInput' && String(props.timeSource ?? 'Compile Time') === 'NTP')
    || boardSyncsClock(node)
}

/**
 * Whether the sketch built from `nodes` brings its network up: something in
 * it uses the network. The settings it comes up with are the Board's, read
 * from the whole graph by `networkSketchCpp`.
 */
export function networkUsedIn(nodes: readonly Pick<StudioNode, 'data'>[]): boolean {
  return nodes.some(usesNetwork)
}

export function parseIpv4Literal(value: unknown): [number, number, number, number] | null {
  const parts = String(value ?? '').trim().split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((part) => Number(part))
  if (nums.some((num) => !Number.isInteger(num) || num < 0 || num > 255)) return null
  return nums as [number, number, number, number]
}

export function ipAddressExpr(value: [number, number, number, number] | null): string {
  const ip = value ?? [0, 0, 0, 0]
  return `IPAddress(${ip[0]}, ${ip[1]}, ${ip[2]}, ${ip[3]})`
}

/**
 * `FLS_NET_SUPPORTED`: the core has a Wi-Fi station and `WiFiUDP`.
 * `FLS_NET_SNTP`: the core also keeps civil time itself (`configTime`,
 * `time()`), which the ESP cores do and WiFiS3 on the UNO R4 WiFi does not;
 * the RTC runs its own SNTP exchange over `WiFiUDP` there. Wired Ethernet is
 * ESP32-only, so its headers stay in that branch.
 */
function networkIncludesCpp(wired: WiredNetwork | null): string {
  return [
    `#if defined(ESP32)`,
    `#include <WiFi.h>`,
    `#include <WiFiUdp.h>`,
    `#include <time.h>`,
    ...(wired ? (wired.kind === 'onboard' ? ONBOARD_ETHERNET_INCLUDES_CPP : ETHERNET_INCLUDES_CPP) : []),
    `#define FLS_NET_SUPPORTED 1`,
    `#define FLS_NET_SNTP 1`,
    `#elif defined(ESP8266)`,
    `#include <ESP8266WiFi.h>`,
    `#include <WiFiUdp.h>`,
    `#include <time.h>`,
    `#define FLS_NET_SUPPORTED 1`,
    `#define FLS_NET_SNTP 1`,
    `#elif defined(ARDUINO_UNOWIFIR4)`,
    `#include <WiFiS3.h>`,
    `#define FLS_NET_SUPPORTED 1`,
    `#define FLS_NET_SNTP 0`,
    `#else`,
    `#define FLS_NET_SUPPORTED 0`,
    `#define FLS_NET_SNTP 0`,
    `#endif`,
  ].join('\n')
}

interface WifiEmit {
  ssid: string
  password: string
  hostname: string
  staticConfig: { ip: string; gateway: string; subnet: string; dns: string } | null
  /**
   * Keep the radio awake. A clock-sync follower needs it: with modem sleep on,
   * the access point holds a broadcast for the next DTIM beacon, 100 to 300 ms,
   * and every such datagram reads as the leader's clock being that far behind.
   */
  awake: boolean
}

/**
 * The Wi-Fi bootstrap. Never blocks: the first call sets the mode and
 * hostname and begins, and later calls begin again at most once every five
 * seconds until the station is connected, so a network that is out of range
 * leaves `_netConnected()` false and the sketch running.
 *
 * The first call begins at once, so a network saved on the chip from an
 * earlier sketch never wins over this one. The ESP8266 reconnects by itself
 * once begun, and reports `WL_DISCONNECTED` while it does, so there it begins
 * again only after the core has given up. A begin while it is still connecting
 * leaves `status()` short of connected though the station has its address:
 * the D-13 bench remote answered pings but never served its page, and each
 * retry sent the radio scanning off its channel.
 *
 * WiFiS3 (UNO R4 WiFi) differs in three places and is the same elsewhere: it
 * has no `mode()` (station is its only role), it names the board with
 * `setHostname` like the ESP32, and its `config` takes the DNS server second
 * (`ip, dns, gateway, subnet`) where the ESP cores take it last.
 */
function wifiBootstrapCpp(wifi: WifiEmit): string {
  return [
    `// Shared Wi-Fi bootstrap for Art-Net receive / NTP clock sync.`,
    `static bool _wifiInit = false;`,
    `static uint32_t _wifiLastAttemptMs = 0;`,
    `void _netEnsureConnected() {`,
    `#if FLS_NET_SUPPORTED`,
    `  if (!_wifiInit) {`,
    // The name first: ESP32 core 3 only stores it here and hands it to the
    // station interface inside WiFi.mode, so a later call never reaches DHCP.
    `#if defined(ESP32) || defined(ARDUINO_UNOWIFIR4)`,
    `    WiFi.setHostname(${wifi.hostname});`,
    `#elif defined(ESP8266)`,
    `    WiFi.hostname(${wifi.hostname});`,
    `#endif`,
    `#if !defined(ARDUINO_UNOWIFIR4)`,
    `    WiFi.mode(WIFI_STA);`,
    `#endif`,
    ...(wifi.awake
      ? [
          `    // No modem sleep: the clock-sync broadcasts must arrive when they are sent.`,
          `#if defined(ESP32)`,
          `    WiFi.setSleep(false);`,
          `#elif defined(ESP8266)`,
          `    WiFi.setSleepMode(WIFI_NONE_SLEEP);`,
          `#endif`,
        ]
      : []),
    ...(wifi.staticConfig
      ? [
          `#if defined(ARDUINO_UNOWIFIR4)`,
          `    WiFi.config(${wifi.staticConfig.ip}, ${wifi.staticConfig.dns}, ${wifi.staticConfig.gateway}, ${wifi.staticConfig.subnet});`,
          `#else`,
          `    WiFi.config(${wifi.staticConfig.ip}, ${wifi.staticConfig.gateway}, ${wifi.staticConfig.subnet}, ${wifi.staticConfig.dns});`,
          `#endif`,
        ]
      : []),
    `    _wifiInit = true;`,
    `  } else {`,
    `    if (WiFi.status() == WL_CONNECTED) return;`,
    `    if (millis() - _wifiLastAttemptMs < 5000u) return;`,
    `#if defined(ESP8266)`,
    `    // Still connecting: the core retries by itself, and a begin now would`,
    `    // leave status() short of connected once it has its address.`,
    `    if (WiFi.status() == WL_DISCONNECTED) return;`,
    `#endif`,
    `  }`,
    `  _wifiLastAttemptMs = millis();`,
    `  // WiFiS3's begin() waits inside its own connect timeout before returning,`,
    `  // so on the UNO R4 WiFi this is a slow call at most once every five seconds.`,
    `  WiFi.begin(${wifi.ssid}, ${wifi.password});`,
    `#endif`,
    `}`,
    `bool _netConnected() {`,
    `#if FLS_NET_SUPPORTED`,
    `  return WiFi.status() == WL_CONNECTED;`,
    `#else`,
    `  return false;`,
    `#endif`,
    `}`,
    ``,
  ].join('\n')
}

/**
 * The network for one sketch. `nodes` is the whole graph (one board's
 * partition), because a wired link is a hardware-only part with no ports and
 * the identity is the Board's, which has none either. Ask `networkUsedIn`
 * first: this emits a connection whether or not anything uses it.
 */
export function networkSketchCpp(nodes: readonly StudioNode[]): NetworkSketchEmit {
  const identity = boardNetworkIdentity(networkBoardIn(nodes))
  // Escaped like every user string; validation separately asks for a name
  // the network can carry (`boardHostnameProblem`).
  const hostname = cppStringLiteral(identity.hostname)
  const staticIp = parseIpv4Literal(identity.staticIp)
  const staticGateway = parseIpv4Literal(identity.staticGateway)
  const staticSubnet = parseIpv4Literal(identity.staticSubnet)
  const staticConfig = !identity.useDhcp && staticIp && staticGateway && staticSubnet
    ? {
        ip: ipAddressExpr(staticIp),
        gateway: ipAddressExpr(staticGateway),
        subnet: ipAddressExpr(staticSubnet),
        dns: ipAddressExpr(parseIpv4Literal(identity.staticDns)),
      }
    : null
  const wired = wiredNetworkIn(nodes)
  const include = networkIncludesCpp(wired)
  if (wired?.kind === 'onboard') {
    return {
      include,
      bootstrap: onboardEthernetBootstrapCpp({
        boardLabel: wired.boardLabel, ethernet: wired.ethernet, hostname, staticConfig,
      }).join('\n'),
      setup: ['  _netEnsureConnected();'],
    }
  }
  if (wired) {
    const p = wired.node.data.properties as Record<string, unknown>
    const d = libraryDefaults('EthernetModule')
    const pin = (key: string) => sanitizePin(p[key] ?? d[key], Number(d[key]))
    return {
      include,
      bootstrap: ethernetBootstrapCpp({
        label: partById(String(p.partId ?? DEFAULT_ETHERNET_PART_ID))?.label ?? 'W5500 Ethernet',
        sckPin: pin('sckPin'),
        mosiPin: pin('mosiPin'),
        misoPin: pin('misoPin'),
        csPin: pin('csPin'),
        intPin: pin('intPin'),
        resetPin: pin('resetPin'),
        hostname,
        staticConfig,
      }).join('\n'),
      setup: ['  _netEnsureConnected();'],
    }
  }
  // SSID/password are deliberately not Board properties (see
  // networkCredentials.ts), so they are looked up by the Board's node id.
  const credentials = boardNetworkCredentialsIn(nodes)
  return {
    include,
    bootstrap: wifiBootstrapCpp({
      ssid: cppStringLiteral(credentials.ssid),
      password: cppStringLiteral(credentials.password),
      hostname,
      staticConfig,
      awake: nodes.some((node) => node.data.nodeType === 'Board'
        && (node.data.properties as Record<string, unknown>).clockSync === 'follower'),
    }),
    setup: [],
  }
}
