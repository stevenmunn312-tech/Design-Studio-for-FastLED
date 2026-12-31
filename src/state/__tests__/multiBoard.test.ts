import { describe, it, expect, beforeEach } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, clearStashedGraphHistory, rootGraphNodes, boardPartitionOf } from '../graphStore'
import type { StudioNode, StudioEdge } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import { useUiStore } from '../uiStore'
import { ROOT_BOARD_NODE_ID } from '../../build/hardware'
import { boardLinkSchema } from '../../build/boardPartition'
import { generateCpp } from '../../codegen/cppGenerator'
import { buildBoardDiagnostics, buildDiagnosticsForBoard, findDeployBlockingErrorsForBoard, validateBoards } from '../../utils/multiBoardValidation'
import type { DisplayDocument, DisplayWidget } from '../displays/displayDocument'
import { createPhoneDocument } from '../displays/phoneDocument'
import { syncDisplayNodesInContent } from '../displayNodeSync'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

function edge(id: string, source: string, sh: string, target: string, th: string): StudioEdge {
  return { id, source, target, sourceHandle: sh, targetHandle: th } as unknown as StudioEdge
}

function reset(nodes: StudioNode[] = [], edges: StudioEdge[] = []) {
  useGraphStore.setState({
    nodes, edges, selectedNodeId: null, clipboard: null,
    activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {},
    buildProfile: undefined,
    trusted: true,
    performanceDeck: { pins: [], scenes: [], midiBindings: [], keyBindings: [] },
    displayDocuments: {},
    panicActive: false,
    panicRestoreValues: null,
  })
  useUiStore.setState({ activeBoardId: ROOT_BOARD_NODE_ID })
  clearStashedGraphHistory()
}

const boards = () => rootGraphNodes(useGraphStore.getState()).filter((n) => n.data.nodeType === 'Board')
const boardProps = (id: string) => boards().find((n) => n.id === id)?.data.properties as Record<string, unknown> | undefined

