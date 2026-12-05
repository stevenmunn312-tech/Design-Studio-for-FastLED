# Peripheral bench records

Physical validation of input and audio peripherals and one display bring-up. Support scope belongs to the [support matrix](../../release/beta-support-matrix.md); a compile result is not a bench result.

## Input peripherals

Each record states the exact environment, what was measured and what was observed. A record covers the module and pin that were on the bench, not the node type in general.

### Coverage today

| Node | Module bench-tested | Record |
| --- | --- | --- |
| `LightInput` | Photosensitive LDR module (KS6026 form) | Below |
| `ButtonInput` | — | None |
| `PotInput` | — | None |
| `EncoderInput` | Plain two-phase rotary encoder with push (bare component, no breakout) | Below |
| `MotionInput` | — | None |

Everything without a record is covered by unit, codegen, and backend tests
only. `PotInput` shares `LightInput`'s ADC path and pin-capability rule, so the
GPIO2/ADC1 result below is suggestive for it, but a potentiometer has not been
on the bench and must not be promoted on that resemblance.

### LDR light sensor — 2026-09-02

#### Environment

| Field | Value |
| --- | --- |
| Host OS | Windows 11 Home, build 10.0.26200 |
| Browser | Chrome 152.0.7977.76 (64-bit) |
| Board | Generic ESP32-S3 N16R8, 44-pin dual USB-C |
| Module | Photosensitive LDR analog light-sensor module, KS6026 form (`photosensitive-ldr-module`) |
| Sensor pin | GPIO2 (ADC1_CH1) |
| LED output | WS2812B, LED String 32x1, data on GPIO42 |
| Build engine | `fbuild` 2.5.21 |
| Upload method | USB flash via `esptool` through the helper's normal Upload path |
| Serial route | UART bridge — CH343 (VID `0x1A86`) on COM3, `usbCdcOnBoot: false` |

#### Graph

`Light Sensor.Level` → `Map Range` (In Min 0, In Max 1, Out Min 1, Out Max 0)
→ `Smooth` (response 0.5) → `LED String.Brightness`.

The inversion is the Map Range alone: `LightInput` rises with light, and the
node has no invert property.

#### Observed on hardware

| Condition | Strip |
| --- | --- |
| Sensor covered | Full brightness |
| Normal room light | Mid brightness |
| Direct phone torch | Off |

Passed with `Out Max 0`, so a torch takes the strip fully dark rather than to a
floor.

#### Measured ADC

A standalone probe sketch read the pin with the identical expression
`cppGenerator.ts` emits, `analogRead(2) / 4095.0f`, so the numbers are directly
comparable to what generated firmware sees:

| Condition | raw | level |
| --- | --- | --- |
| Covered | 0–50 | 0.000–0.012 |
| Unlit room, late evening | 87–103 | 0.021–0.025 |
| Normal room light | not recorded | 0.60 |
| Direct torch | 2773–4095 | 0.68–1.00 |

The module reaches both rails, so the default `In 0 → 1` mapping uses close to
the full ADC range and needs no calibration on this bench.

#### What this settles

- GPIO2 is usable as an analog input on the ESP32-S3, confirming the
  `ESP32_S3_ANALOG` range in `src/build/boards/boardGpio.ts` on real silicon. The
  ADC2/Wi-Fi caveat attaches to GPIO11–20 and does not apply here.
- The KS6026 pin order recorded in the part catalogue (`S`, `VCC`, `GND`, left
  to right) matches the physical module.
- `LightInput` codegen, the Map Range and Smooth emitters, and the LED output's
  `brightness` port compose correctly end to end in a normal sketch.

#### Failure signatures worth knowing

**A loose common ground reads exactly like a dead feature.** The first run of
this graph produced a strip stuck at full brightness with no response to light.
The cause was a ground leg not seated in the breadboard; the ADC sat near 0, so
`1 − level` sat near 1. Nothing in the graph, the generated sketch, or Graph
Health was wrong, and none of them could have said so.

The cheap discriminator, on any inverted mapping: a strip stuck at **full**
means the ADC is pinned low (missing ground, unpowered module, signal not
landing on the pin); a strip stuck **dark** means it is saturated (signal shorted
to VCC, or a 5 V-powered module overdriving a 3.3 V ADC). The direction of the
failure names the half of the circuit to look at.

**Do not calibrate from a single unattended capture.** An eight-second probe
capture taken in an unlit room put ambient at level 0.022 and suggested an
`In Max` of 0.03. The real figure under normal room lighting is 0.60 — a 30×
error that would have pegged the strip off in any lit room. Ambient light
varies far more than a short sample suggests; take readings in the conditions
the fixture will actually live in.

