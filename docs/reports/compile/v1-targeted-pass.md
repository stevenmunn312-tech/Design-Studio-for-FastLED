# v1 targeted compile pass

Compile evidence for the v1 release checklist, step 2: firmware that
landed between 2026-11-09 and 2026-11-11 and had only unit and host tests
behind it. Each section is one run. This is compile evidence only; nothing
here was flashed, and bench rows stay in the
[bench backlog](../../plans/bench-backlog.md).

## The six fixtures added on 12 November 2026

Twelve sketches from five generators, built on GitHub `windows-latest`
runners by the `Compile matrix` workflow with `every` on, so no leg was
pruned.

| Family | Sketches | What it compiles |
| --- | --- | --- |
| `control-graph` | `normal-ds3231`, `show-ds3231` | A Clock reading the DS3231 on the OLED's I2C bus (SDA 8, SCL 9), through the normal sketch's emitter and the control graph's |
| `uno-r4-wifi` | `ntp-zone`, `artnet-static` | WiFiS3 on an Arduino UNO R4 WiFi: NTP in Europe/Paris through `_rtcTzOffset`; Art-Net beside NTP on a named board at a static address (`setHostname`, DNS-second `config`) |
| `long-strings` | `string-720`, `string-4096` | Waveform's line style over an elementary Automaton on one LED string |
| `clock-sync` | `pattern-leader`, `pattern-follower`, `show-leader`, `show-follower` | Both boards of a two-board clock-sync project, cut by `boardPartition`, as one pattern and as the same collection show |
| `display` | `screens-normal`, `screens-show` | A design with two screens, a Go to screen button, a wired Screen input, a Text Entry feeding a Text and a Chart; a Spectrum on a microphone in the normal sketch, and Show Status on a second panel in the show |

A show analyses no live audio and refuses a Spectrum widget, so
`screens-show` leaves it out.

**Reproduce locally**, one family at a time on Arduino CLI: `python scripts/compile-fixtures/compile-matrix.py --every --only clock-sync/`. The run was built on GitHub-hosted runners with the `Compile matrix` workflow and `every` on, so no leg was pruned.

### Result

Arduino CLI 1.5.1 with ESP32 core 3.3.12 and `arduino:renesas_uno` 1.6.0;
fbuild 2.5.51; FastLED 3.10.9. Sources are `main` at `2dbe01f4`
([run 43035986760](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43035986760)).
The three fbuild ESP32-S3 legs marked † are from the rerun at `ff821bd0`
([run 43043729239](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43043729239)),
at the same source hashes. `esp32` is `esp32:esp32:esp32`, `esp32s3` the
N16R8 FQBN the display runner uses, `unor4wifi`
`arduino:renesas_uno:unor4wifi`. Byte counts are comparable across engines
only loosely: fbuild counts RAM differently on the S3.

| Leg | Board | Source SHA-256 prefix | Arduino flash | Arduino RAM | fbuild flash | fbuild RAM |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `clock-sync/pattern-leader` | esp32 | `8c08c514d7e2` | 926,171 | 49,216 | 952,494 | 49,347 |
| `clock-sync/pattern-follower` | esp32 | `df33bb97c1e8` | 926,163 | 49,216 | 952,484 | 49,347 |
| `clock-sync/show-leader` | esp32 | `5c6df7ddfedd` | 929,679 | 50,208 | 955,802 | 50,371 |
| `clock-sync/show-follower` | esp32 | `c97280b53633` | 929,963 | 50,224 | 956,027 | 50,381 |
| `long-strings/string-720` | esp32 | `a3dc1d0aa6ab` | 396,663 | 33,640 | 398,756 | 33,782 |
| `long-strings/string-4096` | esp32 | `70fb9a56dc4d` | 396,595 | 64,024 | 398,715 | 64,164 |
| `control-graph/normal-ds3231` | esp32s3 | `64fa96885ce1` | 401,171 | 27,628 | 460,524 † | 85,412 † |
| `control-graph/show-ds3231` | esp32s3 | `20d432838899` | 563,887 | 38,444 | 619,919 | 95,662 |
| `display/screens-normal` | esp32s3 | `0587ef3f23f5` | 623,123 | 37,764 | 675,082 † | 91,648 † |
| `display/screens-show` | esp32s3 | `ac2b52319024` | 542,619 | 35,788 | 595,917 † | 89,416 † |
| `uno-r4-wifi/ntp-zone` | unor4wifi | `0cc5826dde10` | 66,496 | 9,824 | failed | — |
| `uno-r4-wifi/artnet-static` | unor4wifi | `3b9080ccb4d2` | 68,096 | 11,832 | failed | — |

All twelve pass on Arduino CLI. Ten pass on fbuild.

### What the run found

