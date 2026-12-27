import { afterEach, beforeEach, vi } from 'vitest'

/**
 * Give every test in the calling `describe` the same `Math.random` sequence.
 *
 * The Code node sandbox draws `random8`, `random16` and `random()` from
 * `Math.random`, so a game pattern's tallies swing with the draw, and a test
 * that asks for "at least four waves cleared" fails on the odd unlucky run.
 * A fixed sequence makes each run the same game.
 */
export function useSeededRandom(seed = 0x5eed): void {
  beforeEach(() => {
    let state = seed
    // mulberry32
    vi.spyOn(Math, 'random').mockImplementation(() => {
      state = (state + 0x6d2b79f5) | 0
      let x = Math.imul(state ^ (state >>> 15), 1 | state)
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296
    })
  })
  afterEach(() => { vi.restoreAllMocks() })
}
