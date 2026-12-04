// The RGB565 drawing surface every colour TFT shares.
//
// The colour analogue of state/displays/oledSurface.ts, and it keeps that module's two
// rules for the same reasons.
//
// The surface knows nothing about the bus. An ST7789 reaches the panel over
// SPI here and would reach it over a parallel bus on another module, and the
// window addressing, the pixel format and the rotation handling are identical
// either way. Only the byte-shipping differs, and that belongs to the driver.
// The SH1106/SSD1306 split already cost a successful build against a dark
// panel because the surface was bus-independent and the driver was not.
//
// The controller's own geometry lives on its descriptor rather than being
// fixed up per device. An ST7789 driving a 240x240 panel has 240x320 of RAM
// behind it, so a rotation that scans rows backwards puts the visible window
// eighty rows in. Miss that and the picture sits off the glass with a band of
// noise down one edge, which looks like a wiring fault rather than a software
// one.
//
// Both descriptors state their NATIVE PORTRAIT size. Rotation is a property of
// how the panel is bolted down, not of the part, so recording the 2.4-inch
// module as 320x240 would bake one orientation into the catalogue and leave
// the other unrepresentable.
//
// Text comes from the same bitmap font the LED Text node draws with, so a
// character that renders in the preview is a character the firmware has a
// glyph for. See `textColumns` in nodes/shared/font.ts.

import { textColumns, type BitmapFont } from '../../nodes/shared/font'
import { DISPLAY_FONT } from './displayFont'
import { coerceGlyphs, truncateUtf8 } from './displayText'

/**
 * A colour TFT controller, as the panel in front of it behaves.
 *
 * `width`/`height` are the visible glass in its native portrait orientation;
 * `ramWidth`/`ramHeight` are the controller's frame memory behind it. The two
 * differ on the 1.3-inch module, and that difference is the whole reason
 * `tftWindowOrigin` exists.
 */
export interface TftController {
  id: string
  /** Visible panel size, native portrait. */
  width: number
  height: number
  /** Controller frame memory, which may be larger than the glass. */
  ramWidth: number
  ramHeight: number
  /**
   * First column and row of frame memory the panel shows at rotation 0.
   *
   * The colour analogue of the SH1106's `columnOffset`. Zero on both
   * catalogued modules at rotation 0; the offsets that matter are the ones
   * `tftWindowOrigin` derives for the flipped rotations.
   */
  columnOffset: number
  rowOffset: number
  /**
   * Order the panel's subpixels are wired in, which MADCTL bit 3 selects.
   *
   * A module wired the other way shows a plausible picture with red and blue
   * swapped — plausible enough that it reads as a palette choice rather than a
   * fault, which is why it belongs on the descriptor and not in a comment.
   */
  colorOrder: 'RGB' | 'BGR'
  /**
   * Whether the glass scans its columns the other way from the ST7789s, so
   * MADCTL's column-mirror bit is inverted at every rotation.
   *
   * Another fault that draws a plausible picture rather than a dark one: text
   * comes up mirrored left to right. `ROTATION_BITS` below is the ST7789
   * table. An ILI9341 with its usual display-function setting (0xB6 = 08 82
   * 27, which `tftInitSequence.ts` sends) needs MX set to read upright at
   * rotation 0, and every working driver for it - TFT_eSPI's ILI9341 rotation
   * table and Adafruit's alike - is that table with MX flipped in all four
   * rows. Only MADCTL changes. Offsets are defined relative to rotation 0, so
   * `tftWindowOrigin` reads the shared table either way.
   */
  mirroredColumns: boolean
  /**
   * Whether the panel needs INVON.
   *
   * The required polarity is a property of the fitted panel, not merely the
   * controller family. Bench testing decides this value for each module.
   */
  invert: boolean
  /**
   * Whether the glass is a circle, its diameter the panel's side. The frame
   * memory is still a square; what lies outside the circle is behind the
   * bezel, so a layout keeps everything it draws inside it
   * (`transportDisplay.ts`, "Round glass").
   */
  round?: boolean
}

