// A music-player build reads parts wired through another part, as a show
// does: its controls come through the same control graph, and its OLED opens
// its own multiplexer channel.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../build/parts/partCatalogue'
import type { PartManifest } from '../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../build/parts/manifest/vocabulary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import { singleButtonRow } from '../../state/player/buttonBank'
import { intervalControlFixture } from '../../test-utils/intervalControlFixture'
import { buildShowPlayer } from '../../utils/showUpload'
import { buildGraphDiagnostics, selectedGenerator } from '../../utils/validateGraph'
import { standaloneDisplaysCpp } from '../displays/standaloneDisplayCpp'
import { generateShowSketch } from '../showGenerator'

afterEach(() => resetRegisteredPartsForTests())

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
  part('test-ht16k33', 'SegmentDisplay', { display: { controller: 'HT16K33', resolutionPx: [4, 1], interface: 'I2C', touchController: null } }),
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

/**
 * The shared player fixture, with its Brightness Down button moved to an
 * expander pin, a brightness knob added on an ADC channel, and its OLED put
 * behind a multiplexer. Every provider is on the fixture's bus, GPIO 8 and 9.
 */
function player() {
  const fixture = intervalControlFixture('player')
  const set = (id: string, properties: Record<string, unknown>) => Object.assign(fixture.nodes.find((entry) => entry.id === id)!.data.properties, properties)
  set('button', { buttons: [{ ...singleButtonRow(5)[0], pin: { part: 'gpx', pin: 3 } }] })
  set('controls', { controls: ['ledToggle', 'brightnessDown', 'brightness'] })
  set('status', { i2cBus: { part: 'mux', channel: 5 } })
  fixture.nodes.push(
    node('gpx', 'GpioExpander', { partId: 'test-mcp', sdaPin: 8, sclPin: 9 }),
    node('adc', 'AdcExpander', { partId: 'test-ads', sdaPin: 8, sclPin: 9 }),
    node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 8, sclPin: 9 }),
    node('knob', 'PotInput', { pin: { part: 'adc', pin: 1 } }),
  )
  fixture.edges.push(edge('knob', 'value', 'controls', 'brightness'), edge('player', 'display', 'status', 'display'))
  return fixture
}
const build = (fixture: ReturnType<typeof player>) => buildShowPlayer(fixture.nodes, fixture.edges, fixture.groups, {
  patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
})

describe('a music-player build with parts on providers', () => {
  it('reads its controls from the expander and the ADC, polled once before them', () => {
    providers()
    const fixture = player()
    expect(selectedGenerator(fixture.nodes, fixture.edges)).toBe('player')
    const cpp = build(fixture)
    expect(cpp).toContain('_gpxRead_gpx(3) == LOW')
    expect(cpp).toContain('_adcLevel_adc(1)')
    expect(cpp.split('  _gpxBegin_gpx();').length - 1).toBe(1)
    expect(cpp.split('  _adcPoll_adc();').length - 1).toBe(1)
    expect(cpp.indexOf('  _gpxBegin_gpx();')).toBeLessThan(cpp.indexOf('_gpxRead_gpx(3) == LOW'))
    // The provider code is whole: one definition each, braces intact.
    expect(cpp.split('static void _gpxBegin_gpx() {').length - 1).toBe(1)
    expect(cpp.split('static void _adcPoll_adc() {').length - 1).toBe(1)
    expect(cpp).toMatch(/static void _gpxBegin_gpx\(\) \{\n[^}]*\n\}/)
    // The button's pull-up is the expander's, set for pin 3; no controller pin is set up for it.
    expect(cpp).toContain('_mcpWrite16(0x20, 0x0C, 0x0008)')
    expect(cpp).not.toContain('pinMode(5, INPUT_PULLUP)')
  })

  it('opens the OLED\'s multiplexer channel for its setup and its drawing', () => {
    providers()
    const cpp = build(player())
    expect(cpp.split('static void _i2cBus(uint8_t addr, uint8_t channel) {').length - 1).toBe(1)
    expect(cpp).toContain('static const uint8_t _muxAddr[1] = { 0x70 };')
    expect(cpp.indexOf('static void _i2cBus(uint8_t addr, uint8_t channel) {')).toBeLessThan(cpp.indexOf('_i2cBus(0x70, 5);'))
    // Once in setup, once at a start-up card at least, once in the loop.
    expect(cpp.split('_i2cBus(0x70, 5);').length - 1).toBeGreaterThanOrEqual(3)
    // One bus start (the driver's own comment names Wire.begin too).
    expect(cpp.split('  Wire.begin(').length - 1).toBe(1)
    expect(cpp).toContain('Wire.begin(8, 9);')
  })

  it('pulses the multiplexer’s RESET when it is wired', () => {
    providers()
    const fixture = player()
    Object.assign(fixture.nodes.find((entry) => entry.id === 'mux')!.data.properties, { resetPin: 27 })
    const cpp = build(fixture)
    expect(cpp.split('static const uint8_t _muxReset[1] = { 27 };').length - 1).toBe(1)
    expect(build(player())).not.toContain('_muxReset')
  })

  it('carries no provider code while nothing is wired to one', () => {
    providers()
    const fixture = intervalControlFixture('player')
    fixture.nodes.push(node('gpx', 'GpioExpander', { partId: 'test-mcp' }), node('mux', 'I2cMultiplexer', { partId: 'test-tca' }))
    const cpp = buildShowPlayer(fixture.nodes, fixture.edges, fixture.groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })
    expect(cpp).not.toContain('_gpx')
    expect(cpp).not.toContain('_i2cBus')
  })

  it('passes Graph Health', () => {
    providers()
    const fixture = player()
    const ids = buildGraphDiagnostics(fixture.nodes, fixture.edges, { selectedFqbn: 'esp32:esp32:esp32s3' })
      .filter((issue) => /gpio-expander|adc-expander|i2c-multiplexer|part-/.test(issue.id)).map((issue) => issue.id)
    expect(ids).toEqual([])
  })
})

