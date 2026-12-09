import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState, type GroupRegistry } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { RunRequest } from '../../../state/codeSandbox.worker'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

/*
 * A Code node draws in a worker, so a collected pattern built on one returns a
 * blank placeholder until the worker's first answer. A show cutting to that
 * pattern keeps its last picture over the gap; the device runs the code
 * inline and never shows it. The hold is bounded, so code that never answers
 * still reads as blank.
 */

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  posted: RunRequest[] = []
  constructor() { FakeWorker.instances.push(this) }
  postMessage(msg: RunRequest) { this.posted.push(msg) }
  terminate() {}
}

const W = 4, H = 1

function node(id: string, type: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle })

const groups: GroupRegistry = {
  red: { nodes: [node('s', 'SolidColor', { r: 255, g: 0, b: 0 }), node('go', 'GroupOutput')], edges: [edge('s', 'frame', 'go', 'frame')] },
  code: { nodes: [node('c', 'Code', { globalCode: '', code: 'leds[0] = CRGB::Green;' }), node('go', 'GroupOutput')], edges: [edge('c', 'frame', 'go', 'frame')] },
}

for (const engine of ['PatternSlideshow', 'PatternMaster'] as const) {
  describe(`${engine}: a Code pattern's first frame`, () => {
    const nodes = [
      node('pc', 'PatternCollection', { patternIds: ['red', 'code'] }),
      node('show', engine, { order: 'Sequential', audioReactive: false, minTime: 1, maxTime: 1, transitionSec: 0 }),
      node('out', 'MatrixOutput', { width: W, height: H }),
    ]
    const edges = [edge('pc', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')]
    const pixelAt = (tick: number) => ({ ...evaluateGraphFull(nodes, edges, tick, W, H, groups, true, true, '', null, tick).frame![0][0] })
    const RED = { r: 255, g: 0, b: 0 }, GREEN = { r: 0, g: 255, b: 0 }, BLACK = { r: 0, g: 0, b: 0 }

    /** Plays the red pattern out and returns the first tick the Code pattern is asked to draw. */
    function playToCodePattern(): number {
      let tick = 0
      for (; tick < 600 && FakeWorker.instances.length === 0; tick++) pixelAt(tick)
      expect(FakeWorker.instances, 'the show reached the Code pattern').toHaveLength(1)
      return tick
    }

    beforeEach(() => {
      FakeWorker.instances = []
      vi.stubGlobal('Worker', FakeWorker)
      resetEvaluatorState()
    })
    afterEach(() => {
      resetEvaluatorState()
      vi.unstubAllGlobals()
    })

    it('holds the last picture until the worker answers, then shows the answer', () => {
      expect(pixelAt(0)).toEqual(RED)
      const tick = playToCodePattern()
      // The frame that created the worker, and the next: still the red pattern.
      expect(pixelAt(tick)).toEqual(RED)
      expect(pixelAt(tick + 1)).toEqual(RED)
      const worker = FakeWorker.instances[0]
      const pixels = new Uint8ClampedArray(W * H * 3)
      pixels[1] = 255
      worker.onmessage?.({ data: { id: worker.posted[0].id, pixels, error: null, computeMs: 0 } } as MessageEvent)
      expect(pixelAt(tick + 2)).toEqual(GREEN)
    })

    it('stops holding when the code never answers', () => {
      const tick = playToCodePattern()
      const seen = Array.from({ length: 30 }, (_, i) => pixelAt(tick + i))
      expect(seen[0]).toEqual(RED)
      expect(seen[29]).toEqual(BLACK)
    })
  })
}
