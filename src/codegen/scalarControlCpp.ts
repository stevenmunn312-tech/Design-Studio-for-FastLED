// Scalar operations shared by the normal graph and template control graphs.
import { displayString, normalizeNumberFormat } from '../state/displays/displayText'
import { normalizeStepValueSettings, STEP_VALUE_SCALE } from '../nodes/shared/stepValue'
import { functionCpp, mathOperandIdentity } from '../nodes/math/mathIdentity'
import { logicCpp } from '../nodes/math/logic'
import { mapRangeCpp } from '../nodes/math/mapRange'
import { compareCpp, compareHysteresis, compareOp } from '../nodes/math/compare'
import { toggleCpp } from './toggleCpp'
import { intervalCpp } from './intervalCpp'
import { waveCpp, waveHzCpp } from './signalTimeCpp'
import { formatNumberCpp, textValueCpp } from './displays/displayTextCpp'

export type ControlDataType = 'float' | 'bool' | 'string' | 'color'

export const SCALAR_CONTROL_NODES: Record<string, { port: string; type: ControlDataType }> = {
  Constant: { port: 'value', type: 'float' },
  Math: { port: 'result', type: 'float' },
  Logic: { port: 'result', type: 'bool' },
  Clamp: { port: 'result', type: 'float' },
  MapRange: { port: 'result', type: 'float' },
  StepValue: { port: 'value', type: 'float' },
  Function: { port: 'result', type: 'float' },
  Compare: { port: 'result', type: 'bool' },
  Trigger: { port: 'out', type: 'bool' },
  Interval: { port: 'pulse', type: 'bool' },
  Wave: { port: 'result', type: 'float' },
  TextValue: { port: 'text', type: 'string' },
  FormatNumber: { port: 'text', type: 'string' },
}

/** Input defaults are also the dependency inventory for the control IR. */
export function scalarControlInputDefaults(type: string, props: Record<string, unknown>): Record<string, number> {
  switch (type) {
    case 'Math': {
      const identity = mathOperandIdentity(props.mathOp)
      return { a: identity, b: identity }
    }
    case 'Clamp': return { value: 0, min: 0, max: 1 }
    case 'MapRange': return { value: 0, inMin: 0, inMax: 1, outMin: 0, outMax: 1 }
    case 'StepValue': return { increase: 0, decrease: 0, reset: 0 }
    case 'Function': return { x: 0 }
    case 'Constant': return {}
    case 'Logic': return { a: 0, b: 0 }
    case 'Compare': return { a: 0, b: 0.5 }
    case 'Trigger': return props.triggerOp === 'toggle' ? { trigger: 0, on: 0, off: 0 } : { trigger: 0 }
    case 'FormatNumber': return { value: 0 }
    case 'Interval': return { interval: 0.5 }
    case 'Wave': return { amplitude: 1, frequency: 1, bpm: 60, phase: 0, offset: 0 }
    default: return {}
  }
}

export function scalarControlInputType(type: string, port: string): ControlDataType {
  if ((type === 'Trigger' && ['trigger', 'on', 'off'].includes(port))
    || (type === 'StepValue' && ['increase', 'decrease', 'reset'].includes(port))
    || (type === 'Logic' && (port === 'a' || port === 'b'))) return 'bool'
  return 'float'
}

export const MAP_FLOAT_CPP = `float mapFloat(float x, float inMin, float inMax, float outMin, float outMax) {
  if (inMax == inMin) return outMin;
  return outMin + (x - inMin) * (outMax - outMin) / (inMax - inMin);
}`

