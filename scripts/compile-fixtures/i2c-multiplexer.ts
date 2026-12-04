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
 * `player-providers`: a Music Player with a Brightness Down button on the
 * expander, a brightness knob on the ADC, its OLED behind the multiplexer and
 * an HT16K33 7-segment backpack showing the elapsed time on the same bus.
 *
 * `channel-providers`: the parts that open their channel where they talk,
 * each on a channel: a keypad and a relay on a GPIO expander, a knob on an
 * external ADC, a PWM driver, a protected switch and a clock module.
 *
 * `show-channel-providers`: a Pattern Slideshow reading an expander, an ADC
 * and a clock module, each behind the multiplexer.
 *
 * `nested`: a second multiplexer on a channel of the first, with a laser
 * sensor, a power monitor and the OLED that shows it behind it, and a laser
 * on the first; both chips have RESET wired.
 *
 * No provider part is bundled, so the sketches register test parts for their run.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { buildShowPlayer } from '../../src/utils/showUpload'
import { intervalControlFixture } from '../../src/test-utils/intervalControlFixture'
import { singleButtonRow } from '../../src/state/player/buttonBank'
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
} as PartManifest, {
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'fixture-ht16k33', label: 'Fixture HT16K33 backpack',
  partTypes: ['SegmentDisplay'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 27, height: 50 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
  display: { controller: 'HT16K33', resolutionPx: [4, 1], interface: 'I2C', touchController: null },
} as unknown as PartManifest], 'downloaded')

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
  // RESET wired, so the sketch pulses it before the first write and after a refused one.
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', i2cAddress: '0x71', sdaPin: 21, sclPin: 22, resetPin: 27 }),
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
  'static const uint8_t _muxReset[1] = { 27 };', 'else _i2cMuxReset(i);',
  '_i2cBus(0x71, 0);', '_i2cBus(0x71, 1);', '_i2cBus(0x71, 2);', '_i2cBus(0x71, 7);',
  '_vl_near', '_vl_far', '_oled_screen', 'Wire.begin(',
]) {
  if (!source.includes(expected)) throw new Error(`tca9548a: missing ${expected}`)
}

// A multiplexer on another's channel: a laser one channel in, a second laser
// and an OLED behind the inner chip, each chip's RESET wired.
const nestedOn = (part: string, channel: number) => ({ i2cBus: { part, channel } })
const nested = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 21, sclPin: 22, resetPin: 27 }),
  node('inner', 'I2cMultiplexer', { partId: 'fixture-tca9548a', i2cAddress: '0x71', sdaPin: 32, sclPin: 33, resetPin: 4, ...nestedOn('mux', 3) }),
  node('near', 'DistanceInput', { partId: VL53L0X_PART_ID, ...nestedOn('mux', 0) }),
  node('far', 'DistanceInput', { partId: VL53L0X_PART_ID, ...nestedOn('inner', 1) }),
  node('power', 'PowerMonitorInput', nestedOn('inner', 5)),
  node('screen', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', ...nestedOn('inner', 2) }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('r', 'near', 'distance', 'fill', 'r'), edge('g', 'far', 'distance', 'fill', 'g'),
  edge('shown', 'power', 'display', 'screen', 'display'), edge('frame', 'fill', 'frame', 'out', 'frame'),
])
for (const expected of [
  'static const uint8_t _muxAddr[2] = { 0x70, 0x71 };', 'static const uint8_t _muxUp[2] = { 0xFF, 0 };',
  'static const uint8_t _muxUpCh[2] = { 0, 3 };', 'static const uint8_t _muxReset[2] = { 27, 4 };',
  '_i2cBus(0x70, 0);', '_i2cBus(0x71, 1);', '_i2cBus(0x71, 2);', '_i2cBus(0x71, 5);', 'Wire.begin(',
]) {
  if (!nested.includes(expected)) throw new Error(`nested: missing ${expected}`)
}
if (nested.includes('left out of this sketch')) throw new Error('nested: a part was held back')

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
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 21, sclPin: 22, resetPin: 33 }),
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
  'static const uint8_t _muxReset[1] = { 33 };',
  '_gpxRead_gpx(3) == HIGH', '_adcLevel_adc(0)', '  _gpxBegin_gpx();', '  _adcPoll_adc();', '_oled_screen', 'Wire.begin(',
]) {
  if (!show.includes(expected)) throw new Error(`show-providers: missing ${expected}`)
}
if (show.includes('left out of this sketch')) throw new Error('show-providers: a part was held back')

