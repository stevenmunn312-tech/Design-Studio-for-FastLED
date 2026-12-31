// Segment-display drivers and digit rendering, emitted into the sketch.
//
// Three controllers behind one node contract. A TM1637 is a two-wire part with
// its own start/stop framing and a raw segment byte per digit; a MAX7219 is a
// shift register clocked in 16-bit register/value frames; an HT16K33 is on the
// I2C bus and takes the same raw segment bytes as a TM1637 into its display RAM. What they share is
// everything above the wire — the digits, the rounding, the refusal to show a
// number that will not fit — so that lives in state/displays/segmentDisplay.ts and only
// the transport differs here.
//
// Both drivers are written inline rather than pulled from a library. The
// protocols are short and stable, and bundling them keeps the segment slices
// off the optional-library staging path: nothing to fetch, nothing to pin,
// nothing to fail without a network.

import {
  SEGMENT_FAULT_CODES, SEGMENT_GLYPHS, SEGMENT_CONTROLLERS, type SegmentDisplayMode,
  SEGMENT_POWER_SMOOTH_MS, SEGMENT_POWER_UPDATE_MS,
} from '../../state/displays/segmentDisplay'
import { bothCpp, type SwitchCpp } from '../cppLiterals'

const MAX_DIGITS = Math.max(...Object.values(SEGMENT_CONTROLLERS).map((c) => c.digits))

function tm1637GlyphTable(): string {
  return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
    .map((d) => `0x${SEGMENT_GLYPHS[d].toString(16).padStart(2, '0')}`)
    .join(', ')
}

const DASH = `0x${SEGMENT_GLYPHS['-'].toString(16).padStart(2, '0')}`
const BLANK = `0x${SEGMENT_GLYPHS[' '].toString(16).padStart(2, '0')}`
const E_GLYPH = `0x${SEGMENT_GLYPHS.E.toString(16).padStart(2, '0')}`

/** Convert the shared A..G bit order to MAX7219's G..A raw-segment order. */
function max7219RawGlyph(glyph: number): number {
  let raw = 0
  for (let bit = 0; bit < 7; bit++) raw |= ((glyph >> bit) & 1) << (6 - bit)
  return raw
}

const MAX_E_GLYPH = `0x${max7219RawGlyph(SEGMENT_GLYPHS.E).toString(16).padStart(2, '0')}`

/**
 * Shared struct, rendering and refresh policy for any segment module.
 *
 * `_segWrite` only touches a module when the rendered characters change or the
 * refresh deadline passes. An LED loop runs hundreds of times a second and both
 * transports are bit-banged, so rewriting every frame would spend more time
 * clocking digits than rendering the pixels they report on.
 */
/**
 * Forward declaration for the top of a sketch, above the includes' first
 * function.
 *
 * The Arduino .ino preprocessor hoists a prototype for every function it finds
 * to a point above all user type definitions, so `struct SegDisplay` — declared with
 * the helpers, far down the file — is not yet a name when the prototype for a
 * helper taking one by reference arrives. The build then fails on a line the
 * generator never wrote. The same trap already cost the FastLED declarations
 * that sit beside this one in the emitted preamble.
 */
export const SEGMENT_DISPLAY_CPP_FORWARD = 'struct SegDisplay;'

/**
 * Internal RAM one `static SegDisplay` costs the sketch.
 *
 * Beside the struct it measures, for the same reason the OLED panel's figure
 * is: `last` is one char per digit at the widest catalogued controller, and the
 * rest is six pin/mode bytes, two flags, an int and a uint32 with the padding
 * their alignment forces. Tens of bytes rather than the OLED's thousands — kept
 * anyway so "a display costs nothing" stops being the answer.
 *
 * Sized for a 32-bit target like the OLED figure beside it; an AVR's packed
 * struct and 2-byte int come out six bytes under.
 */
export const SEGMENT_DISPLAY_RAM_BYTES = (() => {
  const bytes = 6 + MAX_DIGITS          // kind, digits, clk, data, cs, brightness + last[]
  const withDecimal = align(bytes, 4) + 4        // int lastDecimal
  const withFlags = withDecimal + 2              // lastColon, written
  return align(withFlags, 4) + 4                 // uint32_t lastWriteMs
})()

function align(bytes: number, to: number): number {
  return Math.ceil(bytes / to) * to
}


/**
 * Which controllers a sketch's modules use. Each driver is emitted only for a
 * module that needs it, so a TM1637 build carries no MAX7219 code.
 */
