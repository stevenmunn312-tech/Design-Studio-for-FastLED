/** Generate real normal/show/player sketches used by the light-sensor compile gate. */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { analogLevelCpp } from '../../src/codegen/helpers/analogReadCpp'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { buildShowPlayer } from '../../src/utils/showUpload'
import { PART_CATALOGUE, registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType,
      nodeType,
      category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [],
      outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

function edge(id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge {
  return { id, source, sourceHandle, target, targetHandle } as StudioEdge
}

function sensorControls(partId = 'adafruit-bh1750-light-sensor'): StudioNode[] {
  return [
    node('light', 'LightInput', { partId, pin: 34, sdaPin: 21, sclPin: 22, i2cAddress: '0x23' }),
    node('lux-map', 'MapRange', { inMin: 0, inMax: 1000, outMin: 0, outMax: 1, clamp: true }),
  ]
}

function output(): StudioNode {
  const result = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  result.data.exposedInputs = ['brightness']
  return result
}

const luxEdge = edge('lux', 'light', 'lux', 'lux-map', 'value')
const normalNodes = [
  ...sensorControls(),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  output(),
]
const normalEdges = [
  luxEdge,
  edge('brightness', 'lux-map', 'result', 'out', 'brightness'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
]
const normal = generateCpp(normalNodes, normalEdges)

// The LDR's normal path gained a Lux local, so it is compiled too.
const ldrNodes = [
  node('light', 'LightInput', { pin: 34 }),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  output(),
]
const ldr = generateCpp(ldrNodes, [
  edge('level', 'light', 'level', 'out', 'brightness'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

const noSensorNodes = [node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }), output()]
const noSensor = generateCpp(noSensorNodes, [edge('frame', 'fill', 'frame', 'out', 'frame')])

const groups = {
  pattern: {
    nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('pattern-frame', 'fill', 'frame', 'end', 'frame')],
  },
}
const slideshowNodes = [
  ...sensorControls(),
  node('controls', 'ControlMap', { controls: ['brightness'] }),
  node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
  node('show', 'PatternSlideshow'),
  output(),
]
const slideshowEdges = [
  luxEdge,
  edge('brightness-control', 'lux-map', 'result', 'controls', 'brightness'),
  edge('show-controls', 'controls', 'controls', 'show', 'controls'),
  edge('set', 'collection', 'patternset', 'show', 'patternset'),
  edge('frame', 'show', 'frame', 'out', 'frame'),
]
const slideshow = generateShowSketch(slideshowNodes, slideshowEdges, groups)

const playerNodes = [
  ...sensorControls(),
  node('controls', 'ControlMap', { controls: ['brightness'] }),
  node('player', 'PatternMaster'),
  output(),
  node('sd', 'SDCard'),
  node('amp', 'Amplifier', { maxVolume: 6 }),
]
const playerEdges = [
  luxEdge,
  edge('brightness-control', 'lux-map', 'result', 'controls', 'brightness'),
  edge('player-controls', 'controls', 'controls', 'player', 'controls'),
  edge('frame', 'player', 'frame', 'out', 'frame'),
]
const player = buildShowPlayer(playerNodes, playerEdges, groups, {
  patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
})

// The other lux chips, none bundled yet, registered as downloaded parts would be. Both in one
// normal sketch on their own fixed addresses, with a BH1750 beside them.
const bh1750Part = PART_CATALOGUE['adafruit-bh1750-light-sensor'] as PartManifest
const luxPart = (partId: string, device: string, address: number, maxLux: number): PartManifest => ({
  ...(JSON.parse(JSON.stringify(bh1750Part)) as PartManifest),
  partId, label: `Fixture ${device}`, manifestVersion: PART_MANIFEST_VERSION, revision: 1, categories: [],
  verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/fixture' }],
  copy: { summary: `Fixture ${device}` },
  lightSensor: { device, interface: 'I2C', i2cAddresses: [address], defaultI2cAddress: address, maxLux },
})
registerParts([luxPart('fixture-veml7700', 'VEML7700', 0x10, 30000), luxPart('fixture-tsl2591', 'TSL2591', 0x29, 6000)], 'downloaded')
const luxChips = generateCpp([
  ...sensorControls(),
  node('veml', 'LightInput', { partId: 'fixture-veml7700', sdaPin: 21, sclPin: 22, i2cAddress: '0x10', maxLux: 30000 }),
  node('tsl', 'LightInput', { partId: 'fixture-tsl2591', sdaPin: 21, sclPin: 22, i2cAddress: '0x29', maxLux: 6000 }),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }), output(),
], [
  luxEdge,
  // Each further sensor feeds the first one's range, so all three are live.
  edge('veml-lux', 'veml', 'lux', 'lux-map', 'inMax'),
  edge('tsl-level', 'tsl', 'level', 'lux-map', 'outMax'),
  edge('brightness', 'lux-map', 'result', 'out', 'brightness'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])
for (const text of ['static bool _vemlRead(', 'static bool _tslRead(', 'static bool _bh1750Read(', '_vemlBegin(0x10);', '_tslBegin(0x29);', '_bh1750Begin(0x23);', 'static uint8_t _tslGain_tsl = 1;']) {
  if (luxChips.split(text).length - 1 !== 1) throw new Error(`lux-chips: expected ${text} once`)
}

const bh1750Fixtures = { normal, slideshow, player, ldr, 'no-sensor': noSensor }
const fixtures = { ...bh1750Fixtures, 'lux-chips': luxChips }
for (const [name, source] of Object.entries(bh1750Fixtures)) {
  const helperCount = source.match(/static void _bh1750Begin\(uint8_t addr\)/g)?.length ?? 0
  const beginCount = source.match(/_bh1750Begin\(0x23\);/g)?.length ?? 0
  const readCount = source.match(/_bh1750Read\(0x23, n_light_lux\);/g)?.length ?? 0
  const expected = name === 'ldr' || name === 'no-sensor' ? 0 : 1
  if (helperCount !== expected || beginCount !== expected || readCount !== expected) {
    throw new Error(`${name}: expected ${expected} BH1750 helper/setup/read, found ${helperCount}/${beginCount}/${readCount}`)
  }
  if (expected && !source.includes('#include <Wire.h>')) throw new Error(`${name}: missing Wire.h`)
}
if (!ldr.includes(analogLevelCpp(34))) throw new Error('ldr: missing the analog read')

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/light-sensor-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string; bh1750: boolean }> = {}
for (const [name, source] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = {
    bytes: Buffer.byteLength(source),
    sha256: createHash('sha256').update(source).digest('hex'),
    bh1750: source.includes('static void _bh1750Begin('),
  }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(fixtures).length} light-sensor compile fixtures to ${outputDir}`)
