# Compile checks: patterns and shows

Compile-only evidence for pattern nodes, the control graph in show and player sketches, show sequencing and render-buffer RAM. Nothing here was flashed; bench rows are in the [bench backlog](../../plans/bench-backlog.md). Fixture generators live in `scripts/compile-fixtures/`; `artifacts/` and `backend/sketches/` are gitignored, so these tables are the durable result. Run compiles one at a time.

## Pattern-node firmware compile checks

Phase 8 adds one fixture per detector as each ships. The Vibe fixture wires
Microphone → Audio → Vibe (bass) → Map Range → Brightness over a Plasma, with
an INMP441 engine. It proves the pinned FastLED 3.10.5 has every getter the
engine publishes (`getVibeBass`, `getVibeBassAtt`, `isVibeBassSpike` and the
mid and treble forms). Generation fails if any of those lines is missing.

The fixture is generated from a real Studio graph:

```text
Shape Field (circle distance) ─┐
                               ├─ Field Lerp ─ Field Levels ─ Field → Frame
Shape Field (square distance) ─┘                                  │
                                                                 Shape ─ LED output
```

This exercises both new field buffers, interpolation, the low-equals-high hard
threshold, palette conversion, and the shared signed-distance C++ helper used
by both Shape Field and the existing Shape node. The generator refuses to write
the fixture if any Phase 0 emitter is absent or if `_sdfPolygon` is emitted more
than once.

The Phase 1 fixture is one live field chain:

```text
Slice Tiling (hex, depth 3) ── Field × Cell ─┐
Slice Tiling (square, depth 2) ──────────────├─ Field Math ─ Field Math ─ Field → Frame ─ LED output
Slice Tiling (triangle/custom) ──────────────┘
```

It exercises all three cell finders, both symmetry modes, all supported depth
classes, a named preset, parsed custom bits, morphing, warping and hard/soft
edges. The hex tiling's Cell output is multiplied into its own field, so the
fixture also declares `field_hex_cell` and calls `_latticeCellValue` with a
seed. Generation fails if any lattice block is absent, if the Cell output's
buffer or hash call is missing, or if the shared `_squareCell` helper is
emitted more than once. Both fixtures map their field through Field → Frame,
which now emits `LINEARBLEND_NOWRAP`, and declare `paldef_` tables that end
on their palette's last colour.

The Phase 2 fixture is the node reference's liquid-feedback graph:

```text
Noise ─────────────── Frame Warp ─ Frame Feedback ─ LED output
Field Formula (dx) ────┤
Field Formula (dy) ────┘
```

It exercises two field buffers, wrap-edge bilinear sampling, centred zoom and
rotation, the shared frame sampler and a two-frame recursive history. Generation
fails if the Frame Warp block, either field, feedback ring or sampler is absent,
or if `_sampleFrame` is emitted more than once.

The Phase 3 fixture runs both symmetry layers in one chain:

```text
Field Formula → Field Symmetry (p4m) → Field → Frame → Symmetry (p6m) → LED output
```

It exercises nearest field sampling, bilinear frame sampling, square and hex
lattice lookup, every wireable transform, and the append-only group ids. The
fixture generator refuses a sketch missing either node, either lattice finder,
either selected fold id, or any shared helper, and verifies the lattice,
symmetry, and frame-sampling helpers are each emitted once.

The Phase 4 fixture combines both Truchet lattice families:

```text
Truchet (square diagonals) ─┐
                             ├─ Field Math (max) ─ Field → Frame ─ LED output
Truchet (hex arcs) ─────────┘
```

It exercises square and hex cell lookup, two motif ids, seeded per-cell
orientation, scrolling, rotation and the glow-distance curve. Generation fails
if either Truchet block, motif id, the lattice hash or glow call is absent, and
verifies that both the lattice and Truchet helper blocks are emitted once.

The Phase 5 fixture runs both stateful Phase 5 fields into one output, and is
generated twice, at 16×16 and 32×32, so its RAM can be read at both sizes:

```text
Interval ─ reset ─ Turing Field (3 scales) ────────────┐
                                                      ├─ Field Math (max) ─ Field → Frame ─ LED output
Reaction Diffusion (coral preset) ─ Field output ─────┘
```

It exercises the baked radius list, the rising-edge reset, the shared
summed-area step, the Worley-hash start state, a preset's baked feed and kill,
and Reaction Diffusion's V state living in its Field output buffer. Generation
fails if the Turing block, radii, step call, baked preset pair or the V copy
into `field_rd` is absent, and verifies that the Turing helper and the Worley
hash are each emitted once. Bit-exact agreement between the step and the
preview is tested separately, with the host compiler, by
`turingNativeParity.test.ts`.

The Phase 6 fixture layers two Fourier Epicycles nodes over a dimmed Plasma,
and is generated twice, with 16 and with 64 baked terms per node and nothing
else changed, so the flash each term costs can be read off:

