// Baked pattern thumbnails, and the pattern names beside them, in flash.
//
// The bake happens in the browser (see utils/bakePatternThumbnails.ts); this
// only writes the finished bytes out. There is deliberately no dithering here
// — a second implementation would not be parity, it would be the bug, because
// the preview and the panel are supposed to be showing the *same* bytes rather
// than two renderings that agree.
//
// Names are emitted separately from pictures, and that separation is the
// point. A name evaluates nothing, so it needs no trust decision and no flash
// budget; a picture needs both. While they travelled in one table, a Show
// Status panel with no OLED beside it had no names at all, and a collection
// too large to picture lost its names along with its thumbnails.
//
// PROGMEM and pgm_read_byte throughout. On an ESP32 that is a no-op, since
// .rodata is already memory-mapped flash, but a thumbnail table is exactly the
// kind of thing that would otherwise be copied into RAM on a board where it
// isn't, and RAM here belongs to the LED buffers and the audio decoder.

import {
  THUMBNAIL_W, THUMBNAIL_H, THUMBNAIL_BYTES, type PatternThumbnail,
} from '../../state/patterns/patternThumbnail'
import { cppStringLiteral, DISPLAY_TEXT_BUFFER_BYTES } from '../../state/displays/displayText'
import { patternNameText } from '../../state/patterns/patternSelection'

/**
 * Identifier-safe stem so several collections cannot collide in one sketch.
 *
 * Each character outside `[A-Za-z0-9_]` becomes its code point in hex, so
 * `a-b` (`a_2db`) and `a_b` stay distinct: folding every stray character to
 * `_` gave both the same `#define`s and symbols. An id that is already an
 * identifier passes through unchanged, which the panels that call
 * `_patName_<stem>_read` with the stem they were handed rely on.
 */
function stem(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, (c) => {
    const code = c.codePointAt(0) ?? 0
    return code <= 0xff ? `_${code.toString(16).padStart(2, '0')}` : `_u${code.toString(16).padStart(4, '0')}`
  })
}

function byteRows(data: Uint8Array, perRow = 16): string[] {
  const rows: string[] = []
  for (let i = 0; i < data.length; i += perRow) {
    const row = Array.from(data.slice(i, i + perRow))
      .map((byte) => `0x${byte.toString(16).padStart(2, '0')}`)
      .join(', ')
    rows.push(`    ${row},`)
  }
  return rows
}

/**
 * The pattern names of one collection, and the reader that copies one out.
 *
 * Emitted for any panel that names a pattern — an OLED Pattern Browser, a TFT
 * Show Status — whether or not that sketch has any thumbnails in it.
 */
export function patternNameTableCpp(id: string, names: readonly string[]): string {
  const s = stem(id)
  const count = names.length

  return `// ── Pattern names (${s}) ────────────────────────────────────────────────────
#define PATTERN_NAME_COUNT_${s}  ${count}
${count === 0 ? `// Nothing named. The reader still exists and answers emptily, because the
// layout that calls it is emitted either way — a panel calling a function that
// was never written is a build failure rather than the blank field it should be.
static void _patName_${s}_read(char *dst, size_t dstSize, uint16_t index) {
  (void)index;
  if (dstSize) dst[0] = 0;
}` : `${names.map((name, i) =>
  `static const char _patName_${s}_${i}[] PROGMEM = ${cppStringLiteral(patternNameText(name))};`).join('\n')}
static const char *const _patNames_${s}[PATTERN_NAME_COUNT_${s}] PROGMEM = {
${names.map((_, i) => `  _patName_${s}_${i},`).join('\n')}
};

// Copied out rather than pointed at: the name is a PROGMEM string, and on a
// board where that is a separate address space reading it directly returns
// whatever happens to sit at the same RAM offset.
static void _patName_${s}_read(char *dst, size_t dstSize, uint16_t index) {
  if (index >= PATTERN_NAME_COUNT_${s} || dstSize == 0) { if (dstSize) dst[0] = 0; return; }
  strncpy_P(dst, (const char *)pgm_read_ptr(&_patNames_${s}[index]), dstSize - 1);
  dst[dstSize - 1] = 0;
}`}
`
}

