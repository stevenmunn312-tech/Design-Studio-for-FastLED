import { type PowerMonitorReading, POWER_MONITOR_FIELDS, POWER_MONITOR_UNITS, powerMonitorText } from '../peripherals/powerMonitor'
// The fixed layouts a `TransportDisplay` can show.
//
// The colour twin of state/displays/infoDisplay.ts, and it works the same way: pure
// functions from data to pixels, with the geometry exported so the C++
// generator emits these exact numbers rather than restating them. A margin
// typed twice is a margin that disagrees, and on a 240-pixel panel that is
// visible from across the room.
//
// One difference from the OLED module is worth stating, because it is why the
// geometry is a function rather than a table of constants. A 1-bit panel is
// always 128x64. A colour panel is 240x240 or 240x320, and rotation swaps the
// axes, so the same layout has to resolve against four sizes. Resolving it
// once here — and letting the generator call the same function with the
// panel's mounted size — is what keeps the preview and the firmware honest;
// `INFO_LAYOUT`'s flat constants would have needed the numbers written out
// again for every size.
//
// Everything a field can say goes through state/displays/displayText.ts, so truncation,
// unsupported characters and "no reading" markers behave the way they do
// everywhere else in the app.

import {
  createTftSurfaceFor, clearTftSurface, drawTftField, drawTftNameField, drawTftBar,
  drawTftRect, fillTftRect, rgb565, setTftPixel, tftTextHeight, tftTextWidth,
  type TftController, type TftField, type TftRect, type TftRotation, type TftSurface,
} from './tftSurface'
import { formatTransportTime } from '../player/transportBridge'
import { displayString } from './displayText'
import { ledStatusCountText, ledStatusLevelText } from '../output/ledOutputRuntime'
import { DISPLAY_WAITING_HINT, DISPLAY_WAITING_TEXT, type DisplaySignalKind } from './displaySignal'

export const TRANSPORT_DISPLAY_LAYOUTS = [
  'Waiting', 'Clock', 'Now Playing', 'Fixed Transport', 'Show Status', 'LED Status', 'Power Monitor', 'Diagnostics',
] as const
export type TransportDisplayLayout = (typeof TRANSPORT_DISPLAY_LAYOUTS)[number]

export function asTransportDisplayLayout(value: unknown): TransportDisplayLayout {
  const layout = String(value ?? '')
  return (TRANSPORT_DISPLAY_LAYOUTS as readonly string[]).includes(layout)
    ? (layout as TransportDisplayLayout)
    : 'Now Playing'
}

/**
 * The treatments each source offers, most-detailed first.
 *
 * The colour twin of `infoLayoutForKind`, with one difference that is the
 * whole reason this is a list rather than a single layout: a large panel has
 * room to say the same thing two ways. Now Playing and Fixed Transport are
 * both a player, so the *source* cannot choose between them and a property
 * has to — but only ever within the row the source already picked. That is
 * what keeps `tftLayout` a presentation choice instead of a content one: it
 * can change how a player screen is drawn and can never make a player screen
 * show a slideshow.
 *
 * `clock` offers exactly one treatment, the same way `slideshow` does — a
 * clock is not two different screens depending on taste, it is one reading
 * drawn large.
 */
const TRANSPORT_LAYOUTS_BY_KIND: Record<DisplaySignalKind, readonly TransportDisplayLayout[]> = {
  powerMonitor: ['Power Monitor'],
  clock: ['Clock'],
  player: ['Now Playing', 'Fixed Transport'],
  slideshow: ['Show Status'],
  ledOutput: ['LED Status'],
}

/**
 * The Layout choice that draws the panel's own screen design.
 *
 * A panel keeps its design once one exists, whatever it is showing: choosing
 * a fixed layout sets the design aside rather than deleting it, and choosing
 * this again brings it back as it was, wires and all. So "has a design" and
 * "is showing it" are two facts, and everything that means the second —
 * what is drawn, what touch reads, what firmware builds — asks
 * `shownDesignId` rather than reading `displayId`.
 */
export const CUSTOM_DESIGN_LAYOUT = 'Custom design'

/** The design this panel is drawing, or '' when it shows a fixed layout. */
export function shownDesignId(panelProps: Readonly<Record<string, unknown>>): string {
  return String(panelProps.tftLayout ?? '') === CUSTOM_DESIGN_LAYOUT
    ? String(panelProps.displayId ?? '')
    : ''
}

/** Choices that can actually affect the currently wired source, plus self-test. */
export function transportLayoutChoicesForKind(
  kind: DisplaySignalKind | null,
): readonly TransportDisplayLayout[] {
  return [...(kind ? TRANSPORT_LAYOUTS_BY_KIND[kind] : ['Waiting'] as const), 'Diagnostics']
}

/** Whether a source has any colour layout at all. */
export function transportSupportsKind(kind: DisplaySignalKind): boolean {
  return TRANSPORT_LAYOUTS_BY_KIND[kind].length > 0
}

/**
 * The screen a plugged-in source produces, honouring `treatment` when the
 * source offers more than one and the property names one of them.
 *
 * Null means this source has no colour layout, which the caller reports and
 * draws as `Waiting`. A treatment belonging to another kind is ignored rather
 * than rejected: switching a panel from a Slideshow to a Music Player leaves
 * `Show Status` behind in the property, and falling back to the source's own
 * first treatment is the reading that matches what is actually plugged in.
 */
export function transportLayoutForKind(
  kind: DisplaySignalKind,
  treatment?: unknown,
): TransportDisplayLayout | null {
  const offered = TRANSPORT_LAYOUTS_BY_KIND[kind]
  if (offered.length === 0) return null
  const named = String(treatment ?? '')
  return offered.find((layout) => layout === named) ?? offered[0]
}

// ── Shared metrics ──────────────────────────────────────────────────────────

/**
 * The pixel vocabulary both layouts are built from.
 *
 * Text scales are integer repeats of the display font (`displayFont.ts`), 5x8
 * with lower case. At 2 a row is 16 pixels tall and a 240-pixel panel holds 18
 * characters, which is the size every row of words uses: at 1 the font is 8
 * pixels tall, too small to read at arm's length, and at 3 a title is cut to
 * 12 characters. A heading is therefore told apart by colour and position,
 * not by size. `numeralScale` is for a short reading of known length, the
 * clock's time and a fixture's level, which can afford to be the largest
 * thing on the glass.
 */
export const TRANSPORT_METRICS = {
  margin: 8,
  /** Vertical gap between stacked rows. */
  rowGap: 6,
  bodyScale: 2,
  headingScale: 2,
  numeralScale: 3,
  barHeight: 12,
  /** Space between the picture and the text under it. */
  artGap: 12,
} as const

/**
 * The same vocabulary for small glass (an ST7735's 128x160 or 128x128).
 *
 * At the scale every row uses on a 240-pixel panel, 128 pixels hold nine
 * characters and the rows alone are taller than the glass. So the rows of
 * words drop to scale 1, which a 1.8-inch panel is read at from closer than a
 * 2.4-inch one is, and only the one line that names what is running stays at
 * 2. Margins and gaps halve with them.
 */
const SMALL_METRICS = {
  margin: 4,
  rowGap: 4,
  bodyScale: 1,
  headingScale: 2,
  barHeight: 8,
  artGap: 4,
} as const

/**
 * The heading's scale on small glass: 2 where a row holds at least ten
 * characters of it, and 1 on a narrower strip (the 80-pixel glass), where 2
 * would cut a name to six.
 */
function smallHeadingScale(inner: number): number {
  return tftTextWidth('0123456789', SMALL_METRICS.headingScale) <= inner ? SMALL_METRICS.headingScale : SMALL_METRICS.bodyScale
}

/** A panel is small glass when either side is under this; the 240-pixel compositions need both. */
const SMALL_GLASS_BELOW = 200

function isSmallGlass(width: number, height: number): boolean {
  return width < SMALL_GLASS_BELOW || height < SMALL_GLASS_BELOW
}

/** The smallest picture worth drawing: under this the LEDs are a smudge, and the layout does not fit. */
const SMALL_PICTURE_MIN = 24

/**
 * The picture square on small glass: as large as the room left for it, up to
 * the full-size square, and a whole multiple of 8 so an 8- or 16-wide matrix
 * lands on whole pixels. Zero when there is no room, which is how the layout
 * reports that it does not fit (`transportLayoutFits`).
 */