```text
Plasma ─ Brightness ─ Fourier Epicycles (star, Harmonics from BeatSin) ─ Fourier Epicycles (custom, no circles) ─ LED output
```

It exercises the PROGMEM coefficient tables, a wired fractional Harmonics,
the guide circles on one node and not the other, a parsed custom outline, the
trail fade and substeps, and the pen head. Generation fails if either table,
the custom node's circle-free call or the trail call is absent, and verifies
that the shared Fourier helper is emitted once. Byte-level agreement with the
preview is tested separately, with the host compiler, by
`fourierNativeParity.test.ts`.

The Phase 7 fixtures are the three bundled starters, built from their shipped
subgraphs rather than restated: each Group Output becomes a 16×16 LED output,
and Truchet Beat Maze's audio Group Input becomes an Audio node backed by an
INMP441 on a classic ESP32 Board node, since the Board is the only thing that
turns the audio engine on. Generation fails if a pattern is missing, if
Breathing Rosette lacks its Slice Tiling block, Liquid Mirage its Frame Warp,
feedback ring or offset field, or Truchet Beat Maze its Truchet block or audio
processor.

Phase 9 builds three graphs, generated by the same script. The string-only graph is a 60-LED strip with a Harmony Palette feeding two String Particles nodes (drift, and meteors driven by an Interval trigger and a Noise LFO spawn), a Worley `edges` Noise with `wrapX` and `billow`, a hue-long Gradient Frame, a Polar Gradient and a custom Path, blended together. The ring graph runs String Particles on the ring track with a curl Flow Field on a 60-LED ring. The matrix graph runs a `wrapX` ridged Field Noise and a half-duplex Wave Sim on 16×16. Generation fails if any of the new emitted blocks is absent. Every build passed with no compiler error; String Particles' state is about 17 bytes a particle and its trail is 3 bytes a track cell, so the string graph holds two pools. The ESP8266 string build is at 43% RAM, the same as the Phase 6 fixture. This is compile evidence, not a bench run.

Phase 10 builds four graphs, generated by the same script. The string graph is a 60-LED strip with Digital Rain, a segmented Gauge with a held peak, a per-pixel Candle, Lightning on an Interval trigger, Heartbeat, TV Simulator, a manual Sunrise, a smoke Fire and a palette-wired Pride 2015. The ring graph runs a ring Gauge, an arc Gauge, Particles in luminova mode, Digital Rain and Pride 2015. The 16×16 graph holds all four Fractal types, all four Automaton types and a Fluid whose two velocity outputs are wired, beside a smoke Fire and luminova. The 32×32 graph is Fluid, a cyclic Automaton and a Julia Fractal. Generation fails if any of the new blocks is absent. Every ESP32 build passed with no compiler error. On ESP8266 the string, ring and 16×16 graphs pass (RAM 41%, 54% and 87%), but **the 32×32 graph does not link**: Fluid's six float arrays are 24 KB at 32×32, and with the other buffers it overflows the 80 KB of RAM. Fluid at 32×32 is therefore an ESP32-class feature. ESP8266 flash sizes were not captured; the compile report lacked them. This is compile evidence, not a bench run, and it is the only check on the fluid solver's C++.

**Reproduce:** `npm run gen:compile-fixtures -- pattern-node`, then compile each fixture with `compile-presence-smoke.py arduino-cli backend/sketches/pattern-node-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label pattern-node-<phase>`. Use `--fqbn esp8266:esp8266:nodemcuv2 --tag esp8266` for the ESP8266 rows and `esp32:esp32:esp32s3` for the S3 rows. The runner never flashes. Regenerate the sketch before re-running.

### Result, 28 September 2026

Re-run after the palette-table, Field → Frame and Slice Tiling Cell output
changes. Phase 1 RAM rose by 2,048 bytes on both targets: the Cell output's
buffer and the multiply's own field buffer, 1,024 bytes each at 16×16.

