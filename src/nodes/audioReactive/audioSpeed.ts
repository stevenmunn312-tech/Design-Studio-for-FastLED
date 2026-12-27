import { finiteOrCpp, isCppFinite } from '../shared/finiteCpp'
/*
 * The audio patterns' Speed slider. Each was tuned at an internal rate of 1,
 * which used to be the top of its 0-1 slider and left no room to go faster.
 * The rate is now twice the slider, so the tuned look sits at 0.5 and 1 runs
 * twice as fast. Doubling is exact in binary, so a saved value halved to fit
 * renders the same pixels, in the preview and in the sketch.
 */
export const AUDIO_SPEED_DEFAULT = 0.5
const AUDIO_SPEED_SCALE = 2

/** The node types whose `speed` slider this scale applies to. */
export const AUDIO_SPEED_NODE_TYPES: ReadonlySet<string> = new Set([
  'BassRings', 'MidrangeWaves', 'MidrangeBloom', 'TreblePrism', 'AudioCascade', 'KickShock',
  'VocalAurora', 'BeatKaleidoscope', 'SpectraMosaic', 'EmberPulse', 'TurbulentBloom',
  'GravityWell', 'RainRipples', 'HiHatShards',
])

/** The internal rate for a slider value. */
export const audioSpeedRate = (slider: number): number =>
  // A wired NaN or infinity counts as 0, in the preview and in the sketch.
  Number.isFinite(slider) ? AUDIO_SPEED_SCALE * slider : 0

/** C++ for the internal rate; an unwired slider folds to its own literal. */
export function audioSpeedRateCpp(slider: string): string {
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/.test(slider)) return String(AUDIO_SPEED_SCALE * Number(slider))
  const scaled = `${AUDIO_SPEED_SCALE.toFixed(1)}f * ${slider}`
  return isCppFinite(slider) ? scaled : finiteOrCpp(slider).replace(`? ${slider} :`, `? ${scaled} :`)
}
