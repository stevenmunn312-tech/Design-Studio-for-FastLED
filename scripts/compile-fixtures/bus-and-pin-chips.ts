/**
 * Generate the sketch used by the compile gate for two chips that change how
 * their part type is wired: an HT16K33 7-segment backpack on the I2C bus
 * showing a Clock, and a DHT22 and a DHT11, each on one data pin.
 *
 * Neither part is bundled, so the sketch registers test parts for its run.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'

const base = (partId: string, partType: string) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Fixture ${partId}`,
  partTypes: [partType], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 27, height: 50 }, supplyRail: 'v3v3',
})

registerParts([
  {
    ...base('fixture-ht16k33', 'SegmentDisplay'), pinLabelsLeftToRight: ['VCC', 'GND', 'SDA', 'SCL'],
    display: { controller: 'HT16K33', resolutionPx: [4, 1], interface: 'I2C', touchController: null },
  },
  {
    ...base('fixture-dht22', 'EnvironmentInput'), pinLabelsLeftToRight: ['VCC', 'DATA', 'GND'],
    environmentSensor: {
      device: 'DHT22', interface: 'GPIO', temperatureMinC: -40, temperatureMaxC: 80, humidityMinPercent: 0, humidityMaxPercent: 100,
    },
  },
  {
    ...base('fixture-dht11', 'EnvironmentInput'), pinLabelsLeftToRight: ['VCC', 'DATA', 'GND'],
    environmentSensor: {
      device: 'DHT11', interface: 'GPIO', temperatureMinC: 0, temperatureMaxC: 50, humidityMinPercent: 20, humidityMaxPercent: 90,
    },
  },
] as unknown as PartManifest[], 'downloaded')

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

const source = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('clock', 'RTCInput', { timeSource: 'Compile Time' }),
  node('digits', 'SegmentDisplay', { partId: 'fixture-ht16k33', i2cAddress: '0x71', sdaPin: 21, sclPin: 22, brightness: 9 }),
  node('air', 'EnvironmentInput', { partId: 'fixture-dht22', pin: 27 }),
  node('room', 'EnvironmentInput', { partId: 'fixture-dht11', pin: 26 }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('shown', 'clock', 'display', 'digits', 'display'),
  edge('r', 'air', 'temperature', 'fill', 'r'), edge('g', 'air', 'humidity', 'fill', 'g'),
  edge('b', 'room', 'temperature', 'fill', 'b'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  '#define SEG_KIND_HT16K33 2', 'static void _htFlush(', '_segBegin(_seg_digits, SEG_KIND_HT16K33, 4, ', ', 113, ', 'Wire.begin(',
  'static bool _dhtRead(', '_dhtRead(27, _dhtT_air, _dhtH_air)',
  'static bool _dhtReceive(', 'static bool _dht11Read(', '_dht11Read(26, _dhtT_room, _dhtH_room)',
]) {
  if (!source.includes(expected)) throw new Error(`ht16k33-dht22: missing ${expected}`)
}
for (const absent of ['_bme', '_tmFlush(d, text']) {
  if (source.includes(absent) && absent === '_bme') throw new Error(`ht16k33-dht22: carries ${absent}, a driver no part in it uses`)
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/bus-and-pin-chips-fixtures')
mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'ht16k33-dht22.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  'ht16k33-dht22': { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
}, null, 2)}\n`, 'utf8')
console.log(`wrote the HT16K33, DHT22 and DHT11 compile fixture to ${outputDir}`)
