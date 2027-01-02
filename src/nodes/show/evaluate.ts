import type { EvalContext } from '../../state/evaluator/types'
import { musicPlayerTiming } from '../../state/player/musicPlayerTiming'
import {
  type PacingEnergy, type PatternHold, blankPacingEnergy, firstPatternHold, nextPatternHold,
  pacingEnergyStep, pacingIntensity, patternHoldSeconds,
} from '../../state/player/patternPacing'
import { normalizeButtonEdgeSettings, blankButtonEdgeState, buttonEdge } from '../../state/player/transportBridge'
import { pressEdgeSettings } from '../../state/player/pressSource'
import type { StudioNode } from '../../state/graphStore'
import { graphReadState } from '../../state/graphReader'
import { songInfoOutputs, blankSongInfo, resolveSongInfo } from '../../state/player/songInfo'
import {
  type PatternSlideshowOrder,
  asSlideshowOrder,
  slideshowSettings,
  advanceSlideshowSilenceFade,
  SLIDESHOW_DEFAULT_MAX_TIME,
  SLIDESHOW_DEFAULT_MIN_TIME,
  SLIDESHOW_DEFAULT_TRANSITION_SEC,
} from '../../state/patterns/patternSlideshow'
import {
  classicFormula, collectionProfiles, energyBandFromIntensity, nextPatternIndex, pickEntries,
  type CollectionProfileProps, type CollectionProfiles, type PatternEntryPolicy, type PickEntry, type PickMoment,
} from '../../state/patterns/patternPick'
import { collectionPatternIds, patternSetOf, patternSetSources } from '../../state/patterns/patternSets'
import { patternSourceProfiles } from '../../state/patterns/patternCollectionWiring'
import {
  advanceSequence, asPatternSteps, blankSequenceCursor, sequenceRoleNames, sequenceRoleStart, stepRoleValue,
  type PatternStep, type SequenceCursor,
} from '../../state/patterns/patternSequence'
import { rampValue } from '../../state/player/showRamp'
import { deviceEntryResets } from '../../state/player/deviceEntryResets'
import { isDisplaySignal, type DisplaySignal } from '../../state/displays/displaySignal'
import {
  type PatternSelectionState,
  type PatternCursor,
  patternSelectionView,
  blankPatternSelection,
  blankPatternCursor,
  updatePatternSelection,
  reconcilePatternCursor,
  encoderSteps,
  ENCODER_COUNTS_PER_STEP,
  type PatternSelectValue,
  blankPatternSelectValue,
} from '../../state/patterns/patternSelection'
import { hexToRgb } from '../../state/palettes/polinePalette'
import { type Frame, type RGB, hsv } from '../../state/palettes/ledColor'
import { playerPositionMs, usePlayerTransport } from '../../state/player/playerTransport'
import { showPassPosition, showRenderer, useShowPlayback } from '../../state/player/showPlayback'
import type { ShowRenderContext } from '../../state/player/showPreview'
import { bakedFrameAt } from '../../state/player/performanceBakeStore'
import { playerControlActionRepeats, playerControlActionPortsFor } from '../../state/player/playerControlAssignments'
import { clamp01, DEFAULT_W, DEFAULT_H, buildFrame, blankFrame, cloneFrame, sampleFrameScaled } from '../../state/evaluator/frames'
import { seededRandom, seededRngState, normalizedSeed } from '../../state/evaluator/random'
import { dissolveRank, dissolveThreshold } from './dissolveHash'
import { transitionT } from './transitionT'
import {
  blankPlayerControls,
  playerControlsState,
  patternSelectionState,
  toggleTapPress,
  isPlayerControls,
  isAudioSignal,
  isPlayerParticles,
} from '../../state/evaluator/signals'
import type {
  PlayerControls,
  PortValue,
  GroupRegistry,
  AudioOverride,
  AudioSignal,
  PlayerParticles,
  NodeEvaluators, EvaluateGraph,
} from '../../state/evaluator/types'
import { clearInstanceStateByPrefix, instanceState, touchInstanceStatePrefix } from '../../state/evaluator/memory'
import { codeSandboxesAwaitingFirstFrame } from '../../state/codeSandboxRuntime'
import { isAudioReactiveSubgraph } from '../../state/patterns/audioReactiveSubgraph'
import { blankMotionClock, motionClockStep, MOTION_TEMPO_REFERENCE, type MotionClock } from '../../state/player/motionClock'
import { audioLoudness } from '../../audio/stereoLevels'
import { PARTICLE_STYLES, particleStyleIndex } from '../../state/player/particleStyles'
import {
  PARTICLE_REST_MS, PARTICLE_VOLLEY_BURSTS, blankParticleVolley, particleEnergyGate, particleEnergyPasses,
  particleRestMs, particleVolleyBursts, particleVolleyFire,
  silenceFadeStep, silenceFadeTarget, type ParticleSpacing, type ParticleVolley,
} from '../../state/player/playerDynamics'

/** The Pattern Set Switch behind a slideshow, as this frame reads it. */
interface ActivePatternSet {
  start: readonly [number, number]
  count: readonly [number, number]
  active: 0 | 1
}

const patternShowState = instanceState('patternShowState', new Map<string, ShowState>())
// Each player's pattern clock, warped by the music's loudness and tempo.
const motionClockState = instanceState('motionClockState', new Map<string, MotionClock>())

/** The Music Player's pattern clock in ticks: track time sped up or slowed
 *  down by live audio's loudness and folded tempo (state/player/motionClock.ts).
 *  It runs at the patterns' own speed without live audio or when no pattern
 *  in the collection listens, as the sketch, which has no analysis then. */
function motionTick(key: string, realTick: number, audio: AudioSignal | null): number {
  const real = realTick / 60
  let clock = motionClockState.get(key)
  if (!clock) {
    clock = blankMotionClock(real)
    motionClockState.set(key, clock)
  }
  if (!audio) return motionClockStep(clock, real, 0, null) * 60
  // An idle source reads as silence at the reference tempo, as the sketch's
  // analysis resets to when the decoder is not live.
  const bpm = audio.active ? Number(audio.bpm ?? MOTION_TEMPO_REFERENCE) : MOTION_TEMPO_REFERENCE
  return motionClockStep(clock, real, audio.active ? audioLoudness(audio) : 0, bpm) * 60
}
const patternSlideshowFadeState = instanceState('patternSlideshowFadeState', new Map<string, { level: number; lastT: number }>())

interface MusicPlayerRuntimeState {
  ledEnabled: boolean
  brightness: number
  volume: number
  /** The node's Volume field as last applied; null while its port is wired. */
  volumeSetting?: number | null
  controls: PlayerControls
}
// Each pass namespace's show render state (showPreview.ts): the live preview
// and a recording step the same show without sharing pattern clocks.
const showRenderContexts = instanceState('showRenderContexts', new Map<string, ShowRenderContext>())
const musicPlayerRuntimeState = instanceState('musicPlayerRuntimeState', new Map<string, MusicPlayerRuntimeState>())

/**
 * Fold a control bundle into the engine's own transport, lamp and volume.
 *
 * Shared by the two nodes that hold a track — Music Player and Performance
 * Generator — because a press means one thing to a player and the firmware
 * behind both is the same SD player sketch. A transport command leaves through
 * the preview player (it owns the `<audio>` element either way); the lamp and
 * the level stay here, where the node that reads them can apply them.
 */
function applyPlayerTransportControls(
  key: string, controls: PlayerControls, volumeSetting?: number | null,
): MusicPlayerRuntimeState {
  const existing = musicPlayerRuntimeState.get(key)
  const previousVolume = existing?.volume
  const runtime = existing ?? {
    ledEnabled: true,
    brightness: controls.brightness ?? 1,
    volume: controls.volume ?? 1,
    volumeSetting: 1,
    controls,
  }
  // The Volume field applies when it changes, so steps made since then stick.
  // The default of 1 leaves the preview player's own slider alone.
  const settingChanged = typeof volumeSetting === 'number' && volumeSetting !== runtime.volumeSetting
  runtime.volumeSetting = volumeSetting
  if (settingChanged) runtime.volume = volumeSetting
  if (controls.volume != null) runtime.volume = controls.volume
  runtime.volume = clamp01(runtime.volume + controls.volumeDelta)
  if (controls.brightness != null) runtime.brightness = controls.brightness
  runtime.brightness = clamp01(runtime.brightness + controls.brightnessDelta)
  if (controls.ledToggle) runtime.ledEnabled = !runtime.ledEnabled
  runtime.controls = controls
  musicPlayerRuntimeState.set(key, runtime)

  const volumeChanged = (settingChanged || controls.volume != null || controls.volumeDelta !== 0)
    && (previousVolume == null || Math.abs(previousVolume - runtime.volume) > 1e-6)
  if (controls.playPause || controls.previous || controls.next || volumeChanged) {
    usePlayerTransport.getState().dispatchControls({
      sourceId: key,
      playPause: controls.playPause,
      previous: controls.previous,
      next: controls.next,
      ...(volumeChanged ? { volume: runtime.volume } : {}),
    })
  }
  return runtime
}

function combinePlayerControls(base: PlayerControls, direct: PlayerControls | null): PlayerControls {
  if (!direct) return base
  const controls: PlayerControls = {
    playPause: base.playPause || direct.playPause,
    previous: base.previous || direct.previous,
    next: base.next || direct.next,
    volumeDelta: base.volumeDelta + direct.volumeDelta,
    ledToggle: base.ledToggle || direct.ledToggle,
    brightnessDelta: base.brightnessDelta + direct.brightnessDelta,
    patternSteps: base.patternSteps + direct.patternSteps,
  }
  if (base.volume != null) controls.volume = base.volume
  if (direct.volume != null) controls.volume = direct.volume
  if (base.brightness != null) controls.brightness = base.brightness
  if (direct.brightness != null) controls.brightness = direct.brightness
  // A pattern chosen outright only ever arrives on the bundle: no direct action names one.
  if (base.patternChoice != null) controls.patternChoice = base.patternChoice
  return controls
}

function directPlayerActionControls(
  ownerId: string,
  key: string,
  ports: readonly { id: string }[],
  t: number,
  incoming: ReadonlyMap<string, { srcId: string; srcPort: string }>,
  input: (nodeId: string, port: string, fallback: PortValue) => PortValue,
  nodeMap: ReadonlyMap<string, StudioNode>,
  inputSourceType: EvalContext['inputSourceType'],
): PlayerControls | null {
  const active = ports.filter((port) => incoming.has(`${ownerId}:${port.id}`)).map((port) => port.id)
  if (active.length === 0) return null
  const controls = blankPlayerControls()
  const directKey = key
  const nowMs = t * 1000
  let state = playerControlsState.get(directKey)
  if (!state || t < state.lastT) state = { lastT: t, buttons: {} }
  state.lastT = t
  const edgeSettings = normalizeButtonEdgeSettings({})
  const pressed = (port: string): boolean => {
    const wire = incoming.get(`${ownerId}:${port}`)
    if (!wire) return false
    const tap = toggleTapPress(`${directKey}:${port}`, wire, nodeMap)
    if (tap !== null) return tap
    const raw = Boolean(input(ownerId, port, false))
    const source = nodeMap.get(wire.srcId)
    if (source?.data.nodeType === 'TouchInput' && wire.srcPort === port) return raw
    let bs = state!.buttons[port]
    if (!bs) {
      bs = blankButtonEdgeState(nowMs)
      state!.buttons[port] = bs
    }
    return buttonEdge(bs, raw, nowMs, playerControlActionRepeats(port), pressEdgeSettings(edgeSettings, inputSourceType(ownerId, port)))
  }
  if (active.includes('playPause')) controls.playPause = pressed('playPause')
  if (active.includes('previous')) controls.previous = pressed('previous')
  if (active.includes('next')) controls.next = pressed('next')
  if (active.includes('ledToggle')) controls.ledToggle = pressed('ledToggle')
  if (active.includes('volumeUp')) controls.volumeDelta += pressed('volumeUp') ? 0.05 : 0
  if (active.includes('volumeDown')) controls.volumeDelta -= pressed('volumeDown') ? 0.05 : 0
  if (active.includes('brightnessUp')) controls.brightnessDelta += pressed('brightnessUp') ? 0.05 : 0
  if (active.includes('brightnessDown')) controls.brightnessDelta -= pressed('brightnessDown') ? 0.05 : 0
  if (active.includes('patternNext')) controls.patternSteps += pressed('patternNext') ? 1 : 0
  if (active.includes('patternPrevious')) controls.patternSteps -= pressed('patternPrevious') ? 1 : 0
  playerControlsState.set(directKey, state)
  return controls
}

/** The bundle a `controls` port carries, or an all-idle one when unwired. */
const IDLE_PLAYER_CONTROLS: PlayerControls = {
  playPause: false, previous: false, next: false, volumeDelta: 0,
  ledToggle: false, brightnessDelta: 0, patternSteps: 0,
}

