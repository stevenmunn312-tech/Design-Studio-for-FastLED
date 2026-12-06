import { describe, expect, it } from 'vitest'
import {
  advisoryRamBudgetFor,
  buildGraphDiagnostics,
  findDeployBlockingErrors,
  findSpiBusErrors,
  i2cStrapAddressAvailable,
  validateGraph,
} from '../validateGraph'
import { buildBoardDiagnostics } from '../multiBoardValidation'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

/*
 * Graph Health cards point at the part that is wrong, and their advice leads
 * somewhere that works. Each case here used to name the wrong node, hide a
 * finding, or advise a repair the next check rejected.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}, label = nodeType): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label, nodeType, category: def?.category ?? 'pattern',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

let edgeCount = 0
function edge(source: string, target: string, targetHandle = 'frame', sourceHandle = 'frame'): StudioEdge {
  return { id: `e${++edgeCount}`, source, target, sourceHandle, targetHandle } as unknown as StudioEdge
}

const UNO = 'arduino:avr:uno'
const ESP32 = 'esp32:esp32:esp32'

describe('board pin cards name the node the finding is about (B1)', () => {
  it('attributes a pin fault to the part it reads, not the first label sharing its prefix', () => {
    const nodes = [
      node('pot', 'PotInput', { pin: 14 }, 'Pot'),
      node('pot-2', 'PotInput', { pin: 5 }, 'Pot 2'),
    ]
    const cards = buildGraphDiagnostics(nodes, [], { selectedFqbn: UNO })
      .filter((issue) => issue.id.startsWith('board-pin-error'))
    expect(cards).toHaveLength(1)
    expect(cards[0].nodeIds).toEqual(['pot-2'])
    expect(cards[0].propertyKey).toBe('pin')
    expect(cards[0].repair).toEqual({ kind: 'move-pin', nodeId: 'pot-2', propertyKey: 'pin' })
  })
})

describe('multi-board merge keeps distinct findings that share an id (B2)', () => {
  it('shows each board’s own pin fault even when both are its first', () => {
    const nodes = [
      node('board-root', 'Board'),
      node('board-2', 'Board'),
      node('pot-a', 'PotInput', { pin: 5 }),
      node('pot-b', 'PotInput', { pin: 6, boardId: 'board-2' }),
    ]
    const cards = buildBoardDiagnostics(nodes, [], { targets: { 'board-root': UNO, 'board-2': UNO } })
      .filter((issue) => issue.id.startsWith('board-pin-error'))
    expect(cards.map((card) => card.nodeIds[0]).sort()).toEqual(['pot-a', 'pot-b'])
    expect(new Set(cards.map((card) => card.id)).size).toBe(2)
  })
})

describe('I2C address clashes offer a strap address, never a second bus (B4)', () => {
  const sensors = () => [
    node('env-a', 'EnvironmentInput', { partId: 'adafruit-bme280-environment-sensor', i2cAddress: '0x77', sdaPin: 21, sclPin: 22 }),
    node('env-b', 'EnvironmentInput', { partId: 'adafruit-bme280-environment-sensor', i2cAddress: '0x77', sdaPin: 21, sclPin: 22 }),
  ]

  it('repairs the clash by moving the later device to its free strap address', () => {
    const nodes = sensors()
    const card = buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32 })
      .find((issue) => issue.id.startsWith('i2c-address-'))
    expect(card).toBeDefined()
    expect(card!.fix).not.toMatch(/second (I2C )?bus/i)
    expect(card!.repair).toEqual({ kind: 'set-i2c-address', nodeId: 'env-b', address: '0x76' })
    expect(i2cStrapAddressAvailable(nodes, 'env-b', '0x76')).toBe(true)
  })

  it('refuses a strap address something else on the bus already answers to', () => {
    const nodes = [
      ...sensors().slice(0, 1),
      node('env-c', 'EnvironmentInput', { partId: 'adafruit-bme280-environment-sensor', i2cAddress: '0x76', sdaPin: 21, sclPin: 22 }),
      node('env-b', 'EnvironmentInput', { partId: 'adafruit-bme280-environment-sensor', i2cAddress: '0x77', sdaPin: 21, sclPin: 22 }),
    ]
    expect(i2cStrapAddressAvailable(nodes, 'env-b', '0x76')).toBe(false)
  })
})

describe('SPI parts on separate buses are caught before upload (B5)', () => {
  const panel = (sckPin: number, mosiPin: number) =>
    node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', sckPin, mosiPin })
  const card = (sdSckPin: number, sdMosiPin: number) =>
    node('sd', 'SDCard', { sdCsPin: 5, sdSckPin, sdMisoPin: 19, sdMosiPin })

  it('errors in Graph Health and the deploy gate when the card and panel use different SPI pins', () => {
    const nodes = [panel(14, 13), card(18, 23), node('video', 'SDVideo')]
    expect(findSpiBusErrors(nodes, [])).toHaveLength(1)
    expect(buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32 }))
      .toContainEqual(expect.objectContaining({ id: 'spi-split-bus', severity: 'error' }))
    expect(findDeployBlockingErrors(nodes, [], ESP32).some((error) => error.includes('one SPI bus'))).toBe(true)
  })

  it('accepts parts that share one bus, and a card the sketch never mounts', () => {
    expect(findSpiBusErrors([panel(18, 23), card(18, 23), node('video', 'SDVideo')], [])).toEqual([])
    expect(findSpiBusErrors([panel(14, 13), card(18, 23)], [])).toEqual([])
  })

  it('names a CYD’s own card slot instead of telling the author to move soldered pins', () => {
    const nodes = [
      node('board', 'Board', { profileId: 'esp32-2432s028r' }),
      panel(14, 13),
      card(18, 23),
      node('video', 'SDVideo'),
    ]
    const issue = buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32 }).find((entry) => entry.id === 'spi-split-bus')
    expect(issue?.title).toMatch(/card slot and panel/)
    expect(issue?.fix).not.toMatch(/same SCK/)
  })
})

describe('the advisory RAM warning reads the chip it builds for (B6)', () => {
  it('holds a small chip to its share of its own SRAM', () => {
    expect(advisoryRamBudgetFor([], UNO)).toEqual({ bytes: 1228, sram: { chip: 'ATmega328P', bytes: 2048 } })
    const nodes = [node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 24, height: 24, dataPin: 6 })]
    const { warnings } = validateGraph(nodes, [edge('fill', 'out')], UNO)
    expect(warnings.some((warning) => warning.includes('ATmega328P'))).toBe(true)
  })

  it('keeps the flat figure for a chip it cannot name', () => {
    expect(advisoryRamBudgetFor([], 'vendor:arch:unknown')?.bytes).toBe(40_000)
  })
})
