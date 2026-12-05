# Compile checks: displays

Compile-only evidence for custom LVGL screens and fixed TFT layouts across the normal, generative show and SD-player generators. Fixtures include a slider, button, toggle, dial, readouts, meters, a status indicator and a two-byte A8 icon. This does not establish display refresh speed, touch accuracy, heap headroom, SPI coexistence, audio continuity or other board families; physical tests do. Byte counts are comparable across engines, flash percentages are not (Arduino CLI reports against the 3 MB application partition, fbuild against the 16 MB device).

## Reproduce

`npm run gen:compile-fixtures -- display` regenerates the fixtures into `artifacts/display-compile/`. `python scripts/compile-fixtures/compile-matrix.py --engine all --only display/` regenerates and compiles every fixture on both engines, one at a time, with a summary. A single fixture: `python scripts/compile-fixtures/compile-display-smoke.py <arduino-cli|fbuild> artifacts/display-compile/<fixture>.ino`; add `--fqbn esp32:esp32:esp32 --tag classic` for the classic-ESP32 fixtures (the `--tag` keeps the report beside the S3 one). The runner never flashes and exits nonzero on a failed build. Run one compile to completion before the next.

- **Default target:** ESP32-S3 N16R8 44-pin, `esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`, with the ST7789V/XPT2046 240x320 module. The classic fixtures use the generic 38-pin DevKit.
- **Workspaces:** each board gets its own arduino-cli workspace keyed on its board id, because arduino-cli caches per sketch path and one shared directory would evict the other board's cores.
- **Dependencies:** the helper installs LVGL 9.5.0 lazily. Both engines fetch their pinned player audio library (3.0.12) when needed. The helper passes it to Arduino via `--library` because an older user-installed ESP32 audio library has an AAC decoder that does not compile with this toolchain.
- **Generator guards:** it refuses a fixture set that lacks a binding symbol a sketch must contain, that leaves any module in a part menu uncompiled (derived from the catalogue), or that wires two parts to one pin.
- **Fixtures:** the three generator paths (`normal`, `show`, `player`) bind widgets to the source wired into their panel (a clock through `_rtcClockText`, a pattern name through `_patNameStr_show`, a track through `songTitle`); `template-led` and `template-player` (level-control gates); `classic-caption-level`; shapes with no generator of their own (`isolated-tft`, `headless`, `disabled`, `multi-panel`, `part-families`, `part-families-i2c`, `part-parallel`); `telemetry` (the normal graph with the Board's telemetry on); `classic-esp32-fixed`; `shared-design`. A design no panel names is not stored, so it has no fixture.

## Shared design, 11 October 2026

`shared-design.ino` is two ST7789 panels showing one screen design on an ESP32-S3 N16R8. Arduino CLI 1.5.1, ESP32 core 3.3.11, LVGL 9.5.0. Source `48eddd333270`, flash 649,875 bytes (20% of 3,145,728), static RAM 51,932 bytes (15% of 327,680). fbuild was not run.

## Findings

- fbuild's LVGL archive command exceeds the Windows command-length limit (`os error 206`) on custom-screen sketches. The helper detects that failure and archives through a response file, then retries once ([runbook](../../runbooks/fbuild-workarounds.md), [FastLED/fbuild#1656](https://github.com/FastLED/fbuild/issues/1656)).
- fbuild's daemon dropped its connection mid-build once (`daemon error: lost connection to daemon mid-build`) after four hours with nothing compiled; a rerun of the identical source passed in 5m 23s. Not reproduced and not reported upstream. The evidence is in `~/.fbuild/prod/daemon/daemon.log`.

## ILI9341 and shared SPI, 8 October 2026

The DFRobot DFR0665 SPI breakout is now offered as
`ili9341-xpt2046-touch-320x240`. Its descriptor uses native 240x320 geometry;
Landscape produces 320x240. The ILI9341 MADCTL table matches the
[Adafruit driver](https://github.com/adafruit/Adafruit_ILI9341/blob/master/Adafruit_ILI9341.cpp).
The [module reference](https://wiki.dfrobot.com/dfr0665/) identifies its
shared SPI header and XPT2046 touch controller.

The new fixtures use SCK 12, MOSI 11, MISO 13, panel CS 14, touch CS 6 and
IRQ 5. The player and SD Video add card CS 10 on that same bus. Hidden
separate-touch properties deliberately name different pins; generated firmware
must use the module's actual shared header. A 320x240 LED Performance screen
covers normal and slideshow LVGL paths, and Minimal Transport covers the player.

Arduino CLI only; fbuild remains on hold. These builds use ESP32-S3 with
`esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.
Logs and full source hashes are under `artifacts/ili9341-compile/`.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| `ili9341-fixed` | `f20ea88b8459` | Passed | 437,883 | 27,756 |
| `ili9341-custom` | `20a2f959992f` | Passed | 619,763 | 42,060 |
| `ili9341-show` | `dd2291ec0f22` | Passed | 624,443 | 42,148 |
| `ili9341-player` | `c5fe1672c41e` | Passed | 1,327,015 | 57,748 |
| `ili9341-calibration` | `33a4996e30ab` | Passed | 314,788 | 22,840 |
| `ili9341-sd-video` | `98b09e08db39` | Passed | 488,263 | 28,004 |

The player hash is the sketch that emits the shared SPI helper after
`ShowEvent`. An earlier sketch put the helper above that struct, and Arduino
then compiled `applyEvent` before the type existed.

The C3 Ethernet and panel regression passed the same day on
`esp32:esp32:esp32c3`: source `7fd27a8e`, 722,694 flash bytes (22%) and
26,756 static RAM bytes (8%). Its report is under
`artifacts/ili9341-ethernet/`. See the
[Ethernet compile record](boards-and-links.md#wired-ethernet-firmware-compile-checks).

Reproduce the six new cases serially:

```powershell
python scripts/compile-fixtures/compile-matrix.py --only display/ili9341
```

These checks do not establish physical display orientation, colour order,
touch accuracy, SD coexistence or audio continuity. Both ILI9341 modules remain
experimental; unidentified integrated boards still need their controller and
fixed pins measured. Earlier matrix rows below describe their dated source hashes,
not a rerun of every display combination after this change.

## Current-model matrix, 8 October 2026

Every fixture passed: all nineteen on Arduino CLI, and the twelve-fixture fbuild
half on fbuild 2.5.37, each pair at the same source hash. The run used
`scripts/compile-fixtures/compile-matrix.py`, which regenerates the fixtures and
compiles them one at a time. Toolchains: Arduino CLI 1.5.1 with ESP32 core
3.3.11, FastLED 3.10.5, LVGL 9.5.0 and player audio 3.0.12; fbuild 2.5.37 with
its vendored FastLED, LVGL and player audio. Classic-ESP32 rows target
`esp32:esp32:esp32` (`@classic`, `@cyd`); the rest target the ESP32-S3 N16R8
FQBN above. Byte counts are comparable across engines; percentages are not.

| Fixture | Source SHA-256 | Arduino flash | Arduino RAM | fbuild flash | fbuild RAM |
| --- | --- | ---: | ---: | ---: | ---: |
| `normal` | `fb96e5ca5822` | 647,283 | 40,236 | 934,871 | 95,662 |
| `show` | `62462eeeb3c6` | 649,383 | 40,444 | 938,158 | 96,123 |
| `player` | `2bc21cf1713c` | 1,327,083 | 56,180 | 1,604,321 | 110,899 |
| `isolated-tft` | `e70f5afca18c` | 300,932 | 22,904 | 365,220 | 74,435 |
| `headless` | `88aa1b09ef70` | 427,151 | 27,636 | 710,922 | 80,691 |
| `disabled` | `1ce0d4108ea9` | 640,611 | 39,964 | 928,205 | 95,386 |
| `multi-panel` | `1ee69b337cd5` | 642,999 | 49,780 | 930,570 | 105,206 |
| `part-families` | `781dc1fef25a` | 472,403 | 37,660 | 761,129 | 94,106 |
| `part-families-i2c` | `ad3768ea7483` | 460,311 | 31,012 | 746,322 | 87,398 |
| `part-parallel` | `b1b57bdf89c0` | 440,071 | 27,860 | 726,333 | 83,456 |
| `telemetry` | `b159f465471a` | 651,731 | 40,284 | 939,059 | 95,703 |
| `classic-esp32-fixed@classic` | `58f09c6b0749` | 428,039 | 31,396 | 643,430 | 31,375 |
| `template-led` | `140bb3b04cb5` | 618,783 | 38,844 | not run | not run |
| `template-player` | `0e4d34530851` | 1,325,555 | 54,532 | not run | not run |
| `classic-caption-level@classic` | `5600eff0f1ab` | 599,655 | 38,700 | not run | not run |
| `cyd-run1@cyd` | `d6762d2f2acb` | 417,215 | 27,700 | not run | not run |
| `cyd-custom@cyd` | `42696f510807` | 615,931 | 39,868 | not run | not run |
| `cyd-custom-telemetry@cyd` | `13b4b9e5de37` | 631,099 | 39,940 | not run | not run |
| `cyd-run2@cyd` | `a5fdb9784a46` | 637,655 | 40,600 | not run | not run |

Against the previous report for each fixture:

- **Every custom-screen fixture with a previous report is about 64 KiB lower in
  static RAM** on both engines (65,474–65,888 bytes), because ESP32 builds now
  take LVGL's pool from the heap. Free heap after `lv_init()` should be
  unchanged; the CYD re-measure is owed
  ([bench backlog](../../plans/bench-backlog.md#controls-displays-and-boards)).
- **Fixtures without a custom screen did not change:** `headless`,
  `part-families-i2c`, `part-parallel` and `classic-esp32-fixed` are
  byte-identical on both engines, `isolated-tft` on Arduino CLI, and
  `part-families` is 8 bytes smaller on Arduino CLI only.
- **fbuild 2.5.37 builds `isolated-tft` 230,041 bytes smaller** than 2.5.26 did
  (365,220 against 595,261), with RAM 983 bytes lower. The Arduino CLI build is
  byte-identical to September's, so the change is fbuild's. The cause was not
  isolated; 2.5.28 changed which framework libraries a build selects.
- fbuild still needed the helper's response-file recovery to archive LVGL on
  `normal`, `player` and `disabled`
  ([FastLED/fbuild#1656](https://github.com/FastLED/fbuild/issues/1656)).

## Captions and Starts at, 7 October 2026

`classic-caption-level` compiles on-glass captions and the slider level gate in
one sketch. It puts **LED Performance** on the ESP32-2432S028R's 240×320 panel,
a classic ESP32, with **Show Label** turned on for every slider and numeric
readout. A single Touch Controls wire drives the LED output. Before writing the
sketch, the generator checks four things in it: the Brightness and Frame rate
captions, Brightness's **Starts at** of full as both its initial value and its
slider position, and that Brightness is applied only inside its `taps > 0`
gate. The sketch also captions Speed.

It passed on Arduino CLI 1.5.1 with ESP32 core 3.3.11, FastLED 3.10.5 and
LVGL 9.5.0, targeting `esp32:esp32:esp32` with the helper's `huge_app`
partition setting. The runner then failed before writing its JSON report,
because of a defect since fixed in `003be694`. The result here comes from the
build log, whose compiled sketch matches the regenerated fixture byte for byte,
except for line endings.

| Fixture | Source SHA-256 | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Captioned LED Performance → LED output | `d0e8f059fe36` | Passed | 599,531 (19%) | 104,236 (31%) |

This closes the compile half of the on-glass label checklist. Whether the
captions fit and read well on the panel still needs a photograph from a bench
run.

## Template level-control gates, 26 September 2026

Two focused fixtures compile the firmware path behind the template-control
journey. `template-led` places **LED Performance** on an LED output;
`template-player` places **Minimal Transport** on a Music Player. Both use the
single Touch Controls wire the app creates. The generator asserts that the
level field is assigned only inside the widget's `taps > 0` gate before either
sketch reaches the compiler.

The player fixture deliberately uses Minimal Transport rather than Now Playing:
Now Playing has Previous, Play and Next controls but no Volume widget. Minimal
Transport is the player template with an absolute Volume slider. Through the
single Controls wire, its generated bundle sets `hasVolume` after a touch and
the player applies that value to `playerVolume`; a separate wire to the Music
Player's Volume property input is not required for this graph shape.

Both fixtures passed on Arduino CLI 1.5.1 with ESP32 core 3.3.11, FastLED
3.10.5, LVGL 9.5.0 and the pinned player audio 3.0.12, targeting the default
ESP32-S3 N16R8 FQBN documented above. They were run serially, LED first. fbuild
was not run for these two fixtures in this check.

| Fixture | Source SHA-256 | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| LED Performance → LED output | `f60c932f75c0` | Passed | 618,671 (19%) | 104,380 (31%) |
| Minimal Transport → Music Player | `1fac44f17625` | Passed | 1,325,083 (42%) | 120,052 (36%) |

## Step 10 representative sketches, 15 September 2026

Representative normal, show and player firmware for the direct-controls checklist.

Windows. Arduino CLI 1.5.1, ESP32 core 3.3.11, FastLED 3.10.5, LVGL
9.5.0, player audio 3.0.12. fbuild 2.5.22 (vendored FastLED
`e52abeb26d1b`, LVGL `85aa60d18b3d`, player audio `928c420d49fc`).
Same S3 N16R8 FQBN as the table above. Arduino flash percents are
against the 3 MB application partition; fbuild flash percents are
against the 16 MB device, so they are not comparable as percentages.

Each row's hash matches `artifacts/display-compile/manifest.json` after
regeneration. fbuild compiled all three with no `LV_PART_x | LV_STATE_y`
warnings; the sketches emit `_cdSel(part, state)` instead. That is the
emitter fix the 13 September Arduino-only table could not see, because
Arduino CLI compiles this path with `-w`.

| Fixture | Engine | Source SHA-256 | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | --- | --- | ---: |
| Normal | Arduino CLI | `b6fca447c50e` | Passed | 634,135 (20%) | 105,820 (32%) |
| Generative show | Arduino CLI | `f4ad220196fc` | Passed | 638,195 (20%) | 106,252 (32%) |
| SD player | Arduino CLI | `206a2b8072ec` | Passed | 1,318,575 (41%) | 122,052 (37%) |
| Normal | fbuild | `b6fca447c50e` | Passed | 958,792 (6%) | 161,403 (49%) |
| Generative show | fbuild | `f4ad220196fc` | Passed | 963,963 (6%) | 162,068 (50%) |
| SD player | fbuild | `206a2b8072ec` | Passed | 1,635,779 (10%) | 176,865 (54%) |

Disabled, two-panel, telemetry and the part-family / isolated / headless
/ classic-ESP32 fixtures were not part of this run.

## Cost of display features, 13-15 September 2026

Measured as differences between fixtures on Arduino CLI, ESP32-S3.

- **Source-bound widgets are cheap.** A bound pattern name (the one binding that adds a table to flash) is +952 bytes flash and +224 bytes RAM. The player's track bindings are +4,168 flash and +160 RAM.
- **The bench telemetry instrument is cheap enough to leave on:** +4,440 bytes flash and +40 bytes RAM against the same graph without it.
- **A second panel with its own design costs about 9.4 KB of RAM** (second draw buffer and widget cache).
- **Static RAM does not measure runtime heap.** LVGL's heap and the draw buffers are allocated on top of the figures in these tables.
