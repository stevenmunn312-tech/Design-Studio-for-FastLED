import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { stepGaugePeak, type GaugePeak } from '../../../state/evaluator/gauge'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

/*
 * Gauge peak hold is a hardware timer: the preview steps it on elapsedT, the
 * wall clock. The sketch once stepped it on the animation clock `t`, so
 * Master Speed stretched the hold and the clock's wrap reset it.
 */

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}
const edge = (id: string, source: string, sh: string, target: string, th: string) =>
  ({ id, source, target, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge

function peakLines(hold: number): string[] {
  const cpp = generateCpp(
    [node('g', 'Gauge', { peakHold: hold, palette: 'heat' }), node('out', 'MatrixOutput')],
    [edge('e', 'g', 'frame', 'out', 'frame')], {}, { deferPruning: true },
  ).split('\n')
  const first = cpp.findIndex((line) => line.includes('static float _gg_gpk'))
  const last = cpp.findIndex((line, i) => i > first && line.includes('float _pk=_gg_gpk;'))
  expect(first).toBeGreaterThan(-1)
  return cpp.slice(first, last + 1)
}

describe('Gauge peak hold clock', () => {
  it('reads millis(), never the animation clock', () => {
    const lines = peakLines(0.5).join('\n')
    expect(lines).toContain('millis()')
    expect(lines).not.toMatch(/\bt\b/)
  })

  it('holds and falls on the same frames as the preview', () => {
    const hold = 0.4
    const step = compileCppSnippet(peakLines(hold), ['_v'], ['_pk'])
    let state: GaugePeak | undefined
    let ms = 5000.3
    for (let i = 0; i < 240; i++) {
      // A burst, a long fall, a second smaller burst.
      const value = i < 10 ? 0.9 : i < 120 ? 0.2 : i < 130 ? 0.6 : 0.1
      const t = ms / 1000
      if (!state) state = { peak: value, stamp: t, last: t }
      const previewed = stepGaugePeak(state, value, hold, t)
      expect(Number(step(ms, { _v: value })._pk), `frame ${i}`).toBeCloseTo(previewed, 3)
      ms += 13.71 + ((i * 7919) % 17)
    }
  })
})
