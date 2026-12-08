import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../graphStore'
import { usePerformanceDeckSession } from '../performanceDeckSessionStore'
import { applyMidiEventToBindings, deckActionRepeats, dispatchDeckAction, setMorphScenes } from '../performanceDeckActions'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const red = () => Number(useGraphStore.getState().nodes.find((n) => n.id === 'sc')!.data.properties.r)

describe('performance deck MIDI bindings with the panel closed', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor', { r: 0 })], [], { activeGraphId: ROOT_GRAPH_ID })
    useGraphStore.getState().pinProperty('sc', 'r')
    usePerformanceDeckSession.setState({
      deckOpen: false,
      midiLearnTarget: null,
      keyLearnAction: null,
      morphSceneA: null,
      morphSceneB: null,
      morphProgress: 0,
    })
  })

  it('a MIDI fader bound to the scene morph moves the graph without the deck mounted', () => {
    const store = useGraphStore.getState()
    const sceneA = store.saveScene('Dark')
    store.updateNodeProperty('sc', 'r', 100)
    const sceneB = store.saveScene('Bright')
    store.addMidiBinding({ target: { kind: 'morph' }, message: 'cc', channel: 0, number: 1 })
    setMorphScenes(sceneA, sceneB)
    expect(red()).toBe(0)

    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 1, value: 0.5 })
    expect(usePerformanceDeckSession.getState().morphProgress).toBe(0.5)
    expect(red()).toBe(50)

    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 1, value: 1 })
    expect(red()).toBe(100)
  })

  // Ids were `scene-${Date.now()}`: two saves in one millisecond (as above,
  // on a fast CI runner) shared one, and the morph went nowhere.
  it('gives scenes saved in the same millisecond their own ids', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    try {
      const store = useGraphStore.getState()
      expect(store.saveScene('A')).not.toBe(store.saveScene('B'))
    } finally {
      now.mockRestore()
    }
  })

  it('an unpaired crossfader leaves the graph alone', () => {
    const store = useGraphStore.getState()
    store.updateNodeProperty('sc', 'r', 42)
    store.addMidiBinding({ target: { kind: 'morph' }, message: 'cc', channel: 0, number: 1 })
    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 1, value: 0.5 })
    expect(red()).toBe(42)
  })
})

describe('performance deck actions fire once per press', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([node('sc', 'SolidColor', { r: 80 })], [], { activeGraphId: ROOT_GRAPH_ID })
    useGraphStore.getState().pinProperty('sc', 'r')
    usePerformanceDeckSession.setState({ midiLearnTarget: null, morphSceneA: null, morphSceneB: null, morphProgress: 0 })
  })

  // A sustain pedal sends a CC on press and another on release, and used to
  // turn Panic on and straight off again.
  it('a CC switch toggles Panic on its press, not on its release', () => {
    useGraphStore.getState().addMidiBinding({ target: { kind: 'action', action: { type: 'panic' } }, message: 'cc', channel: 0, number: 64 })
    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 64, value: 1 })
    expect(useGraphStore.getState().panicActive).toBe(true)
    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 64, value: 0 })
    expect(useGraphStore.getState().panicActive).toBe(true)
    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 64, value: 1 })
    expect(useGraphStore.getState().panicActive).toBe(false)
    expect(red()).toBe(80)
  })

  it('holds pinned values while Panic is on', () => {
    const store = useGraphStore.getState()
    store.addMidiBinding({ target: { kind: 'pin', pinId: store.performanceDeck.pins[0].id }, message: 'cc', channel: 0, number: 7 })
    store.panic()
    expect(red()).toBe(0)
    applyMidiEventToBindings({ kind: 'cc', channel: 0, number: 7, value: 1 })
    dispatchDeckAction({ type: 'pinNudge', pinId: store.performanceDeck.pins[0].id, delta: 10 })
    expect(red()).toBe(0)
    useGraphStore.getState().restorePanic()
    expect(red()).toBe(80)
  })

  it('lets only a nudge repeat while its key is held', () => {
    expect(deckActionRepeats({ type: 'panic' })).toBe(false)
    expect(deckActionRepeats({ type: 'recallScene', sceneId: 's' })).toBe(false)
    expect(deckActionRepeats({ type: 'pinNudge', pinId: 'p', delta: 1 })).toBe(true)
  })
})