/**
 * The same name, as an expression rather than into a caller's buffer.
 *
 * The fixed layouts declare a local buffer and read into it, because they are
 * already emitting a block of statements. A bound widget is handed to
 * `_cdSetText` as one expression with nowhere to put a declaration, so this
 * wraps the reader in the smallest thing that returns a pointer.
 *
 * One shared buffer is safe because `_cdSetText` copies what it is given
 * before the next publish line runs: two widgets naming two patterns each read
 * their own value in turn rather than both seeing the last one. Emitted only
 * when something calls it, so a build with no bound name pays neither the
 * buffer nor an unused-function warning.
 */
export function patternNameStringCpp(id: string): string {
  const s = stem(id)
  return `static char _patNameStr_${s}_buf[${DISPLAY_TEXT_BUFFER_BYTES}];
static const char *_patNameStr_${s}(uint16_t index) {
  _patName_${s}_read(_patNameStr_${s}_buf, sizeof(_patNameStr_${s}_buf), index);
  return _patNameStr_${s}_buf;
}
`
}

/**
 * The picture table for one collection: geometry, bytes and the byte reader.
 *
 * Emitted once per Pattern Browser rather than once per sketch, because two
 * browsers could be showing different collections and a shared table would
 * quietly make the second one draw the first one's pictures.
 */
export function patternThumbnailTableCpp(id: string, thumbnails: readonly PatternThumbnail[]): string {
  const s = stem(id)
  const count = thumbnails.length

  return `// ── Pattern thumbnails (${s}) ───────────────────────────────────────────────
// Baked in the browser at export and blitted verbatim; see
// state/patterns/patternThumbnail.ts for why the dither does not live on this side.
#define THUMB_W_${s}      ${THUMBNAIL_W}
#define THUMB_H_${s}      ${THUMBNAIL_H}
#define THUMB_BYTES_${s}  ${THUMBNAIL_BYTES}
#define THUMB_COUNT_${s}  ${count}
${count === 0 ? `// Nothing baked. The reader still exists and answers emptily, because the
// layout that calls it is emitted either way — a table that defines only its
// sizes leaves the panel calling a function that was never written, which is a
// build failure rather than the blank screen it should be.
static uint8_t _thumbByte_${s}(uint16_t index, uint16_t offset) {
  (void)index; (void)offset;
  return 0;
}` : `
static const uint8_t _thumbData_${s}[THUMB_COUNT_${s}][THUMB_BYTES_${s}] PROGMEM = {
${thumbnails.map((thumbnail) => `  {\n${byteRows(thumbnail.data).join('\n')}\n  },`).join('\n')}
};

// One page-major column byte, the same packing OledSurface uses, so the blit
// below is a copy rather than a transpose.
static uint8_t _thumbByte_${s}(uint16_t index, uint16_t offset) {
  if (index >= THUMB_COUNT_${s} || offset >= THUMB_BYTES_${s}) return 0;
  return pgm_read_byte(&_thumbData_${s}[index][offset]);
}`}
`
}

/** Draw helper, emitted once per sketch however many browsers there are. */
export const THUMBNAIL_DRAW_CPP = `// ── Thumbnail blit ──────────────────────────────────────────────────────────
// A whole number of pages tall and landed on a page boundary, so each column
// is one store instead of eight read-modify-writes. That is the reason a
// thumbnail is 32 tall rather than 30.
static void _oledThumb(OledPanel &p, int x, int y, uint16_t width, uint16_t height,
                       uint8_t (*readByte)(uint16_t, uint16_t), uint16_t index) {
  for (uint16_t sy = 0; sy < height; sy++) {
    uint16_t base = (sy / 8) * width;
    uint8_t bit = (uint8_t)(1 << (sy % 8));
    for (uint16_t sx = 0; sx < width; sx++) {
      if (readByte(index, (uint16_t)(base + sx)) & bit) _oledPixel(p, x + sx, y + sy);
    }
  }
}

// An empty frame, so a pattern whose thumbnail did not bake reads as a missing
// picture rather than as one of the several patterns that legitimately render
// black.
static void _oledThumbMissing(OledPanel &p, int x, int y, uint16_t width, uint16_t height) {
  _oledRect(p, x, y, (int)width, (int)height);
}
`
