/**
 * A Transition's T, clamped to 0..1 once for every style. A wired T can be
 * any number; past the ends the styles disagreed (zoom alone held them) and
 * the sketch's byte casts were undefined. Firmware: `transitionTCpp`.
 */
export function transitionT(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
}
