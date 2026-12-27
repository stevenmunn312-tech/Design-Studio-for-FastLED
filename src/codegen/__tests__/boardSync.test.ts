/**
 * The clock-sync protocol in generated firmware: the leader broadcasts, the
 * follower keeps an offset, every synced board reads `_syncNowMs()`, a show
 * follower adopts the leader's state and makes no picks of its own, and a
 * Board with sync off leaves the sketch byte for byte as it was.
 * See docs/design/multi-board.md "Keeping boards in time".
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { generateShowSketch } from '../showGenerator'
import { buildShowPlayer } from '../../utils/showUpload'
import { compileCppSnippet } from '../../test-utils/cppSnippet'
import { intervalControlFixture } from '../../test-utils/intervalControlFixture'
import { useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'
import {
  SYNC_DATAGRAM_BYTES, SYNC_VERSION, boardSyncGlobalsCpp, boardSyncIdentity, clockSyncRoleIn,
} from '../peripherals/boardSyncCpp'
import { networkUsedIn, usesNetwork } from '../peripherals/networkCpp'
import { boardPartition } from '../../build/boardPartition'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    nodeType, label: definition?.label ?? nodeType, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? (nodeType === 'GroupOutput' ? [{ id: 'frame', label: 'Frame', dataType: 'frame' }] : []),
    outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const BOARD = 'espressif-esp32-s3-devkitc-1'
type Role = 'off' | 'leader' | 'follower'
const board = (clockSync?: Role) =>
  node('board', 'Board', { profileId: BOARD, ...(clockSync ? { clockSync } : {}) })

/** A normal sketch whose pattern reads `t`. */
function normalSketch(role?: Role, extra: StudioNode[] = []) {
  const nodes = [board(role), ...extra, node('fx', 'Rainbow'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 })]
  return generateCpp(nodes, [edge('fx', 'frame', 'out', 'frame')])
}

const groups: GroupRegistry = {
  g0: { nodes: [node('a', 'SolidColor', { r: 0, g: 0, b: 255 }), node('go', 'GroupOutput')], edges: [edge('a', 'frame', 'go', 'frame')] },
  g1: { nodes: [node('b', 'Rainbow'), node('go', 'GroupOutput')], edges: [edge('b', 'frame', 'go', 'frame')] },
} as unknown as GroupRegistry

/** A rotating show; `transitionSec` 0 is a cut, a pool of styles draws per transition. */
function showSketch(role?: Role, show: Record<string, unknown> = {}, patternIds = ['g0', 'g1']) {
  const nodes = [
    board(role),
    node('pc', 'PatternCollection', { patternIds }),
    node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1, ...show }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ]
  return generateShowSketch(nodes, [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')], groups)
}

const lines = (source: string, text: string) => source.split('\n').filter((line) => line.includes(text))

/** The same show drawing each transition's style from a pool of two. */
function pooledShow(role: Role) {
  const nodes = [
    board(role),
    node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }),
    node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1 }),
    node('tr', 'TransitionPool', { transitions: ['crossfade', 'wipe'] }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ]
  const edges = [
    edge('pc', 'patternset', 'pm', 'patternset'), edge('tr', 'transitions', 'pm', 'transitions'),
    edge('pm', 'frame', 'out', 'frame'),
  ]
  return generateShowSketch(nodes, edges, groups)
}

