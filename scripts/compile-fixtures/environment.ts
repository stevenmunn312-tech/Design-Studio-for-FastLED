/** Generate normal/show/player sketches used by the BME280 compile gate. */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { buildShowPlayer } from '../../src/utils/showUpload'
import { registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'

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

function controls(): StudioNode[] {
  return [
    node('environment', 'EnvironmentInput', {
      partId: 'adafruit-bme280-environment-sensor', sdaPin: 21, sclPin: 22, i2cAddress: '0x77',
    }),
    node('temperature-map', 'MapRange', { inMin: 10, inMax: 35, outMin: 0.1, outMax: 1, clamp: true }),
  ]
}

function output(): StudioNode {
  const result = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  result.data.exposedInputs = ['brightness']
  return result
}

const temperatureEdge = edge('temperature', 'environment', 'temperature', 'temperature-map', 'value')
const normal = generateCpp([
  ...controls(), node('fill', 'SolidColor', { r: 255, g: 96, b: 24 }), output(),
], [
  temperatureEdge,
  edge('brightness', 'temperature-map', 'result', 'out', 'brightness'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

const groups = {
  pattern: {
    nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('pattern-frame', 'fill', 'frame', 'end', 'frame')],
  },
}
const slideshow = generateShowSketch([
  ...controls(), node('control-map', 'ControlMap', { controls: ['brightness'] }),
  node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
  node('show', 'PatternSlideshow'), output(),
], [
  temperatureEdge,
  edge('brightness-control', 'temperature-map', 'result', 'control-map', 'brightness'),
  edge('show-controls', 'control-map', 'controls', 'show', 'controls'),
  edge('set', 'collection', 'patternset', 'show', 'patternset'),
  edge('frame', 'show', 'frame', 'out', 'frame'),
], groups)

const player = buildShowPlayer([
  ...controls(), node('control-map', 'ControlMap', { controls: ['brightness'] }),
  node('player', 'PatternMaster'), output(), node('sd', 'SDCard'),
  node('amp', 'Amplifier', { maxVolume: 6 }),
], [
  temperatureEdge,
  edge('brightness-control', 'temperature-map', 'result', 'control-map', 'brightness'),
  edge('player-controls', 'control-map', 'controls', 'player', 'controls'),
  edge('frame', 'player', 'frame', 'out', 'frame'),
], groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })

const noSensor = generateCpp([
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }), output(),
], [edge('frame', 'fill', 'frame', 'out', 'frame')])

// The other chips the type reads, none bundled yet, so each is registered here as a
// downloaded part would be. All four share one bus on four addresses, in a normal
// sketch and in a show, whose control graph gathers their helpers as a set of blocks.
const RANGES = { temperatureMinC: -40, temperatureMaxC: 85 }
const HUMIDITY = { humidityMinPercent: 0, humidityMaxPercent: 100 }
const CHIPS: Array<[id: string, device: string, address: number, ranges: Record<string, number>]> = [
  ['fixture-bmp280', 'BMP280', 0x76, { pressureMinHpa: 300, pressureMaxHpa: 1100 }],
  ['fixture-aht20', 'AHT20', 0x38, HUMIDITY],
  ['fixture-sht31', 'SHT31', 0x45, HUMIDITY],
  ['fixture-sht40', 'SHT40', 0x44, HUMIDITY],
]
registerParts(CHIPS.map(([partId, device, address, ranges]) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Fixture ${device}`,
  partTypes: ['EnvironmentInput'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/fixture' }],
  dimensionsMm: { width: 18, height: 13 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SCL', 'SDA'], interfaces: ['i2c'],
  environmentSensor: { device, interface: 'I2C', i2cAddresses: [address], defaultI2cAddress: address, ...RANGES, ...ranges },
} as PartManifest)), 'downloaded')
const hex = (address: number) => `0x${address.toString(16).toUpperCase()}`
const chipNodes = () => CHIPS.flatMap(([partId, , address], index) => [
  node(`env${index}`, 'EnvironmentInput', { partId, sdaPin: 21, sclPin: 22, i2cAddress: hex(address) }),
  node(`map${index}`, 'MapRange', { inMin: 10, inMax: 35, outMin: 0.1, outMax: 1, clamp: true }),
])
// Each sensor's temperature feeds its own range; ranges 1 to 3 feed range 0, so all four are live.
const chipEdges = () => CHIPS.flatMap((_, index) => [
  edge(`t${index}`, `env${index}`, 'temperature', `map${index}`, 'value'),
  ...(index > 0 ? [edge(`c${index}`, `map${index}`, 'result', 'map0', ['inMin', 'inMax', 'outMin'][index - 1])] : []),
])
const chips = generateCpp([
  ...chipNodes(), node('fill', 'SolidColor', { r: 255, g: 96, b: 24 }), output(),
], [...chipEdges(), edge('brightness', 'map0', 'result', 'out', 'brightness'), edge('frame', 'fill', 'frame', 'out', 'frame')])
const chipsShow = generateShowSketch([
  ...chipNodes(), node('control-map', 'ControlMap', { controls: ['brightness'] }),
  node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
  node('show', 'PatternSlideshow'), output(),
], [
  ...chipEdges(),
  edge('brightness-control', 'map0', 'result', 'control-map', 'brightness'),
  edge('show-controls', 'control-map', 'controls', 'show', 'controls'),
  edge('set', 'collection', 'patternset', 'show', 'patternset'),
  edge('frame', 'show', 'frame', 'out', 'frame'),
], groups)
for (const [name, source] of Object.entries({ chips, 'chips-show': chipsShow })) {
  const once = ['static bool _bmpMeasure(', 'static bool _ahtRead(', 'static uint8_t _shtCrc(', 'static bool _sht3Read(', 'static bool _sht4Read(', 'struct _Bmp280Calibration;']
  const missing = once.filter((text) => source.split(text).length - 1 !== 1)
  if (missing.length > 0 || source.includes('_bmeMeasure')) {
    throw new Error(`${name}: expected each new driver once and no BME280 code; wrong: ${missing.join(', ') || '_bmeMeasure present'}`)
  }
}

const bmeFixtures = { normal, slideshow, player, 'no-sensor': noSensor }
const fixtures = { ...bmeFixtures, chips, 'chips-show': chipsShow }
for (const [name, source] of Object.entries(bmeFixtures)) {
  const helperCount = source.match(/static bool _bmeMeasure\(/g)?.length ?? 0
  const beginCount = source.match(/_bmeBegin\(0x77, _bmeCal_environment\)/g)?.length ?? 0
  const readCount = source.match(/_bmeMeasure\(0x77, _bmeCal_environment/g)?.length ?? 0
  const expected = name === 'no-sensor' ? 0 : 1
  const hasWire = source.includes('#include <Wire.h>')
  if (helperCount !== expected || beginCount !== expected || readCount !== expected || hasWire !== (expected === 1)) {
    throw new Error(`${name}: expected ${expected} BME280 helper/begin/read and Wire.h, found ${helperCount}/${beginCount}/${readCount}/${hasWire}`)
  }
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/environment-sensor-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, source] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = {
    bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex'),
  }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(fixtures).length} environment-sensor compile fixtures to ${outputDir}`)
