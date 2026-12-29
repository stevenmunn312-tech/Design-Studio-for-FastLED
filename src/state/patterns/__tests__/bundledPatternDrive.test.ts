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
  it('Spectral Field Vortex moves both of its warp noise fields', () => {
    for (const id of ['noise-x', 'noise-y']) {
      const noise = { ...subgraph('Spectral Field Vortex').nodes.find((n) => n.id === id)!, id: `${id}-drive` }
      const nodes = [noise, node('f2f', 'FieldToFrame', { palette: 'volcano' }), node('out', 'MatrixOutput')]
      const edges = [wire(noise.id, 'field', 'f2f', 'field'), wire('f2f', 'frame', 'out', 'frame')]
      const first = pixels(nodes, edges, 0)
      expect(pixels(nodes, edges, 600), id).not.toEqual(first)
    }
  })

  it('Kick Drum Wavefield splashes harder for a harder hit', () => {
    const graph = subgraph('Kick Drum Wavefield')
    const own = (id: string) => graph.nodes.find((n) => n.id === id)!
    const splash = (strength: number) => {
      const wave = { ...own('wave'), id: `wave-${strength}` }
      return pixels(
        [node('hit', 'Math', { mathOp: 'max', a: strength, b: 0 }), own('imp'), wave, own('f2f'), node('out', 'MatrixOutput')],
        [
          wire('hit', 'result', 'imp', 'value'),
          wire('imp', 'result', wave.id, 'impulse'),
          wire(wave.id, 'field', 'f2f', 'field'),
          wire('f2f', 'frame', 'out', 'frame'),
        ],
        0,
      )
    }
    const soft = splash(0.3)
    expect(soft.some((value) => value > 0)).toBe(true)
    expect(splash(1)).not.toEqual(soft)
  })

  it('Kick Drum Wavefield saves an impulse its slider can return to', () => {
    const wave = subgraph('Kick Drum Wavefield').nodes.find((n) => n.id === 'wave')!
    const meta = propertyMeta('WaveSim', 'impulse')
    if (meta?.control !== 'slider') throw new Error('impulse is not a slider')
    expect(Number(wave.data.properties.impulse)).toBeGreaterThanOrEqual(meta.min)
    expect(Number(wave.data.properties.impulse)).toBeLessThanOrEqual(meta.max)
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
