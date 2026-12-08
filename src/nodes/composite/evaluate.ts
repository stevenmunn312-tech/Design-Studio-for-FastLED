import { type Frame, type RGB, hsv } from '../../state/palettes/ledColor'
import type { Field, NodeEvaluators } from '../../state/evaluator/types'
import {
  DEFAULT_W,
  DEFAULT_H,
  buildFrame,
  cloneFrame,
  rawBlankFrame,
  clamp01,
  blankFrame,
  byte,
  sampleFrame,
  addRgb,
  type FrameEdgeMode,
} from '../../state/evaluator/frames'
import { instanceState } from '../../state/evaluator/memory'
import { normalizedSeed, seededRandom } from '../../state/evaluator/random'
import { glitterBudget, glitterMode } from './glitter'
import {
  exactSource, exactTransformFrame, frameScale, frameTransformEdge, frameTransformMode, smoothSource, smoothTransformFrame,
} from './frameTransform'
import { wallpaperGroupIndex, wallpaperSpinRate } from '../../state/evaluator/symmetry'
import { speedPhase } from '../shared/speedClock'
import { TRAIL_MIN_STEP, fadeFrameToBlackBy, timedFadeSteps } from '../shared/trailFade'
import { TRAILS_REFERENCE_FPS } from './trails'
import { gammaVideoTable } from './gamma'
import { transformZoom } from './transformZoom'
import { ARRAY_COPIES } from './limits'
import { FEEDBACK_BLEND_MODES } from './blendModes'
import { diagonalFold, mirrorGlows, radialTurn16, radialWedge } from './mirror'
import { WARP_MOTIONS, warpPush } from './frameWarpMotion'
import {
  FEEDBACK_TRANSFORMS, arrayCopy, arrayDim, arrayOver, arraySource, blendMix8, div255, feedbackFrame, feedbackSource, kaleidoSource,
  sampleFrameQ8, wallpaperFrame, wallpaperSourceQ8,
} from '../shared/integerPatterns'
import { scale8 } from '../shared/lib8tion'

// Trails node — the persisted, fading accumulator frame.
const trailState = instanceState('trailState', new Map<string, Frame>())
/** The ring of past outputs, each slot's unspent fade, and the previous pass's time. */
interface FrameFeedbackState {
  frames: Frame[]; owed: number[]; index: number; w: number; h: number; capacity: number; lastT: number | null
}
const frameFeedbackState = instanceState('frameFeedbackState', new Map<string, FrameFeedbackState>())

// Frame Transform (./frameTransform.ts). Exact copies whole pixels; Smooth
// samples at any angle, scale and fraction of a pixel.
function evalFrameTransform(
  src: Frame, smooth: boolean, turn: number, scale: number, flipX: boolean, flipY: boolean,
  ox: number, oy: number, edgeMode: FrameEdgeMode, bilinear: boolean, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  if (!smooth) {
    const frame = exactTransformFrame(turn, flipX, flipY, ox, oy, W, H)
    return buildFrame(W, H, (x, y) => {
      const at = exactSource(x, y, frame)
      const s = src[Math.trunc(at / W)][at % W]
      return { r: s.r, g: s.g, b: s.b }
    })
  }
  const frame = smoothTransformFrame(turn, scale, flipX, flipY, ox, oy, W, H)
  return buildFrame(W, H, (x, y) => {
    const [sx, sy] = smoothSource(x, y, frame)
    return sampleFrame(src, sx, sy, edgeMode, bilinear)
  })
}

