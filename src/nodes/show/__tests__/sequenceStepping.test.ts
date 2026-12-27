import { afterEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { usePlayerTransport } from '../../../state/player/playerTransport'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, type: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle })

const solid = (r: number, g: number, b: number) => ({
  nodes: [node('s', 'SolidColor', { r, g, b }), node('go', 'GroupOutput')],
  edges: [edge('s', 'frame', 'go', 'frame')],
})
const groups = { a: solid(200, 0, 0), b: solid(0, 200, 0), c: solid(0, 0, 200) }

/** One frame of a Sequence-order Music Player, naming what is on the LEDs. */
function player(sequence: unknown[]) {
  let tick = 0
  return (held = false) => {
    const nodes = [
      node('pc', 'PatternCollection', { patternIds: ['a', 'b', 'c'] }),
      node('player', 'PatternMaster', { order: 'Sequence', sequence, beatTransitions: false }),
      node('out', 'MatrixOutput'),
      node('next', 'Compare', { a: held ? 1 : 0, b: 0.5 }),
    ]
    const edges = [
      edge('pc', 'patternset', 'player', 'patternset'),
      edge('player', 'frame', 'out', 'frame'),
      edge('next', 'result', 'player', 'patternNext'),
    ]
    tick += 60
    const { r, g, b } = evaluateGraphFull(nodes, edges, tick, 2, 2, groups, true, true, '', null, tick).frame![0][0]
    return r && !g && !b ? 'a' : g && !r && !b ? 'b' : b && !r && !g ? 'c' : 'mix'
  }
}

afterEach(() => { resetEvaluatorState(); usePlayerTransport.setState({ localTrack: null, localClock: null }) })

describe('Music Player Sequence order', () => {
  it('keeps stepping after the track position goes back to the start', () => {
    const at = player([{ patternId: 'a', hold: 2, transitionSec: 0 }, { patternId: 'b', hold: 2, transitionSec: 0 }])
    let pos = 0
    usePlayerTransport.setState({ localTrack: { title: 'x', durationMs: 180000 }, localClock: () => pos })
    for (pos = 0; pos <= 101000; pos += 100) at()
    const changes: number[] = []
    pos = 0
    let last = at()
    for (pos = 100; pos <= 20000; pos += 100) {
      const now = at()
      if (now !== last) changes.push(pos)
      last = now
    }
    expect(changes.length).toBeGreaterThanOrEqual(8)
    // The seek starts a new hold rather than leaving the old one running.
    expect(changes[0]).toBeGreaterThanOrEqual(2000)
    expect(changes[0]).toBeLessThanOrEqual(2200)
  })

  it('cuts to the next step on a press during a transition', () => {
    const at = player(['a', 'b', 'c'].map((patternId) => ({ patternId, hold: 9999, transitionSec: 5 })))
    at()
    at(true)
    expect(at()).toBe('mix')
    expect(at(true)).toBe('c')
    expect(at()).toBe('c')
  })
})

describe('Music Player Sequence order with Beat Transitions', () => {
  it('counts no beat heard during the incoming transition towards the next hold', () => {
    let tick = 0
    const frame = (beat: boolean) => {
      const nodes = [
        node('pc', 'PatternCollection', { patternIds: ['a', 'b', 'c'] }),
        node('player', 'PatternMaster', {
          order: 'Sequence', beatTransitions: true,
          sequence: ['a', 'b', 'c'].map((patternId) => ({ patternId, hold: 2, transitionSec: 3 })),
        }),
        node('out', 'MatrixOutput'),
        node('beat', 'Compare', { a: beat ? 1 : 0, b: 0.5 }),
      ]
      const edges = [
        edge('pc', 'patternset', 'player', 'patternset'),
        edge('player', 'frame', 'out', 'frame'),
        edge('beat', 'result', 'player', 'beat'),
      ]
      tick += 30
      const { r, g, b } = evaluateGraphFull(nodes, edges, tick, 2, 2, groups, true, true, '', null, tick).frame![0][0]
      return r && !g && !b ? 'a' : g && !r && !b ? 'b' : b && !r && !g ? 'c' : 'mix'
    }
    const beat = () => { frame(true); return frame(false) }
    frame(false)
    beat()
    beat()
    // Heading to b: two beats land inside its 3 s transition.
    beat()
    beat()
    for (let i = 0; i < 10; i++) frame(false)
    expect(frame(false)).toBe('b')
    // The hold has counted nothing yet, so one beat is not enough.
    beat()
    expect(frame(false)).toBe('b')
    beat()
    expect(frame(false)).not.toBe('b')
  })
})