/**
 * A colour controller chip: the silicon, and nothing about any module built
 * around it.
 *
 * `ramWidth`/`ramHeight` are the frame memory every panel on this chip is
 * windowed into. The visible glass size, the subpixel order, the scan
 * direction, the inversion polarity and the window offsets are facts about the
 * fitted module, not the chip, so they are not here: a part states them in its
 * manifest's `tftPanel` block and `tftControllerForPanel` joins the two.
 *
 * The init sequences in `tftInitSequence.ts` and the MADCTL tables below are
 * the other chip-level facts, and stay in code.
 */
export interface TftChip {
  id: string
  ramWidth: number
  ramHeight: number
}

export const TFT_CHIPS: Record<string, TftChip> = {
  ST7789V: { id: 'ST7789V', ramWidth: 240, ramHeight: 320 },
  ILI9341: { id: 'ILI9341', ramWidth: 240, ramHeight: 320 },
  // The small panels: 128x160, 128x128 and 80x160 glass, each at its own
  // offset inside this memory. Covers the ST7735S and ST7735R.
  ST7735: { id: 'ST7735', ramWidth: 132, ramHeight: 162 },
  // The round 240x240 panel. Covers the GC9A01A.
  GC9A01: { id: 'GC9A01', ramWidth: 240, ramHeight: 240 },
}

/**
 * The per-module bench values of a colour panel, as a part's manifest states
 * them (`tftPanel`).
 *
 * The ILI9341 differs from the ST7789V on subpixel order and column scan, and
 * `invert` is a property of the fitted glass: the 1.54-inch 240x240 module and
 * the 2.4-inch 240x320 one share a chip and both need it off, but a module that
 * comes up as a photographic negative is fixed in its manifest, not in code.
 * The offsets place the visible glass inside frame memory at rotation 0.
 */
export interface TftPanelFacts {
  colorOrder: 'RGB' | 'BGR'
  mirroredColumns: boolean
  invert: boolean
  columnOffset?: number
  rowOffset?: number
  round?: boolean
}

/** How a panel's controller is wired to the board. */
export const TFT_TRANSPORTS = ['spi', 'parallel'] as const
export type TftTransport = (typeof TFT_TRANSPORTS)[number]

/**
 * The transport a catalogued part's declared interface names.
 *
 * The OLED sibling (`oledTransportFor`) matches its leading token, because an
 * OLED breakout leads with what it is. A TFT does not: the XC4630 declares
 * "8-bit parallel", which leads with the bus width, so this searches for the
 * word instead. Anything that does not say parallel is SPI, which is both the
 * four-wire default and the safer wrong answer - an unexpected SPI panel just
 * stays dark, while driving a real SPI panel with eight data strobes would put
 * the write pulse on pins another part may own.
 *
 * Derived rather than listed per part, so a catalogue re-import that adds a
 * parallel module needs no code change here.
 */
export function tftTransportFor(declaredInterface: string | undefined): TftTransport {
  return /parallel/i.test(declaredInterface ?? '') ? 'parallel' : 'spi'
}

/**
 * The pin properties each transport actually wires.
 *
 * The colour sibling of `OLED_TRANSPORT_PINS`, and read the same way: a module
 * offers the fields its wiring has and no others, so a parallel shield never
 * shows an SCK field and an SPI breakout never shows eight data lines.
 *
 * Two names are worth stating. `dcPin` carries what a parallel board
 * silkscreens LCD_RS: register select and data/command are the same signal, so
 * it stays one graph property with an alias rather than a second field meaning
 * the same thing. And a parallel panel has no MISO - nothing here reads the
 * panel - so `rdPin` is a strobe to be held high, not a data line.
 */
export const TFT_TRANSPORT_PINS: Record<TftTransport, readonly string[]> = {
  spi: [
    'sckPin', 'mosiPin', 'csPin', 'dcPin', 'resetPin', 'backlightPin',
    'misoPin', 'touchCsPin', 'touchIrqPin', 'touchSckPin', 'touchMosiPin', 'touchMisoPin',
  ],
  parallel: [
    'csPin', 'dcPin', 'resetPin', 'wrPin', 'rdPin',
    'd0Pin', 'd1Pin', 'd2Pin', 'd3Pin', 'd4Pin', 'd5Pin', 'd6Pin', 'd7Pin',
  ],
}

