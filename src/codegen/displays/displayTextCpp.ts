// C++ emitters for the `string` port type.
//
// Every constant and every rule here comes from `state/displays/displayText.ts` rather
// than being restated, because the whole point of that module is that the
// browser and the device format text the same way. A literal copied into this
// file would be a second definition, and second definitions drift.
//
// The generated code uses fixed `char` buffers and `snprintf`. Arduino `String`
// is deliberately absent: a display updated in `loop()` would reallocate once
// per LED frame and fragment the heap on exactly the long runs an installation
// is built for.

import {
  DISPLAY_TEXT_BUFFER_BYTES,
  DISPLAY_TEXT_ELLIPSIS,
  DISPLAY_TEXT_NO_READING,
  DISPLAY_TEXT_OVERFLOW,
  cppPanelStringLiteral,
  type NumberTextFormat,
  type DateTimeTextMode,
} from '../../state/displays/displayText'

export interface DisplayTextHelperProfile {
  number: boolean
  dateTime: boolean
  copy: boolean
}

/**
 * Shared runtime helpers, specialized to the string operations in a sketch.
 *
 * `_dsFormatNumber` reproduces `formatNumberText`: scale, round half away from
 * zero, then print the integer and fractional halves separately. It does not
 * use `%.*f`, because a C library's tie handling depends on the current
 * rounding mode and would disagree with the browser on exactly the values a
 * user notices — a readout that shows 119 in preview and 120 on the bench.
 *
 * The arithmetic is `double` to match JavaScript's number type. In `float` the
 * scaling multiply loses bits that change the rounded result near a tie.
 *
 * `_dsFormatDateTime` reproduces `formatDateTimeText`, including its dashed
 * masks: an invalid clock reads as a clock with no time, never as midnight.
 */
export function displayTextCppHelpers(profile: DisplayTextHelperProfile): string {
  const blocks = displayTextCppHelperBlocks(profile)
  return blocks.length ? `${blocks.join('\n\n')}\n` : ''
}

/** Individual blocks let show and player hosts deduplicate each operation. */
export function displayTextCppHelperBlocks(profile: DisplayTextHelperProfile): string[] {
  if (!profile.number && !profile.dateTime && !profile.copy) return []
  const parts = [`// ── Display text ────────────────────────────────────────────────────────────
// Mirrors src/state/displays/displayText.ts so preview and firmware format identically.
#define DS_TEXT_BYTES ${DISPLAY_TEXT_BUFFER_BYTES}`]

  if (profile.dateTime) parts.push(`static const char *_dsWeekday(int weekday) {
  static const char *_names[7] = {"SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"};
  int i = weekday % 7;
  if (i < 0) i += 7;
  return _names[i];
}`)

  if (profile.copy || profile.dateTime) parts.push(`
// Copies at most DS_TEXT_BYTES-1 bytes and always terminates. Copying stops on
// a UTF-8 continuation byte boundary so a truncated multi-byte character is
// dropped whole rather than left as bytes no decoder accepts.
static void _dsCopy(char *dst, const char *src) {
  size_t n = 0;
  while (src[n] != 0 && n < (size_t)(DS_TEXT_BYTES - 1)) n++;
  while (n > 0 && ((unsigned char)src[n] & 0xC0) == 0x80) n--;
  memcpy(dst, src, n);
  dst[n] = 0;
}`)

  // The decimal digits of value, zero-padded to at least width, into out
  // (24 bytes: 20 digits of an unsigned long long and a terminator fit).
  if (profile.number) parts.push(`static void _dsDigits(char *out, unsigned long long value, int width) {
  char rev[24];
  int n = 0;
  do {
    rev[n++] = (char)('0' + (int)(value % 10ULL));
    value /= 10ULL;
  } while (value > 0ULL && n < 23);
  if (width > 23) width = 23;
  while (n < width) rev[n++] = '0';
  for (int i = 0; i < n; i++) out[i] = rev[n - 1 - i];
  out[n] = 0;
}`)

  if (profile.number) parts.push(`static void _dsFormatNumber(char *dst, double value, int decimals, int padWidth,
                            bool showSign, int maxIntegerDigits,
                            const char *prefix, const char *suffix) {
  if (!isfinite(value)) {
    snprintf(dst, DS_TEXT_BYTES, "%s${DISPLAY_TEXT_NO_READING}%s", prefix, suffix);
    return;
  }
  double scale = 1.0;
  for (int i = 0; i < decimals; i++) scale *= 10.0;
  // Half away from zero, in both directions, matching scaleAndRound().
  double product = value * scale;
  double rounded = product < 0 ? -floor(-product + 0.5) : floor(product + 0.5);
  // Past what a long long holds the cast below is undefined, and any such
  // value has more integer digits than the widest field allows anyway.
  if (fabs(rounded) >= 9e18) {
    snprintf(dst, DS_TEXT_BYTES, "%s${DISPLAY_TEXT_OVERFLOW}%s", prefix, suffix);
    return;
  }
  long long scaled = (long long)rounded;

  bool negative = scaled < 0;
  unsigned long long magnitude = (unsigned long long)(negative ? -scaled : scaled);
  unsigned long long divisor = 1;
  for (int i = 0; i < decimals; i++) divisor *= 10ULL;
  unsigned long long whole = magnitude / divisor;
  unsigned long long fraction = magnitude % divisor;

  int digits = 1;
  for (unsigned long long probe = whole; probe >= 10ULL; probe /= 10ULL) digits++;
  if (digits > maxIntegerDigits) {
    snprintf(dst, DS_TEXT_BYTES, "%s${DISPLAY_TEXT_OVERFLOW}%s", prefix, suffix);
    return;
  }

  const char *sign = negative ? "-" : (showSign ? "+" : "");
  // Digits by hand: avr-libc and newlib-nano printf have no long long conversion.
  char wholeText[24];
  _dsDigits(wholeText, whole, padWidth);
  if (decimals > 0) {
    char fractionText[24];
    _dsDigits(fractionText, fraction, decimals);
    snprintf(dst, DS_TEXT_BYTES, "%s%s%s.%s%s", prefix, sign, wholeText, fractionText, suffix);
  } else {
    snprintf(dst, DS_TEXT_BYTES, "%s%s%s%s", prefix, sign, wholeText, suffix);
  }
}`)

  if (profile.dateTime) parts.push(`
// mode indices match DATE_TIME_TEXT_MODES in src/state/displays/displayText.ts.
static void _dsFormatDateTime(char *dst, int mode, bool valid, int hour, int minute,
                              int second, int weekday, int day, int month, int year) {
  if (!valid) {
    switch (mode) {
      case 1: _dsCopy(dst, "--:--:--"); return;
      case 2: _dsCopy(dst, "----------"); return;
      case 3: _dsCopy(dst, "-----"); return;
      case 4: _dsCopy(dst, "---"); return;
      case 5: _dsCopy(dst, "--- --:--"); return;
      default: _dsCopy(dst, "--:--"); return;
    }
  }
  int hh = abs(hour) % 100, mm = abs(minute) % 100, ss = abs(second) % 100;
  int dd = abs(day) % 100, mo = abs(month) % 100, yy = abs(year) % 10000;
  switch (mode) {
    case 1: snprintf(dst, DS_TEXT_BYTES, "%02d:%02d:%02d", hh, mm, ss); return;
    case 2: snprintf(dst, DS_TEXT_BYTES, "%04d-%02d-%02d", yy, mo, dd); return;
    case 3: snprintf(dst, DS_TEXT_BYTES, "%02d-%02d", dd, mo); return;
    case 4: snprintf(dst, DS_TEXT_BYTES, "%s", _dsWeekday(weekday)); return;
    case 5: snprintf(dst, DS_TEXT_BYTES, "%s %02d:%02d", _dsWeekday(weekday), hh, mm); return;
    default: snprintf(dst, DS_TEXT_BYTES, "%02d:%02d", hh, mm); return;
  }
}`)
  return parts
}

