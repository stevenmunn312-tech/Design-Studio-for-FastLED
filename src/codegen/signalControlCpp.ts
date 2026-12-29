// Time-dependent signal nodes shared by normal sketches and template control
// graphs. Each one keeps the clock, reset and state the normal emitter already
// had: wall-clock millis(), a rising-edge reset where the node has one, and
// static locals keyed by the node id. They do not read the animation clock, so
// Master Speed does not scale them and a player's track position stays its own
// clock.
import { seedProp, floatLit } from './cppLiterals'
import { SCHEDULE_DEFAULT_END, SCHEDULE_DEFAULT_START, SCHEDULE_STEP_TOLERANCE_SECONDS, scheduleTimeSeconds } from '../nodes/signal/schedule'
import { rateCpp, SPEED_MAX } from '../nodes/shared/speedRange'
import { phaseTag, speedPhaseCpp } from '../nodes/shared/speedClockCpp'
import { animSecondsCpp } from './player/masterSpeedCpp'
import { seedOffset } from '../state/evaluator/random'
import type { ControlDataType } from './scalarControlCpp'
import { CLOCK_TIMER_MAX_SEC } from '../nodes/shapes/clockTimer'
import { timerMode } from '../nodes/signal/timerState'
import { TEMPO_CLOCK_MAX_BPM } from '../nodes/signal/tempoClockBpm'
import { finiteOrCpp } from '../nodes/shared/finiteCpp'

export interface TimedControlInput {
  /** `datetime` is a Clock's `_RtcDateTimeValue`, passed by name. */
  type: 'float' | 'bool' | 'datetime'
  /** Property fallback. Bool ports ignore it and read false, except Enable. */
  fallback: number
}

export interface TimedControlSpec {
  outputs: Record<string, ControlDataType>
  inputs: Record<string, TimedControlInput>
}

export const TIMED_CONTROL_NODES: Record<string, TimedControlSpec> = {
  Envelope: {
    outputs: { result: 'float' },
    inputs: { trigger: { type: 'bool', fallback: 0 }, attack: { type: 'float', fallback: 0 }, decay: { type: 'float', fallback: 0.5 } },
  },
  NoiseSignal: {
    outputs: { value: 'float' },
    inputs: { speed: { type: 'float', fallback: 0.25 }, min: { type: 'float', fallback: 0 }, max: { type: 'float', fallback: 1 } },
  },
  ScheduleTrigger: {
    outputs: { active: 'bool', start: 'bool', end: 'bool', progress: 'float' },
    inputs: {
      dateTime: { type: 'datetime', fallback: 0 },
      enabled: { type: 'bool', fallback: 1 },
    },
  },
  Timer: {
    outputs: { seconds: 'float', done: 'bool' },
    inputs: {
      run: { type: 'bool', fallback: 1 },
      reset: { type: 'bool', fallback: 0 },
      durationSec: { type: 'float', fallback: 300 },
    },
  },
  TempoClock: {
    outputs: { bpm: 'float', phase: 'float', beat: 'bool', bar: 'bool', subdivision: 'bool' },
    inputs: {
      tap: { type: 'bool', fallback: 0 },
      sync: { type: 'bool', fallback: 0 },
      reset: { type: 'bool', fallback: 0 },
      bpm: { type: 'float', fallback: 120 },
      beatsPerBar: { type: 'float', fallback: 4 },
      subdivision: { type: 'float', fallback: 2 },
    },
  },
}

type Expr = Record<string, string>
type Value = (port: string) => string