// ── A TypeScript mirror of the datagram ───────────────────────────────────
interface SyncDatagram {
  hasShow: boolean
  leaderMs: number
  cur: number
  nxt: number
  transType: number
  transitioning: boolean
  phaseStart: number
  project: number
  collection: number
  boot: number
}
function encode(d: SyncDatagram): Uint8Array {
  const pkt = new Uint8Array(SYNC_DATAGRAM_BYTES)
  const le32 = (at: number, value: number) => { for (let i = 0; i < 4; i++) pkt[at + i] = (value >>> (8 * i)) & 0xff }
  pkt.set([0x46, 0x4c, 0x53, 0x59], 0)  // "FLSY"
  pkt[4] = SYNC_VERSION
  pkt[5] = d.hasShow ? 1 : 0
  le32(6, d.leaderMs)
  pkt[10] = d.cur; pkt[11] = d.nxt; pkt[12] = d.transType; pkt[13] = d.transitioning ? 1 : 0
  le32(14, d.phaseStart)
  le32(18, d.project)
  le32(22, d.collection)
  pkt[26] = d.boot & 0xff; pkt[27] = d.boot >> 8
  return pkt
}
function decode(pkt: Uint8Array): SyncDatagram | null {
  if (pkt.length !== SYNC_DATAGRAM_BYTES || String.fromCharCode(...pkt.subarray(0, 4)) !== 'FLSY' || pkt[4] !== SYNC_VERSION) return null
  const le32 = (at: number) => (pkt[at] | (pkt[at + 1] << 8) | (pkt[at + 2] << 16) | (pkt[at + 3] << 24)) >>> 0
  return {
    hasShow: (pkt[5] & 1) !== 0, leaderMs: le32(6),
    cur: pkt[10], nxt: pkt[11], transType: pkt[12], transitioning: pkt[13] !== 0, phaseStart: le32(14),
    project: le32(18), collection: le32(22), boot: pkt[26] | (pkt[27] << 8),
  }
}