/**
 * The four panel pins a resistive touch panel reads, by the electrode each one
 * becomes while it is being sampled.
 *
 * This board has no touch controller: the panel is a bare resistive sheet
 * wired across four lines the LCD bus already owns. Reading it means driving a
 * gradient across one axis and measuring the other: all four switch between
 * driving and floating, but only Y+ and X- are ever sampled (see
 * `PARALLEL_TOUCH_ANALOG_PIN_KEYS`).
 *
 * They are not a second claim on those GPIOs. The pins belong to the panel,
 * are declared once by it, and the Touch node paired with it declares none -
 * exactly as it declares none for an XPT2046, whose lines also live on the
 * panel. There is no extra wire to connect and nothing for a collision check
 * to find.
 */
export const PARALLEL_TOUCH_ELECTRODES = {
  xp: 'd0Pin',
  ym: 'd1Pin',
  yp: 'csPin',
  xm: 'dcPin',
} as const

/** The panel pin properties that double as touch electrodes on a bare sheet. */
export const PARALLEL_TOUCH_PIN_KEYS: readonly string[] =
  Object.values(PARALLEL_TOUCH_ELECTRODES)

/**
 * The two electrodes the firmware samples with `analogRead` (`_resPoint`:
 * pressure and Y on X-, X on Y+). X+ and Y- are only ever driven or floated,
 * so they are plain outputs. Asking all four for an ADC is unsatisfiable
 * cleanly on a classic ESP32, whose only output-capable ADC1 pins are 32 and
 * 33, and pushed the other two onto ADC2 with a Wi-Fi caveat that never
 * applied to them.
 */
export const PARALLEL_TOUCH_ANALOG_PIN_KEYS: readonly string[] = [
  PARALLEL_TOUCH_ELECTRODES.yp,
  PARALLEL_TOUCH_ELECTRODES.xm,
]

/**
 * The chip a catalogued part drives, by its declared controller string.
 *
 * Longest name first, which is not a stylistic preference: a name that starts
 * with another must not be taken for the shorter one.
 */
export function tftChipFor(controller: string | undefined): TftChip | null {
  if (!controller) return null
  const upper = controller.toUpperCase()
  const keys = Object.keys(TFT_CHIPS).sort((a, b) => b.length - a.length)
  for (const key of keys) {
    if (upper.startsWith(key)) return TFT_CHIPS[key]
  }
  return null
}

/**
 * The descriptor a part's panel is: its chip, joined with the module's own
 * facts, at the glass size its catalogue entry states.
 *
 * The catalogue states a resolution the way its render faces, and the ILI9341
 * modules are rendered landscape, while a descriptor is native portrait. The
 * short side is the native width whichever way it is stated; read as stated,
 * rotation 0 would address 320 columns of a controller with 240 in that scan and
 * every window origin would go eighty pixels negative.
 */
export function tftControllerForPanel(
  controller: string | undefined,
  resolutionPx: readonly [number, number],
  panel: TftPanelFacts,
): TftController | null {
  const chip = tftChipFor(controller)
  if (!chip) return null
  return {
    id: chip.id,
    width: Math.min(resolutionPx[0], resolutionPx[1]),
    height: Math.max(resolutionPx[0], resolutionPx[1]),
    ramWidth: chip.ramWidth,
    ramHeight: chip.ramHeight,
    columnOffset: panel.columnOffset ?? 0,
    rowOffset: panel.rowOffset ?? 0,
    colorOrder: panel.colorOrder,
    mirroredColumns: panel.mirroredColumns,
    invert: panel.invert,
    ...(panel.round === true ? { round: true } : {}),
  }
}

/**
 * How the panel is mounted, in degrees.
 *
 * A physical fact about the build rather than anything the graph knows, which
 * is why it is a property on the part. Unlike the OLED's two-way flip, a TFT
 * offers all four: 90 and 270 swap the visible axes, so a 240x320 module
 * mounted on its side is a 320x240 surface and the layouts have to be told.
 */
export const TFT_ROTATIONS = ['0', '90', '180', '270'] as const
export type TftRotation = (typeof TFT_ROTATIONS)[number]

