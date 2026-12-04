import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { VL53L0X_PART_ID } from '../../../state/peripherals/distanceSensor'
import { useUploadStore } from '../../../state/upload/uploadStore'
import HardwarePartBody from '../../Canvas/bodies/HardwarePartBody'

afterEach(() => { cleanup(); resetRegisteredPartsForTests() })

const MUX_PART = {
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-tca9546a', label: 'Test multiplexer',
  partTypes: ['I2cMultiplexer'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
  i2cMultiplexer: { device: 'TCA9546A', i2cAddresses: [0x70], defaultI2cAddress: 0x70 },
} as unknown as PartManifest

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

function show(nodes: StudioNode[], id: string) {
  useGraphStore.setState({ nodes, edges: [], activeGraphId: ROOT_GRAPH_ID })
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
  const shown = nodes.find((entry) => entry.id === id)!
  return render(<HardwarePartBody nodeId={id} nodeType={shown.data.nodeType} />)
}

const saved = (id: string) =>
  (useGraphStore.getState().nodes.find((entry) => entry.id === id)!.data.properties as Record<string, unknown>).i2cBus

describe('the I2C bus of a part', () => {
  it('is not a choice until the bench has a multiplexer', () => {
    show([node('laser', 'DistanceInput', { partId: VL53L0X_PART_ID })], 'laser')
    expect(screen.queryByRole('combobox', { name: /I2C bus/ })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'SDA' })).toBeTruthy()
  })

  it('moves to a multiplexer channel and back, hiding the pin pair while it is on one', () => {
    registerParts([MUX_PART], 'downloaded')
    show([node('mux', 'I2cMultiplexer', { partId: 'test-tca9546a' }), node('laser', 'DistanceInput', { partId: VL53L0X_PART_ID })], 'laser')
    const bus = screen.getByRole('combobox', { name: /I2C bus/ }) as HTMLSelectElement
    // The four channels of this chip, after the controller's own bus.
    expect([...bus.options].map((option) => option.textContent)).toEqual([
      'Controller bus', 'Test multiplexer, channel 0', 'Test multiplexer, channel 1', 'Test multiplexer, channel 2', 'Test multiplexer, channel 3',
    ])
    fireEvent.change(bus, { target: { value: 'mux#2' } })
    expect(saved('laser')).toEqual({ part: 'mux', channel: 2 })
    expect(screen.queryByRole('combobox', { name: 'SDA' })).toBeNull()
    fireEvent.change(screen.getByRole('combobox', { name: /I2C bus/ }), { target: { value: '' } })
    expect(saved('laser')).toBeUndefined()
    expect(screen.getByRole('combobox', { name: 'SDA' })).toBeTruthy()
  })

  it('offers a multiplexer the others\' channels, never its own nor those of one behind it', () => {
    registerParts([{ ...MUX_PART, i2cMultiplexer: { device: 'TCA9546A', i2cAddresses: [0x70, 0x71, 0x72], defaultI2cAddress: 0x70 } } as PartManifest], 'downloaded')
    const nodes = [
      node('outer', 'I2cMultiplexer', { partId: 'test-tca9546a' }),
      node('inner', 'I2cMultiplexer', { partId: 'test-tca9546a', i2cAddress: '0x71', i2cBus: { part: 'outer', channel: 1 } }),
      node('spare', 'I2cMultiplexer', { partId: 'test-tca9546a', i2cAddress: '0x72' }),
    ]
    show(nodes, 'outer')
    const bus = screen.getByRole('combobox', { name: /I2C bus/ }) as HTMLSelectElement
    // Named with their addresses, there being more than one on the board.
    expect([...bus.options].map((option) => option.textContent)).toEqual([
      'Controller bus', ...[0, 1, 2, 3].map((channel) => `Test multiplexer 0x72, channel ${channel}`),
    ])
    cleanup()
    show(nodes, 'inner')
    expect([...(screen.getByRole('combobox', { name: /I2C bus/ }) as HTMLSelectElement).options].map((option) => option.value))
      .toEqual(['', 'outer#0', 'outer#1', 'outer#2', 'outer#3', 'spare#0', 'spare#1', 'spare#2', 'spare#3'])
    expect(screen.getByRole('option', { name: 'Test multiplexer 0x70, channel 1' })).toBeTruthy()
  })

  it('is not offered to a part that is not on the bus, and keeps a bus it cannot open', () => {
    registerParts([MUX_PART], 'downloaded')
    const mux = node('mux', 'I2cMultiplexer', { partId: 'test-tca9546a' })
    const pulse = show([mux, node('sonar', 'DistanceInput')], 'sonar')
    expect(screen.queryByRole('combobox', { name: /I2C bus/ })).toBeNull()
    pulse.unmount()
    show([mux, node('laser', 'DistanceInput', { partId: VL53L0X_PART_ID, i2cBus: { part: 'gone', channel: 1 } })], 'laser')
    const bus = screen.getByRole('combobox', { name: /I2C bus/ }) as HTMLSelectElement
    expect(bus.selectedOptions[0].textContent).toContain('can’t open')
    expect(saved('laser')).toEqual({ part: 'gone', channel: 1 })
  })
})
