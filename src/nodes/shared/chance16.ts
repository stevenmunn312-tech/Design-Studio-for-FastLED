/*
 * A chance drawn out of FastLED's 65536 `random16()` values. Dividing by 65535
 * reached 1, so a chance of 1 missed one draw in 65536; out of 65536 a chance
 * of 0 never fires and 1 always does. The preview takes the same floor, so
 * both sides fire at the same rate for every chance.
 */

/** The preview's threshold: `Math.random() < chance16(p)`. */
export const chance16 = (p: number): number => Math.floor(Math.fround(p) * 65536) / 65536

/** The sketch's test of a chance expression that is never negative. */
export const chance16Cpp = (p: string): string => `random16()<(uint32_t)((${p})*65536.0f)`
