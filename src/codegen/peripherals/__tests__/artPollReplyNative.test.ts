/**
 * The emitted ArtPollReply, compiled with the host `g++` against a model of
 * the Arduino network classes, so its Art-Net 4 byte layout is tested without
 * a board. Skipped where no `g++` exists.
 */
import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults } from '../../../state/nodeLibrary'
import { artPollReplyCpp } from '../artPollReplyCpp'

const board = (hostname: string) => ({
  id: 'board',
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: { label: 'Board', nodeType: 'Board', category: 'hardware', properties: { ...libraryDefaults('Board'), wifiHostname: hostname }, inputs: [], outputs: [] },
}) as unknown as StudioNode

const HAS_GPP = spawnSync('g++', ['--version']).status === 0

/** Just enough of the Arduino network classes to run the reply and print its bytes. */
const NETWORK_MODEL = `#include <cstdint>
#include <cstdio>
#include <cstring>
#define FLS_NET_SUPPORTED 1
struct IPAddress {
  uint8_t b[4];
  IPAddress(uint8_t a = 0, uint8_t c = 0, uint8_t d = 0, uint8_t e = 0) : b{a, c, d, e} {}
  uint8_t operator[](int i) const { return b[i]; }
};
struct {
  IPAddress localIP() { return IPAddress(192, 168, 1, 50); }
  uint8_t *macAddress(uint8_t *mac) { const uint8_t m[6] = {0x24, 0x6f, 0x28, 0xaa, 0xbb, 0xcc}; memcpy(mac, m, 6); return mac; }
} WiFi;
struct WiFiUDP {
  uint8_t out[600]; size_t len = 0; IPAddress to; uint16_t port = 0;
  int beginPacket(IPAddress ip, uint16_t p) { to = ip; port = p; len = 0; return 1; }
  size_t write(const uint8_t *data, size_t n) { memcpy(out + len, data, n); len += n; return n; }
  int endPacket() { return 1; }
};
`

const NATIVE_MAIN = `
int main() {
  WiFiUDP udp;
  _artPollReply(udp, IPAddress(192, 168, 1, 10), 0x0123, 2, true);
  const uint8_t *r = udp.out;
  printf("len=%u to=%u.%u.%u.%u:%u\\n", (unsigned)udp.len, udp.to[0], udp.to[1], udp.to[2], udp.to[3], udp.port);
  printf("id=%s op=%02x%02x port=%02x%02x\\n", (const char *)r, r[9], r[8], r[15], r[14]);
  printf("ip=%u.%u.%u.%u bind=%u.%u.%u.%u index=%u\\n", r[10], r[11], r[12], r[13], r[207], r[208], r[209], r[210], r[211]);
  printf("net=%u sub=%u uni=%u ports=%u type=%02x good=%02x\\n", r[18], r[19], r[190], r[173], r[174], r[182]);
  printf("short=%s\\nlong=%s\\nreport=%s\\n", (const char *)r + 26, (const char *)r + 44, (const char *)r + 108);
  printf("mac=%02x:%02x:%02x:%02x:%02x:%02x status2=%02x\\n", r[201], r[202], r[203], r[204], r[205], r[206], r[212]);
  _artPollReply(udp, IPAddress(10, 0, 0, 1), 5, 1, false);
  printf("again report=%s good=%02x net=%u sub=%u uni=%u\\n", (const char *)udp.out + 108, udp.out[182], udp.out[18], udp.out[19], udp.out[190]);
  return 0;
}
`

describe.skipIf(!HAS_GPP)('ArtPollReply native bytes', () => {
  it('lays out an Art-Net 4 reply', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'artpoll-'))
    try {
      const source = path.join(dir, 'reply.cpp')
      const binary = path.join(dir, 'reply')
      const reply = artPollReplyCpp([board('stage-left')])
      writeFileSync(source, `${NETWORK_MODEL}${reply}\n${NATIVE_MAIN}`)
      execFileSync('g++', ['-O1', '-Wall', '-Wno-unused-function', '-o', binary, source])
      expect(execFileSync(binary, { encoding: 'utf8' }).trim().split('\n')).toEqual([
        'len=239 to=192.168.1.10:6454',
        'id=Art-Net op=2100 port=1936',
        'ip=192.168.1.50 bind=192.168.1.50 index=2',
        'net=1 sub=2 uni=3 ports=1 type=80 good=80',
        'short=stage-left',
        'long=stage-left (Design Studio for FastLED)',
        'report=#0001 [0001] OK',
        'mac=24:6f:28:aa:bb:cc status2=08',
        'again report=#0001 [0002] OK good=00 net=0 sub=0 uni=5',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