export function envelopeCpp(
  id: string, v: Value, expr: Expr, props: Record<string, unknown>, attackWired: boolean,
): string[] {
  const attackProp = Number(props.attack ?? 0)
  const attackMs = Number.isFinite(attackProp) ? Math.max(0, Math.round(attackProp * 1000)) : 0
  const atkE = `_envAtk_${id}`
  const decE = `_envDec_${id}`
  const lines = [
    `  float ${atkE} = fmaxf(0.0f, (${expr.attack})*1000.0f);`,
    `  float ${decE} = fmaxf(50.0f, (${expr.decay})*1000.0f);`,
    `  static uint32_t _envT_${id} = 0; static bool _envF_${id} = false, _envP_${id} = false;`,
    `  { bool _t = (${expr.trigger}); if (_t && !_envP_${id}) { _envT_${id} = millis(); _envF_${id} = true; } _envP_${id} = _t; }`,
    `  float ${v('result')} = 0.0f;`,
    `  if (_envF_${id}) { uint32_t _envAge_${id} = millis() - _envT_${id};`,
  ]
  if (attackMs > 0 || attackWired) {
    lines.push(`    ${v('result')} = ${atkE} > 0.0f && _envAge_${id} < (uint32_t)${atkE} ? constrain(_envAge_${id} / ${atkE}, 0.0f, 1.0f) : constrain(1.0f - (_envAge_${id} - (${atkE} > 0.0f ? (uint32_t)${atkE} : 0u)) / ${decE}, 0.0f, 1.0f);`)
  } else {
    lines.push(`    ${v('result')} = constrain(1.0f - _envAge_${id} / ${decE}, 0.0f, 1.0f);`)
  }
  lines.push(`  }`)
  return lines
}

export function noiseSignalCpp(id: string, v: Value, expr: Expr, props: Record<string, unknown>): string[] {
  const speed = rateCpp(expr.speed, SPEED_MAX.NoiseSignal)
  const lo = `_nsLo_${id}`
  const octaves = Math.max(1, Math.min(3, Math.floor(Number(props.octaves ?? 1)) || 1))
  const seed = seedProp(props)
  const zOff = floatLit(seedOffset(seed, 0) % 256)
  const yOff = floatLit(seedOffset(seed, 1) % 256)
  const lines = [
    `  float ${lo} = ${expr.min};`,
    `  float ${v('value')};`,
    // Wall clock, bound as `t` so the integrated phase seeds the same way.
    `  { float t = ${animSecondsCpp('millis()')};`,
  ]
  const ph = speedPhaseCpp((line) => lines.push(line), phaseTag(id), speed)
  lines.push(
    `    float _z = ${ph} + ${zOff}, _v = 0.0f, _amp = 0.5f, _norm = 0.0f, _freq = 1.0f;`,
    `    for (int _o = 0; _o < ${octaves}; _o++) {`,
    `      uint32_t _x = (uint32_t)(fmodf(_z * _freq, 256.0f) * 65536.0f);`,
    `      uint32_t _y = (uint32_t)(fmodf(${yOff} + _o * 17.0f, 256.0f) * 65536.0f);`,
    `      _v += _amp * (inoise16(_x, _y) / 65535.0f);`,
    `      _norm += _amp; _amp *= 0.5f; _freq *= 2.0f; }`,
    `    ${v('value')} = ${lo} + constrain(_v / _norm, 0.0f, 1.0f) * (${expr.max} - ${lo}); }`,
  )
  return lines
}

/**
 * Schedule Trigger on a Clock's `_RtcDateTimeValue`. `expr.dateTime` is
 * the struct's name, or empty when nothing is wired: then the clock is never
 * valid, so the outputs are constants and nothing else is emitted. Each field
 * is read only by the rule that needs it (Synced by Require Synced Time and
 * Trigger mode's step check, the weekday by a day rule, the date by Trigger
 * mode's once-a-day key).
 *
 * Trigger mode compares each frame with the last one it remembered. A clock
 * that steps (NTP landing after boot on the compile-time seed, a board link
 * or clock-sync correction, a Set) or whose Synced flag changes is a fresh
 * start, not a crossing: the same rule as `scheduleClockStepped` in the preview.
 */
