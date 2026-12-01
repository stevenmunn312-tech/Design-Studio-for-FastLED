// The online library can only add parts of a registered part type, so a
// hardware node type that is missing from the registry is a kind of part no
// user can ever download. Each one must be registered or say why it is not.
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { isHardwareNodeType } from '../../hardware'
import { partTypeById } from '../partTypes'

/** Hardware node types that name no library part, and why. */
const NO_PART_TYPE: Record<string, string> = {
  Board: 'a controller is a board profile, imported by import-board-assets.py, not a library part',
  StereoVuMeter: 'two LED columns driven as meters; the LEDs are an LED output product',
  TouchInput: 'the glass of a touch panel: its chip and pins belong to the display part',
  // Open gaps, closed by docs/plans/library-widening-release.md workstream B.
  ButtonBank: 'planned: draws one generic module until it gains a `button` block',
  PotInput: 'planned: draws one generic module until it gains a `potentiometer` block',
}

describe('hardware node types and the part type registry', () => {
  const hardwareTypes = NODE_LIBRARY.map((node) => node.type).filter(isHardwareNodeType)

  it('registers every hardware node type, or records why it names no part', () => {
    const unaccounted = hardwareTypes.filter((type) => !partTypeById(type) && !NO_PART_TYPE[type])
    expect(unaccounted).toEqual([])
  })

  it('keeps the exceptions current', () => {
    const stale = Object.keys(NO_PART_TYPE).filter((type) => partTypeById(type) || !hardwareTypes.includes(type))
    expect(stale).toEqual([])
  })
})
