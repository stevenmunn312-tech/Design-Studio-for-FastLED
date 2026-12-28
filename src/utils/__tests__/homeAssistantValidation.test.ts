import { afterEach, describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { useNetworkCredentialsStore, type NetworkCredentials } from '../../state/peripherals/networkCredentials'
import { homeAssistantValidationIssues } from '../homeAssistantValidation'
import { buildGraphDiagnostics, findDeployBlockingErrors, validateGraph } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
    // The Board and the bench's parts are not library nodes.
    ?? { label: nodeType, category: 'hardware', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge

const ESP32 = 'esp32:esp32:esp32'
const BOARD = 'board-root'
const setBroker = (patch: Partial<NetworkCredentials>) => useNetworkCredentialsStore.getState().setCredentials(BOARD, patch)
const EFFECTS = ['Party', 'Ocean', 'Lava', 'Forest']

/** A working light on the primary Board: power, brightness and effect all read. */
function light(properties: Record<string, unknown> = { effects: EFFECTS }, wired = ['on', 'brightness', 'effect']) {
  const nodes = [
    node(BOARD, 'Board'), node('ha', 'HomeAssistantInput', properties), node('bank', 'PaletteBank'), node('plasma', 'Plasma'),
    node('out', 'MatrixOutput', { width: 8, height: 8 }),
  ]
  const all = [
    edge('ha', 'on', 'out', 'enabled'), edge('ha', 'brightness', 'out', 'brightness'), edge('ha', 'effect', 'bank', 'select'),
    edge('bank', 'palette', 'plasma', 'paletteIn'), edge('plasma', 'frame', 'out', 'frame'),
  ]
  return { nodes, edges: all.filter((entry) => entry.source !== 'ha' || wired.includes(entry.sourceHandle ?? '')) }
}
const found = (graph: { nodes: StudioNode[]; edges: StudioEdge[] }, fqbn = ESP32) =>
  homeAssistantValidationIssues(graph.nodes, graph.edges, fqbn).map((issue) => `${issue.severity} ${issue.id}`)
/** The gate's lines about this node: everything else in the graph is in order. */
const gate = (graph: { nodes: StudioNode[]; edges: StudioEdge[] }, fqbn = ESP32) =>
  findDeployBlockingErrors(graph.nodes, graph.edges, fqbn).filter((message) => /Home Assistant|MQTT/.test(message))

afterEach(() => useNetworkCredentialsStore.getState().removeCredentials(BOARD))

describe('Home Assistant validation', () => {
  it('is silent without the node, and with one that has all it needs', () => {
    expect(homeAssistantValidationIssues([node('out', 'MatrixOutput')], [], ESP32)).toEqual([])
    setBroker({ mqttHost: 'homeassistant.local', mqttUser: 'studio', mqttPassword: 'p"a\\ss' })
    expect(found(light())).toEqual([])
    for (const fqbn of ['esp32:esp32:esp32s3', 'esp32:esp32:esp32c3', 'esp32:esp32:esp32c6', '']) expect(found(light(), fqbn)).toEqual([])
  })

  it('asks for a broker without stopping the build, and sends the user to the Board', () => {
    const graph = light()
    const [issue] = homeAssistantValidationIssues(graph.nodes, graph.edges, ESP32)
    expect(issue).toMatchObject({
      id: 'home-assistant-broker-missing', severity: 'warning', action: 'open-board-settings', nodeIds: [BOARD],
    })
    expect(found(graph)).toEqual(['warning home-assistant-broker-missing'])
    expect(gate(graph)).toEqual([])
    expect(validateGraph(graph.nodes, graph.edges, ESP32).warnings.filter((message) => message.includes('MQTT'))).toHaveLength(1)
    expect(buildGraphDiagnostics(graph.nodes, graph.edges, { selectedFqbn: ESP32 }))
      .toContainEqual(expect.objectContaining({ id: 'home-assistant-broker-missing', severity: 'warning' }))
  })

  it('stops a build whose broker settings could not reach a broker', () => {
    const graph = light()
    for (const [patch, id] of [
      [{ mqttHost: 'mqtt://ha.local' }, 'home-assistant-broker-host'],
      [{ mqttHost: 'ha.local', mqttUser: 'two\nlines' }, 'home-assistant-broker-user'],
      [{ mqttHost: 'ha.local', mqttPassword: 'x'.repeat(200) }, 'home-assistant-broker-password'],
    ] as const) {
      useNetworkCredentialsStore.getState().removeCredentials(BOARD)
      setBroker(patch)
      expect(found(graph), id).toEqual([`error ${id}`])
      // The gate and Graph Health say it in the same words, and nothing reads the gate differently.
      const lines = gate(graph)
      expect(lines, id).toHaveLength(1)
      expect(lines[0]).toContain('The MQTT broker settings need correcting')
      expect(validateGraph(graph.nodes, graph.edges, ESP32).errors).toEqual(findDeployBlockingErrors(graph.nodes, graph.edges, ESP32))
      expect(buildGraphDiagnostics(graph.nodes, graph.edges, { selectedFqbn: ESP32 }))
        .toContainEqual(expect.objectContaining({ id, severity: 'error', action: 'open-board-settings', nodeIds: [BOARD] }))
    }
  })

  it('names the board it needs in its own words, not the network gate\'s', () => {
    setBroker({ mqttHost: 'ha.local' })
    const graph = light()
    for (const fqbn of ['arduino:avr:uno', 'esp8266:esp8266:nodemcuv2', 'arduino:renesas_uno:unor4wifi']) {
      expect(found(graph, fqbn), fqbn).toEqual(['error home-assistant-board'])
      expect(gate(graph, fqbn), fqbn).toHaveLength(1)
      const all = findDeployBlockingErrors(graph.nodes, graph.edges, fqbn)
      expect(all.some((message) => message.startsWith('Art-Net, sACN, DDP and NTP time sync require')), fqbn).toBe(false)
      expect(buildGraphDiagnostics(graph.nodes, graph.edges, { selectedFqbn: fqbn }).filter((issue) => issue.id.endsWith('-board-network'))).toEqual([])
    }
    // An ESP32 with no radio has the client, but nothing to reach the broker by.
    expect(found(graph, 'esp32:esp32:esp32h2')).toEqual(['error home-assistant-network'])
    expect(homeAssistantValidationIssues(graph.nodes, graph.edges, 'esp32:esp32:esp32h2')[0]).toMatchObject({ action: 'choose-board', nodeIds: ['ha'] })
    expect(found({ nodes: [...graph.nodes, node('eth', 'EthernetModule')], edges: graph.edges }, 'esp32:esp32:esp32h2')).toEqual([])
  })

  it('allows one node on a board', () => {
    setBroker({ mqttHost: 'ha.local' })
    const graph = light()
    const two = { nodes: [...graph.nodes, node('ha2', 'HomeAssistantInput')], edges: graph.edges }
    expect(found(two)).toEqual(['error home-assistant-count'])
    expect(gate(two)).toHaveLength(1)
  })

  it('says what a wire or a name is missing', () => {
    setBroker({ mqttHost: 'ha.local' })
    expect(found(light({ effects: [] }))).toEqual(['warning ha-home-assistant-no-effects'])
    expect(found(light({ effects: EFFECTS }, ['on', 'brightness']))).toEqual(['warning ha-home-assistant-effects-unread'])
    expect(found(light({ effects: EFFECTS }, ['effect']))).toEqual(['warning ha-home-assistant-power'])
    expect(found(light({ effects: EFFECTS }, ['brightness', 'effect']))).toEqual([])
    // Wired to nothing, it is not in the sketch, and the usual disconnected-node card says so.
    expect(found(light({ effects: EFFECTS }, []))).toEqual([])
    expect(gate(light({ effects: [] }))).toEqual([])
  })
})

/** A light dimming a slideshow, with its Controls wired as given: by default, into the show. */
function showLight(showProperties: Record<string, unknown> = {}, wires?: StudioEdge[], extra: StudioNode[] = []) {
  const nodes = [
    node(BOARD, 'Board'), node('ha', 'HomeAssistantInput', { effects: EFFECTS }), node('coll', 'PatternCollection'),
    node('show', 'PatternSlideshow', showProperties), node('out', 'MatrixOutput', { width: 8, height: 8 }), ...extra,
  ]
  const edges = [
    edge('coll', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), edge('ha', 'brightness', 'out', 'brightness'),
    ...(wires ?? [edge('ha', 'controls', 'show', 'controls')]),
  ]
  return { nodes, edges }
}

describe('Home Assistant validation of Controls into a show', () => {
  it('is silent while the Controls drive one show, whatever names the node still holds', () => {
    setBroker({ mqttHost: 'ha.local' })
    expect(found(showLight())).toEqual([])
    // Through Player Controls, into a Music Player.
    expect(found(showLight({}, [edge('ha', 'controls', 'map', 'controlsIn'), edge('map', 'controls', 'player', 'controls')],
      [node('map', 'ControlMap'), node('player', 'PatternMaster')]))).toEqual([])
    // Effect read as well: it is then the show's position, so the node's own names are not asked for.
    expect(found(showLight({}, [edge('ha', 'controls', 'show', 'controls'), edge('ha', 'effect', 'show', 'minTime')]))).toEqual([])
  })

  it('says a Sequence plays no pattern chosen, unless two sets make it Random', () => {
    setBroker({ mqttHost: 'ha.local' })
    const [issue] = homeAssistantValidationIssues(showLight({ order: 'Sequence' }).nodes, showLight({ order: 'Sequence' }).edges, ESP32)
    expect(issue).toMatchObject({ id: 'ha-home-assistant-sequence', severity: 'warning', nodeIds: ['ha', 'show'] })
    expect(issue.message).toContain('The light still shows which pattern is on.')
    expect(gate(showLight({ order: 'Sequence' }))).toEqual([])
    // A Music Player in Sequence order walks its steps the same way.
    expect(found(showLight({}, [edge('ha', 'controls', 'player', 'controls')], [node('player', 'PatternMaster', { order: 'Sequence' })])))
      .toEqual(['warning ha-home-assistant-sequence'])
    // A slideshow that a Pattern Set Switch feeds two sets plays Random in place of a Sequence, and so plays the one chosen.
    const switched = (select: StudioEdge[]) => {
      const nodes = [
        node(BOARD, 'Board'), node('ha', 'HomeAssistantInput'), node('a', 'PatternCollection', { patternIds: ['g0'] }),
        node('b', 'PatternCollection', { patternIds: ['g1'] }), node('sets', 'PatternSetSwitch'),
        node('show', 'PatternSlideshow', { order: 'Sequence' }), node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ]
      const edges = [
        edge('a', 'patternset', 'sets', 'a'), edge('b', 'patternset', 'sets', 'b'), edge('sets', 'patternset', 'show', 'patternset'),
        edge('show', 'frame', 'out', 'frame'), edge('ha', 'brightness', 'out', 'brightness'), edge('ha', 'controls', 'show', 'controls'), ...select,
      ]
      return { nodes, edges }
    }
    expect(found(switched([edge('ha', 'on', 'sets', 'select')]))).toEqual([])
    // With Select unwired the switch passes one set through, and the Sequence stands.
    expect(found(switched([]))).toEqual(['warning ha-home-assistant-sequence'])
  })

  it('says when the Controls reach no show, or more than one', () => {
    setBroker({ mqttHost: 'ha.local' })
    // An LED output takes a bundle and plays no patterns. The node's own names are then unread too.
    expect(found(showLight({}, [edge('ha', 'controls', 'out', 'controls')])))
      .toEqual(['warning ha-home-assistant-controls-idle', 'warning ha-home-assistant-effects-unread'])
    // A Performance Generator plays its own timed show.
    expect(found(showLight({}, [edge('ha', 'controls', 'perf', 'controls')], [node('perf', 'PerformanceGenerator')])))
      .toContain('warning ha-home-assistant-controls-idle')
    const two = showLight({}, [edge('ha', 'controls', 'show', 'controls'), edge('ha', 'controls', 'player', 'controls')], [node('player', 'PatternMaster')])
    const [issue] = homeAssistantValidationIssues(two.nodes, two.edges, ESP32)
    expect(issue).toMatchObject({ id: 'ha-home-assistant-shows', severity: 'warning', nodeIds: ['ha', 'show', 'player'] })
    // None of these stops a build.
    expect(gate(two)).toEqual([])
    expect(gate(showLight({}, [edge('ha', 'controls', 'out', 'controls')]))).toEqual([])
  })
})
