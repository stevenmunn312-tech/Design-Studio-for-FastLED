// Real-time clock support for generated sketches: the software clock and the
// clock chip drivers (DS3231, DS1307, PCF8523, PCF8563).

import { DEFAULT_RTC_DEVICE, RTC_CHIPS } from '../../state/peripherals/rtcDevices'

/*
 * Both RTC structs, ahead of the hoisted prototypes.
 *
 * The .ino preprocessor hoists a prototype for every function above all
 * user type definitions, so a function taking either struct by reference
 * needs it forward-declared here. `_RtcDateTimeValue` joined the list when
 * the bound clock helpers were retyped onto the value a graph wire carries.
 */
export const RTC_CPP_FORWARD = 'struct _RtcDateTime;\nstruct _RtcDateTimeValue;'

/**
 * A POSIX `Mm.w.d/time` daylight-saving rule, for a core that keeps no civil
 * time of its own (the UNO R4 WiFi's NTP branch). The ESP cores take the same
 * zone string through `configTzTime`/`configTime`. Offsets are seconds east
 * of UTC. The preview runs `posixUtcOffsetSeconds` (state/peripherals/
 * timeZones.ts), the same arithmetic.
 */
const RTC_TIME_ZONE_RULE_CPP: readonly string[] = [
  '// The UTC second a POSIX "Mm.w.d/time" switch happens in `year`: weekday',
  '// `wday` of week `week` (5 = the last) of `month`, at `atSeconds` of the',
  '// local time in force before it (`offsetBefore`, seconds east of UTC).',
  'int64_t _rtcTzSwitchUtc(int16_t year, uint8_t month, uint8_t week, uint8_t wday, int32_t atSeconds, int32_t offsetBefore) {',
  '  const int32_t first = _rtcDaysFromCivil(year, month, 1);',
  '  int32_t day = first + (int32_t)((wday + 7 - _rtcWeekdayFromDays(first)) % 7) + (int32_t)(week - 1) * 7;',
  '  if (day > first + (int32_t)_rtcDaysInMonth(year, month) - 1) day -= 7;',
  '  return (int64_t)day * 86400 + atSeconds - offsetBefore;',
  '}',
  '',
  '// Seconds east of UTC at `utc`: daylight time from the start switch (read on',
  '// standard time) to the end switch (read on daylight time), wrapping the new',
  '// year south of the equator.',
  'int32_t _rtcTzOffset(int64_t utc, int32_t stdOffset, int32_t dstOffset, uint8_t startMonth, uint8_t startWeek, uint8_t startWday, int32_t startAt, uint8_t endMonth, uint8_t endWeek, uint8_t endWday, int32_t endAt) {',
  '  int16_t year; uint8_t month, day;',
  '  _rtcCivilFromDays((int32_t)((utc + stdOffset) / 86400), year, month, day);',
  '  const int64_t start = _rtcTzSwitchUtc(year, startMonth, startWeek, startWday, startAt, stdOffset);',
  '  const int64_t end = _rtcTzSwitchUtc(year, endMonth, endWeek, endWday, endAt, dstOffset);',
  '  const bool daylight = start < end ? (utc >= start && utc < end) : (utc < end || utc >= start);',
  '  return daylight ? dstOffset : stdOffset;',
  '}',
  '',
]

