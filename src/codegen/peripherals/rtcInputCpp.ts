// One Clock node's loop, shared by the normal sketch and template control graphs.
// Compile Time, Manual and DS3231 are local; DS3231 reads the module on the
// bench (state/peripherals/rtcModule.ts). NTP needs the sketch's network:
// the normal sketch starts it beside Art-Net, and a control graph carries the
// same bootstrap with the clock, so a show or SD player keeps real time too.
import type { StudioNode } from '../../state/graphStore'
import { cppStringLiteral } from '../cppLiterals'
import { sanitizePin } from '../hardwarePins'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { rtcI2cPinsForProfile } from '../../build/pins/rtcPins'
import { DEFAULT_RTC_DEVICE } from '../../state/peripherals/rtcDevices'
import { rtcChipHelperCpp, rtcChipReadFn, rtcHelperCpp } from './rtcCpp'
import { RTC_NTP_STALE_MS, networkSketchCpp } from './networkCpp'
import { i2cBusBehind } from './pinProvidersCpp'
import { rtcModuleDevice, rtcModuleIn } from '../../state/peripherals/rtcModule'
import {
  clockTimeZone, parsePosixTimeZone, posixTimeZoneFor, type PosixTimeZone,
} from '../../state/peripherals/timeZones'
import type { ControlInputEmission } from '../controlInputCpp'

export const RTC_CONTROL_OUTPUTS: Record<string, 'bool' | 'float'> = {
  valid: 'bool', synced: 'bool', stale: 'bool', weekend: 'bool',
  hour: 'float', minute: 'float', second: 'float', weekday: 'float',
  day: 'float', month: 'float', year: 'float', secondsOfDay: 'float',
}

export function rtcTimeSource(properties: Record<string, unknown>): string {
  return String(properties.timeSource ?? 'Compile Time')
}

/**
 * A Clock's time zone for the sketch: the POSIX string the ESP cores are
 * handed, and its parsed rule, which the UNO R4 WiFi branch evaluates itself.
 * The string comes from the app's own table, never the saved text, and is
 * parsed again here so nothing outside the subset reaches C++; an id nothing
 * names runs as UTC, as the preview does.
 */
export function rtcTimeZoneCpp(properties: Record<string, unknown>): { posix: string; zone: PosixTimeZone } {
  const posix = posixTimeZoneFor(clockTimeZone(properties))
  const zone = posix ? parsePosixTimeZone(posix) : null
  return posix && zone ? { posix, zone } : { posix: 'UTC0', zone: { standardOffset: 0, daylight: null } }
}

/** Seconds east of UTC at the instant `utc` names, as a C++ expression. */
function zoneOffsetCpp(zone: PosixTimeZone, utc: string): string {
  if (!zone.daylight) return String(zone.standardOffset)
  const { offset, start, end } = zone.daylight
  return `_rtcTzOffset(${utc}, ${zone.standardOffset}, ${offset}, `
    + `${start.month}, ${start.week}, ${start.weekday}, ${start.seconds}, `
    + `${end.month}, ${end.week}, ${end.weekday}, ${end.seconds})`
}

/** The struct a display reads. Scalar ports stay on `RTC_CONTROL_OUTPUTS`. */
export function rtcDateTimeSymbol(id: string): string {
  return `n_${id}_dateTime`
}

