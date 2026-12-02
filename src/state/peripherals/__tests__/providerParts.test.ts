// The parts that joined the GPIO expander and the external ADC after the first
// ones: a touch module, an encoder's switch and a joystick, whose switch is
// digital and whose axes are analog, so it can sit on both at once.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { unresolvedNodes } from '../../../build/parts/partResolution'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import { adcChannelIssues, adcChannelRequests, adcChannelUses } from '../adcExpander'
import { expanderPinIssues, expanderPinMasks, expanderPinRequests, expanderPinUses, keypadExpanderId } from '../gpioExpander'
import { gpioExpanderEmission } from '../../../codegen/peripherals/gpioExpanderCpp'

afterEach(() => resetRegisteredPartsForTests())

const MCP = 'test-mcp23017-breakout'
const ADS = 'test-ads1115-breakout'
const ESP32 = 'esp32:esp32:esp32'

const providerPart = (partId: string, partType: string, block: Record<string, unknown>): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
  partTypes: [partType], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  ...block,
}) as unknown as PartManifest
const PCF = 'test-pcf8574-module'
const providers = () => registerParts([
  providerPart(PCF, 'GpioExpander', { gpioExpander: { device: 'PCF8574', i2cAddresses: [0x20, 0x21], defaultI2cAddress: 0x21 } }),
  providerPart(MCP, 'GpioExpander', { gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
  providerPart(ADS, 'AdcExpander', { adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 } }),
], 'downloaded')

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

const gpx = (pin: number) => ({ part: 'gpx', pin })
const adc = (pin: number) => ({ part: 'adc', pin })

/** A touch module, an encoder and a joystick, each with what it can on a provider. */
function graph(over: { touch?: Record<string, unknown>; knob?: Record<string, unknown>; stick?: Record<string, unknown> } = {}) {
  // One LED output for each switch to turn off, so every switch is read.
  const output = (id: string, dataPin: number) => {
    const out = node(id, 'MatrixOutput', { width: 8, height: 8, dataPin })
    out.data.exposedInputs = ['enabled']
    return out
  }
  const nodes = [
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('gpx', 'GpioExpander', { partId: MCP }), node('adc', 'AdcExpander', { partId: ADS }),
    node('touch', 'TouchButtonInput', { pin: gpx(0), ...over.touch }),
    node('knob', 'EncoderInput', { pinA: 25, pinB: 26, pinSW: gpx(1), ...over.knob }),
    node('stick', 'JoystickInput', { xPin: adc(0), yPin: adc(1), swPin: gpx(2), ...over.stick }),
    node('fill', 'SolidColor', {}), output('out', 5), output('out2', 18), output('out3', 19),
  ]
  const edges = [
    edge('touch', 'touched', 'out', 'enabled'), edge('knob', 'level', 'fill', 'r'),
    edge('stick', 'x', 'fill', 'g'), edge('stick', 'y', 'fill', 'b'), edge('fill', 'frame', 'out', 'frame'),
    edge('knob', 'pressed', 'out2', 'enabled'), edge('fill', 'frame', 'out2', 'frame'),
    edge('stick', 'pressed', 'out3', 'enabled'), edge('fill', 'frame', 'out3', 'frame'),
  ]
  return { nodes, edges }
}

describe('what each part may put on a provider', () => {
  it('is its slow digital lines on an expander and its analog lines on an ADC', () => {
    const keys = (nodeType: string, properties: Record<string, unknown> = libraryDefaults(nodeType)) => ({
      digital: expanderPinRequests(nodeType, properties).map((request) => `${request.key}${request.pullUp ? ' pull-up' : ''}`),
      analog: adcChannelRequests(nodeType, properties).map((request) => request.key),
    })
    // A touch module drives its line both ways.
    expect(keys('TouchButtonInput')).toEqual({ digital: ['pin'], analog: [] })
    // The switch only: quadrature stays on the controller.
    expect(keys('EncoderInput')).toEqual({ digital: ['pinSW pull-up'], analog: [] })
    expect(keys('EncoderInput', { ...libraryDefaults('EncoderInput'), pullup: false }).digital).toEqual(['pinSW'])
    expect(keys('JoystickInput')).toEqual({ digital: ['swPin pull-up'], analog: ['xPin', 'yPin'] })
    // Timed parts are offered nothing.
    for (const nodeType of ['IRRemoteInput', 'DistanceInput', 'TemperatureInput']) {
      expect(keys(nodeType), nodeType).toEqual({ digital: [], analog: [] })
    }
  })

  it('leaves a bare touch electrode on the controller', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-touch-foil', label: 'Test foil pad',
      partTypes: ['TouchButtonInput'], categories: [], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 20, height: 20 }, pinLabelsLeftToRight: ['PAD'],
      touchElectrode: { thresholdPercent: 20 },
    } as unknown as PartManifest], 'downloaded')
    expect(expanderPinRequests('TouchButtonInput', { partId: 'test-touch-foil', pin: gpx(0) })).toEqual([])
  })
})