export function rtcHelperCpp(): string[] {
  return [
    '// ── RTC software clock helpers ────────────────────────────────────────────',
    'struct _RtcDateTime {',
    '  int16_t year;',
    '  uint8_t month, day, hour, minute, second, weekday;',
    '  bool valid;',
    '};',
    'struct _RtcDateTimeValue {',
    '  bool valid, synced, stale;',
    '  float hour, minute, second, weekday, day, month, year, secondsOfDay;',
    '  bool weekend;',
    '};',
    '',
    'bool _rtcLeap(int16_t year) {',
    '  return (year % 4 == 0) && ((year % 100 != 0) || (year % 400 == 0));',
    '}',
    '',
    'uint8_t _rtcDaysInMonth(int16_t year, uint8_t month) {',
    '  switch (month) {',
    '    case 2: return _rtcLeap(year) ? 29 : 28;',
    '    case 4: case 6: case 9: case 11: return 30;',
    '    default: return 31;',
    '  }',
    '}',
    '',
    'bool _rtcValidDateTime(int16_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute, uint8_t second) {',
    '  if (year < 1970 || year > 9999) return false;',
    '  if (month < 1 || month > 12) return false;',
    '  if (day < 1 || day > _rtcDaysInMonth(year, month)) return false;',
    '  if (hour > 23 || minute > 59 || second > 59) return false;',
    '  return true;',
    '}',
    '',
    'int32_t _rtcDaysFromCivil(int16_t year, uint8_t month, uint8_t day) {',
    '  year -= month <= 2;',
    '  const int32_t era = (year >= 0 ? year : year - 399) / 400;',
    '  const uint32_t yoe = (uint32_t)(year - era * 400);',
    '  const uint32_t shiftedMonth = (uint32_t)(month > 2 ? month - 3 : month + 9);',
    '  const uint32_t doy = (153u * shiftedMonth + 2u) / 5u + day - 1u;',
    '  const uint32_t doe = yoe * 365u + yoe / 4u - yoe / 100u + doy;',
    '  return era * 146097 + (int32_t)doe - 719468;',
    '}',
    '',
    'void _rtcCivilFromDays(int32_t z, int16_t &year, uint8_t &month, uint8_t &day) {',
    '  z += 719468;',
    '  const int32_t era = (z >= 0 ? z : z - 146096) / 146097;',
    '  const uint32_t doe = (uint32_t)(z - era * 146097);',
    '  const uint32_t yoe = (doe - doe / 1460u + doe / 36524u - doe / 146096u) / 365u;',
    '  year = (int16_t)(yoe + era * 400);',
    '  const uint32_t doy = doe - (365u * yoe + yoe / 4u - yoe / 100u);',
    '  const uint32_t mp = (5u * doy + 2u) / 153u;',
    '  day = (uint8_t)(doy - (153u * mp + 2u) / 5u + 1u);',
    '  month = (uint8_t)(mp < 10u ? mp + 3u : mp - 9u);',
    '  year += month <= 2;',
    '}',
    '',
    'uint8_t _rtcWeekdayFromDays(int32_t days) {',
    '  int32_t weekday = (days + 4) % 7;',
    '  if (weekday < 0) weekday += 7;',
    '  return (uint8_t)weekday;',
    '}',
    '',
    'uint8_t _rtcMonthFromBuildDate(const char *dateStr) {',
    "  switch (dateStr[0]) {",
    "    case 'J': return dateStr[1] == 'a' ? 1 : (dateStr[2] == 'n' ? 6 : 7);",
    "    case 'F': return 2;",
    "    case 'M': return dateStr[2] == 'r' ? 3 : 5;",
    "    case 'A': return dateStr[1] == 'p' ? 4 : 8;",
    "    case 'S': return 9;",
    "    case 'O': return 10;",
    "    case 'N': return 11;",
    "    case 'D': return 12;",
    "    default: return 0;",
    '  }',
    '}',
    '',
    '// One clock, formatted one way. A widget bound to the time and a fixed',
    '// Clock screen beside it must not disagree about what the hour looks like.',
    '// Takes the value a graph wire carries, not the parse helper\'s own struct:',
    '// they hold the same reading in different field types, and only this one',
    '// is what a panel is actually handed.',
    'const char *_rtcClockText(const _RtcDateTimeValue &dt) {',
    '  static char text[16];',
    '  if (!dt.valid) { snprintf(text, sizeof(text), "--:--:--"); return text; }',
    '  snprintf(text, sizeof(text), "%02d:%02d:%02d", (int)dt.hour, (int)dt.minute, (int)dt.second);',
    '  return text;',
    '}',
    '',
    'const char *_rtcDateText(const _RtcDateTimeValue &dt) {',
    '  static char text[16];',
    '  if (!dt.valid) { text[0] = 0; return text; }',
    '  snprintf(text, sizeof(text), "%04d-%02d-%02d", (int)dt.year, (int)dt.month, (int)dt.day);',
    '  return text;',
    '}',
    '',
    'bool _rtcParseBuildStamp(const char *dateStr, const char *timeStr, _RtcDateTime &out) {',
    '  const uint8_t month = _rtcMonthFromBuildDate(dateStr);',
    "  const uint8_t day = (uint8_t)((dateStr[4] == ' ' ? 0 : (dateStr[4] - '0')) * 10 + (dateStr[5] - '0'));",
    "  const int16_t year = (int16_t)((dateStr[7] - '0') * 1000 + (dateStr[8] - '0') * 100 + (dateStr[9] - '0') * 10 + (dateStr[10] - '0'));",
    "  const uint8_t hour = (uint8_t)((timeStr[0] - '0') * 10 + (timeStr[1] - '0'));",
    "  const uint8_t minute = (uint8_t)((timeStr[3] - '0') * 10 + (timeStr[4] - '0'));",
    "  const uint8_t second = (uint8_t)((timeStr[6] - '0') * 10 + (timeStr[7] - '0'));",
    '  if (!_rtcValidDateTime(year, month, day, hour, minute, second)) { out.valid = false; return false; }',
    '  out.year = year;',
    '  out.month = month;',
    '  out.day = day;',
    '  out.hour = hour;',
    '  out.minute = minute;',
    '  out.second = second;',
    '  out.weekday = _rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day));',
    '  out.valid = true;',
    '  return true;',
    '}',
    '',
    ...RTC_TIME_ZONE_RULE_CPP,
  ]
}


