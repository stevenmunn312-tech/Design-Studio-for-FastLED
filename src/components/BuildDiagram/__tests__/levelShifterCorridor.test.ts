import { describe, expect, it } from 'vitest'
import { LS_OUTPUT_CORRIDOR_MAX_X, levelShifterOutputX } from '../wireRouting'
import {
  LEVEL_SHIFTER_BYPASS_DEPTH,
  LEVEL_SHIFTER_X,
  levelShifterBypassPoint,
  levelShifterChipBottom,
  levelShifterChipY,
  levelShifterGeometry,
} from '../physicalDiagramLayout'
import { levelShifterFor, levelShifterPartIds } from '../../../state/peripherals/levelShifter'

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

/*
 * Each chip's 0.1 uF bypass capacitor is drawn under the chip's picture. It
 * must clear the picture above it and the detour lanes that wrap under the
 * chip (the first runs 18 below the frame, drawn 5 wide), for every part a
 * Board may name, and a printed page must never cut through it.
 */
describe('level shifter bypass capacitor', () => {
  it('sits between the chip picture and the first detour lane, between the pin columns', () => {
    expect(levelShifterPartIds().length).toBeGreaterThan(0)
    for (const partId of levelShifterPartIds()) {
      const geometry = levelShifterGeometry(levelShifterFor(partId))!
      for (const chipIndex of [0, 1]) {
        const chipY = levelShifterChipY(geometry, chipIndex * geometry.channels)
        const { x, y } = levelShifterBypassPoint(geometry, chipIndex)
        // The GND symbol reaches 8 above and below the leads' line.
        expect(y - 8, partId).toBeGreaterThan(chipY + geometry.render.y + geometry.render.height)
        expect(y + LEVEL_SHIFTER_BYPASS_DEPTH, partId).toBeLessThan(chipY + geometry.frameHeight + 18 - 2.5)
        expect(x).toBeGreaterThan(LEVEL_SHIFTER_X + geometry.leftPinX)
        expect(x).toBeLessThan(LEVEL_SHIFTER_X + geometry.rightPinX)
        expect(levelShifterChipBottom(geometry, chipIndex)).toBeGreaterThanOrEqual(y + LEVEL_SHIFTER_BYPASS_DEPTH)
      }
    }
  })
})