function evalFrameFeedback(
  key: string, t: number, src: Frame, delayFrames: number, fade: number, amount: number,
  blendMode: string, transformMode: string, offsetX: number, offsetY: number,
  angle: number, scale: number, W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const delay = Math.max(1, Math.min(32, Math.round(delayFrames)))
  const capacity = delay + 1
  let state = frameFeedbackState.get(key)
  if (!state || state.w !== W || state.h !== H || state.capacity !== capacity) {
    state = {
      frames: Array.from({ length: capacity }, () => rawBlankFrame(W, H)),
      owed: new Array<number>(capacity).fill(0),
      index: 0,
      w: W,
      h: H,
      capacity,
      lastT: null,
    }
    frameFeedbackState.set(key, state)
  }
  // 1 - fade survives each 60th of a second, spent by the time since the
  // previous pass, as Trails spends its decay, so the echo dies at the same
  // speed at any frame rate. Like the shared trail clock it saves a slow fade
  // up into whole fadeToBlackBy bytes, TRAIL_MIN_STEP at a time, but per ring
  // slot: an echo chain is `delay` passes long, and one shared carry spent on
  // alternate frames would fade one chain twice and the other never.
  const dt = state.lastT === null ? 0 : Math.max(0, t - state.lastT)
  state.lastT = t
  let keep = Math.pow(1 - clamp01(fade), dt * TRAILS_REFERENCE_FPS)
  if (!(keep >= 0)) keep = 1
  let owed = state.owed[(state.index - delay + capacity) % capacity] + (1 - keep) * 256
  let fadeBy = 0
  if (owed >= TRAIL_MIN_STEP) {
    fadeBy = Math.min(255, Math.floor(owed))
    owed = fadeBy === 255 ? 0 : owed - fadeBy
  }
  state.owed[state.index] = owed

  // The sketch's integer kernel (shared/integerPatterns.ts): the delayed
  // frame read through the transform, faded and blended in bytes, normal
  // included. Modes the sketch has no case for blend as screen, as it does.
  const delayed = state.frames[(state.index - delay + capacity) % capacity]
  const frame = feedbackFrame(offsetX, offsetY, angle, scale)
  const mode = (FEEDBACK_TRANSFORMS as readonly string[]).includes(transformMode) ? transformMode : 'none'
  // fadeToBlackBy(fadeBy) is scale8 by 255 - fadeBy.
  const retain8 = 255 - fadeBy
  const op8 = Math.trunc(clamp01(amount) * 255)
  const integerMode = FEEDBACK_BLEND_MODES.includes(blendMode) ? blendMode : 'screen'
  const out = state.frames[state.index]
  for (let y = 0; y < H; y++) {
    const outRow = out[y], srcRow = src[y]
    for (let x = 0; x < W; x++) {
      const at = feedbackSource(mode, x, y, W, H, frame)
      const d = at < 0 ? { r: 0, g: 0, b: 0 } : delayed[Math.trunc(at / W)][at % W]
      const fb = { r: scale8(d.r, retain8), g: scale8(d.g, retain8), b: scale8(d.b, retain8) }
      const a = srcRow[x], dst = outRow[x]
      dst.r = blendMix8(integerMode, a.r, fb.r, op8)
      dst.g = blendMix8(integerMode, a.g, fb.g, op8)
      dst.b = blendMix8(integerMode, a.b, fb.b, op8)
    }
  }
  state.index = (state.index + 1) % capacity
  return out
}