**Resolve the serial route from the port, never by assumption.** An ESP32-S3
exposes both a native USB-Serial/JTAG socket and a UART bridge, and `Serial`
reaches exactly one. This bench is on a CH343 bridge, so `usbCdcOnBoot` is
false. `inferSerialRoute` in `src/state/upload/serialRouting.ts` derives this from the
port's USB VID; guessing it wrong yields a blank monitor with nothing actually
broken.

### Rotary encoder pattern selection — 2026-09-08

First `EncoderInput` hardware coverage, and the first record of a physical control reaching a generated show's pattern selection.

#### Environment

| Field | Value |
| --- | --- |
| Host OS | Windows 11 Home, build 10.0.26200 |
| Browser | Chrome 152.0.7977.76 (64-bit) |
| Board | ESP32-S3, COM7 |
| Module | Plain two-phase rotary encoder with push switch — a bare component, not a breakout module |
| Encoder pins | A GPIO8, B GPIO9, switch GPIO21, `pullup` left on |
| Display | ST7789 1.54-inch 240x240 TFT (`st7789-tft-240x240`), Show Status |
| LED output | WS2812B, 16x16 matrix |
| Build engine | `arduino-cli` |
| Upload method | USB flash via `esptool` through the helper's normal Upload path |

`pullup` matters here in a way it would not on a KY-040-style breakout: a bare
encoder brings no pull-ups of its own, so the node's `INPUT_PULLUP` default is
what makes the common-to-ground wiring read at all.

#### Graph

`Pattern Collection` (10 patterns) → `Pattern Slideshow` → `LED Matrix.Frame`,
with `Pattern Slideshow.Display` → `Transport Display` (Show Status), and:

`Encoder.Position` → `Control Map` **Pattern Selection**
`Encoder.Pressed` → `Control Map` **Confirm**
`Control Map.Controls` → **`Pattern Slideshow.Controls`**

The last wire is the whole point. It also has a near-identical wrong
destination — `LED Matrix.Controls` accepts the same `playercontrols` type but
is the blackout and dimming latch, not the engine.

#### Observed on hardware

Turning the encoder changes the running pattern on the LEDs, and the panel
names the pattern it changed to.

#### What this establishes

A Control Map chain addressed to a Pattern Slideshow was once consumed by the browser preview and silently dropped by the show generator, which offered only LED output ids as control destinations, so the encoder worked in the app and did nothing on the device. Fixed in `1608c790`; this is that repair on real hardware.

#### What it does not cover

- **Button and touch-widget selection.** Both travel the same bundle into the
  same `_selUpdate` call, so they are variants of a proven path rather than
  untested ones — but neither has been on a bench.
- **The Confirm assignment.** It is wired, but a slideshow confirms on any
  non-zero step (`steps != 0 || patternConfirm`), so a press with no rotation
  commits a highlight that already equals the active pattern and does nothing
  visible. Confirm needs a Music Player, which has the highlight/active split,
  to be exercised at all.
- **Detent edge cases.** Wrap at both ends of the collection, the ignored first
  reading, and the re-seat threshold were not deliberately exercised.
- **An OLED and a TFT sharing one cursor.** Still open.

## Stereo VU Meter

Current usage is in the [user guide](../../user/stereo-vu-meter.md). This record applies to the exact rig below, not every audio source or board.

### Bench record — 2026-09-02

The first completed physical run.

#### Rig

| | |
|---|---|
| Controller | ESP32-S3 |
| Audio source | SD card + MAX98357A, metered through the decoder tap (no PCM1802 on this rig) |
| Playback volume | 18 of 21 (the default), and 21 during diagnosis |
| Rails | WS2812B, GRB, 32 LEDs per side |
| Data pins | Left GPIO 42, right GPIO 2 |
| Data-in | Bottom on both sides |
| Main output | 16x16 WS2812B matrix, 256 LEDs |
| Supply | 5 V 5 A, cap set to 3000 mA |
| Test material | The ten generated tracks in `tmp/vu-bench/`, plus real music |
| Host | Windows 11 Home (build 10.0.26200), Chrome 152.0.7977.64 |
| Build engine | `fbuild` 2.5.21 |

#### Results