| Fixture | Target | Core | Arduino CLI | FastLED | Result | Flash | RAM |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Phase 0 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 398,899 / 3,145,728 (12%) | 33,732 / 327,680 (10%) |
| Phase 1 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 400,591 / 3,145,728 (12%) | 36,036 / 327,680 (10%) |
| Phase 1 | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 250,192 / 1,048,576 (23%) | 38,516 / 80,192 (48%) |
| Phase 2 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 404,379 / 3,145,728 (12%) | 35,780 / 327,680 (10%) |
| Phase 3 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 399,239 / 3,145,728 (12%) | 31,684 / 327,680 (9%) |
| Phase 4 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 397,703 / 3,145,728 (12%) | 31,940 / 327,680 (9%) |
| Phase 5, 16×16 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 393,991 / 3,145,728 (12%) | 38,020 / 327,680 (11%) |
| Phase 5, 32×32 | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 395,547 / 3,145,728 (12%) | 69,636 / 327,680 (21%) |
| Phase 5, 16×16 | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 243,424 / 1,048,576 (23%) | 39,432 / 80,192 (49%) |
| Phase 5, 32×32 | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 245,008 / 1,048,576 (23%) | 71,048 / 80,192 (88%) |
| Phase 6, 16 terms | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 399,795 / 3,145,728 (12%) | 32,756 / 327,680 (9%) |
| Phase 6, 64 terms | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 400,947 / 3,145,728 (12%) | 32,756 / 327,680 (9%) |
| Phase 6, 16 terms | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 248,432 / 1,048,576 (23%) | 35,124 / 80,192 (43%) |
| Phase 6, 64 terms | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 249,584 / 1,048,576 (23%) | 35,124 / 80,192 (43%) |
| Phase 7, Breathing Rosette | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 405,987 / 3,145,728 (12%) | 30,636 / 327,680 (9%) |
| Phase 7, Liquid Mirage | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 402,907 / 3,145,728 (12%) | 36,548 / 327,680 (11%) |
| Phase 7, Truchet Beat Maze | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 517,867 / 3,145,728 (16%) | 33,292 / 327,680 (10%) |
| Phase 8, Vibe | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 529,459 / 3,145,728 (16%) | 31,468 / 327,680 (9%) |
| Phase 8, Vibe | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 546,571 / 3,145,728 (17%) | 30,896 / 327,680 (9%) |
| Phase 8, Song Structure | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 557,931 / 3,145,728 (17%) | 33,284 / 327,680 (10%) |
| Phase 8, Song Structure | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 574,187 / 3,145,728 (18%) | 32,712 / 327,680 (9%) |
| Phase 8, Pitch Detect | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 532,203 / 3,145,728 (16%) | 34,548 / 327,680 (10%) |
| Phase 8, Pitch Detect | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 549,279 / 3,145,728 (17%) | 33,976 / 327,680 (10%) |
| Phase 8, Waveform | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 525,987 / 3,145,728 (16%) | 33,804 / 327,680 (10%) |
| Phase 8, Waveform | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 543,295 / 3,145,728 (17%) | 33,232 / 327,680 (10%) |
| Phase 8, engine baseline (Beat Detect only) | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 521,039 / 3,145,728 (16%) | 31,396 / 327,680 (9%) |
| Phase 8, engine baseline (Beat Detect only) | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 538,427 / 3,145,728 (17%) | 30,824 / 327,680 (9%) |
| Phase 8, all four detectors | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 576,007 / 3,145,728 (18%) | 36,660 / 327,680 (11%) |
| Phase 8, all four detectors | `esp32:esp32:esp32s3` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 591,871 / 3,145,728 (18%) | 36,088 / 327,680 (11%) |
| Phase 9, string-only graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 405,823 / 3,145,728 (13%) | 32,132 / 327,680 (10%) |
| Phase 9, string-only graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 256,736 / 1,048,576 (24%) | 34,588 / 80,192 (43%) |
| Phase 9, ring graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 401,155 / 3,145,728 (13%) | 36,876 / 327,680 (11%) |
| Phase 9, ring graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | 250,272 / 1,048,576 (24%) | 39,264 / 80,192 (49%) |
| Phase 9, matrix graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 397,823 / 3,145,728 (13%) | 35,036 / 327,680 (11%) |
| Phase 10, string graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 407,463 / 3,145,728 (12%) | 30,652 / 327,680 (9%) |
| Phase 10, ring graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 404,187 / 3,145,728 (12%) | 41,708 / 327,680 (12%) |
| Phase 10, 16×16 graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 411,411 / 3,145,728 (13%) | 67,444 / 327,680 (20%) |
| Phase 10, 32×32 graph | `esp32:esp32:esp32` | 3.3.11 | 1.5.1 | 3.10.5 | pass | 397,695 / 3,145,728 (12%) | 80,604 / 327,680 (24%) |
| Phase 10, string graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | not captured | 41% |
| Phase 10, ring graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | not captured | 54% |
| Phase 10, 16×16 graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | pass | not captured | 87% |
| Phase 10, 32×32 graph | `esp8266:esp8266:nodemcuv2` | 3.1.2 | 1.5.1 | 3.10.5 | **fail: does not fit RAM** | n/a | n/a |

The Phase 5, 6 and 7 rows were built on Linux in a cloud session, not on
the Windows machine that built the others. Truchet Beat Maze's larger flash
is FastLED's audio processor, which the other fixtures do not include. Going from 16 to 64 terms on each of
the Phase 6 fixture's two nodes adds 1,152 bytes of flash on both targets:
96 terms at exactly 12 bytes each. RAM does not move, because the tables live
in flash. Going from 256 to 1,024 LEDs adds 31,616 bytes
of RAM on both targets, about 41 bytes per added LED for this graph. Most of
that is the two simulations: Reaction Diffusion's 16 bytes per LED, the
Turing Field's 12 (state, table and field buffer) plus its table's extra row
and column, and the Field Math, frame and LED buffers. On ESP8266 a
32×32 graph holding both simulations reaches 88% of RAM, so the RAM estimate
and the capacity check, not a board gate, are the guard.

