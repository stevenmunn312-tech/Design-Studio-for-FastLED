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
 * built into. See docs/design/networking.md#wired-ethernet and
 * docs/design/networking.md#dmx--art-net-input for the one-connection rule.
 */

import type { StudioNode } from '../../state/graphStore'
import { libraryDefaults } from '../../state/nodeLibrary'
import {
  boardNetworkCredentialsIn, boardNetworkIdentity, networkBoardIn,
} from '../../state/peripherals/boardNetwork'
import { DEFAULT_ETHERNET_PART_ID, wiredNetworkIn, type WiredNetwork } from '../../state/peripherals/ethernetModule'
import { boardTakesWirelessUpdates } from '../../state/peripherals/wirelessUpdates'
import { dmxUsesNetwork } from '../../state/peripherals/dmxTransceiver'
import { dmxFixtureUsesNetwork } from '../../state/peripherals/dmxFixture'
import { HOME_ASSISTANT_NODE_TYPE } from '../../state/peripherals/homeAssistant'
import { mqttBrokerIn, mqttBrokerUsable } from '../../state/peripherals/mqttBroker'
import { streamUsesNetwork } from '../../nodes/output/frameStream'
import { partById } from '../../build/parts/partCatalogue'
import { cppStringLiteral } from '../cppLiterals'
import { parseIpv4 } from '../../utils/ipv4'
import { sanitizePin } from '../hardwarePins'
import { boardSyncsClock } from './boardSyncCpp'
import { boardLinkPropertiesOf } from '../../build/boardLinks'
import { rtcTimeSource } from '../../state/peripherals/rtc'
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
 * sync, the Web Remote's page, a Home Assistant light, a Music Player
 * streaming internet radio, and a Board whose clock sync is on or which takes
 * wireless updates are the users of the network.
 */
export function usesNetwork(node: Pick<StudioNode, 'data'>): boolean {
  const props = node.data.properties as Record<string, unknown>
  return (node.data.nodeType === 'DMXInput' && dmxUsesNetwork(props))
    || dmxFixtureUsesNetwork(node)
    || node.data.nodeType === 'WebRemoteInput'
    || node.data.nodeType === HOME_ASSISTANT_NODE_TYPE
    || node.data.nodeType === 'DdpInput'
    || (node.data.nodeType === 'PatternMaster' && musicPlayerSource(node) === 'Internet Radio')
    || (node.data.nodeType === 'StreamOutput' && streamUsesNetwork(props))
    || (node.data.nodeType === 'RTCInput' && String(props.timeSource ?? 'Compile Time') === 'NTP')
    || boardSyncsClock(node)
    || boardTakesWirelessUpdates(node)
}

/**
 * Whether the sketch built from `nodes` brings its network up: something in
 * it uses the network. The settings it comes up with are the Board's, read
 * from the whole graph by `networkSketchCpp`.
 */
export function networkUsedIn(nodes: readonly Pick<StudioNode, 'data'>[]): boolean {
  return nodes.some(usesNetwork)
}

/**
 * Whether the sketch that emits `reachable`, out of the whole graph `nodes`,
 * starts its network. It is `networkUsedIn` less the one user that can have
 * nothing to reach: a Home Assistant node whose board has no usable broker on
 * this machine carries no MQTT client (homeAssistantCpp.ts), so by itself it
 * starts nothing. Validation keeps asking `networkUsedIn`: the node still
 * means to use the network, and its board still has to be able to.
 */
export function networkStartedIn(
  reachable: readonly Pick<StudioNode, 'data'>[], nodes: readonly Pick<StudioNode, 'id' | 'data'>[],
): boolean {
  const client = mqttBrokerUsable(mqttBrokerIn(nodes))
  return reachable.some((node) => usesNetwork(node) && (client || node.data.nodeType !== HOME_ASSISTANT_NODE_TYPE))
}

export function ipAddressExpr(value: [number, number, number, number] | null): string {
  const ip = value ?? [0, 0, 0, 0]
  return `IPAddress(${ip[0]}, ${ip[1]}, ${ip[2]}, ${ip[3]})`
}

/**
 * How long an NTP Clock stays synced after SNTP last set the time: the ESP
 * cores ask every hour and the UNO R4 branch every 15 minutes, so this is a
 * few missed answers, not a router that reboots.
 */
