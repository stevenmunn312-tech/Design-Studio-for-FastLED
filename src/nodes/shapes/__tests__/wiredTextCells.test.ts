import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { textBlockLayout, textFont, textScrollPeriod } from '../../shared/font'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle }) as StudioEdge

/** The emitted byte loop: the lead byte of each UTF-8 character. */
const boardCells = (text: string) => [...new TextEncoder().encode(text).slice(0, 64)].filter((b) => (b & 0xc0) !== 0x80).length

describe('wired Text with characters the font lacks', () => {
  const texts = ['21°C', 'café', '€5', 'hi 🔥', 'straße', 'ﬁn']

  it.each(['3x5', '5x8'])('%s: the preview and the sketch lay out the same cells', (id) => {
    const font = textFont(id)
    for (const text of texts) {
      const width = textBlockLayout(text, font, 1).width
      const board = boardCells(text) * (font.w + 1)
      expect(width, text).toBe(board)
      expect(textScrollPeriod(width, 16, 1, false), text).toBe(board + 16)
    }
  })

  it('counts and draws by character in the sketch', () => {
    const cpp = generateCpp(
      [node('s', 'TextValue', { text: '21°C' }), node('t', 'Text', { scroll: 1 }), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [edge('s', 'text', 't', 'text'), edge('t', 'frame', 'out', 'frame')],
    )
    expect(cpp).toContain('for (int _b = 0; _b < 64 && _utf[_b]; _b++) if ((_utf[_b] & 0xC0) != 0x80) _ts[_tl++] = _utf[_b];')
    // The draw reads the compacted characters, not the string's bytes.
    expect(cpp).toContain('const char* _utf = n_s_text; char _ts[64]; int _tl = 0;')
    expect(cpp).toContain('(_ts[_ci / ')
  })
})
