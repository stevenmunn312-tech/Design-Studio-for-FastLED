import { afterEach, describe, expect, it, vi } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { bakeBrowserThumbnails, codeThumbnailsReady } from '../../../utils/browserThumbnails'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge

// Answers on a later task, as a real worker does, with an all-white frame.
class SlowWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(message: { id: number; W: number; H: number }) {
    setTimeout(() => this.onmessage?.({ data: {
      id: message.id, pixels: new Uint8ClampedArray(message.W * message.H * 3).fill(255), error: null, computeMs: 0,
    } } as MessageEvent), 1)
  }
  terminate() {}
}

describe('Pattern Browser thumbnail of a Code pattern', () => {
  afterEach(() => { vi.unstubAllGlobals(); resetEvaluatorState() })

  it('is not kept until the code has drawn', async () => {
    vi.stubGlobal('Worker', SlowWorker)
    const groups = { codeThumb: {
      nodes: [node('code', 'Code', 'pattern', { code: 'fill_solid(leds, NUM_LEDS, CRGB::White);' }), node('go', 'GroupOutput', 'output')],
      edges: [edge('code', 'frame', 'go', 'frame')],
    } }
    const nodes = [
      node('set', 'PatternCollection', 'show', { patternIds: ['codeThumb'] }),
      node('show', 'PatternSlideshow', 'show'),
      node('info', 'InfoDisplay', 'output'),
    ]
    const edges = [edge('set', 'patternset', 'show', 'patternset'), edge('show', 'display', 'info', 'display')]
    const lit = () => {
      const surface = evaluateGraphFull(nodes, edges, 0, 8, 8, groups).outputs.get('info')!.surface
      return JSON.stringify(surface)
    }
    const blank = lit()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(lit()).not.toBe(blank)
  })

  it('has its picture in an upload once the code was given time to draw', async () => {
    vi.stubGlobal('Worker', SlowWorker)
    const groups = { codeThumb: {
      nodes: [node('code', 'Code', 'pattern', { code: 'fill_solid(leds, NUM_LEDS, CRGB::White);' }), node('go', 'GroupOutput', 'output')],
      edges: [edge('code', 'frame', 'go', 'frame')],
    } }
    const nodes = [
      node('set', 'PatternCollection', 'show', { patternIds: ['codeThumb'] }),
      node('show', 'PatternSlideshow', 'show'),
      node('info', 'InfoDisplay', 'output', { partId: 'sh1106-oled-128x64' }),
    ]
    const edges = [edge('set', 'patternset', 'show', 'patternset'), edge('show', 'display', 'info', 'display')]
    const wait = codeThumbnailsReady(nodes, edges, groups, true)
    expect(wait).not.toBeNull()
    await wait
    const picture = JSON.stringify(bakeBrowserThumbnails(nodes, edges, groups, true).show)
    resetEvaluatorState()
    expect(picture).not.toBe(JSON.stringify(bakeBrowserThumbnails(nodes, edges, groups, true).show))
    expect(codeThumbnailsReady(nodes, edges, {}, true)).toBeNull()
  })
})
