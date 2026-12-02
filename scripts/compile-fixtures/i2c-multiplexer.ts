/**
 * Generate the sketches used by the I2C multiplexer compile gate.
 *
 * `tca9548a`: an ordinary sketch with two laser distance sensors on one fixed
 * address with a channel each, a power monitor and the OLED that shows it on
 * two more, and a lux sensor on the controller's own bus.
 *
 * `show-providers`: a Pattern Slideshow that reads its parts through all
 * three providers. A power monitor and the show's OLED sit behind the
 * multiplexer, a touch module on a GPIO expander steps the longest hold, and
 * a knob on an external ADC sets the shortest.
 *
 * No provider part is bundled, so the sketches register test parts for their run.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { VL53L0X_PART_ID } from '../../src/state/peripherals/distanceSensor'
import { BH1750_PART_ID } from '../../src/state/peripherals/lightSensor'

registerParts([{
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-tca9548a', label: 'Fixture TCA9548A board',
  partTypes: ['I2cMultiplexer'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
  i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70, 0x71], defaultI2cAddress: 0x70 },
} as PartManifest, {
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-mcp23017', label: 'Fixture MCP23017 board',
  partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20, 0x21], defaultI2cAddress: 0x20 },
} as PartManifest, {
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

const on = (channel: number) => ({ i2cBus: { part: 'mux', channel } })

const source = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', i2cAddress: '0x71', sdaPin: 21, sclPin: 22 }),
  node('near', 'DistanceInput', { partId: VL53L0X_PART_ID, ...on(0) }),
  node('far', 'DistanceInput', { partId: VL53L0X_PART_ID, ...on(1) }),
  node('power', 'PowerMonitorInput', on(7)),
  node('screen', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', ...on(2) }),
  node('lux', 'LightInput', { partId: BH1750_PART_ID, sdaPin: 21, sclPin: 22 }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('r', 'near', 'distance', 'fill', 'r'), edge('g', 'far', 'distance', 'fill', 'g'), edge('b', 'lux', 'level', 'fill', 'b'),
  edge('shown', 'power', 'display', 'screen', 'display'), edge('frame', 'fill', 'frame', 'out', 'frame'),
])

for (const expected of [
  'static const uint8_t _muxAddr[1] = { 0x71 };', 'static void _i2cBus(uint8_t addr, uint8_t channel) {',
  '_i2cBus(0x71, 0);', '_i2cBus(0x71, 1);', '_i2cBus(0x71, 2);', '_i2cBus(0x71, 7);',
  '_vl_near', '_vl_far', '_oled_screen', 'Wire.begin(',
]) {
  if (!source.includes(expected)) throw new Error(`tca9548a: missing ${expected}`)
}

// A show reading its parts through all three providers.
const pattern = () => ({
  nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
  edges: [edge('pattern-frame', 'fill', 'frame', 'end', 'frame')],
})
const show = generateShowSketch([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('collection', 'PatternCollection', { patternIds: ['first', 'second'] }),
  node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 21, sclPin: 22 }),
  node('gpx', 'GpioExpander', { partId: 'fixture-mcp23017', sdaPin: 21, sclPin: 22 }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', sdaPin: 21, sclPin: 22 }),
  node('power', 'PowerMonitorInput', { i2cBus: { part: 'mux', channel: 2 } }),
  node('screen', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', i2cBus: { part: 'mux', channel: 5 } }),
  node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } }),
  node('step', 'StepValue'),
  node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
], [
  edge('set', 'collection', 'patternset', 'show', 'patternset'), edge('frame', 'show', 'frame', 'out', 'frame'),
  edge('shown', 'show', 'display', 'screen', 'display'),
  edge('up', 'touch', 'touched', 'step', 'increase'), edge('longest', 'step', 'value', 'show', 'maxTime'),
  edge('shortest', 'knob', 'value', 'show', 'minTime'), edge('fade', 'power', 'volts', 'show', 'transitionSec'),
], { first: pattern(), second: pattern() })
for (const expected of [
  'static void _i2cBus(uint8_t addr, uint8_t channel) {', '_i2cBus(0x70, 2);', '_i2cBus(0x70, 5);',
  '_gpxRead_gpx(3) == HIGH', '_adcLevel_adc(0)', '  _gpxBegin_gpx();', '  _adcPoll_adc();', '_oled_screen', 'Wire.begin(',
]) {
  if (!show.includes(expected)) throw new Error(`show-providers: missing ${expected}`)
}
if (show.includes('left out of this sketch')) throw new Error('show-providers: a part was held back')

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/i2c-multiplexer-fixtures')
mkdirSync(outputDir, { recursive: true })
const digest = (text: string) => ({ bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
writeFileSync(resolve(outputDir, 'tca9548a.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'show-providers.ino'), show, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  tca9548a: digest(source), 'show-providers': digest(show),
}, null, 2)}\n`, 'utf8')
console.log(`wrote the I2C multiplexer compile fixtures to ${outputDir}`)