function smallPictureSize(roomW: number, roomH: number): number {
  const size = Math.floor(Math.min(roomW, roomH, TRANSPORT_PICTURE_W) / 8) * 8
  return size >= SMALL_PICTURE_MIN ? size : 0
}

/**
 * The picture square, in pixels: the frame the LEDs' own picture is drawn in.
 *
 * Square and fixed, so the text rows around it sit in the same place whatever
 * the LEDs are. 96 leaves room under it for three text rows and the transport
 * block on the shortest catalogued panel.
 */
export const TRANSPORT_PICTURE_W = 96
export const TRANSPORT_PICTURE_H = 96

/**
 * How often the device redraws the picture, in milliseconds. A 96-pixel
 * square is about 18 KB on the bus, some 4 ms at 40 MHz, so ten a second
 * keeps it moving without taking a visible share of the LED loop or of an SD
 * card on the same bus.
 */
export const TRANSPORT_PICTURE_INTERVAL_MS = 100

/**
 * Beyond this aspect ratio a canvas is a strip, not a picture: drawn to scale
 * it would be a line a pixel or two tall. A strip fills the frame instead, each
 * LED a band across it.
 */
export const TRANSPORT_PICTURE_STRIP_RATIO = 4

/** The LEDs' composition canvas, row-major: what the device's `leds` holds. */
export type TransportPictureFrame = readonly (readonly { r: number; g: number; b: number }[])[]

/**
 * Where a `width` x `height` canvas is drawn inside the picture frame.
 *
 * Inside the frame's one-pixel border; at a whole number of pixels per LED
 * when at least one fits, so every LED is the same size, and centred. A strip
 * (see `TRANSPORT_PICTURE_STRIP_RATIO`) fills the inside instead. The device
 * is handed these numbers, so the preview and the glass cannot place the
 * picture differently.
 */
export function transportPictureBox(width: number, height: number, frame: TftRect): TftRect {
  const inside = { x: frame.x + 1, y: frame.y + 1, w: Math.max(1, frame.w - 2), h: Math.max(1, frame.h - 2) }
  const cols = Math.max(1, Math.floor(width))
  const rows = Math.max(1, Math.floor(height))
  const aspect = cols / rows
  if (aspect > TRANSPORT_PICTURE_STRIP_RATIO || aspect < 1 / TRANSPORT_PICTURE_STRIP_RATIO) return inside
  const fit = Math.min(inside.w / cols, inside.h / rows)
  const scale = fit >= 1 ? Math.floor(fit) : fit
  const w = Math.max(1, Math.min(inside.w, Math.floor(cols * scale)))
  const h = Math.max(1, Math.min(inside.h, Math.floor(rows * scale)))
  return { x: inside.x + Math.floor((inside.w - w) / 2), y: inside.y + Math.floor((inside.h - h) / 2), w, h }
}

/**
 * The picture: an empty frame, then the canvas drawn into its box by nearest
 * LED, packed as the device packs a `CRGB`. Panel pixel (px, py) of the box
 * shows LED (px * width / w, py * height / h), integer division, which is
 * `_tftPicture`'s loop.
 */
export function drawTransportPicture(surface: TftSurface, frame: TftRect, picture: TransportPictureFrame): void {
  const c = TRANSPORT_COLORS
  fillTftRect(surface, frame.x, frame.y, frame.w, frame.h, c.background)
  drawTftRect(surface, frame.x, frame.y, frame.w, frame.h, c.artFrame)
  const rows = picture.length
  const cols = picture[0]?.length ?? 0
  if (rows < 1 || cols < 1) return
  const box = transportPictureBox(cols, rows, frame)
  for (let py = 0; py < box.h; py++) {
    const row = picture[Math.floor((py * rows) / box.h)]
    for (let px = 0; px < box.w; px++) {
      const led = row?.[Math.floor((px * cols) / box.w)]
      const color = led ? rgb565(Math.floor(led.r), Math.floor(led.g), Math.floor(led.b)) : c.background
      setTftPixel(surface, box.x + px, box.y + py, color)
    }
  }
}

/**
 * The panel's colours, packed once.
 *
 * Named for their role rather than their hue so a later theme changes one
 * table. Dark ground and light text because the panel sits beside running
 * LEDs, where a white screen is the brightest thing in the room.
 */
export const TRANSPORT_COLORS = {
  background: rgb565(0, 0, 0),
  text: rgb565(255, 255, 255),
  /** Secondary rows: present, but not competing with the title. */
  dim: rgb565(150, 150, 158),
  accent: rgb565(0, 208, 224),
  /** A bar's unfilled interior, which is painted rather than left alone. */
  track: rgb565(40, 44, 52),
  outline: rgb565(90, 96, 106),
  on: rgb565(64, 220, 120),
  off: rgb565(226, 72, 72),
  /** The picture's frame, and all of it when there is nothing to draw. */
  artFrame: rgb565(60, 64, 72),
} as const

const M = TRANSPORT_METRICS

function field(x: number, y: number, w: number, scale: number, align: TftField['align']): TftField {
  return { x, y, w, h: tftTextHeight(scale), scale, align }
}

// ── Round glass ─────────────────────────────────────────────────────────────
//
// A round panel (a GC9A01's 1.28-inch glass) has a square of frame memory and
// shows the circle inscribed in it. A layout composed for a rectangle puts its
// first and last rows in corners the bezel covers, so each layout has a
// composition of its own for round glass: the same blocks in the same order at
// the same type sizes, stacked as one block about the centre, each row centred
// and only as wide as the circle is at its height. The picture shrinks to
// what the circle leaves, as it does on small glass.
//
// Every geometry function takes `round` and hands over to its round twin, so
// the preview, the firmware and the fit check all resolve the same boxes.

/** Air between the end of a row and the edge of a round glass. */
const ROUND_EDGE = 6

/** The widest row a round glass of diameter `d` shows whole from `y` to `y + h`. */
function roundSpan(d: number, y: number, h: number): { x: number; w: number } {
  const r = d / 2
  const reach = Math.max(Math.abs(y - r), Math.abs(y + h - r))
  const half = reach >= r ? 0 : Math.max(0, Math.floor(Math.sqrt((r * r) - (reach * reach))) - ROUND_EDGE)
  return { x: Math.round(r - half), w: half * 2 }
}

/** A row of text across a round glass at `y`: centred, and as wide as the glass is there. */
function roundField(d: number, y: number, scale: number): TftField {
  const span = roundSpan(d, y, tftTextHeight(scale))
  return field(span.x, y, span.w, scale, 'center')
}

/** Where a block of this height starts so that it is centred on a round glass. */
function roundTop(d: number, blockH: number): number {
  return Math.max(0, Math.floor((d - blockH) / 2))
}

/** Whether every corner of a box is on a round glass of diameter `d`. */
function onRoundGlass(box: TftRect, d: number): boolean {
  const r = d / 2
  return [box.x, box.x + box.w].every((x) => [box.y, box.y + box.h].every((y) => Math.hypot(x - r, y - r) <= r))
}

/** A square picture centred across a round glass with its top at `y`: the largest that fits, or none. */
function roundPicture(d: number, bottomY: number, topLimit: number): TftRect {
  for (let size = TRANSPORT_PICTURE_W; size >= SMALL_PICTURE_MIN; size -= 8) {
    const box = { x: Math.floor((d - size) / 2), y: bottomY - size, w: size, h: size }
    // Two pixels clear of the bezel, so the frame's own line is seen.
    if (box.y >= topLimit && onRoundGlass({ x: box.x - 2, y: box.y - 2, w: size + 4, h: size + 4 }, d)) return box
  }
  return { x: Math.floor(d / 2), y: bottomY, w: 0, h: 0 }
}

// ── Waiting ─────────────────────────────────────────────────────────────────

export interface TransportWaitingGeometry {
  message: TftField
  /** Dropped on a panel with no room for a second row. */
  hint: TftField | null
}

/**
 * Nothing is plugged in, and the panel says so.
 *
 * Same reasoning as the OLED's waiting screen: a blank panel and a dead panel
 * look identical on a bench, and the one that tells you which costs nothing.
 * The second row names the port to look at, which is the whole of the user's
 * next move.
 *
 * Both rows are centred as a block on the glass rather than pinned to the top
 * margin. A colour panel is large enough that a two-row message in the corner
 * reads as a rendering fault rather than as a message.
 */