- **fbuild does not find `WiFiS3.h`.** Both `uno-r4-wifi` sketches stop at the
  include on fbuild 2.5.51. The app now builds an UNO R4 WiFi sketch that
  uses the network with arduino-cli, and the matrix keeps this family off
  fbuild at the time (the retired runbook entry is no longer listed in [fbuild workarounds](../../runbooks/fbuild-workarounds.md); recheck on current fbuild).
  The names assumed from the Renesas core (`ARDUINO_UNOWIFIR4`, `WiFiS3.h`,
  `setHostname`, the DNS-second `config`) compile as written on core 1.6.0.
- **A runner ran short of disk.** On the first run the three † legs built
  nothing: fbuild's preflight wants 5 GB free beside its cache and the shard
  had 4.98 GB. The workflow now sets `FBUILD_MIN_DISK_BYTES` to 2 GB, and the
  rerun passed.
- **The 4096-LED string costs 30 KB more static RAM than the 720-LED one**
  on a classic ESP32 (64,024 against 33,640 bytes), and no more flash.

### Not established here

- Whether the boards keep time: the clock-sync bench row needs two boards on
  one network.
- Whether WiFiS3 joins, syncs or receives Art-Net on a real UNO R4 WiFi.
- A DS3231 answering on the bus, and a 4096-LED string lighting.

## The rest of step 2, 12 November 2026

Every line of step 2 that had no compile behind it, built on GitHub
`windows-latest` runners with `every` on. 428 legs pass: 425 on Arduino CLI
1.5.1 (ESP32 core 3.3.12) and 3 on fbuild 2.5.51, with FastLED 3.10.9.

The new family is `v1-variants`: 95 sketches from
`scripts/compile-fixtures/v1-variants.ts`, one for each node setting the pass
names that no other fixture reaches. The other families already existed and
were run because the pass names them.

**Reproduce locally:** `python scripts/compile-fixtures/compile-matrix.py --every --only <family>/`, one family at a time. The pass was built on GitHub-hosted runners (20 shards, `every` on).

### Runs

| Run | Sources | What it built |
| --- | --- | --- |
| [43052607583](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43052607583) | `9398628c` | The whole pass, Arduino CLI: 396 of 399 legs passed, and one runner was lost with 21 legs unbuilt |
| [43068722586](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43068722586) | `a5c7d5ea` | The three failures after their fixes, both engines |
| [43069083943](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43069083943) | `1bb65960` | Five of the legs the lost runner held |
| [43073898275](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43073898275) | `1bb65960` | The other sixteen, and three variants added after the first run |
| [43085616039](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43085616039) | `ad9bc689` | The seeded Music Player variant |
| [43106921475](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43106921475) | `2274d138` | The HUB75 variant on both engines, after the helper learned to install its library for Arduino CLI |
| [43610267760](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/43610267760) | `a0e7d3a7` | The Music-synced SD Show starter, added on 14 November 2026 |

### Result by family

| Family | Legs | What it compiles |
| --- | ---: | --- |
| `dead-code` | 253 | A normal sketch for every node's live example, and the music, performance, slideshow and telemetry variants |
| `pattern-collections` | 4 | Every bundled pattern, as SD player collections |
| `show-sequencing` | 6 | Sequenced, weighted, tagged-dwell and ramped shows and players, with the `SET_ENERGY` ramp in `ramped-show` |
| `control-graph` | 8 | The control graph in the normal sketch, show and player, with NTP in Europe/Paris, Ethernet and the DS3231 |
| `ethernet` | 8 | Wired and Wi-Fi network identity on a classic ESP32, S2, S3 and C3 |
| `board-links` | 8 | Every board of the five linked-board runs, ESP32, ESP32-S3 and ESP8266 |
| `power-switch` | 16 | Power Switch on ESP32, ESP8266, AVR, RP2040 and Teensy 4.1, with the RGB strip on `yynmos4-rgb` and `mosfetti-rgb-avr` |
| `dmx` | 4 | A DMX512 node on a classic ESP32, S3, C3 and C6 |
| `ssr` | 1 | The solid-state relay and its button row |
| `keypad` | 4 | Keypad in the normal sketch, slideshow and player |
| `touchpad` | 4 | Touch Pad in the normal sketch, slideshow and player |
| `presence` | 4 | The radar in the normal sketch, slideshow and player |
| `encoder` | 3 | Encoder clicks, bare and as a module, in the normal sketch and slideshow |
| `motion` | 4 | The accelerometer in the normal sketch, slideshow and player |
| `display` | 2 | Custom screens, now with a log Slider and Dial |
| `v1-variants` | 99 | The table below |

Per-leg hashes and sizes for these families are in each run's
`compile-matrix-record` artifact.

### The variant sketches

