import { POWER_MONITOR_FIELDS, POWER_MONITOR_UNITS } from '../../state/peripherals/powerMonitor'
// ST7789 driver and colour layout rendering, emitted into the sketch.
//
// Written inline for the same reason the OLED and TM1637 drivers are: the
// ST7789's command set is short and stable, and bundling it keeps the display
// slices off the optional-library staging path — nothing to fetch, nothing to
// pin, nothing to fail without a network.
//
// The geometry comes from state/displays/transportDisplay.ts, resolved for the panel's
// mounted size and emitted as literals, so the numbers cannot drift from the
// preview's. The glyph table comes from nodes/shared/font.ts the same way.
//
// Three things about this panel are different from the 1-bit one, and each
// changes the shape of the driver:
//
// There is no framebuffer. A 240x240 frame is 115 KB and a 240x320 frame is
// 153 KB, which does not fit beside FastLED and an audio pipeline on an ESP32.
// So instead of the OLED's compare-two-buffers flush, each field caches the
// text or the integer it last drew and repaints only when that changes. Both
// sides draw the same pixels; only the decision about *when* to ship bytes
// differs, and only one of the two has the RAM to make it the same way.
//
// The background is painted once, at setup. A full-screen fill is 115 KB over
// SPI, and doing it on a refresh deadline would stall the LED loop for long
// enough to see. The deadline repaints the fields instead, which is what
// recovers a panel that was unplugged and came back.
//
// It uses hardware SPI rather than bit-banging. The OLED bit-bangs because 1
// KB a second is nothing; 115 KB is not, and the ESP32's GPIO matrix means
// hardware SPI still reaches arbitrary pins. Transactions are opened and
// closed around every burst so touch and an SD card can share the bus, which
// is exactly how the 2.4-inch module is wired.

import { DISPLAY_FONT } from '../../state/displays/displayFont'
import { displayFontTableCpp, displayGlyphFoldCpp } from './displayFontCpp'
import { tftInitStreamCpp } from './tftInitSequence'
import { cppStringLiteral, DISPLAY_TEXT_BUFFER_BYTES, displayString } from '../../state/displays/displayText'
import {
  TFT_LETTER_SPACING, TFT_SCROLL_GAP, TFT_SCROLL_HOLD_STEPS, TFT_SCROLL_STEP_MS,
  tftMadctl, tftRotatedSize, tftTextCapacity, tftWindowOrigin,
  type TftController, type TftField, type TftRect, type TftRotation,
} from '../../state/displays/tftSurface'
import {
  TRANSPORT_COLORS, TRANSPORT_PICTURE_INTERVAL_MS, TRANSPORT_PICTURE_W, transportPictureBox,
  transportPowerGeometry, diagnosticsGeometry, fixedTransportGeometry, ledStatusGeometry, nowPlayingGeometry,
  showStatusGeometry, transportClockGeometry, transportWaitingGeometry,
  type TransportDisplayLayout,
} from '../../state/displays/transportDisplay'
import { ledStatusCountText } from '../../state/output/ledOutputRuntime'
import { DISPLAY_LINK_LOST_HINT, DISPLAY_WAITING_HINT, DISPLAY_WAITING_TEXT } from '../../state/displays/displaySignal'
import { SPI_BUS_CPP, spiWriteBytesCpp } from '../helpers/spiBusCpp'
import { DTOSTRF_INCLUDE_CPP } from './dtostrfCpp'

/**
 * Forward declaration for the top of a sketch, above the includes' first
 * function.
 *
 * The Arduino .ino preprocessor hoists a prototype for every function it finds
 * to a point above all user type definitions, so `struct TftPanel` — declared
 * with the helpers, far down the file — is not yet a name when the prototype
 * for a helper taking one by reference arrives. The build then fails on a line
 * the generator never wrote. This is the fourth struct to need it; the derived
 * check in codegen/__tests__/displayForwardDeclarations.test.ts is what stops
 * there being a fifth that nobody remembers.
 */
export const TFT_DISPLAY_CPP_FORWARD = 'struct TftPanel;'

/**
 * The include this driver needs, for whichever generator emits it.
 *
 * Unlike the OLED, which bit-bangs and needs nothing, this panel is driven by
 * the Arduino SPI library. Stated here rather than assumed, so the sketch
 * preamble and the driver cannot disagree about what is available.
 */
export const TFT_DISPLAY_CPP_INCLUDES = '#include <SPI.h>'

/** Longest string one cached field can hold, terminator excluded. */
const TFT_SLOT_CHARS = 32

/**
 * The cached fields, by name.
 *
 * Slots rather than one cache per field so the struct is a fixed size
 * whichever layout is selected. The counts below are derived from these maps,
 * so adding a field to a layout cannot overrun the cache silently.
 */
const NOW_PLAYING_TEXT_SLOTS = {
  title: 0, artist: 1, pattern: 2, elapsed: 3, duration: 4, state: 5,
} as const
const NOW_PLAYING_VALUE_SLOTS = { progress: 0, volume: 1 } as const

const SHOW_STATUS_TEXT_SLOTS = {
  pattern: 0, ordinal: 1, status: 2,
} as const

const LED_STATUS_TEXT_SLOTS = { name: 0, fixture: 1, state: 2, level: 3 } as const
/** LED Status draws no bars or indicators, so it caches no numeric fields. */
const LED_STATUS_VALUE_SLOTS = {} as const

const FIXED_TRANSPORT_TEXT_SLOTS = { title: 0, pattern: 1, state: 2 } as const
const FIXED_TRANSPORT_VALUE_SLOTS = { volume: 0 } as const

const CLOCK_TEXT_SLOTS = { time: 0, date: 1, status: 2 } as const
/** Clock draws no bars or indicators, so it caches no numeric fields. */
const CLOCK_VALUE_SLOTS = {} as const

/**
 * The fields that hold a name, which travel through their row when the name is
 * too long for it (`_tftName`). They are the lowest slots of every layout, so
 * the scroll state is an array of this many and a name's slot indexes it.
 */
const NOW_PLAYING_NAME_SLOTS = 3
const FIXED_TRANSPORT_NAME_SLOTS = 2
const SHOW_STATUS_NAME_SLOTS = 1
const LED_STATUS_NAME_SLOTS = 1
const TFT_SCROLL_SLOTS = Math.max(
  NOW_PLAYING_NAME_SLOTS, FIXED_TRANSPORT_NAME_SLOTS, SHOW_STATUS_NAME_SLOTS, LED_STATUS_NAME_SLOTS,
)

const TFT_TEXT_SLOTS = Math.max(
  Object.keys(NOW_PLAYING_TEXT_SLOTS).length,
  Object.keys(SHOW_STATUS_TEXT_SLOTS).length,
  Object.keys(LED_STATUS_TEXT_SLOTS).length,
  Object.keys(FIXED_TRANSPORT_TEXT_SLOTS).length,
  Object.keys(CLOCK_TEXT_SLOTS).length,
)
const TFT_VALUE_SLOTS = Math.max(
  Object.keys(NOW_PLAYING_VALUE_SLOTS).length,
  Object.keys(LED_STATUS_VALUE_SLOTS).length,
  Object.keys(FIXED_TRANSPORT_VALUE_SLOTS).length,
  Object.keys(CLOCK_VALUE_SLOTS).length,
)

/**
 * Longest gap between repaints when nothing changed.
 *
 * Fields only, not the background — see the note at the top. This is what
 * brings a panel back after it was unplugged and returned, without the loop
 * polling it.
 */
const TFT_REFRESH_MS = 2000

/**
 * Shortest gap between any two repaints.
 *
 * Wall-clock, never a frame counter: an LED loop's rate depends on the strip
 * length and what else is running, so pacing on frames would make the panel
 * update at a different speed on every build. Twelve hertz is well past what a
 * transport readout needs and leaves the loop alone the rest of the time.
 */
const TFT_MIN_INTERVAL_MS = 80

/** Stack bytes a pixel writer fills before one block write. Even, so a pixel
 * never splits across two writes; small, because it is on the loop's stack. */
const TFT_BLOCK_BYTES = 64

export interface TftDisplayHelperProfile {
  textSlots: number
  valueSlots: number
  /** Fields that hold a name and may have to scroll it; zero emits no scrolling at all. */
  scrollSlots: number
  spi: boolean
  parallel: boolean
  rect: boolean
  /** A fill around a hole: a button around its label, a picture frame around its picture. */
  around: boolean
  bar: boolean
  whole: boolean
  time: boolean
  picture: boolean
}

const FULL_TFT_HELPER_PROFILE: TftDisplayHelperProfile = {
  textSlots: TFT_TEXT_SLOTS,
  valueSlots: TFT_VALUE_SLOTS,
  scrollSlots: TFT_SCROLL_SLOTS,
  spi: true,
  parallel: true,
  rect: true,
  around: true,
  bar: true,
  whole: true,
  time: true,
  picture: true,
}

