import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { tftDisplayHelpersCpp, type TftDisplayHelperProfile } from '../displays/tftDisplayCpp'
import {
  customDisplayPanelGlobalCpp, customDisplayPanelHelpersCpp, type CustomDisplayPanelEmit,
} from '../displays/customDisplayPanelCpp'
import {
  createTftSurface, drawTftField, drawTftNameField, drawTftRect, drawTftText, fillTftRect, fitTftText,
  tftFieldTextX, tftScrollWindow, tftTextCapacity,
  type TftAlign, type TftField, type TftSurface,
} from '../../state/displays/tftSurface'
import { coerceGlyphs } from '../../state/displays/displayText'
import { DISPLAY_FONT } from '../../state/displays/displayFont'
import { TFT_CONTROLLERS } from '../../state/displays/__tests__/tftFixtures'

/*
 * The colour panel drivers' block writes, run on the PC against an emulated
 * controller and compared with the preview.
 *
 * Text used to go out as one fill per lit font pixel and every fill a byte per
 * SPI transfer; a field is now one window and its whole cell in blocks, and
 * the LVGL flush reorders its band in place and sends it in one block. What
 * the glass shows must not change, so the emitted C++ is compiled with a mock
 * bus that decodes CASET, RASET and RAMWR into a frame, the same fields are
 * drawn in the preview, and the two frames must be identical. The old
 * ink-only rule is drawn as well, to show these fields read the same either
 * way. The fields are then repainted unchanged, and no write may change a
 * pixel on the way: that is the flicker an erase-then-draw repaint showed.
 * Needs a host g++ (WSL's on Windows) and skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const W = 160
const H = 120
const CS = 10
const DC = 11
const WR = 12
const DATA = [20, 21, 22, 23, 24, 25, 26, 27]
const GROUND = 0x0000
const CELL = 0x39e7

interface FieldCase { field: TftField; text: string; color: number; background: number; name?: boolean }
const field = (x: number, y: number, w: number, h: number, scale: number, align: TftAlign): TftField =>
  ({ x, y, w, h, scale, align })

/** Fields chosen for their edges: alignment, an ellipsis, both panel edges,
 * lower case and letters of more than one byte, and a name that scrolls. */
const FIELDS: FieldCase[] = [
  { field: field(52, 2, 100, 16, 2, 'left'), text: 'Hello 12', color: 0xffff, background: CELL },
  { field: field(0, 20, 160, 24, 3, 'center'), text: 'WAIT', color: 0xfd20, background: GROUND },
  { field: field(10, 46, 70, 16, 2, 'right'), text: 'TRUNCATED TEXT', color: 0x8410, background: CELL },
  { field: field(120, 110, 60, 16, 2, 'left'), text: 'EDGE', color: 0xffff, background: CELL },
  { field: field(-4, -5, 50, 16, 2, 'left'), text: 'NEG', color: 0x07e0, background: CELL },
  { field: field(90, 64, 70, 8, 1, 'left'), text: 'abé~ж', color: 0xf800, background: CELL },
  { field: field(0, 76, 150, 16, 2, 'left'), text: 'À VERY LONG жук NAME', color: 0xffff, background: CELL, name: true },
]
const FILL = { x: 100, y: 94, w: 70, h: 40, color: 0x1234 }
/** A Fixed Transport style button: outline, face, and its label as a field. */
const BUTTON = {
  rect: { x: 4, y: 94, w: 60, h: 22 }, outline: 0xffff, face: 0x4208,
  label: { field: field(8, 97, 52, 16, 2, 'center'), text: 'PREV', color: 0xffff },
}

const ALIGN = { left: 'TFT_ALIGN_LEFT', center: 'TFT_ALIGN_CENTER', right: 'TFT_ALIGN_RIGHT' } as const
const hex = (value: number) => `0x${value.toString(16)}`

function previewFrame(inkOnly: boolean): number[] {
  const surface: TftSurface = createTftSurface(W, H)
  fillTftRect(surface, 0, 0, W, H, GROUND)
  for (const c of FIELDS) {
    if (!inkOnly) {
      if (c.name) drawTftNameField(surface, c.field, c.text, c.color, c.background, 0)
      else drawTftField(surface, c.field, c.text, c.color, c.background)
      continue
    }
    // The rule the driver had before: erase the cell, then a fill per lit pixel.
    fillTftRect(surface, c.field.x, c.field.y, c.field.w, c.field.h, c.background)
    const folded = coerceGlyphs(c.text, DISPLAY_FONT)
    const capacity = tftTextCapacity(c.field.w, c.field.scale)
    const shown = c.name && folded.length > capacity
      ? tftScrollWindow(folded, capacity, 0)
      : fitTftText(c.text, c.field.w, c.field.scale)
    drawTftText(surface, tftFieldTextX(c.field, shown), c.field.y, shown, c.color, c.field.scale)
  }
  const { rect, label } = BUTTON
  drawTftRect(surface, rect.x, rect.y, rect.w, rect.h, BUTTON.outline)
  fillTftRect(surface, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, BUTTON.face)
  drawTftField(surface, label.field, label.text, label.color, BUTTON.face)
  fillTftRect(surface, FILL.x, FILL.y, FILL.w, FILL.h, FILL.color)
  return Array.from(surface.data)
}