function evalWipe(a: Frame, b: Frame, tt: number, direction: string, W = DEFAULT_W, H = DEFAULT_H): Frame {
  return buildFrame(W, H, (x, y) => {
      let revealed: boolean
      // `>=` on the trailing edge, so t=1 reveals column/row 0 too. The
      // firmware compares the same floats rather than a truncated edge.
      switch (direction) {
        case 'left':  revealed = x >= W * (1 - tt); break
        case 'up':    revealed = y >= H * (1 - tt); break
        case 'down':  revealed = y < H * tt;        break
        default:      revealed = x < W * tt;        break // 'right'
      }
      return revealed ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalDissolve(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const threshold = dissolveThreshold(tt)
  return buildFrame(W, H, (x, y) => dissolveRank(y * W + x) < threshold ? { ...b[y][x] } : { ...a[y][x] })
}

// ── Extra transition variants (bundled into the `Transition` node) ───────────
// All blend frame A→B by `tt` (0–1); keep in sync with cppGenerator's
// `Transition` case.

function evalIris(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const r = tt * Math.hypot(cx, cy)
  return buildFrame(W, H, (x, y) => Math.hypot(x - cx, y - cy) < r ? { ...b[y][x] } : { ...a[y][x] })
}

function evalClockWipe(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  return buildFrame(W, H, (x, y) => {
      // atan2 shifted so 12 o'clock = 0 and the sweep goes clockwise
      const norm = (Math.atan2(x - cx, -(y - cy)) + Math.PI) / (2 * Math.PI)
      return norm < tt ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalPush(a: Frame, b: Frame, tt: number, direction: string, W = DEFAULT_W, H = DEFAULT_H): Frame {
  // One whole-pixel shift for both frames, so they always meet with no gap.
  const sx = Math.round(tt * W), sy = Math.round(tt * H)
  return buildFrame(W, H, (x, y) => {
      let ax: number, ay: number, bx: number, by: number
      switch (direction) {
        case 'left':
          ax = x - sx; ay = y; bx = ax + W; by = y; break
        case 'up':
          ax = x; ay = y - sy; bx = x; by = ay + H; break
        case 'down':
          ax = x; ay = y + sy; bx = x; by = ay - H; break
        default: // 'right'
          ax = x + sx; ay = y; bx = ax - W; by = y
      }
      if (bx >= 0 && bx < W && by >= 0 && by < H) return { ...b[by][bx] }
      if (ax >= 0 && ax < W && ay >= 0 && ay < H) return { ...a[ay][ax] }
      return { r: 0, g: 0, b: 0 }
    })
}

function evalCheckerboard(a: Frame, b: Frame, tt: number, tileSize: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  return buildFrame(W, H, (x, y) => {
      const isEven = (Math.floor(x / tileSize) + Math.floor(y / tileSize)) % 2 === 0
      const threshold = isEven ? tt * 2 : tt * 2 - 1
      return threshold >= 1 ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalDiagonal(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  return buildFrame(W, H, (x, y) => (x / W + y / H) / 2 < tt ? { ...b[y][x] } : { ...a[y][x] })
}

function evalFadeThroughBlack(a: Frame, b: Frame, tt: number): Frame {
  const [src, alpha] = tt < 0.5 ? [a, 1 - tt * 2] : [b, (tt - 0.5) * 2]
  return buildFrame(src[0]?.length ?? 0, src.length, (x, y) => {
    const px = src[y][x]
    return { r: Math.round(px.r * alpha), g: Math.round(px.g * alpha), b: Math.round(px.b * alpha) }
  })
}

function evalFadeThroughWhite(a: Frame, b: Frame, tt: number): Frame {
  const [src, alpha] = tt < 0.5 ? [a, 1 - tt * 2] : [b, (tt - 0.5) * 2]
  const w = (1 - alpha) * 255
  return buildFrame(src[0]?.length ?? 0, src.length, (x, y) => {
    const px = src[y][x]
    return { r: Math.round(px.r * alpha + w), g: Math.round(px.g * alpha + w), b: Math.round(px.b * alpha + w) }
  })
}

function evalBlinds(a: Frame, b: Frame, tt: number, count: number, axis: string, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const slatSize = Math.max(1, Math.floor((axis === 'horizontal' ? H : W) / count))
  return buildFrame(W, H, (x, y) => {
      const pos = axis === 'horizontal' ? y : x
      return (pos % slatSize) / slatSize < tt ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalRippleWipe(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy), edge = 0.08
  return buildFrame(W, H, (x, y) => {
      const norm = Math.hypot(x - cx, y - cy) / maxR
      if (norm < tt - edge) return { ...b[y][x] }
      if (norm >= tt) return { ...a[y][x] }
      const blend = (tt - norm) / edge, pa = a[y][x], pb = b[y][x]
      return {
        r: Math.round(pa.r * (1 - blend) + pb.r * blend),
        g: Math.round(pa.g * (1 - blend) + pb.g * blend),
        b: Math.round(pa.b * (1 - blend) + pb.b * blend),
      }
    })
}

function evalSpiralWipe(a: Frame, b: Frame, tt: number, turns: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy)
  return buildFrame(W, H, (x, y) => {
      const r = Math.hypot(x - cx, y - cy) / maxR
      const normAngle = (Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI)
      return (r + normAngle / turns) / (1 + 1 / turns) < tt ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalCurtain(a: Frame, b: Frame, tt: number, axis: string, W = DEFAULT_W, H = DEFAULT_H): Frame {
  return buildFrame(W, H, (x, y) => {
      // distance from the centre axis: reveals the centre gap first
      const dist = axis === 'horizontal' ? Math.abs(2 * y / H - 1) : Math.abs(2 * x / W - 1)
      return dist < tt ? { ...b[y][x] } : { ...a[y][x] }
    })
}

function evalScanLines(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  return buildFrame(W, H, (x, y) => {
    // even rows complete in [0, 0.5), odd rows in [0.5, 1.0)
    const threshold = y % 2 === 0 ? (y / H) * 0.5 : 0.5 + ((y - 1) / H) * 0.5
    return tt > threshold ? b[y][x] : a[y][x]
  })
}

function evalZoom(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  return buildFrame(W, H, (x, y) => {
      const pa = a[y][x]
      if (tt <= 0) return { ...pa }
      if (tt >= 1) return { ...b[y][x] }
      const scale = Math.max(0.01, tt)
      const bx = Math.round((x - cx) / scale + cx), by = Math.round((y - cy) / scale + cy)
      if (bx >= 0 && bx < W && by >= 0 && by < H) {
        const pb = b[by][bx]
        return {
          r: Math.round(pa.r * (1 - tt) + pb.r * tt),
          g: Math.round(pa.g * (1 - tt) + pb.g * tt),
          b: Math.round(pa.b * (1 - tt) + pb.b * tt),
        }
      }
      return { r: Math.round(pa.r * (1 - tt)), g: Math.round(pa.g * (1 - tt)), b: Math.round(pa.b * (1 - tt)) }
    })
}

// ── 3D transitions ──────────────────────────────────────────────────────────
// All of them work the way every other style here already does — an inverse
// per-pixel sample — with a perspective divide where `zoom` uses a linear
// scale. At LED resolution the texture is illegible either way, so what has to
// read is the silhouette: a rectangle growing out of a vanishing point, a card
// narrowing to a line, a seam sweeping across a turning cube, two panels
// swinging open, a slab tipping away, a leaf folding over. Styles that sell depth through shading
// gradients, or arbitrary multi-axis tumbles, are deliberately not here; at
// 16x16 they are indistinguishable from noise.
//
// Mirrored by cases 16-25 of transitionHelperCpp.ts, and for 16-20 by the
// matching arms in codegen.ts (21-25 reuse the shared arm there). Every one lands exactly on A at t=0 and exactly on B at t=1
// through the geometry itself, not through the endpoint guards: the generators
// see a runtime t and cannot branch on it, so a style that only reached its
// endpoints via a guard would part company with firmware at both ends.

/** How far a receding surface dims. The limit at infinity is 1 - this. */
const TRANSITION_DEPTH_FADE = 0.55

/** Depth cue: unshaded on the screen plane (z = 1), dimmer further away.
 *  Nearer than the plane stays fully lit rather than blowing out, so a near
 *  edge overshooting the frame does not clip to white. */
function depthShade(z: number): number {
  return 1 - TRANSITION_DEPTH_FADE * (1 - 1 / Math.max(1, z))
}

/** How much a surface turned away from the viewer dims. Same floor as
 *  depthShade, so a panel that both turns and recedes reads consistently. */
function facingShade(cosPhi: number): number {
  return 1 - TRANSITION_DEPTH_FADE * (1 - Math.max(0, cosPhi))
}

function shadePixel(px: RGB, k: number): RGB {
  return {
    r: Math.floor(px.r * k + 0.5),
    g: Math.floor(px.g * k + 0.5),
    b: Math.floor(px.b * k + 0.5),
  }
}

const BLACK_PIXEL: RGB = { r: 0, g: 0, b: 0 }

/**
 * Bilinear read at float pixel coordinates, with the depth shade folded into
 * the weights so each channel is quantised exactly once.
 *
 * Nearest-neighbour is what makes a warp crawl. The sample point crosses pixel
 * centres at different moments along a rotating edge, so the edge shimmers
 * frame to frame instead of moving; a scale like `zoom` gets away with it
 * because its sample points all cross together. Weighting the four neighbours
 * costs four reads and three lerps a channel and buys temporal stability,
 * which reads better in motion than a crisper single frame does — the eye
 * tracks a moving edge and forgives its softness, but not its jitter.
 *
 * Out-of-frame neighbours clamp to the edge rather than fading to black, so a
 * surface keeps a solid border instead of growing a dark fringe as it turns.
 *
 * An integral coordinate still reads exactly one pixel (the other three weigh
 * nothing), which is what keeps the endpoint-exactness rule intact.
 */
function sampleShaded(f: Frame, fx: number, fy: number, k: number, W: number, H: number): RGB {
  void W; void H
  return sampleFrameScaled(f, fx, fy, 'clamp', true, k)
}

/** The same, at a normalised texture coordinate with both axes in [-1, 1]. */
function sampleUnitShaded(f: Frame, u: number, v: number, k: number, W: number, H: number): RGB {
  return sampleShaded(f, u * (W / 2) + W / 2 - 0.5, v * (H / 2) + H / 2 - 0.5, k, W, H)
}

/** A's depth at t=1 under a dolly. Enough parallax to read; much more and the
 *  clamped edge band becomes the most prominent thing on screen, since that
 *  band is exactly what B has not covered yet. */
const DOLLY_RECEDE = 1.12

function evalDolly(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  // Depth comes from the coverage curve rather than the other way round.
  // Interpolating z directly — linearly or geometrically — is what a camera
  // closing at constant speed does, and it reads badly: screen size goes as
  // 1/z, so B stays a dot for most of the transition and then snaps. Choosing
  // an eased coverage and inverting it keeps a real perspective divide, and so
  // a real depth cue, while the growth stays visible throughout. It also starts
  // sub-pixel on a panel of any width for free, which a fixed far plane does
  // not: at 24 a 64-wide panel pops in a five-pixel slab at t=0.
  const za = Math.pow(DOLLY_RECEDE, tt)
  const zb = 1 / Math.max(1e-4, tt * tt)
  const shadeA = depthShade(za), shadeB = depthShade(zb)
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const ox = x + 0.5 - cx, oy = y + 0.5 - cy
      // B occludes A wherever it lands in bounds: its in-bounds region is a
      // centred rectangle growing from nothing to the full frame, which is the
      // whole read at this size.
      // The visible rectangle of B is exactly where a nearest read would have
      // landed in bounds, so bilinear softens its edge without moving it.
      const fbx = ox * zb + cx - 0.5, fby = oy * zb + cy - 0.5
      if (fbx >= -0.5 && fbx < W - 0.5 && fby >= -0.5 && fby < H - 0.5) {
        return sampleShaded(b, fbx, fby, shadeB, W, H)
      }
      // A recedes with its edge pixels extended rather than opening a black
      // border. The border is what stays visible longest while B covers the
      // middle, so a smear there reads better than a frame of black.
      return sampleShaded(a, ox * za + cx - 0.5, oy * za + cy - 0.5, shadeA, W, H)
    })
}

/** Camera distance and focal length in one: equal means t=0 is the identity
 *  map, and 3 keeps the near edge inside the frame through the whole turn. */
const FLIP_DEPTH = 3

function evalFlip(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const theta = tt * Math.PI
  const ct = Math.cos(theta), sn = Math.sin(theta)
  // Past a quarter turn the card shows its back, which is B. Reading B mirrored
  // is what lands on B itself at t=1 rather than on B flipped.
  const back = tt >= 0.5
  const src = back ? b : a
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const sx = (x + 0.5 - cx) / cx, sy = (y + 0.5 - cy) / cy
      const den = FLIP_DEPTH * ct - sx * sn
      // Edge-on: the card is a line, so the frame is empty. Also the one place
      // the inverse map has no solution, so the guard is needed either way.
      if (Math.abs(den) < 1e-4) return BLACK_PIXEL
      const u = sx * FLIP_DEPTH / den
      if (u < -1 || u > 1) return BLACK_PIXEL
      const z = FLIP_DEPTH + u * sn
      if (z < 0.05) return BLACK_PIXEL
      const v = sy * z / FLIP_DEPTH
      if (v < -1 || v > 1) return BLACK_PIXEL
      return sampleUnitShaded(src, back ? -u : u, v, depthShade(z / FLIP_DEPTH), W, H)
    })
}

/** Cube of half-size 1 centred at CUBE_DEPTH, focal length CUBE_DEPTH - 1 so
 *  the face on the screen plane projects 1:1. That one choice makes both ends
 *  of the quarter turn exact: A's front face at t=0 and B's side face at t=1
 *  are each at that distance, so each maps onto the frame identically. */
const CUBE_DEPTH = 3
const CUBE_FOCAL = CUBE_DEPTH - 1

/** `roll` turns the cube about its horizontal axis instead, so B rises from the
 *  bottom edge: the same geometry with the two screen axes exchanged. */
function evalCube(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H, roll = false): Frame {
  const cx = W / 2, cy = H / 2
  const theta = tt * Math.PI / 2
  const ct = Math.cos(theta), sn = Math.sin(theta)
  const D = CUBE_DEPTH, f = CUBE_FOCAL
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const px = (x + 0.5 - cx) / cx, py = (y + 0.5 - cy) / cy
      const sx = roll ? py : px, sy = roll ? px : py
      let face = -1, fu = 0, fv = 0, fz = 0
      // Front face carries A; the side face rotating into view carries B. Both
      // inverse maps can be in range at once, so the nearer one wins — which is
      // what draws the seam at all.
      const denA = f * ct + sx * sn
      if (Math.abs(denA) >= 1e-4) {
        const u = (sx * (D - ct) + f * sn) / denA
        const z = D - u * sn - ct
        const v = sy * z / f
        if (u >= -1 && u <= 1 && v >= -1 && v <= 1 && z > 0.05) { face = 0; fu = u; fv = v; fz = z }
      }
      const denB = f * sn - sx * ct
      if (Math.abs(denB) >= 1e-4) {
        const u = (sx * (D - sn) - f * ct) / denB
        const z = D - sn + u * ct
        const v = sy * z / f
        if (u >= -1 && u <= 1 && v >= -1 && v <= 1 && z > 0.05 && (face < 0 || z < fz)) {
          face = 1; fu = u; fv = v; fz = z
        }
      }
      if (face < 0) return BLACK_PIXEL
      return sampleUnitShaded(face === 0 ? a : b, roll ? fv : fu, roll ? fu : fv, depthShade(fz / f), W, H)
    })
}

/** Two panels of A hinged at the frame edges, swinging toward the viewer to
 *  uncover B. Depth equals focal length, so a closed door is the identity. */
const DOOR_DEPTH = 3

function evalDoor(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const phi = tt * Math.PI / 2
  const ct = Math.cos(phi), sn = Math.sin(phi)
  const D = DOOR_DEPTH, f = DOOR_DEPTH
  const panelShade = facingShade(ct)
  // B sits behind the doors and comes into the light as they open, reaching
  // full brightness exactly as they leave the frame.
  const backShade = 0.5 + 0.5 * sn
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const sx = (x + 0.5 - cx) / cx, sy = (y + 0.5 - cy) / cy
      // s is the distance from the hinge along the panel, so 0..1 is on-panel
      // and anything else is past its free edge.
      const denL = f * ct + sx * sn
      if (Math.abs(denL) >= 1e-4) {
        const s = (sx * D + f) / denL
        if (s >= 0 && s <= 1) {
          const z = D - s * sn
          const v = sy * z / f
          if (v >= -1 && v <= 1 && z > 0.05) return sampleUnitShaded(a, s - 1, v, panelShade, W, H)
        }
      }
      const denR = sx * sn - f * ct
      if (Math.abs(denR) >= 1e-4) {
        const s = (sx * D - f) / denR
        if (s >= 0 && s <= 1) {
          const z = D - s * sn
          const v = sy * z / f
          if (v >= -1 && v <= 1 && z > 0.05) return sampleUnitShaded(a, 1 - s, v, panelShade, W, H)
        }
      }
      return shadePixel(b[y][x], backShade)
    })
}

/** A tips away about its bottom edge while B slides down over it. The hinge
 *  goes at the bottom so that the end of A which travels — its top — recedes
 *  into exactly the space B is arriving from; hinged at the top instead, A
 *  lifts off the bottom of the frame and opens a black band there that B does
 *  not reach until the last moment. A hinge line never moves at all, so a
 *  tipping slab can never clear the frame on its own: B arriving in front is
 *  what makes the ending exact rather than a residual strip. */
const TILT_DEPTH = 3
/** Just past 80 degrees: far enough that the slab reads as lying down. */
const TILT_MAX_ANGLE = 1.4
/** B's start, in frame half-heights above the top edge. Far enough up that none
 *  of it shows at t=0 even after its approach magnifies it. */
const TILT_SLIDE = 2.6
/** Extra depth B closes over the slide, so it grows slightly as it lands. */
const TILT_APPROACH = 0.8

function evalTilt(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const phi = tt * TILT_MAX_ANGLE
  const ct = Math.cos(phi), sn = Math.sin(phi)
  const D = TILT_DEPTH, f = TILT_DEPTH
  const zb = D + TILT_APPROACH * (1 - tt)
  const dy = -TILT_SLIDE * (1 - tt)
  const shadeB = depthShade(zb / f)
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const sx = (x + 0.5 - cx) / cx, sy = (y + 0.5 - cy) / cy
      // B is in front of the tipping slab everywhere, so it is tested first.
      const bu = sx * zb / f, bv = sy * zb / f - dy
      if (bu >= -1 && bu <= 1 && bv >= -1 && bv <= 1) {
        return sampleUnitShaded(b, bu, bv, shadeB, W, H)
      }
      // s is the distance from the bottom hinge up the slab, 0..2 across it.
      const den = f * ct + sy * sn
      if (Math.abs(den) < 1e-4) return BLACK_PIXEL
      const s = (f - sy * D) / den
      if (s < 0 || s > 2) return BLACK_PIXEL
      const z = D + s * sn
      if (z < 0.05) return BLACK_PIXEL
      const u = sx * z / f
      if (u < -1 || u > 1) return BLACK_PIXEL
      return sampleUnitShaded(a, u, 1 - s, depthShade(z / f), W, H)
    })
}

/** Camera distance and focal length in one, so a leaf lying flat is the identity. */
const LEAF_DEPTH = 3

/**
 * Half of A folds over the centre line toward the viewer and lands as half of
 * B, like a split-flap board (`flap`: the top half falls) or a book page (the
 * right half turns to the left). The leaf carries A on its front and B on its
 * back; under it, B's half is uncovered and A's other half is covered.
 */
function evalLeaf(a: Frame, b: Frame, tt: number, flap: boolean, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const theta = tt * Math.PI
  const ct = Math.cos(theta), sn = Math.sin(theta)
  const D = LEAF_DEPTH
  const back = tt >= 0.5
  const src = back ? b : a
  const leafShade = facingShade(Math.abs(ct))
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const sx = (x + 0.5 - cx) / cx, sy = (y + 0.5 - cy) / cy
      // p runs across the hinge, negative on the side the leaf starts from.
      const p = flap ? sy : -sx, q = flap ? sx : sy
      const den = p * sn - D * ct
      if (Math.abs(den) >= 1e-4) {
        // s is the distance from the hinge along the leaf.
        const s = p * D / den
        if (s >= 0 && s <= 1) {
          const r = q * (D - s * sn) / D
          const v = back ? s : -s
          return sampleUnitShaded(src, flap ? r : -v, flap ? v : r, leafShade, W, H)
        }
      }
      // The half being uncovered comes into the light; the other falls into the
      // leaf's shadow. Each is fully lit at the end where it fills its half.
      return p < 0
        ? shadePixel(b[y][x], 0.5 + 0.5 * tt)
        : shadePixel(a[y][x], 1 - 0.5 * tt)
    })
}

/** Square tiles each flip like a card, in a wave from the top left. The flip is
 *  orthographic: a tile is a few pixels wide, too small for perspective to show. */
function evalTileFlip(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const size = Math.max(4, Math.floor(Math.min(W, H) / 4))
  const last = Math.max(1, Math.floor((W - 1) / size) + Math.floor((H - 1) / size))
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const tx = Math.floor(x / size), ty = Math.floor(y / size)
      // Each tile turns over a third of the transition, later the further it is along
      // the wave; the last one finishes exactly at t=1.
      const local = Math.max(0, Math.min(1, tt * 3 - 2 * (tx + ty) / last))
      const ct = Math.abs(Math.cos(local * Math.PI))
      const half = Math.min(size, W - tx * size) / 2
      const mid = tx * size + half
      const u = (x + 0.5 - mid) / Math.max(1e-4, ct)
      if (u < -half || u > half) return BLACK_PIXEL
      return sampleShaded(local >= 0.5 ? b : a, mid + u - 0.5, y, facingShade(ct), W, H)
    })
}