/*
 * HT16K33 four-digit backpack. Three one-byte commands start it: oscillator
 * on (0x21), brightness (0xE0 | 0 to 15), and display on or off (0x81, 0x80).
 * Its display RAM is written from address 0, two bytes a position with the
 * second unused: digits at positions 0, 1, 3 and 4, and the centre colon as
 * bit 1 of position 2. A digit's byte is the TM1637's: bit 0 the top bar
 * through bit 6 the centre, bit 7 the point.
 */
const HT16K33_DRIVER_CPP = `// ── HT16K33 ─────────────────────────────────────────────────────────────────

static void _htCommand(SegDisplay &d, uint8_t value) {
  Wire.beginTransmission(d.data); Wire.write(value); Wire.endTransmission();
}

static void _htFlush(SegDisplay &d, const char *text, int decimalMask, bool colon, bool lit) {
  Wire.beginTransmission(d.data); Wire.write((uint8_t)0x00);
  for (uint8_t i = 0; i < 5; i++) {
    uint8_t byte = 0x00;
    if (i == 2) {
      if (lit && colon) byte = 0x02;
    } else if (lit) {
      const uint8_t digit = i < 2 ? i : (uint8_t)(i - 1);
      byte = _tmSegments(text[digit]);
      if (decimalMask & (1 << digit)) byte |= 0x80;
    }
    Wire.write(byte); Wire.write((uint8_t)0x00);
  }
  Wire.endTransmission();
  _htCommand(d, lit ? 0x81 : 0x80);
}

`

export interface SegmentDisplayHelperProfile { tm1637: boolean; max7219: boolean; ht16k33?: boolean }

export function segmentDisplayHelperProfile(displays: readonly { controller: string }[]): SegmentDisplayHelperProfile {
  return {
    tm1637: displays.some((display) => display.controller !== 'MAX7219' && display.controller !== 'HT16K33'),
    max7219: displays.some((display) => display.controller === 'MAX7219'),
    ht16k33: displays.some((display) => display.controller === 'HT16K33'),
  }
}

