# RTC clock and scheduled triggers — design note

Status: implemented; DS3231 set/read/Clock Display path hardware-validated on
one classic ESP-32D DevKit v1 combination (2026-08-21) · Owner: app ·
Date: 2026-08-02

Gives a graph a wall clock: an installation can run one look during the day and
another after dark, a sign can wake at opening time, a display can show the
actual time. Studio had no notion of real time before this — `t` is seconds
since boot, which cannot answer "is it 18:00 yet."

Shipped across `8791069`, `38853e8`, `8bb51b0` (#125), `2ab9ca4` (#126),
`1fb7083` (#127), and `063fbaa`. Written after implementation, so it records the
contract as built.

## Decisions

### The clock is a wire, not an ambient resource

`RTCInput` is an ordinary node with ordinary outputs. Its primary `DateTime`
output carries the complete reading and health state over one typed wire to
`ClockDisplay`, `FormatDateTime` and `ScheduleTrigger`. The scalar outputs
remain available for animation and diagnostics. `ScheduleTrigger` used to take
seven of them on separate ports, and left unwired they failed silently: no
Day/Month/Year froze Trigger mode's once-a-day key, so it fired on the first
day only, and no Weekday read Sunday, so a Weekdays schedule never ran.

Rejected: a scene-wide singleton clock that schedule nodes read implicitly.
An implicit global would have been less wiring, but it would also have been the
only invisible data dependency in the app, invisible to the cycle guard, to
Graph Health's node attribution, and to the group registry. Making it a port
means a schedule inside a pattern group works with no new machinery. To exercise
a 3 a.m. behaviour at 2 p.m., give the schedule a Manual RTC seeded just before
the time (see "Preview mirrors the configured source").

Consequence to keep in mind: `RTCInput` is **not** a singleton. Two software
sources are two independent clocks, while two DS3231 sources read the same
module. The per-node model is intentional (a Manual rehearsal clock beside a
real one is a real installation shape), but it means "the current time" is
per-node, not per-scene. Two NTP clocks in different time zones work on the
UNO R4 WiFi only: an ESP core holds one zone per chip (see "Time zones" below).

### A library Clock, and the DS3231 as its provider

Since 2026-11-10 the node (type id still `RTCInput`) is a library node
labelled **Clock**, the way **Audio** is the library node for a microphone
(`state/audio/audioCapabilities.ts`). Compile Time, Manual and NTP need no
part, so an NTP clock no longer asks for a module the user does not own. The
DS3231 is its own bench part, `RtcModule` (hardware-only, no ports, hidden on
the canvas, `state/peripherals/rtcModule.ts`): it holds the breakout's
`partId` and its I2C pins, and a Clock set to DS3231 reads the one on its
board (`rtcModuleIn` of the partition). The module has no time outputs of its
own, so time is read in one place. With one module in a multi-board project,
`boardPartition` anchors every DS3231 Clock to that module's board, so the
reading is taken there and crosses a board link as a `datetime`; with a module
on several boards the Clock stays unanchored and each board reads its own.

Adding a DS3231 from the Clocks shelf adds a Clock set to DS3231 when the
graph has none (`ensureRootClockNode`). A wired Clock set to DS3231 with no
module on its board is a deploy-gate error whose repair, **Add a clock module**,
puts the module on that board's I2C bus (`addRtcModuleToBoard`, also the
node's own button); a module no Clock reads is a warning. Saves from before
drop the Clock's old `partId`, `sdaPin`, `sclPin` and `boardId` on load,
without migration, so an old DS3231 clock asks for its module once.

### Time sources: software clock, optional NTP, or a DS3231

`timeSource` picks how firmware seeds its clock:

| Source | Seed | `valid` | `synced` | `stale` |
|---|---|---|---|---|
| `Compile Time` | the sketch's `__DATE__` / `__TIME__` build stamp | true | false | true |
| `Manual` | the entered start date/time | true once the seed parses | false | true |
| `NTP` | build stamp, then the network epoch once it arrives | true | false until synced | true until synced |
| `DS3231` | battery-backed I²C calendar registers | true after a valid read | true when OSF is clear | true when OSF is set or a later read fails |

The first three run the **same** free-running software clock: a `millis()` delta
accumulated into a 64-bit millisecond counter over a civil-date base. NTP is a
correction layered on top, not a separate path. On the ESP cores
(`FLS_NET_SNTP`), `configTzTime(tz, server)` (ESP32) or `configTime(tz, server)`
(ESP8266) is issued once the Wi-Fi link is up, with the zone's POSIX string,
and thereafter the sketch reads `localtime_r(time(nullptr))` and lets the
platform's own SNTP client keep it fresh; an epoch below `946684800`
(2000-01-01) is treated as "not synced yet." The Arduino UNO R4 WiFi has the
socket but no SNTP client in `WiFiS3`, so there the RTC runs a small SNTP
exchange of its own over `WiFiUDP`: one 48-byte request every 10 s until the
first reply, then every 15 minutes, with the reply's transmit timestamp rebased
from 1900 to 1970 and carried forward by `millis()` between replies; the zone's
rule is applied by `_rtcTzOffset` and the civil date comes from the same
`_rtcCivilFromDays` helper the software clock uses.

NTP is available in every firmware output. The normal sketch, the generative
show and the SD player all take their network from
`src/codegen/peripherals/networkCpp.ts`: the Board's hostname and addressing,
its Wi-Fi credentials from the browser-local store, or the wired link when the
board or bench has one. In a show or player the RTC's
control-graph emission carries those blocks, so an LED Clock Display, a screen
or a schedule in those builds keeps real time (D-03).

That last part is the fix in `063fbaa`. NTP used to leave every output dark
until Wi-Fi came up, so a board with a bad password showed nothing and gave no
signal about why. Now it runs from the build stamp immediately, flagged
`synced: false, stale: true` — a wrong-but-moving clock that announces itself,
rather than a dead one. `ScheduleTrigger.requireSync` is how a patch says "don't
act until the time is actually trustworthy."

An impossible seed (a Manual `2026-02-31`) leaves the clock unseeded and every
output at zero with `valid: false`, in both runtimes. Downstream nodes gate on
`valid` rather than guessing from a zeroed date.

`DS3231` is the battery-backed path for an offline installation that must
survive a power cut. Generated firmware uses Arduino's built-in `Wire` API and
decodes the DS3231 registers directly, so it adds no RTClib dependency. It reads
the fixed address `0x68` on the module's SDA/SCL pins, which start as the target
board's default pair. A valid BCD
calendar is published immediately. Status register bit 7 (OSF, oscillator stop)
maps to `stale`; `synced` is true only when OSF is clear. If a module that was
reading successfully later disappears from the bus, firmware keeps the last
good sample visible but marks it stale. A module absent from boot remains
invalid. Firmware never writes the module automatically. A deliberate **Set
from computer** action on the Clock node sends one validated local timestamp over
the selected USB serial port, writes the DS3231 calendar, and clears OSF after a
successful write. This avoids a normal board reboot silently overwriting
battery-backed time while keeping first-time setup inside Studio.
This path is experimental until the support matrix records a physical hardware
run.

### Time zones: POSIX rules, daylight saving included

An NTP Clock's `timeZone` is an id from `state/peripherals/timeZones.ts`: a
curated IANA zone (`Europe/London`) mapped to its POSIX TZ string
(`GMT0BST,M3.5.0/1,M10.5.0`), or a fixed offset (`UTC`, `UTC+05:30`) for
anyone the list leaves out. There is no zone database on the board; the
string carries the one rule. Only the `Mm.w.d/time` form with times inside the
day is used, so zones whose rules need more (Israel, Chile, Egypt, Morocco)
are reached through a fixed offset rather than a rule that is wrong part of
the year. `timeZones.test.ts` holds every curated rule, and every city its
label names, to `Intl` across two years of switches, so a tzdata change
(British Columbia's permanent daylight time in 2026 was one) fails a test
rather than shipping a wrong hour.

The ESP cores take the string and keep local time themselves; the UNO R4
WiFi applies it with the generated `_rtcTzOffset`, which a host `g++` test
holds to the preview's `posixUtcOffsetSeconds`. The ESP cores hold one zone
for the whole chip, so Graph Health warns when an ESP board's NTP clocks name
different zones. The string is resolved from the app's table and parsed again
before it reaches C++; an id nothing names runs as UTC in both runtimes, with
a warning.

### Preview mirrors the configured source

`rtcPreviewSnapshot` (`src/state/peripherals/rtc.ts`) previews the clock the *selected
source* will produce on-device, not simply the browser's clock:

- **Manual** seeds from the entered date/time and runs forward using preview `t`
  as the stand-in for `millis()` — the same advance the board will do — and
  reports an impossible seed as fully invalid, matching `_rtcValidDateTime`.
  It remains unsynced/stale because it is a rehearsal source, not persistent
  timekeeping.
- **NTP** shows the time in the Clock's zone, daylight saving included, by
  the same POSIX rule the board is handed.
- **DS3231** uses browser-local time as a deliberate healthy-module simulation;
  a browser cannot inspect the board's I²C bus. The node body says so explicitly.
- **Compile Time** previews as the browser's local clock. The build stamp isn't
  knowable in the browser, and local time is its closest approximation. It is
  deliberately unsynced/stale, so a Clock Display using DateTime shows dashes.

`RtcInputBody` renders the evaluator's **published outputs** (via
`previewStore`), not a second clock read of its own, so the on-node readout
cannot disagree with what downstream nodes are seeing.

Because Manual runs forward from a seed the designer types, it doubles as the
schedule simulator: set the seed to 17:59:50, watch an 18:00 window open.

### Schedule semantics

`ScheduleTrigger` has two modes:

- **Window** — `active` is high between start and end. A window whose start is
  later than its end **wraps past midnight** (22:00 → 06:00 is one window, not
  an empty one). `progress` reports 0→1 across the window, measured across the
  wrap, so a schedule can drive a fade rather than only a hard cut.
- **Trigger** — one pulse at the start time, at most once per calendar day.

Both are gated by `dayMode` (`Every day` / `Weekdays` / `Weekends` / `Custom`
with per-day toggles) and by the `enable` input. `start` and `end` pulse on the
transitions in Window mode. The start and end times are 24-hour `HH:MM` text
with optional seconds, edited with a time picker (the `time` property control);
`src/nodes/signal/schedule.ts` parses them for every reader, and an unreadable
field falls back to its default (18:00 or 23:00) with a Graph Health warning.
Unwired, the schedule has no clock, so every output stays low; the sketch then
emits only those constants. Each other field is read only by the rule that
needs it: Synced by `requireSync`, the weekday by a day rule, the date by
Trigger mode.

Three edge-case rules that both runtimes implement identically, because getting
them wrong produces a trigger that fires at boot or misses its day:

- **No first-frame pulse.** Trigger mode needs a *previous* sample below the
  start time to fire. With no previous sample — first frame, or the clock wasn't
  usable — it does not fire.
- **A new calendar day is treated as "the whole day lies ahead."** Otherwise a
  board that boots at 23:00 and crosses midnight would compare against
  yesterday's seconds-of-day.
- **Only a trusted sample is remembered.** When the clock isn't ready (or
  `requireSync` isn't satisfied), the stored sample is cleared, so the first
  frame after a sync is a fresh start rather than a giant apparent jump.

### Parity rules

Preview and firmware must agree on:

- **One parse of each time field.** `scheduleTimeSeconds` reads the text and
  falls back to the default the same way for the evaluator and both emitters,
  which bake the result.
- Window wrap, `progress`'s span arithmetic, day gating, the `requireSync` gate,
  and all three edge rules above.
- The date arithmetic itself: civil-days-from-date, date-from-civil-days, and
  weekday derivation are ported to C++ (`rtcHelperCpp()`) against the same
  leap-year rule `src/state/peripherals/rtc.ts` uses.

Deliberately different: **drift and hardware status**. The browser preview reads
a clock that is correct by construction; the firmware software clock is an
uncompensated `millis()` accumulation and will drift, while DS3231 firmware may
report invalid/stale based on the real module. How much drift remains unmeasured.

### `ClockDisplay` renders the clock

Eight modes: four digital layouts (`HH:MM`, `HH:MM:SS`, 12-hour, time + date),
two analog (with and without date), and Stopwatch/Timer faces that ignore the
RTC and draw a wired `seconds` float. The transport itself is the `Timer` signal
node (mode, Run, Reset, Duration; outputs `seconds` and `done`), so anything that
wants only `done` need not draw digits. Clock Display composites over an optional
`base` frame like the other Shapes & Text nodes and has no outputs but `frame`.

Unlike `Text`, whose string is known at codegen time and baked as columns, a
clock's string is assembled at runtime — so the sketch carries a glyph lookup
table. That table is **generated from the shared `src/nodes/shared/font.ts` data**,
along with every string extent, rather than hand-transcribed, so preview and
firmware layout cannot drift apart.

The hookup is one `DateTime` wire; the old scalar ports (Seconds Today, Valid,
Day, Month) were removed in D-08.9. Clock modes display it only while the
reading is valid, synced, and not stale. Unwired, preview and hardware both
render `--:--`; there is no implicit browser-clock fallback.

## Validation

`validateGraph.ts` blocks NTP on boards without a Wi-Fi radio (the ESP cores
except the H2 and P4, and the Arduino UNO R4 WiFi, have one; a wired link
also lifts the gate), requires an NTP server
when NTP is selected and asks the Board for its Wi-Fi name (one board has one
network identity — see the [DMX/Art-Net note](dmx-artnet-input.md)), flags
incomplete schedule setups, and
warns about a `ClockDisplay` with no time source wired. Each has a repair line
in the Graph Health drawer.

The Wi-Fi credentials NTP joins with are the Board's, kept in the browser-local
store under its node id, and never travel with the graph — see the DMX note for
the full rationale.

## Deliberately out of scope

- **Other RTC hardware** (DS1307, PCF8523, RV-3028), and a full timezone
  database on the board (one zone's POSIX rule is all it carries).
- **Sunrise/sunset** (needs a location and an almanac) and **date-range
  schedules** ("December only") — the day gate is weekday-based.
- **A shared scene clock resource.** Per-node clocks, as above.
- **Helper time as a distinct source.** The browser clock is the preview clock;
  the helper is not consulted for time.

## Follow-ups

Hardware validation and remaining topology/network evidence are consolidated in
[bench backlog, HW-13](../plans/bench-backlog.md#firmware-and-show-matrix). Existing recorded support belongs to the
[support matrix](../release/beta-support-matrix.md).