export function scheduleTriggerCpp(id: string, v: Value, expr: Expr, props: Record<string, unknown>): string[] {
  const outputs = [
    `  bool ${v('active')} = false;`,
    `  bool ${v('start')} = false;`,
    `  bool ${v('end')} = false;`,
    `  float ${v('progress')} = 0.0f;`,
  ]
  const clock = expr.dateTime
  if (!clock) return outputs
  const mode = String(props.scheduleMode ?? 'Window')
  const dayMode = String(props.dayMode ?? 'Every day')
  const requireSync = props.requireSync === true
  const startSec = scheduleTimeSeconds(props.start, SCHEDULE_DEFAULT_START)
  const endSec = scheduleTimeSeconds(props.end, SCHEDULE_DEFAULT_END)
  const trigger = mode === 'Trigger'
  const lines = [
    ...(trigger ? [
      `  static int32_t _scheduleLastPulseDay_${id} = -1;`,
      `  static float _schedulePrevSeconds_${id} = -1.0f;`,
      `  static int32_t _schedulePrevDay_${id} = -1;`,
      `  static uint32_t _schedulePrevMs_${id} = 0;`,
      `  static bool _schedulePrevSynced_${id} = false;`,
    ] : [`  static bool _schedulePrevActive_${id} = false;`]),
    `  bool _scheduleEnabled_${id} = ${expr.enabled};`,
    `  float _scheduleSeconds_${id} = constrain(${clock}.secondsOfDay, 0.0f, 86399.999f);`,
    `  bool _scheduleTimeReady_${id} = ${clock}.valid${requireSync ? ` && ${clock}.synced` : ''};`,
  ]
  let dayAllowed = 'true'
  if (dayMode === 'Weekdays' || dayMode === 'Weekends' || dayMode === 'Custom') {
    lines.push(`  int _scheduleWeekday_${id} = constrain((int)roundf(${clock}.weekday), 0, 6);`)
    dayAllowed = `_scheduleDayAllowed_${id}`
  }
  if (dayMode === 'Weekdays') {
    lines.push(`  bool ${dayAllowed} = _scheduleWeekday_${id} >= 1 && _scheduleWeekday_${id} <= 5;`)
  } else if (dayMode === 'Weekends') {
    lines.push(`  bool ${dayAllowed} = _scheduleWeekday_${id} == 0 || _scheduleWeekday_${id} == 6;`)
  } else if (dayMode === 'Custom') {
    // Bit n is weekday n (0 = Sunday), as the preview's tick boxes.
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    const mask = days.reduce((bits, day, index) => props[day] !== false ? bits | (1 << index) : bits, 0)
    lines.push(`  bool ${dayAllowed} = (${mask}u >> _scheduleWeekday_${id}) & 1u;`)
  }
  if (trigger) {
    lines.push(
      `  int32_t _scheduleDayKey_${id} = max(1970, (int)roundf(${clock}.year)) * 10000`,
      `    + constrain((int)roundf(${clock}.month), 1, 12) * 100 + constrain((int)roundf(${clock}.day), 1, 31);`,
      `  uint32_t _scheduleNowMs_${id} = millis();`,
      `  if (_schedulePrevDay_${id} >= 0) {`,
      `    float _scheduleMoved_${id} = _scheduleSeconds_${id} - _schedulePrevSeconds_${id}`,
      `      + (_schedulePrevDay_${id} == _scheduleDayKey_${id} ? 0.0f : 86400.0f);`,
      `    float _scheduleWall_${id} = (uint32_t)(_scheduleNowMs_${id} - _schedulePrevMs_${id}) * 0.001f;`,
      `    if (${clock}.synced != _schedulePrevSynced_${id}`,
      `        || fabsf(_scheduleMoved_${id} - _scheduleWall_${id}) > ${SCHEDULE_STEP_TOLERANCE_SECONDS}.0f) _schedulePrevDay_${id} = -1;`,
      `  }`,
    )
  }
  lines.push(
    ...outputs,
    `  if (_scheduleEnabled_${id} && _scheduleTimeReady_${id}${dayAllowed === 'true' ? '' : ` && ${dayAllowed}`}) {`,
  )
  if (trigger) {
    lines.push(
      `    float _scheduleSince_${id} = _schedulePrevDay_${id} < 0 ? -2.0f`,
      `      : (_schedulePrevDay_${id} == _scheduleDayKey_${id} ? _schedulePrevSeconds_${id} : -1.0f);`,
      `    if (_scheduleSince_${id} > -2.0f && _scheduleSince_${id} < ${startSec}.0f && _scheduleSeconds_${id} >= ${startSec}.0f`,
      `        && _scheduleLastPulseDay_${id} != _scheduleDayKey_${id}) {`,
      `      ${v('start')} = true;`,
      `      _scheduleLastPulseDay_${id} = _scheduleDayKey_${id};`,
      `    }`,
    )
  } else {
    if (startSec <= endSec) {
      lines.push(`    ${v('active')} = _scheduleSeconds_${id} >= ${startSec}.0f && _scheduleSeconds_${id} <= ${endSec}.0f;`)
    } else {
      lines.push(`    ${v('active')} = _scheduleSeconds_${id} >= ${startSec}.0f || _scheduleSeconds_${id} <= ${endSec}.0f;`)
    }
    const span = endSec >= startSec ? endSec - startSec : 86400 - startSec + endSec
    if (span > 0) {
      lines.push(
        `    if (${v('active')}) {`,
        `      float _scheduleElapsed_${id} = _scheduleSeconds_${id} >= ${startSec}.0f`,
        `        ? _scheduleSeconds_${id} - ${startSec}.0f : ${86400 - startSec}.0f + _scheduleSeconds_${id};`,
        `      ${v('progress')} = constrain(_scheduleElapsed_${id} / ${span}.0f, 0.0f, 1.0f);`,
        `    }`,
      )
    }
  }
  lines.push(`  }`)
  if (trigger) {
    // Only a sample the clock vouched for is remembered, so the first frame
    // after a sync is a fresh start rather than a giant jump.
    lines.push(
      `  _schedulePrevSeconds_${id} = _scheduleTimeReady_${id} ? _scheduleSeconds_${id} : -1.0f;`,
      `  _schedulePrevDay_${id} = _scheduleTimeReady_${id} ? _scheduleDayKey_${id} : -1;`,
      `  _schedulePrevMs_${id} = _scheduleNowMs_${id};`,
      `  _schedulePrevSynced_${id} = ${clock}.synced;`,
    )
  } else {
    // Active never rises in Trigger mode, so only a window has edges to pulse.
    lines.push(
      `  if (${v('active')} && !_schedulePrevActive_${id}) ${v('start')} = true;`,
      `  if (!${v('active')} && _schedulePrevActive_${id}) ${v('end')} = true;`,
      `  _schedulePrevActive_${id} = ${v('active')};`,
    )
  }
  return lines
}