/** A spins half a turn as it falls away to a vanishing point, uncovering B. The
 *  rotation is in pixels, so the slab stays rectangular on a wide panel. */
function evalSpinAway(a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const cx = W / 2, cy = H / 2
  const theta = tt * Math.PI
  const z = 1 / Math.max(1e-4, 1 - tt * tt)
  const ct = Math.cos(theta) * z, sn = Math.sin(theta) * z
  const shadeA = depthShade(z), shadeB = 0.5 + 0.5 * tt
  return buildFrame(W, H, (x, y) => {
      if (tt <= 0) return { ...a[y][x] }
      if (tt >= 1) return { ...b[y][x] }
      const ox = x + 0.5 - cx, oy = y + 0.5 - cy
      const fx = ox * ct + oy * sn + cx - 0.5, fy = oy * ct - ox * sn + cy - 0.5
      if (fx >= -0.5 && fx < W - 0.5 && fy >= -0.5 && fy < H - 0.5) return sampleShaded(a, fx, fy, shadeA, W, H)
      return shadePixel(b[y][x], shadeB)
    })
}

// Dispatch one of the 26 A→B transition styles (the Transition node + the
// Pattern Master both composite through this). Unknown type → crossfade.
export function compositeTransition(
  type: string, a: Frame, b: Frame, tt: number, W = DEFAULT_W, H = DEFAULT_H,
  opts: { dir?: string; axis?: string; tileSize?: number; count?: number; turns?: number } = {},
): Frame {
  const dir = opts.dir ?? 'right'
  const axis = opts.axis ?? 'horizontal'
  const tileSize = Math.max(1, Math.round(opts.tileSize ?? 4))
  const count = Math.max(1, Math.round(opts.count ?? 4))
  const turns = Math.max(1, opts.turns ?? 2)
  switch (type) {
    case 'wipe':         return evalWipe(a, b, tt, dir, W, H)
    case 'dissolve':     return evalDissolve(a, b, tt, W, H)
    case 'iris':         return evalIris(a, b, tt, W, H)
    case 'clockwipe':    return evalClockWipe(a, b, tt, W, H)
    case 'push':         return evalPush(a, b, tt, dir, W, H)
    case 'checkerboard': return evalCheckerboard(a, b, tt, tileSize, W, H)
    case 'diagonal':     return evalDiagonal(a, b, tt, W, H)
    case 'fadeblack':    return evalFadeThroughBlack(a, b, tt)
    case 'fadewhite':    return evalFadeThroughWhite(a, b, tt)
    case 'blinds':       return evalBlinds(a, b, tt, count, axis, W, H)
    case 'ripple':       return evalRippleWipe(a, b, tt, W, H)
    case 'spiral':       return evalSpiralWipe(a, b, tt, turns, W, H)
    case 'curtain':      return evalCurtain(a, b, tt, axis, W, H)
    case 'scanlines':    return evalScanLines(a, b, tt, W, H)
    case 'zoom':         return evalZoom(a, b, tt, W, H)
    case 'dolly':        return evalDolly(a, b, tt, W, H)
    case 'flip':         return evalFlip(a, b, tt, W, H)
    case 'cube':         return evalCube(a, b, tt, W, H)
    case 'door':         return evalDoor(a, b, tt, W, H)
    case 'tilt':         return evalTilt(a, b, tt, W, H)
    case 'cuberoll':     return evalCube(a, b, tt, W, H, true)
    case 'splitflap':    return evalLeaf(a, b, tt, true, W, H)
    case 'pageturn':     return evalLeaf(a, b, tt, false, W, H)
    case 'tileflip':     return evalTileFlip(a, b, tt, W, H)
    case 'spinaway':     return evalSpinAway(a, b, tt, W, H)
    default:             return blendFrame(a, b, tt, W, H)   // crossfade
  }
}

