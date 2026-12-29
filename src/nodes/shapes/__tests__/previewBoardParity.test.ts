import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraph } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { RING_ROUND, ringCanvasDiameter, ringSampleMap } from '../../../state/output/ledOutputForm'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string): StudioEdge =>
  ({ id: 'e', source, sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }) as StudioEdge

describe('ring track: the sketch draws the pixel the LED output samples', () => {
  it.each([
    ['Gauge', { gaugeStyle: 'ring', ringLeds: 24, value: 1 }],
    ['StringParticles', { track: 'ring', ringLeds: 24, ledSource: 'custom' }],
  ])('%s', (type, props) => {
    const cpp = generateCpp([node('n', type, props), node('out', 'MatrixOutput', { form: 'ring', ledCount: 24 })], [edge('n')])
    const bias = /floorf\(_cx\+_rad\*sinf\(_th\)\+([\d.]+)f\)/.exec(cpp)?.[1]
    expect(Number(bias)).toBe(RING_ROUND)
    expect(cpp).toContain(`floorf(_cy-_rad*cosf(_th)+${bias}f)`)
  })

  it('agrees in 32-bit float for every ring up to 241 LEDs', () => {
    const f = Math.fround
    for (let count = 3; count <= 241; count++) {
      const d = ringCanvasDiameter(count)
      const c = f((d - 1) / 2)
      const at = (v: number) => Math.min(d - 1, Math.max(0, Math.floor(f(v + f(RING_ROUND)))))
      const board = Array.from({ length: count }, (_, k) => {
        const th = f(f(k * f(6.2831853)) / count)
        return at(f(c - f(c * f(Math.cos(th))))) * d + at(f(c + f(c * f(Math.sin(th)))))
      })
      expect(board, `${count} LEDs`).toEqual(ringSampleMap(count, 0, 'cw', d, d))
    }
  })
})

describe('a turned Shape rectangle', () => {
  it('keeps its corners in the preview', () => {
    const frame = evaluateGraph([node('s', 'Shape', { shape: 'rect', rotation: 45 }), node('out', 'MatrixOutput', { width: 32, height: 32 })], [edge('s')], 0, 32, 32)!
    for (const p of [frame[16][1], frame[1][16]]) expect(p.r + p.g + p.b).toBeGreaterThan(0)
  })
})
