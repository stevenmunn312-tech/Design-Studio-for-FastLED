import { finiteClampCpp } from '../shared/finiteCpp'
import type { NodeEmitters } from '../../codegen/emitContext'
import { floatLit, safeId, seedProp } from '../../codegen/cppLiterals'
import { intervalCpp } from '../../codegen/intervalCpp'
import { timeNodeCpp, waveCpp, waveHzCpp } from '../../codegen/signalTimeCpp'
import { clockCpp, envelopeCpp, noiseSignalCpp, scheduleTriggerCpp, timerCpp } from '../../codegen/signalControlCpp'

export const SIGNAL_EMITTERS: NodeEmitters = {
  TimeNode({ id, ln, needsT }) {
    needsT.v = true
    timeNodeCpp(id, 't').forEach(ln)
  },
  Wave({ p, ln, v, f, needsT }) {
    needsT.v = true
    waveCpp(v('result'), String(p.waveform ?? 'sine'), f('amplitude', 'amplitude', 1),
      waveHzCpp(p.rateUnit, () => f('frequency', 'frequency', 1), () => f('bpm', 'bpm', 60)), f('phase', 'phase', 0), 't',
      { unipolar: p.unipolar === true, offset: f('offset', 'offset', 0) }).forEach(ln)
  },
  // Metronome — a boolean pulse every `interval` seconds, via a millis timer.
  // The preview's is `Interval` in ./evaluate.ts; statefulSignalParity.test.ts
  // runs the two frame by frame.
  Interval({ id, ln, v, f }) {
    intervalCpp(id, v('pulse'), f('interval', 'interval', 0.5)).forEach(ln)
  },
  DMXChannel({ node, id, p, ln, v, f, incoming, nodeMap, intProp }) {
    const channel = intProp(p.channel, 1, 1, 512)
    const threshold = `_dmxThr_${id}`
    // Rounded to the nearest byte, as the preview's clampDmxByte does.
    const thresholdDecl = `  uint8_t ${threshold} = (uint8_t)floorf(${finiteClampCpp(f('activeThreshold', 'activeThreshold', 1), '0.0f', '255.0f', ',')}+0.5f);`
    const up = incoming.get(`${node.id}:dmx`)
    const src = up ? nodeMap.get(up.srcId) : null
    const srcId = src?.data.nodeType === 'DMXInput' ? safeId(up!.srcId) : ''
    ln(thresholdDecl)
    ln(`  uint8_t _dmxByte_${id} = ${srcId ? `_dmxData_${srcId}[${channel - 1}]` : '0'};`)
    ln(`  static bool _dmxSeen_${id} = false;`)
    ln(`  static uint8_t _dmxPrev_${id} = 0;`)
    ln(`  float ${v('value')} = _dmxByte_${id} / 255.0f;`)
    ln(`  float ${v('byte')} = (float)_dmxByte_${id};`)
    ln(`  bool ${v('active')} = _dmxByte_${id} >= ${threshold};`)
    ln(`  bool ${v('changed')} = _dmxSeen_${id} && _dmxByte_${id} != _dmxPrev_${id};`)
    ln(`  _dmxSeen_${id} = true;`)
    ln(`  _dmxPrev_${id} = _dmxByte_${id};`)
  },
  // The DateTime wire names the source's `_RtcDateTimeValue`, as Clock
  // Display and Format Date/Time read it.
  ScheduleTrigger({ node, id, p, ln, v, incoming, boolExpr }) {
    const clockUp = incoming.get(`${node.id}:dateTime`)
    scheduleTriggerCpp(id, v, {
      dateTime: clockUp ? `n_${safeId(clockUp.srcId)}_${safeId(clockUp.srcPort)}` : '',
      enabled: incoming.has(`${node.id}:enabled`) ? boolExpr(node.id, 'enabled') : p.enabled !== false ? 'true' : 'false',
    }, p).forEach(ln)
  },
  // A draw every frame, or held from one rising Trigger edge to the next, as
  // the evaluator does. Unwired Min and Max fold into the literals.
  Random({ node, id, p, ln, v, f, incoming, boolExpr }) {
    const seed = seedProp(p)
    const minWired = incoming.has(`${node.id}:min`), maxWired = incoming.has(`${node.id}:max`)
    const lo = minWired ? `_rndLo_${id}` : floatLit(Number(p.min ?? 0))
    const span = minWired || maxWired ? `(${f('max', 'max', 1)} - ${lo})` : floatLit(Number(p.max ?? 1) - Number(p.min ?? 0))
    if (minWired) ln(`  float ${lo} = ${f('min', 'min', 0)};`)
    if (seed) ln(`  static uint32_t _rng_${id} = ${seed}u;`)
    const step = seed ? `_rng_${id} = _rng_${id} * 1664525u + 1013904223u; ` : ''
    const draw = seed ? `((_rng_${id} >> 16) & 0xFFFFu) / 65535.0f` : 'random16() / 65535.0f'
    if (incoming.has(`${node.id}:trigger`)) {
      ln(`  static float _rnd_${id} = 0.0f; static bool _rndInit_${id} = false, _rndPrev_${id} = false;`)
      ln(`  { bool _t = (${boolExpr(node.id, 'trigger')}); if (!_rndInit_${id} || (_t && !_rndPrev_${id})) { ${step}_rnd_${id} = ${draw}; _rndInit_${id} = true; } _rndPrev_${id} = _t; }`)
      ln(`  float ${v('value')} = ${lo} + _rnd_${id} * ${span};`)
      return
    }
    if (step) ln(`  ${step.trim()}`)
    ln(`  float ${v('value')} = ${lo} + (${draw}) * ${span};`)
  },
  // Mirrors the evaluator's fBm over time with inoise16 (period 256 cells, so
  // fmodf wraps without a jump). Octaves clamp at 3, as in the evaluator.
  NoiseSignal({ id, p, ln, v, f }) {
    noiseSignalCpp(id, v, {
      speed: f('speed', 'speed', 0.25),
      min: f('min', 'min', 0),
      max: f('max', 'max', 1),
    }, p).forEach(ln)
  },
  // Trigger envelope — optional linear attack to 1 on a rising edge, then
  // linear decay to 0; outputs 0 until the first trigger.
  Envelope({ node, id, p, ln, v, f, incoming, boolExpr }) {
    const attackProp = Number(p.attack ?? 0)
    const decayProp = Number(p.decay ?? 0.5)
    const attackMs = Number.isFinite(attackProp) ? Math.max(0, Math.round(attackProp * 1000)) : 0
    const decayMs = Number.isFinite(decayProp) ? Math.max(50, Math.round(decayProp * 1000)) : 500
    envelopeCpp(id, v, {
      trigger: boolExpr(node.id, 'trigger'),
      attack: f('attack', 'attack', attackMs / 1000),
      decay: f('decay', 'decay', decayMs / 1000),
    }, p, incoming.has(`${node.id}:attack`)).forEach(ln)
  },
  // Stopwatch / countdown Timer — millis()-based like TempoClock, so Master
  // Speed never scales it. Run defaults true and Reset false when unwired.
  Timer({ node, id, p, ln, v, f, incoming, boolExpr }) {
    timerCpp(id, v, {
      run: incoming.get(`${node.id}:run`) ? boolExpr(node.id, 'run') : (p.run === false ? 'false' : 'true'),
      reset: incoming.get(`${node.id}:reset`) ? boolExpr(node.id, 'reset') : (p.reset === true ? 'true' : 'false'),
      duration: f('durationSec', 'durationSec', 300),
    }, p).forEach(ln)
  },
  // Free-running BPM clock/transport — millis()-based, as `TempoClock` in
  // ./evaluate.ts (same tap/sync EMA and beat/bar/subdivision edge
  // semantics; statefulSignalParity.test.ts holds the two together). Reset is
  // the reset wire. A backward jump of the animation clock resets the preview
  // only, because this node does not read it.
  TempoClock({ node, id, ln, v, f, boolExpr }) {
    clockCpp(id, v, {
      bpm: f('bpm', 'bpm', 120),
      beatsPerBar: f('beatsPerBar', 'beatsPerBar', 4),
      subdivision: f('subdivision', 'subdivision', 2),
      tap: boolExpr(node.id, 'tap'),
      sync: boolExpr(node.id, 'sync'),
      reset: boolExpr(node.id, 'reset'),
    }).forEach(ln)
  },
}
