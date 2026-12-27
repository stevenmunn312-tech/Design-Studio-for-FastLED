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

beforeEach(() => resetEvaluatorState())

describe('Fire2012 cooling past a byte', () => {
  it('saturates on the board as the preview does', () => {
    const cpp = generateCpp(
      [node('n', 'Fire', { fireStyle: 'fire2012', cooling: 255 }), node('out', 'MatrixOutput', { width: 8, height: 8 })],
      [{ id: 'e', source: 'n', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as StudioEdge],
    )
    expect(cpp).toContain('(uint8_t)(_qc>255.0f?255.0f:(_qc<0.0f?0.0f:_qc))')
    // At height 8 a draw of 1 asks for 320, which a bare cast wraps to 64.
    const qc = 1 * ((255 * 10 / 8) + 2)
    expect(Math.trunc(qc) & 0xff).toBe(64)
    expect(Math.trunc(qc > 255 ? 255 : qc < 0 ? 0 : qc)).toBe(255)
  })

  it('never heats a cell from a negative Cooling in the preview', () => {
    const run = (cooling: number) => {
      resetEvaluatorState()
      const n = node('n', 'Fire', { fireStyle: 'fire2012', cooling, sparking: 0, seed: 1 })
      let out: unknown
      for (let frame = 0; frame < 5; frame++) out = evaluateGraphFull([n], [], frame / 60, 8, 8, {}, true, true).outputs.get('n')!.frame
      return JSON.stringify(out)
    }
    // A bare negative draw would raise the heat, and past 255 wrap it.
    expect(run(-2000)).toBe(run(-2.5))
  })
})
