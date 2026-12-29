import { describe, expect, it } from 'vitest'
import {
  advanceSequence, asPatternSteps, blankSequenceCursor, sequenceRoleNames, sequenceRoleStart, stepRoleValue,
  storedPatternSteps, type PatternStep,
} from '../patternSequence'
import type { PickEntry } from '../patternPick'

const entries = (n: number, tags: Partial<PickEntry>[] = []): PickEntry[] =>
  Array.from({ length: n }, (_, i) => ({ weight: 1, energy: [], sections: [], ...tags[i] }))

const never = () => {
  throw new Error('drew a random number')
}

describe('pattern sequence', () => {
  it('opens on the first step it names', () => {
    const steps: PatternStep[] = [{ index: 3, hold: 2, transition: 'crossfade', transitionSec: 1 }]
    const opened = advanceSequence(steps, blankSequenceCursor(), entries(4), 0, 0, false, false, 0, never)
    expect(opened.cursor.patternIndex).toBe(3)
  })

  it('opens a tag step on the first eligible pattern without a draw, as the sketches do', () => {
    const steps: PatternStep[] = [{ sections: ['drop'], hold: 2, transition: 'crossfade', transitionSec: 1 }]
    const tagged = entries(3, [{ sections: ['verse'] }, { sections: ['drop'] }, { sections: ['drop'] }])
    const opened = advanceSequence(steps, blankSequenceCursor(), tagged, 0, 0, false, false, 0, never)
    expect(opened.cursor.patternIndex).toBe(1)
    const untagged = advanceSequence(steps, blankSequenceCursor(), entries(3), 0, 0, false, false, 0, never)
    expect(untagged.cursor.patternIndex).toBe(0)
  })

  it('follows a saved pattern through a reorder and picks by tag once it leaves', () => {
    const saved = [{ patternId: 'b', hold: 4, transition: 'wipe', transitionSec: 1 }]
    expect(asPatternSteps(saved, ['a', 'b', 'c'])[0].index).toBe(1)
    expect(asPatternSteps(saved, ['b', 'c', 'a'])[0].index).toBe(0)
    const gone = asPatternSteps(saved, ['a', 'c'])[0]
    expect(gone.index).toBeUndefined()
    expect(gone.patternId).toBe('b')
    // A raw index is not a saved form: it named a row, not a pattern.
    expect(asPatternSteps([{ index: 1, hold: 4 }], ['a', 'b'])[0].index).toBeUndefined()
  })

  it('stores what the lane editor resolved as group ids', () => {
    const steps: PatternStep[] = [
      { index: 2, hold: 4, transition: 'crossfade', transitionSec: 1 },
      { patternId: 'gone', hold: 2, transition: 'crossfade', transitionSec: 1 },
      { hold: 2, transition: 'crossfade', transitionSec: 1 },
    ]
    expect(storedPatternSteps(steps, ['a', 'b', 'c'])).toEqual([
      { patternId: 'c', hold: 4, transition: 'crossfade', transitionSec: 1 },
      { patternId: 'gone', hold: 2, transition: 'crossfade', transitionSec: 1 },
      { hold: 2, transition: 'crossfade', transitionSec: 1 },
    ])
  })
})

describe('sequence step values', () => {
  const base = { hold: 4, transition: 'crossfade', transitionSec: 0 }
  const steps: PatternStep[] = [
    { ...base },
    { ...base, speed: 2, energyValue: 0.4, params: { glow: 0.3, 'not a name': 1, palette: 2 } },
    { ...base, brightness: 0.5, params: { glow: 0.9 } },
  ]

  it('lists the inputs some step sets, fixed ones first', () => {
    expect(sequenceRoleNames(steps)).toEqual(['speed', 'reactivity', 'brightness', 'glow'])
    expect(sequenceRoleNames([{ ...base }])).toEqual([])
  })

  it('leaves the inputs live audio fills to the audio', () => {
    const withBass: PatternStep[] = [{ ...base, energyValue: 0.4, speed: 1, params: { bass: 0.2 } }]
    expect(sequenceRoleNames(withBass, true)).toEqual(['speed'])
  })

  it('reads one step value, a named input over the field of the same name', () => {
    expect(stepRoleValue(steps[1], 'speed')).toBe(2)
    expect(stepRoleValue(steps[1], 'reactivity')).toBe(0.4)
    expect(stepRoleValue(steps[0], 'speed')).toBeUndefined()
    expect(stepRoleValue({ ...base, speed: 2, params: { speed: 0.25 } }, 'speed')).toBe(0.25)
  })

  it('starts an input where a full loop leaves it', () => {
    expect(sequenceRoleStart(steps, 'glow')).toBe(0.9)
    expect(sequenceRoleStart(steps, 'speed')).toBe(2)
  })
})
