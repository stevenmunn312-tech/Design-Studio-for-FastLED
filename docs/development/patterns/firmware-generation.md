# Firmware generation

Traps in emitting C++ from TypeScript templates, and the instrument sketches built outside the
normal build path. Record new patterns for this area here.

## C++ emission hazards

### Literals, ordering and the template itself

- **Mutable statics go on their own emitted lines**, before their updates and before the block's
  closing brace. Collection Restart inserts a reset after each declaration; a combined line puts the
  reset outside the variable's scope and after its first use.
- **Unwired numeric properties can emit integer literals.** Cast a division operand to `float` or use
  a floating-point coefficient; assigning an integer division to a float does not restore fractions.
  Preserve that promotion through constant specialisation.
- **`6f` is not a C++ literal.** The `f` suffix belongs to a floating-point literal, so a whole-number
  constant must be `6.0f`. Generators interpolate TypeScript numbers into template strings, so a
  whole-number constant emits `6f` beside its fractional neighbour `4.5000f`, and only a C++ compiler
  notices. Route every interpolated number through `.toFixed(n)`.
  `emittedNumericLiterals.test.ts` derives the guard: it generates one sketch per `pattern` node in
  `NODE_LIBRARY` (including the variants a property selects between) and scans for an integer carrying
  the float suffix (`(?<![\w.])(?<![eE][+-])\d+f\b`, so `1e-6f` passes). The mistake recurs from the
  other side when a baked number becomes a per-frame local: `${R}f` at each use then emits `_paRf`,
  an undeclared identifier. Strip the suffix from use sites when hoisting a value to a local; the same
  test covers a declared local appearing with an `f` glued to it.
- **Every `ColorFromPalette` names its blend.** The default `LINEARBLEND` wraps the last palette entry
  into the first over indices 240..255, so an amount (heat, level, age, fraction of a fill) read that
  way goes dark where it is fullest. Pass `paletteBlendCpp('position' | 'amount')`
  (`nodes/shared/paletteLookup.ts`): a position cycles once round and keeps `LINEARBLEND`, an amount
  holds its end with `LINEARBLEND_NOWRAP`, and the preview twin is `samplePalette` or
  `samplePaletteClamped` (`paletteLookup`). `paletteLookup.test.ts` fails a call that leaves the
  blend out, both over a sketch per pattern node and over the generators' source.
- **The generated C++ lives inside TypeScript template literals.** Backticks in generated comments
  terminate the template, and `\n` in a generated string is a real newline where only `\\n` survives
  as a C escape. That splits the string literal and the compiler reports it against whatever text
  follows. `sdPinProbeSketch.test.ts` guards the class by asserting balanced quotes per emitted line;
  prefer that shape over remembering each instance.
- **Keep a template's header on the same line as its signature**
  (`template<...> float renderOutputPass(float t) {`). arduino-cli inserts prototypes at the line
  ctags reports for the first function; with the header on the line above, the prototype lands between
  them and the definition compiles as a non-template. It shows only when that function is first.
- **A hash both preview and sketch compute must return the same number, not a close one**; a
  text test that the helper was emitted cannot tell. Cast each operand before multiplying
  (`(uint32_t)x * 374761393u`, not `(uint32_t)(x * 374761393)`, which overflows a signed int:
  undefined behaviour), stay unsigned 32-bit and keep the top 24 bits (a float32 holds them
  exactly): `latticeHash`, `worleyHash` and their twins in `latticeHelperCpp.ts`, which read
  `LATTICE_HASH_MULTIPLIERS`. A node seed is the hash's third input on both sides; do not
  substitute `seededHash` in the preview or a time or cell offset in firmware. `lattice.test.ts`
  and `random.test.ts` hold each hash to a BigInt model of the C arithmetic; a new hash needs the
  same test.
- **A seeded node draws from its own stream, never FastLED's global one.** A nonzero
  Seed wraps the emitter in `withOwnRandom` (`nodeRandomCpp.ts`): every `random8`/
  `random16` it emits becomes a call into a local `_Rn_<id>` struct (the
  `1664525`/`1013904223` step Confetti, Glitter and Random use), so seeding one node
  does not reseed the boot entropy or any other node. Do not call `random16_set_seed`
  from a node. The struct, not lambdas, so a captureless lambda in the node can call it.
- **A blur on a one-pixel-wide or -tall canvas is `blur1d`.** `blur2d` does rows then
  columns, which dims a strip twice (and blanks it at full amount); Blur2D emits
  `if (WIDTH==1||HEIGHT==1) blur1d(...) else blur2d(...)` and the preview runs one pass.