/** Minimal DS3231 reader built on Arduino Wire. Keeping the register decoder in
 * generated code avoids a third-party RTClib dependency and works with every
 * supported Arduino core's default I2C bus. */
export function ds3231HelperCpp(): string[] {
  return [
    '// ── DS3231 hardware clock (I2C address 0x68) ─────────────────────────────',
    'uint8_t _rtcBcdToDec(uint8_t value) {',
    '  return (uint8_t)((value >> 4) * 10u + (value & 0x0fu));',
    '}',
    'uint8_t _rtcDecToBcd(uint8_t value) {',
    '  return (uint8_t)(((value / 10u) << 4) | (value % 10u));',
    '}',
    '',
    'bool _rtcReadDs3231(_RtcDateTime &out, bool &oscillatorStopped) {',
    '  Wire.beginTransmission(0x68);',
    '  Wire.write((uint8_t)0x00);',
    '  if (Wire.endTransmission() != 0) return false;',
    '  if (Wire.requestFrom((uint8_t)0x68, (uint8_t)7) != 7) return false;',
    '  const uint8_t rawSecond = Wire.read();',
    '  const uint8_t rawMinute = Wire.read();',
    '  const uint8_t rawHour = Wire.read();',
    '  Wire.read();  // chip day-of-week; derive it from the validated date below',
    '  const uint8_t rawDay = Wire.read();',
    '  const uint8_t rawMonth = Wire.read();',
    '  const uint8_t rawYear = Wire.read();',
    '',
    '  uint8_t hour;',
    '  if (rawHour & 0x40u) {',
    '    hour = _rtcBcdToDec(rawHour & 0x1fu);',
    '    if (hour == 12u) hour = 0u;',
    '    if (rawHour & 0x20u) hour = (uint8_t)(hour + 12u);',
    '  } else {',
    '    hour = _rtcBcdToDec(rawHour & 0x3fu);',
    '  }',
    '  const uint8_t month = _rtcBcdToDec(rawMonth & 0x1fu);',
    '  const int16_t year = (int16_t)(2000 + _rtcBcdToDec(rawYear) + ((rawMonth & 0x80u) ? 100 : 0));',
    '  const uint8_t day = _rtcBcdToDec(rawDay & 0x3fu);',
    '  const uint8_t minute = _rtcBcdToDec(rawMinute & 0x7fu);',
    '  const uint8_t second = _rtcBcdToDec(rawSecond & 0x7fu);',
    '  if (!_rtcValidDateTime(year, month, day, hour, minute, second)) return false;',
    '',
    '  out.year = year; out.month = month; out.day = day;',
    '  out.hour = hour; out.minute = minute; out.second = second;',
    '  out.weekday = _rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day));',
    '  out.valid = true;',
    '',
    '  // OSF (status bit 7) means the oscillator stopped and the stored time may',
    '  // be wrong. A status-register read failure also leaves the sample stale.',
    '  oscillatorStopped = true;',
    '  Wire.beginTransmission(0x68);',
    '  Wire.write((uint8_t)0x0f);',
    '  if (Wire.endTransmission() == 0 && Wire.requestFrom((uint8_t)0x68, (uint8_t)1) == 1) {',
    '    oscillatorStopped = (Wire.read() & 0x80u) != 0;',
    '  }',
    '  return true;',
    '}',
    '',
    'bool _rtcWriteDs3231(int16_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute, uint8_t second) {',
    '  if (!_rtcValidDateTime(year, month, day, hour, minute, second) || year < 2000 || year > 2199) return false;',
    '  const uint8_t weekday = (uint8_t)(_rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day)) + 1u);',
    '  Wire.beginTransmission(0x68);',
    '  Wire.write((uint8_t)0x00);',
    '  Wire.write(_rtcDecToBcd(second)); Wire.write(_rtcDecToBcd(minute)); Wire.write(_rtcDecToBcd(hour));',
    '  Wire.write(_rtcDecToBcd(weekday)); Wire.write(_rtcDecToBcd(day));',
    '  Wire.write((uint8_t)(_rtcDecToBcd(month) | (year >= 2100 ? 0x80u : 0u)));',
    '  Wire.write(_rtcDecToBcd((uint8_t)(year % 100)));',
    '  if (Wire.endTransmission() != 0) return false;',
    '  // A deliberate successful set makes the reading trustworthy again.',
    '  Wire.beginTransmission(0x68); Wire.write((uint8_t)0x0f);',
    '  if (Wire.endTransmission() != 0 || Wire.requestFrom((uint8_t)0x68, (uint8_t)1) != 1) return false;',
    '  const uint8_t status = Wire.read();',
    '  Wire.beginTransmission(0x68); Wire.write((uint8_t)0x0f); Wire.write((uint8_t)(status & ~0x80u));',
    '  return Wire.endTransmission() == 0;',
    '}',
    '',
    ...rtcSerialSetCpp('_rtcWriteDs3231'),
  ]
}