export function clockCpp(id: string, v: Value, expr: Expr): string[] {
  const bpmProp = `_clkBpmP_${id}`
  const beatsPerBar = `_clkBar_${id}`
  const subdivision = `_clkSub_${id}`
  const active = (value: string) => value !== 'false' && value !== '0'
  const tap = active(expr.tap), sync = active(expr.sync), reset = active(expr.reset)
  const pulse = tap || sync
  // A tap or a BPM that can move changes the tempo mid-count, so the beats
  // counted so far are banked.
  const moving = pulse || !/^-?\d+(\.\d+)?f?$/.test(expr.bpm)
  const clearBank = moving ? `_clkBank_${id} = 0; _clkBankFrac_${id} = 0.0f; ` : ''
  // Beats in `ms` at `tempo` thousandths of a BPM, on top of the bank: whole
  // minutes times the tempo is exact in uint32_t, and only the last minute's
  // share is a float.
  const beats = (ms: string, tempo: string) => ({
    mb: `(uint32_t)(${ms} / 60000u) * (${tempo} % 1000u)`,
    rem: `${moving ? `_clkBankFrac_${id} + ` : ''}(float)(_clkMb_${id} % 1000u) / 1000.0f + (float)(${ms} % 60000u) * (float)${tempo} / 60000000.0f`,
    count: `${moving ? `_clkBank_${id} + ` : ''}(uint32_t)(${ms} / 60000u) * (uint32_t)(${tempo} / 1000u) + (uint32_t)(_clkMb_${id} / 1000u) + (uint32_t)_clkRem_${id}`,
  })
  const elapsed = `_clkMs_${id}`
  const now = beats(elapsed, `_clkB_${id}`)
  const banking = beats(elapsed, `_clkTempo_${id}`)
  return [
    `  float ${bpmProp} = fmaxf(1.0f,${finiteOrCpp(expr.bpm)});`,
    // Rounded, not truncated, as the preview's Math.round: a wired 3.6 is 4 beats.
    `  int ${beatsPerBar} = (int)fmaxf(1.0f,roundf(${expr.beatsPerBar}));`,
    `  int ${subdivision} = (int)fmaxf(1.0f,roundf(${expr.subdivision}));`,
    `  static uint32_t _clkOrigin_${id} = 0; static bool _clkInit_${id} = false;`,
    ...(pulse ? [`  static uint32_t _clkLastPulse_${id} = 0; static bool _clkHasPulse_${id} = false;`,
      `  static float _clkTapBpm_${id} = 0; static bool _clkHasTap_${id} = false;`] : []),
    ...(tap ? [`  static bool _clkPTap_${id} = false;`] : []),
    ...(sync ? [`  static bool _clkPSync_${id} = false;`] : []),
    ...(reset ? [`  static bool _clkPReset_${id} = false;`] : []),
    `  static uint32_t _clkLastBeat_${id} = 0, _clkLastSub_${id} = 0;`,
    ...(moving ? [`  static uint32_t _clkTempo_${id} = 0, _clkBank_${id} = 0;`, `  static float _clkBankFrac_${id} = 0.0f;`] : []),
    `  { if (!_clkInit_${id}) { _clkOrigin_${id} = millis(); _clkInit_${id} = true; }`,
    ...(tap ? [`    bool _tapNow = (${expr.tap});`] : []),
    ...(sync ? [`    bool _syncNow = (${expr.sync});`] : []),
    ...(reset ? [`    bool _resetNow = (${expr.reset});`] : []),
    ...(pulse ? [
    `    bool _pulseNow = ${[...(tap ? [`(_tapNow && !_clkPTap_${id})`] : []), ...(sync ? [`(_syncNow && !_clkPSync_${id})`] : [])].join(' || ')};`,
    `    if (_pulseNow) { uint32_t _now = millis();`,
    `      if (_clkHasPulse_${id}) { uint32_t _iv = _now - _clkLastPulse_${id};`,
    `        if (_iv > 200 && _iv < 3000) { float _sample = 60000.0f / _iv; _clkTapBpm_${id} = _clkHasTap_${id} ? (_clkTapBpm_${id} * 0.5f + _sample * 0.5f) : _sample; _clkHasTap_${id} = true; }`,
    `        else { _clkHasTap_${id} = false; } }`,
    `      _clkLastPulse_${id} = _now; _clkHasPulse_${id} = true;`,
    // A pulse is a beat: bank to the nearest whole one and count on, so Beat
    // and Bar keep coming under a steady pulse.
    `      if (_clkTempo_${id} != 0u) { uint32_t _clkMs_${id} = _now - _clkOrigin_${id};`,
    `        uint32_t _clkMb_${id} = ${banking.mb};`,
    `        float _clkRem_${id} = ${banking.rem};`,
    `        _clkBank_${id} = ${banking.count} + (_clkRem_${id} - floorf(_clkRem_${id}) >= 0.5f ? 1u : 0u); }`,
    `      _clkBankFrac_${id} = 0.0f; _clkOrigin_${id} = _now; }`,
    ] : []),
    ...(reset ? [`    if (_resetNow && !_clkPReset_${id}) { _clkOrigin_${id} = millis(); ${pulse ? `_clkHasPulse_${id} = false; _clkHasTap_${id} = false; ` : ''}${clearBank}_clkLastBeat_${id} = 0; _clkLastSub_${id} = 0; }`] : []),
    ...(tap ? [`    _clkPTap_${id} = _tapNow;`] : []),
    ...(sync ? [`    _clkPSync_${id} = _syncNow;`] : []),
    ...(reset ? [`    _clkPReset_${id} = _resetNow;`] : []),
    `  }`,
    `  float ${v('bpm')} = ${pulse ? `_clkHasTap_${id} ? _clkTapBpm_${id} : ` : ''}${bpmProp};`,
    // Beats since the origin in whole milliseconds and thousandths of a BPM
    // (tempoClockBpm). A float of all the beats lost the phase by the hour.
    `  uint32_t _clkB_${id} = (uint32_t)(fminf(${floatLit(TEMPO_CLOCK_MAX_BPM)},fmaxf(1.0f,${v('bpm')})) * 1000.0f + 0.5f);`,
    // A new tempo banks the beats counted at the old one and counts on from
    // here, so the count never jumps.
    ...(moving ? [
      `  if (_clkTempo_${id} != _clkB_${id}) {`,
      `    if (_clkTempo_${id} != 0u) {`,
      `      uint32_t _clkNow_${id} = millis(); uint32_t _clkMs_${id} = _clkNow_${id} - _clkOrigin_${id};`,
      `      uint32_t _clkMb_${id} = ${banking.mb};`,
      `      float _clkRem_${id} = ${banking.rem};`,
      `      _clkBank_${id} = ${banking.count};`,
      `      _clkBankFrac_${id} = _clkRem_${id} - floorf(_clkRem_${id}); _clkOrigin_${id} = _clkNow_${id};`,
      `    }`,
      `    _clkTempo_${id} = _clkB_${id};`,
      `  }`,
    ] : []),
    `  uint32_t _clkMs_${id} = millis() - _clkOrigin_${id};`,
    `  uint32_t _clkMb_${id} = ${now.mb};`,
    `  float _clkRem_${id} = ${now.rem};`,
    `  uint32_t _clkBeatCount_${id} = ${now.count};`,
    `  float ${v('phase')} = _clkRem_${id} - floorf(_clkRem_${id});`,
    `  bool ${v('beat')} = _clkBeatCount_${id} > _clkLastBeat_${id};`,
    `  bool ${v('bar')} = ${v('beat')} && (_clkBeatCount_${id} % (uint32_t)${beatsPerBar} == 0u);`,
    `  uint32_t _clkSubCount_${id} = _clkBeatCount_${id} * (uint32_t)${subdivision} + (uint32_t)(${v('phase')} * (float)${subdivision});`,
    `  bool ${v('subdivision')} = _clkSubCount_${id} > _clkLastSub_${id};`,
    `  _clkLastBeat_${id} = _clkBeatCount_${id}; _clkLastSub_${id} = _clkSubCount_${id};`,
  ]
}

