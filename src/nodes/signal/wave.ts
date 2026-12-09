// Waveform math shared by the Wave node's evaluator, its inline preview scope
// and the sketch, so all three draw one wave. Each shape and the level rule
// is written here once, as the preview's function beside the C++ the firmware
// runs (`waveCpp` in codegen/signalTimeCpp.ts emits them).

export type WaveType = 'sine' | 'triangle' | 'square' | 'sawtooth'

/**
 * Each shape in [-1, 1], once: `at` over the phase wrapped to [0, 1) and the
 * unwrapped argument, and `cpp` over the sketch's `_ph` and `_arg`. Change the
 * two together; `statefulSignalParity.test.ts` runs every shape both ways.
 */
const WAVE_SHAPES: Record<WaveType, { at: (ph: number, arg: number) => number; cpp: string }> = {
  sine:     { at: (_ph, arg) => Math.sin(2 * Math.PI * arg), cpp: 'sinf(6.2831853f * _arg)' },
  square:   { at: (ph) => (ph < 0.5 ? 1 : -1),               cpp: '((_ph < 0.5f) ? 1.0f : -1.0f)' },
  sawtooth: { at: (ph) => 2 * ph - 1,                        cpp: '(2.0f * _ph - 1.0f)' },
  triangle: { at: (ph) => 4 * Math.abs(ph - 0.5) - 1,        cpp: '(4.0f * fabsf(_ph - 0.5f) - 1.0f)' },
}

/** The shape a waveform name selects; anything unknown is a sine, on both sides. */
function waveShape(type: string) {
  return Object.hasOwn(WAVE_SHAPES, type) ? WAVE_SHAPES[type as WaveType] : WAVE_SHAPES.sine
}

/** The C++ for one shape's sample in [-1, 1], over `_ph` and `_arg`. */
export function waveShapeCpp(type: string): string {
  return waveShape(type).cpp
}

/**
 * The C++ twin of the level rule in `waveAt`:
 * offset + amplitude · (unipolar ? (w + 1) / 2 : w). An unwired zero offset
 * is left out rather than added.
 */
export function waveLevelCpp(shape: string, amplitude: string, level: { unipolar: boolean; offset: string }): string {
  const swing = level.unipolar ? `((${shape} + 1.0f) * 0.5f)` : shape
  const offset = level.offset === '0' || level.offset === '0.0f' ? '' : `(${level.offset}) + `
  return `${offset}(${amplitude}) * ${swing}`
}

/** How the Wave's rate is given: cycles a second, or one cycle per beat. */
export const WAVE_RATE_UNITS = ['Hz', 'BPM'] as const

/** Cycles per second for the Wave's selected rate unit. */
export function waveHz(unit: unknown, frequency: number, bpm: number): number {
  return unit === 'BPM' ? bpm / 60 : frequency
}

/** How a Wave's output sits around its offset: the same rule on both sides. */
export interface WaveLevel {
  /** 0 to amplitude instead of −amplitude to +amplitude. */
  unipolar: boolean
  offset: number
}

/** offset + amplitude · wave(frequency·t + phase); the base wave is in [-1, 1]. */
export function waveSample(type: string, amplitude: number, frequency: number, phase: number, t: number, level?: WaveLevel): number {
  return waveAt(type, amplitude, frequency * t, phase, level)
}

/** `waveSample` over an already-integrated argument: `cycles` is `∫ frequency dt`. */
export function waveAt(type: string, amplitude: number, cycles: number, phase: number, level: WaveLevel = { unipolar: false, offset: 0 }): number {
  const arg = cycles + phase
  const ph = ((arg % 1) + 1) % 1
  const w = waveShape(type).at(ph, arg)
  return level.offset + amplitude * (level.unipolar ? (w + 1) / 2 : w)
}

/** The span a Wave's output covers, for range checks on its wire. */
export function waveRange(amplitude: number, level: WaveLevel): { min: number; max: number } {
  const lo = level.unipolar ? 0 : -amplitude
  const a = level.offset + lo, b = level.offset + amplitude
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

// ── Preview sampling ──────────────────────────────────────────────────────────
// A small fixed window (two cycles of a 1 Hz wave) used by the node scope.
const PREVIEW_SAMPLES = 64
const PREVIEW_WINDOW = 2 // seconds

/** Number of points / window (seconds) a node preview scope samples. */
export const PREVIEW_POINTS = PREVIEW_SAMPLES
export const PREVIEW_SECONDS = PREVIEW_WINDOW

/** Sample a Wave node's own waveform across the preview window. */
export function waveNodeSamples(type: string, amplitude: number, frequency: number, phase: number, level?: WaveLevel): number[] {
  const out: number[] = []
  for (let i = 0; i < PREVIEW_SAMPLES; i++) {
    const t = (i / (PREVIEW_SAMPLES - 1)) * PREVIEW_WINDOW
    out.push(waveSample(type, amplitude, frequency, phase, t, level))
  }
  return out
}
