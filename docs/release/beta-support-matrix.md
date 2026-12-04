# Beta Support Matrix

For v1.0.0, a combination counts as **supported** only when the repo contains
a recorded validation note for the exact environment and path that were
exercised. Everything else stays **experimental** until the record is
expanded.

**v1.0.0 scope** (chosen 2026-11-21): the ESP32-S3, classic ESP32 and ESP8266
rows below, on Windows 11 with Chrome, for exactly the features and upload
paths each row names. Every other board family compiles in the freeze matrix
(fbuild 2.5.52, arduino-cli 1.5.1) but has no hardware record, so it is
experimental. The rows were recorded from June to September 2026 on fbuild
2.5.0 to 2.5.21 and arduino-cli; none has been rerun on the freeze engine or
FastLED 3.10.9.

**v1.0.2 engine:** 1.0.2 ships fbuild 2.5.55 (moved 2026-11-26 for builds
with Windows long paths off). The freeze matrix above ran on 2.5.52 and has
not been rerun. On 2.5.55 with long paths off, one sketch per board family
was compiled from a shell on 2026-11-26
([record](long-paths-blocker.md#other-board-families-on-fbuild-2555-2026-11-26)):
the ESP32, S2, C3, C6 and H2, the ESP8266, Uno, Nano Every, Feather M0,
nRF52840 DK and UNO R4 WiFi built; the Pico W, Teensy 4.1 and Black Pill did
not ([known limitations](#known-limitations-in-v100)). Only the ESP32-S3 has
built and uploaded from the packaged app.

**v1.0.3 and v1.0.4 engine:** both ship fbuild 2.5.56 (moved 2026-11-28), which fixes the
Pico, Teensy and STM32 installs with long paths off (FastLED/fbuild#2188). On
it, with long paths off and an empty package cache, one FastLED pattern
sketch per family built from a shell
([record](long-paths-blocker.md#retest-on-fbuild-2556-2026-11-28)): STM32,
RP2040, Teensy 4.1, AVR, megaAVR, SAMD21, SAMD51, UNO R4 WiFi, nRF52840 DK,
ESP8266, classic ESP32 and ESP32-S3. No packaged app has been built with it.

## Status levels

- **Supported**: validated end-to-end on real hardware and recorded with the
  exact combo below.
- **CI-covered**: exercised by automated install/test/build jobs only; not a
  browser + board guarantee.
- **Experimental**: present in the product, but not yet validated enough for a
  beta support promise.

## Supported end-to-end combo

| Status | Host OS | Browser | Board | Chipset | Matrix | Layout | Build engine | Upload method | Scope | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.101 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch, compile, flash, and run it on hardware | Original hardware-validation record (`2026-06-26`), retained by this matrix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (OPI PSRAM enabled) | WS2812B | 60x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.18 | USB flash via `esptool` through the helper's normal Upload path | Generate a representative animated live-graph sketch, compile, flash, verify GRB order/brightness/orientation and the 5 V / 2000 mA cap, then disconnect, reconnect, and upload again | [GitHub issue #200](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/200) (`hw-14e7d6c0`, `2026-08-24`): all eight checks passed; #201 is the duplicate submission |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (OPI PSRAM enabled) | WS2812B | 60x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.18 | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight receiver, stream live-preview frames over serial, verify GRB order/brightness/orientation and the 5 V / 2000 mA cap, then release and reacquire the port | [GitHub issue #202](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/202) (`hw-86de9ad2`, `2026-08-24`): all nine checks passed |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (OPI PSRAM enabled) + INMP441 | WS2812B | 65x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.18 | USB flash via `esptool` through the helper's normal Upload path | Compile and flash an on-device-microphone graph; verify live audio drives the expected FFT/beat response plus LED output, GRB order, brightness, power cap, and reconnect | [GitHub issue #203](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/203) (`hw-b1bb1cf3`, `2026-08-24`): all nine checks passed with INMP441 on WS 39 / SCK 40 / SD 41 at 44.1 kHz, left channel |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (OPI PSRAM enabled) + INMP441 | WS2812B | 65x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.18 | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight receiver and sustain live-preview streaming on the microphone-equipped target; verify LED output, GRB order, brightness, power cap, reconnect, and clean port release | [GitHub issue #204](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/204) (`hw-0e6da4b4`, `2026-08-24`): all ten checks passed; follow-up testing confirmed stable streaming and correct palette colours with the LED 5 V rail enabled |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | 🧪 Flash Wiring Test | Flash the standalone wiring-diagnostic sketch and confirm LEDs display correctly | Validation `hw-59a1bb36` (`2026-07-24`): full diagnostic sequence passed; supersedes the first pass |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.138 | Classic ESP32 (Generic DevKit 38-pin, ESP32-D0WD-V3 rev v3.1, no PSRAM) | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` 2.5.16 | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch, compile, flash, and run it on hardware | Classic-ESP32 bring-up note below (`2026-08-16`) |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | Classic ESP-32D DevKit v1 (30-pin, ESP32-WROOM-32D, no PSRAM) | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path, plus the helper's `/api/rtc/set` serial write-back | DS3231 (Jaycar XC9044, Pi-header variant) time set from the app, read back by RTC Clock, and rendered on the LEDs by Clock Display | RTC capability validation record below (`2026-08-21`) |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight stream receiver once, then push live-preview frames to the board over serial, sustained | Validation `hw-f31a7f82` (`2026-07-24`): more than five minutes at 30 fps after the helper pipe fix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.101 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path | Generate a generative show controller sketch (`PatternCollection` → Show Engine → `MatrixOutput`), compile, flash, and run it on hardware | Original generative-show validation record (`2026-06-26`), retained by this matrix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP32-S3 + INMP441 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path | Generate a generative show with on-device microphone, non-crossfade transitions, beat-triggered advance, and particle overlay; compile, flash, and run it on hardware | GitHub issue #106 (hw-e791188d, `2026-07-24`): all checks passed including show runtime, beat advance, and particle overlay |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch, compile, flash, and run it on hardware | Validation `hw-f57928b9` (`2026-07-25`): color order, orientation, and power cap passed |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | 🧪 Flash Wiring Test | Flash the standalone wiring-diagnostic sketch and confirm LEDs display correctly | Validation `hw-7adaec6f` (`2026-07-25`): full diagnostic sequence passed |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight stream receiver once, then push live-preview frames to the board over serial | Validation `hw-b0b34ed3` (`2026-07-25`): passed after the one-row frame-dimension fix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (N16R8, OPI PSRAM) + microSD + MAX98357A | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` 2.5.18 | SD provisioning, then USB flash via `esptool` through the helper's normal Upload path | Provision the SD card with a song and its music-synced show, flash the player, and verify clean I2S audio, audio/visual sync through the whole track, and collection-driven group-input modulation, with baked song envelopes | [GitHub issue #194](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/194) (`hw-5cd82ee2`, `2026-08-24`): all twelve checks passed; a 33-pattern show ran a 36.6 s track to clean EOF |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.64 | ESP32-S3 + microSD + MAX98357A | WS2812B | 16x16 matrix plus paired 32x1 VU rails | Single rectangular matrix (serpentine) flanked by a Stereo VU Meter fixture (left GPIO 42, right GPIO 2, data-in Bottom both sides) | `fbuild` 2.5.21 | USB flash via `esptool` through the helper's normal Upload path | Generate the SD Music Player sketch with a Stereo VU Meter, compile, flash, and run the full fifteen-item bench matrix: silence, channel separation, mono mirroring, a calibrated level staircase, ballistics, clipping, all twelve visualizations, all four selection policies, a fifteen-minute soak with the matrix rendering concurrently, track-skip and card-pull interruption, channel swap, both data-in directions, and power draw at the cap | [Bench record (`2026-09-02`)](../reports/bench/stereo-vu-bench.md#bench-record--2026-09-02): all fifteen passed; 2.90-2.92 A measured against a 3000 mA cap at 4.82 V far-end, strips barely warm after ten minutes. Found and fixed two level-scale defects (`c43113f3`, `173dcc3d`) that compile and browser tests could not see |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 (Generic N16R8, 44-pin dual USB-C) + photosensitive LDR module (KS6026 form) | WS2812B | 32x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.21 | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch whose `Light Sensor` on GPIO2/ADC1 drives LED output brightness through Map Range and Smooth; compile, flash, and verify the strip tracks light across covered, normal room light, and direct torch | [Input-peripheral bench record (`2026-09-02`)](../reports/bench/input-peripheral-bench.md#ldr-light-sensor--2026-09-02): all three light conditions passed; ADC measured across the full range with a probe sketch using the same `analogRead(pin) / 4095.0f` expression the generator emits |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 + plain rotary encoder (A GPIO8, B GPIO9, switch GPIO21) | WS2812B | 16x16 | Single rectangular matrix, with an ST7789 1.54-inch panel on Show Status | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Generate a ten-pattern generative show whose pattern selection is driven by a physical encoder through Player Controls into the Pattern Slideshow's Controls input; compile, flash, and verify that turning the encoder changes the running pattern on the LEDs and the panel names it | [Rotary encoder bench record (`2026-09-08`)](../reports/bench/input-peripheral-bench.md#rotary-encoder-pattern-selection--2026-09-08): review finding F1 repaired on hardware — the same chain was dropped by the show generator before `1608c790` |

These are the only fully recorded support rows for v1.0.0.

## Auxiliary display hardware validation

Separate from the LED-output combos above: auxiliary displays (7-Segment Display,
OLED Display, TFT Display, the `Display` (Screen Design) node) are a distinct
peripheral class with their own bus/driver/pin concerns. The same
supported/experimental framework applies, scoped to display hardware.

| Status | Host OS | Browser | Board | Display module (bus) | Node / layout tested | Build engine | Upload method | What was verified | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SSD1306 0.96-inch 128x64 OLED (I2C, SDA GPIO1 / SCL GPIO2) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct orientation, live time/date update — first display hardware pass recorded for this project | Bench record (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | TM1637 4-digit 7-segment (2-wire CLK/DIO) | `RTCInput` (Compile Time) → `SegmentDisplay`, Clock mode | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct digits, minutes advancing live | Bench record (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | MAX7219 8-digit 7-segment (SPI CLK/DIN/LOAD) | `RTCInput` (Compile Time) → `SegmentDisplay`, Clock mode | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Hours:minutes:seconds progressing live, correct digit orientation | Bench record (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 0.96-inch 128x64 OLED (7-pin SPI, `sh1106-oled-096-128x64-spi`) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct orientation and alignment, confirming the SH1106's 2-column RAM offset renders correctly rather than shifting the image | Bench record (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C, `sh1106-oled-128x64-i2c`) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Time/date correct, not-synced state shown correctly, correct orientation and alignment, time progressing live | Bench record (`2026-09-08`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.83 | ESP32-S3 (Generic N16R8, 44-pin dual USB-C, OPI PSRAM) | ST7789V 2.4-inch 240x320 TFT breakout (SPI, SCK 1 / MOSI 2 / CS 5 / DC 6 / RST 7 / BL 10, `st7789v-xpt2046-touch-240x320`; this physical module has no touch controller) | `RTCInput` → `TransportDisplay`, Clock layout; Compile Time, Manual, and NTP sources | `arduino-cli`, ESP32 core 3.3.11 | USB flash via `esptool` 5.3.1 through the app's normal Upload path on COM7 | Blank-screen display-only graph compiled and uploaded without a forced LED output; correct 240x320 orientation/alignment and live time/date; Manual seed started at the exact entered instant and advanced normally; NTP joined 2.4 GHz Wi-Fi, changed to NOT SYNCED on hotspot loss while continuing to run, then returned to SYNCED automatically when the hotspot came back | Bench record (`2026-09-11`, 240x320 RTC panel) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | ST7789 1.54-inch 240x240 TFT (4-wire SPI, `st7789-tft-240x240`) | `PatternCollection` → `PatternSlideshow` → `TransportDisplay`, Show Status layout, no OLED on the bench | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Running pattern named, ordinal counted out of the ten-pattern collection, PLAYING state, correct orientation, and the patterns advancing on the slideshow's own interval | Bench record (`2026-09-08`, colour TFT) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C 0x3C, SDA GPIO18 / SCL GPIO17, `sh1106-oled-128x64-i2c`) **and** ST7789 1.54-inch 240x240 TFT (4-wire SPI, CS 5 / DC 6 / RST 7 / SCK 1 / MOSI 2 / BL 16, `st7789-tft-240x240`) together on one board | `PatternCollection` → `PatternSlideshow` driving both `InfoDisplay` (Pattern Browser) and `TransportDisplay` (Show Status) | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Both panels lit and advancing in step from one `_sel_show` cursor across two different buses; OLED thumbnail, pattern name, ordinal and PLAYING state all correct, with correct orientation and alignment; the TFT's upside-down mounting corrected on glass by `tftRotation` `180`, confirming the 80-row RAM window offset | Bench record (`2026-09-08`, two panels) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C 0x3C, SDA 18 / SCL 17) **and** ST7789 1.54-inch 240x240 TFT (SPI, CS 4 / DC 5 / RST 6 / SCK 1 / MOSI 2 / BL 16), with a DS3231 sharing the OLED's I2C bus | `RTCInput` (DS3231) → both `InfoDisplay` and `TransportDisplay`, Clock layouts, plus a `ButtonInput` wired to both Enabled inputs | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Enabled honoured per panel and at runtime: all four property combinations of two panels, then a button darkening and re-lighting both | Bench record (`2026-09-08`, Enabled) below |

**Bench record (`2026-09-07`, first four rows above):** first hardware pass
for any auxiliary display in this project — none had a recorded physical test
before this session. All four wired individually to the same ESP32-S3, each
driven by `RTCInput` set to Compile Time, generated and uploaded through
`arduino-cli`. One codegen defect was found and fixed during this session
(`4b6e9e01`): `_RtcDateTime` was passed by reference into RTC helper functions
with no forward declaration, so any RTC-driven sketch failed to compile under
the Arduino `.ino` prototype-hoisting trap already documented in
[firmware generation](../development/patterns/firmware-generation.md#c-emission-hazards).

**Bench record (`2026-09-08`, SH1106 I2C row above):** same ESP32-S3, same
`RTCInput` (Compile Time) → `InfoDisplay` wiring, on the newly catalogued
`sh1106-oled-128x64-i2c` part (`019000fc`) — validates both the module and
that a second transport form of an already-supported controller needed no
driver changes, only the catalogue entry.

**Bench record (`2026-09-11`, 240x320 RTC panel):** the loose breakout's
controller, colour polarity, portrait and landscape address windows and
backlight had first been isolated with small probes. The app run then exercised
the real user path: a display-only graph, Graph Health, the Upload tab,
generation, Arduino CLI compile and USB flash. The first black screen exposed a
board-selection wiring change rather than a driver failure: selecting the
ESP32-S3 had retargeted the workbench part to CS 5 / DC 6 / RST 7 / BL 10 while
the panel was still physically wired to the earlier assignment. Rewiring to the
Build Diagram restored the Clock layout without changing firmware.

The same graph then passed three clock sources. Compile Time displayed the
correct build date/time as NOT SYNCED. Manual displayed 2031-12-24 09:45:30 and
advanced normally. Editing that seed exposed and fixed a browser-only defect:
the evaluator had added the age of the whole preview to every newly-entered
Manual seed instead of anchoring when the seed changed. NTP joined a phone
hotspot on 2.4 GHz, corrected the clock and displayed SYNCED; switching the
hotspot off changed the panel to NOT SYNCED without stopping the clock, and
switching it back on restored SYNCED without a reset or reflash. This is a
source/recovery pass, not a long-duration drift measurement.

**Bench record (`2026-09-08`, colour TFT row above):** the first colour TFT
hardware pass recorded for this project — every display row before it is an
OLED or a 7-segment module. A generative show controller was generated for a
ten-pattern collection with a single `TransportDisplay` on the bench and no
OLED beside it, compiled and flashed through `arduino-cli`. The panel named the
running pattern, counted it out of ten, reported `PLAYING`, and stayed correctly
oriented while the show advanced on its own interval.

Three things this establishes that no compile could:

- **A TFT-only Show Status build exists at all.** Until `1608c790` the layout
  read `_sel_show.highlight` and `_selBrowsing(_sel_show)` while the cursor was
  declared only for an OLED Pattern Browser or the then-baked artwork, so this exact
  graph did not compile (review F2).
- **Pattern names do not depend on thumbnails.** With no OLED there is no
  thumbnail table in the sketch, and the name still rendered — the name table
  from `39f17bc9` reaching real glass.
- **A 240x240 module on ST7789V silicon is sized from the catalogue.** The
  chip-name default is the 240x320 touch panel's geometry; correct orientation
  here is `tftControllerForProps`'s `resolutionPx` override behaving on
  hardware rather than in a unit test.

**Bench record (`2026-09-08`, two panels):** an I2C OLED and an SPI TFT on the
same ESP32-S3, in one generated show controller, both drawing the same running
collection. This is the case every earlier display row left open: each of them
put one module on the bench at a time, so nothing had yet shown two auxiliary
displays coexisting in one sketch.

What it establishes:

- **One cursor drives both panels.** The two advanced in step as the slideshow
  rotated, which is `_sel_show` reaching an OLED Pattern Browser and a TFT Show
  Status from the single emission point rather than each layout keeping its own
  idea of what is playing.
- **Two buses coexist.** `Wire.begin(18, 17)` for the OLED and `SPI.begin(1, -1, 2, -1)`
  for the TFT in one setup, with no interference in either direction — the
  I2C/SPI split the driver has always assumed, on real silicon.
- **The Pattern Browser's baked thumbnails reach glass beside a colour panel.**
  The OLED drew the thumbnail, name and ordinal correctly with the 2-column
  SH1106 offset intact, in the same sketch that emits the TFT's name table.

The TFT drew no picture on that bench because Show Status was then a
text-only layout. Since D-02 Show Status and Now Playing picture the LEDs
live, streaming the show's or player's own `leds` canvas into a 96-pixel
square ten times a second, for a collection of any size. That drawing is
unit-tested for preview/firmware parity only; it has no bench row yet, so on
glass it is experimental until it is checked on a panel, including with an SD
card streaming audio on the same SPI bus.

The panel was physically mounted upside down, which turned into a fourth
result: setting the node's `tftRotation` to `180` corrected it on glass. That
exercises the one part of the rotation path a unit test cannot vouch for. A
240x240 ST7789 is a window into 240x320 of controller RAM, so a flipped
mounting has to move the visible window 80 rows or the image sits eighty rows
off the panel; `tftWindowOrigin` derives that offset rather than hardcoding it,
`tftSurface.test.ts` asserts it, and the panel now confirms it. A wrong offset
here would have produced a plausible-looking upright image in the wrong place
rather than an obvious failure.

Still untested on this pair: rotations `90` and `270`, which additionally swap
the visible axes through MADCTL's `MV` bit and move the window offset to the
column (`{ col: 80, row: 0 }` at `270`); the display editor's own
Portrait/Landscape write, which rotates the panels a mounted custom document is
plugged into and is a different path from this fixed layout's property (HW-02);
Enabled semantics; and touch, which this module has no controller for.

What this run did not cover, the rotation here being the slideshow's own timer:
control-driven pattern selection, since settled the same day by the
[rotary encoder record](../reports/bench/input-peripheral-bench.md#rotary-encoder-pattern-selection--2026-09-08)
on this same board and panel. An OLED and a TFT sharing one cursor was also
open here, and is settled by the two-panel record below. Still open: the
panel's Enabled semantics, and touch, which this module has no controller for.

**Bench record (`2026-09-08`, Enabled):** the semantics review F4 called out —
"changing the physical panel's `enabled` property from true to false produces
byte-for-byte identical normal C++" — tested on glass, in the normal sketch that
defect named.

One DS3231 drove the Clock layout on both an I2C OLED and an SPI TFT at once,
with the RTC and the OLED sharing SDA 18 / SCL 17. All four combinations of the
two Enabled properties were built and flashed: OLED only, TFT only, both, and
neither. Each panel went dark on its own and left the other running, which is
the per-panel latches (`_tftOn_<id>`, `_oledOn_<id>`) behaving as independent
gates rather than one shared switch. "Neither" is the case that could not have
existed before the repair, since that build used to be identical to "both".

A `ButtonInput` was then wired into both Enabled inputs, moving the signal from
compile time to runtime. Unpressed, both panels stayed dark; a press turned both
on. That covers the wired-Enabled case the templates used to refuse outright,
and the re-enable half of the rule — a disabled panel is still built and still
initialised, so it can come back.

It also exercises the one-`Wire` rule incidentally: an RTC and an I2C display on
the same two pins, started once, both answering.

Found and fixed during this run (`f0b54316`): the browser node previews did not
follow Enabled. A panel with no surface returned before touching its canvas, so
the last lit frame stayed on screen while the glass was dark — the preview
contradicting the firmware on the one signal that means "is this panel lit". The
evaluator was already correct; only the drawing skipped.

Not covered: Enabled on a mounted custom `Display` document, where the rule also
has to rest widget outputs — these are fixed Clock layouts with no widget
outputs to rest. That case needs a classic-ESP32-sized LVGL heap first (HW-25)
or an ESP32-S3 panel with a document mounted.

Not yet recorded as a supported row: the ESP32-2432S028 ("CYD") integrated
touch TFT board — see the note under "Recorded validations that are not yet
full support rows" below.

### Upload engine default

Studio defaults to `fbuild` whenever it is installed, and falls back to `arduino-cli`
when it is not. A saved choice in Board & Port still wins. From 2026-09-03 to
2026-11-09 the default was `arduino-cli`, because fbuild 2.5.21 spent about three
minutes deciding that an unchanged ESP32 build needed no work. That delay was fixed
upstream in 2.5.22 and re-measured on 2.5.26; see the
[fbuild workaround report](../runbooks/fbuild-workarounds.md#9-a-build-with-nothing-to-do-still-takes-three-minutes).

The default does not retroactively invalidate the hardware rows above, which name
their engine, and it does not promote unrecorded fbuild/board combinations to
supported status.
The rows remain evidence for exactly the engine, board, host, browser, layout, and action
they name.

## Recorded validations that are not yet full support rows

- **2026-10-03 — ESP32-S3 N16R8, Keyestudio KS0026 IR receiver,
  WS2812B 16×16 matrix (`arduino-cli`), remote power control.** User-reported
  physical pass on the Generic 44-pin dual USB-C S3 board: receiver signal on
  GPIO2, LED data on GPIO1, Arduino-ESP32 3.3.11 and Arduino-IRremote 4.7.1
  with Studio's S3 RMT capture adapter. Compile-checked FQBN:
  `esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB,CDCOnBoot=cdc`.
  Windows and Chrome were used; exact OS/browser versions and remote model
  were not recorded. Learning saved a NEC key (address 0, command 69). After
  uploading the project, LEDs initially stayed dark; the UART boot log exposed
  `rmt_new_tx_channel: intr_priority conflict`. Matching the IR receiver's RMT
  interrupt priority to FastLED in `6dcaeae5` restored LED output and remote
  power control, which the user confirmed. A subsequent physical test confirmed
  separate learned On and Off keys wired into Toggle's new On/Off inputs,
  with Toggle Out driving LED Enabled. Their individual codes were not
  recorded. This confirms learning, upload, IR/clockless-LED coexistence, and
  remote on/off control for the pictured pattern-slideshow graph. It does not
  complete the repeat/unknown-key/rapid-press/long-run suite or an SD/player
  hardware pass; those combinations remain experimental. Receiver voltage and
  divider resistor values were not measured during this session.

- **2026-08-09 — ESP32-S3, HUB75 output (`fbuild`), two passes same session.**
  A real ESP32-S3 driving a P4 64×64 HUB75 panel (single panel, `layout:
  matrix`, default pinout): (1) 🧪 Flash Wiring Test compiled, flashed, booted
  cleanly, and displayed the diagnostic pattern correctly, confirming the pin
  fix and the GPIO0→CLK boot-strapping choice in `nodeLibrary.ts`'s HUB75
  defaults are safe in practice on this board+panel combo; (2) a normal
  `generateCpp` Upload of a real pattern graph — including a wired `MicInput`
  (FastLED's native on-device audio engine) — also ran correctly, confirming
  HUB75 output and the FastLED audio engine coexist on this board with no
  conflict. No full row yet — missing the exact host OS/browser version
  fields. Live Stream, panel chaining / folded grids / rotated panel layouts,
  and the show/player generators are still **unvalidated on real HUB75
  hardware**. Mixed HUB75 + **addressable-strip** output on one board is not
  a validation gap here — it is unsupported by design. See
  `docs/design/hub75-output.md` and `todo.md`.
- **2026-07-28 — classic ESP32, music-sync SD-show pipeline (`fbuild`),
  partial/failed bring-up.** The run reached the real provisioning/player path
  and exposed four defects: the provisioner's initial SD-write acknowledgement
  timeout was too short, the stock dual-OTA partition capped the Player sketch,
  `ESP32-audioI2S` releases ≥3.1.0 allocated more buffer than a non-PSRAM ESP32
  could provide, and the generated Player used the wrong DAC/time-position
  APIs. Commit `4dc22f1` fixes those findings (20 s acknowledgement timeout,
  `huge_app.csv`, pinned `ESP32-audioI2S` 3.0.12, and
  `getAudioCurrentTime()`), but no confirming end-to-end playback pass or full
  six-field environment record exists yet. SD-show provisioning therefore
  remains experimental.
- **2026-08-16 — classic ESP32, first successful bring-up (`fbuild` 2.5.16).**
  A Generic 38-pin DevKit (ESP32-D0WD-V3 rev v3.1, WROOM, no PSRAM) driving a
  16×16 serpentine WS2812B panel through a 74AHCT125 level shifter on GPIO16,
  with the panel on its own 5 V supply. A live-graph sketch compiled, flashed
  and ran with correct output — the row above. Three further things this run
  settled:
  - **The `fbuild` `.ino` revert is now hardware-validated.** `_write_fbuild_main`
    went back to writing a plain `.ino` on 2026-08-10 on the strength of the
    2.5.16 prelude fix (FastLED/fbuild#1275) and had never been run on a board.
    It compiles and runs.
  - **`huge_app.csv` boots on a non-PSRAM classic ESP32** — one of the four
    defects from the failed 2026-07-28 run above. A stale dual-OTA table from
    before the fix produced `ota data partition invalid and no factory` at boot;
    an `esptool erase-flash` followed by a normal upload cleared it, and the
    error has not returned. The remaining three defects still await an
    end-to-end SD-show pass.
  - **The capacity meter correctly discards fbuild's bogus RAM figure.** This
    build self-reported `RAM: 340.12KB / 320.00KB (106.3%)` and still linked,
    flashed and verified; the meter showed `flash 15%` with no SRAM figure
    rather than a false overflow.

  **Board-level gotcha worth passing to other testers:** this DevKit has a
  USB-C socket with no CC pull-down resistors, so a proper USB-C source refuses
  to supply VBUS and the board is completely dead on a C-to-C cable — no power
  LED, no enumeration — while a permissive charger brick powers it fine. It
  needs a USB-A-to-C cable. Nothing about this is a Studio fault, but it looks
  exactly like a broken board.

- **2026-09-08 — ESP32-2432S028 ("CYD") integrated touch TFT, basic SPI
  bring-up only (`arduino-cli`).** Studio's `TransportDisplay` part
  `st7789v-xpt2046-touch-240x320` auto-assigns pins as if driving a loose
  breakout; this board's panel and touch controller are hard-wired on its own
  PCB and needed every pin manually overridden to the board's real, fixed
  wiring before anything would light up correctly. Wired to `RTCInput`
  (Compile Time), the panel rendered the `Waiting` layout — the correct result
  at the time of this bring-up, before `fecbc2bb` added the normal-sketch
  TFT Clock treatment. This run verified clean, correctly-oriented, uninverted
  Waiting text, not the later Clock screen; that is evidence
  (not proof) this unit's panel is ST7789-compatible despite most
  ESP32-2432S028 units shipping ILI9341, a controller Studio then had no driver
  for. Not promoted to a support row: the imported board profile did not yet
  model this board's fixed internal wiring, the controller identity is not
  confirmed, and Now Playing / Fixed Transport / Show Status plus
  Studio-generated touch are untested — they need a real Music Player (SD +
  audio) graph, a materially larger test than this bring-up pass.

  **2026-09-10 follow-up — screen and raw touch characteristics, still not a
  support row.** The board is marked `ESP32-2432S028` with no printed revision;
  Windows enumerated its CH340 bridge on COM8 and `esptool` identified an
  ESP32-D0WD-V3 revision 3.1. Arduino CLI 1.5.1, ESP32 core 3.3.11 and esptool
  5.3.1 compiled and uploaded three small probes through the fixed onboard
  wiring. The LCD drew across the full 240x320 portrait surface with USB at the
  bottom on CS 15, DC 2, SCK 14, MOSI 13 and backlight 21. A white border, two
  edge bars, four independently coloured corner squares and a centre cross all
  landed at the correct positions. `INVON` made every test colour its exact
  complement; `INVOFF` produced the intended white/yellow/cyan/red/green/blue/
  magenta pattern. This unit therefore needs normal panel polarity rather than
  the loose ST7789V module's catalogued inversion flag.

  The onboard XPT2046 answered on CS 33, IRQ 36, SCK 25, MOSI 32 and MISO 39.
  With USB at the bottom, raw X runs right-to-left and raw Y runs top-to-bottom;
  provisional edge bounds derived from the target centres were X 3850..290 and
  Y 100..3640. After applying those directions and bounds, centre and all four
  target-square presses landed inside their intended targets, with sampled
  centres within about 4-8 pixels. This is a raw hardware/calibration probe,
  not proof of the Studio's current `touchXMin`/`touchYMin` property mapping or
  its Diagnostics layout. GPIO36 is input-only: the probe confirmed that
  `INPUT_PULLUP` logged `gpio_pullup_en` error 85 while plain `INPUT` read IRQ
  correctly. Generated touch setup now selects plain `INPUT` for GPIO34-39 on
  classic ESP32 targets; that generator repair still needs an on-device rerun.

  Controller identification remains open. Direct `RDDID`/ID-register reads and
  the ILI9341 indexed-read sequence returned stable status/pixel-format values
  but neither the ST7789V `85 85 52` signature nor a useful ILI9341 identity;
  the visible four-wire flex is marked only `L2`. The existing command path is
  operational, but that shared behaviour is not enough to name the silicon.
  A board profile with fixed internal ownership, exact controller evidence,
  Studio-generated touch, SD/audio sharing and load/soak results is still
  required before promotion.

  **2026-09-14 app-side follow-up — still not a support row.** The hand-pin-
  entry step both runs above describe is gone: selecting the ESP32-2432S028R
  board profile now adds the panel and its Touch node already wired to the
  pins recorded here, holds them against board retargeting, and keeps them out
  of the pool every other part draws from. The panel reset is modelled as tied
  rather than as GPIO 255, and this board's default I2C bus moved to GPIO27/22
  because GPIO21 is the backlight. None of that is bench evidence — it is the
  app repeating what this bring-up measured — so the promotion conditions above
  are unchanged, and the same physical unit still needs to confirm it.

  **2026-09-14 — guided touch calibration on the bring-up unit, still not a
  support row.** Windows 11 Home 10.0.26200, Chrome, arduino-cli 1.5.1 with
  ESP32 core 3.3.11, `esp32:esp32:esp32` on COM6. fbuild 2.5.22 was installed
  but not the active engine for this run.

  Selecting the **ESP32-2432S028R** board profile added its fitted panel and
  Touch node, and those stored pins drove real hardware with nothing typed in:
  CS 15, DC 2, SCK 14, MOSI 13, MISO 12, backlight 21 for the LCD, and CS 33,
  IRQ 36, SCK 25, MOSI 32, MISO 39 for the XPT2046. This is the step the
  2026-09-08 entry above records doing by hand for every pin. The panel also
  initialised with its reset modelled as tied (`255`, no GPIO), confirming that
  reading of the board.

  The wizard's own measuring sketch compiled, uploaded and ran: backlight on,
  four numbered corner targets and its instruction drawn, raw samples streamed
  as `FLS_STAT touchx/touchy`, and four corners captured. **This closes the
  pending IRQ rerun** the 2026-09-10 entry left open — touch answered with the
  generated `pinMode(36, INPUT)` path for classic-ESP32 GPIO34-39, so the
  `gpio_pullup_en` error 85 repair is confirmed on device rather than reasoned.

  The run measured X running right-to-left and Y top-to-bottom, agreeing with
  the 2026-09-10 probe, and saved `touchXMin 408 / touchXMax 3646 / touchYMin
  331 / touchYMax 3674` with `touchFlipX` set and `touchFlipY` clear. The span
  is inset relative to that probe's edge-derived figures because the wizard
  asks for the centre of a 28-pixel corner box rather than the extreme edge;
  the *direction* is what the two runs agree on. Re-entering the wizard after
  saving drew each mark under the finger that made it, which exercises the
  descending-span mapping in `_xptPoint` on device.

  **Not established by this run.** The controller identity remains unknown.
  Only the measuring sketch ran: the three real generators' touch paths (fixed
  layouts in a normal sketch, the SD player, an LVGL screen design) emit the
  same span through the same helper and are covered by
  `reversedTouchAxis.test.ts`, but none of them has been flashed to this unit
  with a saved calibration. Nothing here speaks to Now Playing / Fixed
  Transport / Show Status, SD and audio sharing the SPI bus, load or soak — so
  the promotion conditions in the entry above are unchanged.

## CI-covered host/platform coverage

These jobs reduce risk, but they are not substitutes for manual browser or
board validation:

| Status | Coverage | Environment | What it proves | What it does not prove |
| --- | --- | --- | --- | --- |
| CI-covered | Frontend lint/test/build | `ubuntu-latest`, Node 22, Vitest `jsdom`, Vite build | The web app compiles, tests pass, and the production bundle builds | Real browser behavior, USB upload, audio permissions, or hardware behavior |
| CI-covered | Backend helper tests | `ubuntu-latest`, Python 3.11 | API logic and helper request handling pass under pytest | Real serial ports, board flashing, or toolchain installs |
| CI-covered | Backend dependency install | `ubuntu-latest`, `macos-latest`, `windows-latest`, Python 3.11 | Pinned helper dependencies install cleanly and import successfully on all three desktop OS families | End-to-end helper launch, browser integration, or hardware upload |
| CI-covered | Portable desktop packaging | `windows-latest`, `ubuntu-22.04`, `macos-15` ARM64, and `macos-15-intel`; Python 3.11, Node 22, PyInstaller | The native archive builds, bundled `fbuild`/`esptool` tools execute, and the frozen launcher serves its status, health, and app-shell endpoints | Code signing/notarization, clean-user installation, default-browser behavior, physical serial ports, or hardware upload |

## Experimental until validated

Unless a future row says otherwise, treat the following as experimental:

- **Choosing the LED driver on the Board** (`ledDriver` other than Auto): the
  S3's LCD_CAM drivers, the classic ESP32's I2S driver and RMT on the C6 and
  H2. Built from the pinned FastLED 3.10.9 sources
  ([board capabilities](../architecture/board-capabilities.md#choosing-the-driver));
  its compile fixtures (`npm run gen:compile-fixtures -- led-drivers`) have
  not yet been compiled and nothing has run on a board. FastLED itself warns
  that the classic I2S driver may be unreliable on ESP-IDF 5. Graduating each
  driver needs a dated row driving several outputs under Wi-Fi load.

- **Bluetooth music on the Music Player** (Music Source = Bluetooth): the
  board is an A2DP speaker a phone pairs with, playing the stream through an
  I2S amplifier or DAC, feeding it to the decoder tap and taking track details
  and play, pause, skip and volume over AVRCP
  ([player patterns](../development/patterns/player-shows-and-controls.md#music-player)).
  Classic ESP32 only, since the S3, C3, C6 and H2 have Bluetooth Low Energy
  alone; arduino-cli only, with ESP32-A2DP v1.8.9 and arduino-audio-tools
  v1.2.6 pinned. On 2026-10-30 a 16x16 player with two audio patterns, beat
  transitions, Energy Pacing and four controls compiled for the classic ESP32
  through the helper's arduino-cli path (core 3.3.12, `huge_app`), with no
  warnings: 1,232,743 bytes of flash (39 %) and 54,368 bytes of static RAM
  (16 %). The Bluetooth stack takes its heap at runtime, which that figure does
  not count. Nothing has run on a board yet. Graduating it needs a dated row
  that pairs a phone, plays through a track change, and checks beat response,
  panel track details and the classic ESP32's RAM headroom with LEDs running.

- **Internet radio on the Music Player** (Music Source = Internet Radio):
  stations listed on the node (by URL or from radio-browser.info), a card's
  `stations.m3u` or the phone station page, streamed with ESP32-audioI2S
  3.0.12 over the shared network through an I2S amplifier or DAC, with a
  watchdog that skips a station that does not start within 12 s or keeps
  dropping ([internet radio](../design/internet-radio.md)). Any ESP32 with
  Wi-Fi (or a cable); arduino-cli builds it, fbuild untested.
  On 2026-10-30 a 16x16 player with two audio patterns, four controls, an
  SH1106 OLED, a card playlist and the editing station page compiled for the
  classic ESP32 through the helper's arduino-cli path (core 3.3.12,
  `huge_app`): 1,559,335 bytes of flash (49 %) and 70,656 bytes of static RAM
  (21 %). The decoder's stream buffer and TLS take heap at runtime, which that
  figure does not count.
  Nothing has run on a board yet. Graduating it needs a dated row that plays
  a station through a station change, skips a dead one, loads a card
  playlist, adds a station from the phone page, and checks beat response and
  RAM headroom with LEDs running.

- **Several boards in one project** (root todo, D-03): a second controller
  on the bench, its own parts and sketch, and the clock-sync protocol that
  keeps boards on one animation clock and one show pattern over UDP
  ([design](../design/multi-board.md)). Both boards of a clock-sync pair
  compile on both engines
  ([record](../reports/compile/v1-targeted-pass-compile-checks.md), 2026-11-12);
  none has run on hardware, and the
  bench row is in the [bench backlog](../plans/bench-backlog.md#network-and-data-links).
- **Board links over ESP-NOW** (root todo, D-13): numbers, switches, presses,
  colours, text, times and panel fields sent between the boards of one project
  over authenticated ESP-NOW broadcast, so one board can run the LEDs and music
  while another runs the screen and controls
  ([design](../design/board-links.md)). ESP32 with a radio (classic, S2, S3,
  C3, C6) and ESP8266 only. The frame codec is checked on the host and linked
  pairs compile for ESP32, ESP32-S3 and ESP8266
  ([compile checks](../reports/compile/board-link-compile-checks.md)). An
  ESP32-S3 Music Player and an ESP32 touch screen ran linked on and off Wi-Fi
  ([bench record](../reports/bench/board-link-bench.md)): about 250 ms from a
  press to the player acting, 15 m through four walls without loss, and 75 KB
  of the render board's heap for the radio. An ESP8266 Web Remote on Wi-Fi
  set that board's LED brightness through resets of each board and a hotspot
  drop, and an OLED and a bare encoder on an ESP32 drove the player's volume,
  Next and title. The D-13 bench row is complete.
- **Library bundles** (patterns, palettes, collections by file, clipboard or
  link) are software-only and need no hardware row; trust on import is
  decided when the content reaches the canvas
  ([design](../design/library-sharing.md)).
- All browsers except the exact Chrome builds named by a supported row above.
- All host OS + browser combinations except the exact Windows 11 Home (build
  10.0.26200) + Chrome combinations named by a supported row above.
- All boards except ESP32-S3, ESP8266, and the classic ESP32 (see the rows
  above). The classic-ESP32 row covers a normal live-graph upload only — its
  SD-show path is still experimental, per the 2026-07-28 note.
- **The Arduino Nano 33 BLE and Nano RP2040 Connect were withdrawn** on
  2026-10-08. On Arduino's Mbed core FastLED 3.10.5, pinned then, fails in its own
  nRF52 and RP2040 output drivers, so no LED sketch built on either
  ([IR compile record](../reports/compile/ir-compile-checks.md#mbed-nano-boards-on-arduino-cli-8-october-2026)).
  Their Blender assets were deleted, so bringing either back means modelling
  it again.
- **The Arduino Due was withdrawn** on 2026-10-08. Arduino's SAM core compiles
  with GCC 4.8.3, which FastLED 3.10.5, pinned then, does not build on, so no LED
  sketch built there. A newer compiler borrowed from another core builds a
  plain LED sketch, but nothing has run on a board
  ([IR compile record](../reports/compile/ir-compile-checks.md#arduino-due-on-arduino-cli-8-october-2026)).
  The board importer skips its asset until that asset is deleted.
- **Arduino Nano ESP32** (`arduino-nano-esp32`, `esp32:esp32:nano_nora`). Its
  profile follows Arduino's datasheet and pinout, and its normal-sketch
  fixture [compiles](../reports/compile/controller-board-compile-checks.md)
  with the core's GPIO pin numbering, which Studio selects because its
  sketches use GPIO numbers. Nothing has been flashed: the board uploads
  through Arduino's DFU bootloader rather than esptool. Graduating it needs a
  dated row that flashes it from Studio and shows an LED output on D6 driven as
  GPIO9, a part on the A4/A5 I2C default, and Serial on the USB port. VIN takes
  6 to 21 V and there is no 5 V input, so the Build Diagram plans no 5 V
  converter for it.
- **WT32-ETH01** (`wt32-eth01`, `esp32:esp32:wt32-eth01`). Its profile follows
  Wireless-Tag's datasheet and pinout drawing, and its Ethernet is part of the
  board: Art-Net and NTP reach the network through its LAN8720A with no Wi-Fi
  credentials. Its normal-sketch fixture
  [compiles](../reports/compile/controller-board-compile-checks.md). Nothing
  has run on a board. It has no USB, so it is powered through its 5V pin and
  flashed through a USB-to-serial adapter. Graduating it needs a dated row
  with an Ethernet link up, an address by DHCP and by static configuration,
  Art-Net received over the cable driving an LED output, NTP sync, recovery
  after the cable is pulled and replugged, and an upload through the adapter.
- **QuinLED Dig-Uno v3.1** (`quinled-dig-uno`, `esp32:esp32:esp32`). Its
  profile follows QuinLED's dimension drawing, pinout and firmware profile.
  The Build Diagram lands wires on its scattered screw terminals and headers:
  LED1 is the level-shifted GPIO16 output, LED2 is GPIO3, and VIN accepts
  5-24 V through the onboard fuse. It shares the already-covered generic
  ESP32 build and has not run on a board here. Graduating it needs a dated row
  that uploads from Studio, drives separate LED runs from LED1 and LED2,
  reads Button, Q1-Q4 and A0, exercises GPIO21/GPIO22 I2C, and checks the
  Build Diagram against a v3.1 board before applying 5 V and one higher LED
  supply voltage.
- **Adafruit Sparkle Motion** (`adafruit-sparkle-motion`, PID 6100,
  `esp32:esp32:esp32`). Its profile follows Adafruit's published schematic,
  learn-guide pinout and Eagle outline (50.8 mm by 33.147 mm). SIG1-SIG4 are
  the 5 V level-shifted outputs GPIO21, GPIO22, GPIO19 and GPIO23. STEMMA QT
  is GPIO14/GPIO13, and the HUSB238 USB-PD chip sits on that bus at 0x08. VIN
  accepts 5-24 V from the barrel jack or from USB-C PD (5, 12 or 20 V). The
  Build Diagram uses the generic schematic: there is no measured render, so
  wires do not land on the real terminals. It shares the generic ESP32 build
  and has not run on a board here. Graduating it needs a dated row that
  uploads from Studio, drives separate LED runs from SIG1 and SIG2 at 5 V and
  at one higher supply voltage, reads the GPIO27 JST pad, exercises the
  STEMMA QT bus, and checks the Build Diagram against a PID 6100 board once
  a render exists.
- **Adafruit Sparkle Motion Mini** (`adafruit-sparkle-motion-mini`, PID 6160,
  `esp32:esp32:esp32`). Its profile follows Adafruit's published schematic,
  learn-guide pinout and Eagle outline (30.48 mm by 19.749 mm). The LED pads
  are GPIO32 and GPIO33, level-shifted to 5 V. STEMMA QT is GPIO19/GPIO22.
  Power is USB-C only, rated 5 V at 4 A; the 5 V pad feeds the LEDs and is
  not a second input. The Build Diagram uses the generic schematic. It shares
  the generic ESP32 build and has not run on a board here. Graduating it
  needs a dated row that uploads from Studio, drives separate LED runs from
  GPIO32 and GPIO33, reads the GPIO13 JST pad, exercises STEMMA QT, and
  checks the Build Diagram against a PID 6160 board once a render exists.
- **QuinLED Dig-Quad v3.1** (`quinled-dig-quad`, `esp32:esp32:esp32`). Its
  profile follows QuinLED's dimension drawing, v2/v3 pinout and pre-assembled
  specifications. The Build Diagram lands wires on the dual high-current
  input, GPIO headers and four level-shifted outputs: LED1-LED4 are GPIO16,
  GPIO3, GPIO1 and GPIO4. It shares the generic ESP32 build and has not run on
  a board here. Graduating it needs a dated row that uploads from Studio,
  drives four independent LED runs, reads Button, Q1-Q4 and A0, exercises
  I2C on its default Q4 (SDA, GPIO32) and Q1 (SCL, GPIO15) pair and, in a
  separate run, the Q1R relay output, checks all five fuse groups, and compares the
  Build Diagram against a v3.1 board before applying 5 V and one higher LED
  supply voltage. High-current validation must record wiring, cooling, load
  current and fuse values.
- **The v1.0.5 board profiles**: Arduino Uno R3 (`arduino-uno-r3-dip`),
  Arduino Nano (`arduino-nano-classic`), Arduino Mega 2560 Rev3
  (`arduino-mega-2560-rev3`), Espressif ESP32-DevKitC V4
  (`espressif-esp32-devkitc-v4-38pin`), Raspberry Pi Pico
  (`raspberry-pi-pico`), Teensy 4.0 (`teensy-4-0`), Seeed XIAO ESP32C3
  (`seeed-xiao-esp32c3`), NodeMCU v2 (`esp8266-nodemcu-v2-amica`) and
  Adafruit Feather ESP32-S3 (`adafruit-feather-esp32-s3`). Each pin map
  follows the maker's datasheet, pinout and core variant, authored
  2026-11-29. Each shares an already-compiled family build (AVR, classic
  ESP32, RP2040, Teensy 4, ESP32-C3, ESP8266, ESP32-S3), so no new compile
  fixture was added, and none has run on a board here. On the Uno, Nano and
  Mega the power input is VIN (7-12 V), because Arduino advises against
  feeding the 5V pin, so the Build Diagram plans no 5 V converter for them.
  The Build Diagram lands wires on measured pads for all nine; the Mega and
  Feather ESP32-S3 models were rebuilt to their real headers. Graduating each needs a dated row that uploads from Studio, drives
  an LED output on the profile's default data pin, uses a part on the default
  I2C pair, and compares the Build Diagram with the board in hand.
- **The first post-v1.0.5 board profiles**: Raspberry Pi Pico 2
  (`raspberry-pi-pico-2`) and Pico 2 W (`raspberry-pi-pico-2-w`), Arduino Uno
  R3 SMD (`arduino-uno-r3-smd`), Arduino UNO R4 Minima
  (`arduino-uno-r4-minima`) and UNO R4 WiFi (`arduino-uno-r4-wifi`), LOLIN C3
  Mini V2.1.0 (`lolin-c3-mini`), Espressif ESP32-C3-DevKitM-1
  (`esp32-c3-devkitm-1`), Seeed XIAO ESP32C6 (`seeed-xiao-esp32c6`) and
  Adafruit ESP32 Feather V2 (`adafruit-feather-esp32-v2`), authored
  2026-11-30 from the makers' pinouts and core variants. No compile was run
  for this batch, and none has run on a board here. The UNO R4 boards take
  6-24 V on VIN. The Build Diagram lands wires on measured pads for all nine,
  each pad checked against its drilled hole; the Feather V2 model was rebuilt
  with Adafruit's 12 + 16 headers. Graduating each needs the same dated row as
  the v1.0.5 profiles.
- **The second post-v1.0.5 board profiles**: Adafruit Feather ESP32-S2
  (`adafruit-feather-esp32-s2`) and QT Py ESP32-S2 (`adafruit-qt-py-esp32-s2`),
  Espressif ESP32-S2-DevKitC-1 (`espressif-esp32-s2-devkitc-1`),
  ESP32-C6-DevKitM-1 (`esp32-c6-devkitm-1`) and ESP32-H2-DevKitM-1
  (`esp32-h2-devkitm-1`), LOLIN S2 Mini (`lolin-s2-mini`), Adafruit Feather
  HUZZAH ESP8266 (`esp8266-adafruit-feather-huzzah`) and WEMOS D1 R2
  (`esp8266-wemos-d1-r2`), authored 2026-11-30 from the makers' pinouts, PCB
  files and core variants. No compile was run for this batch, and none has
  run on a board here. All eight draw measured renders; the HUZZAH model was
  rebuilt with Adafruit's 12 + 16 headers. The D1 R2 profile describes the
  blue board with Uno-style labels; the black V2.x board differs. Graduating
  each needs the same dated row as the v1.0.5 profiles.
- **The third post-v1.0.5 board profiles**: Arduino Leonardo
  (`arduino-leonardo`), Micro (`arduino-micro`), Nano Every
  (`arduino-nano-every`), Nano 33 IoT (`arduino-nano-33-iot`) and Zero
  (`arduino-zero`), SparkFun Pro Micro 5V (`sparkfun-pro-micro-5v`), and
  Adafruit Feather M0 Express (`adafruit-feather-m0-express`), Feather M4
  Express (`adafruit-feather-m4-express`), QT Py SAMD21 (`adafruit-qt-py-m0`)
  and Grand Central M4 (`adafruit-grand-central-m4`), authored 2026-11-30 from
  the makers' pinouts, PCB files and core variants. No compile was run for
  this batch, and none has run on a board here. All ten draw measured renders
  (the seven pictures that printed wrong labels or headers were rebuilt on
  2026-11-30). FastLED's own pin
  table for the Zero (also used by the Feather M0 Express) maps D0/D1, D2/D4
  and pins 26-30 differently from Arduino's core, so their profiles steer LED
  data to other pins. The helper now builds the Pro Micro 5V for its 16 MHz
  CPU on arduino-cli; before, it took SparkFun's first menu choice, the 3.3 V
  8 MHz part. The Feather M0 Express is its own upload target
  (`adafruit:samd:adafruit_feather_m0_express`), because its variant moves
  I2C to pins 26 and 27 and puts the SPI flash on D2-D4. Graduating each
  needs the same dated row as the v1.0.5 profiles.
- **The fourth post-v1.0.5 board profiles**: PJRC Teensy LC (`teensy-lc`),
  3.2 (`teensy-3-2`) and 3.6 (`teensy-3-6`); Adafruit Feather nRF52840
  Express (`adafruit-feather-nrf52840-express`), Seeed XIAO nRF52840
  (`seeed-xiao-nrf52840`) and Nordic nRF52840 DK (`nordic-nrf52840-dk`); the
  STM32 Blue Pill (`stm32-blue-pill-f103c8`), WeAct Black Pill F411CE
  (`weact-black-pill-f411ce`) and ST Nucleo F429ZI and F439ZI
  (`stm32-nucleo-f429zi`, `stm32-nucleo-f439zi`); and the ESP32-2432S028R
  (`esp32-2432s028r`), authored 2026-11-30 from the makers' pinouts, user
  manuals and core variants. The Blue Pill and CYD are clone boards checked
  against community pinouts and their cores. No compile was run for this
  batch, and none has run on a board here. All draw measured renders (the
  pictures that printed wrong labels or headers were rebuilt on 2026-11-30);
  the nRF52840 DK's header and hole positions and the CYD's connector places
  are estimates from a diagram and a photograph. Graduating each needs the same
  dated row as the v1.0.5 profiles.
- **ESP32-C6 and ESP32-H2 Super Mini** (`esp32-c6-super-mini`,
  `esp32-h2-super-mini`): clone-family profiles authored 2026-11-30 from
  component-side photos and the maker's pinouts, with models rebuilt to match:
  2.54 mm castellations (10 + 10 and 9 + 9) and interior through-holes
  (GPIO12, 13, 21, 22 and 23 on the C6; GPIO22, 25, 26 and 27 on the H2) that
  the Build Diagram wires as their own pads. No compile was run for them, and
  neither has run on a board here. Sellers vary the regulator, antenna, LED and
  silkscreen. Graduating each needs the same dated row as the v1.0.5
  profiles.
- **Custom boards** (Hardware → Custom board). A user-defined header map on
  a reviewed ESP32 or ESP32-S3 build template is a schematic: its labels,
  pad positions and supply pads are the user's declarations, and no custom
  layout has yet been compared against a real board or flashed on the bench.
  Representative normal, slideshow and SD-player projects compile on ESP32
  and ESP32-S3
  ([compile record](../reports/compile/custom-board-compile-checks.md)). Its
  build settings are those of the chosen template's module.
- All LED chipsets except the recorded WS2812B row above.
- All matrix/strip sizes except the recorded 16x16, 10x1, 60x1, and 65x1 rows above.
- Tiled panels and custom XY maps (non-rectangular layouts) — strip layout has
  recorded 10x1 ESP8266 plus 60x1 and 65x1 ESP32-S3 validations only for their
  exact rows and actions above.
- `arduino-cli` hardware combinations beyond the recorded rows above. It is the
  recommended ESP32 workflow because of fbuild's repeat-upload latency, but that
  operational recommendation is not a substitute for a dated hardware-validation row.
- PSRAM modes except OPI on the exact ESP32-S3 rows above that name it.
- **The FastLED audio detector nodes: Vibe, Song Structure, Pitch Detect and
  Waveform.** They compile on classic ESP32 and ESP32-S3 with an INMP441
  engine, and their browser ports are tested against synthetic signals, but
  no bench row has run them against a real microphone. Pitch Detect covers
  about 175 Hz to 1 kHz only, and its key output is a coarse estimate.
  Baked shows and the SD player carry none of them, so they read inactive
  there.
- SD show provisioning and player upload on every board except the ESP32-S3
  row above. The classic ESP32 run on 2026-07-28 failed; its four defects
  were fixed with no confirming pass.
- **Show sequencing.** Collection weights, calm/lively/peak tags, restart and
  resume entry, lane editing, ramps, named float inputs, and Sequence order on
  the Pattern Slideshow and the Music Player. The four ESP32-S3 fixtures
  compiled on 19 October 2026
  ([show-sequencing compile checks](../reports/compile/show-sequencing-compile-checks.md)).
  No bench row has compared a weighted pick, a sequenced show, or a ramped
  input with the LEDs. New save fields are additive and default to today's
  behaviour: weight 1, no energy tags, restart, and no sequence.
- **Auxiliary displays beyond the five recorded rows above.** The
  ESP32-2432S028 board profile, Now Playing / Fixed Transport / Show Status
  on the colour TFT, any touch interaction, the custom `Display` (LVGL) node,
  and every display module/board combination not listed in the table above
  remain unvalidated on real hardware.
- **DFRobot DFR0665 ILI9341 + XPT2046 breakout.** The catalogue entry
  `ili9341-xpt2046-touch-320x240` is offered for fixed and custom screens.
  Display, touch and card share the module's SPI header, with separate chip
  selects. Geometry, colours, touch accuracy and concurrent card/audio use
  still need physical validation; see the
  [display compile record](../reports/compile/display-compile-checks.md).
- **Your own power supply.** `PowerSupply` records a supply's typed rating
  and which LED outputs it feeds. It changes only the Build Diagram (zones,
  labels and a voltage-match blocker); the firmware is unchanged. Wiring is
  still sized for full white until supply-based sizing lands.
- **Mean Well LRS-350-5 and LRS-350-12 supplies.** A `PowerSupply` may name
  one of these exact parts instead of typed figures: it then takes the
  datasheet's output and rated current (5 V 60 A, 12 V 29 A), and the Build
  Diagram draws its own 9-way terminal block with L, N and FG wired to mains
  and the mains-side notes (earth first, the 115/230 VAC switch, +V ADJ. set
  with a meter). Firmware is unchanged. Facts and render come from
  LRS-350-SPEC (2025-09-12); no bench run on either supply has been recorded.
- **Powering the controller from a buck converter.** The LM2596 module
  (`PowerConverter`) changes only the Build Diagram, connection list and BOM;
  the firmware is unchanged. No bench run of a board powered through its 5 V
  pin from the module has been recorded. The TPS61023 1S boost set to feed
  the controller plans the same path from a single cell, and has no bench
  run either. The 1S 10 A protection board that lets one cell carry LEDs and
  the controller is planned from its listing: its ratings are the seller's
  and its drawn outline is an estimate, with no part measured yet.
- **Powering the LED rail from an isolated converter.** The Mean Well
  SD-100A-5 and SD-100B-5 (`PowerConverter`) replace generic 5 V PSUs in the
  calculated power zones. The plan applies 40 °C derating, source-side fuses
  and conductors, FG, the isolated-output ground bond, output main fuses and
  trunks; firmware is unchanged. No bench run from a 12 V or 24 V source
  through one of these converters into a loaded LED rail has been recorded.
- **12 V addressable LEDs on the Build Diagram (1.0.5).** WS2815 and WS2811
  outputs are planned on 12 V LED zones: 12 V supplies, fuses and conductors,
  a 25 V bulk capacitor (Panasonic EEU-FR1E102) after each branch fuse, the
  level shifter powered from the controller's 5 V pin (or a 5 V zone, never
  the 12 V rail), a WS2815's BI tied to ground at its first pixel, and an
  LM2596 controller buck fed from the 12 V LED supply. A 12 V strip on a 5 V
  supply or rail converter, and a 5 V strip on 12 V, are Graph Health errors
  and plan blockers. Three products ship with it, each from published listings
  and a project-made render: the WS2815 strip at 60 LEDs/m
  (`ws2815-strip-60`), the 12 V WS2811 strip at 60 LEDs/m with three LEDs a
  pixel (`ws2811-strip-12v-60`) and the WS2811 12 mm IP68 bullet string of 50
  (`ws2811-bullet-string-12mm`). The firmware already drove both chipsets and
  is unchanged, so no compile is owed. No 12 V strip or string has run on a
  bench through the planned wiring; graduating needs a dated row per product
  measuring current at full white against the plan and checking colour order,
  the BI tie and the shifter's supply.
- **Lithium battery power.** `BatteryPack`, `BatteryModule` and the supported
  non-isolated 5 V buck converters add catalogue-backed pack planning, source
  voltage windows, protection/balance/charge checks, runtime, fuse class and
  interrupt-rating checks, and a Battery Assembly sheet. They add no graph
  signal or firmware, so no compile is owed. No 1S, 4S 16×16 or 4S 32×32
  reference build has completed its physical bench row, and HW-14 has not yet
  completed independent electrical review.
- **Data lanes (one LED output fed from several data pins).** A clockless LED
  output's chain can be split into equal lanes on whole rows or panels, each
  driven from its own pin, so the board's driver sends them at once
  ([multi-output routing](../architecture/multi-output-routing.md#data-lanes-experimental)).
  Built from FastLED's documented `addLeds(leds, offset, count)` API (pinned 3.10.9);
  compile fixtures exist for the ESP32-S3 (normal, show, player), the classic
  ESP32 (eight lanes, multi-output, wiring diagnostic) and an Arduino Uno
  (sequential lanes) (`npm run gen:compile-fixtures -- lanes`), but no compile
  record or bench run on a split fixture has been recorded, so lane timing,
  seams between lanes and the frame-rate gain are unvalidated.
- **The NLED Pixel Data Extender data link.** Choosing it on an LED output
  only changes the Build Diagram, parts list and exports (TX/RX pair, twisted
  A/B/ground run). The firmware sends the same one-wire signal either way. No
  long-run bench pass has been recorded, so the manufacturer's 1000 ft
  (304.8 m) figure is a datasheet number here, not a validated one.
- **Colour panel on an ST7735 or a GC9A01.** Covered by unit and codegen
  tests and by local ESP32 compiles; neither has been lit. For each: wire a
  Clock and confirm the panel lights, colours are right (white text, not
  tinted; red is red, not blue), nothing is mirrored, and no stray rows or
  columns of noise show at any edge at each of the four rotations. A tint or
  a negative is the part's `colorOrder` or `invert`; an edge of noise is its
  offsets; a dark or dim panel is the init sequence. On the round glass confirm
  that no layout loses a letter or a bar end to the bezel, with the part's
  `tftPanel.round` set, and that the circle the layouts assume is centred on
  the glass. On the ST7735, wire a Pattern
  Slideshow and confirm the pattern name, count and the LEDs' picture are all
  on the glass and readable. Give one pattern a name longer than the row and
  confirm it scrolls a character at a time without tearing or leaving
  pixels behind, and that the LEDs do not stutter while it does. On each,
  place a Screen Design template (Clock on both; Minimal Transport on the
  round glass) and confirm every widget is on the glass and readable. Record the board, FQBN, the exact
  module and its `tftPanel` values.
- **Environment Sensor on a DHT22, and 7-Segment Display on an HT16K33.**
  Covered by unit and codegen tests and by a local ESP32 compile; neither has
  been run. DHT22: with a matrix of at least 256 LEDs animating, confirm
  temperature and humidity appear within 5 s of power-up and track a warm
  breath on the sensor, that the LEDs do not flicker at each 2.5 s read, and
  that unplugging DATA drops both to 0 after about 8 s. Count the failed
  reads if a debug build is to hand. DHT11: the same three checks; it reads
  whole degrees, 0 to 50 °C. HT16K33: wire a Clock to it and confirm
  the four digits, the blinking colon, each brightness step from 0 to 15, and
  that Enabled off blanks it. Then confirm a Power Monitor reading shows with
  its point. Record the board, FQBN, part and address.
- **Clock on a DS1307, PCF8523 or PCF8563 module.** Covered by unit and
  codegen tests and by local ESP32 compiles; no chip has been read or set. For
  each: with a fresh module and its coin cell fitted, confirm the Clock reads
  stale, press Set from computer and confirm the time matches and stale
  clears, then cut the board's power for a minute and confirm the time has
  kept running. On a DS1307, power the module from 5 V; on a 3.3 V board,
  confirm Graph Health warns, and pull SDA and SCL up to 3.3 V instead of the
  module's own pull-ups. On a PCF8523, set it to 12-hour mode with another
  library first and confirm the Clock still reads the right afternoon hour
  before it is set here. Record the board, FQBN and part.
- **Accel & Gyro on an LSM6DS3-family chip or a LIS3DH, and Touch Pad on a
  CAP1188.** Covered by unit and codegen tests and by a local ESP32 compile; no
  chip has been read. For each motion chip: lay the board flat and confirm
  Accel Z reads about +1 g and X and Y about 0, stand it on each edge and
  confirm that axis reads about 1 g with the right sign, and confirm Shake
  rises when it is knocked. On an LSM6DS3, turn the board about each axis and
  confirm that Gyro output moves and returns to 0 at rest. For the CAP1188:
  touch each of the eight electrodes and confirm its Pad output, its LED and
  Count, then two at once; then, through about 3 mm of plastic, confirm a pad
  that does not count at Sensitivity 1x counts at 8x. Record the board, FQBN,
  part and address.
- **I2C Multiplexer (TCA9548A, PCA9548A, TCA9546A).** Every build.
  Covered by unit and codegen tests and by a local ESP32 compile; no chip has
  been run. The bench row needs a TCA9548A board on the I2C bus with two
  VL53L0X sensors, both left at 0x29 with no shutdown pin wired, on channels 0
  and 1, and an SSD1306 OLED on channel 2. Confirm each Distance Sensor node
  follows its own sensor and not the other, that the OLED draws its startup
  cards and then its content, and that unplugging one sensor leaves the other
  and the OLED working. Then add a second OLED at the same address on channel
  3 and confirm each shows its own content. Record the board, FQBN,
  multiplexer part, its address and the I2C speed set on the Board.
  For RESET, wire the board's RESET pad to a spare GPIO and set RESET pin:
  confirm everything above still works, then hold SD0 to GND for a second
  while it runs and confirm the OLED and the other sensor carry on once it
  is released.
  A second row, for the parts that open their channel where they talk: a
  DS3231 clock module on channel 4 read by a Clock, an MCP23017 on channel 0
  with a button on one pin and an LED on another, and an ADS1115 on channel 1
  with a pot on A0. Confirm the Clock keeps time and can be set from Studio,
  the button and LED respond, and the pot sweeps 0 to 1, each with the OLED
  on channel 2 still drawing. Covered by local ESP32 compiles
  (`channel-providers`, `show-channel-providers`).
  A third row, for a multiplexer behind a multiplexer: a second TCA9548A
  strapped to 0x71 with its SDA and SCL on the first board's SD3 and SC3,
  one VL53L0X on the first board's channel 0, another and the OLED on the
  second board's channels 1 and 2. Confirm both sensors and the OLED work
  together, and that the Debug node's I2C scan of each sensor and of the
  second multiplexer reports what is wired. Covered by a local ESP32 compile
  (`nested`).
- **ADC Expander (ADS1115, ADS1015).** Every build. Covered by unit
  and codegen tests and by a local ESP32 compile; no chip has been read. The
  bench row needs an ADS1115 board on the I2C bus, powered from 3.3 V, with a
  10 k pot between 3V3 and GND on A0 and a second on A3. Confirm each node
  sweeps 0 to 1 across the pot's whole travel with no dead band at either
  end, that the two do not disturb each other, and that the values hold, not
  jump, when the ADC is unplugged. Compare one pot against the same pot on a
  controller analog pin. Then move a joystick's two axes to A1 and A2, fed
  from 3.3 V: each should rest at 0 and reach -1 and 1 at the ends of its
  travel. Record the board, FQBN, ADC part and address.
- **GPIO Expander (MCP23017, PCF8574, PCF8574A).** Ordinary sketches, and inputs in shows and music-player builds.
  Covered by unit and codegen tests and by local ESP32 compiles; no chip has
  been driven. The bench row needs one MCP23017 and one PCF8574 board on the
  I2C bus at 3.3 V. On each: a Button row on an input reads pressed only while
  held, beside a second row on a controller pin; an active-low relay module on an output stays
  off through power-up and reset, then follows a wired signal; unplugging the
  expander and plugging it back restores both within a second or so. On the
  MCP23017, confirm an input on GPA7 is refused by Graph Health. Also on one
  of them: a TTP223 touch module reads touched only while touched; a rotary
  encoder's switch reads pressed while its two turn lines stay on controller
  pins and still count; a joystick's switch reads pressed. A 4x4 keypad on
  a PCF8574 (rows P0 to P3, columns P4 to P7) and on an MCP23017 (columns on
  port B): each key reads its own number, held keys stay held, and nothing
  reads with no key down. Time a frame with and without the keypad at 100 kHz
  and at 400 kHz. Record the board, FQBN, expander part and address.
- **DMX Fixture (DMX512 output).** ESP32 family only. Covered by unit and
  codegen tests and by local compiles for the classic ESP32 and the ESP32-C3;
  no fixture has been driven. The bench row needs the "C25B" MAX485 module on
  5 V with DI on the assigned TX pin and DE/RE on the enable pin, one real
  fixture at a known address on a terminated cable, and a scope or logic
  analyser on the line to confirm the break (about 100 µs), the mark after it
  and 250 kbaud 8N2 slots. Confirm the fixture follows a wired channel
  smoothly, holds its level while a heavy pattern renders, and that an unwired
  channel rests at its default. Record the board, FQBN, GPIOs and fixture.
  Over the network (Art-Net or sACN, any board with Wi-Fi or Ethernet;
  compiled for the classic ESP32 as `dmx-net`): confirm an Art-Net node
  follows a fixture on its universe when broadcast, then with Send to set to
  the node's address, and that a second node on the same universe stops
  hearing it once both fixtures name the first node. Repeat with an sACN
  receiver. Record the board, network and receiver. A PC running Wireshark
  or sACNView, or a second ESP32 receiving, counts as the node; the steps are
  in the [network DMX bench](../development/testing/dmx-network-bench.md).
- **DMX / Art-Net input, in every mode.** No hardware pass has been recorded
  for either transport. Two separate runs are needed before any part of this
  graduates:
  - **Art-Net firmware** (ESP32 / ESP8266, and the Arduino UNO R4 WiFi
    through `WiFiS3`, which compiles but has not run): a generated
    sketch joins Wi-Fi, receives a universe from a real controller, a desk
    or console software such as QLC+
    ([network DMX bench](../development/testing/dmx-network-bench.md)),
    and drives the matrix. The same run checks that the board appears in the
    console's node list (ArtPoll reply) with its hostname, address and
    universe, and that its data indicator follows the stream.
  - **DMX512 firmware** (ESP32 only): a generated sketch reads a real DMX line
    through the DMX transceiver bench part, on its assigned pins and a UART the
    allocator picks. The Build Diagram draws that transceiver as the common
    "C25B" MAX485 module
    (`max485-rs485-module`) on **5 V**, its rated supply: TX to DI, the enable
    GPIO to DE with RE bridged to it, and RO to RX through a divider (1 kΩ
    from RO to RX, 2 kΩ from RX to GND), since RO swings to 5 V. The module's
    10 k pull-ups also hold DI, RE and DE toward 5 V, feeding about 0.17 mA
    into each ESP32 pin, and hold the driver on for the moment before the
    firmware takes the enable pin. The HW-14 review should look at both. The
    bench row needs this exact module and divider, receiving a real DMX512 line
    from a desk or controller at the far end of a cable with R7 fitted. Measure
    RX with a scope or meter to confirm it stays below 3.6 V. Record the board,
    FQBN, GPIOs and cable length. Confirm every channel of a moving fader, and
    that the live indicator drops when the cable is unplugged.
  - **Helper-backed Art-Net preview** is browser + helper only and never
    touches a board, so it graduates with the Art-Net firmware run rather than
    as its own row. Note that preview holds exactly one live universe.
- **The SPH0645LM4H microphone, classic ESP32 only.** Captured by an
  app-owned adapter with the published ESP32 timing fix, because FastLED's
  driver cannot express the chip's timing. No hardware row exists. Graduating
  it needs live FFT and beat response on a classic ESP32 compared against an
  INMP441 on the same fixture, plus a check that quiet and loud sources move
  in the same direction: a one-bit misread shows up as clipping and
  sign-flipped peaks. The ESP32-S3 is refused until someone measures a
  capture there; no documented fix exists for its I2S block.
- **The ICS-43434 and Generic I2S MEMS microphones.** Both are offered because
  the vendored FastLED ships a capture factory and a response profile for each
  (`CreateIcs43434`/`MicProfile::ICS43434`,
  `CreateGenericMEMS`/`MicProfile::GenericMEMS`), so no firmware was invented
  for them — but only the INMP441 has a hardware row, and a profile swap is
  exactly the kind of change that has to be *heard* rather than reasoned about.
  Graduating either needs live FFT and beat response driving an LED output,
  compared against the INMP441 on the same fixture and the same source, so a
  quieter or hotter module shows up as a difference. Note also that the generic
  entry names an average MEMS correction, not a measurement of any particular
  clone. On the Pico, SAMD51 and STM32 backends no profile is applied at all,
  and the generated sketch says so in a comment.
- **Power amplifiers (PAM8403, PAM8610, DX-0809) and the DAC-to-power-amp
  chain.** A bench can now hold an I2S DAC (PCM5102A or UDA1334A) feeding an
  analog power amplifier, with the amplifier fed straight from the internal DAC
  (classic ESP32 only) when no DAC is present. This is software and wiring-model
  coverage only: no power amplifier has a hardware row, and the chain has not
  been heard on any board. Graduating a combination needs a dated row naming
  the DAC, the amplifier, its supply voltage, board/FQBN and build engine, with
  the SD player audible through the amplifier at its default volume and no hum
  from the shared ground. The 12 V boards (PAM8610, DX-0809) need their own
  supply, and the row should say which.
- **The MAX98357A stereo pair.** Offered as one part on the shared I2S bus,
  with each board's SD pin selecting its channel. Only the single MAX98357A
  has a hardware row. Graduating the pair needs a dated row with left-only and
  right-only test material heard on the correct board, and the SD setting used
  on each board recorded.
- **Input peripherals other than the recorded LDR row above** — Button,
  Potentiometer, Encoder, and PIR Motion have no hardware record of any
  kind. `PotInput` shares the LDR's ADC path and pin-capability rule, so the
  GPIO2/ADC1 result is suggestive for it, but resemblance is not a pass. See
  [input-peripheral bench records](../reports/bench/input-peripheral-bench.md).
- **Seeed Grove Touch Sensor.** `TouchButtonInput` has the exact TTP223-BA6
  board model, preview, manifest, Build Diagram and normal/slideshow/player
  firmware coverage. All four generated fixtures
  [compile on classic ESP32](../reports/compile/touch-button-compile-checks.md), but
  no physical row exists. It is powered from 3V3, leaves NC unwired and reads
  SIG HIGH as a touch with no internal pull-up. Graduation needs a dated row
  naming the sensor SKU, board/FQBN, GPIO and build engine; confirm idle LOW,
  touched HIGH, release, held and rapid touches in normal, slideshow and player
  firmware, and record startup behaviour plus recovery after disconnecting and
  reconnecting SIG.
- **ZY12PDN USB-C PD trigger.** `PdTriggerSource` has a modelled asset, a
  requested-voltage setting (5, 9, 12, 15 or 20 V), manifest and parts-list
  coverage, and electrical-plan checks. It adds no firmware, so no compile is owed.
  It is the plan's upstream source: the plan warns when a converter's source
  voltage differs from the voltage the trigger requests, when more than one trigger
  is on the bench, and when the converters would draw more than the trigger's 5 A
  rating, and it reminds the user to set the voltage before connecting anything.
  The Build Diagram lists it in the parts list and the plan but does not draw it,
  and the app cannot read the voltage actually chosen on the board: the user sets
  it on the node to match the button or solder pads. The 5 A figure is the part's
  rating; a charger may offer less at a given voltage, and the app does not model
  that. The render's pad polarity and the five small pads are approximated from a
  photograph. Graduation needs a dated row naming the charger and cable, with the
  voltage the board actually negotiated at each setting used, measured at the
  output pads before a load is connected.
- **ULN2803A Darlington driver.** `DarlingtonDriverOutput` has a modelled DIP-18
  asset, eight boolean channel inputs on eight GPIOs, active-high firmware that
  latches every input LOW before enabling it and then follows each channel,
  manifest and Build Diagram coverage. It is read by the normal sketch generator
  only. The generated sketch
  [compiles on classic ESP32](../reports/compile/darlington-compile-checks.md), but no
  load has been switched on any board. Each channel sinks up to 500 mA at up to 50
  V, but the package limits the total heat, so all eight are not meant to run at
  full current together, and the app does not model that. It sinks only: it cannot
  source current. The Build Diagram draws the eight inputs and GND; the load
  supply and COM are not drawn, and the load supply ground must be joined to the
  controller ground. Its inputs are specified for 5 V logic and
  need a higher voltage as the load current rises, so a 3.3 V controller is tight
  at the top end; check the datasheet for the chosen variant. Graduation needs a dated row naming the
  board/FQBN and GPIOs, with every input held off through reset and setup, each
  channel switching its own load, and the supply used for the load.
- **PCA9685 PWM driver.** `PwmDriverOutput` has a modelled asset, sixteen 0 to 1
  channel inputs, library-free register firmware (sleep, prescale, totem-pole
  output stage, wake with auto-increment, restart, and four-byte channel writes
  with the full-off and full-on bits for a true 0% and 100%), manifest and Build
  Diagram coverage. Only wired channels are written, and only when their level
  changes. It answers on 0x40 to 0x6F by the A0 to A5 jumpers; 0x70 and above are
  the chip's all-call address and the reserved range, so they are not offered. It
  is read by the normal sketch generator only. Generated sketches
  [compile on classic ESP32](../reports/compile/pwm-driver-compile-checks.md), alone
  and beside an INA226 on one bus, but no output has been measured. The
  frequency comes from the chip's 25 MHz internal clock, which is only accurate
  to a few percent, and the V+ output supply is not modelled: it is a separate
  rail and is not drawn. The render's hole positions are approximate. Graduation
  needs a dated row naming the board/FQBN, the I2C pins and address, with an LED
  dimmed across the range, a channel at exactly 0 and 1, a servo or an oscilloscope
  reading at the chosen frequency, and the outputs staying off until written.
- **KY-012 active buzzer.** `BuzzerOutput` has a modelled asset, a boolean Sound
  input, firmware that latches the pin LOW before enabling it and then follows the
  input, manifest and Build Diagram coverage. It is read by the normal sketch
  generator only. The generated sketch
  [compiles on classic ESP32](../reports/compile/buzzer-compile-checks.md), but no
  buzzer has been sounded on any board, and the browser preview is silent. The
  module sounds at its own fixed pitch (about 2.5 kHz) and has no supply pad, so
  it draws about 30 mA straight from the pin, more than a GPIO should supply for
  long or frequent sounds. The render's driver transistor and the pin order are
  approximated from product photographs. Graduation needs a dated row naming the
  board/FQBN, GPIO and build engine, with silence through reset and setup, a
  sound while Sound is true, and silence when it falls, and a note of which
  supply level the module was run at.
- **KY-006 passive buzzer.** A second `BuzzerOutput` part: the node gains a float
  Pitch input, and the firmware plays it with `tone()` while Sound is true and
  rests the pin low with `noTone()` otherwise, clamped to 100 to 10,000 Hz. One
  passive buzzer per board, because the tone generator drives one pin at a time;
  Graph Health refuses a second. It is read by the normal sketch generator only.
  The generated sketch
  [compiles on classic ESP32 and the Arduino UNO](../reports/compile/buzzer-compile-checks.md),
  including beside an IR receiver on the UNO, where `tone()` borrows IRremote's
  timer and the sketch hands it back after each tone. No passive buzzer has been
  sounded on any board, and the browser preview is silent.
  The render follows Joy-IT's pin drawing, not a board file. Listings disagree on
  the transducer: most describe a piezo drawing 25 mA or less, but some clones fit
  a coil type that needs a transistor. Graduation needs a dated row naming the
  board/FQBN, GPIO and build engine, with silence through reset and setup, a tone
  while Sound is true, silence when it falls, a pitch sweep heard following a wired
  Pitch, and the transducer's measured DC resistance.
- **Noctua NF-A4x10 5V PWM cooling fan.** `CoolingFanOutput` has an exact 40 ×
  40 × 11 mm asset, a 0 to 1 Speed input, measured RPM and Running outputs,
  manifest and Build Diagram coverage. Generated ESP32 firmware holds PWM low
  through setup, then drives the blue wire with 8-bit active-high PWM at 25 kHz.
  It reads the green open-collector tachometer with an internal pull-up and
  converts two falling edges per revolution into RPM over a 500 ms window. The
  normal-sketch fixture
  [compiles on classic ESP32](../reports/compile/cooling-fan-compile-checks.md),
  but no fan has been run. The browser estimate uses the specified 1050 rpm at
  20% and 5000 rpm at full speed; it is not a fan-curve measurement. Graduation
  needs a dated row naming the fan, board/FQBN, PWM and RPM GPIOs and build
  engine. Record commanded 0%, 20%, 50% and 100%, measured PWM frequency,
  reported RPM against an optical tachometer, reliable start, stop at 0%,
  reset/setup behavior and a deliberate stall.
- **DFPlayer Mini.** `DFPlayerOutput` has a modelled 20 × 20 mm asset, Play,
  Next, Previous, Track and Volume inputs, a Playing output, manifest and
  Build Diagram coverage. Generated ESP32 firmware speaks the module's 10-byte
  UART frame with no library. It waits 1 s for the card, then sends one command
  every 100 ms: select the microSD socket, set volume, and play `/mp3/NNNN.mp3`
  while Play is true. Play falling sends pause. Next and Previous are edges.
  Playing is the active-low BUSY pin with the controller pull-up enabled.
  Classic ESP32 and ESP32-S3 open UART2, leaving UART1 for a presence sensor.
  S2, C3, C6 and H2 have only UART1, so Graph Health refuses a presence sensor
  beside it, and the UART allocator has none left for a DMX transceiver or MIDI
  interface. Speaker mode uses SPK1/SPK2. Line Out
  records that DAC_L/DAC_R feed a power amplifier; the module still drives both
  electrically, so leave the unused pair unwired. Add a 1 kΩ resistor between
  the controller TX and the module RX. Supply is 3.2–5 V, 5 V recommended, and
  the onboard speaker amplifier can draw about 200 mA. The normal-sketch fixture
  [compiles on classic ESP32](../reports/compile/dfplayer-compile-checks.md),
  but no module has been played. The browser follows the Play request and stays
  silent. Graduation needs a dated row naming the module, board/FQBN, RX, TX
  and BUSY GPIOs and build engine. Record a file in `/mp3` starting when Play
  rises and pausing when it falls, Next and Previous, volume across the range,
  BUSY low while playing and high when paused, and Line Out heard through a
  power amplifier.
- **Switching outputs: relay modules and the power switches.** The 1, 2,
  4 and 8-channel relay modules and the opto-isolated LR7843 MOSFET module
  (`PowerSwitchOutput`) are software and generated-firmware coverage only; no
  switched load has been run on any board. The power switch's generated sketch
  compiles for `esp32:esp32:esp32` on arduino-cli (2026-09-24: button toggle
  driving GPIO 25, 391,307 bytes flash, 27,668 bytes RAM). The LR7843 switches the negative
  lead of a 6-28 V DC load, is active-high, and has no flyback diode. It also
  dims: a `Level` below 1, or wired, drives the pin with 8-bit PWM at the
  part's 500 Hz, a frequency derived from its slow optocoupler gate drive
  rather than measured. The dimming fixtures
  [compile](../reports/compile/power-switch-compile-checks.md), but no dimmed load
  has been run. Graduating the power switch needs a dated row naming the
  board/FQBN, the signal GPIO, the load and its supply voltage and current,
  and the build engine. It must show the load held off through reset and
  setup, switching on and off from a graph signal, and the MOSFET's
  temperature after ten minutes at the recorded current. Graduating dimming
  also needs the load dimmed smoothly from Level, with no flicker visible to
  the eye, and the MOSFET's temperature after ten minutes at 50% duty and the
  recorded current. An inductive load needs its external flyback diode named
  in the row.
- **MonkMakes Mosfetti four-channel power switch.** The Mosfetti
  (`PowerSwitchOutput`, `monkmakes-mosfetti`) is software and generated-firmware
  coverage only; no load has been run on it. Its four lettered channels, A to
  D, are each switched from their own `On` and dimmed from their own `Level`
  at MonkMakes' 1 kHz. It switches the negative lead of 3-16 V DC loads, has a
  flyback diode on every channel, and one resettable fuse holds the whole
  board to 2 A. It is not isolated: the header's GND is the load supply's
  negative. Its fixtures [compile](../reports/compile/power-switch-compile-checks.md)
  on classic ESP32 (cores 3.3.11 and 2.0.17), ESP8266, RP2040 and AVR,
  including an LR7843 dimmed beside it. Graduating it needs a dated row naming
  the board/FQBN, the four GPIOs, each load with its supply voltage and
  current, and the build engine. It must show all four loads held off through
  reset and setup, each channel switching independently from its own signal,
  one channel dimmed smoothly from Level with no flicker visible to the eye,
  and the board's total current kept under 2 A.
- **YYNMOS-4 four-channel power switch (LR7843 revision).** The YYNMOS-4
  (`PowerSwitchOutput`, `yynmos-4-lr7843-mosfet-module`) is software and
  generated-firmware coverage only; no load has been run on it. Its four
  channels are opto-isolated inputs, each a PWM and GND pair, switched from
  their own `On` and dimmed from their own `Level` at 500 Hz. It switches the
  negative lead of 7-28 V DC loads, 5 A per channel and 10 A for the board,
  with an M7 diode per channel. Its model is from a seller listing's
  photographs, and its terminal order is inferred from the names the
  family's earlier revisions print on their underside, because this revision
  prints none on top. Its fixture [compiles](../reports/compile/power-switch-compile-checks.md)
  on classic ESP32. Graduating it needs a dated row naming the board/FQBN,
  the four GPIOs, each load with its supply voltage and current, and the
  build engine. It must first confirm the terminal order on the board,
  then show all four loads held off through reset and setup, each channel
  switching independently from a 3.3 V GPIO (or record that a buffer was
  needed), one channel dimmed smoothly from Level, the MOSFET temperature
  after ten minutes at 50% duty and the recorded current, and the gate
  voltage at the lowest supply used.
- **MikroE eFuse 5 Click protected power switch.** The eFuse 5 Click
  (`PowerSwitchOutput`, `mikroe-efuse-5-click`, MIKROE-5599) is software and
  generated-firmware coverage only; no load has been run on it. Its two
  fixtures compile (classic ESP32 and Raspberry Pi Pico, 1 December 2026). It is a TI TPS16530 eFuse switching
  the positive lead of one 4.5-58 V DC load, with a soft start (22 nF on
  dVdT, about 8 ms), an open-drain fault flag (FLT) and a power-good line
  (PGD), published to the graph as Fault and Power Good, and auto-retry after
  a fault as the board ships (MODE SEL on GND). EN is active-high into SHDN,
  pulled low on the board. The current limit is written by the sketch at
  start to an AD5171 50 kΩ rheostat over I2C (0x2C, one board per bus);
  because the rheostat's end-to-end resistance may be 30% off, Studio sets
  0.8-2.8 A nominal and states the band each setting can trip in. Its logic is
  3.3 V only, so 5 V boards are refused. Its model is from Mikroe's product
  photographs, published L click size and the mikroBUS header standard. Its
  fixtures, `efuse` (classic ESP32) and `efuse-rp2040`, are in
  [power-switch compile checks](../reports/compile/power-switch-compile-checks.md)
  and still to be compiled. Graduating it needs that compile record and a
  dated row naming the board/FQBN, the EN, FLT, PGD, SDA and SCL GPIOs, the
  load with its supply voltage and current, the limit set, and the build
  engine. It must show the output held off through reset and setup, EN
  switching the load with the soft start visible on VOUT, the limit written
  (the rheostat read back, or a measured trip current within the stated
  band), Fault going true on a deliberate overload and clearing after the
  retry, Power Good following the output, and the board running cool at the
  stated load.
- **RGB strip load on a four-channel power switch.** With Load set to RGB
  strip, the Mosfetti or the YYNMOS-4 drives a plain common-anode RGB strip
  on channels 1 to 3 from one colour, at the board's own PWM rate and 8 bits,
  with channel 4 left as its own load. It is software coverage only: its
  sketch has not been compiled or run. Graduating it needs a compile record
  and a dated row naming the board/FQBN, the switch board, the three GPIOs,
  the strip with its supply voltage and current, and the build engine. It
  must show the strip held off through reset and setup, a wired colour
  matching the LED output it is wired beside, Brightness dimming all three
  channels together with no flicker visible to the eye, and the board's
  current limits kept (2 A for the whole Mosfetti, 5 A a channel and 10 A in
  total on the YYNMOS-4).
- **Seeed Grove 2-channel solid-state relay.** The Grove 2-Channel Solid
  State Relay (`RelayOutput`, `seeed-grove-2ch-ssr`) is software and
  generated-firmware coverage only; no AC load has been switched. It is two
  Omron G3MC-202P phototriacs, not dry contacts. Each channel switches 0.1 to
  2 A at 75 to 264 VAC, turns on at the next voltage zero and cannot be dimmed.
  A DC load latches on and will not turn off. Off-state leakage is 1.5 mA max
  at 200 VAC, enough to glow a small lamp. Isolation is 2,500 VAC for one
  minute between input and output; the output still leaks. VCC must be 5 V
  (4 to 6 V). CTR1 and CTR2 are active-high, and a 3.3 V GPIO can drive them
  because a transistor switches that 5 V input. The normal-sketch fixture
  [compiles](../reports/compile/ssr-compile-checks.md) on classic ESP32.
  Graduating it needs a dated row naming the board/FQBN, the two GPIOs, VCC
  measured at 5 V, and a real AC load within 0.1 to 2 A. It must show both
  channels held off through reset and setup, each channel switching on its
  own, the off-state leakage observable or measured, and a DC load confirmed
  not to turn off.
- **Switched supply banks (AC plan).** A `PowerSupply` may name the relay
  channel or contactor that switches its mains feed (Switched by). The Build
  Diagram, connection list, parts list and Graph Health then check the bank's
  input current and switch-on inrush, from the supplies' datasheets, against
  the switch and the upstream breaker the user declares. Only the Mean Well
  LRS-350-5 and LRS-350-12 carry AC figures; a supply typed off its label is
  reported as unknown. The figures are the datasheet's typical ones scaled to
  ±10% mains, not measurements. The sheet labels mains terminals and routes
  no mains wiring. Experimental: no bank has been switched on a bench, and the
  HW-14 electrical review has not covered it. See
  [power conversion](../plans/power-conversion-and-protection.md#ac-side-switched-supply-banks-experimental-2026-11-30).
- **Carlo Gavazzi RAM1A23D25 panel SSR.** A one-channel `RelayOutput` part:
  zero cross, AC only, 25 A on a heatsink, 325 A non-repetitive surge, built-in
  snubber, 3-32 VDC control that picks up at 2.5 V, so A1+ takes a GPIO
  directly and A2- goes to ground. Firmware is the relay path, active-high;
  the [mains-switch fixture](../reports/compile/ssr-compile-checks.md) is
  compiled for classic ESP32 on 1 December 2026. Graduating it needs a dated row naming the
  board/FQBN and GPIO, the output held off through reset and setup, the LED
  following the channel, and a resistive test load switched by an
  electrician-wired bank, with the heatsink the plan names and the relay's
  case temperature after an hour at the bank's current.
- **Finder 22.44.0.024.4310 contactor.** A hardware-only `Contactor` with no
  firmware: a relay channel or a Power Switch channel rated for 24 V switches
  its 24 V AC/DC coil (250 mA). Software coverage only. Graduating it needs a
  dated row naming the driving channel and the coil supply, the coil measured
  at 24 V while pulled in, the front indicator following the channel through
  reset, setup and switching, and, separately and wired by an electrician, the
  two-supply bank switched on and off without the breaker tripping.
- **INA219 power monitoring.** The Adafruit INA219 (`PowerMonitorInput`) is
  software coverage only; no reading has been compared with a meter on any
  board. Its generated sketch compiles for `esp32:esp32:esp32` on arduino-cli
  (2026-09-24: monitor at 0x40 dimming an LED output by watts, 418,059 bytes
  flash, 29,252 bytes RAM). It is read by the normal
  sketch, not by the show or SD-player generators. Graduating it needs a dated
  row naming the board/FQBN, the I2C pins and address, the supply and load, and
  the monitor's volts and amps against a multimeter at two load currents.
- **INA226 power monitoring.** The INA226 module (`PowerMonitorInput` with the
  `ina226-current-sensor-module` part) shares the INA219's node, preview and
  Overcurrent output, and differs in its firmware scales: bus voltage at 1.25 mV
  per bit, shunt voltage at 2.5 uV per bit over a 2 milliohm shunt, so it reads up
  to 36 V and 20 A with no calibration register. It answers on sixteen addresses,
  0x40 to 0x4F. It is software coverage only; no reading has been compared with a
  meter, and the render's header order and shunt placement are approximated from
  photographs. Compile evidence is in
  [the INA226 compile checks](../reports/compile/ina226-compile-checks.md). Graduating
  it needs the same dated row as the INA219, with the module's volts and amps
  against a multimeter at two load currents, one of them above 3 A.
- **HLK-LD2410C radar presence sensing.** `PresenceInput` has software,
  preview, generated-parser, manifest and Build Diagram coverage on ESP32, but
  no compiled or physical row yet. It reads continuous 256000-baud UART reports
  on UART1, expires a stale report after one second, and publishes presence,
  moving/still state and distance. Graduation needs a dated row naming the
  ESP32 board/FQBN, RX GPIO and build engine, with moving, stationary, combined
  and absent targets checked at two measured distances. The row must also
  confirm recovery after disconnecting/reconnecting sensor TX and record
  whether a DMX transceiver on the same board was given UART2.
- **Adafruit BH1750 ambient-light sensing.** `LightInput` with the BH1750
  module has software, preview, generated-firmware, manifest and Build Diagram
  coverage in the normal, slideshow and player generators, and
  [compiles on classic ESP32](../reports/compile/light-sensor-compile-checks.md),
  but no physical row yet. It reads continuous high-resolution mode over I2C at 0x23
  or 0x5C and publishes Lux plus Level scaled by Max Lux. Graduation needs a
  dated row naming the board/FQBN, the I2C pins and address, and the supply,
  with Lux compared against a reference meter in dim, room and bright light.
  The LDR row above does not cover it.
- **Adafruit BME280 environment sensing.** `EnvironmentInput` has a verified
  product-2652 asset, preview, direct compensated I2C firmware, manifest and
  Build Diagram coverage in the normal, slideshow and player generators, and
  [compiles on classic ESP32](../reports/compile/environment-sensor-compile-checks.md),
  but no physical row yet. It
  reads temperature in °C, relative humidity in percent, and pressure in hPa at
  0x77 or 0x76.
  Graduation needs a dated row naming the board/FQBN, I2C pins, address and
  supply, with all three readings compared against trusted references at two
  environmental conditions and recovery checked after unplugging the module.
- **Waterproof DS18B20 temperature probe.** `TemperatureInput` has a modelled
  Adafruit product-381 asset, preview, library-free bit-banged 1-Wire firmware
  (skip-ROM, non-blocking 12-bit conversion, CRC-checked scratchpad), manifest
  and Build Diagram coverage, including the 4.7 kΩ DATA pull-up to 3V3, in the
  normal, slideshow and player generators, and
  [compiles on classic ESP32](../reports/compile/temperature-sensor-compile-checks.md),
  but no physical row yet. It reads -55 to +125 °C and publishes Temperature
  and Connected. One probe per pin.
  Graduation needs a dated row naming the board/FQBN, GPIO and supply, with
  readings compared against a trusted thermometer at two temperatures,
  including an ice bath, and Connected going false and recovering when the probe
  is unplugged and reconnected.
- **MPR121 touch sensor.** `TouchPadInput` has a modelled asset, preview (twelve
  pads on the node), library-free register firmware (soft reset, a reset-value
  check, Adafruit's filter and auto-configuration values, per-electrode thresholds
  and one two-byte status read), manifest and Build Diagram coverage in the
  normal, slideshow and player generators. It publishes Electrode (0 to 11, lowest
  touched, held after release), Touched, Count and Connected, at 0x5A to 0x5D by
  the ADDR strap. Compile evidence is recorded in
  [the touch-pad compile checks](../reports/compile/touch-pad-compile-checks.md), but
  there is no physical row yet. The hole positions in the render are approximate.
  Graduation needs a dated row naming the board/FQBN, the address and the I2C pins,
  with all twelve electrodes read in each of the three generators, a touch and a
  release on each, and Connected going false when the breakout is unplugged.
- **4x4 matrix keypad.** `KeypadInput` has a modelled asset, preview (sixteen
  buttons on the node), library-free column-scan firmware (rows on the internal
  pull-up, columns driven low in turn, two matching reads to accept a key),
  manifest and Build Diagram coverage with no supply or ground drawn, in the
  normal, slideshow and player generators. It publishes Key (0 to 15, row by row,
  held after release) and Pressed. Compile evidence is recorded in
  [the keypad compile checks](../reports/compile/keypad-compile-checks.md), but there
  is no physical row yet. The key pitch and tail width in the render are
  approximate, and the tail is drawn short.
  Graduation needs a dated row naming the board/FQBN and the eight GPIOs, with all
  sixteen keys read in each of the three generators, the tail order confirmed
  against the keypad's own markings, and a press and release on each row and column.
- **RCWL-0516 microwave motion sensor.** `MotionInput` has a second module
  option beside the HC-SR501 PIR, with a modelled asset, the same preview and
  generated firmware (an active-high digital read with no pull-up, so no new
  compile is owed), manifest and Build Diagram coverage. The diagram powers VIN
  from 5 V and leaves the 3V3 output and CDS unwired. There is no physical row
  yet. The antenna, controller and passives in the render are approximate.
  Graduation needs a dated row naming the board/FQBN, the GPIO and the supply,
  with OUT reading high on movement and low after the roughly two-second hold,
  the range compared against a tape measure, and behaviour through a plastic
  case.
- **GY-521 MPU-6050 accelerometer and gyroscope.** `MotionVectorInput` has a
  modelled asset, preview, library-free register firmware (wake, set the
  full-scale ranges, one 14-byte burst per read), address validation, manifest
  and Build Diagram coverage, powered from 3V3, in the normal, slideshow and
  player generators. It publishes acceleration in g, rotation rate in degrees
  per second and Connected, at plus or minus 2 g and plus or minus 250 degrees
  per second, at 0x68 or 0x69. Compile evidence is recorded in
  [the motion-sensor compile checks](../reports/compile/motion-sensor-compile-checks.md),
  but there is no physical row yet. The regulator, LED and passives in the render
  are approximate and its mounting hole is not modelled.
  Graduation needs a dated row naming the board/FQBN, the I2C pins, address and
  supply, with the board flat and on each side reading about 1 g on the matching
  axis, a slow turn compared against a known angle rate, and Connected going
  false and recovering when the module is unplugged.
- **KY-023 analog joystick.** `JoystickInput` has a modelled asset, preview,
  library-free firmware (two 12-bit ADC axes centred and rescaled to -1 to 1
  with a dead zone, plus an INPUT_PULLUP switch), manifest and Build Diagram
  coverage, powered from 3V3, in the normal, slideshow and player generators.
  Compile evidence is recorded in
  [the joystick compile checks](../reports/compile/joystick-compile-checks.md), but
  there is no physical row yet. The board size varies by supplier, and the stick
  in the render is approximate.
  Graduation needs a dated row naming the board/FQBN, the three GPIOs and the
  supply, with both axes centred and at full travel, the dead zone, and SW
  pressed and released.
- **Jaycar SR1230 bare rotary encoder.** `EncoderInput` offers it beside the
  encoder module, with a modelled asset, Build Diagram pads (no supply, C and
  the switch's second leg grounded separately) and the same polling decoder.
  Its contacts have no pull-ups of their own, so the firmware always uses
  `INPUT_PULLUP`, and because it makes two transitions per click rather than
  four, each transition counts twice so a click moves Position and pattern
  selection by the same amount as the module. Compile evidence is recorded in
  [the SR1230 compile checks](../reports/compile/encoder-compile-checks.md), but
  there is no physical row yet. The 2026-09-08 bench encoder was also a bare encoder,
  recorded before the part existed, under the module's counting.
  Graduation needs a dated row naming the board/FQBN and the three GPIOs, with
  one pattern per click in both directions, Pressed on push and release, and
  Position stepping by one per click.
- **HC-SR04 ultrasonic distance sensor.** `DistanceInput` has a modelled
  asset, preview, library-free trigger/echo firmware (10 µs Trig, timed Echo,
  a reading every 60 ms with the last good value held), manifest and Build
  Diagram coverage, including the 1 kΩ / 2 kΩ divider on the 5 V Echo, in the
  normal, slideshow and player generators. It publishes Distance in mm and
  Connected, over 2 cm to 4 m. Compile evidence is recorded in
  [the distance-sensor compile checks](../reports/compile/distance-sensor-compile-checks.md),
  but there is no physical row yet. The transducer placement in the render is
  approximate.
  Graduation needs a dated row naming the board/FQBN, both GPIOs and the
  divider values, with readings compared against a tape measure at two
  distances, and Connected going false with nothing in range and recovering.
- **VL53L0X laser distance sensor.** `DistanceInput` also offers the Adafruit
  VL53L0X as a second part: a time-of-flight sensor on the I2C bus at 0x29, 3 cm to
  1.2 m in the default mode. It shares the node's Distance and Connected outputs,
  the preview slider and the Build Diagram, which draws VIN from 3.3 V, GND, SDA
  and SCL and no Echo divider. Unlike the other I2C parts it is not library-free:
  its start-up and calibration sequence is ST's, so the sketch uses Pololu's
  VL53L0X library, pinned to 1.3.1, which Studio installs the first time a sketch
  needs it (arduino-cli) or vendors from GitHub (fbuild). Readings are taken at
  most every 60 ms; a sensor that does not answer, or times out, clears Connected
  and is set up again once a second, and that set-up can stall the frame for a few
  timeouts, so an unplugged sensor costs a short hitch each second. A reading of
  8190 mm or more is the library's "nothing in range" and Distance holds its last
  good value. The normal, slideshow and player sketches
  [compile on classic ESP32](../reports/compile/vl53l0x-compile-checks.md), but no
  reading has been compared with a tape measure on any board. The normal sketch
  also builds on fbuild 2.5.37 through its vendoring path. The 3 to 12%
  accuracy depends on the target and the light. Two VL53L0X or VL53L1X sensors can
  share one bus: each takes its own SHDN or XSHUT GPIO and an address from 0x30 to
  0x33, and 0x29 stays free because every chip wakes there. A single sensor still
  uses 0x29 and leaves the shutdown pin unwired. Graduation
  needs a dated row naming the board/FQBN, the I2C pins and the build engine, with
  readings against a tape measure at two distances and Connected going false when
  the sensor is unplugged and recovering when it is replugged.
- **VL53L4CD laser distance sensor (experimental).** A third chip in
  `DistanceInput`, from the parts library: the short-range member of the
  family, 1 mm to about 1.3 m, I2C at 0x29. It uses Pololu's VL53L4CD library,
  pinned to 1.0.0 and installed or vendored like the other two. The firmware
  sets a 50 ms timing budget with back-to-back ranging and reads without
  blocking, keeping a reading only with range status 0. A 500 ms timeout is
  set before start-up so an absent chip cannot hold the sketch. The normal,
  slideshow and player sketches compile on classic ESP32 with arduino-cli;
  the fbuild vendoring path is covered by tests only. No reading has been
  taken. The bench row needs a VL53L4CD board at 3.3 V: readings against a
  rule at 20 mm, 200 mm and 1 m, Connected going false when unplugged and
  recovering, and two on one bus with their XSHUT pins wired. Record the
  board, FQBN and module.
- **VL53L1X laser distance sensor.** `DistanceInput` also offers the Adafruit
  VL53L1X, a longer-range sibling of the VL53L0X: I2C at 0x29, 3 cm to 4 m in long
  distance mode. It shares the node, preview and Build Diagram of the VL53L0X (VIN
  from 3.3 V, GND, SDA and SCL, no Echo divider). It uses Pololu's VL53L1X library,
  pinned to 1.3.1 and installed or vendored like the VL53L0X's. The firmware sets long
  distance mode with a 50 ms timing budget and reads without blocking: it takes a
  measurement only when the chip reports one ready, accepts it only with a valid range
  status, and otherwise holds the last good distance. An absent sensor fails its start-up
  at once, with no stall, and one that stops answering for a second is set up again. The
  normal, slideshow and player sketches
  [compile on classic ESP32](../reports/compile/vl53l1x-compile-checks.md), the normal
  one on fbuild 2.5.37 too, but no reading
  has been compared with a tape measure on any board, and the render is modelled from the
  listing, not a board file, so its header position and component placement are
  approximate. Sharing a bus with a second VL53 uses the same shutdown pin and
  address rule as the VL53L0X. Graduation needs the same dated row as the VL53L0X, with
  one reading beyond 1.2 m.
- **WIZnet WIZ850io wired Ethernet.** `EthernetModule` has software,
  generated-firmware, manifest and Build Diagram coverage in the normal sketch,
  where it replaces Wi-Fi for Art-Net receive and NTP time sync through the
  ESP32 core's W5500 driver. Its sketches
  [compile on classic ESP32, S2, S3 and C3](../reports/compile/ethernet-compile-checks.md),
  including a C3 sharing its SPI bus with a panel (2026-10-08, arduino-cli),
  but nothing has run on hardware yet. Graduation
  needs a dated row naming the board/FQBN and the six pins, with link-up, DHCP and static addressing, Art-Net received over the
  cable, an NTP sync, and recovery after pulling and replugging the cable.
- **IR remote receive on every board, receiver and remote combination.** The
  offered receivers include the Keyestudio KS0026 (5 V, 38 kHz), with a
  conservative signal divider in the Build Diagram for the controller input;
  its operation at 3.3 V and actual output-high voltage remain unverified.
  A [limited KS0026/S3 bench pass](#recorded-validations-that-are-not-yet-full-support-rows)
  now confirms learning and remote LED power control, including separate On/Off
  keys through Toggle. The full qualification suite is still open. The
  Arduino-IRremote 4.7.1 compatibility gate follows that pinned release's
  advertised architectures, except the six Studio offers no board on
  (`mbed`, `mbed_nano`, `mbed_rp2040`, `riscv`, `nRF5`, `STM32F1`), which it
  refuses;
  ESP32-S3 uses Studio's RMT capture adapter with
  the same protocol decoders and requires Arduino-ESP32 3.x or newer. Passing
  the gate is not a hardware result. Graduation requires a dated row naming the receiver
  part, remote model/protocol, board/FQBN, signal GPIO and build engine. It must
  exercise short presses, holds/repeats, alternating and unknown keys, and
  rapid presses in normal, slideshow and SD/player firmware, including a long
  clockless LED run while `show()` is active.
- **Wi-Fi-dependent firmware beyond the recorded runs.** NTP time sync is
  validated only on the ESP32-S3 + ST7789V row (`2026-09-11`), and board
  links and the Web Remote only in the
  [board-link bench](../reports/bench/board-link-bench.md). The software
  clock's long-run drift is unmeasured.

  Everything above is covered by unit, codegen, and backend tests only. A DMX
  hardware row also needs the transceiver part number and wiring, the
  controller/desk software and version, and the universe and channels
  exercised, in addition to the six fields listed below.

### Clock: board × time-source capability matrix

`RTCInput`'s `timeSource` picks how firmware seeds its clock; which boards
each source is allowed on is enforced in `validateGraph.ts`
(`findBoardCompatibilityErrors`), not just implied by the docs above:

| Time source | Allowed boards | Enforced by validation | Hardware validated |
| --- | --- | --- | --- |
| Compile Time | Every board in the catalogue | No board restriction | **Yes** — ESP32-S3 across OLED and TFT rows above; the 240x320 TFT app-path run is recorded on `2026-09-11` |
| Manual | Every board in the catalogue | No board restriction | **Yes** — ESP32-S3 + ST7789V 240x320, exact seed and live progression, `2026-09-11`; long-duration drift remains unmeasured |
| NTP | ESP32-family with a radio (S3, S2, C3, C6, classic), ESP8266, and Arduino UNO R4 WiFi (experimental) | Yes — blocked on every other board | **Yes** — ESP32-S3 + ST7789V 240x320 on 2.4 GHz Wi-Fi, including loss and automatic recovery, `2026-09-11`; **no** on the UNO R4 WiFi |
| DS3231 | Every board with the standard Arduino `Wire` API and a default I²C bus | No board restriction | **Yes** — classic ESP-32D DevKit v1 (30-pin), Jaycar XC9044 module, `fbuild`, `2026-08-21`: time written via the helper's `/api/rtc/set`, then read back and rendered by Clock Display on the LEDs |

Notes:

- The NTP restriction follows the board's radio (`fqbnHasWifi`): every ESP8266,
  every ESP32 except the H2 and P4, and the **Arduino UNO R4 WiFi**. NTP and
  Art-Net/sACN/DDP receive on the UNO R4 WiFi are **experimental**: the sketch
  joins through `WiFiS3` with the same bootstrap and, because that core has no
  SNTP client, the RTC runs its own SNTP exchange over `WiFiUDP`. It is
  compiled on arduino-cli with core 1.6.0
  ([record](../reports/compile/v1-targeted-pass-compile-checks.md), 2026-11-12)
  and has not been bench-tested. fbuild found `WiFiS3.h` from 2.5.52
  (2026-11-19, a three-line probe), and the app builds these sketches on
  either engine. The Web Remote stays ESP-only (it needs the
  core web server), and the W5500 module is still refused on the R4.
- NTP inside generative-show and SD-player firmware is **experimental**: it
  compiles (D-03, 13 October 2026, over Wi-Fi and over the WIZ850io) through
  the same bootstrap the normal sketch uses, but no show or player build has
  synced on hardware yet. The bench row is in the [bench backlog](../plans/bench-backlog.md#firmware-and-show-matrix), HW-13.
- Art-Net input (see above) is gated by the identical radio check and shares
  this same open hardware-validation gap, the UNO R4 WiFi row included.
- Compile Time and Manual need no network and are not blocked on any board.
  Both now have live display evidence, but neither has a long-duration drift
  measurement — see the note below.
- DS3231 is a module on the bench (the Hardware tab's Clocks shelf) that a
  Clock set to DS3231 reads, at address `0x68` on the module's SDA/SCL pins,
  which start as the board core's default pair. It has no
  third-party library dependency. Pin labels vary by board, and the current GPIO
  validator cannot infer those board-default aliases, so users must avoid
  assigning the same physical pins to a non-I²C role. Other RTC chips are not
  supported. See [`rtc-clock-and-schedule.md`](../design/rtc-clock-and-schedule.md)
  for the full contract.

## Known limitations in v1.0.0

Recorded on 2026-11-21 against fbuild 2.5.52 and arduino-cli 1.5.1, the pins
the code-freeze compile matrix passed on. Work deferred past v1 is in the
[post-v1 list](../plans/post-v1.md).

- **RP2040, Teensy and STM32 boards with Windows long paths off.** Long-path
  support is off on a default Windows PC. There fbuild 2.5.55 cannot install
  the arduino-pico, Teensy or STM32 board package, so a build stops with
  "Windows short-path fallback cannot safely use extracted path". Seen on
  2026-11-26 for the Pico W, Teensy 4.1 and Black Pill F411
  ([record](long-paths-blocker.md#other-board-families-on-fbuild-2555-2026-11-26)),
  and reported as FastLED/fbuild#2187.
  The app does not switch engine for them. fbuild's message suggests
  `fbuild --fix-win`, which needs an administrator and changes a machine-wide
  setting. Choosing arduino-cli in Board & Port is untested under these
  conditions. ESP32, ESP8266, AVR, megaAVR, SAMD21, nRF52840 DK and UNO R4
  WiFi sketches built under the same conditions. Fixed in fbuild 2.5.56,
  which `main` pins since 2026-11-28
  ([retest](long-paths-blocker.md#retest-on-fbuild-2556-2026-11-28)); the
  limitation stays for 1.0.2 and earlier; 1.0.3 and later ship 2.5.56.
- **Boards fbuild cannot build.** These build with arduino-cli even when fbuild
  is the engine, and the build log says so:
  - UNO R4 Minima: a FastLED sketch compiles the core's `WiFiS3` library
    ([runbook §18](../runbooks/fbuild-workarounds.md#18-uno-r4-minima-a-fastled-sketch-compiles-the-cores-wifis3-library)).
  - Seeed XIAO nRF52840: the link fails on `__wrap_realloc`
    ([runbook, probes](../runbooks/fbuild-workarounds.md#probes)).
  - Any sketch with the Bluetooth Music Player, on every board.
- **One build at a time.** fbuild shares one project folder, so the helper
  queues builds rather than running two at once
  ([runbook §3](../runbooks/fbuild-workarounds.md#3-the-project-scaffold-is-shared-with-no-concurrency-safety)).
- **Over-limit builds.** When the linker overflows, fbuild prints no size
  summary, so the helper shows its own estimate
  ([§5](../runbooks/fbuild-workarounds.md#5-a-hard-linker-overflow-produces-no-size-summary-at-all)).
  An ESP32 build over its RAM limit is refused on the measured percentage,
  because fbuild reports it as a success
  ([§11](../runbooks/fbuild-workarounds.md#11-a-build-over-the-boards-limits-reports-success)).
- **fbuild daemon restart.** If the daemon refuses to start, the helper
  retries once after 15 seconds and then says plainly that nothing was
  compiled ([§14](../runbooks/fbuild-workarounds.md#14-the-daemon-refuses-to-start-after-the-last-one-exited)).
- **Bundled libraries.** FastLED and the optional libraries are vendored
  rather than fetched through `lib_deps`, because fbuild still reads a bare
  version pin as a range
  ([§1](../runbooks/fbuild-workarounds.md#1-lib_deps-registry-resolution-is-not-implemented)).
- **Saves from before 2026-11-19.** Projects and patterns that use the
  pre-round-eight node ids no longer open with those nodes
  ([cleanup record](versioning-and-releases.md#pre-v1-cleanup-record)).

## How to graduate a new supported row

When a new combo is validated, record all of the following in the same note or
PR before promoting it here:

1. Host OS and version.
2. Browser and version.
3. Board and board core / build engine path.
4. LED chipset, matrix size, and physical layout mode.
5. Upload method used.
6. What was actually verified on hardware.

## Community beta reports

The LED output **Upload...** panel includes an opt-in **Beta hardware
coverage** report. It compares the current target and graph features with the
recorded rows above, requests explicit Pass/Fail/Not tested observations, shows
the complete payload, and only then offers Copy, JSON download, or a pre-filled
GitHub report. Nothing is submitted automatically, and the report excludes
ports, project content, code, media, Wi-Fi details, and device identifiers.

See [`beta-hardware-validation.md`](beta-hardware-validation.md) for the tester
flow, maintainer triage rules, and the planned SD-show validation checklist.
