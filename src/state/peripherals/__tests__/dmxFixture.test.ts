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
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraphFull } from '../../graphEvaluator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { isPropertyEnabled, isSinkDefinition, libraryDefaults, NODE_LIBRARY, propertyOptions } from '../../nodeLibrary'
import { buildGraphDiagnostics, validateGraph } from '../../../utils/validateGraph'
import {
  dmxAddressIssues, dmxArtNetDestinations, dmxFixtureArtNetTarget, dmxFixtureChannels, dmxFixtureInputs, dmxFixtureTargetInvalid,
  dmxFixtureUniverse, dmxLevelByte, dmxLineFixtures, dmxNetworkSlots, dmxNetworkUniverses, dmxSentFixtures, dmxSentSlots,
} from '../dmxFixture'
import { sacnCid } from '../../../codegen/peripherals/dmxNetworkSenderCpp'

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
    // Red, green and blue together give it a Colour input, ahead of the channels.
    expect(partDerivedInputs('DmxFixture', undefined, { fixturePartId: PAR })?.map((port) => port.id))
      .toEqual(['color', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7'])
    expect(channels.map((channel) => channel.colour)).toEqual([undefined, 'r', 'g', 'b', undefined, undefined, undefined])
    expect(isPropertyEnabled('DmxFixture', 'channelCount', { fixturePartId: PAR })).toBe(false)
    expect(propertyOptions('DmxFixture', 'fixturePartId', { fixturePartId: '' })).toEqual(['', PAR])
  })

  it('numbers channels that would otherwise share a name', () => {
    registerParts([par({ dmxFixture: { channels: [{ role: 'red' }, { role: 'other' }, { role: 'red' }, { role: 'other' }] } } as never)], 'downloaded')
    expect(dmxFixtureChannels({ fixturePartId: PAR })!.map((channel) => channel.label)).toEqual(['Red 1', 'Channel 1', 'Red 2', 'Channel 2'])
    // Red alone is no colour: no Colour input.
    expect(dmxFixtureInputs({ fixturePartId: PAR })!.map((port) => port.id)).toEqual(['ch1', 'ch2', 'ch3', 'ch4'])
    expect(dmxFixtureInputs({ fixturePartId: '', channelCount: 3 })!.map((port) => port.id)).toEqual(['ch1', 'ch2', 'ch3'])
  })

  it('fills every red, green and blue channel from its Colour, and a channel wired on its own wins', () => {
    registerParts([par({ dmxFixture: { channels: [
      { role: 'red' }, { role: 'green' }, { role: 'blue' }, { role: 'red' }, { role: 'green' }, { role: 'blue' }, { role: 'white', default: 9 },
    ] } } as never)], 'downloaded')
    const nodes = [
      board(), transceiver(), node('pick', 'Color', { color: '#ff8000' }), node('half', 'Constant', { value: 0.5 }),
      node('bar', 'DmxFixture', { address: 1, fixturePartId: PAR }), ...led(),
    ]
    const edges = [edge('pick', 'color', 'bar', 'color'), edge('half', 'value', 'bar', 'ch4'), ledWire]
    expect(evaluateGraphFull(nodes, edges, 0).outputs.get('bar')).toMatchObject({
      ch1Byte: 255, ch2Byte: 128, ch3Byte: 0, ch4Byte: 128, ch5Byte: 128, ch6Byte: 0, ch7Byte: 9,
    })
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toMatch(/ {2}_dmxTx\[1\] = n_pick_color\.r;/)
    expect(cpp).toMatch(/ {2}_dmxTx\[3\] = n_pick_color\.b;/)
    expect(cpp).toContain('  _dmxTx[4] = _dmxLevel(')
    expect(cpp).toMatch(/ {2}_dmxTx\[5\] = n_pick_color\.g;/)
    expect(cpp).toContain('  _dmxTx[7] = 9;')
    // No Colour wired: the channels rest at their own bytes.
    expect(generateCpp(nodes, [ledWire])).toContain('  _dmxTx[1] = 0;')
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

  it('lists each fixture on the line, and its channels, on the transceiver', () => {
    const nodes = [
      board(), transceiver(), node('par', 'DmxFixture', { address: 5, channelCount: 3 }), node('dim', 'DmxFixture', { address: 9 }),
      node('wash', 'DmxFixture', { sendOver: 'Art-Net' }), ...led(),
    ]
    const item = buildHardwareManifest(nodes, [], ESP32).items.find((entry) => entry.sourceNodeId === 'max485')!
    expect(item.facts.fixtures).toBe('DMX Fixture par: DMX 5–7; DMX Fixture dim: DMX 9')
    expect(buildHardwareManifest([board(), transceiver(), ...led()], [], ESP32).items
      .find((entry) => entry.sourceNodeId === 'max485')!.facts.fixtures).toBeUndefined()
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

describe('over the network', () => {
  const art = (id: string, properties: Record<string, unknown> = {}) => node(id, 'DmxFixture', { sendOver: 'Art-Net', ...properties })
  const sacn = (id: string, properties: Record<string, unknown> = {}) => node(id, 'DmxFixture', { sendOver: 'sACN', ...properties })
  const ids = (nodes: StudioNode[], fqbn = ESP32) =>
    buildGraphDiagnostics(nodes, [ledWire], { selectedFqbn: fqbn }).filter((issue) => issue.id.includes('dmx')).map((issue) => issue.id)

  it('groups fixtures by protocol and universe, and sends an even count of Art-Net slots', () => {
    expect(dmxFixtureUniverse({ sendOver: 'sACN', universe: 0 })).toBe(1)
    expect(dmxFixtureUniverse({ sendOver: 'Art-Net', universe: 40000 })).toBe(32767)
    expect(dmxFixtureUniverse({ sendOver: 'sACN', universe: 70000 })).toBe(63999)
    const universes = dmxNetworkUniverses([
      sacn('s'), art('a', { universe: 2, address: 1, channelCount: 3 }), art('b', { universe: 2, address: 10 }), art('c'), node('line', 'DmxFixture'),
    ])
    expect(universes.map((universe) => [universe.protocol, universe.universe, universe.fixtures.map((entry) => entry.id), dmxNetworkSlots(universe)]))
      .toEqual([['Art-Net', 0, ['c'], 2], ['Art-Net', 2, ['a', 'b'], 10], ['sACN', 1, ['s'], 1]])
    expect(dmxLineFixtures([art('a'), node('line', 'DmxFixture')]).map((entry) => entry.id)).toEqual(['line'])
  })

  it('sends Art-Net on the board\'s network, with no transceiver and no line sender', () => {
    const nodes = [board(), node('wave', 'Wave'), art('par', { universe: 3, address: 2, channelCount: 3 }), ...led()]
    const cpp = generateCpp(nodes, [edge('wave', 'result', 'par', 'ch1'), ledWire])
    expect(cpp).toContain('static uint8_t _dmxArt_3[4] = {0};')
    expect(cpp).toContain('  _dmxArt_3[1] = _dmxLevel(')
    expect(cpp).toContain('  _dmxArt_3[2] = 0;')
    expect(cpp).toContain('  _dmxArtSend(IPAddress(255, 255, 255, 255), 3, _dmxArtNext(&_dmxArt_3Seq), _dmxArt_3, 4);')
    expect(cpp).toContain('_dmxNetUdp.beginPacket(to, 6454);')
    expect(cpp).toContain('_netEnsureConnected()')
    expect(cpp.split('  _dmxNetSend();').length - 1).toBe(1)
    expect(cpp.split('static inline uint8_t _dmxLevel(').length - 1).toBe(1)
    // Only the protocol in use is emitted, and nothing of the line.
    expect(cpp).not.toContain('_dmxSacnSend')
    expect(cpp).not.toContain('_dmxTx')
    expect(cpp).not.toContain('_dmxOut')
  })

  it('multicasts sACN from a fixed source, and the line sender keeps its own fixtures', () => {
    const nodes = [
      board(), transceiver(), node('wave', 'Wave'), sacn('wash', { address: 1, channelCount: 2 }), node('par', 'DmxFixture', { address: 1 }), ...led(),
    ]
    const cpp = generateCpp(nodes, [edge('wave', 'result', 'wash', 'ch2'), ledWire])
    expect(cpp).toContain('  _dmxSacnSend(1, &_dmxSacn_1Seq, _dmxSacn_1, 2);')
    expect(cpp).toContain('IPAddress(239, 255, universe >> 8, universe & 0xff), 5568')
    expect(cpp).toContain('memcpy(head + 4, "ASC-E1.17\\0\\0\\0", 12);')
    expect(cpp).toContain('strncpy((char *)head + 44, "fastled-board", 63);')
    expect(cpp).toMatch(/static const uint8_t _dmxSacnCid\[16\] = \{ (0x[0-9a-f]{2}, ){15}0x[0-9a-f]{2} \};/)
    expect(cpp).not.toContain('_dmxArtSend')
    expect(cpp).toContain('static uint8_t _dmxTx[25] = {0};')
    expect(cpp).toContain('  _dmxTx[1] = 0;')
    expect(cpp).toContain('  _dmxSacn_1[0] = 0;')
    expect(cpp).toContain('  _dmxSacn_1[1] = _dmxLevel(')
    // Both senders share the one level helper.
    expect(cpp.split('static inline uint8_t _dmxLevel(').length - 1).toBe(1)
    const cid = sacnCid('board:fastled-board')
    expect(cid).toEqual(sacnCid('board:fastled-board'))
    expect(cid).not.toEqual(sacnCid('board-2:fastled-board-2'))
    expect([cid[6] >> 4, cid[8] >> 6]).toEqual([4, 2])
  })

  it('needs no transceiver or ESP32, only a board with a network, and checks addresses per universe', () => {
    expect(ids([board(), art('par'), ...led()])).toEqual([])
    expect(ids([board(), art('par'), ...led()], 'arduino:avr:uno')).toEqual([])
    expect(buildGraphDiagnostics([board(), art('par'), ...led()], [ledWire], { selectedFqbn: 'arduino:avr:uno' })
      .map((issue) => issue.id)).toContain('par-board-network')
    // A network fixture beside a line reader leaves the transceiver to it.
    expect(ids([board(), transceiver(), node('dmx', 'DMXInput', { inputMode: 'DMX512' }), art('par'), ...led()]))
      .not.toContain('dmx-fixture-direction')
    // One address on two universes is two channels; on one universe, one.
    expect(ids([board(), transceiver(), art('a'), art('b', { universe: 1 }), node('c', 'DmxFixture'), ...led()])).toEqual([])
    expect(ids([board(), art('a', { channelCount: 2 }), art('b', { address: 2 }), ...led()])).toContain('dmx-fixture-overlap-a-b')
  })
})

describe('Art-Net sent to one node', () => {
  const art = (id: string, properties: Record<string, unknown> = {}) => node(id, 'DmxFixture', { sendOver: 'Art-Net', ...properties })
  const ids = (nodes: StudioNode[]) =>
    buildGraphDiagnostics(nodes, [ledWire], { selectedFqbn: ESP32 }).filter((issue) => issue.id.includes('dmx')).map((issue) => issue.id)

  it('reads Send to as an address, and offers it for Art-Net only', () => {
    expect(dmxFixtureArtNetTarget({ sendTo: ' 192.168.1.60 ' })).toEqual([192, 168, 1, 60])
    for (const sendTo of ['', '0.0.0.0', '192.168.1', '192.168.1.256', '192.168..1', 'node.local']) {
      expect(dmxFixtureArtNetTarget({ sendTo }), sendTo).toBeNull()
    }
    expect(dmxFixtureTargetInvalid({ sendOver: 'Art-Net', sendTo: '' })).toBe(false)
    expect(dmxFixtureTargetInvalid({ sendOver: 'Art-Net', sendTo: '0.0.0.0' })).toBe(true)
    expect(dmxFixtureTargetInvalid({ sendOver: 'Art-Net', sendTo: 'node.local' })).toBe(true)
    // Kept, and never read, on a fixture sent any other way.
    expect(dmxFixtureTargetInvalid({ sendOver: 'sACN', sendTo: 'node.local' })).toBe(false)
    expect(libraryDefaults('DmxFixture').sendTo).toBe('')
    expect(isPropertyEnabled('DmxFixture', 'sendTo', { sendOver: 'Art-Net' })).toBe(true)
    expect(isPropertyEnabled('DmxFixture', 'sendTo', { sendOver: 'sACN' })).toBe(false)
    expect(isPropertyEnabled('DmxFixture', 'sendTo', { sendOver: 'DMX line' })).toBe(false)
  })

  it('sends a universe to each node its fixtures name, or broadcasts it if any names none', () => {
    const universe = (nodes: StudioNode[]) => dmxNetworkUniverses(nodes)[0]
    const named = [art('a', { sendTo: '10.0.0.5' }), art('b', { address: 5, sendTo: '10.0.0.6' }), art('c', { address: 9, sendTo: '10.0.0.5' })]
    expect(dmxArtNetDestinations(universe(named))).toEqual([[10, 0, 0, 5], [10, 0, 0, 6]])
    expect(dmxArtNetDestinations(universe([...named, art('d', { address: 12 })]))).toEqual([[255, 255, 255, 255]])
  })

  it('sends one sequence number a frame to every node', () => {
    const one = generateCpp([board(), art('par', { universe: 1, sendTo: '192.168.1.60' }), ...led()], [ledWire])
    expect(one).toContain('  _dmxArtSend(IPAddress(192, 168, 1, 60), 1, _dmxArtNext(&_dmxArt_1Seq), _dmxArt_1, 2);')
    expect(one).not.toContain('IPAddress(255, 255, 255, 255)')
    const two = generateCpp([board(), art('a', { sendTo: '10.0.0.5' }), art('b', { address: 2, sendTo: '10.0.0.6' }), ...led()], [ledWire])
    expect(two).toContain([
      '    uint8_t seq = _dmxArtNext(&_dmxArt_0Seq);',
      '    _dmxArtSend(IPAddress(10, 0, 0, 5), 0, seq, _dmxArt_0, 2);',
      '    _dmxArtSend(IPAddress(10, 0, 0, 6), 0, seq, _dmxArt_0, 2);',
    ].join('\n'))
  })

  it('refuses a Send to that is no address, and warns of a universe broadcast past the named nodes', () => {
    expect(ids([board(), art('par', { sendTo: '192.168.1.60' }), ...led()])).toEqual([])
    expect(ids([board(), art('par', { sendTo: 'node.local' }), ...led()])).toEqual(['par-dmx-fixture-target'])
    expect(validateGraph([board(), art('par', { sendTo: '300.1.1.1' }), ...led()], [ledWire], ESP32).errors.join('\n'))
      .toContain('sends to an address that is not one')
    const mixed = buildGraphDiagnostics([board(), art('a', { sendTo: '10.0.0.5' }), art('b', { address: 2 }), ...led()], [ledWire], { selectedFqbn: ESP32 })
      .find((issue) => issue.id === 'dmx-fixture-broadcast-0')
    expect(mixed?.severity).toBe('warning')
    expect(mixed?.message).toContain('instead of sent to 10.0.0.5 alone')
    // Fixtures on separate universes do not share a packet.
    expect(ids([board(), art('a', { sendTo: '10.0.0.5' }), art('b', { universe: 1 }), ...led()])).toEqual([])
  })
})
