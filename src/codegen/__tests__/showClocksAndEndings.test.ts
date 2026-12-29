import { describe, expect, it } from 'vitest'
import { generateShowSketch } from '../showGenerator'
import { generateShow } from '../performanceGenerator'
import { showStateAt } from '../../state/player/showPreview'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'
import type { SongAnalysis } from '../../types/showFile'

const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('slideshow post-chain clock', () => {
  const solid = (r: number) => ({
    nodes: [node('fill', 'SolidColor', { r, g: 0, b: 0 }), node('end', 'GroupOutput')],
    edges: [edge('fill', 'frame', 'end', 'frame')],
  })
  const postCall = (speed: boolean) => generateShowSketch([
    node('pc', 'PatternCollection', { patternIds: ['a', 'b'] }), node('show', 'PatternSlideshow'),
    node('plasma', 'Plasma'), node('blend', 'Blend'), ...(speed ? [node('speed', 'MasterSpeed', { speed: 0.5 })] : []),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ], [
    edge('pc', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'blend', 'a'),
    edge('plasma', 'frame', 'blend', 'b'), edge('blend', 'frame', 'out', 'frame'),
  ], { a: solid(10), b: solid(20) } as unknown as GroupRegistry)
    .split('\n').find((line) => /^\s+postFrame\(/.test(line))

  it('follows Master Speed, and millis() without it', () => {
    expect(postCall(true)).toContain('postFrame(animNow')
    expect(postCall(false)).toContain('postFrame(millis()')
  })
})

describe('a track that ends in silence', () => {
  // 20 s, energy every 100 ms; `quiet` picks the near-silent samples.
  const levels = (quiet: (i: number) => boolean) => {
    const energy = Array.from({ length: 200 }, (_, i) => {
      const v = quiet(i) ? 0.01 : 0.6
      return { t: i * 100, bass: v, mids: v, treble: v, overall: v }
    })
    const analysis: SongAnalysis = {
      title: 'Fade', durationMs: 20000,
      beats: { timestamps: [], bpm: 120, confidence: 0.9 },
      energy,
      sections: [{ startMs: 0, endMs: 20000, type: 'verse', energy: 0.5 }],
      mood: { energy: 0.5, valence: 0.5, key: 'C major' },
      spectrum: { rateHz: 50, data: '' },
      channelLevels: [], channelCount: 1,
    }
    const show = generateShow(analysis)
    return (t: number) => showStateAt(show, t).brightness
  }

  it('stays dark', () => {
    const at = levels((i) => i >= 180)
    expect([19000, 19900, 20000].map(at)).toEqual([0, 0, 0])
  })

  it('still lights again after a silence the song comes back from', () => {
    const at = levels((i) => i >= 80 && i < 100)
    expect(at(9000)).toBe(0)
    expect(at(12000)).toBeGreaterThan(0)
  })
})
