/**
 * Generate the sketches used by the GPIO expander compile gate: a PIR and a
 * relay on an MCP23017, the same pair on a PCF8574, two MCP23017 boards on one
 * bus, and button rows on an MCP23017 beside one on a controller pin.
 *
 * No expander part is bundled, so each sketch registers a test part for its
 * run. The part carries only what the sketch reads: the chip and its addresses.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import { buttonBankHandle, buttonBankOutputs } from '../../src/state/player/buttonBank'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'

function expanderPart(partId: string, device: string, addresses: number[]): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Fixture ${device} board`,
    partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    gpioExpander: { device, i2cAddresses: addresses, defaultI2cAddress: addresses[0] },
  } as PartManifest
}

registerParts([
  expanderPart('fixture-mcp23017', 'MCP23017', [0x20, 0x21]),
  expanderPart('fixture-pcf8574', 'PCF8574', [0x20, 0x21]),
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

function output(): StudioNode {
  const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  out.data.exposedInputs = ['enabled']
  return out
}

const expander = (id: string, partId: string, i2cAddress = '') =>
  node(id, 'GpioExpander', { partId, i2cAddress, sdaPin: 21, sclPin: 22 })

/** A PIR on `gpx` pin 2 lights the LEDs and closes the relay on `relayOn` pin 4. */
const scene = (relayOn = 'gpx') => ({
  nodes: [
    node('pir', 'MotionInput', { pin: { part: 'gpx', pin: 2 } }),
    node('relay', 'RelayOutput', { in1Pin: { part: relayOn, pin: 4 } }),
    node('fill', 'SolidColor', { r: 255, g: 200, b: 60 }), output(),
  ],
  edges: [
    edge('lit', 'pir', 'motion', 'out', 'enabled'),
    edge('lamp', 'pir', 'motion', 'relay', 'channel1'),
    edge('frame', 'fill', 'frame', 'out', 'frame'),
  ],
})

const build = (expanders: StudioNode[], relayOn?: string) => {
  const { nodes, edges } = scene(relayOn)
  return generateCpp([node('board', 'Board', { profileId: 'esp32-devkit-v1' }), ...expanders, ...nodes], edges)
}

// Two button rows on the expander and one on a controller pin, all into one Logic chain.
const ROWS = [
  { id: 'up', label: 'Up', pin: { part: 'gpx', pin: 0 }, pullup: true },
  { id: 'down', label: 'Down', pin: 4, pullup: true },
  { id: 'ok', label: 'OK', pin: { part: 'gpx', pin: 9 }, pullup: true },
]
const buttons = (() => {
  const bank = node('bank', 'ButtonBank', { buttons: ROWS })
  bank.data.outputs = buttonBankOutputs(ROWS)
  return generateCpp([
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }), expander('gpx', 'fixture-mcp23017'), bank,
    node('any', 'Logic'), node('both', 'Logic'), node('fill', 'SolidColor', { r: 255, g: 200, b: 60 }), output(),
  ], [
    edge('a', 'bank', buttonBankHandle('up'), 'any', 'a'), edge('b', 'bank', buttonBankHandle('down'), 'any', 'b'),
    edge('c', 'any', 'result', 'both', 'a'), edge('d', 'bank', buttonBankHandle('ok'), 'both', 'b'),
    edge('lit', 'both', 'result', 'out', 'enabled'), edge('frame', 'fill', 'frame', 'out', 'frame'),
  ])
})()
for (const expected of ['_gpxRead_gpx(0) == LOW', '_gpxRead_gpx(9) == LOW', 'digitalRead(4) == LOW', '_mcpWrite16(0x20, 0x0C, 0x0201)']) {
  if (!buttons.includes(expected)) throw new Error(`buttons: missing ${expected}`)
}