Phase 7 generated sources: Breathing Rosette 8,836 bytes;
Liquid Mirage 8,310 bytes;
Truchet Beat Maze 15,891 bytes.

Phase 8 generated source, Vibe (identical for both boards; the engine differs
only by target): 8,203 bytes.
Built on Windows 11 on 29 September 2026. Each compile took about 11 minutes.
The ESP32-S3 was compiled without a board-specific PSRAM setting. The
phase-level check below, built once the other three detectors had shipped,
separates the detectors' combined cost from the shared audio engine.

Phase 8 generated source, Song Structure (identical for both boards): 10,519
bytes.
It wires Microphone → Audio → Song Structure into Rain Ripples (drop), a
Brightness (arousal) and a Blend, and fails generation if any of the twelve
callback and getter lines is missing. Built on Windows 11 on 29 September 2026.

Phase 8 generated source, Pitch Detect (identical for both boards): 11,404
bytes.
It wires Microphone → Audio → Pitch Detect into a Map Range, Brightness and a
Counter, and fails generation if the helper, the `getSample()` reads, the key
callbacks or the published globals are missing.

Phase 8 generated source, Waveform (identical for both boards): 9,948 bytes.
It chains a line trace and a ring trace over a Plasma base, so the column and
radial emitters both compile. Built on Windows 11 on 29 September 2026.

Phase 8 phase-level check. The same microphone graph (Microphone → Audio →
Beat Detect → Brightness over a Plasma) is built without any detector beyond
Beat Detect, and with Vibe, Song Structure, Pitch Detect and a ring Waveform
all wired into the brightness and output, on each board. The engine registers a
detector only when its node reaches an output, so the second build is the
worst case. Generated source: baseline 6,185 bytes; all four
19,138 bytes. Both
boards get the same source. Built on Windows 11 on 29 September 2026, with the
two boards compiled in parallel.

| Cost of all four detectors | Flash | RAM |
|---|---|---|
| Classic ESP32 | +54,968 bytes (+1.7% of the partition) | +5,264 bytes (+1.6%) |
| ESP32-S3 | +53,444 bytes (+1.7%) | +5,264 bytes (+1.6%) |

Roughly 51 KB of the flash and 4 KB of the RAM are FastLED's own detector code
and buffers (Vibe, downbeat, buildup, drop, mood, tempo, key), which are lazy
and cost nothing when no node uses them; the rest is the Pitch helper's 3 KB of
sample and autocorrelation buffers, the Waveform buffers and the node code. The
per-detector rows above each include the whole audio engine, so they are not
additive.

### Phase 11, output settings

A 33×17 serpentine matrix (Noise → Field → Frame) with Render scale `1/2`,
White point `Tungsten100W` and `TypicalLEDStrip` correction, so the half-size
render (17×9), the bilinear upscale into the XY-mapped panel and
`setTemperature` are all in one sketch. Compiled on Windows 11 on 30 September
2026, classic ESP32 (`esp32:esp32:esp32`, core 3.3.11, FastLED 3.10.5): pass,
398,007 bytes of flash (30% of the 1,310,720-byte default partition), 30,596
bytes of RAM (9%). Generated source: 5,408 bytes. ESP8266 was
not built: the node adds no static float arrays.

A 90-LED positioned string on the Sailboat catenary preset (Noise → Field →
Frame, canvas 32×16, PROGMEM position map of 90 x, y pairs read bilinearly),
built the same day. Classic ESP32 (`esp32:esp32:esp32`): pass, 396,979 bytes of
flash (30%), 32,772 bytes of RAM (10%). ESP8266 (`esp8266:esp8266:nodemcuv2`,
core 3.1.2): pass, 246,080 bytes of flash (23%), 35,140 of 80,192 bytes of RAM
(43%). Generated source: 3,861 bytes.

SD Video, built on Windows 11 on 30 September 2026 (FastLED 3.10.5, ESP32 SD
library). Two fixtures, each a clip node (24 fps, 120 frames) feeding an LED
matrix with an SD Card part on GPIO 5/18/19/23:

| Fixture | Target | Result | Flash | RAM |
| --- | --- | --- | --- | --- |
| 16×16 canvas, 16×16 clip, speed 1.5 (straight read into the buffer) | `esp32:esp32:esp32` | pass | 446,435 / 1,310,720 (34%) | 29,348 / 327,680 (8%) |
| 33×17 canvas, 8×4 clip, loop off (row-by-row read) | `esp32:esp32:esp32` | pass | 447,187 / 1,310,720 (34%) | 31,196 / 327,680 (9%) |
| 16×16 canvas, 16×16 clip | `esp8266:esp8266:nodemcuv2` | pass, card path compiled out | 239,584 / 1,048,576 (22%) | 30,212 / 80,192 (37%) |

Generated source: 3,302 bytes (16×16); 4,516 bytes
(33×17). These
prove the sketch builds; nothing has read a clip from a real card yet.

