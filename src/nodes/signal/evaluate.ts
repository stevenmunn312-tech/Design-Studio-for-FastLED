import { blankDmxSnapshot, type DmxSnapshot, clampDmxChannel, clampDmxByte } from '../../state/peripherals/dmx'
import { waveAt, waveHz } from './wave'
import type { NodeEvaluators } from '../../state/evaluator/types'
import { normalizedSeed, seededRandom, seedOffset } from '../../state/evaluator/random'
import { envelopeLevel, noiseLfoLevel, noiseLfoOctaves } from './scope'
import { denormRate, SPEED_MAX } from '../shared/speedRange'
import { speedPhase } from '../shared/speedClock'
import { instanceState } from '../../state/evaluator/memory'
import { tempoClockBpm } from './tempoClockBpm'
import { clampTimerDuration, stepTimer, timerMode, timerReadout, type TimerState } from './timerState'
import type { RtcPreview } from '../../state/peripherals/rtc'
import {
  SCHEDULE_DEFAULT_END, SCHEDULE_DEFAULT_START, scheduleClockStepped, scheduleTimeSeconds, scheduleWindowProgress,
} from './schedule'
import { finiteNumber } from '../shared/finiteCpp'

// Time node — the previous pass's `t`, for a measured `dt`.
const timePrev = instanceState('timePrev', new Map<string, number>())
// Interval (metronome) node — last fire time in seconds, keyed by state id.
const intervalLast = instanceState('intervalLast', new Map<string, number>())

// Envelope node — trigger fire time (seconds) + previous trigger level.
const envState = instanceState('envState', new Map<string, { fire: number; prev: boolean }>())
// Timer node — Stopwatch/Timer transport state (./timerState.ts).
const timerState = instanceState('timerState', new Map<string, TimerState>())
const dmxChannelState = instanceState('dmxChannelState', new Map<string, { last: number; seen: boolean }>())
// Random with a trigger — the held 0–1 draw and the trigger's previous level.
const randomHold = instanceState('randomHold', new Map<string, { draw: number; prev: boolean }>())

interface ScheduleState {
  prevActive: boolean
  lastPulseDay: number
  /** Previous in-range seconds-of-day sample, or null when the clock was not
   *  usable last frame. Trigger mode fires on the *crossing* of its scheduled
   *  instant rather than while inside a one-second window, so a coarse RTC, a
   *  slow frame, or a clock correction can't silently skip the day's pulse —
   *  and a board that boots after the instant does not back-fire. */
  prevSeconds: number | null
  prevDayKey: number
  /** The clock's Synced flag, wall time and animation time last frame: a
   *  change of Synced, or a clock that moved by neither time, is a step and a
   *  fresh start (`scheduleClockStepped`). */
  prevSynced: boolean
  prevWallT: number
  prevT: number
}
const scheduleState = instanceState('scheduleState', new Map<string, ScheduleState>())

// Clock/Transport node — free-runs from `resetOffset`; a `tap`/`sync` rising
// edge re-zeros the offset and (from the second pulse on) derives a live BPM
// from the pulse interval via an EMA, mirroring the millis()-based codegen.
interface ClockState {
  t: number
  /** Where the beat count at the current tempo starts from. */
  resetOffset: number
  /** Beats counted before `resetOffset`, at earlier tempos. */
  bankedBeats: number
  /** The tempo in force since `resetOffset`. */
  tempo: number | null
  lastPulseT: number | null
  tappedBpm: number | null
  prevTap: boolean
  prevSync: boolean
  prevReset: boolean
  lastBeatCount: number
  lastSubCount: number
}
const clockState = instanceState('clockState', new Map<string, ClockState>())

function scheduleDayEnabled(
  mode: string,
  weekday: number,
  props: Record<string, unknown>,
): boolean {
  if (mode === 'Every day') return true
  if (mode === 'Weekdays') return weekday >= 1 && weekday <= 5
  if (mode === 'Weekends') return weekday === 0 || weekday === 6
  const dayKeys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
  return props[dayKeys[Math.max(0, Math.min(6, Math.round(weekday)))] ?? 'sunday'] !== false
}

