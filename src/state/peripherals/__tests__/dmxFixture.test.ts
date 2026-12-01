// A DMX fixture on the board's DMX512 line: the part that lists its channels,
// the node's ports and addresses, what the sketch sends and what refuses a build.
import { afterEach, describe, expect, it } from 'vitest'
import { allocateUarts } from '../../../build/pins/uartAssignment'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { partOptionsFor } from '../../../build/parts/partOptions'
import { keepsSavedPorts, partDerivedInputs } from '../../../build/parts/partPorts'
import { collectSavedParts } from '../../../build/parts/signedParts'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraphFull } from '../../graphEvaluator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { isPropertyEnabled, isSinkDefinition, libraryDefaults, NODE_LIBRARY, propertyOptions } from '../../nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../../../utils/validateGraph'
import {
  dmxAddressIssues, dmxFixtureChannels, dmxFixtureInputs, dmxLevelByte, dmxSentFixtures, dmxSentSlots,
} from '../dmxFixture'

afterEach(() => resetRegisteredPartsForTests())

const PAR = 'test-rgbw-par-7ch'
const ESP32 = 'esp32:esp32:esp32'

function par(extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: PAR, label: 'Test RGBW par, 7-channel mode',
    partTypes: ['DmxTransceiver'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/manual' }],
    dimensionsMm: { width: 180, height: 180 }, pinLabelsLeftToRight: [], supplyRail: 'none',
    dmxFixture: {
      channels: [
        { role: 'dimmer', default: 255 }, { role: 'red' }, { role: 'green' }, { role: 'blue' }, { role: 'white' },
        { role: 'strobe' }, { role: 'mode', label: 'Program' },
      ],
      watts: 60,
    },
    ...extra,
  } as PartManifest
}

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: `${definition.label} ${id}`, nodeType, category: definition.category, properties: merged,
      inputs: partDerivedInputs(nodeType, merged.partId, merged) ?? definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const board = () => node('board', 'Board', { profileId: 'esp32-devkit-v1' })
const transceiver = () => node('max485', 'DmxTransceiver', { dmxTxPin: 17, dmxRxPin: 16, dmxEnablePin: 21 })
const led = () => [node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })]
const ledWire = edge('fill', 'frame', 'out', 'frame')

