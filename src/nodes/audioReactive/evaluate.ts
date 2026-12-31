import { useUiStore } from '../../state/uiStore'
import { denormalizeAudioFlowParam } from '../../state/audio/audioFlowRange'
import { type Frame, type Palette, samplePalette, type RGB } from '../../state/palettes/ledColor'
import { evalAnimartrix, disposeAnimartrixState } from '../../animartrix/preview'
import type { NodeEvaluator, NodeEvaluators } from '../../state/evaluator/types'
import {
  DEFAULT_W,
  DEFAULT_H,
  blankFrame,
  rawBlankFrame,
  clamp01,
  scaleRgb,
  solidFrame,
  buildFrame,
  sparkState,
  addRgb,
  mixRgb,
  heatColor,
  byte,
} from '../../state/evaluator/frames'
import { normalizedSeed } from '../../state/evaluator/random'
import { resampleSpectrumBins, isAudioSignal, spectrumThirdBounds } from '../../state/evaluator/signals'
import { instanceState, onInstanceDisposed } from '../../state/evaluator/memory'
import { cloneFrame } from '../../state/evaluator/frames'
import { createWaveformState, drawWaveform, type WaveformState } from '../../state/evaluator/waveform'
import { speedPhase } from '../shared/speedClock'
import { audioSpeedRate, AUDIO_SPEED_NODE_TYPES } from './audioSpeed'
import { DRIFT_RATES, driftRate } from './driftRates'
import {
  auroraPixel, auroraRow, bloomFrame, bloomPixel, cascadeFrame, emberFrame, emberPixel, kaleidoFrame, kaleidoPixel, mosaicCell,
  trailColumnPass, trailFade15, trailRowPass, trailShift8, wavesFrame, wavesPixel, ringsFrame, ringsPixel, shockFrame, shockPixel,
  turbulentFrame, turbulentPixel, wellFrame, wellIndex, wellPixel, cascadePixel, prismFrame, prismPixel, stormFrame, stormPixel } from '../shared/integerPatterns'
import { inoise8, scale8 } from '../shared/lib8tion'
import { samplePaletteClamped } from '../../state/palettes/ledColor'
import { METER_PEAK_FALL, METER_PEAK_HOLD, meterDistance, meterFill, meterOrigin } from './levelMeter'
import { trebleSparksFadeBy } from './trebleSparks'
import { fadeFrameToBlackBy } from '../shared/trailFade'
import {
  danceFlashAdvance, danceFlashPaletteIndex, danceFlashStart, stampDanceFlash, type DanceFlashClock,
} from './danceFlash'
import { demoDrums, demoDrumsActive } from './demoDrums'
import { colorTrailsIndependent, colorTrailsKeep } from './colorTrails'
import { envelopeDt, keepOver } from '../shared/envelopeClock'
import { audioBands } from './audioBands'
import { finiteNumber } from '../shared/finiteCpp'

const levelMeterPeaks = instanceState('levelMeterPeaks', new Map<string, { peak: number; since: number; lastT: number }>())
const danceClocks = instanceState('danceFlash', new Map<string, { seed: number; clock: DanceFlashClock; lastT: number }>())

// An AnimARTrix instance is instance state held outside the evaluator's maps.
onInstanceDisposed(disposeAnimartrixState)

// Vocal Aurora intentionally compresses its vocal envelope before that signal
// drives brightness, motion, curtain width, and palette travel. Without this
// soft curve, one input effectively gets amplified by four visual responses.
export const VOCAL_AURORA_MIN_INPUT_GAIN = 0.5
export const VOCAL_AURORA_MAX_INPUT_GAIN = 0.7

const flashLevel  = instanceState('flashLevel', new Map<string, { level: number; rising: boolean; prevBeat: boolean; lastT: number | undefined }>())

interface ColorTrailsState {
  frame: Frame
  tmp: Frame
  w: number
  h: number
  seed: number
  lastT: number
  beatPulse: number
}
const colorTrailsState = instanceState('colorTrailsState', new Map<string, ColorTrailsState>())

interface SpectrumVisualizerState {
  levels: Float32Array
  peaks: Float32Array
  peakVelocity: Float32Array
  holdUntil: Float32Array
  waterfall: Frame
  w: number
  h: number
  style: string
  lastT: number
  lastWaterfallT: number
}
const spectrumVisualizerState = instanceState('spectrumVisualizerState', new Map<string, SpectrumVisualizerState>())
const waveformState = instanceState('waveformState', new Map<string, WaveformState>())
// Three Band's eased spectrum thirds, for its unwired bands.
const threeBandLevels = instanceState('threeBandLevels', new Map<string, { levels: number[]; lastT: number }>())

// ── New audio-reactive pattern state ──────────────────────────────────────
/** Empty the slots born after `t`: `t` moved backward (the sketch's clock
 *  wraps every few hours), and they would otherwise wait unseen and come
 *  back when `t` caught up with them. */
function dropUnborn(pool: ({ born: number } | null)[], t: number): void {
  for (let i = 0; i < pool.length; i++) if (pool[i] && pool[i]!.born > t) pool[i] = null
}

// KickShock — pool of expanding shockwave rings, spawned on kick/snare edges.
interface ShockRing { born: number; kind: 0 | 1; x: number; y: number }
interface KickShockState { rings: (ShockRing | null)[]; next: number; prevKick: boolean; prevSnare: boolean }
const kickShockState = instanceState('kickShockState', new Map<string, KickShockState>())
// A beat envelope: its level, the beat it last saw (for the rising edge) and
// when, in seconds of the wall clock.
interface BeatEnvelope { level: number; prevBeat: boolean; lastT: number }
// BeatKaleidoscope — a decaying "punch" level, same shape as BeatFlash's flashLevel.
const kaleidoPunch = instanceState('kaleidoPunch', new Map<string, BeatEnvelope>())
// PercussionBlobs — pool of metaball blobs, spawned on kick/snare/hihat edges.
interface Blob { x: number; y: number; born: number; kind: 0 | 1 | 2 }
interface PercussionBlobsState { blobs: (Blob | null)[]; next: number; prevKick: boolean; prevSnare: boolean; prevHihat: boolean }
const percussionBlobsState = instanceState('percussionBlobsState', new Map<string, PercussionBlobsState>())
// EmberPulse — a decaying beat-triggered "ember burst" level.
const emberBurst = instanceState('emberBurst', new Map<string, BeatEnvelope>())
// RainRipples — pool of expanding ripples, spawned on a trigger rising edge.
interface Ripple { x: number; y: number; born: number }
interface RainRipplesState { ripples: (Ripple | null)[]; next: number; prevTrig: boolean }
const rainRipplesState = instanceState('rainRipplesState', new Map<string, RainRipplesState>())
// HiHatShards — held shard orientation (degrees), snapped on a hihat rising edge.
const prismOrientation = instanceState('prismOrientation', new Map<string, { v: number; prev: boolean }>())
// Integrated audio-modulated drift phases (VocalAurora, BeatKaleidoscope,
// SpectraMosaic, TurbulentBloom, HiHatShards, AudioFlow). These nodes animate
// by a rate that depends on a live audio level, so the phase must be
// integrated frame by frame: multiplying absolute t by the rate would
// re-scale all accumulated time on every level fluctuation, jumping the
// phase by t·Δrate (worse the longer the app runs). Terms that multiply t by
// constants/props alone don't jump and stay un-integrated. `t` moving
// backward starts the phases again from zero, as the sketch's do when its
// clock wraps (driftPhasesCpp in shared/speedClockCpp.ts).
interface DriftPhase { a: number; b: number; lastT: number }
const driftPhase = instanceState('driftPhase', new Map<string, DriftPhase>())
function advanceDrift(key: string, t: number, rateA: number, rateB = 0): DriftPhase {
  const state = driftPhase.get(key) ?? { a: 0, b: 0, lastT: t }
  if (t < state.lastT) { state.a = 0; state.b = 0 }
  const dt = Math.min(0.25, Math.max(0, t - state.lastT))
  // As `speedPhase`: a non-finite rate counts as 0 rather than sticking.
  state.a += dt * (Number.isFinite(rateA) ? rateA : 0)
  state.b += dt * (Number.isFinite(rateB) ? rateB : 0)
  state.lastT = t
  driftPhase.set(key, state)
  return state
}

function evalThreeBand(
  key: string,
  bass: number,
  mids: number,
  treble: number,
  intensity: number,
  speed: number,
  t: number,
  palette: Palette,
  mirror: boolean,
  W = DEFAULT_W,
  H = DEFAULT_H,
): Frame {
  const frame: Frame = blankFrame(W, H)
  const b = Math.max(0, Math.min(1, bass))
  const m = Math.max(0, Math.min(1, mids))
  const tr = Math.max(0, Math.min(1, treble))
  const strength = Math.max(0, Math.min(1, intensity))
  const spd = Math.max(0, Math.min(1, speed))
  const columns = Math.max(1, mirror ? Math.ceil(W / 2) : W)
  const levels = [b, m, tr]
  const geomRate = 0.45 + spd * 3.2
  const rippleMotion = speedPhase(key, t, geomRate * (1.1 + tr * 1.8), 'ripple')
  const shimmerMotion = speedPhase(key, t, geomRate * (2 + m * 2.5), 'shimmer')
  const pulseMotion = speedPhase(key, t, geomRate * (1.4 + b * 1.6), 'pulse')
  const paletteScroll = speedPhase(key, t, 0.08 + spd * 0.42, 'palette')

  for (let x = 0; x < columns; x++) {
    const nx = columns <= 1 ? 0 : x / (columns - 1)
    const spectrumPos = nx * (levels.length - 1)
    const left = Math.floor(spectrumPos)
    const right = Math.min(levels.length - 1, left + 1)
    const blend = spectrumPos - left
    const baseLevel = levels[left] * (1 - blend) + levels[right] * blend
    const ripple = Math.sin(nx * 10.5 - rippleMotion) * 0.08 * strength
    const shimmer = Math.max(0, Math.sin(nx * 21 + shimmerMotion)) * 0.06 * tr * strength
    const level = Math.max(0, Math.min(1, baseLevel * (0.45 + strength * 0.9) + ripple + shimmer))
    const barH = Math.max(0, Math.round(level * H))

    for (let row = 0; row < barH; row++) {
      const y = H - 1 - row
      const vertical = H <= 1 ? 0 : row / (H - 1)
      const pulse = 0.72 + 0.28 * Math.sin(vertical * 6.2 - pulseMotion)
      const v = Math.max(0, Math.min(1, (0.28 + vertical * 0.72) * pulse))
      const colorPos = nx + paletteScroll + vertical * (0.12 + m * 0.12) + spectrumPos * 0.08
      const c = samplePalette(palette, colorPos)
      const px = {
        r: Math.round(c.r * v),
        g: Math.round(c.g * v),
        b: Math.round(c.b * v),
      }
      frame[y][x] = px
      if (mirror) frame[y][W - 1 - x] = { ...px }
    }

    if (barH > 0) {
      const peakY = Math.max(0, H - barH)
      const peak = samplePalette(palette, nx + paletteScroll + spectrumPos * 0.08)
      const glow = Math.min(1, 0.6 + tr * 0.35 + strength * 0.2)
      const cap = {
        r: Math.round(peak.r * glow),
        g: Math.round(peak.g * glow),
        b: Math.round(peak.b * glow),
      }
      frame[peakY][x] = cap
      if (mirror) frame[peakY][W - 1 - x] = { ...cap }
    }
  }

  return frame
}

