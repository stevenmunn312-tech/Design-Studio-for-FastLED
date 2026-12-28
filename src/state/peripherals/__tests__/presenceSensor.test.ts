import { describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { controlGraphCpp, createControlGraph } from '../../../codegen/controlGraph'
import {
  peripheralGroundPadIndex, peripheralPowerNet, peripheralPowerPadIndex,
  peripheralSignalPadIndex,
} from '../../../components/BuildDiagram/physicalDiagramLayout'
import { findDeployBlockingErrors, findPresenceSensorErrors, findUartErrors } from '../../../utils/validateGraph'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { evaluateGraphFull } from '../../graphEvaluator'
import { useHardwareInputStore } from '../hardwareInputStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { partById } from '../../../build/parts/partCatalogue'
import {
  presencePreviewKey, presencePreviewReading, presenceSensorSpec,
} from '../presenceSensor'
import { unpluggedPreviewKey } from '../sensorPreview'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType,
      nodeType,
      category: definition?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [],
      outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

function edge(id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge {
  return { id, source, sourceHandle, target, targetHandle } as StudioEdge
}

function presenceGraph(sensorProps: Record<string, unknown> = {}) {
  const nodes = [
    node('radar', 'PresenceInput', sensorProps),
    node('map', 'MapRange', { inMin: 0, inMax: 6000, outMin: 1, outMax: 0 }),
    node('fill', 'SolidColor', { r: 255, g: 90, b: 0 }),
    node('fade', 'BrightnessMod'),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ]
  const edges = [
    edge('distance', 'radar', 'distance', 'map', 'value'),
    edge('amount', 'map', 'result', 'fade', 'brightness'),
    edge('frame', 'fill', 'frame', 'fade', 'frame'),
    edge('output', 'fade', 'frame', 'out', 'frame'),
  ]
  return { nodes, edges }
}

describe('the catalogued HLK-LD2410C', () => {
  it('carries the UART and distance contract used by preview and firmware', () => {
    expect(presenceSensorSpec('hlk-ld2410c-presence-sensor')).toMatchObject({
      device: 'HLK-LD2410C', interface: 'UART', baud: 256000, gateMeters: 0.75, maxRangeMeters: 6,
    })
    expect(partById('hlk-ld2410c-presence-sensor')?.pinLabelsLeftToRight)
      .toEqual(['VCC', 'GND', 'OUT', 'RX', 'TX'])
  })
})

describe('preview', () => {
  // Millimetres, the Distance Sensor's unit.
  it('combines moving and still targets and suppresses distance when nobody is present', () => {
    expect(presencePreviewReading('hlk-ld2410c-presence-sensor', false, false, 0.5))
      .toEqual({ presence: false, moving: false, still: false, distance: 0 })
    expect(presencePreviewReading('hlk-ld2410c-presence-sensor', true, false, 0.5))
      .toEqual({ presence: true, moving: true, still: false, distance: 3000 })
    expect(presencePreviewReading('hlk-ld2410c-presence-sensor', false, true, 2).distance).toBe(6000)
  })

  it('publishes the widget state through the graph evaluator', () => {
    const sensor = node('radar-preview', 'PresenceInput')
    const store = useHardwareInputStore.getState()
    store.setButton(presencePreviewKey(sensor.id, 'moving'), true)
    store.setButton(presencePreviewKey(sensor.id, 'still'), false)
    store.setPot(presencePreviewKey(sensor.id, 'distance'), 0.25)
    const reading = evaluateGraphFull([sensor], [], 0).outputs.get(sensor.id)
    expect(reading).toEqual({ presence: true, moving: true, still: false, distance: 1500, connected: true })
  })

  // An unplugged radar sends no frames: nobody there, and Connected false, so
  // a graph can tell it from an empty room.
  it('reads as unplugged from the stand-in toggle', () => {
    const sensor = node('radar-unplugged', 'PresenceInput')
    const store = useHardwareInputStore.getState()
    store.setButton(presencePreviewKey(sensor.id, 'moving'), true)
    store.setButton(unpluggedPreviewKey(sensor.id), true)
    const reading = evaluateGraphFull([sensor], [], 0).outputs.get(sensor.id)
    expect(reading).toMatchObject({ presence: false, moving: false, distance: 0, connected: false })
    store.setButton(unpluggedPreviewKey(sensor.id), false)
  })
})

describe('firmware', () => {
  it('opens UART1 on the assigned receive pin and parses length-delimited reports', () => {
    const { nodes, edges } = presenceGraph({ rxPin: 21 })
    const sketch = generateCpp(nodes, edges)
    expect(sketch).toContain('Serial1.begin(256000, SERIAL_8N1, 21, -1);')
    expect(sketch).toContain('static const uint8_t _LD_HEAD[4] PROGMEM = {0xF4, 0xF3, 0xF2, 0xF1};')
    expect(sketch).toContain('if (_ldLen < 13 || _ldLen + 10 > sizeof(_ldFrame))')
    expect(sketch).toContain('if (_ldFrame[7] != 0xAA || _ldFrame[_ldLen + 4] != 0x55')
    expect(sketch).toContain('float n_radar_distance = n_radar_presence ? _ldDistanceCm * 10.0f : 0.0f;')
    expect(sketch).toContain('bool n_radar_connected = _ldLastFrameMs != 0 && millis() - _ldLastFrameMs < 1000u;')
    expect(sketch).toContain('uint8_t n_radar_presence_state = n_radar_connected ? _ldState : 0;')
  })

  it('emits one shared parser and rejects a second sensor before deployment', () => {
    const { nodes, edges } = presenceGraph()
    nodes.push(node('radar2', 'PresenceInput', { rxPin: 22 }))
    edges.push(edge('moving', 'radar2', 'moving', 'fade', 'enabled'))
    const sketch = generateCpp(nodes, edges)
    expect(sketch.match(/static void _ldPoll\(\)/g)).toHaveLength(1)
    expect(findPresenceSensorErrors(nodes, 'esp32:esp32:esp32').join('\n')).toContain('Only one radar')
  })

  it('is available to the shared show/player control compiler', () => {
    const sensor = node('radar', 'PresenceInput', { rxPin: 21 })
    const map = node('map', 'MapRange', { inMin: 0, inMax: 6, outMin: 0, outMax: 1 })
    const graph = createControlGraph([sensor, map], [edge('distance', 'radar', 'distance', 'map', 'value')])
    expect(graph.resolve('map', 'result', 'float')).not.toBeNull()
    const emitted = controlGraphCpp(graph)
    expect(emitted.setup.join('\n')).toContain('Serial1.begin(256000, SERIAL_8N1, 21, -1);')
    expect(emitted.helpers.join('\n')).toContain('static void _ldPoll()')
    expect(emitted.loop.join('\n')).toContain('float n_radar_distance')
  })
})

describe('validation and wiring', () => {
  it('requires an ESP32 and leaves DMX512 the UART it does not hold', () => {
    const sensor = node('radar', 'PresenceInput')
    expect(findDeployBlockingErrors([sensor], [], 'arduino:avr:uno').join('\n'))
      .toContain('remappable ESP32 hardware UART')
    const dmx = [node('dmx', 'DMXInput', { inputMode: 'DMX512' }), node('max485', 'DmxTransceiver')]
    expect(findUartErrors([sensor, ...dmx], 'esp32:esp32:esp32')).toEqual([])
    expect(findPresenceSensorErrors([sensor, ...dmx], 'esp32:esp32:esp32')).toEqual([])
    // A chip with UART1 alone has nothing left once the radar takes it.
    expect(findDeployBlockingErrors([sensor, ...dmx], [], 'esp32:esp32:esp32c3').join('\n'))
      .toContain('No UART left for DMX512')
  })

  // The radar's fixed UART1 is the one a DIN MIDI interface meets first.
  it('keeps DIN MIDI off a UART another reader owns', () => {
    const sensor = node('radar', 'PresenceInput')
    const wing = node('wing', 'MidiInterface')
    const din = node('midi', 'MidiInput', { midiSource: 'DIN (UART)' })
    expect(findUartErrors([sensor, wing, din], 'esp32:esp32:esp32')).toEqual([])
    expect(findUartErrors([sensor, wing, din], 'esp32:esp32:esp32c3').join('\n')).toContain('No UART left for DIN MIDI')
    // Web MIDI reads no UART at all.
    expect(findUartErrors([sensor, wing, node('web', 'MidiInput')], 'esp32:esp32:esp32c3')).toEqual([])
    // DMX512 and the DFPlayer take the other UARTs, and the jack has none left.
    const dmx = [node('dmx', 'DMXInput', { inputMode: 'DMX512' }), node('max485', 'DmxTransceiver')]
    expect(findUartErrors([sensor, ...dmx, wing, din], 'esp32:esp32:esp32').join('\n'))
      .toContain('No UART left for DIN MIDI')
    expect(findUartErrors([sensor, node('mp3', 'DFPlayerOutput'), wing, din], 'esp32:esp32:esp32').join('\n'))
      .toContain('the DFPlayer Mini has UART2')
    // A second jack is the count rule's: every DIN node reads the first.
    expect(findDeployBlockingErrors([wing, node('wing-b', 'MidiInterface'), din], [], 'esp32:esp32:esp32').join('\n'))
      .toContain('Only one MIDI interface can be read')
  })

  it('claims one RX pin and draws 5 V, ground, and the sensor TX pad', () => {
    const sensor = node('radar', 'PresenceInput', { rxPin: 21 })
    expect(collectPinUses([sensor]).map((use) => [use.propertyKey, use.pin])).toEqual([['rxPin', 21]])
    const [item] = buildHardwareManifest([sensor], [], 'esp32:esp32:esp32').primaryItems
    const pads = partById('hlk-ld2410c-presence-sensor')!.pinLabelsLeftToRight!
    expect(item).toMatchObject({ kind: 'presence-input', supported: true })
    expect(peripheralPowerNet(item)).toBe('v5')
    expect(pads[peripheralPowerPadIndex(item)!]).toBe('VCC')
    expect(pads[peripheralGroundPadIndex(item)]).toBe('GND')
    expect(pads[peripheralSignalPadIndex(item, 0)]).toBe('TX')
  })
})