export function transportWaitingGeometry(width: number, height: number, round = false): TransportWaitingGeometry {
  if (round) return roundWaitingGeometry(Math.min(width, height))
  const inner = width - (M.margin * 2)
  // The one layout that sizes its own text. Everywhere else a field truncates
  // because the content is a stranger's ID3 tag and no scale would fit every
  // title; here the string is fixed and known, so a heading scale that spills
  // it is a choice to show two thirds of the only sentence the panel exists
  // to say. "WAITING FOR A S..." overflows a 240-wide panel by thirteen
  // pixels, which is not a legibility trade — it is a lost message.
  const messageScale = waitingMessageScale(inner)
  const messageH = tftTextHeight(messageScale)
  const hintH = tftTextHeight(M.bodyScale)
  const both = messageH + M.rowGap + hintH
  const roomForHint = both + (M.margin * 2) <= height
  const blockH = roomForHint ? both : messageH
  const top = Math.max(M.margin, ((height - blockH) / 2) | 0)
  return {
    message: field(M.margin, top, inner, messageScale, 'center'),
    hint: roomForHint
      ? field(M.margin, top + messageH + M.rowGap, inner, M.bodyScale, 'center')
      : null,
  }
}

/** Waiting on round glass: the same two rows, centred as a block. */
function roundWaitingGeometry(d: number): TransportWaitingGeometry {
  const hintH = tftTextHeight(M.bodyScale)
  const at = (scale: number): TransportWaitingGeometry => {
    const messageH = tftTextHeight(scale)
    const top = roundTop(d, messageH + M.rowGap + hintH)
    return { message: roundField(d, top, scale), hint: roundField(d, top + messageH + M.rowGap, M.bodyScale) }
  }
  // The largest scale that shows the message whole on the row it lands on.
  for (let scale = M.headingScale; scale > M.bodyScale; scale -= 1) {
    const geometry = at(scale)
    if (tftTextWidth(DISPLAY_WAITING_TEXT, scale) <= geometry.message.w) return geometry
  }
  return at(M.bodyScale)
}

/**
 * The largest scale that shows the waiting message whole, down to body size.
 *
 * Derived from the metrics rather than tabulated against panel widths, so a
 * narrower module or a longer message resolves itself instead of quietly
 * losing its tail. It stops at `bodyScale`: below that the message would be
 * smaller than the hint under it, which inverts what the two rows mean.
 */
function waitingMessageScale(inner: number): number {
  for (let scale = M.headingScale; scale > M.bodyScale; scale -= 1) {
    if (tftTextWidth(DISPLAY_WAITING_TEXT, scale) <= inner) return scale
  }
  return M.bodyScale
}

export function drawTransportWaiting(surface: TftSurface): void {
  const g = transportWaitingGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS
  drawTftField(surface, g.message, DISPLAY_WAITING_TEXT, c.text, c.background)
  if (g.hint) drawTftField(surface, g.hint, DISPLAY_WAITING_HINT, c.dim, c.background)
}

// ── Now Playing ─────────────────────────────────────────────────────────────

/**
 * How long each name has been on the glass, in milliseconds.
 *
 * A name too long for its row travels through it (`drawTftNameField`), from
 * its start each time it changes. The device keeps that time per field; the
 * preview hands it in here. Absent reads as just arrived: the start of the name.
 */
export type TransportNameAges = Partial<Record<'title' | 'artist' | 'patternName' | 'name', number>>

/** What one panel's names last said and when each arrived: the preview's twin of the device's scroll state. */
export type TransportNameClock = Map<string, { text: string; sinceMs: number }>

/**
 * The age of each name at `nowMs`, restarting any that changed since the last
 * call. A clock that ran backwards is a restart, so the name arrives again.
 */
export function transportNameAges(
  clock: TransportNameClock, names: Partial<Record<keyof TransportNameAges, string>>, nowMs: number,
): TransportNameAges {
  const ages: TransportNameAges = {}
  for (const [field, text] of Object.entries(names) as [keyof TransportNameAges, string][]) {
    let entry = clock.get(field)
    if (!entry || entry.text !== text || nowMs < entry.sinceMs) {
      entry = { text, sinceMs: nowMs }
      clock.set(field, entry)
    }
    ages[field] = nowMs - entry.sinceMs
  }
  return ages
}

export interface TransportNowPlayingData {
  title: string
  artist: string
  elapsedSec: number
  durationSec: number
  /** 0-1; clamped where it is drawn, not where it arrives. */
  progress: number
  playing: boolean
  /** 0-1. */
  volume: number
  patternName: string
  /**
   * The LEDs as the player last drew them, or null when it draws none: an
   * empty frame then, so a missing picture does not read as a black one.
   */
  picture: TransportPictureFrame | null
  nameAges?: TransportNameAges
}

export interface NowPlayingGeometry {
  picture: TftRect
  title: TftField
  artist: TftField
  pattern: TftField
  progress: TftRect
  elapsed: TftField
  duration: TftField
  state: TftField
  volumeLabel: TftField
  volume: TftRect
}

/** Widest state word, so the field never resizes between PLAY and PAUSE. */
const STATE_WORDS = ['PLAY', 'PAUSE'] as const
const VOLUME_LABEL = 'VOL'

/**
 * Resolve the Now Playing layout for a panel of this size.
 *
 * The transport block is anchored to the bottom and the artwork block is
 * centred in what is left above it. A 240x320 panel therefore gets its extra
 * eighty pixels as breathing room around the artwork rather than as a band of
 * dead space at one end, and every panel puts elapsed/duration and the bar in
 * the same place relative to the bottom edge — which is where the eye looks
 * for them.
 */
export function nowPlayingGeometry(width: number, height: number, round = false): NowPlayingGeometry {
  if (round) return roundNowPlayingGeometry(Math.min(width, height))
  if (isSmallGlass(width, height)) return smallNowPlayingGeometry(width, height)
  const inner = width - (M.margin * 2)
  const bodyH = tftTextHeight(M.bodyScale)
  const headingH = tftTextHeight(M.headingScale)

  // Bottom-anchored, upwards: transport row, times row, progress bar.
  const stateY = height - M.margin - bodyH
  const timesY = stateY - M.rowGap - bodyH
  const progressY = timesY - M.rowGap - M.barHeight

  // The picture and its three text rows, centred in the space that remains.
  // A panel 240 pixels tall has no slack for the group at its preferred
  // spacing, so the gap under the picture closes first: the rows of words
  // keep their pitch and the last one stays a row gap clear of the bar.
  const region = progressY - M.margin
  const rows = headingH + M.rowGap + bodyH + M.rowGap + bodyH
  const short = Math.max(0, TRANSPORT_PICTURE_H + M.artGap + rows + M.rowGap - region)
  const artGap = Math.max(M.rowGap, M.artGap - short)
  const groupH = TRANSPORT_PICTURE_H + artGap + rows
  const topY = M.margin + Math.max(0, Math.floor((region - groupH - M.rowGap) / 2))

  const artX = M.margin + Math.max(0, Math.floor((inner - TRANSPORT_PICTURE_W) / 2))
  const titleY = topY + TRANSPORT_PICTURE_H + artGap
  const artistY = titleY + headingH + M.rowGap
  const patternY = artistY + bodyH + M.rowGap

  // The transport row is a fixed state word, a label, and the bar that takes
  // whatever is left. Sized from the widest word so PLAY and PAUSE do not
  // move the volume bar under them.
  const stateW = Math.max(...STATE_WORDS.map((word) => tftTextWidth(word, M.bodyScale)))
  // A space of the row's own type between the two words, so PAUSE and VOL
  // read as two words rather than one.
  const volumeLabelX = M.margin + stateW + tftTextWidth(' ', M.bodyScale)
  const volumeLabelW = tftTextWidth(VOLUME_LABEL, M.bodyScale)
  const volumeX = volumeLabelX + volumeLabelW + M.rowGap

  const halfTimes = Math.floor(inner / 2)

  return {
    picture: { x: artX, y: topY, w: TRANSPORT_PICTURE_W, h: TRANSPORT_PICTURE_H },
    title: field(M.margin, titleY, inner, M.headingScale, 'center'),
    artist: field(M.margin, artistY, inner, M.bodyScale, 'center'),
    pattern: field(M.margin, patternY, inner, M.bodyScale, 'center'),
    progress: { x: M.margin, y: progressY, w: inner, h: M.barHeight },
    elapsed: field(M.margin, timesY, halfTimes, M.bodyScale, 'left'),
    duration: field(M.margin + halfTimes, timesY, inner - halfTimes, M.bodyScale, 'right'),
    state: field(M.margin, stateY, stateW, M.bodyScale, 'left'),
    volumeLabel: field(volumeLabelX, stateY, volumeLabelW, M.bodyScale, 'left'),
    // The volume bar is one body row tall rather than `barHeight`, so the
    // bottom margin stays a margin instead of being a pixel short of one.
    volume: { x: volumeX, y: stateY, w: width - M.margin - volumeX, h: bodyH },
  }
}