export function asTftRotation(value: unknown): TftRotation {
  const rotation = String(value ?? '')
  return (TFT_ROTATIONS as readonly string[]).includes(rotation)
    ? (rotation as TftRotation)
    : '0'
}

/** MADCTL bits, as the ST7789 datasheet names them. */
const MADCTL_MY = 0x80
const MADCTL_MX = 0x40
const MADCTL_MV = 0x20
const MADCTL_BGR = 0x08

/** Row/column mirroring and axis exchange for each mounted rotation. */
const ROTATION_BITS: Record<TftRotation, { mx: boolean; my: boolean; mv: boolean }> = {
  '0': { mx: false, my: false, mv: false },
  '90': { mx: true, my: false, mv: true },
  '180': { mx: true, my: true, mv: false },
  '270': { mx: false, my: true, mv: true },
}

/** The MADCTL byte for a controller mounted at `rotation`. */
export function tftMadctl(controller: TftController, rotation: TftRotation): number {
  const bits = ROTATION_BITS[rotation]
  let value = 0
  if (bits.my) value |= MADCTL_MY
  if (bits.mx !== controller.mirroredColumns) value |= MADCTL_MX
  if (bits.mv) value |= MADCTL_MV
  if (controller.colorOrder === 'BGR') value |= MADCTL_BGR
  return value
}

/** Visible size after mounting: 90 and 270 exchange the axes. */
export function tftRotatedSize(
  controller: TftController,
  rotation: TftRotation,
): { width: number; height: number } {
  return ROTATION_BITS[rotation].mv
    ? { width: controller.height, height: controller.width }
    : { width: controller.width, height: controller.height }
}

/**
 * Where the visible window starts in controller RAM, at this rotation.
 *
 * Derived rather than tabulated. Mirroring an axis does not move the glass, it
 * renumbers the memory behind it, so a panel shorter than its frame memory
 * ends up addressed from the far end: the well-known "the 1.3-inch ST7789
 * needs a row offset of 80 at 180 degrees, and a column offset of 80 at 270"
 * falls out of that one sentence. Listing the four cases instead is how the
 * fifth rotation of the next module gets it wrong.
 */
export function tftWindowOrigin(
  controller: TftController,
  rotation: TftRotation,
): { col: number; row: number } {
  const bits = ROTATION_BITS[rotation]
  const col = bits.mx
    ? controller.ramWidth - controller.width - controller.columnOffset
    : controller.columnOffset
  const row = bits.my
    ? controller.ramHeight - controller.height - controller.rowOffset
    : controller.rowOffset
  return bits.mv ? { col: row, row: col } : { col, row }
}

// ── Colour ──────────────────────────────────────────────────────────────────

/** Bytes one pixel occupies, here and on the wire. */
export const TFT_BYTES_PER_PIXEL = 2

/**
 * Pack 8-bit RGB into the controller's 16-bit pixel format.
 *
 * 5 bits of red, 6 of green, 5 of blue. Truncating rather than dithering: this
 * is a UI surface of flat fills and text, where a dither would show as visible
 * banding on a solid panel rather than as a smoother gradient.
 */
export function rgb565(r: number, g: number, b: number): number {
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))
  return ((clamp(r) & 0xf8) << 8) | ((clamp(g) & 0xfc) << 3) | (clamp(b) >> 3)
}

/** The 8-bit channels a packed pixel represents, for tests and previews. */
export function rgb565Components(value: number): { r: number; g: number; b: number } {
  const r = (value >> 11) & 0x1f
  const g = (value >> 5) & 0x3f
  const b = value & 0x1f
  // Replicate the high bits into the low ones so full-scale stays full-scale.
  return {
    r: (r << 3) | (r >> 2),
    g: (g << 2) | (g >> 4),
    b: (b << 3) | (b >> 2),
  }
}

// ── Surface ─────────────────────────────────────────────────────────────────