export function rtcInputLoopCpp(
  id: string, p: Record<string, unknown>, v: (port: string) => string,
  /** The chip on the bench's clock module, for a Clock that reads it. */
  device: string = DEFAULT_RTC_DEVICE,
): string[] {
  const rawInt = (value: unknown, def: number) => {
    const n = Math.round(Number(value))
    return Number.isFinite(n) ? n : def
  }
  const source = rtcTimeSource(p)
  const startYear = rawInt(p.startYear, 2026)
  const startMonth = rawInt(p.startMonth, 1)
  const startDay = rawInt(p.startDay, 1)
  const startHour = rawInt(p.startHour, 12)
  const startMinute = rawInt(p.startMinute, 0)
  const startSecond = rawInt(p.startSecond, 0)
  const timeZone = rtcTimeZoneCpp(p)
  const ntpServer = cppStringLiteral(p.ntpServer ?? 'pool.ntp.org')
  const ntp = source === 'NTP'
  const ds3231 = source === 'DS3231'
  const lines: string[] = []
  const ln = (line: string) => { lines.push(line) }
  ln(`  static bool _rtcInit_${id} = false, _rtcSeedValid_${id} = false;`)
  if (ntp) ln(`  static bool _rtcNtpConfigured_${id} = false;`)
  ln(`  static int32_t _rtcBaseDays_${id} = 0;`)
  ln(`  static uint32_t _rtcBaseSeconds_${id} = 0, _rtcLastMillis_${id} = 0;`)
  ln(`  static uint64_t _rtcElapsedMillis_${id} = 0;`)
  ln(`  if (!_rtcInit_${id}) {`)
  if (source === 'Manual') {
    ln(`    _rtcSeedValid_${id} = _rtcValidDateTime(${startYear}, ${startMonth}, ${startDay}, ${startHour}, ${startMinute}, ${startSecond});`)
    ln(`    if (_rtcSeedValid_${id}) {`)
    ln(`      _rtcBaseDays_${id} = _rtcDaysFromCivil(${startYear}, ${startMonth}, ${startDay});`)
    ln(`      _rtcBaseSeconds_${id} = (uint32_t)(${startHour}) * 3600u + (uint32_t)(${startMinute}) * 60u + (uint32_t)(${startSecond});`)
    ln(`    }`)
  } else if (!ds3231) {
    ln(`    _RtcDateTime _rtcBuild_${id};`)
    ln(`    _rtcSeedValid_${id} = _rtcParseBuildStamp(__DATE__, __TIME__, _rtcBuild_${id});`)
    ln(`    if (_rtcSeedValid_${id}) {`)
    ln(`      _rtcBaseDays_${id} = _rtcDaysFromCivil(_rtcBuild_${id}.year, _rtcBuild_${id}.month, _rtcBuild_${id}.day);`)
    ln(`      _rtcBaseSeconds_${id} = (uint32_t)_rtcBuild_${id}.hour * 3600u + (uint32_t)_rtcBuild_${id}.minute * 60u + (uint32_t)_rtcBuild_${id}.second;`)
    ln(`    }`)
  }
  ln(`    _rtcLastMillis_${id} = millis();`)
  ln(`    _rtcInit_${id} = true;`)
  ln(`  }`)
  ln(`  bool ${v('valid')} = false, ${v('synced')} = false, ${v('stale')} = false, ${v('weekend')} = false;`)
  ln(`  float ${v('hour')} = 0.0f, ${v('minute')} = 0.0f, ${v('second')} = 0.0f;`)
  ln(`  float ${v('weekday')} = 0.0f, ${v('day')} = 0.0f, ${v('month')} = 0.0f, ${v('year')} = 0.0f;`)
  ln(`  float ${v('secondsOfDay')} = 0.0f;`)
  ln(`  if (_rtcSeedValid_${id}) {`)
  ln(`    uint32_t _rtcNowMs_${id} = millis();`)
  ln(`    _rtcElapsedMillis_${id} += (uint32_t)(_rtcNowMs_${id} - _rtcLastMillis_${id});`)
  ln(`    _rtcLastMillis_${id} = _rtcNowMs_${id};`)
  ln(`    uint64_t _rtcWholeSeconds_${id} = _rtcElapsedMillis_${id} / 1000ull;`)
  ln(`    uint32_t _rtcMillisRema_${id} = (uint32_t)(_rtcElapsedMillis_${id} % 1000ull);`)
  ln(`    uint64_t _rtcTotalSeconds_${id} = (uint64_t)_rtcBaseSeconds_${id} + _rtcWholeSeconds_${id};`)
  ln(`    int32_t _rtcDays_${id} = _rtcBaseDays_${id} + (int32_t)(_rtcTotalSeconds_${id} / 86400ull);`)
  ln(`    uint32_t _rtcSecondsOfDay_${id} = (uint32_t)(_rtcTotalSeconds_${id} % 86400ull);`)
  ln(`    int16_t _rtcYear_${id}; uint8_t _rtcMonth_${id}, _rtcDay_${id};`)
  ln(`    _rtcCivilFromDays(_rtcDays_${id}, _rtcYear_${id}, _rtcMonth_${id}, _rtcDay_${id});`)
  ln(`    uint8_t _rtcWeekday_${id} = _rtcWeekdayFromDays(_rtcDays_${id});`)
  ln(`    ${v('valid')} = true;`)
  ln(`    ${v('synced')} = false;`)
  ln(`    ${v('stale')} = true;`)
  ln(`    ${v('hour')} = (float)(_rtcSecondsOfDay_${id} / 3600u);`)
  ln(`    ${v('minute')} = (float)((_rtcSecondsOfDay_${id} / 60u) % 60u);`)
  ln(`    ${v('second')} = (float)(_rtcSecondsOfDay_${id} % 60u);`)
  ln(`    ${v('weekday')} = (float)_rtcWeekday_${id};`)
  ln(`    ${v('day')} = (float)_rtcDay_${id};`)
  ln(`    ${v('month')} = (float)_rtcMonth_${id};`)
  ln(`    ${v('year')} = (float)_rtcYear_${id};`)
  ln(`    ${v('secondsOfDay')} = (float)_rtcSecondsOfDay_${id} + _rtcMillisRema_${id} / 1000.0f;`)
  ln(`    ${v('weekend')} = _rtcWeekday_${id} == 0 || _rtcWeekday_${id} == 6;`)
  ln(`  }`)
  if (ntp) {
    ln(`  _netEnsureConnected();`)
    // The ESP cores keep civil time themselves once they have the server and
    // the zone's POSIX string, daylight saving included; the UNO R4 WiFi
    // (WiFiS3) has the socket but no SNTP client, so the second branch runs
    // the exchange itself, holds the epoch it got and applies the zone's rule.
    ln(`#if FLS_NET_SUPPORTED && FLS_NET_SNTP`)
    ln(`  if (_netConnected() && !_rtcNtpConfigured_${id}) {`)
    ln(`#if defined(ESP32)`)
    ln(`    configTzTime(${cppStringLiteral(timeZone.posix)}, ${ntpServer});`)
    ln(`#else`)
    ln(`    configTime(${cppStringLiteral(timeZone.posix)}, ${ntpServer});`)
    ln(`#endif`)
    ln(`    _rtcNtpConfigured_${id} = true;`)
    ln(`  }`)
    ln(`  time_t _rtcEpoch_${id} = time(nullptr);`)
    ln(`  if (_rtcEpoch_${id} >= 946684800) {`)
    ln(`    struct tm _rtcTm_${id};`)
    ln(`    localtime_r(&_rtcEpoch_${id}, &_rtcTm_${id});`)
    ln(`    ${v('valid')} = true;`)
    // Synced follows SNTP itself: from a sync until none has landed for
    // RTC_NTP_STALE_MS, so a router that reboots leaves it alone.
    ln(`    ${v('synced')} = _netSntpSynced();`)
    ln(`    ${v('stale')} = !${v('synced')};`)
    ln(`    ${v('hour')} = (float)_rtcTm_${id}.tm_hour;`)
    ln(`    ${v('minute')} = (float)_rtcTm_${id}.tm_min;`)
    ln(`    ${v('second')} = (float)_rtcTm_${id}.tm_sec;`)
    ln(`    ${v('weekday')} = (float)_rtcTm_${id}.tm_wday;`)
    ln(`    ${v('day')} = (float)_rtcTm_${id}.tm_mday;`)
    ln(`    ${v('month')} = (float)(_rtcTm_${id}.tm_mon + 1);`)
    ln(`    ${v('year')} = (float)(_rtcTm_${id}.tm_year + 1900);`)
    ln(`    ${v('secondsOfDay')} = (float)(_rtcTm_${id}.tm_hour * 3600 + _rtcTm_${id}.tm_min * 60 + _rtcTm_${id}.tm_sec);`)
    ln(`    ${v('weekend')} = _rtcTm_${id}.tm_wday == 0 || _rtcTm_${id}.tm_wday == 6;`)
    ln(`  }`)
    ln(`#elif FLS_NET_SUPPORTED`)
    ln(`  // SNTP over WiFiUDP: one 48-byte request, the transmit timestamp of the`)
    ln(`  // reply (bytes 40-43, seconds since 1900) rebased to 1970, then kept by`)
    ln(`  // millis() and refreshed every 15 minutes. A request every 10 s until`)
    ln(`  // the first reply lands; a server that never answers leaves the clock`)
    ln(`  // on its compile-time seed above.`)
    ln(`  static WiFiUDP _rtcNtpUdp_${id};`)
    ln(`  static uint32_t _rtcNtpEpoch_${id} = 0, _rtcNtpAtMs_${id} = 0, _rtcNtpLastReqMs_${id} = 0;`)
    ln(`  static bool _rtcNtpUdpBegun_${id} = false;`)
    ln(`  if (_netConnected()) {`)
    ln(`    uint32_t _rtcNtpNow_${id} = millis();`)
    ln(`    if (!_rtcNtpUdpBegun_${id}) {`)
    ln(`      _rtcNtpUdp_${id}.begin(2390);`)
    ln(`      _rtcNtpUdpBegun_${id} = true;`)
    ln(`    }`)
    ln(`    uint32_t _rtcNtpInterval_${id} = _rtcNtpEpoch_${id} != 0 ? 900000u : 10000u;`)
    ln(`    if (_rtcNtpLastReqMs_${id} == 0 || (uint32_t)(_rtcNtpNow_${id} - _rtcNtpLastReqMs_${id}) >= _rtcNtpInterval_${id}) {`)
    ln(`      uint8_t _rtcNtpRequest_${id}[48] = { 0x1B };  // LI 0, version 3, mode client`)
    ln(`      _rtcNtpUdp_${id}.beginPacket(${ntpServer}, 123);`)
    ln(`      _rtcNtpUdp_${id}.write(_rtcNtpRequest_${id}, 48);`)
    ln(`      _rtcNtpUdp_${id}.endPacket();`)
    ln(`      _rtcNtpLastReqMs_${id} = _rtcNtpNow_${id} != 0 ? _rtcNtpNow_${id} : 1u;`)
    ln(`    }`)
    ln(`    int _rtcNtpSize_${id} = _rtcNtpUdp_${id}.parsePacket();`)
    ln(`    uint8_t _rtcNtpReply_${id}[48];`)
    ln(`    if (_rtcNtpSize_${id} >= 48) _rtcNtpUdp_${id}.read(_rtcNtpReply_${id}, 48);`)
    ln(`    while (_rtcNtpUdp_${id}.available() > 0) (void)_rtcNtpUdp_${id}.read();  // an unread tail would block every later packet (ESP32 core)`)
    ln(`    if (_rtcNtpSize_${id} >= 48) {`)
    ln(`      uint32_t _rtcNtpSeconds1900_${id} = ((uint32_t)_rtcNtpReply_${id}[40] << 24) | ((uint32_t)_rtcNtpReply_${id}[41] << 16)`)
    ln(`        | ((uint32_t)_rtcNtpReply_${id}[42] << 8) | (uint32_t)_rtcNtpReply_${id}[43];`)
    ln(`      if (_rtcNtpSeconds1900_${id} > 2208988800UL) {`)
    ln(`        _rtcNtpEpoch_${id} = _rtcNtpSeconds1900_${id} - 2208988800UL;`)
    ln(`        _rtcNtpAtMs_${id} = _rtcNtpNow_${id};`)
    ln(`      }`)
    ln(`    }`)
    ln(`  }`)
    ln(`  if (_rtcNtpEpoch_${id} != 0) {`)
    ln(`    int64_t _rtcNtpUtc_${id} = (int64_t)_rtcNtpEpoch_${id} + (int64_t)((uint32_t)(millis() - _rtcNtpAtMs_${id}) / 1000u);`)
    ln(`    int64_t _rtcNtpLocal_${id} = _rtcNtpUtc_${id} + ${zoneOffsetCpp(timeZone.zone, `_rtcNtpUtc_${id}`)};`)
    ln(`    int32_t _rtcNtpDays_${id} = (int32_t)(_rtcNtpLocal_${id} / 86400);`)
    ln(`    uint32_t _rtcNtpSecondsOfDay_${id} = (uint32_t)(_rtcNtpLocal_${id} % 86400);`)
    ln(`    int16_t _rtcNtpYear_${id}; uint8_t _rtcNtpMonth_${id}, _rtcNtpDay_${id};`)
    ln(`    _rtcCivilFromDays(_rtcNtpDays_${id}, _rtcNtpYear_${id}, _rtcNtpMonth_${id}, _rtcNtpDay_${id});`)
    ln(`    uint8_t _rtcNtpWeekday_${id} = _rtcWeekdayFromDays(_rtcNtpDays_${id});`)
    ln(`    ${v('valid')} = true;`)
    ln(`    ${v('synced')} = (uint32_t)(millis() - _rtcNtpAtMs_${id}) < ${RTC_NTP_STALE_MS}u;`)
    ln(`    ${v('stale')} = !${v('synced')};`)
    ln(`    ${v('hour')} = (float)(_rtcNtpSecondsOfDay_${id} / 3600u);`)
    ln(`    ${v('minute')} = (float)((_rtcNtpSecondsOfDay_${id} / 60u) % 60u);`)
    ln(`    ${v('second')} = (float)(_rtcNtpSecondsOfDay_${id} % 60u);`)
    ln(`    ${v('weekday')} = (float)_rtcNtpWeekday_${id};`)
    ln(`    ${v('day')} = (float)_rtcNtpDay_${id};`)
    ln(`    ${v('month')} = (float)_rtcNtpMonth_${id};`)
    ln(`    ${v('year')} = (float)_rtcNtpYear_${id};`)
    ln(`    ${v('secondsOfDay')} = (float)_rtcNtpSecondsOfDay_${id};`)
    ln(`    ${v('weekend')} = _rtcNtpWeekday_${id} == 0 || _rtcNtpWeekday_${id} == 6;`)
    ln(`  }`)
    ln(`#endif`)
  }
  if (ds3231) {
    ln(`  static _RtcDateTime _rtcChip_${id};`)
    ln(`  static bool _rtcChipValid_${id} = false, _rtcChipStale_${id} = true, _rtcChipAttempted_${id} = false;`)
    ln(`  static uint32_t _rtcChipLastRead_${id} = 0;`)
    ln(`  uint32_t _rtcChipNow_${id} = millis();`)
    ln(`  if (!_rtcChipAttempted_${id} || (uint32_t)(_rtcChipNow_${id} - _rtcChipLastRead_${id}) >= 250u) {`)
    ln(`    _RtcDateTime _rtcCandidate_${id}; bool _rtcOscillatorStopped_${id} = true;`)
    ln(`    if (${rtcChipReadFn(device)}(_rtcCandidate_${id}, _rtcOscillatorStopped_${id})) {`)
    ln(`      _rtcChip_${id} = _rtcCandidate_${id};`)
    ln(`      _rtcChipValid_${id} = true;`)
    ln(`      _rtcChipStale_${id} = _rtcOscillatorStopped_${id};`)
    ln(`    } else if (_rtcChipValid_${id}) {`)
    ln(`      _rtcChipStale_${id} = true;  // retain the last good sample through a transient bus failure`)
    ln(`    }`)
    ln(`    _rtcChipAttempted_${id} = true;`)
    ln(`    _rtcChipLastRead_${id} = _rtcChipNow_${id};`)
    ln(`  }`)
    ln(`  if (_rtcChipValid_${id}) {`)
    // The chip keeps UTC ("Set from computer" writes UTC), so daylight saving
    // is this clock's zone rule applied at each read, as on the R4's NTP branch.
    ln(`    int64_t _rtcChipUtc_${id} = (int64_t)_rtcDaysFromCivil(_rtcChip_${id}.year, _rtcChip_${id}.month, _rtcChip_${id}.day) * 86400`)
    ln(`      + (int64_t)_rtcChip_${id}.hour * 3600 + (int64_t)_rtcChip_${id}.minute * 60 + (int64_t)_rtcChip_${id}.second;`)
    ln(`    int64_t _rtcChipLocal_${id} = _rtcChipUtc_${id} + ${zoneOffsetCpp(timeZone.zone, `_rtcChipUtc_${id}`)};`)
    ln(`    int32_t _rtcChipDays_${id} = (int32_t)(_rtcChipLocal_${id} / 86400);`)
    ln(`    uint32_t _rtcChipSecondsOfDay_${id} = (uint32_t)(_rtcChipLocal_${id} % 86400);`)
    ln(`    int16_t _rtcChipYear_${id}; uint8_t _rtcChipMonth_${id}, _rtcChipDay_${id};`)
    ln(`    _rtcCivilFromDays(_rtcChipDays_${id}, _rtcChipYear_${id}, _rtcChipMonth_${id}, _rtcChipDay_${id});`)
    ln(`    uint8_t _rtcChipWeekday_${id} = _rtcWeekdayFromDays(_rtcChipDays_${id});`)
    ln(`    ${v('valid')} = true;`)
    ln(`    ${v('synced')} = !_rtcChipStale_${id};`)
    ln(`    ${v('stale')} = _rtcChipStale_${id};`)
    ln(`    ${v('hour')} = (float)(_rtcChipSecondsOfDay_${id} / 3600u);`)
    ln(`    ${v('minute')} = (float)((_rtcChipSecondsOfDay_${id} / 60u) % 60u);`)
    ln(`    ${v('second')} = (float)(_rtcChipSecondsOfDay_${id} % 60u);`)
    ln(`    ${v('weekday')} = (float)_rtcChipWeekday_${id};`)
    ln(`    ${v('day')} = (float)_rtcChipDay_${id};`)
    ln(`    ${v('month')} = (float)_rtcChipMonth_${id};`)
    ln(`    ${v('year')} = (float)_rtcChipYear_${id};`)
    ln(`    ${v('secondsOfDay')} = (float)_rtcChipSecondsOfDay_${id};`)
    ln(`    ${v('weekend')} = _rtcChipWeekday_${id} == 0 || _rtcChipWeekday_${id} == 6;`)
    ln(`  }`)
  }
  ln(`  _RtcDateTimeValue ${v('dateTime')} = { ${v('valid')}, ${v('synced')}, ${v('stale')}, ${v('hour')}, ${v('minute')}, ${v('second')}, ${v('weekday')}, ${v('day')}, ${v('month')}, ${v('year')}, ${v('secondsOfDay')}, ${v('weekend')} };`)
  return lines
}