/**
 * Now Playing on small glass: the same blocks in the same order, at the small
 * metrics. The transport block is anchored to the bottom as on a large panel;
 * the picture takes what the rows leave and the group is centred in it.
 */
function smallNowPlayingGeometry(width: number, height: number): NowPlayingGeometry {
  const S = SMALL_METRICS
  const inner = width - (S.margin * 2)
  const bodyH = tftTextHeight(S.bodyScale)
  const headingScale = smallHeadingScale(inner)
  const headingH = tftTextHeight(headingScale)

  const stateY = height - S.margin - bodyH
  const timesY = stateY - S.rowGap - bodyH
  const progressY = timesY - S.rowGap - S.barHeight

  const region = progressY - S.margin
  const rows = headingH + S.rowGap + bodyH + S.rowGap + bodyH
  const art = smallPictureSize(inner, region - S.rowGap - rows - S.artGap)
  const groupH = art + S.artGap + rows
  const topY = S.margin + Math.max(0, Math.floor((region - groupH - S.rowGap) / 2))

  const titleY = topY + art + S.artGap
  const artistY = titleY + headingH + S.rowGap
  const patternY = artistY + bodyH + S.rowGap

  const stateW = Math.max(...STATE_WORDS.map((word) => tftTextWidth(word, S.bodyScale)))
  const volumeLabelX = S.margin + stateW + tftTextWidth(' ', S.bodyScale)
  const volumeLabelW = tftTextWidth(VOLUME_LABEL, S.bodyScale)
  const volumeX = volumeLabelX + volumeLabelW + S.rowGap
  const halfTimes = Math.floor(inner / 2)

  return {
    picture: { x: S.margin + Math.floor((inner - art) / 2), y: topY, w: art, h: art },
    title: field(S.margin, titleY, inner, headingScale, 'center'),
    artist: field(S.margin, artistY, inner, S.bodyScale, 'center'),
    pattern: field(S.margin, patternY, inner, S.bodyScale, 'center'),
    progress: { x: S.margin, y: progressY, w: inner, h: S.barHeight },
    elapsed: field(S.margin, timesY, halfTimes, S.bodyScale, 'left'),
    duration: field(S.margin + halfTimes, timesY, inner - halfTimes, S.bodyScale, 'right'),
    state: field(S.margin, stateY, stateW, S.bodyScale, 'left'),
    volumeLabel: field(volumeLabelX, stateY, volumeLabelW, S.bodyScale, 'left'),
    volume: { x: volumeX, y: stateY, w: width - S.margin - volumeX, h: bodyH },
  }
}

/** The shortest volume bar worth drawing beside its label. */
const ROUND_VOLUME_MIN = 40

/**
 * Now Playing on round glass. The transport row is the widest thing on the
 * layout, so it sits as low as the circle is still wide enough for it; the
 * rows stack upward from there, and the picture takes what is left above
 * them, where the circle is narrow and a square is not.
 */
function roundNowPlayingGeometry(d: number): NowPlayingGeometry {
  const bodyH = tftTextHeight(M.bodyScale)
  const gap = M.rowGap
  const stateW = Math.max(...STATE_WORDS.map((word) => tftTextWidth(word, M.bodyScale)))
  const spaceW = tftTextWidth(' ', M.bodyScale)
  const labelW = tftTextWidth(VOLUME_LABEL, M.bodyScale)
  const fixedW = stateW + spaceW + labelW + gap
  let stateY = Math.floor(d / 2)
  while (stateY + 1 + bodyH <= d && roundSpan(d, stateY + 1, bodyH).w >= fixedW + ROUND_VOLUME_MIN) stateY += 1
  const timesY = stateY - gap - bodyH
  const progressY = timesY - gap - M.barHeight
  const patternY = progressY - gap - bodyH
  const artistY = patternY - gap - bodyH
  const titleY = artistY - gap - tftTextHeight(M.headingScale)
  const row = roundSpan(d, stateY, bodyH)
  const times = roundSpan(d, timesY, bodyH)
  const halfTimes = Math.floor(times.w / 2)
  const bar = roundSpan(d, progressY, M.barHeight)
  return {
    picture: roundPicture(d, titleY - gap, 0),
    title: roundField(d, titleY, M.headingScale),
    artist: roundField(d, artistY, M.bodyScale),
    pattern: roundField(d, patternY, M.bodyScale),
    progress: { x: bar.x, y: progressY, w: bar.w, h: M.barHeight },
    elapsed: field(times.x, timesY, halfTimes, M.bodyScale, 'left'),
    duration: field(times.x + halfTimes, timesY, times.w - halfTimes, M.bodyScale, 'right'),
    state: field(row.x, stateY, stateW, M.bodyScale, 'left'),
    volumeLabel: field(row.x + stateW + spaceW, stateY, labelW, M.bodyScale, 'left'),
    volume: { x: row.x + fixedW, y: stateY, w: row.w - fixedW, h: bodyH },
  }
}

/** Elapsed and duration as the transport bridge writes them everywhere else. */
export function nowPlayingTimes(data: TransportNowPlayingData): { elapsed: string; duration: string } {
  return {
    elapsed: formatTransportTime(data.elapsedSec),
    duration: formatTransportTime(data.durationSec),
  }
}

/** The word the transport state shows. A word, because the font has no triangle. */
export function nowPlayingStateText(playing: boolean): string {
  return playing ? STATE_WORDS[0] : STATE_WORDS[1]
}

/**
 * Now Playing: the LEDs' picture, what is playing, where it is up to, and the transport.
 *
 * The pattern name sits with the track rather than in a corner, because on
 * this appliance the pattern and the song are one thing the user is looking
 * at: the LEDs are running that pattern to that track.
 */
export function drawTransportNowPlaying(surface: TftSurface, data: TransportNowPlayingData): void {
  const g = nowPlayingGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS

  // An empty frame where the picture goes, so no picture reads as missing
  // rather than as LEDs that happen to be black — which plenty legitimately are.
  if (data.picture) {
    drawTransportPicture(surface, g.picture, data.picture)
  } else {
    fillTftRect(surface, g.picture.x, g.picture.y, g.picture.w, g.picture.h, c.background)
    drawTftRect(surface, g.picture.x, g.picture.y, g.picture.w, g.picture.h, c.artFrame)
  }

  drawTftNameField(surface, g.title, displayString(data.title), c.text, c.background, data.nameAges?.title)
  drawTftNameField(surface, g.artist, displayString(data.artist), c.dim, c.background, data.nameAges?.artist)
  drawTftNameField(surface, g.pattern, displayString(data.patternName), c.accent, c.background, data.nameAges?.patternName)

  drawTftBar(surface, g.progress, data.progress, c.accent, c.track, c.outline)

  const times = nowPlayingTimes(data)
  drawTftField(surface, g.elapsed, times.elapsed, c.text, c.background)
  drawTftField(surface, g.duration, times.duration, c.dim, c.background)

  drawTftField(surface, g.state, nowPlayingStateText(data.playing), c.text, c.background)
  drawTftField(surface, g.volumeLabel, VOLUME_LABEL, c.dim, c.background)
  drawTftBar(surface, g.volume, data.volume, c.text, c.track, c.outline)
}

// ── Fixed Transport ─────────────────────────────────────────────────────────

export interface TransportFixedData {
  title: string
  patternName: string
  playing: boolean
  volume: number
  nameAges?: TransportNameAges
}

export interface TransportButtonGeometry {
  rect: TftRect
  label: TftField
}

export interface FixedTransportGeometry {
  title: TftField
  pattern: TftField
  previous: TransportButtonGeometry
  playPause: TransportButtonGeometry
  next: TransportButtonGeometry
  volumeLabel: TftField
  volume: TftRect
}

