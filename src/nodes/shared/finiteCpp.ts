import type { NodeEmitter, NodeEmitters } from '../../codegen/emitContext'
import type { NodeEvaluator, NodeEvaluators } from '../../state/evaluator/types'

/**
 * Clamping for a scalar a wire can carry into a byte cast.
 *
 * A user formula can hand over NaN (`(a-a)/(a-a)`). The preview ends up with a
 * zero byte, but Arduino's `constrain` passes NaN through and casting NaN to an
 * integer type is undefined. `fmaxf` and `fminf` return their other argument for
 * a NaN, so this order lands on the low bound without a helper function.
 */

const NUMBER = /^\s*-?(\d+(\.\d+)?|\.\d+)(e-?\d+)?f?\s*$/

/** `finiteOrCpp`'s own output, which needs no second guard. */
const GUARDED = /^\(isfinite\(/

/** An unwired property reaches the sketch as a number, which needs no guard. */
export const isCppNumber = (expr: string): boolean => NUMBER.test(expr)

/**
 * A wire that crosses between bool and float reaches the sketch as this 1-or-0
 * choice (`floatExpr` in cppGenerator), clamped when the node clamps its inputs.
 */
const SWITCH = /^(constrain\()?\((n_\w+|\(n_\w+ >= [\d.]+f\)) \? 1\.0f : 0\.0f\)(, -?[\d.]+, -?[\d.]+\))?$/

/** A number or a switch: it cannot be NaN or infinite. */
export const isCppFinite = (expr: string): boolean => isCppNumber(expr) || SWITCH.test(expr)

/** `finiteClampCpp`'s own output over the same range: one call that spans the whole expression. */
function isOwnClamp(expr: string, lo: string, hi: string): boolean {
  if (!expr.startsWith('fminf(fmaxf(') || !expr.endsWith(`, ${lo}), ${hi})`)) return false
  let depth = 0
  for (let i = 'fminf'.length; i < expr.length - 1; i++) {
    if (expr[i] === '(') depth++
    else if (expr[i] === ')' && --depth === 0) return false
  }
  return true
}

/** `constrain(expr, lo, hi)`, with NaN landing on `lo` when `expr` can be live. */
export function finiteClampCpp(expr: string, lo = '0.0f', hi = '1.0f', separator = ', '): string {
  if (isOwnClamp(expr, lo, hi)) return expr
  return isCppNumber(expr)
    ? `constrain(${[expr, lo, hi].join(separator)})`
    : `fminf(fmaxf(${expr}, ${lo}), ${hi})`
}

/**
 * A live rate that feeds a phase accumulator. One NaN or infinity would stay
 * in the phase for good, so it counts as 0, as `speedPhase` does.
 */
export function finiteOrCpp(expr: string, fallback = '0.0f'): string {
  return isCppFinite(expr) || GUARDED.test(expr) ? expr : `(isfinite(${expr}) ? ${expr} : ${fallback})`
}

/**
 * NaN as 0 ahead of a clamp whose range holds 0: infinities still reach the
 * range's ends, as they do in the preview.
 */
export function nanZeroCpp(expr: string): string {
  return isCppFinite(expr) || GUARDED.test(expr) ? expr : `(isnan(${expr}) ? 0.0f : ${expr})`
}

/** Ports (`Type:port`) whose node gives a non-finite wire its own fallback. */
type OwnGuards = readonly string[]

/** A wired number that is NaN or infinite, as both sides read it: 0. */
export const finiteNumber = (value: number): number => (Number.isFinite(value) ? value : 0)

/**
 * A node table whose every live float wire reads 0 when it is NaN or infinite.
 * For drawing nodes, which turn these numbers into casts, indices and state:
 * a NaN passes Arduino's `min`, `max` and `constrain`, and casting it is
 * undefined. Pair with `finiteWireEvaluators` over the same `own` list.
 */
export function finiteWireEmitters(table: NodeEmitters, own: OwnGuards = []): NodeEmitters {
  const guard = (port: string, expr: string) => (own.includes(port) ? expr : finiteOrCpp(expr))
  return Object.fromEntries(Object.entries(table).map(([type, emit]): [string, NodeEmitter] => [type, (ctx) => emit({
    ...ctx,
    f: (port, key, def) => guard(`${type}:${port}`, ctx.f(port, key, def)),
    floatExpr: (nodeId, port, ...rest) => guard(`${type}:${port}`, ctx.floatExpr(nodeId, port, ...rest)),
  })]))
}

/** The preview twin of `finiteWireEmitters`. */
export function finiteWireEvaluators(table: NodeEvaluators, own: OwnGuards = []): NodeEvaluators {
  return Object.fromEntries(Object.entries(table).map(([type, evaluate]): [string, NodeEvaluator] => [type, (ctx, id, ...rest) =>
    evaluate({
      ...ctx,
      num: (...args) => (own.includes(`${type}:${args[1]}`) ? ctx.num(...args) : finiteNumber(ctx.num(...args))),
    }, id, ...rest)]))
}
