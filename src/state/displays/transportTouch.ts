// Shared touch geometry for the fixed Transport Display layouts.
//
// Raw XPT2046 readings are calibrated in the panel's native portrait space,
// then rotated into the same mounted coordinate system `TftSurface` uses.
// Hit regions come from the layout geometry itself: the visible control and
// the thing that responds can therefore never drift apart.

import { fixedTransportGeometry, nowPlayingGeometry, type TransportDisplayLayout } from './transportDisplay'
import { tftRotatedSize, type TftController, type TftRect, type TftRotation } from './tftSurface'

export interface TouchCalibration {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  /**
   * Whether the digitiser counts *up* in the opposite direction to the panel.
   *
   * A range cannot say this — `xMin`/`xMax` are the two readings the glass
   * produces at its edges, and which edge is which is a separate fact. The
   * repository's own CYD reads 3850 at the left and 290 at the right with USB
   * at the bottom, so a bounds-only calibration mapped every press to the
   * mirror of where it happened and there was no way to say so.
   *
   * Kept beside the bounds rather than folded into them (as a descending
   * `xMin > xMax` would) so the stored numbers stay honest: a minimum holding
   * the larger value breaks the sliders that show it, the validation that
   * checks it and anyone reading the saved project.
   */
  flipX?: boolean
  flipY?: boolean
}

export const DEFAULT_XPT2046_CALIBRATION: TouchCalibration = {
  xMin: 200, xMax: 3900, yMin: 200, yMax: 3900, flipX: false, flipY: false,
}

export interface TouchPoint { x: number; y: number }

/** Raw ADC reading from an XPT2046-class digitiser. */
export interface RawTouchPoint { x: number; y: number }

/**
 * The four places a calibration run asks the user to touch.
 *
 * Every mounted corner is a corner of the native glass too, so the four
 * together hold both ends of the controller's native X and Y axes whatever
 * the rotation; the rotation says which corner is which end.
 */
export const TOUCH_CALIBRATION_CORNERS = [
  { id: 'topLeft', label: 'top-left corner' },
  { id: 'topRight', label: 'top-right corner' },
  { id: 'bottomRight', label: 'bottom-right corner' },
  { id: 'bottomLeft', label: 'bottom-left corner' },
] as const

export type TouchCalibrationCorner = typeof TOUCH_CALIBRATION_CORNERS[number]['id']
/**
 * `prepare` is the run's own first step — the board has to be flashed with the
 * measuring sketch before a reading can arrive — and is the one phase this
 * module never produces. Capture starts at `ready`; putting the board in a
 * state where it can answer belongs to the store that drives the upload.
 */
export type TouchCalibrationCapturePhase =
  'prepare' | 'ready' | 'collecting' | 'captured' | 'complete'

/**
 * Side of each square the measuring sketch draws at a mounted corner, in
 * pixels. A finger lands on its centre, half a box in from both edges, not on
 * the glass's last pixel, and the calibration reaches out from there.
 */
export const TOUCH_CALIBRATION_TARGET_PX = 28

/** The panel a run measures: its native size, and how it is mounted. */
export interface TouchCalibrationGlass {
  width: number
  height: number
  rotation: TftRotation
}

/** A short hold supplies enough readings to reject one noisy ADC sample. */
export const TOUCH_CALIBRATION_SAMPLES_PER_CORNER = 5

export interface TouchCalibrationCapture {
  /** The panel whose corners are being touched; null until it is known. */
  glass: TouchCalibrationGlass | null
  phase: TouchCalibrationCapturePhase
  cornerIndex: number
  samples: Record<TouchCalibrationCorner, RawTouchPoint[]>
  latest: RawTouchPoint | null
  result: TouchCalibration | null
  error: string | null
}

function emptyCalibrationSamples(): Record<TouchCalibrationCorner, RawTouchPoint[]> {
  return { topLeft: [], topRight: [], bottomRight: [], bottomLeft: [] }
}

