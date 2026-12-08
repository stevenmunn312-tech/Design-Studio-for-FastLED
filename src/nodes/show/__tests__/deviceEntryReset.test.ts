import { afterEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState, type Frame, type GroupRegistry } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { NO_DEVICE_ENTRY_RESETS, setDeviceEntryResets } from '../../../state/player/deviceEntryResets'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

/*
 * The device restarts a Restart pattern only when its compiled render_pN has
 * something to reset; any other draws on the show clock, as Resume does. The
 * show preview is told which by the main thread (deviceEntryResets.ts), and
 * until it is told, a Restart pattern restarts as it always did.
 */

function node(id: string, type: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle })

// Plasma moves with its clock, so where its clock starts shows on the frame.
const groups: GroupRegistry = {
  plasma: { nodes: [node('p', 'Plasma'), node('go', 'GroupOutput')], edges: [edge('p', 'frame', 'go', 'frame')] },
}

function frameAt(engine: 'PatternSlideshow' | 'PatternMaster', tick: number, patternEntry: Record<string, string> = {}): Frame {
  resetEvaluatorState()
  const nodes = [
    node('pc', 'PatternCollection', { patternIds: ['plasma'], patternEntry }),
    node('show', engine, { order: 'Sequential', audioReactive: false, minTime: 30, maxTime: 30, transitionSec: 0 }),
    node('out', 'MatrixOutput', { width: 8, height: 6 }),
  ]
  const edges = [edge('pc', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')]
  const result = evaluateGraphFull(nodes, edges, tick, 8, 6, groups, true, true, '', null, tick)
  return result.frame!.map((row) => row.map((px) => ({ ...px })))
}

afterEach(() => {
  setDeviceEntryResets(NO_DEVICE_ENTRY_RESETS)
  resetEvaluatorState()
})

describe('show entry as the device plays it', () => {
  for (const engine of ['PatternSlideshow', 'PatternMaster'] as const) {
    it(`${engine}: restarts a Restart pattern until told the firmware has nothing to reset`, () => {
      const opening = frameAt(engine, 0)
      // No answer yet: the pattern restarts, so it opens on its own clock's zero.
      const restarted = frameAt(engine, 300)
      expect(restarted).toEqual(opening)
      // The firmware compiles an entry reset: still a restart.
      setDeviceEntryResets({ show: { plasma: true } })
      expect(frameAt(engine, 300)).toEqual(restarted)
      // Nothing to reset: it draws on the show clock, as Resume does.
      setDeviceEntryResets({ show: { plasma: false } })
      const resumed = frameAt(engine, 300)
      expect(resumed).not.toEqual(restarted)
      setDeviceEntryResets(NO_DEVICE_ENTRY_RESETS)
      expect(frameAt(engine, 300, { plasma: 'resume' })).toEqual(resumed)
    })
  }

  it('answers by player: another node\'s answer changes nothing', () => {
    const restarted = frameAt('PatternSlideshow', 300)
    setDeviceEntryResets({ elsewhere: { plasma: false } })
    expect(frameAt('PatternSlideshow', 300)).toEqual(restarted)
  })
})