describe('graphStore — multi-board', () => {
  beforeEach(() => reset())

  it('keeps an extra Board on load and normalises it like the primary', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin', brightness: 90 }),
      node('board-2', 'Board', { profileId: '', clockSync: 'nonsense', usePsram: true }),
      node('p', 'SolidColor'),
    ], [])
    const second = boards().find((n) => n.id === 'board-2')
    expect(boards().map((n) => n.id)).toEqual(['board-root', 'board-2'])
    expect(second?.hidden).toBe(true)
    expect(second?.selectable).toBe(false)
    expect(second?.draggable).toBe(false)
    const props = second?.data.properties as Record<string, unknown>
    expect(props.profileId).toBe('esp32-generic-devkit-38pin')
    expect(props.clockSync).toBe('off')
    expect(props.brightness).toBe(128)
    expect(props.usePsram).toBeUndefined()
    expect(boardProps('board-root')?.brightness).toBe(90)
    expect(boardProps('board-root')?.clockSync).toBe('off')
    // Loading lands on the primary board.
    expect(useUiStore.getState().activeBoardId).toBe('board-root')
  })

  it('addBoard takes the smallest free id and follows a leading primary', () => {
    useGraphStore.getState().loadGraph([node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' })], [])
    expect(useGraphStore.getState().addBoard()).toBe('board-2')
    expect(useGraphStore.getState().addBoard()).toBe('board-3')
    expect(boardProps('board-2')?.clockSync).toBe('off')
    expect(boards().find((n) => n.id === 'board-3')?.hidden).toBe(true)

    useGraphStore.getState().setBoardClockSync(true)
    expect(boardProps('board-root')?.clockSync).toBe('leader')
    expect(boardProps('board-2')?.clockSync).toBe('follower')
    expect(boardProps('board-3')?.clockSync).toBe('follower')

    expect(useGraphStore.getState().addBoard('esp32-generic-devkit-38pin')).toBe('board-4')
    expect(boardProps('board-4')?.clockSync).toBe('follower')

    useGraphStore.getState().setBoardClockSync(false)
    expect(boards().every((n) => n.data.properties.clockSync === 'off')).toBe(true)

    useGraphStore.getState().removeBoard('board-2')
    expect(useGraphStore.getState().addBoard()).toBe('board-2')
  })

  it('removeBoard takes the board, its parts and their wires, and refuses the primary', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('p', 'SolidColor'),
      node('outA', 'MatrixOutput'),
      node('outB', 'MatrixOutput', { boardId: 'board-2' }),
      node('potB', 'PotInput', { boardId: 'board-2' }),
    ], [
      edge('e1', 'p', 'color', 'outA', 'frame'),
      edge('e2', 'p', 'color', 'outB', 'frame'),
    ])
    useUiStore.getState().setActiveBoardId('board-2')

    useGraphStore.getState().removeBoard('board-root')
    expect(boards().map((n) => n.id)).toEqual(['board-root', 'board-2'])

    useGraphStore.getState().removeBoard('board-2')
    const ids = useGraphStore.getState().nodes.map((n) => n.id)
    expect(ids).toEqual(['board-root', 'p', 'outA'])
    expect(useGraphStore.getState().edges.map((e) => e.id)).toEqual(['e1'])
    // The active board cannot stay on a board that is gone.
    expect(useUiStore.getState().activeBoardId).toBe('board-root')
  })

  it('addNode stamps boardId only when a non-primary board is active', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
    ], [])

    useGraphStore.getState().addNode(node('pot1', 'PotInput'))
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'pot1')?.data.properties.boardId).toBeUndefined()

    useUiStore.getState().setActiveBoardId('board-2')
    useGraphStore.getState().addNode(node('pot2', 'PotInput'))
    useGraphStore.getState().addNode(node('pat', 'SolidColor'))
    useGraphStore.getState().addNode(node('pot3', 'PotInput', { boardId: 'board-root' }))
    const props = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)?.data.properties
    expect(props('pot2')?.boardId).toBe('board-2')
    expect(props('pat')?.boardId).toBeUndefined()
    expect(props('pot3')?.boardId).toBe('board-root')

    // A stale active board (no such Board node) stamps nothing.
    useUiStore.getState().setActiveBoardId('board-9')
    useGraphStore.getState().addNode(node('pot4', 'PotInput'))
    expect(props('pot4')?.boardId).toBeUndefined()
  })

  it('stamps a network endpoint added to the root graph, not one inside a group', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
    ], [])
    useUiStore.getState().setActiveBoardId('board-2')
    useGraphStore.getState().addNode(node('remote', 'WebRemoteInput'))
    useGraphStore.getState().addNode(node('stream', 'StreamOutput'))
    const rootProps = (id: string) => rootGraphNodes(useGraphStore.getState()).find((n) => n.id === id)?.data.properties
    expect(rootProps('remote')?.boardId).toBe('board-2')
    expect(rootProps('stream')?.boardId).toBe('board-2')

    // Inside a group, with the two boards stashed in the root graph.
    const { nodes, edges } = useGraphStore.getState()
    useGraphStore.setState({ activeGraphId: 'group-1', nodes: [], edges: [], graphData: { [ROOT_GRAPH_ID]: { nodes, edges } } })
    expect(boards()).toHaveLength(2)
    useGraphStore.getState().addNode(node('dmx', 'DMXInput'))
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'dmx')?.data.properties.boardId).toBeUndefined()
  })

  it('removeBoard moves the network endpoints on it to the primary, keeping their wires', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('outA', 'MatrixOutput'),
      node('ddp', 'DdpInput', { boardId: 'board-2' }),
      node('dmx', 'DMXInput', { boardId: 'board-root' }),
    ], [edge('e1', 'ddp', 'frame', 'outA', 'frame')])
    useGraphStore.getState().removeBoard('board-2')
    const props = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)?.data.properties
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(['board-root', 'outA', 'ddp', 'dmx'])
    expect(props('ddp') && 'boardId' in props('ddp')!).toBe(false)
    expect(props('dmx')?.boardId).toBe('board-root')
    expect(useGraphStore.getState().edges.map((e) => e.id)).toEqual(['e1'])
  })

  it('a one-board project never stamps, so its save reads as before', () => {
    useGraphStore.getState().loadGraph([node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' })], [])
    useUiStore.getState().setActiveBoardId('board-root')
    useGraphStore.getState().addNode(node('pot1', 'PotInput'))
    expect(useGraphStore.getState().nodes.find((n) => n.id === 'pot1')?.data.properties.boardId).toBeUndefined()
  })

  it('the partition selector is stable across unrelated store updates', () => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
      node('p', 'SolidColor'),
      node('outB', 'MatrixOutput', { boardId: 'board-2' }),
    ], [edge('e1', 'p', 'color', 'outB', 'frame')])

    const first = boardPartitionOf(useGraphStore.getState(), 'board-2')
    expect(first.board?.id).toBe('board-2')
    expect(first.nodes.map((n) => n.id)).toEqual(['board-2', 'p', 'outB'])

    useGraphStore.setState({ selectedNodeId: 'p', clipboard: null })
    expect(boardPartitionOf(useGraphStore.getState(), 'board-2')).toBe(first)
    // Another board's partition is cached on its own.
    expect(boardPartitionOf(useGraphStore.getState(), 'board-root')).not.toBe(first)
    expect(boardPartitionOf(useGraphStore.getState(), 'board-2')).toBe(first)

    useGraphStore.getState().addNode(node('q', 'Rainbow'))
    const after = boardPartitionOf(useGraphStore.getState(), 'board-2')
    expect(after).not.toBe(first)
    // A node no board reaches lands in every partition.
    expect(after.nodes.map((n) => n.id)).toEqual(['board-2', 'p', 'outB', 'q'])
  })
})