interface ShowState {
  /**
   * Where the LEDs are heading, through the shared selection contract: the
   * held pattern, or the one a running transition is heading for. A panel
   * names this, so a step is named the moment it lands.
   */
  sel: PatternSelectionState
  /** The held pattern, which is the outgoing one while a transition runs. */
  base: PatternCursor
  /** The pattern a running transition is heading for. */
  next: PatternCursor
  /** The collection as last seen, so a reader can resolve the selection
   *  without re-deriving it from the graph. */
  ids: readonly string[]
  phase: 'hold' | 'trans'
  start: number; trans: string; lastBeat: boolean
  /** The set playing behind a Pattern Set Switch, and the pattern each one was left on. */
  set: 0 | 1
  setLast: [string, string]
  /** How far the picture is made of patterns that `listens` names, 0 to 1. */
  listening: number
  /** The current hold: normal, a dwell, or one change of a burst. */
  hold: PatternHold
  /** The track's energy and recent range, for Energy Pacing. */
  paceEnergy: PacingEnergy
  seed: number
  lastTime?: number
  /** The most recent beat-triggered particle burst, if any — style/colour are
   *  rolled once when the burst starts (randomStyle/randomColor) so they stay
   *  fixed for the burst's lifetime instead of re-rolling every frame. */
  burst?: { t: number; style: number; color: RGB }
  /** Where the sparks are in their volley-then-rest cycle (playerDynamics.ts). */
  volley: ParticleVolley
  /** The silence fade, 0 (black) to 1, following the track's mean band energy
   *  the way the firmware's `audioFade` does. Starts where the track already
   *  is, so a show opened mid-song shows its pattern at once. */
  audioFade: number
  /** Sequence cursor. Unused in every other order. */
  sequence: SequenceCursor
  /** Restart epoch per group, in the preview's tick clock. */
  entryEpoch: Record<string, { tick: number; elapsed: number }>
  /** Group cleared on the next restart render. */
  entryClear: string | null
  /** The picture last shown, before overlays, and the frames it has been held for (`FIRST_FRAME_HOLD`). */
  shown?: Frame
  heldFrames?: number
  /** Length of the transition that is running. */
  transSec: number
  /** Sampled role and named-input values for the current sequence step. */
  roles: Record<string, number>
  roleFrom: Record<string, number>
}
export interface PatternShowSelection {
  /** The held pattern, which is the outgoing one while a transition runs. */
  currentIndex: number
  nextIndex: number
  transitioning: boolean
}
interface ShowOpts {
  /** Off, only the cursor moves the show. Absent means on. */
  autoChange?: boolean
  minTime: number; maxTime: number; transSec: number; pool: string[]; beatEnabled: boolean
  beatTransitions?: boolean
  /** Hold pacing (patternPacing.ts). Absent means plain random holds. */
  energyPacing?: boolean
  dwellsAndBursts?: boolean
  particles: boolean; particleStyle: number; particleColor: RGB; particleIntensity: number
  randomStyle: boolean; randomColor: boolean
  particleSpacing: ParticleSpacing
  /** Mean band energy a beat needs before it may burst (0 = no gate). */
  particleEnergyGate: number
  seed: number
  /**
   * How the next pattern is chosen. Absent means random, which is what the
   * generative show has always done. Both players can ask for collection order.
   */
  order?: PatternSlideshowOrder
  /**
   * Mean band energy of the audio driving the show, 0 to 1, or null when no
   * audio is wired. With audio, each audio-reactive pattern fades to black
   * during silence (see playerDynamics.ts); patterns that do not listen keep
   * playing. The firmware's generic player does the same per pattern.
   */
  audioEnergy: number | null
  /** Whether a collected pattern listens to audio, by group id. */
  audioReactive: (groupId: string) => boolean
  /** Which patterns count towards `ShowState.listening`; absent counts none. */
  listens?: (groupId: string) => boolean
  /** Two sets behind a Pattern Set Switch; the ids are A's then B's. */
  set?: ActivePatternSet
  /** Weights, energy tags and entry policy, aligned with the collection. */
  profiles?: CollectionProfiles
  /**
   * By group id, whether the firmware compiles that pattern's entry reset
   * (deviceEntryResets.ts). A Restart pattern answered false plays as Resume,
   * as on the device; a pattern with no answer yet restarts.
   */
  entryReset?: Readonly<Record<string, boolean>>
  /** Steps used when `order` is Sequence. Empty holds the current pattern. */
  sequence?: readonly PatternStep[]
  /** Music Player beat holds. A slideshow always counts seconds. */
  countBeats?: boolean
  /** Next/Previous, consumed here so a sequence does not also walk the collection. */
  stepDelta?: number
  /** Music Player turns this on when the collection has energy tags. */
  applyEnergyBands?: boolean
  /** Preview clocks. Absent leaves the pattern on the evaluator's own tick. */
  clockTick?: number
  clockElapsed?: number
  /** Touches a resume pattern that is not on screen, so the 30s sweep keeps it. */
  keepAlive?: (groupId: string) => void
  /** Whether the pattern's frame is still a placeholder (a Code node's first answer is on its way). */
  awaitingFirstFrame?: (groupId: string) => boolean
}

/** Read the current selection of a live PatternMaster by its evaluator state key.
 *  Root-level PatternMaster nodes use their node id as the key. */
export function getPatternShowSelection(key: string): PatternShowSelection | null {
  const st = patternShowState.get(key)
  if (!st) return null
  return {
    currentIndex: st.base.index,
    nextIndex: st.next.index,
    transitioning: st.phase === 'trans',
  }
}

/** Latest semantic controls consumed by a Music Player. */
export function getMusicPlayerControls(key: string): PlayerControls | null {
  return musicPlayerRuntimeState.get(key)?.controls ?? null
}

// The generative show: hold a random pattern for a random dwell in
// [minTime, maxTime] (paced by patternPacing.ts), then transition (a random style from `pool`) into another
// random pattern. Beat Transitions waits for a fresh beat after the dwell.
// `render(groupId)` rasterises a pattern's subgraph to a frame.
// ── Particle-burst overlay ────────────────────────────────────────────────────
// A burst spawns PARTICLE_COUNT short-lived colored sparks that fade out, in one
// of the PARTICLE_STYLES motions. The motion is a pure function of burst time +
// spark index (deterministic), so the browser preview (showPreview re-exports
// this) and the firmware (PARTICLE_STYLE_SWITCH_CPP) spawn the same sparks. Keep
// the two switches in sync.
export const PARTICLE_LIFE_MS = 600
export const PARTICLE_COUNT = 16
const P_TAU = Math.PI * 2

function particlePrnd(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453
  return s - Math.floor(s)
}

/** Additive spark overlay (0–255 per channel, pre-brightness) for a burst that
 *  started at `burstTms`, or null when outside its lifetime. `intensity` 0–1. */
export function renderParticleBurst(
  burstTms: number, timeMs: number, intensity: number, style: number, col: RGB,
  W = DEFAULT_W, H = DEFAULT_H,
): Frame | null {
  if (timeMs < burstTms || timeMs >= burstTms + PARTICLE_LIFE_MS) return null
  const ov = blankFrame(W, H)
  const ageSec = (timeMs - burstTms) / 1000
  const f = (timeMs - burstTms) / PARTICLE_LIFE_MS
  const cx = W * 0.5, cy = H * 0.5, maxR = Math.min(W, H) * 0.5
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const base = burstTms * 0.001 + i * 7.13
    const r1 = particlePrnd(base + 1), r2 = particlePrnd(base + 2), r3 = particlePrnd(base + 3), r4 = particlePrnd(base + 4)
    let x: number, y: number, bri = 1 - f
    switch (style) {
      case 1:  // rain
        x = r1 * W + (r4 - 0.5) * 2 * ageSec
        y = r2 * H * 0.5 + (4 + r3 * 6) * ageSec
        break
      case 2: {  // explode
        const a = r1 * P_TAU, sp = 2 + r2 * 6
        x = cx + Math.cos(a) * sp * ageSec; y = cy + Math.sin(a) * sp * ageSec
        break
      }
      case 3: {  // fireworks
        const a = r1 * P_TAU, sp = 3 + r2 * 5
        x = cx + (r3 - 0.5) * W * 0.3 + Math.cos(a) * sp * ageSec
        y = cy + Math.sin(a) * sp * ageSec + 4 * ageSec * ageSec
        bri = (1 - f) * (1 - f)
        break
      }
      case 4: {  // swirl
        const a = r1 * P_TAU + 6 * ageSec, rad = (0.15 + f * 0.85) * maxR
        x = cx + Math.cos(a) * rad; y = cy + Math.sin(a) * rad
        break
      }
      case 5:  // twinkle
        x = r1 * W; y = r2 * H
        bri = Math.max(0, 1 - Math.abs(f - r3) * 3)
        break
      case 6: {  // ring
        const a = r1 * P_TAU, rad = f * maxR
        x = cx + Math.cos(a) * rad; y = cy + Math.sin(a) * rad
        bri = (1 - f) * 1.25
        break
      }
      case 7:  // fountain
        x = cx + (r1 - 0.5) * 10 * ageSec
        y = H - 1 - (3 + r2 * 6) * ageSec + 5 * ageSec * ageSec
        break
      case 8: {  // helix
        const a = (i % 2) * Math.PI + r1 * 0.7 + ageSec * 9
        x = cx + Math.cos(a) * maxR * 0.55
        y = H - 1 - f * (H + 2) + (r2 - 0.5) * 2
        break
      }
      case 9:  // meteor
        x = -2 + f * (W + 6) - r1 * 5
        y = r2 * H + x * 0.35 + (r3 - 0.5) * 2
        bri = (1 - r1 * 0.7) * (1 - f * 0.5)
        break
      case 10:  // confetti
        x = r1 * W + Math.sin(ageSec * 7 + r3 * P_TAU) * 1.5
        y = (r2 * H + ageSec * (2 + r4 * 4)) % H
        bri = (1 - f) * (0.55 + 0.45 * Math.sin(ageSec * 12 + r3 * P_TAU) ** 2)
        break
      case 11:  // sparkle — fast twinkle drizzling slowly down
        x = r1 * W + (r4 - 0.5)
        y = r2 * H * 0.3 + ageSec * (2 + r3 * 3)
        bri = Math.max(0, Math.sin(ageSec * (30 + r3 * 30) + r4 * P_TAU)) * (1 - f)
        break
      case 12: {  // comet — one shared Lissajous head with a fading trail of sparks
        const trailT = ageSec - (i / PARTICLE_COUNT) * 0.4
        const tt = Math.max(0, trailT)
        x = W * 0.5 + 0.42 * (W - 1) * Math.sin(tt * 8.0)
        y = H * 0.5 + 0.42 * (H - 1) * Math.sin(tt * 5.5 + 1.3)
        bri = trailT < 0 ? 0 : (1 - f) * (1 - i / PARTICLE_COUNT)
        break
      }
      case 13:  // snow — slow fall with a gentle horizontal sway
        x = r1 * W + Math.sin(ageSec * 1.5 + r4 * P_TAU) * 1.3
        y = r2 * H * 0.5 + ageSec * (1.2 + r3 * 1.3)
        bri = (1 - f) * (0.6 + 0.4 * r4)
        break
      case 14:  // gravity — drops from the top, accelerating as they fall
        x = r1 * W + (r4 - 0.5)
        y = r2 * H * 0.35 + 5.5 * ageSec * ageSec
        break
      case 15: {  // bubbles — buoyant rise with a wobble, popping partway up
        x = r1 * W + Math.sin(ageSec * 3 + r4 * P_TAU)
        y = (H - 1) - ageSec * (2 + r2 * 2)
        const popT = 0.3 + r3 * 0.5
        bri = f < popT ? 1 - f : 0
        break
      }
      case 16: {  // vortex — spirals inward toward the centre, spinning faster as it collapses
        const a = r1 * P_TAU + (2 + f * 10) * ageSec, rad = (1 - f * 0.85) * maxR
        x = cx + Math.cos(a) * rad; y = cy + Math.sin(a) * rad
        break
      }
      case 17: {  // galaxy — two curved arms turning as they open out
        const a = (i % 2) * Math.PI + i * 0.16 + ageSec * 5
        const rad = (0.3 + f * 0.7) * maxR * (i + 1) / PARTICLE_COUNT
        x = cx - 0.5 + Math.cos(a) * rad; y = cy - 0.5 + Math.sin(a) * rad
        bri = (1 - f) * (1 - 0.5 * i / PARTICLE_COUNT)
        break
      }
      case 18: {  // starburst — eight even rays, each a lead spark and a follower
        const a = (i % 8) * P_TAU / 8, rad = f * maxR * (i < 8 ? 1 : 0.6)
        x = cx - 0.5 + Math.cos(a) * rad; y = cy - 0.5 + Math.sin(a) * rad
        bri = (1 - f) * 1.25
        break
      }
      case 19:  // wave — a line across the full width, rolling sideways
        x = (i + 0.5) / PARTICLE_COUNT * W - 0.5
        y = cy - 0.5 + Math.sin(i * 0.6 - ageSec * 10) * H * 0.35
        break
      case 20: {  // heart — an outline that swells once and settles
        const a = (i + 0.5) / PARTICLE_COUNT * P_TAU
        const k = (0.55 + 0.45 * Math.sin(f * Math.PI)) * maxR / 17
        x = cx - 0.5 + 16 * Math.sin(a) ** 3 * k
        y = cy - 0.5 - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5) * k
        break
      }
      case 21: {  // atom — three tilted orbits, each with one electron and its tail
        const lag = Math.floor(i / 3), tilt = (i % 3) * Math.PI / 3
        const a = (i % 3) * P_TAU / 3 + ageSec * 11 - lag * 0.25
        const ox = Math.cos(a) * maxR * 0.95, oy = Math.sin(a) * maxR * 0.35
        x = cx - 0.5 + ox * Math.cos(tilt) - oy * Math.sin(tilt)
        y = cy - 0.5 + ox * Math.sin(tilt) + oy * Math.cos(tilt)
        bri = (1 - f) * (1 - lag * 0.15)
        break
      }
      case 22: {  // bounce — balls dropping to the floor and bouncing lower each time
        const lift = Math.abs(Math.cos(f * 7.85 + r2 * 0.8)) * (1 - 0.7 * f) * (0.6 + 0.4 * r3)
        x = r1 * (W - 1)
        y = (H - 1) * (1 - lift)
        break
      }
      case 23: {  // lightning — one jagged bolt, top to bottom, that strikes twice
        const strike = particlePrnd(burstTms * 0.001 + 9)
        x = (0.25 + 0.5 * strike) * (W - 1) + (r1 - 0.5) * W * 0.3
        y = (i + 0.5) / PARTICLE_COUNT * H - 0.5
        bri = f < 0.2 ? 1 - f * 3 : f < 0.3 ? 0 : 1 - f
        break
      }
      case 24: {  // cannons — arcs fired inward from both bottom corners
        const reach = (0.3 + 0.5 * r1) * W * f
        x = i % 2 ? W - 1 - reach : reach
        y = H - 1 - (2 + 0.8 * r2) * H * f + 2.2 * H * f * f
        break
      }
      default:  // rise
        x = r1 * W + (r3 - 0.5) * 8 * ageSec
        y = r2 * H + (-(1 + r4 * 3)) * ageSec + 3 * ageSec * ageSec
        break
    }
    const xi = Math.round(x), yi = Math.round(y)
    if (xi < 0 || xi >= W || yi < 0 || yi >= H) continue
    const b = intensity * Math.max(0, Math.min(1, bri))
    const cell = ov[yi][xi]
    cell.r = Math.min(255, cell.r + col.r * b)
    cell.g = Math.min(255, cell.g + col.g * b)
    cell.b = Math.min(255, cell.b + col.b * b)
  }
  return ov
}