/** The smallest shared runtime capable of serving every TFT in one sketch. */
export function tftDisplayHelperProfile(displays: readonly TftDisplayEmit[]): TftDisplayHelperProfile {
  let textSlots = 0
  let valueSlots = 0
  let scrollSlots = 0
  let bar = false
  let rect = false
  let around = false
  let whole = false
  let time = false
  let picture = false

  for (const display of displays) {
    switch (display.layout) {
      case 'Now Playing':
        textSlots = Math.max(textSlots, Object.keys(NOW_PLAYING_TEXT_SLOTS).length)
        valueSlots = Math.max(valueSlots, Object.keys(NOW_PLAYING_VALUE_SLOTS).length)
        scrollSlots = Math.max(scrollSlots, NOW_PLAYING_NAME_SLOTS)
        bar = true
        rect = true
        time = true
        if (display.picture) picture = true
        break
      case 'Show Status':
        textSlots = Math.max(textSlots, Object.keys(SHOW_STATUS_TEXT_SLOTS).length)
        scrollSlots = Math.max(scrollSlots, SHOW_STATUS_NAME_SLOTS)
        whole = true
        // The picture streamer exists only for a panel that draws one, so a
        // text-only Show Status build carries none of it.
        if (display.picture) picture = true
        break
      case 'Power Monitor':
        textSlots = Math.max(textSlots, 3)
        break
      case 'LED Status':
        textSlots = Math.max(textSlots, Object.keys(LED_STATUS_TEXT_SLOTS).length)
        if (ledStatusNameScrolls(display)) scrollSlots = Math.max(scrollSlots, LED_STATUS_NAME_SLOTS)
        break
      case 'Fixed Transport':
        textSlots = Math.max(textSlots, Object.keys(FIXED_TRANSPORT_TEXT_SLOTS).length)
        valueSlots = Math.max(valueSlots, Object.keys(FIXED_TRANSPORT_VALUE_SLOTS).length)
        scrollSlots = Math.max(scrollSlots, FIXED_TRANSPORT_NAME_SLOTS)
        bar = true
        rect = true
        around = true
        break
      case 'Clock':
        textSlots = Math.max(textSlots, Object.keys(CLOCK_TEXT_SLOTS).length)
        break
      case 'Diagnostics':
        rect = true
        if (display.diagnosticTouch) textSlots = Math.max(textSlots, 3)
        break
      case 'Waiting':
        break
    }
  }

  // pictureLines() outlines the picture's frame with _tftRect on every layout
  // that streams one, so a picture always brings the rectangle helper with it.
  if (picture) { rect = true; around = true }

  return {
    textSlots,
    valueSlots,
    scrollSlots,
    spi: displays.some((display) => !display.parallel),
    parallel: displays.some((display) => !!display.parallel),
    rect,
    around,
    bar,
    whole,
    time,
    picture,
  }
}

function alignTo4(bytes: number): number {
  return Math.ceil(bytes / 4) * 4
}

/**
 * Internal RAM one `static TftPanel` costs the sketch.
 *
 * Hundreds of bytes rather than the OLED's thousands, which is the whole point
 * of caching fields instead of frames: the colour panel is fifty times the
 * pixels and a fraction of the RAM. Beside the struct it measures, for the
 * same reason the OLED's figure is beside its own.
 *
 * Sized for a 32-bit target, which is what the RAM warning is calibrated
 * against. Flash is not counted here or anywhere in that estimate: the font
 * table and any baked artwork are PROGMEM, and the compile-capacity check
 * measures the real figure.
 */
export const TFT_PANEL_RAM_BYTES = (() => {
  // Worst case: a mixed SPI/parallel sketch needs the transport discriminator,
  // eight data lines and WR. Reset, SCK, MOSI and RD are setup-only arguments
  // and are no longer retained in every panel instance.
  const pinsAndTransport = 3 + 1 + 8 + 1           // cs, dc, bl, parallel, d[8], wr
  const flags = 3                                  // madctl, lit, painted
  const dims = 8                                   // w, h, colStart, rowStart
  const cache = TFT_TEXT_SLOTS * (TFT_SLOT_CHARS + 1)
  const values = TFT_VALUE_SLOTS * 4
  const clocks = 8                                 // lastPaintMs, lastFullMs
  const scroll = alignTo4(TFT_SCROLL_SLOTS * (4 + 2)) // scrollMs, scrollAt
  return alignTo4(pinsAndTransport + flags + dims + cache) + values + clocks + scroll
})()

/** A packed colour as the emitted source spells it. */
function hex16(value: number): string {
  return `0x${(value & 0xffff).toString(16).padStart(4, '0').toUpperCase()}`
}

/** Alignment as the driver's integer, matching `TftAlign`. */
const ALIGN_CPP: Record<TftField['align'], number> = { left: 0, center: 1, right: 2 }

