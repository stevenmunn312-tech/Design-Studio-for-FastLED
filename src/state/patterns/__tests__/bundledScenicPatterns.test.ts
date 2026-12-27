// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { handleRunRequest } from '../../codeSandbox.worker'
import { transpileSections } from '../../codeSandboxRuntime'
import { evaluateGraph } from '../../graphEvaluator'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { NODE_LIBRARY } from '../../nodeLibrary'
import { STANDARD_BUNDLED_PATTERNS } from '../bundledPatterns'
import type { SavedPattern } from '../patternLibrary'

const scenic = STANDARD_BUNDLED_PATTERNS.slice(59, 80)
const codeOf = (pattern: SavedPattern) => pattern.subgraph.nodes.find((node) => node.data.nodeType === 'Code')?.data.properties as
  { globalCode: string; code: string } | undefined
const FPS = 30

/** Every frame as flat RGB bytes. A Code node runs in its own sandbox, which the evaluator reaches only through a Worker. */
function play(pattern: SavedPattern, W: number, H: number, from: number, frames: number): Uint8ClampedArray[] {
  const code = codeOf(pattern)
  const body = code && transpileSections(code.globalCode, code.code)
  const key = `${pattern.id}-${W}x${H}-${from}`
  return Array.from({ length: frames }, (_, k) => {
    const t = from + k / FPS
    if (body) {
      const result = handleRunRequest({ id: k + 1, cacheKey: key, ...body, t, W, H, a: 0, b: 0, inputs: [], seed: null })
      expect(result.error, pattern.name).toBeNull()
      return result.pixels.slice()
    }
    const frame = evaluateGraph(pattern.subgraph.nodes, pattern.subgraph.edges, t * 60, W, H, { [key]: pattern.subgraph }, `${key}/`, new Set([key]), {}, undefined, true)!
    return Uint8ClampedArray.from(frame.flatMap((row) => row.flatMap((px) => [px.r, px.g, px.b])))
  })
}

/** Mean and largest channel change between two frames, 0 to 1. */
function change(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let sum = 0, peak = 0
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > peak) peak = d }
  return { mean: sum / a.length / 255, peak: peak / 255 }
}

describe('bundled scenic patterns', () => {
  it('ships twenty-one matrix patterns that need no audio', () => {
    expect(scenic).toHaveLength(21)
    for (const pattern of scenic) {
      expect(pattern.bestOn, pattern.name).toEqual(['matrix'])
      expect(pattern.inputs, pattern.name).toEqual([])
    }
    expect(scenic.filter(codeOf)).toHaveLength(7)
  })

  it.each([[16, 16], [32, 32]])('keeps moving at %ix%i without a flash or a jump', (W, H) => {
    for (const pattern of scenic) {
      const frames = play(pattern, W, H, 5, FPS * 4)
      expect(Math.max(...frames[0]), pattern.name).toBeGreaterThan(60)
      for (let k = 1; k < frames.length; k++) {
        const step = change(frames[k - 1], frames[k])
        expect(step.mean, `${pattern.name}, frame ${k}`).toBeLessThan(0.025)
        expect(step.peak, `${pattern.name}, frame ${k}`).toBeLessThan(0.25)
      }
      expect(change(frames[0], frames[frames.length - 1]).mean, pattern.name).toBeGreaterThan(0.02)
    }
  }, 60_000)

  it('stays smooth after hours of running and on a wide panel', () => {
    for (const pattern of scenic.filter(codeOf)) {
      const frames = play(pattern, 32, 16, 20_000, 60)
      for (let k = 1; k < frames.length; k++) expect(change(frames[k - 1], frames[k]).peak, `${pattern.name}, frame ${k}`).toBeLessThan(0.3)
    }
  }, 30_000)

  it('gives each scene names of its own, so scenes can share a sketch', () => {
    const seen = new Map<string, string>()
    for (const pattern of scenic) {
      const code = codeOf(pattern)
      if (!code) continue
      expect(code.globalCode + code.code).not.toContain('$')
      for (const [, name] of code.globalCode.matchAll(/^(?:float|void|uint16_t) (\w+)[ [(]/gm)) {
        expect(seen.get(name), `${name} in ${pattern.name}`).toBeUndefined()
        seen.set(name, pattern.name)
        // Nothing is emitted that the scene does not use.
        expect((code.globalCode + code.code).split(new RegExp(`\\b${name}\\b`)).length, `${pattern.name}: ${name}`).toBeGreaterThan(2)
      }
    }
    expect(seen.size).toBeGreaterThan(40)
  })

  it('generates firmware for each', () => {
    const definition = NODE_LIBRARY.find((entry) => entry.type === 'MatrixOutput')!
    for (const pattern of scenic) {
      const nodes = [
        { id: 'pattern', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: pattern.name, nodeType: 'Group', category: 'composite', properties: { groupId: 'scenic' }, inputs: [], outputs: pattern.outputs } },
        { id: 'leds', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'LEDs', nodeType: 'MatrixOutput', category: definition.category, properties: { ...definition.defaultProperties, width: 16, height: 16 }, inputs: definition.inputs, outputs: [] } },
      ] as StudioNode[]
      const edges = [{ id: 'frame', source: 'pattern', sourceHandle: 'frame', target: 'leds', targetHandle: 'frame' }] as StudioEdge[]
      const cpp = generateCpp(nodes, edges, { scenic: pattern.subgraph })
      expect(cpp, pattern.name).toContain('buf_pattern__')
      expect(cpp, pattern.name).not.toMatch(/\b(?:undefined|NaN)\b/)
    }
  })
})