const PROFILE = (parallel: boolean): TftDisplayHelperProfile => ({
  textSlots: 2, valueSlots: 0, scrollSlots: 1, spi: !parallel, parallel,
  rect: true, around: true, bar: false, whole: false, time: false, picture: true,
})

function panelEmit(parallel: boolean): CustomDisplayPanelEmit {
  return {
    id: 'cd', controller: TFT_CONTROLLERS.ST7789V, rotation: '0',
    csPin: CS, dcPin: DC, resetPin: 255, sckPin: 18, mosiPin: 23, backlightPin: 255,
    ...(parallel ? { parallel: { dataPins: DATA, wrPin: WR, rdPin: 13 } } : {}),
  }
}

function program(parallel: boolean): string {
  const emit = panelEmit(parallel)
  const draw = FIELDS.map((c, slot) => {
    const f = c.field
    return c.name
      ? `  _tftName(p, 0, ${f.x}, ${f.y}, ${f.w}, ${f.h}, ${f.scale}, ${ALIGN[f.align]}, "${c.text}", ${hex(c.color)}, ${hex(c.background)}, true);`
      : `  _tftField(p, ${f.x}, ${f.y}, ${f.w}, ${f.h}, ${f.scale}, ${ALIGN[f.align]}, "${c.text}", ${hex(c.color)}, ${hex(c.background)}); // ${slot}`
  }).join('\n')
  const { rect, label } = BUTTON
  const button = [
    `  _tftRect(p, ${rect.x}, ${rect.y}, ${rect.w}, ${rect.h}, ${hex(BUTTON.outline)});`,
    `  _tftFillAround(p, ${rect.x + 1}, ${rect.y + 1}, ${rect.w - 2}, ${rect.h - 2}, `
      + `${label.field.x}, ${label.field.y}, ${label.field.w}, ${label.field.h}, ${hex(BUTTON.face)});`,
    `  _tftField(p, ${label.field.x}, ${label.field.y}, ${label.field.w}, ${label.field.h}, ${label.field.scale}, `
      + `${ALIGN[label.field.align]}, "${label.text}", ${hex(label.color)}, ${hex(BUTTON.face)});`,
  ].join('\n')
  return `#include <cstdint>
#include <cstring>
#include <cstdio>
#include <cmath>
#include <climits>
#include <cassert>
#define ESP32
#define PROGMEM
#define pgm_read_byte(p) (*(const uint8_t *)(p))
#define LOW 0
#define HIGH 1
#define OUTPUT 1
enum { MSBFIRST, SPI_MODE0 };
static uint32_t millis() { return 0; }
static void delay(uint32_t) {}
static void pinMode(uint8_t, uint8_t) {}
struct CRGB { uint8_t r, g, b; };

// The controller: column and row address set, then memory write into a frame,
// left to right and top to bottom inside the window.
static uint16_t ram[${W * H}];
static uint8_t command = 0, args[4], high = 0;
static int argument = 0, left = 0, right = 0, top = 0, bottom = 0, cx = 0, cy = 0;
static bool second = false;
static long pixelBytes = 0;
// While watching, a write that changes a pixel is counted. Repainting what is
// already on the glass must change nothing at any moment: a pixel that passes
// through another colour on the way is the flicker the panel shows.
static bool watching = false;
static long changes = 0;
static void controller(bool data, uint8_t value) {
  if (!data) {
    command = value; argument = 0;
    if (command == 0x2C) { cx = left; cy = top; second = false; }
    return;
  }
  if (command == 0x2A || command == 0x2B) {
    if (argument < 4) args[argument++] = value;
    if (argument == 4) {
      int from = (args[0] << 8) | args[1], to = (args[2] << 8) | args[3];
      if (command == 0x2A) { left = from; right = to; } else { top = from; bottom = to; }
    }
    return;
  }
  if (command != 0x2C) return;
  ++pixelBytes;
  if (!second) { high = value; second = true; return; }
  second = false;
  assert(cy <= bottom && cx >= 0 && cx < ${W} && cy >= 0 && cy < ${H});
  uint16_t pixel = (uint16_t)((high << 8) | value);
  if (watching && ram[cy * ${W} + cx] != pixel) ++changes;
  ram[cy * ${W} + cx] = pixel;
  if (++cx > right) { cx = left; ++cy; }
}

static bool csLow = false, dcHigh = false, wrLow = false;
static uint8_t bus = 0;
static const uint8_t dataPins[8] = { ${DATA.join(', ')} };
static void digitalWrite(uint8_t pin, int level) {
  if (pin == ${CS}) csLow = level == LOW;
  if (pin == ${DC}) dcHigh = level == HIGH;
  for (uint8_t b = 0; b < 8; b++) if (pin == dataPins[b]) bus = (uint8_t)((bus & ~(1 << b)) | ((level ? 1 : 0) << b));
  if (pin == ${WR}) {
    // The controller latches on the rising edge.
    if (wrLow && level == HIGH) { assert(csLow); controller(dcHigh, bus); }
    wrLow = level == LOW;
  }
}

struct SPISettings { SPISettings(uint32_t, int, int) {} };
struct MockSPI {
  bool transaction = false;
  long pixelTransfers = 0, blocks = 0;
  void begin(int, int, int, int) {}
  void end() {}
  void beginTransaction(SPISettings) { assert(!transaction); transaction = true; }
  void endTransaction() { assert(transaction); transaction = false; }
  void send(uint8_t value) { assert(transaction && csLow); controller(dcHigh, value); }
  uint8_t transfer(uint8_t value) {
    if (dcHigh && command == 0x2C) ++pixelTransfers;
    send(value);
    return 0;
  }
  void writeBytes(const uint8_t *data, uint32_t count) { ++blocks; for (uint32_t i = 0; i < count; i++) send(data[i]); }
} SPI;

struct lv_display_t {};
struct lv_area_t { int32_t x1, y1, x2, y2; };
static int flushed = 0;
static void lv_display_flush_ready(lv_display_t *) { ++flushed; }

${tftDisplayHelpersCpp(PROFILE(parallel))}
${customDisplayPanelGlobalCpp(emit)}
${customDisplayPanelHelpersCpp(emit)}

int main() {
  // The screen-design flush: a band in LVGL's host order lands on the glass
  // pixel for pixel.
  _cdPanel_cd.cs = ${CS}; _cdPanel_cd.dc = ${DC}; _cdPanel_cd.colStart = 0; _cdPanel_cd.rowStart = 0;
${parallel ? `  for (uint8_t b = 0; b < 8; b++) _cdPanel_cd.d[b] = dataPins[b];
  _cdPanel_cd.wr = ${WR};` : ''}
  digitalWrite(${WR}, HIGH);
  lv_display_t display;
  lv_area_t area = { 3, 5, 22, 9 };
  uint16_t band[20 * 5];
  for (int i = 0; i < 100; i++) band[i] = (uint16_t)(0x0101 * i + 0x1234);
  memcpy(_cdPanelBuf_cd, band, sizeof(band));
  _cdFlush_cd(&display, &area, _cdPanelBuf_cd);
  assert(flushed == 1);
  for (int y = 0; y < 5; y++) for (int x = 0; x < 20; x++) assert(ram[(5 + y) * ${W} + 3 + x] == band[y * 20 + x]);
  ${parallel ? '' : 'assert(SPI.pixelTransfers == 0 && SPI.blocks == 1);'}

  // The fixed layouts' fields.
  static TftPanel p;
  _tftBegin(p, ${CS}, ${DC}, 255, 18, 23, 255, ${W}, ${H}, 0, 0, 0, false, ${hex(GROUND)}${parallel ? `, dataPins, ${WR}, 13` : ''});
${draw}
${button}
  // The 2 s full repaint of fields that have not changed.
  watching = true;
${draw}
${button}
  watching = false;
  printf("%lx\\n", changes);
  _tftFillRect(p, ${FILL.x}, ${FILL.y}, ${FILL.w}, ${FILL.h}, ${hex(FILL.color)});
  ${parallel ? '' : 'assert(SPI.pixelTransfers == 0 && !SPI.transaction);'}
  // A change past the first 32 bytes is a change when it is on the row.
  _tftTextDirty(p, 1, "Название узора номер 1");
  assert(!_tftTextDirty(p, 1, "Название узора номер 1"));
  assert(_tftTextDirty(p, 1, "Название узора номер 2"));
  for (int i = 0; i < ${W * H}; i++) printf("%x\\n", ram[i]);
  return 0;
}
`
}