// A music player reading its controls and drawing its OLED through the same
// three providers, all on the shared fixture's bus (GPIO 8 and 9).
const playerFixture = intervalControlFixture('player')
const setProperties = (id: string, properties: Record<string, unknown>) =>
  Object.assign(playerFixture.nodes.find((entry) => entry.id === id)!.data.properties, properties)
setProperties('button', { buttons: [{ ...singleButtonRow(5)[0], pin: { part: 'gpx', pin: 3 } }] })
setProperties('controls', { controls: ['ledToggle', 'brightnessDown', 'brightness'] })
setProperties('status', { i2cBus: { part: 'mux', channel: 5 } })
playerFixture.nodes.push(
  node('gpx', 'GpioExpander', { partId: 'fixture-mcp23017', sdaPin: 8, sclPin: 9 }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', sdaPin: 8, sclPin: 9 }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 8, sclPin: 9 }),
  node('knob', 'PotInput', { pin: { part: 'adc', pin: 1 } }),
  node('digits', 'SegmentDisplay', { partId: 'fixture-ht16k33', i2cAddress: '0x71', sdaPin: 8, sclPin: 9 }),
)
playerFixture.edges.push(
  edge('level', 'knob', 'value', 'controls', 'brightness'), edge('shown', 'player', 'display', 'status', 'display'),
  edge('elapsed', 'player', 'display', 'digits', 'display'),
)
const player = buildShowPlayer(playerFixture.nodes, playerFixture.edges, playerFixture.groups, {
  patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
})
for (const expected of [
  'static void _i2cBus(uint8_t addr, uint8_t channel) {', '_i2cBus(0x70, 5);', '_gpxRead_gpx(3) == LOW', '_adcLevel_adc(1)',
  '  _gpxBegin_gpx();', '  _adcPoll_adc();', '  Wire.begin(8, 9);', '_segBegin(_seg_digits, SEG_KIND_HT16K33, 4, ', 'static void _htFlush(',
]) {
  if (!player.includes(expected)) throw new Error(`player-providers: missing ${expected}`)
}

// The parts that open their channel where they talk, each on a channel of its
// own: a keypad scanned and a relay driven through a GPIO expander, a knob on
// an external ADC, a PWM driver, a protected switch and the clock module a
// Clock reads.
const channelProviders = generateCpp([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 21, sclPin: 22 }),
  node('gpx', 'GpioExpander', { partId: 'fixture-mcp23017', ...on(0) }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', ...on(1) }),
  node('pwm', 'PwmDriverOutput', on(2)),
  node('fuse', 'PowerSwitchOutput', { partId: 'mikroe-efuse-5-click', signalPin: 27, ...on(3) }),
  node('module', 'RtcModule', on(4)),
  node('pad', 'KeypadInput', Object.fromEntries([
    ...['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin'].map((key, index) => [key, { part: 'gpx', pin: index }]),
    ...['col1Pin', 'col2Pin', 'col3Pin', 'col4Pin'].map((key, index) => [key, { part: 'gpx', pin: 8 + index }]),
  ])),
  node('relay', 'RelayOutput', { partId: 'relay-module-2ch-5v', in1Pin: { part: 'gpx', pin: 12 }, in2Pin: 16 }),
  node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
  node('clock', 'RTCInput', { timeSource: 'DS3231' }),
  node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
], [
  edge('key', 'pad', 'pressed', 'relay', 'channel1'), edge('on', 'pad', 'pressed', 'fuse', 'on'),
  edge('duty', 'knob', 'value', 'pwm', 'channel0'), edge('r', 'clock', 'hour', 'fill', 'r'), edge('g', 'pad', 'digit', 'fill', 'g'),
  edge('frame', 'fill', 'frame', 'out', 'frame'),
])
for (const expected of [
  'static const uint8_t _muxAddr[1] = { 0x70 };', '_gpxKeypad_gpx(_kpRows_pad, _kpCols_pad, 4, 4)',
  '_i2cBus(0x70, 0);', '_i2cBus(0x70, 1);', '_i2cBus(0x70, 2);', '_i2cBus(0x70, 3);', '_i2cBus(0x70, 4);',
  '_gpxWrite_gpx(12, ', 'flsEfuseLimit(0x2C, ', '_pcaBegin(0x40, ', '_rtcReadDs3231(', 'Wire.begin(',
]) {
  if (!channelProviders.includes(expected)) throw new Error(`channel-providers: missing ${expected}`)
}
if (channelProviders.includes('left out of this sketch')) throw new Error('channel-providers: a part was held back')

