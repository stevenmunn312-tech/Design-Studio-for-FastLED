// Identifiers and literals for generated C++, shared by generateCpp, the node
// emitters in src/nodes/*/codegen.ts and the hardware setup modules.

import { cppCode } from './cppReachability'

export function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, '_')
}

/**
 * A switch as an emitter reads it: its own setting, known when the sketch is
 * written, or the C++ expression of the wire that drives it.
 */
export type SwitchCpp = boolean | string

/** `on` or `off` by a switch: the one its setting picks, or both when a wire decides. */
export function pickCpp(state: SwitchCpp, on: string, off: string): string {
  if (typeof state === 'boolean') return state ? on : off
  return on === off ? on : `((${state})?(${on}):(${off}))`
}

/** Two switches that must both be on. */
export function bothCpp(a: SwitchCpp, b: SwitchCpp): SwitchCpp {
  if (a === false || b === false) return false
  return a === true ? b : b === true ? a : `(${a} && ${b})`
}

/** A statement a switch turns on: always, never (null), or behind the wire. */
export function whenCpp(state: SwitchCpp, statement: string): string | null {
  if (typeof state === 'boolean') return state ? statement : null
  return `if (${state}) { ${statement} }`
}

export function seedProp(p: Record<string, unknown>): number {
  const n = Math.round(Number(p.seed ?? 0))
  return Number.isFinite(n) ? Math.max(0, n) >>> 0 : 0
}

export function floatLit(value: number, digits = 4): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0.0f'
  if (Object.is(n, -0)) return '0.0f'
  if (Number.isInteger(n)) return `${n.toFixed(1)}f`
  return `${n.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '.0')}f`
}

/** `x-${n}` with a negative `n` prints `x--1`, a decrement of a literal that no
 *  compiler takes. A literal cannot be decremented, so the two signs are always
 *  a subtraction and a negation. Text inside a string stays as written. */
export function spacedNegativeLiterals(line: string): string {
  if (!line.includes('--')) return line
  const code = cppCode(line)
  return line.replace(/(?<!-)--(?=\.?\d)/g, (signs, at: number) => code.startsWith(signs, at) ? '- -' : signs)
}

/** The widest magnitude a property may reach the generators with. */
const MAX_PROPERTY_MAGNITUDE = 0xffffffff

/** Numeric properties brought inside 32 bits. Emitters interpolate them into
 *  C++ as they are, and a saved file can hold `1e20`, which prints as an
 *  integer literal no type holds: the compiler only warns, and the board runs
 *  with a different number. The object itself comes back when nothing is out
 *  of range. */
export function literalRangeProperties(properties: Record<string, unknown>): Record<string, unknown> {
  let clamped: Record<string, unknown> | null = null
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value !== 'number' || !(Math.abs(value) > MAX_PROPERTY_MAGNITUDE)) continue
    clamped ??= { ...properties }
    clamped[key] = Math.sign(value) * MAX_PROPERTY_MAGNITUDE
  }
  return clamped ?? properties
}

/** Free text made safe to drop into a `//` comment.
 *
 *  A newline would end the comment and turn the remainder of the value into
 *  code. Nothing can currently smuggle one in — `normalizeLoadedGraph` resets
 *  every library node's label from `NODE_LIBRARY` on load, and there is no
 *  in-session rename — but that invariant lives in the graph store, far from
 *  the generator that depends on it, and is enforced by code with no idea
 *  codegen relies on it. Escaping here keeps it an incidental fact rather than
 *  a load-bearing one, so adding node renaming later can't quietly turn an
 *  imported project's label into an injection point in exported firmware.
 *
 *  A trailing backslash (GCC also takes one followed by spaces) would splice
 *  the next generated line into the comment, so it goes after truncation,
 *  which could otherwise expose one. */
export function cppComment(value: unknown): string {
  return String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').slice(0, 120).replace(/\\[\\\s]*$/, '')
}

export function cppStringLiteral(value: unknown): string {
  return `"${String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`
}
