/**
 * Generate the STM32 microphone gate: an I2S microphone sketch for the WeAct
 * Black Pill F411. It proves the polled SPI2/I2S2 receiver builds against
 * STM32duino's CMSIS headers, the channel-side and overrun flags it reads
 * among them. The F103C8 Blue Pill has no I2S microphone (its SPI block lacks
 * the I2S clock registers), so it has no leg here.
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

const mic = generateCpp([
  node('board', 'Board', { profileId: 'weact-black-pill-f411ce' }),
  node('mic-module', 'MicInput'),
  node('mic', 'Audio', { sourceId: 'mic-module' }),
  node('features', 'AudioFeatures'),
  node('fill', 'SolidColor', { r: 255, g: 180, b: 60 }),
  node('dim', 'BrightnessMod'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('audio', 'mic', 'audio', 'features', 'audio'),
  edge('loudness', 'features', 'loudness', 'dim', 'brightness'),
  edge('fill', 'fill', 'frame', 'dim', 'frame'),
  edge('frame', 'dim', 'frame', 'out', 'frame'),
])

// The receiver that keeps to the microphone's slot: SR before DR, by channel side.
for (const expected of ['class StudioI2sMicInput', 'SPI_SR_CHSIDE', 'SPI_SR_OVR']) {
  if (!mic.includes(expected)) throw new Error(`mic-f411: missing ${expected}`)
}

const fixtures = { 'mic-f411': mic }
const outputDir = resolve(process.argv[2] ?? 'artifacts/stm32-compile')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, source] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(fixtures).length} STM32 compile fixtures to ${outputDir}`)