// A show reading an expander, an ADC and a clock module, each behind the multiplexer.
const showChannelProviders = generateShowSketch([
  node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
  node('collection', 'PatternCollection', { patternIds: ['first', 'second'] }),
  node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  node('mux', 'I2cMultiplexer', { partId: 'fixture-tca9548a', sdaPin: 21, sclPin: 22 }),
  node('gpx', 'GpioExpander', { partId: 'fixture-mcp23017', ...on(1) }),
  node('adc', 'AdcExpander', { partId: 'fixture-ads1115', ...on(3) }),
  node('module', 'RtcModule', on(6)),
  node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } }),
  node('step', 'StepValue'),
  node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
  node('clock', 'RTCInput', { timeSource: 'DS3231' }),
], [
  edge('set', 'collection', 'patternset', 'show', 'patternset'), edge('frame', 'show', 'frame', 'out', 'frame'),
  edge('up', 'touch', 'touched', 'step', 'increase'), edge('longest', 'step', 'value', 'show', 'maxTime'),
  edge('shortest', 'knob', 'value', 'show', 'minTime'), edge('fade', 'clock', 'hour', 'show', 'transitionSec'),
], { first: pattern(), second: pattern() })
for (const expected of [
  'static void _i2cBus(uint8_t addr, uint8_t channel);', '_i2cBus(0x70, 1);', '_i2cBus(0x70, 3);', '_i2cBus(0x70, 6);',
  '_gpxRead_gpx(3) == HIGH', '_adcLevel_adc(0)', '_rtcReadDs3231(', 'Wire.begin(',
]) {
  if (!showChannelProviders.includes(expected)) throw new Error(`show-channel-providers: missing ${expected}`)
}
if (showChannelProviders.includes('left out of this sketch')) throw new Error('show-channel-providers: a part was held back')

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/i2c-multiplexer-fixtures')
mkdirSync(outputDir, { recursive: true })
const digest = (text: string) => ({ bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
writeFileSync(resolve(outputDir, 'tca9548a.ino'), source, 'utf8')
writeFileSync(resolve(outputDir, 'show-providers.ino'), show, 'utf8')
writeFileSync(resolve(outputDir, 'player-providers.ino'), player, 'utf8')
writeFileSync(resolve(outputDir, 'channel-providers.ino'), channelProviders, 'utf8')
writeFileSync(resolve(outputDir, 'show-channel-providers.ino'), showChannelProviders, 'utf8')
writeFileSync(resolve(outputDir, 'nested.ino'), nested, 'utf8')
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify({
  tca9548a: digest(source), 'show-providers': digest(show), 'player-providers': digest(player),
  'channel-providers': digest(channelProviders), 'show-channel-providers': digest(showChannelProviders),
  nested: digest(nested),
}, null, 2)}\n`, 'utf8')
console.log(`wrote the I2C multiplexer compile fixtures to ${outputDir}`)
