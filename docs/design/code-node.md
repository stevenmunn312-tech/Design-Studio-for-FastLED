# Code node

A Code node lets a user paste raw FastLED C++ (a loop body that writes into
`leds[]`) and have it compile into the sketch verbatim and approximate in the
live preview. It is the imperative, frame-filling sibling of `FormulaPattern`
(one expression per pixel, parsed by `src/nodes/shared/formulaLang.ts`).

The motivating idiom the node must accept as is:

```cpp
uint8_t dothue = 0;
for (int i = 0; i < 8; i++) {
  leds[beatsin16(i + 7, 0, NUM_LEDS - 1)] |= CHSV(dothue, 200, 255);
  dothue += 32;
}
```

## Decision

**The pasted FastLED C++ is the source of truth.** Codegen is near
pass-through (everything the snippet uses exists on the device). The preview
does the work: a lightweight C++-to-JS shim approximates the code each frame,
best effort, and anything it cannot handle degrades to an error banner and
the last good frame. Rejected alternatives: a stubbed preview with no live
render, and a bespoke shim DSL the user would have to rewrite code into.

## Shape

- Node `Code`, category `pattern`. Optional `frame` input (seed or fade an
  incoming frame) and a `frame` output.
- Property inputs `a` and `b` (floats, drawn by default), read by the Loop
  section as `a` and `b`. Both sides declare them in a block around the Loop,
  so a loop that declares its own `a` shadows the input; a name the Global
  section already uses stays the user's (`codeInputNames` in
  `src/state/codeInputs.ts`, read by emitter and sandbox). A field access
  (`px.b`, `p->a`) is not a use: it names a member, not the variable.
- Two editors: **Global** (`properties.globalCode`, file scope: helpers,
  persistent variables, palettes) and **Loop** (`properties.code`, inside
  `loop()`, writes `leds[]`).

### Codegen

`src/nodes/code/codegen.ts` pushes the Global section into `globalLines`
(between the buffer declarations and `setup()`) and emits the Loop section in
the node's block, aliasing `CRGB* leds = buf_<id>`, copying the `frame` input
into it when wired, otherwise letting it persist (global buffers, so
`fadeToBlackBy` trails accumulate on the device as in the preview). Names the
Global section already uses are left out of the `a`/`b` declarations.

### Duplicate names across Code nodes

Every Global section lands in one sketch file, so two Code nodes defining one
file-scope name block the build (`src/utils/codeGlobalValidation.ts`). Only
what the sketch will hold counts:

- Functions with different parameter types are overloads and are allowed.
  Names, spacing, defaults and a by-value `const` do not count; a list the
  check cannot read matches only an identical one.
- A name the cleanup passes remove, because no node uses it, is allowed.
- One pattern listed twice in a collection is written once and is allowed
  (both entries then share its globals on the board).
- One group used twice writes its Global section once per use, so its names
  still clash; the card says to use it once, not to rename.

A repeated identical alias, a prototype and anything inside a preprocessor
conditional are allowed. Where the check is unsure it lets the build through
and the compiler reports the clash.

## Preview

### Sandbox and trust

