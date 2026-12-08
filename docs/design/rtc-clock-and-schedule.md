# RTC clock and scheduled triggers

Status: implemented. The DS3231 set, read and Clock Display path is hardware-validated on one
classic ESP-32D DevKit v1 combination (2026-08-21); the DS3231 path stays experimental until the
[support matrix](../release/beta-support-matrix.md) records more. Open bench evidence is in the
[bench backlog, HW-13](../plans/bench-backlog.md#firmware-and-show-matrix).

A graph gets a wall clock: one look by day and another after dark, a sign that wakes at opening
time, a display that shows the real time. `t` is seconds since boot and cannot answer "is it 18:00
yet".

## Decisions

### The clock is a wire, not an ambient resource

`RTCInput` is an ordinary node. Its primary `DateTime` output carries the complete reading and health
over one typed wire to `ClockDisplay`, `FormatDateTime` and `ScheduleTrigger`. Scalar outputs remain
for animation and diagnostics. (`ScheduleTrigger` once took seven scalars on separate ports; left
unwired they failed silently, so a Weekdays schedule never ran and Trigger mode fired on the first
day only.)

A scene-wide singleton clock was rejected: it would be the only invisible data dependency in the
app, invisible to the cycle guard, Graph Health attribution and the group registry. A port means a
schedule inside a pattern group works with no new machinery. To exercise a 3 a.m. behaviour at 2
p.m., give the schedule a Manual clock seeded just before the time.

`RTCInput` is **not** a singleton. Two software sources are two independent clocks; two DS3231
sources read the same module. "The current time" is per node. Two NTP clocks in different zones work
on the UNO R4 WiFi only: an ESP core holds one zone per chip.

### A library Clock, and the DS3231 as its provider

The node (type id `RTCInput`) is a library node labelled **Clock**, as **Audio** is for a microphone.
Compile Time, Manual and NTP need no part. The DS3231 is its own hardware-only bench part,
`RtcModule` (no ports, hidden on the canvas, `state/peripherals/rtcModule.ts`): it holds the
breakout's `partId` and I2C pins, and a Clock set to DS3231 reads the one on its board
(`rtcModuleIn`). With one module in a multi-board project, `boardPartition` anchors every DS3231
Clock to that module's board and the reading crosses a board link as a `datetime`; with modules on
several boards each board reads its own.

Adding a DS3231 from the Clocks shelf adds a Clock set to DS3231 when the graph has none
(`ensureRootClockNode`). A wired DS3231 Clock with no module on its board is a deploy-gate error
whose repair, **Add a clock module**, puts the module on the board's I2C bus
(`addRtcModuleToBoard`); a module no Clock reads is a warning. Saves from before drop the Clock's old
`partId`, `sdaPin`, `sclPin` and `boardId` on load without migration.

### Time sources: software clock, optional NTP, or a DS3231

`timeSource` picks how firmware seeds its clock:

| Source | Seed | `valid` | `synced` | `stale` |
|---|---|---|---|---|
| `Compile Time` | the sketch's `__DATE__` / `__TIME__` build stamp | true | false | true |
| `Manual` | the entered start date and time | true once the seed parses | false | true |
| `NTP` | build stamp, then the network epoch once it arrives | true | from an SNTP sync until none for 4 h | the opposite of `synced` |
| `DS3231` | battery-backed I2C calendar registers | true after a valid read | true when OSF is clear | true when OSF is set or a later read fails |

The first three run the **same** free-running software clock: a `millis()` delta accumulated into a
64-bit millisecond counter over a civil-date base. NTP is a correction on top. On the ESP cores
(`FLS_NET_SNTP`), `configTzTime(tz, server)` (ESP32) or `configTime(tz, server)` (ESP8266) runs once
the link is up, and the sketch then reads `localtime_r(time(nullptr))`; an epoch below `946684800`
(2000-01-01) means "not synced yet". The UNO R4 WiFi has no SNTP client in `WiFiS3`, so the RTC runs
its own exchange over `WiFiUDP`: one 48-byte request every 10 s until the first reply, then every 15
minutes, the reply rebased from 1900 to 1970 and carried by `millis()`; the zone rule is applied by
`_rtcTzOffset` and the civil date by `_rtcCivilFromDays`.

NTP works in every firmware output (normal, show, SD player): the network comes from
`src/codegen/peripherals/networkCpp.ts` (see [networking](networking.md)), and in a show or player
the RTC's control-graph emission carries those blocks. NTP runs from the build stamp immediately,
flagged `synced: false, stale: true`, so a board with a bad password shows a wrong-but-moving clock
that announces itself rather than a dead one. Synced follows SNTP's own report, not the Wi-Fi link
(`_netSntpSynced`: `sntp_get_sync_status` on the ESP32, `settimeofday_cb` on the ESP8266, the last
answer on the UNO R4), so a router that reboots leaves it alone. `ScheduleTrigger.requireSync` says "don't act until the
time is trustworthy".

An impossible seed (Manual `2026-02-31`) leaves the clock unseeded and every output at zero with
`valid: false` in both runtimes. Downstream nodes gate on `valid`.

**DS3231.** For an offline installation that must survive a power cut. Firmware uses Arduino's `Wire`
and decodes the registers itself (no RTClib), reading fixed address `0x68` on the module's SDA/SCL
pins (default pair of the board). Status register bit 7 (OSF, oscillator stop) maps to `stale`;
`synced` is true only when OSF is clear. A module that disappears after reading successfully keeps
its last good sample visible but stale; a module absent from boot stays invalid. Firmware never
writes the module automatically: a deliberate **Set from computer** action sends one validated UTC
timestamp over the selected USB serial port, writes the calendar and clears OSF. A normal reboot
therefore never overwrites battery-backed time. The module keeps UTC, and the Clock shows it in its
`timeZone` through `_rtcTzOffset`, daylight saving included, on every core. In the SD player the
transfer reader owns serial and hands `FLS_RTC_SET` lines to the clock. A module set by a version
before this rule holds local time: set it from the computer once after uploading.

### Time zones: POSIX rules, daylight saving included

An NTP or clock-module Clock's `timeZone` is an id from `state/peripherals/timeZones.ts`: a curated IANA zone
(`Europe/London`) mapped to its POSIX TZ string (`GMT0BST,M3.5.0/1,M10.5.0`), or a fixed offset
(`UTC`, `UTC+05:30`). There is no zone database on the board. Only the `Mm.w.d/time` form with times
inside the day is used, so zones whose rules need more (Israel, Chile, Egypt, Morocco) are reached
through a fixed offset rather than a rule that is wrong part of the year. `timeZones.test.ts` holds
every curated rule and city to `Intl` across two years of switches, so a tzdata change fails a test
rather than shipping a wrong hour.

The ESP cores take the string and keep local time. The UNO R4 WiFi applies it with `_rtcTzOffset`,
which a host `g++` test holds to the preview's `posixUtcOffsetSeconds`. Graph Health warns when an
ESP board's NTP clocks name different zones. An id nothing names runs as UTC in both runtimes, with a
warning.

### Preview mirrors the configured source

`rtcPreviewSnapshot` (`src/state/peripherals/rtc.ts`) previews what the selected source produces on
device:

- **Manual** seeds from the entered time and runs forward using preview `t` as the stand-in for
  `millis()`; an impossible seed is fully invalid. It stays unsynced and stale. It doubles as the
  schedule simulator: seed 17:59:50 and watch an 18:00 window open.
- **NTP** shows the time in the Clock's zone, DST included, by the same POSIX rule the board gets.
- **DS3231** shows the browser's UTC time in the Clock's zone, synced, as a healthy module would.
- **Compile Time** previews as the browser's local clock, deliberately unsynced and stale, so a Clock
  Display using DateTime shows dashes.

`RtcInputBody` renders the evaluator's published outputs (via `previewStore`), not a second clock
read, so the on-node readout cannot disagree with downstream nodes.

### Schedule semantics

`ScheduleTrigger` has two modes:

- **Window**: `active` is high between start and end. A start later than the end **wraps past
  midnight** (22:00 to 06:00 is one window). `progress` runs 0 to 1 across the window, measured
  across the wrap, so a schedule can drive a fade. `start` and `end` pulse on the transitions.
- **Trigger**: one pulse at the start time, at most once per calendar day.

Both are gated by `dayMode` (`Every day`, `Weekdays`, `Weekends`, `Custom`) and the `enable` input.
Start and end are 24-hour `HH:MM` text with optional seconds; `src/nodes/signal/schedule.ts` parses
them for every reader (`scheduleTimeSeconds`), and an unreadable field falls back to its default
(18:00 or 23:00) with a Graph Health warning. Unwired, the schedule has no clock and every output
stays low. Each other field is read only by the rule that needs it: Synced by `requireSync`, the
weekday by a day rule, the date by Trigger mode.

Four edge rules both runtimes implement identically, because getting them wrong fires at boot or
misses a day:

- **No first-frame pulse.** Trigger mode needs a previous sample below the start time to fire.
- **A new calendar day means "the whole day lies ahead".** Otherwise a board that boots at 23:00 and
  crosses midnight compares against yesterday's seconds-of-day.
- **Only a trusted sample is remembered.** When the clock is not ready or `requireSync` is unmet, the
  stored sample is cleared, so the first frame after a sync is a fresh start.
- **A clock that steps starts fresh.** When the clock moves more than 2 s away from the wall time
  between two samples (NTP landing, a correction, Set from computer), or Synced changes, Trigger mode
  forgets its previous sample, so a step across the start time never fires it
  (`scheduleClockStepped`).

### Parity rules

Preview and firmware agree on: one parse of each time field; window wrap, `progress` span, day
gating, the `requireSync` gate and the four edge rules; and the date arithmetic (civil days from
date, date from civil days, weekday), ported to C++ in `rtcHelperCpp()` against the same leap-year
rule as `rtc.ts`. They differ on drift and hardware status: the browser clock is correct by
construction, the firmware software clock is an uncompensated `millis()` accumulation (drift
unmeasured), and DS3231 firmware reports invalid or stale from the real module.

### `ClockDisplay` renders the clock

Eight modes: four digital layouts (`HH:MM`, `HH:MM:SS`, 12-hour, time plus date), two analog (with
and without date), and Stopwatch and Timer faces that ignore the RTC and draw a wired `seconds`
float. The transport is the `Timer` signal node (mode, Run, Reset, Duration; outputs `seconds` and
`done`). Clock Display composites over an optional `base` frame and outputs only `frame`.

A clock's string is assembled at runtime, so the sketch carries a glyph lookup table **generated
from the shared `src/nodes/shared/font.ts`** along with every string extent, so preview and firmware
layout cannot drift. The hookup is one `DateTime` wire; clock modes display it only while the reading
is valid, synced and not stale. Unwired, both runtimes render `--:--` (no implicit browser-clock
fallback).

## Validation

`validateGraph.ts` blocks NTP on boards without a radio and no wired link, requires an NTP server
when NTP is selected, asks the Board for its Wi-Fi name (see [networking](networking.md)), flags
incomplete schedule setups, and warns about a `ClockDisplay` with no time source wired. Each has a
repair line in Graph Health. The Wi-Fi credentials are the Board's, kept browser-local, and never
travel with the graph.

## Out of scope

- Other RTC hardware (DS1307, PCF8523, RV-3028), and a full timezone database on the board.
- Sunrise and sunset (needs a location and almanac) and date-range schedules; the day gate is
  weekday-based.
- A shared scene clock resource.
- Helper time as a source: the browser clock is the preview clock.