interface SpectrumVisualizerParams {
  style: string
  bands: number
  gain: number
  smoothing: number
  tilt: number
  peakHold: number
  peakGravity: number
  waterfallSpeed: number
}

function evalSpectrumVisualizer(
  key: string,
  source: readonly number[],
  params: SpectrumVisualizerParams,
  t: number,
  palette: Palette,
  W = DEFAULT_W,
  H = DEFAULT_H,
): Frame {
  let state = spectrumVisualizerState.get(key)
  if (!state || state.w !== W || state.h !== H || state.style !== params.style) {
    state = {
      levels: new Float32Array(W),
      peaks: new Float32Array(W),
      peakVelocity: new Float32Array(W),
      holdUntil: new Float32Array(W),
      waterfall: rawBlankFrame(W, H),
      w: W,
      h: H,
      style: params.style,
      lastT: -1,
      lastWaterfallT: t,
    }
    spectrumVisualizerState.set(key, state)
  }

  const dt = state.lastT < 0 ? 1 / 60 : Math.max(0, Math.min(0.1, t - state.lastT))
  state.lastT = t
  const bands = Math.max(4, Math.min(32, Math.round(params.bands)))
  const sampled = resampleSpectrumBins(source, bands)
  const retain = Math.pow(Math.max(0, Math.min(0.95, params.smoothing)), dt * 60)
  /*
   * Every knob is bounded to its own declared domain, and to the same bounds
   * the generator emits. These were half-applied before - gain and tilt not at
   * all, peakHold and peakGravity only from below - which cost nothing while
   * the values could only arrive from a bounded slider. A wire has no such
   * bound, so the halves that were missing are where preview and firmware
   * would have parted company on a signal outside the domain.
   */
  const gain = Math.max(0.25, Math.min(4, params.gain))
  const tilt = Math.max(0, Math.min(1, params.tilt))
  const peakHold = Math.max(0, Math.min(2, params.peakHold))
  const peakGravity = Math.max(0.2, Math.min(6, params.peakGravity))

  for (let x = 0; x < W; x++) {
    const position = W <= 1 ? 0 : x / (W - 1) * (bands - 1)
    const left = Math.floor(position)
    const right = Math.min(bands - 1, left + 1)
    const mix = position - left
    const frequency = bands <= 1 ? 0 : position / (bands - 1)
    const raw = sampled[left] * (1 - mix) + sampled[right] * mix
    const target = clamp01(raw * gain * (1 + frequency * tilt * 1.8))
    state.levels[x] = state.levels[x] * retain + target * (1 - retain)

    if (state.levels[x] >= state.peaks[x]) {
      state.peaks[x] = state.levels[x]
      state.peakVelocity[x] = 0
      state.holdUntil[x] = t + peakHold
    } else if (t >= state.holdUntil[x]) {
      state.peakVelocity[x] += peakGravity * dt
      state.peaks[x] = Math.max(state.levels[x], state.peaks[x] - state.peakVelocity[x] * dt)
    }
  }

  if (params.style === 'Waterfall') {
    const speed = Math.max(1, Math.min(30, params.waterfallSpeed))
    const steps = Math.min(H, Math.floor((t - state.lastWaterfallT) * speed))
    if (steps > 0) {
      state.lastWaterfallT += steps / speed
      for (let step = 0; step < steps; step++) {
        for (let y = 0; y < H - 1; y++) for (let x = 0; x < W; x++) {
          const src = state.waterfall[y + 1][x]
          const dst = state.waterfall[y][x]
          dst.r = src.r; dst.g = src.g; dst.b = src.b
        }
        for (let x = 0; x < W; x++) {
          const level = clamp01(state.levels[x])
          const color = scaleRgb(samplePaletteClamped(palette, 0.14 + level * 0.82), level < 0.02 ? 0 : 0.25 + level * 0.75)
          const dst = state.waterfall[H - 1][x]
          dst.r = color.r; dst.g = color.g; dst.b = color.b
        }
      }
    }
    return state.waterfall
  }

  const frame = blankFrame(W, H)
  const paintPeak = (x: number, y: number, value: number) => {
    if (value < 0.015 || x < 0 || x >= W || y < 0 || y >= H) return
    frame[y][x] = scaleRgb(samplePaletteClamped(palette, 0.14 + value * 0.82), 1.15)
  }

  if (params.style === 'Orbit') {
    const cx = (W - 1) * 0.5
    const cy = (H - 1) * 0.5
    const minDim = Math.max(2, Math.min(W, H))
    const inner = 0.15
    const extent = 0.32
    const pixelRadius = 0.72 / minDim
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - cx) / minDim
      const dy = (y - cy) / minDim
      const radius = Math.hypot(dx, dy)
      const angle = (Math.atan2(dy, dx) + Math.PI * 2.5) % (Math.PI * 2) / (Math.PI * 2)
      const column = Math.min(W - 1, Math.floor(angle * W))
      const level = state.levels[column]
      const outer = inner + level * extent
      const peakRadius = inner + state.peaks[column] * extent
      if (Math.abs(radius - peakRadius) <= pixelRadius && state.peaks[column] > 0.015) {
        frame[y][x] = scaleRgb(samplePalette(palette, angle), 1.15)
      } else if (radius >= inner && radius <= outer) {
        frame[y][x] = scaleRgb(samplePalette(palette, angle), 0.34 + level * 0.66)
      }
    }
    return frame
  }

  if (params.style === 'Centre Mirror') {
    const upperCentre = Math.floor((H - 1) / 2)
    const lowerCentre = Math.ceil((H - 1) / 2)
    const reach = Math.max(1, Math.floor(H / 2))
    for (let x = 0; x < W; x++) {
      const level = state.levels[x]
      const length = Math.round(level * reach)
      for (let row = 0; row < length; row++) {
        const amount = reach <= 1 ? 1 : row / (reach - 1)
        const color = scaleRgb(samplePaletteClamped(palette, 0.14 + amount * 0.82), 0.4 + amount * 0.6)
        if (upperCentre - row >= 0) frame[upperCentre - row][x] = color
        if (lowerCentre + row < H) frame[lowerCentre + row][x] = { ...color }
      }
      const peakOffset = Math.round(state.peaks[x] * reach)
      paintPeak(x, upperCentre - peakOffset, state.peaks[x])
      paintPeak(x, lowerCentre + peakOffset, state.peaks[x])
    }
    return frame
  }

  for (let x = 0; x < W; x++) {
    const level = state.levels[x]
    const barHeight = Math.round(level * H)
    for (let row = 0; row < barHeight; row++) {
      const y = H - 1 - row
      const amount = H <= 1 ? 1 : row / (H - 1)
      const brightness = params.style === 'Ribbon'
        ? (row === barHeight - 1 ? 1 : 0.18 + amount * 0.42)
        : 0.34 + amount * 0.66
      frame[y][x] = scaleRgb(samplePaletteClamped(palette, 0.14 + amount * 0.82), brightness)
    }
    const peakY = H - 1 - Math.round(state.peaks[x] * (H - 1))
    paintPeak(x, peakY, state.peaks[x])
  }
  return frame
}

function evalBassPulse(bass: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const level = clamp01(bass)
  const v = Math.pow(level, 0.5)
  // Bass level sweeps across the palette; brightness rises with it too.
  const lit = scaleRgb(samplePaletteClamped(palette, level), v)
  return solidFrame(lit, W, H)
}

function evalBassRings(key: string, bass: number, intensity: number, speed: number, palette: Palette, t: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const level = Math.max(0, Math.min(1, bass))
  const strength = Math.max(0, Math.min(1, intensity))
  const cx = W / 2
  const cy = H / 2
  const maxD = Math.max(1e-6, Math.hypot(cx, cy))
  const motion = Math.max(0, Math.min(2, speed)) * (0.75 + level * 1.75 * strength)
  const phase = speedPhase(key, t, 1.2 + motion * 4.8)
  const ringCount = 4 + level * 8 * strength
  const floor = 0.04 + level * 0.1 * strength
  const gain = 0.16 + level * 0.84 * strength
  // The sketch's integer kernel (shared/integerPatterns.ts): concentric
  // palette rings by distance from centre, brightness by the wave.
  const frame = ringsFrame(maxD, ringCount, phase, floor, gain)
  return buildFrame(W, H, (x, y) => {
      const { index, bri } = ringsPixel(x, y, W, H, frame)
      const c = samplePalette(palette, index / 256)
      return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
    })
}

function evalMidrangeWaves(key: string, mids: number, intensity: number, speed: number, t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const midsAmt = Math.min(1, Math.max(0, mids))
  const strength = Math.min(1, Math.max(0, intensity))
  const motion = speed * (1 + midsAmt * 1.5 * strength)
  const phase = speedPhase(key, t, motion)
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = wavesFrame(phase, 0.7 + midsAmt * 1.8 * strength, Math.min(1, 0.1 + Math.pow(midsAmt, 0.65) * 1.25 * strength))
  return buildFrame(W, H, (x, y) => {
      const { index, bri } = wavesPixel(x, y, frame)
      const c = samplePaletteClamped(palette, index / 256)
      return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
    })
}