// Blender-style array: composite `count` copies of `src`, copy i offset by
// (offsetX·i, offsetY·i), rotated by angle·i and scaled by scale^i about the
// matrix centre, dimmed by falloff^i. Copies paint high→low index so copy 0
// (the identity) lands on top for the `over` mode; `add`/`lighten` are order-
// independent. Any other mode lightens, the default. Kept in lockstep with the
// Array emitter, which shares the ARRAY_COPIES bound.
function evalArray(
  src: Frame, count: number, offsetX: number, offsetY: number,
  angleDeg: number, scale: number, falloff: number, mode: string,
  W = DEFAULT_W, H = DEFAULT_H,
): Frame {
  const out = rawBlankFrame(W, H)
  const n = Math.max(ARRAY_COPIES.min, Math.min(ARRAY_COPIES.max, Math.round(count)))
  const sc0 = Math.max(0.05, scale)
  const fo = Math.max(0, Math.min(1, falloff))
  // The sketch's integer kernel (shared/integerPatterns.ts), one copy at a time.
  for (let i = n - 1; i >= 0; i--) {
    const copy = arrayCopy(i, offsetX, offsetY, angleDeg, sc0, fo)
    for (let y = 0; y < H; y++) {
      const orow = out[y]
      for (let x = 0; x < W; x++) {
        const at = arraySource(x, y, W, H, copy)
        if (at < 0) continue
        const s = src[Math.trunc(at / W)][at % W]
        const r = arrayDim(s.r, copy.dim), g = arrayDim(s.g, copy.dim), b = arrayDim(s.b, copy.dim)
        const o = orow[x]
        if (mode === 'add') {
          o.r = Math.min(255, o.r + r); o.g = Math.min(255, o.g + g); o.b = Math.min(255, o.b + b)
        } else if (mode === 'over') {
          const cov = Math.max(r, g, b)
          o.r = arrayOver(o.r, cov, r); o.g = arrayOver(o.g, cov, g); o.b = arrayOver(o.b, cov, b)
        } else {
          o.r = Math.max(o.r, r); o.g = Math.max(o.g, g); o.b = Math.max(o.b, b)
        }
      }
    }
  }
  return out
}

/**
 * FastLED 3.10.5's `blur2d` on a rectangular grid (fl/gfx/blur.cpp.hpp), byte
 * for byte: every row, then every column, keeps `255-amount` of each pixel and
 * seeps `amount>>1` into both neighbours. The sketch calls the real one, so an
 * amount of 0 leaves the frame untouched on both sides. A strip (one side of
 * length 1) takes `blur1d` instead, one pass along its length.
 */
function evalBlur2D(src: Frame, amount: number, W = DEFAULT_W, H = DEFAULT_H): Frame {
  const out = buildFrame(W, H, (x, y) => ({ ...src[y][x] }))
  const keep = 255 - amount, seep = amount >> 1
  const pass = (count: number, length: number, at: (line: number, i: number) => RGB) => {
    for (let line = 0; line < count; line++) {
      let carry: RGB = { r: 0, g: 0, b: 0 }
      for (let i = 0; i < length; i++) {
        const px = at(line, i)
        const part = { r: scale8(px.r, seep), g: scale8(px.g, seep), b: scale8(px.b, seep) }
        if (i) {
          const prev = at(line, i - 1)
          prev.r = Math.min(255, prev.r + part.r); prev.g = Math.min(255, prev.g + part.g); prev.b = Math.min(255, prev.b + part.b)
        }
        px.r = Math.min(255, scale8(px.r, keep) + carry.r)
        px.g = Math.min(255, scale8(px.g, keep) + carry.g)
        px.b = Math.min(255, scale8(px.b, keep) + carry.b)
        carry = part
      }
    }
  }
  // On a one-pixel-wide or -tall grid the firmware calls blur1d along the long
  // side, which is a single pass; running both passes would dim the string a
  // second time (and blank it at full amount).
  if (W === 1 || H === 1) {
    if (H === 1) pass(1, W, (_row, i) => out[0][i])
    else pass(1, H, (_col, i) => out[i][0])
    return out
  }
  pass(H, W, (row, i) => out[row][i])
  pass(W, H, (col, i) => out[i][col])
  return out
}

