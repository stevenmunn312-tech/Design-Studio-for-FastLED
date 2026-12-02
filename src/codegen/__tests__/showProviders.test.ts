// A show build reads parts wired through another part: a pin of a GPIO
// expander, a channel of an external ADC, and a part or an OLED behind an I2C
// multiplexer.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../build/parts/partCatalogue'
import type { PartManifest } from '../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../build/parts/manifest/vocabulary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import { buildGraphDiagnostics, selectedGenerator } from '../../utils/validateGraph'
import { generateShowSketch } from '../showGenerator'

afterEach(() => resetRegisteredPartsForTests())

const ESP32 = 'esp32:esp32:esp32'
const part = (partId: string, partType: string, block: Record<string, unknown>): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
  partTypes: [partType], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  ...block,
}) as unknown as PartManifest
const providers = () => registerParts([
  part('test-mcp', 'GpioExpander', { gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
  part('test-ads', 'AdcExpander', { adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 } }),
  part('test-tca', 'I2cMultiplexer', { i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70], defaultI2cAddress: 0x70 } }),
], 'downloaded')

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'graph',
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

// Two patterns, so the show rotates and reads its timing inputs.
const pattern = () => ({
  nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
  edges: [edge('fill', 'frame', 'end', 'frame')],
})
const groups = { first: pattern(), second: pattern() }
const show = (parts: StudioNode[], wires: StudioEdge[]) => ({
  nodes: [
    node('board', 'Board', { profileId: 'espressif-esp32-devkitc-v4-38pin' }),
    node('collection', 'PatternCollection', { patternIds: ['first', 'second'] }),
    node('show', 'PatternSlideshow'),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ...parts,
  ],
  edges: [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), ...wires],
})

/**
 * A touch module on the expander, a knob and a joystick axis on the ADC. Each
 * touch steps the longest hold up, so every part's reading is used.
 */
const onExpanderAndAdc = () => show([
  node('gpx', 'GpioExpander', { partId: 'test-mcp', sdaPin: 21, sclPin: 22 }),
  node('adc', 'AdcExpander', { partId: 'test-ads', sdaPin: 21, sclPin: 22 }),
  node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } }),
  node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
  node('stick', 'JoystickInput', { xPin: { part: 'adc', pin: 2 }, yPin: 33, swPin: 27 }),
  node('step', 'StepValue'),
], [
  edge('touch', 'touched', 'step', 'increase'), edge('step', 'value', 'show', 'maxTime'),
  edge('knob', 'value', 'show', 'minTime'), edge('stick', 'x', 'show', 'transitionSec'),
])

/** A power monitor on channel 2 and the show's OLED on channel 5 of one multiplexer. */
const behindMultiplexer = () => show([
  node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 25, sclPin: 26 }),
  node('meter', 'PowerMonitorInput', { i2cBus: { part: 'mux', channel: 2 } }),
  node('oled', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', i2cBus: { part: 'mux', channel: 5 } }),
], [edge('meter', 'volts', 'show', 'maxTime'), edge('show', 'display', 'oled', 'display')])

describe('a show with parts on a GPIO expander and an external ADC', () => {
  it('is a show build, and keeps the parts', () => {
    providers()
    const { nodes, edges } = onExpanderAndAdc()
    expect(selectedGenerator(nodes, edges)).toBe('show')
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).not.toContain('left out of this sketch')
    expect(cpp).toContain('_gpxRead_gpx(3) == HIGH')
    expect(cpp).toMatch(/_adcLevel_adc\(0\)/)
    expect(cpp).toMatch(/_joyAxis\(_adcLevel_adc\(2\), /)
  })

  it('polls each provider once, ahead of every part that reads it', () => {
    providers()
    const { nodes, edges } = onExpanderAndAdc()
    const cpp = generateShowSketch(nodes, edges, groups)
    const loop = cpp.slice(cpp.indexOf('void loop()'))
    expect(loop.split('_gpxBegin_gpx();').length - 1).toBe(1)
    expect(loop.split('_adcPoll_adc();').length - 1).toBe(1)
    expect(loop.indexOf('_gpxBegin_gpx();')).toBeLessThan(loop.indexOf('_gpxRead_gpx(3)'))
    expect(loop.indexOf('_adcPoll_adc();')).toBeLessThan(loop.indexOf('_adcLevel_adc(0)'))
    // Defined once, before loop(), with the bus started on the providers' pins.
    expect(cpp.split('static void _gpxBegin_gpx()').length - 1).toBe(1)
    expect(cpp.indexOf('static void _gpxBegin_gpx()')).toBeLessThan(cpp.indexOf('void loop()'))
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp.split('Wire.begin(21, 22);').length - 1).toBe(1)
    // Inputs only: the touch line has no pull-up, and nothing is written.
    expect(cpp).toContain('_mcpWrite16(0x20, 0x0C, 0x0000)')
    expect(cpp).not.toContain('_gpxWrite_gpx')
    // Channels 0 and 2 are converted; the joystick's other axis is the controller's.
    expect(cpp).toContain('static const uint8_t _adcChannels_adc[2] = { 0, 2 };')
  })

  it('carries no provider code while nothing is wired to one', () => {
    providers()
    const { nodes, edges } = show([
      node('gpx', 'GpioExpander', { partId: 'test-mcp' }), node('adc', 'AdcExpander', { partId: 'test-ads' }),
      node('knob', 'PotInput', { pin: 34 }),
    ], [edge('knob', 'value', 'show', 'minTime')])
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).not.toContain('_gpx')
    expect(cpp).not.toContain('_adc')
    expect(cpp).not.toContain('_i2cBus')
  })

  it('passes Graph Health, as the same parts do in a music-player build', () => {
    providers()
    const { nodes, edges } = onExpanderAndAdc()
    const ids = (list: StudioNode[], wires: StudioEdge[]) => buildGraphDiagnostics(list, wires, { selectedFqbn: ESP32 })
      .filter((issue) => /gpio-expander|adc-expander|i2c-multiplexer|part-pin/.test(issue.id)).map((issue) => issue.id)
    expect(ids(nodes, edges)).toEqual([])
    // A performance show from an SD card is a music-player build.
    const player = [...nodes.filter((entry) => entry.id !== 'show'), node('show', 'PerformanceGenerator'), node('card', 'SDCard')]
    expect(selectedGenerator(player, edges)).toBe('player')
    expect(ids(player, edges)).toEqual([])
  })
})