/** Driver, primitives and the glyph table, emitted once per sketch. */
export function tftDisplayHelpersCpp(
  profile: TftDisplayHelperProfile = FULL_TFT_HELPER_PROFILE,
): string {
  const font = displayFontTableCpp()
  const c = TRANSPORT_COLORS
  const mixedTransport = profile.spi && profile.parallel
  const spiGlobals = profile.spi
    ? `${SPI_BUS_CPP}\nstatic SPISettings _tftSpi(40000000, MSBFIRST, SPI_MODE0);`
    : ''
  // Each comment goes with its field: an SPI-only sketch has neither.
  const busField = `  // Which bus this panel speaks. The same controller ships on both: an ILI9341
  // is an ILI9341 whether its bytes arrive down one data line or eight, so the
  // command set, windowing and every layout above are shared and only the three
  // bus primitives below branch.
  bool parallel;
`
  const parallelFields = `  // 8-bit parallel only. Data lines least-significant first, then the write
  // strobe the controller latches on. RD is never pulsed - nothing here reads
  // the panel - but the sketch holds it high so the panel does not drive the
  // bus back while we are writing it.
  uint8_t d[8];
  uint8_t wr;
`
  const transportFields = `${mixedTransport ? busField : ''}${profile.parallel ? parallelFields : ''}`
  const textCacheField = profile.textSlots > 0
    ? `  char text[TFT_TEXT_SLOTS][TFT_SLOT_CHARS + 1];`
    : ''
  const valueCacheField = profile.valueSlots > 0
    ? `  int32_t value[TFT_VALUE_SLOTS];`
    : ''
  const scrollFields = profile.scrollSlots > 0
    ? `  // A name too long for its row: when it arrived, and the step last drawn.
  uint32_t scrollMs[TFT_SCROLL_SLOTS];
  uint16_t scrollAt[TFT_SCROLL_SLOTS];`
    : ''
  const scrollDefines = profile.scrollSlots > 0
    ? `
// A name too long for its row travels through it a character at a time. The
// same three numbers as tftScrollOffset() in the preview.
#define TFT_SCROLL_SLOTS ${profile.scrollSlots}
#define TFT_SCROLL_STEP_MS ${TFT_SCROLL_STEP_MS}
#define TFT_SCROLL_HOLD_STEPS ${TFT_SCROLL_HOLD_STEPS}
#define TFT_SCROLL_GAP ${TFT_SCROLL_GAP}`
    : ''
  const nameHelper = profile.scrollSlots > 0
    ? `
// A field that holds a name. One that fits is an ordinary field, repainted
// when it changes. One that does not travels through its row from its start,
// resting there first, with a gap before it comes round again: tftScrollOffset()
// and tftScrollWindow() in the preview. It moves whole characters because
// there is no framebuffer to clip half a glyph against, and it reads the name
// itself rather than the cache, which holds only the first TFT_SLOT_CHARS of
// it, as one byte a character, so a UTF-8 character moves as one.
static void _tftName(TftPanel &p, uint8_t slot, int x, int y, int w, int h, int scale, int align,
                     const char *text, uint16_t color, uint16_t background, bool full) {
  if (text == 0) text = "";
  uint32_t now = millis();
  bool changed = _tftTextDirty(p, slot, text);
  if (changed) p.scrollMs[slot] = now;
  int stride = (TFT_FONT_W + TFT_SPACING) * scale;
  int capacity = w < (TFT_FONT_W * scale) ? 0 : (w + (TFT_SPACING * scale)) / stride;
  char shown[${DISPLAY_TEXT_BUFFER_BYTES}];
  int len = 0;
  for (const char *c = text; *c && len < (int)sizeof(shown) - 1; c++) if ((*c & 0xC0) != 0x80) shown[len++] = *c;
  shown[len] = 0;
  if (capacity <= 0 || len <= capacity) {
    if (changed || full) _tftField(p, x, y, w, h, scale, align, text, color, background);
    return;
  }
  int period = len + TFT_SCROLL_GAP;
  int tick = (int)(((uint32_t)(now - p.scrollMs[slot]) / TFT_SCROLL_STEP_MS) % (uint32_t)(period + TFT_SCROLL_HOLD_STEPS));
  int offset = tick < TFT_SCROLL_HOLD_STEPS ? 0 : tick - TFT_SCROLL_HOLD_STEPS;
  if (!changed && !full && offset == (int)p.scrollAt[slot]) return;
  p.scrollAt[slot] = (uint16_t)offset;
  // Aligned as the full row of characters it is, gap included.
  int drawn = ((capacity * (TFT_FONT_W + TFT_SPACING)) - TFT_SPACING) * scale;
  int at = x;
  if (align == TFT_ALIGN_RIGHT) at = x + w - drawn;
  else if (align == TFT_ALIGN_CENTER) at = x + ((w - drawn) / 2);
  _tftCell(p, x, y, w, h, at, shown, capacity, offset, period, scale, color, background);
}
`
    : ''
  const busFunctions = mixedTransport
    ? `static inline void _tftTxnBegin(TftPanel &p) {
  if (!p.parallel) SPI.beginTransaction(_tftSpi);
}

static inline void _tftTxnEnd(TftPanel &p) {
  if (!p.parallel) SPI.endTransaction();
}

static inline void _tftWrite8(TftPanel &p, uint8_t value) {
  if (!p.parallel) { SPI.transfer(value); return; }
  for (uint8_t b = 0; b < 8; b++) digitalWrite(p.d[b], (value >> b) & 1);
  digitalWrite(p.wr, LOW);
  digitalWrite(p.wr, HIGH);
}`
    : profile.parallel
      ? `static inline void _tftTxnBegin(TftPanel &) {}

static inline void _tftTxnEnd(TftPanel &) {}

static inline void _tftWrite8(TftPanel &p, uint8_t value) {
  for (uint8_t b = 0; b < 8; b++) digitalWrite(p.d[b], (value >> b) & 1);
  digitalWrite(p.wr, LOW);
  digitalWrite(p.wr, HIGH);
}`
      : `static inline void _tftTxnBegin(TftPanel &) { SPI.beginTransaction(_tftSpi); }

static inline void _tftTxnEnd(TftPanel &) { SPI.endTransaction(); }

static inline void _tftWrite8(TftPanel &, uint8_t value) { SPI.transfer(value); }`
  // The fourth bus primitive: a block of bytes. Every pixel writer sends
  // through it, so SPI ships a colour run, a glyph cell or a picture row as
  // one burst. A parallel panel is still strobed a byte at a time.
  const writeBytesBody = mixedTransport
    ? `  if (p.parallel) { for (uint32_t i = 0; i < count; i++) _tftWrite8(p, data[i]); return; }
${spiWriteBytesCpp('data', 'count')}`
    : profile.parallel
      ? '  for (uint32_t i = 0; i < count; i++) _tftWrite8(p, data[i]);'
      : spiWriteBytesCpp('data', 'count')
  const writeBytes = `static inline void _tftWriteBytes(TftPanel &${profile.parallel ? 'p' : ''}, const uint8_t *data, uint32_t count) {
${writeBytesBody}
}`
  const transportAssignments = mixedTransport
    ? `  p.parallel = (dataPins != nullptr);
  p.wr = wr;
  for (uint8_t b = 0; b < 8; b++) p.d[b] = p.parallel ? dataPins[b] : 255;`
    : profile.parallel
      ? `  p.wr = wr;
  for (uint8_t b = 0; b < 8; b++) p.d[b] = dataPins[b];`
      : ''
  // Hardware SPI on whichever pins the build chose: the ESP32's GPIO matrix
  // routes the peripheral anywhere. A write-only panel asks for no MISO; a
  // reader sharing the bus adds its own through the same call.
  const spiBegin = `{
    _spiBusBegin(sck, -1, mosi);
  }`
  const parallelBegin = `for (uint8_t b = 0; b < 8; b++) { pinMode(p.d[b], OUTPUT); digitalWrite(p.d[b], LOW); }
  pinMode(p.wr, OUTPUT); digitalWrite(p.wr, HIGH);
  if (rd != 255) { pinMode(rd, OUTPUT); digitalWrite(rd, HIGH); }`
  const beginBus = mixedTransport
    ? `if (p.parallel) {
    ${parallelBegin.replaceAll('\n', '\n    ')}
  } else ${spiBegin}`
    : profile.parallel
      ? parallelBegin
      : spiBegin
  const textDirtyHelper = profile.textSlots > 0
    ? `static bool _tftTextDirty(TftPanel &p, uint8_t slot, const char *text) {
  if (slot >= TFT_TEXT_SLOTS) return true;
  if (text == 0) text = "";
  // Kept as it is drawn, one byte a character, so the slot covers the row.
  char shown[TFT_SLOT_CHARS + 1];
  int n = 0;
  for (const char *c = text; *c && n < TFT_SLOT_CHARS; c++) if ((*c & 0xC0) != 0x80) shown[n++] = *c;
  shown[n] = 0;
  if (strcmp(p.text[slot], shown) == 0) return false;
  strcpy(p.text[slot], shown);
  return true;
}`
    : ''
  const valueDirtyHelper = profile.valueSlots > 0
    ? `static bool _tftValueDirty(TftPanel &p, uint8_t slot, int32_t value) {
  if (slot >= TFT_VALUE_SLOTS) return true;
  if (p.value[slot] == value) return false;
  p.value[slot] = value;
  return true;
}`
    : ''
  const rectHelper = profile.rect
    ? `static void _tftRect(TftPanel &p, int x, int y, int w, int h, uint16_t color) {
  if (w <= 0 || h <= 0) return;
  _tftFillRect(p, x, y, w, 1, color);
  _tftFillRect(p, x, y + h - 1, w, 1, color);
  _tftFillRect(p, x, y, 1, h, color);
  _tftFillRect(p, x + w - 1, y, 1, h, color);
}`
    : ''
  // Painting a button and then its label, or a frame and then its picture,
  // blanks the label or picture between the two writes, and the panel shows
  // that blank as a flicker on each full repaint. So the ground goes only
  // around the hole, and the hole is painted once by whatever fills it.
  const aroundHelper = profile.around
    ? `static void _tftFillAround(TftPanel &p, int x, int y, int w, int h,
                           int hx, int hy, int hw, int hh, uint16_t color) {
  // The hole, clipped to the rectangle it sits in.
  int left = hx < x ? x : hx;
  int top = hy < y ? y : hy;
  int right = hx + hw > x + w ? x + w : hx + hw;
  int bottom = hy + hh > y + h ? y + h : hy + hh;
  if (left >= right || top >= bottom) { _tftFillRect(p, x, y, w, h, color); return; }
  _tftFillRect(p, x, y, w, top - y, color);
  _tftFillRect(p, x, bottom, w, y + h - bottom, color);
  _tftFillRect(p, x, top, left - x, bottom - top, color);
  _tftFillRect(p, right, top, x + w - right, bottom - top, color);
}`
    : ''
  const barHelpers = profile.bar
    ? `static int _tftBarFill(int w, float value) {
  int inner = w - 2;
  if (inner <= 0) return 0;
  float v = value;
  if (!isfinite(v) || v < 0) v = 0;
  if (v > 1) v = 1;
  return (int)lroundf(inner * v);
}

static void _tftBar(TftPanel &p, int x, int y, int w, int h, float value,
                    uint16_t fill, uint16_t track, uint16_t outline) {
  if (w <= 2 || h <= 2) return;
  _tftRect(p, x, y, w, h, outline);
  int filled = _tftBarFill(w, value);
  _tftFillRect(p, x + 1, y + 1, filled, h - 2, fill);
  _tftFillRect(p, x + 1 + filled, y + 1, w - 2 - filled, h - 2, track);
}`
    : ''
  const wholeHelper = profile.whole
    ? `static long _tftWhole(float value) {
  if (!isfinite(value)) return 0;
  if (value > 2147483000.0f) return 2147483000L;
  if (value < -2147483000.0f) return -2147483000L;
  return (long)lroundf(value);
}`
    : ''
  const timeHelper = profile.time
    ? `static long _tftFloorWhole(float value) {
  if (!isfinite(value)) return 0;
  if (value > 2147483000.0f) return 2147483000L;
  if (value < -2147483000.0f) return -2147483000L;
  return (long)floorf(value);
}

static void _tftTime(char *dst, size_t dstSize, float seconds) {
  long total = _tftFloorWhole(seconds > 0 ? seconds : 0);
  snprintf(dst, dstSize, "%ld:%02ld", total / 60, total % 60);
}`
    : ''
  const pictureHelper = profile.picture
    ? `static void _tftPicture(TftPanel &p, int x, int y, int w, int h, const CRGB *src, int srcW, int srcH) {
  static uint8_t line[${TRANSPORT_PICTURE_W * 2}];
  if (w > ${TRANSPORT_PICTURE_W}) w = ${TRANSPORT_PICTURE_W};
  _tftPixelsBegin(p, x, y, w, h);
  for (int py = 0; py < h; py++) {
    const CRGB *row = src + (long)(py * srcH / h) * srcW;
    for (int px = 0; px < w; px++) {
      const CRGB &c = row[px * srcW / w];
      uint16_t v = (uint16_t)(((c.r & 0xF8) << 8) | ((c.g & 0xFC) << 3) | (c.b >> 3));
      line[px * 2] = (uint8_t)(v >> 8);
      line[px * 2 + 1] = (uint8_t)v;
    }
    _tftWriteBytes(p, line, (uint32_t)w * 2);
  }
  _tftPixelsEnd(p);
}`
    : ''
  return `// ── Colour TFT (ST7789 / ST7789V) ───────────────────────────────────────────
// Mirrors src/state/displays/tftSurface.ts and src/state/displays/transportDisplay.ts so the
// panel draws what the preview drew.
#define TFT_FONT_W    ${DISPLAY_FONT.w}
#define TFT_FONT_H    ${DISPLAY_FONT.h}
#define TFT_SPACING   ${TFT_LETTER_SPACING}
#define TFT_SLOT_CHARS ${TFT_SLOT_CHARS}
#define TFT_TEXT_SLOTS ${profile.textSlots}
#define TFT_VALUE_SLOTS ${profile.valueSlots}${scrollDefines}
// Longest gap between field repaints when nothing changed, so a panel that was
// unplugged and returned redraws itself without the loop polling it. The
// background is not repainted on this deadline: a full-screen fill is over a
// hundred kilobytes across the bus and would stall the LED loop visibly.
#define TFT_REFRESH_MS ${TFT_REFRESH_MS}
// Shortest gap between any two repaints. Wall-clock, never a frame count: an
// LED loop's rate depends on the strip length, so pacing on frames would make
// the panel run at a different speed on every build.
#define TFT_MIN_INTERVAL_MS ${TFT_MIN_INTERVAL_MS}
// Bytes a pixel writer stages on the stack before one block write: 32 pixels.
#define TFT_BLOCK_BYTES ${TFT_BLOCK_BYTES}

#define TFT_ALIGN_LEFT   ${ALIGN_CPP.left}
#define TFT_ALIGN_CENTER ${ALIGN_CPP.center}
#define TFT_ALIGN_RIGHT  ${ALIGN_CPP.right}

// Colours, from TRANSPORT_COLORS rather than picked again here.
#define TFT_C_BG      ${hex16(c.background)}
#define TFT_C_TEXT    ${hex16(c.text)}
#define TFT_C_DIM     ${hex16(c.dim)}
#define TFT_C_ACCENT  ${hex16(c.accent)}
#define TFT_C_TRACK   ${hex16(c.track)}
#define TFT_C_OUTLINE ${hex16(c.outline)}
#define TFT_C_ON      ${hex16(c.on)}
#define TFT_C_OFF     ${hex16(c.off)}
#define TFT_C_FRAME   ${hex16(c.artFrame)}

// ST7789 commands, as the datasheet names them.
#define TFT_SWRESET 0x01
#define TFT_SLPOUT  0x11
#define TFT_INVOFF  0x20
#define TFT_INVON   0x21
#define TFT_DISPON  0x29
#define TFT_CASET   0x2A
#define TFT_RASET   0x2B
#define TFT_RAMWR   0x2C
#define TFT_MADCTL  0x36
#define TFT_COLMOD  0x3A
#define TFT_NORON   0x13

static const char _tftChars[] PROGMEM = ${font.chars};
static const uint8_t _tftFont[${font.count} * TFT_FONT_W] PROGMEM = { ${font.table} };

// One transaction speed for every panel on the bus. 40 MHz is inside the
// ST7789's rated write clock and is what the 2.4-inch module's ribbon will
// take; touch and SD open their own transactions at their own speeds.
${spiGlobals}

struct TftPanel {
  uint8_t cs, dc;
  // Backlight. 255 means the module ties it high and there is nothing to drive.
  uint8_t bl;
${transportFields}  // Visible size as mounted, so a rotated panel is not a special case here.
  int16_t w, h;
  // Where the visible window starts in controller RAM at this rotation. Zero
  // on a panel whose glass matches its frame memory; 80 on the 1.3-inch module
  // in the rotations that scan backwards.
  uint16_t colStart, rowStart;
  uint8_t madctl;
  bool lit;
  bool painted;
  // What each field last drew. This is the dirty model: with no framebuffer to
  // compare, a field repaints when the thing it says changes.
${textCacheField}
${valueCacheField}
${scrollFields}
  uint32_t lastPaintMs, lastFullMs;
};

// ── Bus ─────────────────────────────────────────────────────────────────────

/*
 * Every write below is the same shape whichever bus is fitted: open, put a
 * command byte out with DC low, put data bytes out with DC high, close. Only
 * these four know which transport is underneath, which is why the command,
 * command+data and pixel writers that follow are identical for an SPI
 * breakout and a parallel shield.
 */

${busFunctions}

${writeBytes}

static void _tftCommand(TftPanel &p, uint8_t value) {
  _tftTxnBegin(p);
  digitalWrite(p.dc, LOW);
  digitalWrite(p.cs, LOW);
  _tftWrite8(p, value);
  digitalWrite(p.cs, HIGH);
  _tftTxnEnd(p);
}

static void _tftCommandData(TftPanel &p, uint8_t command, const uint8_t *data, uint8_t count) {
  _tftTxnBegin(p);
  digitalWrite(p.dc, LOW);
  digitalWrite(p.cs, LOW);
  _tftWrite8(p, command);
  digitalWrite(p.dc, HIGH);
  for (uint8_t i = 0; i < count; i++) _tftWrite8(p, data[i]);
  digitalWrite(p.cs, HIGH);
  _tftTxnEnd(p);
}

// Address the rectangle about to be written. The column and row offsets are
// the whole reason this is not a plain window: an ST7789 driving a 240x240
// panel has 240x320 of frame memory behind it, so a rotation that scans
// backwards addresses the glass eighty rows in. Without them the picture sits
// off the panel with a band of noise down one edge.
static void _tftWindow(TftPanel &p, int x, int y, int w, int h) {
  uint16_t x0 = (uint16_t)(x + p.colStart);
  uint16_t x1 = (uint16_t)(x + w - 1 + p.colStart);
  uint16_t y0 = (uint16_t)(y + p.rowStart);
  uint16_t y1 = (uint16_t)(y + h - 1 + p.rowStart);
  uint8_t cols[4] = { (uint8_t)(x0 >> 8), (uint8_t)x0, (uint8_t)(x1 >> 8), (uint8_t)x1 };
  uint8_t rows[4] = { (uint8_t)(y0 >> 8), (uint8_t)y0, (uint8_t)(y1 >> 8), (uint8_t)y1 };
  _tftCommandData(p, TFT_CASET, cols, 4);
  _tftCommandData(p, TFT_RASET, rows, 4);
}

// Address a rectangle and open the write of its pixels, which follow in
// _tftWriteBytes blocks, row by row, high byte of each pixel first. Every
// pixel writer starts here and ends with _tftPixelsEnd.
static void _tftPixelsBegin(TftPanel &p, int x, int y, int w, int h) {
  _tftWindow(p, x, y, w, h);
  _tftTxnBegin(p);
  digitalWrite(p.dc, LOW);
  digitalWrite(p.cs, LOW);
  _tftWrite8(p, TFT_RAMWR);
  digitalWrite(p.dc, HIGH);
}

static void _tftPixelsEnd(TftPanel &p) {
  digitalWrite(p.cs, HIGH);
  _tftTxnEnd(p);
}

/** A run of one colour into the pixel write just opened, a block at a time. */
static void _tftRun(TftPanel &p, uint16_t color, uint32_t count) {
  uint8_t block[TFT_BLOCK_BYTES];
  for (uint8_t i = 0; i < TFT_BLOCK_BYTES; i += 2) {
    block[i] = (uint8_t)(color >> 8);
    block[i + 1] = (uint8_t)(color & 0xFF);
  }
  while (count > 0) {
    uint32_t pixels = count < (TFT_BLOCK_BYTES / 2) ? count : (TFT_BLOCK_BYTES / 2);
    _tftWriteBytes(p, block, pixels * 2);
    count -= pixels;
  }
}

static void _tftFillRect(TftPanel &p, int x, int y, int w, int h, uint16_t color) {
  if (w <= 0 || h <= 0) return;
  if (x < 0) { w += x; x = 0; }
  if (y < 0) { h += y; y = 0; }
  if (x + w > p.w) w = p.w - x;
  if (y + h > p.h) h = p.h - y;
  if (w <= 0 || h <= 0) return;
  _tftPixelsBegin(p, x, y, w, h);
  _tftRun(p, color, (uint32_t)w * (uint32_t)h);
  _tftPixelsEnd(p);
}

${rectHelper}

${aroundHelper}

// ── Setup ───────────────────────────────────────────────────────────────────

static void _tftBacklight(TftPanel &p, bool on) {
  if (p.bl == 255) return;
  if (p.lit == on && p.painted) return;
  p.lit = on;
  digitalWrite(p.bl, on ? HIGH : LOW);
}

/*
 * dataPins is what selects the transport: null for an SPI panel, an array of
 * eight for a parallel one. Defaulted so every existing SPI caller is unchanged
 * - a panel that says nothing about eight data lines does not have them.
 */
static void _tftBegin(TftPanel &p, uint8_t cs, uint8_t dc, uint8_t rst, uint8_t sck,
                      uint8_t mosi, uint8_t bl, int16_t w, int16_t h,
                      uint16_t colStart, uint16_t rowStart, uint8_t madctl,
                      bool invert, uint16_t background,
                      const uint8_t *dataPins = nullptr,
                      uint8_t wr = 255, uint8_t rd = 255,
                      const uint8_t *init = nullptr, uint16_t initLen = 0) {
  p.cs = cs; p.dc = dc; p.bl = bl;
${transportAssignments}
  p.w = w; p.h = h; p.colStart = colStart; p.rowStart = rowStart;
  p.madctl = madctl;
  p.lit = false; p.painted = false;
  p.lastPaintMs = 0; p.lastFullMs = 0;
${profile.textSlots > 0 ? '  for (uint8_t s = 0; s < TFT_TEXT_SLOTS; s++) p.text[s][0] = 0;' : ''}
${profile.valueSlots > 0 ? '  for (uint8_t s = 0; s < TFT_VALUE_SLOTS; s++) p.value[s] = INT32_MIN;' : ''}

  pinMode(cs, OUTPUT); pinMode(dc, OUTPUT);
  digitalWrite(cs, HIGH);
  if (rst != 255) pinMode(rst, OUTPUT);
  if (bl != 255) { pinMode(bl, OUTPUT); digitalWrite(bl, LOW); }

${beginBus}

  if (rst != 255) {
    digitalWrite(rst, HIGH); delay(10);
    digitalWrite(rst, LOW);  delay(10);
    digitalWrite(rst, HIGH); delay(120);
  }

  _tftCommand(p, TFT_SWRESET); delay(150);
  _tftCommand(p, TFT_SLPOUT);  delay(120);

  uint8_t colmod = 0x55;                 // 16 bits per pixel
  _tftCommandData(p, TFT_COLMOD, &colmod, 1);
  _tftCommandData(p, TFT_MADCTL, &p.madctl, 1);

  // The panel's electrical setup - power, porch or charge pump, VCOM, gamma -
  // walked from the stream its own controller needs rather than one sequence
  // sent to every part. See codegen/displays/tftInitSequence.ts: these opcodes do not
  // mean the same thing on ST7789 and ILI9341 silicon, and a panel sent the
  // wrong set comes up dark. Each entry is: opcode, count, bytes...
  for (uint16_t i = 0; init != nullptr && i + 1 < initLen; ) {
    uint8_t cmd = init[i];
    uint8_t count = init[i + 1];
    _tftCommandData(p, cmd, &init[i + 2], count);
    i += 2 + count;
  }

  // IPS glass on both catalogued modules is wired normally-black, so a
  // controller left in its normal mode renders a photographic negative.
  _tftCommand(p, invert ? TFT_INVON : TFT_INVOFF);
  _tftCommand(p, TFT_NORON); delay(10);
  _tftCommand(p, TFT_DISPON); delay(100);

  // Painted once, here. Every field below erases its own cell, so the ground
  // never has to be laid again.
  _tftFillRect(p, 0, 0, p.w, p.h, background);
}

// ── Change detection ────────────────────────────────────────────────────────

/**
 * Whether this pass may touch the panel, and whether every field should
 * repaint rather than only the changed ones.
 *
 * millis() differences are wrap-safe in unsigned arithmetic, so the 49-day
 * rollover needs no special case.
 */
static bool _tftPaint(TftPanel &p, bool &full) {
  uint32_t now = millis();
  if (p.painted && (uint32_t)(now - p.lastPaintMs) < TFT_MIN_INTERVAL_MS) return false;
  full = !p.painted || (uint32_t)(now - p.lastFullMs) >= TFT_REFRESH_MS;
  if (full) p.lastFullMs = now;
  p.lastPaintMs = now;
  p.painted = true;
  return true;
}

// Always called, never short-circuited past, or the cache goes stale behind a
// full repaint and the next pass reports a change that already happened.
${textDirtyHelper}

${valueDirtyHelper}

// ── Drawing ─────────────────────────────────────────────────────────────────

static int _tftGlyphIndex(char c) {
${displayGlyphFoldCpp()}  for (int i = 0; ; i++) { char known = (char)pgm_read_byte(&_tftChars[i]); if (known == 0) break; if (known == c) return i; }
  return -1;
}

static int _tftTextWidth(const char *text, int scale) {
  int n = (int)strlen(text);
  return n == 0 ? 0 : ((n * (TFT_FONT_W + TFT_SPACING)) - TFT_SPACING) * scale;
}

/*
 * A text cell painted in one pass: one window over the cell, every pixel sent
 * once in its final colour, the text's lit pixels in the ink and the rest in
 * the background, in _tftWriteBytes blocks.
 *
 * One pass is what stops a repaint flickering. Erasing the cell and then
 * drawing the text over it left the cell blank between the two writes, and
 * the panel's own scan showed that blank now and then, on every repaint of
 * text that had not even changed. Here a pixel whose colour is the same is
 * rewritten with the same value, so an unchanged field does not move at all.
 *
 * The text starts at x = at on the cell's top row. Character i is text[k],
 * k = (offset + i) % period, for i below count: a plain field passes
 * offset 0 and period count, and a scrolling name its window, with k past
 * the name's end drawn as a gap. Nothing outside the cell is touched, so a
 * glyph is clipped to its field; drawTftField() clips the same way.
 * Integer scaling only: a fractional scale would need filtering, and a
 * filtered bitmap font is mud.
 */
static void _tftCell(TftPanel &p, int x, int y, int w, int h, int at, const char *text,
                     int count, int offset, int period, int scale, uint16_t color, uint16_t background) {
  // Clipped to the panel, as a fill is.
  int x0 = x < 0 ? 0 : x;
  int y0 = y < 0 ? 0 : y;
  int x1 = x + w > p.w ? p.w : x + w;
  int y1 = y + h > p.h ? p.h : y + h;
  if (x0 >= x1 || y0 >= y1 || scale <= 0) return;
  int len = (int)strlen(text);
  int stride = (TFT_FONT_W + TFT_SPACING) * scale;
  uint8_t block[TFT_BLOCK_BYTES];
  uint8_t used = 0;
  _tftPixelsBegin(p, x0, y0, x1 - x0, y1 - y0);
  for (int py = y0; py < y1; py++) {
    int row = (py - y) / scale;
    uint8_t bit = row < TFT_FONT_H ? (uint8_t)(1 << row) : 0;
    // One glyph lookup per character per row, not one per pixel.
    int cached = -1;
    const uint8_t *columns = 0;
    for (int px = x0; px < x1; px++) {
      bool lit = false;
      int rel = px - at;
      if (bit != 0 && rel >= 0) {
        int i = rel / stride;
        int col = (rel % stride) / scale;
        if (i < count && col < TFT_FONT_W) {
          if (i != cached) {
            cached = i;
            int k = (offset + i) % period;
            int glyph = -1;
            if (k < len) {
              glyph = _tftGlyphIndex(text[k]);
              // Unsupported characters draw the fallback, matching coerceGlyphs().
              if (glyph < 0) glyph = _tftGlyphIndex('?');
            }
            columns = glyph < 0 ? 0 : &_tftFont[glyph * TFT_FONT_W];
          }
          lit = columns != 0 && (pgm_read_byte(&columns[col]) & bit) != 0;
        }
      }
      uint16_t v = lit ? color : background;
      block[used++] = (uint8_t)(v >> 8);
      block[used++] = (uint8_t)(v & 0xFF);
      if (used == TFT_BLOCK_BYTES) { _tftWriteBytes(p, block, used); used = 0; }
    }
  }
  if (used > 0) _tftWriteBytes(p, block, used);
  _tftPixelsEnd(p);
}

// Fits in characters against real metrics, so a cut ends at a glyph boundary
// and the ellipsis survives instead of being the first thing clipped.
static void _tftFit(char *dst, size_t dstSize, const char *text, int pixels, int scale) {
  int stride = (TFT_FONT_W + TFT_SPACING) * scale;
  int capacity = pixels < (TFT_FONT_W * scale) ? 0 : (pixels + (TFT_SPACING * scale)) / stride;
  if (capacity < 0) capacity = 0;
  if ((size_t)capacity > dstSize - 1) capacity = (int)dstSize - 1;
  // One byte a character: the rest of a UTF-8 character is not counted or drawn.
  int len = 0;
  for (const char *c = text; *c; c++) if ((*c & 0xC0) != 0x80) len++;
  int keep = len <= capacity ? len : capacity <= 3 ? capacity : capacity - 3;
  int n = 0;
  for (const char *c = text; *c && n < keep; c++) if ((*c & 0xC0) != 0x80) dst[n++] = *c;
  if (keep < len) while (n < capacity) dst[n++] = '.';
  dst[n] = 0;
}

// A field repaints its whole cell, background included. Without that, a
// shorter string leaves the tail of the one before it on the panel, and with
// no framebuffer there is nothing to notice that it did.
static void _tftField(TftPanel &p, int x, int y, int w, int h, int scale, int align,
                      const char *text, uint16_t color, uint16_t background) {
  char fitted[TFT_SLOT_CHARS + 1];
  _tftFit(fitted, sizeof(fitted), text == 0 ? "" : text, w, scale);
  int count = (int)strlen(fitted);
  int drawn = _tftTextWidth(fitted, scale);
  int at = x;
  if (align == TFT_ALIGN_RIGHT) at = x + w - drawn;
  else if (align == TFT_ALIGN_CENTER) at = x + ((w - drawn) / 2);
  _tftCell(p, x, y, w, h, at, fitted, count, 0, count > 0 ? count : 1, scale, color, background);
}
${nameHelper}
// Matches tftBarFill(): the driver compares this integer rather than the float
// behind it, because a progress value moves every frame and the drawn bar
// does not.
${barHelpers}

// A wire's float as a whole number, safely.
//
// Casting a NaN or an infinity to an integer type is undefined behaviour, and
// these values come off a graph edge: an unwired port, a division that went
// wrong upstream, or a count that has not arrived yet. The browser helpers
// return 0 for the same input, so this is parity as well as safety.
${wholeHelper}

${timeHelper}

/**
 * Draw the LEDs' composition canvas into a box on the panel, by nearest LED:
 * panel pixel (px, py) shows LED (px * srcW / w, py * srcH / h), packed as
 * RGB565 the way rgb565() packs it in the preview (drawTransportPicture). One
 * row at a time through a small line buffer, so the panel needs no frame
 * buffer and the bus takes each row as a single burst.
 */
${pictureHelper}
`
}