/** Three finger-sized transport buttons and one absolute volume control. */
export function fixedTransportGeometry(width: number, height: number, round = false): FixedTransportGeometry {
  if (round) return roundFixedTransportGeometry(Math.min(width, height))
  if (isSmallGlass(width, height)) return smallFixedTransportGeometry(width, height)
  const inner = width - (M.margin * 2)
  const headingH = tftTextHeight(M.headingScale)
  const bodyH = tftTextHeight(M.bodyScale)
  const titleY = M.margin
  const patternY = titleY + headingH + M.rowGap
  const volumeY = height - M.margin - M.barHeight
  const volumeLabelW = tftTextWidth(VOLUME_LABEL, M.bodyScale)
  const volumeX = M.margin + volumeLabelW + M.rowGap
  const buttonsTop = patternY + bodyH + (M.rowGap * 2)
  const buttonsBottom = volumeY - (M.rowGap * 2)
  const buttonH = Math.max(44, Math.min(64, buttonsBottom - buttonsTop))
  const buttonY = buttonsTop + Math.max(0, Math.floor((buttonsBottom - buttonsTop - buttonH) / 2))
  const gap = M.rowGap
  const buttonW = Math.floor((inner - (gap * 2)) / 3)
  const widths = [buttonW, buttonW, inner - (buttonW * 2) - (gap * 2)]
  const xs = [M.margin, M.margin + buttonW + gap, M.margin + (buttonW * 2) + (gap * 2)]
  const button = (index: number): TransportButtonGeometry => {
    const rect = { x: xs[index], y: buttonY, w: widths[index], h: buttonH }
    return {
      rect,
      label: field(rect.x + 2, rect.y + Math.floor((rect.h - bodyH) / 2), rect.w - 4, M.bodyScale, 'center'),
    }
  }
  return {
    title: field(M.margin, titleY, inner, M.headingScale, 'center'),
    pattern: field(M.margin, patternY, inner, M.bodyScale, 'center'),
    previous: button(0), playPause: button(1), next: button(2),
    volumeLabel: field(M.margin, volumeY + 1, volumeLabelW, M.bodyScale, 'left'),
    volume: { x: volumeX, y: volumeY, w: width - M.margin - volumeX, h: M.barHeight },
  }
}

/**
 * Fixed Transport on small glass: the small metrics, so the button words are
 * whole. A strip too narrow for PAUSE three across (the 80-pixel glass) stacks
 * the buttons instead.
 */
function smallFixedTransportGeometry(width: number, height: number): FixedTransportGeometry {
  const S = SMALL_METRICS
  const inner = width - (S.margin * 2)
  const bodyH = tftTextHeight(S.bodyScale)
  const headingScale = smallHeadingScale(inner)
  const patternY = S.margin + tftTextHeight(headingScale) + S.rowGap
  const volumeY = height - S.margin - S.barHeight
  const volumeLabelW = tftTextWidth(VOLUME_LABEL, S.bodyScale)
  const volumeX = S.margin + volumeLabelW + S.rowGap
  const top = patternY + bodyH + (S.rowGap * 2)
  const room = volumeY - (S.rowGap * 2) - top
  const gap = S.rowGap
  const acrossW = Math.floor((inner - (gap * 2)) / 3)
  const stacked = acrossW - 4 < tftTextWidth('PAUSE', S.bodyScale)
  const buttonH = Math.min(64, stacked ? Math.floor((room - (gap * 2)) / 3) : room)
  const blockH = stacked ? (buttonH * 3) + (gap * 2) : buttonH
  const buttonY = top + Math.max(0, Math.floor((room - blockH) / 2))
  const button = (index: number): TransportButtonGeometry => {
    const rect = stacked
      ? { x: S.margin, y: buttonY + (index * (buttonH + gap)), w: inner, h: buttonH }
      : {
        x: S.margin + (index * (acrossW + gap)),
        y: buttonY,
        w: index === 2 ? inner - (acrossW * 2) - (gap * 2) : acrossW,
        h: buttonH,
      }
    return {
      rect,
      label: field(rect.x + 2, rect.y + Math.floor((rect.h - bodyH) / 2), rect.w - 4, S.bodyScale, 'center'),
    }
  }
  return {
    title: field(S.margin, S.margin, inner, headingScale, 'center'),
    pattern: field(S.margin, patternY, inner, S.bodyScale, 'center'),
    previous: button(0), playPause: button(1), next: button(2),
    volumeLabel: field(S.margin, volumeY, volumeLabelW, S.bodyScale, 'left'),
    volume: { x: volumeX, y: volumeY, w: width - S.margin - volumeX, h: S.barHeight },
  }
}

/** Fixed Transport on round glass: the buttons across the middle, where the glass is widest. */
function roundFixedTransportGeometry(d: number): FixedTransportGeometry {
  const bodyH = tftTextHeight(M.bodyScale)
  const headingH = tftTextHeight(M.headingScale)
  const gap = M.rowGap
  const buttonH = 56
  const top = roundTop(d, headingH + gap + bodyH + (gap * 2) + buttonH + (gap * 2) + bodyH)
  const patternY = top + headingH + gap
  const buttonY = patternY + bodyH + (gap * 2)
  const volumeY = buttonY + buttonH + (gap * 2)
  const across = roundSpan(d, buttonY, buttonH)
  const buttonW = Math.floor((across.w - (gap * 2)) / 3)
  const widths = [buttonW, buttonW, across.w - (buttonW * 2) - (gap * 2)]
  const xs = [across.x, across.x + buttonW + gap, across.x + (buttonW * 2) + (gap * 2)]
  const button = (index: number): TransportButtonGeometry => {
    const rect = { x: xs[index], y: buttonY, w: widths[index], h: buttonH }
    return { rect, label: field(rect.x + 2, rect.y + Math.floor((rect.h - bodyH) / 2), rect.w - 4, M.bodyScale, 'center') }
  }
  const volumeRow = roundSpan(d, volumeY, bodyH)
  const volumeLabelW = tftTextWidth(VOLUME_LABEL, M.bodyScale)
  return {
    title: roundField(d, top, M.headingScale),
    pattern: roundField(d, patternY, M.bodyScale),
    previous: button(0), playPause: button(1), next: button(2),
    volumeLabel: field(volumeRow.x, volumeY, volumeLabelW, M.bodyScale, 'left'),
    volume: { x: volumeRow.x + volumeLabelW + gap, y: volumeY + 1, w: volumeRow.w - volumeLabelW - gap, h: M.barHeight },
  }
}

function drawTransportButton(
  surface: TftSurface,
  button: TransportButtonGeometry,
  label: string,
  active = false,
): void {
  const c = TRANSPORT_COLORS
  fillTftRect(surface, button.rect.x, button.rect.y, button.rect.w, button.rect.h, active ? c.accent : c.track)
  drawTftRect(surface, button.rect.x, button.rect.y, button.rect.w, button.rect.h, active ? c.text : c.outline)
  drawTftField(surface, button.label, label, active ? c.background : c.text, active ? c.accent : c.track)
}

export function drawTransportFixed(surface: TftSurface, data: TransportFixedData): void {
  const g = fixedTransportGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS
  drawTftNameField(surface, g.title, displayString(data.title), c.text, c.background, data.nameAges?.title)
  drawTftNameField(surface, g.pattern, displayString(data.patternName), c.accent, c.background, data.nameAges?.patternName)
  drawTransportButton(surface, g.previous, 'PREV')
  drawTransportButton(surface, g.playPause, data.playing ? 'PAUSE' : 'PLAY', data.playing)
  drawTransportButton(surface, g.next, 'NEXT')
  drawTftField(surface, g.volumeLabel, VOLUME_LABEL, c.dim, c.background)
  drawTftBar(surface, g.volume, data.volume, c.text, c.track, c.outline)
}

// ── Show Status ─────────────────────────────────────────────────────────────

/**
 * What a Slideshow knows, and nothing else.
 *
 * This layout used to carry section, BPM, beat, output state and brightness
 * as well. None of those has a source: `PatternSlideshow` has no tempo or
 * section concept at all, and the two output readings belong to the LED
 * output rather than to the show. They only ever resolved in a normal sketch,
 * wired from arbitrary graph nodes — which is the custom-UI capability, and
 * it moves there wholesale rather than surviving as five fields that a
 * template build reports unresolved. The fixed-display design
 * (docs/design/displays.md) did the same to the OLED's `Status` layout, for
 * the same reason.
 *
 * What is left is `PatternSelectValue` drawn large: which pattern is running,
 * where it sits in the collection, and what it looks like.
 */
export interface TransportShowStatusData {
  patternName: string
  /** 0-based, the way `patternSelection.ts` counts. The panel shows it 1-based. */
  patternIndex: number
  patternCount: number
  /**
   * The LEDs as the slideshow last drew them, or null/absent when there are
   * none to show.
   *
   * Unlike Now Playing, no picture draws no frame either: Show Status without
   * one is the text-only layout it always was.
   */
  picture?: TransportPictureFrame | null
  nameAges?: TransportNameAges
}