Shaped outputs in the show and SD-player sketches, built on Windows 11 on 13
October 2026 (classic ESP32 `esp32:esp32:esp32`, core 3.3.11, Arduino CLI
1.5.1, FastLED 3.10.5), generated by `npm run gen:compile-fixtures -- pattern-node`.
Both fixtures drive a 60-LED ring (a 19×19 composition canvas) from a two-pattern
collection (Noise, Plasma), so the transition compositing, the `ledsOut`
physical array, the `_ringmap` PROGMEM table and the copy through it are all in
one build. Generation fails if any of those is absent. Until this change
`findShowOutputFormErrors` refused these graphs at deploy; the gate is gone.

| Fixture | Target | Result | Flash | RAM |
| --- | --- | --- | --- | --- |
| Show sketch (Pattern Slideshow), 60-LED ring | `esp32:esp32:esp32` | pass | 403,779 / 3,145,728 (12%) | 34,664 / 327,680 (10%) |
| SD player (Pattern Master, SD Card, Amplifier), 60-LED ring | `esp32:esp32:esp32` | pass | 1,069,575 / 3,145,728 (34%) | 51,100 / 327,680 (15%) |

Generated source: 8,926 bytes (show); 71,290
bytes (player). The
ring's 60 extra `CRGB` are the only RAM the split adds. The show fixture was
also built as the helper now lays it out — the controller `.ino` beside
`pattern_0.h` and `pattern_1.h`, split by `splitSketchBundle` — with the same
result, 403,779 bytes of flash and 34,664 of RAM: the header per pattern
changes where the code sits, not what is built. This is compile evidence, not
a bench run.

### Node lock-in (D-08), 14 October 2026

Each D-08 item that changed firmware was compiled on arduino-cli, one sketch
at a time, from the local `tmp/node-audit/compiles.ps1` queue. All passed:

| Sketch | What it proves |
| --- | --- |
| `d084` (ESP32-S3) | Definition bugs: Game of Life reseed and Blend pass-through firmware |
| `d085` | Beat Detect's gate on `getBeatConfidence()`, and a float Kick into a bool Beat |
| `d086`, `d086show` | The data-type and clamp sweep in a normal sketch and a show controller; the merged colour nodes |
| `d089`, `d089show`, `d089c` | The second pass of merges, renames and moves; Clock Display fed by DateTime alone |
| `d0810`, `d0810show` | The first batch of new nodes (Color, Constant, Logic, Expression), and the rest of the first merge pass |
| `d0810b` (ESP32-S3) | Every second-batch new node in one sketch |
| `d0810ada` | An Adalight Frame Stream |

This is compile evidence, not a bench run. sACN, DDP, DIN MIDI, the frame
stream and the analog RGB strip have no hardware validation and are
experimental.

## Control graph compile checks

### D-01: Interval controls, 11 October 2026

The first D-01 slice adds Interval to template control graphs. Its period can
come from a supported scalar path, and one timer sample feeds every consumer.
Computed presses bypass contact debounce; physical buttons retain it. The
normal sketch's elapsed-millisecond timer and the music player's track-position
rendering clock are unchanged.

The initial fixtures share `src/test-utils/intervalControlFixture.ts` with the regression
tests. A Math node drives a 0.5-second Interval; its pulse drives LED Toggle
through Control Map and a Trigger toggle gates an SSD1306 display. A separate
physical button drives Brightness Down with 30 ms debounce. The player fixture
routes Control Map to Music Player; normal and slideshow fixtures route it to
the LED output. Fixture generation checks valid ports, pin conflicts and display
generator issues before writing a sketch.

#### Reproduce

```powershell
python scripts/compile-fixtures/compile-matrix.py --only control-graph/
```

The matrix generates fixtures with `scripts/compile-fixtures/control-graph.ts` and compiles them serially through the helper's Arduino CLI path. Nothing is uploaded. `artifacts/` is gitignored.

#### Results