/** What a `TransportDisplay` node hands the generator. */
export interface TftDisplayEmit {
  id: string
  controller: TftController
  /** How the panel is bolted down; the geometry is resolved against it. */
  rotation: TftRotation
  layout: TransportDisplayLayout
  csPin: number
  dcPin: number
  resetPin: number
  sckPin: number
  mosiPin: number
  /**
   * An 8-bit parallel panel's own lines, least-significant data bit first.
   *
   * Absent means SPI, which is what every caller that predates the second
   * transport hands over and what `_tftBegin` defaults to. Present, the eight
   * data lines and the write/read strobes replace the clock and data-out
   * above - a parallel panel has neither.
   */
  parallel?: { dataPins: readonly number[]; wrPin: number; rdPin: number }
  /** 255 when the module ties its backlight high and there is nothing to drive. */
  backlightPin: number
  powerMonitor?: { volts: string; amps: string; watts: string }
  enabledExpr: string
  /** C++ true while a source arriving over a board link is absent: the layout gives way to the waiting screen. */
  waitingExpr?: string
  /** Clock: the wired RTCInput's `_RtcDateTimeValue`, or null when unresolved. */
  dateTimeExpr: string | null
  /** Now Playing. Text expressions are `const char *`; the rest are numeric. */
  titleExpr: string | null
  artistExpr: string | null
  patternNameExpr: string | null
  elapsedExpr: string
  durationExpr: string
  progressExpr: string
  playingExpr: string
  volumeExpr: string
  /** Show Status. */
  patternIndexExpr: string
  patternCountExpr: string
  /**
   * Show Status only: the emitted pattern-name table this panel reads, when
   * the sketch has one.
   *
   * A name is not a picture, so this is independent of the thumbnail table an
   * OLED browser needs — a TFT-only show reported blanks for as long as the
   * two were emitted together.
   */
  patternNames?: { tableStem: string; selVar: string }
  /**
   * LED Status: what the wired fixture is, and what it is doing.
   *
   * The first three are settled at generation time — a fixture's name, form
   * and LED count cannot change on the device — so only the two that a wire
   * can move are expressions. Absent when no LED output is wired, which draws
   * the layout's own blank rather than inventing a fixture.
   */
  ledStatus?: {
    name: string
    formLabel: string
    ledCount: number
    /** C++ bool: the effective blackout, after every factor. */
    enabledExpr: string
    /** C++ float 0-1: the effective level, after every factor. */
    brightnessExpr: string
  }
  /** Whether Diagnostics can read a live XPT2046 point. */
  diagnosticTouch?: boolean
  /**
   * Now Playing and Show Status: the LEDs' composition canvas this panel
   * pictures, when the sketch has one — the array expression and its size.
   *
   * Absent, Now Playing draws its empty frame instead, rather than a black
   * square indistinguishable from LEDs that are black, and Show Status draws
   * its text-only layout with no streamer emitted at all.
   */
  picture?: { pixels: string; width: number; height: number }
}

