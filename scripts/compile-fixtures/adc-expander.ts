/**
 * Generate the sketches used by the external ADC compile gate: a knob, a
 * low-output sensor and a differential bridge on an ADS1115, each at its own
 * gain, beside a knob on a controller pin; and a joystick with its axes on the
 * ADC and its switch on an MCP23017, beside a touch module and an encoder's
 * switch on the same expander.
 *
 * No ADC or expander part is bundled, so the sketches register test parts for
 * their run.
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
} as PartManifest, {
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-mcp23017', label: 'Fixture MCP23017 board',
  partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20, 0x21], defaultI2cAddress: 0x20 },
} as PartManifest, {
  // Tops out at 1 V, so it reads at +/-1.024 V.
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-low-sensor', label: 'Fixture low-output sensor',
  partTypes: ['AnalogSensorInput'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 20, height: 20 }, pinLabelsLeftToRight: ['VCC', 'GND', 'OUT'],
  analogSensor: {
    unit: 'C', supplyVolts: 3.3, adcRange: { minVolts: 0, maxVolts: 3.3 },
    curve: [{ volts: 0.1, value: -40 }, { volts: 1, value: 50 }], outputMin: -40, outputMax: 50,
  },
} as PartManifest, {
  // A +/-20 mV bridge across S+ and S-, read at +/-0.256 V.
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-bridge', label: 'Fixture load cell bridge',
  partTypes: ['AnalogSensorInput'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 20, height: 40 }, pinLabelsLeftToRight: ['E+', 'E-', 'S+', 'S-'],
  analogSensor: {
    unit: 'kg', supplyVolts: 3.3, adcRange: { minVolts: -0.02, maxVolts: 0.02 },
    curve: [{ volts: -0.02, value: -10 }, { volts: 0.02, value: 10 }], outputMin: -10, outputMax: 10, differential: true,
  },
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

const lit = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
lit.data.exposedInputs = ['brightness']
const source = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', i2cAddress: '0x49', sdaPin: 21, sclPin: 22 }),
  node('red', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
  node('warm', 'AnalogSensorInput', { partId: 'fixture-low-sensor', pin: { part: 'adc', pin: 1 } }),
  node('cell', 'AnalogSensorInput', { partId: 'fixture-bridge', pin: { part: 'adc', pin: 2 }, negPin: { part: 'adc', pin: 3 } }),
  node('blue', 'PotInput', { pin: 34 }),
  node('fill', 'SolidColor'), lit,
], [
  edge('r', 'red', 'value', 'fill', 'r'), edge('g', 'cell', 'value', 'fill', 'g'), edge('b', 'blue', 'value', 'fill', 'b'),
  edge('w', 'warm', 'value', 'out', 'brightness'), edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static const uint8_t _adcChannels_adc[3] = { 0, 1, 2 };',
  // A0 and A1 against GND at +/-4.096 and +/-1.024 V; A2 against A3 at +/-0.256 V.
  'static const uint8_t _adcConfig_adc[3] = { 0xC3, 0xD7, 0xBB };',
  'static const float _adcOffset_adc[3] = { 0.0f, 0.0f, 0.5f };',
  '_adsStart(0x49, _adcConfig_adc[_adcAt_adc], 7)', '_adcLevel_adc(0)', '_adcLevel_adc(1)', '_adcLevel_adc(2)',
  'analogRead(34)', '  _adcPoll_adc();', 'Wire.begin(',
]) {
  if (!source.includes(expected)) throw new Error(`ads1115: missing ${expected}`)
}

// A joystick across both providers, with a touch module and an encoder's
// switch on the expander. Each switch turns off an LED output of its own, so
// all three are read.
const output = (id: string, dataPin: number) => {
  const out = node(id, 'MatrixOutput', { width: 8, height: 8, dataPin })
  out.data.exposedInputs = ['enabled']
  return out
}
const joystick = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', sdaPin: 21, sclPin: 22 }),
  node('gpx', 'GpioExpander', { partId: 'fixture-mcp23017', sdaPin: 21, sclPin: 22 }),
  node('stick', 'JoystickInput', { xPin: { part: 'adc', pin: 0 }, yPin: { part: 'adc', pin: 1 }, swPin: { part: 'gpx', pin: 2 } }),
  node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 0 } }),
  node('knob', 'EncoderInput', { pinA: 25, pinB: 26, pinSW: { part: 'gpx', pin: 1 } }),
  node('fill', 'SolidColor'), output('out', 5), output('out2', 18), output('out3', 19),
], [
  edge('x', 'stick', 'x', 'fill', 'r'), edge('y', 'stick', 'y', 'fill', 'g'), edge('level', 'knob', 'level', 'fill', 'b'),
  edge('frame', 'fill', 'frame', 'out', 'frame'), edge('frame2', 'fill', 'frame', 'out2', 'frame'), edge('frame3', 'fill', 'frame', 'out3', 'frame'),
  edge('on', 'touch', 'touched', 'out', 'enabled'), edge('on2', 'knob', 'pressed', 'out2', 'enabled'),
  edge('on3', 'stick', 'pressed', 'out3', 'enabled'),
])
for (const expected of [
  '_joyAxis(_adcLevel_adc(0), ', '_joyAxis(_adcLevel_adc(1), ', 'n_stick_pressed = _gpxRead_gpx(2) == LOW;',
  'n_touch_touched = _gpxRead_gpx(0) == HIGH;', 'n_knob_pressed = _gpxRead_gpx(1) == LOW;', 'digitalRead(25)',
]) {
  if (!joystick.includes(expected)) throw new Error(`ads1115-joystick: missing ${expected}`)
}
if (joystick.includes('analogRead(')) throw new Error('ads1115-joystick: a controller analog read was emitted')

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/adc-expander-fixtures')
mkdirSync(outputDir, { recursive: true })
const digest = (text: string) => ({ bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
writeFileSync(resolve(outputDir, 'ads1115.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'ads1115-joystick.ino'), joystick, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  ads1115: digest(source), 'ads1115-joystick': digest(joystick),
}, null, 2)}\n`, 'utf8')
console.log(`wrote the external ADC compile fixtures to ${outputDir}`)
