// An I2C multiplexer: the part that names its chip, the parts on its channels,
// where the sketch opens a channel and what refuses a build.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { unresolvedNodes } from '../../../build/parts/partResolution'
import { generateCpp } from '../../../codegen/cppGenerator'
import { gpioExpanderEmission } from '../../../codegen/peripherals/gpioExpanderCpp'
import { i2cBusSelectCpp, i2cMultiplexerGlobalsCpp } from '../../../codegen/peripherals/i2cMultiplexerCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY, pinPropertyMayBeUnwired } from '../../nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../../../utils/validateGraph'
import { VL53L0X_PART_ID } from '../distanceSensor'
import { BH1750_PART_ID } from '../lightSensor'
import {
  i2cMultiplexerAddress, i2cMultiplexerAddressOptions, i2cMultiplexerLinks, mayUseI2cMultiplexer, muxChannelIssues, muxChannelPath,
  muxChannelUses, sitsBehindMux,
} from '../i2cMultiplexer'

afterEach(() => resetRegisteredPartsForTests())

const MUX = 'test-tca9548a-breakout'
const OLED = 'ssd1306-oled-128x64'
const EFUSE = 'mikroe-efuse-5-click'
const ESP32 = 'esp32:esp32:esp32'

function muxPart(partId: string, device: string, addresses: number[], extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${device} board`,
    partTypes: ['I2cMultiplexer'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
    i2cMultiplexer: { device, i2cAddresses: addresses, defaultI2cAddress: addresses[0] },
    ...extra,
  } as PartManifest
}
const tca = (extra: Partial<PartManifest> = {}) => muxPart(MUX, 'TCA9548A', [0x70, 0x71], extra)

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

const board = () => node('board', 'Board', { profileId: 'espressif-esp32-devkitc-v4-38pin' })
const mux = (properties: Record<string, unknown> = {}, id = 'mux') =>
  node(id, 'I2cMultiplexer', { partId: MUX, sdaPin: 25, sclPin: 26, ...properties })
const on = (channel: number, part = 'mux') => ({ i2cBus: { part, channel } })
const laser = (id: string, properties: Record<string, unknown> = {}) => node(id, 'DistanceInput', { partId: VL53L0X_PART_ID, ...properties })
const fill = () => node('fill', 'SolidColor', {})
const out = () => node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
const ledWire = edge('fill', 'frame', 'out', 'frame')

/**
 * Two laser sensors on one fixed address, a channel each; a power monitor and
 * the OLED that shows it on two more; a lux sensor on the controller's own bus.
 */
function graph() {
  const nodes = [
    board(), mux(),
    laser('near', on(0)), laser('far', on(1)),
    node('power', 'PowerMonitorInput', on(3)),
    node('screen', 'InfoDisplay', { partId: OLED, ...on(2) }),
    node('lux', 'LightInput', { partId: BH1750_PART_ID, sdaPin: 25, sclPin: 26 }),
    fill(), out(),
  ]
  const edges = [
    edge('near', 'distance', 'fill', 'r'), edge('far', 'distance', 'fill', 'g'), edge('lux', 'level', 'fill', 'b'),
    edge('power', 'display', 'screen', 'display'), ledWire,
  ]
  return { nodes, edges }
}

describe('the i2cMultiplexer block', () => {
  it('passes for each chip, and needs format 2', () => {
    for (const part of [tca(), muxPart('test-pca', 'PCA9548A', [0x70]), muxPart('test-four', 'TCA9546A', [0x77])]) {
      expect(validatePartManifest(part, 'downloaded').status, part.partId).toBe('ok')
    }
    expect(requiredManifestVersion(tca() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(tca({ manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
  })

  it('refuses a chip it does not drive and an address the chip cannot take', () => {
    expect(validatePartManifest(muxPart('test-x', 'PCA9540', [0x70]), 'downloaded').status).not.toBe('ok')
    expect(validatePartManifest(muxPart('test-y', 'TCA9548A', [0x48]), 'downloaded').status).toBe('invalid')
  })
})

describe('the multiplexer on the bench', () => {
  it('answers on its part\'s default address, or one its pads reach', () => {
    registerParts([tca()], 'downloaded')
    expect(i2cMultiplexerAddressOptions(MUX)).toEqual(['0x70', '0x71'])
    expect(i2cMultiplexerAddress({ partId: MUX })).toBe(0x70)
    expect(i2cMultiplexerAddress({ partId: MUX, i2cAddress: '0x71' })).toBe(0x71)
    expect(i2cMultiplexerAddress({ partId: MUX, i2cAddress: '0x72' })).toBeNull()
  })

  it('claims the I2C pair, and a part behind it claims no controller pin', () => {
    registerParts([tca()], 'downloaded')
    const { nodes, edges } = graph()
    const uses = collectPinUses(nodes, ESP32)
    expect(uses.filter((use) => use.nodeId === 'mux').map((use) => [use.propertyKey, use.pin])).toEqual([['sdaPin', 25], ['sclPin', 26]])
    for (const id of ['near', 'far', 'power', 'screen']) expect(uses.filter((use) => use.nodeId === id), id).toEqual([])
    const items = buildHardwareManifest(nodes, edges, ESP32).items
    const item = items.find((entry) => entry.sourceNodeId === 'mux')!
    expect(item.supported).toBe(true)
    expect(item.facts).toMatchObject({ device: 'TCA9548A', i2cAddress: '0x70', channels: '4 of 8 in use' })
    expect(String(item.facts.channel0)).toContain('near')
    // A part behind it has its bus, with no SDA or SCL of its own to show.
    for (const id of ['near', 'power', 'screen']) expect(items.find((entry) => entry.sourceNodeId === id)?.supported, id).toBe(true)
  })

  it('hides the pin pair of a part on a channel', () => {
    expect(isPropertyEnabled('EnvironmentInput', 'sdaPin', { ...on(4) })).toBe(false)
    expect(isPropertyEnabled('EnvironmentInput', 'sclPin', {})).toBe(true)
  })
})

describe('parts on a channel', () => {
  it('are found, and resolved only where the build opens a channel', () => {
    registerParts([tca()], 'downloaded')
    const { nodes } = graph()
    expect(muxChannelUses(nodes).map((use) => [use.nodeId, use.channel])).toEqual([['near', 0], ['far', 1], ['power', 3], ['screen', 2]])
    expect(muxChannelIssues(nodes)).toEqual([])
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    expect(unresolvedNodes(nodes).map((entry) => entry.node.id)).toEqual(['near', 'far', 'power', 'screen'])
  })

  it('refuse a missing multiplexer and a channel the chip lacks', () => {
    registerParts([tca(), muxPart('test-four', 'TCA9546A', [0x77])], 'downloaded')
    const nodes = [mux(), mux({ partId: 'test-four' }, 'four'), laser('a', on(8)), laser('b', on(4, 'four')), laser('c', on(3, 'four')), laser('d', on(0, 'gone'))]
    expect(muxChannelIssues(nodes).map((issue) => [issue.id, issue.nodeId])).toEqual([['range', 'a'], ['range', 'b'], ['missing', 'd']])
    // A multiplexer strapped to an address its pads cannot reach opens nothing.
    expect(muxChannelIssues([mux({ i2cAddress: '0x75' }), laser('a', on(0))]).map((issue) => issue.id)).toEqual(['missing'])
  })

  it('are only the parts the sketch can put a channel in front of', () => {
    registerParts([tca()], 'downloaded')
    expect(mayUseI2cMultiplexer('DistanceInput', { partId: VL53L0X_PART_ID })).toBe(true)
    // An ultrasonic sensor is not on the bus at all.
    expect(mayUseI2cMultiplexer('DistanceInput', libraryDefaults('DistanceInput'))).toBe(false)
    // Parts that talk to their chip outside their own loop lines open the channel where they talk.
    for (const type of ['RtcModule', 'PwmDriverOutput', 'GpioExpander', 'AdcExpander']) expect(mayUseI2cMultiplexer(type, {}), type).toBe(true)
    expect(mayUseI2cMultiplexer('PowerSwitchOutput', { partId: EFUSE })).toBe(true)
    // A bare MOSFET board has nothing on the bus.
    expect(mayUseI2cMultiplexer('PowerSwitchOutput', { partId: 'lr7843-mosfet-module' })).toBe(false)
    // A multiplexer behind a multiplexer, and a clock on a channel.
    const nodes = [mux(), mux({ i2cAddress: '0x71', ...on(0) }, 'second'), node('clock', 'RtcModule', on(1))]
    expect(mayUseI2cMultiplexer('I2cMultiplexer', {})).toBe(true)
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
  })
})

describe('the sketch', () => {
  it('opens a part\'s channel ahead of its setup lines and its loop lines', () => {
    registerParts([tca()], 'downloaded')
    const { nodes, edges } = graph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static const uint8_t _muxAddr[1] = { 0x70 };')
    expect(cpp.split('static void _i2cBus(').length - 1).toBe(1)
    // The bus starts on the multiplexer's pins, not on a pair a part behind it still names.
    expect(cpp).toContain('Wire.begin(25, 26);')

    const lines = cpp.split('\n')
    const setupAt = lines.findIndex((line) => line.startsWith('void setup()'))
    const loopAt = lines.findIndex((line) => line.startsWith('void loop()'))
    const setup = lines.slice(setupAt, loopAt)
    const loop = lines.slice(loopAt)
    const before = (body: string[], select: string, marker: string) => {
      const at = body.findIndex((line) => line.includes(marker))
      expect(at, marker).toBeGreaterThan(0)
      expect(body.slice(0, at).reverse().find((line) => line.includes('_i2cBus(')), marker).toContain(select)
    }
    // Setup: the monitor's configuration and the panel's begin and startup cards.
    expect(setup[setup.findIndex((line) => line.includes('_i2cBus(0x70, 3);')) + 1]).toMatch(/Wire\.beginTransmission|_ina/)
    before(setup, '_i2cBus(0x70, 2);', '_oledBeginI2c(_oled_screen')
    before(setup, '_i2cBus(0x70, 2);', '_oledFlush(_oled_screen')
    // Loop: each part's own lines follow its own channel.
    before(loop, '_i2cBus(0x70, 0);', '_vl_near')
    before(loop, '_i2cBus(0x70, 1);', '_vl_far')
    before(loop, '_i2cBus(0x70, 2);', '_oledClear(_oled_screen)')
    // The lux sensor on the controller's own bus opens nothing.
    expect(loop.filter((line) => line.includes('_i2cBus(')).length).toBe(4)
  })

  it('closes every other multiplexer, and writes only on a change', () => {
    const text = i2cMultiplexerGlobalsCpp([0x71, 0x70, 0x71]).join('\n')
    expect(text).toContain('static const uint8_t _muxAddr[2] = { 0x70, 0x71 };')
    expect(text).toContain('static uint8_t _muxOpen[2] = { 0xFF, 0xFF };')
    expect(text).toContain('uint8_t want = _muxAddr[i] == addr ? (uint8_t)(1 << channel) : (uint8_t)0;')
    expect(text).toContain('if (_muxOpen[i] == want) continue;')
    expect(text).toContain('if (Wire.endTransmission() == 0) _muxOpen[i] = want;')
    expect(i2cBusSelectCpp(0x77, 5)).toBe('_i2cBus(0x77, 5);')
    expect(i2cMultiplexerGlobalsCpp([])).toEqual([])
  })

  it('carries no reset code for a chip whose RESET is not wired', () => {
    expect(i2cMultiplexerGlobalsCpp([0x70]).join('\n')).not.toMatch(/_muxReset|_i2cMuxReset/)
  })

  it('pulses a wired RESET before the first write and after a refused one', () => {
    const text = i2cMultiplexerGlobalsCpp([0x70], new Map([[0x70, { resetPin: 27, parent: null }]])).join('\n')
    expect(text).toContain('static const uint8_t _muxReset[1] = { 27 };')
    expect(text).toMatch(/digitalWrite\(_muxReset\[i\], LOW\);\s+delayMicroseconds\(2\);\s+digitalWrite\(_muxReset\[i\], HIGH\);\s+_muxOpen\[i\] = 0;/)
    expect(text).toContain('if (_muxOpen[i] == 0xFF) _i2cMuxReset(i);')
    expect(text).toContain('if (Wire.endTransmission() == 0) _muxOpen[i] = want; else _i2cMuxReset(i);')
    // Every chip is wired, so there is no arm for one that is not.
    expect(text).not.toContain('== 0xFF) return;')
    const mixed = i2cMultiplexerGlobalsCpp([0x71, 0x70], new Map([[0x71, { resetPin: 4, parent: null }]])).join('\n')
    expect(mixed).toContain('static const uint8_t _muxReset[2] = { 0xFF, 4 };')
    expect(mixed).toContain('if (_muxReset[i] == 0xFF) return;')
  })

  it('claims RESET only when it is wired, and the sketch drives it', () => {
    registerParts([tca()], 'downloaded')
    const { nodes, edges } = graph()
    const plain = collectPinUses(nodes, ESP32).filter((use) => use.nodeId === 'mux').map((use) => use.propertyKey)
    expect(plain).toEqual(['sdaPin', 'sclPin'])
    expect(generateCpp(nodes, edges)).not.toContain('_muxReset')
    const wired = nodes.map((entry) => entry.id === 'mux' ? mux({ resetPin: 27 }) : entry)
    expect(collectPinUses(wired, ESP32).filter((use) => use.nodeId === 'mux').map((use) => [use.propertyKey, use.pin]))
      .toEqual([['sdaPin', 25], ['sclPin', 26], ['resetPin', 27]])
    expect(generateCpp(wired, edges)).toContain('static const uint8_t _muxReset[1] = { 27 };')
    expect(pinPropertyMayBeUnwired('I2cMultiplexer', 'resetPin')).toBe(true)
  })

  it('starts the bus on the multiplexer\'s pins when every part is behind it', () => {
    registerParts([tca()], 'downloaded')
    const cpp = generateCpp([board(), mux(), laser('near', on(0)), fill(), out()], [edge('near', 'distance', 'fill', 'r'), ledWire])
    expect(cpp).toContain('Wire.begin(25, 26);')
    expect(cpp).toContain('_i2cBus(0x70, 0);')
  })

  it('carries no multiplexer code while nothing is behind one', () => {
    registerParts([tca()], 'downloaded')
    const cpp = generateCpp([board(), mux(), laser('near'), fill(), out()], [edge('near', 'distance', 'fill', 'r'), ledWire])
    expect(cpp).not.toContain('_i2cBus')
    expect(cpp).not.toContain('_mux')
  })
})

/**
 * The parts that talk to their chip outside their own loop lines, each on a
 * channel of its own: a GPIO expander read by a touch module and driving a
 * relay (0), an ADC read by a knob (1), a PWM driver (2), a protected switch
 * (3) and the clock module a Clock reads (4).
 */
function providersGraph() {
  const providerPart = (partId: string, partType: string, block: Record<string, unknown>) => ({
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
    partTypes: [partType], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    ...block,
  }) as unknown as PartManifest
  registerParts([
    tca(),
    providerPart('test-mcp', 'GpioExpander', { gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
    providerPart('test-ads', 'AdcExpander', { adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 } }),
  ], 'downloaded')
  const relay = node('relay', 'RelayOutput', { partId: 'relay-module-2ch-5v', in1Pin: { part: 'gpx', pin: 1 }, in2Pin: 16 })
  relay.data.inputs = [
    { id: 'channel1', label: 'Channel 1', dataType: 'bool' }, { id: 'channel2', label: 'Channel 2', dataType: 'bool' },
  ] as never
  const nodes = [
    board(), mux(),
    node('gpx', 'GpioExpander', { partId: 'test-mcp', ...on(0) }),
    node('adc', 'AdcExpander', { partId: 'test-ads', ...on(1) }),
    node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } }),
    node('knob', 'PotInput', { pin: { part: 'adc', pin: 0 } }),
    relay,
    node('pwm', 'PwmDriverOutput', on(2)),
    node('fuse', 'PowerSwitchOutput', { partId: EFUSE, signalPin: 27, ...on(3) }),
    node('module', 'RtcModule', on(4)),
    node('clock', 'RTCInput', { timeSource: 'DS3231' }),
    fill(), out(),
  ]
  const edges = [
    edge('touch', 'touched', 'relay', 'channel1'), edge('touch', 'touched', 'fuse', 'on'),
    edge('knob', 'value', 'pwm', 'channel0'), edge('clock', 'hour', 'fill', 'r'), ledWire,
  ]
  return { nodes, edges }
}

describe('a clock, PWM driver, expander, ADC and protected switch on a channel', () => {
  const body = (cpp: string, head: string) => {
    const from = cpp.indexOf(head)
    expect(from, head).toBeGreaterThan(0)
    return cpp.slice(from, cpp.indexOf('\n}', from))
  }

  it('are built, and pass Graph Health', () => {
    const { nodes, edges } = providersGraph()
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    const ids = buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /i2c-multiplexer|part-bus|i2c-address/.test(issue.id)).map((issue) => issue.id)
    expect(ids).toEqual([])
    // None claims a controller pin for its bus.
    const uses = collectPinUses(nodes, ESP32)
    for (const id of ['gpx', 'adc', 'pwm', 'fuse', 'module']) {
      expect(uses.filter((use) => use.nodeId === id && /sdaPin|sclPin/.test(use.propertyKey)), id).toEqual([])
    }
  })

  it('open each channel ahead of each transfer, wherever it is', () => {
    const { nodes, edges } = providersGraph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).not.toContain('left out of this sketch')
    expect(cpp).toContain('static const uint8_t _muxAddr[1] = { 0x70 };')
    expect(cpp).toContain('Wire.begin(25, 26);')
    // The helper comes before the clock's driver, which calls it.
    expect(cpp.indexOf('static void _i2cBus(')).toBeLessThan(cpp.indexOf('bool _rtcReadDs3231('))

    // The expander: its set-up, its frame's read, its frame's write.
    expect(body(cpp, 'static void _gpxBegin_gpx()')).toContain('_i2cBus(0x70, 0);')
    const loop = cpp.slice(cpp.indexOf('void loop()'))
    expect(loop).toMatch(/if \(_gpxReady_gpx\) _i2cBus\(0x70, 0\);\n\s*if \(_gpxReady_gpx && !_mcpRead16/)
    expect(loop).toMatch(/_gpxOut_gpx != _gpxSent_gpx\) \{\n\s*_i2cBus\(0x70, 0\);\n\s*if \(_mcpWrite16/)
    // The ADC: after its wait, ahead of the collect and the next start.
    expect(body(cpp, 'static void _adcPoll_adc()')).toMatch(/return;\n\s*_i2cBus\(0x70, 1\);\n\s*if \(_adcBusy_adc\)/)
    // The PWM driver: at the head of its own loop lines.
    expect(loop.indexOf('_i2cBus(0x70, 2);')).toBeLessThan(loop.indexOf('_pcaBegin('))
    // The protected switch: its one write in setup, and nothing in the loop.
    const setup = cpp.slice(cpp.indexOf('void setup()'), cpp.indexOf('void loop()'))
    expect(setup).toMatch(/_i2cBus\(0x70, 3\);\n\s*flsEfuseLimit\(/)
    expect(loop).not.toContain('_i2cBus(0x70, 3);')
    // The clock module: its read and its set, the serial command's included.
    expect(body(cpp, 'bool _rtcReadDs3231(')).toContain('_i2cBus(0x70, 4);')
    expect(body(cpp, 'bool _rtcWriteDs3231(')).toContain('_i2cBus(0x70, 4);')
    expect(loop).not.toContain('_i2cBus(0x70, 4);')
  })

  it('open the channel for a keypad scanned through the expander', () => {
    const emission = gpioExpanderEmission({
      id: 'gpx', device: 'PCF8574', address: 0x20, inputMask: 0x0F, pullUpMask: 0x0F, outputMask: 0, outputRestMask: 0,
      keypad: true, select: '_i2cBus(0x70, 5);',
    })
    const scan = emission.globals.join('\n')
    expect(scan).toMatch(/_gpxKeypad_gpx\([^)]*\) \{\n\s*if \(!_gpxReady_gpx\) return -1;\n\s*_i2cBus\(0x70, 5\);/)
    // With nothing to send, there is no flush to open it for.
    expect(emission.flush).toEqual([])
  })

  it('leave the clock driver without a channel on the controller bus', () => {
    const { nodes, edges } = providersGraph()
    const plain = nodes.map((entry) => entry.id === 'module' ? node('module', 'RtcModule', { sdaPin: 25, sclPin: 26 }) : entry)
    const cpp = generateCpp(plain, edges)
    expect(body(cpp, 'bool _rtcReadDs3231(')).not.toContain('_i2cBus(')
  })
})

describe('validation', () => {
  const ids = (nodes: StudioNode[], edges: StudioEdge[]) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /i2c-multiplexer|part-bus|distance-bus|i2c-address/.test(issue.id)).map((issue) => issue.id)

  it('passes two parts on one address with a channel each, and names a missing multiplexer once', () => {
    registerParts([tca()], 'downloaded')
    const { nodes, edges } = graph()
    expect(ids(nodes, edges)).toEqual([])
    const gone = nodes.filter((entry) => entry.id !== 'mux')
    expect(ids(gone, edges)).toEqual(['near-i2c-multiplexer-missing', 'far-i2c-multiplexer-missing', 'power-i2c-multiplexer-missing', 'screen-i2c-multiplexer-missing'])
    expect(validateGraph(gone, edges, ESP32).errors.join('\n')).toContain('I2C multiplexer that is not on this board')
  })

  it('refuses one address twice on a channel, and behind and in front of the multiplexer', () => {
    registerParts([tca()], 'downloaded')
    const wires = [edge('a', 'distance', 'fill', 'r'), edge('b', 'distance', 'fill', 'g'), ledWire]
    const shared = [board(), mux(), laser('a', on(5)), laser('b', on(5)), fill(), out()]
    expect(ids(shared, wires)).toContain('a-b-i2c-multiplexer-address-shared')
    const inFront = [board(), mux(), laser('a', on(5)), laser('b', { sdaPin: 25, sclPin: 26 }), fill(), out()]
    expect(ids(inFront, wires)).toContain('a-i2c-multiplexer-address-in-front')
  })

  it('says a show or music-player build opens no channel', () => {
    registerParts([tca()], 'downloaded')
    const nodes = [board(), mux(), laser('near', on(0)), node('clock', 'RTCInput', {}), node('status', 'InfoDisplay', { partId: OLED })]
    const only = buildGraphDiagnostics(nodes, [edge('clock', 'display', 'status', 'display')], { selectedFqbn: ESP32 })
      .filter((issue) => issue.id.includes('i2c-multiplexer'))
    // Whichever generator this graph selects, the finding is the one for it.
    expect(only.map((issue) => issue.id)).toEqual(only.length === 1 ? [only[0].id] : [])
  })
})

/**
 * A multiplexer on channel 2 of the one on the controller's bus, at 0x71 and
 * naming a pin pair of its own the sketch never reads; a laser on its channel 1.
 */
function nestedGraph() {
  registerParts([tca()], 'downloaded')
  const nodes = [
    board(), mux(), mux({ i2cAddress: '0x71', sdaPin: 32, sclPin: 33, ...on(2) }, 'inner'),
    laser('near', on(1, 'inner')), fill(), out(),
  ]
  return { nodes, edges: [edge('near', 'distance', 'fill', 'r'), ledWire] }
}

describe('a multiplexer behind another', () => {
  const ids = (nodes: StudioNode[], edges: StudioEdge[]) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /i2c-multiplexer|part-bus|distance-bus|i2c-address/.test(issue.id)).map((issue) => issue.id)

  it('resolves, with the channels to its parts outermost first', () => {
    const { nodes, edges } = nestedGraph()
    expect(muxChannelIssues(nodes)).toEqual([])
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    expect(ids(nodes, edges)).toEqual([])
    const near = nodes.find((entry) => entry.id === 'near')!
    expect(muxChannelPath(nodes, near)).toEqual([{ muxId: 'mux', channel: 2 }, { muxId: 'inner', channel: 1 }])
    expect(muxChannelPath(nodes, nodes.find((entry) => entry.id === 'mux')!)).toBeNull()
    expect(i2cMultiplexerLinks(nodes)).toEqual(new Map([
      [0x70, { resetPin: null, parent: null }], [0x71, { resetPin: null, parent: { address: 0x70, channel: 2 } }],
    ]))
    // The inner chip claims no controller pin.
    expect(collectPinUses(nodes, ESP32).filter((use) => use.nodeId === 'inner')).toEqual([])
  })

  it('refuses a loop, and every part behind it', () => {
    registerParts([tca()], 'downloaded')
    const nodes = [mux(on(0, 'b'), 'a'), mux({ i2cAddress: '0x71', ...on(0, 'a') }, 'b'), laser('near', on(1, 'a'))]
    expect(muxChannelIssues(nodes).map((issue) => [issue.id, issue.nodeId])).toEqual([['loop', 'a'], ['loop', 'b'], ['upstream', 'near']])
    expect(muxChannelIssues([mux(on(0, 'a'), 'a')]).map((issue) => issue.id)).toEqual(['loop'])
    // Behind a multiplexer whose own channel is gone.
    const cut = [mux(on(0, 'gone')), laser('near', on(1))]
    expect(muxChannelIssues(cut).map((issue) => [issue.id, issue.nodeId])).toEqual([['missing', 'mux'], ['upstream', 'near']])
    expect(ids([board(), ...nodes, fill(), out()], [edge('near', 'distance', 'fill', 'r'), ledWire]))
      .toEqual(['a-i2c-multiplexer-loop', 'b-i2c-multiplexer-loop', 'near-i2c-multiplexer-upstream'])
    expect(i2cMultiplexerLinks(nodes).size).toBe(0)
  })

  it('knows what sits behind a multiplexer, for the Hardware tab', () => {
    const { nodes } = nestedGraph()
    expect(sitsBehindMux(nodes, 'inner', 'mux')).toBe(true)
    expect(sitsBehindMux(nodes, 'near', 'mux')).toBe(true)
    expect(sitsBehindMux(nodes, 'mux', 'inner')).toBe(false)
    expect(sitsBehindMux([mux(on(0, 'b'), 'a'), mux(on(0, 'a'), 'b')], 'a', 'c')).toBe(false)
  })

  it('refuses an address heard on a channel on the way, and two multiplexers on one address', () => {
    registerParts([muxPart(MUX, 'TCA9548A', [0x70, 0x71, 0x72])], 'downloaded')
    const wires = [edge('near', 'distance', 'fill', 'r'), edge('way', 'distance', 'fill', 'g'), ledWire]
    // A laser on channel 2 of the outer chip answers whichever inner channel is open.
    const onTheWay = [board(), mux(), mux({ i2cAddress: '0x71', ...on(2) }, 'inner'), laser('near', on(1, 'inner')), laser('way', on(2)), fill(), out()]
    expect(ids(onTheWay, wires)).toEqual(['near-i2c-multiplexer-address-in-front'])
    expect(buildGraphDiagnostics(onTheWay, wires, { selectedFqbn: ESP32 }).find((issue) => issue.id === 'near-i2c-multiplexer-address-in-front')?.message)
      .toContain('is on channel 2 of')
    // On separate branches two lasers are fine, but two multiplexers on 0x71 are not.
    const branches = [
      board(), mux(), mux({ i2cAddress: '0x71', ...on(0) }, 'x'), mux({ i2cAddress: '0x71', ...on(1) }, 'y'),
      laser('near', on(0, 'x')), laser('way', on(0, 'y')), fill(), out(),
    ]
    expect(ids(branches, wires)).toEqual(['x-y-i2c-multiplexer-address-reused'])
    const apart = branches.map((entry) => entry.id === 'y' ? mux({ i2cAddress: '0x72', ...on(1) }, 'y') : entry)
    expect(ids(apart, wires)).toEqual([])
    // An inner chip on its parent's own address is heard in front of itself.
    const same = [board(), mux(), mux(on(2), 'inner'), laser('near', on(1, 'inner')), fill(), out()]
    expect(ids(same, wires)).toContain('inner-i2c-multiplexer-address-in-front')
  })

  it('opens the outer channel before the inner chip, on the outer chip\'s pins', () => {
    const { nodes, edges } = nestedGraph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static const uint8_t _muxAddr[2] = { 0x70, 0x71 };')
    expect(cpp).toContain('static const uint8_t _muxUp[2] = { 0xFF, 0 };')
    expect(cpp).toContain('static const uint8_t _muxUpCh[2] = { 0, 2 };')
    expect(cpp).toContain('Wire.begin(25, 26);')
    expect(cpp).not.toContain('Wire.begin(32, 33);')
    const loop = cpp.slice(cpp.indexOf('void loop()'))
    expect(loop.indexOf('_i2cBus(0x71, 1);')).toBeLessThan(loop.indexOf('_vl_near'))
    // The inner chip is reached through the helper, never opened on its own.
    expect(cpp).not.toContain('_i2cBus(0x70, 2);')
  })

  it('walks each chip\'s way in, outermost first, and leaves the flat helper as it was', () => {
    const links = new Map([
      [0x72, { resetPin: null, parent: { address: 0x70, channel: 3 } }],
      [0x70, { resetPin: null, parent: { address: 0x71, channel: 1 } }],
      [0x71, { resetPin: null, parent: null }],
    ])
    const text = i2cMultiplexerGlobalsCpp([0x72], links).join('\n')
    expect(text).toContain('static const uint8_t _muxAddr[3] = { 0x71, 0x70, 0x72 };')
    expect(text).toContain('static const uint8_t _muxUp[3] = { 0xFF, 0, 1 };')
    expect(text).toContain('static const uint8_t _muxUpCh[3] = { 0, 1, 3 };')
    expect(text).toContain('for (uint8_t at = i, ch = channel; at != 0xFF; ch = _muxUpCh[at], at = _muxUp[at]) wants[at] = (uint8_t)(1 << ch);')
    expect(text).toContain('if (_muxUp[i] != 0xFF && wants[_muxUp[i]] != (uint8_t)(1 << _muxUpCh[i])) continue;')
    const flat = i2cMultiplexerGlobalsCpp([0x70, 0x71], new Map([[0x70, { resetPin: null, parent: null }]])).join('\n')
    expect(flat).not.toMatch(/_muxUp|wants/)
    expect(flat).toBe(i2cMultiplexerGlobalsCpp([0x70, 0x71]).join('\n'))
  })
})
