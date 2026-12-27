import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'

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

describe('Text with a negative scroll', () => {
  it.each([
    ['_totX', false, 'horizontal'], ['_totY', false, 'vertical'],
    ['_totX', true, 'horizontal'], ['_totY', true, 'vertical'],
  ])('floors the phase before the modulo (%s, wired %s)', (total, wired, scrollAxis) => {
    const text = node('t', 'Text', { scroll: -3, scrollAxis })
    const nodes = [text, node('out', 'MatrixOutput', { width: 16, height: 16 })]
    const edges = [edge('t', 'frame', 'out', 'frame')]
    if (wired) {
      nodes.push(node('s', 'TextValue'))
      edges.push(edge('s', 'text', 't', 'text'))
    }
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toMatch(new RegExp(`\\(\\(\\(\\(int\\)floorf\\([^;]*?\\)\\) % ${total}\\) \\+ ${total}\\) % ${total}`))
    if (wired) expect(cpp).toContain('// Text (wired)')

    const period = 35, phase = -0.5
    const preview = Math.floor(((phase % period) + period) % period)
    expect(((Math.floor(phase) % period) + period) % period).toBe(preview)
  })
})
