// The 1-bit drawing surface every monochrome OLED shares.
//
// Two rules shape this module.
//
// The first is that the surface knows nothing about the bus. The SH1106 on the
// bench is a 7-pin SPI module and the SSD1306 to come is 4-pin I2C, and the
// layout, the page addressing and the column offset are identical either way.
// Only the byte-shipping differs, and that belongs to the driver.
//
// The second is that the controller's own geometry lives here rather than being
// fixed up per device. An SH1106 has 132 columns of RAM behind a 128-column
// panel, so its window starts two columns in. Drive one as an SSD1306 and the
// image sits two pixels off with the wrapped remainder down the edge — which
// looks like a wiring fault, not a software one, and costs an evening.
//
// Text comes from the same bitmap font the LED Text node draws with, so a
// character that renders in the preview is a character the firmware has a glyph
// for. See `textColumns` in nodes/shared/font.ts.

import { textColumns, type BitmapFont } from '../../nodes/shared/font'
import { DISPLAY_FONT } from './displayFont'
import { coerceGlyphs, truncateUtf8 } from './displayText'

/** Rows of pixels packed into one byte of controller RAM. */
export const OLED_PAGE_HEIGHT = 8

export interface OledController {
  id: string
  /** Visible panel size in pixels. */
  width: number
  height: number
  /**
   * First column of controller RAM the panel actually shows.
   *
   * 2 on the 1.3-inch SH1106, whose 132-column RAM is wider than its glass;
   * 0 on the SSD1306, where they match.
   */
  columnOffset: number
}

export const OLED_CONTROLLERS: Record<string, OledController> = {
  SH1106: { id: 'SH1106', width: 128, height: 64, columnOffset: 2 },
  SSD1306: { id: 'SSD1306', width: 128, height: 64, columnOffset: 0 },
}

/**
 * The controller a catalogued part drives, by its declared controller string.
 *
 * `SH1106G` and `SH1106` are the same silicon in different package markings, so
 * the lookup matches on the family rather than the exact string an asset
 * happens to print.
 */
/**
 * Chips driven as another one. The SSD1309 (the 2.42-inch panels) takes the
 * SSD1306's command set and has the same 128-column RAM, so it is driven as
 * one: it has no charge pump of its own and ignores that one command.
 */
const OLED_DRIVEN_AS: Readonly<Record<string, string>> = { SSD1309: 'SSD1306' }

export function oledControllerFor(controller: string | undefined): OledController | null {
  if (!controller) return null
  const named = controller.toUpperCase()
  const upper = Object.entries(OLED_DRIVEN_AS).find(([chip]) => named.startsWith(chip))?.[1] ?? named
  for (const key of Object.keys(OLED_CONTROLLERS)) {
    if (upper.startsWith(key)) return OLED_CONTROLLERS[key]
  }
  return null
}

/**
 * How the panel's bytes get to it.
 *
 * The surface above knows nothing about this, and that is the point: the same
 * layout, the same page addressing and the same column offset reach an SH1106
 * over four-wire SPI and an SSD1306 over I2C. Only the byte-shipping differs.
 *
 * Transport is a fact about the *module*, not the controller silicon — SSD1306
 * breakouts exist in both forms — so it is read from the catalogue entry's
 * declared interface rather than from `OLED_CONTROLLERS`.
 */
export type OledTransport = 'spi' | 'i2c'

/**
 * The node pin properties each transport wires.
 *
 * One list, read by the property editor, the pin collector, the retarget plans
 * and the bench's pin row, so a module cannot offer a field the generated
 * sketch never drives.
 */
export const OLED_TRANSPORT_PINS: Record<OledTransport, readonly string[]> = {
  spi: ['csPin', 'dcPin', 'resetPin', 'sckPin', 'mosiPin'],
  i2c: ['sdaPin', 'sclPin'],
}

/**
 * The transport a catalogued part's declared interface names.
 *
 * Matched on the leading token, because a breakout may mention what it *could*
 * do after saying what it is: the Adafruit SSD1306 declares
 * "I2C (SPI-capable breakout)" and ships strapped for I2C. Anything that does
 * not lead with I2C is treated as SPI, which is the four-wire default and the
 * safer wrong answer — an unexpected SPI panel stays dark, an unexpected I2C
 * one could drive a bus another device is on.
 *
 * `oledTransportsMatchCatalogue` in the tests pins both shipped modules to the
 * answer they need, so a re-imported catalogue that rewords an interface fails
 * there rather than on a bench.
 */
export function oledTransportFor(declaredInterface: string | undefined): OledTransport {
  return /^\s*i2c/i.test(declaredInterface ?? '') ? 'i2c' : 'spi'
}