describe('board clock sync', () => {
  beforeAll(() => useNetworkCredentialsStore.getState().setCredentials('board', { ssid: 'studio', password: 'secret' }))
  afterAll(() => useNetworkCredentialsStore.getState().removeCredentials('board'))

  it('makes a syncing Board a network user', () => {
    expect(usesNetwork(board())).toBe(false)
    expect(usesNetwork(board('off'))).toBe(false)
    expect(usesNetwork(board('leader'))).toBe(true)
    expect(usesNetwork(board('follower'))).toBe(true)
    expect(clockSyncRoleIn([board('follower')])).toBe('follower')
    expect(clockSyncRoleIn([board('off')])).toBeNull()
    expect(networkUsedIn([board('leader')])).toBe(true)
    expect(networkUsedIn([board('off')])).toBe(false)
  })

  it('leaves a sketch byte for byte unchanged when sync is off', () => {
    expect(normalSketch('off')).toBe(normalSketch())
    expect(normalSketch()).not.toContain('_sync')
    expect(normalSketch()).toContain('float t = (float)((millis()) & 0x7FFFFFu) / 1000.0f;')
    expect(showSketch('off')).toBe(showSketch())
    expect(showSketch()).not.toContain('_sync')
    expect(showSketch()).toContain('uint32_t now = millis();')
  })

  it('brings the network up from the Board alone, with its hostname and credentials', () => {
    const cpp = normalSketch('leader')
    expect(cpp).toContain('#include <WiFi.h>')
    expect(cpp).toContain('WiFi.setHostname("fastled-board");')
    // ESP32 core 3 hands the name to the station interface inside WiFi.mode.
    expect(cpp.indexOf('WiFi.setHostname(')).toBeLessThan(cpp.indexOf('WiFi.mode(WIFI_STA);'))
    expect(cpp).toContain('WiFi.begin("studio", "secret");')
    expect(lines(cpp, 'void _netEnsureConnected()')).toHaveLength(1)
    expect(cpp.indexOf('void _netEnsureConnected()')).toBeLessThan(cpp.indexOf('void _syncService('))
    expect(cpp.indexOf('void _syncService(')).toBeLessThan(cpp.indexOf('void setup()'))
  })

  it('reads the animation clock through _syncNowMs() on both roles', () => {
    for (const role of ['leader', 'follower'] as const) {
      const cpp = normalSketch(role)
      expect(cpp).toContain('float t = (float)((_syncNowMs()) & 0x7FFFFFu) / 1000.0f;')
      expect(cpp).not.toContain('float t = (float)((millis())')
      expect(cpp.indexOf('float t = _syncNowMs()')).toBeLessThan(cpp.indexOf('  _syncService();'))
      expect(lines(cpp, '  _syncService();')).toHaveLength(1)
    }
    expect(normalSketch('leader')).toContain('uint32_t _syncNowMs() {\n  return millis();\n}')
    expect(normalSketch('follower')).toContain('return millis() + (uint32_t)_syncOffsetMs;')
  })

  it('keeps _syncNowMs() as the Master Speed accumulator clock', () => {
    const cpp = normalSketch('follower', [node('speed', 'MasterSpeed', { speed: 1 })])
    expect(cpp).toContain('uint32_t _tNowMs = _syncNowMs();')
    expect(cpp).toContain('float t = (float)((_tAnimMs) & 0x7FFFFFu) / 1000.0f;')
  })

  it('broadcasts from the leader twice a second and receives on the follower', () => {
    const leader = normalSketch('leader')
    expect(leader).toContain('WiFiUDP _syncUdp;')
    expect(leader).toContain('_syncUdp.begin(6464);')
    expect(leader).toContain('if (txNow - _syncLastTxMs < 500u) return;')
    expect(leader).toContain('_syncUdp.beginPacket(IPAddress(255, 255, 255, 255), 6464);')
    expect(leader).toContain("pkt[0] = 'F'; pkt[1] = 'L'; pkt[2] = 'S'; pkt[3] = 'Y';")
    expect(leader).toContain('pkt[5] = 0;')
    expect(leader).not.toContain('_syncOffsetMs')
    expect(leader).not.toContain('_syncLocked')
    expect(leader).not.toContain('parsePacket')

    const follower = normalSketch('follower')
    expect(follower).toContain('for (int size = _syncUdp.parsePacket(); size > 0; size = _syncUdp.parsePacket())')
    expect(follower).toContain('int32_t sample = (int32_t)(leaderMs - millis());')
    // Modem sleep off, so a broadcast arrives when it is sent, not at a beacon.
    expect(follower).toContain('WiFi.setSleep(false);')
    expect(leader).not.toContain('WiFi.setSleep(false);')
    expect(follower).not.toContain('beginPacket')
    // No show in a normal sketch: nothing to lock onto or adopt.
    expect(follower).not.toContain('_syncLocked')
    expect(follower).not.toContain('_syncCur')
    // The ESP32-S3 sketch is specialised, so the network guards are folded away.
    expect(follower).not.toContain('FLS_NET_SUPPORTED')
  })

  it('writes and reads the datagram in the order the TypeScript mirror does', () => {
    const leader = pooledShow('leader')
    const follower = pooledShow('follower')
    // Field offsets, taken from the emitted C++ rather than assumed.
    const at = (source: string, re: RegExp) => Number(source.match(re)![1])
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(leaderMs & 0xFFu\);/)).toBe(6)
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(\(leaderMs >> 24\) & 0xFFu\);/)).toBe(9)
    expect(at(leader, /pkt\[(\d+)\] = cur;/)).toBe(10)
    expect(at(leader, /pkt\[(\d+)\] = nxt;/)).toBe(11)
    expect(at(leader, /pkt\[(\d+)\] = transType;/)).toBe(12)
    expect(at(leader, /pkt\[(\d+)\] = transitioning \? 1 : 0;/)).toBe(13)
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(phaseStart & 0xFFu\);/)).toBe(14)
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(project & 0xFFu\);/)).toBe(18)
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(collection & 0xFFu\);/)).toBe(22)
    expect(at(leader, /pkt\[(\d+)\] = \(uint8_t\)\(_syncBootId & 0xFFu\);/)).toBe(26)
    expect(leader).toContain('uint8_t pkt[28];')
    expect(follower).toContain('uint32_t leaderMs = (uint32_t)pkt[6] | ((uint32_t)pkt[7] << 8) | ((uint32_t)pkt[8] << 16) | ((uint32_t)pkt[9] << 24);')
    expect(follower).toContain('_syncPhaseStart = (uint32_t)pkt[14] | ((uint32_t)pkt[15] << 8) | ((uint32_t)pkt[16] << 16) | ((uint32_t)pkt[17] << 24);')
    expect(follower).toContain('_syncCur = pkt[10]; _syncNxt = pkt[11]; _syncTrans = pkt[12]; _syncTransitioning = pkt[13] != 0;')
    expect(follower).toContain("if (got != 28 || pkt[0] != 'F' || pkt[1] != 'L' || pkt[2] != 'S' || pkt[3] != 'Y' || pkt[4] != 2) continue;")
    expect(follower).toContain('uint16_t leaderBoot = (uint16_t)pkt[26] | ((uint16_t)pkt[27] << 8);')

    const sent: SyncDatagram = {
      hasShow: true, leaderMs: 0xfedcba98, cur: 3, nxt: 7, transType: 5, transitioning: true, phaseStart: 0x01020304,
      project: 0x1234abcd, collection: 0x89abcdef, boot: 0xbeef,
    }
    const pkt = encode(sent)
    expect(Array.from(pkt.subarray(6, 10))).toEqual([0x98, 0xba, 0xdc, 0xfe])
    expect(Array.from(pkt.subarray(14, 18))).toEqual([0x04, 0x03, 0x02, 0x01])
    expect(decode(pkt)).toEqual(sent)
    expect(decode(new Uint8Array(17))).toBeNull()
    // A version 1 board (18 bytes, no identity) is not read.
    const wrongVersion = encode(sent); wrongVersion[4] = 1
    expect(decode(wrongVersion)).toBeNull()
  })

  it('carries the project and the show, and a follower ignores another project', () => {
    const withLink = (role: Role) => node('board', 'Board', { profileId: BOARD, clockSync: role, linkId: '1234abcd' })
    const identity = boardSyncIdentity([withLink('leader')], ['g0', 'g1'])
    expect(identity.project).toBe(0x1234abcd)
    expect(identity.collection).not.toBe(0)
    expect(boardSyncIdentity([withLink('leader')], ['g1', 'g0']).collection).not.toBe(identity.collection)
    // No link id and no show: zero, which every board accepts, as before.
    expect(boardSyncIdentity([board('leader')])).toEqual({ project: 0, collection: 0 })

    const leader = boardSyncGlobalsCpp('leader', true, false, identity)
    expect(leader).toContain('uint32_t project = 0x1234ABCDu, collection = 0x')
    const follower = boardSyncGlobalsCpp('follower', true, false, identity)
    expect(follower).toContain('if (((uint32_t)pkt[18] | ((uint32_t)pkt[19] << 8) | ((uint32_t)pkt[20] << 16) | ((uint32_t)pkt[21] << 24)) != 0x1234ABCDu) continue;')
    // Another collection's indices name other patterns: the clock is followed, the show is not.
    expect(follower).toMatch(/_syncHasShow = \(pkt\[5\] & 1u\) != 0 && \(\(uint32_t\)pkt\[22\] .*\) == 0x[0-9A-F]{8}u;/)
    // A normal sketch sends no collection, and a follower without an id checks none.
    expect(boardSyncGlobalsCpp('leader', false, false, identity)).toContain('collection = 0x00000000u;')
    expect(boardSyncGlobalsCpp('follower', false)).not.toContain('pkt[18]')
  })

  it('builds the identity into the normal sketch and the show', () => {
    const linked = node('board', 'Board', { profileId: BOARD, clockSync: 'leader', linkId: '1234abcd' })
    const normal = generateCpp([linked, node('fx', 'Rainbow'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 })],
      [edge('fx', 'frame', 'out', 'frame')])
    expect(normal).toContain('uint32_t project = 0x1234ABCDu, collection = 0x00000000u;')
    const show = generateShowSketch([
      linked,
      node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }),
      node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')], groups)
    const collection = boardSyncIdentity([linked], ['g0', 'g1']).collection.toString(16).toUpperCase().padStart(8, '0')
    expect(show).toContain(`uint32_t project = 0x1234ABCDu, collection = 0x${collection}u;`)
  })

  it('gives every board partition the primary Board\'s link id', () => {
    const nodes = [
      node('board-root', 'Board', { profileId: BOARD, clockSync: 'leader', linkId: '1234abcd' }),
      node('board-2', 'Board', { profileId: BOARD, clockSync: 'follower' }),
      node('fx', 'Rainbow'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4, boardId: 'board-2' }),
    ]
    const part = boardPartition(nodes, [edge('fx', 'frame', 'out', 'frame')], 'board-2')
    expect(boardSyncIdentity(part.nodes).project).toBe(0x1234abcd)
    // A project saved without an id stays at zero, which every board accepts.
    const unlinked = nodes.map((n) => n.id === 'board-root'
      ? node('board-root', 'Board', { profileId: BOARD, clockSync: 'leader' }) : n)
    expect(boardSyncIdentity(boardPartition(unlinked, [edge('fx', 'frame', 'out', 'frame')], 'board-2').nodes).project).toBe(0)
  })

  it('runs the follower offset arithmetic frame by frame', () => {
    const follower = normalSketch('follower')
    const all = follower.split('\n')
    const between = (first: string, last: string) =>
      all.slice(all.findIndex((line) => line.includes(first)), all.findIndex((line) => line.includes(last)) + 1)
        .map((line) => line.trim()).filter((line) => !line.startsWith('//'))
    const perDatagram = between('int32_t sample = (int32_t)(leaderMs - millis());', 'if (!_syncHasBest || sample > _syncBestMs)')
    const perPass = between('uint32_t syncNow = millis();', 'else if (gap < 0) _syncOffsetMs--;')
    const nowExpr = follower.match(/return (millis\(\) \+ \(uint32_t\)_syncOffsetMs);/)![1]
    const step = compileCppSnippet([
      'static int32_t _syncOffsetMs = 0;',
      'static int32_t _syncTargetMs = 0;',
      'static int32_t _syncBestMs = 0;',
      'static uint32_t _syncWindowMs = 0;',
      'static bool _syncHasOffset = false, _syncHasBest = false;',
      'static uint16_t _syncLeaderBoot = 0;',
      'uint16_t leaderBoot = 1;',
      `if (rx) { ${perDatagram.join(' ')} }`,
      ...perPass,
      `uint32_t nowMs = ${nowExpr};`,
    ], ['rx', 'leaderMs'], ['_syncOffsetMs', 'nowMs'])
    // Never heard the leader: the sketch clock is the board's own.
    expect(step(250, { rx: false, leaderMs: 0 })).toEqual({ _syncOffsetMs: 0, nowMs: 250 })
    // The first datagram, from a leader that booted 4 s earlier, is taken at once.
    expect(step(1000, { rx: true, leaderMs: 5000 })).toEqual({ _syncOffsetMs: 4000, nowMs: 5000 })
    expect(step(1300, { rx: false, leaderMs: 0 })).toEqual({ _syncOffsetMs: 4000, nowMs: 5300 })
    // A datagram the access point held for 200 ms reads as a smaller offset.
    // It used to step the clock back 200 ms; now it is not the window's best.
    expect(step(1500, { rx: true, leaderMs: 5300 })).toEqual({ _syncOffsetMs: 4000, nowMs: 5500 })
    // The window ends: its best (the leader ran 10 ms ahead) becomes the
    // target, and the clock closes on it a millisecond a pass.
    expect(step(5000, { rx: true, leaderMs: 9010 })).toEqual({ _syncOffsetMs: 4001, nowMs: 9001 })
    expect(step(5016, { rx: false, leaderMs: 0 })).toEqual({ _syncOffsetMs: 4002, nowMs: 9018 })
    for (let pass = 0; pass < 20; pass++) step(5032 + pass * 16, { rx: false, leaderMs: 0 })
    expect(step(5400, { rx: false, leaderMs: 0 })._syncOffsetMs).toBe(4010)
    // A restarted leader is half a second or more away: taken at once.
    expect(step(9000, { rx: true, leaderMs: 100 })).toEqual({ _syncOffsetMs: -8900, nowMs: 100 })
  })

  it('starts the offset window again when the leader reboots', () => {
    const follower = normalSketch('follower')
    const all = follower.split('\n')
    const between = (first: string, last: string) =>
      all.slice(all.findIndex((line) => line.includes(first)), all.findIndex((line) => line.includes(last)) + 1)
        .map((line) => line.trim()).filter((line) => !line.startsWith('//'))
    const perDatagram = between('int32_t sample = (int32_t)(leaderMs - millis());', 'if (!_syncHasBest || sample > _syncBestMs)')
    const perPass = between('uint32_t syncNow = millis();', 'else if (gap < 0) _syncOffsetMs--;')
    const step = compileCppSnippet([
      'static int32_t _syncOffsetMs = 0;',
      'static int32_t _syncTargetMs = 0;',
      'static int32_t _syncBestMs = 0;',
      'static uint32_t _syncWindowMs = 0;',
      'static bool _syncHasOffset = false, _syncHasBest = false;',
      'static uint16_t _syncLeaderBoot = 0;',
      `if (rx) { ${perDatagram.join(' ')} }`,
      ...perPass,
    ], ['rx', 'leaderMs', 'leaderBoot'], ['_syncOffsetMs'])
    expect(step(1000, { rx: true, leaderMs: 60000, leaderBoot: 7 })._syncOffsetMs).toBe(59000)
    expect(step(1500, { rx: true, leaderMs: 60500, leaderBoot: 7 })._syncOffsetMs).toBe(59000)
    // The leader reboots 300 ms of clock earlier than it was: a smaller offset,
    // which the window's best would otherwise hold off for a whole window.
    expect(step(2000, { rx: true, leaderMs: 400, leaderBoot: 9 })._syncOffsetMs).toBe(-1600)
    expect(step(2500, { rx: true, leaderMs: 900, leaderBoot: 9 })._syncOffsetMs).toBe(-1600)
    // The window that ends holds only the new boot's samples.
    expect(step(6100, { rx: false, leaderMs: 0, leaderBoot: 9 })._syncOffsetMs).toBe(-1600)
  })

  it('hands the leader show state to the service and adopts it on the follower', () => {
    const leader = showSketch('leader')
    expect(leader).toContain('uint32_t now = _syncNowMs();')
    expect(leader).toContain('void _syncService(uint8_t cur, uint8_t nxt, uint8_t transType, bool transitioning, uint32_t phaseStart) {')
    expect(leader).toContain('pkt[5] = 1;')
    // A single style: the pool is a constant and the datagram carries its id.
    expect(leader).not.toContain('TRANS_POOL')
    expect(leader).toMatch(/^ {2}_syncService\(cur, nxt, \d+, transitioning, phaseStart\);$/m)
    expect(leader).not.toContain('_syncLocked')
    expect(leader.indexOf('static uint32_t phaseStart = 0;')).toBeLessThan(leader.indexOf('  _syncService(cur, nxt'))
    expect(leader.indexOf('  _syncService(cur, nxt')).toBeLessThan(leader.indexOf('if (!transitioning) {'))

    const follower = showSketch('follower')
    expect(follower).toContain('uint32_t now = _syncNowMs();')
    expect(follower).toContain('bool _syncLocked() {')
    expect(follower).toContain('return _syncHeard && millis() - _syncLastRxMs < 5000u;')
    // One style: the follower has no use for the leader's, so it is not read.
    expect(follower).toContain('static uint8_t _syncCur = 0, _syncNxt = 0;')
    expect(follower).toContain('_syncCur = pkt[10]; _syncNxt = pkt[11]; _syncTransitioning = pkt[13] != 0;')
    expect(follower).not.toContain('_syncTrans ')
    expect(follower).toContain('  if (_syncLocked() && _syncHasShow && _syncCur < PATTERN_COUNT && _syncNxt < PATTERN_COUNT) {')
    expect(follower).toContain('    if (!transitioning && _syncTransitioning && _syncNxt != cur) {')
    expect(follower).toContain('      cur = _syncCur; nxt = _syncNxt; transitioning = true; phaseStart = _syncPhaseStart;')
    expect(follower).toContain('    } else if (!transitioning && !_syncTransitioning && _syncCur != cur) {')
    expect(follower).toContain('      cur = _syncCur; phaseStart = _syncPhaseStart;')
    // A locked follower never picks for itself.
    expect(follower).toContain('    if (!_syncLocked() && now - phaseStart >= 8000) {')
    expect(follower.indexOf('  _syncService();')).toBeLessThan(follower.indexOf('  if (_syncLocked() && _syncHasShow && _syncCur < PATTERN_COUNT && _syncNxt < PATTERN_COUNT) {'))
    expect(follower.indexOf('  if (_syncLocked() && _syncHasShow && _syncCur < PATTERN_COUNT && _syncNxt < PATTERN_COUNT) {')).toBeLessThan(follower.indexOf('if (!_syncLocked() && now - phaseStart'))
  })

  it('adopts the transition style from a pooled show', () => {
    const follower = pooledShow('follower')
    expect(follower).toContain('TRANS_POOL')
    expect(follower).toContain('static uint8_t _syncCur = 0, _syncNxt = 0, _syncTrans = 0;')
    expect(follower).toContain('      cur = _syncCur; nxt = _syncNxt; transType = _syncTrans; transitioning = true; phaseStart = _syncPhaseStart;')
    const leader = pooledShow('leader')
    expect(leader).toContain('  _syncService(cur, nxt, transType, transitioning, phaseStart);')
  })

  it('guards the cut show the same way and carries no transition', () => {
    const leader = showSketch('leader', { transitionSec: 0 })
    expect(leader).toContain('  _syncService(cur, 0, 0, false, phaseStart);')
    const follower = showSketch('follower', { transitionSec: 0 })
    expect(follower).toContain('  if (_syncLocked() && _syncHasShow && _syncCur < PATTERN_COUNT && _syncCur != cur) { cur = _syncCur; phaseStart = _syncPhaseStart; }')
    expect(follower).toContain('  if (!_syncLocked() && now - phaseStart >= 8000) { cur = ')
    expect(follower).not.toContain('_syncNxt != cur')
  })

  it('follows cur only in a sequence, which owns its cursor', () => {
    const sequence = [
      { patternId: 'g0', hold: 4, transitionSec: 1, transition: 'crossfade' },
      { patternId: 'g1', hold: 4, transitionSec: 1, transition: 'crossfade' },
    ]
    const leader = showSketch('leader', { order: 'Sequence', sequence })
    expect(leader).toContain('  _syncService(cur, nxt, transType, transitioning, phaseStart);')
    const follower = showSketch('follower', { order: 'Sequence', sequence })
    expect(follower).toContain('  if (_syncLocked() && _syncHasShow && !transitioning && _syncCur < PATTERN_COUNT && _syncCur != cur) cur = _syncCur;')
    expect(follower).toContain('bool seqDue = !_syncLocked() && (seqDelta != 0 || (!transitioning && now - seqAt >= pgm_read_dword(&seqHoldMs[seqStep])));')
    expect(follower).not.toContain('_syncNxt != cur')
  })

  it('sends no show state from a single-pattern show', () => {
    const leader = showSketch('leader', {}, ['g0'])
    expect(leader).toContain('void _syncService() {')
    expect(leader).toContain('pkt[5] = 0;')
    expect(leader).toContain('  _syncService();')
    const follower = showSketch('follower', {}, ['g0'])
    expect(follower).not.toContain('_syncLocked')
    expect(follower).not.toContain('_syncCur')
    expect(follower).toContain('uint32_t now = _syncNowMs();')
  })

  it('emits one connection when the show already has a network user', () => {
    const leader = board('leader')
    leader.data.properties.wifiHostname = 'led-clock'
    const nodes = [
      leader,
      node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }),
      node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      node('rtc', 'RTCInput', { timeSource: 'NTP' }),
      node('status', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', sdaPin: 8, sclPin: 9 }),
    ]
    const edges = [
      edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame'),
      edge('rtc', 'display', 'status', 'display'),
    ]
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(lines(cpp, 'void _netEnsureConnected()')).toHaveLength(1)
    expect(lines(cpp, '#include <WiFi.h>')).toHaveLength(1)
    // The clock and the sync share one connection, as the Board.
    expect(cpp).toContain('WiFi.setHostname("led-clock");')
    expect(cpp).toContain('WiFi.begin("studio", "secret");')
    expect(cpp).toContain('void _syncService(')
  })

  it('emits nothing into the SD player, whose clock is the track position', () => {
    const fixture = intervalControlFixture('player')
    fixture.nodes.find((entry) => entry.id === 'board')!.data.properties.clockSync = 'leader'
    const source = buildShowPlayer(fixture.nodes, fixture.edges, fixture.groups, {
      patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
    })
    expect(source).not.toContain('_sync')
  })
})
