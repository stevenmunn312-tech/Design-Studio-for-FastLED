/*
 * Firmware twin of `speedClock.ts`: a per-node static accumulator that
 * integrates a rate over `t` instead of multiplying `t` by it, seeded at
 * `t * rate` on the first frame so a constant rate matches the old `t * rate`
 * exactly. Emit it once per frame inside the node's own `{ }` block, after
 * the rate expression's inputs exist and before any pixel loop, then use the
 * returned variable wherever the preview uses `speedPhase(...)`.
 */

/** C identifier-safe form of a node id or term name. */
export function phaseTag(id: string, term = ''): string {
  return `${id}${term ? `_${term}` : ''}`.replace(/[^A-Za-z0-9_]/g, '_')
}

/**
 * Emit `_phase_<tag>` = `∫ rate dt` and return its name. `rateExpr` is
 * evaluated twice on the seeding frame and once per frame after, so pass a
 * variable or a cheap expression. The caller must have set `needsT`.
 * `t` names the seconds clock (the control graph's is `_controlTime`).
 * `offset` is a constant time offset (a C float literal) for a node whose
 * preview passes `t + offset` to `speedPhase`: it moves only the seed, and the
 * increments stay on `t`, so a large offset costs no float precision.
 */
export function speedPhaseCpp(ln: (line: string) => void, tag: string, rateExpr: string, indent = '    ', offset = '', t = 't'): string {
  const v = `_phase_${tag}`
  const seedTime = offset ? `(${t} + ${offset})` : t
  ln(`${indent}static float ${v} = 0.0f, ${v}T = -1.0f;`)
  // `t` moving backward (the clock's wrap, or a player track starting) seeds
  // the phase again, so it stays as small as `t` itself and keeps its precision.
  ln(`${indent}${v} = (${v}T < 0.0f || ${t} < ${v}T) ? ${seedTime} * (${rateExpr}) : ${v} + (${t} - ${v}T) * (${rateExpr}); ${v}T = ${t};`)
  return v
}

/**
 * Firmware twin of `advanceDrift` (audioReactive/evaluate.ts): audio-driven
 * drift phases that start at zero, advance by `rate` times each frame's step
 * of `t` (at most 0.25 s), and start again from zero when `t` moves backward.
 * `phases` pairs each phase variable with its rate; `last` and `dt` name the
 * shared previous time and step. The caller must have set `needsT`.
 */
export function driftPhasesCpp(
  ln: (line: string) => void, last: string, dt: string, phases: readonly (readonly [string, string])[], indent = '    ',
): void {
  ln(`${indent}static float ${phases.map(([name]) => `${name}=0.0f`).join(',')},${last}=-1.0f;`)
  ln(`${indent}if(t<${last}){ ${phases.map(([name]) => `${name}=0.0f;`).join(' ')} }`)
  ln(`${indent}float ${dt}=(${last}<0.0f)?0.0f:min(0.25f,max(0.0f,t-${last})); ${last}=t;`)
  ln(`${indent}${phases.map(([name, rate]) => `${name}+=${dt}*${rate};`).join(' ')}`)
}
