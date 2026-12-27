import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import {
  RIPPLE_MAX_RIPPLES, arrivalEnd, buildRippleTables, rippleShape, stepRippleSlots,
  type Ripple, type RippleTables,
} from '../rippleNetwork'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

/** The emitted explode loop over its fixed arrays, in JS. */
function sketchFrame(tables: RippleTables, slots: Array<Ripple | null>, dt: number, moved: number, life: number): void {
  const n = tables.ledsPerEdge
  const go = (r: Ripple) => {
    while (r.offset >= n) {
      const end = tables.ends[arrivalEnd(r.edge, r.dir)]
      const next = end.outgoing[end.straight]
      r.edge = next.edge; r.dir = next.dir; r.offset -= n
    }
  }
  let fresh = 0
  for (let i = 0; i < RIPPLE_MAX_RIPPLES; i++) {
    const live = slots[i]
    if (!live || fresh & (1 << i)) continue
    live.ageSec += dt
    if (live.ageSec >= life) { slots[i] = null; continue }
    const of = live.offset + moved
    if (of < n) { live.offset = of; continue }
    const out = tables.ends[arrivalEnd(live.edge, live.dir)].outgoing
    for (let c = 1; c < out.length; c++) {
      let slot = -1
      for (let j = 0; j < RIPPLE_MAX_RIPPLES; j++) if (!slots[j]) { slot = j; break }
      if (slot < 0) break
      const branch = { ...live, edge: out[c].edge, dir: out[c].dir, offset: of - n }
      go(branch)
      slots[slot] = branch
      fresh |= 1 << slot
    }
    live.edge = out[0].edge; live.dir = out[0].dir; live.offset = of - n
    go(live)
  }
}

describe('Network Ripple with every slot full', () => {
  const { shape, ledsPerEdge } = rippleShape({ networkPreset: 'triangles' })
  const tables = buildRippleTables(shape, ledsPerEdge, 32, 32)
  const full = (): Array<Ripple | null> => Array.from({ length: RIPPLE_MAX_RIPPLES }, (_, i) => (
    { edge: i % shape.edges.length, dir: 1 as const, offset: ledsPerEdge - 0.5, hue: i / 16, ageSec: i * 0.05 }
  ))

  it('keeps every existing ripple and drops the new branches', () => {
    const slots = full()
    stepRippleSlots(tables, slots, 0.02, 1, 3, 'explode', () => 0)
    expect(slots.map((r) => r?.hue)).toEqual(Array.from({ length: 16 }, (_, i) => i / 16))
  })

  it('holds the same ripples in the same slots as the sketch, frame after frame', () => {
    const preview = full(), board = full()
    let most = 0
    for (let frame = 0; frame < 120; frame++) {
      stepRippleSlots(tables, preview, 0.05, 1.7, 1.6, 'explode', () => 0)
      sketchFrame(tables, board, 0.05, 1.7, 1.6)
      expect(preview.map((r) => r && [r.edge, r.dir, r.offset.toFixed(6), r.hue])).toEqual(
        board.map((r) => r && [r.edge, r.dir, r.offset.toFixed(6), r.hue]))
      most = Math.max(most, preview.filter(Boolean).length)
    }
    expect(most).toBe(RIPPLE_MAX_RIPPLES)
  })

  it('matches the emitted slot rules', () => {
    const cpp = generateCpp(
      [node('n', 'NetworkRipple', { behaviour: 'explode' }), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [{ id: 'e', source: 'n', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as StudioEdge],
    )
    expect(cpp).toContain('if(_slot<0) break;')
    expect(cpp).toMatch(/for\(int _c=1;_c<_cnt;_c\+\+\)/)
  })
})
