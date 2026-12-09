import { floatLit } from '../../codegen/cppLiterals'

/*
 * How fast each audio pattern's drift phase runs.
 *
 * These patterns move at a rate that rises with a live level: the Speed
 * slider times a floor plus a share of the level. The phase itself is
 * integrated on both sides by one pair (`advanceDrift` in ./evaluate.ts,
 * `driftPhasesCpp` in ../shared/speedClockCpp.ts); the rate used to be typed
 * out twice, as numbers in the preview and as float literals in the emitter,
 * where retuning one side left the board moving at the old speed.
 *
 * Each rate is here once. `driftRate` is the preview's number and
 * `driftRateCpp` the sketch's expression, both from the same pair of
 * constants; `driftRates.test.ts` evaluates the C++ against the number.
 */
export interface DriftRate {
  /** The rate at silence, per unit of Speed. */
  floor: number
  /** What a full level adds, per unit of Speed. */
  gain: number
}

export const DRIFT_RATES = {
  /** Vocal Aurora's bands, by the vocals level. */
  vocalAurora: { floor: 0.15, gain: 0.35 },
  /** Beat Kaleidoscope's rotation, by energy. */
  beatKaleidoscope: { floor: 0.15, gain: 0.35 },
  /** Spectra Mosaic's sweep, by energy. */
  spectraMosaic: { floor: 0.4, gain: 0.8 },
  /** Turbulent Bloom's fast warp, by treble. */
  turbulentBloomFast: { floor: 1.5, gain: 2 },
  /** Turbulent Bloom's slow warp, by mids. */
  turbulentBloomSlow: { floor: 0.3, gain: 0.6 },
  /** Prism Storm's orientation, in degrees a second, by mids. */
  prismStorm: { floor: 4, gain: 8 },
  /** Audio Flow's horizontal flow, by mids. */
  audioFlow: { floor: 0.2, gain: 1.5 },
} as const satisfies Record<string, DriftRate>

/** The preview's rate: speed × (floor + level × gain). */
export function driftRate(rate: DriftRate, speed: number, level: number): number {
  return speed * (rate.floor + level * rate.gain)
}

/** The same rate as a C++ float expression over the speed and level expressions. */
export function driftRateCpp(rate: DriftRate, speed: string, level: string): string {
  return `${speed}*(${floatLit(rate.floor)}+${level}*${floatLit(rate.gain)})`
}