function evalMidrangeBloom(key: string, mids: number, intensity: number, speed: number, t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const level = Math.max(0, Math.min(1, mids))
  const strength = Math.max(0, Math.min(1, intensity))
  const motion = Math.max(0, Math.min(2, speed)) * (0.8 + level * 2.2 * strength)
  const phase = speedPhase(key, t, motion)
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = bloomFrame(W, H, phase, level, strength)
  return buildFrame(W, H, (x, y) => {
      const { index, bri } = bloomPixel(x, y, W, H, frame)
      const c = samplePalette(palette, index / 256)
      return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
    })
}

function evalTrebleSparks(nodeId: string, treble: number, density: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const level = Math.max(0, Math.min(1, treble))
  const amount = Math.max(0, Math.min(1, density))
  let state = sparkState.get(nodeId)
  if (!state || state.w !== W || state.h !== H) {
    // Persistent buffer, mutated in place each pass — never pool-allocated.
    state = { frame: rawBlankFrame(W, H), w: W, h: H }
    sparkState.set(nodeId, state)
  }

  const frame = state.frame
  // Quiet treble lets the sparks linger (keeps ~0.74 a frame); loud treble
  // keeps ~0.58 so a busy hi-hat stays crisp. FastLED's fadeToBlackBy byte,
  // as the firmware applies it, so a dim spark also reaches black.
  fadeFrameToBlackBy(frame, trebleSparksFadeBy(level))

  const spawnChance = 0.2 + level * 0.8
  let spawnCount = Math.round(W * H * amount * (0.03 + level * 0.12))
  if (spawnCount < 1 && amount * level > 0.05) spawnCount = 1

  const addSpark = (x: number, y: number, spark: RGB, strength: number) => {
    if (x < 0 || x >= W || y < 0 || y >= H || strength <= 0) return
    const px = frame[y][x]
    const sum = addRgb(px, scaleRgb(spark, strength))
    px.r = sum.r; px.g = sum.g; px.b = sum.b
  }

  for (let i = 0; i < spawnCount; i++) {
    if (Math.random() > spawnChance) continue
    const x = Math.floor(Math.random() * W)
    const y = Math.floor(Math.random() * H)
    const flash = 0.55 + Math.random() * 0.45
    // Each spark draws a random point of the palette, then flashes toward white.
    const whiteHot = mixRgb(samplePalette(palette, Math.random()), { r: 255, g: 255, b: 255 }, 0.35 + level * 0.35)
    const spark = scaleRgb(whiteHot, (0.7 + level * 0.6) * flash)
    addSpark(x, y, spark, 1)
    addSpark(x - 1, y, spark, 0.42)
    addSpark(x + 1, y, spark, 0.42)
    addSpark(x, y - 1, spark, 0.42)
    addSpark(x, y + 1, spark, 0.42)
    addSpark(x - 1, y - 1, spark, 0.16)
    addSpark(x + 1, y - 1, spark, 0.16)
    addSpark(x - 1, y + 1, spark, 0.16)
    addSpark(x + 1, y + 1, spark, 0.16)
  }

  // `frame` IS the persistent state buffer (mutated in place above);
  // downstream consumers never mutate their inputs, so return it directly.
  return frame
}

function evalTreblePrism(key: string, treble: number, intensity: number, speed: number, palette: Palette, t: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const level = Math.max(0, Math.min(1, treble))
  const strength = Math.max(0, Math.min(1, intensity))
  const motion = Math.max(0, Math.min(2, speed)) * (1.2 + level * 3.2 * strength)
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = prismFrame(speedPhase(key, t, motion), level, strength)
  return buildFrame(W, H, (x, y) => {
      const v = prismPixel(x, y, frame)
      // Diagonal position spreads the palette across the shards, like a prism.
      const c = samplePalette(palette, Math.floor((x + y) * 255 / (W + H)) / 256)
      return { r: scale8(c.r, v), g: scale8(c.g, v), b: scale8(c.b, v) }
    })
}

function evalAudioCascade(key: string, bass: number, mids: number, treble: number, intensity: number, speed: number, t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const b = Math.max(0, Math.min(1, bass))
  const m = Math.max(0, Math.min(1, mids))
  const tr = Math.max(0, Math.min(1, treble))
  const strength = Math.max(0, Math.min(1, intensity))
  const motion = Math.max(0, Math.min(2, speed)) * (0.8 + (b + m + tr) * 1.4 * strength)
  const ribbonPhase = speedPhase(key, t, motion * (2 + m * 3 * strength), 'ribbon')
  const sweepPhase = speedPhase(key, t, motion * (1.4 + b * 2.2 * strength), 'sweep')
  const shimmerPhase = speedPhase(key, t, motion * (4 + tr * 8 * strength), 'shimmer')
  const palettePhase = speedPhase(key, t, motion, 'palette')
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = cascadeFrame(W, H, b, m, tr, strength, ribbonPhase, sweepPhase, shimmerPhase, palettePhase)
  return buildFrame(W, H, (x, y) => {
      const { index, bri } = cascadePixel(x, y, frame)
      const c = samplePalette(palette, index / 256)
      return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
    })
}

// Attack ramps the flash level to 1 over `attack` seconds instead of snapping
// immediately (attack = 0, the default, flashes at once); once at peak, decay
// keeps its share of the level every 60th of a second, so the flash lasts as
// long at any frame rate. Only a rising Beat edge fires: a level held true for
// several frames (a Kick envelope, a Vibe spike) is one flash, not a strobe.
export const BEAT_FLASH_ATTACK_MAX_SEC = 1.5
export const BEAT_FLASH_MODES = ['lighten', 'add', 'replace'] as const
export type BeatFlashMode = typeof BEAT_FLASH_MODES[number]

export function beatFlashMode(value: unknown): BeatFlashMode {
  return (BEAT_FLASH_MODES as readonly unknown[]).includes(value) ? value as BeatFlashMode : 'lighten'
}

/** Whether the flash colour sweeps a palette: a wired palette, or Color set to Palette. */
export function beatFlashUsesPalette(props: Record<string, unknown>, paletteWired: boolean): boolean {
  return paletteWired || props.colorSource === 'palette'
}

/** Dance Flash colours its silhouette from the palette like Beat Flash: a
 *  wired palette, or Color set to Palette; Solid (the default) is R, G, B. */
export const danceFlashUsesPalette = beatFlashUsesPalette

/**
 * Ember Pulse's Color: Heat (the default) is FastLED's HeatColor ramp, the
 * look it has always had; Palette, or a wired palette, reads the heat byte
 * through the palette as an amount, so the hottest pixel takes its last colour.
 */
export const EMBER_COLOR_SOURCES = ['heat', 'palette'] as const
export function emberUsesPalette(props: Record<string, unknown>, paletteWired: boolean): boolean {
  return paletteWired || props.colorSource === 'palette'
}

/**
 * Gravity Well's Color: Palette (the default for a new node) colours the
 * rings by their distance from the well; Solid is R, G, B. A wired palette
 * always colours, and a wired Color port wins over both. A node saved
 * without the key reads the library default, as the canvas shows it; every
 * bundled use names Solid.
 */
export function gravityWellUsesPalette(props: Record<string, unknown>, paletteWired: boolean): boolean {
  return paletteWired || (props.colorSource ?? 'palette') === 'palette'
}

function updateBeatFlashLevel(key: string, beat: boolean, attack: number, decay: number, now: number): number {
  const state = flashLevel.get(key) ?? { level: 0, rising: false, prevBeat: false, lastT: undefined }
  const dt = envelopeDt(state.lastT, now)
  const attackSec = Math.max(0, attack) * BEAT_FLASH_ATTACK_MAX_SEC
  if (beat && !state.prevBeat) state.rising = true
  if (state.rising) {
    state.level = attackSec > 0 ? Math.min(1, state.level + dt / attackSec) : 1
    if (state.level >= 1) state.rising = false
  } else {
    state.level *= keepOver(decay, dt)
  }
  state.prevBeat = beat
  state.lastT = now
  flashLevel.set(key, state)
  return state.level
}

// Blend a beat-triggered flash of `color` onto `base` at `level` (0–1), with
// the sketch's byte arithmetic: Lighten lifts each channel toward the flash
// colour and never darkens one already brighter, Add sums and clips, and
// Replace shows only the flash colour while it is lit.
function blendBeatFlash(
  base: Frame | null, level: number, color: RGB, intensity: number,
  mode: BeatFlashMode, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const src = base ?? blankFrame(W, H)
  if (level < 0.003) return src

  const effective = Math.max(0, level * intensity)
  const scaled = (channel: number) => Math.trunc(Math.max(0, Math.min(255, channel * effective)))
  const lighten = (px: number, channel: number) => Math.min(255, px + Math.trunc(Math.max(0, Math.min(255, (channel - px) * effective))))
  const { r: cr, g: cg, b: cb } = color
  return src.map(row =>
    row.map(px => {
      if (mode === 'replace') return { r: scaled(cr), g: scaled(cg), b: scaled(cb) }
      if (mode === 'add') {
        return { r: Math.min(255, px.r + scaled(cr)), g: Math.min(255, px.g + scaled(cg)), b: Math.min(255, px.b + scaled(cb)) }
      }
      return { r: lighten(px.r, cr), g: lighten(px.g, cg), b: lighten(px.b, cb) }
    })
  )
}

// ── New audio-reactive patterns ───────────────────────────────────────────