/**
 * Timer node: a Stopwatch counts up, a Timer counts down from Duration. The
 * mode is baked, so a Stopwatch carries no Duration state and a Timer no
 * elapsed counter, and an unwired Reset (constant false) carries no edge
 * state. Mirrors nodes/signal/timerState.ts stepTimer in wall-clock millis().
 */
export function timerCpp(
  id: string, v: Value, expr: { run: string; reset: string; duration: string }, props: Record<string, unknown>,
): string[] {
  const timer = timerMode(props.mode) === 'Timer'
  const resetWired = expr.reset !== 'false' && expr.reset !== '0'
  const runAlways = expr.run === 'true' || expr.run === '1'
  // Whole milliseconds in uint32_t: a float of seconds stopped resolving a
  // frame's step after a few hours of counting.
  const acc = `_tmrAcc_${id}`, last = `_tmrLastMs_${id}`, prevReset = `_tmrPrevReset_${id}`
  const start = timer ? `_tmrDurMs_${id}` : '0u'
  return [
    ...(timer ? [
      `  float _tmrDur_${id} = constrain(${finiteOrCpp(expr.duration)}, 0.0f, ${CLOCK_TIMER_MAX_SEC}.0f);`,
      `  uint32_t _tmrDurMs_${id} = (uint32_t)(_tmrDur_${id} * 1000.0f + 0.5f);`,
    ] : []),
    `  static uint32_t ${acc} = 0; static uint32_t ${last} = 0;`,
    `  static bool _tmrInit_${id} = false;`,
    ...(timer ? [`  static float _tmrLastDur_${id} = -1.0f;`] : []),
    ...(resetWired ? [`  static bool ${prevReset} = false;`, `  bool _tmrReset_${id} = ${expr.reset};`] : []),
    `  uint32_t _tmrNow_${id} = millis();`,
    // A flag, not a zero or backward test: millis() passes both at its rollover.
    `  if (!_tmrInit_${id}) { _tmrInit_${id} = true; ${last} = _tmrNow_${id}; ${acc} = ${start};${timer ? ` _tmrLastDur_${id} = _tmrDur_${id};` : ''}${resetWired ? ` ${prevReset} = false;` : ''} }`,
    `  uint32_t _tmrDt_${id} = _tmrNow_${id} - ${last} > 250u ? 250u : _tmrNow_${id} - ${last};`,
    ...(timer ? [`  if (fabsf(_tmrLastDur_${id} - _tmrDur_${id}) > 0.0001f) { ${acc} = _tmrDurMs_${id}; _tmrLastDur_${id} = _tmrDur_${id}; _tmrDt_${id} = 0u; }`] : []),
    ...(resetWired ? [`  if (_tmrReset_${id} && !${prevReset}) { ${acc} = ${start}; _tmrDt_${id} = 0u; }`] : []),
    `  ${runAlways ? '' : `if (${expr.run}) `}${acc} = ${timer ? `${acc} > _tmrDt_${id} ? ${acc} - _tmrDt_${id} : 0u` : `${acc} + _tmrDt_${id}`};`,
    `  ${last} = _tmrNow_${id};${resetWired ? ` ${prevReset} = _tmrReset_${id};` : ''}`,
    `  float ${v('seconds')} = ${acc} / 1000.0f;`,
    `  bool ${v('done')} = ${timer ? `${acc} == 0u` : 'false'};`,
  ]
}

/** Emit one timed node. `attackWired` selects the envelope's attack branch. */
export function timedControlCpp(
  nodeType: string, id: string, props: Record<string, unknown>, inputs: Expr, attackWired = false,
): string[] | null {
  if (!Object.hasOwn(TIMED_CONTROL_NODES, nodeType)) return null
  const v = (port: string) => `n_${id}_${port}`
  switch (nodeType) {
    case 'Envelope': return envelopeCpp(id, v, inputs, props, attackWired)
    case 'NoiseSignal': return noiseSignalCpp(id, v, inputs, props)
    case 'ScheduleTrigger': return scheduleTriggerCpp(id, v, inputs, props)
    case 'TempoClock': return clockCpp(id, v, inputs)
    case 'Timer': return timerCpp(id, v, { run: inputs.run, reset: inputs.reset, duration: inputs.durationSec }, props)
    default: return null
  }
}