export const RTC_NTP_STALE_MS = 4 * 60 * 60 * 1000

/** The graph has a Clock that keeps time from NTP. */
export function ntpClockIn(nodes: readonly StudioNode[]): boolean {
  return nodes.some((node) => node.data.nodeType === 'RTCInput'
    && rtcTimeSource(node.data.properties as Record<string, unknown>) === 'NTP')
}

/**
 * When SNTP last set the clock, shared by every NTP Clock in the sketch.
 * `sntp_get_sync_status()` reports a sync once and then resets, so one reader
 * owns it; the ESP8266 says so through `settimeofday_cb`. It rides on the
 * bootstrap, with its headers, only when the graph has an NTP Clock
 * (`ntpClockIn`): every network user builds its bootstrap from the same
 * graph, so the blocks stay identical and still dedupe, and a sketch with no
 * NTP Clock carries neither the tracker nor the SNTP headers.
 */
export function sntpSyncTrackerCpp(): string[] {
  return [
    `#if FLS_NET_SUPPORTED && FLS_NET_SNTP`,
    `// Synced from SNTP's own report, never from Wi-Fi association: a router that`,
    `// reboots leaves the time good, and a link with no NTP answer is not a sync.`,
    `static uint32_t _netSntpAtMs = 0;`,
    `static bool _netSntpEver = false;`,
    `bool _netSntpSynced() {`,
    `#if defined(ESP32)`,
    `  if (sntp_get_sync_status() == SNTP_SYNC_STATUS_COMPLETED) { _netSntpAtMs = millis(); _netSntpEver = true; }`,
    `#elif defined(ESP8266)`,
    `  static bool _netSntpArmed = false;`,
    `  if (!_netSntpArmed) {`,
    `    settimeofday_cb([](bool fromSntp) { if (fromSntp) { _netSntpAtMs = millis(); _netSntpEver = true; } });`,
    `    _netSntpArmed = true;`,
    `  }`,
    `#endif`,
    `  return _netSntpEver && (uint32_t)(millis() - _netSntpAtMs) < ${RTC_NTP_STALE_MS}u;`,
    `}`,
    `#endif`,
  ]
}

/**
 * `FLS_NET_SUPPORTED`: the core has a Wi-Fi station and `WiFiUDP`.
 * `FLS_NET_SNTP`: the core also keeps civil time itself (`configTime`,
 * `time()`), which the ESP cores do and WiFiS3 on the UNO R4 WiFi does not;
 * the RTC runs its own SNTP exchange over `WiFiUDP` there. Wired Ethernet is
 * ESP32-only, so its headers stay in that branch.
 */
