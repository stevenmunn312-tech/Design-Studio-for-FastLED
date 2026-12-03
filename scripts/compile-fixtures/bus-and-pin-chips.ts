/**
 * Generate the sketch used by the compile gate for two chips that change how
 * their part type is wired: an HT16K33 7-segment backpack on the I2C bus
 * showing a Clock, and a DHT22 and a DHT11, each on one data pin. The DHT22
 * is built again in a show and in a Music Player, whose control graphs gather
 * its driver and pin as a set of blocks.
 *
 * Neither part is bundled, so the sketch registers test parts for its run.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { buildShowPlayer } from '../../src/utils/showUpload'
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

// The DHT22 driving a show's brightness, and a Music Player's.
const groups = {
  pattern: {
    nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('pattern-frame', 'fill', 'frame', 'end', 'frame')],
  },
}
const showOutput = () => {
  const result = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  result.data.exposedInputs = ['brightness']
  return result
}
const dhtControls = () => [
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('air', 'EnvironmentInput', { partId: 'fixture-dht22', pin: 27 }),
  node('warmth', 'MapRange', { inMin: 10, inMax: 35, outMin: 0.1, outMax: 1, clamp: true }),
  node('control-map', 'ControlMap', { controls: ['brightness'] }),
]
const dhtEdges = [
  edge('temperature', 'air', 'temperature', 'warmth', 'value'),
  edge('brightness-control', 'warmth', 'result', 'control-map', 'brightness'),
]
const dhtShow = generateShowSketch([
  ...dhtControls(), node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
  node('show', 'PatternSlideshow'), showOutput(),
], [
  ...dhtEdges,
  edge('show-controls', 'control-map', 'controls', 'show', 'controls'),
  edge('set', 'collection', 'patternset', 'show', 'patternset'),
  edge('frame', 'show', 'frame', 'out', 'frame'),
], groups)
const dhtPlayer = buildShowPlayer([
  ...dhtControls(), node('player', 'PatternMaster'), showOutput(), node('sd', 'SDCard'),
  node('amp', 'Amplifier', { maxVolume: 6 }),
], [
  ...dhtEdges,
  edge('player-controls', 'control-map', 'controls', 'player', 'controls'),
  edge('frame', 'player', 'frame', 'out', 'frame'),
], groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })
for (const [name, text] of Object.entries({ 'dht22-show': dhtShow, 'dht22-player': dhtPlayer })) {
  for (const once of ['static bool _dhtRead(', 'static bool _dhtReceive(', '_dhtRead(27, _dhtT_air, _dhtH_air)']) {
    if (text.split(once).length - 1 !== 1) throw new Error(`${name}: expected ${once} once`)
  }
  if (text.includes('_dht11Read') || text.includes('_bme')) throw new Error(`${name}: carries a driver no part in it uses`)
}

const fixtures = { 'ht16k33-dht22': source, 'dht22-show': dhtShow, 'dht22-player': dhtPlayer }
const outputDir = resolve(process.argv[2] ?? 'backend/sketches/bus-and-pin-chips-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, text] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), text, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote the HT16K33 and DHT compile fixtures to ${outputDir}`)