export const SIGNAL_EVALUATORS: NodeEvaluators = {
  // `dt` is the time since this node's previous pass, 0 on its first.
  TimeNode({ t, stateKey }, id) {
    const key = stateKey(id)
    const prev = timePrev.get(key)
    timePrev.set(key, t)
    return { time: t, dt: prev === undefined ? 0 : Math.max(0, t - prev) }
  },
  Wave({ num, t, stateKey }, id, props) {
    const amplitude = num(id, 'amplitude', props, 'amplitude', 1)
    const hz        = waveHz(props.rateUnit, num(id, 'frequency', props, 'frequency', 1), num(id, 'bpm', props, 'bpm', 60))
    const phase     = num(id, 'phase', props, 'phase', 0)
    const waveform  = String(props.waveform ?? 'sine')
    const level     = { unipolar: props.unipolar === true, offset: num(id, 'offset', props, 'offset', 0) }
    return { result: waveAt(waveform, amplitude, speedPhase(stateKey(id), t, hz), phase, level) }
  },
  // A draw every frame; with Trigger wired, one on the first pass and then
  // one per rising edge, held between. The sketch keeps the same draw count,
  // so a seeded sequence matches.
  Random({ input, num, incoming, stateKey }, id, props) {
    const lo = num(id, 'min', props, 'min', 0), hi = num(id, 'max', props, 'max', 1)
    const seed = normalizedSeed(props.seed)
    const key = stateKey(id)
    if (!incoming.has(`${id}:trigger`)) return { value: lo + seededRandom(key, seed) * (hi - lo) }
    const fire = Boolean(input(id, 'trigger', false))
    const prev = randomHold.get(key)
    const draw = !prev || (fire && !prev.prev) ? seededRandom(key, seed) : prev.draw
    randomHold.set(key, { draw, prev: fire })
    return { value: lo + draw * (hi - lo) }
  },
  // Smooth random: fBm of the simplex noise, sampled along time. Firmware reads
  // inoise16 instead (the documented approximation gap shared with Field Noise).
  NoiseSignal({ num, elapsedT: t, stateKey }, id, props) {
    const speed = denormRate(num(id, 'speed', props, 'speed', 0.25), SPEED_MAX.NoiseSignal)
    const lo = num(id, 'min', props, 'min', 0)
    const hi = num(id, 'max', props, 'max', 1)
    const seed = normalizedSeed(props.seed)
    const z = speedPhase(stateKey(id), t, speed) + seedOffset(seed, 0)
    // The fBm the on-node scope draws too (./scope.ts).
    const n = noiseLfoLevel(z, seedOffset(seed, 1), noiseLfoOctaves(props.octaves))
    return { value: lo + n * (hi - lo) }
  },
  // Trigger envelope — optional linear attack to 1 on a rising edge, then
  // linear decay to 0 (wire through Ease for a shaped curve).
  Envelope({ input, num, elapsedT: t, stateKey }, id, props) {
    const trig = Boolean(input(id, 'trigger', false))
    const attackProp = num(id, 'attack', props, 'attack', 0)
    const decayProp = num(id, 'decay', props, 'decay', 0.5)
    const attack = Number.isFinite(attackProp) ? Math.max(0, attackProp) : 0
    const decay = Number.isFinite(decayProp) ? Math.max(0.05, decayProp) : 0.5
    const key = stateKey(id)
    const prev = envState.get(key)
    // Forget the fire time on a clock reset (t jumped backwards).
    let fire = prev && prev.fire <= t ? prev.fire : -Infinity
    if (trig && !prev?.prev) fire = t
    envState.set(key, { fire, prev: trig })
    return { result: Math.max(0, Math.min(1, envelopeLevel(t - fire, attack, decay))) }
  },
  // One DateTime wire carries the whole reading: health, time of day, weekday
  // and the calendar date Trigger mode keys its once-a-day pulse on. Unwired,
  // the clock is not valid and every output stays low, as on the board.
  ScheduleTrigger({ input, stateKey, t, elapsedT }, id, props) {
    const key = stateKey(id)
    const mode = String(props.scheduleMode ?? 'Window')
    const dayMode = String(props.dayMode ?? 'Every day')
    const clock = input(id, 'dateTime', null) as Partial<RtcPreview> | null
    const valid = clock?.valid === true
    const synced = clock?.synced === true
    const enabled = Boolean(input(id, 'enabled', props.enabled !== false))
    const weekday = Math.max(0, Math.min(6, Math.round(Number(clock?.weekday ?? 0))))
    const secondsOfDay = Math.max(0, Math.min(86399.999, Number(clock?.secondsOfDay ?? 0)))
    const day = Math.max(1, Math.min(31, Math.round(Number(clock?.day ?? 1))))
    const month = Math.max(1, Math.min(12, Math.round(Number(clock?.month ?? 1))))
    const year = Math.max(1970, Math.round(Number(clock?.year ?? 1970)))
    const requireSync = props.requireSync === true
    const startSec = scheduleTimeSeconds(props.start, SCHEDULE_DEFAULT_START)
    const endSec = scheduleTimeSeconds(props.end, SCHEDULE_DEFAULT_END)
    const dayKey = year * 10_000 + month * 100 + day
    const prev = scheduleState.get(key)
      ?? { prevActive: false, lastPulseDay: -1, prevSeconds: null, prevDayKey: -1, prevSynced: false, prevWallT: elapsedT, prevT: t }
    // A Manual clock runs on preview time, the others on the wall; the board
    // has one millis() for both.
    if (mode === 'Trigger' && prev.prevSeconds !== null && prev.prevDayKey >= 0 && (synced !== prev.prevSynced
      || scheduleClockStepped(prev.prevSeconds, prev.prevDayKey, secondsOfDay, dayKey, [elapsedT - prev.prevWallT, t - prev.prevT]))) {
      prev.prevSeconds = null
      prev.prevDayKey = -1
    }
    const dayAllowed = scheduleDayEnabled(dayMode, weekday, props)
    const timeReady = valid && (!requireSync || synced)

    let active = false
    let start = false
    let end = false
    let progress = 0

    if (enabled && timeReady && dayAllowed) {
      if (mode === 'Trigger') {
        active = false
        // A new calendar day means the whole day lies ahead of us, so treat
        // the previous sample as "before midnight"; no previous sample at
        // all (first frame, or the clock was unusable) never fires.
        const since = prev.prevDayKey < 0 ? null : (prev.prevDayKey === dayKey ? prev.prevSeconds : -1)
        if (since !== null && since < startSec && secondsOfDay >= startSec && prev.lastPulseDay !== dayKey) {
          start = true
          prev.lastPulseDay = dayKey
        }
      } else if (startSec <= endSec) {
        active = secondsOfDay >= startSec && secondsOfDay <= endSec
      } else {
        active = secondsOfDay >= startSec || secondsOfDay <= endSec
      }
      if (active) progress = scheduleWindowProgress(secondsOfDay, startSec, endSec)
    }

    if (active && !prev.prevActive) start = true
    if (!active && prev.prevActive) end = true
    scheduleState.set(key, {
      prevActive: active,
      lastPulseDay: prev.lastPulseDay,
      // Only remember a sample the clock actually vouched for, so the first
      // frame after a sync is a fresh start rather than a giant jump.
      prevSeconds: timeReady ? secondsOfDay : null,
      prevDayKey: timeReady ? dayKey : -1,
      prevSynced: synced,
      prevWallT: elapsedT,
      prevT: t,
    })
    return { active, start, end, progress }
  },
  // Free-running BPM clock/transport — see ClockState above and the
  // matching `TempoClock` case in cppGenerator.ts (millis()-based, same edge
  // semantics so preview and firmware timing match).
  TempoClock({ input, num, elapsedT: t, stateKey }, id, props) {
    const key = stateKey(id)
    const prevSt = clockState.get(key)
    // Clock reset (t jumped backward) — start clean, same convention as
    // Interval/Trigger above.
    const didReset = prevSt !== undefined && t < prevSt.t
    const st: ClockState = (!prevSt || didReset)
      ? { t, resetOffset: t, bankedBeats: 0, tempo: null, lastPulseT: null, tappedBpm: null, prevTap: false, prevSync: false, prevReset: false, lastBeatCount: 0, lastSubCount: 0 }
      : { ...prevSt, t }

    const tapIn = Boolean(input(id, 'tap', false))
    const syncIn = Boolean(input(id, 'sync', false))
    const resetIn = Boolean(input(id, 'reset', false))
    const beatsPerBar = Math.max(1, Math.round(num(id, 'beatsPerBar', props, 'beatsPerBar', 4)))
    const subdivision = Math.max(1, Math.round(num(id, 'subdivision', props, 'subdivision', 2)))
    const baseBpm = Math.max(1, finiteNumber(num(id, 'bpm', props, 'bpm', 120)))

    // A tap/sync rising edge is a beat: it re-zeros phase on the nearest
    // whole beat, so the count carries on (a pulse just after a beat does not
    // repeat it, one just before fires it) and Bar still comes round. From the
    // second pulse on it blends a live BPM estimate from the pulse interval
    // (an out-of-range gap — too fast/slow to be a real tempo — drops the
    // running estimate instead of corrupting it with a bogus sample).
    const registerPulse = () => {
      if (st.lastPulseT !== null) {
        const interval = t - st.lastPulseT
        if (interval > 0.2 && interval < 3) {
          const sample = 60 / interval
          st.tappedBpm = st.tappedBpm !== null ? st.tappedBpm * 0.5 + sample * 0.5 : sample
        } else {
          st.tappedBpm = null
        }
      }
      st.lastPulseT = t
      st.bankedBeats = Math.round(st.bankedBeats + Math.max(0, (t - st.resetOffset) * (st.tempo ?? 0) / 60))
      st.resetOffset = t
    }
    // Edges on both at once are one beat, as the sketch ORs them.
    if ((tapIn && !st.prevTap) || (syncIn && !st.prevSync)) registerPulse()
    if (resetIn && !st.prevReset) {
      st.resetOffset = t
      st.bankedBeats = 0
      st.lastPulseT = null
      st.tappedBpm = null
      st.lastBeatCount = 0
      st.lastSubCount = 0
    }
    st.prevTap = tapIn
    st.prevSync = syncIn
    st.prevReset = resetIn

    const bpm = st.tappedBpm ?? baseBpm
    // Counted at the tempo the sketch counts in (thousandths of a BPM). A new
    // tempo banks the beats so far and counts on from here: all of the elapsed
    // time at the new tempo would jump the count and fire a burst of beats.
    const tempo = tempoClockBpm(bpm)
    if (st.tempo !== null && st.tempo !== tempo) {
      st.bankedBeats += Math.max(0, (t - st.resetOffset) * st.tempo / 60)
      st.resetOffset = t
    }
    st.tempo = tempo
    const elapsedBeats = st.bankedBeats + Math.max(0, (t - st.resetOffset) * tempo / 60)
    const phase = elapsedBeats - Math.floor(elapsedBeats)
    const beatCount = Math.floor(elapsedBeats)
    const beat = beatCount > st.lastBeatCount
    const bar = beat && beatCount % beatsPerBar === 0
    const subCount = Math.floor(elapsedBeats * subdivision)
    const sub = subCount > st.lastSubCount
    st.lastBeatCount = beatCount
    st.lastSubCount = subCount
    clockState.set(key, st)

    return { bpm, phase, beat, bar, subdivision: sub }
  },
  // Stopwatch / countdown Timer on the wall clock (elapsedT), so Master Speed
  // never scales it, as on the board's millis(). Stepping and the readout
  // live in ./timerState.ts; codegen's timerCpp mirrors them.
  Timer({ input, num, elapsedT: t, stateKey }, id, props) {
    const mode = timerMode(props.mode)
    const run = Boolean(input(id, 'run', Boolean(props.run ?? true)))
    const reset = Boolean(input(id, 'reset', Boolean(props.reset ?? false)))
    // A Stopwatch has no Duration, so a stale one can never disturb it.
    const duration = mode === 'Timer' ? clampTimerDuration(num(id, 'durationSec', props, 'durationSec', 300)) : 0
    const key = stateKey(id)
    const st = stepTimer(timerState.get(key), t, mode, run, reset, duration)
    timerState.set(key, st)
    return timerReadout(st)
  },
  // Metronome — fires a boolean pulse once every `interval` seconds. Stateful
  // (module-level intervalLast), keyed per group instance like other stateful
  // nodes. Mirrors the millis()-based timer the C++ generator emits.
  Interval({ num, elapsedT: t, stateKey }, id, props) {
    const interval = Math.max(0.05, finiteNumber(num(id, 'interval', props, 'interval', 0.5)))
    const key = stateKey(id)
    const last = intervalLast.get(key)
    let pulse = false
    if (last === undefined || t < last) {
      intervalLast.set(key, t)          // first tick, or clock reset
    } else if (t - last >= interval) {
      // The latest due time: a gap of many intervals is one pulse, not a burst.
      intervalLast.set(key, last + Math.floor((t - last) / interval) * interval)
      pulse = true
    }
    return { pulse }
  },
  DMXChannel({ input, num, stateKey }, id, props) {
    const snapshot = input(id, 'dmx', blankDmxSnapshot()) as DmxSnapshot
    const channel = clampDmxChannel(props.channel ?? 1, 1)
    const byte = clampDmxByte(snapshot.channels[channel - 1] ?? 0, 0)
    const threshold = clampDmxByte(num(id, 'activeThreshold', props, 'activeThreshold', 1), 1)
    const key = stateKey(id)
    const prev = dmxChannelState.get(key)
    const changed = prev?.seen === true && prev.last !== byte
    dmxChannelState.set(key, { last: byte, seen: true })
    return {
      value: byte / 255,
      byte,
      active: byte >= threshold,
      changed,
    }
  },
}