export function createTouchCalibrationCapture(glass: TouchCalibrationGlass | null = null): TouchCalibrationCapture {
  return {
    glass,
    phase: 'ready',
    cornerIndex: 0,
    samples: emptyCalibrationSamples(),
    latest: null,
    result: null,
    error: null,
  }
}

/** Arm the current corner. Serial readings are ignored before this point. */
export function beginTouchCalibrationCorner(capture: TouchCalibrationCapture): TouchCalibrationCapture {
  if (capture.phase !== 'ready' && capture.phase !== 'captured') return capture
  const cornerIndex = capture.phase === 'captured'
    ? Math.min(TOUCH_CALIBRATION_CORNERS.length - 1, capture.cornerIndex + 1)
    : capture.cornerIndex
  const corner = TOUCH_CALIBRATION_CORNERS[cornerIndex].id
  return {
    ...capture,
    phase: 'collecting',
    cornerIndex,
    samples: { ...capture.samples, [corner]: [] },
    latest: null,
    result: null,
    error: null,
  }
}

/** Discard the current corner and immediately arm it again. */
export function retryTouchCalibrationCorner(capture: TouchCalibrationCapture): TouchCalibrationCapture {
  if (capture.phase !== 'captured' && capture.phase !== 'complete') return capture
  const corner = TOUCH_CALIBRATION_CORNERS[capture.cornerIndex].id
  return {
    ...capture,
    phase: 'collecting',
    samples: { ...capture.samples, [corner]: [] },
    latest: null,
    result: null,
    error: null,
  }
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/**
 * Where a mounted corner target's centre sits on the native glass, in pixels.
 * The inverse of the rotation `mapTransportTouch` applies.
 */
function nativeTargetCentre(
  corner: TouchCalibrationCorner,
  glass: TouchCalibrationGlass,
): { x: number; y: number } {
  const mounted = glass.rotation === '90' || glass.rotation === '270'
    ? { width: glass.height, height: glass.width }
    : { width: glass.width, height: glass.height }
  const inset = (TOUCH_CALIBRATION_TARGET_PX - 1) / 2
  const mx = corner === 'topRight' || corner === 'bottomRight' ? mounted.width - 1 - inset : inset
  const my = corner === 'bottomLeft' || corner === 'bottomRight' ? mounted.height - 1 - inset : inset
  switch (glass.rotation) {
    case '90': return { x: glass.width - 1 - my, y: mx }
    case '180': return { x: glass.width - 1 - mx, y: glass.height - 1 - my }
    case '270': return { x: my, y: glass.height - 1 - mx }
    default: return { x: mx, y: my }
  }
}

/**
 * One native axis from the corners: the readings at its first and last pixel.
 *
 * The two corners on each native edge are averaged, so one skewed press does
 * not decide the edge alone. The targets' centres are half a box in from the
 * glass's edges, so the line through them is carried out to the edge pixels;
 * taking the centre readings as the edges stretched every press outward, by
 * about 1.13x across a 240-pixel axis.
 */
function nativeAxisSpan(
  points: readonly { pixel: number; raw: number }[],
  pixels: number,
): { atFirst: number; atLast: number } | null {
  const middle = (pixels - 1) / 2
  const low = points.filter((point) => point.pixel < middle)
  const high = points.filter((point) => point.pixel > middle)
  if (low.length === 0 || high.length === 0) return null
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const lowPixel = mean(low.map((point) => point.pixel))
  const highPixel = mean(high.map((point) => point.pixel))
  const lowRaw = mean(low.map((point) => point.raw))
  const highRaw = mean(high.map((point) => point.raw))
  const slope = (highRaw - lowRaw) / (highPixel - lowPixel)
  return { atFirst: lowRaw - slope * lowPixel, atLast: highRaw + slope * (pixels - 1 - highPixel) }
}

/**
 * The calibration four held corners describe, or null when they do not span
 * both axes.
 *
 * Each corner is reduced to one jitter-resistant point, placed where its
 * target sits on the native glass, and each native axis is fitted through
 * them. Direction comes free: the run knows which corner it asked for, so a
 * reading that falls toward the far edge is a reversed axis, whatever the
 * mounting. The bounds are clamped to the digitiser's twelve bits.
 */
export function touchCalibrationFromSamples(
  samples: Record<TouchCalibrationCorner, RawTouchPoint[]>,
  glass: TouchCalibrationGlass,
): TouchCalibration | null {
  if (TOUCH_CALIBRATION_CORNERS.some(({ id }) => samples[id].length < TOUCH_CALIBRATION_SAMPLES_PER_CORNER)) return null
  const placed = TOUCH_CALIBRATION_CORNERS.map(({ id }) => ({
    at: nativeTargetCentre(id, glass),
    x: median(samples[id].map((point) => point.x)),
    y: median(samples[id].map((point) => point.y)),
  }))
  const x = nativeAxisSpan(placed.map((point) => ({ pixel: point.at.x, raw: point.x })), glass.width)
  const y = nativeAxisSpan(placed.map((point) => ({ pixel: point.at.y, raw: point.y })), glass.height)
  if (!x || !y) return null
  const raw = (value: number) => Math.max(0, Math.min(4095, Math.round(value)))
  const result = {
    xMin: raw(Math.min(x.atFirst, x.atLast)),
    xMax: raw(Math.max(x.atFirst, x.atLast)),
    yMin: raw(Math.min(y.atFirst, y.atLast)),
    yMax: raw(Math.max(y.atFirst, y.atLast)),
    flipX: x.atLast < x.atFirst,
    flipY: y.atLast < y.atFirst,
  }
  return result.xMin < result.xMax && result.yMin < result.yMax ? result : null
}

/**
 * The two readings to map between, low end first, with the flip applied.
 *
 * Flipping a linear map is the same as swapping its endpoints, so this is
 * where a reversed axis becomes ordinary arithmetic — one helper rather than
 * the same conditional in the browser mapper and three generators, which is
 * exactly the shape of thing that drifts. The two sides then differ only in
 * language.
 */
export function orientedTouchSpan(
  low: number,
  high: number,
  flipped: boolean | undefined,
): { from: number; to: number } {
  return flipped ? { from: high, to: low } : { from: low, to: high }
}

/** A Touch node's stored calibration, defaults filled in and clamped. */
export function touchCalibrationFromProps(
  properties: Record<string, unknown> | undefined,
): TouchCalibration {
  const raw = (key: string, fallback: number) => {
    const value = Math.round(Number(properties?.[key] ?? fallback))
    return Number.isFinite(value) ? Math.max(0, Math.min(4095, value)) : fallback
  }
  return {
    xMin: raw('touchXMin', DEFAULT_XPT2046_CALIBRATION.xMin),
    xMax: raw('touchXMax', DEFAULT_XPT2046_CALIBRATION.xMax),
    yMin: raw('touchYMin', DEFAULT_XPT2046_CALIBRATION.yMin),
    yMax: raw('touchYMax', DEFAULT_XPT2046_CALIBRATION.yMax),
    flipX: properties?.touchFlipX === true,
    flipY: properties?.touchFlipY === true,
  }
}

/**
 * The four numbers a generator emits, oriented.
 *
 * Named `from`/`to` rather than min/max because after a flip the first is the
 * larger — the stored property keeps the honest name, the emitted argument
 * carries the direction.
 */
export function emittedTouchBounds(properties: Record<string, unknown> | undefined): {
  xFrom: number; xTo: number; yFrom: number; yTo: number
} {
  const calibration = touchCalibrationFromProps(properties)
  const x = orientedTouchSpan(calibration.xMin, calibration.xMax, calibration.flipX)
  const y = orientedTouchSpan(calibration.yMin, calibration.yMax, calibration.flipY)
  return { xFrom: x.from, xTo: x.to, yFrom: y.from, yTo: y.to }
}

/** Feed one parsed serial reading into the currently armed corner. */
export function captureTouchCalibrationSample(
  capture: TouchCalibrationCapture,
  sample: RawTouchPoint,
): TouchCalibrationCapture {
  if (capture.phase !== 'collecting') return capture
  if (!Number.isInteger(sample.x) || !Number.isInteger(sample.y)
    || sample.x < 0 || sample.x > 4095 || sample.y < 0 || sample.y > 4095) return capture
  const corner = TOUCH_CALIBRATION_CORNERS[capture.cornerIndex].id
  const points = [...capture.samples[corner], sample]
    .slice(0, TOUCH_CALIBRATION_SAMPLES_PER_CORNER)
  const samples = { ...capture.samples, [corner]: points }
  if (points.length < TOUCH_CALIBRATION_SAMPLES_PER_CORNER) {
    return { ...capture, samples, latest: sample }
  }
  if (capture.cornerIndex < TOUCH_CALIBRATION_CORNERS.length - 1) {
    return { ...capture, phase: 'captured', samples, latest: sample }
  }
  const result = capture.glass ? touchCalibrationFromSamples(samples, capture.glass) : null
  return {
    ...capture,
    phase: 'complete',
    samples,
    latest: sample,
    result,
    error: result ? null : capture.glass
      ? 'The captured points do not span both touch axes. Retry the last corner or restart calibration.'
      : 'This Touch node is not linked to a display panel.',
  }
}

/** `from` may exceed `to`: a reversed axis is a descending span, not an error. */
function calibrated(raw: number, from: number, to: number, pixels: number): number {
  if (!Number.isFinite(raw) || !Number.isFinite(from) || !Number.isFinite(to) || from === to || pixels <= 1) return 0
  const unit = Math.max(0, Math.min(1, (raw - from) / (to - from)))
  return Math.round(unit * (pixels - 1))
}

/** Convert a raw controller sample to mounted display pixels. */
export function mapTransportTouch(
  rawX: number,
  rawY: number,
  controller: TftController,
  rotation: TftRotation,
  calibration: TouchCalibration = DEFAULT_XPT2046_CALIBRATION,
): TouchPoint | null {
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)
    || !Number.isFinite(calibration.xMin) || !Number.isFinite(calibration.xMax)
    || !Number.isFinite(calibration.yMin) || !Number.isFinite(calibration.yMax)
    || calibration.xMax <= calibration.xMin || calibration.yMax <= calibration.yMin) return null
  const xSpan = orientedTouchSpan(calibration.xMin, calibration.xMax, calibration.flipX)
  const ySpan = orientedTouchSpan(calibration.yMin, calibration.yMax, calibration.flipY)
  const x = calibrated(rawX, xSpan.from, xSpan.to, controller.width)
  const y = calibrated(rawY, ySpan.from, ySpan.to, controller.height)
  switch (rotation) {
    // The inverse of the picture's rotation (tftMadctl). 90 and 270 were
    // exchanged until 2026-12-08: a CYD calibrated in portrait read every
    // landscape press at the opposite corner.
    case '90': return { x: y, y: controller.width - 1 - x }
    case '180': return { x: controller.width - 1 - x, y: controller.height - 1 - y }
    case '270': return { x: controller.height - 1 - y, y: x }
    default: return { x, y }
  }
}