The compiled shim runs in a dedicated Web Worker
(`src/state/codeSandbox.worker.ts`), one per Code-node instance, because a
graph can arrive from a share link, an import or someone else's project and
`new Function` on the main thread would reach `window`, `fetch` and storage.
The worker bootstrap also closes `fetch`, `XMLHttpRequest`, `WebSocket`,
`EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel` and
sub-worker spawning before pasted code runs. The Code node runs only in a
trusted workspace (`trusted` in `src/nodes/code/evaluate.ts`; see
[graph and nodes](../development/patterns/graph-and-nodes.md#graph-model-and-trust)).
The Code node is excluded from the evaluator worker's gate; its editor reads
the sandbox error on the main thread.

The main-thread controller (`src/state/codeSandboxRuntime.ts`) keeps at most one
`run` in flight per instance (later ticks replace the queued next request) and
enforces `RUN_TIMEOUT_MS` (100 ms): a request that does not answer is
`worker.terminate()`d and a fresh worker spawns on the next call, which loses
the persisted `leds[]` (accepted: a runaway paste cannot hang the tab).
`evalCodeAsync` therefore returns immediately with the most recently completed
frame (blank on the first call), so the displayed frame can lag the render
tick by about a round trip.

Both sections cross to the worker separately and compile into a **factory**:
the Global section runs once in the factory body and the factory returns the
per-frame loop as a closure over it, so a global `uint8_t gHue` keeps its value
across frames like a file-scope variable, and a global helper sees `leds[]`,
`NUM_LEDS`, `WIDTH`, `HEIGHT`, `t` and the shim vocabulary. Editing either
section recompiles and re-initialises globals, as re-uploading would. The
transpile runs on the main thread (only compiled source crosses over) and
caches by `globalCode + code`.

### Transpile pipeline, in order

- **Comments and preprocessor.** Comments strip first, then the `fl::`
  namespace prefix. `#include` and `#pragma` are dropped. `#if`, `#ifdef`,
  `#ifndef`, `#elif` and `#else` keep only their live branch: a name the
  sketch `#define`d has its value (1 when bare) and every other name is 0, so
  a platform test (`defined(__AVR__)`, `FL_PLATFORM_HAS_TINY_MEMORY`) is false
  and the preview takes the branch a 32-bit board would. `#define NAME value` substitutes
  textually (an expression in parentheses); `#define NAME(args) body` becomes
  an arrow function; a bare `#define NAME` only counts as defined. A define or declaration
  of `NUM_LEDS`, `WIDTH`, `HEIGHT`, `leds` or `t` is dropped (the factory binds
  those). `PROGMEM`/`FL_PROGMEM` vanish and `pgm_read_byte(&tbl[i])` reads
  `tbl[i]`.
- **Function-scope statics persist.** A `static` in the Loop section is lifted
  to the end of Global, one in a helper to just above it, so it initialises
  once. Same-named statics in different scopes, or shadowing a global, are
  renamed `name__s1`, `name__s2`... A file-scope `static` loses the keyword.
- **Function definitions** become JS functions (typed arguments stripped,
  `const`, `&`, `*` and defaults handled; forward declarations dropped). A pasted
  `setup()`/`loop()` compiles as a helper nobody calls.
- **Casts and `sizeof`.** `(uint8_t)x`, `uint8_t(x)` and `static_cast` mask to
  the type's width; a C cast binds to the unary operand only.
  `sizeof(arr) / sizeof(arr[0])` is `arr.length`; `sizeof(<type>)` its size.
- **Declarations** become `let`/`const` with a JS shape per declarator
  (scalar zero values, `new Array(N).fill(0)`, a fresh `{ r, g, b }` per CRGB
  element, nested grids, brace initialisers padded to the declared size,
  `CRGB &px = leds[i]` aliasing, `for (CRGB &px : leds)`). The type vocabulary
  covers the C integer and Arduino names and the FastLED classes.
- **Integers wrap and truncate.** A scalar declared `uint8_t`, `byte`,
  `int8_t`, `char`, `uint16_t`, `int16_t` and friends is remembered by name
  across both sections, and each assignment masks to its width (`x += E` becomes
  `x = (x + (E)) & 255`; postfix `x++` keeps its value; signed types
  sign-extend). `int`, `long` and `int32_t` take `| 0` and `uint32_t`,
  `unsigned long` and `size_t` take `>>> 0`, so `int y = i / WIDTH` is whole as
  on the ESP32 targets modelled; typed `int` arguments truncate on entry, and
  `++`/`--` of them is left alone. A name also declared `float` or as a colour
  truncates only where it is declared as an integer. The right-hand side ends at
  the first `;`, `,` or closing bracket at depth 0. A `uint8_t` loop counter
  against a strip over 255 LEDs spins forever in the preview as on the board,
  and the run timeout reports it.
- **Colours are values.** `CRGB c = leds[0]` and `c = d` copy, `CRGB &c` and
  `CRGB &px : leds` alias, a by-value argument is the helper's own, and `+=`,
  `-=`, `*=`, `/=`, `%=`, `|=`, `&=` and `>>=` on a declared colour follow
  FastLED (`rgbOp`, `assignRGB`). `+ - * / %` on whole colours is reported as
  unsupported. `CRGB(...)`, `CHSV(...)`, `setRGB` and `setHSV` drop a
  fraction, as `uint8_t` does.
- **Timing macros.** `EVERY_N_MILLISECONDS/MILLIS/SECONDS/MINUTES/HOURS(n)` and
  the `_I` named forms become `everyN(k, n)` with `k` the macro's position across
  both sections; timers keep last-fire time in evaluator milliseconds
  (`t * 1000`, so Master Speed scales them), follow FastLED's `CEveryNTime`
  (first reach arms at now, re-arm from the fire time), support
  `name.setPeriod(x)` and `name.reset()`, and reset on recompile. A timing
  object (`CEveryNMillis tick(20);`, polled as `if (tick)` or `tick.ready()`)
  becomes the same `everyN` call.
- **`leds[]` writes** (JS cannot overload CRGB operators): `+=` is `addLed`
  (`qadd8` per channel), `|=` is `maxLed` (per-channel max, as FastLED's),
  `-=` is `subLed`, `=` is `setLed`; the index is bracket-matched
  (`leds[XYTable[i]]` works); `leds[i].r = ...` and reads are untouched. A
  declared `CRGB buf[N]` gets the same through `addPx/maxPx/subPx/setPx`.
  Member calls (`nscale8`, `fadeToBlackBy`, `fadeLightBy`, `setHSV`, `setRGB`,
  `addToRGB`, `subtractFromRGB`, `maximizeBrightness`, `getAverageLight`,
  `getLuma`) route through `rgbMethod`.
- **Named colours:** `CRGB::Red` becomes `crgbConst('Red')` against FastLED's
  HTML table (about eighty names; each call returns a copy).
- **Shim runtime in scope:** the fixed-point wave and scale helpers
  (`sin8`, `cos8`, `sin16`, `beatsin8/16`, `beat8/16`, `triwave8`, `quadwave8`,
  `cubicwave8`, `ease8InOut*`, `scale8`, `scale8_video`, `nscale8`, `qadd8`,
  `qsub8`, `blend8`, `lerp8by8`, `lerp16by16`, `sqrt16`) come from the shared
  `src/nodes/shared/fastledShims.ts`, so field-formula nodes accept the same
  vocabulary; plus `CHSV`, `CRGB`, `blend`, `nblend`, `random8/16`, `random`,
  `millis()`, `micros()`, `XY(x,y)`, `fadeToBlackBy`, `fadeLightBy`,
  `fill_solid`, `fill_rainbow`, `HeatColor`, `HUE_*`, `NUM_LEDS/WIDTH/HEIGHT`
  and `t` (seconds); and, for stock example sketches, bit-exact `beat88`,
  `beatsin88`, `scale16`, `cos16`, `dim8_raw`, `brighten8_raw`, `addmod8`,
  `inoise8` (two and three arguments, `lib8tion.ts`), `blur1d` and `blur2d`
  (`src/nodes/shared/blur.ts`, the Blur node's kernel), `memset8`,
  `GET_MILLIS` and a no-op `random16_add_entropy`. Sketch plumbing is harmless: `FastLED.show()`,
  `.setBrightness()`, `.delay()` are no-ops (`FastLED.clear()` blacks
  `leds[]`), `Serial.*` is swallowed, `delay()` returns at once, and `map`,
  `constrain`, `min`, `max`, `abs`, `sq`, `sqrt`, `cbrt`, `pow`, `exp`, `log`,
  `log2`, `log10`, the trigonometric functions and their inverses, `atan2`,
  `hypot`, `fmin`, `fmax`, `floor`, `ceil`, `trunc`, `round` and `lround`
  (halves away from zero) and `PI` exist, with their `float` forms (`sinf`,
  `sqrtf`, `fabsf`, `fmodf` and the rest). A literal's `f` suffix (`0.5f`) is dropped.
- **A user definition wins over the shim.** Every name the transpiled source
  declares is left out of the factory's destructure and the per-frame rebind,
  so a pasted `XY()`, `XYTable[]` or `fadeToBlackBy` is what both sections call.
- **Palettes:** `ColorFromPalette`, `fill_palette`, `CRGBPalette16/32/256(...)`
  constructors, `DEFINE_GRADIENT_PALETTE` (and the explicit
  `TProgmemRGBGradientPalette_byte` form), brace-initialised palettes (entries
  at `i*16`, rest black), `fill_gradient_RGB`, `fill_gradient` (hue walk,
  `SHORTEST_HUES` default) and `nblendPaletteTowardPalette`. `palAt`
  (`src/state/palettes/ledColor.ts`) reads an RGB[] as FastLED reads a
  `CRGBPaletteN` (entry `i` at `i*256/n`; `LINEARBLEND` wraps, `NOWRAP` holds,
  `NOBLEND` takes the entry); gradients resolve through `gradientPaletteStops`.
  The eight FastLED preset constants (`RainbowColors_p`, `PartyColors_p`, ...)
  are FastLED's own sixteen entries (`codePalettes`), not the Studio palettes
  of the same names, so a pasted sketch previews in the board's colours. A
  `TProgmemRGBPalette16` or `TProgmemPalette16` table reads as a
  `CRGBPalette16`. A `typedef`'d list of functions (DemoReel100's
  `SimplePatternList`) is an array of them.

### Errors

Errors never silently freeze the node. A compile error, a runtime error or a
timeout is recorded per instance and shown as a red banner under the editors
(`CodeError` in `StudioNode.tsx`, `getCodeError(stateKey)`); the last good frame
stays up, the loop keeps evaluating, and the banner clears when the code runs
cleanly. A timeout respawns a fresh worker with empty state.

## Known divergences and gaps

- Integer wrap covers assignments to named scalars only. A wide expression never
  stored back into a narrow variable (`CHSV(h + 300, ...)`, though `CHSV` wraps
  its hue), integer array elements (`heat[k] = (a + b) / 3` keeps its
  fraction), an integer division that is never stored (`x / 2 * 2`), an `int`
  function's return value, `px.r = 300` (clamps on packing rather than
  wrapping), AVR 16-bit `int`, and a name declared narrow in one place and wide
  in another are not modelled. A colour in a struct or array element is still a
  shared object when assigned across.
- An `#if` on a macro FastLED or the core defines (`FASTLED_VERSION`, a board
  name) reads it as 0, so the preview may take a different branch from the
  board. A function-like
  macro is an arrow function (arguments evaluate once, cannot expand to a
  statement list); an object-like define substitutes only into text after it in
  the same section or the Loop.
- Unsupported functions surface as the runtime-error banner: `inoise16`,
  `nscale8_video` on arrays, `sizeof` beyond the two idioms,
  template calls outside a never-called `setup()`, char literals in arithmetic.
- Pointer arithmetic on `leds` (`leds + 5`, `CRGB* const p(buf + 1)`), `CRGBSet`
  and a list of palette pointers (`&RetroC9_p`, `*(list[i])`) are not
  translated, so the XYMatrix, ColorTemperature and TwinkleFox examples do not
  preview as pasted.
- `blur2d` blurs the preview's own row-major grid; a sketch's `XYMap` argument
  is not consulted.
- Two statics of one name in sibling blocks of one function collide (they share
  a rename scope).

## Where it lives

| Piece | File |
|---|---|
| Definition and description | `src/nodes/code/definitions.ts` |
| Preview handler | `src/nodes/code/evaluate.ts` (calls `evalCodeAsync`) |
| Emitter | `src/nodes/code/codegen.ts` |
| Transpile, worker pool, timeout, `getCodeError` | `src/state/codeSandboxRuntime.ts` (`transpileSections`; `transpileCode` for tests) |
| Worker: bootstrap, factory, shims, palettes, `handleRunRequest` | `src/state/codeSandbox.worker.ts` |
| Colour and palette helpers shared with the main evaluator | `src/state/palettes/ledColor.ts` |
| Editors and banner | `src/components/Canvas/StudioNode.tsx` |
| Tests | `src/state/__tests__/codeTranspile.test.ts`, `codeSandbox.worker.test.ts`, `codeSandboxRuntime.test.ts`; codegen in `src/codegen/__tests__/` |
