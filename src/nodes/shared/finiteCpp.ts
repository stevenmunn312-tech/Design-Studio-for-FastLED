/**
 * Clamping for a scalar a wire can carry into a byte cast.
 *
 * A user formula can hand over NaN (`(a-a)/(a-a)`). The preview ends up with a
 * zero byte, but Arduino's `constrain` passes NaN through and casting NaN to an
 * integer type is undefined. `fmaxf` and `fminf` return their other argument for
 * a NaN, so this order lands on the low bound without a helper function.
 */

const NUMBER = /^\s*-?(\d+(\.\d+)?|\.\d+)(e-?\d+)?f?\s*$/

/** An unwired property reaches the sketch as a number, which needs no guard. */
export const isCppNumber = (expr: string): boolean => NUMBER.test(expr)

/** `constrain(expr, lo, hi)`, with NaN landing on `lo` when `expr` can be live. */
export function finiteClampCpp(expr: string, lo = '0.0f', hi = '1.0f', separator = ', '): string {
  return isCppNumber(expr)
    ? `constrain(${[expr, lo, hi].join(separator)})`
    : `fminf(fmaxf(${expr}, ${lo}), ${hi})`
}

/**
 * A live rate that feeds a phase accumulator. One NaN or infinity would stay
 * in the phase for good, so it counts as 0, as `speedPhase` does.
 */
export function finiteOrCpp(expr: string, fallback = '0.0f'): string {
  return isCppNumber(expr) ? expr : `(isfinite(${expr}) ? ${expr} : ${fallback})`
}

/**
 * NaN as 0 ahead of a clamp whose range holds 0: infinities still reach the
 * range's ends, as they do in the preview.
 */
export function nanZeroCpp(expr: string): string {
  return isCppNumber(expr) ? expr : `(isnan(${expr}) ? 0.0f : ${expr})`
}