const fixtures = {
  mcp23017: build([expander('gpx', 'fixture-mcp23017')]),
  pcf8574: build([expander('gpx', 'fixture-pcf8574')]),
  // The sensor on one board and the relay on the other: one helper pair, two chips.
  'two-boards': build([expander('gpx', 'fixture-mcp23017'), expander('gpy', 'fixture-mcp23017', '0x21')], 'gpy'),
}

const count = (source: string, text: string) => source.split(text).length - 1
for (const [name, source] of Object.entries(fixtures)) {
  for (const expected of ['_gpxRead_gpx(2) == HIGH', '  _gpxBegin_gpx();', 'Wire.begin(']) {
    if (count(source, expected) !== 1) throw new Error(`${name}: expected ${expected} once`)
  }
  if (/digitalRead\(|pinMode\(\d+, INPUT/.test(source)) throw new Error(`${name}: an expander pin must not be read as a GPIO`)
}
if (count(fixtures.mcp23017, 'static bool _mcpWrite16(') !== 1 || !fixtures.mcp23017.includes('_gpxWrite_gpx(4, ')) {
  throw new Error('mcp23017: expected the write helper once and the relay on pin 4')
}
if (fixtures.pcf8574.includes('_mcp') || !fixtures.pcf8574.includes('_pcfRead(0x20, &_gpxIn_gpx)')) {
  throw new Error('pcf8574: expected the one-byte driver alone')
}
const two = fixtures['two-boards']
if (count(two, 'static bool _mcpWrite16(') !== 1 || !two.includes('_gpxWrite_gpy(4, ') || !two.includes('_mcpWrite16(0x21, 0x14, _gpxOut_gpy)')
  || two.includes('_gpxRead_gpy') || two.includes('_gpxWrite_gpx')) {
  throw new Error('two-boards: expected one helper, the relay on the second chip, and only the half each chip uses')
}

// A 4x4 keypad wholly on an expander, scanned by the expander's own routine:
// rows on pins 0 to 3, once for each chip. Columns fill a PCF8574 (4 to 7);
// on an MCP23017 they go to port B (8 to 11), whose pin 7 cannot be an input.
const keypadLines = (columnsFrom: number) => Object.fromEntries([
  ...['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin'].map((key, index) => [key, { part: 'gpx', pin: index }]),
  ...['col1Pin', 'col2Pin', 'col3Pin', 'col4Pin'].map((key, index) => [key, { part: 'gpx', pin: columnsFrom + index }]),
])
const keypadOn = (name: string, expanderPart: string, columnsFrom: number, step: string) => {
  const source = generateCpp([
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('gpx', 'GpioExpander', { partId: expanderPart, sdaPin: 21, sclPin: 22 }),
    node('pad', 'KeypadInput', keypadLines(columnsFrom)),
    node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ], [edge('key', 'pad', 'key', 'fill', 'r'), edge('digit', 'pad', 'digit', 'fill', 'g'), edge('frame', 'fill', 'frame', 'out', 'frame')])
  for (const expected of ['static int8_t _gpxKeypad_gpx(', '_gpxKeypad_gpx(_kpRows_pad, _kpCols_pad, 4, 4)', step, '  _gpxBegin_gpx();']) {
    if (!source.includes(expected)) throw new Error(`${name}: missing ${expected}`)
  }
  if (source.includes('_keypadScan') || /pinMode\(\d+, INPUT/.test(source)) throw new Error(`${name}: the keypad must not be scanned on controller pins`)
  return source
}
const keypads = {
  'keypad-mcp23017': keypadOn('keypad-mcp23017', 'fixture-mcp23017', 8, '_mcpWrite16(0x20, 0x00, (uint16_t)(idle & ~(1u << cols[c])))'),
  'keypad-pcf8574': keypadOn('keypad-pcf8574', 'fixture-pcf8574', 4, '_pcfWrite(0x20, (uint8_t)(idle & ~(1u << cols[c])))'),
}

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/gpio-expander-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, source] of Object.entries({ ...fixtures, buttons, ...keypads })) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote the GPIO expander compile fixtures to ${outputDir}`)