/** A rectangle in surface pixels. */
export interface TftRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A row-major RGB565 framebuffer with a dirty bounding box.
 *
 * Row-major and native-endian in a `Uint16Array` rather than the wire's
 * big-endian bytes, because everything above this reasons in pixels;
 * `tftSurfaceBytes` does the byte-order conversion at the one place it
 * matters.
 *
 * The dirty box is not an optimisation, it is the reason the panel is usable.
 * 240x240 is 115 KB of pixels and 240x320 is 153 KB, and an LED loop runs
 * hundreds of times a second: shipping a whole frame per LED frame is not
 * slower, it is impossible. The box is a single rectangle rather than a set of
 * regions on purpose — two changes far apart merge into their bounding box,
 * which over-sends but can never under-send, and a fixed layout keeps the
 * fields that change every second next to each other anyway.
 */
export interface TftSurface {
  width: number
  height: number
  data: Uint16Array
  /** Union of everything written since the last `clearTftDirty`, or null. */
  dirty: TftRect | null
  /** The glass is a circle: a layout keeps what it draws inside it. */
  round?: boolean
}

export function createTftSurface(width: number, height: number): TftSurface {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  return { width: w, height: h, data: new Uint16Array(w * h), dirty: null }
}

/** A surface sized for `controller` as mounted at `rotation`. */
export function createTftSurfaceFor(controller: TftController, rotation: TftRotation): TftSurface {
  const size = tftRotatedSize(controller, rotation)
  const surface = createTftSurface(size.width, size.height)
  return controller.round ? { ...surface, round: true } : surface
}

/** Widen the dirty box to cover a rectangle, clipped to the panel. */
export function markTftDirty(surface: TftSurface, x: number, y: number, w: number, h: number): void {
  const x0 = Math.max(0, Math.floor(x))
  const y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(surface.width, Math.ceil(x + w))
  const y1 = Math.min(surface.height, Math.ceil(y + h))
  if (x1 <= x0 || y1 <= y0) return
  const d = surface.dirty
  if (!d) {
    surface.dirty = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    return
  }
  const left = Math.min(d.x, x0)
  const top = Math.min(d.y, y0)
  const right = Math.max(d.x + d.w, x1)
  const bottom = Math.max(d.y + d.h, y1)
  surface.dirty = { x: left, y: top, w: right - left, h: bottom - top }
}

/** Forget what changed. Called after a flush has shipped it. */
export function clearTftDirty(surface: TftSurface): void {
  surface.dirty = null
}

/** Pixels the pending dirty box would ship. Zero when nothing changed. */
export function tftDirtyPixels(surface: TftSurface): number {
  return surface.dirty ? surface.dirty.w * surface.dirty.h : 0
}

/**
 * Fill the whole surface and mark it entirely dirty.
 *
 * A cleared surface really is dirty everywhere, so this is the honest answer
 * rather than a special case — and it is why the firmware paints its
 * background once at setup instead of once per frame.
 */
export function clearTftSurface(surface: TftSurface, color = 0): void {
  surface.data.fill(color & 0xffff)
  markTftDirty(surface, 0, 0, surface.width, surface.height)
}

export function setTftPixel(surface: TftSurface, x: number, y: number, color: number): void {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || px >= surface.width || py < 0 || py >= surface.height) return
  surface.data[(py * surface.width) + px] = color & 0xffff
  markTftDirty(surface, px, py, 1, 1)
}

export function getTftPixel(surface: TftSurface, x: number, y: number): number {
  if (x < 0 || x >= surface.width || y < 0 || y >= surface.height) return 0
  return surface.data[(Math.round(y) * surface.width) + Math.round(x)]
}

export function fillTftRect(
  surface: TftSurface, x: number, y: number, w: number, h: number, color: number,
): void {
  if (w <= 0 || h <= 0) return
  const x0 = Math.max(0, Math.round(x))
  const y0 = Math.max(0, Math.round(y))
  const x1 = Math.min(surface.width, Math.round(x + w))
  const y1 = Math.min(surface.height, Math.round(y + h))
  if (x1 <= x0 || y1 <= y0) return
  const value = color & 0xffff
  for (let row = y0; row < y1; row++) {
    const start = row * surface.width
    surface.data.fill(value, start + x0, start + x1)
  }
  markTftDirty(surface, x0, y0, x1 - x0, y1 - y0)
}

export function drawTftHLine(surface: TftSurface, x: number, y: number, w: number, color: number): void {
  fillTftRect(surface, x, y, w, 1, color)
}

