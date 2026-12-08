import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BoardLinkContext, BoardLinkFrameEntry, BoardLinkNodeProperties } from '../../../build/boardLinks'
import {
  LINK_FLAG_QUIET, LINK_LOST_MS, LINK_QUIET_MS, boardLinkCodecCpp, boardLinkDateTimeCpp, boardLinkFirmware,
  type BoardLinkPlan, type LinkSend,
} from '../espNowLinkCpp'
import { rtcHelperCpp } from '../rtcCpp'

/*
 * A clock across a board link, and a sender's quiet frame, compiled and run on
 * the host. The clock keeps its Synced and Stale flags across the link; a
 * sender that says it is going quiet (a scan of every channel, a Wi-Fi join)
 * is not lost for its scan; a board whose own radio is away keeps the senders
 * it had. Needs a host g++ (WSL's on Windows) and skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const TABLE: BoardLinkFrameEntry[] = [{ index: 0, kind: 'datetime' }]
const CONTEXT: BoardLinkContext = {
  hash: 0x1234, linkId: '0a1b2c3d', channel: 1, boardOrder: ['rx', 'tx'], frames: { tx: TABLE }, wifiByBoard: {},
}
const SENDER: BoardLinkPlan = { context: CONTEXT, self: 1, receivers: [], linkIns: [], linkOuts: [], table: TABLE }
const RECEIVER: BoardLinkPlan = {
  context: CONTEXT, self: 0, linkIns: [], linkOuts: [], table: [],
  receivers: [{ sender: 1, table: TABLE, storage: new Map([[0, { kind: 'datetime', at: 0 }]]), wordStarts: [0], words: 1, presses: 0, texts: 0 }],
}
const SENDS: LinkSend[] = [{ index: 0, kind: 'datetime', expr: 'in_clock', label: 'clock', at: 0 }]
const LINK_IN = { slot: 0, senderBoardId: 'tx' } as BoardLinkNodeProperties

let directory = ''
let binary = ''
const run = (...args: string[]) => execFileSync(wslGpp ? 'wsl' : binary, wslGpp ? ['--exec', compilerPath(binary), ...args] : args)
  .toString().trim()

describe.skipIf(!nativeGpp && !wslGpp)('a clock and a quiet sender over the board link, on the host', () => {
  beforeAll(() => {
    directory = path.resolve(mkdtempSync(path.join(tmpdir(), 'board-link-clock-')))
    if (!directory.startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error('Unexpected native-test directory')
    const source = path.join(directory, 'clock.cpp')
    binary = path.join(directory, nativeGpp && process.platform === 'win32' ? 'clock.exe' : 'clock')
    const stage = boardLinkFirmware(SENDER, SENDS, { joinsWifi: false, key: null }).stage
    const key = 'static const uint8_t _lnkKey[16] = { 0 };\nstatic const uint32_t LNK_LINK_ID = 0x0a1b2c3du;\nstatic const uint32_t LNK_SCHEMA_HASH = 0x1234u;'
    const hmac = 'static void _lnkHmac(const uint8_t *data, size_t len, uint8_t *out) { memset(out, 0, 32); for (size_t i = 0; i < len; i++) out[i % 32] ^= data[i]; }'
    writeFileSync(source, `#include <cstdint>
#include <cstddef>
#include <cstring>
#include <cstdio>
#include <cstdlib>
${rtcHelperCpp().join('\n')}
namespace tx {
${key}
static const uint8_t LNK_SELF = 1;
${hmac}
${boardLinkCodecCpp(SENDER, SENDS)}
_RtcDateTimeValue in_clock;
void stage() {
${stage.join('\n')}
}
}
namespace rx {
${key}
static const uint8_t LNK_SELF = 0;
${hmac}
${boardLinkCodecCpp(RECEIVER, [])}
_RtcDateTimeValue read() {
${boardLinkDateTimeCpp(RECEIVER, LINK_IN, 'clk').join('\n')}
  return clk;
}
}
int main(int argc, char **argv) {
  // argv: year month day secondsOfDay synced quiet, then the receiver's tick times.
  tx::in_clock = { true, atoi(argv[5]) != 0, !atoi(argv[5]), 0, 0, 0, 0, (float)atoi(argv[3]), (float)atoi(argv[2]), (float)atoi(argv[1]), (float)atoi(argv[4]), false };
  tx::_lnkTxQuiet = atoi(argv[6]) != 0;
  tx::stage();
  uint8_t f[250];
  size_t n = tx::_lnkBuild(f, 1000);
  if (n == 0) return 2;
  rx::_lnkAccept(f, n, 1000);
  rx::_lnkTick(1000);
  _RtcDateTimeValue c = rx::read();
  printf("%d %d %d %04d-%02d-%02d %d %d", c.valid, c.synced, c.stale, (int)c.year, (int)c.month, (int)c.day, (int)c.secondsOfDay, (int)c.weekday);
  for (int i = 7; i < argc; i++) {
    if (argv[i][0] == 'd') { rx::_lnkDeaf = argv[i][1] == '1'; continue; }
    rx::_lnkTick((uint32_t)atoi(argv[i]));
    printf(" %d", rx::_lnkUp1 ? 1 : 0);
  }
  printf("\\n");
  return 0;
}
`)
    const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-variable', source, '-o', binary]
    execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
  }, 120_000)

  afterAll(() => {
    if (directory) rmSync(directory, { recursive: true, force: true })
  })

  it('keeps a synced clock synced, and an unsynced one stale', () => {
    // 2027-07-04 is a Sunday; 18:30:15 is 66615 s into the day.
    expect(run('2027', '7', '4', '66615', '1', '0')).toBe('1 1 0 2027-07-04 66615 0')
    expect(run('2027', '7', '4', '66615', '0', '0')).toBe('1 0 1 2027-07-04 66615 0')
    // Through 2067, the word's last year.
    expect(run('2067', '12', '31', '86399', '1', '0')).toBe('1 1 0 2067-12-31 86399 6')
  })

  it('drops a sender after a second, or after its quiet frame only once the scan is over', () => {
    const lost = String(1000 + LINK_LOST_MS)
    expect(run('2027', '7', '4', '0', '1', '0', '1999', lost)).toMatch(/ 1 0$/)
    expect(run('2027', '7', '4', '0', '1', '1', lost, String(1000 + LINK_QUIET_MS - 1), String(1000 + LINK_QUIET_MS))).toMatch(/ 1 1 0$/)
    expect(LINK_FLAG_QUIET).toBe(2)
  })

  it('keeps a sender while this board cannot hear, counting from when it can again', () => {
    // Deaf from 1500 to 4000 (its own scan): up throughout, then lost a second later.
    expect(run('2027', '7', '4', '0', '1', '0', 'd1', '1500', '4000', 'd0', '4500', '5000')).toMatch(/ 1 1 1 0$/)
  })
})
