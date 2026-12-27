import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { generateShowSketch } from '../showGenerator'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import type { GroupRegistry } from '../../state/graphEvaluator'
import type { StudioNode, StudioEdge } from '../../state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] } } as unknown as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string) =>
  ({ id: `${s}-${t}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as unknown as StudioEdge
const sketch = (type: string, properties: Record<string, unknown>) =>
  generateCpp([node('n', type, properties), node('o', 'MatrixOutput', { width: 8, height: 8 })], [edge('n', 'frame', 'o', 'frame')])

describe('number literals from saved properties', () => {
  it.each([1e20, 1e21, -1e20, '1e999', NaN, Infinity, -0, 1e-7])('stays inside C++ types for %s', (value) => {
    for (const type of ['SolidColor', 'Noise', 'Fire', 'Scanner', 'Line']) {
      const keys = Object.entries(libraryDefaults(type)).filter(([, v]) => typeof v === 'number').map(([k]) => k)
      const cpp = sketch(type, Object.fromEntries(keys.map((key) => [key, value])))
      expect(cpp).not.toMatch(/(?<![\w.])\d{12,}(?![\w.])|\de\+\d+(?![\d.]*f)|\bNaN\b|Infinity/)
    }
  })

  it('clamps and rounds a colour channel as the preview does', () => {
    expect(sketch('SolidColor', { r: 1e20, g: -5, b: 12.6 })).toContain('CRGB(255, 0, 13)')
  })

  it('brackets a negative number so that no subtraction turns into a decrement', () => {
    const cpp = sketch('Sunrise', { duration: -1 })
    expect(cpp).not.toMatch(/--\d/)
  })

  it('never writes NaN as a show data pin', () => {
    const group = { nodes: [node('c', 'SolidColor'), node('go', 'GroupOutput')], edges: [edge('c', 'frame', 'go', 'frame')] }
    const cpp = generateShowSketch(
      [node('pc', 'PatternCollection', { patternIds: ['g'] }), node('pm', 'PatternSlideshow'), node('o', 'MatrixOutput', { width: 8, height: 8, dataPin: 'abc' })],
      [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'o', 'frame')],
      { g: group } as unknown as GroupRegistry)
    expect(cpp).toContain('#define DATA_PIN 5')
    expect(cpp).not.toContain('NaN')
  })
})
