# Beta Support Matrix

This matrix is the support authority. A combination is **supported** only when
the repo holds a recorded validation note for the exact environment and path
that were exercised. A few network and export features are
[confirmed on hardware](#network-and-export-features-confirmed-on-hardware) without
a row. Everything else is **experimental** until a record expands. Help reads the two
tables under the "Supported end-to-end combo" and "Auxiliary display hardware validation" headings (`src/utils/supportMatrix.ts`): keep those
heading texts, the column names and the `Supported` status word, and do not
quote either heading as literal `##` text elsewhere in the file.

**Scope:** the ESP32-S3, classic ESP32 and ESP8266 rows below, on Windows 11
with Chrome, for exactly the features and upload paths each row names. Every
other board family compiles in the [1.3.0 matrix](../reports/compile/release-1-3-0.md)
but has no hardware record, so it is experimental. The rows were recorded from June to September 2026 on fbuild
2.5.0 to 2.5.21 and arduino-cli; none has been rerun on the current engine
(fbuild 2.5.61, arduino-cli 1.5.1) or FastLED 3.10.10.

**Engine builds without hardware.** With Windows long paths off, one FastLED
sketch per family built from a shell on fbuild 2.5.56 (2026-11-28): STM32,
RP2040, Teensy 4.1, AVR, megaAVR, SAMD21, SAMD51, UNO R4 WiFi, nRF52840 DK,
ESP8266, classic ESP32 and ESP32-S3
([record](clean-machine-smoke-test.md#long-paths-off)). The 1.3.0 matrix repeats
the compile on fbuild 2.5.61 and Arduino CLI. Only the ESP32-S3 has built and
uploaded from a packaged app.

## Status levels

- **Supported**: validated end-to-end on real hardware and recorded with the
  exact combo below.
- **CI-covered**: exercised by automated install/test/build jobs only; not a
  browser + board guarantee.
- **Experimental**: present in the product, but not validated enough for a
  support promise.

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
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | Classic ESP-32D DevKit v1 (30-pin, ESP32-WROOM-32D, no PSRAM) | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path, plus the helper's `/api/rtc/set` serial write-back | DS3231 (Jaycar XC9044, Pi-header variant) time set from the app, read back by RTC Clock, and rendered on the LEDs by Clock Display | Clock capability table below (`2026-08-21`) |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight stream receiver once, then push live-preview frames to the board over serial, sustained | Validation `hw-f31a7f82` (`2026-07-24`): more than five minutes at 30 fps after the helper pipe fix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.101 | ESP32-S3 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path | Generate a generative show controller sketch (`PatternCollection` → Show Engine → `MatrixOutput`), compile, flash, and run it on hardware | Original generative-show validation record (`2026-06-26`), retained by this matrix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP32-S3 + INMP441 | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` | USB flash via `esptool` through the helper's normal Upload path | Generate a generative show with on-device microphone, non-crossfade transitions, beat-triggered advance, and particle overlay; compile, flash, and run it on hardware | GitHub issue #106 (hw-e791188d, `2026-07-24`): all checks passed including show runtime, beat advance, and particle overlay |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch, compile, flash, and run it on hardware | Validation `hw-f57928b9` (`2026-07-25`): color order, orientation, and power cap passed |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | 🧪 Flash Wiring Test | Flash the standalone wiring-diagnostic sketch and confirm LEDs display correctly | Validation `hw-7adaec6f` (`2026-07-25`): full diagnostic sequence passed |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 150.0.7871.187 | ESP8266 | WS2812B | 10x1 | Strip (non-matrix) | `arduino-cli` | ⚡ Flash Stream Receiver + 📡 Live Stream | Flash the Adalight stream receiver once, then push live-preview frames to the board over serial | Validation `hw-b0b34ed3` (`2026-07-25`): passed after the one-row frame-dimension fix |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 151.0.7922.173 | ESP32-S3 (N16R8, OPI PSRAM) + microSD + MAX98357A | WS2812B | 16x16 | Single rectangular matrix (serpentine) | `fbuild` 2.5.18 | SD provisioning, then USB flash via `esptool` through the helper's normal Upload path | Provision the SD card with a song and its music-synced show, flash the player, and verify clean I2S audio, audio/visual sync through the whole track, and collection-driven group-input modulation, with baked song envelopes | [GitHub issue #194](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/194) (`hw-5cd82ee2`, `2026-08-24`): all twelve checks passed; a 33-pattern show ran a 36.6 s track to clean EOF |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.64 | ESP32-S3 + microSD + MAX98357A | WS2812B | 16x16 matrix plus paired 32x1 VU rails | Single rectangular matrix (serpentine) flanked by a Stereo VU Meter fixture (left GPIO 42, right GPIO 2, data-in Bottom both sides) | `fbuild` 2.5.21 | USB flash via `esptool` through the helper's normal Upload path | Generate the SD Music Player sketch with a Stereo VU Meter, compile, flash, and run the full fifteen-item bench matrix: silence, channel separation, mono mirroring, a calibrated level staircase, ballistics, clipping, all twelve visualizations, all four selection policies, a fifteen-minute soak with the matrix rendering concurrently, track-skip and card-pull interruption, channel swap, both data-in directions, and power draw at the cap | [Bench record (`2026-09-02`)](../reports/bench/peripheral-bench.md#bench-record--2026-09-02): all fifteen passed; 2.90-2.92 A measured against a 3000 mA cap at 4.82 V far-end, strips barely warm after ten minutes. Found and fixed two level-scale defects (`c43113f3`, `173dcc3d`) that compile and browser tests could not see |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 (Generic N16R8, 44-pin dual USB-C) + photosensitive LDR module (KS6026 form) | WS2812B | 32x1 | LED string (non-matrix, non-serpentine) | `fbuild` 2.5.21 | USB flash via `esptool` through the helper's normal Upload path | Generate a live-graph sketch whose `Light Sensor` on GPIO2/ADC1 drives LED output brightness through Map Range and Smooth; compile, flash, and verify the strip tracks light across covered, normal room light, and direct torch | [Input-peripheral bench record (`2026-09-02`)](../reports/bench/peripheral-bench.md#ldr-light-sensor--2026-09-02): all three light conditions passed; ADC measured across the full range with a probe sketch using the same `analogRead(pin) / 4095.0f` expression the generator emits |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 + plain rotary encoder (A GPIO8, B GPIO9, switch GPIO21) | WS2812B | 16x16 | Single rectangular matrix, with an ST7789 1.54-inch panel on Show Status | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Generate a ten-pattern generative show whose pattern selection is driven by a physical encoder through Player Controls into the Pattern Slideshow's Controls input; compile, flash, and verify that turning the encoder changes the running pattern on the LEDs and the panel names it | [Rotary encoder bench record (`2026-09-08`)](../reports/bench/peripheral-bench.md#rotary-encoder-pattern-selection--2026-09-08): review finding F1 repaired on hardware — the same chain was dropped by the show generator before `1608c790` |

These are the only fully recorded LED-output support rows.

## Auxiliary display hardware validation

Auxiliary displays (7-Segment Display, OLED Display, TFT Display and the
`Display` (Screen Design) node) are a distinct peripheral class with their own
bus, driver and pin concerns. The same supported/experimental framework applies.

| Status | Host OS | Browser | Board | Display module (bus) | Node / layout tested | Build engine | Upload method | What was verified | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SSD1306 0.96-inch 128x64 OLED (I2C, SDA GPIO1 / SCL GPIO2) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct orientation, live time/date update — first display hardware pass recorded for this project | Display bench notes (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | TM1637 4-digit 7-segment (2-wire CLK/DIO) | `RTCInput` (Compile Time) → `SegmentDisplay`, Clock mode | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct digits, minutes advancing live | Display bench notes (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | MAX7219 8-digit 7-segment (SPI CLK/DIN/LOAD) | `RTCInput` (Compile Time) → `SegmentDisplay`, Clock mode | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Hours:minutes:seconds progressing live, correct digit orientation | Display bench notes (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 0.96-inch 128x64 OLED (7-pin SPI, `sh1106-oled-096-128x64-spi`) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Correct orientation and alignment, confirming the SH1106's 2-column RAM offset renders correctly rather than shifting the image | Display bench notes (`2026-09-07`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C, `sh1106-oled-128x64-i2c`) | `RTCInput` (Compile Time) → `InfoDisplay`, Clock layout | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Time/date correct, not-synced state shown correctly, correct orientation and alignment, time progressing live | Display bench notes (`2026-09-08`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.83 | ESP32-S3 (Generic N16R8, 44-pin dual USB-C, OPI PSRAM) | ST7789V 2.4-inch 240x320 TFT breakout (SPI, SCK 1 / MOSI 2 / CS 5 / DC 6 / RST 7 / BL 10, `st7789v-xpt2046-touch-240x320`; this physical module has no touch controller) | `RTCInput` → `TransportDisplay`, Clock layout; Compile Time, Manual, and NTP sources | `arduino-cli`, ESP32 core 3.3.11 | USB flash via `esptool` 5.3.1 through the app's normal Upload path on COM7 | Blank-screen display-only graph compiled and uploaded without a forced LED output; correct 240x320 orientation/alignment and live time/date; Manual seed started at the exact entered instant and advanced normally; NTP joined 2.4 GHz Wi-Fi, changed to NOT SYNCED on hotspot loss while continuing to run, then returned to SYNCED automatically when the hotspot came back | Display bench notes (`2026-09-11`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | ST7789 1.54-inch 240x240 TFT (4-wire SPI, `st7789-tft-240x240`) | `PatternCollection` → `PatternSlideshow` → `TransportDisplay`, Show Status layout, no OLED on the bench | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Running pattern named, ordinal counted out of the ten-pattern collection, PLAYING state, correct orientation, and the patterns advancing on the slideshow's own interval | Display bench notes (`2026-09-08`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C 0x3C, SDA GPIO18 / SCL GPIO17, `sh1106-oled-128x64-i2c`) **and** ST7789 1.54-inch 240x240 TFT (4-wire SPI, CS 5 / DC 6 / RST 7 / SCK 1 / MOSI 2 / BL 16, `st7789-tft-240x240`) together on one board | `PatternCollection` → `PatternSlideshow` driving both `InfoDisplay` (Pattern Browser) and `TransportDisplay` (Show Status) | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Both panels lit and advancing in step from one `_sel_show` cursor across two different buses; OLED thumbnail, pattern name, ordinal and PLAYING state all correct, with correct orientation and alignment; the TFT's upside-down mounting corrected on glass by `tftRotation` `180`, confirming the 80-row RAM window offset | Display bench notes (`2026-09-08`) below |
| Supported | Windows 11 Home (build 10.0.26200) | Chrome 152.0.7977.76 | ESP32-S3 | SH1106 1.3-inch 128x64 OLED (I2C 0x3C, SDA 18 / SCL 17) **and** ST7789 1.54-inch 240x240 TFT (SPI, CS 4 / DC 5 / RST 6 / SCK 1 / MOSI 2 / BL 16), with a DS3231 sharing the OLED's I2C bus | `RTCInput` (DS3231) → both `InfoDisplay` and `TransportDisplay`, Clock layouts, plus a `ButtonInput` wired to both Enabled inputs | `arduino-cli` | USB flash via `esptool` through the helper's normal Upload path | Enabled honoured per panel and at runtime: all four property combinations of two panels, then a button darkening and re-lighting both | Display bench notes (`2026-09-08`) below |

### Display bench notes

- **2026-09-07, first four rows.** The first hardware pass for any auxiliary
  display. Each module was wired alone to one ESP32-S3 and driven by `RTCInput`
  (Compile Time) through `arduino-cli`. It found a codegen defect (`4b6e9e01`):
  `_RtcDateTime` was passed by reference into RTC helpers with no forward
  declaration, which fails under the Arduino `.ino` prototype-hoisting trap
  ([firmware generation](../development/patterns/firmware-generation.md#c-emission-hazards)).
- **2026-09-08, SH1106 I2C row.** A second transport form of an already
  supported controller needed only its catalogue entry
  (`sh1106-oled-128x64-i2c`), no driver change.
- **2026-09-11, 240x320 RTC panel.** The real user path: a display-only graph,
  Checks, the Upload tab, generation, Arduino CLI compile and USB flash.
  A first black screen was not a driver fault: selecting the ESP32-S3 had
  retargeted the part to CS 5 / DC 6 / RST 7 / BL 10 while the panel was still
  wired to the earlier pins. Rewiring to the Build Diagram fixed it. Compile
  Time showed NOT SYNCED. Manual showed the entered seed and advanced normally
  (editing the seed exposed a browser-only defect, since fixed: the evaluator had
  added the preview's whole age to a new seed). NTP joined a 2.4 GHz hotspot,
  showed SYNCED, went NOT SYNCED without stopping the clock when the hotspot
  dropped, and recovered with no reset. This is a source and recovery pass, not
  a drift measurement.
- **2026-09-08, colour TFT row.** The first colour TFT pass. A ten-pattern show
  ran with one `TransportDisplay` and no OLED. It established what no compile
  could: a TFT-only Show Status build exists (before `1608c790` it did not
  compile); pattern names do not depend on thumbnails; and a 240x240 module on
  ST7789V silicon is sized from the catalogue (`tftControllerForProps`'s
  `resolutionPx` override). The panel was mounted upside down, and
  `tftRotation` `180` corrected it: a 240x240 ST7789 is a window into 240x320 of
  RAM, so a flipped mounting must move the window 80 rows (`tftWindowOrigin`,
  asserted by `tftSurface.test.ts`). Still untested: rotations `90` and `270`
  (they swap axes through MADCTL's `MV` bit and move the offset to the column),
  the display editor's Portrait/Landscape write (a different path, HW-02), and
  touch (this module has no controller). Show Status and Now Playing now picture
  the LEDs live in a 96-pixel square ten times a second; that is unit-tested for
  preview/firmware parity only and is experimental on glass, including with an
  SD card streaming audio on the same SPI bus.
- **2026-09-08, two panels.** An I2C OLED and an SPI TFT in one generated show:
  both advanced in step from the single `_sel_show` cursor, `Wire.begin(18, 17)`
  and `SPI.begin(1, -1, 2, -1)` coexisted without interference, and the Pattern
  Browser's baked thumbnail drew beside a colour panel. Control-driven pattern
  selection on the same board and panel is settled by the
  [rotary encoder record](../reports/bench/peripheral-bench.md#rotary-encoder-pattern-selection--2026-09-08).
- **2026-09-08, Enabled.** One DS3231 drove Clock layouts on an OLED and a TFT
  sharing SDA 18 / SCL 17. All four combinations of the two Enabled properties
  built and flashed: each panel went dark on its own through its own latch
  (`_tftOn_<id>`, `_oledOn_<id>`). A `ButtonInput` wired into both Enabled
  inputs darkened and re-lit both at runtime; a disabled panel is still built and
  initialised so it can return. It also exercised the one-`Wire` rule. It found
  and fixed (`f0b54316`) browser previews that kept the last lit frame while the
  glass was dark. Not covered: Enabled on a mounted custom `Display` document,
  where widget outputs must also rest.

### Upload engine default

Studio defaults to `fbuild` when it is installed and falls back to `arduino-cli`
otherwise. A saved choice in Board & Port wins. The default does not widen the
rows above: each names its engine and is evidence for exactly that engine,
board, host, browser, layout and action. (From 2026-09-03 to 2026-11-09 the
default was `arduino-cli`, until upstream fixed fbuild's three-minute no-op
build; see the
[fbuild workaround report](../runbooks/fbuild-workarounds.md#current-state).)

## Recorded validations that are not yet full support rows

- **2026-10-03, ESP32-S3 N16R8, Keyestudio KS0026 IR receiver, WS2812B 16x16
  (`arduino-cli`).** A user-reported physical pass on the Generic 44-pin dual
  USB-C S3: receiver on GPIO2, LED data on GPIO1, Arduino-ESP32 3.3.11,
  Arduino-IRremote 4.7.1 with Studio's S3 RMT capture adapter. FQBN
  `esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB,CDCOnBoot=cdc`.
  Exact OS, browser and remote model were not recorded. A learned NEC key
  controlled the LEDs. After upload the LEDs first stayed dark and the boot log
  showed `rmt_new_tx_channel: intr_priority conflict`; matching the IR
  receiver's RMT interrupt priority to FastLED (`6dcaeae5`) fixed it. Separate
  learned On and Off keys wired into Toggle's On/Off inputs drove LED Enabled.
  This confirms learning, upload, IR/clockless-LED coexistence and remote on/off
  for a pattern-slideshow graph. The repeat, unknown-key, rapid-press and
  long-run suite and any SD/player pass remain open. Receiver voltage and
  divider values were not measured.
- **2026-08-09, ESP32-S3, HUB75 (`fbuild`).** A P4 64x64 panel (single panel,
  `layout: matrix`, default pinout). The Wiring Test displayed correctly, which
  shows the GPIO0-as-CLK boot-strapping choice in `nodeLibrary.ts`'s HUB75
  defaults is safe on this combo. A normal upload of a pattern graph with a wired
  `MicInput` (FastLED's on-device audio engine) also ran, so HUB75 and that
  engine coexist. No row: the host OS and browser versions were not recorded.
  Live Stream, chained, folded or rotated panels and the show and player
  generators are unvalidated on HUB75. HUB75 plus addressable-strip output on one
  board is unsupported by design ([HUB75 design](../design/hub75-output.md)).
- **2026-07-28, classic ESP32, SD-show pipeline (`fbuild`): failed bring-up.**
  It exposed four defects: a too-short provisioner acknowledgement timeout, a
  stock dual-OTA partition that capped the player sketch, `ESP32-audioI2S`
  releases from 3.1.0 allocating more buffer than a non-PSRAM ESP32 has, and the
  wrong DAC and time-position APIs. `4dc22f1` fixed them (20 s timeout,
  `huge_app.csv`, `ESP32-audioI2S` pinned to 3.0.12, `getAudioCurrentTime()`).
  No confirming end-to-end pass exists, so SD-show provisioning stays
  experimental on the classic ESP32.
- **2026-08-16, classic ESP32, first bring-up (`fbuild` 2.5.16).** A Generic
  38-pin DevKit (ESP32-D0WD-V3 rev v3.1, no PSRAM) drove a 16x16 serpentine
  WS2812B panel through a 74AHCT125 level shifter on GPIO16, with the panel on
  its own 5 V supply: the row above. It also settled:
  - fbuild's plain `.ino` main (`_write_fbuild_main`) compiles and runs on a
    board.
  - `huge_app.csv` boots on a non-PSRAM classic ESP32. A stale dual-OTA table
    gave `ota data partition invalid and no factory`; `esptool erase-flash` and
    a normal upload cleared it.
  - The capacity meter discards fbuild's bogus RAM figure: the build reported
    `RAM: 340.12KB / 320.00KB (106.3%)`, linked and flashed, and the meter showed
    `flash 15%` with no SRAM figure.
  - Tester trap: this DevKit's USB-C socket has no CC pull-down resistors, so a
    proper USB-C source supplies no VBUS and the board looks dead on a C-to-C
    cable. Use a USB-A-to-C cable.
- **ESP32-2432S028 ("CYD") integrated touch TFT, 2026-09-08 to 2026-09-14
  (`arduino-cli`, ESP32 core 3.3.11).** Basic bring-up, not a support row. The
  `st7789v-xpt2046-touch-240x320` part auto-assigns pins for a loose breakout;
  this board's panel and touch controller are hard-wired, so every pin had to be
  overridden. Measured on one unit (CH340 on COM8, ESP32-D0WD-V3 rev 3.1): LCD on
  CS 15, DC 2, SCK 14, MOSI 13, MISO 12, backlight 21; XPT2046 on CS 33, IRQ 36,
  SCK 25, MOSI 32, MISO 39. The panel draws the full 240x320 portrait surface
  correctly with USB at the bottom and needs normal polarity (`INVOFF`), not the
  loose ST7789V module's inversion flag. With USB at the bottom raw touch X runs
  right to left and raw Y top to bottom. GPIO36 is input-only, so touch setup
  uses plain `INPUT` for GPIO34-39 on classic ESP32 (`INPUT_PULLUP` logged
  `gpio_pullup_en` error 85); the guided calibration wizard confirmed that on
  device and saved `touchXMin 408 / touchXMax 3646 / touchYMin 331 / touchYMax
  3674` with `touchFlipX` set. Selecting the **ESP32-2432S028R** board profile
  now adds the panel and Touch node already wired to those pins, with reset
  modelled as tied (`255`) and the default I2C bus on GPIO27/22 because GPIO21 is
  the backlight. Open: the controller identity (direct ID reads matched neither
  the ST7789V `85 85 52` signature nor a useful ILI9341 identity; the flex is
  marked only `L2`); the three real generators' touch paths flashed with a saved
  calibration (covered only by `reversedTouchAxis.test.ts`); Now Playing, Fixed
  Transport and Show Status; SD and audio sharing the SPI bus; load and soak.

## CI-covered host/platform coverage

These jobs reduce risk. They do not replace manual browser or board validation.

| Status | Coverage | Environment | What it proves | What it does not prove |
| --- | --- | --- | --- | --- |
| CI-covered | Frontend lint/test/build | `ubuntu-latest`, Node 22, Vitest `jsdom`, Vite build | The web app compiles, tests pass, and the production bundle builds | Real browser behavior, USB upload, audio permissions, or hardware behavior |
| CI-covered | Backend helper tests | `ubuntu-latest`, Python 3.11 | API logic and helper request handling pass under pytest | Real serial ports, board flashing, or toolchain installs |
| CI-covered | Backend dependency install | `ubuntu-latest`, `macos-latest`, `windows-latest`, Python 3.11 | Pinned helper dependencies install cleanly and import successfully on all three desktop OS families | End-to-end helper launch, browser integration, or hardware upload |
| CI-covered | Portable desktop packaging | `windows-latest`, `ubuntu-22.04`, `macos-15` ARM64, and `macos-15-intel`; Python 3.11, Node 22, PyInstaller | The native archive builds, bundled `fbuild`/`esptool` tools execute, and the frozen launcher serves its status, health, and app-shell endpoints | Code signing/notarization, clean-user installation, default-browser behavior, physical serial ports, or hardware upload |

## Network and export features confirmed on hardware

These have run on hardware and are not experimental. They are not rows of the tables
above, because only Home Assistant and live items have a record of the exact combination.
The maintainer confirmed the others on 2027-01-02 without one, so no board, engine or date
is claimed for them. Each entry states its limits. An experimental board stays experimental with them.

- **Designed Web Remote pages:** a phone page laid out in the screen designer, with
  several screens, themes, pack art and the Dial, up to 32 controls and 64 KB on an
  ESP32 or 32 KB on an ESP8266
  ([design](../design/networking.md#designed-page)). Normal sketches and Pattern
  Slideshows on ESP32 and ESP8266, the SD player on ESP32. Each of these
  [compiles](../reports/compile/boards-and-links.md#designed-web-remote-page-compile-checks)
  (2027-01-01, arduino-cli).
- **Live items on a designed Web Remote page, on an ESP32:** readings from the graph
  shown on the phone, up to 16 on a page, in normal sketches, Pattern Slideshows and SD
  players ([design](../design/networking.md#messages)). A Spectrum works in normal
  sketches only. Measured in a normal sketch on an ESP32-S3 and a classic ESP32 with a PC
  polling as the phones and no LEDs connected
  ([record](../reports/bench/network-and-performance-bench.md#live-items-on-a-web-remote-page),
  2027-01-02 and 2027-01-03): two phones left a 60 fps sketch at 60 fps on both. With no
  time to spare in the frame they cost 2.6% on the S3 and 7 to 9% on the classic ESP32. On
  an ESP8266 live items are still [experimental](#networking-and-protocols).
- **ESP-NOW Input:** one 0 to 1 number broadcast by a sketch the user wrote, on an
  ESP32 with a radio or an ESP8266. Receive only. Packets carry no sender check, a
  board cannot use it beside a board link, and on Wi-Fi the router sets the channel.
  The normal sketch compiles for ESP32 and ESP8266, a show for the ESP32-C6 and the
  copied sender for the ESP32-S3 ([record](../reports/compile/release-1-2-0.md)).
- **Home Assistant:** an ESP32 as one light in Home Assistant over MQTT, found by
  MQTT discovery: power, brightness and an effect list, which the node names or
  takes from the Pattern Slideshow or Music Player its Controls drive
  ([design](../design/networking.md#home-assistant)). With a show, choosing an
  effect plays that pattern and the light reports the pattern playing; a show in
  Sequence order only reports. ESP32 only, one node a board.
  The link to the broker is plain MQTT with no TLS, the sketch holds the broker
  login as plain text, and anyone who can publish to the broker can control the
  light. No colour control, and no state kept through a restart. A normal sketch
  compiles for the ESP32, and a slideshow and an SD player that take their pattern
  from the light for the ESP32-S3, each on both engines
  ([record](../reports/compile/sensors-and-inputs.md#home-assistant-compile-checks)).
  Run on 2027-01-02: a classic ESP32 (ESP32-D0WD-V3, `esp32:esp32:esp32`) built with
  fbuild 2.5.61 and uploaded over USB from the 1.3.0 desktop app, against Home Assistant
  2026.12.4 and the amqtt broker with a login. Home Assistant found one light with its name
  and effect list. Power, brightness 1, 77 and 255, four effects, a combined action and 40
  quick slider moves each matched the state the board reported. The light went unavailable
  when the board was held in reset and when the broker was cut off, and came back by itself
  both times; it also came back after Home Assistant restarted. That run had no LEDs
  connected and used effects the node names; a show's patterns as the effects, the
  Mosquitto broker and other ESP32 models were not part of it.
- **Wireless updates:** an ESP32 with a radio (or wired Ethernet) or an ESP8266 takes
  a new program over the local network after a first upload over USB
  ([design](../design/wireless-updates.md)). Off by default, set in the Board's
  Network settings with an update password kept on this computer. Normal sketches,
  slideshows and the Music Player take updates; card files, tests, the Stream
  Receiver and the serial monitor stay on USB. An ESP32 program must fit one of two
  slots: 1.88 MB on 4 MB flash, 1.25 MB on three small boards. The program is sent
  unencrypted with the Wi-Fi password inside it, so it needs a trusted network.
- **Export PlatformIO:** the Upload tab downloads the design as a PlatformIO
  project in a ZIP: `platformio.ini` for the selected board and module, the
  sketch as `src/main.ino` with a show's pattern headers beside it, LVGL's
  `lv_conf.h`, and each library the sketch includes pinned to the release this
  app builds with ([build helper](../development/patterns/build-helper.md)). It
  needs no build tools. 52 of the 62 boards get a project. The five RP2040 and
  RP2350 boards and the Seeed XIAO nRF52840 have no board in PlatformIO's own
  platforms, and the NodeMCU-32S, the ESP32 Wrover Module, the Generic ESP8266
  and the UNO R4 Minima have none recorded in this app: there the button is off
  and says why. The platform is pinned too. ESP32 projects name the pioarduino
  release that carries Arduino core 3.3.12 and need PlatformIO Core 6.2.0 or
  newer. Every other project names the platform release its family was built
  with; STM32 stays one major release behind, because FastLED 3.10.10 does not
  compile on the STM32 core the newest one ships. PlatformIO does not check the
  library archives against the digests the helper checks. The app does not read
  a project back. Thirteen exported projects build in PlatformIO, one board on
  each of the nine platforms and ten Arduino core packages the export uses
  ([record](../reports/compile/boards-and-links.md#platformio-export-build-checks)):
  an ESP32-S3 show with a custom screen, a classic ESP32 Music Player, a SAMD51
  I2S microphone, and one LED sketch each on ESP32-C3, ESP8266, Uno, Nano Every,
  Teensy 4.1, SAMD21 on the Adafruit and the Arduino core, nRF52840, STM32F411
  and UNO R4 WiFi. The other 39 boards and the Bluetooth, HUB75, IR remote and
  distance-sensor libraries have no build.

## Experimental until validated

Treat everything below, and everything not named in a supported row or in the
section above, as experimental. Unless an entry says otherwise it is covered by unit,
codegen and backend tests and by a local compile (linked), and nothing has run on hardware.
Each graduating row is dated and names the board/FQBN, build engine, pins or
address and supply, then shows the checks listed. Open bench rows are tracked in
the [bench backlog](../plans/bench-backlog.md).

### Scope not covered by a supported row

- All browsers except the Chrome builds named by a supported row, and all host
  OS and browser combinations except the Windows 11 Home (build 10.0.26200) +
  Chrome combinations named there.
- All boards except the ESP32-S3, ESP8266 and classic ESP32. The classic-ESP32
  row covers a normal live-graph upload only; its SD-show path is experimental.
- All LED chipsets except the recorded WS2812B rows, and all sizes except the
  recorded 16x16, 10x1, 60x1 and 65x1 rows. Tiled panels and custom XY maps are
  experimental.
- `arduino-cli` combinations beyond the recorded rows. It is the recommended
  ESP32 workflow where fbuild's repeat-upload latency matters, but that is an
  operational recommendation, not a validation row.
- PSRAM modes except OPI on the ESP32-S3 rows that name it.
- SD show provisioning and player upload on every board except the ESP32-S3 row.
- **Library bundles** (patterns, palettes, collections by file, clipboard or
  link) are software-only and need no hardware row; trust is decided when the
  content reaches the canvas ([design](../design/library-sharing.md)).
- **Withdrawn boards.** The Arduino Nano 33 BLE and Nano RP2040 Connect
  (withdrawn 2026-10-08): on Arduino's Mbed core FastLED 3.10.5 fails in its own
  nRF52 and RP2040 drivers, so no LED sketch built
  ([record](../reports/compile/boards-and-links.md#mbed-nano-boards-on-arduino-cli-8-october-2026)).
  The Arduino Due (withdrawn 2026-10-08): its SAM core's GCC 4.8.3 cannot build
  FastLED 3.10.5; a newer compiler borrowed from another core builds a plain LED
  sketch, but nothing has run
  ([record](../reports/compile/boards-and-links.md#arduino-due-on-arduino-cli-8-october-2026)).
  Their Blender assets were deleted, so bringing either back means modelling it
  again; the board importer skips the Due's asset until it is deleted.

### LED output and firmware

- **Choosing the LED driver on the Board** (`ledDriver` other than Auto): the
  S3's LCD_CAM drivers, the classic ESP32's I2S driver and RMT on the C6 and H2,
  built from the pinned FastLED 3.10.10 sources
  ([board capabilities](../architecture/board-capabilities.md#choosing-the-driver)).
  The S3's clockless LCD_CAM driver and RMT on the C6 and H2 compile on both engines
  ([record](../reports/compile/release-1-2-0.md)); the classic ESP32's I2S driver has no compile
  record. FastLED warns the classic I2S driver may be unreliable on ESP-IDF 5.
  Graduating each driver needs a row driving several outputs under Wi-Fi load.
- **Data lanes** (one LED output fed from several data pins): a clockless
  chain split into equal lanes on whole rows or panels, built from FastLED's
  `addLeds(leds, offset, count)`
  ([multi-output routing](../architecture/multi-output-routing.md#data-lanes-experimental)).
  The classic ESP32 and Uno fixtures compile ([record](../reports/compile/release-1-2-0.md)).
  There is no bench run, so lane timing, seams and the frame-rate gain are
  unvalidated.
- **12 V addressable LEDs on the Build Diagram.** WS2815 and WS2811 outputs plan
  on 12 V zones: 12 V supplies, fuses and conductors, a 25 V bulk capacitor
  (Panasonic EEU-FR1E102) after each branch fuse, the level shifter powered from
  the controller's 5 V pin or a 5 V zone (never the 12 V rail), a WS2815's BI
  tied to ground at its first pixel, and an LM2596 controller buck fed from the
  12 V supply. A 12 V strip on a 5 V rail, or the reverse, is a Checks
  error and a plan blocker. Three products ship with it: `ws2815-strip-60`,
  `ws2811-strip-12v-60` and `ws2811-bullet-string-12mm`. The firmware already
  drove both chipsets. Graduating needs a row per product measuring full-white
  current against the plan and checking colour order, the BI tie and the shifter
  supply.
- **SK9822, SK9822HD, HD107 and HD107HD** (new in 1.2.0): clocked chipsets
  of the APA102 family on the LED output and the Stereo VU Meter, each with a
  clock pin and a data rate the sketch always states (SK9822 from 12 MHz,
  HD107 from 6 MHz up to 40 MHz). None has run on real LEDs. Graduating needs a
  row per chipset checking colour order, brightness and the HD gamma path at
  the default rate and at the top rate over the strip's run.
- **Clocked strips in the Build Diagram** (new in 1.3.0): the APA102 family is
  planned at 5 V with the clock line on its own level-shifter channel and 330 ohm
  resistor. WS2801 and HD108 are driven by the sketch but not planned.
  Graduating needs a strip wired from the sheet and run at its default rate.
- **SK6822 and APA106** (new in 1.3.0): one-wire chipsets on FastLED's shared
  SK6822 timing, planned at 5 V and 60 mA a pixel. Graduating needs a row per
  chipset checking colour order and full-white current.
- **The NLED Pixel Data Extender data link** changes only the Build Diagram,
  parts list and exports (TX/RX pair, twisted A/B/ground run). No long-run bench
  pass exists, so the 1000 ft (304.8 m) figure is a datasheet number.
- **Show sequencing:** collection weights, calm/lively/peak tags, restart and
  resume entry, lane editing, ramps, named float inputs and Sequence order on the
  Pattern Slideshow and Music Player. The four ESP32-S3 fixtures compiled on
  2026-10-19
  ([compile checks](../reports/compile/patterns-and-shows.md#show-sequencing-compile-checks)). No
  bench row compares a weighted pick, a sequenced show or a ramped input with the
  LEDs. New save fields are additive and default to old behaviour.
- **Several boards in one project** (D-03): its own parts and sketch per board,
  and a clock-sync protocol that keeps boards on one animation clock and show
  pattern over UDP ([design](../design/multi-board.md)). Both boards of a pair
  compile on both engines
  ([record](../reports/compile/v1-targeted-pass.md#v1-targeted-compile-pass), 2026-11-12);
  none has run on hardware (bench row in the
  [backlog](../plans/bench-backlog.md#network-and-data-links)).
- **Board links over ESP-NOW** (D-13): numbers, switches, presses, colours, text,
  times and panel fields sent between boards over authenticated ESP-NOW
  broadcast ([design](../design/multi-board.md#board-links)). ESP32 with a radio (classic,
  S2, S3, C3, C6) and ESP8266 only. The codec is checked on the host and linked
  pairs compile for ESP32, ESP32-S3 and ESP8266
  ([compile checks](../reports/compile/boards-and-links.md#board-link-compile-checks)). The bench
  row is complete ([record](../reports/bench/network-and-performance-bench.md#board-links-over-esp-now)): an ESP32-S3
  Music Player and an ESP32 touch screen linked on and off Wi-Fi at about 250 ms
  from press to action, 15 m through four walls without loss and 75 KB of the
  render board's heap for the radio; an ESP8266 Web Remote set LED brightness
  through resets and a hotspot drop; an OLED and a bare encoder on an ESP32 drove
  the player's volume, Next and title.

### Boards

Each profile follows the maker's datasheet, pinout and core variant. Unless
noted, it shares an already-compiled family build, has no compile fixture of its
own, and has not run on a board. Graduating a profile needs a dated row that
uploads from Studio, drives an LED output on the profile's default data pin, uses
a part on the default I2C pair and compares the Build Diagram with the board in
hand.

- **Arduino Nano ESP32** (`arduino-nano-esp32`, `esp32:esp32:nano_nora`). Its
  fixture [compiles](../reports/compile/boards-and-links.md#controller-board-compile-checks) with
  the core's GPIO pin numbering, which Studio selects. It uploads through
  Arduino's DFU bootloader, not esptool, so the row must flash from Studio and
  show an LED output on D6 driven as GPIO9, a part on the A4/A5 I2C default and
  Serial on USB. VIN takes 6 to 21 V and there is no 5 V input, so no 5 V
  converter is planned.
- **WT32-ETH01** (`wt32-eth01`, `esp32:esp32:wt32-eth01`). Ethernet is part of
  the board: Art-Net and NTP reach the network through its LAN8720A with no Wi-Fi
  credentials. The fixture
  [compiles](../reports/compile/boards-and-links.md#controller-board-compile-checks). It has no
  USB: power it through 5V and flash through a USB-to-serial adapter. The row
  needs link-up, DHCP and static addressing, Art-Net over the cable driving an
  LED output, NTP, recovery after a cable pull and an upload through the adapter.
- **QuinLED Dig-Uno v3.1** (`quinled-dig-uno`) and **Dig-Quad v3.1**
  (`quinled-dig-quad`), `esp32:esp32:esp32`. Wires land on the scattered screw
  terminals and headers. Dig-Uno: LED1 is level-shifted GPIO16, LED2 GPIO3, VIN
  5-24 V through the onboard fuse. Dig-Quad: LED1-LED4 are GPIO16, GPIO3, GPIO1
  and GPIO4, with a dual high-current input and five fuse groups. The rows need
  separate LED runs from each output, Button, Q1-Q4 and A0 reads, I2C (Dig-Uno
  GPIO21/GPIO22; Dig-Quad on Q4 (SDA, GPIO32) and Q1 (SCL, GPIO15), with the Q1R
  relay in a separate run), and the Build Diagram checked against a v3.1 board
  before applying 5 V and one higher LED supply voltage. Dig-Quad high-current
  rows record wiring, cooling, load current and fuse values.
- **Adafruit Sparkle Motion** (`adafruit-sparkle-motion`, PID 6100) and
  **Sparkle Motion Mini** (`adafruit-sparkle-motion-mini`, PID 6160),
  `esp32:esp32:esp32`, from Adafruit's schematic, pinout and Eagle outline. Full
  size: SIG1-SIG4 are 5 V level-shifted GPIO21, GPIO22, GPIO19, GPIO23; STEMMA QT
  is GPIO14/GPIO13 with the HUSB238 USB-PD chip at 0x08; VIN 5-24 V from the
  barrel jack or USB-C PD. Mini: LED pads GPIO32 and GPIO33, STEMMA QT
  GPIO19/GPIO22, USB-C only at 5 V 4 A. The Build Diagram uses the generic
  schematic (no measured render), so wires do not land on the real terminals. The
  rows need separate runs from the first two outputs (full size also at one
  higher supply voltage), the JST pad (GPIO27; Mini GPIO13), STEMMA QT, and the
  diagram checked once a render exists.
- **Profiles authored 2026-11-29 to 2026-11-30**, measured renders unless noted.
  The [1.3.0 matrix](../reports/compile/release-1-3-0.md#boards) lists the targets whose pattern
  sketch compiles. None has a bench row:
  - Batch 1: Arduino Uno R3 (`arduino-uno-r3-dip`), Nano (`arduino-nano-classic`),
    Mega 2560 Rev3 (`arduino-mega-2560-rev3`), Espressif ESP32-DevKitC V4
    (`espressif-esp32-devkitc-v4-38pin`), Raspberry Pi Pico
    (`raspberry-pi-pico`), Teensy 4.0 (`teensy-4-0`), Seeed XIAO ESP32C3
    (`seeed-xiao-esp32c3`), NodeMCU v2 (`esp8266-nodemcu-v2-amica`) and Adafruit
    Feather ESP32-S3 (`adafruit-feather-esp32-s3`). On the Uno, Nano and Mega the
    power input is VIN (7-12 V), because Arduino advises against feeding 5V, so
    no 5 V converter is planned.
  - Batch 2: Pico 2 (`raspberry-pi-pico-2`), Pico 2 W
    (`raspberry-pi-pico-2-w`), Uno R3 SMD (`arduino-uno-r3-smd`), UNO R4 Minima
    (`arduino-uno-r4-minima`) and UNO R4 WiFi (`arduino-uno-r4-wifi`, 6-24 V on
    VIN), LOLIN C3 Mini V2.1.0 (`lolin-c3-mini`), ESP32-C3-DevKitM-1
    (`esp32-c3-devkitm-1`), Seeed XIAO ESP32C6 (`seeed-xiao-esp32c6`) and
    Adafruit ESP32 Feather V2 (`adafruit-feather-esp32-v2`).
  - Batch 3: Adafruit Feather ESP32-S2
    (`adafruit-feather-esp32-s2`), QT Py ESP32-S2 (`adafruit-qt-py-esp32-s2`),
    ESP32-S2-DevKitC-1 (`espressif-esp32-s2-devkitc-1`), ESP32-C6-DevKitM-1
    (`esp32-c6-devkitm-1`), ESP32-H2-DevKitM-1 (`esp32-h2-devkitm-1`), LOLIN S2
    Mini (`lolin-s2-mini`), Adafruit Feather HUZZAH ESP8266
    (`esp8266-adafruit-feather-huzzah`) and WEMOS D1 R2 (`esp8266-wemos-d1-r2`,
    the blue Uno-label board; the black V2.x differs).
  - Batch 4: Arduino Leonardo (`arduino-leonardo`), Micro
    (`arduino-micro`), Nano Every (`arduino-nano-every`), Nano 33 IoT
    (`arduino-nano-33-iot`) and Zero (`arduino-zero`), SparkFun Pro Micro 5V
    (`sparkfun-pro-micro-5v`), Adafruit Feather M0 Express
    (`adafruit-feather-m0-express`), Feather M4 Express
    (`adafruit-feather-m4-express`), QT Py SAMD21 (`adafruit-qt-py-m0`) and Grand
    Central M4 (`adafruit-grand-central-m4`). FastLED's pin table for the Zero
    (also the Feather M0 Express) maps D0/D1, D2/D4 and pins 26-30 differently
    from Arduino's core, so these profiles steer LED data to other pins. The
    helper builds the Pro Micro 5V for its 16 MHz CPU on arduino-cli. The Feather
    M0 Express is its own upload target
    (`adafruit:samd:adafruit_feather_m0_express`) because its variant moves I2C to
    pins 26 and 27 and puts the SPI flash on D2-D4.
  - Batch 5: PJRC Teensy LC (`teensy-lc`), 3.2 (`teensy-3-2`) and
    3.6 (`teensy-3-6`); Adafruit Feather nRF52840 Express
    (`adafruit-feather-nrf52840-express`), Seeed XIAO nRF52840
    (`seeed-xiao-nrf52840`) and Nordic nRF52840 DK (`nordic-nrf52840-dk`); STM32
    Blue Pill (`stm32-blue-pill-f103c8`), WeAct Black Pill F411CE
    (`weact-black-pill-f411ce`), ST Nucleo F429ZI and F439ZI
    (`stm32-nucleo-f429zi`, `stm32-nucleo-f439zi`); and the ESP32-2432S028R
    (`esp32-2432s028r`). The Blue Pill and CYD are clone boards checked against
    community pinouts. The nRF52840 DK's header and hole positions and the CYD's
    connector places are estimates from a diagram and a photograph.
  - ESP32-C6 and ESP32-H2 Super Mini (`esp32-c6-super-mini`,
    `esp32-h2-super-mini`): clone-family profiles from component-side photos, no
    compile run. Sellers vary the regulator, antenna, LED and silkscreen. Models
    have 2.54 mm castellations and interior through-holes (GPIO12, 13, 21, 22, 23
    on the C6; GPIO22, 25, 26, 27 on the H2) that the Build Diagram wires as pads.
- **Custom boards** (Hardware > Custom board). A user-defined header map on a
  reviewed ESP32 or ESP32-S3 template is a schematic: its labels, pads and supply
  pads are the user's declarations, and no layout has been compared with a real
  board or flashed. Representative normal, slideshow and SD-player projects
  compile on ESP32 and ESP32-S3
  ([record](../reports/compile/boards-and-links.md#custom-board-compile-checks)). Build settings
  follow the template's module.

### Audio

- **A Stereo VU Meter in a Music-synced SD Show** (new in 1.2.0): the Audio
  node's Audio Decoder source reads the show's songs from the card, as it does
  for a Music Player. The Music Player row above is benched; the SD show path is
  not. Its row runs a show with the meter through a whole track and checks the
  rails against the song, a track change and a card pull.
- **Bluetooth music on the Music Player** (Music Source = Bluetooth): the board
  is an A2DP speaker a phone pairs with, playing through an I2S amplifier or DAC,
  feeding the decoder tap and taking track details and play, pause, skip and
  volume over AVRCP
  ([player patterns](../development/patterns/player-shows-and-controls.md#music-player)).
  Classic ESP32 only (the S3, C3, C6 and H2 have BLE alone); arduino-cli only;
  ESP32-A2DP v1.8.9 and arduino-audio-tools v1.2.6 are pinned. On 2026-10-30 a
  16x16 player with two audio patterns, beat transitions, Energy Pacing and four
  controls compiled on core 3.3.12 (`huge_app`): 1,232,743 bytes of flash (39 %),
  54,368 bytes of static RAM (16 %), not counting the Bluetooth stack's runtime
  heap. The row pairs a phone, plays through a track change and checks beat
  response, panel track details and the classic ESP32's RAM headroom with LEDs
  running.
- **Internet radio on the Music Player:** stations listed on the node (by URL or
  radio-browser.info), a card's `stations.m3u` or the phone station page,
  streamed with ESP32-audioI2S 3.0.12 through an I2S amplifier or DAC, with a
  watchdog that skips a station that does not start within 12 s or keeps dropping
  ([design](../design/internet-radio.md)). Any ESP32 with Wi-Fi or a cable;
  it compiles on arduino-cli and, since the
  [1.2.0 matrix](../reports/compile/release-1-2-0.md), on fbuild. On 2026-10-30 a 16x16 player with two
  audio patterns, four controls, an SH1106 OLED, a card playlist and the station
  page compiled on core 3.3.12 (`huge_app`): 1,559,335 bytes of flash (49 %),
  70,656 bytes of static RAM (21 %), not counting stream-buffer and TLS heap. The
  row plays a station through a station change, skips a dead one, loads a card
  playlist, adds a station from the phone page and checks beat response and RAM
  headroom.
- **FastLED audio detector nodes: Vibe, Song Structure, Pitch Detect and
  Waveform.** They compile on classic ESP32 and ESP32-S3 with an INMP441 engine
  and are tested against synthetic signals, but no bench row has used a real
  microphone. Pitch Detect covers about 175 Hz to 1 kHz and its key output is a
  coarse estimate. Baked shows and the SD player carry none of them, so they read
  inactive there.
- **SPH0645LM4H microphone, classic ESP32 only.** Captured by an app-owned
  adapter with the published ESP32 timing fix, since FastLED's driver cannot
  express the chip's timing. The row compares live FFT and beat response with an
  INMP441 on the same fixture and checks that quiet and loud sources move in the
  same direction (a one-bit misread shows as clipping and sign-flipped peaks).
  The ESP32-S3 is refused until someone measures a capture there; no documented
  fix exists for its I2S block.
- **ICS-43434 and Generic I2S MEMS microphones.** Offered because the vendored
  FastLED ships a capture factory and response profile for each, so no firmware
  was invented, but only the INMP441 has a row and a profile swap has to be
  heard. The row compares live FFT and beat response with the INMP441 on the same
  fixture and source. The generic entry is an average MEMS correction, not a
  measurement of any clone. On the Pico, SAMD51 and STM32 backends no profile is
  applied, and the sketch says so in a comment.
- **Power amplifiers (PAM8403, PAM8610, DX-0809) and the DAC-to-amp chain.** A
  bench can hold an I2S DAC (PCM5102A or UDA1334A) feeding an analog amplifier,
  or the classic ESP32's internal DAC feeding it directly. This is software and
  wiring-model coverage only. The row names the DAC, amplifier, supply voltage,
  board/FQBN and engine, with the SD player audible at default volume and no hum
  from the shared ground. The 12 V boards (PAM8610, DX-0809) need their own
  supply; say which.
- **MAX98357A stereo pair** on the shared I2S bus, each board's SD pin selecting
  its channel. Only the single MAX98357A has a row. The pair needs left-only and
  right-only material heard on the correct board, with each SD setting recorded.
- **DFPlayer Mini** (`DFPlayerOutput`). Firmware speaks the module's 10-byte UART
  frame with no library: it waits 1 s for the card, then sends one command every
  100 ms (select microSD, set volume, play `/mp3/NNNN.mp3` while Play is true;
  falling Play pauses; Next and Previous are edges). Playing is the active-low
  BUSY pin with the controller pull-up. Classic ESP32 and ESP32-S3 open UART2,
  leaving UART1 for a presence sensor; S2, C3, C6 and H2 have only UART1, so
  Checks refuses a presence sensor beside it and the allocator has no UART
  left for a DMX transceiver or MIDI interface. Put 1 kΩ between controller TX and
  module RX. Supply 3.2-5 V (5 V recommended); the speaker amplifier can draw
  about 200 mA. Line Out records that DAC_L/DAC_R feed a power amplifier; leave
  the unused pair unwired.
  [Compiles on classic ESP32](../reports/compile/actuators-and-power.md#dfplayer-mini-compile-checks); the
  browser stays silent. The row names the RX, TX and BUSY GPIOs and shows a file
  starting on Play and pausing on its fall, Next and Previous, volume across the
  range, BUSY low while playing and high when paused, and Line Out heard through
  an amplifier.
- **KY-012 active buzzer and KY-006 passive buzzer** (`BuzzerOutput`). The KY-012
  sounds at a fixed 2.5 kHz and has no supply pad, so it draws about 30 mA from
  the pin, more than a GPIO should supply for long sounds. The KY-006 adds a float
  Pitch input played with `tone()` (clamped to 100-10,000 Hz) and rests with
  `noTone()`; one passive buzzer per board (Checks refuses a second). Both
  latch the pin low before enabling it.
  [Compile records](../reports/compile/actuators-and-power.md#buzzer-compile-checks) cover classic
  ESP32 and the UNO (including beside an IR receiver, where `tone()` borrows
  IRremote's timer and hands it back). The browser preview is silent. Renders come
  from product photographs and Joy-IT's drawing; listings disagree on the KY-006
  transducer (most describe a piezo at 25 mA or less, some clones fit a coil that
  needs a transistor). Rows: silence through reset and setup, sound while Sound is
  true, silence when it falls and the supply level; for the KY-006 also a pitch
  sweep following a wired Pitch and the transducer's DC resistance.

### Power and switching

- **Your own power supply** (`PowerSupply`) records a typed rating and which LED
  outputs it feeds. It changes only the Build Diagram (zones, labels, a
  voltage-match blocker); firmware is unchanged.
- **Mean Well LRS-350-5 and LRS-350-12.** A `PowerSupply` may name one instead
  of typed figures: it takes the datasheet output and rated current (5 V 60 A,
  12 V 29 A), and the diagram draws its 9-way terminal block with L, N and FG
  wired to mains and the mains-side notes (earth first, the 115/230 VAC switch,
  +V ADJ. set with a meter). Facts and render come from LRS-350-SPEC
  (2025-09-12); no bench run exists.
- **Switched supply banks (AC plan).** A `PowerSupply` may name the relay channel
  or contactor that switches its mains feed (Switched by). The diagram,
  connection list, parts list and Checks then check the bank's input
  current and switch-on inrush against the switch and upstream breaker the user
  declares. Only the LRS-350-5 and -12 carry AC figures (datasheet typical,
  scaled to +/-10% mains, not measurements); a supply typed off its label reports
  unknown. The sheet labels mains terminals and routes no mains wiring. No bank
  has been switched on a bench and the HW-14 electrical review has not covered
  it ([power conversion](../design/power-model.md#ac-side-switched-supply-banks)).
- **Powering the controller from a buck converter.** The LM2596 module
  (`PowerConverter`) changes only the diagram, connection list and BOM. No board
  powered through its 5 V pin from it has been benched. The TPS61023 1S boost set
  to feed the controller plans the same path from one cell, also unbenched. The
  1S 10 A protection board that lets one cell carry LEDs and the controller is
  planned from its listing: ratings are the seller's and its outline is an
  estimate.
- **Powering the LED rail from an isolated converter.** The Mean Well SD-100A-5
  and SD-100B-5 replace generic 5 V PSUs in the calculated power zones. The plan
  applies 40 C derating, source-side fuses and conductors, FG, the isolated-output
  ground bond, output main fuses and trunks. No bench run from a 12 V or 24 V
  source into a loaded LED rail exists.
- **Lithium battery power.** `BatteryPack`, `BatteryModule` and the supported
  non-isolated 5 V buck converters add catalogue-backed pack planning, source
  voltage windows, protection, balance and charge checks, runtime, fuse class and
  interrupt rating checks, and a Battery Assembly sheet. They add no graph signal
  or firmware. No 1S, 4S 16x16 or 4S 32x32 reference build has completed its
  bench row, and HW-14 has not completed independent electrical review.
- **ZY12PDN USB-C PD trigger** (`PdTriggerSource`): requested voltage 5, 9, 12,
  15 or 20 V, no firmware. The plan warns when a converter's source voltage
  differs from the requested one, when more than one trigger is on the bench, and
  when converters would draw over the trigger's 5 A rating; it lists the part but
  does not draw it. The app cannot read the voltage actually chosen on the board
  (the user sets it on the node to match the button or pads), and a charger may
  offer less than 5 A at a voltage. The render's pad polarity and five small pads
  are approximated from a photograph. The row names the charger and cable and the
  voltage negotiated at each setting, measured at the output pads before a load.
- **Switching outputs: relay modules and power switches.** The 1, 2, 4 and
  8-channel relay modules and the opto-isolated LR7843 MOSFET module
  (`PowerSwitchOutput`) are software and firmware coverage only. The power
  switch compiles for `esp32:esp32:esp32` on arduino-cli (2026-09-24: button
  toggle driving GPIO 25, 391,307 bytes flash, 27,668 bytes RAM). The LR7843
  switches the negative lead of a 6-28 V DC load, is active-high and has no
  flyback diode. A `Level` below 1, or wired, drives 8-bit PWM at 500 Hz (derived
  from the slow optocoupler gate drive, not measured). Dimming fixtures
  [compile](../reports/compile/actuators-and-power.md#power-switch-compile-checks). The row names the
  signal GPIO, the load with supply voltage and current, and the engine, and
  shows the load held off through reset and setup, switching from a graph signal
  and the MOSFET's temperature after ten minutes at the recorded current;
  dimming adds smooth dimming with no visible flicker and the temperature at 50%
  duty; an inductive load names its flyback diode.
  - **MonkMakes Mosfetti** (`monkmakes-mosfetti`): four channels A-D, each with
    its own `On` and `Level` at 1 kHz; switches the negative lead of 3-16 V DC
    loads with a flyback diode per channel and one resettable fuse for the board
    at 2 A; not isolated (header GND is the load supply's negative). Fixtures
    compile on classic ESP32 (cores 3.3.11 and 2.0.17), ESP8266, RP2040 and AVR.
    The row shows all four held off through setup, independent switching, one
    channel dimmed, and total current under 2 A.
  - **YYNMOS-4, LR7843 revision** (`yynmos-4-lr7843-mosfet-module`): four
    opto-isolated PWM/GND input pairs at 500 Hz, 7-28 V DC loads, 5 A per channel
    and 10 A for the board, an M7 diode per channel. The model is from a seller
    listing, and its terminal order is inferred from earlier revisions because
    this one prints none on top. The row first confirms the terminal order, then
    holds all four off through setup, switches each from a 3.3 V GPIO (or records
    that a buffer was needed), dims one, and records MOSFET temperature at 50%
    duty and gate voltage at the lowest supply used.
  - **MikroE eFuse 5 Click** (`mikroe-efuse-5-click`, MIKROE-5599): a TI TPS16530
    switching the positive lead of one 4.5-58 V DC load, with soft start (about 8
    ms), an open-drain fault flag and a power-good line published as Fault and
    Power Good, and auto-retry (MODE SEL on GND). EN is active-high, pulled low on
    the board. The sketch writes the current limit at start to an AD5171 50 kΩ
    rheostat over I2C (0x2C, one board per bus); the rheostat may be 30% off, so
    Studio sets 0.8-2.8 A nominal and states each setting's trip band. Logic is
    3.3 V only, so 5 V boards are refused. The model is from Mikroe's photographs.
    Its two fixtures (`efuse` on classic ESP32, `efuse-rp2040`) compile
    (2026-12-01, [record](../reports/compile/actuators-and-power.md#power-switch-compile-checks)). The
    row shows the output held off through setup, EN switching the load with the
    soft start on VOUT, the limit written (rheostat read back or a measured trip
    inside the band), Fault on a deliberate overload clearing after retry, Power
    Good following the output and the board cool at the stated load.
  - **RGB strip load on a four-channel switch.** With Load = RGB strip, the
    Mosfetti or YYNMOS-4 drives a plain common-anode RGB strip on channels 1-3
    from one colour, with channel 4 its own load. Its sketch has not been compiled
    or run. The row needs a compile record, the strip held off through setup, a
    wired colour matching the LED output beside it, Brightness dimming all three
    together with no visible flicker, and the board's limits kept.
  - **Seeed Grove 2-channel solid-state relay** (`RelayOutput`,
    `seeed-grove-2ch-ssr`): two Omron G3MC-202P phototriacs, not dry contacts.
    Each channel switches 0.1-2 A at 75-264 VAC, turns on at the next voltage zero
    and cannot dim; a DC load latches on and will not turn off. Off-state leakage
    is 1.5 mA max at 200 VAC, enough to glow a small lamp. VCC must be 5 V
    (4-6 V); CTR1/CTR2 are active-high and a 3.3 V GPIO drives them through a
    transistor.
    [Compiles on classic ESP32](../reports/compile/actuators-and-power.md#solid-state-relay-compile-checks). The row
    measures VCC at 5 V, switches a real AC load of 0.1-2 A, holds both channels
    off through setup, switches each alone, shows the leakage and confirms a DC
    load does not turn off.
  - **Carlo Gavazzi RAM1A23D25 panel SSR** (`RelayOutput`): one channel, zero
    cross, AC only, 25 A on a heatsink, built-in snubber, 3-32 VDC control that
    picks up at 2.5 V so a GPIO drives A1+ directly. Active-high relay firmware;
    the mains-switch fixture compiled for classic ESP32 on 2026-12-01
    ([record](../reports/compile/actuators-and-power.md#solid-state-relay-compile-checks)). The row holds it off
    through setup, shows the LED following the channel and switches a resistive
    load through an electrician-wired bank on the plan's heatsink, with case
    temperature after an hour at the bank's current.
  - **Finder 22.44.0.024.4310 contactor:** hardware-only (`Contactor`, no
    firmware). A relay channel or a 24 V-rated Power Switch channel drives its 24 V
    AC/DC coil (250 mA). The row names the driving channel and coil supply,
    measures the coil at 24 V while pulled in, shows the front indicator following
    the channel through reset and switching, and, electrician-wired, switches the
    two-supply bank without the breaker tripping.
- **ULN2803A Darlington driver** (`DarlingtonDriverOutput`): eight boolean
  channel inputs on eight GPIOs, active-high firmware that latches every input
  low before enabling it.
  [Compiles on classic ESP32](../reports/compile/actuators-and-power.md#darlington-driver-compile-checks).
  Each channel sinks up to 500 mA at up to 50 V, but package heat limits the
  total, and the app does not model that; it cannot source current. The diagram
  draws the eight inputs and GND, not the load supply and COM, and the load supply
  ground must join the controller ground. Inputs are specified for 5 V logic and
  need more as load current rises, so a 3.3 V controller is tight at the top end.
  The row holds every input off through reset and setup and shows each channel
  switching its own load.
- **PCA9685 PWM driver** (`PwmDriverOutput`): sixteen 0-1 channel inputs and
  library-free register firmware (sleep, prescale, totem-pole stage, wake with
  auto-increment, restart, four-byte channel writes with the full-off and full-on
  bits for a true 0% and 100%). Only wired channels are written, only on change.
  Addresses 0x40-0x6F by the A0-A5 jumpers (0x70 and above are all-call and
  reserved).
  [Compiles on classic ESP32](../reports/compile/actuators-and-power.md#pwm-driver-compile-checks),
  alone and beside an INA226. The frequency comes from the 25 MHz internal clock,
  accurate only to a few percent; the V+ output supply is not modelled or drawn;
  the render's holes are approximate. The row dims an LED across the range, shows
  a channel at exactly 0 and 1, reads a servo or scope at the chosen frequency and
  shows outputs off until written.
- **Noctua NF-A4x10 5V PWM cooling fan** (`CoolingFanOutput`): 0-1 Speed input,
  measured RPM and Running outputs. ESP32 firmware holds PWM low through setup,
  then drives the blue wire with 8-bit active-high PWM at 25 kHz and reads the
  green open-collector tachometer (internal pull-up, two falling edges per
  revolution, 500 ms window).
  [Compiles on classic ESP32](../reports/compile/actuators-and-power.md#cooling-fan-compile-checks).
  The browser estimate uses the specified 1050 rpm at 20% and 5000 rpm at full
  speed. The row records commanded 0, 20, 50 and 100%, PWM frequency, RPM against
  an optical tachometer, reliable start, stop at 0%, reset behaviour and a
  deliberate stall.
- **INA219 and INA226 power monitoring** (`PowerMonitorInput`), read by the normal
  sketch only. The INA219 compiles for `esp32:esp32:esp32` on arduino-cli
  (2026-09-24: monitor at 0x40 dimming an LED output by watts, 418,059 bytes
  flash, 29,252 bytes RAM). The INA226 module (`ina226-current-sensor-module`)
  shares the node and Overcurrent output, with bus voltage at 1.25 mV per bit and
  shunt voltage at 2.5 uV per bit over a 2 milliohm shunt (up to 36 V and 20 A, no
  calibration register), 16 addresses 0x40-0x4F, and an approximate render
  ([compile checks](../reports/compile/sensors-and-inputs.md#ina226-compile-checks)). The row
  compares volts and amps with a multimeter at two load currents (the INA226 with
  one above 3 A).

### Sensors and inputs

- **Input peripherals other than the recorded LDR and encoder rows:** Button,
  Potentiometer, Encoder and PIR Motion have no hardware record. `PotInput`
  shares the LDR's ADC path and pin rule, which is suggestive but not a pass
  ([input bench records](../reports/bench/peripheral-bench.md#input-peripherals)).
- **Seeed Grove Touch Sensor** (`TouchButtonInput`, TTP223-BA6): powered from 3V3,
  NC unwired, SIG HIGH is a touch, no internal pull-up. Four fixtures
  [compile on classic ESP32](../reports/compile/sensors-and-inputs.md#grove-touch-sensor-firmware-compile-checks).
  The row confirms idle LOW, touched HIGH, release, held and rapid touches in
  normal, slideshow and player firmware, startup behaviour and recovery after
  reconnecting SIG.
- **HLK-LD2410C radar presence** (`PresenceInput`): ESP32 only; the normal
  sketch compiles on arduino-cli ([record](../reports/compile/release-1-2-0.md)). Reads continuous 256000-baud UART reports on UART1, expires a stale
  report after 1 s, and publishes presence, moving/still and distance. The row
  checks moving, stationary, combined and absent targets at two measured
  distances, recovery after reconnecting sensor TX, and whether a DMX transceiver
  on the board got UART2.
- **Adafruit BH1750 ambient light** (`LightInput`): continuous high-resolution
  mode at 0x23 or 0x5C, publishing Lux and Level scaled by Max Lux; normal,
  slideshow and player generators
  ([compiles](../reports/compile/sensors-and-inputs.md#light-sensor-firmware-compile-checks)). The row
  compares Lux with a reference meter in dim, room and bright light. The LDR row
  does not cover it.
- **Adafruit BME280** (`EnvironmentInput`): temperature, humidity and pressure at
  0x77 or 0x76, direct compensated I2C firmware
  ([compiles](../reports/compile/sensors-and-inputs.md#bme280-environment-sensor-compile-checks)). The row
  compares all three with trusted references at two conditions and checks
  recovery after unplugging.
- **Waterproof DS18B20** (`TemperatureInput`): library-free bit-banged 1-Wire
  (skip-ROM, non-blocking 12-bit conversion, CRC-checked scratchpad), 4.7 kΩ DATA
  pull-up to 3V3, -55 to +125 C, outputs Temperature and Connected, one probe per
  pin ([compiles](../reports/compile/sensors-and-inputs.md#temperature-probe-compile-checks)). The
  row compares with a trusted thermometer at two temperatures including an ice
  bath, and shows Connected dropping and recovering.
- **MPR121 touch** (`TouchPadInput`): twelve electrodes, library-free register
  firmware, outputs Electrode (lowest touched, held after release), Touched,
  Count and Connected, at 0x5A-0x5D
  ([compiles](../reports/compile/sensors-and-inputs.md#touch-pad-compile-checks)). The render's holes
  are approximate. The row reads all twelve electrodes in all three generators
  with a touch and release on each, and shows Connected dropping on unplug.
- **4x4 matrix keypad** (`KeypadInput`): library-free column-scan firmware (rows
  on internal pull-up, columns driven low in turn, two matching reads to accept),
  outputs Key (0-15, row by row, held after release) and Pressed
  ([compiles](../reports/compile/sensors-and-inputs.md#keypad-compile-checks)). The render's key
  pitch and tail are approximate. The row reads all sixteen keys in all three
  generators, confirms the tail order against the keypad's markings and presses
  each row and column.
- **RCWL-0516 microwave motion** (`MotionInput`): a second module beside the
  HC-SR501 PIR; the same active-high digital read with no pull-up, so no new
  compile is owed. The diagram powers VIN from 5 V and leaves 3V3 and CDS
  unwired. The render's parts are approximate. The row shows OUT high on movement
  and low after the roughly 2 s hold, the range against a tape measure and
  behaviour through a plastic case.
- **GY-521 MPU-6050** (`MotionVectorInput`): library-free register firmware (wake,
  set ranges, one 14-byte burst per read), powered from 3V3, publishing
  acceleration in g, rotation in degrees per second and Connected, at +/-2 g and
  +/-250 deg/s, 0x68 or 0x69
  ([compiles](../reports/compile/sensors-and-inputs.md#motion-sensor-compile-checks)). The render's
  regulator, LED and passives are approximate and its mounting hole is not
  modelled. The row has the board flat and on each side reading about 1 g on the
  matching axis, a slow turn against a known rate, and Connected dropping and
  recovering.
- **Accel & Gyro on an LSM6DS3-family chip or LIS3DH, and Touch Pad on a
  CAP1188.** Unit and codegen tests plus a local ESP32 compile; no chip has been
  read. Motion chips: board flat gives Z about +1 g and X, Y about 0; each edge
  gives about 1 g with the right sign; Shake rises when knocked; on an LSM6DS3,
  Gyro moves about each axis and returns to 0 at rest. CAP1188: each of eight
  electrodes gives its Pad output, LED and Count, then two at once, and through
  about 3 mm of plastic a pad that does not count at Sensitivity 1x counts at 8x.
- **KY-023 analog joystick** (`JoystickInput`): two 12-bit ADC axes centred and
  rescaled to -1..1 with a dead zone, plus an `INPUT_PULLUP` switch, powered from
  3V3 ([compiles](../reports/compile/sensors-and-inputs.md#joystick-compile-checks)). Board size
  varies by supplier and the render's stick is approximate. The row shows both
  axes centred and at full travel, the dead zone, and SW pressed and released.
- **Jaycar SR1230 bare rotary encoder** (`EncoderInput`): no pull-ups of its own,
  so firmware always uses `INPUT_PULLUP`; two transitions per click rather than
  four, so each counts twice and a click moves Position and pattern selection as
  the module does
  ([compiles](../reports/compile/sensors-and-inputs.md#sr1230-bare-encoder-compile-checks)). The 2026-09-08 bench
  encoder was a bare encoder, recorded before the part existed. The row shows one
  pattern per click both ways, Pressed on push and release, and Position stepping
  by one per click.
- **HC-SR04 ultrasonic** (`DistanceInput`): 10 us Trig, timed Echo, a reading every
  60 ms with the last good value held, 2 cm to 4 m, outputs Distance in mm and
  Connected, with a 1 kΩ / 2 kΩ divider on the 5 V Echo
  ([compiles](../reports/compile/sensors-and-inputs.md#distance-sensor-compile-checks)). The row names
  both GPIOs and the divider values, compares readings with a tape measure at two
  distances, and shows Connected dropping with nothing in range.
- **VL53L0X, VL53L1X and VL53L4CD laser distance** (`DistanceInput`, I2C at 0x29,
  VIN 3.3 V, no Echo divider). They use Pololu's libraries (VL53L0X 1.3.1,
  VL53L1X 1.3.1, VL53L4CD 1.0.0), installed on first use by arduino-cli or
  vendored for fbuild. Readings come at most every 60 ms (the L1X and L4CD use a
  50 ms budget, read without blocking and accept only a valid range status); a
  reading of 8190 mm or more is "nothing in range" and Distance holds its last
  good value. A VL53L0X (3 cm to 1.2 m, 3-12% accuracy depending on target and
  light) that stops answering clears Connected and is set up again each second,
  which can hitch the frame; the VL53L1X (3 cm to 4 m, long mode) fails start-up
  at once with no stall; the VL53L4CD (1 mm to about 1.3 m) sets a 500 ms timeout
  before start-up so an absent chip cannot hold the sketch. Two sensors can share
  a bus: each takes its own SHDN/XSHUT GPIO and an address from 0x30 to 0x33,
  leaving 0x29 free; a single sensor uses 0x29 with the pin unwired. The normal,
  slideshow and player sketches compile on classic ESP32 for the L0X and L1X
  ([L0X](../reports/compile/sensors-and-inputs.md#vl53l0x-compile-checks),
  [L1X](../reports/compile/sensors-and-inputs.md#vl53l1x-compile-checks); the normal sketch also on
  fbuild 2.5.37 through vendoring); the L4CD's normal sketch compiles on
  both engines ([record](../reports/compile/release-1-2-0.md)). The L1X render is from a listing. The row
  compares readings with a tape measure at two distances (L1X also beyond 1.2 m;
  L4CD at 20 mm, 200 mm and 1 m) and shows Connected dropping and recovering.
- **IR remote receive** on every board, receiver and remote combination. The
  offered receivers include the Keyestudio KS0026 (5 V, 38 kHz) with a
  conservative divider on the controller input; its 3.3 V operation and output-high
  voltage are unverified. The [limited KS0026/S3
  pass](#recorded-validations-that-are-not-yet-full-support-rows) confirms
  learning and remote LED power, including separate On/Off keys through Toggle.
  The Arduino-IRremote 4.7.1 compatibility gate follows that release's advertised
  architectures except the six Studio offers no board on (`mbed`, `mbed_nano`,
  `mbed_rp2040`, `riscv`, `nRF5`, `STM32F1`), which it refuses; the ESP32-S3 uses
  Studio's RMT capture adapter and needs Arduino-ESP32 3.x or newer. Passing the
  gate is not a hardware result. The row names receiver, remote model/protocol,
  signal GPIO and engine, and exercises short presses, holds/repeats, alternating
  and unknown keys and rapid presses in normal, slideshow and SD/player firmware,
  including a long clockless LED run while `show()` is active.

### I2C and GPIO expansion

No chip has been run. Record board, FQBN, part and address for each.

- **I2C Multiplexer (TCA9548A, PCA9548A, TCA9546A).** Row one: a TCA9548A with two
  VL53L0X at 0x29 (no shutdown pin) on channels 0 and 1 and an SSD1306 on channel
  2. Each Distance Sensor follows its own sensor; the OLED draws its startup cards
  then content; unplugging one sensor leaves the other and the OLED working; a
  second OLED at the same address on channel 3 shows its own content. Record the
  multiplexer address and the I2C speed on the Board. With RESET wired to a spare
  GPIO and RESET pin set, holding SD0 to GND for a second while running must leave
  the OLED and other sensor carrying on after release. Row two, parts that open
  their channel where they talk (fixtures `channel-providers`,
  `show-channel-providers`): a DS3231 on channel 4 read by a Clock and set from
  Studio, an MCP23017 on channel 0 with a button and LED, an ADS1115 on channel 1
  with a pot on A0 sweeping 0-1, with the OLED on channel 2 still drawing. Row
  three, a multiplexer behind a multiplexer (fixture `nested`): a second TCA9548A
  at 0x71 with SDA/SCL on the first board's SD3/SC3, one VL53L0X on the first
  board's channel 0, another and the OLED on the second board's channels 1 and 2,
  with the Debug node's I2C scan reporting what is wired.
- **ADC Expander (ADS1115, ADS1015).** An ADS1115 at 3.3 V with a 10 k pot between
  3V3 and GND on A0 and a second on A3: each sweeps 0-1 across the pot's whole
  travel with no dead band, the two do not disturb each other, values hold (not
  jump) when the ADC is unplugged, and one pot reads the same as on a controller
  analog pin. A joystick on A1 and A2 from 3.3 V rests at 0 and reaches -1 and 1.
- **GPIO Expander (MCP23017, PCF8574, PCF8574A).** Ordinary sketches, and inputs in
  shows and player builds. On one MCP23017 and one PCF8574 at 3.3 V: a Button row
  reads pressed only while held beside a second row on a controller pin; an
  active-low relay module stays off through power-up and reset then follows a
  wired signal; unplugging and replugging the expander restores both within about
  a second. On the MCP23017, an input on GPA7 is refused by Checks. Also: a
  TTP223 touch module reads only while touched; a rotary encoder's switch reads
  pressed while its turn lines stay on controller pins and still count; a
  joystick switch reads pressed; a 4x4 keypad on a PCF8574 (rows P0-P3, columns
  P4-P7) and an MCP23017 (columns on port B) reads each key's own number with held
  keys held and nothing reading with no key down. Time a frame with and without
  the keypad at 100 kHz and 400 kHz.
- **Clock on a DS1307, PCF8523 or PCF8563.** For each: with a fresh module and coin
  cell the Clock reads stale; Set from computer matches the time and clears stale;
  cutting power for a minute leaves the time running. DS1307: power from 5 V; on a
  3.3 V board Checks warns and SDA/SCL need pulling up to 3.3 V instead of
  the module's own pull-ups. PCF8523: set 12-hour mode with another library first
  and confirm the Clock still reads the right afternoon hour before it is set here.
- **Environment Sensor on a DHT22 or DHT11, and 7-Segment Display on an HT16K33.**
  DHT22 with a matrix of at least 256 LEDs animating: temperature and humidity
  appear within 5 s of power-up, track a warm breath, the LEDs do not flicker at
  each 2.5 s read, and unplugging DATA drops both to 0 after about 8 s (count
  failed reads if a debug build is to hand). DHT11: the same, reading whole
  degrees 0-50 C. HT16K33: a wired Clock shows four digits, a blinking colon,
  each brightness step 0-15, Enabled off blanks it, and a Power Monitor reading
  shows with its point.

### Displays

- **Auxiliary displays beyond the recorded rows.** The ESP32-2432S028 board profile,
  Now Playing, Fixed Transport and Show Status on the colour TFT, any touch
  interaction, the custom `Display` (LVGL) node and every module/board
  combination not in the display table are unvalidated on hardware.
- **DFRobot DFR0665 ILI9341 + XPT2046 breakout** (`ili9341-xpt2046-touch-320x240`),
  offered for fixed and custom screens. Display, touch and card share the module's
  SPI header with separate chip selects. The row checks geometry, colours, touch
  accuracy and concurrent card and audio use
  ([compile record](../reports/compile/displays.md)).
- **Colour panel on an ST7735 or a GC9A01.** Unit, codegen and local ESP32 compiles
  only; neither has been lit. For each: a Clock lights the panel with correct
  colours (white text, red is red), nothing mirrored, and no stray rows or columns
  of noise at any edge in each of the four rotations. A tint or negative is the
  part's `colorOrder` or `invert`; edge noise is its offsets; a dark or dim panel is
  the init sequence. On the round glass confirm no layout loses a letter or bar end
  to the bezel with `tftPanel.round` set, and that the circle the layouts assume is
  centred. On the ST7735 a Pattern Slideshow shows name, count and the LEDs'
  picture readably, and a name longer than the row scrolls a character at a time
  without tearing or stalling the LEDs. On each, a Screen Design template (Clock on
  both; Minimal Transport on the round glass) shows every widget readably. Record
  the board, FQBN, module and `tftPanel` values.

### Networking and protocols

- **Wi-Fi-dependent firmware beyond the recorded runs.** NTP is validated only on
  the ESP32-S3 + ST7789V row (2026-09-11); board links only in
  the [board-link bench](../reports/bench/network-and-performance-bench.md#board-links-over-esp-now). The software
  clock's long-run drift is unmeasured.
- **Live items on a designed Web Remote page, on an ESP8266:** up to 16 readings in
  normal sketches and Pattern Slideshows. They compile; their cost in frame rate, pauses
  and free memory has not been measured there. Graduating needs that measurement
  ([bench row D-02](../plans/bench-backlog.md)).
- **WIZnet WIZ850io wired Ethernet** (`EthernetModule`): in the normal sketch it
  replaces Wi-Fi for Art-Net receive and NTP through the ESP32 core's W5500 driver.
  Sketches
  [compile on classic ESP32, S2, S3 and C3](../reports/compile/boards-and-links.md#wired-ethernet-firmware-compile-checks),
  including a C3 sharing SPI with a panel (2026-10-08, arduino-cli). The row names
  the six pins and shows link-up, DHCP and static addressing, Art-Net over the
  cable, an NTP sync and recovery after pulling and replugging the cable.
- **DMX Fixture (DMX512 output),** ESP32 family only; compiled for the classic
  ESP32 and ESP32-C3. The row needs the "C25B" MAX485 module on 5 V (DI on the
  assigned TX pin, DE/RE on the enable pin), one real fixture at a known address
  on a terminated cable and a scope or logic analyser confirming the break (about
  100 us), the mark after it and 250 kbaud 8N2 slots. The fixture follows a wired
  channel smoothly, holds its level while a heavy pattern renders, and an unwired
  channel rests at its default. Over the network (Art-Net or sACN, any board with
  Wi-Fi or Ethernet; compiled for the classic ESP32 as `dmx-net`): an Art-Net node
  follows a fixture on its universe by broadcast and with Send to set to the node's
  address, a second node on the same universe stops hearing it once both fixtures
  name the first node, and an sACN receiver does the same. A PC running Wireshark or
  sACNView, or a second ESP32, counts as the node
  ([network DMX bench](../development/testing/dmx-network-bench.md)). Record the
  transceiver part number and wiring, the controller or desk software and version,
  and the universe and channels exercised.
- **DMX / Art-Net input, in every mode.** No hardware pass exists for either
  transport; two separate runs are needed:
  - **Art-Net firmware** (ESP32, ESP8266, and the UNO R4 WiFi through `WiFiS3`,
    which compiles but has not run): a generated sketch joins Wi-Fi, receives a
    universe from a real controller or console software such as QLC+
    ([network DMX bench](../development/testing/dmx-network-bench.md)) and drives
    the matrix. The board appears in the console's node list (ArtPoll reply) with
    hostname, address and universe, and its data indicator follows the stream.
  - **DMX512 firmware** (ESP32 only): a generated sketch reads a real DMX line
    through the transceiver bench part on its assigned pins and an allocator-picked
    UART. The diagram draws the common "C25B" MAX485 module (`max485-rs485-module`)
    on 5 V, its rated supply: TX to DI, the enable GPIO to DE with RE bridged to it,
    and RO to RX through a divider (1 kΩ from RO to RX, 2 kΩ from RX to GND) since
    RO swings to 5 V. The module's 10 k pull-ups also hold DI, RE and DE toward 5 V,
    feeding about 0.17 mA into each ESP32 pin and holding the driver on briefly
    before the firmware takes the enable pin; the HW-14 review should look at both.
    The row uses this exact module and divider with a real DMX512 line from a desk
    at the far end of a cable with R7 fitted, measures RX below 3.6 V, confirms
    every channel of a moving fader and the live indicator dropping on unplug, and
    records the board, FQBN, GPIOs and cable length.
  - **Helper-backed Art-Net preview** is browser + helper only and never touches a
    board, so it graduates with the Art-Net firmware run. It holds exactly one live
    universe.

### Clock: board x time-source capability

`RTCInput`'s `timeSource` picks how firmware seeds its clock. Which boards each
source allows is enforced by `findBoardCompatibilityErrors` in `validateGraph.ts`.

| Time source | Allowed boards | Enforced by validation | Hardware validated |
| --- | --- | --- | --- |
| Compile Time | Every board in the catalogue | No board restriction | **Yes** — ESP32-S3 across OLED and TFT rows above; the 240x320 TFT app-path run is recorded on `2026-09-11` |
| Manual | Every board in the catalogue | No board restriction | **Yes** — ESP32-S3 + ST7789V 240x320, exact seed and live progression, `2026-09-11`; long-duration drift remains unmeasured |
| NTP | ESP32-family with a radio (S3, S2, C3, C6, classic), ESP8266, and Arduino UNO R4 WiFi (experimental) | Yes — blocked on every other board | **Yes** — ESP32-S3 + ST7789V 240x320 on 2.4 GHz Wi-Fi, including loss and automatic recovery, `2026-09-11`; **no** on the UNO R4 WiFi |
| DS3231 | Every board with the standard Arduino `Wire` API and a default I²C bus | No board restriction | **Yes** — classic ESP-32D DevKit v1 (30-pin), Jaycar XC9044 module, `fbuild`, `2026-08-21`: time written via the helper's `/api/rtc/set`, then read back and rendered by Clock Display on the LEDs |

Notes:

- The NTP restriction follows the board's radio (`fqbnHasWifi`): every ESP8266,
  every ESP32 except the H2 and P4, and the Arduino UNO R4 WiFi. NTP and
  Art-Net/sACN/DDP receive on the UNO R4 WiFi are experimental: the sketch joins
  through `WiFiS3` with the same bootstrap and, because that core has no SNTP
  client, the RTC runs its own SNTP exchange over `WiFiUDP`. It compiles on
  arduino-cli core 1.6.0
  ([record](../reports/compile/v1-targeted-pass.md#v1-targeted-compile-pass), 2026-11-12) and
  on fbuild from 2.5.52, and has not been bench-tested. The Web Remote stays
  ESP-only (it needs the core web server) and the W5500 module is refused on the
  R4.
- NTP inside generative-show and SD-player firmware is experimental: it compiles
  (D-03, 2026-10-13, over Wi-Fi and over the WIZ850io) through the normal
  sketch's bootstrap, but no show or player build has synced on hardware (bench
  row HW-13 in the
  [bench backlog](../plans/bench-backlog.md#firmware-and-show-matrix)).
- Art-Net input is gated by the same radio check and shares this open gap, the
  UNO R4 WiFi included.
- Compile Time and Manual need no network and are not blocked on any board. Both
  have live display evidence; neither has a long-duration drift measurement.
- DS3231 is a bench module (Hardware tab, Clocks shelf) that a Clock set to DS3231
  reads at `0x68` on the module's SDA/SCL pins, which start as the board core's
  default pair. It needs no third-party library. Pin labels vary by board and the
  GPIO validator cannot infer board-default aliases, so avoid giving the same
  physical pins a non-I2C role. Other RTC chips are not supported. See
  [RTC clock and schedule](../design/rtc-clock-and-schedule.md).

## Known limitations

Engine and toolchain facts a tester can hit. Work deferred past v1 is in the
[deferred list](../plans/post-v1.md).

- **Windows long paths off.** A default Windows PC has long paths off. fbuild 2.5.55
  could not install the arduino-pico, Teensy or STM32 packages there (Pico W,
  Teensy 4.1 and Black Pill F411 failed at install; FastLED/fbuild#2187). fbuild
  2.5.56, pinned from 1.0.3, fixes it
  ([record](clean-machine-smoke-test.md#long-paths-off)); 1.0.2 and earlier keep
  the limitation. The app has no engine fallback, and `fbuild --fix-win` needs an
  administrator.
- **Boards fbuild cannot build.** These build with arduino-cli even when fbuild is
  the engine, and the build log says so:
  - UNO R4 Minima: a FastLED sketch compiles the core's `WiFiS3` library
    ([runbook §18](../runbooks/fbuild-workarounds.md#18-uno-r4-minima-a-fastled-sketch-compiles-the-cores-wifis3-library)).
  - Any sketch with the Bluetooth Music Player, on every board.
- **XIAO nRF52840 on fbuild.** The link command can pass Windows' length limit when
  the Windows user name is longer than about 26 letters or the sketch adds
  libraries. It stops with `The filename or extension is too long`. Build with
  arduino-cli instead
  ([§19](../runbooks/fbuild-workarounds.md#19-xiao-nrf52840-the-link-command-can-pass-windows-length-limit)).
- **Shows with many patterns.** Checks stops an SD Music Player show that needs more
  memory than the board has. It does not estimate Bluetooth or internet radio
  players, or a Pattern Slideshow; those can fail at the end of the build. Take some
  patterns out.
- **One build at a time.** fbuild shares one project folder, so the helper queues
  builds ([runbook §3](../runbooks/fbuild-workarounds.md#3-the-project-scaffold-is-shared-with-no-concurrency-safety)).
- **Over-limit builds.** When the linker overflows, fbuild prints no size summary,
  so the helper shows its own estimate
  ([§5](../runbooks/fbuild-workarounds.md#5-a-hard-linker-overflow-produces-no-size-summary-at-all)).
  An ESP32 build over its RAM limit is refused on the measured percentage, because
  fbuild reports it as a success
  ([§11](../runbooks/fbuild-workarounds.md#11-a-build-over-the-boards-limits-reports-success)).
- **fbuild daemon restart.** If the daemon refuses to start, the helper retries
  once after 15 seconds and then says plainly that nothing was compiled
  ([§14](../runbooks/fbuild-workarounds.md#14-the-daemon-refuses-to-start-after-the-last-one-exited)).
- **Bundled libraries.** FastLED and the optional libraries are vendored rather
  than fetched through `lib_deps`, because fbuild reads a bare version pin as a
  range ([§1](../runbooks/fbuild-workarounds.md#1-lib_deps-registry-resolution-is-not-implemented)).
- **Saves from before 2026-11-19** that use the old node ids no longer open with
  those nodes ([cleanup record](versioning-and-releases.md#pre-v1-cleanup-record)).

## How to graduate a new supported row

Record all of the following in the same note or PR before promoting a combo:

1. Host OS and version.
2. Browser and version.
3. Board and board core / build engine path.
4. LED chipset, matrix size and physical layout mode.
5. Upload method used.
6. What was verified on hardware.

## Community beta reports

The LED output **Upload...** panel includes an opt-in **Beta hardware coverage**
report. It compares the current target and graph features with the rows above,
asks for Pass/Fail/Not tested observations, shows the complete payload, and only
then offers Copy, JSON download or a pre-filled GitHub report. Nothing is
submitted automatically, and the report excludes ports, project content, code,
media, Wi-Fi details and device identifiers. See
[beta hardware validation](beta-hardware-validation.md) for the tester flow and
maintainer triage rules.