export interface ShowStatusGeometry {
  pattern: TftField
  ordinal: TftField
  status: TftField
  /** Where the LEDs' picture goes. */
  picture: TftRect
}

const STATUS_PLAYING = 'PLAYING'

/**
 * Resolve the Show Status layout for a panel of this size.
 *
 * Read top to bottom it answers, in order: what is running, where in the show
 * it is, and what it looks like. The picture takes the band below the text
 * rows, centred both ways, so the text rows sit exactly where the text-only
 * layout put them and a panel with no picture loses nothing else. Every
 * catalogued mounting (240x240, 240x320, 320x240) leaves that band taller than
 * the fixed 96-pixel square with a clear gap either side.
 */
export function showStatusGeometry(width: number, height: number, round = false): ShowStatusGeometry {
  if (round) return roundShowStatusGeometry(Math.min(width, height))
  if (isSmallGlass(width, height)) {
    // Small glass: the same three rows at the small metrics, and the picture as
    // large as the band under them allows.
    const S = SMALL_METRICS
    const smallInner = width - (S.margin * 2)
    const smallBodyH = tftTextHeight(S.bodyScale)
    const smallHeading = smallHeadingScale(smallInner)
    const smallOrdinalY = S.margin + tftTextHeight(smallHeading) + S.rowGap
    const smallStatusY = smallOrdinalY + smallBodyH + S.rowGap
    const top = smallStatusY + smallBodyH + S.artGap
    const art = smallPictureSize(smallInner, height - S.margin - top)
    return {
      pattern: field(S.margin, S.margin, smallInner, smallHeading, 'left'),
      ordinal: field(S.margin, smallOrdinalY, smallInner, S.bodyScale, 'left'),
      status: field(S.margin, smallStatusY, smallInner, S.bodyScale, 'left'),
      picture: {
        x: S.margin + Math.floor((smallInner - art) / 2),
        y: top + Math.max(0, Math.floor((height - S.margin - top - art) / 2)),
        w: art, h: art,
      },
    }
  }
  const inner = width - (M.margin * 2)
  const bodyH = tftTextHeight(M.bodyScale)
  const headingH = tftTextHeight(M.headingScale)

  // The running pattern owns the top of the glass.
  const patternY = M.margin
  const ordinalY = patternY + headingH + M.rowGap
  const statusY = ordinalY + bodyH + M.rowGap

  // The fixed picture square, centred in the band the text leaves.
  const bandTop = statusY + bodyH
  const bandBottom = height - M.margin
  const artY = bandTop + Math.max(0, Math.floor((bandBottom - bandTop - TRANSPORT_PICTURE_H) / 2))
  const artX = M.margin + Math.max(0, Math.floor((inner - TRANSPORT_PICTURE_W) / 2))

  return {
    pattern: field(M.margin, patternY, inner, M.headingScale, 'left'),
    ordinal: field(M.margin, ordinalY, inner, M.bodyScale, 'left'),
    status: field(M.margin, statusY, inner, M.bodyScale, 'left'),
    picture: { x: artX, y: artY, w: TRANSPORT_PICTURE_W, h: TRANSPORT_PICTURE_H },
  }
}

/**
 * Show Status on round glass: the three rows over the picture, as one block.
 * The picture is the largest that leaves the block inside the circle.
 */
function roundShowStatusGeometry(d: number): ShowStatusGeometry {
  const bodyH = tftTextHeight(M.bodyScale)
  const headingH = tftTextHeight(M.headingScale)
  const rows = headingH + M.rowGap + bodyH + M.rowGap + bodyH
  for (let size = TRANSPORT_PICTURE_W; size >= SMALL_PICTURE_MIN; size -= 8) {
    const top = roundTop(d, rows + M.artGap + size)
    const picture = { x: Math.floor((d - size) / 2), y: top + rows + M.artGap, w: size, h: size }
    if (size > SMALL_PICTURE_MIN && !onRoundGlass({ x: picture.x - 2, y: picture.y - 2, w: size + 4, h: size + 4 }, d)) continue
    return {
      pattern: roundField(d, top, M.headingScale),
      ordinal: roundField(d, top + headingH + M.rowGap, M.bodyScale),
      status: roundField(d, top + headingH + M.rowGap + bodyH + M.rowGap, M.bodyScale),
      picture,
    }
  }
  // Unreachable: the smallest size always returns. Kept so the function is total.
  return { pattern: roundField(d, 0, M.headingScale), ordinal: roundField(d, 0, M.bodyScale), status: roundField(d, 0, M.bodyScale), picture: { x: 0, y: 0, w: 0, h: 0 } }
}

/**
 * The pattern's position as the panel states it.
 *
 * 1-based for a reader, and it refuses rather than guessing when there is no
 * collection: a lone "1/0" on a panel is worse than being told the wire is not
 * carrying a show.
 */
export function showStatusOrdinalText(index: number, count: number): string {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (total <= 0) return 'NO PATTERNS'
  const at = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0
  return `${Math.min(at, total - 1) + 1}/${total}`
}

/**
 * The status row: PLAYING while there is a show to report.
 *
 * Silent when there is no collection, for the same reason
 * `showStatusOrdinalText` refuses to write "1/0": the row above has just said
 * NO PATTERNS, and a panel that follows that with PLAYING is claiming to be
 * running something it has also just said it does not have. The OLED Pattern
 * Browser already draws nothing in that case; this is the colour panel
 * catching up.
 */
export function showStatusStateText(count: number): string {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  return total <= 0 ? '' : STATUS_PLAYING
}

/** Show Status: which pattern is running, and what it looks like. */
export function drawTransportShowStatus(surface: TftSurface, data: TransportShowStatusData): void {
  const g = showStatusGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS

  drawTftNameField(surface, g.pattern, displayString(data.patternName), c.text, c.background, data.nameAges?.patternName)
  drawTftField(surface, g.ordinal, showStatusOrdinalText(data.patternIndex, data.patternCount), c.dim, c.background)
  drawTftField(surface, g.status, showStatusStateText(data.patternCount), c.dim, c.background)

  // Nothing at all without a picture, not Now Playing's empty frame: the
  // background painted at setup is what stays in that band.
  if (data.picture) drawTransportPicture(surface, g.picture, data.picture)
}

// ── LED Status ──────────────────────────────────────────────────────────────

/**
 * What a fixture is doing, drawn large.
 *
 * The reading `TransportShowStatusData` explicitly gave up — see the note
 * there: output state and brightness "belong to the LED output rather than to
 * the show", and only ever resolved in a normal sketch wired from arbitrary
 * graph nodes. They come back here, published by the output that owns them, so
 * a Juggle driving a string can have a status panel with no player and no
 * slideshow anywhere in the graph.
 *
 * Read-only, like Show Status: `transportTouchRegions` returns nothing for it.
 * A panel that both reports a fixture and dims it would be reporting a value
 * it is itself changing, and the control that belongs here is a wire from a
 * Touch node into the output's own Brightness — visible on the canvas, which
 * is the point of the whole direct-controls model.
 */
export interface TransportLedStatusData {
  /** The output node's own label, never the pattern feeding it. */
  name: string
  /** "LED String", "HUB75 Panel" — what the fixture is. */
  formLabel: string
  ledCount: number
  /** Effective blackout, after every factor. */
  enabled: boolean
  /** Effective 0-1 level, after every factor. */
  brightness: number
  nameAges?: TransportNameAges
}

export interface LedStatusGeometry {
  name: TftField
  fixture: TftField
  state: TftField
  level: TftField
}

const LED_STATUS_ON = 'ON'
const LED_STATUS_OFF = 'BLACKOUT'

/**
 * Resolve the LED Status layout for a panel of this size.
 *
 * Name at the top and level at the bottom, mirroring Show Status so the two
 * status screens do not put their most important row in different places. The
 * state row sits directly above the level because they are one reading between
 * them: BLACKOUT with a level still showing is not a contradiction, it is what
 * the fixture returns to when the blackout is released.
 */
