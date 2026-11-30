/**
 * Generate the normal-sketch gate for mains switching of a supply bank: the
 * Carlo Gavazzi RAM1A23D25 panel SSR on one GPIO, and a Finder 22.44
 * contactor whose coil a one-channel relay module switches. The contactor
 * and the supplies add no firmware: the sketch must hold only the two relay
 * channels, and nothing the contactor could have emitted.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../src/state/player/buttonBank'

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
  node('btn', 'ButtonBank', { buttons: singleButtonRow(4) }),
  node('ssr', 'RelayOutput', { partId: 'carlo-gavazzi-ram1a23d25', in1Pin: 5, breakerA: 16, breakerCurve: 'D' }),
  node('coil', 'RelayOutput', { partId: 'relay-module-1ch-5v', in1Pin: 16 }),
  node('k1', 'Contactor', { coilDriver: 'coil#1', breakerA: 16, breakerCurve: 'D' }),
  node('psu1', 'PowerSupply', { partId: 'mean-well-lrs-350-5', switchedBy: 'ssr#1' }),
  node('psu2', 'PowerSupply', { partId: 'mean-well-lrs-350-5', switchedBy: 'k1' }),
  node('color', 'SolidColor', { r: 20, g: 40, b: 90 }),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 18, poweredBy: 'psu1' }),
], [
  edge('ssr-on', 'btn', FIRST_BUTTON_HANDLE, 'ssr', 'channel1'),
  edge('coil-on', 'btn', FIRST_BUTTON_HANDLE, 'coil', 'channel1'),
  edge('frame', 'color', 'frame', 'out', 'frame'),
])

const fail = (message: string): never => { throw new Error(`mains-switch: ${message}`) }
for (const expected of [
  // The SSR is active-high: held low until set up, high when pressed.
  'digitalWrite(5, LOW);',
  'pinMode(5, OUTPUT);',
  'digitalWrite(5, n_btn_button_1 ? HIGH : LOW);',
  // The coil relay module is active-low: held high until set up, low when pressed.
  'digitalWrite(16, HIGH);',
  'pinMode(16, OUTPUT);',
  'digitalWrite(16, n_btn_button_1 ? LOW : HIGH);',
]) {
  if (!source.includes(expected)) fail(`missing ${expected}`)
}
for (const [pin, idle] of [[5, 'LOW'], [16, 'HIGH']] as const) {
  const latch = source.indexOf(`digitalWrite(${pin}, ${idle});`)
  const mode = source.indexOf(`pinMode(${pin}, OUTPUT);`)
  if (latch < 0 || mode < latch) fail(`GPIO ${pin} is not latched ${idle} before it becomes an output`)
}
// Nothing reachable belongs to the contactor or the supplies.
for (const absent of ['k1', 'psu1', 'psu2', 'finder', 'Contactor', 'lrs-350']) {
  if (source.includes(absent)) fail(`emitted something for ${absent}`)
}
if ((source.match(/pinMode\(\d+, OUTPUT\);/g) ?? []).filter((line) => !line.includes('(18,')).length !== 2) {
  fail('expected exactly the two relay channel outputs besides the LED data pin')
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/mains-switch-fixtures')
mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'mains-switch.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  'mains-switch': {
    bytes: Buffer.byteLength(source),
    sha256: createHash('sha256').update(source).digest('hex'),
  },
}, null, 2)}\n`, 'utf8')
console.log(`wrote mains-switch compile fixture to ${outputDir}`)