/** The caller owns input resolution, clamping and identifier sanitization. */
export function scalarControlCpp(
  type: string, id: string, props: Record<string, unknown>,
  input: (port: string, fallback: number) => string,
  time = 't',
): { loop: string[]; needsMapFloat: boolean; needsDisplayText: boolean; needsTime: boolean } | null {
  if (!Object.hasOwn(SCALAR_CONTROL_NODES, type)) return null
  const f = Object.fromEntries(Object.entries(scalarControlInputDefaults(type, props))
    .map(([port, fallback]) => [port, input(port, fallback)]))
  const output = `n_${id}_${SCALAR_CONTROL_NODES[type].port}`
  let expression = ''
  let loop: string[] | undefined
  switch (type) {
    case 'Math': {
      // Two typed whole numbers are int literals, and int is 16 bits on AVR.
      const x = Number(f.a), y = Number(f.b)
      const wide = /^-?\d+$/.test(f.a) && /^-?\d+$/.test(f.b) && Math.max(Math.abs(x + y), Math.abs(x - y), Math.abs(x * y)) > 32767
      const a = wide ? `(${f.a}.0f)` : `(${f.a})`
      switch (props.mathOp) {
        case 'subtract': expression = `${a} - (${f.b})`; break
        case 'multiply': expression = `${a} * (${f.b})`; break
        case 'divide': expression = `((${f.b}) == 0.0f ? 0.0f : (float)(${f.a}) / (${f.b}))`; break
        case 'modulo': expression = `((${f.b}) == 0.0f ? 0.0f : fmodf(fmodf(${f.a}, ${f.b}) + (${f.b}), ${f.b}))`; break
        case 'average': expression = `(${a} + (${f.b})) * 0.5f`; break
        case 'min': expression = `min((float)(${f.a}), (float)(${f.b}))`; break
        case 'max': expression = `max((float)(${f.a}), (float)(${f.b}))`; break
        default: expression = `${a} + (${f.b})`
      }
      break
    }
    // The preview's max(min, min(max, value)): with min above max it is min,
    // where Arduino's constrain answers min or max depending on the value.
    case 'Clamp': expression = `fmaxf(${f.min}, fminf(${f.max}, ${f.value}))`; break
    case 'MapRange': expression = mapRangeCpp(f.value, f.inMin, f.inMax, f.outMin, f.outMax, props.clampOutput === true); break
    case 'StepValue': {
      const settings = normalizeStepValueSettings(props)
      const lit = (value: number) => `${Number.isInteger(value) ? value.toFixed(1) : String(value)}f`
      const initial = lit(settings.initial), minimum = lit(settings.minimum)
      const maximum = lit(settings.maximum), step = lit(settings.step)
      loop = [
        `  static float ${output} = ${initial};`,
        `  static bool _svIncPrev_${id} = false, _svDecPrev_${id} = false, _svResetPrev_${id} = false;`,
        `  { bool _svInc_${id} = (${f.increase}), _svDec_${id} = (${f.decrease}), _svReset_${id} = (${f.reset});`,
        `    bool _svIncEdge_${id} = _svInc_${id} && !_svIncPrev_${id};`,
        `    bool _svDecEdge_${id} = _svDec_${id} && !_svDecPrev_${id};`,
        `    bool _svResetEdge_${id} = _svReset_${id} && !_svResetPrev_${id};`,
        `    ${output} = constrain(${output}, ${minimum}, ${maximum});`,
        `    if (_svResetEdge_${id}) ${output} = ${initial};`,
        `    else if (_svIncEdge_${id} != _svDecEdge_${id}) {`,
        `      float _svNext_${id} = roundf((${output} + (_svIncEdge_${id} ? ${step} : -${step})) * ${STEP_VALUE_SCALE}.0f) / ${STEP_VALUE_SCALE}.0f;`,
        `      if (_svNext_${id} > ${maximum}) ${output} = ${settings.wrap ? minimum : maximum};`,
        `      else if (_svNext_${id} < ${minimum}) ${output} = ${settings.wrap ? maximum : minimum};`,
        `      else ${output} = _svNext_${id};`,
        `    }`,
        `    ${output} = roundf(constrain(${output}, ${minimum}, ${maximum}) * ${STEP_VALUE_SCALE}.0f) / ${STEP_VALUE_SCALE}.0f;`,
        `    _svIncPrev_${id} = _svInc_${id}; _svDecPrev_${id} = _svDec_${id}; _svResetPrev_${id} = _svReset_${id}; }`,
      ]
      break
    }
    case 'Function': expression = functionCpp(props.fn, f.x); break
    case 'Constant': {
      const value = Number(props.value ?? 1)
      expression = String(Number.isFinite(value) ? value : 1)
      break
    }
    case 'Logic': expression = logicCpp(props.logicOp, f.a, f.b); break
    case 'Compare': {
      const op = compareOp(props.compareOp)
      const hysteresis = compareHysteresis(props.hysteresis)
      if (hysteresis <= 0) { expression = compareCpp(op, f.a, f.b, 0); break }
      // The previous pass's answer is what the hysteresis band hangs on.
      loop = [
        `  static bool ${output} = false;`,
        `  ${output} = ${compareCpp(op, f.a, f.b, hysteresis, output)};`,
      ]
      break
    }
    case 'Interval': loop = intervalCpp(id, output, f.interval); break
    case 'Wave': loop = waveCpp(output, String(props.waveform ?? 'sine'), f.amplitude, waveHzCpp(props.rateUnit, () => f.frequency, () => f.bpm), f.phase, time, { unipolar: props.unipolar === true, offset: f.offset }); break
    case 'Trigger': {
      const op = String(props.triggerOp ?? 'debounce')
      // The edge memory starts at the first frame's level, as the preview's
      // does, so a trigger already high at boot is not a rising edge.
      // An unwired trigger is a constant with no edge to seed.
      const live = f.trigger !== 'false' && f.trigger !== '0'
      const edgeState = live ? `static bool _trP_${id} = false, _trI_${id} = false;` : `static bool _trP_${id} = false;`
      const readTrigger = live ? `bool _t = (${f.trigger}); if (!_trI_${id}) { _trP_${id} = _t; _trI_${id} = true; }` : `bool _t = (${f.trigger});`
      if (op === 'toggle') {
        loop = toggleCpp(id, output, props.initialState === true, f.trigger, f.on, f.off)
      } else if (op === 'changed') {
        loop = [
          `  static bool _trP_${id} = false, _trInit_${id} = false; bool ${output} = false;`,
          `  { bool _t = (${f.trigger}); if (!_trInit_${id}) { _trP_${id} = _t; _trInit_${id} = true; } else { ${output} = (_t != _trP_${id}); _trP_${id} = _t; } }`,
        ]
      } else if (op === 'oneShot') {
        // `_trF` says an edge has happened: a start time of 0xFFFFFFFF read
        // as one millisecond ago, so the output was high for the hold after boot.
        const ms = Math.max(10, Math.round(Number(props.holdTime ?? 0.1) * 1000))
        loop = [
          `  static uint32_t _trT_${id} = 0; static bool _trF_${id} = false; ${edgeState}`,
          `  { ${readTrigger} if (_t && !_trP_${id}) { _trT_${id} = millis(); _trF_${id} = true; } _trP_${id} = _t; }`,
          `  bool ${output} = _trF_${id} && (millis() - _trT_${id}) < ${ms}u;`,
        ]
      } else if (op === 'pulseDivider') {
        // The counter is a uint8_t, so a divisor past 255 could never fire;
        // the wired form clamps to the same 2–255 (math/codegen.ts).
        const n = Math.min(255, Math.max(2, Math.round(Number(props.divideBy ?? 2)) || 2))
        loop = [
          `  static uint8_t _trC_${id} = 0; ${edgeState} bool ${output} = false;`,
          `  { ${readTrigger} if (_t && !_trP_${id}) { _trC_${id}++; if (_trC_${id} >= ${n}) { _trC_${id} = 0; ${output} = true; } } _trP_${id} = _t; }`,
        ]
      } else if (op === 'delay') {
        const ms = Math.max(10, Math.round(Number(props.delayTime ?? 0.5) * 1000))
        // Elapsed time from the edge, which survives millis() wrapping; an
        // absolute deadline past the wrap fired at once.
        loop = [
          `  static uint32_t _trS_${id} = 0; static bool _trA_${id} = false; ${edgeState} bool ${output} = false;`,
          `  { ${readTrigger} if (_t && !_trP_${id}) { _trS_${id} = millis(); _trA_${id} = true; } _trP_${id} = _t; }`,
          `  if (_trA_${id} && millis() - _trS_${id} >= ${ms}u) { ${output} = true; _trA_${id} = false; }`,
        ]
      } else {
        const ms = Math.max(5, Math.round(Number(props.stableTime ?? 0.05) * 1000))
        loop = [
          `  static bool _trC_${id} = false, _trCommit_${id} = false, _trInit_${id} = false; static uint32_t _trSince_${id} = 0;`,
          `  { bool _t = (${f.trigger});`,
          `    if (!_trInit_${id}) { _trC_${id} = _t; _trCommit_${id} = _t; _trSince_${id} = millis(); _trInit_${id} = true; }`,
          `    else { if (_t != _trC_${id}) { _trC_${id} = _t; _trSince_${id} = millis(); }`,
          `      if (_t == _trC_${id} && (millis() - _trSince_${id}) >= ${ms}u) _trCommit_${id} = _t; } }`,
          `  bool ${output} = _trCommit_${id};`,
        ]
      }
      break
    }
    case 'TextValue': loop = [textValueCpp(output, displayString(props.text ?? ''))]; break
    case 'FormatNumber': loop = formatNumberCpp(output, f.value, normalizeNumberFormat(props)); break
  }
  return {
    loop: loop ?? [`  ${SCALAR_CONTROL_NODES[type].type} ${output} = ${expression};`],
    needsMapFloat: type === 'MapRange',
    // TextValue is already a baked C string. Only runtime number formatting
    // calls the generated display-number helper.
    needsDisplayText: type === 'FormatNumber',
    needsTime: type === 'Wave',
  }
}