export function drawTftVLine(surface: TftSurface, x: number, y: number, h: number, color: number): void {
  fillTftRect(surface, x, y, 1, h, color)
}

export function drawTftRect(
  surface: TftSurface, x: number, y: number, w: number, h: number, color: number,
): void {
  if (w <= 0 || h <= 0) return
  drawTftHLine(surface, x, y, w, color)
  drawTftHLine(surface, x, y + h - 1, w, color)
  drawTftVLine(surface, x, y, h, color)
  drawTftVLine(surface, x + w - 1, y, h, color)
}

// ── Text ────────────────────────────────────────────────────────────────────

/** Blank columns between glyphs, in font units before scaling. */
export const TFT_LETTER_SPACING = 1

/**
 * How many times each font pixel is repeated on each axis.
 *
 * The display font is five pixels wide. Drawn 1:1 on a 240-pixel panel it is
 * too small to read at arm's length, so every layout picks a scale and the
 * geometry carries it. Integer scaling only: a fractional scale would need
 * filtering, and a filtered bitmap font is mud.
 */
export type TftTextScale = number

/** Width in pixels the shared font needs for `text` at `scale`. */
export function tftTextWidth(text: string, scale: TftTextScale, font: BitmapFont = DISPLAY_FONT): number {
  const glyphs = text.length
  if (glyphs === 0) return 0
  return ((glyphs * (font.w + TFT_LETTER_SPACING)) - TFT_LETTER_SPACING) * Math.max(1, Math.round(scale))
}

/** Height in pixels of one row of text at `scale`. */
export function tftTextHeight(scale: TftTextScale, font: BitmapFont = DISPLAY_FONT): number {
  return font.h * Math.max(1, Math.round(scale))
}

/** Characters that fit in `pixels` at `scale`, for truncating before drawing. */
export function tftTextCapacity(pixels: number, scale: TftTextScale, font: BitmapFont = DISPLAY_FONT): number {
  const s = Math.max(1, Math.round(scale))
  const stride = (font.w + TFT_LETTER_SPACING) * s
  if (pixels < font.w * s) return 0
  return Math.floor((pixels + (TFT_LETTER_SPACING * s)) / stride)
}

/**
 * Fit `text` to `pixels`, marking any cut with an ellipsis.
 *
 * Character-wise against the real metrics, exactly as `fitOledText` does, so a
 * cut ends at a glyph boundary and the marker survives instead of being the
 * first casualty of the clip. Unsupported characters fold to the fallback here
 * rather than at the wire, so the panel and the firmware agree on what a
 * stranger's ID3 tag looks like.
 */
export function fitTftText(
  text: string, pixels: number, scale: TftTextScale, font: BitmapFont = DISPLAY_FONT,
): string {
  const folded = coerceGlyphs(text, font)
  const capacity = tftTextCapacity(pixels, scale, font)
  if (capacity <= 0) return ''
  if (folded.length <= capacity) return folded
  if (capacity <= 3) return folded.slice(0, capacity)
  return `${folded.slice(0, capacity - 3)}...`
}

/**
 * Draw `text` with its top-left corner at (x, y).
 *
 * Columns come from `textColumns`, the same function the LED Text node and its
 * generated C++ use, so the glyph set and spacing cannot drift between an LED
 * matrix, an OLED and a colour panel.
 *
 * With a `background`, each glyph's whole cell is painted first, the unlit
 * pixels in that colour: the firmware sends a glyph as one block that way
 * (`_tftGlyph`), not as a fill per lit pixel. A field passes the colour it has
 * just erased its cell to, so the two rules draw the same pixels while every
 * glyph stays inside its field; the golden sheets hold that across the
 * catalogue.
 *
 * Returns the drawn width, spacing after the last glyph excluded.
 */
