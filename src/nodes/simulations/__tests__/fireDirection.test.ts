import { describe, expect, it } from 'vitest'
import {
  FIRE_DIRECTIONS, fireDirection, fireGridCpp, firePrimaryLen, fireSecondaryLen, fireToXY, fireXYCpp,
} from '../fireDirection'

/*
 * Fire's heat grid is mapped onto the canvas by the preview (`fireToXY`) and
 * by the sketch (`fireXYCpp`). They sit side by side in fireDirection.ts; this
 * evaluates the emitted C++ over the same WIDTH, HEIGHT, p and s and holds
 * the two to one answer. The expressions are integer arithmetic and a
 * ternary, which read the same in JavaScript.
 */
function evalCpp(expr: string, vars: Record<string, number>): number {
  return Number(new Function(...Object.keys(vars), `return ${expr}`)(...Object.values(vars)))
}

// A portrait and a landscape matrix, a ring-like square, and a row string,
// where `auto` burns along the row instead of up.
const CANVASES = [[16, 16], [8, 32], [32, 8], [60, 1], [144, 2]] as const

describe('Fire heat grid: preview and firmware map it the same way', () => {
  it.each(FIRE_DIRECTIONS)('%s gives the grid the same lengths', (choice) => {
    for (const [W, H] of CANVASES) {
      const direction = fireDirection(choice, W, H)
      // `auto` reaches the emitter unresolved only when each output renders
      // its own canvas; resolved, it is one of the four named directions.
      for (const emitted of choice === 'auto' ? ['auto', direction] as const : [choice]) {
        const { P, S } = fireGridCpp(emitted)
        expect(evalCpp(P, { WIDTH: W, HEIGHT: H }), `${emitted} P on ${W}x${H}`).toBe(firePrimaryLen(direction, W, H))
        expect(evalCpp(S, { WIDTH: W, HEIGHT: H }), `${emitted} S on ${W}x${H}`).toBe(fireSecondaryLen(direction, W, H))
      }
    }
  })

  it.each(FIRE_DIRECTIONS)('%s lands every heat cell on the same pixel', (choice) => {
    for (const [W, H] of CANVASES) {
      const direction = fireDirection(choice, W, H)
      const P = firePrimaryLen(direction, W, H), S = fireSecondaryLen(direction, W, H)
      for (const emitted of choice === 'auto' ? ['auto', direction] as const : [choice]) {
        const { x, y } = fireXYCpp(emitted, '_p', '_s')
        const seen = new Set<number>()
        for (let p = 0; p < P; p++) for (let s = 0; s < S; s++) {
          const vars = { WIDTH: W, HEIGHT: H, _p: p, _s: s }
          const [px, py] = fireToXY(direction, p, s, W, H)
          expect([evalCpp(x, vars), evalCpp(y, vars)], `${emitted} (${p},${s}) on ${W}x${H}`).toEqual([px, py])
          seen.add(py * W + px)
        }
        // The grid covers the canvas exactly once: no pixel missed or doubled.
        expect(seen.size, `${emitted} on ${W}x${H}`).toBe(W * H)
      }
    }
  })
})
