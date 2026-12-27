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

function sketch(nodeType: string, properties: Record<string, unknown> = {}): string {
  return generateCpp(
    [node('n', nodeType, properties), node('out', 'MatrixOutput', { width: 16, height: 16 })],
    [{ id: 'e', source: 'n', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as StudioEdge],
  )
}

describe('Starfield pixel placement', () => {
  it('rounds a star position as Math.round does, negatives included', () => {
    const cpp = sketch('Starfield')
    expect(cpp).toMatch(/int _px=\(int\)floorf\(WIDTH\/2\.0f\+\(.*?\)\*WIDTH\*0\.35f\+0\.5f\)/)
    expect(cpp).toMatch(/_py=\(int\)floorf\(HEIGHT\/2\.0f\+\(.*?\)\*HEIGHT\*0\.35f\+0\.5f\);/)
    for (const at of [8.56, 0.5, -0.5, -0.7, -1.5]) expect(Math.floor(at + 0.5) + 0).toBe(Math.round(at) + 0)
  })
})

describe('Network Ripple explode', () => {
  it('leaves a freshly split branch alone for the rest of the frame', () => {
    const cpp = sketch('NetworkRipple', { behaviour: 'explode' })
    expect(cpp).toContain('uint16_t _new=0;')
    expect(cpp).toMatch(/if\(!_rp_\w*l\[_i\]\|\|\(_new&\(1u<<_i\)\)\) continue;/)
    expect(cpp).toContain('_new|=1u<<_slot;')
    // As advanceRipple does, every branch carries straight on past later nodes.
    expect(cpp).toContain('_go(_be,_bd,_bo);')
    expect(cpp).toContain('_go(_ei,_dd,_of);')

    // The slot loop for a parent in slot 0 whose child lands in slot 1.
    const n = 8, step = 0.4, live = [true, false], offset = [7.9, 0]
    let fresh = 0
    for (let i = 0; i < 2; i++) {
      if (!live[i] || fresh & (1 << i)) continue
      let of = offset[i] + step
      if (of >= n) { of -= n; offset[1] = of; live[1] = true; fresh |= 1 << 1 }
      offset[i] = of
    }
    expect(offset[1]).toBeCloseTo(offset[0], 5)
  })

  it('keeps the split bookkeeping out of the other behaviours', () => {
    for (const behaviour of ['straight', 'random']) {
      const cpp = sketch('NetworkRipple', { behaviour })
      expect(cpp).not.toContain('_new')
      expect(cpp).not.toContain('auto _go=')
    }
  })
})