export function ledStatusGeometry(width: number, height: number, round = false): LedStatusGeometry {
  if (round) {
    // Round glass: the fixture's two rows, a wider gap, then its state and level.
    const d = Math.min(width, height)
    const rowH = tftTextHeight(M.bodyScale)
    const nameH = tftTextHeight(M.headingScale)
    const between = M.rowGap * 3
    const top = roundTop(d, nameH + M.rowGap + rowH + between + rowH + M.rowGap + tftTextHeight(M.numeralScale))
    const stateTop = top + nameH + M.rowGap + rowH + between
    return {
      name: roundField(d, top, M.headingScale),
      fixture: roundField(d, top + nameH + M.rowGap, M.bodyScale),
      state: roundField(d, stateTop, M.bodyScale),
      level: roundField(d, stateTop + rowH + M.rowGap, M.numeralScale),
    }
  }
  const inner = width - (M.margin * 2)
  const bodyH = tftTextHeight(M.bodyScale)
  const headingH = tftTextHeight(M.headingScale)

  const nameY = M.margin
  const fixtureY = nameY + headingH + M.rowGap
  const levelY = height - M.margin - tftTextHeight(M.numeralScale)
  const stateY = levelY - M.rowGap - bodyH

  return {
    name: field(M.margin, nameY, inner, M.headingScale, 'left'),
    fixture: field(M.margin, fixtureY, inner, M.bodyScale, 'left'),
    state: field(M.margin, stateY, inner, M.bodyScale, 'left'),
    level: field(M.margin, levelY, inner, M.numeralScale, 'left'),
  }
}

/** LED Status: which fixture this is, and what it is actually doing. */
export function drawTransportLedStatus(surface: TftSurface, data: TransportLedStatusData): void {
  const g = ledStatusGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS

  drawTftNameField(surface, g.name, displayString(data.name), c.text, c.background, data.nameAges?.name)
  drawTftField(surface, g.fixture, ledStatusCountText(data.ledCount), c.dim, c.background)
  // Accent for lit and off-colour for dark, so the one row that says whether
  // anything is on at all reads before the words do.
  drawTftField(
    surface, g.state, data.enabled ? LED_STATUS_ON : LED_STATUS_OFF,
    data.enabled ? c.on : c.off, c.background,
  )
  drawTftField(
    surface, g.level, ledStatusLevelText(data.brightness),
    data.enabled ? c.text : c.dim, c.background,
  )
}

// ── Diagnostics ─────────────────────────────────────────────────────────────────────────────

export interface TransportDiagnosticsData {
  touchAvailable: boolean
  pressed: boolean
  x: number
  y: number
  /** Raw ADC values exist only on the physical XPT2046 diagnostic path. */
  rawX?: number
  rawY?: number
}

export interface DiagnosticsGeometry {
  title: TftField
  panel: TftField
  touch: TftField
  coordinates: TftField
  rawCoordinates: TftField
  swatches: TftRect[]
}

export function diagnosticsGeometry(width: number, height: number, round = false): DiagnosticsGeometry {
  if (round) {
    // Round glass: the same rows as one centred block, the swatches as wide as the glass is at their height.
    const d = Math.min(width, height)
    const rowH = tftTextHeight(M.bodyScale)
    const titleH = tftTextHeight(M.headingScale)
    const gap = M.rowGap
    const swatchTall = Math.max(28, Math.floor(d * 0.15))
    const top = roundTop(d, titleH + (gap * 2) + swatchTall + (gap * 2) + rowH + gap + titleH + gap + rowH + gap + rowH)
    const swatchTop = top + titleH + (gap * 2)
    const across = roundSpan(d, swatchTop, swatchTall)
    const each = Math.floor((across.w - (gap * 3)) / 4)
    const panelY = swatchTop + swatchTall + (gap * 2)
    return {
      title: roundField(d, top, M.headingScale),
      panel: roundField(d, panelY, M.bodyScale),
      touch: roundField(d, panelY + rowH + gap, M.headingScale),
      coordinates: roundField(d, panelY + rowH + gap + titleH + gap, M.bodyScale),
      rawCoordinates: roundField(d, panelY + rowH + gap + titleH + (gap * 2) + rowH, M.bodyScale),
      swatches: Array.from({ length: 4 }, (_, i) => ({ x: across.x + (i * (each + gap)), y: swatchTop, w: each, h: swatchTall })),
    }
  }
  const inner = width - (M.margin * 2)
  const headingH = tftTextHeight(M.headingScale)
  const bodyH = tftTextHeight(M.bodyScale)
  const swatchGap = M.rowGap
  const swatchW = Math.floor((inner - (swatchGap * 3)) / 4)
  const swatchY = M.margin + headingH + (M.rowGap * 2)
  const swatchH = Math.max(28, Math.floor(height * 0.2))
  const touchY = swatchY + swatchH + (M.rowGap * 2)
  return {
    title: field(M.margin, M.margin, inner, M.headingScale, 'center'),
    panel: field(M.margin, touchY, inner, M.bodyScale, 'center'),
    touch: field(M.margin, touchY + bodyH + M.rowGap, inner, M.headingScale, 'center'),
    coordinates: field(M.margin, touchY + bodyH + M.rowGap + headingH + M.rowGap, inner, M.bodyScale, 'center'),
    rawCoordinates: field(M.margin, touchY + bodyH + M.rowGap + headingH + (M.rowGap * 2) + bodyH, inner, M.bodyScale, 'center'),
    swatches: Array.from({ length: 4 }, (_, i) => ({
      x: M.margin + (i * (swatchW + swatchGap)), y: swatchY, w: swatchW, h: swatchH,
    })),
  }
}

export function diagnosticsTouchText(data: TransportDiagnosticsData): string {
  if (!data.touchAvailable) return 'NO TOUCH'
  return data.pressed ? 'TOUCH DOWN' : 'TOUCH READY'
}

export function diagnosticsCoordinateText(data: TransportDiagnosticsData): string {
  return data.touchAvailable && data.pressed
    ? `X ${Math.round(data.x)}  Y ${Math.round(data.y)}`
    : 'PRESS THE PANEL'
}

export function diagnosticsRawCoordinateText(data: TransportDiagnosticsData): string {
  if (!data.touchAvailable) return 'NO RAW INPUT'
  if (!data.pressed) return 'RAW --  --'
  if (data.rawX == null || data.rawY == null) return 'RAW DEVICE ONLY'
  return `RAW ${Math.round(data.rawX)}  ${Math.round(data.rawY)}`
}

export function drawTransportDiagnostics(surface: TftSurface, data: TransportDiagnosticsData): void {
  const g = diagnosticsGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS
  const swatches = [rgb565(255, 0, 0), rgb565(0, 255, 0), rgb565(0, 96, 255), rgb565(255, 255, 255)]
  drawTftField(surface, g.title, 'DISPLAY TEST', c.text, c.background)
  g.swatches.forEach((rect, i) => {
    fillTftRect(surface, rect.x, rect.y, rect.w, rect.h, swatches[i])
    drawTftRect(surface, rect.x, rect.y, rect.w, rect.h, c.outline)
  })
  drawTftField(surface, g.panel, `${surface.width} X ${surface.height}`, c.dim, c.background)
  drawTftField(surface, g.touch, diagnosticsTouchText(data), data.pressed ? c.on : c.accent, c.background)
  drawTftField(surface, g.coordinates, diagnosticsCoordinateText(data), c.text, c.background)
  drawTftField(surface, g.rawCoordinates, diagnosticsRawCoordinateText(data), c.dim, c.background)
}

// ── Clock ────────────────────────────────────────────────────────────────

/**
 * An RTC's own reading, drawn large.
 *
 * The colour twin of `InfoDisplay`'s Clock layout, but the extra room and a
 * third channel — colour — buy two things the 1-bit panel cannot afford: the
 * hour reads with seconds, since a static HH:MM on a screen this size looks
 * stopped rather than merely quiet, and the sync state is a colour
 * (green/amber/red) rather than only a word, legible from further away than
 * text alone.
 */
export interface TransportClockData {
  timeText: string
  dateText: string
  valid: boolean
  synced: boolean
  stale: boolean
}

export interface ClockGeometry {
  time: TftField
  date: TftField
  status: TftField
}

/**
 * Centred as a block, the same reasoning as `transportWaitingGeometry`: a
 * clock face pinned to a corner of a 240-pixel panel reads as a rendering
 * fault, not as a clock.
 */