export const COMPOSITE_EVALUATORS: NodeEvaluators = {
  // Frame blend with real blend modes — composites B over A per `blendMode`,
  // mixed by `amount` (opacity, 0–255). Keep in sync with cppGenerator's `Blend`.
  Blend({ input, num, W, H }, id, props) {
    const fa = input(id, 'a', null) as Frame | null
    const fb = input(id, 'b', null) as Frame | null
    if (!fa && !fb) { return { frame: null } }
    // Nothing on B yet (a fresh splice): A passes through, as the firmware's
    // nblend of a buffer onto itself does.
    if (!fb) { return { frame: fa } }
    const a = fa ?? blankFrame(W, H)
    const b = fb
    const opacity = Math.max(0, Math.min(1, num(id, 'amount', props, 'amount', 0.5)))
    const mode = String(props.blendMode ?? 'normal')
    // A mask frame scales the opacity per pixel by its brightness (the
    // average of r, g, b, as Mask reads it); unwired, every pixel is 1.
    const mask = input(id, 'mask', null) as Frame | null
    // The sketch's integer blend (shared/integerPatterns.ts) for every mode,
    // normal included: opacity in a byte, each /255 an exact floor.
    const op = Math.trunc(opacity * 255)
    return { frame: a.map((row, y) => row.map((px, x) => {
      const m = mask?.[y]?.[x]
      const op8 = m ? div255(op * Math.trunc((m.r + m.g + m.b) / 3)) : op
      const q = b[y][x]
      return { r: blendMix8(mode, px.r, q.r, op8), g: blendMix8(mode, px.g, q.g, op8), b: blendMix8(mode, px.b, q.b, op8) }
    })) }
  },
  BrightnessMod({ input, num }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    const br = num(id, 'brightness', props, 'brightness', 1)
    if (!src) { return { frame: null } }
    return {
      frame: src.map(row =>
        row.map(px => ({
          r: Math.max(0, Math.min(255, Math.round(px.r * br))),
          g: Math.max(0, Math.min(255, Math.round(px.g * br))),
          b: Math.max(0, Math.min(255, Math.round(px.b * br))),
        }))
      ),
    }
  },
  Array({ input, num, W, H }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) { return { frame: null } }
    return { frame: evalArray(
      src,
      num(id, 'count', props, 'count', 5),
      num(id, 'offsetX', props, 'offsetX', 3),
      num(id, 'offsetY', props, 'offsetY', 0),
      num(id, 'angle', props, 'angle', 0),
      num(id, 'scale', props, 'scale', 1),
      num(id, 'falloff', props, 'falloff', 0.7),
      String(props.blendMode ?? 'lighten'),
      W, H,
    ) }
  },
  // Manual A/B frame selector; falls back to the wired side when the
  // selected one is empty. Both inputs are evaluated every frame so a
  // stateful upstream pattern keeps advancing while hidden. An unwired
  // Select reads the `select` switch.
  FrameSwitch({ input }, id, props) {
    const a = input(id, 'a', null) as Frame | null
    const b = input(id, 'b', null) as Frame | null
    const sel = Boolean(input(id, 'select', props.select === true))
    return { frame: (sel ? b : a) ?? (sel ? a : b) }
  },
  // Rectangular zones — each of A–D routes its own wired frame into
  // a normalized 0–1 rectangle of the matrix, later zones painting over
  // earlier ones where they overlap. An unwired or disabled zone is
  // skipped entirely, leaving whatever `base`/an earlier zone already put
  // there (non-destructive partial wiring).
  Zones({ input, W, H }, id, props) {
    const base = input(id, 'base', null) as Frame | null
    const result = base ? cloneFrame(base) : blankFrame(W, H)
    for (const key of ['a', 'b', 'c', 'd'] as const) {
      if (props[`${key}Enabled`] === false) continue
      const src = input(id, key, null) as Frame | null
      if (!src) continue
      const zx = Math.max(0, Math.min(1, Number(props[`${key}X`] ?? 0)))
      const zy = Math.max(0, Math.min(1, Number(props[`${key}Y`] ?? 0)))
      const zw = Math.max(0, Math.min(1, Number(props[`${key}W`] ?? 1)))
      const zh = Math.max(0, Math.min(1, Number(props[`${key}H`] ?? 1)))
      // Rounded edges, as the sketch rounds them (floorf(v+0.5f)).
      const x0 = Math.round(zx * W), x1 = Math.min(W, Math.round((zx + zw) * W))
      const y0 = Math.round(zy * H), y1 = Math.min(H, Math.round((zy + zh) * H))
      // Fit samples the source under each zone pixel's centre, in integers
      // as the sketch does; otherwise the zone shows the source in place.
      const fit = props[`${key}Fit`] === true
      for (let y = y0; y < y1; y++) {
        const srcRow = src[fit ? Math.floor(((2 * (y - y0) + 1) * H) / (2 * (y1 - y0))) : y]
        const dstRow = result[y]
        if (!srcRow || !dstRow) continue
        for (let x = x0; x < x1; x++) {
          const s = srcRow[fit ? Math.floor(((2 * (x - x0) + 1) * W) / (2 * (x1 - x0))) : x]
          if (!s) continue
          const d = dstRow[x]
          d.r = s.r; d.g = s.g; d.b = s.b
        }
      }
    }
    return { frame: result }
  },
  // Feedback/trails buffer — the persistent accumulator fades by `decay`
  // each tick, then re-lightens per-channel wherever the incoming frame is
  // brighter (fadeToBlackBy()-and-accumulate, generalised to any upstream
  // pattern). Left untouched while unwired so it resumes cleanly.
  Trails({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) { return { frame: null } }
    const decay = Math.max(0, Math.min(1, num(id, 'decay', props, 'decay', 0.15)))
    // Cubed so the fade ramps up gently: applied linearly, almost the whole
    // visible range collapses into the bottom 5% of the slider. 1 - decay³ is
    // what survives a 60th of a second, spent by the time that has passed
    // through the shared trail clock, which saves a slow fade up into whole
    // bytes. Rounding each frame instead stalled the fade: at 0.15 a channel
    // under ~148 lost less than half a level per frame and never went out.
    const keep60 = 1 - decay * decay * decay
    const key = stateKey(id)
    const prev = trailState.get(key)
    // Persistent buffer, faded + re-lightened in place each pass — never
    // pool-allocated. Consumers don't mutate inputs, so it's returned as-is.
    const buf = prev && prev.length === H && prev[0]?.length === W
      ? prev
      : rawBlankFrame(W, H)
    fadeFrameToBlackBy(buf, timedFadeSteps(key, t, (dt) => Math.pow(keep60, dt * TRAILS_REFERENCE_FPS)))
    for (let y = 0; y < H; y++) {
      const row = buf[y], srcRow = src[y]
      for (let x = 0; x < W; x++) {
        const px = row[x], inpx = srcRow[x]
        if (inpx.r > px.r) px.r = inpx.r
        if (inpx.g > px.g) px.g = inpx.g
        if (inpx.b > px.b) px.b = inpx.b
      }
    }
    trailState.set(key, buf)
    return { frame: buf }
  },
  // Milkdrop-style per-pixel frame displacement: dx/dy push each pixel's read
  // in source-pixel units. An absent offset field is neutral at 0.5.
  FrameWarp({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) return { frame: null }
    const dx = input(id, 'dx', null) as Field | null
    const dy = input(id, 'dy', null) as Field | null
    const strength = Math.max(0, Math.min(8, num(id, 'strength', props, 'strength', 2)))
    const cx = (W - 1) / 2, cy = (H - 1) / 2
    const edgeMode: FrameEdgeMode = props.edgeMode === 'wrap' || props.edgeMode === 'black' ? props.edgeMode : 'clamp'
    const bilinear = props.sampling !== 'nearest'
    // With neither field wired, the built-in motion pushes instead.
    const motion = (WARP_MOTIONS as readonly unknown[]).includes(props.motion) ? String(props.motion) : 'none'
    const builtIn = !dx && !dy && motion !== 'none'
    const phase = builtIn ? speedPhase(stateKey(id), t, num(id, 'motionSpeed', props, 'motionSpeed', 0.25)) : 0
    const reach = Math.max(cx, cy, 1)
    return { frame: buildFrame(W, H, (x, y) => {
      const i = y * W + x
      const [pushX, pushY] = builtIn
        ? warpPush(motion, (x - cx) / reach, (y - cy) / reach, phase)
        : [2 * (dx?.[i] ?? 0.5) - 1, 2 * (dy?.[i] ?? 0.5) - 1]
      return sampleFrame(src, x + pushX * strength, y + pushY * strength, edgeMode, bilinear)
    }) }
  },
  TileSymmetry({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) return { frame: null }
    const group = props.group ?? 'p4m'
    const cells = num(id, 'cells', props, 'cells', 2)
    const rotation = num(id, 'rotation', props, 'rotation', 0)
    const spin = wallpaperSpinRate(num(id, 'spin', props, 'spin', 0))
    const offsetX = num(id, 'offsetX', props, 'offsetX', 0)
    const offsetY = num(id, 'offsetY', props, 'offsetY', 0)
    const spinPhase = speedPhase(stateKey(id), t, spin)
    // The sketch's integer kernel (shared/integerPatterns.ts), bilinear in 1/256 pixel.
    const frame = wallpaperFrame(W, cells, rotation, spinPhase, offsetX, offsetY), g = wallpaperGroupIndex(group)
    return { frame: buildFrame(W, H, (x, y) => {
      const [qx, qy] = wallpaperSourceQ8(g, x, y, W, H, frame)
      return sampleFrameQ8(src, qx, qy, W, H)
    }) }
  },
  // Bounded recursive frame feedback. The node stores its own output in a
  // ring buffer, then composites a delayed, faded/transformed copy over the
  // current input on the next ticks. That gives video-synth feedback without
  // permitting graph cycles.
  FrameFeedback({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) { return { frame: null } }
    return { frame: evalFrameFeedback(
      stateKey(id),
      t,
      src,
      Number(props.delayFrames ?? 2),
      num(id, 'fade', props, 'fade', 0.08),
      num(id, 'amount', props, 'amount', 0.5),
      String(props.blendMode ?? 'screen'),
      String(props.feedbackTransform ?? 'none'),
      num(id, 'offsetX', props, 'offsetX', 0),
      num(id, 'offsetY', props, 'offsetY', 0),
      num(id, 'angle', props, 'angle', 0),
      num(id, 'scale', props, 'scale', 1),
      W,
      H,
    ) }
  },
  // Keep in lockstep with the `Glitter` emitter: same budget rule, same
  // add/replace semantics, the seed running the same LCG as Confetti.
  Glitter({ input, num, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    const frame = src ? cloneFrame(src) : blankFrame(W, H)
    const budget = glitterBudget(num(id, 'density', props, 'density', 0.3), W * H)
    const seed = normalizedSeed(props.seed)
    const rnd = () => seededRandom(`${stateKey(id)}:glitter`, seed)
    let count = Math.floor(budget)
    if (rnd() < budget - count) count++
    const color = (input(id, 'color', null) as RGB | null) ?? {
      r: byte(num(id, 'r', props, 'r', 255) / 255),
      g: byte(num(id, 'g', props, 'g', 255) / 255),
      b: byte(num(id, 'b', props, 'b', 255) / 255),
    }
    const replace = glitterMode(props.glitterMode) === 'replace'
    for (let i = 0; i < count; i++) {
      const index = Math.min(W * H - 1, Math.floor(rnd() * W * H))
      const px = frame[Math.floor(index / W)][index % W]
      const next = replace ? color : addRgb(px, color)
      px.r = next.r; px.g = next.g; px.b = next.b
    }
    return { frame }
  },
  // Keep in lockstep with the `FrameTransform` emitter (./frameTransform.ts):
  // each of the turn, the scale and the slide is its value plus a rate
  // integrated on the node's speed clock. The scale rate breathes between
  // double and half size, and only Smooth reads the scale.
  FrameTransform({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) return { frame: blankFrame(W, H) }
    const key = stateKey(id)
    const smooth = frameTransformMode(props.mode) === 'smooth'
    const turn = num(id, 'rotation', props, 'rotation', 0)
      + speedPhase(key, t, num(id, 'rotationRate', props, 'rotationRate', 0), 'rotate')
    const ox = num(id, 'offsetX', props, 'offsetX', 0)
      + speedPhase(key, t, num(id, 'offsetXRate', props, 'offsetXRate', 0), 'x')
    const oy = num(id, 'offsetY', props, 'offsetY', 0)
      + speedPhase(key, t, num(id, 'offsetYRate', props, 'offsetYRate', 0), 'y')
    const scale = smooth
      ? frameScale(num(id, 'scale', props, 'scale', 1))
        * transformZoom(speedPhase(key, t, num(id, 'scaleRate', props, 'scaleRate', 0), 'scale'))
      : 1
    return { frame: evalFrameTransform(
      src, smooth, turn, scale, Boolean(props.flipX), Boolean(props.flipY), ox, oy,
      frameTransformEdge(props.edgeMode), props.sampling !== 'nearest', W, H,
    ) }
  },
  Mask({ input }, id) {
    const src = input(id, 'frame', null) as Frame | null
    const maskF = input(id, 'mask', null) as Frame | null
    if (!src) { return { frame: null } }
    return {
      frame: src.map((row, y) =>
        row.map((px, x) => {
          const m = maskF?.[y]?.[x]
          if (!m) return { ...px }
          // The sketch's `nscale8` by the truncated average brightness.
          const a = Math.trunc((m.r + m.g + m.b) / 3)
          return { r: scale8(px.r, a), g: scale8(px.g, a), b: scale8(px.b, a) }
        })
      ),
    }
  },
  HueShift({ input, num }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    const shift = num(id, 'hueShift', props, 'hueShift', 0)
    if (!src) { return { frame: null } }
    return {
      frame: src.map(row =>
        row.map(px => {
          // Convert RGB→HSV, shift H, convert back
          const r = px.r / 255, g = px.g / 255, b = px.b / 255
          const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
          let h = 0
          if (d > 0) {
            if (max === r) h = ((g - b) / d) % 6
            else if (max === g) h = (b - r) / d + 2
            else h = (r - g) / d + 4
            h = h * 60
          }
          return hsv((h + shift + 360) % 360, max > 0 ? d / max : 0, max)
        })
      ),
    }
  },
  // RGB→HSV→scale saturation→RGB; shares HueShift's inline extraction. Keep
  // brightness instead scales each channel's distance from the Rec. 709 luma,
  // so colour grows without the frame getting lighter; rounded, as the sketch
  // adds 0.5 before its byte cast.
  Saturation({ input, num }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    const amount = num(id, 'amount', props, 'amount', 1)
    if (!src) { return { frame: null } }
    if (props.keepBrightness === true) {
      const scale = Math.max(0, amount)
      const channel = (v: number, luma: number) => Math.max(0, Math.min(255, Math.round(luma + (v - luma) * scale)))
      return {
        frame: src.map(row =>
          row.map(px => {
            const luma = px.r * 0.2126 + px.g * 0.7152 + px.b * 0.0722
            return { r: channel(px.r, luma), g: channel(px.g, luma), b: channel(px.b, luma) }
          })
        ),
      }
    }
    return {
      frame: src.map(row =>
        row.map(px => {
          const r = px.r / 255, g = px.g / 255, b = px.b / 255
          const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
          let h = 0
          if (d > 0) {
            if (max === r) h = ((g - b) / d) % 6
            else if (max === g) h = (b - r) / d + 2
            else h = (r - g) / d + 4
            h = h * 60
          }
          const s = max > 0 ? d / max : 0
          const s2 = Math.max(0, Math.min(1, s * amount))
          return hsv((h + 360) % 360, s2, max)
        })
      ),
    }
  },
  // FastLED's napplyGamma_video, ported byte for byte (./gamma.ts): fixed
  // point, rounded, and a lit channel never drops to 0.
  Gamma({ input, num, W, H }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    const table = gammaVideoTable(Math.max(0.1, num(id, 'gamma', props, 'gamma', 2.2)))
    if (!src) { return { frame: null } }
    return { frame: buildFrame(W, H, (x, y) => { const px = src[y][x]; return { r: table[px.r], g: table[px.g], b: table[px.b] } }) }
  },
  Invert({ input, W, H }, id) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) { return { frame: blankFrame(W, H) } }
    return { frame: buildFrame(W, H, (x, y) => { const px = src[y][x]; return { r: 255 - px.r, g: 255 - px.g, b: 255 - px.b } }) }
  },
  Mirror({ input, num, t, W, H, stateKey }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    if (!src) { return { frame: blankFrame(W, H) } }
    const mode = String(props.mirrorMode ?? 'horizontal')
    if (mode === 'radial') {
      // The sketch's integer kernel (shared/integerPatterns.ts), turned by
      // Rotation plus Spin integrated on the speed clock (./mirror.ts).
      const wedge = radialWedge(num(id, 'segments', props, 'segments', 6))
      const spin = speedPhase(stateKey(id), t, wallpaperSpinRate(num(id, 'spin', props, 'spin', 0)))
      const turn = radialTurn16(num(id, 'rotation', props, 'rotation', 0), spin)
      return { frame: buildFrame(W, H, (x, y) => {
        const i = kaleidoSource(x, y, W, H, wedge, turn)
        return i < 0 ? { r: 0, g: 0, b: 0 } : { ...src[Math.trunc(i / W)][i % W] }
      }) }
    }
    const glow = mirrorGlows(props)
    // Additive bloom: the plain mirror (base) plus a `glowAmount` fraction of
    // the discarded partner, tinted per-channel by the `color` input (white =
    // neutral). 0 = clean mirror, 1 = full add. Both coords are symmetric under
    // the reflection. In bytes as the sketch runs it: two FastLED scale8
    // calls and a saturating add, so every channel stays a whole level.
    const glow8 = Math.trunc(Math.max(0, Math.min(1, num(id, 'glowAmount', props, 'glowAmount', 0.35))) * 255)
    const tint = (input(id, 'color', null) as RGB | null)
      ?? {
        r: byte(num(id, 'r', props, 'r', 255) / 255),
        g: byte(num(id, 'g', props, 'g', 255) / 255),
        b: byte(num(id, 'b', props, 'b', 255) / 255),
      }
    const gCh = (base: number, add: number, tintCh: number) => Math.min(255, base + scale8(scale8(add, tintCh), glow8))
    return { frame: buildFrame(W, H, (x, y) => {
      // base = the mirrored source pixel (min-side of the reflection),
      // add = the opposite (discarded) partner (max-side of the reflection)
      let bx = x, by = y, ax = x, ay = y
      if (mode === 'horizontal' || mode === 'quad') { bx = Math.min(x, W - 1 - x); ax = Math.max(x, W - 1 - x) }
      if (mode === 'vertical' || mode === 'quad') { by = Math.min(y, H - 1 - y); ay = Math.max(y, H - 1 - y) }
      if (mode === 'diagonal') ({ bx, by, ax, ay } = diagonalFold(x, y, W, H))
      const b = src[by][bx]
      if (!glow) return { r: b.r, g: b.g, b: b.b }
      const a = src[ay][ax]
      return { r: gCh(b.r, a.r, tint.r), g: gCh(b.g, a.g, tint.g), b: gCh(b.b, a.b, tint.b) }
    }) }
  },
  Blur2D({ input, num, W, H }, id, props) {
    const src = input(id, 'frame', null) as Frame | null
    // `amount` is a 0–1 strength; FastLED's blur2d takes a 0–255 blur amount.
    const amount = Math.max(0, Math.min(1, num(id, 'amount', props, 'amount', 0.15)))
    if (!src) { return { frame: blankFrame(W, H) } }
    return { frame: evalBlur2D(src, Math.trunc(amount * 255), W, H) }
  },
}
