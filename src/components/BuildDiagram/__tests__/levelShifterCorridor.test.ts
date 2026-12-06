import { describe, expect, it } from 'vitest'
import { LS_OUTPUT_CORRIDOR_MAX_X, levelShifterOutputX } from '../wireRouting'

/*
 * The level shifter's output lanes run in a corridor between the chips and the
 * series resistors. At 13 px apart the twelfth lane used to cross the
 * resistor column and the sixteenth the output panels.
 */
describe('level shifter output corridor', () => {
  it('keeps the usual 13 px spacing while the outputs fit', () => {
    const lanes = Array.from({ length: 8 }, (_, index) => levelShifterOutputX(index, 8))
    expect(lanes.slice(1).map((x, index) => x - lanes[index])).toEqual(Array(7).fill(13))
  })

  it('packs many outputs into the corridor instead of running past it', () => {
    for (const count of [12, 16, 24, 32]) {
      const lanes = Array.from({ length: count }, (_, index) => levelShifterOutputX(index, count))
      expect(Math.max(...lanes)).toBeLessThanOrEqual(LS_OUTPUT_CORRIDOR_MAX_X)
      expect(new Set(lanes).size).toBe(count)
      expect([...lanes].sort((a, b) => a - b)).toEqual(lanes)
    }
  })
})