export function segmentDisplayHelpersCpp(profile: SegmentDisplayHelperProfile): string {
  return `// ── Segment displays ────────────────────────────────────────────────────────
// Mirrors src/state/displays/segmentDisplay.ts so a module shows what the preview does.
#define SEG_MAX_DIGITS ${MAX_DIGITS}
#define SEG_KIND_TM1637 0
#define SEG_KIND_MAX7219 1
${profile.ht16k33 ? '#define SEG_KIND_HT16K33 2\n' : ''}// The controllers this sketch has a module on. The other's driver is left out.
#define SEG_HAS_TM1637 ${profile.tm1637 ? 1 : 0}
#define SEG_HAS_MAX7219 ${profile.max7219 ? 1 : 0}
${profile.ht16k33 ? '#define SEG_HAS_HT16K33 1\n' : ''}#define SEG_FAULT_NONE 0
#define SEG_FAULT_SD_CARD ${SEGMENT_FAULT_CODES.NO_SD_CARD}
#define SEG_FAULT_NO_TRACK ${SEGMENT_FAULT_CODES.NO_PLAYABLE_TRACK}
// Longest gap between writes when nothing changed, so a module that was
// unplugged and returned redraws itself without the loop polling it.
#define SEG_REFRESH_MS 1000

static const uint8_t _segDigitGlyph[10] PROGMEM = { ${tm1637GlyphTable()} };
static const uint8_t _segDash  = ${DASH};
static const uint8_t _segBlank = ${BLANK};
static const uint8_t _segE = ${E_GLYPH};
static const uint8_t _segMaxE = ${MAX_E_GLYPH};

struct SegDisplay {
  uint8_t kind;
  uint8_t digits;
  // TM1637 uses clk + data; MAX7219 uses clk + data + load/CS.
  uint8_t clk, data, cs;
  uint8_t brightness;
  char last[SEG_MAX_DIGITS];
  int lastDecimal;
  bool lastColon;
  bool written;
  uint32_t lastWriteMs;
};

// ── TM1637 ──────────────────────────────────────────────────────────────────

#if SEG_HAS_TM1637
static void _tmStart(SegDisplay &d) {
  digitalWrite(d.data, HIGH); digitalWrite(d.clk, HIGH); delayMicroseconds(2);
  digitalWrite(d.data, LOW);  delayMicroseconds(2);
}

static void _tmStop(SegDisplay &d) {
  digitalWrite(d.clk, LOW);  delayMicroseconds(2);
  digitalWrite(d.data, LOW); delayMicroseconds(2);
  digitalWrite(d.clk, HIGH); delayMicroseconds(2);
  digitalWrite(d.data, HIGH); delayMicroseconds(2);
}

// The ack is clocked but not acted on: there is no recovery for a module that
// is not answering beyond trying again, which the refresh deadline already does.
static void _tmByte(SegDisplay &d, uint8_t value) {
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(d.clk, LOW);
    digitalWrite(d.data, (value & 0x01) ? HIGH : LOW);
    delayMicroseconds(3);
    digitalWrite(d.clk, HIGH);
    delayMicroseconds(3);
    value >>= 1;
  }
  digitalWrite(d.clk, LOW);
  pinMode(d.data, INPUT);
  delayMicroseconds(3);
  digitalWrite(d.clk, HIGH);
  delayMicroseconds(3);
  digitalWrite(d.clk, LOW);
  pinMode(d.data, OUTPUT);
  delayMicroseconds(3);
}

${profile.ht16k33 ? '#endif\n\n#if SEG_HAS_TM1637 || SEG_HAS_HT16K33\n' : ''}// Raw segment bytes, bit 0 = top bar through bit 6 = centre, bit 7 = point.
static uint8_t _tmSegments(char c) {
  if (c >= '0' && c <= '9') return pgm_read_byte(&_segDigitGlyph[c - '0']);
  if (c == '-') return _segDash;
  if (c == 'E') return _segE;
  if (c == 'A') return 0x${SEGMENT_GLYPHS.A.toString(16)};
  return _segBlank;
}
${profile.ht16k33 ? '#endif\n\n#if SEG_HAS_TM1637\n' : ''}
static void _tmFlush(SegDisplay &d, const char *text, int decimalMask, bool colon, bool lit) {
  _tmStart(d); _tmByte(d, 0x40); _tmStop(d);            // auto-increment write
  _tmStart(d); _tmByte(d, 0xC0);                         // from address 0
  for (uint8_t i = 0; i < d.digits; i++) {
    uint8_t byte = lit ? _tmSegments(text[i]) : 0x00;
    if (lit && (decimalMask & (1 << i))) byte |= 0x80;
    // The TM1637 carries the colon on the second digit's high bit.
    if (lit && colon && i == 1) byte |= 0x80;
    _tmByte(d, byte);
  }
  _tmStop(d);
  _tmStart(d);
  _tmByte(d, lit ? (uint8_t)(0x88 | (d.brightness & 0x07)) : (uint8_t)0x80);
  _tmStop(d);
}
#endif

${profile.ht16k33 ? HT16K33_DRIVER_CPP : ''}${profile.max7219 ? '// ── MAX7219 ─────────────────────────────────────────────────────────────────\n\n' : ''}#if SEG_HAS_MAX7219
static void _maxSend(SegDisplay &d, uint8_t reg, uint8_t value) {
  digitalWrite(d.cs, LOW);
  uint16_t frame = ((uint16_t)reg << 8) | value;
  for (int8_t i = 15; i >= 0; i--) {
    digitalWrite(d.clk, LOW);
    digitalWrite(d.data, (frame >> i) & 1 ? HIGH : LOW);
    digitalWrite(d.clk, HIGH);
  }
  digitalWrite(d.cs, HIGH);
}

/*
 * Code B decode rather than raw segments.
 *
 * The MAX7219 numbers its segment bits in the opposite order to the TM1637, so
 * writing raw bytes would need a second, reversed glyph table — one more place
 * for a 6 to lose its top bar on one controller only. Code B has the chip do
 * the decoding from a digit value, and it covers everything the shared renderer
 * produces: 0-9, a dash, and blank.
 */
static uint8_t _maxCodeB(char c) {
  if (c >= '0' && c <= '9') return (uint8_t)(c - '0');
  if (c == '-') return 0x0A;
  return 0x0F;   // blank
}

// Error codes need an E, which Code B cannot decode. Select raw mode for that
// digit only; the remaining digits stay in the chip's reliable Code B mode.
static bool _maxRawGlyph(char c, uint8_t &value) {
  if (c == 'E') { value = _segMaxE; return true; }
  return false;
}

static void _maxFlush(SegDisplay &d, const char *text, int decimalMask, bool lit) {
  if (!lit) { _maxSend(d, 0x0C, 0x00); return; }   // shutdown
  _maxSend(d, 0x0C, 0x01);
  _maxSend(d, 0x0A, (uint8_t)(d.brightness & 0x0F));
  uint8_t decodeMask = 0;
  for (uint8_t i = 0; i < d.digits; i++) {
    uint8_t raw = 0;
    if (!_maxRawGlyph(text[d.digits - 1 - i], raw)) decodeMask |= (uint8_t)(1u << i);
  }
  _maxSend(d, 0x09, decodeMask);
  // Digit 1 is the rightmost, so the buffer is written in reverse.
  for (uint8_t i = 0; i < d.digits; i++) {
    const char c = text[d.digits - 1 - i];
    uint8_t raw = 0;
    uint8_t value = _maxRawGlyph(c, raw) ? raw : _maxCodeB(c);
    if (decimalMask & (1 << (d.digits - 1 - i))) value |= 0x80;
    _maxSend(d, (uint8_t)(i + 1), value);
  }
}
#endif

// ── Shared ──────────────────────────────────────────────────────────────────

static void _segBegin(SegDisplay &d, uint8_t kind, uint8_t digits, uint8_t clk,
                      uint8_t data, uint8_t cs, uint8_t brightness) {
  d.kind = kind; d.digits = digits;
  d.clk = clk; d.data = data; d.cs = cs;
  d.brightness = brightness;
  d.written = false; d.lastWriteMs = 0; d.lastDecimal = -1; d.lastColon = false;
  for (uint8_t i = 0; i < SEG_MAX_DIGITS; i++) d.last[i] = 0;

${profile.ht16k33 ? `  // An HT16K33 is on the I2C bus: \`data\` is its address, and it has no pins of its own to drive.
  if (kind == SEG_KIND_HT16K33) {
    _htCommand(d, 0x21);                                    // oscillator on
    _htCommand(d, (uint8_t)(0xE0 | (brightness & 0x0F)));
    return;
  }
` : ''}  pinMode(clk, OUTPUT); pinMode(data, OUTPUT);
#if SEG_HAS_MAX7219
  if (kind == SEG_KIND_MAX7219) {
    pinMode(cs, OUTPUT);
    digitalWrite(cs, HIGH);
    _maxSend(d, 0x0F, 0x00);                       // display test off
    _maxSend(d, 0x09, 0xFF);                       // Code B on every digit
    _maxSend(d, 0x0B, (uint8_t)(digits - 1));      // scan limit
    _maxSend(d, 0x0A, (uint8_t)(brightness & 0x0F));
    _maxSend(d, 0x0C, 0x01);                       // out of shutdown
  }
#endif
#if SEG_HAS_TM1637
  if (kind == SEG_KIND_TM1637) { digitalWrite(clk, LOW); digitalWrite(data, LOW); }
#endif
}

// Display-only filtering; sensor outputs and overcurrent stay immediate.
struct SegPowerSmoothing {
  bool ready = false;
  float filtered = 0.0f, shown = 0.0f;
  uint32_t sampledMs = 0, shownMs = 0;
  float update(float value, uint32_t now) {
    if (!ready || !isfinite(value) || !isfinite(filtered)) {
      ready = true;
      filtered = shown = value;
      sampledMs = shownMs = now;
      return shown;
    }
    float alpha = 1.0f - expf(-(float)(uint32_t)(now - sampledMs) / ${SEGMENT_POWER_SMOOTH_MS}.0f);
    filtered += alpha * (value - filtered);
    sampledMs = now;
    if ((uint32_t)(now - shownMs) >= ${SEGMENT_POWER_UPDATE_MS}u) {
      shown = filtered;
      shownMs = now;
    }
    return shown;
  }
};

// TM1637 has a centre colon, not per-digit decimal points: fixed hundredths of amps.
static bool _segPowerColonAmps(char *text, float value) {
  bool negative = value < 0.0f;
  if (!isfinite(value) || fabsf(value) >= (negative ? 10.0f : 100.0f)) {
    for (int i = 0; i < 4; i++) text[i] = '-';
    return false;
  }
  long rounded = lroundf(fabsf(value) * 100.0f);
  if (rounded > (negative ? 999 : 9999)) {
    for (int i = 0; i < 4; i++) text[i] = '-';
    return false;
  }
  for (int i = 3; i >= 0; i--) {
    text[i] = (char)('0' + rounded % 10);
    rounded /= 10;
  }
  if (negative) text[0] = '-';
  return true;
}

// Four physical digits per MAX7219 field, signed readings, adaptive precision.
static int _segPowerField(char *text, float value, int width) {
  bool negative = value < 0.0f;
  int numberWidth = width - (negative ? 1 : 0);
  const long limit = numberWidth == 2 ? 99 : numberWidth == 3 ? 999 : 9999;
  float magnitude = fabsf(value);
  if (!isfinite(value) || magnitude >= (float)limit + 0.5f) {
    for (int i = 0; i < width; i++) text[i] = '-';
    return 0;
  }
  long rounded = 0;
  int precision = numberWidth > 2 ? 2 : 1;
  for (; precision >= 0; precision--) {
    rounded = lroundf(magnitude * (precision == 2 ? 100.0f : precision == 1 ? 10.0f : 1.0f));
    if (rounded <= limit) break;
  }
  char number[8];
  snprintf(number, sizeof(number), "%s%0*ld", negative ? "-" : "", precision + 1, rounded);
  int length = strlen(number);
  for (int i = 0; i < width; i++) text[i] = i < width - length ? ' ' : number[i - (width - length)];
  return precision > 0 ? (1 << (width - 1 - precision)) : 0;
}
// Writes only on change or after the refresh deadline.
static void _segWrite(SegDisplay &d, const char *text, int decimalMask, bool colon, bool lit) {
  uint32_t now = millis();
  bool changed = !d.written || d.lastDecimal != decimalMask || d.lastColon != colon;
  for (uint8_t i = 0; i < d.digits && !changed; i++) changed = d.last[i] != text[i];
  if (!changed && (now - d.lastWriteMs) < SEG_REFRESH_MS) return;
  for (uint8_t i = 0; i < d.digits; i++) d.last[i] = text[i];
  d.lastDecimal = decimalMask;
  d.lastColon = colon;
  d.written = true;
  d.lastWriteMs = now;

#if SEG_HAS_MAX7219
  if (d.kind == SEG_KIND_MAX7219) _maxFlush(d, text, decimalMask, lit);
#endif
#if SEG_HAS_TM1637
  if (d.kind == SEG_KIND_TM1637) _tmFlush(d, text, decimalMask, colon, lit);
#endif
${profile.ht16k33 ? '  if (d.kind == SEG_KIND_HT16K33) _htFlush(d, text, decimalMask, colon, lit);\n' : ''}}

// ── Rendering ───────────────────────────────────────────────────────────────
// Mirrors renderSegmentClock / renderSegmentIndex. These
// produce characters rather than segment bytes, so one renderer feeds both
// controllers and each maps characters to its own wire format above.

static void _segBlankAll(char *out, uint8_t digits) {
  for (uint8_t i = 0; i < digits; i++) out[i] = ' ';
  out[digits] = 0;
}

static void _segAllDash(char *out, uint8_t digits) {
  for (uint8_t i = 0; i < digits; i++) out[i] = '-';
  out[digits] = 0;
}

static void _segFaultCode(char *out, uint8_t digits, uint16_t code) {
  char body[8];
  snprintf(body, sizeof(body), "E%03u", (unsigned)(code % 1000u));
  int len = (int)strlen(body);
  if (len > digits) { _segAllDash(out, digits); return; }
  _segBlankAll(out, digits);
  for (int i = 0; i < len; i++) out[digits - len + i] = body[i];
}

static void _segClock(char *out, uint8_t digits, int hour, int minute, int second) {
  char body[16];
  // Seconds only fit where there are six digits; on four they are the part
  // nobody reads at a glance.
  if (digits >= 6) {
    snprintf(body, sizeof(body), "%02d%02d%02d", abs(hour) % 100, abs(minute) % 100, abs(second) % 100);
  } else {
    snprintf(body, sizeof(body), "%02d%02d", abs(hour) % 100, abs(minute) % 100);
  }
  int len = (int)strlen(body);
  for (uint8_t i = 0; i < digits; i++) out[i] = ' ';
  out[digits] = 0;
  int start = digits - len;
  for (int i = 0; i < len && start + i >= 0; i++) out[start + i] = body[i];
}

static void _segIndex(char *out, uint8_t digits, float value) {
  // Guarded before the rounding, not after: lroundf on a NaN is unspecified,
  // so folding first would let this disagree with the browser about a reading
  // neither of them has.
  if (!isfinite(value)) { _segAllDash(out, digits); return; }
  long index = lroundf(value);
  char body[16];
  snprintf(body, sizeof(body), "%ld", index < 0 ? -index : index);
  int len = (int)strlen(body);
  if (index < 0 || len > digits) { _segAllDash(out, digits); return; }
  for (uint8_t i = 0; i < digits; i++) out[i] = ' ';
  out[digits] = 0;
  for (int i = 0; i < len; i++) out[digits - len + i] = body[i];
}
`
}

