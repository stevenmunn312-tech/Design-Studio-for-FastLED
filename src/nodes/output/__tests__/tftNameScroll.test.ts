// A pattern name too long for its row travels through it in the live preview:
// the whole path, from a Pattern Slideshow's wire to the panel's pixels.
import { afterEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { setGraphReader } from '../../../state/graphReader'
import type { GraphMeta, StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { TFT_SCROLL_HOLD_STEPS, TFT_SCROLL_STEP_MS, type TftSurface } from '../../../state/displays/tftSurface'
import { showStatusGeometry } from '../../../state/displays/transportDisplay'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'graph',
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const pattern = () => ({
  nodes: [node('solid', 'SolidColor'), node('go', 'GroupOutput')], edges: [edge('solid', 'frame', 'go', 'frame')],
})
const nodes = [
  node('collection', 'PatternCollection', { patternIds: ['long'] }), node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8 }), node('panel', 'TransportDisplay'),
]
const edges = [
  edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), edge('show', 'display', 'panel', 'display'),
]

let restore: (() => void) | null = null
function named(name: string): void {
  const previous = setGraphReader(() => ({ graphs: { long: { id: 'long', name } as GraphMeta }, displayDocuments: {} }))
  restore ??= () => { setGraphReader(previous) }
}
afterEach(() => { restore?.(); restore = null; resetEvaluatorState() })

/** The pattern's row on the default 240x240 panel, as a string of its pixels. */
function headingAt(ms: number): string {
  const tick = (ms / 1000) * 60
  const result = evaluateGraphFull(nodes, edges, tick, 8, 8, { long: pattern() }, true, true, 'test/', null, tick)
  const surface = (result.outputs.get('panel') as { surface: TftSurface }).surface
  const row = showStatusGeometry(surface.width, surface.height).pattern
  let pixels = ''
  for (let y = row.y; y < row.y + row.h; y++) {
    for (let x = row.x; x < row.x + row.w; x++) pixels += surface.data[(y * surface.width) + x] === 0 ? '.' : '#'
  }
  return pixels
}

describe('a long pattern name on a colour panel', () => {
  it('rests, then moves a character a step, on the wall clock', () => {
    named('Midnight Aurora Cascade Over Water')
    const hold = TFT_SCROLL_HOLD_STEPS * TFT_SCROLL_STEP_MS
    const start = headingAt(0)
    expect(start).toContain('#')
    expect(headingAt(hold - 50)).toBe(start)
    const frames = [1, 2, 3, 4].map((step) => headingAt(hold + (step * TFT_SCROLL_STEP_MS) + 50))
    expect(new Set([start, ...frames]).size).toBe(5)
    // Between steps it stands still.
    expect(headingAt(hold + (4 * TFT_SCROLL_STEP_MS) + 200)).toBe(frames[3])
  })

  it('leaves a name that fits standing still', () => {
    named('Aurora Drift')
    const start = headingAt(0)
    expect(headingAt(4000)).toBe(start)
    expect(headingAt(9000)).toBe(start)
  })
})