describe('the dmxFixture block', () => {
  it('passes as an accessory of the transceiver type, and needs format 2', () => {
    expect(validatePartManifest(par(), 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(par() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(par({ manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
  })

  it('refuses an unknown role, a byte out of range and more channels than the node draws', () => {
    const bad = (channels: unknown) => validatePartManifest(par({ dmxFixture: { channels } } as never), 'downloaded').status
    expect(bad([{ role: 'laser' }])).toBe('invalid')
    expect(bad([{ role: 'dimmer', default: 256 }])).toBe('invalid')
    expect(bad([])).toBe('invalid')
    expect(bad(Array.from({ length: 33 }, () => ({ role: 'other' })))).toBe('invalid')
  })

  it('is never offered as a transceiver', () => {
    registerParts([par()], 'downloaded')
    expect(partOptionsFor('DmxTransceiver').map((option) => option.id)).not.toContain(PAR)
  })
})

describe('the DMX Fixture node', () => {
  it('is a sink, so the evaluator and the generator keep it', () => {
    expect(isSinkDefinition(NODE_LIBRARY.find((entry) => entry.type === 'DmxFixture')!)).toBe(true)
  })

  it('is a plain run of numbered channels while it names no part', () => {
    expect(dmxFixtureInputs({ channelCount: 3 })).toEqual([
      { id: 'ch1', label: 'Channel 1', dataType: 'float' },
      { id: 'ch2', label: 'Channel 2', dataType: 'float' },
      { id: 'ch3', label: 'Channel 3', dataType: 'float' },
    ])
    expect(dmxFixtureInputs({})).toHaveLength(1)
    expect(dmxFixtureInputs({ channelCount: 99 })).toHaveLength(32)
    expect(isPropertyEnabled('DmxFixture', 'channelCount', { fixturePartId: '' })).toBe(true)
  })

  it('takes its channels, names and resting bytes from the part it names', () => {
    registerParts([par()], 'downloaded')
    const channels = dmxFixtureChannels({ fixturePartId: PAR, channelCount: 2 })!
    expect(channels.map((channel) => channel.label)).toEqual(['Dimmer', 'Red', 'Green', 'Blue', 'White', 'Strobe', 'Program'])
    expect(channels.map((channel) => channel.defaultByte)).toEqual([255, 0, 0, 0, 0, 0, 0])
    expect(partDerivedInputs('DmxFixture', undefined, { fixturePartId: PAR })?.map((port) => port.id))
      .toEqual(['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7'])
    expect(isPropertyEnabled('DmxFixture', 'channelCount', { fixturePartId: PAR })).toBe(false)
    expect(propertyOptions('DmxFixture', 'fixturePartId', { fixturePartId: '' })).toEqual(['', PAR])
  })

  it('numbers channels that would otherwise share a name', () => {
    registerParts([par({ dmxFixture: { channels: [{ role: 'red' }, { role: 'other' }, { role: 'red' }, { role: 'other' }] } } as never)], 'downloaded')
    expect(dmxFixtureChannels({ fixturePartId: PAR })!.map((channel) => channel.label)).toEqual(['Red 1', 'Channel 1', 'Red 2', 'Channel 2'])
  })

  it('keeps its saved ports for a part this version does not have, and still lists it', () => {
    const properties = { fixturePartId: 'someone-elses-mover' }
    expect(dmxFixtureInputs(properties)).toBeNull()
    expect(keepsSavedPorts('DmxFixture', properties)).toBe(true)
    expect(keepsSavedPorts('DmxFixture', { fixturePartId: '' })).toBe(false)
    expect(propertyOptions('DmxFixture', 'fixturePartId', properties)).toEqual(['', 'someone-elses-mover'])
  })

  it('carries a downloaded fixture part in the save', () => {
    registerParts([par()], 'downloaded')
    expect(Object.keys(collectSavedParts([node('par', 'DmxFixture', { fixturePartId: PAR })]))).toContain(PAR)
  })
})

describe('levels and addresses', () => {
  it('sends a level as a byte, held to the range', () => {
    expect([0, 0.5, 1, -3, 7, Number.NaN].map(dmxLevelByte)).toEqual([0, 128, 255, 0, 255, 0])
  })

  it('sends as many slots as the fixtures use, and never fewer than 24', () => {
    expect(dmxSentSlots([node('a', 'DmxFixture', { address: 1 })])).toBe(24)
    expect(dmxSentSlots([node('a', 'DmxFixture', { address: 100, channelCount: 8 })])).toBe(107)
    expect(dmxSentSlots([node('a', 'DmxFixture', { address: 510, channelCount: 8 })])).toBe(512)
  })

  it('finds two fixtures on one channel and a fixture past channel 512', () => {
    const label = (entry: StudioNode) => entry.id
    const issues = dmxAddressIssues([
      node('a', 'DmxFixture', { address: 1, channelCount: 4 }),
      node('b', 'DmxFixture', { address: 4, channelCount: 2 }),
      node('c', 'DmxFixture', { address: 6 }),
      node('d', 'DmxFixture', { address: 510, channelCount: 8 }),
    ], label)
    expect(issues.map((issue) => [issue.id, issue.nodeIds])).toEqual([['range', ['d']], ['overlap', ['a', 'b']]])
    expect(issues[0].fix).toContain('505')
    expect(issues[1].detail).toContain('channel 4')
    expect(issues[1].fix).toContain('address 5')
  })
})

describe('the sketch', () => {
  const graph = () => ({
    nodes: [board(), transceiver(), node('wave', 'Wave'), node('par', 'DmxFixture', { address: 5, channelCount: 3 }), ...led()],
    edges: [edge('wave', 'result', 'par', 'ch1'), edge('wave', 'result', 'par', 'ch3'), ledWire],
  })

  it('opens the transceiver to send and writes each channel into the one packet', () => {
    const { nodes, edges } = graph()
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static uint8_t _dmxTx[25] = {0};')
    expect(cpp).toContain('  digitalWrite(21, HIGH);  // driver on: this board sends DMX')
    expect(cpp).toContain('  _dmxOut.begin(250000, SERIAL_8N2, -1, 17);')
    expect(cpp).toContain('  _dmxTx[5] = _dmxLevel(')
    expect(cpp).toContain('  _dmxTx[6] = 0;')
    expect(cpp).toContain('  _dmxTx[7] = _dmxLevel(')
    expect(cpp.split('  _dmxSend();').length - 1).toBe(1)
    expect(cpp.indexOf('  _dmxSend();')).toBeGreaterThan(cpp.indexOf('  _dmxTx[7] = '))
    expect(cpp).not.toContain('_dmxIsr')
  })

  it('rests an unwired channel at the part\'s own byte', () => {
    registerParts([par()], 'downloaded')
    const cpp = generateCpp(
      [board(), transceiver(), node('wave', 'Wave'), node('par', 'DmxFixture', { address: 1, fixturePartId: PAR }), ...led()],
      [edge('wave', 'result', 'par', 'ch2'), ledWire],
    )
    expect(cpp).toContain('  _dmxTx[1] = 255;')
    expect(cpp).toContain('  _dmxTx[2] = _dmxLevel(')
    expect(cpp).toContain('  _dmxTx[7] = 0;')
  })

  it('carries no sender without a transceiver, beside a DMX512 reader, or with no fixture', () => {
    const { nodes, edges } = graph()
    expect(generateCpp(nodes.filter((entry) => entry.id !== 'max485'), edges)).not.toContain('_dmxTx')
    expect(generateCpp(nodes.filter((entry) => entry.id !== 'par'), [ledWire])).not.toContain('_dmxTx')
    const reading = [...nodes, node('dmx', 'DMXInput', { inputMode: 'DMX512' })]
    expect(dmxSentFixtures(reading)).toEqual([])
    expect(generateCpp(reading, edges)).not.toContain('_dmxTx')
  })

  it('gives the sending transceiver a UART of its own', () => {
    const { nodes } = graph()
    expect(allocateUarts(nodes, ESP32).ports.get('dmx')).toBe(1)
    expect(allocateUarts(nodes.filter((entry) => entry.id !== 'par'), ESP32).ports.has('dmx')).toBe(false)
  })

  it('previews the byte the sketch would send', () => {
    registerParts([par()], 'downloaded')
    const nodes = [node('half', 'Constant', { value: 0.5 }), node('par', 'DmxFixture', { fixturePartId: PAR })]
    const result = evaluateGraphFull(nodes, [edge('half', 'value', 'par', 'ch2')], 0)
    expect(result.outputs.get('par')).toMatchObject({ ch1Byte: 255, ch2Byte: 128, ch3Byte: 0 })
  })
})

describe('validation', () => {
  const ids = (nodes: StudioNode[], fqbn = ESP32) =>
    buildGraphDiagnostics(nodes, [ledWire], { selectedFqbn: fqbn }).filter((issue) => issue.id.includes('dmx')).map((issue) => issue.id)

  it('passes a fixture on a transceiver, with the transceiver counted as used', () => {
    expect(ids([board(), transceiver(), node('par', 'DmxFixture'), ...led()])).toEqual([])
  })

  it('offers a transceiver to a fixture that has none', () => {
    const nodes = [board(), node('par', 'DmxFixture'), ...led()]
    const issue = buildGraphDiagnostics(nodes, [ledWire], { selectedFqbn: ESP32 }).find((entry) => entry.id === 'dmx-fixture-transceiver')!
    expect(issue.severity).toBe('error')
    expect(issue.repair).toMatchObject({ kind: 'add-bench-part', nodeType: 'DmxTransceiver', boardId: 'board' })
    expect(validateGraph(nodes, [ledWire], ESP32).errors.join('\n')).toContain('no DMX transceiver to send through')
  })

  it('refuses reading and sending on one transceiver', () => {
    expect(ids([board(), transceiver(), node('dmx', 'DMXInput', { inputMode: 'DMX512' }), node('par', 'DmxFixture'), ...led()]))
      .toContain('dmx-fixture-direction')
    // A network DMX node does not use the line.
    expect(ids([board(), transceiver(), node('dmx', 'DMXInput', { inputMode: 'Art-Net' }), node('par', 'DmxFixture'), ...led()]))
      .not.toContain('dmx-fixture-direction')
  })

  it('refuses a board that is not an ESP32', () => {
    expect(ids([board(), transceiver(), node('par', 'DmxFixture'), ...led()], 'arduino:avr:uno')).toContain('dmx-fixture-board')
  })

  it('refuses shared channels and warns of a fixture part it does not have', () => {
    const found = ids([
      board(), transceiver(), node('a', 'DmxFixture', { address: 1, channelCount: 4 }), node('b', 'DmxFixture', { address: 3 }),
      node('c', 'DmxFixture', { address: 20, fixturePartId: 'someone-elses-mover' }), ...led(),
    ])
    expect(found).toContain('dmx-fixture-overlap-a-b')
    expect(found).toContain('c-dmx-fixture-part')
  })
})