export type TransportTouchAction = 'playPause' | 'previous' | 'next' | 'volume' | 'ledToggle' | 'brightness'

/** The data type each fixed-layout touch action publishes. */
export const TRANSPORT_TOUCH_ACTION_TYPES: Record<TransportTouchAction, 'bool' | 'float'> = {
  playPause: 'bool',
  previous: 'bool',
  next: 'bool',
  volume: 'float',
  ledToggle: 'bool',
  brightness: 'float',
}

/** Human label for each fixed-layout touch action. */
export const TRANSPORT_TOUCH_ACTION_LABELS: Record<TransportTouchAction, string> = {
  playPause: 'Play / Pause',
  previous: 'Previous',
  next: 'Next',
  volume: 'Volume',
  ledToggle: 'LED On / Off',
  brightness: 'Brightness',
}

export interface TransportTouchRegion {
  action: TransportTouchAction
  rect: TftRect
  /** Continuous controls publish an absolute 0-1 value across this axis. */
  valueAxis?: 'x'
}

/**
 * The distinct actions present in a fixed layout's touch regions.
 *
 * Derived from `transportTouchRegions` rather than hand-listed, so a new
 * control added to a layout joins this list on its own and a layout that
 * drops one drops it here too.  Read-only layouts return an empty set.
 */
