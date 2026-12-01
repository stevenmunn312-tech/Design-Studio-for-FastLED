// A GPIO expander on the I2C bus: the part that names its chip, the pins other
// parts take on it, what the sketch reads and writes, and what refuses a build.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { GPIO_EXPANDER_CHIPS } from '../../../build/parts/manifest/gpioExpanderBlock'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { unresolvedNodes } from '../../../build/parts/partResolution'
import { isPinAppOwned, retargetHardwarePins } from '../../../build/pins/pinRetarget'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { buttonBankHandle, buttonBankOutputs, buttonBoardPin, normalizeButtonBankEntries } from '../../player/buttonBank'
import { generateCpp } from '../../../codegen/cppGenerator'
import { gpioExpanderEmission } from '../../../codegen/peripherals/gpioExpanderCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../../../utils/validateGraph'
import { TEST_REED_ID, registerSensorFixtures, unregisterSensorFixtures } from './sensorFixtures'
import { PART_CATALOGUE } from '../../../build/parts/partCatalogue'
import {
  expanderPinIssues, expanderPinMasks, expanderPinUses, gpioExpanderAddress, gpioExpanderAddressOptions,
} from '../gpioExpander'

beforeEach(() => registerSensorFixtures())
afterEach(() => { unregisterSensorFixtures(); resetRegisteredPartsForTests() })

const MCP = 'test-mcp23017-breakout'
const PCF = 'test-pcf8574-module'
const ESP32 = 'esp32:esp32:esp32'

