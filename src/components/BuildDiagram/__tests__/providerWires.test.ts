// Wires between two parts on the Build Diagram: a part's line to the GPIO
// expander pin or the ADC channel that carries it.
import { afterEach, describe, expect, it } from 'vitest'
import { buildConnectionRows } from '../../../build/buildExports'
import { boardPinLabelForUse, buildHardwareManifest, type HardwareManifestItem } from '../../../build/hardwareManifest'
import { selectedPhysicalBoardProfile } from '../../../build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../build/buildProfile'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { calculateElectricalPlan } from '../../../build/power/electricalPlan'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import {
  itemLayouts, peripheralPadLabel, peripheralSignalPadIndex, PERIPHERAL_LANE_SPACING, PROVIDER_CORRIDOR_SPACING,
  PROVIDER_CORRIDOR_X, providerCorridorCount, providerLinks,
} from '../physicalDiagramLayout'
import { assignControlLanes, assignProviderLanes, physicalDiagramFrame, routeProviderWire } from '../wireRouting'
import { withWireJumps } from '../wireJumps'

afterEach(() => resetRegisteredPartsForTests())

const ESP32 = 'esp32:esp32:esp32'
const part = (partId: string, partType: string, pads: string[], block: Record<string, unknown>): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
  partTypes: [partType], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: pads, supplyRail: 'v3v3', ...block,
}) as unknown as PartManifest
/** An expander and an ADC whose parts print a pad for each pin, and an expander that prints none. */
const providers = () => registerParts([
  part('test-pcf', 'GpioExpander', ['VCC', 'GND', 'SDA', 'SCL', 'P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'],
    { gpioExpander: { device: 'PCF8574', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
  part('test-ads', 'AdcExpander', ['VDD', 'GND', 'SCL', 'SDA', 'A0', 'A1', 'A2', 'A3'],
    { adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 } }),
  part('test-pcf-bare', 'GpioExpander', ['VCC', 'GND', 'SDA', 'SCL'],
    { gpioExpander: { device: 'PCF8574', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
], 'downloaded')

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}
const gpx = (pin: number) => ({ part: 'gpx', pin })
const adc = (pin: number) => ({ part: 'adc', pin })
const base = () => [
  node('board', 'Board', { profileId: 'espressif-esp32-devkitc-v4-38pin' }),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
]

/** Seven parts over three rows, on both providers. */
const mixed = () => [
  ...base(),
  node('stick', 'JoystickInput', { xPin: adc(0), yPin: adc(1), swPin: gpx(2) }),
  node('gpx', 'GpioExpander', { partId: 'test-pcf', sdaPin: 21, sclPin: 22 }),
  node('knob', 'EncoderInput', { pinA: 25, pinB: 26, pinSW: gpx(5) }),
  node('adc', 'AdcExpander', { partId: 'test-ads', sdaPin: 21, sclPin: 22 }),
  node('touch', 'TouchButtonInput', { pin: gpx(0) }),
  node('relay', 'RelayOutput', { partId: 'relay-module-2ch-5v', in1Pin: gpx(7), in2Pin: 16 }),
  node('pot', 'PotInput', { pin: adc(3) }),
]

function sheet(nodes: StudioNode[]) {
  const manifest = buildHardwareManifest(nodes, [], ESP32)
  const board = selectedPhysicalBoardProfile(nodes)!
  const items = manifest.primaryItems
  const layouts = itemLayouts(items).filter((layout) => layout.item.kind !== 'matrix-output')
  const connections = items.flatMap((item) => item.pins.map((pin) => ({
    id: `${item.id}:${pin.propertyKey}`, itemId: item.id, pinLabel: boardPinLabelForUse(board, pin), useLabel: pin.label,
  })))
  const links = providerLinks(items)
  const lanes = assignProviderLanes(layouts, connections, links)
  return { manifest, board, items, layouts, connections, links, lanes }
}
const item = (items: HardwareManifestItem[], nodeId: string) => items.find((entry) => entry.sourceNodeId === nodeId)!

/** The straight runs of an M/H/V path. */
function runs(path: string) {
  const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  let x = 0
  let y = 0
  for (const [, command, a, b] of path.matchAll(/([MHV])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    const next = command === 'M' ? { x: Number(a), y: Number(b) } : command === 'H' ? { x: Number(a), y } : { x, y: Number(a) }
    if (command !== 'M') segments.push({ x1: x, y1: y, x2: next.x, y2: next.y })
    x = next.x
    y = next.y
  }
  return segments
}

describe('what the manifest records', () => {
  it('lists each line on a provider with the chip pin it lands on', () => {
    providers()
    const { items } = sheet(mixed())
    expect(item(items, 'stick').providerLines).toEqual([
      { propertyKey: 'swPin', order: 2, label: 'SW', providerItemId: 'gpio-expander:gpx', pin: 2, pinLabel: 'P2' },
      { propertyKey: 'xPin', order: 0, label: 'VRx', providerItemId: 'adc-expander:adc', pin: 0, pinLabel: 'A0' },
      { propertyKey: 'yPin', order: 1, label: 'VRy', providerItemId: 'adc-expander:adc', pin: 1, pinLabel: 'A1' },
    ])
    expect(item(items, 'relay').providerLines?.map((line) => `${line.propertyKey} ${line.order} ${line.pinLabel}`)).toEqual(['in1Pin 0 P7'])
    // A part wholly on the controller, and the providers themselves, carry none.
    expect(item(items, 'gpx').providerLines).toBeUndefined()
    expect(sheet([...base(), node('pot', 'PotInput', { pin: 34 })]).items.every((entry) => entry.providerLines === undefined)).toBe(true)
  })

  it('leaves out a line with a finding against it', () => {
    providers()
    // Pin 9 is not a pin of a PCF8574.
    const { items } = sheet([...base(), node('gpx', 'GpioExpander', { partId: 'test-pcf' }), node('touch', 'TouchButtonInput', { pin: gpx(9) })])
    expect(items.flatMap((entry) => entry.providerLines ?? [])).toEqual([])
  })

  it('keeps a part\'s remaining controller wires on their own pads', () => {
    providers()
    // VRx on the ADC: the two lines left on the controller are second and third, not first and second.
    const { items } = sheet([...base(), node('stick', 'JoystickInput', { xPin: adc(2), yPin: 33, swPin: 27 }), node('adc', 'AdcExpander', { partId: 'test-ads' })])
    const stick = item(items, 'stick')
    expect(stick.pins.map((pin) => [pin.propertyKey, pin.signalOrder])).toEqual([['yPin', 1], ['swPin', 2]])
    expect(stick.pins.map((_, index) => peripheralPadLabel(stick, peripheralSignalPadIndex(stick, index)))).toEqual(['VRy', 'SW'])
    // And a relay with its first input on an expander still lands its second on IN2.
    const relay = item(sheet(mixed()).items, 'relay')
    expect(relay.pins.map((_, index) => peripheralPadLabel(relay, peripheralSignalPadIndex(relay, index)))).toEqual(['IN2'])
    // Untouched where nothing is on a provider.
    const plain = item(sheet([...base(), node('stick', 'JoystickInput', { xPin: 32, yPin: 33, swPin: 27 })]).items, 'stick')
    expect(plain.pins.every((pin) => pin.signalOrder === undefined)).toBe(true)
  })

  it('adds a row to the connection table from the provider, not the controller', () => {
    providers()
    const { manifest, board, items } = sheet(mixed())
    const rows = buildConnectionRows(items, calculateElectricalPlan(manifest, ensureBuildProfile(undefined), board), board)
    expect(rows).toContainEqual({ from: 'Test test-pcf', fromTerminal: 'P7', to: item(items, 'relay').title, toTerminal: 'IN1', purpose: 'Signal' })
    expect(rows).toContainEqual({ from: 'Test test-ads', fromTerminal: 'A3', to: item(items, 'pot').title, toTerminal: 'wiper', purpose: 'Signal' })
    expect(rows.filter((row) => row.to === item(items, 'relay').title && row.purpose === 'Signal')).toHaveLength(2)
  })
})

describe('where a wire lands', () => {
  it('is the part\'s own pad for the line and the provider pad printed with the chip\'s name', () => {
    providers()
    const { links } = sheet(mixed())
    const ends = links.map((link) => `${link.consumer.sourceNodeId} ${peripheralPadLabel(link.consumer, link.consumerPad)} > ${peripheralPadLabel(link.provider, link.providerPad)}`)
    expect(ends).toEqual([
      'stick SW > P2', 'stick VRx > A0', 'stick VRy > A1', 'knob SW > P5', 'touch SIG > P0', 'relay IN1 > P7', 'pot SIG > A3',
    ])
  })

  it('draws none to a provider whose part prints no pad for the pin', () => {
    providers()
    const { links, items } = sheet([...base(), node('gpx', 'GpioExpander', { partId: 'test-pcf-bare' }), node('touch', 'TouchButtonInput', { pin: gpx(0) })])
    expect(links).toEqual([])
    // The line is still recorded, and listed on the expander.
    expect(item(items, 'touch').providerLines).toHaveLength(1)
    expect(String(item(items, 'gpx').facts.pin0)).toContain('P0')
  })
})

describe('a part behind an I2C multiplexer', () => {
  const MUX_PADS = ['VIN', 'GND', 'SCL', 'SDA', 'RST', 'A0', 'A1', 'A2', ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((channel) => [`SD${channel}`, `SC${channel}`])]
  const muxParts = () => registerParts([
    part('test-tca', 'I2cMultiplexer', MUX_PADS, { i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70], defaultI2cAddress: 0x70 } }),
    part('test-tca-bare', 'I2cMultiplexer', ['VIN', 'GND', 'SCL', 'SDA'], { i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70], defaultI2cAddress: 0x70 } }),
  ], 'downloaded')
  const on = (channel: number) => ({ i2cBus: { part: 'mux', channel } })
  /** An OLED on channel 2 and a protected switch on channel 5, its EN line still on the controller. */
  const behind = (muxPart = 'test-tca', oledChannel = 2) => [
    ...base(),
    node('mux', 'I2cMultiplexer', { partId: muxPart, sdaPin: 21, sclPin: 22 }),
    node('oled', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', ...on(oledChannel) }),
    node('fuse', 'PowerSwitchOutput', { partId: 'mikroe-efuse-5-click', signalPin: 27, ...on(5) }),
  ]

  it('records its SDA and SCL as lines to the channel\'s pads', () => {
    muxParts()
    const { items } = sheet(behind())
    expect(item(items, 'oled').providerLines?.map((line) => [line.propertyKey, line.label, line.providerItemId, line.pin, line.pinLabel])).toEqual([
      ['sdaPin', 'SDA', 'i2c-multiplexer:mux', 2, 'SD2'], ['sclPin', 'SCL', 'i2c-multiplexer:mux', 2, 'SC2'],
    ])
    // The multiplexer itself is on the controller's bus.
    expect(item(items, 'mux').providerLines).toBeUndefined()
  })

  it('draws each from the part\'s own pad to the channel\'s, and keeps its other wires on their pads', () => {
    muxParts()
    const { links, items } = sheet(behind())
    const ends = links.map((link) => `${link.consumer.sourceNodeId} ${peripheralPadLabel(link.consumer, link.consumerPad)} > ${peripheralPadLabel(link.provider, link.providerPad)}`)
    // The OLED's part prints its I2C pads as DATA and CLK.
    expect(ends).toEqual(['oled DATA > SD2', 'oled CLK > SC2', 'fuse SDA > SD5', 'fuse SCL > SC5'])
    // The same pads its controller wires take when it is on the controller's bus.
    const direct = item(sheet([...base(), node('oled', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', sdaPin: 21, sclPin: 22 })]).items, 'oled')
    expect(links.filter((link) => link.consumer.sourceNodeId === 'oled').map((link) => link.consumerPad))
      .toEqual(direct.pins.map((_, index) => peripheralSignalPadIndex(direct, index)))
    const fuse = item(items, 'fuse')
    expect(fuse.pins.map((_, index) => peripheralPadLabel(fuse, peripheralSignalPadIndex(fuse, index)))).toContain('EN')
  })

  it('adds the two rows to the connection table from the multiplexer', () => {
    muxParts()
    const { manifest, board, items } = sheet(behind())
    const rows = buildConnectionRows(items, calculateElectricalPlan(manifest, ensureBuildProfile(undefined), board), board)
    const oled = item(items, 'oled').title
    expect(rows).toContainEqual({ from: 'Test test-tca', fromTerminal: 'SD2', to: oled, toTerminal: 'SDA', purpose: 'Signal' })
    expect(rows).toContainEqual({ from: 'Test test-tca', fromTerminal: 'SC2', to: oled, toTerminal: 'SCL', purpose: 'Signal' })
  })

  it('wires a RESET line to the multiplexer\'s RST pad', () => {
    muxParts()
    const nodes = behind().map((entry) => entry.id === 'mux' ? node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 21, sclPin: 22, resetPin: 27 }) : entry)
    const mux = item(sheet(nodes).items, 'mux')
    expect(mux.pins.map((pin, index) => [pin.propertyKey, peripheralPadLabel(mux, peripheralSignalPadIndex(mux, index))]))
      .toEqual([['sdaPin', 'SDA'], ['sclPin', 'SCL'], ['resetPin', 'RST']])
  })

  it('wires a multiplexer on another\'s channel from its own SDA and SCL, and the part behind it to its pads', () => {
    registerParts([part('test-tca-71', 'I2cMultiplexer', MUX_PADS, { i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70, 0x71], defaultI2cAddress: 0x70 } })], 'downloaded')
    muxParts()
    const { links, items } = sheet([
      ...base(),
      node('mux', 'I2cMultiplexer', { partId: 'test-tca', sdaPin: 21, sclPin: 22 }),
      node('inner', 'I2cMultiplexer', { partId: 'test-tca-71', i2cAddress: '0x71', ...on(3) }),
      node('oled', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', i2cBus: { part: 'inner', channel: 1 } }),
    ])
    // The inner chip claims no controller pin.
    expect(item(items, 'inner').pins.map((pin) => pin.propertyKey)).not.toContain('sdaPin')
    const ends = links.map((link) => `${link.consumer.sourceNodeId} ${peripheralPadLabel(link.consumer, link.consumerPad)} > ${link.provider.sourceNodeId} ${peripheralPadLabel(link.provider, link.providerPad)}`)
    expect(ends).toEqual(['inner SDA > mux SD3', 'inner SCL > mux SC3', 'oled DATA > inner SD1', 'oled CLK > inner SC1'])
  })

  it('draws none to a channel the chip lacks, nor to a part that prints no channel pads', () => {
    muxParts()
    expect(item(sheet(behind('test-tca', 9)).items, 'oled').providerLines).toBeUndefined()
    const bare = sheet(behind('test-tca-bare'))
    expect(bare.links).toEqual([])
    expect(item(bare.items, 'oled').providerLines).toHaveLength(2)
  })
})

describe('how a wire runs', () => {
  it('takes a lane below its row\'s control lanes, and its row grows to hold it', () => {
    providers()
    const one = sheet([...base(), node('touch', 'TouchButtonInput', { pin: gpx(1) }), node('gpx', 'GpioExpander', { partId: 'test-pcf', sdaPin: 21, sclPin: 22 })])
    const wire = one.lanes.get('touch-button-input:touch:pin')!
    const deepestControl = Math.max(...[...assignControlLanes(one.layouts, one.connections).values()].map((lane) => lane.y))
    expect(wire.corridorX).toBeNull()
    expect(wire.consumerLaneY).toBe(deepestControl + PERIPHERAL_LANE_SPACING)
    expect(wire.providerLaneY).toBe(wire.consumerLaneY)
    // Down from the part's pad, along the lane, up to the provider's.
    expect(routeProviderWire(wire)).toBe(`M${wire.consumerPad.x} ${wire.consumerPad.y}V${wire.consumerLaneY}H${wire.providerPad.x}V${wire.providerPad.y}`)
    const without = sheet([...base(), node('touch', 'TouchButtonInput', { pin: 4 }), node('gpx', 'GpioExpander', { partId: 'test-pcf', sdaPin: 21, sclPin: 22 })])
    // One wire either way, to the controller or to the expander: the row is the same depth.
    expect(one.layouts[0].height).toBe(without.layouts[0].height)
    expect(physicalDiagramFrame(0, providerCorridorCount(one.items)).width).toBe(1120)
  })

  it('hops the control wires it crosses', () => {
    providers()
    // The touch pad is left of the expander, whose SDA and SCL lanes pass under it.
    const one = sheet([...base(), node('touch', 'TouchButtonInput', { pin: gpx(1) }), node('gpx', 'GpioExpander', { partId: 'test-pcf', sdaPin: 21, sclPin: 22 })])
    const path = routeProviderWire(one.lanes.get('touch-button-input:touch:pin')!)
    const controlLanes = [...assignControlLanes(one.layouts, one.connections).values()]
    const obstacles = controlLanes.map((lane) => `M0 ${lane.y}H1000`)
    expect(withWireJumps(path, obstacles)).toContain('A')
  })

  it('changes rows through a corridor of its own, right of the parts, and the sheet widens for it', () => {
    providers()
    const { lanes, items, layouts } = sheet(mixed())
    const crossing = [...lanes.values()].filter((wire) => wire.corridorX !== null)
    // Stick to the ADC twice, touch and relay to the expander, pot to the ADC.
    expect(crossing).toHaveLength(5)
    expect(providerCorridorCount(items)).toBe(5)
    expect(crossing.map((wire) => wire.corridorX).sort()).toEqual([0, 1, 2, 3, 4].map((index) => PROVIDER_CORRIDOR_X + (index * PROVIDER_CORRIDOR_SPACING)))
    const rightEdge = Math.max(...layouts.map((layout) => layout.x + layout.width))
    expect(Math.min(...crossing.map((wire) => wire.corridorX!))).toBeGreaterThan(rightEdge)
    expect(physicalDiagramFrame(0, 5).width).toBeGreaterThanOrEqual(PROVIDER_CORRIDOR_X + (4 * PROVIDER_CORRIDOR_SPACING) + 8)
    // No lane is shared within a row, with a control wire or another of these.
    const control = [...assignControlLanes(layouts, sheet(mixed()).connections).values()].map((lane) => lane.y)
    const taken = [...lanes.values()].flatMap((wire) => wire.corridorX === null ? [wire.consumerLaneY] : [wire.consumerLaneY, wire.providerLaneY])
    expect(new Set([...control, ...taken]).size).toBe(control.length + taken.length)
  })

  it('never crosses another of its kind where they turn into the corridors', () => {
    providers()
    const { lanes } = sheet(mixed())
    const paths = [...lanes.values()].filter((wire) => wire.corridorX !== null).map(routeProviderWire)
    // Past the last column there are only these wires: any crossing there is between two of them.
    const beyond = PROVIDER_CORRIDOR_X - 1
    for (const [index, path] of paths.entries()) {
      for (const vertical of runs(path).filter((run) => run.x1 === run.x2 && run.x1 > beyond)) {
        for (const other of paths.filter((_, at) => at !== index)) {
          for (const horizontal of runs(other).filter((run) => run.y1 === run.y2 && Math.max(run.x1, run.x2) > beyond)) {
            const crosses = vertical.x1 > Math.min(horizontal.x1, horizontal.x2) + 0.5 && vertical.x1 < Math.max(horizontal.x1, horizontal.x2) - 0.5
              && horizontal.y1 > Math.min(vertical.y1, vertical.y2) + 0.5 && horizontal.y1 < Math.max(vertical.y1, vertical.y2) - 0.5
            expect(crosses, `${path} x ${other}`).toBe(false)
          }
        }
      }
    }
  })
})