/**
 * The addresses a 128x64 OLED can be strapped to.
 *
 * Two, selected by a resistor or a solder blob on the module: 0x3C by default,
 * 0x3D when the strap is moved. It is a real choice the user makes with a
 * soldering iron, so unlike the DS3231's fixed 0x68 it is a property.
 */
export const OLED_I2C_ADDRESSES = [0x3c, 0x3d] as const
export const DEFAULT_OLED_I2C_ADDRESS = OLED_I2C_ADDRESSES[0]

/** An address as its module's silkscreen and datasheet print it. */
export function oledAddressLabel(address: number): string {
  return `0x${address.toString(16).toUpperCase()}`
}

/**
 * The dropdown's options, and the form the property is stored in.
 *
 * Stored as the printed label rather than a number so what the workspace holds
 * is what the user picked, and so a decimal 60 never appears beside a board
 * marked 0x3C. `asOledAddress` reads either back.
 */
export const OLED_I2C_ADDRESS_OPTIONS = OLED_I2C_ADDRESSES.map(oledAddressLabel)

export function asOledAddress(value: unknown): number {
  // `Number('0x3C')` is 60, so the label parses without a second code path.
  const address = Number(value)
  return (OLED_I2C_ADDRESSES as readonly number[]).includes(address)
    ? address
    : DEFAULT_OLED_I2C_ADDRESS
}

/**
 * How the panel is mounted, in degrees.
 *
 * A 1-bit OLED has no idea which way up it is bolted, so the controller is told
 * to scan its rows and columns forwards or backwards. This is a physical fact
 * about the build rather than anything the graph knows, which is why it is a
 * property on the part and not a transform on the drawing: the content stays
 * the same either way, and rotating it here would rotate the picture the reader
 * sees along with the panel, which is exactly what nobody wants.
 */
export const OLED_ROTATIONS = ['0', '180'] as const
export type OledRotation = (typeof OLED_ROTATIONS)[number]

export function asOledRotation(value: unknown): OledRotation {
  return String(value ?? '') === '180' ? '180' : '0'
}

/**
 * Segment-remap and COM-scan commands for a rotation.
 *
 * `0xA0`/`0xC0` scan forwards, `0xA1`/`0xC8` scan both backwards, which is a
 * 180-degree turn. Verified on a 1.3-inch SH1106: mounted header-down it reads
 * correctly at 0, and the two-column window offset is the same either way — the
 * pair does not move which columns the glass sees on this module.
 */
export function oledRotationCommands(rotation: OledRotation): { segmentRemap: number; comScan: number } {
  return rotation === '180'
    ? { segmentRemap: 0xa1, comScan: 0xc8 }
    : { segmentRemap: 0xa0, comScan: 0xc0 }
}

/**
 * A page-major 1-bit framebuffer, laid out exactly as the controller wants it.
 *
 * One byte covers eight vertically stacked pixels, bit 0 at the top. Storing it
 * in the controller's own order means the driver ships the buffer verbatim
 * rather than transposing it every frame on a microcontroller.
 */
export interface OledSurface {
  width: number
  height: number
  pages: number
  data: Uint8Array
}

export function createOledSurface(controller: OledController): OledSurface {
  const pages = Math.ceil(controller.height / OLED_PAGE_HEIGHT)
  return {
    width: controller.width,
    height: controller.height,
    pages,
    data: new Uint8Array(controller.width * pages),
  }
}

export function clearOledSurface(surface: OledSurface): void {
  surface.data.fill(0)
}

export function setPixel(surface: OledSurface, x: number, y: number, on = true): void {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || px >= surface.width || py < 0 || py >= surface.height) return
  const index = (Math.floor(py / OLED_PAGE_HEIGHT) * surface.width) + px
  const bit = 1 << (py % OLED_PAGE_HEIGHT)
  if (on) surface.data[index] |= bit
  else surface.data[index] &= ~bit
}

export function getPixel(surface: OledSurface, x: number, y: number): boolean {
  if (x < 0 || x >= surface.width || y < 0 || y >= surface.height) return false
  const index = (Math.floor(y / OLED_PAGE_HEIGHT) * surface.width) + x
  return (surface.data[index] & (1 << (y % OLED_PAGE_HEIGHT))) !== 0
}

/** Spacing between glyphs, in blank columns. */
export const OLED_LETTER_SPACING = 1

/** Width in pixels the shared font needs for `text`. */
export function oledTextWidth(text: string, font: BitmapFont = DISPLAY_FONT): number {
  const glyphs = text.length
  if (glyphs === 0) return 0
  return (glyphs * (font.w + OLED_LETTER_SPACING)) - OLED_LETTER_SPACING
}

/** Characters that fit in `pixels`, for truncating before drawing. */
export function oledTextCapacity(pixels: number, font: BitmapFont = DISPLAY_FONT): number {
  const stride = font.w + OLED_LETTER_SPACING
  if (pixels < font.w) return 0
  return Math.floor((pixels + OLED_LETTER_SPACING) / stride)
}