/**
 * The reader for Studio's deliberate FLS_RTC_SET command, writing through one
 * chip's driver. The time it carries is UTC: the chip keeps UTC and each Clock
 * turns it into its own zone's time when it reads it, so daylight saving needs
 * no second visit. `_rtcHandleSerialLine` answers one whole line, for a sketch
 * whose own serial reader takes every line first (the SD player's transfer
 * protocol); `_rtcHandleSerialSet` reads serial itself.
 */
function rtcSerialSetCpp(writeFn: string): string[] {
  return [
    'void _rtcHandleSerialLine(const char *line) {',
    '  int year, month, day, hour, minute, second;',
    '  if (sscanf(line, "FLS_RTC_SET %d-%d-%d %d:%d:%d", &year, &month, &day, &hour, &minute, &second) == 6',
    `      && ${writeFn}((int16_t)year, (uint8_t)month, (uint8_t)day, (uint8_t)hour, (uint8_t)minute, (uint8_t)second)) {`,
    '    Serial.println(F("RTC clock set successfully"));',
    '    Serial.println(F("FLS_RTC_OK"));',
    '  } else if (strncmp(line, "FLS_RTC_SET", 11) == 0) {',
    '    Serial.println(F("RTC clock set failed"));',
    '    Serial.println(F("FLS_RTC_ERROR"));',
    '  }',
    '}',
    '',
    'void _rtcHandleSerialSet() {',
    '  static char line[48]; static uint8_t length = 0;',
    '  while (Serial.available() > 0) {',
    '    const char ch = (char)Serial.read();',
    "    if (ch == '\\r') continue;",
    "    if (ch != '\\n') { if (length + 1 < sizeof(line)) line[length++] = ch; continue; }",
    "    line[length] = '\\0'; length = 0;",
    '    _rtcHandleSerialLine(line);',
    '  }',
    '}',
    '',
  ]
}

/*
 * The other clock chips. Each keeps seven BCD time registers in a row and a
 * "the time cannot be trusted" flag in bit 7 of its seconds register, which
 * writing the seconds clears. What differs is in this table.
 */
interface SimpleRtcDriver {
  suffix: string
  title: string
  /** The seconds register, the first of the seven. */
  timeRegister: number
  /** `ds`: weekday then day of month, weekday 1 to 7. `pcf`: day then weekday, 0 to 6. */
  order: 'ds' | 'pcf'
  /**
   * Where a 12-hour time is flagged, if the chip can keep one: `hour` is bit 6
   * of the hour register, as on a DS3231; `control` is bit 3 of Control_1
   * (register 0x00), read with the time. Either way the hour then holds 1 to
   * 12 in bits 4 to 0 and PM in bit 5. Software other than this app may have
   * left the chip in 12-hour mode; a set here puts it back to 24-hour.
   */
  twelveHour: 'hour' | 'control' | null
  /** Whether bit 7 of the month register is a century. */
  century: boolean
  /** What bit 7 of the seconds register means, for the comment beside it. */
  stoppedFlag: string
  /** Control registers written from 0x00 before a set, so the chip runs and keeps time on its battery. */
  control: readonly number[]
  controlNote: string
}

