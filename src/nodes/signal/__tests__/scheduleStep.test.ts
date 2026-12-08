/*
 * Schedule Trigger against a clock that steps. A board boots on its
 * compile-time seed, then NTP lands; a board link or clock sync corrects the
 * time; someone sets the module. None of those is the scheduled instant being
 * crossed, so none may fire the day's pulse. A clock that runs, however
 * slowly the frames come, still fires. The preview and the firmware snippet
 * see the same frames and must agree.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { SIGNAL_EVALUATORS } from '../evaluate'
import { scheduleClockStepped } from '../schedule'
import { timedControlCpp } from '../../../codegen/signalControlCpp'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'
import { resetEvaluatorState } from '../../../state/evaluator/memory'

interface Clock { valid: boolean; synced: boolean; secondsOfDay: number; year: number; month: number; day: number; weekday: number }
type Frame = { ms: number; clock: Clock }

const MONDAY = { year: 2026, month: 1, day: 5, weekday: 1 }
const at = (secondsOfDay: number, synced = false): Clock => ({ valid: true, synced, secondsOfDay, ...MONDAY })
const props = { scheduleMode: 'Trigger', start: '18:00' }

function preview(run: Frame[]): boolean[] {
  return run.map(({ ms, clock }) => {
    const ctx = {
      t: ms / 1000,
      elapsedT: ms / 1000,
      stateKey: (id: string) => `step:${id}`,
      input: (_id: string, key: string, fallback: unknown) => (key === 'dateTime' ? clock : fallback),
    }
    return Boolean(SIGNAL_EVALUATORS.ScheduleTrigger(ctx as never, 'n', props, {} as never, '').start)
  })
}

function firmware(run: Frame[]): boolean[] {
  const lines = timedControlCpp('ScheduleTrigger', 'n', props, { dateTime: 'clk', enabled: 'true' })!
  const step = compileCppSnippet(lines, ['clk'], ['n_n_start'])
  return run.map(({ ms, clock }) => Boolean(step(ms, { clk: clock as never }).n_n_start))
}

/** Frames 16 ms apart from `fromMs`, the clock running from `seconds`. */
function running(count: number, fromMs: number, seconds: number, synced = false): Frame[] {
  return Array.from({ length: count }, (_, i) => ({ ms: fromMs + i * 16, clock: at(seconds + i * 0.016, synced) }))
}

beforeEach(() => resetEvaluatorState())

describe('Schedule Trigger and a clock that steps', () => {
  it('does not fire when NTP lands on a seeded clock after boot', () => {
    // 17:59:00 on the compile-time seed, then synced 19:00:00.
    const run = [...running(10, 1000, 64740), ...running(10, 1160, 68400, true)]
    expect(preview(run)).not.toContain(true)
    expect(firmware(run)).not.toContain(true)
  })

  it('does not fire when a correction steps the clock over the instant', () => {
    // Synced throughout; a clock-sync correction moves 17:59 to 18:30.
    const run = [...running(10, 1000, 64740, true), ...running(10, 1160, 66600, true)]
    expect(preview(run)).not.toContain(true)
    expect(firmware(run)).not.toContain(true)
  })

  it('still fires on the crossing of a running clock, and after a step once it runs', () => {
    // A plain crossing.
    const plain = running(20, 1000, 64799.9)
    const plainPreview = preview(plain)
    expect(plainPreview.filter(Boolean)).toHaveLength(1)
    expect(firmware(plain)).toEqual(plainPreview)
    resetEvaluatorState()
    // 17:00, stepped to 17:59:57, then running over 18:00.
    const run = [...running(10, 1000, 61200), ...running(250, 1160, 64797)]
    const runPreview = preview(run)
    expect(runPreview.filter(Boolean)).toHaveLength(1)
    expect(firmware(run)).toEqual(runPreview)
  })

  it('still fires across a slow frame when the clock ran with it', () => {
    // A 90 s stall from 17:59:00 to 18:00:30: the clock moved as time did.
    const run: Frame[] = [{ ms: 1000, clock: at(64740) }, { ms: 91000, clock: at(64830) }]
    expect(preview(run)).toEqual([false, true])
    expect(firmware(run)).toEqual([false, true])
  })

  it('counts a clock that moved by either time as running', () => {
    expect(scheduleClockStepped(64799, 20260105, 64801, 20260105, [2])).toBe(false)
    // Past midnight into the next day is a second, not a day back.
    expect(scheduleClockStepped(86399.5, 20260105, 0.5, 20260106, [1])).toBe(false)
    expect(scheduleClockStepped(64740, 20260105, 68400, 20260105, [0.016])).toBe(true)
    // A Manual clock under Master Speed runs on animation time, not the wall.
    expect(scheduleClockStepped(100, 20260105, 110, 20260105, [5, 10])).toBe(false)
  })
})
