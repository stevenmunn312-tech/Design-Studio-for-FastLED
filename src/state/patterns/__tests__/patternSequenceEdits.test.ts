import { describe, expect, it } from 'vitest'
import { sequenceToShow, showToSequence, type PatternStep } from '../patternSequence'
import { moveEvents, withStepEvents } from '../../player/showLanes'

const steps: PatternStep[] = [
  { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1 },
  { index: 1, hold: 4, transition: 'wipe', transitionSec: 1, speed: 2, brightness: 0.5, energyValue: 0.7, palette: 'Lava' },
]

describe('a sequence through the lane editor', () => {
  it('keeps the opening step\'s transition, which plays on every wrap', () => {
    const back = showToSequence(sequenceToShow(steps, 500, false), steps, 500, false)
    expect(back[0].transitionSec).toBe(1)
  })

  it('moves a step\'s transition and values with its pattern clip', () => {
    const show = sequenceToShow(steps, 500, false)
    const clip = show.events.findIndex((event) => event.cmd === 'SET_PATTERN' && event.t === 4000)
    const events = moveEvents(show.events, withStepEvents(show.events, [clip]), 500, (t) => t, show.durationMs)
    const back = showToSequence({ ...show, events }, steps, 500, false)
    expect(back[0].hold).toBe(4.5)
    expect(back[1]).toMatchObject({ transition: 'wipe', transitionSec: 1, speed: 2, brightness: 0.5, energyValue: 0.7, palette: 'Lava' })
  })
})
