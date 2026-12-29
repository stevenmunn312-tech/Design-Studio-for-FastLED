/*
 * The stateful signal nodes carry memory from one frame to the next, so a
 * single generated line can look right while the sequence it produces drifts
 * from the preview's. Each case here drives the preview handler and the
 * emitted firmware snippet (run by `compileCppSnippet`) through the same
 * inputs at the same, deliberately uneven, frame times and compares every
 * frame's output.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { SIGNAL_EVALUATORS } from '../evaluate'
import { MATH_EVALUATORS } from '../../math/evaluate'
import { timedControlCpp, timerCpp } from '../../../codegen/signalControlCpp'
import { scalarControlCpp } from '../../../codegen/scalarControlCpp'
import { timeNodeCpp } from '../../../codegen/signalTimeCpp'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'
import { libraryDefaults } from '../../../state/nodeLibrary'
import { resetEvaluatorState } from '../../../state/evaluator/memory'
import type { NodeEvaluator } from '../../../state/evaluator/types'

type Value = number | boolean
const NL = '\n'
type Frame = { ms: number; inputs?: Record<string, Value> }

/**
 * Frame times with the jitter a real loop has: 11–29 ms apart. The fraction
 * keeps an elapsed time from landing exactly on a threshold, where seconds in
 * a double and whole milliseconds may round either way and the comparison
 * would test float representation rather than the node.
 */
function frames(count: number, inputsAt: (ms: number, i: number) => Record<string, Value> = () => ({}), startMs = 1000.13): Frame[] {
  const out: Frame[] = []
  let ms = startMs
  for (let i = 0; i < count; i++) {
    out.push({ ms, inputs: inputsAt(ms, i) })
    ms += 11.37 + ((i * 7919) % 19)
  }
  return out
}

/** The preview handler's output port, frame by frame. */
function preview(handler: NodeEvaluator, props: Record<string, unknown>, port: string, run: Frame[]): Value[] {
  return run.map(({ ms, inputs = {} }) => {
    const ctx = {
      // Freeze animation time while the hardware timers keep running.
      t: handler === SIGNAL_EVALUATORS.Wave || handler === SIGNAL_EVALUATORS.TimeNode ? ms / 1000 : 0,
      elapsedT: ms / 1000,
      stateKey: (id: string) => `parity:${id}`,
      input: (_id: string, key: string, fallback: unknown) => (key in inputs ? inputs[key] : fallback),
      num: (_id: string, key: string, p: Record<string, unknown>, prop: string, fallback: number) =>
        key in inputs ? Number(inputs[key]) : Number(p[prop] ?? fallback),
    }
    return handler(ctx as never, 'n', props, {} as never, '')[port] as Value
  })
}

/** The firmware snippet's output variable, frame by frame. */
function firmware(lines: string[], inputs: string[], output: string, run: Frame[]): Value[] {
  const step = compileCppSnippet(lines, inputs.map((port) => `in_${port}`), [output])
  return run.map(({ ms, inputs: values = {} }) => step(ms, Object.fromEntries(inputs.map((port) => [`in_${port}`, values[port] ?? false])))[output])
}

function expectSame(previewed: Value[], flashed: Value[], tolerance = 1e-4): void {
  expect(flashed).toHaveLength(previewed.length)
  previewed.forEach((value, i) => {
    if (typeof value === 'boolean') expect(Boolean(flashed[i]), `frame ${i}`).toBe(value)
    else expect(Number(flashed[i]), `frame ${i}`).toBeCloseTo(value, -Math.log10(tolerance))
  })
}

/** A bool held high for `width` frames every `period` frames from `start`. */
const pulses = (start: number, period: number, width = 1) => (_ms: number, i: number) =>
  ({ trigger: i >= start && (i - start) % period < width })

beforeEach(() => resetEvaluatorState())