const SIMPLE_RTC_DRIVERS: Readonly<Record<string, SimpleRtcDriver>> = {
  DS1307: {
    suffix: 'Ds1307', title: 'DS1307 hardware clock (I2C address 0x68)', timeRegister: 0x00, order: 'ds', twelveHour: 'hour', century: false,
    stoppedFlag: 'CH: the oscillator is halted, as it is until the chip is first set', control: [], controlNote: '',
  },
  PCF8523: {
    suffix: 'Pcf8523', title: 'PCF8523 hardware clock (I2C address 0x68)', timeRegister: 0x03, order: 'pcf', twelveHour: 'control', century: false,
    stoppedFlag: 'OS: the oscillator has stopped since the time was last set',
    // Control_3 resets to "battery switch-over off": the chip would lose the time with the board's power.
    control: [0x00, 0x00, 0x00], controlNote: 'run, 24-hour; clear flags; switch to the battery when power drops',
  },
  PCF8563: {
    suffix: 'Pcf8563', title: 'PCF8563 hardware clock (I2C address 0x51)', timeRegister: 0x02, order: 'pcf', twelveHour: null, century: true,
    stoppedFlag: 'VL: the supply fell too low to keep the time', control: [0x00], controlNote: 'run',
  },
}

const hexByte = (value: number) => `0x${value.toString(16).padStart(2, '0')}`