export function transportClockGeometry(width: number, height: number, round = false): ClockGeometry {
  // The widest thing each row says. A time or date cut to "12:..." tells
  // nothing, so a row that cannot hold its own text drops a scale, after the
  // margins have halved on small glass.
  const widest = { time: '00:00:00', date: '0000-00-00', status: 'NOT SYNCED' }
  const scales = { time: M.numeralScale as number, date: M.bodyScale as number, status: M.bodyScale as number }
  let margin: number = M.margin
  const compose = (): ClockGeometry => {
    const timeH = tftTextHeight(scales.time)
    const dateH = tftTextHeight(scales.date)
    const blockH = timeH + M.rowGap + dateH + M.rowGap + tftTextHeight(scales.status)
    // Round glass: the same centred block, each row as wide as the glass is there.
    const d = Math.min(width, height)
    const top = round ? roundTop(d, blockH) : Math.max(margin, Math.floor((height - blockH) / 2))
    const row = (y: number, scale: number) => round
      ? roundField(d, y, scale)
      : field(margin, y, width - (margin * 2), scale, 'center')
    return {
      time: row(top, scales.time),
      date: row(top + timeH + M.rowGap, scales.date),
      status: row(top + timeH + M.rowGap + dateH + M.rowGap, scales.status),
    }
  }
  const rows = ['time', 'date', 'status'] as const
  for (;;) {
    const geometry = compose()
    const cut = rows.filter((key) => tftTextWidth(widest[key], geometry[key].scale) > geometry[key].w)
    if (cut.length === 0) return geometry
    if (!round && margin > SMALL_METRICS.margin) {
      margin = SMALL_METRICS.margin
      continue
    }
    const shrinkable = cut.filter((key) => scales[key] > 1)
    if (shrinkable.length === 0) return geometry
    for (const key of shrinkable) scales[key] -= 1
  }
}

function clockStatusColor(data: TransportClockData): number {
  const c = TRANSPORT_COLORS
  if (!data.valid) return c.off
  return data.synced && !data.stale ? c.on : c.accent
}

/** Three states an RTC can report, distinct from the OLED's two: a stale sync counts as not synced. */
export function clockStatusText(data: TransportClockData): string {
  if (!data.valid) return 'NO CLOCK'
  return data.synced && !data.stale ? 'SYNCED' : 'NOT SYNCED'
}

export function drawTransportClock(surface: TftSurface, data: TransportClockData): void {
  const g = transportClockGeometry(surface.width, surface.height, surface.round)
  const c = TRANSPORT_COLORS
  drawTftField(surface, g.time, data.timeText, c.text, c.background)
  drawTftField(surface, g.date, data.dateText, c.dim, c.background)
  drawTftField(surface, g.status, clockStatusText(data), clockStatusColor(data), c.background)
}

// ── Rendering ───────────────────────────────────────────────────────────────

export type TransportDisplayData =
  | { layout: 'Power Monitor'; data: PowerMonitorReading }
  | { layout: 'Waiting' }
  | { layout: 'Clock'; data: TransportClockData }
  | { layout: 'Now Playing'; data: TransportNowPlayingData }
  | { layout: 'Fixed Transport'; data: TransportFixedData }
  | { layout: 'Show Status'; data: TransportShowStatusData }
  | { layout: 'LED Status'; data: TransportLedStatusData }
  | { layout: 'Diagnostics'; data: TransportDiagnosticsData }

/** The geometry of each layout whose boxes are fixed sizes, for `transportLayoutFits`. */
const LAYOUT_GEOMETRY: Partial<Record<TransportDisplayLayout, (width: number, height: number, round?: boolean) => unknown>> = {
  Waiting: transportWaitingGeometry,
  Clock: transportClockGeometry,
  'Now Playing': nowPlayingGeometry,
  'Fixed Transport': fixedTransportGeometry,
  'Show Status': showStatusGeometry,
  'LED Status': ledStatusGeometry,
  'Power Monitor': transportPowerGeometry,
  Diagnostics: diagnosticsGeometry,
}

/**
 * Whether a layout's boxes all sit on a glass of this size.
 *
 * The layouts were composed for 240-pixel panels, and two of them (Now
 * Playing, Show Status) carry a picture and rows that a 128x160 or 80x160
 * glass has no room for. One that does not fit is refused by validation, not
 * drawn off the edge: the firmware would address rows the window does not
 * have. Every box of the geometry is checked, so a layout that later gains a
 * small-panel composition passes with no change here.
 */
export function transportLayoutFits(layout: TransportDisplayLayout, width: number, height: number, round = false): boolean {
  const geometry = LAYOUT_GEOMETRY[layout]?.(width, height, round)
  let fits = true
  const walk = (value: unknown): void => {
    if (!fits || !value || typeof value !== 'object') return
    const box = value as { x?: unknown; y?: unknown; w?: unknown; h?: unknown }
    if (typeof box.x === 'number' && typeof box.y === 'number' && typeof box.w === 'number') {
      const h = typeof box.h === 'number' ? box.h : 0
      if (box.x < 0 || box.y < 0 || box.w <= 0 || box.x + box.w > width || box.y + h > height) { fits = false; return }
      // On round glass a box has to be inside the circle, not only the square around it.
      if (round && !onRoundGlass({ x: box.x, y: box.y, w: box.w, h }, Math.min(width, height))) { fits = false; return }
    }
    for (const child of Object.values(value)) walk(child)
  }
  walk(geometry)
  return fits
}

/** Render any layout onto a fresh surface for `controller` mounted at `rotation`. */
export function renderTransportDisplay(
  controller: TftController,
  rotation: TftRotation,
  input: TransportDisplayData,
): TftSurface {
  const surface = createTftSurfaceFor(controller, rotation)
  clearTftSurface(surface, TRANSPORT_COLORS.background)
  switch (input.layout) {
    case 'Power Monitor': drawTransportPowerMonitor(surface, input.data); break
    case 'Waiting': drawTransportWaiting(surface); break
    case 'Clock': drawTransportClock(surface, input.data); break
    case 'Now Playing': drawTransportNowPlaying(surface, input.data); break
    case 'Fixed Transport': drawTransportFixed(surface, input.data); break
    case 'Show Status': drawTransportShowStatus(surface, input.data); break
    case 'LED Status': drawTransportLedStatus(surface, input.data); break
    case 'Diagnostics': drawTransportDiagnostics(surface, input.data); break
  }
  return surface
}

/**
 * Blank data per layout, for a dark panel.
 *
 * A panel with nothing plugged in is not this: it draws `Waiting`, because a
 * blank screen and a broken screen are indistinguishable. This is what a
 * layout renders when it is disabled or has no reading yet.
 */
export function blankTransportData(layout: TransportDisplayLayout): TransportDisplayData {
  if (layout === 'Power Monitor') return { layout, data: { volts: NaN, amps: NaN, watts: NaN } }
  if (layout === 'Waiting') return { layout }
  if (layout === 'Clock') {
    return { layout, data: { timeText: '--:--:--', dateText: '', valid: false, synced: false, stale: true } }
  }
  if (layout === 'Fixed Transport') {
    return { layout, data: { title: '', patternName: '', playing: false, volume: 0 } }
  }
  if (layout === 'Show Status') {
    return {
      layout,
      data: {
        patternName: '', patternIndex: 0, patternCount: 0,
      },
    }
  }
  if (layout === 'LED Status') {
    return {
      layout,
      data: { name: '', formLabel: '', ledCount: 0, enabled: false, brightness: 0 },
    }
  }
  if (layout === 'Diagnostics') {
    return { layout, data: { touchAvailable: false, pressed: false, x: 0, y: 0 } }
  }
  return {
    layout: 'Now Playing',
    data: {
      title: '', artist: '', elapsedSec: 0, durationSec: 0, progress: 0,
      playing: false, volume: 0, patternName: '', picture: null,
    },
  }
}

export function transportPowerGeometry(width: number, height: number, round = false): TftField[] {
  if (round) {
    // Round glass: the three readings as one centred block.
    const d = Math.min(width, height)
    const rowH = tftTextHeight(M.headingScale)
    const pitch = rowH + (M.rowGap * 3)
    const top = roundTop(d, (pitch * 2) + rowH)
    return POWER_MONITOR_FIELDS.map((_, i) => roundField(d, top + (i * pitch), M.headingScale))
  }
  const scale = width >= 200 && height >= 100 ? M.headingScale : 1
  const pitch = Math.floor((height - 2 * M.margin) / 3)
  return POWER_MONITOR_FIELDS.map((_, i) => field(M.margin, M.margin + i * pitch, width - 2 * M.margin, scale, 'left'))
}
export function drawTransportPowerMonitor(surface: TftSurface, reading: PowerMonitorReading): void {
  transportPowerGeometry(surface.width, surface.height, surface.round).forEach((g, i) => {
    drawTftField(surface, g, powerMonitorText(reading[POWER_MONITOR_FIELDS[i]], POWER_MONITOR_UNITS[i]), TRANSPORT_COLORS.text, TRANSPORT_COLORS.background)
  })
}