`esp32` is `esp32:esp32:esp32`, `esp32s3` an ESP32-S3 (the three starters on the
N16R8 FQBN with the 16 MB partition scheme), `uno` `arduino:avr:uno` and
`d1_mini` `esp8266:esp8266:d1_mini`. The two sketches fixed after the first run and `hub75-size-2` also pass on fbuild. All rows are Arduino CLI.

| Sketch | Board | Flash | RAM |
| --- | --- | ---: | ---: |
| `accel-shake` | esp32 | 330,215 | 25,352 |
| `audio-features-level` | esp32 | 396,427 | 26,680 |
| `bands-mic-s3` | esp32s3 | 419,171 | 29,680 |
| `bands-no-mic` | esp32 | 317,811 | 27,632 |
| `boids-density` | esp32 | 309,131 | 27,392 |
| `bundled-bass-cathedral-collapse` | esp32 | 412,723 | 32,832 |
| `bundled-beat-temple` | esp32 | 402,303 | 27,912 |
| `bundled-chromasonic-vortex` | esp32 | 411,367 | 29,592 |
| `bundled-chromatic-orbit-reactor` | esp32 | 407,079 | 32,096 |
| `bundled-golden-ratio-cathedral` | esp32 | 409,863 | 33,848 |
| `bundled-laser-monsoon-parade` | esp32 | 402,135 | 29,552 |
| `bundled-lissajous-lattice` | esp32 | 405,511 | 30,744 |
| `bundled-prism-fracture` | esp32 | 406,207 | 28,864 |
| `bundled-psydance` | esp32 | 406,407 | 29,432 |
| `clock-zone-esp8266` | d1_mini | 250,812 | 29,260 |
| `code-ab` | esp32 | 302,583 | 25,096 |
| `color-trails-independent` | esp32 | 312,799 | 25,944 |
| `color-trails-linked` | esp32 | 312,783 | 25,944 |
| `dance-flash-ember-palette` | esp32 | 398,071 | 27,856 |
| `ddp-live` | esp32 | 924,731 | 49,144 |
| `demo-drums-kick-shock` | esp32 | 305,175 | 25,264 |
| `demo-drums-percussion-blobs` | esp32 | 304,283 | 25,312 |
| `dmx-beside-dfplayer` | esp32 | 324,907 | 25,832 |
| `dmx-beside-radar` | esp32 | 324,811 | 25,808 |
| `dmx-live` | esp32 | 925,107 | 49,656 |
| `envelope-beat-phase` | esp32 | 394,123 | 26,448 |
| `fire-2012` | esp32 | 303,431 | 25,400 |
| `fire-classic` | esp32 | 303,427 | 25,400 |
| `fire-smoke` | esp32 | 304,363 | 25,400 |
| `font-3x5` | esp32 | 305,663 | 30,496 |
| `font-4x6` | esp32 | 305,735 | 30,496 |
| `font-5x8` | esp32 | 305,715 | 30,496 |
| `font-6x8` | esp32 | 305,747 | 30,496 |
| `formula-points-attractor` | esp32 | 312,835 | 25,176 |
| `formula-points-lissajous` | esp32 | 315,415 | 25,184 |
| `formula-points-logistic` | esp32 | 307,491 | 25,144 |
| `formula-points-rose` | esp32 | 315,563 | 25,184 |
| `frame-transform-exact-rate` | esp32 | 304,951 | 26,944 |
| `frame-transform-smooth` | esp32 | 308,603 | 26,944 |
| `frame-warp-ripple` | esp32 | 308,667 | 26,944 |
| `frame-warp-swirl` | esp32 | 308,811 | 26,944 |
| `frame-warp-turbulence` | esp32 | 308,671 | 26,944 |
| `gamma-player` | esp32s3 | 963,899 | 43,952 |
| `gamma-ring` | esp32 | 303,955 | 23,872 |
| `gamma-show` | esp32 | 307,879 | 28,660 |
| `gamma-single` | esp32 | 304,443 | 25,144 |
| `gamma-two-outputs` | esp32 | 306,319 | 25,304 |
| `hub75-size-2` | esp32 | 258,191 | 28,080 |
| `keypad-keys-digit` | esp32 | 302,667 | 23,944 |
| `midi-din-pair` | esp32 | 322,275 | 24,264 |
| `mirror-radial-rotation-only` | esp32 | 305,051 | 26,936 |
| `mirror-radial-strip` | esp32 | 304,783 | 24,216 |
| `mirror-radial-turned` | esp32 | 305,551 | 26,944 |
| `noise-contrast` | esp32 | 304,111 | 26,168 |
| `noise-plasma-lava` | esp32 | 307,843 | 26,168 |
| `particles-chase` | esp32 | 310,887 | 27,552 |
| `particles-comet` | esp32 | 310,315 | 26,592 |
| `particles-fireworks` | esp32 | 310,755 | 27,552 |
| `particles-luminova` | esp32 | 312,219 | 29,000 |
| `particles-waterfall` | esp32 | 306,911 | 27,552 |
| `path-speed` | esp32 | 307,155 | 25,096 |
| `pixels-text-clock-line` | esp32 | 309,383 | 28,192 |
| `plasma-scale` | esp32 | 303,627 | 25,144 |
| `plasma-sine-2d` | esp32 | 306,987 | 25,144 |
| `plasma-sine-grid` | esp32 | 303,451 | 25,144 |
| `player-seed` | esp32s3 | 963,891 | 43,952 |
| `presence-connected-mm` | esp32 | 322,303 | 24,248 |
| `reaction-diffusion` | esp32 | 303,815 | 29,248 |
| `saturation-keep-brightness` | esp32 | 304,255 | 26,168 |
| `shape-field-rose-spin` | esp32 | 308,275 | 26,168 |
| `shape-field-superformula` | esp32 | 310,403 | 26,168 |
| `slideshow-audio-cascade` | esp32 | 400,751 | 30,300 |
| `start-corner-bottom-left-tiled` | esp32 | 302,803 | 23,944 |
| `start-corner-bottom-right-vertical` | esp32 | 303,199 | 25,096 |
| `start-corner-top-right-rows` | esp32 | 303,199 | 25,096 |
| `starter-generative-show` | esp32s3 | 1,213,183 | 102,812 |
| `starter-music-sync-sd-show` | esp32s3 | 1,220,879 | 77,876 |
| `starter-player-transport` | esp32s3 | 1,247,335 | 106,644 |
| `string-particles-ring-drift` | esp32 | 316,183 | 26,312 |
| `string-particles-ring-meteors` | esp32 | 317,319 | 26,312 |
| `strip-formula-r-avr` | uno | 6,000 | 603 |
| `strip-formula-r` | esp32 | 302,535 | 24,024 |
| `strip-fourier-avr` | uno | 9,222 | 560 |
| `strip-fourier` | esp32 | 308,303 | 23,968 |
| `strip-geometry-avr` | uno | 7,132 | 603 |
| `strip-geometry` | esp32 | 304,607 | 24,032 |
| `strip-path-avr` | uno | 6,296 | 315 |
| `strip-path` | esp32 | 306,355 | 23,744 |
| `strip-shape-field-avr` | uno | 6,042 | 596 |
| `strip-shape-field` | esp32 | 302,559 | 24,032 |
| `switch-literal` | esp32 | 301,807 | 23,944 |
| `text-base` | esp32 | 304,379 | 26,688 |
| `touchpad-pads` | esp32 | 329,907 | 25,336 |
| `trail-confetti` | esp32 | 307,915 | 25,184 |
| `trail-game-of-life` | esp32 | 306,011 | 26,944 |
| `trail-trails` | esp32 | 309,367 | 26,960 |