describe('stateful signal nodes: preview and firmware agree frame by frame', () => {
  it('Interval fires on the same frames without drifting', () => {
    const props = { ...libraryDefaults('Interval'), interval: 0.25 }
    const run = frames(400)
    // Unwired, the caller resolves the port to the property's value.
    const lines = scalarControlCpp('Interval', 'n', props, (port, fallback) => String(props[port as 'interval'] ?? fallback))!.loop
    const previewed = preview(SIGNAL_EVALUATORS.Interval, props, 'pulse', run)
    expect(previewed.filter(Boolean).length).toBeGreaterThan(20)
    expectSame(previewed, firmware(lines, [], 'n_n_pulse', run))
  })

  it('Envelope rises and falls on the same curve, attack and no attack', () => {
    for (const attack of [0, 0.15]) {
      resetEvaluatorState()
      const props = { ...libraryDefaults('Envelope'), attack, decay: 0.4 }
      const run = frames(300, pulses(10, 60, 3))
      const lines = timedControlCpp('Envelope', 'n', props, { trigger: 'in_trigger', attack: String(attack), decay: '0.4' })!
      expectSame(preview(SIGNAL_EVALUATORS.Envelope, props, 'result', run), firmware(lines, ['trigger'], 'n_n_result', run), 1e-2)
    }
  })

  // The two oscillators Wave absorbed: Counter's 0–1 ramp and BeatSin.
  it.each([
    ['a unipolar sawtooth ramp', { waveform: 'sawtooth', unipolar: true, frequency: 0.7 }],
    ['a unipolar sine at a BPM with an offset', { waveform: 'sine', unipolar: true, rateUnit: 'BPM', bpm: 75, amplitude: 0.6, offset: 0.2 }],
    ['a bipolar triangle', { waveform: 'triangle', frequency: 1.3, amplitude: 2, offset: -0.5 }],
    ['a square with a phase shift', { waveform: 'square', frequency: 0.9, phase: 0.3, amplitude: 0.8 }],
    ['an unknown waveform as a sine', { waveform: 'constructor', frequency: 1.1 }],
  ])('Wave runs %s on the shared clock', (_name, overrides) => {
    const props: Record<string, unknown> = { ...libraryDefaults('Wave'), ...overrides }
    const run = frames(200)
    const lines = scalarControlCpp('Wave', 'n', props, (port, fallback) => String(props[port] ?? fallback))!.loop
    expectSame(preview(SIGNAL_EVALUATORS.Wave, props, 'result', run), firmware([`  float t = millis() / 1000.0f;`, ...lines], [], 'n_n_result', run))
  })

  it('Time measures dt between passes', () => {
    const run = frames(50)
    const previewed = preview(SIGNAL_EVALUATORS.TimeNode, {}, 'dt', run)
    expect(previewed[0]).toBe(0)
    expect(previewed[5]).toBeCloseTo((run[5].ms - run[4].ms) / 1000)
    expectSame(previewed, firmware(timeNodeCpp('n', 'millis() / 1000.0f'), [], 'n_n_dt', run))
  })

  it('Tempo Clock keeps beating and counting bars under a steady Sync pulse', () => {
    const props = { ...libraryDefaults('TempoClock'), bpm: 120, beatsPerBar: 4, subdivision: 2 }
    // A pulse on the first frame past every half second, so it jitters around
    // the clock's own beat.
    let next = 1000
    const run = frames(600, (ms) => {
      const sync = ms >= next
      if (sync) next += 500
      return { sync }
    })
    const lines = timedControlCpp('TempoClock', 'n', props, {
      tap: 'false', sync: 'in_sync', reset: 'false', bpm: '120', beatsPerBar: '4', subdivision: '2',
    })!
    const pulsed = run.filter((frame) => frame.inputs!.sync).length
    for (const port of ['beat', 'bar', 'subdivision', 'phase', 'bpm']) {
      resetEvaluatorState()
      const previewed = preview(SIGNAL_EVALUATORS.TempoClock, props, port, run)
      if (port === 'beat') {
        expect(previewed.filter(Boolean).length).toBeGreaterThanOrEqual(pulsed - 2)
        expect(previewed.filter(Boolean).length).toBeLessThanOrEqual(pulsed + 1)
      }
      if (port === 'bar') expect(previewed.filter(Boolean).length).toBeGreaterThanOrEqual(Math.floor(pulsed / 4) - 1)
      expectSame(previewed, firmware(lines, ['sync'], `n_n_${port}`, run), 1e-2)
    }
  })

  it('Clock counts beats, bars and subdivisions and learns a tapped tempo', () => {
    const props = { ...libraryDefaults('TempoClock'), bpm: 100, beatsPerBar: 3, subdivision: 2 }
    // Taps 0.5 s apart from frame 40, then left alone.
    let lastTap = -Infinity
    const run = frames(500, (ms, i) => {
      const tap = i >= 40 && i < 200 && ms - lastTap >= 500
      if (tap) lastTap = ms
      return { tap }
    })
    const lines = timedControlCpp('TempoClock', 'n', props, {
      tap: 'in_tap', sync: 'false', reset: 'false', bpm: '100', beatsPerBar: '3', subdivision: '2',
    })!
    for (const port of ['beat', 'bar', 'subdivision', 'phase', 'bpm']) {
      resetEvaluatorState()
      expectSame(preview(SIGNAL_EVALUATORS.TempoClock, props, port, run), firmware(lines, ['tap'], `n_n_${port}`, run), 1e-2)
    }
  })

  // Five days in, a float of all the beats since the origin no longer
  // resolved a frame's step; the sketch counts whole milliseconds instead.
  it('Clock agrees with the preview days into a run, at a fractional tempo', () => {
    const props = { ...libraryDefaults('TempoClock'), bpm: 97.3, beatsPerBar: 4, subdivision: 3 }
    const startMs = 5 * 24 * 3600 * 1000 + 0.37
    // The origin is the first frame, so the run starts there and resumes
    // five days later: the split of whole minutes and thousandths of a BPM
    // is exercised on a large elapsed time.
    const run = [{ ms: 1000.13 }, ...frames(400, () => ({}), startMs)]
    const lines = timedControlCpp('TempoClock', 'n', props, {
      tap: 'false', sync: 'false', reset: 'false', bpm: '97.3f', beatsPerBar: '4', subdivision: '3',
    })!
    for (const port of ['beat', 'bar', 'subdivision', 'phase']) {
      resetEvaluatorState()
      expectSame(preview(SIGNAL_EVALUATORS.TempoClock, props, port, run), firmware(lines, [], `n_n_${port}`, run), 1e-3)
    }
    expect(lines.join(NL)).not.toMatch(/float _clkElapsed/)
    expect(lines.join(NL)).toContain('uint32_t _clkMs_n = millis() - _clkOrigin_n;')
  })

  // A late tempo change once re-counted all the elapsed time at the new tempo
  // and fired the difference as a burst.
  it('Clock counts on from a tempo changed late into a run, on both sides', () => {
    const props = { ...libraryDefaults('TempoClock'), beatsPerBar: 4, subdivision: 2 }
    const startMs = 600_000.37
    const run = [{ ms: 1000.13, inputs: { bpm: 120 } }, ...frames(400, (_ms, i) => ({ bpm: i < 100 ? 120 : i < 250 ? 130 : 87.5 }), startMs)]
    const lines = timedControlCpp('TempoClock', 'n', props, {
      tap: 'false', sync: 'false', reset: 'false', bpm: 'in_bpm', beatsPerBar: '4', subdivision: '2',
    })!
    for (const port of ['beat', 'bar', 'subdivision', 'phase']) {
      resetEvaluatorState()
      const previewed = preview(SIGNAL_EVALUATORS.TempoClock, props, port, run)
      // Seven seconds of frames hold at most 16 beats past the first catch-up.
      if (port === 'beat') expect(previewed.slice(2).filter(Boolean).length).toBeLessThan(20)
      expectSame(previewed, firmware(lines, ['bpm'], `n_n_${port}`, run), 1e-2)
    }
  })

  it('Interval pulses once after a gap, on both sides', () => {
    const props = { ...libraryDefaults('Interval'), interval: 0.5 }
    const run = [{ ms: 1000.13 }, ...frames(100, () => ({}), 27_000.37)]
    const lines = scalarControlCpp('Interval', 'n', props, () => '0.5f')!.loop
    const previewed = preview(SIGNAL_EVALUATORS.Interval, props, 'pulse', run)
    expect(previewed.slice(1, 6)).toEqual([true, false, false, false, false])
    expectSame(previewed, firmware(lines, [], 'n_n_pulse', run))
  })

  it('Timer counts whole milliseconds, never a float of seconds', () => {
    for (const mode of ['Stopwatch', 'Timer']) {
      const lines = timerCpp('n', (port) => `n_n_${port}`, { run: 'true', reset: 'false', duration: '3.0f' }, { mode }).join(NL)
      expect(lines, mode).toContain('static uint32_t _tmrAcc_n = 0;')
      expect(lines, mode).not.toMatch(/float _tmrDt_n/)
    }
  })

  // Run is held low for a stretch and Reset pulsed twice, so the pause, the
  // rising-edge restart and (for a Timer) the run to zero are all exercised.
  it.each(['Stopwatch', 'Timer'])('Timer in %s mode counts, pauses and restarts alike', (mode) => {
    const props = { ...libraryDefaults('Timer'), mode, durationSec: 3 }
    const run = frames(500, (_ms, i) => ({ run: !(i >= 100 && i < 140), reset: (i >= 60 && i < 63) || (i >= 300 && i < 302) }))
    const lines = timerCpp('n', (port) => `n_n_${port}`, { run: 'in_run', reset: 'in_reset', duration: '3.0f' }, props)
    for (const port of ['seconds', 'done']) {
      resetEvaluatorState()
      const previewed = preview(SIGNAL_EVALUATORS.Timer, props, port, run)
      if (port === 'seconds') expect(previewed.some((value) => Number(value) > 0)).toBe(true)
      expectSame(previewed, firmware(lines, ['run', 'reset'], `n_n_${port}`, run), 1e-2)
    }
  })

  it.each(['debounce', 'toggle', 'changed', 'oneShot', 'pulseDivider', 'delay'])('Trigger %s', (triggerOp) => {
    const props = { ...libraryDefaults('Trigger'), triggerOp, stableTime: 0.05, holdTime: 0.1, divideBy: 3, delayTime: 0.2 }
    const run = frames(300, pulses(5, 23, 4))
    const ports = triggerOp === 'toggle' ? ['trigger', 'on', 'off'] : ['trigger']
    const lines = scalarControlCpp('Trigger', 'n', props, (port) => `in_${port}`)!.loop
    expectSame(preview(MATH_EVALUATORS.Trigger, props, 'out', run), firmware(lines, ports, 'n_n_out', run))
  })

  // From boot, with the trigger already high on the first frame: neither side
  // counts that as a rising edge, and One Shot is low until a real edge.
  it.each(['toggle', 'changed', 'oneShot', 'pulseDivider', 'delay'])('Trigger %s from a high first frame at boot', (triggerOp) => {
    const props = { ...libraryDefaults('Trigger'), triggerOp, holdTime: 0.1, divideBy: 2, delayTime: 0.2 }
    const run = frames(200, pulses(0, 30, 6), 3.13)
    const ports = triggerOp === 'toggle' ? ['trigger', 'on', 'off'] : ['trigger']
    const lines = scalarControlCpp('Trigger', 'n', props, (port) => `in_${port}`)!.loop
    const previewed = preview(MATH_EVALUATORS.Trigger, props, 'out', run)
    expectSame(previewed, firmware(lines, ports, 'n_n_out', run))
    if (triggerOp === 'oneShot') expect(previewed.slice(0, 6).some(Boolean)).toBe(false)
  })

  it('Trigger oneShot is low at boot with no trigger', () => {
    const props = { ...libraryDefaults('Trigger'), triggerOp: 'oneShot', holdTime: 0.1 }
    const run = frames(20, () => ({ trigger: false }), 0.13)
    const lines = scalarControlCpp('Trigger', 'n', props, (port) => `in_${port}`)!.loop
    expect(lines.join(' ')).not.toContain('0xFFFFFFFF')
    expectSame(preview(MATH_EVALUATORS.Trigger, props, 'out', run), firmware(lines, ['trigger'], 'n_n_out', run))
  })
})

describe('Tempo Clock with one source on Tap and Sync', () => {
  it('takes one beat from both edges, as the sketch does', () => {
    const props = { ...libraryDefaults('TempoClock'), bpm: 120 }
    // Pressed a second apart: 60 BPM.
    let next = 1500
    const run = frames(200, (ms) => {
      const down = ms >= next
      if (down) next += 1000
      return { tap: down, sync: down }
    })
    const lines = timedControlCpp('TempoClock', 'n', props, {
      tap: 'in_tap', sync: 'in_sync', reset: 'false', bpm: '120', beatsPerBar: '4', subdivision: '2',
    })!
    resetEvaluatorState()
    const previewed = preview(SIGNAL_EVALUATORS.TempoClock, props, 'bpm', run)
    expect(Number(previewed[previewed.length - 1])).toBeCloseTo(60, 0)
    expectSame(previewed, firmware(lines, ['tap', 'sync'], 'n_n_bpm', run), 1e-2)
  })
})