// Expanding shockwave rings triggered by kick (big/slow) and snare (small/fast),
// textured with hihat grain — a Particles-pool-style capped spawn array.
function evalKickShock(
  key: string, kick: number, snare: number, hihat: number, energy: number, speed: number,
  t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
  count = 8, decay = 1, thickness = 1, spawnSpread = 0, blendMode: 'add' | 'max' = 'add',
  tiles = 1,
): Frame {
  const CAP = Math.max(1, Math.round(count))
  let state = kickShockState.get(key)
  if (!state || state.rings.length !== CAP) {
    state = { rings: new Array(CAP).fill(null), next: 0, prevKick: false, prevSnare: false }
    kickShockState.set(key, state)
  }
  const tileCount = Math.max(1, Math.min(8, Math.round(tiles)))
  const tileW = W / tileCount, tileH = H / tileCount
  const cx = (tileW - 1) / 2, cy = (tileH - 1) / 2
  const spread = clamp01(spawnSpread)
  // spread=0 (the default) always spawns at the shared centre — identical to
  // the old fixed-origin shockwave; spread=1 spawns anywhere on the matrix.
  const spawnAt = () => ({ x: cx + (Math.random() * tileW - cx) * spread, y: cy + (Math.random() * tileH - cy) * spread })
  const kickHit = kick > 0.5, snareHit = snare > 0.5
  if (kickHit && !state.prevKick) { const o = spawnAt(); state.rings[state.next] = { born: t, kind: 0, ...o }; state.next = (state.next + 1) % CAP }
  if (snareHit && !state.prevSnare) { const o = spawnAt(); state.rings[state.next] = { born: t, kind: 1, ...o }; state.next = (state.next + 1) % CAP }
  state.prevKick = kickHit; state.prevSnare = snareHit
  dropUnborn(state.rings, t)

  const strength = clamp01(energy)
  const spd = Math.max(0.2, speed)
  const lifeMult = Math.max(0.05, decay), bandMult = Math.max(0.05, thickness)
  // Divide speed by lifeMult (and multiply life by it) so the ring's total
  // travel distance (speed*life) stays constant regardless of decay — decay
  // then reads as "lingers longer" rather than merely "the age>life cutoff
  // fires later," which alone wouldn't matter since the front would have
  // already expanded past the visible matrix either way.
  const speedK = (0.35 + strength * 0.5) * spd / lifeMult, speedS = speedK * 1.8
  const lifeK = 1.9 * lifeMult, lifeS = 1.0 * lifeMult, bandK = 0.10 * bandMult, bandS = 0.055 * bandMult
  const maxD = Math.max(1e-6, Math.hypot(cx, cy))
  const hihatAmt = clamp01(hihat)
  const additive = blendMode !== 'max'
  const phase = speedPhase(key, t, speed)

  // The sketch's integer kernel (shared/integerPatterns.ts). The same
  // shockwave field repeats in every grid cell; the jitter and palette sweep
  // stay centred on the tile, whichever ring is where.
  const live = []
  for (const ring of state.rings) {
    if (!ring) continue
    const age = t - ring.born, isKick = ring.kind === 0
    const life = isKick ? lifeK : lifeS
    if (age < 0 || age > life) continue
    live.push({ x: ring.x, y: ring.y, age, speed: isKick ? speedK : speedS, band: isKick ? bandK : bandS, life })
  }
  const frame = shockFrame(tileCount, cx, cy, maxD, strength, hihatAmt, phase, additive, live)
  return buildFrame(W, H, (x, y) => {
    const { index, bri } = shockPixel(x, y, W, H, frame)
    const c = samplePalette(palette, index / 256)
    return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
  })
}

// Vertical aurora-borealis curtains shaped by vocal presence; dims toward black
// on silence.
function evalVocalAurora(
  key: string, vocals: number, energy: number, silence: boolean, speed: number, t: number,
  palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const rawLevel = clamp01(vocals)
  const level = rawLevel * (
    VOCAL_AURORA_MIN_INPUT_GAIN
    + rawLevel * (VOCAL_AURORA_MAX_INPUT_GAIN - VOCAL_AURORA_MIN_INPUT_GAIN)
  )
  const strength = clamp01(energy)
  const gate = silence ? 0 : 1
  const drift = advanceDrift(key, t, driftRate(DRIFT_RATES.vocalAurora, speed, level)).a
  // The sketch's integer kernel (shared/integerPatterns.ts): band sines once a row.
  const brightness = Math.trunc(Math.min(1, (0.12 + strength * 0.35 + level * 0.65) * gate) * 255)
  const rows = Array.from({ length: H }, (_, y) => auroraRow(y, H, drift, level))
  return buildFrame(W, H, (x, y) => {
    const row = rows[y], v = auroraPixel(x, W, row, brightness)
    const c = samplePalette(palette, row.index / 256)
    return { r: scale8(c.r, v), g: scale8(c.g, v), b: scale8(c.b, v) }
  })
}

// Wedge-mirrored plasma that punches wider and spins harder on each rising
// beat edge; the punch keeps 0.85 of itself every 60th of a second.
function evalBeatKaleidoscope(
  key: string, beat: boolean, hue: number, energy: number, speed: number, t: number,
  palette: Palette, W = DEFAULT_W, H = DEFAULT_H, now = t,
): Frame {
  const held = kaleidoPunch.get(key)
  const punch = beat && !held?.prevBeat ? 1 : (held?.level ?? 0) * keepOver(0.85, envelopeDt(held?.lastT, now))
  kaleidoPunch.set(key, { level: punch, prevBeat: beat, lastT: now })

  const strength = clamp01(energy)
  const wedges = 6 + Math.round(punch * 6)
  const rot = advanceDrift(key, t, driftRate(DRIFT_RATES.beatKaleidoscope, speed, strength)).a + punch * 0.8
  const phase = speedPhase(key, t, speed)
  const cx = (W - 1) / 2, cy = (H - 1) / 2
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = kaleidoFrame(Math.max(1e-6, Math.hypot(cx, cy)), rot, wedges, punch, phase, strength, hue)
  return buildFrame(W, H, (x, y) => {
    const { index, bri } = kaleidoPixel(x, y, W, H, frame)
    const c = samplePalette(palette, index / 256)
    return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
  })
}

// Tiled mosaic grid — bass/mids/treble sweep diagonally across the cells.
function evalSpectraMosaic(
  key: string, bass: number, mids: number, treble: number, energy: number, speed: number, tiles: number,
  t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const n = Math.max(2, Math.min(8, Math.round(tiles)))
  const strength = clamp01(energy)
  const sweep = advanceDrift(key, t, driftRate(DRIFT_RATES.spectraMosaic, speed, strength)).a
  const scroll = speedPhase(key, t, speed)
  // One colour a cell, worked out once a frame like the sketch.
  const cells: RGB[] = []
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const diag = (cx + cy) / (2 * Math.max(1, n - 1))
    const mix = bass * (1 - diag) + mids * 0.5 + treble * diag
    const shimmer = Math.sin(cx * 0.6 + cy * 0.9 + sweep) * 0.5 + 0.5
    // A negative band (a wired -5) dims the cell to black and no further.
    const v = Math.trunc(clamp01(0.15 + mix * 0.6 * strength + shimmer * 0.25) * 255)
    const c = samplePalette(palette, Math.trunc(((((diag * 0.6 + mix * 0.3 + scroll * 0.04) % 1) + 1) % 1) * 256) / 256)
    cells.push({ r: scale8(c.r, v), g: scale8(c.g, v), b: scale8(c.b, v) })
  }
  return buildFrame(W, H, (x, y) => ({ ...cells[mosaicCell(y, n, H) * n + mosaicCell(x, n, W)] }))
}

// Three-tier metaball blobs — kick (large/slow), snare (medium/sharp), and
// hihat (tiny/fast) each spawn their own tier.
function evalPercussionBlobs(
  key: string, kick: number, snare: number, hihat: number, t: number,
  palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
  count = 12, size = 1, decay = 1, spawnSpread = 1, blendMode: 'add' | 'max' = 'add',
): Frame {
  const CAP = Math.max(1, Math.round(count))
  let state = percussionBlobsState.get(key)
  if (!state || state.blobs.length !== CAP) {
    state = { blobs: new Array(CAP).fill(null), next: 0, prevKick: false, prevSnare: false, prevHihat: false }
    percussionBlobsState.set(key, state)
  }
  const kickHit = kick > 0.5, snareHit = snare > 0.5, hihatHit = hihat > 0.55
  const cx = W / 2, cy = H / 2
  const spread = clamp01(spawnSpread)
  // spread=1 (the default) reproduces the old fully-random spawn exactly
  // (cx + (rand*W - cx)*1 === rand*W); lower values pull spawns toward centre.
  const spawn = (kind: 0 | 1 | 2) => {
    state.blobs[state.next] = {
      x: cx + (Math.random() * W - cx) * spread,
      y: cy + (Math.random() * H - cy) * spread,
      born: t, kind,
    }
    state.next = (state.next + 1) % CAP
  }
  if (kickHit && !state.prevKick) spawn(0)
  if (snareHit && !state.prevSnare) spawn(1)
  if (hihatHit && !state.prevHihat) spawn(2)
  state.prevKick = kickHit; state.prevSnare = snareHit; state.prevHihat = hihatHit
  dropUnborn(state.blobs, t)

  const sizeMult = Math.max(0.1, size), lifeMult = Math.max(0.05, decay)
  const PARAMS = {
    0: { r: 0.34 * sizeMult, life: 1.4 * lifeMult },
    1: { r: 0.20 * sizeMult, life: 0.7 * lifeMult },
    2: { r: 0.10 * sizeMult, life: 0.35 * lifeMult },
  } as const
  const minDim = Math.min(W, H)
  const additive = blendMode !== 'max'

  return buildFrame(W, H, (x, y) => {
    let field = 0
    for (const blob of state.blobs) {
      if (!blob) continue
      const age = t - blob.born
      const p = PARAMS[blob.kind]
      if (age < 0 || age > p.life) continue
      const lifeT = age / p.life
      const radius = p.r * minDim * (0.4 + 0.6 * Math.min(1, lifeT * 2))
      const decayF = 1 - lifeT
      const dx = x - blob.x, dy = y - blob.y
      const contribution = decayF * (radius * radius) / (dx * dx + dy * dy + radius * radius * 0.15)
      field = additive ? field + contribution : Math.max(field, contribution)
    }
    const v = Math.min(1, field / (field + 1.1))
    const c = samplePaletteClamped(palette, Math.min(1, field * 0.4))
    return { r: Math.round(c.r * v), g: Math.round(c.g * v), b: Math.round(c.b * v) }
  })
}

