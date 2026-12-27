// Math nodes a template's control graph can carry beside the scalar and timed
// ones: Smooth, Ease, Switch, Not, Sample & Hold and Expression.
//
// Each node's C++ is built here once and read by both the normal sketch's
// emitter (`src/nodes/math/codegen.ts`) and the control graph
// (`controlGraph.ts`), so a show or player runs the same lines the normal
// sketch does. The builders take C++ expressions for their inputs and know
// nothing about wires; the caller resolves those.

import type { ControlDataType } from './scalarControlCpp'
import { easeByteCpp } from '../nodes/math/easing'
import { scalarFormulaCpp } from '../nodes/shared/formulaLang'
import { CPP_SHIM_HELPERS, usesShims } from '../nodes/shared/fastledShims'
import { finiteClampCpp } from '../nodes/shared/finiteCpp'

export const PHI_DEFINE_CPP = '#define PHI 1.618033988749895f'

/** Each shim helper on its own line, so a show's set of helper blocks dedupes
 *  them against the ones a pattern lifts line by line. */
export const CPP_SHIM_HELPER_LINES = CPP_SHIM_HELPERS.split('\n').filter((line) => line.startsWith('float '))

export interface GraphControlSpec {
  outputs: Readonly<Record<string, ControlDataType>>
  /** Each input's type and its fallback when neither wired nor set. */
  inputs: Readonly<Record<string, { type: ControlDataType; fallback: number }>>
}

export const GRAPH_CONTROL_NODES: Record<string, GraphControlSpec> = {
  Smooth: {
    outputs: { result: 'float' },
    inputs: { value: { type: 'float', fallback: 0 }, response: { type: 'float', fallback: 0.25 }, fall: { type: 'float', fallback: 0 } },
  },
  Ease: { outputs: { result: 'float' }, inputs: { t: { type: 'float', fallback: 0 } } },
  Switch: {
    outputs: { result: 'float' },
    inputs: { a: { type: 'float', fallback: 0 }, b: { type: 'float', fallback: 1 }, select: { type: 'bool', fallback: 0 } },
  },
  Not: { outputs: { result: 'bool' }, inputs: { x: { type: 'bool', fallback: 0 } } },
  SampleHold: {
    outputs: { result: 'float' },
    inputs: { value: { type: 'float', fallback: 0 }, trigger: { type: 'bool', fallback: 0 } },
  },
  Expression: {
    outputs: { result: 'float' },
    inputs: { a: { type: 'float', fallback: 0 }, b: { type: 'float', fallback: 0 } },
  },
}

/**
 * Low-pass smoothing: a millis()-based EMA with time constant Response
 * seconds (or Fall while the value drops, when Fall is above 0), seeded from
 * the first sample. A fixed Response and Fall (a number, not a wire) at 0.01
 * s or less is a passthrough the generator picks; `fixedResponse` and
 * `fixedFall` are those numbers, or null when wired.
 */
export function smoothCpp(
  id: string, output: string, value: string, response: string, fall: string,
  fixedResponse: number | null, fixedFall: number | null,
): string[] {
  if (fixedResponse !== null && fixedResponse <= 0.01 && fixedFall !== null && fixedFall <= 0.01) {
    return [`  float ${output} = ${value};`]
  }
  const usesFall = fixedFall === null || fixedFall > 0
  return [
    `  static float ${output} = 0; static uint32_t _smT_${id} = 0; static bool _smI_${id} = false;`,
    `  { float _in = ${value}; uint32_t _now = millis();`,
    `    float _smResp = fmaxf(0.0f, ${response});`,
    ...(usesFall ? [
      `    float _smFall = fmaxf(0.0f, ${fall});`,
      `    if (_smI_${id} && _in < ${output} && _smFall > 0.0f) _smResp = _smFall;`,
    ] : []),
    `    if (!_smI_${id} || !isfinite(${output})) { ${output} = _in; _smI_${id} = true; }`,
    `    else if (_smResp > 0.01f) ${output} += (_in - ${output}) * (1.0f - expf(-(float)(_now - _smT_${id}) / 1000.0f / _smResp));`,
    `    else ${output} = _in;`,
    `    _smT_${id} = _now; }`,
  ]
}