Windows, Arduino CLI 1.5.1, ESP32 core 3.3.11, FastLED 3.10.5. All three use
`esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Normal | `02878ac2e407` | Passed | 458,011 | 31,036 |
| Slideshow | `fde9194bcd8cf` | Passed | 462,683 | 31,116 |
| SD player | `b6802023f24a3` | Passed | 1,131,391 | 47,012 |

These checks establish software support only. No hardware was flashed or timed.
Other time-dependent sources, nested groups, structured bindings and arbitrary
RTC sources remain open in
[D-01's implementation sequence](../../design/touch-controls.md#open-work).

### Time and Wave controls, 11 October 2026

The expanded fixtures add both Time outputs, a Wave with wired frequency and
phase, continuous brightness, and a wired Master Speed in normal/slideshow
builds. Slideshow controls and patterns share animation time; a newly resolved
speed applies on the next pass. Dwell and transitions continue to read elapsed
time. SD-player root controls read elapsed time, while its pattern renderer
continues to use track position. Time's `dt` remains the nominal 1/60 second.

Normal and template firmware share the oscillator and Time emitters. The
control graph reserves every emitted output symbol, including an unrequested
Time output, so sanitized node/port identifiers cannot silently collide.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Normal | `c6d3c605e42e` | Passed | 462,475 | 31,044 |
| Slideshow | `a3057080c343` | Passed | 467,175 | 31,124 |
| SD player | `0d91c96e1744` | Passed | 1,131,515 | 47,012 |

The complete Vitest run passes 7,174 tests across 418 files, with 20 tests and
five files skipped. ESLint and the production build pass. The existing circular
chunk warning between `graph-runtime` and `node-catalog` remains. The full test
log is in the gitignored `tmp/d01-vitest.log`.

### Nested typed groups, 11 October 2026

The current fixtures wrap the timed scalar path in two groups. A root Math
value supplies Interval's period through both input boundaries. Pulse, level
and Enabled leave through distinct typed outputs; the pulse is shared by
Control Map and Trigger. A root button passes directly from a group input to
its output and retains the Control Map's 30 ms contact debounce. Master Speed
and the player's track-position rendering clock retain the preceding slice's
contracts.

Normal firmware and show/player control routing use the same boundary
expansion. Missing definitions, recursive definitions, boundary cycles,
identifier collisions and nested physical hardware are explicit errors.
Expanded dependencies retain the 256-node scalar limit. Unwired group inputs
leave each consumer's property fallback intact.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Normal | `756176c2a874` | Passed | 462,479 | 31,044 |
| Slideshow | `91dafa0efb66` | Passed | 467,175 | 31,124 |
| SD player | `724950573b51` | Passed | 1,131,515 | 47,012 |

### Colour, pattern selection and LED status, 11 October 2026

Show and player control graphs now resolve a wired Colour Swatch from a
self-contained colour node, a Pattern Browser from the running engine's
pattern selection, and LED status from an output that template drives. The
colour stays a `CRGB` until the swatch binding packs it. Palette, image and
harmony colours, a pattern selection from any other node, and an output the
template does not drive still fail explicitly. A show latches status with the
pixels. A player reports the driven output's manual settings and does not fold
in master brightness. `CRGB` helpers used only by the control graph are
prototyped after `#include <FastLED.h>`.

The fixtures add the LED output's Display wire to the shared OLED. Show and
player also mount a write-only ST7789 on GPIO 17, 18, 6, 7, 21 and 1. Its
Colour Swatch is a Color Temperature sampled through an hsv-long gradient, so
the sketch compiles both `kelvinToRGB` and `_hueMix`, and its Pattern Browser
reads the running engine. Those pins stay off the LED data, button, OLED, SD
bus and amplifier.

Windows, Arduino CLI 1.5.1, ESP32 core 3.3.11, FastLED 3.10.5, LVGL 9.5.0.
The helper pins player audio to 3.0.12. All three use
`esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Normal | `bc0e0ff42953` | Passed | 462,799 | 31,044 |
| Slideshow | `2caff19dc519` | Passed | 637,439 | 41,676 |
| SD player | `1ecee7dc95a9` | Passed | 1,301,995 | 57,572 |

### Local clocks and a wired RTC, 11 October 2026

Show and player control graphs now share the normal emitters for Clock,
Envelope, BeatSin, Noise LFO, Counter and Schedule Trigger. Those nodes keep
wall-clock `millis()` and their existing static state, so Master Speed does
not scale them and the player's track-position clock stays its own clock.
Complex Wave, Random and DMX Channel still fail explicitly.

A wired RTC Clock is the source. Compile Time, Manual and DS3231 emit through
the normal sketch's RTC loop. Scalar ports are ordinary control outputs.
Displays read the date-time value from the Display edge's source. NTP fails
before resolve: a scalar wire is a control-graph error, and a Display wire
stays unresolved with the panel left blank. Networking in these generators
stays with D-03. The first emitted DS3231 calls `_rtcHandleSerialSet()` once
per loop and does not add a second `Serial.begin`. `RTC_CPP_FORWARD` is
emitted after `#include <FastLED.h>` when a helper contains
`struct _RtcDateTime {`.

The fixtures add a Compile Time RTC, a Clock reset by the root button, a
Schedule Trigger enabled by that Clock's beat, and a TM1637 Clock layout on
GPIO 2 and 3. Normal and slideshow builds gate the LED output from the
schedule. The player gates the colour panel. Compile Time stays off the OLED's
I2C bus.

Toolchain and target as in the first table of this section.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Normal | `02c0daa6d9fc` | Passed | 465,335 | 31,108 |
| Slideshow | `8f27f22f2873` | Passed | 639,823 | 41,740 |
| SD player | `234106a4c301` | Passed | 1,305,707 | 57,636 |

### D-03: NTP in show and player sketches, 13 October 2026

