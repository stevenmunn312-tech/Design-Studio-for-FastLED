// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { scrubCredentials } from '../shareCredentials'
import { shareablePattern } from '../shareableContent'
import {
  buildLibraryBundle,
  buildLibraryLink,
  bundledPatternFromLibrary,
  exportLibraryBundle,
  parseLibraryBundle,
  sharedCollectionFromNode,
} from '../libraryBundle'
import { buildShareUrl, readSharedWorkspace } from '../../../utils/shareGraph'
import { ROOT_GRAPH_ID, useGraphStore, type GraphContent, type StudioEdge, type StudioNode } from '../../graphStore'
import { usePatternLibrary, type SavedPattern } from '../../patterns/patternLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}
const edge = (id: string, source: string, target: string) => ({ id, source, target }) as unknown as StudioEdge

const PRIVATE = ['home-network', 'hunter2', 'listener:pw', 'abc123', '10.1.2.3', '10.4.5.6', 'mic-node', 'audio-node', 'board-node']

function content(): GraphContent {
  return {
    nodes: [
      node('board-node', 'Board'),
      node('mic-node', 'MicInput', { i2sWsPin: 25 }),
      node('audio-node', 'Audio'),
      node('g', 'Group', { groupId: 'g1' }),
    ],
    edges: [edge('e1', 'mic-node', 'g')],
  }
}

function registry(): Record<string, GraphContent> {
  return {
    g1: {
      nodes: [
        node('fire', 'Fire', { speed: 2, wifiSsid: 'home-network', wifiPassword: 'hunter2' }),
        node('radio', 'MusicPlayer', { stations: [{ name: 'Jazz', url: 'https://listener:pw@radio.example/stream?fmt=mp3&token=abc123' }] }),
        node('stream', 'StreamOutput', { host: '10.1.2.3', port: 4048 }),
        node('dmx', 'DmxFixture', { sendTo: '10.4.5.6', address: 3 }),
        node('pot', 'PotInput', { pin: 34 }),
      ],
      edges: [edge('e2', 'pot', 'fire')],
    },
  }
}

function pattern(): SavedPattern {
  return { id: 'p', name: 'Shared', createdAt: 1, inputs: [], outputs: [], subgraph: content() }
}

function expectNothingPrivate(value: unknown) {
  const text = JSON.stringify(value)
  for (const word of PRIVATE) expect(text).not.toContain(word)
}

beforeEach(() => {
  localStorage.clear()
  usePatternLibrary.setState({ patterns: [], categories: [] })
  useGraphStore.setState({
    nodes: [], edges: [], activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, g1: { id: 'g1', name: 'Inner' } },
    graphData: registry(),
  })
})

describe('what a shared pattern contains', () => {
  it('holds pattern nodes only, without sign-ins or local network targets', () => {
    const source = registry()
    const shared = shareablePattern(content(), source)
    expect(shared.subgraph.nodes.map((n) => n.id)).toEqual(['g'])
    expect(shared.subgraph.edges).toEqual([])
    expect(shared.groups.g1.nodes.map((n) => n.id)).toEqual(['fire', 'radio', 'stream', 'dmx'])
    expect(shared.groups.g1.edges).toEqual([])
    expectNothingPrivate(shared)
    const properties = Object.fromEntries(shared.groups.g1.nodes.map((n) => [n.id, n.data.properties]))
    expect(properties.fire).toEqual({ speed: 2 })
    expect(properties.radio).toEqual({ stations: [{ name: 'Jazz', url: 'https://radio.example/stream?fmt=mp3' }] })
    expect(properties.stream).toEqual({ host: '192.168.1.50', port: 4048 })
    expect(properties.dmx).toEqual({ sendTo: '', address: 3 })
    // The graph on this machine is left alone.
    expect(source).toEqual(registry())
  })

  it('carries the default for a setting that names a device or its server', () => {
    const graph = {
      nodes: [
        node('light', 'HomeAssistantInput', { name: 'Hall shelf', effects: ['Party'], startOn: false, startBrightness: 0.4 }),
        node('clock', 'RTCInput', { ntpServer: 'time.home.lan', timeSource: 'NTP', timeZone: 'UTC' }),
        node('remote', 'WebRemoteInput', { title: 'Hall remote', controls: [] }),
      ],
      edges: [],
    }
    const [light, clock, remote] = shareablePattern(graph, {}).subgraph.nodes.map((n) => n.data.properties)
    expect(light).toEqual({ name: 'LED Lights', effects: ['Party'], startOn: false, startBrightness: 0.4 })
    expect(clock).toEqual({ ntpServer: 'pool.ntp.org', timeSource: 'NTP', timeZone: 'UTC' })
    expect(remote).toEqual({ title: 'LED Remote', controls: [] })
  })

  it('leaves a graph with nothing to remove as it was', () => {
    const graph = { nodes: [node('n', 'Noise', { url: 'https://example.com/a?b=1' })], edges: [] }
    expect(scrubCredentials(graph).nodes[0]).toBe(graph.nodes[0])
  })

  it('applies to a library file and a library link', () => {
    const bundled = bundledPatternFromLibrary(pattern())
    const file = exportLibraryBundle({ patterns: [bundled] })
    expectNothingPrivate(JSON.parse(file))
    const link = buildLibraryLink(buildLibraryBundle({ patterns: [bundled] }), 'https://example.com/')
    expectNothingPrivate(parseLibraryBundle(link).bundle)
  })

  it('applies to an exported Pattern Collection', () => {
    const collection = sharedCollectionFromNode(node('c', 'PatternCollection', { patternIds: ['g1'] }))
    expect(collection?.patterns).toHaveLength(1)
    expectNothingPrivate(collection)
  })
})

describe('what a project share link contains', () => {
  it('keeps the whole project and leaves sign-ins out', () => {
    const url = buildShareUrl({ ...content(), graphData: registry() })
    window.location.hash = new URL(url).hash
    const workspace = readSharedWorkspace()!.workspace
    history.replaceState(null, '', window.location.pathname)
    expect(workspace.nodes.map((n) => n.id)).toEqual(['board-node', 'mic-node', 'audio-node', 'g'])
    const text = JSON.stringify(workspace)
    for (const word of ['home-network', 'hunter2', 'listener:pw', 'abc123']) expect(text).not.toContain(word)
    expect(text).toContain('10.1.2.3')
  })
})