describe('a show with parts behind an I2C multiplexer', () => {
  it('opens each part\'s channel ahead of its setup and its loop lines', () => {
    providers()
    const { nodes, edges } = behindMultiplexer()
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).not.toContain('left out of this sketch')
    // One helper, declared ahead of the display code that calls it.
    expect(cpp.split('static void _i2cBus(uint8_t addr, uint8_t channel) {').length - 1).toBe(1)
    expect(cpp.indexOf('static void _i2cBus(uint8_t addr, uint8_t channel);')).toBeGreaterThan(0)
    expect(cpp.indexOf('static void _i2cBus(uint8_t addr, uint8_t channel);')).toBeLessThan(cpp.indexOf('_i2cBus(0x70, 5);'))
    expect(cpp).toContain('static const uint8_t _muxAddr[1] = { 0x70 };')
    const setup = cpp.slice(cpp.indexOf('void setup()'), cpp.indexOf('void loop()'))
    const loop = cpp.slice(cpp.indexOf('void loop()'))
    // The bus starts once, on the multiplexer's pins, before any channel is opened.
    expect(setup.split('Wire.begin(').length - 1).toBe(1)
    expect(setup).toContain('Wire.begin(25, 26);')
    expect(setup.indexOf('Wire.begin(25, 26);')).toBeLessThan(setup.indexOf('_i2cBus('))
    for (const channel of ['_i2cBus(0x70, 2);', '_i2cBus(0x70, 5);']) {
      expect(setup, channel).toContain(channel)
      expect(loop, channel).toContain(channel)
    }
    // The monitor's channel is opened right before it is read.
    expect(loop).toMatch(/_i2cBus\(0x70, 2\);\n[^\n]*n_meter_|_i2cBus\(0x70, 2\);\n[^\n]*\n[^\n]*n_meter_/)
  })

  it('opens the channel of an expander, an ADC and a clock module where each talks', () => {
    providers()
    const { nodes, edges } = show([
      node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 25, sclPin: 26 }),
      node('gpx', 'GpioExpander', { partId: 'test-mcp', i2cBus: { part: 'mux', channel: 1 } }),
      node('adc', 'AdcExpander', { partId: 'test-ads', i2cBus: { part: 'mux', channel: 3 } }),
      node('module', 'RtcModule', { i2cBus: { part: 'mux', channel: 6 } }),
      node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } }),
      node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
      node('clock', 'RTCInput', { timeSource: 'DS3231' }),
      node('step', 'StepValue'),
    ], [
      edge('touch', 'touched', 'step', 'increase'), edge('step', 'value', 'show', 'maxTime'),
      edge('knob', 'value', 'show', 'minTime'), edge('clock', 'hour', 'show', 'transitionSec'),
    ])
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).not.toContain('left out of this sketch')
    expect(cpp).toContain('static const uint8_t _muxAddr[1] = { 0x70 };')
    // Declared ahead of the helpers that open a channel themselves.
    const forward = cpp.indexOf('static void _i2cBus(uint8_t addr, uint8_t channel);')
    expect(forward).toBeGreaterThan(0)
    const inside = (head: string, select: string) => {
      const from = cpp.indexOf(head)
      expect(from, head).toBeGreaterThan(forward)
      expect(cpp.slice(from, cpp.indexOf('\n}', from)), head).toContain(select)
    }
    inside('static void _gpxBegin_gpx()', '_i2cBus(0x70, 1);')
    inside('static void _adcPoll_adc()', '_i2cBus(0x70, 3);')
    inside('bool _rtcReadDs3231(', '_i2cBus(0x70, 6);')
    // One bus start, on the multiplexer's pins.
    const setup = cpp.slice(cpp.indexOf('void setup()'), cpp.indexOf('void loop()'))
    expect(setup.split('Wire.begin(').length - 1).toBe(1)
    expect(setup).toContain('Wire.begin(25, 26);')
    const ids = buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /i2c-multiplexer|part-/.test(issue.id)).map((issue) => issue.id)
    expect(ids).toEqual([])
  })

  it('passes Graph Health', () => {
    providers()
    const { nodes, edges } = behindMultiplexer()
    const ids = buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /i2c-multiplexer|part-/.test(issue.id)).map((issue) => issue.id)
    expect(ids).toEqual([])
  })
})