export function tftDisplayGlobalCpp(display: TftDisplayEmit): string {
  // The enable latch is file scope rather than a loop local because touch
  // sampling reads it, and touch is sampled before this panel's own loop lines
  // run. Reading last pass's value on the frame Enabled changes is the cost;
  // the alternative is evaluating a graph expression twice per pass in two
  // places, which is how the two would come to disagree.
  return [
    ...(display.layout === 'Power Monitor' ? [DTOSTRF_INCLUDE_CPP] : []),
    `static TftPanel _tft_${display.id};`,
    `static bool _tftOn_${display.id} = true;`,
    // When the picture was last streamed, so it moves at its own pace.
    ...(display.picture ? [`static uint32_t _tftPictureMs_${display.id} = 0;`] : []),
    ...(tftWaitsAtRunTime(display) ? [
      // Starts absent: a linked sender has not been heard at boot, and
      // `_tftBegin` has just filled the glass, so the first pass need not
      // clear it again (a quarter of a second on a parallel panel).
      `static bool _tftWasAbsent_${display.id} = true, _tftClear_${display.id} = false;`,
    ] : []),
  ].join('\n')
}

export function tftDisplaySetupCpp(display: TftDisplayEmit): string[] {
  const size = tftRotatedSize(display.controller, display.rotation)
  const origin = tftWindowOrigin(display.controller, display.rotation)
  const madctl = tftMadctl(display.controller, display.rotation)
  const geometry = `${size.width}, ${size.height}, ${origin.col}, ${origin.row}, `
    + `0x${madctl.toString(16).padStart(2, '0')}, ${display.controller.invert}, TFT_C_BG`
  // The controller's own power-on registers, as a byte stream `_tftBegin`
  // walks. Emitted per panel because two panels in one sketch can be different
  // silicon wanting different sequences.
  const init = tftInitStreamCpp(`_tftInit_${display.id}`, display.controller.id)
  if (!display.parallel) {
    return [
      ...init.lines,
      `  _tftBegin(_tft_${display.id}, ${display.csPin}, ${display.dcPin}, ${display.resetPin}, `
        + `${display.sckPin}, ${display.mosiPin}, ${display.backlightPin}, ${geometry}, `
        + `nullptr, 255, 255, ${init.name}, sizeof(${init.name}));`,
    ]
  }
  // The data lines are handed over as an array because `_tftBegin` decides the
  // transport from whether it got one. SCK and MOSI are passed as NO_PIN: a
  // parallel panel has neither, and naming a real GPIO there would claim a pad
  // nothing drives.
  const lines = display.parallel.dataPins.join(', ')
  return [
    ...init.lines,
    `  static const uint8_t _tftData_${display.id}[8] = { ${lines} };`,
    `  _tftBegin(_tft_${display.id}, ${display.csPin}, ${display.dcPin}, ${display.resetPin}, `
      + `255, 255, ${display.backlightPin}, ${geometry}, `
      + `_tftData_${display.id}, ${display.parallel.wrPin}, ${display.parallel.rdPin}, `
      + `${init.name}, sizeof(${init.name}));`,
  ]
}