export interface SegmentDisplayEmit {
  /** Unique C identifier stem for this display's globals. */
  id: string
  controller: 'TM1637' | 'MAX7219' | 'HT16K33'
  digits: number
  clkPin: number
  /** DIO on a TM1637, DIN on a MAX7219, the I2C address on an HT16K33. */
  dataPin: number
  /** Load/CS. Unused by the TM1637, which has no select line. */
  csPin: number
  brightness: number
  mode: SegmentDisplayMode
  showColon: SwitchCpp
  valueExpr: string | null
  dateTimeExpr: string | null
  /**
   * Level mode: the fixture's effective blackout and 0-1 level.
   *
   * Two expressions rather than one pre-multiplied number, so the module can
   * apply the same rule `renderSegmentLevel` does: blacked out reads 0, not
   * the dimmer position. Absent when no LED output is wired, which dashes.
   */
  ledStatus?: { enabledExpr: string; brightnessExpr: string }
  powerMonitor?: { volts: string; amps: string; watts: string }
  enabledExpr: string
  /** C++ true while a source arriving over a board link is absent: the module dashes. */
  waitingExpr?: string
  /** Zero for healthy, otherwise one of the generated SEG_FAULT_* values. */
  faultCodeExpr?: string | null
}

export function segmentDisplayGlobalCpp(display: SegmentDisplayEmit): string {
  return `static SegDisplay _seg_${display.id};` + (display.mode === 'Power'
    ? `\nstatic SegPowerSmoothing _segAmps_${display.id}, _segWatts_${display.id};` : '')
}

