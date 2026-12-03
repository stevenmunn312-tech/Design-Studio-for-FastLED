import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { useUploadStore } from '../../../state/upload/uploadStore'
import HardwarePartBody from '../../Canvas/bodies/HardwarePartBody'

afterEach(() => { cleanup(); resetRegisteredPartsForTests() })

const expanderPart = (partId: string, device: string, label: string) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label,
  partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  gpioExpander: { device, i2cAddresses: [0x20], defaultI2cAddress: 0x20 },
} as unknown as PartManifest)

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

function show(nodes: StudioNode[]) {
  registerParts([expanderPart('test-mcp', 'MCP23017', 'Test MCP board'), expanderPart('test-pcf', 'PCF8574', 'Test PCF board')], 'downloaded')
  useGraphStore.setState({ nodes, edges: [], activeGraphId: ROOT_GRAPH_ID })
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
  return render(<HardwarePartBody nodeId="pad" nodeType="KeypadInput" />)
}

const LINES = ['row1Pin', 'row2Pin', 'row3Pin', 'row4Pin', 'col1Pin', 'col2Pin', 'col3Pin', 'col4Pin']
const lines = () => {
  const properties = useGraphStore.getState().nodes.find((entry) => entry.id === 'pad')!.data.properties as Record<string, unknown>
  return LINES.map((key) => properties[key])
}
const picker = () => screen.getByRole('combobox', { name: /all lines wired to$/ }) as HTMLSelectElement

describe('moving a whole keypad', () => {
  it('is not offered until the board has a GPIO expander', () => {
    show([node('pad', 'KeypadInput')])
    expect(screen.queryByRole('combobox', { name: /all lines wired to$/ })).toBeNull()
  })

  it('moves every line onto an expander in one edit, and back', () => {
    show([node('gpx', 'GpioExpander', { partId: 'test-mcp' }), node('pad', 'KeypadInput')])
    expect(picker().value).toBe('')
    expect([...picker().options].map((option) => option.textContent)).toEqual(['Controller pins', 'Test MCP board'])

    fireEvent.change(picker(), { target: { value: 'gpx' } })
    expect(lines()).toEqual([0, 1, 2, 3, 4, 5, 6, 8].map((pin) => ({ part: 'gpx', pin })))
    expect(picker().value).toBe('gpx')

    fireEvent.change(picker(), { target: { value: '' } })
    const back = lines()
    expect(back.every((pin) => typeof pin === 'number')).toBe(true)
    expect(new Set(back).size).toBe(8)
    expect(picker().value).toBe('')
  })

  it('names a split keypad and greys out an expander without room', () => {
    show([
      node('gpx', 'GpioExpander', { partId: 'test-pcf' }),
      node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 7 } }),
      node('pad', 'KeypadInput', { row1Pin: { part: 'gpx', pin: 0 } }),
    ])
    expect(picker().selectedOptions[0].textContent).toBe('Split: choose one carrier')
    const pcf = [...picker().options].find((option) => option.value === 'gpx')!
    expect(pcf.disabled).toBe(true)
    expect(pcf.textContent).toBe('Test PCF board (not enough free pins)')
    // Choosing the controller mends the split.
    fireEvent.change(picker(), { target: { value: '' } })
    expect(lines().every((pin) => typeof pin === 'number')).toBe(true)
  })
})