/**
 * Rasterise one collected pattern (a group) to a frame.
 *
 * Shared by the two nodes that run a collection — the Music Player and the
 * Pattern Slideshow — because "what a collected pattern is" must not be two
 * answers. Namespaced per pattern so stateful nodes in a reused group do not
 * clash, and the workspace's trust is passed straight through: an untrusted
 * show must not run formula or Code nodes just because they sit inside a
 * collected pattern group.
 */
interface CollectedPatternCtx {
  groups: GroupRegistry
  groupStack: ReadonlySet<string>
  instancePrefix: string
  nodeId: string
  tick: number
  /** Unscaled elapsed tick for any real-time scheduler nested in the group. */
  elapsedTick: number
  W: number
  H: number
  trusted: boolean
  capabilityNodes: readonly StudioNode[]
  audioOverride: AudioOverride | null
  /** Live audio for the patterns inside, or null when they get none. */
  audio: AudioSignal | null
  evaluateGraph: EvaluateGraph
}

/** Set by evalPatternShow immediately before each collected render. */
interface PatternEntryDirective {
  groupId: string
  policy: PatternEntryPolicy
  /** Restart clears this pattern's state on this frame. */
  clear: boolean
  /** When false the evaluator's own tick is the pattern clock. */
  rebase: boolean
  tick: number
  elapsedTick: number
  inputs: Record<string, number>
}

let patternEntryDirective: PatternEntryDirective | null = null

/**
 * How the collected pattern at `index` enters, as the device plays it: Resume
 * where the collection says so, and where the firmware has nothing to reset
 * for a Restart pattern (it then draws on the show clock, state kept).
 */
function entryPolicyAt(o: ShowOpts, ids: readonly string[], index: number): PatternEntryPolicy {
  if (o.profiles?.entry[index] === 'resume') return 'resume'
  return o.entryReset?.[ids[index]] === false ? 'resume' : 'restart'
}

function wiredProfiles(
  nodes: readonly StudioNode[],
  edges: readonly { target: string; targetHandle?: string | null; source: string }[],
  nodeId: string,
  ids: readonly string[],
): CollectionProfiles {
  const link = edges.find((edge) => edge.target === nodeId && edge.targetHandle === 'patternset')
  const source = link ? nodes.find((node) => node.id === link.source) : undefined
  return collectionProfiles(ids, (source?.data.properties ?? {}) as CollectionProfileProps)
}

/** Most frames a show holds its picture while a Code node's first answer is on its way: half a second at 30 fps. */
const FIRST_FRAME_HOLD = 15

function renderCollectedPattern(gid: string, ctx: CollectedPatternCtx): Frame {
  const def = ctx.groups[gid]
  if (!def || ctx.groupStack.has(gid)) return blankFrame(ctx.W, ctx.H)
  const directive = patternEntryDirective?.groupId === gid ? patternEntryDirective : null
  const prefix = `${ctx.instancePrefix}${ctx.nodeId}/${gid}/`
  if (directive?.policy === 'resume') touchInstanceStatePrefix(prefix)
  if (directive?.policy === 'restart' && directive.clear) clearInstanceStateByPrefix(prefix)
  const groupInputs: Record<string, PortValue> = {
    ...(directive?.inputs ?? {}),
    ...(ctx.audio
      ? semanticAudioInputs({
          micBass: clamp01(Number(ctx.audio.bass ?? ctx.audio.micBass ?? 0)),
          micMids: clamp01(Number(ctx.audio.mids ?? ctx.audio.micMids ?? 0)),
          micTreble: clamp01(Number(ctx.audio.treble ?? ctx.audio.micTreble ?? 0)),
        })
      : {}),
  }
  if (ctx.audio) {
    for (const groupNode of def.nodes) {
      if (String(groupNode.data.nodeType ?? '') !== 'GroupInput') continue
      const paramId = String((groupNode.data.properties as { paramId?: string } | undefined)?.paramId ?? '')
      const outputType = ((groupNode.data.outputs as { dataType?: string }[] | undefined)?.[0]?.dataType) ?? ''
      if (paramId && outputType === 'audio') groupInputs[paramId] = ctx.audio
    }
  }
  return ctx.evaluateGraph(
    def.nodes, def.edges,
    directive?.rebase ? directive.tick : ctx.tick,
    ctx.W, ctx.H, ctx.groups,
    prefix,
    new Set([...ctx.groupStack, gid]), groupInputs, ctx.audioOverride,
    ctx.trusted, ctx.capabilityNodes,
    directive?.rebase ? directive.elapsedTick : ctx.elapsedTick,
  ) ?? blankFrame(ctx.W, ctx.H)
}

