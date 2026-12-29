import { describe, expect, it } from 'vitest'
import { BUNDLED_PATTERNS } from '../bundledPatterns'
import { evaluateGraph } from '../../graphEvaluator'
import { propertyMeta } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'

/*
 * Saved values a node's own range throws away: a control in the graph that
 * looks connected and does nothing.
 */
const subgraph = (name: string) => BUNDLED_PATTERNS.find((pattern) => pattern.name === name)!.subgraph

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'x', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const pixels = (nodes: StudioNode[], edges: StudioEdge[], tick: number) =>
  evaluateGraph(nodes, edges, tick, 16, 16)!.flat().map((c) => c.r * 65536 + c.g * 256 + c.b)

describe('bundled pattern drive values', () => {
  it('Spectral Field Vortex turns its arms, faster for a louder room', () => {
    const own = (id: string) => subgraph('Spectral Field Vortex').nodes.find((n) => n.id === id)!
    const turned = (loudness: number, tick: number) => {
      const arms = { ...own('arms'), id: `arms-${loudness}` }
      return pixels(
        [node('loud', 'Math', { mathOp: 'max', a: loudness, b: 0 }), own('whirl'), own('spectrum'), arms, node('out', 'MatrixOutput')],
        [
          wire('loud', 'result', 'whirl', 'value'),
          wire('whirl', 'result', arms.id, 'spin'),
          wire('spectrum', 'palette', arms.id, 'paletteIn'),
          wire(arms.id, 'frame', 'out', 'frame'),
        ],
        tick,
      )
    }
    const [quietStart, loudStart] = [turned(0, 0), turned(0.3, 0)]
    const [quiet, loud] = [turned(0, 60), turned(0.3, 60)]
    expect(quiet).not.toEqual(quietStart)
    expect(loud).not.toEqual(loudStart)
    expect(loud).not.toEqual(quiet)
  })

  it('Kick Drum Wavefield throws its waves further for a harder hit', () => {
    const own = (id: string) => subgraph('Kick Drum Wavefield').nodes.find((n) => n.id === id)!
    const waves = (strength: number, tick: number) => {
      const surge = { ...own('surge'), id: `surge-${strength}` }
      return pixels(
        [node('hit', 'Math', { mathOp: 'max', a: strength, b: 0 }), own('push'), own('deep'), surge, node('out', 'MatrixOutput')],
        [
          wire('hit', 'result', 'push', 'value'),
          wire('push', 'result', surge.id, 'radialScroll'),
          wire('deep', 'palette', surge.id, 'paletteIn'),
          wire(surge.id, 'frame', 'out', 'frame'),
        ],
        tick,
      )
    }
    expect(waves(0.3, 0)).toEqual(waves(1, 0))
    const soft = waves(0.3, 20)
    expect(soft.some((value) => value > 0)).toBe(true)
    expect(waves(1, 20)).not.toEqual(soft)
  })

  it('Kick Drum Wavefield saves a scroll its slider can return to', () => {
    const surge = subgraph('Kick Drum Wavefield').nodes.find((n) => n.id === 'surge')!
    const meta = propertyMeta('PolarGradient', 'radialScroll')
    if (meta?.control !== 'slider') throw new Error('radialScroll is not a slider')
    expect(Number(surge.data.properties.radialScroll)).toBeGreaterThanOrEqual(meta.min)
    expect(Number(surge.data.properties.radialScroll)).toBeLessThanOrEqual(meta.max)
  })

  it('Ultraviolet Kaleido Pulse saves a speed its slider can return to', () => {
    const kaleidoscope = subgraph('Ultraviolet Kaleido Pulse').nodes
      .find((n) => n.data.nodeType === 'BeatKaleidoscope')!
    const meta = propertyMeta('BeatKaleidoscope', 'speed')
    if (meta?.control !== 'slider') throw new Error('speed is not a slider')
    expect(Number(kaleidoscope.data.properties.speed)).toBeGreaterThanOrEqual(meta.min)
    expect(Number(kaleidoscope.data.properties.speed)).toBeLessThanOrEqual(meta.max)
  })
})