describe('a sketch that only shows its displays', () => {
  it('opens the multiplexer channel of an OLED behind one', () => {
    providers()
    const displays = standaloneDisplaysCpp([
      node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 25, sclPin: 26 }),
      node('status', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', i2cBus: { part: 'mux', channel: 4 } }),
    ])
    expect(displays.helpers[0]).toContain('static void _i2cBus(uint8_t addr, uint8_t channel) {')
    expect(displays.setup.join('\n')).toMatch(/Wire\.begin\(25, 26\);[^]*_i2cBus\(0x70, 4\);/)
    expect(displays.loop[0]).toBe('  _i2cBus(0x70, 4);')
    const reset = standaloneDisplaysCpp([
      node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 25, sclPin: 26, resetPin: 33 }),
      node('status', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', i2cBus: { part: 'mux', channel: 4 } }),
    ])
    expect(reset.helpers[0]).toContain('static const uint8_t _muxReset[1] = { 33 };')
    // A panel on the controller's own bus brings none of it.
    const direct = standaloneDisplaysCpp([node('status', 'InfoDisplay', { partId: 'ssd1306-oled-128x64' })])
    expect([...direct.helpers, ...direct.setup, ...direct.loop].join('\n')).not.toContain('_i2cBus')
  })
})

describe('an I2C 7-segment display', () => {
  const digits = () => node('digits', 'SegmentDisplay', { partId: 'test-ht16k33', i2cAddress: '0x71', sdaPin: 8, sclPin: 9 })
  const segmentIssues = (nodes: StudioNode[], edges: StudioEdge[]) => buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32s3' })
    .filter((issue) => issue.id.includes('segment-display') || issue.id.includes('i2c-address')).map((issue) => issue.id)

  it('is driven by a music-player build, on the bus the sketch starts', () => {
    providers()
    const fixture = intervalControlFixture('player')
    // Its own bus start: the fixture's OLED is taken off the bench.
    fixture.nodes = fixture.nodes.filter((entry) => entry.id !== 'status')
    fixture.edges = fixture.edges.filter((entry) => entry.target !== 'status')
    fixture.nodes.push(digits())
    fixture.edges.push(edge('player', 'display', 'digits', 'display'))
    const cpp = buildShowPlayer(fixture.nodes, fixture.edges, fixture.groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp).toContain('Wire.begin(8, 9);')
    // The address rides in the data field: 0x71 is 113.
    expect(cpp).toMatch(/_segBegin\(_seg_digits, SEG_KIND_HT16K33, 4, [^;]*113, /)
    expect(cpp).toContain('static void _htFlush(')
    expect(segmentIssues(fixture.nodes, fixture.edges)).toEqual([])
  })

  it('is driven by a show build', () => {
    providers()
    const fixture = intervalControlFixture('show')
    fixture.nodes = fixture.nodes.filter((entry) => entry.id !== 'status')
    fixture.edges = fixture.edges.filter((entry) => entry.target !== 'status')
    fixture.nodes.push(digits())
    fixture.edges.push(edge('show', 'display', 'digits', 'display'))
    const cpp = generateShowSketch(fixture.nodes, fixture.edges, fixture.groups)
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp).toContain('Wire.begin(8, 9);')
    expect(cpp).toMatch(/_segBegin\(_seg_digits, SEG_KIND_HT16K33, 4, [^;]*113, /)
    expect(segmentIssues(fixture.nodes, fixture.edges)).toEqual([])
  })

  it('still refuses an address its pads cannot select', () => {
    providers()
    const fixture = intervalControlFixture('show')
    fixture.nodes.push(node('digits', 'SegmentDisplay', { partId: 'test-ht16k33', i2cAddress: '0x20' }))
    expect(segmentIssues(fixture.nodes, fixture.edges)).toEqual(['digits-i2c-address'])
  })
})