/**
 * Fit `text` to `pixels`, marking any cut with an ellipsis.
 *
 * Truncation happens in characters against the real font metrics rather than by
 * clipping pixels, so a cut word ends at a glyph boundary and the marker is
 * visible instead of being the first casualty of the clip.
 */
export function fitOledText(text: string, pixels: number, font: BitmapFont = DISPLAY_FONT): string {
  const folded = coerceGlyphs(text, font)
  const capacity = oledTextCapacity(pixels, font)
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
 * matrix and an OLED.
 */
export function drawOledText(
  surface: OledSurface,
  x: number,
  y: number,
  text: string,
  font: BitmapFont = DISPLAY_FONT,
): number {
  const columns = textColumns(coerceGlyphs(text, font), font, OLED_LETTER_SPACING)
  for (let c = 0; c < columns.length; c++) {
    const column = columns[c]
    if (column === 0) continue
    for (let r = 0; r < font.h; r++) {
      if (column & (1 << r)) setPixel(surface, x + c, y + r, true)
    }
  }
  // Trailing letter spacing is not part of the drawn width.
  return Math.max(0, columns.length - OLED_LETTER_SPACING)
}

export function drawHLine(surface: OledSurface, x: number, y: number, width: number): void {
  for (let i = 0; i < width; i++) setPixel(surface, x + i, y, true)
}

export function drawVLine(surface: OledSurface, x: number, y: number, height: number): void {
  for (let i = 0; i < height; i++) setPixel(surface, x, y + i, true)
}

export function drawRect(surface: OledSurface, x: number, y: number, w: number, h: number): void {
  if (w <= 0 || h <= 0) return
  drawHLine(surface, x, y, w)
  drawHLine(surface, x, y + h - 1, w)
  drawVLine(surface, x, y, h)
  drawVLine(surface, x + w - 1, y, h)
}

export function fillRect(surface: OledSurface, x: number, y: number, w: number, h: number): void {
  for (let row = 0; row < h; row++) drawHLine(surface, x, y + row, w)
}

/**
 * An outlined bar filled to `value`.
 *
 * The fill is clamped to the inside of the outline, so a full bar reads as full
 * rather than overwriting its own border, and a value past 1 cannot spill into
 * whatever is drawn beside it.
 */
export function drawProgressBar(
  surface: OledSurface,
  x: number,
  y: number,
  w: number,
  h: number,
  value: number,
): void {
  if (w <= 2 || h <= 2) return
  drawRect(surface, x, y, w, h)
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  const inner = w - 2
  const filled = Math.round(inner * clamped)
  if (filled > 0) fillRect(surface, x + 1, y + 1, filled, h - 2)
}

/** A small filled marker, for a boolean indicator that is on. */
export function drawIndicator(surface: OledSurface, x: number, y: number, on: boolean, size = 5): void {
  if (on) fillRect(surface, x, y, size, size)
  else drawRect(surface, x, y, size, size)
}

/**
 * Blit a page-major 1-bit bitmap at (x, y).
 *
 * `data` is packed the way this surface is — one byte per eight stacked rows,
 * bit 0 at the top — so a source whose height is a whole number of pages,
 * landing on a page boundary, is a straight byte copy per column on the
 * device. That is the reason a pattern thumbnail is 32 tall rather than 30.
 * Anywhere else it still draws; it just costs a shift per pixel.
 */
export function drawBitmap(
  surface: OledSurface,
  x: number,
  y: number,
  width: number,
  height: number,
  data: Uint8Array,
): void {
  for (let sy = 0; sy < height; sy++) {
    const index = Math.floor(sy / OLED_PAGE_HEIGHT) * width
    const bit = 1 << (sy % OLED_PAGE_HEIGHT)
    for (let sx = 0; sx < width; sx++) {
      if ((data[index + sx] ?? 0) & bit) setPixel(surface, x + sx, y + sy)
    }
  }
}

/**
 * The surface as one row of text per pixel row, `#` lit and `.` dark.
 *
 * For tests and debugging. Comparing rendered rows is how a layout regression
 * shows up as a picture rather than as a byte diff nobody can read.
 */
export function oledSurfaceRows(surface: OledSurface): string[] {
  const rows: string[] = []
  for (let y = 0; y < surface.height; y++) {
    let row = ''
    for (let x = 0; x < surface.width; x++) row += getPixel(surface, x, y) ? '#' : '.'
    rows.push(row)
  }
  return rows
}

/** Bounded single line for a display row, before it is fitted to a width. */
export function oledLine(value: unknown, maxBytes = 48): string {
  return truncateUtf8(String(value ?? ''), maxBytes)
}
