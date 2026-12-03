/**
 * Generate the sketches used by the clock chip compile gate: a Clock reading
 * the bench's clock module, once for each chip beside the DS3231.
 *
 * None of these parts is bundled, so each sketch registers a test part for its run.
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

const CHIPS = [
  { device: 'DS1307', suffix: 'Ds1307', address: 0x68 },
  { device: 'PCF8523', suffix: 'Pcf8523', address: 0x68 },
  { device: 'PCF8563', suffix: 'Pcf8563', address: 0x51 },
] as const

registerParts(CHIPS.map((chip) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: `fixture-${chip.device.toLowerCase()}`, label: `Fixture ${chip.device} module`,
  partTypes: ['RtcModule'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  // A DS1307 keeps time only on 5 V, and its part must say so.
  dimensionsMm: { width: 22, height: 26 }, pinLabelsLeftToRight: ['GND', 'VCC', 'SDA', 'SCL'], supplyRail: chip.device === 'DS1307' ? 'v5' : 'v3v3',
  rtc: { device: chip.device, i2cAddress: chip.address },
} as PartManifest)), 'downloaded')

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

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/rtc-chips-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const chip of CHIPS) {
  const name = chip.device.toLowerCase()
  const source = generateCpp([
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('module', 'RtcModule', { partId: `fixture-${name}`, sdaPin: 21, sclPin: 22 }),
    node('clock', 'RTCInput', { timeSource: 'DS3231' }),
    node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ], [
    edge('r', 'clock', 'second', 'fill', 'r'), edge('g', 'clock', 'minute', 'fill', 'g'),
    edge('frame', 'fill', 'frame', 'out', 'frame'),
  ])
  for (const expected of [`bool _rtcRead${chip.suffix}(`, `bool _rtcWrite${chip.suffix}(`, `_rtcRead${chip.suffix}(_rtcCandidate_clock`, '  _rtcHandleSerialSet();', 'Wire.begin(']) {
    if (!source.includes(expected)) throw new Error(`${name}: missing ${expected}`)
  }
  if (source.includes('Ds3231')) throw new Error(`${name}: carries the DS3231 driver, which no part in it uses`)
  if (chip.device === 'PCF8523' && !source.includes('const bool twelveHour = (Wire.read() & 0x08u) != 0;')) {
    throw new Error(`${name}: does not read the Control_1 12-hour flag`)
  }
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${CHIPS.length} clock chip compile fixtures to ${outputDir}`)
