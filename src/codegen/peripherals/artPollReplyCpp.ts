import type { StudioNode } from '../../state/graphStore'
import { boardNetworkIdentity, networkBoardIn } from '../../state/peripherals/boardNetwork'
import { dmxNetworkProtocol } from '../../state/peripherals/dmxTransceiver'
import { wiredNetworkIn } from '../../state/peripherals/ethernetModule'
import { cppStringLiteral } from '../cppLiterals'

/*
 * Art-Net discovery for a board that receives Art-Net: a lighting console or
 * node manager broadcasts ArtPoll to port 6454 every few seconds, and every
 * node answers with an ArtPollReply naming itself and the Port-Address it
 * listens on, so the board shows in the console's node list.
 *
 * Each Art-Net DMX Input answers on its own socket for its own universe, as
 * one output port: the board is the root node with BindIndex 1, and a second
 * Art-Net input on the same board answers as BindIndex 2, and so on. The
 * reply goes back to the poller on port 6454 and carries the board's address
 * and MAC from whichever link the sketch brought up, its hostname as the
 * short name, and whether the universe has had a packet in the last two
 * seconds. A poll in targeted mode is answered only when the universe falls
 * inside the range it names.
 *
 * Only a board that listens on port 6454 hears a poll: one moved to another
 * port, or one that only sends Art-Net (its socket is on a port the stack
 * picks), stays out of the node list.
 */

/** ArtPollReply is 239 bytes in Art-Net 4. */
const REPLY_SIZE = 239

/**
 * The reply function, one block so a caller that dedupes global lines emits
 * it once for every Art-Net input on the board. `nodes` is the board's whole
 * graph: the link and the hostname are the board's, not the input's.
 */
export function artPollReplyCpp(nodes: readonly StudioNode[]): string {
  const wired = wiredNetworkIn(nodes) !== null
  const net = wired ? 'ETH' : 'WiFi'
  const hostname = cppStringLiteral(boardNetworkIdentity(networkBoardIn(nodes)).hostname)
  return [
    '#if FLS_NET_SUPPORTED',
    '// Art-Net ArtPollReply: one output port, so a console finds the board.',
    'static uint16_t _artPollReplies = 0;',
    'static void _artPollReply(WiFiUDP &udp, IPAddress to, uint16_t universe, uint8_t bindIndex, bool live) {',
    `  uint8_t r[${REPLY_SIZE}] = {0};`,
    '  memcpy(r, "Art-Net\\0", 8);',
    '  r[8] = 0x00; r[9] = 0x21;  // OpPollReply, low byte first',
    `  IPAddress ip = ${net}.localIP();`,
    '  for (int i = 0; i < 4; i++) { r[10 + i] = ip[i]; r[207 + i] = ip[i]; }  // address and BindIp',
    '  r[14] = 0x36; r[15] = 0x19;  // port 6454, low byte first',
    '  r[17] = 1;  // firmware version',
    '  r[18] = (universe >> 8) & 0x7f;  // Net',
    '  r[19] = (universe >> 4) & 0x0f;  // Sub-Net',
    '  r[21] = 0xff;  // OEM code: unregistered',
    '  r[23] = 0xd0;  // indicators normal, Port-Address set on the board',
    '  r[24] = 0xf0; r[25] = 0x7f;  // ESTA code: prototype',
    `  strncpy((char *)r + 26, ${hostname}, 17);  // short name`,
    `  snprintf((char *)r + 44, 64, "%s (Design Studio for FastLED)", ${hostname});  // long name`,
    '  snprintf((char *)r + 108, 64, "#0001 [%04u] OK", (unsigned)(++_artPollReplies % 10000u));  // node report',
    '  r[173] = 1;  // one port',
    '  r[174] = 0x80;  // it outputs DMX512 from Art-Net',
    '  r[182] = live ? 0x80 : 0x00;  // data arriving',
    '  r[190] = universe & 0x0f;  // Universe',
    `  ${net}.macAddress(r + 201);`,
    '  r[211] = bindIndex;',
    '  r[212] = 0x08;  // 15-bit Port-Address',
    '  r[213] = 0xc0;  // no RDM, continuous output',
    '  udp.beginPacket(to, 6454);',
    '  udp.write(r, sizeof(r));',
    '  udp.endPacket();',
    '}',
    '#endif',
  ].join('\n')
}

/**
 * Where `nodeId` answers among the board's Art-Net inputs, from 1: the
 * BindIndex that tells one port's reply from another's.
 */
export function artPollBindIndex(nodes: readonly StudioNode[], nodeId: string): number {
  const listeners = nodes.filter((node) => node.data.nodeType === 'DMXInput'
    && dmxNetworkProtocol(node.data.properties as Record<string, unknown>) === 'Art-Net')
  return Math.max(0, listeners.findIndex((node) => node.id === nodeId)) + 1
}
