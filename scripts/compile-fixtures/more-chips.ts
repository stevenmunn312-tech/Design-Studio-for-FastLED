/**
 * Generate the sketch used by the compile gate for chips added to existing
 * part types: an LSM6DS3 and a LIS3DH read as Accel & Gyro, and a CAP1188
 * read as a Touch Pad, all in one sketch.
 *
 * None of these parts is bundled, so the sketch registers test parts for its run.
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

function part(partId: string, partType: string, block: Record<string, unknown>): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Fixture ${partId}`,
    partTypes: [partType], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 18, height: 20 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    ...block,
  } as PartManifest
}

registerParts([
  part('fixture-lsm6ds3', 'MotionVectorInput', {
    motionVectorSensor: { device: 'LSM6DS3', interface: 'I2C', i2cAddresses: [0x6a, 0x6b], defaultI2cAddress: 0x6a, accelRangeG: 4, gyroRangeDps: 500 },
  }),
  part('fixture-lis3dh', 'MotionVectorInput', {
    motionVectorSensor: { device: 'LIS3DH', interface: 'I2C', i2cAddresses: [0x18, 0x19], defaultI2cAddress: 0x18, accelRangeG: 2 },
  }),
  part('fixture-cap1188', 'TouchPadInput', {
    touchPad: { device: 'CAP1188', interface: 'I2C', electrodes: 8, i2cAddresses: [0x29, 0x28], defaultI2cAddress: 0x29, touchThreshold: 64, releaseThreshold: 32 },
  }),
], 'downloaded')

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
  node('six', 'MotionVectorInput', { partId: 'fixture-lsm6ds3', i2cAddress: '0x6B', sdaPin: 21, sclPin: 22 }),
  node('three', 'MotionVectorInput', { partId: 'fixture-lis3dh', i2cAddress: '0x18', sdaPin: 21, sclPin: 22 }),
  node('pads', 'TouchPadInput', { partId: 'fixture-cap1188', i2cAddress: '0x29', touchThreshold: 64, sdaPin: 21, sclPin: 22 }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('r', 'six', 'gyroZ', 'fill', 'r'), edge('g', 'three', 'shake', 'fill', 'g'), edge('b', 'pads', 'count', 'fill', 'b'),
  edge('on', 'pads', 'pad7', 'out', 'enabled'), edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static bool _lsmRead(', '_lsmBegin(0x6B, 2, 1)', 'static bool _lisRead(', '_lisBegin(0x18, 0, 0)',
  'static bool _capRead(', '_capBegin(0x29, 64, ', 'Wire.begin(',
]) {
  if (!source.includes(expected)) throw new Error(`st-and-cap: missing ${expected}`)
}
for (const absent of ['_mpu', '_mpr']) {
  if (source.includes(absent)) throw new Error(`st-and-cap: carries ${absent}, a driver no part in it uses`)
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/more-chips-fixtures')
mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'st-and-cap.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  'st-and-cap': { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') },
}, null, 2)}\n`, 'utf8')
console.log(`wrote the added-chips compile fixture to ${outputDir}`)