function evalPatternShow(
  key: string, ids: string[], render: (groupId: string) => Frame,
  beat: boolean, o: ShowOpts, t: number, W = DEFAULT_W, H = DEFAULT_H,
  // The player's selection, so its own advance and a user's step move the
  // same cursor. Without this the show kept a private one and a stepped
  // pattern changed only what the panel said.
  selection?: PatternSelectionState,
): Frame {
  const n = ids.length
  if (n === 0) return blankFrame(W, H)
  const sequential = o.order === 'Sequential'
  const sequencing = o.order === 'Sequence'
  const rnd = () => seededRandom(`${key}:show`, o.seed)
  const pacing = {
    minTime: o.minTime, maxTime: o.maxTime, transitionSec: o.transSec, energyPacing: sequencing ? false : o.energyPacing === true,
  }
  const allEntries: PickEntry[] = pickEntries(o.profiles ?? collectionProfiles(ids, {}))
  // The show picks only from the set in play, which without a Pattern Set
  // Switch is the whole collection.
  const range = o.set ? { first: o.set.start[o.set.active], count: o.set.count[o.set.active] } : { first: 0, count: n }
  const entries = o.set ? allEntries.slice(range.first, range.first + range.count) : allEntries
  const momentOf = (pace: { paceEnergy: PacingEnergy }): PickMoment => ({
    energy: o.applyEnergyBands && entries.some((entry) => entry.energy.length > 0)
      ? energyBandFromIntensity(pacingIntensity(pace.paceEnergy))
      : null,
    section: null,
  })

  /** The pattern a set opens on: the first in order, or a draw. */
  const openingIndex = (moment: PickMoment): number => range.first + (classicFormula(entries, moment)
    ? (sequential ? 0 : Math.floor(rnd() * range.count))
    : nextPatternIndex(entries, 0, moment, sequential ? 'opening' : 'first', rnd).index)

  let st = patternShowState.get(key)
  if (!st || st.seed !== o.seed) {
    // Only a new show or a re-seeded one starts over. A collection that gained
    // or lost a pattern used to land here too, which restarted the dwell and
    // jumped to a random pattern — editing the collection of a running show
    // interrupted the show.
    seededRngState.delete(`${key}:show`)
    st = { sel: selection ?? blankPatternSelection(), base: blankPatternCursor(), next: blankPatternCursor(), ids,
           phase: 'hold', start: t, hold: firstPatternHold(rnd), paceEnergy: blankPacingEnergy(), trans: 'crossfade', lastBeat: beat, seed: o.seed,
           volley: blankParticleVolley(),
           audioFade: o.audioEnergy === null ? 1 : silenceFadeTarget(o.audioEnergy),
           sequence: blankSequenceCursor(), entryEpoch: {}, entryClear: null, transSec: o.transSec,
           roles: {}, roleFrom: {}, set: o.set?.active ?? 0, setLast: ['', ''], listening: 0 }
    if (sequencing) {
      const opened = advanceSequence(o.sequence ?? [], st.sequence, entries, 0, t, false, o.countBeats === true, 0, rnd)
      st.sequence = opened.cursor
      updatePatternSelection(st.sel, { ids, setActive: opened.cursor.patternIndex })
    } else {
      updatePatternSelection(st.sel, { ids, setActive: openingIndex(momentOf(st)) })
    }
    st.base = { ...st.sel.active }
    const openedIndex = st.sel.active.index
    const openedId = ids[openedIndex]
    if (openedId && entryPolicyAt(o, ids, openedIndex) === 'restart') {
      if (o.clockTick !== undefined) st.entryEpoch[openedId] = { tick: o.clockTick, elapsed: o.clockElapsed ?? o.clockTick }
      st.entryClear = openedId
    }
  }

  // Every frame, because the collection can change under a running show. The
  // contract keeps playing the same pattern through a reorder and hands a
  // deleted pattern's slot to whatever took it.
  if (selection && st.sel !== selection) st.sel = selection
  updatePatternSelection(st.sel, { ids })
  reconcilePatternCursor(st.base, ids)
  reconcilePatternCursor(st.next, ids)
  st.ids = ids

  const policyAt = (index: number): PatternEntryPolicy => entryPolicyAt(o, ids, index)
  const beginEntry = (index: number) => {
    const gid = ids[index]
    if (!gid || policyAt(index) !== 'restart') return
    if (o.clockTick !== undefined) st.entryEpoch[gid] = { tick: o.clockTick, elapsed: o.clockElapsed ?? o.clockTick }
    st.entryClear = gid
  }
  for (let index = 0; index < n; index++) {
    if (policyAt(index) === 'resume') o.keepAlive?.(ids[index])
  }

  // The show only ever leaves the cursor where the LEDs are heading, so any
  // other value is a user's step. Holding, it gets the show's own transition.
  // Mid-transition it cuts: stepping fast lands on each pattern in turn rather
  // than queueing crossfades. The firmware applies the same rule to `cur` and
  // `nxt`.
  const headForCursor = () => {
    const target = st.sel.active.index
    // The same pattern can sit in both sets, and there is nothing to blend
    // between a pattern and itself.
    if (st.phase === 'hold' && !sequencing && ids[target] !== st.base.id) {
      st.next = { ...st.sel.active }
      st.trans = o.pool.length ? o.pool[Math.floor(rnd() * o.pool.length)] : 'crossfade'
      st.transSec = o.transSec
      st.phase = 'trans'
      st.start = t
      beginEntry(target)
    } else {
      const outgoing = st.base.index
      st.base = { ...st.sel.active }
      st.phase = 'hold'
      st.start = t
      st.hold = firstPatternHold(rnd)
      st.lastBeat = beat
      // Back to the outgoing pattern carries on with it rather than
      // restarting it, as the firmware's entry slot does.
      if (target !== outgoing) beginEntry(target)
    }
  }
  const heading = st.phase === 'trans' ? st.next : st.base
  if (st.sel.active.id !== heading.id) headForCursor()
  // Pattern Set Switch: leave the set where it is and go back to where the
  // other one was left, or to its opening pattern the first time. A set the
  // collections have moved from under the cursor lands the same way.
  if (o.set) {
    const { active } = o.set
    const at = st.sel.active.index
    if (active !== st.set || at < range.first || at >= range.first + range.count) {
      if (active !== st.set) st.setLast[st.set] = st.sel.active.id
      st.set = active
      const slots = ids.slice(range.first, range.first + range.count)
      const left = slots.indexOf(st.setLast[active] || st.sel.active.id)
      updatePatternSelection(st.sel, { ids, setActive: left >= 0 ? range.first + left : openingIndex(momentOf(st)) })
      headForCursor()
    }
  }
  // A seek starts a full cooldown for the new hold.
  if (t < (st.lastTime ?? st.start)) {
    st.base = { ...st.sel.active }
    st.phase = 'hold'
    st.start = t
    st.hold = firstPatternHold(rnd)
    st.lastBeat = beat
    // A sequence times its step from its own start, which is now in the future.
    st.sequence = { ...st.sequence, start: t, beats: 0 }
  }
  let cur = st.base.index
  // The 60 Hz frames this pass covers, so a time-based follower moves as far
  // at any preview rate as the sketch does at its own (none after a seek back).
  const passFrames = Math.max(0, t - (st.lastTime ?? t)) * 60
  // The firmware reads the same mean band energy; no audio leaves it neutral.
  if (o.audioEnergy !== null) pacingEnergyStep(st.paceEnergy, o.audioEnergy, (t - (st.lastTime ?? t)) * 1000)

  const beatEdge = o.beatEnabled && beat && !st.lastBeat
  st.lastBeat = beat
  // A beat also fires a particle burst (independent of the dwell-gated
  // pattern advance), if the node has particles enabled and the volley says
  // so: a few beats in a row each burst, then the sparks rest (see
  // playerDynamics.ts); on every beat they never cleared. Style/colour are
  // rolled once here (when randomStyle/randomColor are on) so they stay
  // fixed for the whole burst instead of changing every frame. The firmware
  // gates `_audioBeat` by the same volley.
  if (beatEdge && o.particles && particleEnergyPasses(o.audioEnergy, o.particleEnergyGate)
    && particleVolleyFire(st.volley, t * 1000, o.particleSpacing)) {
    st.burst = {
      t: t * 1000,
      style: o.randomStyle ? Math.floor(rnd() * PARTICLE_STYLES.length) : o.particleStyle,
      color: o.randomColor ? hsv(rnd() * 360, 1, 1) : o.particleColor,
    }
  }

  // The group inputs the steps drive. An input no step sets any more is let
  // go, and a new one starts where a full loop would have left it.
  const sequenceSteps = sequencing ? (o.sequence ?? []) : []
  const roleNames = sequenceRoleNames(sequenceSteps)
  for (const name of Object.keys(st.roles)) {
    if (!roleNames.includes(name)) { delete st.roles[name]; delete st.roleFrom[name] }
  }
  for (const name of roleNames) {
    if (!(name in st.roles)) st.roles[name] = st.roleFrom[name] = sequenceRoleStart(sequenceSteps, name)
  }

  // A sequence waits out a transition, but Next and Previous do not.
  const midTransition = st.phase === 'trans'
  if (sequencing && (!midTransition || Math.trunc(o.stepDelta ?? 0) !== 0)) {
    const advanced = advanceSequence(
      o.sequence ?? [], st.sequence, entries, midTransition ? st.next.index : cur,
      t, beatEdge, o.countBeats === true, o.stepDelta ?? 0, rnd,
    )
    st.sequence = advanced.cursor
    if (advanced.entered) st.roleFrom = { ...st.roles }
    const step = advanced.step
    if (advanced.entered && midTransition) {
      // Cut, as any step landing mid-transition does.
      const target = advanced.cursor.patternIndex
      // Either side of the transition is already running and keeps its state.
      if (target !== cur && target !== st.next.index) beginEntry(target)
      st.base = { index: target, id: ids[target] }
      updatePatternSelection(st.sel, { ids, setActive: target })
      st.phase = 'hold'
      st.start = t
      cur = target
    } else if (advanced.entered && advanced.cursor.patternIndex !== cur) {
      const target = advanced.cursor.patternIndex
      st.next = { index: target, id: ids[target] }
      // The cursor names where the LEDs are heading from the moment they set off.
      updatePatternSelection(st.sel, { ids, setActive: target })
      st.trans = step?.transition || 'crossfade'
      st.transSec = step?.transitionSec ?? o.transSec
      st.phase = 'trans'
      st.start = t
      beginEntry(target)
    }
  } else if (o.autoChange === false && st.phase === 'hold') {
    // Auto Change off: the hold never runs down, and starts afresh when the
    // switch comes back on.
    st.start = t
  } else if (st.phase === 'hold' && range.count > 1) {
    const timeUp = t >= st.start + patternHoldSeconds(st.hold, pacing, pacingIntensity(st.paceEnergy))
    if (timeUp && (!o.beatTransitions || beatEdge)) {
      // Sequential walks the collection in the order it was arranged; random
      // picks uniformly from everything except what is already showing.
      // Equal positive weights over the whole collection keep that expression,
      // including the one random draw, so a seeded slideshow replays.
      const moment = momentOf(st)
      const at = cur - range.first
      const target = range.first + (classicFormula(entries, moment)
        ? (at + 1 + (sequential ? 0 : Math.floor(rnd() * (range.count - 1)))) % range.count
        : nextPatternIndex(entries, at, moment, sequential ? 'sequential' : 'next', rnd).index)
      if (target !== cur) {
        st.next = { index: target, id: ids[target] }
        updatePatternSelection(st.sel, { ids, setActive: target })
        st.trans = o.pool.length ? o.pool[Math.floor(rnd() * o.pool.length)] : 'crossfade'
        st.transSec = o.transSec
        st.phase = 'trans'
        st.start = t
        beginEntry(target)
      }
    }
  }

  // Each input heads for the playing step's value over that step's ramp, from
  // what it held when the step began. Sampled every frame, through a
  // transition too, as the sketches do.
  if (sequenceSteps.length > 0) {
    const step = sequenceSteps[st.sequence.index % sequenceSteps.length]
    const rampMs = (step.rampSec ?? 0) * 1000
    const at = Math.max(0, (t - st.sequence.start) * 1000)
    for (const name of roleNames) {
      const to = stepRoleValue(step, name)
      if (to === undefined) continue
      const from = st.roleFrom[name]
      st.roles[name] = rampValue({ from, to, t: 0, rampMs }, from, at)
    }
  }

  // The frames the patterns drew. They are each pattern's own output, which
  // its node preview shows and a stateful pattern may keep, so the overlay
  // and fade below never write into one.
  const drawn: Frame[] = []
  const renderAt = (index: number): Frame => {
    const gid = ids[index]
    if (!gid) return blankFrame(W, H)
    const policy = policyAt(index)
    const epoch = st.entryEpoch[gid]
    const rebase = policy === 'restart' && epoch !== undefined && o.clockTick !== undefined
    patternEntryDirective = {
      groupId: gid,
      policy,
      clear: policy === 'restart' && st.entryClear === gid,
      rebase,
      tick: rebase ? o.clockTick! - epoch.tick : 0,
      elapsedTick: rebase ? (o.clockElapsed ?? o.clockTick!) - epoch.elapsed : 0,
      inputs: st.roles,
    }
    let frame = render(gid)
    if (st.entryClear === gid) st.entryClear = null
    // A Code node draws in a worker, so a pattern that has just started (or
    // restarted) returns a blank placeholder for a frame or two. The preview
    // keeps its last picture over that gap, as the device never shows it: the
    // sketch runs the code inline. Bounded, so code that never answers still
    // shows as blank.
    if (o.awaitingFirstFrame?.(gid) && st.shown && (st.heldFrames ?? 0) < FIRST_FRAME_HOLD) {
      st.heldFrames = (st.heldFrames ?? 0) + 1
      frame = st.shown
    } else {
      st.heldFrames = 0
    }
    drawn.push(frame)
    return frame
  }

  let frame: Frame
  // Progress of the running transition, for the silence fade below; null
  // while holding.
  let transitionProgress: number | null = null
  const listens = (index: number) => (o.listens?.(ids[index]) ? 1 : 0)
  st.listening = listens(cur)
  if (st.phase === 'trans') {
    const transSec = st.transSec
    const prog = transSec <= 0 ? 1 : Math.min(1, (t - st.start) / transSec)
    transitionProgress = prog
    st.listening += (listens(st.next.index) - st.listening) * prog
    const samePattern = ids[cur] === ids[st.next.index]
    frame = samePattern
      ? renderAt(cur)
      : compositeTransition(st.trans, renderAt(cur), renderAt(st.next.index), prog, W, H)
    if (prog >= 1) {
      st.base = { ...st.next }
      st.phase = 'hold'
      st.start = t
      if (!sequencing) st.hold = nextPatternHold(st.hold, rnd, o.dwellsAndBursts === true)
    }
  } else {
    frame = renderAt(cur)
  }
  patternEntryDirective = null
  st.shown = frame
  let ownFrame = !drawn.includes(frame)
  const writable = (): Frame => {
    if (!ownFrame) { frame = cloneFrame(frame); ownFrame = true }
    return frame
  }

  st.lastTime = t

  // Overlay a beat-triggered particle burst additively (pre-brightness), the
  // same sparks the firmware spawns on _audioBeat.
  if (o.particles && st.burst != null) {
    const ov = renderParticleBurst(st.burst.t, t * 1000, o.particleIntensity, st.burst.style, st.burst.color, W, H)
    if (ov) {
      const out = writable()
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const s = ov[y][x], px = out[y][x]
        px.r = Math.min(255, px.r + s.r); px.g = Math.min(255, px.g + s.g); px.b = Math.min(255, px.b + s.b)
      }
    }
  }

  // Silence fade: an audio-reactive pattern goes to black as the track goes
  // quiet and comes back as it returns, after the sparks so they fade with
  // it. Crossing from a listening pattern to one that does not fades the
  // factor with the transition. The firmware scales `leds` the same way.
  if (o.audioEnergy !== null) {
    st.audioFade = silenceFadeStep(st.audioFade, silenceFadeTarget(o.audioEnergy), passFrames)
    const fadeOf = (gid: string) => (o.audioReactive(gid) ? st.audioFade : 1)
    const fade = transitionProgress === null
      ? fadeOf(ids[cur])
      : fadeOf(ids[cur]) + (fadeOf(ids[st.next.index]) - fadeOf(ids[cur])) * transitionProgress
    if (fade < 1) {
      for (const row of writable()) for (const px of row) {
        px.r = Math.round(px.r * fade); px.g = Math.round(px.g * fade); px.b = Math.round(px.b * fade)
      }
    }
  }

  patternShowState.set(key, st)
  return frame
}

/** Per-pixel linear blend of two frames, m=0 → a, m=1 → b. */
function blendFrame(a: Frame, b: Frame, m: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const k = Math.max(0, Math.min(1, m))
  return buildFrame(W, H, (x, y) => {
      const pa = a[y]?.[x] ?? { r: 0, g: 0, b: 0 }
      const pb = b[y]?.[x] ?? { r: 0, g: 0, b: 0 }
      return {
        r: Math.round(pa.r * (1 - k) + pb.r * k),
        g: Math.round(pa.g * (1 - k) + pb.g * k),
        b: Math.round(pa.b * (1 - k) + pb.b * k),
      }
    })
}

/**
 * Timeline-as-a-node: cycles through its frame inputs, holding each for
 * `interval` seconds and crossfading into the next over the trailing `fade`
 * seconds. Stateless — fully determined by `t`.
 */
function evalSequencer(frames: (Frame | null)[], interval: number, fade: number, t: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const valid = frames.filter((f): f is Frame => f !== null)
  if (valid.length === 0) return blankFrame(W, H)
  if (valid.length === 1) return valid[0]

  const iv = Math.max(0.1, interval)
  const phase = t / iv
  const idx = Math.floor(phase) % valid.length
  const into = (phase - Math.floor(phase)) * iv          // seconds into this slot
  const fadeDur = Math.max(0, Math.min(fade, iv))
  if (fadeDur <= 0 || into < iv - fadeDur) return valid[idx]

  const m = (into - (iv - fadeDur)) / fadeDur            // 0 → 1 across the fade
  return blendFrame(valid[idx], valid[(idx + 1) % valid.length], m, W, H)
}

function semanticAudioInputs(audio: Pick<AudioOverride, 'micBass' | 'micMids' | 'micTreble'>): Record<string, PortValue> {
  return {
    bass: audio.micBass,
    mids: audio.micMids,
    treble: audio.micTreble,
    kick: audio.micBass,
    snare: audio.micMids,
    hihat: audio.micTreble,
    vocals: audio.micMids,
    reactivity: (audio.micBass + audio.micMids + audio.micTreble) / 3,
    beat: false,
    silence: audio.micBass + audio.micMids + audio.micTreble < 0.03,
  }
}