function expanderPart(partId: string, device: string, addresses: number[], extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${device} board`,
    partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    gpioExpander: { device, i2cAddresses: addresses, defaultI2cAddress: addresses[0] },
    ...extra,
  } as PartManifest
}

const mcpPart = (extra: Partial<PartManifest> = {}) => expanderPart(MCP, 'MCP23017', [0x20, 0x21, 0x27], extra)
const pcfPart = () => expanderPart(PCF, 'PCF8574', [0x20, 0x21])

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

// The test reed switch: active low, on the pin's own pull-up, held 20 ms.
const pulledUpSensor = () => TEST_REED_ID

const board = () => node('board', 'Board', { profileId: 'esp32-devkit-v1' })
const mcp = (properties: Record<string, unknown> = {}) => node('gpx', 'GpioExpander', { partId: MCP, ...properties })
const pcf = (properties: Record<string, unknown> = {}) => node('gpx', 'GpioExpander', { partId: PCF, ...properties })
const led = () => {
  const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  out.data.exposedInputs = ['enabled']
  return [node('fill', 'SolidColor', {}), out]
}
const ledWire = edge('fill', 'frame', 'out', 'frame')

/** A sensor on expander pin 3 switching the LEDs, and a relay on pins 8 and 9 switched by it. */
function graph(expander: StudioNode, relayPart = 'relay-module-2ch-5v') {
  const nodes = [
    board(), expander,
    node('door', 'DigitalSensorInput', { partId: pulledUpSensor(), pin: { part: 'gpx', pin: 3 } }),
    node('relay', 'RelayOutput', { partId: relayPart, in1Pin: { part: 'gpx', pin: 1 }, in2Pin: 16 }),
    ...led(),
  ]
  nodes.find((entry) => entry.id === 'relay')!.data.inputs = [
    { id: 'channel1', label: 'Channel 1', dataType: 'bool' }, { id: 'channel2', label: 'Channel 2', dataType: 'bool' },
  ] as never
  const edges = [edge('door', 'active', 'out', 'enabled'), edge('door', 'active', 'relay', 'channel1'), ledWire]
  return { nodes, edges }
}

describe('the gpioExpander block', () => {
  it('passes for each chip, and needs format 2', () => {
    for (const part of [mcpPart(), pcfPart(), expanderPart('test-pcf8574a', 'PCF8574A', [0x38])]) {
      expect(validatePartManifest(part, 'downloaded').status, part.partId).toBe('ok')
    }
    expect(requiredManifestVersion(mcpPart() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(mcpPart({ manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
  })

  it('refuses a chip it does not drive and an address the chip cannot take', () => {
    expect(validatePartManifest(expanderPart('test-x', 'MCP23S17', [0x20]), 'downloaded').status).not.toBe('ok')
    expect(validatePartManifest(expanderPart('test-y', 'PCF8574', [0x38]), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(expanderPart('test-z', 'PCF8574A', [0x20]), 'downloaded').status).toBe('invalid')
  })

  it('knows what each chip\'s pins can do', () => {
    expect(GPIO_EXPANDER_CHIPS.MCP23017.pinLabels).toHaveLength(16)
    expect(GPIO_EXPANDER_CHIPS.MCP23017.pinLabels[8]).toBe('GPB0')
    expect(GPIO_EXPANDER_CHIPS.MCP23017.outputOnly).toEqual([7, 15])
    expect(GPIO_EXPANDER_CHIPS.PCF8574.drivesHigh).toBe(false)
  })
})

describe('the expander on the bench', () => {
  it('answers on its part\'s default address, or one its straps reach', () => {
    registerParts([mcpPart()], 'downloaded')
    expect(gpioExpanderAddressOptions(MCP)).toEqual(['0x20', '0x21', '0x27'])
    expect(gpioExpanderAddress({ partId: MCP })).toBe(0x20)
    expect(gpioExpanderAddress({ partId: MCP, i2cAddress: '0x27' })).toBe(0x27)
    expect(gpioExpanderAddress({ partId: MCP, i2cAddress: '0x22' })).toBeNull()
  })

  it('claims the I2C pair and nothing else, and lists the parts on its pins', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes } = graph(mcp())
    const uses = collectPinUses(nodes, ESP32)
    expect(uses.filter((use) => use.nodeId === 'gpx').map((use) => use.propertyKey)).toEqual(['sdaPin', 'sclPin'])
    // A pin on the expander is no controller GPIO; the relay's other channel still is.
    expect(uses.filter((use) => use.nodeId === 'door')).toEqual([])
    expect(uses.filter((use) => use.nodeId === 'relay').map((use) => use.propertyKey)).toEqual(['in2Pin'])
    const manifest = buildHardwareManifest(nodes, [], ESP32)
    const item = manifest.items.find((entry) => entry.sourceNodeId === 'gpx')!
    expect(item.supported).toBe(true)
    expect(item.facts).toMatchObject({ device: 'MCP23017', i2cAddress: '0x20', pins: '2 of 16 in use' })
    expect(String(item.facts.pin3)).toContain('GPA3')
    expect(manifest.items.find((entry) => entry.sourceNodeId === 'relay')!.supported).toBe(true)
  })

  it('keeps a pin on an expander through a board change', () => {
    expect(isPinAppOwned('RelayOutput', { in1Pin: { part: 'gpx', pin: 1 }, assignedBoard: 'uno' }, 'in1Pin', 'esp32')).toBe(false)
  })
})

describe('pins on an expander', () => {
  it('are found with what each part asks of them', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes } = graph(mcp())
    expect(expanderPinUses(nodes).map((use) => [use.nodeId, use.key, use.pin, use.mode, use.pullUp, use.restHigh])).toEqual([
      ['door', 'pin', 3, 'input', true, false],
      // An active-low relay rests high, off.
      ['relay', 'in1Pin', 1, 'output', false, true],
    ])
    expect(expanderPinMasks(nodes, 'gpx')).toEqual({ inputMask: 0x08, pullUpMask: 0x08, outputMask: 0x02, outputRestMask: 0x02 })
    expect(expanderPinIssues(nodes)).toEqual([])
  })

  it('refuse a missing expander, a pin the chip lacks, an input on an output-only pin and a shared pin', () => {
    registerParts([mcpPart()], 'downloaded')
    const sensor = (id: string, pin: number, part = 'gpx') =>
      node(id, 'DigitalSensorInput', { partId: pulledUpSensor(), pin: { part, pin } })
    const issues = expanderPinIssues([
      mcp(), sensor('a', 2), sensor('b', 2), sensor('c', 16), sensor('d', 7), sensor('e', 0, 'gone'),
    ])
    expect(issues.map((issue) => [issue.id, issue.nodeIds])).toEqual([
      ['shared', ['a', 'b']], ['range', ['c']], ['output-only', ['d']], ['missing', ['e']],
    ])
  })

  it('refuse a relay that switches on a high level on a port that only sinks', () => {
    registerParts([pcfPart()], 'downloaded')
    const activeHigh = Object.values(PART_CATALOGUE).find((entry) => entry.relay?.trigger === 'active-high')
    if (!activeHigh) return
    const nodes = [pcf(), node('ssr', 'RelayOutput', { partId: activeHigh.partId, in1Pin: { part: 'gpx', pin: 0 } })]
    expect(expanderPinIssues(nodes).map((issue) => issue.id)).toEqual(['sink-only'])
  })

  it('are resolved only where the build reads an expander and the pin is sound', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes } = graph(mcp())
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    // A show or player build, and every earlier caller, holds the parts as before.
    expect(unresolvedNodes(nodes).map((entry) => entry.node.id)).toEqual(['door', 'relay'])
    // A part an expander cannot carry stays held: LED data is timed.
    const output = node('strip', 'MatrixOutput', { dataPin: { part: 'gpx', pin: 4 } })
    expect(unresolvedNodes([mcp(), output], { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['strip'])
    const gone = nodes.filter((entry) => entry.id !== 'gpx')
    expect(unresolvedNodes(gone, { expanderPins: true }).map((entry) => entry.node.id)).toEqual(['door', 'relay'])
  })
})

describe('the sketch', () => {
  it('reads an MCP23017 once before the graph and writes it once after', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes, edges } = graph(mcp({ i2cAddress: '0x21' }))
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('#include <Wire.h>')
    // The latch at rest, the sensor's pull-up, then pin 1 alone an output.
    expect(cpp).toContain('_gpxReady_gpx = _mcpWrite16(0x21, 0x14, _gpxOut_gpx) && _mcpWrite16(0x21, 0x0C, 0x0008) && _mcpWrite16(0x21, 0x00, 0xFFFD);')
    expect(cpp).toContain('static uint16_t _gpxOut_gpx = 0x0002;')
    expect(cpp).toContain('static uint16_t _gpxIn_gpx = 0x0008;')
    expect(cpp).toContain('_gpxRead_gpx(3) == LOW')
    expect(cpp).toContain('_gpxWrite_gpx(1, ')
    expect(cpp).toContain('_mcpRead16(0x21, 0x12, &_gpxIn_gpx)')
    // The relay's other channel is still a controller pin.
    expect(cpp).toContain('pinMode(16, OUTPUT);')
    expect(cpp).not.toMatch(/pinMode\(\s*-?\d+,\s*INPUT_PULLUP\)/)
    const poll = cpp.indexOf('  _gpxBegin_gpx();'), read = cpp.indexOf('_gpxRead_gpx(3)'), flush = cpp.lastIndexOf('_gpxSent_gpx = _gpxOut_gpx; else')
    expect(poll).toBeGreaterThan(0)
    expect(read).toBeGreaterThan(poll)
    expect(flush).toBeGreaterThan(cpp.indexOf('_gpxWrite_gpx(1, '))
    expect(cpp.split('static bool _mcpWrite16(').length - 1).toBe(1)
  })

  it('drives a PCF8574 as one byte, with every input written high', () => {
    registerParts([pcfPart()], 'downloaded')
    const { nodes, edges } = graph(pcf())
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static uint8_t _gpxOut_gpx = 0x02;')
    expect(cpp).toContain('_pcfWrite(0x20, (uint8_t)(_gpxOut_gpx | 0xFD))')
    expect(cpp).toContain('_pcfRead(0x20, &_gpxIn_gpx)')
    expect(cpp).not.toContain('_mcpWrite16')
  })

  it('carries no expander code while nothing is wired to one', () => {
    registerParts([mcpPart()], 'downloaded')
    const cpp = generateCpp([board(), mcp(), ...led()], [ledWire])
    expect(cpp).not.toContain('_gpx')
    expect(cpp).not.toContain('_mcp')
  })

  it('emits only the half an expander uses', () => {
    const inputs = gpioExpanderEmission({ id: 'x', device: 'MCP23017', address: 0x20, inputMask: 1, pullUpMask: 1, outputMask: 0, outputRestMask: 0 })
    expect(inputs.globals.join('\n')).not.toContain('_gpxWrite_x')
    expect(inputs.flush).toEqual([])
    const outputs = gpioExpanderEmission({ id: 'x', device: 'MCP23017', address: 0x20, inputMask: 0, pullUpMask: 0, outputMask: 1, outputRestMask: 1 })
    expect(outputs.globals.join('\n')).not.toContain('_gpxRead_x')
    expect(outputs.helpers.join('\n')).not.toContain('_mcpRead16')
    expect(outputs.poll).toEqual(['  _gpxBegin_x();'])
    // Whole blocks, so two expanders of one chip share each helper once.
    expect(inputs.helpers).toHaveLength(2)
  })
})

describe('validation', () => {
  const ids = (nodes: StudioNode[], edges: StudioEdge[]) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn: ESP32 }).filter((issue) => issue.id.includes('gpio-expander') || issue.id.includes('part-pin')).map((issue) => issue.id)

  it('passes sound pins on an expander', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes, edges } = graph(mcp())
    expect(ids(nodes, edges)).toEqual([])
    expect(validateGraph(nodes, edges, ESP32).errors.join('\n')).not.toContain('expander')
  })

  it('names what is wrong with a pin, once', () => {
    registerParts([mcpPart()], 'downloaded')
    const { nodes, edges } = graph(mcp())
    const gone = nodes.filter((entry) => entry.id !== 'gpx')
    expect(ids(gone, edges)).toEqual(['door-gpio-expander-missing-pin', 'relay-gpio-expander-missing-in1Pin'])
    expect(validateGraph(gone, edges, ESP32).errors.join('\n')).toContain('GPIO expander that is not on this board')
  })

  it('still reports a pin on another part that no expander rule covers', () => {
    registerParts([mcpPart()], 'downloaded')
    const strip = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: { part: 'gpx', pin: 4 } })
    expect(ids([board(), mcp(), node('fill', 'SolidColor', {}), strip], [ledWire])).toEqual(['out-part-pin-dataPin'])
  })
})

describe('button rows on an expander', () => {
  const rows = () => [
    { id: 'up', label: 'Up', pin: { part: 'gpx', pin: 0 }, pullup: true },
    { id: 'down', label: 'Down', pin: 4, pullup: true },
    { id: 'ok', label: 'OK', pin: { part: 'gpx', pin: 9 }, pullup: true },
  ]
  const bank = (buttons: unknown[] = rows()) => {
    const entries = normalizeButtonBankEntries(buttons)
    const made = node('bank', 'ButtonBank', { buttons })
    made.data.outputs = buttonBankOutputs(entries) as never
    return made
  }
  const handle = (id: string) => buttonBankHandle(id)

  it('keep the pin exactly as saved through normalising', () => {
    const entries = normalizeButtonBankEntries(rows())
    expect(entries.map((entry) => entry.pin)).toEqual([{ part: 'gpx', pin: 0 }, 4, { part: 'gpx', pin: 9 }])
    expect(entries.map(buttonBoardPin)).toEqual([-1, 4, -1])
    // Normalising what was normalised changes nothing, so an edit to one row keeps the others.
    expect(normalizeButtonBankEntries(entries)).toEqual(entries)
  })

  it('claim only the controller pins they use', () => {
    registerParts([mcpPart()], 'downloaded')
    const uses = collectPinUses([board(), mcp(), bank()], ESP32).filter((use) => use.nodeId === 'bank')
    expect(uses.map((use) => [use.propertyKey, use.pin])).toEqual([['buttons.down.pin', 4]])
  })

  it('are found by their place in the list, with the pull-up each asks for', () => {
    registerParts([mcpPart()], 'downloaded')
    const nodes = [board(), mcp(), bank()]
    expect(expanderPinUses(nodes).map((use) => [use.key, use.pin, use.mode, use.pullUp, use.label])).toEqual([
      ['buttons[0].pin', 0, 'input', true, 'Up'], ['buttons[2].pin', 9, 'input', true, 'OK'],
    ])
    expect(unresolvedNodes(nodes, { expanderPins: true })).toEqual([])
    expect(unresolvedNodes(nodes).map((entry) => entry.node.id)).toEqual(['bank'])
  })

  it('share a pin with nothing, another row included', () => {
    registerParts([mcpPart()], 'downloaded')
    const doubled = [...rows().slice(0, 2), { id: 'ok', label: 'OK', pin: { part: 'gpx', pin: 0 }, pullup: true }]
    expect(expanderPinIssues([mcp(), bank(doubled)]).map((issue) => [issue.id, issue.key])).toEqual([['shared', 'buttons[2].pin']])
  })

  it('stay on the expander through a board change', () => {
    registerParts([mcpPart()], 'downloaded')
    const profile = boardProfileById('esp32-s3-devkitc-1')!
    const moved = retargetHardwarePins([board(), mcp(), bank()], profile, 'esp32:esp32:esp32s3', 'esp32-devkit-v1')
    const after = normalizeButtonBankEntries(moved.nodes.find((entry) => entry.id === 'bank')!.data.properties.buttons)
    expect(after[0].pin).toEqual({ part: 'gpx', pin: 0 })
    expect(after[2].pin).toEqual({ part: 'gpx', pin: 9 })
    expect(typeof after[1].pin).toBe('number')
  })

  it('are read through the expander in the sketch, beside a row on a GPIO', () => {
    registerParts([mcpPart()], 'downloaded')
    const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
    out.data.exposedInputs = ['enabled']
    const nodes = [board(), mcp(), bank(), node('any', 'Logic', {}), node('both', 'Logic', {}), node('fill', 'SolidColor', {}), out]
    const cpp = generateCpp(nodes, [
      edge('bank', handle('up'), 'any', 'a'), edge('bank', handle('down'), 'any', 'b'),
      edge('any', 'result', 'both', 'a'), edge('bank', handle('ok'), 'both', 'b'),
      edge('both', 'result', 'out', 'enabled'), ledWire,
    ])
    expect(cpp).toContain('_gpxRead_gpx(0) == LOW')
    expect(cpp).toContain('_gpxRead_gpx(9) == LOW')
    expect(cpp).toContain('digitalRead(4) == LOW')
    expect(cpp).toContain('pinMode(4, INPUT_PULLUP);')
    // Pins 0 and 9 are inputs with their pull-ups on; nothing is driven.
    expect(cpp).toContain('_mcpWrite16(0x20, 0x0C, 0x0201) && _mcpWrite16(0x20, 0x00, 0xFFFF)')
    expect(cpp).not.toContain('_gpxWrite_gpx')
  })

  it('leave an unwired row out of the expander\'s setup', () => {
    registerParts([mcpPart()], 'downloaded')
    const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
    out.data.exposedInputs = ['enabled']
    const cpp = generateCpp([board(), mcp(), bank(), node('fill', 'SolidColor', {}), out],
      [edge('bank', handle('up'), 'out', 'enabled'), ledWire])
    expect(cpp).toContain('_gpxRead_gpx(0) == LOW')
  })

  it('pass Graph Health in an ordinary sketch', () => {
    registerParts([mcpPart()], 'downloaded')
    const nodes = [board(), mcp(), bank(), ...led()]
    expect(buildGraphDiagnostics(nodes, [ledWire], { selectedFqbn: ESP32 }).filter((issue) => issue.id.includes('gpio-expander'))).toEqual([])
  })
})