describe('pins and channels', () => {
  it('are found, with the pull-up each switch asks for, and claim no controller pin', () => {
    providers()
    const { nodes } = graph()
    expect(expanderPinUses(nodes).map((use) => `${use.nodeId}.${use.key}=${use.pin}`)).toEqual(['touch.pin=0', 'knob.pinSW=1', 'stick.swPin=2'])
    expect(adcChannelUses(nodes).map((use) => `${use.nodeId}.${use.key}=${use.channel}`)).toEqual(['stick.xPin=0', 'stick.yPin=1'])
    expect(expanderPinIssues(nodes)).toEqual([])
    expect(adcChannelIssues(nodes)).toEqual([])
    // The touch line has no pull-up; both switches do.
    expect(expanderPinMasks(nodes, 'gpx')).toMatchObject({ inputMask: 0b111, pullUpMask: 0b110, outputMask: 0 })
    const claimed = collectPinUses(nodes, ESP32).filter((use) => ['touch', 'knob', 'stick'].includes(use.nodeId)).map((use) => `${use.nodeId}.${use.propertyKey}`)
    expect(claimed).toEqual(['knob.pinA', 'knob.pinB'])
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    // A show or player build reads no provider, and holds all three.
    expect(unresolvedNodes(nodes).map((entry) => entry.node.id).sort()).toEqual(['knob', 'stick', 'touch'])
  })

  it('refuse a line on the wrong kind of provider', () => {
    providers()
    // An axis on the GPIO expander and the switch on the ADC resolve nowhere.
    const { nodes } = graph({ stick: { xPin: gpx(5), swPin: adc(3) } })
    expect(unresolvedNodes(nodes, { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['stick'])
    // Nor do an encoder's quadrature lines on an expander.
    const turned = graph({ knob: { pinA: gpx(6) } })
    expect(unresolvedNodes(turned.nodes, { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['knob'])
  })

  it('share nothing: two parts on one pin or one channel are both named', () => {
    providers()
    const { nodes } = graph({ knob: { pinSW: gpx(0) }, stick: { yPin: adc(0) } })
    expect(expanderPinIssues(nodes).map((issue) => `${issue.id} ${issue.nodeIds.join('+')}`)).toEqual(['shared touch+knob'])
    expect(adcChannelIssues(nodes).map((issue) => `${issue.id} ${issue.nodeIds.join('+')}`)).toEqual(['shared stick+stick'])
  })

  it('pass Graph Health, and the joystick counts as wired in the Build Diagram', () => {
    providers()
    const { nodes, edges } = graph()
    const ids = buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 })
      .filter((issue) => /gpio-expander|adc-expander|part-pin/.test(issue.id)).map((issue) => issue.id)
    expect(ids).toEqual([])
    const item = buildHardwareManifest(nodes, edges, ESP32).items.find((entry) => entry.sourceNodeId === 'stick')
    expect(item?.supported).toBe(true)
    expect(item?.reasons ?? []).toEqual([])
  })
})

describe('the sketch', () => {
  it('reads each line from its provider and sets no controller pin for it', () => {
    providers()
    const { nodes, edges } = graph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('bool n_touch_touched = _gpxRead_gpx(0) == HIGH;')
    expect(cpp).toContain('bool n_knob_pressed = _gpxRead_gpx(1) == LOW;')
    expect(cpp).toMatch(/float n_stick_x = _joyAxis\(_adcLevel_adc\(0\), 0\.\d+f\);/)
    expect(cpp).toMatch(/float n_stick_y = _joyAxis\(_adcLevel_adc\(1\), 0\.\d+f\);/)
    // The encoder's quadrature is still the controller's.
    expect(cpp).toContain('pinMode(25, INPUT_PULLUP);')
    expect(cpp).toContain('digitalRead(25)')
    // Pull-ups for the two switches are the expander's: GPPU for pins 1 and 2.
    expect(cpp).toContain('_mcpWrite16(0x20, 0x0C, 0x0006)')
    expect(cpp).toContain('static const uint8_t _adcChannels_adc[2] = { 0, 1 };')
    // No controller analog read, so no full-scale constant either.
    expect(cpp).not.toContain('analogRead(')
    expect(cpp).not.toContain('DS_ANALOG_FULL_SCALE')
    expect(cpp.match(/static float _joyAxis\(float level, float dead\)/g)).toHaveLength(1)
  })

  it('reads a joystick with one axis on the controller and one on the ADC', () => {
    providers()
    const { nodes, edges } = graph({ stick: { xPin: 34, yPin: adc(1), swPin: 27 } })
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toMatch(/float n_stick_x = _joyAxis\(analogRead\(34\) \/ DS_ANALOG_FULL_SCALE, 0\.\d+f\);/)
    expect(cpp).toMatch(/float n_stick_y = _joyAxis\(_adcLevel_adc\(1\), 0\.\d+f\);/)
    expect(cpp).toContain('#define DS_ANALOG_FULL_SCALE 4095.0f')
    expect(cpp).toContain('pinMode(27, INPUT_PULLUP);')
  })

  it('is unchanged in meaning for parts wholly on the controller', () => {
    const { nodes, edges } = graph({ touch: { pin: 4 }, knob: { pinSW: 27 }, stick: { xPin: 32, yPin: 33, swPin: 14 } })
    const cpp = generateCpp(nodes.filter((entry) => entry.id !== 'gpx' && entry.id !== 'adc'), edges)
    expect(cpp).toContain('pinMode(4, INPUT);')
    expect(cpp).toContain('bool n_touch_touched = digitalRead(4) == HIGH;')
    expect(cpp).toContain('pinMode(27, INPUT_PULLUP);')
    expect(cpp).toContain('bool n_knob_pressed = digitalRead(27) == LOW;')
    expect(cpp).toContain('pinMode(14, INPUT_PULLUP);')
    expect(cpp).toMatch(/_joyAxis\(analogRead\(32\) \/ DS_ANALOG_FULL_SCALE, /)
    expect(cpp).not.toContain('_gpx')
    expect(cpp).not.toContain('_adc')
  })
})

describe('a matrix keypad on a GPIO expander', () => {
  // Rows on pins 0 to 3. Columns on 4 to 7 fill a PCF8574; on an MCP23017 they
  // go to port B (8 to 11), because its pin 7 cannot be an input.
  const lines = (columnsFrom = 8) => Object.fromEntries([
    ...['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin'].map((key, index) => [key, { part: 'gpx', pin: index }]),
    ...['col1Pin', 'col2Pin', 'col3Pin', 'col4Pin'].map((key, index) => [key, { part: 'gpx', pin: columnsFrom + index }]),
  ])
  function keypad(expanderPart: string, properties: Record<string, unknown> = lines(), extra: StudioNode[] = []) {
    const nodes = [
      node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
      node('gpx', 'GpioExpander', { partId: expanderPart }),
      node('pad', 'KeypadInput', properties),
      node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      ...extra,
    ]
    const edges = [edge('pad', 'key', 'fill', 'r'), edge('fill', 'frame', 'out', 'frame')]
    return { nodes, edges }
  }

  it('offers every row and column line, each on a pull-up', () => {
    const requests = expanderPinRequests('KeypadInput', libraryDefaults('KeypadInput'))
    expect(requests.map((request) => request.key)).toEqual(['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin', 'col1Pin', 'col2Pin', 'col3Pin', 'col4Pin'])
    expect(requests.every((request) => request.mode === 'input' && request.pullUp)).toBe(true)
  })

  it('has to be wholly on one expander', () => {
    providers()
    expect(keypadExpanderId(lines())).toBe('gpx')
    expect(keypadExpanderId(libraryDefaults('KeypadInput'))).toBeNull()
    // One line left on the controller.
    const mixed = keypad(MCP, { ...lines(), col4Pin: 4 })
    expect(keypadExpanderId(mixed.nodes[2].data.properties as Record<string, unknown>)).toBeNull()
    expect(expanderPinIssues(mixed.nodes).map((issue) => `${issue.id} ${issue.nodeIds.join()} ${issue.key}`)).toEqual(['split pad row1Pin'])
    expect(unresolvedNodes(mixed.nodes, { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['pad'])
    const titles = buildGraphDiagnostics(mixed.nodes, mixed.edges, { selectedFqbn: ESP32 }).filter((issue) => issue.id.includes('gpio-expander')).map((issue) => issue.title)
    expect(titles).toEqual([expect.stringContaining('has to be wholly on one GPIO expander')])
    // Two expanders is the same fault.
    const two = keypad(MCP, { ...lines(), ...Object.fromEntries(['col1Pin', 'col2Pin', 'col3Pin', 'col4Pin'].map((key, index) => [key, { part: 'gpy', pin: index }])) },
      [node('gpy', 'GpioExpander', { partId: MCP })])
    expect(expanderPinIssues(two.nodes).map((issue) => issue.id)).toEqual(['split'])
    // A column on the MCP23017's pin 7 is refused: idle, a column is an input.
    expect(expanderPinIssues(keypad(MCP, lines(4)).nodes).map((issue) => `${issue.id} ${issue.key}`)).toEqual(['output-only col4Pin'])
    // Whole, it is sound, and claims no controller pin.
    const whole = keypad(MCP)
    expect(expanderPinIssues(whole.nodes)).toEqual([])
    expect(unresolvedNodes(whole.nodes, { expanderPins: true })).toEqual([])
    expect(collectPinUses(whole.nodes, ESP32).filter((use) => use.nodeId === 'pad')).toEqual([])
    expect(buildHardwareManifest(whole.nodes, whole.edges, ESP32).items.find((entry) => entry.sourceNodeId === 'pad')?.supported).toBe(true)
  })

  it('is scanned by the expander on an MCP23017, a column made an output at a time', () => {
    providers()
    const { nodes, edges } = keypad(MCP)
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static int8_t _gpxKeypad_gpx(const uint8_t *rows, const uint8_t *cols, uint8_t rowCount, uint8_t columnCount) {')
    // All eight lines are inputs on pull-ups; nothing is an output at rest.
    expect(cpp).toContain('_mcpWrite16(0x20, 0x0C, 0x0F0F) && _mcpWrite16(0x20, 0x00, 0xFFFF)')
    expect(cpp).toContain('const uint16_t idle = 0xFFFF;')
    expect(cpp).toContain('ok = _mcpWrite16(0x20, 0x00, (uint16_t)(idle & ~(1u << cols[c]))) && _mcpRead16(0x20, 0x12, &port);')
    expect(cpp).toContain('ok = _mcpWrite16(0x20, 0x00, idle) && ok;')
    // The keypad hands over the expander's pin numbers.
    expect(cpp).toContain('_kpRows_pad[4] = {0, 1, 2, 3};')
    expect(cpp).toContain('_kpCols_pad[4] = {8, 9, 10, 11};')
    expect(cpp).toContain('int8_t _kpNow_pad = _gpxKeypad_gpx(_kpRows_pad, _kpCols_pad, 4, 4);')
    // No controller scan, and no controller pin touched for it.
    expect(cpp).not.toContain('_keypadScan')
    expect(cpp).not.toMatch(/pinMode\(\d+, INPUT/)
    expect(cpp.indexOf('static int8_t _gpxKeypad_gpx(')).toBeLessThan(cpp.indexOf('void loop()'))
  })

  it('is scanned on a PCF8574 by writing one column low', () => {
    providers()
    const { nodes, edges } = keypad(PCF, lines(4))
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('const uint8_t idle = (uint8_t)(_gpxOut_gpx | 0xFF);')
    expect(cpp).toContain('ok = _pcfWrite(0x21, (uint8_t)(idle & ~(1u << cols[c]))) && _pcfRead(0x21, &port);')
    expect(cpp).toContain('ok = _pcfWrite(0x21, idle) && ok;')
    expect(cpp).not.toContain('_mcp')
  })

  it('brings the scan routine only to an expander that carries a keypad', () => {
    const plain = gpioExpanderEmission({ id: 'x', device: 'MCP23017', address: 0x20, inputMask: 1, pullUpMask: 1, outputMask: 0, outputRestMask: 0 })
    expect(plain.globals.join('\n')).not.toContain('_gpxKeypad_x')
    providers()
    // A keypad on the controller beside a button on the expander: the controller scan, and no expander scan.
    const { nodes, edges } = keypad(MCP, libraryDefaults('KeypadInput'), [node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 12 } })])
    const out = nodes.find((entry) => entry.id === 'out')!
    out.data.exposedInputs = ['enabled']
    const cpp = generateCpp(nodes, [...edges, edge('touch', 'touched', 'out', 'enabled')])
    expect(cpp).toContain('_keypadScan(_kpRows_pad, _kpCols_pad)')
    expect(cpp).toContain('_gpxRead_gpx(12)')
    expect(cpp).not.toContain('_gpxKeypad_')
  })
})