export const SHOW_EVALUATORS: NodeEvaluators = {
  // Bundled transitions (Crossfade / Wipe / Dissolve), selected by
  // `transitionType`. All blend frame A→B by `t`; `direction` only applies to
  // wipe. Keep in sync with cppGenerator's `Transition`.
  Transition({ input, num, W, H }, id, props) {
    const fa = input(id, 'a', null) as Frame | null
    const fb = input(id, 'b', null) as Frame | null
    const tt = transitionT(num(id, 't', props, 't', 0.5))
    const ca = fa ?? blankFrame(W, H)
    const cb = fb ?? blankFrame(W, H)
    return {
      frame: compositeTransition(String(props.transitionType ?? 'crossfade'), ca, cb, tt, W, H, {
        dir: String(props.direction ?? 'right'),
        axis: String(props.axis ?? 'horizontal'),
        tileSize: Number(props.tileSize ?? 4),
        count: Number(props.count ?? 4),
        turns: Number(props.turns ?? 2),
      }),
    }
  },
  ControlMap({ inputSourceType, input, elapsedT: t, stateKey, incoming, nodeMap }, id, props) {
    const key = stateKey(id)
    const nowMs = t * 1000
    let state = playerControlsState.get(key)
    if (!state || t < state.lastT) state = { lastT: t, buttons: {} }
    state.lastT = t
    // The edge rules live in state/player/transportBridge.ts so Transport Control
    // uses the identical ones — a display's Next and a panel-mounted Next
    // must not disagree about what a press is.
    const edgeSettings = normalizeButtonEdgeSettings(props)
    const button = (port: string, repeat: boolean): boolean => {
      const tap = toggleTapPress(`${key}:${port}`, incoming.get(`${id}:${port}`), nodeMap)
      if (tap !== null) return tap
      let bs = state!.buttons[port]
      if (!bs) {
        bs = blankButtonEdgeState(nowMs)
        state!.buttons[port] = bs
      }
      const settings = pressEdgeSettings(edgeSettings, inputSourceType(id, port))
      return buttonEdge(bs, Boolean(input(id, port, false)), nowMs, repeat, settings)
    }

    const upstreamValue = input(id, 'controlsIn', null)
    const upstream = isPlayerControls(upstreamValue) ? upstreamValue : null
    const volumeUp = button('volumeUp', true)
    const volumeDown = button('volumeDown', true)
    const brightnessUp = button('brightnessUp', true)
    const brightnessDown = button('brightnessDown', true)
    const playPause = button('playPause', false)
    const previous = button('previous', false)
    const next = button('next', false)
    const ledToggle = button('ledToggle', false)

    // Buttons step by one; the encoder steps by however many detents it
    // turned. Both, because a panel may have three buttons and no encoder.
    let patternSteps = (button('patternNext', true) ? 1 : 0) - (button('patternPrevious', true) ? 1 : 0)
    if (incoming.has(`${id}:patternSelect`)) {
      if (!state.patternEncoder) state.patternEncoder = blankPatternSelection()
      // Pattern Select takes a position in clicks (an Encoder's Position);
      // the selection counts steps, four a click, for its carry and re-seat.
      patternSteps += encoderSteps(state.patternEncoder, Number(input(id, 'patternSelect', 0)) * ENCODER_COUNTS_PER_STEP)
    }

    const controls: PlayerControls = {
      playPause: Boolean(upstream?.playPause) || playPause,
      previous: Boolean(upstream?.previous) || previous,
      next: Boolean(upstream?.next) || next,
      volumeDelta: (upstream?.volumeDelta ?? 0)
        + (volumeUp ? Math.max(0, Number(props.volumeStep ?? 0.05)) : 0)
        - (volumeDown ? Math.max(0, Number(props.volumeStep ?? 0.05)) : 0),
      ledToggle: Boolean(upstream?.ledToggle) || ledToggle,
      brightnessDelta: (upstream?.brightnessDelta ?? 0)
        + (brightnessUp ? Math.max(0, Number(props.brightnessStep ?? 0.05)) : 0)
        - (brightnessDown ? Math.max(0, Number(props.brightnessStep ?? 0.05)) : 0),
      patternSteps: (upstream?.patternSteps ?? 0) + patternSteps,
    }
    // Absolutes all follow one rule: wired here beats wired upstream, and
    // unwired stays absent so nothing downstream is overruled by silence.
    if (incoming.has(`${id}:volume`)) controls.volume = clamp01(Number(input(id, 'volume', 0)))
    else if (upstream?.volume != null) controls.volume = clamp01(upstream.volume)
    if (incoming.has(`${id}:brightness`)) controls.brightness = clamp01(Number(input(id, 'brightness', 0)))
    else if (upstream?.brightness != null) controls.brightness = clamp01(upstream.brightness)
    // A pattern chosen outright has no row here; one chosen upstream passes through as it came.
    if (upstream?.patternChoice != null) controls.patternChoice = upstream.patternChoice
    playerControlsState.set(key, state)
    return { controls }
  },
  SongInfo({ input }, id) {
    // The same envelope a panel takes, because it already carries a whole
    // SongInfo for the player arm. Anything else plugged in — a clock, a
    // slideshow, nothing at all — reports blanks rather than the last
    // track's readings, so an unwired field reads as "no music" instead of
    // as stale music.
    const signalValue = input(id, 'display', null)
    const signal = isDisplaySignal(signalValue) ? signalValue : null
    return songInfoOutputs(signal?.kind === 'player' ? signal.song : blankSongInfo())
  },
  PlayerParticles({ input }, id, props) {
    const colorIn = input(id, 'color', null)
    return {
      particleFx: {
        enabled: Boolean(input(id, 'enabled', Boolean(props.enabled))),
        style: particleStyleIndex(props.style),
        color: colorIn && typeof colorIn === 'object' && !Array.isArray(colorIn)
          ? colorIn as RGB
          : hexToRgb(String(props.color ?? '#ff8000')),
        intensity: clamp01(Number(input(id, 'intensity', Number(props.intensity ?? 0.8)))),
        randomColor: Boolean(input(id, 'randomColor', Boolean(props.randomColor))),
        randomStyle: Boolean(input(id, 'randomStyle', Boolean(props.randomStyle))),
        volleyBursts: particleVolleyBursts(props.volleyBursts),
        restMs: particleRestMs(props.restSec),
        energyGate: particleEnergyGate(props.energyGate),
      } satisfies PlayerParticles,
    }
  },
  PatternMaster({ inputSourceType, input, num, elapsedT, tick, elapsedTick, W, H, stateKey, incoming, nodeMap, groups, groupStack, instancePrefix, audioOverride, trusted, capabilityNodes, evaluateGraph, nodes, edges }, id, props) {
    const player = usePlayerTransport.getState()
    const track = player.transport ?? player.localTrack
    const posMs = playerPositionMs(player)
    const showTime = track ? posMs / 1000 : elapsedT
    let out: Record<string, PortValue> = {}
    const ids = (input(id, 'patternset', null) as string[] | null) ?? []
    const audioSignal = input(id, 'audio', null)
    const audio = isAudioSignal(audioSignal) ? audioSignal : null
    // Track time, warped so the patterns move with the music's loudness and tempo.
    const listens = ids.some((gid) => isAudioReactiveSubgraph(groups[gid]?.nodes ?? []))
    const patternTick = motionTick(stateKey(`${id}/motion`), track ? showTime * 60 : tick, listens ? audio : null)
    const beat = input(id, 'beat', Boolean(audio?.active && audio.beat)) as boolean
    const render = (gid: string): Frame => renderCollectedPattern(gid, {
      groups, groupStack, instancePrefix, nodeId: id, tick: patternTick, W, H,
      elapsedTick,
      trusted, capabilityNodes, audioOverride, audio, evaluateGraph,
    })
    // Transitions come from a wired TransitionPool (the same node type feeds
    // PerformanceGenerator); with nothing wired the show just crossfades.
    const wiredPool = input(id, 'transitions', null) as string[] | null
    const pool = wiredPool && wiredPool.length ? wiredPool : ['crossfade']
    const particleValue = input(id, 'particleFx', null)
    const particleFx = isPlayerParticles(particleValue) ? particleValue : null
    const timing = musicPlayerTiming({
      ...props,
      minTime: num(id, 'minTime', props, 'minTime', 4),
      maxTime: num(id, 'maxTime', props, 'maxTime', 12),
      transitionSec: num(id, 'transitionSec', props, 'transitionSec', 1),
      autoChange: Boolean(input(id, 'autoChange', props.autoChange !== false)),
      beatTransitions: Boolean(input(id, 'beatTransitions', props.beatTransitions === true)),
      energyPacing: Boolean(input(id, 'energyPacing', props.energyPacing === true)),
      dwellsAndBursts: Boolean(input(id, 'dwellsAndBursts', props.dwellsAndBursts === true)),
    })
    // Resolved once per frame: the pick table and the energy-band switch
    // below both read it.
    const profiles = wiredProfiles(nodes, edges, id, ids)
    const o = {
      ...timing,
      transSec: timing.transitionSec,
      pool,
      beatEnabled: incoming.has(`${id}:beat`) || Boolean(audio?.active),
      particles: particleFx?.enabled ?? false,
      particleStyle: particleFx?.style ?? 0,
      particleColor: particleFx?.color ?? { r: 255, g: 128, b: 0 },
      particleIntensity: particleFx?.intensity ?? 0.8,
      randomStyle: particleFx?.randomStyle ?? false,
      randomColor: particleFx?.randomColor ?? false,
      particleSpacing: {
        volleyBursts: particleFx?.volleyBursts ?? PARTICLE_VOLLEY_BURSTS,
        restMs: particleFx?.restMs ?? PARTICLE_REST_MS,
      },
      particleEnergyGate: particleFx?.energyGate ?? 0,
      seed: normalizedSeed(props.seed),
      order: asSlideshowOrder(props.order),
      // Mirrors the firmware: a decoder that is not live reads as silence.
      audioEnergy: audio
        ? audio.active
          ? clamp01((Number(audio.bass ?? audio.micBass ?? 0) + Number(audio.mids ?? audio.micMids ?? 0) + Number(audio.treble ?? audio.micTreble ?? 0)) / 3)
          : 0
        : null,
      audioReactive: (gid: string) => isAudioReactiveSubgraph(groups[gid]?.nodes ?? []),
      profiles,
      // What the firmware restarts, worked out on the main thread for a
      // root-level player (the only kind the sketch builds).
      entryReset: groupStack.size === 0 ? deviceEntryResets()[id] : undefined,
      sequence: asPatternSteps(props.sequence, ids),
      countBeats: timing.beatTransitions === true,
      applyEnergyBands: profiles.energyTags.some((tags) => tags.length > 0),
      stepDelta: 0,
      clockTick: patternTick,
      clockElapsed: elapsedTick,
      keepAlive: (gid: string) => touchInstanceStatePrefix(`${instancePrefix}${id}/${gid}/`),
      awaitingFirstFrame: (gid: string) => codeSandboxesAwaitingFirstFrame(`${instancePrefix}${id}/${gid}/`),
    }
    const key = stateKey(id)
    const controlsValue = input(id, 'controls', null)
    const bundleControls: PlayerControls = isPlayerControls(controlsValue)
      ? controlsValue
      : IDLE_PLAYER_CONTROLS
    let controls = combinePlayerControls(
      bundleControls,
      directPlayerActionControls(
        id, stateKey(`${id}/direct-actions`), playerControlActionPortsFor('player'),
        elapsedT, incoming, input, nodeMap, inputSourceType,
      ),
    )
    if (incoming.has(`${id}:volume`)) {
      controls = { ...controls, volume: clamp01(num(id, 'volume', props, 'volume', 1)) }
    }
    const runtime = applyPlayerTransportControls(
      key, controls, incoming.has(`${id}:volume`) ? null : clamp01(Number(props.volume ?? 1)),
    )

    // One selection per player. The show's own advance goes through it
    // too (inside evalPatternShow), so a stepped pattern and a
    // dwell-driven one cannot disagree about what is running.
    let selection = patternSelectionState.get(key)
    if (!selection) {
      selection = blankPatternSelection()
      patternSelectionState.set(key, selection)
    }
    const sequencing = o.order === 'Sequence'
    if (sequencing) o.stepDelta = controls.patternSteps
    // A sequence plays its own list of steps, so it plays no pattern chosen outright.
    updatePatternSelection(selection, {
      ids, step: sequencing ? 0 : controls.patternSteps, choice: sequencing ? null : controls.patternChoice,
    })

    const frame = evalPatternShow(key, ids, render, beat, o, showTime, W, H, selection)
    /*
     * What the browser honestly knows about the track. Tag fields stay
     * empty: the library has a filename and an analysis, not an ID3 frame,
     * and the case this feature exists for is a card of files the app has
     * never seen. Those are read by the player on the device.
     */
    // A show owns the player when one is selected; otherwise the preview
    // is playing its own playlist, and the file it has open is the track.
    // Tags come only with a local file; a show transport carries none.
    const tags = player.transport ? null : player.localTrack
    const songInfo = resolveSongInfo({
      title: track?.title ?? '',
      artist: tags?.artist ?? '',
      album: tags?.album ?? '',
      posMs,
      durationMs: track?.durationMs ?? 0,
      playing: player.playing,
      loaded: track !== null,
      volume: runtime.volume,
    })
    // Read *after* the show has run: its own advance moves the same cursor,
    // and publishing the pre-show snapshot left the panel a frame behind
    // the LEDs on the first frame of every collection.
    const selectionView = patternSelectionView(selection, ids)
    const graphNames = graphReadState().graphs
    const selectionValue: PatternSelectValue | null = ids.length > 0
      ? {
        ids,
        names: ids.map((gid) => graphNames[gid]?.name ?? ''),
        activeIndex: selectionView.activeIndex,
        count: selectionView.count,
      }
      : null

    // The per-field outputs and the envelope come from one reading, so a
    // panel and a custom UI cannot be told different things.
    const song = {
      ...songInfoOutputs(songInfo),
      display: {
        kind: 'player',
        song: songInfo,
        selection: selectionValue,
        // Undimmed, as the device's canvas is when its panel streams it.
        picture: frame,
      } satisfies DisplaySignal,
    }

    if (!runtime.ledEnabled) out = { ...song, frame: blankFrame(W, H) }
    else if (runtime.brightness < 1) {
      const dimmed = cloneFrame(frame)
      for (const row of dimmed) for (const px of row) {
        px.r *= runtime.brightness
        px.g *= runtime.brightness
        px.b *= runtime.brightness
      }
      out = { ...song, frame: dimmed }
    } else out = { ...song, frame }
    return out
  },
  PatternSlideshow({ inputSourceType, input, num, elapsedT, tick, elapsedTick, W, H, stateKey, incoming, nodeMap, groups, groupStack, instancePrefix, audioOverride, trusted, capabilityNodes, evaluateGraph, nodes, edges }, id, props) {
    // The same show as the Music Player with the music taken out. What is
    // shared is shared outright: one collected-pattern renderer, one
    // `evalPatternShow`, one selection contract, the player's timing. What
    // differs is only audio the patterns ignore unless asked.
    // A live Pattern Set Switch hands over both of its sets, A's patterns then
    // B's, as the sketch compiles them; anything else is one plain list.
    const sources = patternSetSources(nodes, edges, id)
    const ids = sources.sets
      ? sources.collections.flatMap(collectionPatternIds)
      : (input(id, 'patternset', null) as string[] | null) ?? []
    const set: ActivePatternSet | undefined = sources.sets
      ? { start: sources.sets.start, count: sources.sets.count, active: input(sources.sets.switchId, 'select', false) ? 1 : 0 }
      : undefined
    const wired = (port: 'minTime' | 'maxTime' | 'transitionSec', fallback: number) =>
      incoming.has(`${id}:${port}`) ? num(id, port, props, port, fallback) : null
    const wiredSwitch = (port: string) => incoming.has(`${id}:${port}`) ? Boolean(input(id, port, false)) : null
    const beatWired = incoming.has(`${id}:beat`)
    const settings = slideshowSettings(props, {
      minTime: wired('minTime', SLIDESHOW_DEFAULT_MIN_TIME),
      maxTime: wired('maxTime', SLIDESHOW_DEFAULT_MAX_TIME),
      transitionSec: wired('transitionSec', SLIDESHOW_DEFAULT_TRANSITION_SEC),
      // Beat Transitions has something to wait for: the Beat wire, or the
      // Audio wire's own detector. With neither it is off, as the node's
      // disabled row says, and the slideshow runs on its timer.
      beatSource: beatWired || incoming.has(`${id}:audio`),
      autoChange: wiredSwitch('autoChange'),
      audioReactive: wiredSwitch('audioReactive'),
      beatTransitions: wiredSwitch('beatTransitions'),
      energyPacing: wiredSwitch('energyPacing'),
      dwellsAndBursts: wiredSwitch('dwellsAndBursts'),
    })
    const audioSignal = input(id, 'audio', null)
    // Reactivity is a switch, not a consequence of wiring: a slideshow with
    // a microphone attached holds still until it is asked to react, because
    // the mode exists for patterns that should not twitch at room noise.
    const audio = settings.audioReactive && isAudioSignal(audioSignal) ? audioSignal : null
    // Beat Transitions and Energy Pacing read the same wire, and only with
    // Audio Reactive on (slideshowSettings turns them off without it). A
    // source that is not live reads as no audio, as it does for the Music
    // Player.
    const timingAudio = isAudioSignal(audioSignal) && audioSignal.active ? audioSignal : null
    // A wired Beat overrides the Audio wire's detector, as it does on the
    // Music Player; unwired, the live source's beat is the beat.
    const beat = beatWired ? Boolean(input(id, 'beat', false)) : Boolean(timingAudio?.beat)
    // Energy Pacing with nothing to measure stays off, as the firmware leaves
    // it out where there is no audio host.
    const energyPacing = settings.energyPacing && timingAudio !== null
    const render = (gid: string): Frame => renderCollectedPattern(gid, {
      groups, groupStack, instancePrefix, nodeId: id, tick, W, H,
      elapsedTick,
      trusted, capabilityNodes, audioOverride, audio, evaluateGraph,
    })
    const wiredPool = input(id, 'transitions', null) as string[] | null
    const pool = wiredPool && wiredPool.length ? wiredPool : ['crossfade']
    // Player Particles bursts on the beat whether or not Audio Reactive is
    // on: wiring an enabled overlay is itself the ask. The beat needs a
    // source — a Beat wire or a live Audio — as the Music Player's does.
    const particleValue = input(id, 'particleFx', null)
    const particleFx = isPlayerParticles(particleValue) ? particleValue : null
    const particles = particleFx?.enabled === true && (beatWired || timingAudio !== null)
    const key = stateKey(id)

    let selection = patternSelectionState.get(key)
    if (!selection) {
      selection = blankPatternSelection()
      patternSelectionState.set(key, selection)
    }
    const controlsValue = input(id, 'controls', null)
    const controls = combinePlayerControls(
      isPlayerControls(controlsValue) ? controlsValue : IDLE_PLAYER_CONTROLS,
      directPlayerActionControls(
        id, stateKey(`${id}/direct-actions`), playerControlActionPortsFor('engine'),
        elapsedT, incoming, input, nodeMap, inputSourceType,
      ),
    )
    const steps = controls ? Math.trunc(controls.patternSteps) : 0
    // A sequence walks one list, so it does not run across two sets; Checks
    // refuses the pair and the slideshow plays Random.
    const order = set && settings.order === 'Sequence' ? 'Random' : settings.order
    const sequencing = order === 'Sequence'
    const held = set && patternSetOf(set, selection.active.index)
    updatePatternSelection(selection, {
      // A pattern chosen outright moves the cursor as a step does, so a sequence takes neither.
      ids, step: sequencing ? 0 : steps, choice: sequencing ? null : controls.patternChoice,
      ...(set && held !== undefined ? { range: { start: set.start[held], count: set.count[held] } } : {}),
    })

    let frame = evalPatternShow(key, ids, render, beat, {
      minTime: settings.minTime,
      maxTime: settings.maxTime,
      transSec: settings.transitionSec,
      autoChange: settings.autoChange,
      pool,
      beatEnabled: beatWired || timingAudio !== null,
      beatTransitions: settings.beatTransitions,
      energyPacing,
      dwellsAndBursts: settings.dwellsAndBursts,
      countBeats: settings.beatTransitions,
      particles,
      particleStyle: particleFx?.style ?? 0,
      particleColor: particleFx?.color ?? { r: 255, g: 128, b: 0 },
      particleIntensity: particleFx?.intensity ?? 0.8,
      randomStyle: particleFx?.randomStyle ?? false,
      randomColor: particleFx?.randomColor ?? false,
      particleSpacing: {
        volleyBursts: particleFx?.volleyBursts ?? PARTICLE_VOLLEY_BURSTS,
        restMs: particleFx?.restMs ?? PARTICLE_REST_MS,
      },
      particleEnergyGate: particleFx?.energyGate ?? 0,
      seed: settings.seed,
      order,
      set,
      // Silence is the slideshow's own envelope below, so nothing fades here,
      // and energy tags do not narrow its picks. The energy is passed only
      // for Energy Pacing and the particles' Min Energy to read.
      audioEnergy: (energyPacing || particles) && timingAudio
        ? clamp01((timingAudio.micBass + timingAudio.micMids + timingAudio.micTreble) / 3)
        : null,
      audioReactive: () => false,
      listens: set && ((gid: string) => isAudioReactiveSubgraph(groups[gid]?.nodes ?? [])),
      profiles: sources.collections.length > 0 ? patternSourceProfiles(sources.collections) : collectionProfiles(ids, {}),
      entryReset: groupStack.size === 0 ? deviceEntryResets()[id] : undefined,
      sequence: asPatternSteps(props.sequence, ids),
      stepDelta: sequencing ? steps : 0,
      clockTick: tick,
      clockElapsed: elapsedTick,
      keepAlive: (gid: string) => touchInstanceStatePrefix(`${instancePrefix}${id}/${gid}/`),
      awaitingFirstFrame: (gid: string) => codeSandboxesAwaitingFirstFrame(`${instancePrefix}${id}/${gid}/`),
    }, elapsedT, W, H, selection)

    if (settings.audioReactive) {
      const energy = audio
        ? (audio.micBass + audio.micMids + audio.micTreble) / 3
        : 0
      const previousFade = patternSlideshowFadeState.get(key) ?? { level: 1, lastT: elapsedT }
      const level = advanceSlideshowSilenceFade(
        previousFade.level,
        energy,
        Math.max(0, elapsedT - previousFade.lastT),
      )
      patternSlideshowFadeState.set(key, { level, lastT: elapsedT })
      // With two sets one is usually the plain one, so only the patterns that
      // listen go dark in a quiet room.
      const shown = set ? 1 - (1 - level) * (patternShowState.get(key)?.listening ?? 1) : level
      if (shown <= 0) frame = blankFrame(W, H)
      else if (shown < 1) {
        const dimmed = cloneFrame(frame)
        for (const row of dimmed) for (const pixel of row) {
          pixel.r *= shown
          pixel.g *= shown
          pixel.b *= shown
        }
        frame = dimmed
      }
    } else {
      patternSlideshowFadeState.delete(key)
    }

    // Read after the show has run, for the same reason the player does:
    // its own advance moves this cursor, and publishing the pre-show
    // snapshot leaves a panel a frame behind the LEDs.
    const view = patternSelectionView(selection, ids)
    const graphNames = graphReadState().graphs
    const selectionValue: PatternSelectValue = ids.length > 0
      ? {
        ids,
        names: ids.map((gid) => graphNames[gid]?.name ?? ''),
        activeIndex: view.activeIndex,
        count: view.count,
      }
      : blankPatternSelectValue()

    return {
      frame,
      display: { kind: 'slideshow', selection: selectionValue, picture: frame } satisfies DisplaySignal,
    }
  },
  CrossfadeCycle({ input, t, W, H }, id, props) {
    const frames = [
      input(id, 'p0', null) as Frame | null,
      input(id, 'p1', null) as Frame | null,
      input(id, 'p2', null) as Frame | null,
      input(id, 'p3', null) as Frame | null,
    ]
    const interval = Number(props.interval ?? 4)
    const fade = Number(props.fade ?? 1)
    return { frame: evalSequencer(frames, interval, fade, t, W, H) }
  },
  // Outputs its absorbed patterns (group ids) as a patternset; the Show
  // Engine resolves each id via the group registry.
  PatternCollection(_c, _id, props) {
    return { patternset: (props.patternIds as string[] | undefined) ?? [] }
  },
  // A Pattern Slideshow reads both sets itself (`patternSetSources`); this is
  // the set in play, for anything that asks for a plain list. An empty side
  // falls back to the other.
  PatternSetSwitch({ input }, id, props) {
    const a = (input(id, 'a', null) as string[] | null) ?? []
    const b = (input(id, 'b', null) as string[] | null) ?? []
    const [chosen, other] = input(id, 'select', props.select === true) ? [b, a] : [a, b]
    return { patternset: chosen.length > 0 ? chosen : other }
  },
  // Outputs its toggled pool of extra transition styles; a Performance
  // Generator wired to it mixes them into its rule-based picks (resolved
  // live from the graph by musicStore, not through this frame-eval path —
  // this case just keeps the port well-defined for any generic probe).
  TransitionPool(_c, _id, props) {
    return { transitions: (props.transitions as string[] | undefined) ?? [] }
  },
  PerformanceGenerator({ inputSourceType, input, elapsedT: t, W, H, stateKey, incoming, nodeMap, groups, trusted, instancePrefix }, id) {
    // The show plays down the `frame` wire, as a Music Player's patterns do,
    // so the LED output and every frame node between draw it: the SD player
    // runs that post-chain on the show too. The node body owns the audio
    // clock and publishes the show and its position (showPlayback.ts); this
    // draws it there, from the bake when one fits, else live. A recording
    // passes its own position for its pass. With no show, nothing plays.
    //
    // `display` reports the track the body publishes to the shared transport;
    // a panel reads it the way it reads a Music Player's. The blackout and
    // dimming a bundle latches are kept for the level the panel reports; on
    // the device both apply, since the SD player sketch this graph builds is
    // the same one a Music Player builds.
    const key = stateKey(id)
    const playback = useShowPlayback.getState()
    let frame: Frame = blankFrame(W, H)
    if (playback.show && playback.nodeId === id) {
      const posMs = showPassPosition(instancePrefix) ?? playback.posMs
      // An untrusted collection renders live, where its formula nodes stay off.
      const baked = trusted || !playback.show.patternSet?.length ? bakedFrameAt(id, posMs) : null
      const renderer = showRenderer()
      if (baked && baked.length === H && baked[0]?.length === W) frame = baked
      else if (renderer) {
        let context = showRenderContexts.get(key)
        if (!context) showRenderContexts.set(key, context = renderer.createShowRenderContext())
        frame = renderer.renderShowFrame(
          playback.show, posMs, W, H, groups, playback.useGroupInputs, trusted, playback.entry, context,
        )
      }
    }
    const controlsValue = input(id, 'controls', null)
    const controls = combinePlayerControls(
      isPlayerControls(controlsValue) ? controlsValue : IDLE_PLAYER_CONTROLS,
      directPlayerActionControls(
        id, stateKey(`${id}/direct-actions`), playerControlActionPortsFor('performance'),
        t, incoming, input, nodeMap, inputSourceType,
      ),
    )
    const runtime = applyPlayerTransportControls(
      key, controls,
    )

    // Only the generator that actually owns the preview transport may
    // report a track. A second generator on the canvas is not playing this
    // one's song, and a panel wired to it must say so rather than mirror
    // whichever node happened to register last.
    const player = usePlayerTransport.getState()
    const owned = player.transport?.nodeId === id
    const songInfo = resolveSongInfo({
      title: owned ? player.transport?.title ?? '' : '',
      posMs: owned ? player.posMs : 0,
      durationMs: owned ? player.transport?.durationMs ?? 0 : 0,
      playing: owned && player.playing,
      loaded: owned,
      volume: runtime.volume,
    })

    // Which pattern the show is on, from the show file itself: the body
    // resolves it against the timeline and publishes it beside the
    // position. Unlike a Music Player there is no cursor to step here: the
    // timeline schedules the patterns.
    const ids = (input(id, 'patternset', null) as string[] | null) ?? []
    const activeIndex = owned && player.patternIndex >= 0
      ? Math.min(player.patternIndex, Math.max(0, ids.length - 1))
      : 0
    const graphNames = graphReadState().graphs
    const selection: PatternSelectValue | null = ids.length > 0
      ? {
        ids,
        names: ids.map((gid) => graphNames[gid]?.name ?? ''),
        activeIndex,
        count: ids.length,
      }
      : null

    return {
      frame,
      shows: null,
      display: { kind: 'player', song: songInfo, selection } satisfies DisplaySignal,
    }
  },
  SDCard() {
    return {}
  },
}
