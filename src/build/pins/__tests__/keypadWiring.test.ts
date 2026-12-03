// Moving a whole keypad between the controller and a GPIO expander, so it is
// never left split between the two.
import { afterEach, describe, expect, it } from 'vitest'
import { collectPinUses } from '../../hardwareManifest'
import { registerParts, resetRegisteredPartsForTests } from '../../parts/partCatalogue'
import type { PartManifest } from '../../parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../parts/manifest/vocabulary'
import { boardProfileById } from '../../boards/boardProfiles'
import { findPinCollisions } from '../busTopology'
import { keypadPinsOnBoard, keypadPinsOnExpander } from '../keypadWiring'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { expanderPinIssues, keypadExpanderId } from '../../../state/peripherals/gpioExpander'

afterEach(() => resetRegisteredPartsForTests())

const MCP = 'test-mcp23017-breakout'
const PCF = 'test-pcf8574-module'
const ESP32 = 'esp32:esp32:esp32'
const ROWS = ['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin']
const COLS = ['col1Pin', 'col2Pin', 'col3Pin', 'col4Pin']

const expanderPart = (partId: string, device: string): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${device} board`,
  partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  gpioExpander: { device, i2cAddresses: [0x20], defaultI2cAddress: 0x20 },
}) as unknown as PartManifest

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

/** A keypad, one expander of `device`, and whatever else holds pins. */
function bench(device: 'MCP23017' | 'PCF8574', keypad: Record<string, unknown> = {}, extra: StudioNode[] = []) {
  registerParts([expanderPart(MCP, 'MCP23017'), expanderPart(PCF, 'PCF8574')], 'downloaded')
  return [
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('gpx', 'GpioExpander', { partId: device === 'MCP23017' ? MCP : PCF, sdaPin: 21, sclPin: 22 }),
    node('pad', 'KeypadInput', keypad),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ...extra,
  ]
}

/** The bench with the keypad's properties patched as the picker writes them. */
function moved(nodes: StudioNode[], pins: Record<string, unknown>): StudioNode[] {
  return nodes.map((entry) => entry.id === 'pad'
    ? { ...entry, data: { ...entry.data, properties: { ...entry.data.properties, ...pins } } }
    : entry)
}

const onGpx = (pin: number) => ({ part: 'gpx', pin })

describe('moving a whole keypad onto a GPIO expander', () => {
  it('puts every line on a readable pin, skipping the MCP23017 pins that only drive', () => {
    const nodes = bench('MCP23017')
    const pins = keypadPinsOnExpander(nodes, 'pad', 'gpx')
    expect(pins).toEqual({
      row1Pin: onGpx(0), row2Pin: onGpx(1), row3Pin: onGpx(2), row4Pin: onGpx(3),
      col1Pin: onGpx(4), col2Pin: onGpx(5), col3Pin: onGpx(6), col4Pin: onGpx(8),
    })
    const after = moved(nodes, pins!)
    expect(keypadExpanderId(after.find((entry) => entry.id === 'pad')!.data.properties as Record<string, unknown>)).toBe('gpx')
    expect(expanderPinIssues(after)).toEqual([])
    // Every controller pin the keypad held is given back.
    expect(collectPinUses(after, ESP32).filter((use) => use.nodeId === 'pad')).toEqual([])
  })

  it('keeps the pins of lines already there and fills a split keypad around them', () => {
    const nodes = bench('MCP23017', { row1Pin: onGpx(9), col4Pin: onGpx(7) })
    const pins = keypadPinsOnExpander(nodes, 'pad', 'gpx')!
    // GPA7 cannot be read, so that column moves; the row keeps GPB1.
    expect(pins.row1Pin).toEqual(onGpx(9))
    expect(pins.col4Pin).not.toEqual(onGpx(7))
    expect(new Set(Object.values(pins).map((ref) => ref.pin)).size).toBe(8)
    expect(expanderPinIssues(moved(nodes, pins))).toEqual([])
  })

  it('works round pins other parts hold, and refuses when too few are left', () => {
    const touch = (id: string, pin: number) => node(id, 'TouchButtonInput', { pin: onGpx(pin) })
    const roomy = bench('MCP23017', {}, [touch('t0', 0), touch('t1', 4)])
    const pins = keypadPinsOnExpander(roomy, 'pad', 'gpx')!
    expect(Object.values(pins).map((ref) => ref.pin)).toEqual([1, 2, 3, 5, 6, 8, 9, 10])
    expect(expanderPinIssues(moved(roomy, pins))).toEqual([])
    // A PCF8574 has eight pins, so one other part leaves seven for eight lines.
    expect(keypadPinsOnExpander(bench('PCF8574', {}, [touch('t0', 0)]), 'pad', 'gpx')).toBeNull()
    expect(keypadPinsOnExpander(bench('PCF8574'), 'pad', 'gpx')).not.toBeNull()
  })

  it('answers nothing for a node that is not a keypad or a part that is not an expander', () => {
    const nodes = bench('MCP23017')
    expect(keypadPinsOnExpander(nodes, 'out', 'gpx')).toBeNull()
    expect(keypadPinsOnExpander(nodes, 'pad', 'out')).toBeNull()
  })
})

describe('moving a whole keypad back to the controller', () => {
  const onExpander = Object.fromEntries([...ROWS, ...COLS].map((key, index) => [key, onGpx(index < 4 ? index : index + 4)]))
  const profile = boardProfileById('esp32-generic-devkit-38pin')!

  it('places every line the way a new part is placed: the safe pool, rows on pull-ups', () => {
    const nodes = bench('MCP23017', onExpander)
    const pins = keypadPinsOnBoard(nodes, 'pad', profile, ESP32)!
    expect(Object.keys(pins)).toEqual([...ROWS, ...COLS])
    const used = Object.values(pins)
    expect(new Set(used).size).toBe(8)
    // Only pins the board names as safe: never a strapping pin or the UART.
    for (const pin of used) expect(profile.pinSafety!.safeGeneralPurpose).toContain(pin)
    // Not the LED output's data pin, nor the expander's own bus.
    expect(used).not.toContain(5)
    expect(used).not.toContain(21)
    expect(used).not.toContain(22)
    const after = moved(nodes, pins)
    expect(keypadExpanderId(after.find((entry) => entry.id === 'pad')!.data.properties as Record<string, unknown>)).toBeNull()
    expect(expanderPinIssues(after)).toEqual([])
    expect(findPinCollisions(collectPinUses(after, ESP32))).toEqual([])
  })

  it('never puts a line on an input-only pin: a row needs a pull-up, a column is driven', () => {
    const nodes = bench('MCP23017', onExpander)
    // GPIO 34 to 39 first in the pool: they can be read but have no pull-up and cannot drive.
    const inputOnlyFirst = { ...profile, pinSafety: { ...profile.pinSafety!, safeGeneralPurpose: [34, 35, 36, 39, 13, 14, 16, 17, 18, 19, 23, 25] } }
    const pins = keypadPinsOnBoard(nodes, 'pad', inputOnlyFirst, ESP32)!
    expect(Object.values(pins)).toEqual([13, 14, 16, 17, 18, 19, 23, 25])
  })

  it('keeps a line already on a controller pin', () => {
    const nodes = bench('MCP23017', { ...onExpander, col4Pin: 27 })
    const pins = keypadPinsOnBoard(nodes, 'pad', profile, ESP32)!
    expect(pins.col4Pin).toBe(27)
    expect(Object.values(pins).filter((pin) => pin === 27)).toHaveLength(1)
  })

  it('refuses when the board has too few free pins', () => {
    const nodes = bench('MCP23017', onExpander)
    const small = { ...profile, pinSafety: { ...profile.pinSafety!, safeGeneralPurpose: [13, 14, 16] } }
    expect(keypadPinsOnBoard(nodes, 'pad', small, ESP32)).toBeNull()
  })
})