An NTP RTC Clock now builds into the generative show and the SD player. The
network bootstrap moved out of `cppGenerator.ts` into
`src/codegen/peripherals/networkCpp.ts`, which the normal sketch and the
control graph share: the platform headers as one block, the
`_netEnsureConnected()`/`_netConnected()` bootstrap over Wi-Fi, a W5500 module
or a board's own Ethernet, and the wired setup line. An NTP `RTCInput`'s
control-graph emission carries those three pieces, so `controlGraph.ts` no
longer refuses NTP, `clockFor` resolves an NTP clock like any other, and the
"NTP clock" display warning is gone. Two NTP clocks in one graph emit identical
blocks and the control graph's dedupe leaves one bootstrap. Art-Net in these
sketches is unchanged and still outside their scope.

The fixture generator gained three variants of the D-01 clock chain above, all
with the same Schedule Trigger, TM1637 Clock layout and custom panel: `show-ntp`
and `player-ntp` sync over Wi-Fi with credentials seeded into the browser-local
store the way the app does, and `show-ethernet` adds a WIZ850io on the S3's
HSPI pins (SCK 12, MOSI 11, MISO 13, CS 10, INT 14, RST 15). The generator
checks that each NTP sketch defines `_netEnsureConnected()` exactly once, that
the wired variant alone emits `ETH.begin(ETH_PHY_W5500, ...)` and starts the
link in `setup()`, and that the Compile Time sketches emit no network code.

Toolchain and target as in the first table of this section.

| Fixture | Source SHA-256 prefix | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| Slideshow, NTP over Wi-Fi | `6e6ffa4362a4` | Passed | 1,227,051 | 64,060 |
| SD player, NTP over Wi-Fi | `427d7123aa7e` | Passed | 1,716,447 | 74,036 |
| Slideshow, NTP over WIZ850io | `feb73870a9a8` | Passed | 890,911 | 48,452 |

## Show-sequencing compile checks

The fixtures are generated from Studio graphs by
`scripts/compile-fixtures/show-sequencing.ts`:

- `weighted-player` — generic Music Player, two solid colours, weight 4 on the
  peak entry and calm/peak energy tags, so the sketch carries `patternPick`
  and the energy-band tracker.
- `tagged-dwells-player` — the weighted player paced by Dwells & Bursts with
  Energy Pacing off, so the energy tags bring their own tracker. Before
  20 October this sketch read an undeclared `intensity`.
- `sequenced-player` — the same player in Sequence order with Beat Transitions
  on. One step names a pattern by group id. The next picks by a drop section
  and a peak tag. Holds count beats. The walker is a C++ lambda.
- `sequenced-slideshow` — Pattern Slideshow, Sequence order, Solid Colour set
  to resume and Noise set to restart. Noise's `render_p1` takes the entry
  flag. Holds are 4 s, 6 s and 3 s, with a crossfade and a wipe; the third
  step picks by tag, so the walker carries the bounded index check and the
  opening tag pick.
- `ramped-show` — performance player, one Bass Pulse pattern, a `glow` Group
  Input, a 4 s brightness ramp and a 1 s `SET_PARAM` ramp. `ShowRamp::sample`
  and `ShowRamp::begin` are methods. A free function is prototyped by Arduino
  before the struct exists; the first compile of this sketch failed that way
  (`'ShowRamp' does not name a type`) and the passing build is the method form.

### Reproduce

From the repository root, with no other arduino-cli process running:

```powershell
npm run gen:compile-fixtures -- show-sequencing
python scripts/compile-fixtures/compile-matrix.py --only show-sequencing/
```

The runner uses the helper's compile path and never flashes. Logs and JSON
reports land beside the sketches in `artifacts/show-sequencing-compile/`.
That directory is gitignored. Run compiles one at a time.

### Result, 19 October 2026