- **A simulation whose next step branches on near-equal floats must round like the sketch**:
  `Math.fround` after every operation in the C++ helper's order, and no `x * y + z` where `x * y`
  is inexact, because GCC fuses multiply-adds in the Arduino cores' GNU dialect
  (`turingNativeParity.test.ts` is the model; [Turing Field](../../design/pattern-nodes.md#turing-field-and-reaction-diffusion)).
- **Animation phase is integrated, never `t * rate`.** A node whose rate can move emits
  `speedPhaseCpp(ln, phaseTag(id, term), rateExpr)` (`src/nodes/shared/speedClockCpp.ts`) inside
  its own `{ }` block and uses `_phase_<tag>` where the preview uses `speedPhase(...)`. Same term
  names on both sides; `needsT.v = true` is still required
  ([why](graph-and-nodes.md#coercion-open-groups-and-clocks)).
- **`addLeds` belongs to `fastledSetupCpp`.** Never emit an output's `addLeds` outside `fastledSetupCpp`: data
  lanes (`LedHardware.lanePins`) and the clocked data rate are added there. A lane count is a template
  pin per lane plus `(leds, offset, count)`; `laneRanges` leaves a macro count for the compiler to
  divide, so pass the physical count macro (`PANEL_LEDS`), not the render buffer's `NUM_LEDS`, when
  they differ. A clocked chipset's rate reaches C++ only as `DATA_RATE_MHZ(n)` after the colour order,
  and only when `n` is in `CLOCKED_DATA_RATES_MHZ` and differs from FastLED's default
  (`ledHardwareFromProps` turns anything else into `null`). Keep rates whole MHz: on software-SPI
  platforms the macro is `CPU MHz / n` in integer arithmetic.
- **`FastLED.setExclusiveDriver<fl::Bus::B, N>()` does not move a legacy `addLeds<WS2812B, PIN>`
  output** (FastLED 3.10.10's `ClocklessIdf5` binds RMT through its `SlimBridgeController` base). The
  Board's LED driver goes through `withLedDriver` (`src/codegen/output/ledDriverCpp.ts`), a text pass
  every generator runs last: it adds B's `bus_traits.h` after the FastLED include, the exclusive call
  before the first `addLeds`, and rebuilds each recognised clockless `addLeds` line as a
  `TypedChannel<B, ClocklessChipset, N>` with `ChannelOptions::mBus` and `mBusWhich`. `fl::Bus` holds
  only portable selectors, so a parallel engine is `FLEX_IO` plus an instance. A new `addLeds` shape
  in `fastledSetupCpp` must still match its `ADD_LEDS` pattern or the output silently stays on the
  default driver (`ledDriverCpp.test.ts`). The classic ESP32's I2S driver is a define before the
  include.

### The Arduino prototype hoist

The `.ino` preprocessor hoists a prototype for every function to a point above all user type
definitions, and above `#include <FastLED.h>` for functions returning `CRGB`.

- **A generated function that takes a helper struct by reference fails to compile on a line no
  generator wrote.** Each struct exports a `*_CPP_FORWARD` constant emitted into the preamble by every
  generator that can produce it: `struct OledPanel` (`infoDisplayCpp.ts`), `SegDisplay`
  (`segmentDisplayCpp.ts`), `PatternSel` (`patternSelectionCpp.ts`, player and show only), and
  `_RtcDateTime` (`rtcCpp.ts`, `RTC_CPP_FORWARD`, guarded by `emitRtcHelpers`; show and player control
  graphs emit it after `#include <FastLED.h>`).
  `src/codegen/__tests__/displayForwardDeclarations.test.ts` derives the rule: it scans the emitted
  sketch for every `struct X {` used by reference and requires a forward declaration before the first
  function. Derive, do not list.
- **Better than forward-declaring: do not qualify.** A struct that carries state in member functions
  is never a by-reference parameter and never meets the hoist (`playerControlsCpp.ts`'s
  `PlayerControlsValue`, `CtlEdge`, `CtlDetent`).
- **A custom type as a helper's return value fails the same way** even when its definition precedes
  the function. The symmetry fold writes two primitive `float&` outputs instead of returning a
  `_WallpaperPoint`. Use primitive parameters and results, or emit the forward declaration in the
  preamble, and prove it with a real Arduino compile.
- **Lattice helpers** return `_LatticeCell` and `_FanFold` by value. Their `LATTICE_CPP_FORWARD`
  declarations must precede every function in normal, slideshow and collection-player sketches. A
  show or player emits them when its renderers hold the shared lattice block.
- **Functions returning `CRGB`** need an explicit prototype after the FastLED include. The show's
  `fastLedDecls` scans pattern helpers and the control graph's helpers; the player scans collection
  renderers inside `if (collection)` and `compiledGraph.helpers` outside it, because a colour node
  used only by the control graph never appears in a pattern renderer. `kelvinToRGB` is one shared
  string, `KELVIN_TO_RGB_CPP`, so the helper set emits it once; keep its comment outside the function
  or the two copies stop matching. `_hueMix` is the same kind of prototype. A value derived from a hue
  returns packed in a `uint32_t` rather than a `CRGB` (the Web Remote's `_wrHueRgb`).
- **The S3 IR RMT adapter** must request the same explicit interrupt priority as FastLED's RMT5
  transmitter (`FL_RMT5_INTERRUPT_LEVEL`, else the pinned default 3); automatic priority (0) fails with
  `rmt_new_tx_channel: intr_priority conflict` on the first LED show. Keep it in the shared adapter.
  Define its IRAM callback outside the class, as a qualified member definition (Xtensa can put an
  inline member's literals in flash while placing the function in IRAM: `dangerous relocation: l32r`,
  [Espressif's reproducer](https://github.com/espressif/esp-idf/issues/16989)).
- **A sketch that creates its own `fl::audio::Processor`** uses `CREATE_AUDIO_PROCESSOR_CPP`,
  never `make_shared`. In a sketch of about a hundred patterns the destructor of the block
  `make_shared` adds sat over 256 KB from its constants, which an Xtensa `l32r` cannot reach. An
  `extern template` of that block is no way out: whether FastLED's library holds every member
  depends on inlining, and it failed to link in one sketch. The compile fixture `pattern-collections/bundled-81-190` holds this.

### Ordering and graph rules

- **`cppGenerator.ts`'s topological sort drops edges into a `TransportDisplay` before ordering**, so a
  panel's own `out -> graph -> set` widget feedback is not a cycle. Only widget edges (`targetHandle`
  parsing as `widget:<id>:<role>`) may be dropped; `display` and `enabled` are real dependencies.
  Dropping them too once put a source feeding only a panel after the panel (an undeclared variable,
  e.g. an RTC driving a fixed Clock layout). `emittedDeclarationOrder.test.ts` derives every
  `n_<node>_<port>` local from the emitted `loop()` and asserts each is declared before its first use.
- **Lifting helpers into show and player sketches** (`FRAME_SAMPLE_HELPER_CPP` inside the transition
  helper, display-text blocks, Code-node globals) is covered with `buildPattern` in
  [player, shows and controls](player-shows-and-controls.md#shows-collections-and-transitions).
- **Fonts.** Text and Clock Display draw in the font their Font property names (`TEXT_FONTS`,
  `src/nodes/shared/font.ts`); preview and firmware both read it through `textColumns`. A font id
  reaches C++ identifiers, so read it only through `textFontId`. Typed text bakes just its own
  columns and a clock its sixteen glyphs; a whole table (`fontCppHelper(id)`) is emitted only for a
  font a wired Text uses, each id its own `SHARED_HELPER_BLOCKS` entry (the 3x5 block keeps its
  unsuffixed names). The tables are `PROGMEM` and read with `pgm_read_byte`/`pgm_read_word`: on an
  AVR a plain `const` array is copied into RAM. Typed Text's baked columns and Clock Display's two
  tables are `PROGMEM` for the same reason (`fontColumnCppRead` names the read). Derive a column's C++ type from `fontColumnCppType` (over eight rows does not
  fit `uint8_t`). A new table needs every Clock Display glyph, and `uppercase: true` if it has no
  lower case. The glyphs in `fontGlyphs.ts` are project-drawn; FastLED's `fl/font` fonts come from an
  unlicensed collection and are not copied. Fixed OLED and TFT layouts use only the 5x8
  `DISPLAY_FONT` (`src/state/displays/displayFont.ts`); their row pitches and `*_FONT_W`/`*_FONT_H`
  constants assume it.
- **Imported fonts.** Font `custom` draws from the node's own `customFont` property
  (`src/nodes/shared/customFont.ts`). Preview and generator both resolve a node's font through
  `nodeTextFont(props)`, never `props.font` or `props.customFont` directly: it returns only what
  `asCustomFont` rebuilt (printable-ASCII keys, integer rows inside the cell, at most 16x16) and
  falls back to 3x5 on both sides. The name is never emitted, and the C++ id is `customFontKey`, a
  hash of the glyphs, so equal fonts share one table. A show cannot list those blocks in
  `SHARED_HELPER_BLOCKS`; it lifts them with `CUSTOM_FONT_CPP_BLOCK`. The 16-row cap keeps a column
  in `uint16_t` and `1 << row` inside AVR's 16-bit `int`. Importers (`fontImport.ts`: BDF and the
  glyph sheet) must return through `asCustomFont`. Every glyph takes one fixed cell; proportional
  advance is still undecided.
- **Resampled LED outputs share one tap rule with the preview.** Half-resolution render scale
  (`renderScale.ts`, `renderScaleCpp.ts`) and positioned strings (`stringPositions.ts`) take source
  pixels and weights from `upscaleTap` and `positionTap`; `routeFrame` and the C++ both use them, so
  change the tap in both. Half and supersampling are two values of one matrix-only Render resolution
  select (Half, Full, 2x smooth) and cannot combine; ask `renderScaleHalf` and `wantsSupersample`, not
  the property. A slideshow and the Music Player / Performance player apply it too: patterns,
  transitions, the player's flash and particles, and the post-chain run at `WIDTH`/`HEIGHT`, and one
  blit reaches `ledsOut` at `PANEL_W`/`PANEL_H`. The wiring map and the Gamma field follow the panel;
  a screen's LED picture reads the canvas, so it takes the render size. The player's
  `PlayerConfig.ledWidth`/`ledHeight` stay the panel's, with `renderResolution` beside them. A
  positioned string
  bakes only fixed-point (1/256 unit) numbers into PROGMEM; the user's text is parsed in TypeScript and never interpolated into C++. The ring, corkscrew and
  position tables are one emitter, `src/codegen/output/shapeMapCpp.ts`, shared by the normal, show and
  player sketches; `ringMapFor` and `corkscrewMapFor` stay in `outputRouting.ts` because the preview
  routes through them. Add a shape there, not in a generator.
- **The half-resolution upscale** runs in integer quarters when the panel is exactly twice the render
  on both axes (every even panel) and in float otherwise (`upscaleIsQuarter`). They give the same
  bytes on even sides; on odd sides an integer form would differ, so odd panels keep float.
  `renderScaleUpscaleNative.test.ts` holds both proofs.
- **The Gamma field of the LED output is baked, never `napplyGamma_video`.** `ledOutputRuntimeCpp` and
  `ledOutputGammaPixelCpp` emit a lookup into `_outGamma_<hundredths>`, and `withOutputGammaTables`
  (a last-step text pass beside `withLoopPacing` in all three generators) defines each table the
  finished sketch reads. The table is `gammaVideoTable` with values under `ledOutputGammaFloor` at 0,
  the bytes the preview reads. FastLED's `applyGamma_video` is s16.16 fixed point with several 64-bit
  products a channel, most of a frame on a board without a 64-bit multiply. The Gamma node keeps the
  call, because its gamma can be wired.
- **The board's power limit is `powerLimitSetupCpp`** (`src/codegen/output/powerLimitCpp.ts`) in every
  generator, never a bare `setMaxPowerInVoltsAndMilliamps`. FastLED models a WS2812 at 5 V as 210 mW
  at full white, while the app sizes supplies from `ledFullWhiteDraw` (300 mW at 5 V, 720 mW for a
  12 V WS2811 pixel). The helper emits `setPowerModel` from that table so the limit and the wiring
  plan agree; the SD player carries the figure in its config (`ledMilliwatts`).
- **`analogRead` full scale is `DS_ANALOG_FULL_SCALE`** (`analogReadCpp.ts`), never a literal: 13 bits
  on the ESP32-S2, 12 on the rest of the family, 10 elsewhere.
- **A card on a shared SPI bus mounts after every other client's setup.** SD Video's mount is the
  generator's line after `setupLines`, not the node's: a floating panel or touch chip select can
  answer the card's first commands and fail a mount that is never retried.

### Platform traps

- **A NaN passes `min`, `max` and `constrain`, and casting it to an integer is undefined.** A live
  float wire into a cast, index or stored phase goes through `src/nodes/shared/finiteCpp.ts`: the
  drawing-node tables are wrapped by `finiteWireEmitters` with `finiteWireEvaluators` as the preview
  twin, so a NaN or infinity reads 0 on both sides. Never hand `isfinite` or `isnan` a bool: the
  cores disagree on integral arguments. `floatExpr` turns a bool source into `(x ? 1.0f : 0.0f)`
  and `isCppFinite` recognises that form, so no guard is emitted for it.
- **`int` is 16 bits on AVR.** A product of a canvas coordinate or an index is computed in `int`
  before it widens into an `int32_t`, so `_x*256` overflows from pixel 128 of a strip (matrices stop
  at 64 a side, so only a run shows it) and `_i*255` from index 129. Cast the first operand:
  `(int32_t)_x*256`, `(uint32_t)_i*255u`. A whole-seconds or phase cast that can pass 32767 is
  `(int32_t)floorf(...)`, and what it prints with `%d` is cast back to `int` after the divide.
  The native parity tests run on a 32-bit host and cannot see this.
- **Read a datagram, then drain it.** On the ESP32 core `parsePacket()` returns 0 while any byte of
  the last datagram is unread, so a packet longer than the buffer stops reception for good. Every UDP
  reader follows its `read` with `while (udp.available() > 0) (void)udp.read();` (not `flush()`,
  which sends on the ESP8266 core).
- **Constant tables are `PROGMEM` and read through `pgm_read_*`**: fonts, glyphs, frame headers,
  pattern bits. A plain `const` array is copied to RAM on AVR and ESP8266. The wiring map goes through
  `xyTableCpp` (`src/codegen/output/xyTableCpp.ts`), which stores bytes when every index fits one.
- **A timer's first pass is a `static bool`, never `last == 0` or `now < last`**: `millis()`
  passes both at its rollover.
- **Only the ESP cores have `Wire.begin(sda, scl)`.** AVR, megaAVR, Renesas, RP2040 and Teensy lack
  it, and on the Adafruit SAMD core the call matches `begin(address, generalCall)` and starts an I2C
  peripheral: it compiles and no sensor answers. A sensor emitter may name its pins; the line that
  reaches the sketch is chosen where the board is known: the normal sketch in `cppGenerator.ts`, the
  control graph through `boardTakesWirePins`, and a show's or screen sketch's displays through
  `wireBeginCpp`. `Serial.printf` is the same trap: AVR and Renesas lack it, so anything a non-ESP
  board can build prints with `Serial.print` pieces and `F()` strings. Telemetry keeps `printf` behind
  `boardSupportsTelemetry`, and the SD player is ESP32-only.
- **The I2C clock is a text pass**: `withI2cClock(source, hz)` (`wireBeginCpp.ts`) adds
  `Wire.setClock` after each `Wire.begin` from the Board's `i2cSpeed` (`400k` default; `100k` emits
  nothing), because `Wire.begin` has several emitters and the speed belongs to none.
- **A serial part opens the UART `build/pins/uartAssignment.ts` gives it**, never one a node property
  names. `generateCpp` is not told which ESP32 it builds for, so `firmwareUartPorts` allocates for both
  branches and `uartPortDeclarationCpp` emits them under
  `CONFIG_IDF_TARGET_ESP32 || CONFIG_IDF_TARGET_ESP32S3` / `#else` (one line when they agree); the
  validator refuses the branch with no port.
- **`specializeCpp` resolves `#if` only on facts generation knows**: the selected board family and the
  sketch's own `#define`s. `boardCppFacts` states the chip in the core's own macros (`ESP32`,
  `ARDUINO_ARCH_ESP32`, one `CONFIG_IDF_TARGET_*`, `ESP8266`, `ARDUINO_ARCH_RP2040`, `TEENSYDUINO`).
  Never test a macro the core defines for convenience, such as `HSPI` (ESP32 core 3 defines it on
  every chip, the C3 and C6 included, where it names a bus they lack). `ARDUINO_ARCH_AVR` is a fact
  only where false, because the `avr` family holds megaAVR boards. The SD player is handed a config,
  not the graph, and knows only `ESP32`.
- **A FastLED audio processor is only fed while something pumps the task scheduler.** `FastLED.add`
  reads the capture device from a 1 ms `fl::task::every_ms` task. Since FastLED 3.10.7 the RMT wait
  loop no longer runs the scheduler (`fl::task::yield_system()`, `FASTLED_LOOP_RUNS_ASYNC` off), so a
  sketch that only calls `FastLED.show()` reads `getBassLevel()` as 0 and the mic looks dead.
  `audioEngineCpp.ts`'s `updateAudio()` calls `fl::task::run(0)` before reading levels for every
  capture backend. The SD player's decoder tap is unaffected.

### Buffers and RAM

- **Never size a function-local array by the canvas** (`WIDTH`, `HEIGHT`, `NUM_LEDS` or `RENDER_`
  forms). A string's canvas is its length by 1, up to `MAX_LED_RUN` (4096), and the ESP32 loop task
  has 8 KB of stack. Carry a value across the loop, reuse a node's static scratch, or declare the array
  `static` and price it in `estimateFirmwareRam`. The long-string sweep in `showGenerator.test.ts`
  derives the rule.
- **Never `sizeof` a render buffer.** `buf_<id>` and `field_<id>` are arrays normally, but `usePsram`
  turns them into pointers allocated in `setup()`. Copy with `NUM_LEDS*sizeof(float)` or
  `sizeof(CRGB)*NUM_LEDS`. A node's own `static` arrays stay arrays.
- **A node that reads last frame's pixels back out of its own buffer must say so**:
  `ownBuf({ persists: true })` or `ownField(port, { persists: true })`. That covers a fade or
  accumulate (Trails, Confetti, Color Trails), a scroll (the Spectrum waterfall), a partial or
  occasional write (DDP, SD Video), state kept in the buffer (Reaction Diffusion's V) and a Field
  Formula that reads `prev` (`fieldFormulaReadsPrev`). Every other buffer is scratch and shared: a
  sketch with several output shapes (`nativeMultiRender`) reuses one global set, and a show or player
  pools scratch across collected patterns (`_pool_buf_<n>`, `_pool_field_<n>`), because one pattern
  renders at a time, even through a transition. A persistent buffer instead becomes a static of each
  native pass and stays the pattern's own (`p<n>_buf_<id>`). The declaration carries the mark
  (`renderBuffers.ts`), which is how the show builder tells them apart in finished sketch text.
  Forgetting it compiles and fails only on the LEDs. `persistentRenderBuffers.test.ts` derives the
  rule over every node, select and toggle variant: the first loop line touching a node's own buffer
  must be a whole write, or the declaration must be marked. A whole write the line test cannot see
  goes in its reviewed list with the reason.
- **Scratch buffers share storage within one graph** (`scratchSharing.ts`). A buffer is live from its
  first to its last top-level loop statement (statements, not lines), so two whose spans do not meet
  use one array (`CRGB* const buf_b = buf_a;`, or `CRGB*&` to a PSRAM pointer). A node whose first
  statement is `::memmove(own, src, sizeof(CRGB) * NUM_LEDS);` (or the field `memcpy`), where that is
  the source's last use, runs on the source's array and drops the copy; a chain of these into the
  terminal renders into `leds`. A buffer named anywhere but the loop (setup, globals, a screen
  sampler) keeps its own array (`scratchSharing.test.ts` corpus). The show builder resolves an alias
  onto its owner's pool slot. `estimateFirmwareRam` does not model sharing and over-counts, the safe
  direction ([savings](../../reports/compile/patterns-and-shows.md#render-buffer-ram-compile-checks)).
- **A persistent buffer is never `leds`.** The node feeding a plain single output normally renders
  straight into `leds` (`CRGB* const buf_<id> = leds;`), but the output dims `leds` in place and
  blackout clears it, so a persistent terminal keeps its own buffer and is copied over.
  `estimateFirmwareRam` cannot run an emitter, so it refuses the alias by node type through
  `PERSISTENT_FRAME_NODE_TYPES` (derived by the same test). A show's or player's collected pattern
  aliases its terminal too (every pattern renders whole into `leds` and the show copies it out before
  the next draws); `buildPattern` keeps the alias under the pattern's prefix
  (`CRGB* const p0_buf_<id> = leds;`) because a Code node declares a local `leds` from its buffer's
  name. The post-chain does not alias. `patternAllocations` prices the alias by the same rule.
- **Frame-invariant nodes draw once.** In the normal sketch `frozenNodeIds`
  (`src/codegen/frameInvariance.ts`) picks nodes to draw on the first frame only: an invariant type
  (`FRAME_INVARIANT_NODE_TYPES`, held to a still preview by `frameInvariance.test.ts`), every source
  invariant, and an emitted block that reads no time, random source, sensor or `static` state and
  declares nothing at its top level. Costly types freeze alone; a cheap one only when every reader
  froze, so a fill feeding the output still renders into `leds`. A frozen node's buffers carry the
  persistence mark and `estimateFirmwareRam` counts the unaliased buffer. Pattern extraction
  (`deferPruning`) freezes nothing, since a show or player can override a pattern's unwired
  properties. Add a type only when its preview and block are pure functions of properties and inputs.

### Loop pacing, polling and telemetry

- **Never pace a loop with `FastLED.delay`.** `CFastLED::delay` calls `show()` then `delay(1)` until
  time is up, so `FastLED.show(); FastLED.delay(N);` sends every frame at least twice (FastLED 3.10.5).
  Every generator ends `loop()` with `loopPacingCpp(frameRate)` (`src/codegen/loopPacing.ts`), one
  `_paceFrame(periodUs)` line that `isLoopPacing` recognises (the telemetry report goes before it;
  the show builder's pattern extraction skips it). `withLoopPacing(source)`, the last step of each
  generator, adds the function above `loop()` from the finished text. It only sleeps, never re-sends:
  FastLED 3.10.10's `show()` clears each controller's dither for the frame while its measured
  refresh rate is under 100 Hz (`endShowLeds` restores it after), so below that a refresh sent to
  dither re-sent identical bytes. Dithering does act at a Frame rate of 100 or more on a board
  that keeps up, except on AVR, RGBW, WS2816 and the HD chipsets, where FastLED disables it. It
  needs a master brightness below 255 to work on, so every sketch, several LED outputs included,
  hands the Board's level to `FastLED.setBrightness` and never bakes it into pixels; an output's
  own live level is still a per-pixel `nscale8_video`. The same rule retired the LED output's `dither` switch: no
  generator emits `setDither`, and the key stays in v1 saves as an internal property (it still
  feeds the hardware report's configuration key, so existing keys hold). A frame late by more
  than a period restarts the schedule
  (`loopPacing.test.ts`). The call names no FastLED symbol, so it never keeps the include.
- **An input read more often than once a frame is a file-scope function**, so the frame wait can call
  it. A rotary encoder's decode is `_encPoll_<id>()`; `loop()` calls it once and `withLoopPacing`
  finds every `static void _encPoll_...() {` and polls them about once a millisecond through
  `_paceFrame`'s wait. Sampled once a frame, a detent shorter than a frame reads as no movement. The
  normal sketch's input emitter ignores an emission's `helpers` except the encoder's (into
  `globalLines`). The SD player's `ControlEncoder` is still read once a frame.
- **`withLoopPacing(source, { sendsBlockInterrupts })` holds sends for an IR receiver.** FastLED sends
  with interrupts off on AVR and megaAVR (`boardSendsBlockInterrupts`) and IRremote samples from a
  timer interrupt. With `IRremote.hpp` on such a board each `FastLED.show();` becomes
  `if (IrReceiver.isIdle()) FastLED.show();` and the wait is sleep-only. Only a Board node says so.
- **`finishCpp` ends with `withoutUnreadAudioDetectors`** (`audio/audioDetectorPruneCpp.ts`). FastLED
  builds an audio detector the first time a getter is called and runs it every block. The engine
  registers all of them; an unread value is left as a bare `(void)(_audioProcessor->getBassLevel());`,
  which keeps its detector alive, and the pass drops each group of getters that survives only as bare
  calls. A new engine getter needs a row in `DETECTOR_GROUPS`.
- **Device telemetry globals are a placeholder** (`TELEMETRY_GLOBALS_CPP`) that
  `withTelemetryGlobals(lines)` fills once the sketch is whole, because the render/send split depends
  on what `loop()` sends. It rewrites each `FastLED.show();` in `loop()` to `_telShow();`, so write a
  frame's send as that one statement on its own line or it is not timed. The show generator fills it
  after its index-based splices.
- **Per-node frame cost (`top=`) is the normal sketch's alone.** With telemetry on, `generateCpp` wraps
  each node's loop lines in `_telNodeStart();` ... `_telNodeEnd(index);` (`timedNodeBlock`, which
  refuses a block that does not close its own braces) and writes the labels once as
  `telemetryNodeMapLine`. `telemetryEmitFromSource` sizes the timing statics from that map and emits
  them only when `_telNodeEnd(` calls are present too. The app reads the map back from the uploaded
  text with `telemetryNodeLabels`. A native multi-output render is not timed. A node that sends has
  its `_telShow()` time subtracted.

### Network and peripherals

- **The sketch's network is one emitter**, `src/codegen/peripherals/networkCpp.ts`:
  `networkSketchCpp(nodes, source)` returns the platform headers as **one string**, the
  `_netEnsureConnected()`/`_netConnected()` bootstrap and the wired setup line. The normal sketch
  pushes those pieces itself; in a show or SD player an NTP `RTCInput`'s control-graph emission carries
  them. Keep the header block one string: the control graph dedupes includes by element, and a
  per-line block would lose its second `#endif`. Every network user emits identical blocks (the
  Board's identity, never a node's, via `state/peripherals/boardNetwork.ts`), so the dedupe leaves one
  bootstrap. Whether to bring the link up is `networkStartedIn(reachable nodes, whole graph)`; what it
  comes up as is asked of the whole partition. Validation asks `networkUsedIn` instead: a Home
  Assistant node with no broker starts nothing, but its board must still be able to. The Web Remote's
  server (`webRemoteCpp.ts`) has the same shape
  (`webRemoteControlEmission`; [networking](../../design/networking.md#web-remote)). A generator learns
  its page design from `phonePageDesigns(root nodes, displayDocuments, phonePageArt)`, asked of the
  graph before groups are inlined and by the remote's node id, so a grouped remote serves its list page. Every caller that builds
  a sketch passes `phonePageArt` with `customDisplayAssets`: a page missing its art still compiles,
  without its images. A validator caller without it only leaves the page size unjudged.
- **The wireless update listener is one block for all three generators** (`wirelessUpdateCpp.ts`;
  [design](../../design/wireless-updates.md)). `_otaService()` is called once at the top of `loop()`,
  after only a card transfer. A new kind of output or a new audio task must be stopped in the
  block's accept step, before `Update.begin`: writing flash under a running I2S or RMT task crashes.
  `FLS_WIRELESS_UPDATE_PORT` is what the build tools read to pick the two-program layout, so never
  emit it in a sketch that does not listen. `wirelessUpdateSketches.ts` holds one sketch per place
  the listener has to fit; add the new kind there.
- **The Home Assistant light is ESP-IDF's MQTT client inside one struct** (`homeAssistantCpp.ts`;
  [networking](../../design/networking.md#home-assistant)). `loop()` starts it once and then only
  reads and writes a few `volatile` fields; every publish and subscribe runs on another task, so a
  broker that is away never stalls a frame. Keep it that way: no MQTT call from `loop()`. Answers to
  commands run on the client's task, from its event handler. The one report no command sets off,
  the pattern a show is on, is made by a small task of the light's own that `show()` wakes. The
  settings struct is nested from core 3 (IDF 5) and flat before, so both layouts are emitted behind
  `#if ESP_ARDUINO_VERSION_MAJOR >= 3`, which `specializeCpp` leaves alone. A command is compared
  with fixed text and never copied; `homeAssistantCpp.test.ts` and `homeAssistantShow.test.ts` run
  the emitted struct against a stand-in client (`homeAssistantStandIn.ts`). With no usable broker on
  this machine the emitter returns start values and no client, include or network.
- **A show reads the light wired into its Controls directly, never through a control bundle**
  ([networking](../../design/networking.md#effects-from-a-show)). `templateControlRouting` returns
  it as `showLight`; the generator hands the position chosen to `patternChoiceCpp` after the
  bundle's steps and tells the light the show's position through `shown()`. A bundle struct gains
  no field for the light, even when the wire passes through Player Controls. The struct holds only
  what its link with the show needs (`HomeAssistantShowLink`: `list`, `follow` or `choose`), and
  each generator settles the link from what its own show can do: the show sketch and the SD player
  differ on a Sequence with no steps. `generateCpp` plays no show, so it drops the wire
  (`withoutHomeAssistantControls`) before anything is emitted for it. `homeAssistantShow.test.ts`
  holds every one of these sketch shapes to the dead-code rule; add a new shape there.
- **An NTP Clock's zone reaches C++ as a POSIX TZ string** from `timeZones.ts`, parsed again by
  `rtcTimeZoneCpp` before it is written, never as saved text. `configTzTime` sets the ESP chip's one
  process-wide `TZ`, so per-clock zones hold only on the UNO R4 WiFi, where `_rtcTzOffset` applies each
  rule. Change `_rtcTzOffset` and `posixUtcOffsetSeconds` together (`rtcTimeZoneCpp.test.ts`).
  A clock module (DS3231 and the other chips) keeps UTC and the Clock adds its zone through
  `_rtcTzOffset` on every core; Set from computer writes UTC (`rtcSetCommandValue`).
- **NTP Synced follows SNTP, never the link.** `_netSntpSynced()` (`sntpSyncTrackerCpp`) holds Synced
  from the last SNTP set until `RTC_NTP_STALE_MS` passes, so a router that reboots leaves it alone. It
  and its headers (`esp_sntp.h`, `coredecls.h`) ride on the bootstrap only when `ntpClockIn(nodes)`:
  decide it from the graph, never per caller, or the bootstraps stop deduping.
- **The sketch retries a network that did not start.** A W5500 or the board's own Ethernet PHY that
  fails `ETH.begin` is tried again from 5 s, doubling to 60 s (`ethernetRetryCpp`). On a board whose
  radio a board link shares, the Wi-Fi bootstrap turns the core's auto-reconnect off and retries from
  10 s to 60 s (`WifiEmit.linkRadio`, announced by `FLS_WIFI_LINK_RETRY`): the core's own reconnect
  scans every channel without pause while the router is away.
- **A driver that serves several transports is emitted for the ones the sketch has**, decided at
  generation: `infoDisplayHelperProfile` (SPI, I2C), `segmentDisplayHelperProfile` (TM1637, MAX7219),
  `tftDisplayHelperProfile`. The helper writes `#define OLED_HAS_I2C 0` and wraps each arm in `#if`,
  which `specializeCpp` folds. A run-time struct member (`p.transport`, `d.kind`) cannot do this:
  nothing folds it, and the other arm's library ships too. Gate the library's `#include` on the same
  fact as the arm that calls it; `emittedIncludes.test.ts` derives that.
- **A UART hands each byte out once, so DIN MIDI is one reader per board** (`midiDinCpp.ts`): each MIDI
  emitter registers its note, CC and channel in `midiDinReaders`, one shared parser dispatches every
  message, polled once per frame before the walk. A DMX512 or DIN node with no part on the bench reads
  nothing and opens no UART.
- **Shared-resource emitters follow one shape: parts register, the shared service runs once per
  frame.**
  - DMX output (`dmxSenderCpp.ts`): each `DmxFixture` writes its slots of the one `_dmxTx` packet and
    `_dmxSend()` runs once per frame after the walk (sending from the UART's transmit buffer, waiting
    only for the break). With no transceiver, or a DMX512 reader on the line, fixtures emit nothing.
    A fixture sent by Art-Net or sACN writes its universe's buffer (`dmxNetworkSenderCpp.ts`,
    `dmxNetworkSlotCpp`) and `_dmxNetSend()` sends every universe once per frame; only protocols in
    use emit their packet builder.
  - GPIO expander (`gpioExpanderCpp.ts`): parts read and write bits of `_gpxIn_<id>`/`_gpxOut_<id>`;
    the chip is read once before the walk and written once after; one nothing is wired to emits
    nothing. Helper blocks shared by two expanders are deduplicated whole, never line by line (two
    helpers share lines such as a closing brace).
  - External ADC (`adcExpanderCpp.ts`): polls once before the walk but spreads work over frames,
    collecting the conversion started the frame before and starting the next channel's.
- **An I2C multiplexer** (`i2cMultiplexerCpp.ts`) has no poll: `i2cBusSelect(node)` in `cppGenerator.ts`
  gives the statement that opens a part's channel, placed at the head of the part's loop block and
  ahead of its setup lines. A part that also talks to its chip elsewhere must open the channel there:
  the OLED before each startup card (`InfoDisplayEmit.busSelect`), an expander or ADC through its
  emit's `select`, the clock module inside its read and set (`rtcChipHelperCpp(device, select)`). The
  helper is built after the walk from the multiplexers actually opened and emitted ahead of the clock
  driver; a control graph declares it forward. See [hardware](hardware-and-build-diagram.md).
- **A screen-only sketch (a panel plus a screen design, no LED output) is trimmed of FastLED
  entirely.** `withoutUnusedFastLed(lines)` in `cppGenerator.ts` (at the single assembly return) drops
  the `FASTLED_INCLUDE` line when no emitted line matches a FastLED-ish spelling (`FastLED`, `CRGB`,
  `CHSV`, `CLEDController`, `fill_solid`, `nscale8*`, `beatsin*`, `inoise*`, `EVERY_N_*`, `scale8*`,
  ...). The include is the expensive half: arduino-cli compiles every source file in a library folder
  whether or not the sketch uses it. The check reads emitted lines, not node types, so a later
  pixel-drawing node keeps the include with nothing to update; the regex is biased toward keeping
  FastLED (a false positive costs a compile; a false negative breaks the build)
  (`screenOnlyFastLed.test.ts`). With no `FastLED.show();` left, `withLoopPacing` sleeps only.

## Integer pattern kernels

Every node that cost 10 ms or more a 256-pixel frame on an ESP8266 draws its pixels with integer
maths, because float `sinf`, `powf`, `expf`, `atan2f` and `sqrtf` cost up to 259 ms a frame without an
FPU ([node-share bench](../../reports/bench/network-and-performance-bench.md#node-shares-on-a-board-without-an-fpu)
lists the exempt nodes). Each kernel in `src/nodes/shared/integerPatterns.ts` (Fourier Epicycles keeps its own
in `fourierHelperCpp.ts`) has three parts:

- a **frame** step that turns the float phase and inputs into integers once a frame: 16-bit angles
  (`angle16Cpp`, 65536 a turn), per-pixel angle steps and byte gains;
- the **pixel** lines, one exported C++ string array that the emitter inlines and the native parity
  test compiles;
- a TS **twin** of the pixel lines, which the preview calls, built on the exact FastLED ports in
  `src/nodes/shared/lib8tion.ts` (`sin16`, `scale8` with `FASTLED_SCALE8_FIXED`, `nscale8_video`) plus
  `lowbias32` and `isqrt32`.

Change a kernel's pixel lines and its twin together. `integerPatternsNativeParity.test.ts` compiles
the C++ lines against copies of FastLED's `sin16` and `scale8` and requires every byte to match the
twin. Like the other native parity tests it needs a host `g++` and skips without one (on Windows, use
the WSL `g++`). The frame step is not byte-checked (the preview phase is a double, the sketch's a
float). Keep per-pixel work free of float. A power curve with a constant exponent is a 256-byte
PROGMEM table built in TS (`powTable`) that the preview reads too; a wired exponent (TwinkleFox's
density) is a whole power by repeated `scale8` blended toward the next power by its fraction.

Shared integer pieces, each emitted once per sketch through an `EmitContext` flag and hoisted by the
show generator: `_atan2_16` (`needsAtan16`), the Q12 lattice cell finder (`needsLatticeQ`) under
Symmetry, FieldSymmetry and Truchet, and exact ports of FastLED's 2D and 3D `inoise8`. Gaussian
falloffs are interpolated 257-entry tables over the squared distance; blend modes divide by 255
exactly with `((x + 1) * 257) >> 16`.

A float kernel with optional steps decides them at generation time, not with a run-time branch: Frame
Transform and Field Transform emit a turn, scale, slide, push or tile only when a wire or set value
can move it, and the preview skips the same steps by value. Their builders take a C++ expression or
`null` per step (`smoothTransformCpp`, `fieldTransformCpp`), so a parity test can run each specialised
form through `compileCppSnippet`.

`cppSpecialize` folds constant parameters and `if`/`switch`, but not a bool argument expression, and it
keeps code after an early `return`. A helper with a mode chooses it through one `if`/`else` chain,
never an early return, or the dead-code rule fails.

## Dead-code pruning

All three generators finish through `finishCpp` (`src/codegen/cppCleanup.ts`) after `specializeCpp`
(`src/codegen/cppSpecialize.ts`), so emitters can emit a whole helper block or every output port and
the finished sketch carries only what the graph reaches. The standalone sketches (stream receiver,
wiring test) finish through `finishCpp` and `withQualifiedMinMax` too, since they share the display
emitters and need the same `min`/`max` qualification on ArduinoCore-API boards.

- `specializeSwitch` folds a switch over a constant; a one-style transition pool uses it.
- `withoutUnreadLocals` drops declarations nothing reads, stores to write-only variables, and the pure
  helpers that only fed them. A call it cannot prove pure (`pureFunctions`: no `static`, no writes
  outside plain locals, only pure calls) keeps running as `(void)(...)`. Struct members are never
  touched, because positional initialisers depend on layout. A bare `(void)name;` silencer is not a
  read: a declaration whose only other mentions are silencers loses them and goes, so FieldFormula and
  FormulaPattern stop paying `sqrtf`/`atan2f` per pixel for an unused `r` or `angle`. Unread is judged
  per block as well as sketch-wide, so two nodes' blocks that each declare `r` are judged apart; a name
  any `#` line mentions falls back to the sketch-wide count. A port output declared in both arms of an
  `#if`/`#else` goes with the reads feeding it.
- `withoutUnreadAggregates` does the same for what the scalar pass cannot see: an array or a struct
  value the whole sketch names once (a string table whose reader went with an unwired port, a bundle
  built for no wire). The initializer must have no effect, and the type must be built in or a sketch
  struct with no constructor.
- `finishCpp` also drops `#include <WiFiUdp.h>` from a sketch that opens no UDP socket, an `#else`
  whose branch was pruned, and moves the analog full-scale block (`ANALOG_FULL_SCALE_CPP`), which each
  analog read emits beside itself, out of `loop()` to one copy after the includes.
- A first-pass latch left guarding nothing (`if (!seen) { seen = true; }`, from a Trigger whose input
  folded to a constant) goes with its flag.
- `foldConstants` removes what a value fixed at generation decides. A `constrain` of three literals
  becomes the literal it picks, written in the common type the macro gave it (`constrain(4,1.0f,6.0f)`
  is `4.0f`), and is left alone when that would change the value. A sketch with no LED output is not
  finished, so a test of one still sees the clamp. A `bool` nothing changes, or only
  ever stored its starting value, becomes its literal. A by-value integral or `bool` parameter that
  every call passes the same literal for is dropped, but only when that removes an `if`, `switch` or
  `case` (directly or in a function it is passed to); a literal that only feeds arithmetic or a clamp
  stays an argument. Then literal conditions, ternaries, `switch`es and `#define NAME <number>`
  comparisons fold, statements after a block-level `return`/`break` go (also after a bare block that
  ends in one, which is what a folded `if` leaves), and an `if` with an empty body
  and a pure condition goes. `finishCpp` prunes, then alternates folding and pruning until nothing
  changes.
- `pruneCpp` (`src/codegen/cppReachability.ts`) removes file-scope units unreachable from `setup`,
  `loop` and library callbacks, with the comment lines directly above them. Library configuration
  macros (`FASTLED_*`, `DECODE_*`, ...) are roots.
- **Cost trap.** These passes run over the whole sketch about ten times, and a large slideshow sketch
  is 1 MB. Nothing per declaration, flag or use may rescan the sketch: build an index once per pass
  (`identifierIndex`, `recordBodies`, the declarator lists in `withoutUnreadLocals`) and test the tail
  of a prefix, not an end-anchored regex over all of it. Prove a speed-up changes nothing by hashing
  saved projects' sketches before and after.
- **Fold traps.** A variable passed whole to a function whose parameter is a reference (`bool &full`) or
  unknown (a library or method call) may be written, so it is never folded. A `switch` arm that falls
  through, or has named `case` labels, is never taken as its own body.
- **Pruning traps.** The unit splitter has to see a function (default arguments and `noexcept` once
  merged one into its neighbour). A test of an emitter's output for an unwired port sees nothing: wire
  the port to a reader (the LED output's `brightness` or `enabled`). A test of an unwired trigger sees
  its branch gone: wire a live source (a Button Input or LFO) and assert absence when unwired. A fixture
  that "reads" a value with `(void)v;` reads nothing, and everything feeding `v` is pruned: read it
  through a real effect (`Serial.println(v)`). `deferPruning` is for pattern extraction into shows and
  tests of raw emitter text.
- **Gate.** `deadCodeCorpus.test.ts` holds every live example and the player and show variants
  (`__tests__/deadCodeCorpus.ts`) at the pass's fixed point. The same corpus compiles with
  `python scripts/compile-fixtures/compile-matrix.py --only dead-code/` (arduino-cli, one at a time),
  which skips a sketch that brings no library, configuration or FastLED, core or library name the
  kept sketches lack; `--every` builds all of it (about 250 sketches).

## The animation clock wraps

- Every `float` seconds value the sketch animates by comes from `animSecondsCpp(ms)`
  (`codegen/player/masterSpeedCpp.ts`), which masks the milliseconds to `ANIM_WRAP_MS` (2^23, about
  2 h 20 min). That covers `t` in the normal sketch, the show's unit clocks and control-graph time, the
  player's song, motion and entry clocks, Noise Signal and the Game of Life trail. Never write
  `millis() / 1000.0f`: a float of seconds since power-on steps in 16 ms quanta by day two. The power of
  two divides 2^32, so `millis()` rolling over at 49.7 days lands on a wrap.
- `t` therefore moves backward once per wrap, as it already did when a player track starts. A reader
  that keeps state across frames must say what that does to it:
  - **Phases restart.** `speedPhaseCpp` reseeds at `t * rate`, `driftPhasesCpp` and the AnimARTrix
    phase return to zero. The jump lands on the same frame as every stateless `sin(t)`.
  - **Timers carry on.** Sunrise counts running seconds from forward steps of `t` only (`stepSunrise`).
    Lightning and Dance Flash restart their schedules; ring pools drop rings born after
    `t` (`dropUnborn`).
  - **Clamped steps** (`max(0, t - last)`: pass clocks, trail fades, Frame Feedback, simulations) lose
    one frame and need nothing.
  - **Anything timed by `millis()` itself** (slideshow dwell, Timer, Metronome, Tempo Clock, envelopes,
    the Gauge peak hold) never sees the wrap. Time a hold or peak in whole `uint32_t` milliseconds, not float seconds.
- The preview never wraps, but its twins (`speedPhase`, `advanceDrift`, the AnimARTrix preview,
  `stepSunrise`, `stepLightning`, `dropUnborn`) follow the same rules on a backward `t`.
  `animClockNative.test.ts` runs the emitted clock across the first wrap, day 40 and the `millis()`
  rollover.

## Clock sync and board links

Design: [multi-board projects](../../design/multi-board.md).

- A Board whose `clockSync` is `leader` or `follower` is a network user (`usesNetwork`), so the one
  shared connection comes up from the Board alone, with the Board's identity. `boardSyncCpp.ts` emits
  the protocol (port 6464, `FLSY`, little-endian fields written byte by byte) once per sketch, with no
  node-id suffixes, and only what the role can reach: a leader has no offset or lock, a follower no
  broadcast, and the show mirrors and `_syncLocked()` exist only in a rotating show.
- **The datagram names its project, show and boot** (version 2, 28 bytes): the project's link id,
  which `boardPartition` copies onto every partition's Board, the hash of the show's pattern ids, and a
  boot id the leader draws once. A follower ignores another project, adopts show state only from its
  own collection, and starts its offset window again when the boot id changes. Both generators pass
  `boardSyncIdentity(nodes, patternIds)`; a project with no link id sends and accepts 0.
- `_syncNowMs()` is the only animation clock read when sync is on: `float t`, the Master Speed
  accumulator's `_tNowMs` and the show's `now` read it through `masterClockLoopCpp(emit, synced)` and
  the show's snapshot line, and nothing else changes. With sync off every generator's output is
  byte-identical to a graph without the property (`boardSync.test.ts`), so keep `millis()` as the
  default and thread the boolean rather than reading the Board again downstream.
- **A follower never steps its clock on a datagram.** A datagram can only arrive late, and a late one
  reads as a smaller offset, so the follower keeps the largest offset of each four-second window as its
  target and moves `_syncOffsetMs` toward it a millisecond a pass; only the first datagram and a gap
  past half a second (a restarted leader) are taken at once. On Wi-Fi the bootstrap turns modem sleep
  off for a follower (`WifiEmit.awake`), because an access point holds a broadcast for the next beacon;
  a wired follower never names `WiFi`.
- The service call follows the clock snapshot, so a new offset applies on the next pass. In a show it
  comes after the show's statics are declared, because the leader hands `cur`, `nxt`, the transition
  style, the transition flag and `phaseStart` to it; the follower adopts those before the dwell and
  pick logic, which is guarded with `!_syncLocked()`. A sequence owns its cursor and follows `cur` only;
  a cursor-driven show moves its cursor with the adoption, or the next pass steps it straight back. The
  SD/music player emits none of this: its clock is the track position.
- **Board links.** `peripherals/espNowLinkCpp.ts` turns a partition's `BoardLinkIn`/`BoardLinkOut` nodes
  into firmware; with none it emits nothing. Each link node carries the shared `BoardLinkContext` (link
  id, channel, board order, every sender's frame table) computed once in `boardPartition.ts`. A display
  slot takes one frame index per field (`fields: [{ id, kind, index }]`), chosen from its receivers in
  `build/boardLinkDisplay.ts`.
- The link C++ is three parts: `_lnkHmac` (mbedTLS or BearSSL), a portable codec that takes the time as
  an argument, and the radio. Keep the codec free of Arduino calls: `espNowLinkNative.test.ts` compiles
  it on the host with a reference HMAC and holds it to a TypeScript mirror of the frame.
- **Link frames are version 2.** The clock word carries Synced in its top bit, so a clock sent over a
  link reports Synced and Stale truthfully. A sender about to leave its channel sets the quiet flag
  (`f[6]` bit 1, value 2), and receivers then wait `LINK_QUIET_MS` before calling it lost. A board that also
  joins Wi-Fi parks its radio on the link channel between joins (`_lnkPark`); while a join holds the
  radio, it is deaf, and that silence is not counted against a sender.
- **A board that follows the router's channel looks on its last channel first.** `_lnkScanStart` scans
  that channel alone; if the network is not listed there, a sender sends its quiet frame and then scans
  every channel. With the network listed nowhere it falls back to the link channel, and a failed scan
  keeps the channel it had.
- The normal sketch receives right after the clock snapshot and stages sends as its last loop lines
  (inside a native multi-output pass too: staging is idempotent), transmitting after the frame. The
  templates read a link-in through the control graph (`boardLinkControlEmission`) and resolve link-outs
  in `templateControlRouting` (`boardLinkTemplate.ts`), so validation sees the same refusals; a sent
  pattern or track field joins the bound fields that switch the cursor and name table on. A panel fed
  over a link gets `waitingExpr`: OLED and colour panels draw the waiting screen and a segment module
  dashes while the sender is lost.

## Instrument sketches

- **Device telemetry** is one line format defined once in `src/state/upload/deviceTelemetry.ts` (the
  `FLS_STAT` marker, the 2 s interval, every key); `src/codegen/deviceTelemetryCpp.ts` emits it and
  `deviceTelemetryStore.ts` parses it. Keys are short and named, not positional; an unknown or absent
  key is ignored, so an older device still parses. The firmware keeps its state in plain statics and
  functions taking at most an `int` (prototype hoist). `boardSupportsTelemetry` gates emission to
  `esp32*`/`esp8266` (float `Serial.printf` and the heap accessors are ESP-only).
  `telemetryEmitFromSource` finds which draw buffers exist and whether touch is present by scanning
  the sketch for `_cdPanelBuf_*` and `_xptPoint(`; `withDeviceTelemetry` splices the calls into an
  assembled template sketch (the SD player).
  - The store is not its own serial client: `ingest(chunk)` rides the Output console's one serial
    connection (`uploadStore.startSerial` feeds it), because the helper holds the port exclusively.
  - "Nothing pressed this interval" is an absent `touchms` key, not zero, and must not be averaged.
  - `telemetryHeapSlopeBytesPerHour` is a least-squares fit over the run, refusing under 30 seconds or
    3 samples; `uptime` going backwards is a reboot and starts a fresh run.
  - Bench procedure and per-key table: [display budget bench](../testing/display-budget-bench.md).
- **Touch calibration is generated and uploaded outside the normal build path on purpose.**
  `src/codegen/sketches/touchCalibrationSketch.ts` is a fourth sketch generator (beside
  `cppGenerator.ts`, `playerSketchGenerator.ts` and `showGenerator.ts`), not selected by
  `resolveBuildMode` and never through deploy validation. It is built from one `TransportDisplay`
  node's own properties and flashed through `useUploadStore.getState().runUpload(sketch, undefined,
  { cache: false })`. It must bypass validation, because `findDeployBlockingErrors` refuses a screen-only
  graph for having no LED output, and the panels most in need of calibration are exactly those.
  `{ cache: false }` stops "upload last sketch" reflashing the instrument in place of the project. It
  reuses `tftDisplayHelpersCpp()`, `TFT_TOUCH_CPP_HELPERS`, `tftTouchIrqSetupCpp` and the font
  constants from the real display generators.
  - **Reported versus drawn.** The reported reading (`FLS_STAT touchx/touchy`) comes straight off
    `_xptPoint`'s raw output, untouched by any span (calibrating against the value being measured would
    be self-confirming). The corner mark drawn on the glass is mapped through the Touch node's own
    saved bounds (`calibrationSketchFor` in `touchCalibrationStore.ts`), so the dot shows what the
    current calibration makes of a press.
  - **Ownership.** `touchCalibrationStore.ts` owns the whole run (upload, open serial, capture, release
    the port); `transportTouch.ts` owns capture rules and never produces the wizard's `prepare` phase.
    `startSerial()` is fire-and-forget: it flips `serialConnected` synchronously but resolves only when
    the connection closes, so `prepare()` calls it as `void startSerial()` (awaiting it hangs the
    wizard on "Uploading...").
  - **Direction is a stored fact.** Bounds alone (`touchXMin`...) cannot say which way a digitiser
    counts: the repo's CYD reads 3850 at the left and 290 at the right. `touchCalibrationFromSamples`
    derives `touchFlipX`/`touchFlipY` from the four captured corners, and a flipped bound is never
    written as `xMin > xMax` (that breaks the sliders and `validateGraph`'s `xMin < xMax` check).
    Applying the flip happens in one place, `orientedTouchSpan`/`emittedTouchBounds` in
    `transportTouch.ts`; the browser mapper and all three generators (`cppGenerator.ts`,
    `playerDisplays.ts`, `customDisplayPanelCpp.ts`) read it, and `reversedTouchAxis.test.ts` asserts
    all three emit the same descending span. The emitted shape is `xFrom/xTo/yFrom/yTo`.
    `_xptPoint` in `tftTouchCpp.ts` refuses only an empty span (`rawXTo == rawXFrom`). Axis swap (raw X
    onto screen Y) is not handled, only reversal.

## Feedback loops

`src/codegen/emitOrder.ts` owns the ordering edges and the pruning. A wire ring cannot be emitted: `signalLoopIssues` blocks it over those same edges, so change the edge filters there, not in the generator.
