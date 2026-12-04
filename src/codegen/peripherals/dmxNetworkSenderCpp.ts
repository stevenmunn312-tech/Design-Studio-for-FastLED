import { cppStringLiteral } from '../cppLiterals'
import type { DmxNetworkProtocol } from '../../state/peripherals/dmxFixture'

/*
 * DMX sent over the network: Art-Net (ArtDmx) and sACN (E1.31) data packets,
 * one per universe, over the board's one network connection
 * (peripherals/networkCpp.ts), with no library.
 *
 * Each universe holds its slots in `_dmxArt_<n>` or `_dmxSacn_<n>`, which the
 * DMX Fixture nodes on it write each frame. Once a frame, after the graph, the
 * sketch sends every universe, at most every 25 ms (40 a second, as on the
 * line), and only while the network is up; until then the levels wait in the
 * buffers.
 *
 * Art-Net goes to port 6454: broadcast to 255.255.255.255, so every node on
 * the local network hears it, unless the universe's fixtures name the nodes
 * to send it to (`dmxArtNetDestinations`), when each gets it alone. Only as many slots
 * as the fixtures use are sent, an even count as Art-Net asks, never fewer
 * than 2. sACN goes to the universe's multicast group, 239.255.<hi>.<lo>, port
 * 5568, at the default priority of 100. Its source is named for the board's
 * hostname, and its CID (the sender's UUID) is fixed per board at generation
 * time, so a receiver sees one source across restarts.
 *
 * Both are sent from one socket on a port the stack picks, as the Frame
 * Stream's DDP is; a receiver listens on the protocol's port and does not
 * answer.
 */

/** The least time between two sends of every universe. */
const SEND_PERIOD_MS = 25

/** One universe as the sketch sends it. */
export interface DmxNetworkUniverseEmit {
  protocol: DmxNetworkProtocol
  universe: number
  /** How many slots the packet carries, from channel 1 (`dmxNetworkSlots`). */
  slots: number
  /** Art-Net only: where the packet goes (`dmxArtNetDestinations`); broadcast when absent. */
  destinations?: readonly (readonly number[])[]
}

/** Who the sketch sends sACN as: the board's hostname, and a seed for its CID. */
export interface DmxNetworkSource {
  name: string
  /** Fixed per board: its node id and hostname. */
  seed: string
}

export interface DmxNetworkSenderEmission {
  globals: string[]
  /** Called once a frame after the graph, so a packet carries every fixture's levels of one frame. */
  send: string[]
}

const bufferName = (universe: Pick<DmxNetworkUniverseEmit, 'protocol' | 'universe'>) =>
  `_dmx${universe.protocol === 'Art-Net' ? 'Art' : 'Sacn'}_${universe.universe}`

/** The slot of a network universe's buffer that DMX channel `channel` (from 1) is sent from. */
export function dmxNetworkSlotCpp(universe: Pick<DmxNetworkUniverseEmit, 'protocol' | 'universe'>, channel: number): string {
  return `${bufferName(universe)}[${channel - 1}]`
}

/**
 * Sixteen bytes from a string, shaped as a version 4 UUID: the same board
 * gives the same CID in every sketch. FNV-1a, run on until 16 bytes are out.
 */