Toolchain: arduino-cli 1.5.1, ESP32 core 3.3.11 and FastLED 3.10.5. Target:
`esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.
Program storage limit 3,145,728 bytes. RAM limit 327,680 bytes.

The weighted player, sequenced player and sequenced slideshow finished in
`artifacts/compile-matrix/2026-10-19_1957`. The ramped show passed on the
following run, `artifacts/compile-matrix/2026-10-19_2009`, completed
2026-10-19T09:40:24Z.

| Fixture | Result | Flash | RAM | Source |
| --- | --- | --- | --- | --- |
| weighted-player | pass | 1,146,383 (36%) | 50,444 (15%) | `3fa297e15c54` |
| sequenced-player | pass | 1,146,247 (36%) | 50,404 (15%) | `0a97d6fbd210` |
| sequenced-slideshow | pass | 433,239 (13%) | 32,372 (9%) | `d08a5e2f7ca5` |
| ramped-show | pass | 1,077,119 (34%) | 43,388 (13%) | `be81bcdb9080` |

### Result, 20 October 2026

The D-11 review fixes (sequence steps saved by group id, the opening step,
the Dwells & Bursts energy tracker, the `random8` limit) were compiled with
the same toolchain in `artifacts/compile-matrix/2026-10-20_1340`, resumed
from `2026-10-20_1330`. All five legs passed. The Flash and RAM changes on
the four existing legs are a few bytes each.

| Fixture | Result | Flash | RAM | Source |
| --- | --- | --- | --- | --- |
| weighted-player | pass | 1,146,363 (36%) | 50,452 (15%) | `83cfbabafb75` |
| tagged-dwells-player | pass | 1,146,599 (36%) | 50,460 (15%) | `ada9ceaa40f3` |
| sequenced-player | pass | 1,146,223 (36%) | 50,412 (15%) | `427ab67b3c79` |
| sequenced-slideshow | pass | 433,223 (13%) | 32,380 (9%) | `0fd669f38dcb` |
| ramped-show | pass | 1,077,091 (34%) | 43,396 (13%) | `c0ca83a3733e` |

### Dead-code corpus, 19 October 2026

`python scripts/compile-fixtures/compile-matrix.py --only dead-code/ --low-priority`,
resumed from `artifacts/compile-matrix/2026-10-16_0244` and the partial runs
`2026-10-19_1223`, `2026-10-19_1305` and `2026-10-19_1308`. Finished
2026-10-19T20:29:31. Summary:
`artifacts/compile-matrix/2026-10-19_2013`.

250 of 250 passed. 233 sketches were unchanged and were carried from the
earlier pass. 17 were rebuilt because their source changed. Five of those
kept the same flash size (`music-no-patterns`, `music-one-pattern`,
`music-vu-only`, `performance-builtin`, `performance-one-pattern`). The other
twelve grew by the amounts below. RAM deltas are beside the flash deltas.
Same toolchain and the same ESP32-S3 target as the fixtures above.

| Sketch | Flash | Δ flash | Δ RAM |
| --- | ---: | ---: | ---: |
| music-beat-transitions | 1,149,431 | +340 | +16 |
| music-paced | 1,150,719 | +356 | +16 |
| music-particles | 1,150,371 | +320 | +32 |
| music-three-patterns | 1,075,307 | +300 | +16 |
| performance-audio-controls | 1,081,695 | +252 | +32 |
| performance-collection | 1,088,431 | +264 | +32 |
| performance-no-group-inputs | 1,078,411 | +256 | +16 |
| slideshow-3d-pool | 436,647 | +196 | +16 |
| slideshow-cut | 432,479 | +108 | +16 |
| slideshow-mixed | 437,095 | +240 | +32 |
| slideshow-one-warp | 427,927 | +144 | +32 |
| slideshow-sequential | 428,107 | +204 | +32 |

## Render-buffer RAM compile checks

Every bundled pattern compiled as SD Music Player collections on the
ESP32-S3 at 16×16 with arduino-cli, through
`python scripts/compile-fixtures/compile-matrix.py --only pattern-collections/`.
RAM, not flash, is the limit: before this work flash sat at 35–41% of the
3 MB app slot, while 40 audio patterns overflowed `dram0_0_seg` by 3,272
bytes. Each colour buffer is `3 × NUM_LEDS` bytes, so the cost grows with the
matrix: the same 90 buffers are about 1.1 MB at 64×64. The rules behind both
changes are in
[firmware generation](../../development/patterns/firmware-generation.md).

### Pooling scratch across collected patterns (D-10.1)

Collected patterns share one scratch pool, sized for the largest pattern. A
buffer that carries pixels between frames stays the pattern's own.

| Sketch | Buffers before | Buffers after | RAM before | RAM after |
|---|---|---|---|---|
| bundled 1–40 | 117 CRGB + 11 float | 14 + 3 | 152,844 B (46%) | 65,548 B (20%) |
| bundled 41–60 | 91 + 4 | 21 + 4 | 170,932 B (52%) | 117,940 B (35%) |
| bundled 61–80 | 102 + 14 | 18 + 8 | 167,028 B (50%) | 96,372 B (29%) |
| bundled 81–114 | 93 + 7 | 24 + 4 | 144,220 B (44%) | 88,156 B (26%) |

What remains per pattern is persistent state and Frame Feedback history.

### Sharing buffers within one graph (D-10.2)

Scratch buffers whose loop spans do not overlap share one array, and a node
seeding from a source with no later reader works on it in place. Buffer
counts are declared pool slots plus per-pattern persistent buffers. Old and
new firmware for six chain, branch, field and zone graphs, compiled to WASM,
gave byte-identical frames.

| Sketch | Buffers before | Buffers after | `memmove`s | RAM before | RAM after |
|---|---|---|---|---|---|
| bundled 1–40 | 13 CRGB + 3 float | 9 + 2 | 93 → 44 | 65,548 B (20%) | 61,452 B (18%) |
| bundled 41–60 | 21 + 4 | 15 + 4 | 59 → 36 | 117,940 B (35%) | 113,332 B (34%) |
| bundled 61–80 | 17 + 8 | 12 + 5 | 86 → 30 | 96,372 B (29%) | 89,460 B (27%) |
| bundled 81–114 | 23 + 4 | 17 + 3 | 77 → 42 | 88,156 B (26%) | 82,524 B (25%) |
