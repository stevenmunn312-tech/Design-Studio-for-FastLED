/**
 * Generate the DMX512 gates: a DMX512 input on the MAX485 transceiver dimming
 * an LED output, compiled for each ESP32 UART design, and two DMX Fixture nodes
 * sent through the same transceiver.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as StudioEdge

// GPIO 4 and 6 exist on every target; the LED output is on 5.
const source = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('max485', 'DmxTransceiver', { dmxTxPin: 7, dmxRxPin: 4, dmxEnablePin: 6 }),
  node('dmx', 'DMXInput', { inputMode: 'DMX512' }),
  node('level', 'DMXChannel', { channel: 1 }),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  node('fade', 'BrightnessMod'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('universe', 'dmx', 'dmx', 'level', 'dmx'),
  edge('fill', 'fill', 'frame', 'fade', 'frame'),
  edge('level', 'level', 'value', 'fade', 'brightness'),
  edge('frame', 'fade', 'frame', 'out', 'frame'),
])

for (const expected of ['static void _dmxIsr(void *) {', '_dmxBegin(_dmxPort_dmx, 4, 6);', '_dmxTake(_dmxData_dmx, &_dmxPacketSeen_dmx)']) {
  if (!source.includes(expected)) throw new Error(`dmx512: missing ${expected}`)
}
if (source.includes('esp_dmx')) throw new Error('dmx512: the receiver needs no library')

// The sender: a plain three-channel fixture at address 1 and a one-channel
// dimmer at 10, so the packet carries 24 slots and one channel rests unwired.
const send = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('max485', 'DmxTransceiver', { dmxTxPin: 7, dmxRxPin: 4, dmxEnablePin: 6 }),
  node('wave', 'Wave'),
  node('par', 'DmxFixture', { address: 1, channelCount: 3 }),
  node('dimmer', 'DmxFixture', { address: 10 }),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('red', 'wave', 'result', 'par', 'ch1'),
  edge('blue', 'wave', 'result', 'par', 'ch3'),
  edge('dim', 'wave', 'result', 'dimmer', 'ch1'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static uint8_t _dmxTx[25] = {0};', '_dmxOut.begin(250000, SERIAL_8N2, -1, 7);', 'digitalWrite(6, HIGH);',
  '_dmxTx[2] = 0;', '_dmxTx[10] = _dmxLevel(', '  _dmxSend();',
]) {
  if (!send.includes(expected)) throw new Error(`dmx-send: missing ${expected}`)
}
if (send.split('  _dmxSend();').length - 1 !== 1) throw new Error('dmx-send: expected one send a frame')
if (send.includes('_dmxIsr')) throw new Error('dmx-send: a sending board must not carry the receiver')

// Sent over the network: a three-channel fixture by Art-Net on universe 2,
// broadcast; two fixtures on Art-Net universe 3, each sent to its own node;
// and a one-channel dimmer by sACN, with no transceiver, on the board's Wi-Fi.
const net = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('wave', 'Wave'),
  node('par', 'DmxFixture', { address: 1, channelCount: 3, sendOver: 'Art-Net', universe: 2 }),
  node('dimmer', 'DmxFixture', { address: 1, sendOver: 'sACN', universe: 7 }),
  node('left', 'DmxFixture', { address: 1, sendOver: 'Art-Net', universe: 3, sendTo: '192.168.1.60' }),
  node('right', 'DmxFixture', { address: 2, sendOver: 'Art-Net', universe: 3, sendTo: '192.168.1.61' }),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('red', 'wave', 'result', 'par', 'ch1'),
  edge('dim', 'wave', 'result', 'dimmer', 'ch1'),
  edge('left', 'wave', 'result', 'left', 'ch1'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static uint8_t _dmxArt_2[4] = {0};', 'static uint8_t _dmxSacn_7[1] = {0};', '_dmxArt_2[0] = _dmxLevel(',
  '  _dmxArtSend(IPAddress(255, 255, 255, 255), 2, _dmxArtNext(&_dmxArt_2Seq), _dmxArt_2, 4);',
  '    uint8_t seq = _dmxArtNext(&_dmxArt_3Seq);',
  '    _dmxArtSend(IPAddress(192, 168, 1, 60), 3, seq, _dmxArt_3, 2);',
  '    _dmxArtSend(IPAddress(192, 168, 1, 61), 3, seq, _dmxArt_3, 2);', '  _dmxSacnSend(7, &_dmxSacn_7Seq, _dmxSacn_7, 1);', '  _dmxNetSend();',
]) {
  if (!net.includes(expected)) throw new Error(`dmx-net: missing ${expected}`)
}
if (net.includes('_dmxTx') || net.includes('_dmxOut')) throw new Error('dmx-net: a network-only board must not carry the line sender')

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/dmx-fixtures')
mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'dmx512.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'dmx-send.ino'), send, 'utf8')
writeFileSync(resolve(outputDir, 'dmx-net.ino'), net, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  dmx512: { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
  'dmx-send': { bytes: Buffer.byteLength(send), sha256: createHash('sha256').update(send).digest('hex') },
  'dmx-net': { bytes: Buffer.byteLength(net), sha256: createHash('sha256').update(net).digest('hex') },
}, null, 2)}\n`, 'utf8')
console.log(`wrote the DMX512 compile fixtures to ${outputDir}`)
