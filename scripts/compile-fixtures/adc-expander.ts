/**
 * Generate the sketch used by the external ADC compile gate: two knobs on an
 * ADS1115 beside one on a controller pin.
 *
 * No ADC part is bundled, so the sketch registers a test part for its run.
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

registerParts([{
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-ads1115', label: 'Fixture ADS1115 board',
  partTypes: ['AdcExpander'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VDD', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  adcExpander: { device: 'ADS1115', i2cAddresses: [0x48, 0x49], defaultI2cAddress: 0x48 },
} as PartManifest], 'downloaded')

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
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', i2cAddress: '0x49', sdaPin: 21, sclPin: 22 }),
  node('red', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
  node('green', 'PotInput', { pin: { part: 'adc', pin: 3 } }),
  node('blue', 'PotInput', { pin: 34 }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('r', 'red', 'value', 'fill', 'r'), edge('g', 'green', 'value', 'fill', 'g'), edge('b', 'blue', 'value', 'fill', 'b'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static const uint8_t _adcChannels_adc[2] = { 0, 3 };', '_adsStart(0x49, ', '_adcLevel_adc(0)', '_adcLevel_adc(3)',
  'analogRead(34)', '  _adcPoll_adc();', 'Wire.begin(',
]) {
  if (!source.includes(expected)) throw new Error(`ads1115: missing ${expected}`)
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/adc-expander-fixtures')
mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'ads1115.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  ads1115: { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
}, null, 2)}\n`, 'utf8')
console.log(`wrote the external ADC compile fixture to ${outputDir}`)