// Bottom-up column fire (the shared black-body heatColor() ramp) — bass/mids/
// treble shape which columns run hot, with a beat-triggered ember burst.
function evalEmberPulse(
  key: string, bass: number, mids: number, treble: number, beat: boolean, energy: number,
  speed: number, t: number, W = DEFAULT_W, H = DEFAULT_H, now = t, palette: Palette | null = null,
): Frame {
  // A rising beat edge adds a burst; it keeps 0.9 of itself every 60th of a second.
  const held = emberBurst.get(key)
  const burst = beat && !held?.prevBeat
    ? Math.min(1, (held?.level ?? 0) + 0.6)
    : (held?.level ?? 0) * keepOver(0.9, envelopeDt(held?.lastT, now))
  emberBurst.set(key, { level: burst, prevBeat: beat, lastT: now })

  const strength = clamp01(energy)
  const flicker = speedPhase(key, t, speed) * 3.0

  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = emberFrame(W, H, bass, mids, treble, strength, flicker, burst)
  // Heat colours through HeatColor, or through a palette as an amount
  // (LINEARBLEND_NOWRAP in the sketch), so the hottest pixel is its last colour.
  if (palette) return buildFrame(W, H, (x, y) => samplePaletteClamped(palette, emberPixel(x, y, H, frame) / 255))
  return buildFrame(W, H, (x, y) => heatColor(emberPixel(x, y, H, frame)))
}

// Radial bloom whose sample coordinates are pushed through noise turbulence
// before evaluating the bloom — treble drives fine/fast jitter, mids the
// slow/large-scale drift.
function evalTurbulentBloom(
  key: string, bass: number, mids: number, treble: number, energy: number, speed: number, t: number,
  palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const strength = clamp01(energy)
  const trebleAmp = 0.15 + treble * 0.6, midsAmp = 0.3 + mids * 0.9
  // FastLED's per-band normalization spends a lot of time in the upper half
  // of the 0..1 range.  Keep that useful headroom instead of clipping every
  // bass value above ~0.56 to the same brightness.
  const bassPulse = 0.5 + Math.sqrt(clamp01(bass)) * 0.5
  const phases = advanceDrift(key, t, driftRate(DRIFT_RATES.turbulentBloomFast, speed, treble), driftRate(DRIFT_RATES.turbulentBloomSlow, speed, mids))
  const tFast = phases.a, tSlow = phases.b
  const phase = speedPhase(key, t, speed)

  // The sketch's integer kernel (shared/integerPatterns.ts), on FastLED's
  // inoise8 like the sketch, where the preview used to sample simplex noise.
  const frame = turbulentFrame(W, H, tFast, tSlow, trebleAmp, midsAmp, phase, Math.min(1, (0.2 + 0.8 * strength) * bassPulse))
  return buildFrame(W, H, (x, y) => {
    const { index, bri } = turbulentPixel(x, y, W, H, frame)
    const c = samplePalette(palette, index / 256)
    return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
  })
}

// Gravitational-lensing rings around a drifting well — rings bunch up near the
// well instead of BassRings' evenly-spaced sine rings.
function evalGravityWell(
  key: string, bass: number, energy: number, speed: number, color: RGB, t: number,
  W = DEFAULT_W, H = DEFAULT_H, palette: Palette | null = null,
): Frame {
  const level = clamp01(bass), strength = clamp01(energy)
  const cx0 = (W - 1) / 2, cy0 = (H - 1) / 2
  const orbitR = Math.min(W, H) * 0.12 * (0.5 + strength * 0.5)
  const orbit = speedPhase(key, t, speed, 'orbit')
  const wellX = cx0 + Math.cos(orbit * 0.25) * orbitR
  const wellY = cy0 + Math.sin(orbit * 0.35) * orbitR
  const maxD = Math.max(1e-6, Math.hypot(cx0, cy0))
  const k = 5 + level * 10 * strength
  const phase = speedPhase(key, t, 1.0 + speed * 2.2, 'wave')

  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = wellFrame(wellX, wellY, maxD, k, phase, 0.03 + level * 0.08 * strength, 0.15 + level * 0.85 * strength)
  return buildFrame(W, H, (x, y) => {
    const v = wellPixel(x, y, frame)
    // Palette: colour by distance from the well, as Bass Rings does from the centre.
    const c = palette ? samplePaletteClamped(palette, wellIndex(x, y, frame) / 256) : color
    return { r: scale8(c.r, v), g: scale8(c.g, v), b: scale8(c.b, v) }
  })
}

// A pool of expanding, fading ripples — one born on each trigger rising edge,
// max-combined so overlapping ripples don't blow out.
function evalRainRipples(
  key: string, trigger: boolean, energy: number, speed: number, t: number,
  palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
  count = 8, decay = 1, thickness = 1, spawnSpread = 1, blendMode: 'add' | 'max' = 'max',
): Frame {
  const CAP = Math.max(1, Math.round(count))
  let state = rainRipplesState.get(key)
  if (!state || state.ripples.length !== CAP) {
    state = { ripples: new Array(CAP).fill(null), next: 0, prevTrig: false }
    rainRipplesState.set(key, state)
  }
  const cx = W / 2, cy = H / 2
  const spread = clamp01(spawnSpread)
  if (trigger && !state.prevTrig) {
    // spread=1 (the default) reproduces the old fully-random spawn exactly.
    state.ripples[state.next] = {
      x: cx + (Math.random() * W - cx) * spread,
      y: cy + (Math.random() * H - cy) * spread,
      born: t,
    }
    state.next = (state.next + 1) % CAP
  }
  state.prevTrig = trigger
  dropUnborn(state.ripples, t)

  const strength = clamp01(energy)
  const spd = Math.max(0.2, speed)
  const lifeMult = Math.max(0.05, decay), bandMult = Math.max(0.05, thickness)
  const life = (1.6 / spd) * lifeMult
  const speedPx = Math.max(W, H) * 0.9 / life
  const band = (0.9 + (1 - strength) * 0.6) * bandMult
  const additive = blendMode === 'add'
  const phase = speedPhase(key, t, speed)

  return buildFrame(W, H, (x, y) => {
    let v = 0
    for (const ripple of state.ripples) {
      if (!ripple) continue
      const age = t - ripple.born
      if (age < 0 || age > life) continue
      const dist = Math.hypot(x - ripple.x, y - ripple.y)
      const ring = Math.exp(-((dist - age * speedPx) ** 2) / (2 * band * band))
      const contribution = ring * (1 - age / life)
      v = additive ? v + contribution : Math.max(v, contribution)
    }
    v = Math.min(1, v * (0.6 + strength * 0.6))
    const c = samplePalette(palette, v * 0.5 + phase * 0.02)
    return { r: Math.round(c.r * v), g: Math.round(c.g * v), b: Math.round(c.b * v) }
  })
}

// Oriented Gabor-noise shards (same sparse-hash convolution as GaborNoise) that
// snap to a new pseudo-random orientation on every hihat rising edge.
function evalPrismStorm(
  key: string, treble: number, mids: number, hihat: number, energy: number, speed: number,
  t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  let held = prismOrientation.get(key)
  if (!held) { held = { v: Math.random() * 360, prev: false }; prismOrientation.set(key, held) }
  const above = hihat > 0.55
  if (above && !held.prev) held.v = Math.random() * 360
  held.prev = above

  const strength = clamp01(energy)
  const drift = advanceDrift(key, t, driftRate(DRIFT_RATES.prismStorm, speed, mids)).a
  const omega = ((held.v + drift) * Math.PI) / 180
  // The sketch's integer kernel (shared/integerPatterns.ts).
  const frame = stormFrame(omega, 0.8 + treble * 2.5, 0.5 + mids * 0.4, speedPhase(key, t, speed), strength, mids)
  return buildFrame(W, H, (x, y) => {
    const { index, bri } = stormPixel(x, y, frame)
    const c = samplePalette(palette, index / 256)
    return { r: scale8(c.r, bri), g: scale8(c.g, bri), b: scale8(c.b, bri) }
  })
}

// Color Trails is adapted from prototype work by Stefan Petrick, creator of
// AnimARTrix: https://github.com/StefanPetrick/animartrix
interface ColorTrailsParams {
  injectionMode: string
  flowMode: string
  xSpeed: number
  xStrength: number
  xScale: number
  ySpeed: number
  yStrength: number
  yScale: number
  displacement: number
  endpointSpeed: number
  colorSpeed: number
  /** Half-life in seconds (colorTrails.ts). */
  trailLength: number
  bass: number
  mids: number
  treble: number
  beat: boolean
  seed: number
}

// Seedable 1D gradient noise with Perlin's C² smootherstep. The integer hash
// replaces a per-instance 512-byte permutation table while keeping the same
// two-gradient/one-lerp construction; cppGenerator emits this exact hash.
function colorTrailsNoise1(x: number, seed: number): number {
  const hash = (lattice: number) => {
    let h = ((lattice >>> 0) ^ (seed >>> 0)) >>> 0
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0
    return (h ^ (h >>> 16)) >>> 0
  }
  const xi = Math.floor(x)
  const xf = x - xi
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
  const a = (hash(xi) & 1) === 0 ? xf : -xf
  const d = xf - 1
  const b = (hash(xi + 1) & 1) === 0 ? d : -d
  return a + (b - a) * u
}

// Hash-based 2D Perlin variant used by the source's morphing flow mode. Keeping
// time on its own axis makes each profile evolve rather than merely translate.
function colorTrailsNoise2(x: number, y: number, seed: number): number {
  const hash = (latticeX: number, latticeY: number) => {
    const q = (Math.imul(latticeX, 0x8da6b343) ^ Math.imul(latticeY, 0xd8163841)) >>> 0
    let h = (q ^ (seed >>> 0)) >>> 0
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0
    return (h ^ (h >>> 16)) >>> 0
  }
  const grad = (h: number, dx: number, dy: number) => {
    switch (h & 7) {
      case 0: return dx + dy
      case 1: return -dx + dy
      case 2: return dx - dy
      case 3: return -dx - dy
      case 4: return dx
      case 5: return -dx
      case 6: return dy
      default: return -dy
    }
  }
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = x - xi, yf = y - yi
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
  const x0 = grad(hash(xi, yi), xf, yf) + (grad(hash(xi + 1, yi), xf - 1, yf) - grad(hash(xi, yi), xf, yf)) * u
  const x1 = grad(hash(xi, yi + 1), xf, yf - 1) + (grad(hash(xi + 1, yi + 1), xf - 1, yf - 1) - grad(hash(xi, yi + 1), xf, yf - 1)) * u
  return x0 + (x1 - x0) * v
}