function networkIncludesCpp(wired: WiredNetwork | null, sntp: boolean): string {
  return [
    `#if defined(ESP32)`,
    `#include <WiFi.h>`,
    `#include <WiFiUdp.h>`,
    `#include <time.h>`,
    ...(sntp ? [`#include <esp_sntp.h>`] : []),
    ...(wired ? (wired.kind === 'onboard' ? ONBOARD_ETHERNET_INCLUDES_CPP : ETHERNET_INCLUDES_CPP) : []),
    `#define FLS_NET_SUPPORTED 1`,
    `#define FLS_NET_SNTP 1`,
    `#elif defined(ESP8266)`,
    `#include <ESP8266WiFi.h>`,
    `#include <WiFiUdp.h>`,
    `#include <time.h>`,
    ...(sntp ? [`#include <coredecls.h>`] : []),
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
  /**
   * A board link shares this radio (espNowLinkCpp.ts). With no router in reach
   * the ESP32 core reconnects on every "no access point found", so it scans
   * without pause and hops channels under ESP-NOW. Here the sketch owns the
   * retries, backing off from ten seconds to a minute, and the link parks the
   * radio on its own channel between them (`_wifiLastAttemptMs`, `_wifiRetryMs`,
   * announced by `FLS_WIFI_LINK_RETRY`).
   */
  linkRadio: boolean
  /** The graph has an NTP Clock, which reads `_netSntpSynced()`. */
  sntp: boolean
}

/** The first wait between two Wi-Fi joins on a board whose radio a board link shares. */
export const WIFI_LINK_RETRY_MIN_MS = 10000
/** The longest such wait. */
export const WIFI_LINK_RETRY_MAX_MS = 60000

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
    `// Shared Wi-Fi bootstrap: every network feature of this sketch joins through it.`,
    `static bool _wifiInit = false;`,
    `static uint32_t _wifiLastAttemptMs = 0;`,
    ...(wifi.linkRadio ? [
      `#define FLS_WIFI_LINK_RETRY 1  // the board link parks the radio between joins`,
      `static uint32_t _wifiRetryMs = ${WIFI_LINK_RETRY_MIN_MS}u;  // doubled after each miss, up to a minute`,
    ] : []),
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
    ...(wifi.linkRadio
      ? [
          `#if defined(ESP32) || defined(ESP8266)`,
          `    // The sketch retries, with backoff: the core's own reconnect would scan`,
          `    // every channel without pause while the router is away.`,
          `    WiFi.setAutoReconnect(false);`,
          `#endif`,
        ]
      : []),
    `    _wifiInit = true;`,
    `  } else {`,
    ...(wifi.linkRadio
      ? [
          `    if (WiFi.status() == WL_CONNECTED) { _wifiRetryMs = ${WIFI_LINK_RETRY_MIN_MS}u; return; }`,
          `    if (millis() - _wifiLastAttemptMs < _wifiRetryMs) return;`,
        ]
      : [
          `    if (WiFi.status() == WL_CONNECTED) return;`,
          `    if (millis() - _wifiLastAttemptMs < 5000u) return;`,
        ]),
    `#if defined(ESP8266)`,
    `    // Still connecting: the core retries by itself, and a begin now would`,
    `    // leave status() short of connected once it has its address.`,
    `    if (WiFi.status() == WL_DISCONNECTED) return;`,
    `#endif`,
    `  }`,
    ...(wifi.linkRadio
      ? [`  if (_wifiLastAttemptMs != 0u) _wifiRetryMs = _wifiRetryMs >= ${WIFI_LINK_RETRY_MAX_MS / 2}u ? ${WIFI_LINK_RETRY_MAX_MS}u : _wifiRetryMs * 2u;`]
      : []),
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
    ...(wifi.sntp ? sntpSyncTrackerCpp() : []),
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
  const staticIp = parseIpv4(identity.staticIp)
  const staticGateway = parseIpv4(identity.staticGateway)
  const staticSubnet = parseIpv4(identity.staticSubnet)
  const staticConfig = !identity.useDhcp && staticIp && staticGateway && staticSubnet
    ? {
        ip: ipAddressExpr(staticIp),
        gateway: ipAddressExpr(staticGateway),
        subnet: ipAddressExpr(staticSubnet),
        // An empty name server means the gateway, as the field says.
        dns: ipAddressExpr(parseIpv4(identity.staticDns) ?? staticGateway),
      }
    : null
  const wired = wiredNetworkIn(nodes)
  const sntp = ntpClockIn(nodes)
  const include = networkIncludesCpp(wired, sntp)
  if (wired?.kind === 'onboard') {
    return {
      include,
      bootstrap: [...onboardEthernetBootstrapCpp({
        boardLabel: wired.boardLabel, ethernet: wired.ethernet, hostname, staticConfig,
      }), ...(sntp ? sntpSyncTrackerCpp() : [])].join('\n'),
      setup: ['  _netEnsureConnected();'],
    }
  }
  if (wired) {
    const p = wired.node.data.properties as Record<string, unknown>
    const d = libraryDefaults('EthernetModule')
    const pin = (key: string) => sanitizePin(p[key] ?? d[key], Number(d[key]))
    return {
      include,
      bootstrap: [...ethernetBootstrapCpp({
        label: partById(String(p.partId ?? DEFAULT_ETHERNET_PART_ID))?.label ?? 'W5500 Ethernet',
        sckPin: pin('sckPin'),
        mosiPin: pin('mosiPin'),
        misoPin: pin('misoPin'),
        csPin: pin('csPin'),
        intPin: pin('intPin'),
        resetPin: pin('resetPin'),
        hostname,
        staticConfig,
      }), ...(sntp ? sntpSyncTrackerCpp() : [])].join('\n'),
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
      linkRadio: nodes.some((node) => Boolean(boardLinkPropertiesOf(node)?.link)),
      sntp,
    }),
    setup: [],
  }
}