function runNative(name: string, source: string): number[] {
  const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'tft-bulk-')))
  if (!dir.startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error('Unexpected native-test directory')
  try {
    const file = path.join(dir, `${name}.cpp`)
    const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? `${name}.exe` : name)
    writeFileSync(file, source)
    const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-parameter', '-Wno-unused-variable', file, '-o', exe]
    execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
    const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : [], {
      encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    })
    return out.trim().split('\n').map((line) => parseInt(line, 16))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe.skipIf(!nativeGpp && !wslGpp)('colour panel block writes on the host', () => {
  const preview = previewFrame(false)

  it('draws these fields the same under the cell rule and the old ink-only rule', () => {
    expect(preview).toEqual(previewFrame(true))
  })

  it.each([['SPI', false], ['8-bit parallel', true]])('puts the preview\'s pixels on %s glass', (_, parallel) => {
    const [changes, ...frame] = runNative(parallel ? 'parallel' : 'spi', program(parallel))
    expect(changes, 'pixels that changed while repainting unchanged fields').toBe(0)
    expect(frame).toHaveLength(W * H)
    const wrong = frame.findIndex((value, i) => value !== preview[i])
    expect(wrong, wrong < 0 ? '' : `pixel (${wrong % W}, ${Math.floor(wrong / W)})`).toBe(-1)
  }, 120_000)
})