describe('removeBoard and the performance deck', () => {
  it('drops the bindings of pins that left with the board', () => {
    reset([
      node('board-root', 'Board'), node('board-2', 'Board'),
      node('outB', 'MatrixOutput', { boardId: 'board-2', brightness: 100 }),
    ])
    const store = () => useGraphStore.getState()
    store().pinProperty('outB', 'brightness')
    const pinId = store().performanceDeck.pins[0].id
    store().addKeyBinding({ combo: 'F7', action: { type: 'pinNudge', pinId, direction: 1 } as never })
    store().addMidiBinding({ message: 'cc', channel: 0, number: 1, target: { kind: 'pin', pinId } })

    store().removeBoard('board-2')

    expect(store().performanceDeck).toMatchObject({ pins: [], keyBindings: [], midiBindings: [] })
  })
})

describe('a phone page fed from another board', () => {
  const ESP32 = 'esp32:esp32:esp32'
  const targets = { 'board-root': ESP32, 'board-2': ESP32 }
  const on2 = { boardId: 'board-2' }
  type Shown = Pick<DisplayWidget, 'id' | 'type' | 'label'> & { source?: string }

  /** Board 1 serves the page and drives LEDs; `parts` and `wires` feed it from Board 2. */
  function linkedPage(widgets: Shown[], parts: StudioNode[], wires: StudioEdge[]) {
    const page: DisplayDocument = { ...createPhoneDocument('page', []), widgets: widgets.map(({ source, ...widget }, index) => ({
      ...widget, properties: { ...(source ? { source } : {}) } as DisplayWidget['properties'], bounds: { x: 0, y: index * 56, width: 200, height: 48 } })) }
    const displayDocuments = { page }
    const { nodes, edges } = syncDisplayNodesInContent({ nodes: [
      node('board-root', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('board-2', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
      node('r', 'WebRemoteInput', { displayId: 'page' }), ...parts,
    ].map((entry) => ({ ...entry, data: { ...entry.data, label: NODE_LIBRARY.find(({ type }) => type === entry.data.nodeType)!.label } })), edges: [edge('fill', 'fill', 'frame', 'out', 'frame'), ...wires] }, displayDocuments)
    reset(nodes, edges)
    const sketch = (boardId: string) => {
      const part = boardPartitionOf(useGraphStore.getState(), boardId)
      return generateCpp(part.nodes, part.edges, {}, { displayDocuments })
    }
    const cards = () => buildBoardDiagnostics(nodes, edges, { targets, displayDocuments })
    return { nodes, edges, displayDocuments, sketch, cards }
  }

  it('carries a live number from another board over the link', () => {
    const page = linkedPage([{ id: 'turns', type: 'Numeric Readout', label: 'Turns' }],
      [node('enc', 'EncoderInput', on2)], [edge('turns', 'enc', 'position', 'r', 'widget:turns:value')])
    expect(boardLinkSchema(page.nodes, page.edges).slots).toMatchObject([
      { senderBoardId: 'board-2', sourceNodeId: 'enc', dataType: 'float', receivers: [{ boardId: 'board-root', nodeId: 'r', handle: 'widget:turns:value' }] }])
    expect(page.sketch('board-root')).toMatch(/_wrLive_r\[0\] = _lnkUp\w* \? \(float\)\(n_board_link_in_enc_position_value\) : NAN;/)
    expect(page.cards().filter((card) => card.nodeIds.includes('r'))).toEqual([])
  })

  it('carries the fields its page reads of a linked screen reading, and no more', () => {
    const page = linkedPage([
      { id: 'volts', type: 'Numeric Readout', label: 'Volts', source: 'volts' }, { id: 'song', type: 'Text', label: 'Song', source: 'title' },
    ], [node('power', 'PowerMonitorInput', on2)], [edge('w', 'power', 'display', 'r', 'display')])
    expect(boardLinkSchema(page.nodes, page.edges).slots).toMatchObject([{ displayKind: 'powerMonitor', fields: [{ id: 'volts', kind: 'float', index: 0 }] }])
    expect(page.sketch('board-root')).toMatch(/_wrLive_r\[0\] = _lnkUp\w* \? \(float\)\(.*\) : NAN;/)
    // What the link does not carry is said, as on one board.
    expect(page.cards().find(({ id }) => id === 'r-web-remote-live-unanswered')?.message).toContain('Song ("title")')
    expect(page.cards().find(({ id }) => id === 'r-web-remote-live-unanswered')?.message).not.toContain('Volts')
  })

  it('carries a pattern with its place and count, and a clock whole', () => {
    const player = linkedPage([{ id: 'which', type: 'Pattern Browser', label: 'Which' }],
      [node('player', 'PatternMaster'), node('leds', 'MatrixOutput', { ...on2, width: 8, height: 8 })],
      [edge('f', 'player', 'frame', 'leds', 'frame'), edge('w', 'player', 'display', 'r', 'display')])
    expect(boardLinkSchema(player.nodes, player.edges).slots[0].fields?.map(({ id }) => id)).toEqual(['selection', 'patternIndex', 'patternCount'])
    expect(player.sketch('board-root')).toMatch(/if \(_lnkUp\w* && .*>= 1\.0f\) _wrSetLive_r\(_wrLiveText_r_0, /)
    const clock = linkedPage([{ id: 'time', type: 'Text', label: 'Time', source: 'time' }],
      [node('module', 'RtcModule', on2), node('rtc', 'RTCInput', { timeSource: 'DS3231' })], [edge('w', 'rtc', 'display', 'r', 'display')])
    expect(boardLinkSchema(clock.nodes, clock.edges).slots[0].fields).toEqual([{ id: 'dateTime', kind: 'datetime', index: 0 }])
    expect(clock.sketch('board-root')).toMatch(/if \(_lnkUp\w*\) _wrSetLive_r\(_wrLiveText_r_0, _rtcClockText\(/)
  })

  it('reports a live type the link cannot carry', () => {
    const heard = linkedPage([{ id: 'bars', type: 'Spectrum', label: 'Loud and quiet' }],
      [node('mic', 'MicInput', on2)], [edge('w', 'mic', 'audio', 'r', 'widget:bars:value')])
    expect(heard.cards().filter(({ severity, nodeIds }) => severity === 'error' && nodeIds.includes('r'))).toEqual([expect.objectContaining({
      title: 'Audio cannot cross boards', edgeIds: ['w'],
      message: expect.stringMatching(/^\S.* on Board 2 feeds Web Remote’s “Loud and quiet” on Board 1, and a board link carries only /),
    })])
    const text = 'Web Remote’s “Loud and quiet”'
    expect(validateBoards(heard.nodes, heard.edges, targets, heard.displayDocuments).errors.some((error) => error.includes(text))).toBe(true)
    for (const id of ['board-root', 'board-2']) {
      expect(findDeployBlockingErrorsForBoard(heard.nodes, heard.edges, id, ESP32, heard.displayDocuments).some((error) => error.includes(text)), id).toBe(true)
    }
  })

  it('says only that the wire cannot cross of a page that has no other', () => {
    const page = linkedPage([{ id: 'lit', type: 'Status Indicator', label: '', source: 'lit' }],
      [node('fill2', 'SolidColor'), node('porch', 'MatrixOutput', { ...on2, width: 8, height: 8 })],
      [edge('f', 'fill2', 'frame', 'porch', 'frame'), edge('w', 'porch', 'display', 'r', 'display')])
    const about = (cards: ReturnType<typeof page.cards>) => cards.filter(({ nodeIds }) => nodeIds.includes('r')).map(({ id }) => id)
    const only = ['cross-board-porch-r']
    expect(about(page.cards())).toEqual(only)
    for (const id of ['board-root', 'board-2']) {
      expect(about(buildDiagnosticsForBoard(page.nodes, page.edges, id, { targets, displayDocuments: page.displayDocuments })), id)
        .toEqual(only)
    }
    expect(validateBoards(page.nodes, page.edges, targets, page.displayDocuments).warnings.filter((warning) => /not served/.test(warning)))
      .toEqual([])
    expect(page.cards().find(({ id }) => id === only[0])?.message).toContain(': Status Indicator.')
  })

  it('asks for a Web Remote to run where an uncarried source is computed', () => {
    const page = linkedPage([{ id: 'bars', type: 'Spectrum', label: 'Bars' }],
      [node('set', 'PatternCollection', { patternIds: ['a'] }), node('show', 'PatternSlideshow'), node('porch', 'MatrixOutput', { ...on2, width: 8, height: 8 })],
      [edge('s', 'set', 'patternset', 'show', 'patternset'), edge('f', 'show', 'frame', 'porch', 'frame'), edge('w', 'show', 'frame', 'r', 'widget:bars:value')])
    expect(page.cards().filter(({ id }) => id.startsWith('cross-board'))).toEqual([expect.objectContaining({
      title: 'A pattern frame cannot cross boards', fix: 'Run the Web Remote on Board 2.',
    })])
  })

  it('names what reads an LED output on another board, which sends nothing', () => {
    const page = linkedPage([{ id: 'lit', type: 'Status Indicator', label: 'Porch', source: 'lit' }],
      [node('fill2', 'SolidColor'), node('porch', 'MatrixOutput', { ...on2, width: 8, height: 8 })],
      [edge('f', 'fill2', 'frame', 'porch', 'frame'), edge('w', 'porch', 'display', 'r', 'display')])
    expect(page.cards().filter(({ id }) => id.startsWith('cross-board'))).toEqual([expect.objectContaining({ severity: 'error',
      title: 'Web Remote cannot show LED Matrix from another board',
      message: 'Nothing the page reads from LED Matrix on Board 2 can cross to Board 1: Porch.',
      fix: 'Run the Web Remote on Board 2, or set these items to take their value from the graph.' })])
  })
})
