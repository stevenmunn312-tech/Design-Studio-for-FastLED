import { beforeEach, describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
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

beforeEach(() => resetEvaluatorState())

describe('Field Formula non-finite results', () => {
  // Finite in doubles, past 32-bit float's range: the board has infinity.
  it.each(['exp(100)', 'pow(10,40)', '1e30*1e30', 'exp(100) + prev'])('%s is 0 in the preview, as on the board', (formula) => {
    const n = node('n', 'FieldFormula', { formula })
    const field = evaluateGraphFull([n], [], 0, 4, 4, {}, true, true).outputs.get('n')!.field as Float32Array
    expect([...field]).toEqual(new Array(16).fill(0))
  })

  it.each(['0.1/r', '0.1/r + prev'])('%s: the sketch writes 0 where the preview does', (formula) => {
    const n = node('n', 'FieldFormula', { formula })
    const field = evaluateGraphFull([n], [], 0, 16, 16, {}, true, true).outputs.get('n')!.field as Float32Array
    // r is 0 at this pixel, where the formula divides by it.
    expect(field[8 * 16 + 8]).toBe(0)

    const cpp = generateCpp(
      [n, node('p', 'FieldToFrame'), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [edge('n', 'field', 'p', 'field'), edge('p', 'frame', 'out', 'frame')],
    )
    expect(cpp).toContain('[_y*WIDTH+_x]=isfinite(_v)?constrain(_v,0.0f,1.0f):0.0f;')
    expect(cpp).not.toContain('[_y*WIDTH+_x]=constrain(_v,0.0f,1.0f);')
  })
})