| Test | Result |
|---|---|
| Wiring Test | Left red, right blue, chase from the DIN end, 32 lit, GRB correct |
| Silence | Both rails fully black, no stale peak |
| Left-only / right-only | 21 of 32 on the driven rail, silent rail black |
| Equal stereo / mono file | Both rails 21 of 32, matching |
| Level staircase | 7 / 13 / 21 / 27 / 32, matching the predicted 22 / 42 / 65 / 84 / 100 % |
| Transients | Snap attack, ~280 ms release, peak held then falling smoothly |
| Clipping | Both rails pegged at 32, steady, no wrap |
| All twelve modes | Correct, and no apparent level jump at a mode change |
| Timed cycle / Beat cycle / Shuffle | All three correct; Shuffle repeats its order across a power cycle |
| 15-minute soak | No freeze, no stall, no drift, matrix rendering throughout |
| Concurrency | No flicker on matrix or rails, no audio stutter |
| Interruption | Track skip keeps peaks and mode position; card pull goes black, not frozen |
| Channel swap | Rails swap, preview labels change, preview positions do not |
| Direction flip | Chase runs backwards when the setting contradicts the hardware |
| Power at cap | 2.90-2.92 A measured against a 3000 mA cap - the FastLED model within ~3% |
| Voltage at the far end | 4.82 V, a 0.18 V drop, no injection needed at this length |
| Thermal | Barely warm after ten minutes |

#### Defects the run found

No compile or browser test had found these:

1. The player's decoder tap published raw RMS while every other producer applied the shared gate and reference, so the rails read about four times low (`c43113f3`).
2. A further constant 0.75: ESP32-audioI2S attenuates decoded PCM by `volumetable[vol] / 64` before the tap runs, so the rails followed the volume knob while a microphone or line input did not (`173dcc3d`). The staircase then read true at the default volume.
3. The power-cap field clamped on every keystroke, so a 3000 mA cap could not be typed (`48498cc9`).

#### Status

Complete: the bench matrix passed in full and the combination is a full support row in the [support matrix](../../release/beta-support-matrix.md). Cross-language vector replay was dropped on purpose, since it needs a host C++ harness; the TypeScript golden vectors guard the twelve visualizations against regression.

## XC4630 parallel touch panel: bring-up

Duinotech XC4630 (ILI9341, 8-bit parallel, bare resistive sheet) on an ESP32-S3 N16R8. This snapshot is a session record, not a verification of the current implementation. Check the [bench backlog](../../plans/bench-backlog.md) and the [support matrix](../../release/beta-support-matrix.md) for current status.

### Where it stands

- **LEDs: working.** 60 WS2812B on GPIO 1, driven by the real generated sketch.
- **Panel: still dark.** Never displayed anything, from any build.
- **Touch: unjudged.** `_resPoint` is emitted and the LVGL input device
  registers, but nothing can be assessed until the panel draws.

### Fixed along the way

None on its own made the board work; they were stacked.

| Fault | Commit |
| --- | --- |
| Screen designs had no parallel transport at all | `03cfa589` |
| `SPI.begin` on invented SCK/MOSI — GPIO23 does not exist on an S3 | `03cfa589` |
| XPT2046 pins claimed for a panel with no digitiser; `pinMode(23)` aborted in `setup()` | `9a83f3cf` |
| Touch controls started at 0 in firmware, so a slider-driven brightness read zero | `48afcb92` |
| ILI9341 sent the ST7789 power-on sequence | `00e5fb81` |

The last three share a cause: the screen-design driver was written as a near-copy of the fixed-layout driver and drifted, so rules the older one had stated for years were absent from it. Prefer collapsing that duplication over fixing the same thing twice.

### Next step

Instrument the real sketch rather than infer. `backend/sketches/fastled_pattern/`
holds exactly what was last compiled; insert `Serial.begin(115200)` plus a
marker per top-level statement of `setup()`, flash, and read the last marker.

Flash a diagnostic directly with the helper, bypassing the app:

```
POST http://localhost:8008/api/upload
{ "ino": "...", "fqbn": "esp32:esp32:esp32s3:PSRAM=opi,CDCOnBoot=cdc,FlashSize=16M",
  "port": "COM7", "flashMb": 16 }
```

`CDCOnBoot=cdc` is **required** for serial to reach the USB-C socket — see below.
Note the helper compiles every upload from one reused directory, so flashing a
diagnostic overwrites the generated sketch on disk; regenerate it with one
Upload from the app before instrumenting.

### Hardware facts worth keeping

- A panicking S3 re-enumerates, so its port fails to open with Windows error 31.
  A *hung* S3 keeps the USB-Serial/JTAG peripheral up: the port opens and stays
  silent. The two are distinguishable from the host, without a debugger.
- `esp32:esp32:esp32s3` FQBN options that matter here: `PSRAM=opi`,
  `CDCOnBoot=cdc`, `FlashSize=16M`.