export function sacnCid(seed: string): number[] {
  const bytes: number[] = []
  let hash = 0x811c9dc5
  for (let round = 0; bytes.length < 16; round += 1) {
    for (const char of `${seed}#${round}`) {
      hash ^= char.charCodeAt(0)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    bytes.push(hash & 0xff, (hash >>> 8) & 0xff, (hash >>> 16) & 0xff, (hash >>> 24) & 0xff)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return bytes.slice(0, 16)
}

const hex = (value: number) => `0x${value.toString(16).padStart(2, '0')}`

const ART_SEND_CPP: readonly string[] = [
  '// Art-Net ArtDmx, broadcast on the local network or sent to one node.',
  'static uint8_t _dmxArtNext(uint8_t *seq) {',
  '  if (++*seq == 0) *seq = 1;  // 0 would turn the receiver\'s reordering off',
  '  return *seq;',
  '}',
  'static void _dmxArtSend(IPAddress to, uint16_t universe, uint8_t seq, const uint8_t *data, uint16_t count) {',
  '  uint8_t head[18] = {',
  '    \'A\', \'r\', \'t\', \'-\', \'N\', \'e\', \'t\', 0,',
  '    0x00, 0x50,  // OpDmx, low byte first',
  '    0, 14,       // protocol version 14',
  '    seq, 0,      // sequence, physical port',
  '    (uint8_t)(universe & 0xff), (uint8_t)(universe >> 8),',
  '    (uint8_t)(count >> 8), (uint8_t)(count & 0xff),',
  '  };',
  '  _dmxNetUdp.beginPacket(to, 6454);',
  '  _dmxNetUdp.write(head, sizeof(head));',
  '  _dmxNetUdp.write(data, count);',
  '  _dmxNetUdp.endPacket();',
  '}',
]

/**
 * One universe's send. An Art-Net universe takes one sequence number a
 * frame, and its packet goes to each destination with it, so a node sent to
 * twice still sees one frame.
 */
function universeSendCpp(universe: DmxNetworkUniverseEmit): string[] {
  const name = bufferName(universe)
  if (universe.protocol !== 'Art-Net') return [`  _dmxSacnSend(${universe.universe}, &${name}Seq, ${name}, ${universe.slots});`]
  const destinations = universe.destinations?.length ? universe.destinations : [[255, 255, 255, 255]]
  const send = (to: readonly number[], seq: string) =>
    `_dmxArtSend(IPAddress(${to.join(', ')}), ${universe.universe}, ${seq}, ${name}, ${universe.slots});`
  if (destinations.length === 1) return [`  ${send(destinations[0], `_dmxArtNext(&${name}Seq)`)}`]
  return [
    '  {',
    `    uint8_t seq = _dmxArtNext(&${name}Seq);`,
    ...destinations.map((to) => `    ${send(to, 'seq')}`),
    '  }',
  ]
}

function sacnSendCpp(source: DmxNetworkSource): string[] {
  return [
    '// sACN (E1.31) data packet, multicast to the universe\'s group.',
    `static const uint8_t _dmxSacnCid[16] = { ${sacnCid(source.seed).map(hex).join(', ')} };`,
    'static void _dmxSacnSend(uint16_t universe, uint8_t *seq, const uint8_t *data, uint16_t count) {',
    '  uint8_t head[126] = {0};',
    '  head[1] = 0x10;  // preamble size',
    '  memcpy(head + 4, "ASC-E1.17\\0\\0\\0", 12);',
    '  uint16_t rootLen = 110 + count, frameLen = 88 + count, dmpLen = 11 + count, values = count + 1;',
    '  head[16] = 0x70 | (rootLen >> 8); head[17] = rootLen & 0xff;',
    '  head[21] = 0x04;  // root vector: E1.31 data',
    '  memcpy(head + 22, _dmxSacnCid, 16);',
    '  head[38] = 0x70 | (frameLen >> 8); head[39] = frameLen & 0xff;',
    '  head[43] = 0x02;  // framing vector: DMP data',
    `  strncpy((char *)head + 44, ${cppStringLiteral(source.name)}, 63);  // source name`,
    '  head[108] = 100;  // priority',
    '  head[111] = (*seq)++;',
    '  head[113] = universe >> 8; head[114] = universe & 0xff;',
    '  head[115] = 0x70 | (dmpLen >> 8); head[116] = dmpLen & 0xff;',
    '  head[117] = 0x02; head[118] = 0xa1;  // set property, one-byte values',
    '  head[122] = 0x01;  // address increment',
    '  head[123] = values >> 8; head[124] = values & 0xff;  // the start code (0, at 125) and the slots',
    '  _dmxNetUdp.beginPacket(IPAddress(239, 255, universe >> 8, universe & 0xff), 5568);',
    '  _dmxNetUdp.write(head, sizeof(head));',
    '  _dmxNetUdp.write(data, count);',
    '  _dmxNetUdp.endPacket();',
    '}',
  ]
}

/** The sketch for every network universe, or nothing with none. */
export function dmxNetworkSenderEmission(
  universes: readonly DmxNetworkUniverseEmit[],
  source: DmxNetworkSource,
): DmxNetworkSenderEmission {
  if (universes.length === 0) return { globals: [], send: [] }
  const art = universes.some((universe) => universe.protocol === 'Art-Net')
  const sacn = universes.some((universe) => universe.protocol === 'sACN')
  return {
    globals: [
      '// DMX over the network: Art-Net and sACN data packets, one per universe (no library).',
      ...universes.flatMap((universe) => [
        `static uint8_t ${bufferName(universe)}[${universe.slots}] = {0};`,
        `static uint8_t ${bufferName(universe)}Seq = 0;`,
      ]),
      '#if FLS_NET_SUPPORTED',
      'static WiFiUDP _dmxNetUdp;',
      'static bool _dmxNetBegun = false;',
      'static uint32_t _dmxNetLastMs = 0;',
      ...(art ? ART_SEND_CPP : []),
      ...(sacn ? sacnSendCpp(source) : []),
      '#endif',
      'static void _dmxNetSend() {',
      '#if FLS_NET_SUPPORTED',
      '  _netEnsureConnected();',
      '  if (!_netConnected()) return;',
      '  uint32_t now = millis();',
      `  if (now - _dmxNetLastMs < ${SEND_PERIOD_MS}u) return;`,
      '  _dmxNetLastMs = now;',
      '  if (!_dmxNetBegun) { _dmxNetUdp.begin(0); _dmxNetBegun = true; }',
      ...universes.flatMap(universeSendCpp),
      '#endif',
      '}',
    ],
    send: ['  _dmxNetSend();'],
  }
}