function simpleRtcHelperCpp(device: string, driver: SimpleRtcDriver): string[] {
  const address = hexByte(RTC_CHIPS[device].address)
  const lastYear = RTC_CHIPS[device].lastYear
  const reg = hexByte(driver.timeRegister)
  // A 12-hour flag in Control_1 is read in the same transfer: from 0x00, the
  // control registers, then the time.
  const readFrom = driver.twelveHour === 'control' ? 0 : driver.timeRegister
  const s = driver.suffix
  return [
    `// ── ${driver.title} ──`,
    'uint8_t _rtcBcdToDec(uint8_t value) {',
    '  return (uint8_t)((value >> 4) * 10u + (value & 0x0fu));',
    '}',
    'uint8_t _rtcDecToBcd(uint8_t value) {',
    '  return (uint8_t)(((value / 10u) << 4) | (value % 10u));',
    '}',
    '',
    `bool _rtcRead${s}(_RtcDateTime &out, bool &oscillatorStopped) {`,
    `  Wire.beginTransmission(${address});`,
    `  Wire.write((uint8_t)${hexByte(readFrom)});`,
    '  if (Wire.endTransmission() != 0) return false;',
    `  if (Wire.requestFrom((uint8_t)${address}, (uint8_t)${7 + driver.timeRegister - readFrom}) != ${7 + driver.timeRegister - readFrom}) return false;`,
    ...(driver.twelveHour === 'control' ? [
      '  const bool twelveHour = (Wire.read() & 0x08u) != 0;  // Control_1 12_24',
      `  ${Array.from({ length: driver.timeRegister - 1 }, () => 'Wire.read();').join(' ')}  // the other control registers`,
    ] : []),
    '  const uint8_t rawSecond = Wire.read();',
    '  const uint8_t rawMinute = Wire.read();',
    '  const uint8_t rawHour = Wire.read();',
    ...(driver.order === 'ds'
      ? ['  Wire.read();  // chip day-of-week; derive it from the validated date below', '  const uint8_t rawDay = Wire.read();']
      : ['  const uint8_t rawDay = Wire.read();', '  Wire.read();  // chip day-of-week; derive it from the validated date below']),
    '  const uint8_t rawMonth = Wire.read();',
    '  const uint8_t rawYear = Wire.read();',
    '',
    ...(driver.twelveHour ? [
      '  uint8_t hour;',
      `  if (${driver.twelveHour === 'hour' ? 'rawHour & 0x40u' : 'twelveHour'}) {`,
      '    hour = _rtcBcdToDec(rawHour & 0x1fu);',
      '    if (hour == 12u) hour = 0u;',
      '    if (rawHour & 0x20u) hour = (uint8_t)(hour + 12u);',
      '  } else {',
      '    hour = _rtcBcdToDec(rawHour & 0x3fu);',
      '  }',
    ] : ['  const uint8_t hour = _rtcBcdToDec(rawHour & 0x3fu);']),
    '  const uint8_t month = _rtcBcdToDec(rawMonth & 0x1fu);',
    driver.century
      ? '  const int16_t year = (int16_t)(2000 + _rtcBcdToDec(rawYear) + ((rawMonth & 0x80u) ? 100 : 0));'
      : '  const int16_t year = (int16_t)(2000 + _rtcBcdToDec(rawYear));',
    '  const uint8_t day = _rtcBcdToDec(rawDay & 0x3fu);',
    '  const uint8_t minute = _rtcBcdToDec(rawMinute & 0x7fu);',
    '  const uint8_t second = _rtcBcdToDec(rawSecond & 0x7fu);',
    '  if (!_rtcValidDateTime(year, month, day, hour, minute, second)) return false;',
    '',
    '  out.year = year; out.month = month; out.day = day;',
    '  out.hour = hour; out.minute = minute; out.second = second;',
    '  out.weekday = _rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day));',
    '  out.valid = true;',
    `  // Seconds bit 7 is ${driver.stoppedFlag}.`,
    '  oscillatorStopped = (rawSecond & 0x80u) != 0;',
    '  return true;',
    '}',
    '',
    `bool _rtcWrite${s}(int16_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute, uint8_t second) {`,
    `  if (!_rtcValidDateTime(year, month, day, hour, minute, second) || year < 2000 || year > ${lastYear}) return false;`,
    `  const uint8_t weekday = (uint8_t)(_rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day))${driver.order === 'ds' ? ' + 1u' : ''});`,
    ...(driver.control.length ? [
      `  Wire.beginTransmission(${address}); Wire.write((uint8_t)0x00);  // ${driver.controlNote}`,
      `  ${driver.control.map((value) => `Wire.write((uint8_t)${hexByte(value)});`).join(' ')}`,
      '  if (Wire.endTransmission() != 0) return false;',
    ] : []),
    `  Wire.beginTransmission(${address});`,
    `  Wire.write((uint8_t)${reg});`,
    '  // Seconds go in with bit 7 clear, which starts the clock and makes the reading trustworthy again.',
    '  Wire.write(_rtcDecToBcd(second)); Wire.write(_rtcDecToBcd(minute)); Wire.write(_rtcDecToBcd(hour));',
    driver.order === 'ds'
      ? '  Wire.write(_rtcDecToBcd(weekday)); Wire.write(_rtcDecToBcd(day));'
      : '  Wire.write(_rtcDecToBcd(day)); Wire.write(weekday);',
    driver.century
      ? '  Wire.write((uint8_t)(_rtcDecToBcd(month) | (year >= 2100 ? 0x80u : 0u)));'
      : '  Wire.write(_rtcDecToBcd(month));',
    '  Wire.write(_rtcDecToBcd((uint8_t)(year % 100)));',
    '  return Wire.endTransmission() == 0;',
    '}',
    '',
    ...rtcSerialSetCpp(`_rtcWrite${s}`),
  ]
}

/** The chip a driver is emitted for: the one named, or the DS3231 for a name this version has no driver for. */
function rtcDriverDevice(device: string): string {
  return device === DEFAULT_RTC_DEVICE || SIMPLE_RTC_DRIVERS[device] ? device : DEFAULT_RTC_DEVICE
}

/** The read call for the bench's clock chip: `(_RtcDateTime &out, bool &oscillatorStopped)`. */
export function rtcChipReadFn(device: string): string {
  return `_rtcRead${SIMPLE_RTC_DRIVERS[rtcDriverDevice(device)]?.suffix ?? 'Ds3231'}`
}

/**
 * The driver for the bench's clock chip: its read, its set, and the serial
 * reader that sets it. A sketch has one clock module, so it carries one.
 * `select` is `_i2cBus(0x70, 2);` for a module behind a multiplexer.
 */
export function rtcChipHelperCpp(device: string, select?: string): string[] {
  const driven = rtcDriverDevice(device)
  const simple = SIMPLE_RTC_DRIVERS[driven]
  const lines = simple ? simpleRtcHelperCpp(driven, simple) : ds3231HelperCpp()
  if (!select) return lines
  // A module on an I2C multiplexer channel: the read and the set, its only
  // transfers, each open the channel first (i2cMultiplexerCpp.ts).
  return lines.flatMap((line) => /^bool _rtc(?:Read|Write)\w*\(/.test(line) ? [line, `  ${select}`] : [line])
}