function evalColorTrails(
  key: string,
  p: ColorTrailsParams,
  t: number,
  palette: Palette,
  W = DEFAULT_W,
  H = DEFAULT_H,
): Frame {
  let s = colorTrailsState.get(key)
  if (!s || s.w !== W || s.h !== H || s.seed !== p.seed) {
    s = {
      frame: rawBlankFrame(W, H),
      tmp: rawBlankFrame(W, H),
      w: W,
      h: H,
      seed: p.seed,
      lastT: -1,
      beatPulse: 0,
    }
    colorTrailsState.set(key, s)
  }

  // The source prototype is calibrated at 60 fps. Scale feedback, injection,
  // and displacement by elapsed frame-equivalents so firmware loop rate and a
  // temporarily slow browser preview do not change the character of the flow.
  // Each final advection shift is still capped to one pixel per rendered frame:
  // larger jumps break the continuous, buttery trail blend this effect relies on.
  const dtFrames = s.lastT < 0 ? 1 : Math.max(0, Math.min(4, (t - s.lastT) * 60))
  s.lastT = t
  if (dtFrames <= 0 || W <= 0 || H <= 0) return s.frame

  const bass = clamp01(p.bass)
  const mids = clamp01(p.mids)
  const treble = clamp01(p.treble)
  s.beatPulse = p.beat ? 1 : s.beatPulse * Math.pow(0.78, dtFrames)
  const beatPulse = s.beatPulse
  const endpointSpeed = p.endpointSpeed * (1 + mids * 1.5)
  const colorSpeed = p.colorSpeed * (1 + treble * 2)
  const displacement = Math.max(0, p.displacement) * (1 + bass * 1.5) * dtFrames
  const weightForDt = (weight: number) => {
    const w = clamp01(weight * (1 + beatPulse * 0.65))
    return 1 - Math.pow(1 - w, dtFrames)
  }
  const blend = (px: number, py: number, color: RGB, weight: number) => {
    if (px < 0 || px >= W || py < 0 || py >= H) return
    const w = weightForDt(weight)
    if (w <= 0) return
    const dst = s!.frame[py][px]
    dst.r = Math.round(dst.r * (1 - w) + color.r * w)
    dst.g = Math.round(dst.g * (1 - w) + color.g * w)
    dst.b = Math.round(dst.b * (1 - w) + color.b * w)
  }
  const colorPhase = speedPhase(key, t, colorSpeed, 'color')
  const endpointPhase = speedPhase(key, t, endpointSpeed, 'endpoint')
  const yPhase = speedPhase(key, t, p.ySpeed, 'y')
  const xPhase = speedPhase(key, t, p.xSpeed, 'x')
  const phaseColor = (u: number) => samplePalette(palette, colorPhase + u)

  const injectLine = p.injectionMode !== 'Rainbow Border'
  const injectBorder = p.injectionMode !== 'Moving Line'

  // Inject the moving, palette-swept Lissajous segment using the same 3×
  // oversampled bilinear splat and soft endpoint discs as the Pygame source.
  const cx = (W - 1) * 0.5, cy = (H - 1) * 0.5
  const x1 = cx + (W - 1) * (11.5 / 31) * Math.sin(endpointPhase * 1.13 + 0.20)
  const y1 = cy + (H - 1) * (10.5 / 31) * Math.sin(endpointPhase * 1.71 + 1.30)
  const x2 = cx + (W - 1) * (12.0 / 31) * Math.sin(endpointPhase * 1.89 + 2.20)
  const y2 = cy + (H - 1) * (11.0 / 31) * Math.sin(endpointPhase * 1.37 + 0.70)
  if (injectLine) {
    const dx = x2 - x1, dy = y2 - y1
    const steps = Math.max(1, Math.floor(Math.max(Math.abs(dx), Math.abs(dy)) * 3))
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, x = x1 + dx * u, y = y1 + dy * u
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
      const color = phaseColor(u)
      blend(xi, yi, color, (1 - fx) * (1 - fy))
      blend(xi + 1, yi, color, fx * (1 - fy))
      blend(xi, yi + 1, color, (1 - fx) * fy)
      blend(xi + 1, yi + 1, color, fx * fy)
    }
    const endpointRadius = 0.85 + beatPulse * 0.9
    const drawEndpoint = (ex: number, ey: number, color: RGB) => {
      const minX = Math.max(0, Math.floor(ex - endpointRadius - 1))
      const maxX = Math.min(W - 1, Math.ceil(ex + endpointRadius + 1))
      const minY = Math.max(0, Math.floor(ey - endpointRadius - 1))
      const maxY = Math.min(H - 1, Math.ceil(ey + endpointRadius + 1))
      for (let py = minY; py <= maxY; py++) for (let px = minX; px <= maxX; px++) {
        const dist = Math.hypot(px + 0.5 - ex, py + 0.5 - ey)
        blend(px, py, color, clamp01(endpointRadius + 0.5 - dist))
      }
    }
    drawEndpoint(x1, y1, phaseColor(0))
    drawEndpoint(x2, y2, phaseColor(1))
  }

  // Liquid-frame variant: continuously seed a palette around the perimeter,
  // then let the same capped subpixel advection pull it through the matrix.
  if (injectBorder) {
    const perimeter: Array<[number, number]> = []
    for (let x = 0; x < W; x++) perimeter.push([x, 0])
    for (let y = 1; y < H; y++) perimeter.push([W - 1, y])
    if (H > 1) for (let x = W - 2; x >= 0; x--) perimeter.push([x, H - 1])
    if (W > 1) for (let y = H - 2; y > 0; y--) perimeter.push([0, y])
    const count = Math.max(1, perimeter.length)
    perimeter.forEach(([x, y], i) => blend(x, y, phaseColor(i / count), 1))
  }

  const seedX = p.seed >>> 0
  const seedY = (p.seed + 1295) >>> 0 // default 42 → the source's second seed 1337

  // Pass 1: horizontal subpixel shift per row from the Y profile.
  for (let y = 0; y < H; y++) {
    const spatial = y * 0.23 * p.yScale
    const noise = p.flowMode === 'Morphing 2D'
      ? colorTrailsNoise2(spatial, yPhase, seedY)
      : colorTrailsNoise1(spatial + yPhase, seedY)
    const profile = noise * p.yStrength
    trailRowPass(s.frame, s.tmp, y, trailShift8(Math.max(-1, Math.min(1, profile * displacement))), W)
  }

  // Pass 2: vertical subpixel shift per column from the reversed X profile,
  // then apply the long feedback fade: Trail length is its half-life.
  const fade15 = trailFade15(colorTrailsKeep(p.trailLength, dtFrames))
  for (let x = 0; x < W; x++) {
    const spatial = (W - 1 - x) * 0.23 * p.xScale
    const noise = p.flowMode === 'Morphing 2D'
      ? colorTrailsNoise2(spatial, xPhase, seedX)
      : colorTrailsNoise1(spatial + xPhase, seedX)
    const profile = noise * p.xStrength
    trailColumnPass(s.tmp, s.frame, x, trailShift8(Math.max(-1, Math.min(1, profile * displacement))), fade15, H)
  }
  return s.frame
}

// Audio-reactive flow: a noise field scrolling at a speed set by mids,
// brightness pulsed by bass, hue nudged by treble. FastLED's inoise8 on the
// sketch's own 8.8 coordinates (audioFlowNoiseCoord), so the texture and the
// palette it covers match the device, where the preview used to sample simplex.
/** A noise coordinate in FastLED's 8.8 fixed point, as the sketch's
 *  `(uint16_t)(int32_t)(v*256)` takes it: wrapping, never undefined. */
export function audioFlowNoiseCoord(value: number): number {
  return (Math.trunc(value * 256) >>> 0) & 0xffff
}

function evalAudioFlow(key: string, bass: number, mids: number, treble: number, speed: number, scale: number, t: number, palette: Palette, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const flow = advanceDrift(key, t, driftRate(DRIFT_RATES.audioFlow, speed, mids)).a
  // Random vertical drift: a slow noise wander (random up/down direction) whose
  // reach grows with treble/bass, so the field bobs vertically in time with the
  // music while `flow` scrolls it horizontally.
  const vAmp = 0.2 + treble * 0.7 + bass * 0.3
  const vflow = (inoise8(audioFlowNoiseCoord(speedPhase(key, t, speed, 'vflow') * 4 + 50), 4429) / 128 - 1) * vAmp
  // Preserve the old useful low-level lift, but do not flatten FastLED's
  // normalized bass range above 0.7 into one constant brightness.
  const bright = Math.trunc((0.25 + Math.sqrt(clamp01(bass)) * 0.75) * 255)
  return buildFrame(W, H, (x, y) => {
      const v = inoise8(audioFlowNoiseCoord(x * scale + flow), audioFlowNoiseCoord(y * scale * 0.6 + vflow + 8))
      // (uint8_t)(int): the treble offset wraps round the palette.
      const c = samplePalette(palette, (Math.trunc(v + treble * 80) & 0xff) / 256)
      return { r: scale8(c.r, bright), g: scale8(c.g, bright), b: scale8(c.b, bright) }
    })
}

