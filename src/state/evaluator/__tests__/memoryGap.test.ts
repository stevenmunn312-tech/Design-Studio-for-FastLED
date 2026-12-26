import { afterEach, describe, expect, it, vi } from 'vitest'
import { instanceState, markStateUsed, maybePruneEvaluatorState, resetEvaluatorState } from '../memory'

const latches = instanceState('memoryGapTest', new Map<string, number>())

describe('evaluator state across a gap in evaluation', () => {
  afterEach(() => { vi.restoreAllMocks(); resetEvaluatorState() })

  /** Run passes a frame apart from `from` to `to` ms, each using `keys`. */
  function run(clock: { now: number }, from: number, to: number, keys: string[]): void {
    for (clock.now = from; clock.now <= to; clock.now += 100) {
      maybePruneEvaluatorState()
      for (const key of keys) markStateUsed(key)
    }
  }

  it('keeps state over a minute hidden or paused, and still reclaims a deleted node', () => {
    resetEvaluatorState()
    const clock = { now: 0 }
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    latches.set('kept', 1).set('deleted', 2)
    run(clock, 1_000, 2_000, ['kept', 'deleted'])
    // Nothing evaluates for 60 s; the first pass back prunes before it marks.
    run(clock, 62_000, 63_000, ['kept'])
    expect([...latches.keys()]).toEqual(['kept', 'deleted'])
    // The deleted node is no longer used: it goes once passes have run 30 s.
    run(clock, 63_100, 100_000, ['kept'])
    expect([...latches.keys()]).toEqual(['kept'])
  })
})