### What the pass found

- **Audio Features' Level and Silence did not compile alone.** Both read the
  host's loudness, and the host published `_audioLoudness` only while the
  Loudness output itself was wired. A sketch reading only Level stopped at
  `'_audioLoudness' was not declared in this scope`. Fixed in `a5c7d5ea`.
- **A two-output sketch could lose half a declaration.** The cleanup that
  removes unread locals did not know `constexpr`: where no node in the render
  body read the LED count, it removed `int RENDER_LEDS = ...;` and left
  `static constexpr` behind. Plasma into a matrix and a strip was enough.
  Fixed in `a5c7d5ea`.
- **A HUB75 sketch did not build on the Arduino CLI engine.** The helper
  vendored the DMA library for fbuild only, so Arduino CLI stopped at
  `ESP32-HUB75-MatrixPanel-I2S-DMA.h`. It now installs the same pinned
  release, 3.0.14, the first time a sketch includes the header, without
  Adafruit GFX and with the library's `NO_GFX` switch. Fixed in `2274d138`;
  `hub75-size-2` passes on both engines.
- **DMX512, a radar and a DFPlayer do not fit one classic ESP32.** The deploy
  gate refuses the third UART, so the allocator is compiled as two sketches,
  DMX512 beside each of the others.
- **The Music-synced SD Show starter is built for a real show.** Node decodes
  no MP3, so `scripts/analyse-demo-track.ts` decodes the bundled demo track
  with ffmpeg, runs the app's song analyser and commits the analysis
  (`scripts/compile-fixtures/data/demo-track-analysis.json`). The fixture
  writes the Performance Generator's show from it against the twenty starter
  patterns, with a fixed random sequence, and builds the player for that
  show. Rerun the script after a change to the analyser or the track.
- **The five strip sketches fit an Arduino Uno**, the largest at 9,222 bytes of
  flash and 603 bytes of static RAM.

### Not established here

- Anything on fbuild beyond the three variants named above; the full matrix
  on both engines is step 5.
- Whether any of it runs: nothing here was flashed.