/**
 * A field that holds a name: `_tftName` keeps its own cache slot and repaints
 * when the name changes, on a full repaint, or when a long name moves on.
 */
function nameLines(
  display: TftDisplayEmit, name: string, slot: number, field: TftField, text: string, color: string,
): string[] {
  const id = display.id
  return [
    `      const char *_tft${name}_${id} = ${text};`,
    `      _tftName(_tft_${id}, ${slot}, ${fieldArgs(field)}, _tft${name}_${id}, ${color}, TFT_C_BG, _tftFull_${id});`,
  ]
}

/** The wired LED output's name, cut where the preview cuts it. */
const fixtureName = (display: TftDisplayEmit): string => displayString(display.ledStatus?.name ?? '')

/**
 * Whether LED Status has to scroll its fixture's name. The name is settled
 * when the sketch is generated, so one that fits brings no scrolling with it.
 */
function ledStatusNameScrolls(display: TftDisplayEmit): boolean {
  const size = tftRotatedSize(display.controller, display.rotation)
  const field = ledStatusGeometry(size.width, size.height, display.controller.round).name
  return [...fixtureName(display)].length > tftTextCapacity(field.w, field.scale)
}

/** A field's coordinates, exactly as the shared geometry resolved them. */
function fieldArgs(field: TftField): string {
  return `${field.x}, ${field.y}, ${field.w}, ${field.h}, ${field.scale}, ${ALIGN_CPP[field.align]}`
}

function rectArgs(rect: TftRect): string {
  return `${rect.x}, ${rect.y}, ${rect.w}, ${rect.h}`
}

/** The inside of a 1-pixel outline. */
function insideOutline(rect: TftRect): TftRect {
  return { x: rect.x + 1, y: rect.y + 1, w: Math.max(0, rect.w - 2), h: Math.max(0, rect.h - 2) }
}

/**
 * The LEDs' picture: its frame on a full repaint, then the canvas streamed
 * into the box `transportPictureBox` gives the preview, every
 * TRANSPORT_PICTURE_INTERVAL_MS. Shared by Now Playing and Show Status so the
 * two cannot place or pace it differently.
 */
function pictureLines(
  display: TftDisplayEmit, picture: NonNullable<TftDisplayEmit['picture']>, frame: TftRect,
): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const box = transportPictureBox(picture.width, picture.height, frame)
  // What _tftPicture actually covers: it streams at most TRANSPORT_PICTURE_W columns.
  const drawn = { ...box, w: Math.min(box.w, TRANSPORT_PICTURE_W) }
  return [
    // The outline, then the ground around the picture: never under it, or the
    // picture blanks for a moment on every full repaint.
    `      if (_tftFull_${id}) {`,
    `        _tftRect(${p}, ${rectArgs(frame)}, TFT_C_FRAME);`,
    `        _tftFillAround(${p}, ${rectArgs(insideOutline(frame))}, ${rectArgs(drawn)}, TFT_C_BG);`,
    `      }`,
    `      if (_tftFull_${id} || (uint32_t)(millis() - _tftPictureMs_${id}) >= ${TRANSPORT_PICTURE_INTERVAL_MS}u) {`,
    `        _tftPictureMs_${id} = millis();`,
    `        _tftPicture(${p}, ${rectArgs(box)}, ${picture.pixels}, ${picture.width}, ${picture.height});`,
    `      }`,
  ]
}

function nowPlayingLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = nowPlayingGeometry(width, height, display.controller.round)
  const s = NOW_PLAYING_TEXT_SLOTS
  const v = NOW_PLAYING_VALUE_SLOTS
  const text = (expr: string | null) => expr ?? '""'
  const lines: string[] = []

  // The LEDs' own picture, or an empty frame where there is none to show.
  if (display.picture) {
    lines.push(...pictureLines(display, display.picture, g.picture))
  } else {
    lines.push(
      // Inside, then outline: no pixel takes a passing colour on a repaint.
      `      if (_tftFull_${id}) {`,
      `        _tftFillRect(${p}, ${rectArgs(insideOutline(g.picture))}, TFT_C_BG);`,
      `        _tftRect(${p}, ${rectArgs(g.picture)}, TFT_C_FRAME);`,
      `      }`,
    )
  }

  lines.push(
    ...nameLines(display, 'Title', s.title, g.title, text(display.titleExpr), 'TFT_C_TEXT'),
    ...nameLines(display, 'Artist', s.artist, g.artist, text(display.artistExpr), 'TFT_C_DIM'),
    ...nameLines(display, 'Pattern', s.pattern, g.pattern, text(display.patternNameExpr), 'TFT_C_ACCENT'),
  )

  lines.push(
    `      char _tftE_${id}[12]; char _tftD_${id}[12];`,
    `      _tftTime(_tftE_${id}, sizeof(_tftE_${id}), ${display.elapsedExpr});`,
    `      _tftTime(_tftD_${id}, sizeof(_tftD_${id}), ${display.durationExpr});`,
    `      if (_tftTextDirty(${p}, ${s.elapsed}, _tftE_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.elapsed)}, _tftE_${id}, TFT_C_TEXT, TFT_C_BG);`,
    `      if (_tftTextDirty(${p}, ${s.duration}, _tftD_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.duration)}, _tftD_${id}, TFT_C_DIM, TFT_C_BG);`,
  )

  lines.push(
    // The bar compares the pixels it would fill, not the float behind them.
    `      float _tftProg_${id} = ${display.progressExpr};`,
    `      if (_tftValueDirty(${p}, ${v.progress}, _tftBarFill(${g.progress.w}, _tftProg_${id})) || _tftFull_${id}) `
      + `_tftBar(${p}, ${rectArgs(g.progress)}, _tftProg_${id}, TFT_C_ACCENT, TFT_C_TRACK, TFT_C_OUTLINE);`,
  )

  lines.push(
    // A word, not a glyph: the display font has no triangle, and inventing
    // one here would be a glyph the preview does not have.
    `      const char *_tftState_${id} = (${display.playingExpr}) ? "PLAY" : "PAUSE";`,
    `      if (_tftTextDirty(${p}, ${s.state}, _tftState_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.state)}, _tftState_${id}, TFT_C_TEXT, TFT_C_BG);`,
    `      if (_tftFull_${id}) _tftField(${p}, ${fieldArgs(g.volumeLabel)}, "VOL", TFT_C_DIM, TFT_C_BG);`,
    `      float _tftVol_${id} = ${display.volumeExpr};`,
    `      if (_tftValueDirty(${p}, ${v.volume}, _tftBarFill(${g.volume.w}, _tftVol_${id})) || _tftFull_${id}) `
      + `_tftBar(${p}, ${rectArgs(g.volume)}, _tftVol_${id}, TFT_C_TEXT, TFT_C_TRACK, TFT_C_OUTLINE);`,
  )

  return lines
}

function showStatusLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = showStatusGeometry(width, height, display.controller.round)
  const s = SHOW_STATUS_TEXT_SLOTS
  const text = (expr: string | null) => expr ?? '""'
  const lines: string[] = []

  // Read out of flash into a local before the field is formatted: the reader
  // copies rather than points because PROGMEM may be a separate address space.
  const names = display.patternNames
  let patternName = display.patternNameExpr
  if (names && !patternName) {
    patternName = `_tftNameActive_${id}`
    lines.push(
      `      char ${patternName}[${DISPLAY_TEXT_BUFFER_BYTES}];`,
      `      _patName_${names.tableStem}_read(${patternName}, sizeof(${patternName}), (uint16_t)(${names.selVar}.active));`,
    )
  }

  const at = `_tftAt_${id}`
  const ordinal = `_tftOrd_${id}`
  lines.push(
    ...nameLines(display, 'Pattern', s.pattern, g.pattern, text(patternName), 'TFT_C_TEXT'),
    `      long _tftCount_${id} = _tftWhole(${display.patternCountExpr});`,
    `      char ${ordinal}[16];`,
    `      long ${at} = _tftWhole(${display.patternIndexExpr});`,
    `      if (_tftCount_${id} <= 0) {`,
    // The same refusal showStatusOrdinalText() makes: a lone 1/0 on a panel
    // is worse than being told the wire is not carrying a show.
    `        snprintf(${ordinal}, sizeof(${ordinal}), "NO PATTERNS");`,
    `      } else {`,
    `        if (${at} < 0) ${at} = 0;`,
    `        if (${at} > _tftCount_${id} - 1) ${at} = _tftCount_${id} - 1;`,
    `        snprintf(${ordinal}, sizeof(${ordinal}), "%ld/%ld", ${at} + 1, _tftCount_${id});`,
    `      }`,
    `      if (_tftTextDirty(${p}, ${s.ordinal}, ${ordinal}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.ordinal)}, ${ordinal}, TFT_C_DIM, TFT_C_BG);`,
    // The same silence showStatusStateText() keeps: the ordinal row has
    // already said NO PATTERNS, and following that with PLAYING claims a show
    // the panel has just reported it does not have.
    `      const char *_tftState_${id} = _tftCount_${id} <= 0 ? "" : "PLAYING";`,
    `      if (_tftTextDirty(${p}, ${s.status}, _tftState_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.status)}, _tftState_${id}, TFT_C_DIM, TFT_C_BG);`,
  )

  // The LEDs' picture, below the text rows. Nothing at all without one,
  // matching drawTransportShowStatus: the band keeps the background painted
  // at setup.
  if (display.picture) lines.push(...pictureLines(display, display.picture, g.picture))

  return lines
}

/**
 * LED Status: which fixture this is, and what it is actually doing.
 *
 * The device twin of `drawTransportLedStatus`, resolving the same geometry
 * function so the two cannot disagree about where a row sits. The two static
 * rows are string literals rather than runtime reads because a fixture's name
 * and shape are compile-time facts — only the state and the level move.
 *
 * `_tftLevelPct` rounds the way `ledStatusLevelText` does, through `lroundf`
 * on a value already clamped to 0-1, so a level of 0.715 reads 72 on both
 * sides rather than 71 on one of them.
 */
function ledStatusLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = ledStatusGeometry(width, height, display.controller.round)
  const s = LED_STATUS_TEXT_SLOTS
  const status = display.ledStatus
  const fixture = status ? ledStatusCountText(status.ledCount) : ''
  const lines: string[] = [
    ...(ledStatusNameScrolls(display)
      ? nameLines(display, 'Name', s.name, g.name, cppStringLiteral(fixtureName(display)), 'TFT_C_TEXT')
      : [
        `      const char *_tftName_${id} = ${cppStringLiteral(fixtureName(display))};`,
        `      if (_tftTextDirty(${p}, ${s.name}, _tftName_${id}) || _tftFull_${id}) `
          + `_tftField(${p}, ${fieldArgs(g.name)}, _tftName_${id}, TFT_C_TEXT, TFT_C_BG);`,
      ]),
    `      const char *_tftFixture_${id} = ${cppStringLiteral(fixture)};`,
    `      if (_tftTextDirty(${p}, ${s.fixture}, _tftFixture_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.fixture)}, _tftFixture_${id}, TFT_C_DIM, TFT_C_BG);`,
  ]

  // Nothing wired: the layout's at-rest reading, which is dark at zero rather
  // than a fixture invented to fill the rows.
  const enabled = status?.enabledExpr ?? 'false'
  const brightness = status?.brightnessExpr ?? '0.0f'

  lines.push(
    `      bool _tftLit_${id} = ${enabled};`,
    `      const char *_tftState_${id} = _tftLit_${id} ? "ON" : "BLACKOUT";`,
    `      if (_tftTextDirty(${p}, ${s.state}, _tftState_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.state)}, _tftState_${id}, `
      + `_tftLit_${id} ? TFT_C_ON : TFT_C_OFF, TFT_C_BG);`,
    // Drawn while dark too, matching the browser: it is the level the fixture
    // returns to, and blanking it would make a blackout look like a fault.
    `      char _tftLevel_${id}[8];`,
    `      snprintf(_tftLevel_${id}, sizeof(_tftLevel_${id}), "%ld%%", `
      + `(long)lroundf(constrain((float)(${brightness}), 0.0f, 1.0f) * 100.0f));`,
    `      if (_tftTextDirty(${p}, ${s.level}, _tftLevel_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.level)}, _tftLevel_${id}, `
      + `_tftLit_${id} ? TFT_C_TEXT : TFT_C_DIM, TFT_C_BG);`,
  )

  return lines
}

function fixedTransportLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = fixedTransportGeometry(width, height, display.controller.round)
  const s = FIXED_TRANSPORT_TEXT_SLOTS
  const v = FIXED_TRANSPORT_VALUE_SLOTS
  const text = (expr: string | null) => expr ?? '""'
  const button = (
    name: string,
    geometry: typeof g.previous,
    labelExpr: string,
    activeExpr = 'false',
    condition = `_tftFull_${id}`,
  ) => [
    `      if (${condition}) {`,
    `        bool _tftActive_${name}_${id} = ${activeExpr};`,
    // Outline, then the face around the label, then the label: each pixel is
    // written once, so the label does not blank on a repaint.
    `        _tftRect(${p}, ${rectArgs(geometry.rect)}, _tftActive_${name}_${id} ? TFT_C_TEXT : TFT_C_OUTLINE);`,
    `        _tftFillAround(${p}, ${rectArgs(insideOutline(geometry.rect))}, ${rectArgs(geometry.label)}, `
      + `_tftActive_${name}_${id} ? TFT_C_ACCENT : TFT_C_TRACK);`,
    `        _tftField(${p}, ${fieldArgs(geometry.label)}, ${labelExpr}, `
      + `_tftActive_${name}_${id} ? TFT_C_BG : TFT_C_TEXT, _tftActive_${name}_${id} ? TFT_C_ACCENT : TFT_C_TRACK);`,
    `      }`,
  ]
  const lines = [
    ...nameLines(display, 'Title', s.title, g.title, text(display.titleExpr), 'TFT_C_TEXT'),
    ...nameLines(display, 'Pattern', s.pattern, g.pattern, text(display.patternNameExpr), 'TFT_C_ACCENT'),
    ...button('prev', g.previous, '"PREV"'),
    ...button('next', g.next, '"NEXT"'),
    `      bool _tftPlaying_${id} = ${display.playingExpr};`,
    `      const char *_tftState_${id} = _tftPlaying_${id} ? "PAUSE" : "PLAY";`,
    `      bool _tftStateDirty_${id} = _tftTextDirty(${p}, ${s.state}, _tftState_${id});`,
    ...button('play', g.playPause, `_tftState_${id}`, `_tftPlaying_${id}`, `_tftStateDirty_${id} || _tftFull_${id}`),
    `      if (_tftFull_${id}) _tftField(${p}, ${fieldArgs(g.volumeLabel)}, "VOL", TFT_C_DIM, TFT_C_BG);`,
    `      float _tftVol_${id} = ${display.volumeExpr};`,
    `      if (_tftValueDirty(${p}, ${v.volume}, _tftBarFill(${g.volume.w}, _tftVol_${id})) || _tftFull_${id}) `
      + `_tftBar(${p}, ${rectArgs(g.volume)}, _tftVol_${id}, TFT_C_TEXT, TFT_C_TRACK, TFT_C_OUTLINE);`,
  ]
  return lines
}

/**
 * An RTC's own reading, drawn large — the colour twin of `infoDisplayCpp.ts`'s
 * Clock branch, reading the same `_RtcDateTimeValue` this panel's normal-sketch
 * caller resolves exactly as the OLED case does. Cached like every other TFT
 * field rather than repainted every frame, unlike the OLED's whole-buffer
 * flush.
 */
function clockLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = transportClockGeometry(width, height, display.controller.round)
  const s = CLOCK_TEXT_SLOTS
  const dt = display.dateTimeExpr
  return [
    `      char _tftTime_${id}[16]; char _tftDate_${id}[16];`,
    `      bool _tftClockValid_${id} = ${dt ? `${dt}.valid` : 'false'};`,
    `      if (_tftClockValid_${id}) {`,
    `        snprintf(_tftTime_${id}, sizeof(_tftTime_${id}), "%02d:%02d:%02d", `
      + `${dt ? `(int)${dt}.hour` : 0}, ${dt ? `(int)${dt}.minute` : 0}, ${dt ? `(int)${dt}.second` : 0});`,
    `        snprintf(_tftDate_${id}, sizeof(_tftDate_${id}), "%04d-%02d-%02d", `
      + `${dt ? `(int)${dt}.year` : 0}, ${dt ? `(int)${dt}.month` : 1}, ${dt ? `(int)${dt}.day` : 1});`,
    `      } else {`,
    `        snprintf(_tftTime_${id}, sizeof(_tftTime_${id}), "--:--:--");`,
    `        _tftDate_${id}[0] = 0;`,
    `      }`,
    `      if (_tftTextDirty(${p}, ${s.time}, _tftTime_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.time)}, _tftTime_${id}, TFT_C_TEXT, TFT_C_BG);`,
    `      if (_tftTextDirty(${p}, ${s.date}, _tftDate_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.date)}, _tftDate_${id}, TFT_C_DIM, TFT_C_BG);`,
    `      bool _tftClockSynced_${id} = ${dt ? `(${dt}.synced && !${dt}.stale)` : 'false'};`,
    `      const char *_tftClockStatus_${id} = !_tftClockValid_${id} ? "NO CLOCK" : `
      + `(_tftClockSynced_${id} ? "SYNCED" : "NOT SYNCED");`,
    `      if (_tftTextDirty(${p}, ${s.status}, _tftClockStatus_${id}) || _tftFull_${id}) `
      + `_tftField(${p}, ${fieldArgs(g.status)}, _tftClockStatus_${id}, `
      + `!_tftClockValid_${id} ? TFT_C_OFF : (_tftClockSynced_${id} ? TFT_C_ON : TFT_C_ACCENT), TFT_C_BG);`,
  ]
}

/**
 * Nothing is plugged in, and the panel says so.
 *
 * Both rows are fixed text, so they are painted on a full repaint only — the
 * dirty cache exists for readings that change, and these never do. Without
 * this the layout fell through to Now Playing and a device drew an empty
 * transport where the preview drew a message, which is exactly the kind of
 * disagreement the shared geometry exists to prevent.
 */
function waitingLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = transportWaitingGeometry(width, height, display.controller.round)
  const lines = [
    `      if (_tftFull_${id}) _tftField(${p}, ${fieldArgs(g.message)}, `
      + `${cppStringLiteral(DISPLAY_WAITING_TEXT)}, TFT_C_TEXT, TFT_C_BG);`,
  ]
  if (g.hint) {
    lines.push(
      `      if (_tftFull_${id}) _tftField(${p}, ${fieldArgs(g.hint)}, `
        + `${cppStringLiteral(tftWaitsAtRunTime(display) ? DISPLAY_LINK_LOST_HINT : DISPLAY_WAITING_HINT)}, TFT_C_DIM, TFT_C_BG);`,
    )
  }
  return lines
}

function diagnosticsLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  const id = display.id
  const g = diagnosticsGeometry(width, height, display.controller.round)
  const colors = ['0xf800', '0x07e0', '0x031f', '0xffff']
  const lines = [
    `      if (_tftFull_${id}) {`,
    `        _tftField(${p}, ${fieldArgs(g.title)}, "DISPLAY TEST", TFT_C_TEXT, TFT_C_BG);`,
    ...g.swatches.flatMap((rect, i) => [
      `        _tftFillRect(${p}, ${rectArgs(rect)}, ${colors[i]});`,
      `        _tftRect(${p}, ${rectArgs(rect)}, TFT_C_OUTLINE);`,
    ]),
    `        _tftField(${p}, ${fieldArgs(g.panel)}, "${width} X ${height}", TFT_C_DIM, TFT_C_BG);`,
    `      }`,
  ]
  if (display.diagnosticTouch) {
    lines.push(
      `      const char *_tftTouch_${id} = _touchDown_${id} ? "TOUCH DOWN" : "TOUCH READY";`,
      `      if (_tftTextDirty(${p}, 0, _tftTouch_${id}) || _tftFull_${id}) _tftField(${p}, ${fieldArgs(g.touch)}, _tftTouch_${id}, _touchDown_${id} ? TFT_C_ON : TFT_C_ACCENT, TFT_C_BG);`,
      `      char _tftXY_${id}[24];`,
      `      if (_touchDown_${id}) snprintf(_tftXY_${id}, sizeof(_tftXY_${id}), "X %d  Y %d", _touchX_${id}, _touchY_${id});`,
      `      else snprintf(_tftXY_${id}, sizeof(_tftXY_${id}), "PRESS THE PANEL");`,
      `      if (_tftTextDirty(${p}, 1, _tftXY_${id}) || _tftFull_${id}) _tftField(${p}, ${fieldArgs(g.coordinates)}, _tftXY_${id}, TFT_C_TEXT, TFT_C_BG);`,
      `      char _tftRaw_${id}[24];`,
      `      if (_touchDown_${id}) snprintf(_tftRaw_${id}, sizeof(_tftRaw_${id}), "RAW %u  %u", _touchRawX_${id}, _touchRawY_${id});`,
      `      else snprintf(_tftRaw_${id}, sizeof(_tftRaw_${id}), "RAW --  --");`,
      `      if (_tftTextDirty(${p}, 2, _tftRaw_${id}) || _tftFull_${id}) _tftField(${p}, ${fieldArgs(g.rawCoordinates)}, _tftRaw_${id}, TFT_C_DIM, TFT_C_BG);`,
    )
  } else {
    lines.push(
      `      if (_tftFull_${id}) {`,
      `        _tftField(${p}, ${fieldArgs(g.touch)}, "NO TOUCH", TFT_C_ACCENT, TFT_C_BG);`,
      `        _tftField(${p}, ${fieldArgs(g.coordinates)}, "PRESS THE PANEL", TFT_C_TEXT, TFT_C_BG);`,
      `        _tftField(${p}, ${fieldArgs(g.rawCoordinates)}, "NO RAW INPUT", TFT_C_DIM, TFT_C_BG);`,
      `      }`,
    )
  }
  return lines
}

/**
 * Per-frame layout and repaint.
 *
 * Every coordinate comes from the shared geometry, resolved for this panel's
 * mounted size, rather than being written out again — which is the only reason
 * the panel and its preview can be claimed to match.
 *
 * A disabled panel drops its backlight and is left alone. It is deliberately
 * not cleared: the fields still hold what they were showing, so switching it
 * back on repaints only what changed while it was dark rather than redrawing
 * the whole screen.
 */
export function tftDisplayLoopCpp(display: TftDisplayEmit): string[] {
  const id = display.id
  const size = tftRotatedSize(display.controller, display.rotation)
  const body = display.layout === 'Power Monitor'
    ? powerMonitorLoop(display, size.width, size.height)
    : display.layout === 'Waiting'
    ? waitingLoop(display, size.width, size.height)
    : display.layout === 'Clock'
    ? clockLoop(display, size.width, size.height)
    : display.layout === 'Diagnostics'
    ? diagnosticsLoop(display, size.width, size.height)
    : display.layout === 'Show Status'
      ? showStatusLoop(display, size.width, size.height)
    : display.layout === 'LED Status'
      ? ledStatusLoop(display, size.width, size.height)
    : display.layout === 'Fixed Transport'
      ? fixedTransportLoop(display, size.width, size.height)
      : nowPlayingLoop(display, size.width, size.height)

  if (tftWaitsAtRunTime(display)) {
    // A signal over a board link can go absent and come back. Either change
    // clears the glass and repaints whole, so neither screen's rows are left
    // behind under the other's.
    const p = `_tft_${id}`
    return [
      `  { // Transport Display`,
      `    _tftOn_${id} = ${display.enabledExpr};`,
      `    _tftBacklight(${p}, _tftOn_${id});`,
      `    bool _tftAbsent_${id} = ${display.waitingExpr};`,
      `    if (_tftAbsent_${id} != _tftWasAbsent_${id}) { _tftWasAbsent_${id} = _tftAbsent_${id}; ${p}.painted = false; _tftClear_${id} = true; }`,
      `    bool _tftFull_${id} = false;`,
      `    if (_tftOn_${id} && _tftPaint(${p}, _tftFull_${id})) {`,
      `      if (_tftClear_${id}) { _tftClear_${id} = false; _tftFillRect(${p}, 0, 0, ${size.width}, ${size.height}, TFT_C_BG); }`,
      `      if (_tftAbsent_${id}) {`,
      ...waitingLoop(display, size.width, size.height).map((line) => `  ${line}`),
      `      } else {`,
      ...body.map((line) => `  ${line}`),
      `      }`,
      `    }`,
      `  }`,
    ]
  }
  return [
    `  { // Transport Display`,
    `    _tftOn_${id} = ${display.enabledExpr};`,
    `    _tftBacklight(_tft_${id}, _tftOn_${id});`,
    `    bool _tftFull_${id} = false;`,
    `    if (_tftOn_${id} && _tftPaint(_tft_${id}, _tftFull_${id})) {`,
    ...body,
    `    }`,
    `  }`,
  ]
}

/** A layout whose source can go absent while the sketch runs (a board link). */
function tftWaitsAtRunTime(display: TftDisplayEmit): boolean {
  return Boolean(display.waitingExpr) && display.layout !== 'Waiting' && display.layout !== 'Diagnostics'
}

function powerMonitorLoop(display: TftDisplayEmit, width: number, height: number): string[] {
  const p = `_tft_${display.id}`
  return transportPowerGeometry(width, height, display.controller.round).flatMap((g, i) => {
    const value = display.powerMonitor?.[POWER_MONITOR_FIELDS[i]] ?? 'NAN'
    return [
      `      char _powerText_${display.id}_${i}[40];`,
      `      dtostrf((double)(${value}), 0, 2, _powerText_${display.id}_${i});`,
      `      strcat(_powerText_${display.id}_${i}, " ${POWER_MONITOR_UNITS[i]}");`,
      `      if (_tftTextDirty(${p}, ${i}, _powerText_${display.id}_${i}) || _tftFull_${display.id}) _tftField(${p}, ${fieldArgs(g)}, _powerText_${display.id}_${i}, TFT_C_TEXT, TFT_C_BG);`,
    ]
  })
}