const EVALUATORS: NodeEvaluators = {
  // Keep in lockstep with the `LevelMeter` emitter: fill, origin distance
  // and the peak marker's hold-then-fall (src/nodes/audioReactive/levelMeter.ts).
  LevelMeter({ num, pal, elapsedT, W, H, stateKey }, id, props) {
    const horizontal = String(props.axis ?? 'horizontal') !== 'vertical'
    const origin = meterOrigin(props.origin)
    const span = Math.max(1, horizontal ? W : H)
    const level = Math.max(0, Math.min(1, num(id, 'level', props, 'level', 0.5)))
    const fill = meterFill(level, span)
    const hold = Math.max(METER_PEAK_HOLD.min, Math.min(METER_PEAK_HOLD.max, Number(props.peakHold ?? METER_PEAK_HOLD.default)))
    const palette = pal(id, 'paletteIn', props, 'palette', 'lava')
    const key = stateKey(id)
    const state = levelMeterPeaks.get(key) ?? { peak: 0, since: elapsedT, lastT: elapsedT }
    const dt = Math.max(0, elapsedT - state.lastT)
    let peak = state.peak, since = state.since
    if (level >= peak) { peak = level; since = elapsedT }
    else if (elapsedT - since > hold) peak = Math.max(level, peak - METER_PEAK_FALL * dt)
    levelMeterPeaks.set(key, { peak, since, lastT: elapsedT })
    const peakCell = hold > 0 ? meterFill(peak, span) - 1 : -1
    const peakColor = samplePaletteClamped(palette, 1)
    return { frame: buildFrame(W, H, (x, y) => {
      const d = meterDistance(origin, horizontal ? x : y, span)
      if (peakCell >= 0 && Math.floor(d) === peakCell) return peakColor
      if (d >= fill) return { r: 0, g: 0, b: 0 }
      return samplePaletteClamped(palette, span > 1 ? d / (span - 1) : 0)
    }) }
  },
  SpectrumVisualizer({ input, num, pal, t, elapsedT, W, H, stateKey }, id, props) {
    const audioValue = input(id, 'audio', null)
    const audio = isAudioSignal(audioValue) ? audioValue : null
    const hasLiveAudio = Boolean(audio && (audio.active || audio.micActive))
    const spectrum = hasLiveAudio
      ? (audio!.previewSpectrum?.length ? audio!.previewSpectrum : audio!.spectrum)
      : useUiStore.getState().testSignal
        ? Array.from({ length: 32 }, (_, i) => {
            const lowBias = 1 - i / 48
            return clamp01((Math.sin(t * (2.1 + i * 0.065) + i * 0.72) * 0.5 + 0.5) * lowBias)
          })
        : []
    const palette = pal(id, 'paletteIn', props, 'palette', 'citrus')
    if (props.style === 'Three Band') {
      // A wired band wins; an unwired one is that third of the spectrum,
      // eased by Smoothing per 60th of a second as the other styles' columns
      // are, so the bars do not jitter frame to frame.
      const bands = Math.max(4, Math.min(32, Math.round(Number(props.bands ?? 16))))
      const sampled = resampleSpectrumBins(spectrum, bands)
      const gain = Math.max(0.25, Math.min(4, num(id, 'gain', props, 'gain', 1.25)))
      const smoothing = Math.max(0, Math.min(0.95, num(id, 'smoothing', props, 'smoothing', 0.58)))
      const key = stateKey(id)
      const held = threeBandLevels.get(key)
      const keep = keepOver(smoothing, envelopeDt(held?.lastT, elapsedT))
      const thirds = spectrumThirdBounds(bands).map(([from, to], i) => {
        const raw = clamp01(sampled.slice(from, to).reduce((sum, v) => sum + v, 0) / (to - from) * gain)
        return held ? held.levels[i] * keep + raw * (1 - keep) : raw
      })
      threeBandLevels.set(key, { levels: thirds, lastT: elapsedT })
      const [bass, mids, treble] = thirds.map((third, i) =>
        num(id, ['bass', 'mids', 'treble'][i], props, ['bass', 'mids', 'treble'][i], third))
      const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
      const speed = num(id, 'speed', props, 'speed', 0.6)
      return { frame: evalThreeBand(stateKey(id), bass, mids, treble, energy, speed, t, palette, Boolean(input(id, 'mirror', props.mirror !== false)), W, H) }
    }
    // Smoothing, peaks and the waterfall are timed on the wall clock, as the
    // sketch's millis() is, so Master Speed never slows or freezes them.
    return { frame: evalSpectrumVisualizer(stateKey(id), spectrum, {
      style: String(props.style ?? 'Bars'),
      // `bands` sizes the band array and stays a property; the rest read
      // wire-then-property, and `evalSpectrumVisualizer` bounds each to
      // the same domain the generator emits.
      bands: Number(props.bands ?? 16),
      gain: num(id, 'gain', props, 'gain', 1.25),
      smoothing: num(id, 'smoothing', props, 'smoothing', 0.58),
      tilt: num(id, 'tilt', props, 'tilt', 0.2),
      peakHold: num(id, 'peakHold', props, 'peakHold', 0.4),
      peakGravity: num(id, 'peakGravity', props, 'peakGravity', 1.8),
      waterfallSpeed: num(id, 'waterfallSpeed', props, 'waterfallSpeed', 10),
    }, elapsedT, palette, W, H) }
  },
  Waveform({ input, num, pal, elapsedT, W, H, stateKey }, id, props) {
    const audioValue = input(id, 'audio', null)
    const audio = isAudioSignal(audioValue) ? audioValue : null
    // No live audio, or a payload from before the node existed, is silence: a
    // flat trace, which is also what the sketch draws with no audio source.
    const samples = audio?.active ? audio.samples : undefined
    const baseIn = input(id, 'base', null) as Frame | null
    const frame = baseIn ? cloneFrame(baseIn) : blankFrame(W, H)
    const key = stateKey(id)
    let state = waveformState.get(key)
    if (!state || state.w !== W || state.h !== H) {
      state = createWaveformState(W, H)
      waveformState.set(key, state)
    }
    drawWaveform(frame, state, samples, {
      style: String(props.style ?? 'line'),
      gain: num(id, 'gain', props, 'gain', 2),
      thickness: num(id, 'thickness', props, 'thickness', 1),
      smoothing: num(id, 'smoothing', props, 'smoothing', 0.3),
    }, pal(id, 'paletteIn', props, 'palette', 'citrus'), elapsedT, W, H)
    return { frame }
  },
  BassPulse(ctx, id, props) {
    const { pal, W, H } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const palette = pal(id, 'paletteIn', props, 'palette', 'lava')
    return { frame: evalBassPulse(bass, palette, W, H) }
  },
  BassRings(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'lava')
    return { frame: evalBassRings(stateKey(id), bass, energy, speed, palette, t, W, H) }
  },
  MidrangeWaves(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'ocean')
    return { frame: evalMidrangeWaves(stateKey(id), mids, energy, speed, t, palette, W, H) }
  },
  MidrangeBloom(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'party')
    return { frame: evalMidrangeBloom(stateKey(id), mids, energy, speed, t, palette, W, H) }
  },
  TrebleSparks(ctx, id, props) {
    const { num, pal, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const density = num(id, 'density', props, 'density', 0.5)
    const palette = pal(id, 'paletteIn', props, 'palette', 'ice')
    return { frame: evalTrebleSparks(stateKey(id), treble, density, palette, W, H) }
  },
  TreblePrism(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'amethyst')
    return { frame: evalTreblePrism(stateKey(id), treble, energy, speed, palette, t, W, H) }
  },
  AudioCascade(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'rainbow')
    return { frame: evalAudioCascade(stateKey(id), bass, mids, treble, energy, speed, t, palette, W, H) }
  },
  BeatFlash({ input, num, pal, W, H, stateKey, incoming, elapsedT }, id, props) {
    const beatVal = input(id, 'beat', false) === true
    const baseFrame = input(id, 'frame', null) as Frame | null
    // 0–1 like its slider, as the sketch bounds it: above 1 the flash grows
    // instead of fading and holds on for good.
    const decay = clamp01(num(id, 'decay', props, 'decay', 0.85))
    const attack = num(id, 'attack', props, 'attack', 0)
    const intensity = num(id, 'intensity', props, 'intensity', 0.45)
    const level = updateBeatFlashLevel(stateKey(id), beatVal, attack, decay, elapsedT)
    // A wired palette always sweeps; otherwise Color chooses the solid colour
    // or the palette.
    const color = beatFlashUsesPalette(props, incoming.has(`${id}:paletteIn`))
      ? samplePaletteClamped(pal(id, 'paletteIn', props, 'palette', 'rainbow'), 1 - level)
      : {
        r: byte(num(id, 'r', props, 'r', 255) / 255),
        g: byte(num(id, 'g', props, 'g', 255) / 255),
        b: byte(num(id, 'b', props, 'b', 255) / 255),
      }
    return { frame: blendBeatFlash(baseFrame, level, color, intensity, beatFlashMode(props.flashMode), W, H) }
  },
  // Keep in lockstep with the `DanceFlash` emitter: same 16×16 art, same
  // centred square fit, same millisecond schedule (danceFlash.ts).
  DanceFlash({ input, num, pal, W, H, stateKey, incoming, t }, id, props) {
    const base = input(id, 'frame', null) as Frame | null
    const beatWired = incoming.has(`${id}:beat`)
    const beat = beatWired && input(id, 'beat', false) === true
    const seed = normalizedSeed(props.seed ?? 1)
    const key = stateKey(id)
    let slot = danceClocks.get(key)
    if (!slot || slot.seed !== seed || !(t >= slot.lastT)) {
      slot = { seed, clock: danceFlashStart(seed), lastT: t }
      danceClocks.set(key, slot)
    }
    slot.lastT = t
    const showing = danceFlashAdvance(slot.clock, t, beat, beatWired, Math.random, props.gap)
    if (!showing) return { frame: base ?? blankFrame(W, H) }
    // A wired palette, or Color set to Palette, runs down the figure.
    const palette = danceFlashUsesPalette(props, incoming.has(`${id}:paletteIn`))
      ? pal(id, 'paletteIn', props, 'palette', 'rainbow')
      : null
    const color = palette ? (row: number) => samplePaletteClamped(palette, danceFlashPaletteIndex(row) / 255) : {
      r: byte(num(id, 'r', props, 'r', 255) / 255),
      g: byte(num(id, 'g', props, 'g', 255) / 255),
      b: byte(num(id, 'b', props, 'b', 255) / 255),
    }
    return { frame: stampDanceFlash(base, W, H, slot.clock.figure, slot.clock.mirror, color) }
  },
  KickShock({ num, pal, t, W, H, stateKey, incoming }, id, props) {
    // With no drum wired, a slow demo kit fires the rings (demoDrums.ts).
    const demo = demoDrumsActive(incoming, id) ? demoDrums(t) : null
    const kick = demo?.kick ? 1 : num(id, 'kick', props, 'kick', 0)
    const snare = demo?.snare ? 1 : num(id, 'snare', props, 'snare', 0)
    const hihat = num(id, 'hihat', props, 'hihat', 0)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    // 0–1 like its slider, as the sketch bounds it.
    const speed = audioSpeedRate(clamp01(num(id, 'speed', props, 'speed', 0.5)))
    const palette = pal(id, 'paletteIn', props, 'palette', 'volcano')
    // `count` sizes the firmware's static shock pool, so it stays a
    // property; the multipliers are read wire-then-property.
    const count = Math.max(1, Math.round(Number(props.count ?? 8)))
    const decay = num(id, 'decay', props, 'decay', 1)
    const thickness = num(id, 'thickness', props, 'thickness', 1)
    const spawnSpread = num(id, 'spawnSpread', props, 'spawnSpread', 0)
    const tiles = num(id, 'tiles', props, 'tiles', 1)
    const blendMode = String(props.blendMode ?? 'add') === 'max' ? 'max' : 'add'
    return { frame: evalKickShock(stateKey(id), kick, snare, hihat, energy, speed, t, palette, W, H, count, decay, thickness, spawnSpread, blendMode, tiles) }
  },
  VocalAurora({ input, num, pal, t, W, H, stateKey }, id, props) {
    const vocals = num(id, 'vocals', props, 'vocals', 0)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const silence = input(id, 'silence', false) as boolean
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'aurora')
    return { frame: evalVocalAurora(stateKey(id), vocals, energy, silence, speed, t, palette, W, H) }
  },
  BeatKaleidoscope({ input, num, pal, t, W, H, stateKey, elapsedT }, id, props) {
    const beatVal = input(id, 'beat', false) as boolean
    const hue = num(id, 'hueShift', props, 'hueShift', 0)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'ultraviolet')
    return { frame: evalBeatKaleidoscope(stateKey(id), beatVal, hue, energy, speed, t, palette, W, H, elapsedT) }
  },
  SpectraMosaic(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const tiles = num(id, 'tiles', props, 'tiles', 4)
    const palette = pal(id, 'paletteIn', props, 'palette', 'peacock')
    return { frame: evalSpectraMosaic(stateKey(id), bass, mids, treble, energy, speed, tiles, t, palette, W, H) }
  },
  PercussionBlobs({ num, pal, t, W, H, stateKey, incoming }, id, props) {
    // With no drum wired, a slow demo kit spawns the blobs (demoDrums.ts).
    const demo = demoDrumsActive(incoming, id) ? demoDrums(t) : null
    const kick = demo?.kick ? 1 : num(id, 'kick', props, 'kick', 0)
    const snare = demo?.snare ? 1 : num(id, 'snare', props, 'snare', 0)
    const hihat = num(id, 'hihat', props, 'hihat', 0)
    const palette = pal(id, 'paletteIn', props, 'palette', 'party')
    // `count` sizes the firmware's static blob pool, so it stays a
    // property; the multipliers are read wire-then-property.
    const count = Math.max(1, Math.round(Number(props.count ?? 12)))
    const size = num(id, 'size', props, 'size', 1)
    const decay = num(id, 'decay', props, 'decay', 1)
    const spawnSpread = num(id, 'spawnSpread', props, 'spawnSpread', 1)
    const blendMode = String(props.blendMode ?? 'add') === 'max' ? 'max' : 'add'
    return { frame: evalPercussionBlobs(stateKey(id), kick, snare, hihat, t, palette, W, H, count, size, decay, spawnSpread, blendMode) }
  },
  EmberPulse(ctx, id, props) {
    const { input, num, t, W, H, stateKey, elapsedT } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const beatVal = input(id, 'beat', false) as boolean
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = emberUsesPalette(props, ctx.incoming.has(`${id}:paletteIn`))
      ? ctx.pal(id, 'paletteIn', props, 'palette', 'heat')
      : null
    return { frame: evalEmberPulse(stateKey(id), bass, mids, treble, beatVal, energy, speed, t, W, H, elapsedT, palette) }
  },
  TurbulentBloom(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'deepsea')
    return { frame: evalTurbulentBloom(stateKey(id), bass, mids, treble, energy, speed, t, palette, W, H) }
  },
  GravityWell(ctx, id, props) {
    const { input, num, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const colorIn = input(id, 'color', null) as RGB | null
    const color = colorIn ?? {
      r: byte(num(id, 'r', props, 'r', 80) / 255),
      g: byte(num(id, 'g', props, 'g', 160) / 255),
      b: byte(num(id, 'b', props, 'b', 255) / 255),
    }
    // A wired Color wins; otherwise Color chooses R, G, B or the palette.
    const palette = !colorIn && gravityWellUsesPalette(props, ctx.incoming.has(`${id}:paletteIn`))
      ? ctx.pal(id, 'paletteIn', props, 'palette', 'ocean')
      : null
    return { frame: evalGravityWell(stateKey(id), bass, energy, speed, color, t, W, H, palette) }
  },
  RainRipples({ input, num, pal, t, W, H, stateKey }, id, props) {
    const trigger = input(id, 'trigger', false) as boolean
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'laguna')
    // `count` sizes the firmware's static ripple arrays, so it stays a
    // property; the three multipliers are read wire-then-property.
    const count = Math.max(1, Math.round(Number(props.count ?? 8)))
    const decay = num(id, 'decay', props, 'decay', 1)
    const thickness = num(id, 'thickness', props, 'thickness', 1)
    const spawnSpread = num(id, 'spawnSpread', props, 'spawnSpread', 1)
    const blendMode = String(props.blendMode ?? 'max') === 'add' ? 'add' : 'max'
    return { frame: evalRainRipples(stateKey(id), trigger, energy, speed, t, palette, W, H, count, decay, thickness, spawnSpread, blendMode) }
  },
  HiHatShards(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const treble = bands.num(id, 'treble', props, 'treble', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const hihat = num(id, 'hihat', props, 'hihat', 0)
    const energy = num(id, 'reactivity', props, 'reactivity', 0.7)
    const speed = audioSpeedRate(num(id, 'speed', props, 'speed', 0.5))
    const palette = pal(id, 'paletteIn', props, 'palette', 'amethyst')
    return { frame: evalPrismStorm(stateKey(id), treble, mids, hihat, energy, speed, t, palette, W, H) }
  },
  AudioFlow(ctx, id, props) {
    const { num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const bass = bands.num(id, 'bass', props, 'bass', 0.5)
    const mids = bands.num(id, 'mids', props, 'mids', 0.5)
    const treble = bands.num(id, 'treble', props, 'treble', 0.3)
    const speed = denormalizeAudioFlowParam('speed', num(id, 'speed', props, 'speed', 0.5))
    const scale = denormalizeAudioFlowParam('scale', num(id, 'scale', props, 'scale', 0.5))
    // The library default, which the sketch also falls back to.
    const palette = pal(id, 'paletteIn', props, 'palette', 'rainbow')
    return { frame: evalAudioFlow(stateKey(id), bass, mids, treble, speed, scale, t, palette, W, H) }
  },
  ColorTrails(ctx, id, props) {
    const { input, num, pal, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    const palette = pal(id, 'paletteIn', props, 'palette', 'rainbow')
    // Linked, the one Flow set drives both axes; Independent axes reads X and Y apart.
    const axes = input(id, 'independentAxes', colorTrailsIndependent(props))
      ? {
        xSpeed: num(id, 'xSpeed', props, 'xSpeed', 0.1),
        xStrength: num(id, 'xStrength', props, 'xStrength', 1),
        xScale: num(id, 'xScale', props, 'xScale', 0.33),
        ySpeed: num(id, 'ySpeed', props, 'ySpeed', 0.1),
        yStrength: num(id, 'yStrength', props, 'yStrength', 1),
        yScale: num(id, 'yScale', props, 'yScale', 0.32),
      }
      : (() => {
        const speed = num(id, 'flowSpeed', props, 'flowSpeed', 0.1)
        const strength = num(id, 'flowStrength', props, 'flowStrength', 1)
        const scale = num(id, 'flowScale', props, 'flowScale', 0.33)
        return { xSpeed: speed, xStrength: strength, xScale: scale, ySpeed: speed, yStrength: strength, yScale: scale }
      })()
    return { frame: evalColorTrails(stateKey(id), {
      injectionMode: String(props.injectionMode ?? 'Moving Line'),
      flowMode: String(props.flowMode ?? 'Scrolling'),
      bass: bands.num(id, 'bass', props, 'bass', 0),
      mids: bands.num(id, 'mids', props, 'mids', 0),
      treble: bands.num(id, 'treble', props, 'treble', 0),
      beat: Boolean(input(id, 'beat', false)),
      ...axes,
      displacement: num(id, 'displacement', props, 'displacement', 1.8),
      endpointSpeed: num(id, 'endpointSpeed', props, 'endpointSpeed', 0.35),
      colorSpeed: num(id, 'colorSpeed', props, 'colorSpeed', 0.1),
      trailLength: num(id, 'trailLength', props, 'trailLength', 14.4),
      seed: normalizedSeed(props.seed ?? 42),
    }, t, palette, W, H) }
  },
  Animartrix(ctx, id, props) {
    const { input, num, t, W, H, stateKey } = ctx
    const bands = audioBands(ctx, id)
    return { frame: evalAnimartrix(stateKey(id), {
      effect: String(props.effect ?? 'Water'),
      speed: num(id, 'speed', props, 'speed', 0.65),
      audioAmount: num(id, 'audioAmount', props, 'audioAmount', 1),
      bass: bands.num(id, 'bass', props, 'bass', 0),
      mids: bands.num(id, 'mids', props, 'mids', 0),
      treble: bands.num(id, 'treble', props, 'treble', 0),
      kick: num(id, 'kick', props, 'kick', 0),
      snare: num(id, 'snare', props, 'snare', 0),
      hihat: num(id, 'hihat', props, 'hihat', 0),
      beat: Boolean(input(id, 'beat', false)),
    }, t, W, H) }
  },
}

/** A NaN or infinity wired into an audio pattern counts as 0, as in the sketch. */
export const AUDIO_REACTIVE_EVALUATORS: NodeEvaluators = Object.fromEntries(
  Object.entries(EVALUATORS).map(([type, evaluate]): [string, NodeEvaluator] => [type, (ctx, ...rest) =>
    evaluate({
      ...ctx,
      num: (...args) => {
        // The two ports the sketch leaves to their own clamps keep an infinity.
        const value = ctx.num(...args) || 0
        return type === 'BassPulse' || (args[1] === 'speed' && AUDIO_SPEED_NODE_TYPES.has(type)) ? value : finiteNumber(value)
      },
    }, ...rest)]),
)