/**
 * An RTC as a control-graph producer.
 *
 * An NTP clock carries the sketch's network with it: the same headers,
 * bootstrap and setup line the normal sketch emits, built from the whole graph
 * so a wired link on the bench is found, and from the Board's network
 * identity so two NTP clocks share one connection. The caller dedupes those
 * blocks, which is why every NTP clock in a graph emits identical ones.
 */
export function rtcControlEmission(
  id: string,
  properties: Record<string, unknown>,
  nodes: readonly StudioNode[],
  serialSet: boolean,
): ControlInputEmission {
  const source = rtcTimeSource(properties)
  const ds3231 = source === 'DS3231'
  const v = (port: string) => `n_${id}_${port}`
  const device = rtcModuleDevice(nodes)
  const loop = rtcInputLoopCpp(id, properties, v, device)
  if (ds3231 && serialSet) loop.push('  _rtcHandleSerialSet();')
  const setup: string[] = []
  const includes: string[] = []
  // A module behind an I2C multiplexer opens its channel in its own read and set.
  const moduleNode = ds3231 ? rtcModuleIn(nodes) : null
  const bus = moduleNode ? i2cBusBehind(nodes, moduleNode) : null
  const helpers = [rtcHelperCpp().join('\n'), ...(ds3231 ? [rtcChipHelperCpp(device, bus?.select).join('\n')] : [])]
  // This clock is itself a network user; the connection is the Board's.
  if (source === 'NTP') {
    const network = networkSketchCpp(nodes)
    includes.push(network.include)
    helpers.push(network.bootstrap)
    setup.push(...network.setup)
  }
  if (ds3231) {
    // The pins are the DS3231 module's, the provider on the bench; with none
    // (which validation refuses) the board's own Wire pair stands in.
    // Behind a multiplexer, the bus is the multiplexer's.
    const module = (bus?.multiplexer ?? moduleNode)?.data.properties as Record<string, unknown> | undefined
    const board = selectedPhysicalBoardProfile(nodes)
    const boardPins = rtcI2cPinsForProfile(board ?? undefined)
    const sda = sanitizePin(module?.sdaPin, boardPins?.sda.arduinoPin ?? 21)
    const scl = sanitizePin(module?.sclPin, boardPins?.scl.arduinoPin ?? 22)
    const explicit = !board || board.targetFamilies.some((family) => family === 'esp8266' || family.startsWith('esp32'))
    setup.push(explicit
      ? `  Wire.begin(${sda}, ${scl});  // I2C pins from the parts on the bus`
      : '  Wire.begin();  // I2C parts on the board\'s default SDA/SCL pins')
    includes.push('#include <Wire.h>')
  }
  return { setup, loop, outputs: { ...RTC_CONTROL_OUTPUTS }, helpers, includes, ...(bus ? { i2cMultiplexers: [bus.address] } : {}) }
}
