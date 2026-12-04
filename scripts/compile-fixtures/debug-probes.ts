/**
 * Generate the Debug node's diagnostic sketches, one per probe kind and board
 * family it can be sent to, so each is built before a user flashes it.
 *
 * Each probe is generated from the same profile the node uses, for a part on
 * the board the manifest names.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioNode } from '../../src/state/graphStore'
import { debugProfileFor } from '../../src/state/debug/debugProfiles'
import { debugContextFor } from '../../src/state/debug/debugProfile'
import { debugSketchSource } from '../../src/state/debug/debugRunStore'
import { registerParts } from '../../src/build/parts/partCatalogue'

// No bundled part carries a multiplexer chip, so the scans behind one use a
// TCA9548A breakout registered here, as a downloaded part would be.
const MUX_PART_ID = 'fixture-tca9548a-breakout'
registerParts([{
  manifestVersion: 2, revision: 1, partId: MUX_PART_ID, label: 'Fixture TCA9548A board',
  partTypes: ['I2cMultiplexer'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://www.ti.com/lit/ds/symlink/tca9548a.pdf' }],
  dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
  i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70, 0x71], defaultI2cAddress: 0x70 },
}], 'downloaded')

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  if (!definition) throw new Error(`no node type ${nodeType}`)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

const BOARDS = {
  esp32: { fqbn: 'esp32:esp32:esp32', profileId: 'esp32-generic-devkit-38pin' },
  s3: { fqbn: 'esp32:esp32:esp32s3', profileId: 'espressif-esp32-s3-devkitc-1' },
  uno: { fqbn: 'arduino:avr:uno', profileId: 'arduino-uno-r3-dip' },
} as const

type BoardProps = Partial<Record<keyof typeof BOARDS, Record<string, unknown>>>

/**
 * Probe fixtures: a name, the part as configured, and the boards to build it
 * on. `mux` puts a multiplexer node (id `mux`) on the board too, with these
 * properties for each board.
 */
const PARTS: { name: string; nodeType: string; properties: Record<string, unknown>; boards: BoardProps; mux?: BoardProps }[] = [
  {
    name: 'led', nodeType: 'MatrixOutput', properties: { chipset: 'WS2812B', colorOrder: 'GRB', width: 8, height: 8 },
    boards: { esp32: { dataPin: 5 }, uno: { dataPin: 6 } },
  },
  { name: 'mic', nodeType: 'MicInput', properties: {}, boards: { s3: {} } },
  { name: 'sd', nodeType: 'SDCard', properties: {}, boards: { esp32: {} } },
  { name: 'power-monitor', nodeType: 'PowerMonitorInput', properties: {}, boards: { esp32: { sdaPin: 21, sclPin: 22 }, uno: {} } },
  { name: 'pot', nodeType: 'PotInput', properties: {}, boards: { esp32: { pin: 34 }, uno: { pin: 14 } } },
  {
    name: 'buttons', nodeType: 'ButtonBank', properties: {},
    boards: {
      esp32: { buttons: [{ id: '1', label: 'Next', pin: 25, pullup: true }, { id: '2', label: 'Back', pin: 26, pullup: false }] },
      uno: { buttons: [{ id: '1', label: 'Next', pin: 2, pullup: true }, { id: '2', label: 'Back', pin: 3, pullup: false }] },
    },
  },
  { name: 'encoder', nodeType: 'EncoderInput', properties: {}, boards: { esp32: { pinA: 25, pinB: 26, pinSW: 27 }, uno: { pinA: 2, pinB: 3, pinSW: 4 } } },
  { name: 'i2c-scan', nodeType: 'EnvironmentInput', properties: {}, boards: { esp32: { sdaPin: 21, sclPin: 22 }, uno: {} } },
  {
    name: 'i2c-scan-channel', nodeType: 'EnvironmentInput', properties: { i2cBus: { part: 'mux', channel: 3 } },
    boards: { esp32: {}, uno: {} }, mux: { esp32: { sdaPin: 21, sclPin: 22 }, uno: {} },
  },
  { name: 'i2c-scan-mux', nodeType: 'I2cMultiplexer', properties: { partId: MUX_PART_ID }, boards: { esp32: { sdaPin: 21, sclPin: 22 }, uno: {} } },
]

const fixtures: Record<string, { fqbn: string; source: string }> = {}
for (const part of PARTS) {
  for (const [boardKey, pinProps] of Object.entries(part.boards) as [keyof typeof BOARDS, Record<string, unknown>][]) {
    const board = BOARDS[boardKey]
    const target = node('part', part.nodeType, { ...part.properties, ...pinProps })
    const muxProps = part.mux?.[boardKey]
    const mux = muxProps ? [node('mux', 'I2cMultiplexer', { partId: MUX_PART_ID, ...muxProps })] : []
    const ctx = debugContextFor(target, [node('board-root', 'Board', { profileId: board.profileId }), ...mux, target])
    if (muxProps && !ctx.i2cChannel) throw new Error(`${part.name}: the multiplexer channel does not resolve`)
    const probe = debugProfileFor(target)?.probe
    // Resolved as a run resolves it: some probes load their generator on demand.
    const sketch = probe?.sketch(ctx)
    const source = sketch ? await debugSketchSource(sketch) : null
    if (!probe || !source) throw new Error(`${part.name}: no probe sketch`)
    if (!source.includes(`FLS_DBG v=1 probe=${probe.kind}`)) throw new Error(`${part.name}: sketch does not print its probe lines`)
    fixtures[`${part.name}-${boardKey}`] = { fqbn: board.fqbn, source }
  }
}

const outputDir = resolve(process.argv[2] ?? 'artifacts/debug-probes-compile')
mkdirSync(outputDir, { recursive: true })
for (const file of readdirSync(outputDir)) if (file.endsWith('.ino')) rmSync(resolve(outputDir, file))
const manifest: Record<string, { fqbn: string; bytes: number; sha256: string }> = {}
for (const [name, { fqbn, source }] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { fqbn, bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(fixtures).length} debug probe sketches to ${outputDir}`)