/** Full bundle retained for callers and tests that deliberately need all operations. */
export const DISPLAY_TEXT_CPP_HELPERS = displayTextCppHelpers({ number: true, dateTime: true, copy: true })

/**
 * Mode index for the generated switch.
 *
 * Exported so the generator and its tests read the same mapping; the C++ side
 * documents the correspondence but cannot enforce it.
 */
export const DATE_TIME_CPP_MODE_INDEX: Record<DateTimeTextMode, number> = {
  'HH:MM': 0,
  'HH:MM:SS': 1,
  'YYYY-MM-DD': 2,
  'DD-MM': 3,
  Weekday: 4,
  'Weekday HH:MM': 5,
}

/**
 * A `TextValue`'s line, baked at generation time.
 *
 * The text is known here, so nothing is formatted at runtime — the sketch
 * carries the finished literal. A wired string is read by a custom screen, the
 * LED output's Text or the network, never a fixed layout's ASCII font, so
 * `cppPanelStringLiteral` escapes it and keeps the degree sign and bullet.
 */
export function textValueCpp(varName: string, text: string): string {
  return `  static const char ${varName}[] = ${cppPanelStringLiteral(text)};`
}

/** A `FormatNumber`'s buffer and the call that fills it. */
export function formatNumberCpp(varName: string, valueExpr: string, format: NumberTextFormat): string[] {
  return [
    `  char ${varName}[DS_TEXT_BYTES];`,
    `  _dsFormatNumber(${varName}, (double)(${valueExpr}), ${format.decimals}, ${format.padWidth}, ` +
      `${format.showSign ? 'true' : 'false'}, ${format.maxIntegerDigits}, ` +
      `${cppPanelStringLiteral(format.prefix)}, ${cppPanelStringLiteral(format.suffix)});`,
  ]
}

/**
 * A `FormatDateTime`'s buffer and the call that fills it.
 *
 * `dateTimeExpr` is the upstream DateTime struct, or null when the port is
 * unwired — in which case the reading is invalid and the mode's dashed mask is
 * what the display shows. Falling back to the sketch's own uptime would put a
 * running clock on a build that has no clock.
 */
export function formatDateTimeCpp(
  varName: string,
  dateTimeExpr: string | null,
  mode: DateTimeTextMode,
): string[] {
  const index = DATE_TIME_CPP_MODE_INDEX[mode]
  if (!dateTimeExpr) {
    return [
      `  char ${varName}[DS_TEXT_BYTES];`,
      `  _dsFormatDateTime(${varName}, ${index}, false, 0, 0, 0, 0, 1, 1, 1970);`,
    ]
  }
  return [
    `  char ${varName}[DS_TEXT_BYTES];`,
    `  _dsFormatDateTime(${varName}, ${index}, ${dateTimeExpr}.valid, ${dateTimeExpr}.hour, ` +
      `${dateTimeExpr}.minute, ${dateTimeExpr}.second, ${dateTimeExpr}.weekday, ` +
      `${dateTimeExpr}.day, ${dateTimeExpr}.month, ${dateTimeExpr}.year);`,
  ]
}

/** Re-exported so a caller emitting its own buffer uses the same budget. */
export { DISPLAY_TEXT_BUFFER_BYTES, DISPLAY_TEXT_ELLIPSIS }