export function drawTftText(
  surface: TftSurface,
  x: number,
  y: number,
  text: string,
  color: number,
  scale: TftTextScale = 1,
  font: BitmapFont = DISPLAY_FONT,
  background: number | null = null,
): number {
  const s = Math.max(1, Math.round(scale))
  const columns = textColumns(coerceGlyphs(text, font), font, TFT_LETTER_SPACING)
  if (background !== null) {
    const stride = font.w + TFT_LETTER_SPACING
    for (let c = 0; c < columns.length; c += stride) {
      fillTftRect(surface, x + (c * s), y, font.w * s, font.h * s, background)
    }
  }
  for (let c = 0; c < columns.length; c++) {
    const column = columns[c]
    if (column === 0) continue
    for (let r = 0; r < font.h; r++) {
      if (column & (1 << r)) fillTftRect(surface, x + (c * s), y + (r * s), s, s, color)
    }
  }
  return Math.max(0, (columns.length - TFT_LETTER_SPACING) * s)
}

/** Where text sits inside a field wider than it is. */
export type TftAlign = 'left' | 'center' | 'right'

/**
 * A fixed cell a layout repaints in place.
 *
 * Fields rather than free text, because the firmware has no framebuffer to
 * clear: it repaints the cell's background and draws into it, and a cell whose
 * width came from the previous string would leave the tail of a longer one
 * behind. The geometry states the cell, so both sides erase the same pixels.
 */
export interface TftField extends TftRect {
  scale: TftTextScale
  align: TftAlign
}

/** X where `text` starts inside `field`. */
export function tftFieldTextX(field: TftField, text: string, font: BitmapFont = DISPLAY_FONT): number {
  const width = tftTextWidth(text, field.scale, font)
  if (field.align === 'right') return field.x + field.w - width
  if (field.align === 'center') return field.x + Math.floor((field.w - width) / 2)
  return field.x
}

/**
 * Repaint one field: background, then the fitted, aligned text.
 *
 * A `background` of null draws the glyphs over whatever is already there,
 * which only a caption over artwork wants; every fixed layout passes a colour
 * so the cell erases itself.
 */
export function drawTftField(
  surface: TftSurface,
  field: TftField,
  text: string,
  color: number,
  background: number | null,
  font: BitmapFont = DISPLAY_FONT,
): void {
  if (background !== null) fillTftRect(surface, field.x, field.y, field.w, field.h, background)
  const fitted = fitTftText(text, field.w, field.scale, font)
  if (fitted.length === 0) return
  drawTftText(surface, tftFieldTextX(field, fitted, font), field.y, fitted, color, field.scale, font, background)
}

// ── Names longer than their row ─────────────────────────────────────────────
//
// A track, artist, pattern or fixture name is the one kind of text a layout
// cannot size its row for, so a name too long for its row travels through it
// instead of being cut. It moves a whole character at a time: the panel has no
// framebuffer to clip a half-drawn glyph against, and a row repainted on
// character boundaries is the same cell erased and redrawn that every other
// field already is. The driver in tftDisplayCpp.ts emits these three numbers
// and repeats the two functions below them.

/** How long a scrolling name stands on each character. */
export const TFT_SCROLL_STEP_MS = 300
/** Steps a name rests at its start before it moves, and again each time round. */
export const TFT_SCROLL_HOLD_STEPS = 5
/** Blank characters between the end of a name and its start coming round again. */
export const TFT_SCROLL_GAP = 3

/**
 * Which character of a name sits at the left of its row, `shownMs` after the
 * name arrived. Zero for as long as it rests, and always for a name that fits.
 */
export function tftScrollOffset(length: number, capacity: number, shownMs: number): number {
  if (capacity <= 0 || length <= capacity) return 0
  const period = length + TFT_SCROLL_GAP
  const elapsed = Number.isFinite(shownMs) ? Math.max(0, shownMs) : 0
  const tick = Math.floor(elapsed / TFT_SCROLL_STEP_MS) % (period + TFT_SCROLL_HOLD_STEPS)
  return tick < TFT_SCROLL_HOLD_STEPS ? 0 : tick - TFT_SCROLL_HOLD_STEPS
}

/** The `capacity` characters of a travelling name that show at `offset`. */
export function tftScrollWindow(text: string, capacity: number, offset: number): string {
  const looped = text + ' '.repeat(TFT_SCROLL_GAP)
  let shown = ''
  for (let i = 0; i < capacity; i++) shown += looped[(offset + i) % looped.length]
  return shown
}

