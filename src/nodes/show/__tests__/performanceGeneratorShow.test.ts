import { afterEach, describe, expect, it, vi } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState, type Frame, type GroupRegistry } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../state/graphStore'
import type { ShowFile } from '../../../types/showFile'
import { usePerformanceBakeStore } from '../../../state/player/performanceBakeStore'
import { registerShowRenderer, setShowPassPosition, useShowPlayback } from '../../../state/player/showPlayback'
import { createShowRenderContext, renderShowFrame } from '../../../state/player/showPreview'

// Passed through, so a test can see what the live render was asked for.
const render = vi.fn(renderShowFrame)
registerShowRenderer({ renderShowFrame: render, createShowRenderContext })

function node(id: string, type: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle })

const litShow: ShowFile = {
  version: 1,
  songTitle: 'Lit',
  durationMs: 1000,
  bpm: 120,
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { name: 'SolidColor' } },
    { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
  ],
}

const graph = [node('pg', 'PerformanceGenerator'), node('out', 'MatrixOutput')]
const wires = [edge('pg', 'frame', 'out', 'frame')]

/** The generator's Show output for one 1×1 pass. */
function showFrame(groups: GroupRegistry = {}, trusted = true, prefix = '', nodes = graph, edges = wires, id = 'pg'): Frame {
  return evaluateGraphFull(nodes, edges, 0, 1, 1, groups, true, trusted, prefix, null, 0).outputs.get(id)?.frame as Frame
}

function bake(nodeId: string, rgb: number[]) {
  usePerformanceBakeStore.getState().startBake(nodeId, { entryId: 'track', durationMs: 1000, width: 1, height: 1, fps: 1 })
  usePerformanceBakeStore.getState().finishBake(nodeId, [new Uint8Array(rgb)])
}

afterEach(() => {
  resetEvaluatorState()
  usePerformanceBakeStore.getState().clearBake('pg')
  useShowPlayback.getState().clearPlayback('pg')
})

// The show plays down the Show wire, so the LED output, its node preview and
// every frame node between draw it, as the SD player's post-chain does.
describe('Performance Generator Show output', () => {
  it('is dark with no show playing', () => {
    expect(showFrame()[0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('draws the playing show, and only for the generator that holds it', () => {
    useShowPlayback.getState().setPlayback({ nodeId: 'pg', show: litShow, posMs: 0, useGroupInputs: false })
    const lit = showFrame()[0][0]
    expect(lit.r + lit.g + lit.b).toBeGreaterThan(0)
    useShowPlayback.getState().setPlayback({ nodeId: 'other' })
    expect(showFrame()[0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('reaches the LED output through the frame nodes between them', () => {
    useShowPlayback.getState().setPlayback({ nodeId: 'pg', show: litShow, posMs: 0, useGroupInputs: false })
    bake('pg', [200, 100, 0])
    const nodes = [node('pg', 'PerformanceGenerator'), node('inv', 'Invert'), node('out', 'MatrixOutput')]
    const edges = [edge('pg', 'frame', 'inv', 'frame'), edge('inv', 'frame', 'out', 'frame')]
    expect(showFrame({}, true, '', nodes, edges, 'inv')[0][0]).toEqual({ r: 55, g: 155, b: 255 })
  })

  it('prefers a bake that fits the canvas', () => {
    useShowPlayback.getState().setPlayback({ nodeId: 'pg', show: litShow, posMs: 0, useGroupInputs: false })
    bake('pg', [9, 8, 7])
    expect(showFrame()[0][0]).toEqual({ r: 9, g: 8, b: 7 })
  })

  it('ignores a collection bake and keeps Formula nodes off while untrusted', () => {
    const collectionShow: ShowFile = {
      version: 2, songTitle: 'Untrusted collection', durationMs: 1000, bpm: 120, patternSet: ['formulaGroup'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
      ],
    }
    const groups = {
      formulaGroup: {
        nodes: [node('formula', 'FormulaPattern', { formula: '1', palette: 'rainbow' }), node('go', 'GroupOutput')],
        edges: [edge('formula', 'frame', 'go', 'frame')],
      },
    } as unknown as GroupRegistry
    useShowPlayback.getState().setPlayback({ nodeId: 'pg', show: collectionShow, posMs: 0, useGroupInputs: false })
    bake('pg', [255, 0, 0])
    expect(showFrame(groups, false)[0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  // A recording steps the show on its own clock while the live preview plays
  // on, and the device honours each pattern's Restart/Resume setting.
  it('draws a pass at its own position, with the published entry policies', () => {
    useShowPlayback.getState().setPlayback({
      nodeId: 'pg', show: litShow, posMs: 100, useGroupInputs: false, entry: ['resume', 'restart'],
    })
    render.mockClear()
    setShowPassPosition('rec/', 750)
    try {
      showFrame({}, true, 'rec/')
    } finally {
      setShowPassPosition('rec/', null)
    }
    showFrame()
    const [recorded, live] = render.mock.calls
    expect(recorded[1]).toBe(750)
    expect(live[1]).toBe(100)
    expect(recorded[7]).toEqual(['resume', 'restart'])
    expect(recorded[8]).not.toBe(live[8])
  })
})
