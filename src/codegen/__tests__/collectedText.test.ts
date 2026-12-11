import { describe, expect, it } from 'vitest'
import { buildPatternRenderers, generateShowSketch } from '../showGenerator'
import { generatePlayerSketch } from '../playerSketchGenerator'
import { buildGraphDiagnostics, findDeployBlockingErrors, findSdVideoErrors } from '../../utils/validateGraph'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'
import { TEXT_FONTS } from '../../nodes/shared/font'
import { asCustomFont, customFontKey } from '../../nodes/shared/customFont'

function node(id: string, type: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle })
const frame = (source: string, target: string) => edge(source, 'frame', target, 'frame')
const fqbn = 'esp32:esp32:esp32s3'

describe('collected pattern dependencies', () => {
  const nodes = [node('pc', 'PatternCollection', { patternIds: ['a', 'b'] }), node('show', 'PatternSlideshow'), node('out', 'MatrixOutput')]
  const edges = [edge('pc', 'patternset', 'show', 'patternset'), frame('show', 'out')]
  const textGroup = {
    nodes: [node('number', 'FormatNumber', { value: 42 }), node('text', 'Text'), node('output', 'GroupOutput')],
    edges: [edge('number', 'text', 'text', 'text'), frame('text', 'output')],
  }

  it('preserves one formatter and font for two collected text patterns in both hosts', () => {
    const groups = { a: textGroup, b: textGroup } as GroupRegistry
    const renderers = buildPatternRenderers(['a', 'b'], groups)
    for (const cpp of [generateShowSketch(nodes, edges, groups), generatePlayerSketch({}, renderers, { genericPlayer: true })]) {
      expect(cpp.match(/^#define DS_TEXT_BYTES /gm)).toHaveLength(1)
      expect(cpp.match(/^static void _dsFormatNumber\(/gm)).toHaveLength(1)
      expect(cpp.match(/^static const uint8_t _fontCols\[/gm)).toHaveLength(1)
      expect(cpp.match(/^static uint8_t _fontCol\(/gm)).toHaveLength(1)
      expect(cpp).toContain('void render_p0(')
      expect(cpp).toContain('void render_p1(')
    }
  })

  it('lifts each font a collected wired Text names, once, and no other', () => {
    const inFont = (font: string) => ({
      nodes: [node('number', 'FormatNumber', { value: 42 }), node('text', 'Text', { font }), node('output', 'GroupOutput')],
      edges: [edge('number', 'text', 'text', 'text'), frame('text', 'output')],
    })
    const groups = { a: inFont('5x8'), b: inFont('5x8'), c: textGroup } as GroupRegistry
    const collection = [node('pc', 'PatternCollection', { patternIds: ['a', 'b', 'c'] }), ...nodes.slice(1)]
    const renderers = buildPatternRenderers(['a', 'b', 'c'], groups)
    for (const cpp of [generateShowSketch(collection, edges, groups), generatePlayerSketch({}, renderers, { genericPlayer: true })]) {
      expect(cpp.match(/^static const uint8_t _fontCols_5x8\[/gm)).toHaveLength(1)
      expect(cpp.match(/^static uint8_t _fontCol_5x8\(/gm)).toHaveLength(1)
      expect(cpp.match(/^static const uint8_t _fontCols\[/gm)).toHaveLength(1)
      expect(cpp.match(/^static uint8_t _fontCol\(/gm)).toHaveLength(1)
      expect(cpp).toContain('_fontCol_5x8(_ts[')
      expect(cpp).not.toMatch(/_fontCols?_(4x6|6x8)/)
    }
    // A show whose patterns all draw in 5x8 carries no 3x5 table.
    const only = buildPatternRenderers(['a', 'b'], groups).helpers.join('\n')
    expect(only).toContain('static uint8_t _fontCol_5x8(')
    expect(only).not.toMatch(/_fontCol\(|_fontChars/)
  })

  it('lifts an imported font once for the patterns that share its glyphs', () => {
    const customFont = { name: 'Flipped', w: 5, h: 8, glyphs: Object.fromEntries(
      Object.entries(TEXT_FONTS['5x8'].glyphs).map(([ch, rows]) => [ch, [...rows].reverse()])) }
    const other = { ...customFont, glyphs: { ...customFont.glyphs, A: [1, 2, 3, 4, 5, 6, 7, 8] } }
    const key = customFontKey(asCustomFont(customFont)!), otherKey = customFontKey(asCustomFont(other)!)
    const imported = (font: unknown) => ({
      nodes: [node('number', 'FormatNumber', { value: 42 }), node('text', 'Text', { font: 'custom', customFont: font }), node('output', 'GroupOutput')],
      edges: [edge('number', 'text', 'text', 'text'), frame('text', 'output')],
    })
    const groups = { a: imported(customFont), b: imported({ ...customFont, name: 'Renamed' }), c: imported(other), d: textGroup } as GroupRegistry
    const ids = ['a', 'b', 'c', 'd']
    const collection = [node('pc', 'PatternCollection', { patternIds: ids }), ...nodes.slice(1)]
    const renderers = buildPatternRenderers(ids, groups)
    for (const cpp of [generateShowSketch(collection, edges, groups), generatePlayerSketch({}, renderers, { genericPlayer: true })]) {
      for (const fontKey of [key, otherKey]) {
        expect(cpp.match(new RegExp(`^// Studio ${fontKey} font$`, 'gm')), fontKey).toHaveLength(1)
        expect(cpp.match(new RegExp(`^static const uint8_t _fontCols_${fontKey}\\[`, 'gm')), fontKey).toHaveLength(1)
        expect(cpp.match(new RegExp(`^static uint8_t _fontCol_${fontKey}\\(`, 'gm')), fontKey).toHaveLength(1)
      }
      expect(cpp.match(new RegExp(`_fontCol_${key}\\(_ts\\[`, 'g'))).toHaveLength(2)
      expect(cpp.match(/^static uint8_t _fontCol\(/gm)).toHaveLength(1)
      expect(cpp).not.toMatch(/Flipped|Renamed/)
    }
  })

  it('does not capture a shared font twice when it follows Code-node globals', () => {
    const group = {
      nodes: [node('code', 'Code', { globalCode: 'float textGain = 0.5f;', code: '' }),
        ...textGroup.nodes.filter((entry) => entry.id !== 'output'), node('blend', 'Blend'), node('output', 'GroupOutput')],
      edges: [edge('number', 'text', 'text', 'text'), edge('text', 'frame', 'blend', 'a'),
        edge('code', 'frame', 'blend', 'b'), frame('blend', 'output')],
    }
    const renderers = buildPatternRenderers(['a'], { a: group } as GroupRegistry)
    const helpers = renderers.helpers.join('\n')
    expect(helpers).toContain('float textGain = 0.5f;')
    expect(helpers.match(/^static const uint8_t _fontCols\[/gm)).toHaveLength(1)
    expect(helpers.match(/^static uint8_t _fontCol\(/gm)).toHaveLength(1)
  })

  it('blocks a collected SD Video, including a nested group, at the deploy gate', () => {
    const video = {
      nodes: [node('video', 'SDVideo', { clip: { id: 'clip', name: 'clip', w: 16, h: 16, fps: 24, frames: 10 } }), node('output', 'GroupOutput')],
      edges: [frame('video', 'output')],
    }
    const groups = {
      a: { nodes: [node('nested', 'Group', { groupId: 'video' }), node('output', 'GroupOutput')], edges: [frame('nested', 'output')] },
      b: textGroup, video,
    } as GroupRegistry
    const graph = [...nodes, node('sd', 'SDCard')]
    expect(findSdVideoErrors(graph, edges, fqbn, groups)).toContainEqual(expect.stringContaining('not in a Music Player or show build'))
    expect(findDeployBlockingErrors(graph, edges, fqbn, undefined, groups)).toContainEqual(expect.stringContaining('not in a Music Player or show build'))
    expect(buildGraphDiagnostics(graph, edges, { selectedFqbn: fqbn, groups })).toContainEqual(expect.objectContaining({
      severity: 'error', message: expect.stringContaining('not in a Music Player or show build'), nodeIds: ['pc'],
    }))
    // An unused collection cannot block an otherwise ordinary sketch.
    expect(findSdVideoErrors([node('solid', 'SolidColor'), node('out', 'MatrixOutput'), nodes[0]], [frame('solid', 'out')], fqbn, groups)).toEqual([])
  })

  it('validates SD Video hardware inside an ordinary group', () => {
    const groups = { video: { nodes: [node('video', 'SDVideo'), node('output', 'GroupOutput')], edges: [frame('video', 'output')] } } as GroupRegistry
    const graph = [node('nested', 'Group', { groupId: 'video' }), node('out', 'MatrixOutput')]
    expect(findSdVideoErrors(graph, [frame('nested', 'out')], fqbn, groups)).toEqual(expect.arrayContaining([
      expect.stringContaining('has no clip'), expect.stringContaining('Add an SD Card'),
    ]))
  })
})