/**
 * Repaint a field that holds a name: drawn like any other field while the name
 * fits, and travelling through the row when it does not.
 *
 * `shownMs` is how long this name has been on the glass. A still picture (a
 * thumbnail, a test) leaves it at zero and shows the start of the name.
 */
export function drawTftNameField(
  surface: TftSurface,
  field: TftField,
  text: string,
  color: number,
  background: number,
  shownMs = 0,
  font: BitmapFont = DISPLAY_FONT,
): void {
  const folded = coerceGlyphs(text, font)
  const capacity = tftTextCapacity(field.w, field.scale, font)
  if (capacity <= 0 || folded.length <= capacity) {
    drawTftField(surface, field, text, color, background, font)
    return
  }
  const shown = tftScrollWindow(folded, capacity, tftScrollOffset(folded.length, capacity, shownMs))
  fillTftRect(surface, field.x, field.y, field.w, field.h, background)
  drawTftText(surface, tftFieldTextX(field, shown, font), field.y, shown, color, field.scale, font, background)
}

// ── Widgets ─────────────────────────────────────────────────────────────────

/**
 * Pixels of an outlined bar's interior that a value fills.
 *
 * Shared with the driver's change detection, which compares this number rather
 * than the float behind it: a progress value moves every frame and the drawn
 * bar does not, so comparing floats would repaint a panel that had not
 * changed.
 */
export function tftBarFill(width: number, value: number): number {
  const inner = width - 2
  if (inner <= 0) return 0
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  return Math.round(inner * clamped)
}

/**
 * An outlined bar filled to `value`.
 *
 * The unfilled interior is painted with `track` rather than left alone, so the
 * bar erases its own previous fill without the layout clearing around it.
 */
export function drawTftBar(
  surface: TftSurface,
  rect: TftRect,
  value: number,
  fill: number,
  track: number,
  outline: number,
): void {
  if (rect.w <= 2 || rect.h <= 2) return
  drawTftRect(surface, rect.x, rect.y, rect.w, rect.h, outline)
  const filled = tftBarFill(rect.w, value)
  fillTftRect(surface, rect.x + 1, rect.y + 1, filled, rect.h - 2, fill)
  fillTftRect(surface, rect.x + 1 + filled, rect.y + 1, rect.w - 2 - filled, rect.h - 2, track)
}

/** A filled or outlined marker, for a boolean or a beat position. */
export function drawTftIndicator(
  surface: TftSurface, x: number, y: number, size: number, on: boolean, color: number, off: number,
): void {
  if (on) fillTftRect(surface, x, y, size, size, color)
  else drawTftRect(surface, x, y, size, size, off)
}

// ── Shipping and inspection ─────────────────────────────────────────────────

/**
 * A rectangle of the surface as big-endian bytes, ready for the bus.
 *
 * The one place byte order is decided. Defaults to the whole panel; pass the
 * dirty box to ship only what changed.
 */
export function tftSurfaceBytes(surface: TftSurface, rect?: TftRect | null): Uint8Array {
  const r = rect ?? { x: 0, y: 0, w: surface.width, h: surface.height }
  const out = new Uint8Array(Math.max(0, r.w) * Math.max(0, r.h) * TFT_BYTES_PER_PIXEL)
  let at = 0
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const pixel = getTftPixel(surface, x, y)
      out[at++] = (pixel >> 8) & 0xff
      out[at++] = pixel & 0xff
    }
  }
  return out
}

/**
 * The surface as one row of text per pixel row, `#` for anything that is not
 * `background`.
 *
 * For tests and debugging, the colour twin of `oledSurfaceRows`. Comparing
 * rendered rows is how a layout regression shows up as a picture rather than
 * as a byte diff nobody can read.
 */
export function tftSurfaceRows(surface: TftSurface, background = 0): string[] {
  const rows: string[] = []
  for (let y = 0; y < surface.height; y++) {
    let row = ''
    for (let x = 0; x < surface.width; x++) row += getTftPixel(surface, x, y) === background ? '.' : '#'
    rows.push(row)
  }
  return rows
}

/** Bounded single line for a display field, before it is fitted to a width. */
export function tftLine(value: unknown, maxBytes = 48): string {
  return truncateUtf8(String(value ?? ''), maxBytes)
}
