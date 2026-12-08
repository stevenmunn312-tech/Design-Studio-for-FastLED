import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { ownRandomCpp } from '../nodeRandomCpp'
import type { StudioNode } from '../../state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const FASTLED_DRAW = /\brandom(?:8|16)\(/

describe('seeded nodes draw from their own stream', () => {
  const seeded: [string, Record<string, unknown>][] = [
    ['Particles', {}],
    ['FlowField', {}],
    ['NetworkRipple', { behaviour: 'random' }],
    ['StringParticles', {}],
    ['Starfield', {}],
    ['Boids', {}],
    ['GameOfLife', {}],
    ['Automaton', { automatonType: 'elementary' }],
    ['DigitalRain', {}],
  ]

  for (const [type, extra] of seeded) {
    it(`${type} never reseeds or calls FastLED's global generator`, () => {
      const cpp = generateCpp([node('n', type, { ...extra, seed: 5 })], [])
      expect(cpp).not.toContain('random16_set_seed(')
      expect(cpp).not.toMatch(FASTLED_DRAW)
      expect(cpp).toContain('_Rn_n')
    })

    it(`${type} at seed 0 keeps running free on FastLED's generator`, () => {
      const cpp = generateCpp([node('n', type, { ...extra, seed: 0 })], [])
      expect(cpp).not.toContain('_Rn_n')
      expect(cpp).not.toContain('random16_set_seed(')
    })
  }

  it('rewrites only the draws a node makes, and leaves other lines alone', () => {
    expect(ownRandomCpp('x', 3, ['  int a = 1;'])).toEqual(['  int a = 1;'])
    const out = ownRandomCpp('x', 3, ['  int b = random8(); int c = random16(7);'])
    expect(out[1]).toBe('  int b = _Rn_x::r8(); int c = _Rn_x::r16m(7);')
    expect(out[0]).toContain('r8()')
    expect(out[0]).toContain('r16m(')
    expect(out[0]).not.toContain('r8m(')
  })
})
