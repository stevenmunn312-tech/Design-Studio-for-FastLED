// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BoardPinPicker from '../BoardPinPicker'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { boardProfileById } from '../../../build/boards/boardProfiles'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

afterEach(() => resetRegisteredPartsForTests())

describe('moving a line back to a full controller', () => {
  it('disables Controller pin and leaves the line on the expander', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-pcf', label: 'Test PCF board',
      partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
      gpioExpander: { device: 'PCF8574', i2cAddresses: [0x20], defaultI2cAddress: 0x20 },
    } as never], 'downloaded')
    const profile = boardProfileById('esp32-generic-devkit-38pin')!
    const fill = profile.pinSafety!.safeGeneralPurpose!.map((pin, i) => node(`t${i}`, 'TouchButtonInput', { pin }))
    const touch = node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } })
    useGraphStore.setState({
      nodes: [node('board', 'Board', { profileId: profile.id }), node('gpx', 'GpioExpander', { partId: 'test-pcf' }), touch, ...fill],
      edges: [], activeGraphId: ROOT_GRAPH_ID,
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    const onChange = vi.fn()
    render(
      <BoardPinPicker nodeId="touch" nodeType="TouchButtonInput" propertyKey="pin"
        properties={touch.data.properties as Record<string, unknown>} value={0} ariaLabel="SIG" onChange={onChange} />,
    )
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Controller pin (no free pin)' }).disabled).toBe(true)
    fireEvent.change(screen.getByRole('combobox', { name: 'SIG wired to' }), { target: { value: '' } })
    expect(onChange).not.toHaveBeenCalled()
  })
})
