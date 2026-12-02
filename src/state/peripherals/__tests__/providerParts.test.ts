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
import { expanderPinIssues, expanderPinMasks, expanderPinRequests, expanderPinUses } from '../gpioExpander'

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
const providers = () => registerParts([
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
    // Timed or scanned parts are offered nothing.
    for (const nodeType of ['KeypadInput', 'IRRemoteInput', 'DistanceInput', 'TemperatureInput']) {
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
