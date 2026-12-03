// An external ADC on the I2C bus: the part that names its chip, the channels
// analog parts take on it, what the sketch reads and what refuses a build.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { unresolvedNodes } from '../../../build/parts/partResolution'
import { generateCpp } from '../../../codegen/cppGenerator'
import { peripheralPowerNet } from '../../../components/BuildDiagram/physicalDiagramLayout'
import { adcExpanderEmission } from '../../../codegen/peripherals/adcExpanderCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../../../utils/validateGraph'
import {
  adcChannelIssues, adcChannelUses, adcConvertedChannels, adcExpanderAddress, adcExpanderAddressOptions, adcExpanderRailVolts, adcRailIssues,
} from '../adcExpander'
import { TEST_SOIL_ID, registerSensorFixtures, unregisterSensorFixtures } from './sensorFixtures'

beforeEach(() => registerSensorFixtures())
afterEach(() => { unregisterSensorFixtures(); resetRegisteredPartsForTests() })

const ADS = 'test-ads1115-breakout'
const ESP32 = 'esp32:esp32:esp32'

function adcPart(partId: string, device: string, addresses: number[], extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${device} board`,
    partTypes: ['AdcExpander'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VDD', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    adcExpander: { device, i2cAddresses: addresses, defaultI2cAddress: addresses[0] },
    ...extra,
  } as PartManifest
}
const adsPart = (extra: Partial<PartManifest> = {}) => adcPart(ADS, 'ADS1115', [0x48, 0x49], extra)

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: `${definition.label} ${id}`, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const board = () => node('board', 'Board', { profileId: 'esp32-devkit-v1' })
const adc = (properties: Record<string, unknown> = {}) => node('adc', 'AdcExpander', { partId: ADS, ...properties })
const ledWire = edge('fill', 'frame', 'out', 'frame')

/** A knob on input 0 and a soil probe on input 2, each driving a colour channel. */
function graph() {
  const nodes = [
    board(), adc(),
    node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
    node('soil', 'AnalogSensorInput', { partId: TEST_SOIL_ID, pin: { part: 'adc', pin: 2 } }),
    node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ]
  const edges = [edge('knob', 'value', 'fill', 'r'), edge('soil', 'value', 'fill', 'g'), ledWire]
  return { nodes, edges }
}

describe('the adcExpander block', () => {
  it('passes for each chip, and needs format 2', () => {
    for (const part of [adsPart(), adcPart('test-ads1015', 'ADS1015', [0x48])]) {
      expect(validatePartManifest(part, 'downloaded').status, part.partId).toBe('ok')
    }
    expect(requiredManifestVersion(adsPart() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(adsPart({ manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
  })

  it('refuses a chip it does not drive and an address the chip cannot take', () => {
    expect(validatePartManifest(adcPart('test-x', 'MCP3008', [0x48]), 'downloaded').status).not.toBe('ok')
    expect(validatePartManifest(adcPart('test-y', 'ADS1115', [0x20]), 'downloaded').status).toBe('invalid')
  })
})

describe('the ADC on the bench', () => {
  it('answers on its part\'s default address, or one its strap reaches', () => {
    registerParts([adsPart()], 'downloaded')
    expect(adcExpanderAddressOptions(ADS)).toEqual(['0x48', '0x49'])
    expect(adcExpanderAddress({ partId: ADS })).toBe(0x48)
    expect(adcExpanderAddress({ partId: ADS, i2cAddress: '0x49' })).toBe(0x49)
    expect(adcExpanderAddress({ partId: ADS, i2cAddress: '0x4A' })).toBeNull()
  })

  it('claims the I2C pair alone, and lists the parts on its inputs', () => {
    registerParts([adsPart()], 'downloaded')
    const { nodes } = graph()
    const uses = collectPinUses(nodes, ESP32)
    expect(uses.filter((use) => use.nodeId === 'adc').map((use) => use.propertyKey)).toEqual(['sdaPin', 'sclPin'])
    expect(uses.filter((use) => use.nodeId === 'knob' || use.nodeId === 'soil')).toEqual([])
    const item = buildHardwareManifest(nodes, [], ESP32).items.find((entry) => entry.sourceNodeId === 'adc')!
    expect(item.supported).toBe(true)
    expect(item.facts).toMatchObject({ device: 'ADS1115', i2cAddress: '0x48', channels: '2 of 4 in use' })
    expect(String(item.facts.channel2)).toContain('A2')
  })
})

describe('channels on an ADC', () => {
  it('are found, converted in order and resolved only where the build reads an ADC', () => {
    registerParts([adsPart()], 'downloaded')
    const { nodes } = graph()
    expect(adcChannelUses(nodes).map((use) => [use.nodeId, use.key, use.channel])).toEqual([['knob', 'pin', 0], ['soil', 'pin', 2]])
    expect(adcConvertedChannels(nodes, 'adc')).toEqual([0, 2])
    expect(adcChannelIssues(nodes)).toEqual([])
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    expect(unresolvedNodes(nodes).map((entry) => entry.node.id)).toEqual(['knob', 'soil'])
  })

  it('refuse a missing ADC, an input the chip lacks and a shared input', () => {
    registerParts([adsPart()], 'downloaded')
    const knob = (id: string, pin: number, part = 'adc') => node(id, 'PotInput', { pin: { part, pin } })
    expect(adcChannelIssues([adc(), knob('a', 1), knob('b', 1), knob('c', 4), knob('d', 0, 'gone')])
      .map((issue) => [issue.id, issue.nodeIds])).toEqual([['shared', ['a', 'b']], ['range', ['c']], ['missing', ['d']]])
  })

  it('are not offered to a part that is not analog, nor confused with a GPIO expander', () => {
    registerParts([adsPart()], 'downloaded')
    // A relay names the ADC as if it were an expander: neither rule resolves it.
    const relay = node('relay', 'RelayOutput', { in1Pin: { part: 'adc', pin: 0 } })
    expect(unresolvedNodes([adc(), relay], { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['relay'])
  })
})

describe('the sketch', () => {
  it('converts one channel a frame and reads each part from its last level', () => {
    registerParts([adsPart()], 'downloaded')
    const { nodes, edges } = graph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp).toContain('static const uint8_t _adcChannels_adc[2] = { 0, 2 };')
    // +/-4.096 V (PGA bits 1) takes the 3.3 V rail.
    expect(cpp).toContain('_adsStart(0x48, _adcChannels_adc[_adcAt_adc], 1, 7)')
    expect(cpp).toContain('_adcAt_adc = (uint8_t)((_adcAt_adc + 1) % 2);')
    expect(cpp).toContain('_adcLevel_adc(0)')
    expect(cpp).toContain('float _asPin_soil = _adcLevel_adc(2);')
    // No controller ADC is read, so its full-scale constant is not defined.
    expect(cpp).not.toContain('analogRead(')
    expect(cpp).not.toContain('DS_ANALOG_FULL_SCALE')
    expect(cpp.indexOf('  _adcPoll_adc();')).toBeGreaterThan(0)
    expect(cpp.indexOf('  _adcPoll_adc();')).toBeLessThan(cpp.indexOf('_adcLevel_adc(0)', cpp.indexOf('void loop()')))
    expect(cpp.split('static bool _adsStart(').length - 1).toBe(1)
  })

  it('reports counts as a level of the rail, held to 0 to 1', () => {
    const { globals } = adcExpanderEmission({ id: 'x', device: 'ADS1115', address: 0x49, railVolts: 3.3, channels: [3] })
    const text = globals.join('\n')
    // 4.096 V over 32768 counts, over 3.3 V.
    expect(text).toContain('constrain((float)counts * 0.000037879f, 0.0f, 1.0f)')
    expect(text).toContain('_adsRead(0x49, &counts)')
    // One channel never steps on.
    expect(text).not.toContain('% 1')
    // On 5 V: +/-6.144 V (PGA bits 0), 6.144 V over 32768 counts, over 5 V.
    const five = adcExpanderEmission({ id: 'x', device: 'ADS1115', address: 0x49, railVolts: 5, channels: [3] }).globals.join('\n')
    expect(five).toContain('constrain((float)counts * 0.0000375f, 0.0f, 1.0f)')
    expect(five).toContain('_adsStart(0x49, _adcChannels_x[_adcAt_x], 0, ')
  })

  it('carries no ADC code while nothing is wired to one', () => {
    registerParts([adsPart()], 'downloaded')
    const cpp = generateCpp([board(), adc(), node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })], [ledWire])
    expect(cpp).not.toContain('_adc')
    expect(cpp).not.toContain('_ads')
  })
})

describe('validation', () => {
  const ids = (nodes: StudioNode[], edges: StudioEdge[]) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 }).filter((issue) => issue.id.includes('adc-expander') || issue.id.includes('part-pin')).map((issue) => issue.id)

  it('passes sound channels, and names what is wrong with one, once', () => {
    registerParts([adsPart()], 'downloaded')
    const { nodes, edges } = graph()
    expect(ids(nodes, edges)).toEqual([])
    const gone = nodes.filter((entry) => entry.id !== 'adc')
    expect(ids(gone, edges)).toEqual(['knob-adc-expander-missing-pin', 'soil-adc-expander-missing-pin'])
    expect(validateGraph(gone, edges, ESP32).errors.join('\n')).toContain('external ADC that is not on this board')
  })
})

describe('the ADC rail', () => {
  const UNO = 'arduino:avr:uno'
  const uno = () => node('board', 'Board', { profileId: 'arduino-uno-r3-dip' })
  const probe5v = 'test-5v-probe'
  beforeEach(() => {
    PART_CATALOGUE[probe5v] = {
      partId: probe5v, label: 'Test 5 V probe', dimensionsMm: { width: 20, height: 40 },
      analogSensor: {
        unit: '%', supplyVolts: 5, adcRange: { minVolts: 0, maxVolts: 5 },
        curve: [{ volts: 0, value: 0 }, { volts: 5, value: 100 }], outputMin: 0, outputMax: 100,
      },
    }
  })
  afterEach(() => { delete PART_CATALOGUE[probe5v] })
  const rail = (nodes: StudioNode[], fqbn: string) => buildGraphDiagnostics(nodes, [], { selectedFqbn: fqbn })
    .filter((issue) => issue.id.includes('adc-rail') || issue.id.includes('adc-range')).map((issue) => issue.id)

  it('is the part\'s own rail, else the controller\'s, and the sketch, the knob and the facts follow it', () => {
    registerParts([adsPart({ supplyRail: undefined })], 'downloaded')
    const nodes = [
      uno(), adc(), node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
      node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    expect(adcExpanderRailVolts(nodes, nodes[1])).toBe(5)
    expect(adcExpanderRailVolts([board(), adc()], adc())).toBe(3.3)
    const items = buildHardwareManifest(nodes, [], UNO).items
    const adcItem = items.find((entry) => entry.sourceNodeId === 'adc')!
    expect(adcItem.facts).toMatchObject({ supplyVoltage: 5, supply: '5 V, with every part on its inputs' })
    expect(peripheralPowerNet(adcItem)).toBe('v5')
    expect(items.find((entry) => entry.sourceNodeId === 'knob')!.facts.supplyVoltage).toBe(5)
    const cpp = generateCpp(nodes, [edge('knob', 'value', 'fill', 'r'), ledWire])
    expect(cpp).toContain('_adsStart(0x48, _adcChannels_adc[_adcAt_adc], 0, ')
    expect(adcRailIssues(nodes, UNO)).toEqual([])
  })

  it('warns of a rail the I2C lines, a sensor or a joystick\'s other axis does not suit', () => {
    registerParts([adsPart({ supplyRail: 'v5' })], 'downloaded')
    const stick = (yPin: unknown) => node('stick', 'JoystickInput', { xPin: { part: 'adc', pin: 1 }, yPin })
    const nodes = [board(), adc(), node('probe', 'AnalogSensorInput', { partId: probe5v, pin: { part: 'adc', pin: 0 } }), stick(33)]
    // A 5 V probe suits a 5 V ADC, and the board-pin check leaves it to the ADC.
    expect(rail(nodes, ESP32)).toEqual(['adc-adc-rail-logic', 'adc-stick-adc-rail-axes'])
    // Both axes on the ADC are read against one rail.
    expect(rail([...nodes.slice(0, 3), stick({ part: 'adc', pin: 2 })], ESP32)).toEqual(['adc-adc-rail-logic'])
    // On 3.3 V the ADC suits the bus and the other axis, but not the probe.
    resetRegisteredPartsForTests()
    registerParts([adsPart()], 'downloaded')
    expect(rail(nodes, ESP32)).toEqual(['adc-probe-adc-rail-sensor'])
    const sensor = buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32 }).find((issue) => issue.id === 'adc-probe-adc-rail-sensor')!
    expect(sensor).toMatchObject({ severity: 'warning', propertyKey: 'pin' })
    expect(sensor.message).toContain('up to 5 V, but')
  })
})
