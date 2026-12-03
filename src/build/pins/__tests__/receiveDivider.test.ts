import { describe, expect, it } from 'vitest'
import { dividedInputPinKey, receiveDividerSource } from '../receiveDivider'
import { numericPinSummary } from '../../../components/Hardware/hardwarePartCatalog'
import { buildHardwareManifest } from '../../hardwareManifest'
import { receiveDivider } from '../../../components/BuildDiagram/physicalDiagramLayout'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown>): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

describe('the receive divider on the Build Diagram', () => {
  const dmxOn = (profileId: string, fqbn: string) => {
    const board = node('board', 'Board', { profileId })
    const dmx = node('dmx', 'DmxTransceiver', { dmxTxPin: 3, dmxRxPin: 2, dmxEnablePin: 4 })
    return buildHardwareManifest([board, dmx], [], fqbn).primaryItems.find((item) => item.kind === 'dmx-input')!
  }

  it('fits it where a 5 V output meets a 3.3 V board', () => {
    const item = dmxOn('esp32-generic-devkit-38pin', 'esp32:esp32:esp32')
    expect(item.facts.receiveDivider).toBe('1 kΩ / 2 kΩ')
    expect(item.facts.rxLevel).toMatch(/^RO to RX through 1 kΩ/)
    expect(receiveDivider({ item, x: 0, y: 0, width: 200, height: 200 })).not.toBeNull()
  })

  it('wires RO straight to a 5 V-logic board, whose RX takes 5 V', () => {
    for (const [profileId, fqbn] of [['arduino-uno-r3-dip', 'arduino:avr:uno'], ['arduino-uno-r3-dip', '']]) {
      const item = dmxOn(profileId, fqbn)
      expect(item.facts).not.toHaveProperty('receiveDivider')
      expect(item.facts.rxLevel).toBe('RO to RX directly (5 V logic, a 5 V board input)')
      expect(receiveDivider({ item, x: 0, y: 0, width: 200, height: 200 })).toBeNull()
    }
  })
})

describe('hardware captions for divided inputs', () => {
  it('marks only the DMX receive pin, preserving the other assigned pins', () => {
    expect(numericPinSummary(
      { dmxRxPin: 2, dmxTxPin: 3, dmxEnablePin: 4 },
      [{ key: 'dmxRxPin', label: 'RO' }, { key: 'dmxTxPin', label: 'DI' }, { key: 'dmxEnablePin', label: 'DE' }],
      3.3,
      'DmxTransceiver',
    )).toBe('RO 2 (See build diagram) · DI 3 · DE 4')
    expect(receiveDividerSource('dmx-input', 'max485-rs485-module')?.propertyKey).toBe('dmxRxPin')
  })

  it.each([
    ['IRRemoteInput', 'ky-022-ir-receiver-module'],
    ['IRRemoteInput', 'tsop38238-ir-receiver'],
    ['DistanceInput', 'adafruit-vl53l0x-distance-sensor'],
    ['DistanceInput', 'adafruit-vl53l1x-distance-sensor'],
    ['PresenceInput', 'hlk-ld2410c-presence-sensor'],
    ['MotionInput', 'hc-sr501-pir-sensor'],
    ['SDCard', 'microsd-module-5v'],
  ])('keeps %s / %s without a divider note', (nodeType, partId) => {
    expect(dividedInputPinKey(nodeType, { partId }, 3.3)).toBeNull()
  })

  it('does not show a wiring note for a pin without an assignment', () => {
    expect(numericPinSummary({}, [{ key: 'pin', label: 'S' }], 3.3, 'IRRemoteInput')).toBe('')
  })

  it('marks no pin on a 5 V-logic board, whose inputs take the 5 V line directly', () => {
    expect(dividedInputPinKey('DmxTransceiver', {}, 5)).toBeNull()
    expect(dividedInputPinKey('DistanceInput', {}, 5)).toBeNull()
    expect(numericPinSummary({ dmxRxPin: 2 }, [{ key: 'dmxRxPin', label: 'RO' }], 5, 'DmxTransceiver')).toBe('RO 2')
  })
})
