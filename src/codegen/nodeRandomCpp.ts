/*
 * A seeded node's own random stream.
 *
 * FastLED's `random8`/`random16` share one global generator, so a node that
 * called `random16_set_seed` on its first frame reset every other node's
 * stream (and the boot entropy) along with its own. A node with a nonzero Seed
 * instead draws from a generator of its own, the same linear congruential
 * step the Random, Confetti and Glitter nodes use, so seeding it changes
 * nothing outside it. A node at seed 0 still runs free on FastLED's global
 * generator, which the boot entropy seeds.
 *
 * The node emitters keep writing `random8()` and `random16()`; this wraps
 * one so those calls, in whatever lines it emits, read the node's stream.
 */

import { seedProp } from './cppLiterals'
import type { NodeEmitter } from './emitContext'

/**
 * `lines` with every FastLED random call replaced by node `id`'s own stream,
 * preceded by the stream's state and only the draws the lines use. The lines
 * come back unchanged when they draw nothing.
 */
export function ownRandomCpp(id: string, seed: number, lines: readonly string[]): string[] {
  const rn = `_Rn_${id}`
  const used = { r8: false, r16: false, r8m: false, r16m: false }
  const rewritten = lines.map((line) => line
    .replace(/\brandom8\(\)/g, () => { used.r8 = true; return `${rn}::r8()` })
    .replace(/\brandom16\(\)/g, () => { used.r16 = true; return `${rn}::r16()` })
    .replace(/\brandom8\((?!\))/g, () => { used.r8m = true; return `${rn}::r8m(` })
    .replace(/\brandom16\((?!\))/g, () => { used.r16m = true; return `${rn}::r16m(` }))
  if (!used.r8 && !used.r16 && !used.r8m && !used.r16m) return [...lines]
  const members = [
    'static uint32_t& s(){ static uint32_t v=' + seed + 'u; return v; }',
    'static uint32_t next(){ s()=s()*1664525u+1013904223u; return s(); }',
    ...(used.r8 || used.r8m ? ['static uint8_t r8(){ return (uint8_t)(next()>>24); }'] : []),
    ...(used.r8m ? ['static uint8_t r8m(uint8_t n){ return (uint8_t)(((uint16_t)r8()*n)>>8); }'] : []),
    ...(used.r16 || used.r16m ? ['static uint16_t r16(){ return (uint16_t)(next()>>16); }'] : []),
    ...(used.r16m ? ['static uint16_t r16m(uint16_t n){ return (uint16_t)(((uint32_t)r16()*n)>>16); }'] : []),
  ]
  // A local struct, not lambdas: some of these nodes draw inside captureless
  // lambdas, which cannot reach a local lambda but can call a static function.
  return [`  struct ${rn} { ${members.join(' ')} };`, ...rewritten]
}

/** `emit`, drawing from the node's own stream whenever its Seed is nonzero. */
export function withOwnRandom(emit: NodeEmitter): NodeEmitter {
  return (ctx) => {
    const seed = seedProp(ctx.p)
    if (!seed) { emit(ctx); return }
    const lines: string[] = []
    emit({ ...ctx, ln: (line: string) => { lines.push(line) } })
    for (const line of ownRandomCpp(ctx.id, seed, lines)) ctx.ln(line)
  }
}
