# fbuild workarounds in the upload helper

The accommodations `backend/toolchain.py` and `backend/firmware.py` make for the
**fbuild** build engine: what is live, why, and what is still open upstream.
Resolved faults and their evidence live in Git history and `CHANGELOG.md`.

## Current state

- **Pin:** `fbuild==2.5.61` in `backend/requirements.txt` and `backend/constraints.txt`.
  2.5.55 added the Windows long-paths fix (fbuild installs into a short fallback folder
  when `LongPathsEnabled` is off, [#2156](https://github.com/FastLED/fbuild/issues/2156)).
  2.5.56 extended it to the arduino-pico, Teensy and STM32 cores
  ([#2187](https://github.com/FastLED/fbuild/issues/2187)). See
  [long-paths blocker](../release/clean-machine-smoke-test.md#long-paths-off).
  2.5.58 puts the AVR cores' own libraries (Wire, SPI, EEPROM) on the include path
  ([#2358](https://github.com/FastLED/fbuild/issues/2358)), links the XIAO nRF52840
  ([#2425](https://github.com/FastLED/fbuild/issues/2425)) and honours exact `lib_deps`
  pins ([#2309](https://github.com/FastLED/fbuild/issues/2309)).
  2.5.61 no longer cuts a slow download at 300 s and fixes the silent ESP32-C6 and S3 after
  a deploy that 2.5.60 introduced, so never pin 2.5.60.
  It stops any one compile after 300 s (`embedded zccache compile timed out after 300s`).
  Seen once, on an ESP32-C6 sketch built from nothing while the full test run shared the
  CPU; the same sketch then built alone in 73 s. Build again before looking further.
- **Default engine:** fbuild when installed, otherwise arduino-cli. A saved choice wins
  (`_active_engine`). A board with no `_PIO_BOARDS` entry, and the Bluetooth Music Player,
  build with arduino-cli where it is installed (`_engine_for_board`).
- **Status:** fbuild development evidence is paused; compile evidence for support claims uses
  Arduino CLI (since 2026-10-08). Every workaround below stays in the helper.
- **ESP32 platform pin:** `_FBUILD_ESP32_PLATFORM` is the pioarduino release
  55.03.312-1 (Arduino core 3.3.12, ESP-IDF 5.5.5), matching `_PINNED_CORES`. A bare
  `platform = espressif32` fetches pioarduino's moving `stable`, which built different cores
  on different machines. fbuild accepts only a release zip URL as a pin.
- **FastLED:** both engines build the exact release in `_FASTLED_VERSION` (3.10.10).
- **How the helper drives fbuild:** a persistent scaffold at `backend/.fbuild-project/`
  with one `[env:X]` per `_PIO_BOARDS` entry. `fbuild build -e <env> -v --no-timestamp`
  builds and `fbuild deploy -e <env> -p <port> --skip-build --no-timestamp` flashes
  (`_compile_upload_fbuild` in `backend/firmware.py`). ESP32 deploys put the pinned
  interpreter-side `esptool` first on `PATH` and use fbuild's own per-board baud. The forced
  `-b 115200` was dropped 2026-11-20 (about 21 s faster per flash). If a serial-port failure
  returns, restore it first.
- **Which fbuild ran:** the pin is not the only fbuild on a host. Every build report
  records `toolchain.engine_version`; read that, and say which version a result is about.
- **Driving fbuild by hand:** the daemon binds to the project directory it first started in.
  Pass the project directory positionally (`fbuild <dir> build -e <env>`).

## Workarounds still live

| # | Fault | Workaround | Upstream |
|---|-------|------------|----------|
| 1 | `lib_deps` registry resolution is too narrow | Vendor libraries by `git clone` into `lib/` | Registry is mirror-only by design; `#ref` and exact pins resolve since 2.5.58 |
| 3 | Shared scaffold, no concurrency safety | `_fbuild_build_lock` | By construction; helper-side |
| 5 | No size summary on hard linker overflow | `_fbuild_overflow_estimate` | [#1658](https://github.com/FastLED/fbuild/issues/1658) |
| 11 | Over-limit build reports success | `_over_capacity` refuses it | Partly fixed in 2.5.28 |
| 14 | Daemon refuses to start after the last one exited | One retry after 15 s | Seen once; not reported |
| 18 | UNO R4 Minima compiles the core's `WiFiS3` | Minima has no `_PIO_BOARDS` entry | [#2426](https://github.com/FastLED/fbuild/issues/2426) closed; still present on 2.5.61 |
| 19 | nRF52 link command can pass Windows' 32,767 characters | Short `FLS_BUILD_DIR` | Not reported; [#234](https://github.com/FastLED/fbuild/issues/234) was the Teensy case |

## 1. `lib_deps` registry resolution is not implemented

An existing `platformio.ini` with `lib_deps` does not build unmodified in every case. The
registry resolves only packages mirrored to fbuild's bucket
([#1829](https://github.com/FastLED/fbuild/issues/1829); what is mirrored:
<https://fastled.github.io/fbuild/mirror/manifest.json>).

**Workaround.** Vendor the libraries the build needs into `lib/`:

| Library | Fetched |
|---|---|
| FastLED | first fbuild compile (`_ensure_fbuild_project`) |
| ESP32-audioI2S 3.0.12 | first Player build (`_ensure_fbuild_audio_lib`) |
| ESP32-HUB75-MatrixPanel-DMA | first HUB75 build (`_ensure_fbuild_hub75_lib`) |
| Adafruit ZeroI2S and ZeroDMA | first SAMD51 microphone build (`_ensure_fbuild_zero_i2s_lib`) |
| LVGL | first custom-screen build (`_ensure_fbuild_lvgl_lib`) |
| IRremote | first IR build (`_ensure_fbuild_irremote_lib`) |
| VL53L0X, VL53L1X, VL53L4CD | first matching build (`_ensure_fbuild_vl53l*_lib`) |

fbuild compiles only the `lib/` directories the sketch's include walk reaches (2.5.28,
[#1473](https://github.com/FastLED/fbuild/pull/1473)), so the helper no longer hides unused
libraries. A `lib_deps` library, by contrast, is compiled for every build of its environment.

**Why nothing moved to the registry** (rechecked on 2.5.51):

- A GitHub URL with a `#ref` downloaded `main.zip` as HTML
  ([#2018](https://github.com/FastLED/fbuild/issues/2018), since closed upstream).
- The HUB75 and ZeroDMA entries did not resolve, and `FastLED@3.10.9` matched no version
  ([#2019](https://github.com/FastLED/fbuild/issues/2019): names with spaces never matched, and
  the mirror is refreshed by hand). Request a missing library or release in an fbuild issue
  naming `owner/name@version`.
- A bare `@x.y.z` was read by the `semver` crate as `^x.y.z` (`FastLED@3.10.7` unpacked 3.10.8).
  Fixed in 2.5.58 ([#2309](https://github.com/FastLED/fbuild/issues/2309)): the
  `lib-deps-exact-pin` probe reads GONE.
- Registry packages that do resolve are compiled into every build, even when unused.

## 3. The project scaffold is shared, with no concurrency safety

The helper writes each request's generated program to the same `.fbuild-project/src/main.ino`
before invoking fbuild. Two overlapping runs corrupt each other. The live capacity meter
issues compile-only checks while the user edits, so a real Upload racing a capacity check is
routine.

**Workaround.** `_fbuild_build_lock` (an `_FbuildBuildLock`) is held for the whole of every
`_compile_upload_fbuild` run. Release tokens stop an abandoned holder unlocking a newer
holder's build, and a waiter reclaims a stale holder. Waiting is bounded by
`_FBUILD_LOCK_TIMEOUT_S = 180`, after which the build fails visibly with a "nothing was built"
message. Removing the lock needs per-request source isolation in the helper, not a newer fbuild.

## 5. A hard linker overflow produces no size summary at all

A real overflow is a hard `ld` failure, so fbuild never prints `Flash:` or `RAM:`. On 2.5.51
it ends with `RAM: dram0_0_seg overflowed by N bytes (region M bytes); requires K bytes (P%)`,
which is not the `RAM: used / limit (pct%)` shape of a successful build.

**Workaround.** `_fbuild_overflow_estimate` combines two lines fbuild already prints: the `ld`
overflow amount and the up-front budget (`Memory: 8.00MB Flash, 320.00KB RAM`). A region
name containing `ram` counts as RAM, anything else as flash, and repeated errors for one
region keep the largest byte count. The user sees "142% of RAM" and `[size-error]` instead of
"build failed". Still PRESENT on 2.5.52. Reported as
[#1658](https://github.com/FastLED/fbuild/issues/1658) (closed upstream 2026-10-22; rerun the
`overflow-no-size` probe on the pin before retiring the estimate).

## 11. A build over the board's limits reports success

fbuild 2.5.28 fails oversize flash and fails RAM overflow only on AVR. An ESP32 image over its
RAM still links and reports success, and the upload path treats a successful compile as proof
the design fits.

**Workaround.** `_over_capacity` treats a successful build measuring over 100% of flash or RAM
as an overflow: the run stops with the linker-path `[size-error]`, nothing is flashed, and the
capacity meter reports an overflow. The capacity meter always reports flash and RAM together
(including `n/a`), so a metric that stops being measurable never reads as fixed.

A successful build with no readable size line is measured from fbuild's own cache
(`_fbuild_cached_sizes`); with no cache either, the log says `[size-unknown]`. The compile
matrix fails a passing fbuild leg that reports no size (`NO SIZE`).

**Size figures are engine-specific.** fbuild's ESP32-S3 and C3 RAM count included the
`.dram0.dummy` placeholder through 2.5.51 ([#2013](https://github.com/FastLED/fbuild/issues/2013),
fixed in 2.5.52, which also fixed the RP2040 `.heap` count in
[#2012](https://github.com/FastLED/fbuild/issues/2012)). The nRF52840 RAM figure counts the
`.heap` reservation ([#2027](https://github.com/FastLED/fbuild/issues/2027)). Compare byte
counts across engines loosely.

## 14. The daemon refuses to start after the last one exited

Seen once on 2.5.51 (2026-11-11): a build failed in about 50 s with `daemon did not become
healthy after 3 spawn attempts` and `zccache ... cache root already has a live writer`. The
previous daemon had self-evicted after 30 s idle. Not reproduced, not reported.

**Workaround.** `_fbuild_build` reruns the build once after 15 s on `daemon did not become
healthy` (`_FBUILD_DAEMON_DOWN`), holding back the first attempt's exit line. A second failure
says nothing was compiled, the design is not at fault, and to retry or switch to arduino-cli.

**If it recurs,** read `~/.fbuild/prod/zccache/<version>/.writer.lock` and check whether that
process is alive. That is the evidence an upstream report needs.

## 18. UNO R4 Minima: a FastLED sketch compiles the core's WiFiS3 library

On 2.5.52 the pattern sketch for `uno_r4_minima` (FastLED only) compiles the Renesas core's
`WiFiS3` library and stops at `Modem.cpp:426: 'D24' was not declared`. A blink builds.
Cause, shown on 2.5.57 without FastLED ([#2426](https://github.com/FastLED/fbuild/issues/2426)):
fbuild's include scan follows an `#if` whose macro a header defines, since it knows only the
command line's macros, and since 2.5.52 the core's bundled libraries are discoverable. So a
guarded `#include <WiFi.h>` the compiler never takes selects `WiFiS3`, which compiles only for
the UNO R4 WiFi. FastLED's include is most likely `platforms/arm/rp/wifi_rp.cpp.hpp` (inferred).

**Still present on 2.5.61.** The fix for #2426
([#2478](https://github.com/FastLED/fbuild/pull/2478)) decides a guard only on a macro every
definition in the corpus sets to one integer, and leaves `defined()` undecided on purpose.
FastLED's guard is `#if FL_WIFI_AVAILABLE && defined(FL_IS_RP2350)`, so the
`r4-minima-fastled` probe still stops on `Modem.cpp:426: 'D24' was not declared` (inferred from
the #2478 description and the guard; not read from the tagged source).

**Workaround.** The Minima has no `_PIO_BOARDS` entry, so `_engine_for_board` builds it with
arduino-cli. The same cause stopped `rp2040:rp2040:rpipico` while it was mapped to fbuild's
`pico` board (the Mbed core); it maps to `rpipico`, the Earle Philhower core arduino-cli builds.

## 19. XIAO nRF52840: the link command can pass Windows' length limit

fbuild links the nRF52 boards with every object file on the command line, and Windows allows
32,767 characters. On 2.5.61 the pattern sketch has 201 objects, each under the build folder, so
the length follows that folder's path: 33,050 characters on a GitHub runner's checkout, which
stopped with `The filename or extension is too long. (os error 206)`. The same fault on
Teensy 4.1 was [#234](https://github.com/FastLED/fbuild/issues/234). Not reported for nRF52.

The installed app builds in `C:\Users\<name>\.design-studio-for-fastled`, where the same
command is about 29,600 characters for an 11-letter name and stays under the limit up to about
26 letters. A sketch that adds libraries leaves less room.

**Workaround.** The compile matrix workflow sets `FLS_BUILD_DIR` to a folder of the installed
app's length. On a PC that hits this, set `FLS_BUILD_DIR` to a shorter folder or build with
Arduino CLI.

## Other live accommodations

| Accommodation | Why |
|---|---|
| `fls_core_serial.cpp` beside the sketch on Adafruit nRF52 cores (`_sync_serial_library_source`), also on Seeed's fork | Arduino CLI links a library only when a sketch file includes it, and FastLED reaches the TinyUSB `Serial` |
| `arduino_huge_app: False` on Feather ESP32 V2 and LOLIN S3 | Their Arduino core has no `huge_app` partition menu value |
| `-DCORE_DEBUG_LEVEL=0` | PlatformIO's `espressif32` does not define it; ESP32-audioI2S's `Audio.h` needs it |
| `board_build.partitions = huge_app.csv` for the Player | The stock 1.3 MB app slot is too small; esptool writes the oversize image anyway and the board boot-loops with no build error |
| ESP32-audioI2S pinned to 3.0.12 | 3.1.0 and later always allocate about 700 KB of input buffer and cannot start on a non-PSRAM ESP32. Re-pin deliberately |
| Deploy retried up to 3 times with 2 s backoff | esptool loses the race against Windows releasing the port (`PermissionError(13)`) |
| `_write_if_changed` for the sketch and vendored sources | fbuild fingerprints content, but rewriting identical bytes still churns mtimes |
| ESP8266 `deploy` with `not yet implemented` prints `[engine-gap]` | Kept for any platform fbuild can build but not flash. ESP8266 itself deploys since 2.5.45 |

## Probes

`scripts/compile-fixtures/fbuild-probes.py` rebuilds each fault a two-file project can show.
Run it after moving the pin, with the helper's interpreter so it uses the fbuild beside it:

```text
backend/.venv/Scripts/python scripts/compile-fixtures/fbuild-probes.py
```

PRESENT means the build fails as described, GONE that the workaround can be retired, CHANGED
that it fails another way. `--fbuild PATH` probes another binary, such as upstream `main`.
Results on the 2.5.61 release (2026-12-27):

| Probe | Result |
|---|---|
| `overflow-no-size` | PRESENT (§5) |
| `r4-minima-fastled` | PRESENT (§18) |
| `esp8266-wifi-link`, `wifis3`, `nrf52-lto`, `pico-w`, `r4-minima` | GONE |
| `xiaoble`, `avr-core-libs` | GONE: the XIAO nRF52840 is mapped, and AVR sketches that include a core library stay on fbuild |
| `lib-deps-git-ref`, `lib-deps-registry`, `lib-deps-exact-pin` | GONE, but the libraries stay vendored (§1) |
| `long-paths` | Reads the Windows setting only; a probe cannot turn it off |

## Re-verification procedure

1. Remove one workaround at a time and test whether the current pin still reproduces the fault.
2. Run the focused helper tests and a clean dependency install on all three desktop OS families.
3. Rerun hardware validation on ESP32-S3 and ESP8266 before deleting a deploy-path workaround.
4. Report upstream only faults reproduced on the current pin, from the smallest repro.

## Capability worth adopting

- `fbuild port scan --json`: board names for the port dropdown instead of raw USB IDs.
- `fbuild bloat --json`: per-symbol sizes, so the capacity meter can say what a node costs.
- `fbuild size -e <env> --json`: would replace the cache read (§11) and the linker parsing (§5).
