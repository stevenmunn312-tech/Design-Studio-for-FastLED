# Shipping v1.1.0

v1.0.0 and v1.0.1 were tagged on 2026-11-22, v1.0.2 on 2026-11-26 and v1.0.3 on
2026-11-28, and none was published; v1.0.4 (2026-11-28) replaces them. Only the steps that ship v1.0.4 are here; tick a step when its outcome is recorded where it belongs, and empty
this file when they are done.

- **Bench and community testing** is in the
  [bench backlog](docs/plans/bench-backlog.md).
- **Work deferred until after v1** is in the
  [post-v1 list](docs/plans/post-v1.md).
- **Completed release work** is recorded in the
  [changelog](CHANGELOG.md), the
  [support matrix](docs/release/beta-support-matrix.md), the
  [smoke tests](docs/release/clean-machine-smoke-test.md) and Git history.

## v1.0.5: parts library on, bigger hardware shelf

Agreed with Steve on 2026-11-29. 1.0.4 stays as released. 1.0.5 ships in
about a week (target 2026-12-06) with the online parts library switched on
and the most commonly used missing hardware added. 1.0.0 to 1.0.4 cannot
download parts ([parts publishing](docs/release/parts-publishing.md)). The
list comes from a docs-based survey (WLED, FastLED, Adafruit, SparkFun,
QuinLED), not from sales data. Every addition ships experimental until its
bench row passes.

- [x] Parts host and signing keys: R2 bucket, two trusted keys, empty signed
  index (`3ff6c7d4f`).
- [x] `parts.designstudioforfastled.com` connected (TLS 1.2 minimum); the live
  index serves `Access-Control-Allow-Origin: *`, and the app's parts client
  loads and verifies it (0 parts, 58 categories), 2026-11-29.

**A. LED products and a level shifter (data and render, no code expected)**

- [x] SK6812 RGBW 5 V strip, 60 LEDs/m.
- [x] WS2812B strips at 30 and 144 LEDs/m.
- [x] WS2812B flexible matrices, 8x32 and 8x8.
- [x] Adafruit NeoPixel Stick (8).
- [x] Adafruit NeoPixel Jewel (7): an `ledOutput` block may now carry fixed
  `positions`, stamped as a locked positioned string (centre pixel, then the
  ring clockwise from the right-hand pixel).
- [x] SN74HCT245 level shifter. The level-shifter block gained optional
  `tieHighPads` and `tieLowPads` (DIR high, A5-A8 grounded).
- [x] A chip carrying fewer than four outputs left its spare channel inputs
  floating (74AHCT125 and 74HCT245 alike); the sheet and connection list now
  ground each spare input and any /OE no used channel shares.

**B. Exact board profiles (the render already exists; pin map from the maker's
documents)**

- [x] Arduino Uno R3, Arduino Nano, Arduino Mega 2560.
- [x] Espressif ESP32-DevKitC V4.
- [x] Raspberry Pi Pico, Teensy 4.0, Seeed XIAO ESP32-C3.
- [x] NodeMCU v2 (ESP8266), Adafruit Feather ESP32-S3.
- [x] Rebuild the Mega 2560 and Feather ESP32-S3 models with their real header
  layouts, then measure them into the Build Diagram (2026-11-30: Arduino's
  A000067 dimension drawings and Adafruit's Feather specification; every pad
  projected from the model and checked against its hole).
- [x] Remake the NeoPixel Stick and Jewel models from published dimensions and
  photographs (2026-11-30: measured by pixel from Adafruit's straight-on product
  photographs 1426-06 and 2226-07; the Jewel now sits as Adafruit pictures it,
  mounting holes top and bottom).
- [ ] Bench-check the NeoPixel Jewel's ring order: only "centre pixel first" is
  published. The stamped layout runs the ring clockwise from the right-hand
  pixel; light one pixel at a time and correct `positions` if it differs.

**C. Code work**

- [x] 12 V LEDs: a 12 V LED rail in the Build Diagram and power plan, then the
  WS2815 strip, a WS2811 12 V strip and WS2811 12 mm bullet strings
  (experimental; [support matrix](docs/release/beta-support-matrix.md)).
- [x] Mean Well LRS-350-5 and LRS-350-12 as catalogue supplies; a
  `PowerSupply` that names no part is still the user's own figures.

**D. Added on 2026-11-30 and 2026-12-01 (Steve)**

- [x] Board render audit: QT Py SAMD21, XIAO nRF52840 and Arduino Zero
  pictures corrected; a fourth render gate checks each rail's direction.