/** Latch Value on a rising edge of Trigger, seeded from the first sample. */
export function sampleHoldCpp(id: string, output: string, value: string, trigger: string): string[] {
  return [
    `  static float ${output} = 0; static bool _shP_${id} = false, _shI_${id} = false;`,
    `  { bool _t = (${trigger}); if (!_shI_${id} || (_t && !_shP_${id})) { ${output} = ${value}; _shI_${id} = true; } _shP_${id} = _t; }`,
  ]
}

export function switchCpp(output: string, select: string, a: string, b: string): string[] {
  return [`  float ${output} = (${select}) ? (${b}) : (${a});`]
}

export function notCpp(output: string, x: string): string[] {
  return [`  bool ${output} = !(${x});`]
}

/** The easing curve on a 0-1 value, through the byte curves easeByteCpp names. */
export function easeCpp(output: string, easeType: unknown, t: string): string[] {
  const input = `(uint8_t)(${finiteClampCpp(t)} * 255)`
  return [`  float ${output} = ${easeByteCpp(String(easeType ?? 'inOutCubic'), input)} / 255.0f;`]
}

/**
 * An Expression's formula. A formula the sandboxed parser rejects emits 0
 * rather than its text, so a shared graph cannot inject into the sketch
 * (validateGraph blocks export on the same check). `time` is the seconds
 * clock the formula's `t` reads and `width`/`height` its `W` and `H`.
 */
export function expressionCpp(
  output: string, formula: unknown, a: string, b: string,
  clock: { time: string; width: string; height: string } = { time: 't', width: 'WIDTH', height: 'HEIGHT' },
): { loop: string[]; needsShims: boolean; needsPhi: boolean } {
  const raw = String(formula ?? '')
  const cpp = scalarFormulaCpp(raw)
  const safe = cpp !== null
  return {
    loop: [
      `  float ${output};`,
      `  { /* Expression: ${safe ? raw.replace(/\*\//g, '* /') : 'invalid formula — outputs 0'} */`,
      ...(clock.time === 't' ? [] : [`    float t=${clock.time}; (void)t;`]),
      `    float a=${a}, b=${b}; (void)a; (void)b;`,
      `    float W=${clock.width}, H=${clock.height}; (void)W; (void)H;`,
      `    ${output} = ${cpp ?? '0.0f'}; }`,
    ],
    needsShims: safe && usesShims(raw),
    needsPhi: safe && /\bPHI\b/.test(raw),
  }
}

/**
 * One control-graph math node. `inputs` holds a C++ expression per input:
 * a wire's variable or the unwired value as a number's text, which is how a
 * fixed Smooth time is told from a wired one.
 */
export function graphControlCpp(
  type: string, id: string, props: Record<string, unknown>, inputs: Readonly<Record<string, string>>,
  clock: { time: string; width: number; height: number },
): { loop: string[]; helpers: string[]; needsTime: boolean } | null {
  if (!Object.hasOwn(GRAPH_CONTROL_NODES, type)) return null
  const output = (port: string) => `n_${id}_${port}`
  const fixed = (expr: string): number | null => {
    const value = Number(expr)
    return expr.trim() !== '' && Number.isFinite(value) ? Math.max(0, value) : null
  }
  switch (type) {
    case 'Smooth':
      return {
        loop: smoothCpp(id, output('result'), inputs.value, inputs.response, inputs.fall, fixed(inputs.response), fixed(inputs.fall)),
        helpers: [], needsTime: false,
      }
    case 'Ease': return { loop: easeCpp(output('result'), props.easeType, inputs.t), helpers: [], needsTime: false }
    case 'Switch': return { loop: switchCpp(output('result'), inputs.select, inputs.a, inputs.b), helpers: [], needsTime: false }
    case 'Not': return { loop: notCpp(output('result'), inputs.x), helpers: [], needsTime: false }
    case 'SampleHold': return { loop: sampleHoldCpp(id, output('result'), inputs.value, inputs.trigger), helpers: [], needsTime: false }
    default: {
      const emitted = expressionCpp(output('result'), props.formula, inputs.a, inputs.b, {
        time: clock.time, width: `${clock.width}.0f`, height: `${clock.height}.0f`,
      })
      return {
        loop: emitted.loop,
        helpers: [...(emitted.needsShims ? CPP_SHIM_HELPER_LINES : []), ...(emitted.needsPhi ? [PHI_DEFINE_CPP] : [])],
        needsTime: true,
      }
    }
  }
}
