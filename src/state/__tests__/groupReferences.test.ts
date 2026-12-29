import { beforeEach, describe, expect, it } from 'vitest'
import { clearStashedGraphHistory, ROOT_GRAPH_ID, useGraphStore, type StudioEdge, type StudioNode } from '../graphStore'
import { remapGroupRefs } from '../graphGroups'
import { NODE_LIBRARY } from '../nodeLibrary'

const store = () => useGraphStore.getState()
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))
/** Longer than the history debounce, so the last edit is its own step. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 450))

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def.category,
      properties: { ...def.defaultProperties, ...properties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) => ({
  id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle,
}) as StudioEdge

const find = (id: string) => store().nodes.find((entry) => entry.id === id)
const helper = () => store().nodes.find((entry) => entry.id.startsWith('groupmul-'))
const deck = () => store().performanceDeck
const pinFor = (nodeId: string) => deck().pins.find((pin) => pin.nodeId === nodeId)

async function open(groupId: string) {
  store().enterGraph(groupId)
  await tick()
}
async function back() {
  store().enterGraph(ROOT_GRAPH_ID)
  await tick()
}

beforeEach(async () => {
  useGraphStore.setState({ clipboard: null })
  store().loadGraph([], [])
  clearStashedGraphHistory()
  await tick()
})

describe('ungrouping after tuning a group speed multiplier', () => {
  async function tunedGroup() {
    store().loadGraph([node('n', 'Noise', { speed: 0.8 })], [])
    const id = store().createGroup('Wavy', ['n'])
    await open(id)
    store().updateNodeProperty(helper()!.id, 'a', 0.2)
    return id
  }

  it('keeps the speed the group was running at', async () => {
    const id = await tunedGroup()
    await back()
    store().ungroupNode(`groupnode-${id}`)
    expect(helper()).toBeUndefined()
    expect(find('n')!.data.properties.speed).toBeCloseTo(0.2)
  })

  it('keeps a multiplier the user wired their own signal into', async () => {
    const id = await tunedGroup()
    store().addNode(node('k', 'Constant', { value: 0.3 }))
    store().onConnect({ source: 'k', sourceHandle: 'value', target: helper()!.id, targetHandle: 'a' })
    const mulId = helper()!.id
    await back()
    store().ungroupNode(`groupnode-${id}`)
    expect(store().edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'k', target: mulId, targetHandle: 'a' }),
      expect.objectContaining({ source: mulId, target: 'n', targetHandle: 'speed' }),
    ]))
  })
})

describe('deck pins across grouping', () => {
  const grouped = () => {
    store().loadGraph([node('n', 'Noise', { speed: 0.8, scale: 0.4 })], [])
    store().pinProperty('n', 'speed')
    store().pinProperty('n', 'scale')
    return store().createGroup('Wavy', ['n'])
  }

  it('a pinned speed still drives the pattern inside the group', async () => {
    const id = grouped()
    await open(id)
    const pin = deck().pins[0]
    expect(pin.nodeId).toBe(helper()!.id)
    expect(pin.propertyKey).toBe('a')
    expect(deck().pins[1].nodeId).toBe('n')
  })

  it('comes back to the node on ungroup', () => {
    const id = grouped()
    store().ungroupNode(`groupnode-${id}`)
    expect(deck().pins.map((pin) => [pin.nodeId, pin.propertyKey])).toEqual([['n', 'speed'], ['n', 'scale']])
  })

  it('goes with a deleted group, along with its bindings, and undo brings it back', async () => {
    const id = grouped()
    store().addMidiBinding({ target: { kind: 'pin', pinId: deck().pins[1].id }, message: 'cc', channel: 0, number: 7 })
    await settle()
    store().deleteNode(`groupnode-${id}`)
    expect(deck().pins).toEqual([])
    expect(deck().midiBindings).toEqual([])
    await settle()
    useGraphStore.temporal.getState().undo()
    expect(deck().pins).toHaveLength(2)
    expect(deck().midiBindings).toHaveLength(1)
  })

  it('stays while another copy of the group uses the node', () => {
    const id = grouped()
    store().duplicateNode(`groupnode-${id}`)
    store().deleteNode(`groupnode-${id}`)
    expect(deck().pins).toHaveLength(2)
  })

  it('goes with a pattern cleared from a collection', () => {
    const id = grouped()
    store().addNode(node('col', 'PatternCollection', { patternIds: [] }))
    store().addToCollection('col', `groupnode-${id}`)
    expect(deck().pins).toHaveLength(2)
    store().removeFromCollection('col', id)
    expect(deck().pins).toEqual([])
  })
})

describe('bindings to things removed from the deck', () => {
  beforeEach(() => {
    store().loadGraph([node('n', 'Noise'), node('m', 'Noise')], [])
    store().pinProperty('n', 'scale')
  })
  const bind = () => {
    const pinId = pinFor('n')!.id
    store().addMidiBinding({ target: { kind: 'pin', pinId }, message: 'cc', channel: 0, number: 7 })
    store().addKeyBinding({ combo: 'F7', action: { type: 'pinNudge', pinId, delta: 0.1 } })
  }

  it('unpinning frees the MIDI control and the key', () => {
    bind()
    store().unpinProperty(pinFor('n')!.id)
    expect(deck().midiBindings).toEqual([])
    expect(deck().keyBindings).toEqual([])
  })

  it('deleting a pinned node frees them too', () => {
    bind()
    store().deleteNode('n')
    expect(deck().midiBindings).toEqual([])
    expect(deck().keyBindings).toEqual([])
  })

  it('deleting a scene frees its key and leaves other bindings', () => {
    const sceneId = store().saveScene('A')
    store().addKeyBinding({ combo: 'F8', action: { type: 'recallScene', sceneId } })
    store().addKeyBinding({ combo: 'F9', action: { type: 'panic' } })
    store().deleteScene(sceneId)
    expect(deck().keyBindings.map((binding) => binding.combo)).toEqual(['F9'])
  })
})

describe('deleting everything inside an open group', () => {
  async function openGroup() {
    store().loadGraph(
      [node('s', 'SolidColor'), node('a', 'Mirror'), node('o', 'MatrixOutput')],
      [wire('s', 'frame', 'a', 'frame'), wire('a', 'frame', 'o', 'frame')],
    )
    await open(store().createGroup('G', ['s', 'a']))
    store().addGroupInput()
  }
  const types = () => store().nodes.map((entry) => entry.data.nodeType).sort()

  it('leaves the group ports after select all and delete', async () => {
    await openGroup()
    store().selectAllNodes()
    store().deleteSelection()
    expect(types()).toEqual(['GroupInput', 'GroupOutput'])
  })

  it('leaves them when the delete key removes the selection', async () => {
    await openGroup()
    store().onNodesChange(store().nodes.map((entry) => ({ type: 'remove', id: entry.id })))
    expect(types()).toEqual(['GroupInput', 'GroupOutput'])
  })

  it('still removes an input picked on its own, never the output', async () => {
    await openGroup()
    const id = (type: string) => store().nodes.find((entry) => entry.data.nodeType === type)!.id
    store().deleteNode(id('GroupInput'))
    store().removeNodeCompletely(id('GroupOutput'))
    expect(types()).toEqual(['GroupOutput', 'Mirror', 'SolidColor'])
  })
})

describe('remapGroupRefs', () => {
  it('moves a Pattern Collection’s per-pattern settings to the new group ids', () => {
    const collection = {
      id: 'c', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        nodeType: 'PatternCollection',
        properties: {
          patternIds: ['old', 'kept'],
          patternSections: { old: ['chorus'] },
          patternWeights: { old: 3, kept: 2 },
          patternEnergy: { old: 'high' },
          patternEntry: { old: 'drop' },
        },
      },
    }
    const { nodes } = remapGroupRefs({ nodes: [collection] as never[], edges: [] }, new Map([['old', 'new']]))
    expect(nodes[0].data.properties).toEqual({
      patternIds: ['new', 'kept'],
      patternSections: { new: ['chorus'] },
      patternWeights: { new: 3, kept: 2 },
      patternEnergy: { new: 'high' },
      patternEntry: { new: 'drop' },
    })
  })
})