- [x] Protected power switch: MikroE eFuse 5 Click on `PowerSwitchOutput`;
  two fixtures compile.
- [x] Switched supply banks: an AC side in the power plan, the Carlo Gavazzi
  RAM1A23D25 SSR and the Finder 22.44 contactor; the fixture compiles. Mains
  is labelled, never routed (Steve, 2026-12-01); the LRS-350 supplies follow
  the same rule. The HW-14 electrical review is open.
- [x] First online library part published (`hub75-panel-64x32-p4`) and
  downloaded in a desktop build of `main` (Steve, 2026-11-30). Library parts
  show in their shelf categories.
- [x] Start-up waits for an app update instead of reloading mid-edit. Not yet
  seen in a running app: it shows on the first launch after the update that
  follows 1.0.5.

Out of scope for 1.0.5: APA102/SK9822 clocked strips, analog microphones
(FastLED audio needs I2S), MSGEQ7, WIZmote, prebuilt WLED controllers.

**Release**

- [x] Changelog, support matrix rows, README module count, version 1.0.5.
- [x] First build of `v1.0.5` at `1a6d6b3f7` (2026-12-01): packages (run
  46437344032), WACK and the Store-package smoke test all passed, and the
  pre-release compile matrix passed 77 of 77 on GitHub (run 46441092923,
  Steve's request). Never published. The smoke test showed a new project
  building for the classic ESP32 with an ESP32-S3 plugged in, so the tag was
  moved to take the wrong-board check (Steve, 2026-12-01).
- [x] Wrong-board check: Upload asks an Espressif board what chip it is
  before building (`/api/serial/chip`); answered ESP32-S3 in 1.6 s on Steve's
  board. The matrix result stands: no firmware generation changed.
- [x] Rebuilt from the moved `v1.0.5` tag (`da96529a7`): run 46461951889,
  all four platforms, checksum-verified to `artifacts/release-1.0.5`. WACK on
  the new MSIX: pass (Steve, 2026-12-01); SHA-256 `51af2b11…f7927d32`.
- [x] Smoke test of the rebuilt Store package on a new account, long paths
  off: pass (Steve, 2026-12-01). The wrong board was caught and named, and
  after choosing the ESP32-S3 the upload succeeded.
- [x] GitHub release published as the latest, 2026-12-01, with the Windows,
  Linux and both macOS archives and `SHA256SUMS.txt`
  ([v1.0.5](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/releases/tag/v1.0.5)).
- [x] Website offers 1.0.5 (community-site `ec35b6e`, deployed 2026-12-01);
  the live page links the four 1.0.5 archives.
- [x] Microsoft Store: 1.0.5 is not submitted (Steve, 2026-12-05). It cannot
  use most of the online library or the fixes since, and the next release
  replaces it soon. The Store keeps 1.0.4 and moves straight to the next
  tagged release ([Microsoft Store](docs/release/microsoft-store.md#submit)).

## v1.1.0: part types the library could not reach

Found 2026-12-01 while planning a library batch, and released as 1.1.0 on
Steve's request of 2026-12-05 ("make the releases on github"). The plan is in
[library widening release](docs/plans/library-widening-release.md).

- [x] `PotInput` and `ButtonBank` are part types
  (`src/build/parts/partTypes.ts`), with `potentiometer` and `button` blocks.
  A node names one part; one that names none is the generic module as before.
  Pots and buttons can be published from the next release on. No bundled
  manifest yet: the two generic modules keep their hard-coded picture until
  they have importer-produced assets.
- [x] Every hardware node type is checked against `PART_TYPES`
  (`partTypeCoverage.test.ts`). `TouchInput` names no part by design: its chip
  and pins belong to the display part.
- [x] 128x32 OLED: the display golden sweep pictures 128x32 glass
  (`OLED_MODULE_GLASS` in `displaySurfaceCases.ts`). It found the Clock
  dropping its synced line there; the line now takes the rule's row. The
  0.91-inch SSD1306 was published with the 2026-12-03 batch on 2026-12-05.
- [x] Choosing a part applies its default I2C address
  (`src/build/parts/partI2cAddress.ts`): from the shelf, and when the part is
  changed on the node unless the address was moved by hand to one the new part
  also takes. Releases up to 1.0.5 do not, so such a part is stamped manifest
  format 2 ([manifest formats](docs/release/parts-publishing.md#manifest-formats)).
  The GY-BME280 was published on 2026-12-05; 1.0.5 reports it as needing a
  newer app.
- [x] A Trig/Echo distance sensor gets the Echo divider only when its
  `echoVolts` is above 3.6 (`distanceEchoNeedsDivider`). Also format 2.
  SparkFun's 3.3 V HC-SR04 (SEN-24049) was published on 2026-12-05.
- [x] Build Diagram and preview check of the new library parts through the
  Hardware shelf on the dev preview, no compiles (2026-12-05): a 24 V COB strip
  on an LRS-150-24 with an LM2596, a three-row button bank, a panel and a slide
  pot, and buttons on an MCP23017 and a PCF8574. It found and fixed one switch
  drawn for every Button row, overprinted supply and ground symbols, the level
  shifter's pin labels, and a downloaded part lost to the shelf search.
- [x] Changelog, version 1.1.0.
- [x] Fixed after the first upload, before anyone used it (Steve, 2026-12-05):
  an I/O expansion tab so every online part has a shelf tab before and after
  download, a card for downloaded plain strips, a shown reason for a search
  match on hidden text, and uninstall after a part's nodes are deleted. The
  RGBW White only mode joined the same release.
- [x] Tag `v1.1.0` moved to 6317102a7 (first at 1014e3061, Steve's call to
  ship the fix as 1.1.0); Desktop Packages run 47470553226 rebuilt the four
  archives and the MSIX (SHA-256 `c9c8215a…ad05f1435`). WACK passed
  (2026-12-05); its optional Blocked executables check flags the
  process-launch APIs the helper and its tools need, as before.
- [x] GitHub release
  [v1.1.0](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/releases/tag/v1.1.0),
  marked latest, assets and `SHA256SUMS.txt` replaced with the rebuild.
- [x] Website offers 1.1.0 (2026-12-05). Its Windows download is the portable
  zip until `STORE_VERSION` in the site's `src/lib/app-release.ts` matches.
- [x] Steve's Store test on the first package passed (2026-12-05). He chose
  not to repeat it on the rebuild.
- [x] Store submission 3 sent for certification (2026-12-05), with the 1.1.0
  "What's new" text. Chrome kept Submit for certification disabled; Edge
  submitted it.
- [ ] Certification passes, then Steve clicks **Publish now** (manual publish
  is set).
- [ ] Once the Store serves 1.1.0: set `STORE_VERSION` to `"1.1.0"` in the
  site's `src/lib/app-release.ts` and redeploy.
- Not run for 1.1.0 by the release session: any compile (Steve, 2026-12-05:
  "no compiles"). The White only change was compile-checked on
  arduino:avr:uno by its own session.

## Halted 2026-11-23: release blocker

**Do not submit or publish anything.** With Windows long-path support off
(the Windows default), fbuild 2.5.52 cannot install the ESP32 toolchain or
Arduino framework, so the app's default engine cannot build any ESP32 sketch.
Seen on a new standard account with `LongPathsEnabled = 0` running Store
package 1.0.1; it affects the Store package and the portable ZIP alike. Every
earlier passing run used this PC with long paths on machine-wide, so none of
them covered this. The cause, the measurements and the test conditions are in
the [long-paths blocker](docs/release/long-paths-blocker.md) handoff.

- Cause: fbuild's fallback accepts paths up to 247 characters, and the ESP32
  packages need 245 to 290 below the cache root. No cache folder can work.
- Reported upstream on 2026-11-23 as FastLED/fbuild#2156. FastLED/fbuild#2159
  (a repair prompt at start-up) does not cover it: the app runs fbuild without
  a terminal, and a standard user cannot approve the prompt.
- arduino-cli installs and builds the ESP32-S3 under the same conditions
  (Steve's test, 2026-11-23). Other ESP32 boards are untested.
- Decision, 2026-11-23: wait for the fbuild fix. If it does not come, the
  fallback is to have the app use arduino-cli for ESP32 boards when long paths
  are off.

- [x] A fixed fbuild is released: move the pin and rerun the minimal project in
  `tmp/fbuild-longpath-repro`. fbuild 2.5.55 (FastLED/fbuild#2175) pinned on
  2026-11-26; the repro passed with long paths off
  ([retest](docs/release/long-paths-blocker.md#retest-on-fbuild-2555)).
- [x] In the packaged app, 2.5.55 compiled but could not start the bundled
  esptool ("Access is denied"). Fixed 2026-11-26: the helper hands fbuild a
  copy in the build folder
  ([details](docs/release/long-paths-blocker.md#the-packaged-app-could-not-run-esptool-found-and-fixed-2026-11-26)).
- [x] Store-identity layout built locally from `main` (`8df5772c`), on
  `storetest-longname` with long paths off: build and upload to the ESP32-S3
  passed, 2026-11-26. It did not cover a first download or the package that
  ships ([what it covered](docs/release/long-paths-blocker.md#the-packaged-app-could-not-run-esptool-found-and-fixed-2026-11-26)).
- [x] Decide what ships: a new version, 1.0.2, from `main` (Steve,
  2026-11-26). The `v1.0.1` tag stays as it is.
- [x] The Store smoke test under Publish below, on the 1.0.3 package, on an
  account that has never run fbuild, through first download and upload.
  Passed 2026-11-28 with one retry: the first ESP32 download failed
  ([result](docs/release/clean-machine-smoke-test.md#results)).

State: 1.0.4 is published on the Microsoft Store and as a GitHub release
(2026-11-28); the 1.0.0 dry run was never published. Tags `v1.0.0`, `v1.0.1` and `v1.0.2` exist, all superseded by
`v1.0.4` (as is `v1.0.3`). Their private draft releases and the website preview page, which
were only for sharing builds with Zach, were deleted on 2026-11-28.

## Pre-release firmware review (2026-11-26)

A desk review of the generated firmware for every hardware item, by three
reviewers, with no hardware and 11 local compiles. Nothing below is fixed yet:
tick an item when you have decided it (fix for v1.0.3, defer to
[post-v1](docs/plans/post-v1.md), or reject). Each item says how far it was
proved: **compiled** (a local build shows it), **emitted** (seen in a finished
sketch), or **bench** (needs hardware to settle). Time figures are estimates;
byte figures were measured. Reviewer notes and sketches are in the local,
gitignored `tmp/firmware-review/`.

### Builds fail or the part cannot work

Ten of these were fixed on 2026-11-26 ([changelog](CHANGELOG.md)); a ticked
item keeps its original description. What the fixes changed that you will
notice:

- An SPI OLED or MAX7219 on the same clock and data pins as a colour panel,
  SD card or Ethernet module is now a pin conflict, not a silent dark part.
  The firmware still bit-bangs these parts; driving them through the SPI
  host instead is the alternative, and needs a bench.
- A power-limited build runs dimmer at the limit than before: the limiter
  now counts a 5 V LED at 300 mW (it was 210) and a 12 V WS2811 pixel at
  720 mW, the figures the Build Diagram sizes from.
- Live Stream to an AVR board runs at 1,000,000 baud. Whether an UNO keeps
  up while it sends LEDs is still unproven.
- None of the ten was run on hardware.

Three more were done later the same day, on your say-so and with no bench
(you were away): the encoder, IR on AVR and the clock-sync follower. They
compile; none has run on a board, so each needs one bench check before it
is called fixed. The animation clock is left as it is, your decision.

- [x] Fixed 2026-11-26, with the IR item below: both rebuilt clean on the Uno
  and RP2040 ([changelog](CHANGELOG.md)). An I2C OLED in a show had the same
  fault and is fixed with it; that case and the SAMD case were not compiled.
  **I2C sensors in shows and players, every non-ESP board** (compiled).
  The control graph emits `Wire.begin(sda, scl)` on all boards
  (`controlInputCpp.ts:155,164,173`, `motionVectorCpp.ts:47`,
  `touchPadCpp.ts:68`, `distanceSensorCpp.ts:53`). RP2040 fails with
  `no matching function for call to 'TwoWire::begin(int, int)'`; AVR, Teensy
  and Renesas have no such overload either; on Adafruit SAMD it compiles as
  `begin(address, generalCall)` and makes the board an I2C slave. Validation
  passes all of them. The normal sketch is right (`cppGenerator.ts:840-844`).
- [x] **IR on UNO, Nano and Nano Every** (compiled). The IR learner uses
  `Serial.printf` (`irLearnSketch.ts:41`), which AVR lacks, so keys cannot be
  mapped on those boards at all. Encoder Debug fails the same way
  (`controlInputCpp.ts:133`).
- [x] **SH1106 SPI OLED and MAX7219 on a shared SPI bus** (emitted, bench).
  Both bit-bang with `digitalWrite` on SCK/MOSI pins the hardware SPI host
  owns once a TFT or card starts it; ESP32 core 3.3.12 refuses that write
  silently, so the part stays dark. `busTopology.ts:114-158` allows the
  sharing and `part-families.ino` builds it.
- [x] **Pot, joystick and LDR on ESP32-S2** (emitted). The S2 ADC returns 13
  bits and the sketch divides by 4095 (`helpers/analogReadCpp.ts:14-15`): a
  pot is full at half travel. Fix: `analogReadResolution(12)`.
- [x] **Live Stream on UNO, Nano and Mega** (arithmetic). 921600 baud lands at
  1,000,000 on a 16 MHz AVR, 8.5 % off (`streamReceiverGenerator.ts:76,131`).
- [x] **Power limit on 12 V strips** (emitted). `setMaxPowerInVoltsAndMilliamps`
  runs on FastLED's 5 V WS2812 model, so the cap passes about 3.3 times the
  set current on WS2811 and 1.4 times on WS2815 and at 5 V, against the
  app's own `build/power/ledDraw.ts`. No generator emits `setPowerModel`.
- [x] **Stereo VU with a second LED output** (emitted). The VU rails miss the
  Board's master brightness and run about twice as bright in a normal
  sketch (`cppGenerator.ts`). The show sketch already folded it in; the
  review was wrong about `showGenerator.ts`. A HUB75 panel with VU rails had
  the same gap in the normal sketch and is fixed with it.
- [x] **Wi-Fi hostname on ESP32 core 3** (emitted, core source). Set after
  `WiFi.mode`, so the router never sees it (`networkCpp.ts:150-158`).
- [x] **Rotary encoder** (emitted, bench for how much). Sampled once a frame,
  so brisk turns and slow frames dropped detents. The decode is now a
  function the frame wait polls about once a millisecond. Bench: turn it
  fast and count. Not covered: an encoder wired straight to a Music Player
  control (`ControlEncoder` in the player sketch) is still read once a frame.
- [x] **IR receive on AVR** (FastLED source, bench). `FastLED.show()` and the
  dither refreshes held interrupts off for most of each frame. With an IR
  receiver on an AVR board the frame is now sent only while the receiver is
  idle, and the wait sends nothing. Costs: no temporal dithering there, and
  a frame is skipped while a key is held. A long strip still blinds the
  receiver for the length of its send (about 30 microseconds an LED).
  Bench: an UNO, a remote, 64 LEDs.
- [x] **Animation clock on long runs** (arithmetic). `float t = millis()/1000.0f`
  was coarser than a frame after about 1.5 days. The clock now wraps every
  2^23 ms (`ANIM_WRAP_MS`); see
  [firmware generation](docs/development/patterns/firmware-generation.md#the-animation-clock-wraps).
- [x] **SD Video** (emitted, bench). The card mounts before the other chip
  selects on its bus are high, and never retries (`nodes/shapes/codegen.ts:99`).
- [x] **Touch calibration on ILI9341** (emitted, bench). The sketch skips the
  controller init stream (`touchCalibrationSketch.ts:153`).
- [x] **Clock sync follower** (emitted, experimental). Stepped its clock on
  every datagram with Wi-Fi sleep on. A Wi-Fi follower now keeps its radio
  awake, takes the best offset of each four-second window, and closes on it
  a millisecond a pass; a gap past half a second is taken at once. Bench:
  two boards, one show.
- [ ] Not settled without a bench: SD player audio dropouts beside TFT
  repaints; microphone adapters on RP2040, SAMD51 and STM32 blocking 11.6 ms a
  read; PCM1802 sample alignment (it compiles on the S3); DS18B20 slot timing
  on core 3; joystick centre bias on classic ESP32.

### Speed, size and memory

Four were done on 2026-11-26 ([changelog](CHANGELOG.md)); the byte figures
below them are compiled, the time figures are still estimates and no frame
rate was measured. Two more followed later that day: the I2C speed and the
microphone detectors. TFT and LVGL bulk SPI followed on 2026-12-05, benched
on the CYD for the fixed layout, and the smaller items the same day.

- [x] **Output gamma as a baked table.** Default gamma 2.2 ran a fixed-point
  `pow` three times per LED per frame. Now a 256-byte table built at
  generation from the bytes the preview reads. Compiled on the Uno: flash
  9,890 to 8,382 bytes, RAM unchanged. Estimated time saved: 17 ms a frame
  for 30 LEDs on the Uno, 5 to 9 ms for 16x16 on ESP8266.
- [x] **Segment and OLED drivers per transport.** A TM1637 sketch carried the
  MAX7219 driver and an SPI OLED carried `Wire` and the I2C arms. Now each
  is emitted for the parts in the sketch. Compiled on the S3: an SPI-only
  OLED went from 364,099 to 335,579 bytes of flash and lost 1,392 of RAM.
  Controller arms inside the OLED driver (SH1106 against SSD1306) still
  ship together; they are a few bytes.
- [x] **I2C at 400 kHz.** No sketch called `Wire.setClock`. The Board has an
  I2C speed setting, 400 kHz by default and 100 kHz for long wires; every
  existing project moves to 400 kHz on its next build. Estimated: an I2C
  OLED flush drops from about 110 ms to about 30, and each sensor read by
  0.7 to 1.1 ms. Not done: the OLED still resends every page each second.
- [x] **TFT text and LVGL flush in bulk SPI.** Done 2026-12-05, after Steve
  asked for it. A text field is one window and its whole cell in
  `_tftWriteBytes` blocks, fills are blocks, and the LVGL flush reorders its
  band in place and sends one block; an SPI screen design no longer carries
  the parallel arm. Host test and goldens show the same pixels. The CYD ran
  cyd-run1 at 60 fps and the text read cleanly, but some text flickered: every
  repaint erased a field and then drew it. Fixed the same day by painting each
  field in one pass; Steve saw no flicker on the CYD at 636be719a (60 fps,
  longest loop 12.2 ms, [bench notes](docs/development/testing/display-budget-bench.md)).
  A screen design drew correctly on the CYD at 4931c0efb and ran at 60 fps.
  Touch latency on the new flush is not measured yet.
- [x] `TftPanel::scratch` was unused: 64 bytes of RAM a panel, removed.
- [x] **Microphone detectors on demand.** Beat, bass, mid, treble and BPM were
  always registered and polled, so FastLED ran analysers nothing read. A
  pass over the pruned sketch now drops each detector whose values survive
  only as bare calls. What it saves a frame was not measured.
- [x] BME280 was read every frame against a 1 s standby; now once a second,
  and a missing sensor is retried at that rate.
- [x] **The smaller items.** Deferred on 2026-11-26, done 2026-12-05 after
  you asked for them ([changelog](CHANGELOG.md)):
  - PCA9685: a channel moving on in the direction of its last write is
    written at once; one turning back waits until it is over 16 counts away
    or has held 100 ms, so a knob's flicker stops rewriting the chip. Host
    test only; not on a bench.
  - Half-resolution upscale: the integer form is identical on even panel
    sides but not on odd ones, where it rounds a level-and-a-half value up
    and the float rounds it down. Even panels now upscale in integer
    quarters; odd panels keep float. Proof in
    `renderScaleUpscaleNative.test.ts`.
  - A show's or player's pattern draws its last node straight into `leds`:
    no copy per pattern per frame, and in most shows one pooled frame
    buffer less (3 x NUM_LEDS bytes, 768 at 16x16). Compiled; not run on a
    bench.
  - The INA219 and INA226 drivers read through one `_inaRead`.

### Code the sketch cannot reach

All three were done on 2026-11-26 ([changelog](CHANGELOG.md)), and tracing
the first turned up a fault the review had filed as dead text:

- [x] **Wired Ethernet on the ESP32-C3 and C6 could not start** (core source,
  bench). The sketch chose the module's SPI host with `#if defined(HSPI)`,
  and ESP32 core 3 defines `HSPI` on every chip, so the C3 and C6 asked for a
  second host they do not have (`SPI bus index 1 is out of range`). The host
  is now chosen by chip. It compiles on the C3; no W5500 was on a bench.
- [x] `boardCppFacts` now knows `CONFIG_IDF_TARGET_*`, `ARDUINO_ARCH_*` and
  `TEENSYDUINO`, so an arm for another chip folds out of a sketch whose
  Board names the chip: one UART declaration, one pin mode, one SPI host.
  The SD player still knows only that it is an ESP32.
- [x] The touch calibration sketch is pruned (`_tftPaint`, `_tftField` and
  `_tftFit` gone); the wiring diagnostic paces with the shared `_paceFrame`.
- [x] `// Board — not yet supported in code gen` is gone from the loop; an
  unknown node type is still flagged. `firmware-generation.md` now says the
  fixed layouts draw the 5x8 font.

### Compile coverage

- [x] Ran on 2026-12-01 against `v1.0.5`, on GitHub: run 46441092923, 77 of
  77 pass. Run the pre-release matrix once the fixes above are in, after your
  go-ahead: `python scripts/compile-fixtures/compile-matrix.py --preset prerelease`
  (77 builds, 72 on arduino-cli and 5 on fbuild; the legs and what each
  proves are in `scripts/compile-fixtures/prerelease-legs.json`). fbuild
  2.5.56 with FastLED/fbuild#2188 is pinned since 2026-11-28, and the
  RP2040, Teensy and STM32 pattern legs on fbuild are in the preset.
- [x] Legs nothing built before: ten sketches from
  `scripts/compile-fixtures/review-gaps.ts` (a chipset sweep on three boards,
  the stream receiver on three, HUB75 on the S3, PCM1802 line-in, the SD pin
  probe, a show with an I2C sensor on a Pico W), plus `ir/learn` and
  `ir/normal-uno` on AVR. All are in the matrix and the preset. Each was
  built once on 2026-11-26 the way the app builds it
  (`scripts/compile-fixtures/app-build.py`: fbuild 2.5.55, long paths off):
  nine passed. The Pico W show failed at fbuild's package install, the known
  long-path fault, and the same sketch built on arduino-cli (344,984 bytes).
- [x] The app ended that Pico W failure with "The sketch didn't compile". It
  did not get as far as the sketch: fbuild could not install the board
  package. The helper now says so and points at the arduino-cli engine.
- [x] The five areas the first pass left out were reviewed on 2026-11-26
  (desk review, one reviewer). Its findings are the next list.

### Second review pass (2026-11-26)

Standalone displays, board-link waiting screens, the Stereo VU meter, the
Bluetooth and radio players, and the provisioner. Most were fixed the same
day; a ticked item says what was done. None ran on hardware. Reviewer sketches are in the local
`tmp/firmware-review/extra/`.

- [x] **Live Stream receiver and wiring test with a display, on UNO R4, SAMD
  and Nano Every** (compiled). Both sketches skipped `withQualifiedMinMax`,
  so a bare `max(` reached cores where it is ambiguous. The receiver with an
  OLED failed on the UNO R4 WiFi (`call of overloaded 'max(int, int)' is
  ambiguous`). Fixed 2026-11-26 in both sketches; the fixture
  `review-gaps/stream-receiver-r4-oled` holds it.
- [x] **The Setup Wizard's wiring test read the whole project, not the board
  being set up** (emitted, multi-board). It started another board's OLED on
  this board's pins. It now uses the active board's partition, as the deploy
  popup does.
- [x] **Stereo VU shuffle order differed between preview and board**
  (emitted). The preview seeded it from the node id and its audio source,
  the firmware from the id alone. Both now use the id. Shuffle is the default
  policy, so a saved project's preview order changes to match its board.
- [x] **VU rails and Loudness led the music by about 186 ms on the SD and
  radio players** (emitted). Each block's level now waits in the ring with
  the block and is published when it reaches the speaker, as bass, mids,
  treble and beat already were. Bench: watch the rails against a kick drum.
- [x] **Internet Radio: Play/Pause could freeze the LEDs while a station
  connects** (library source). The button now asks the radio task, as a
  station change does. Bench: press Pause while a dead station is connecting.
- [x] **Live Stream receiver beside an OLED or TFT** (bench). With a display
  the receiver asks for a 4096-byte serial buffer on ESP boards. Whether a
  frame still corrupts on a bench is not known.
- [x] Standalone sketches go through the pruning passes (`finishCpp`); a
  `#define` the wiring test never read is gone with them.
- [x] Board-link waiting screen: no second full-screen fill at boot, and a
  lost link says "CHECK SENDER BOARD". Left: the fill on each link change,
  and touch buttons that stay live under "WAITING".
- [x] Stereo VU: a Manual fixture carried all twelve modes, both history
  arrays and the shuffle table (8 bytes of RAM a LED). The renderer now
  carries only what its fixtures reach, and the history steps at exactly 30
  a second, as the preview does (`stereoVuNeeds`, fixtures `vu-manual` and
  `vu-mixed`).
- [x] The provisioner sketch was dead source: removed, with its tests, and
  the helper's comment now names the receiver in the player sketch.
- [x] Legs added (`review-gaps`): the stream receiver and the wiring test
  with an OLED, a segment module and a TFT, the wiring test with VU rails,
  Stereo VU in a normal sketch and in a show, the Bluetooth player and the
  Internet Radio player. Still unbuilt: clocked VU rails, and a board-link
  segment or SPI-TFT waiting screen.

## Publish

v1.0.4 is the release: 1.0.3 plus a retry when a first ESP32 package download
breaks off (every first download on Steve's PC needed one by hand) and a
`desktop.log` that survives a relaunch. 1.0.3 is `main` on 2026-11-28, with
fbuild 2.5.56 and the esptool fix, so a Store install builds every supported
family with long paths off, plus everything on `main` since 1.0.2 (the Debug
node, runtime audio source switching and the firmware review fixes, most not
yet run on a board). The 1.0.0 to 1.0.3 tags are superseded.

- [x] Pico W, Teensy and STM32 boards: fbuild 2.5.55 cannot build them with
  long paths off
  ([record](docs/release/long-paths-blocker.md#other-board-families-on-fbuild-2555-2026-11-26)),
  reported on 2026-11-26 as FastLED/fbuild#2187. Fixed in fbuild 2.5.56
  (FastLED/fbuild#2188), pinned on 2026-11-28. With long paths off and an
  empty package cache, the three blank sketches and one pattern sketch per
  family built from a shell
  ([retest](docs/release/long-paths-blocker.md#retest-on-fbuild-2556-2026-11-28)).
- [x] Decide how the fix ships: a new version, 1.0.3, from `main` (Steve,
  2026-11-28). The `v1.0.2` tag stays as it is.
- [x] Build the v1.0.3 packages with the Desktop Packages workflow on GitHub
  (Steve's go-ahead, 2026-11-28; no draft release). Run 46099584414 on the
  tag built Windows (with the MSIX), macOS Apple Silicon and Linux; macOS
  Intel failed in the smoke's cleanup (fixed in `92dd0f7e`) and was rebuilt
  from `main` in run 46101612183, which differs from the tag only in that
  smoke step.
- [x] Test the v1.0.3 Store package the way a real user meets it: Windows
  long paths **off**, a new account with a long username that has never run
  fbuild, first build and upload
  ([clean-machine smoke test](docs/release/clean-machine-smoke-test.md)).
  Pass on 2026-11-28 (`storetest-v103-long`, ESP32-S3), after pressing
  Upload a second time when the first ESP32 package download failed.
- [x] Run WACK on the v1.0.3 MSIX. PASS on 2026-11-28 (kit 10.0.26100.8249,
  app 1.0.3.0): 23 tests passed, only the optional Blocked executables
  failing, as expected; SHA-256 `843909ee…78fe6995`, from run 46099584414.
  Report `artifacts/wack-report-1.0.3.xml`.
- [x] Decide what follows the 1.0.3 smoke test: fix the first-download
  failure and ship 1.0.4 (Steve, 2026-11-28). fbuild 2.5.56 fetches the
  per-chip ESP32 toolchain slice in one read with no retry; the helper now
  runs the build up to twice more when a download broke off. Upstream report
  drafted, unposted: `tmp/fbuild-main/drafts/chip-slice-download-not-retried.md`.
- [x] Build the v1.0.4 packages with the Desktop Packages workflow on GitHub
  (all four platforms, no draft release): run 46112683994 on the `v1.0.4`
  tag (`c42fd337`), all passed; downloaded and checksum-verified to
  `artifacts/release-1.0.4`.
- [x] Run WACK on the v1.0.4 MSIX. PASS on 2026-11-28 (kit 10.0.26100.8249,
  app 1.0.4.0): 23 tests passed, only the optional Blocked executables
  failing, as expected; SHA-256 `188e1b9b…a573d8c6`. Report
  `artifacts/wack-report-1.0.4.xml`.
- [x] Smoke test the v1.0.4 Store package on a new account, long paths off:
  first launch and first upload to the ESP32-S3, the steps the change
  touches. Pass on 2026-11-28 (Steve, `storetest-v104-long`): the ESP32
  packages downloaded and the upload to the ESP32-S3 worked.
- [x] Microsoft Store: cancel the certified dry-run submission, swap in the
  1.0.4.0 package, resubmit, and **Publish now** once certified
  ([Microsoft Store](docs/release/microsoft-store.md#submit)). Certified with
  `DesignStudioForFastLED-1.0.4-windows-x86_64.msix` and published by Steve
  on 2026-11-28.
- [x] Decide whether 1.0.4 also gets a public GitHub release (no drafts).
  Yes (Steve, 2026-11-28): published as the latest release on 2026-11-28,
  with the Windows, Linux and both macOS archives and `SHA256SUMS.txt`
  ([v1.0.4](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/releases/tag/v1.0.4)).

## macOS and Linux

The macOS and Linux archives ship unsigned and experimental until these pass.

- [ ] Join the Apple Developer Program (decided 2026-11-22, after Store
  certification), then sign the macOS app with a Developer ID and the hardened
  runtime, notarize and staple it.
- [ ] Run the macOS package on a clean machine, Apple Silicon and Intel
  ([clean-machine smoke test](docs/release/clean-machine-smoke-test.md#macos-and-linux)).
- [ ] Run the Linux package on a clean machine.