export function segmentDisplaySetupCpp(display: SegmentDisplayEmit): string[] {
  const kind = `SEG_KIND_${display.controller}`
  return [
    `  _segBegin(_seg_${display.id}, ${kind}, ${display.digits}, ${display.clkPin}, ` +
      `${display.dataPin}, ${display.csPin}, ${display.brightness});`,
  ]
}

/** The per-frame render and conditional write for one display. */
export function segmentDisplayLoopCpp(display: SegmentDisplayEmit): string[] {
  const v = `_segBuf_${display.id}`
  const d = `_segDec_${display.id}`
  const on = `_segOn_${display.id}`
  const fault = `_segFault_${display.id}`
  const col = `_segCol_${display.id}`
  const digits = display.digits
  // The colon belongs to the clock renderer, as in the preview: lit only on a
  // branch that drew a time, never over an index, a level, dashes or a fault.
  const colon = bothCpp(display.showColon, SEGMENT_CONTROLLERS[display.controller].hasColon)
  const lines = [
    `  { // Segment Display`,
    `    char ${v}[SEG_MAX_DIGITS + 1];`,
    `    int ${d} = 0;`,
    `    bool ${col} = false;`,
    `    bool ${on} = ${display.enabledExpr};`,
    ...(display.faultCodeExpr ? [`    uint16_t ${fault} = (uint16_t)(${display.faultCodeExpr});`] : []),
    `    if (!${on}) {`,
    `      _segBlankAll(${v}, ${digits});`,
    ...(display.mode === 'Power' ? [`      _segAmps_${display.id}.ready = _segWatts_${display.id}.ready = false;`] : []),
  ]

  if (display.faultCodeExpr) {
    lines.push(
      `    } else if (${fault} != SEG_FAULT_NONE) {`,
      `      _segFaultCode(${v}, ${digits}, ${fault});`,
    )
  }
  // A source over a board link that has gone absent dashes, as nothing wired does.
  if (display.waitingExpr && display.mode !== 'Waiting') {
    lines.push(
      `    } else if (${display.waitingExpr}) {`,
      `      _segAllDash(${v}, ${digits});`,
    )
  }

  if (display.mode === 'Clock') {
    const dt = display.dateTimeExpr
    // No trustworthy reading shows dashes, never a plausible midnight.
    lines.push(
      `    } else if (${dt ? `${dt}.valid` : 'false'}) {`,
      `      _segClock(${v}, ${digits}, ${dt ? `${dt}.hour` : '0'}, ` +
        `${dt ? `${dt}.minute` : '0'}, ${dt ? `${dt}.second` : '0'});`,
      ...(colon === false ? [] : [`      ${col} = ${colon === true ? '' : `${colon} && `}((millis() / 1000) % 2) == 0;`]),
      `    } else {`,
      `      _segAllDash(${v}, ${digits});`,
    )
  } else if (display.mode === 'Index') {
    lines.push(
      `    } else {`,
      `      _segIndex(${v}, ${digits}, ${display.valueExpr ?? '0'});`,
    )
  } else if (display.mode === 'Power') {
    lines.push(
      `    } else {`,
      `      uint32_t _segNow_${display.id} = millis();`,
      `      float _segAmpValue_${display.id} = _segAmps_${display.id}.update(${display.powerMonitor?.amps ?? 'NAN'}, _segNow_${display.id});`,
      ...(digits >= 8 ? [`      ${d} = _segPowerField(${v}, _segAmpValue_${display.id}, 4);`]
        : [`      ${d} = _segPowerColonAmps(${v}, _segAmpValue_${display.id}) ? 2 : 0;`, `      ${col} = (${d} != 0);`]),
      ...(digits >= 8 ? [
        `      float _segWattValue_${display.id} = _segWatts_${display.id}.update(${display.powerMonitor?.watts ?? 'NAN'}, _segNow_${display.id});`,
        `      ${d} |= _segPowerField(${v} + 4, _segWattValue_${display.id}, 4) << 4;`,
      ] : []),
    )
  } else if (display.mode === 'Level') {
    // The documented reading for this module class: the *effective* output as
    // whole percent, so a blacked-out fixture reads 0 rather than the level it
    // would return to. See renderSegmentLevel — the panels with room to say
    // both draw BLACKOUT beside the level; four digits do not have that room,
    // and 85 beside a dark fixture sends someone hunting a wiring fault.
    //
    // No LED output wired means no level to report, so the module dashes
    // rather than printing a confident 0 beside a fixture it knows nothing
    // about — the same answer renderSegmentLevel gives a reading it lacks.
    const st = display.ledStatus
    if (st) {
      lines.push(
        `    } else {`,
        `      float _segLvl_${display.id} = (${st.enabledExpr}) `
          + `? constrain((float)(${st.brightnessExpr}), 0.0f, 1.0f) : 0.0f;`,
        `      _segIndex(${v}, ${digits}, (long)lroundf(_segLvl_${display.id} * 100.0f));`,
      )
    } else {
      lines.push(
        `    } else {`,
        `      _segAllDash(${v}, ${digits});`,
      )
    }
  } else if (display.mode === 'Elapsed') {
    // M:SS through the clock renderer, because minutes and seconds on a colon
    // module are the same two pairs a clock draws. `_segClock` prints HHMMSS
    // once it has six digits, so there the position is split into real hours,
    // minutes and seconds; passing (min, sec, 0) would read 1:30 as 1:30:00.
    const sec = `_segSec_${display.id}`
    const clockArgs = digits >= 6
      ? `(int)(${sec} / 3600), (int)((${sec} / 60) % 60), (int)(${sec} % 60)`
      : `(int)(${sec} / 60), (int)(${sec} % 60), 0`
    lines.push(
      `    } else {`,
      `      long ${sec} = (long)(${display.valueExpr ?? '0'});`,
      `      if (${sec} < 0) ${sec} = 0;`,
      `      _segClock(${v}, ${digits}, ${clockArgs});`,
      // Elapsed keeps a steady colon: a blinking one on a running clock reads
      // as the second hand, and on a track position it reads as a fault.
      ...(colon === false ? [] : [`      ${col} = ${colon === true ? 'true' : colon};`]),
    )
  } else {
    // Nothing plugged in. A segment module cannot spell it, so it says the
    // same thing in the vocabulary it has.
    lines.push(
      `    } else {`,
      `      _segAllDash(${v}, ${digits});`,
    )
  }

  lines.push(
    `    }`,
    `    _segWrite(_seg_${display.id}, ${v}, ${d}, ${col}, ${on});`,
    `  }`,
  )
  return lines
}