export function transportTouchActions(
  controller: TftController,
  rotation: TftRotation,
  layout: TransportDisplayLayout,
): readonly TransportTouchAction[] {
  const seen = new Set<TransportTouchAction>()
  for (const region of transportTouchRegions(controller, rotation, layout)) {
    seen.add(region.action)
  }
  return [...seen]
}

/** Interactive regions already visible in each fixed layout. */
export function transportTouchRegions(
  controller: TftController,
  rotation: TftRotation,
  layout: TransportDisplayLayout,
): TransportTouchRegion[] {
  const { width, height } = tftRotatedSize(controller, rotation)
  // A round glass has a composition of its own, so its controls are elsewhere.
  const round = controller.round === true
  /*
   * Named, never defaulted.
   *
   * Only two layouts draw anything a finger can operate, and this used to say
   * so by listing the silent ones and letting everything else fall through to
   * Now Playing's regions. That is backwards: a layout that draws no controls
   * would publish playPause and volume from rectangles with nothing in them,
   * and it did — a Clock panel reported a transport press from the middle of
   * its date row, and LED Status inherited the same phantom controls the day
   * it was added.
   *
   * Turning it around costs nothing and makes the safe answer the default: a
   * layout added later publishes nothing until someone writes its regions,
   * which is the correct starting point for a read-only screen and an obvious
   * omission for an interactive one.
   *
   * Show Status and LED Status are read-only on purpose. Both used to be
   * expected to carry an LED toggle and a brightness bar; those were drawn
   * from readings neither source has, and the controls went to the
   * custom-display layer, which can wire an LED output's inputs directly. A
   * panel that reports without commanding is a legitimate state —
   * `findDisplayGeneratorIssues` objects to a touch chain that reaches
   * nothing, not to a display that publishes none.
   */
  if (layout === 'Fixed Transport') {
    const g = fixedTransportGeometry(width, height, round)
    return [
      { action: 'previous', rect: g.previous.rect },
      { action: 'playPause', rect: g.playPause.rect },
      { action: 'next', rect: g.next.rect },
      { action: 'volume', rect: g.volume, valueAxis: 'x' },
    ]
  }
  if (layout === 'Now Playing') {
    const g = nowPlayingGeometry(width, height, round)
    return [
      { action: 'playPause', rect: g.state },
      { action: 'volume', rect: g.volume, valueAxis: 'x' },
    ]
  }
  return []
}

export function touchRegionAt(
  point: TouchPoint,
  regions: readonly TransportTouchRegion[],
): { action: TransportTouchAction; value?: number } | null {
  for (const region of regions) {
    const { x, y, w, h } = region.rect
    if (point.x < x || point.y < y || point.x >= x + w || point.y >= y + h) continue
    if (region.valueAxis === 'x') {
      const value = w <= 1 ? 0 : Math.max(0, Math.min(1, (point.x - x) / (w - 1)))
      return { action: region.action, value }
    }
    return { action: region.action }
  }
  return null
}
