# Pattern nodes: contracts and parity rules

What each tiling, symmetry, simulation, string and network pattern node keeps
between the browser preview and the generated sketch, and where the two are
known to differ. Node cards own ports and knobs. The field type, formula
nodes and transform nodes are in the [field pipeline](field-pipeline.md).
Firmware evidence for every node here is in the
[pattern-node compile record](../reports/compile/patterns-and-shows.md#pattern-node-firmware-compile-checks).

## Rules every pattern node follows

The authoring rules (registry, evaluator and emitter tables, wire-then-property reads,
sanitising, un-normalised inputs) are in
[graph and nodes](../development/patterns/graph-and-nodes.md#node-authoring-and-property-inputs);
emission traps are in [firmware generation](../development/patterns/firmware-generation.md).
Each pattern node also:

1. Declares its primary input first (`spliceTargetPorts` uses declaration order) and
   takes a `CATEGORY_NODE_ORDER.field` place when it is a field node.
2. Reads every knob wire-then-property in the evaluator and hoists it in the emitter with
   the same literal, re-emitting each evaluator clamp as `constrain`/`fmaxf`.
3. Puts shared maths in one TypeScript module under `src/state/evaluator/` (or the node's
   directory) with constants exported once. A C++ helper longer than a few lines lives in
   `src/codegen/helpers/<name>HelperCpp.ts`, is emitted once behind a `needs<Name>` flag,
   and is lifted whole by a show (`SHARED_HELPER_BLOCKS`).
4. Never lets user text reach C++ unparsed. Hex patterns and point lists parse to numbers
   in TypeScript; invalid text draws the documented fallback on both sides.
5. Registers in `speedRange.ts` (0-1 speed/scale sliders), `STATEFUL_EXTRA_BYTES_PER_LED`
   in `src/utils/validateGraph.ts` (static per-LED arrays), the `patternRating.ts` type sets,
   and a help entry with a live example in `HelpModal/reference/<category>.ts`.
6. Tests an evaluator block (range, determinism at fixed `t`, each knob changes output,
   animation, reset on canvas resize), a codegen block per variant, and a native parity test
   where float rounding can diverge.

Append-only selects baked as firmware ids keep one ordered TypeScript constant
(`WALLPAPER_GROUPS`, the Fourier outline list) and derive the id from it.

## RAM and per-pixel cost

Own field buffers cost 4 bytes per LED and frame buffers 3. The table lists
only what a node adds.

| Node | Extra RAM per LED | Notes |
|---|---|---|
| Slice Tiling, Truchet, Symmetry, Frame Warp, Fractal | 0 | stateless |
| Turing Field | 8 (+ one row and column) | summed-area table plus state |
| Reaction Diffusion | 12 | three float arrays; V is the field buffer |
| Fourier Epicycles | 3 | trail; 12 bytes of flash per baked term |
| Fluid | 24 | six float arrays |
| Automaton | 2 | cells and next |
| String Particles | 3 per track cell | about 17 bytes per particle |
| Digital Rain | 12 per lane | |

## Slice Tiling

`SliceTiling` is a stateless field generator from Scandurra et al.,
*Procedural generation of geometric patterns for thin shell fabrication*
(Computers & Graphics 122, 2024, 103958): section 4 gives the recursively
subdivided polygon slice, section 6 the constrained vertex perturbation behind
Warp.

- `lattice` is hexagonal, square or triangular; `cells` is polygons across the
  canvas width (0.5-8). `rotation` (degrees) and `spin` (degrees a second)
  inverse-rotate coordinates before the cell lookup.
- `depth` 1-3 quarters the fan triangle per level: 4, 16 or 64 leaf bits.
  `symmetry` is rotational or dihedral (reflects alternate fan sectors).
- `warp` moves both radial split points to
  `clamp(0.5 + 0.3 * warp, 0.2, 0.8)`. The shared polygon-edge split stays at
  0.5, which keeps the tiling seamless.
- `morph` interpolates leaf-wise between pattern A and B; `edge` applies a
  barycentric smoothstep inward from solid leaf boundaries (0 is a hard fill).
- Twelve presets hold a pair of patterns at every depth. Custom mode takes
  `bits` and `bitsB`: hexadecimal with exactly `4^depth` bits (1, 4 or 16 hex
  digits), leaf zero the low bit. Invalid text is all-solid and never reaches
  C++.
- **Cell output.** One value per lattice polygon, 0.25 to 1, turning with its
  polygon; it ignores depth, preset, warp, morph and edge. `seed` shuffles it.
  Field Math (`field` multiplied by `cell`) before Field -> Frame gives each
  polygon its own palette colour. The 0.25 floor keeps a hashed-near-0 polygon
  from taking the empty slices' colour. The value is `latticeCellValue`
  (`src/state/evaluator/lattice.ts`): an integer hash of the polygon's lattice
  coordinates (triangle orientation folded into the key), exact in float32, so
  the sketch's `_latticeCellValue` returns the same number. Firmware writes
  `field_<id>_cell` only while a wire reads it, and the RAM estimate counts it
  by the same rule (4 bytes per LED).
- **Shared geometry.** `squareCell`, `hexCell`, `triCell` and `fanFold` in
  `lattice.ts`; pattern parsing, preset bytes and the leaf walk in
  `src/nodes/field/sliceTiling.ts`; C++ twin `latticeHelperCpp.ts`
  (`needsLattice`). Presets bake as two eight-byte arrays.
- Cost: one cell lookup, one `atan2`, up to three subdivision walks per pixel.
  Depth 1 suits 16x16; depth 3 suits 32x32 and larger.

## Truchet Tiles

`Truchet` outputs a scalar glow from motifs whose endpoints agree at tile
edges. Orientation comes from the same 24-bit lattice hash as Slice Tiling.

- Square lattices: quarter-circle arcs, midpoint diagonals, a four-corner
  Smith curve, 10 PRINT lines. Hexagonal: three alternating vertex arcs. A
  motif that does not belong to the lattice falls back to that lattice's arc.
- `reroll` (bool) increments a local epoch on each rising edge. `cells`
  0.5-8, `lineWidth` 0-0.5 (output `1 - smoothstep(0, lineWidth, distance)`),
  `scroll` -8 to 8 cells a second, `rotation` -180 to 180, `seed` 0-9999.
  `lattice`, `motif` and `seed` stay properties because they choose the
  emitted branch or hash family.
- `src/state/evaluator/truchet.ts` owns motif order, fallback, distances and
  the glow curve; `truchetHelperCpp.ts` (`needsTruchet`) is the twin and
  reuses `_latticeHashBits`. The hash is unsigned 32-bit on both sides.

## Wallpaper symmetry

`FieldSymmetry` (nearest sampling, hard scalar edges) and `TileSymmetry` (the
shared bilinear sampler) repeat their source through a wallpaper group.

![The fundamental domain used by each shipped wallpaper group](../images/symmetry-groups.svg)

- Groups, append-only: `p1`, `p2`, `pm`, `pmm`, `p4`, `p4m`, `p3`, `p6`,
  `p6m`. Square groups use the square cell finder; three- and six-fold groups
  use the flat-top hexagonal one.
- Controls: `group` (baked), `cells` 0.5-8, `rotation`, `spin`, `offsetX` and
  `offsetY` (cell units, -8 to 8). With `p1`, one cell and no rotation or
  offset, both nodes are exact identities. The input is declared first.
- Order per pixel: width-scaled lattice coordinate (cells stay regular on a
  rectangular canvas), rotate by `rotation + spin * t`, offset, find the cell,
  fold into the fundamental domain, read around the source centre.
  `p2`/`p4`/`p3`/`p6` reduce the polar angle; `p4m`/`p6m` also reflect to half
  a sector; `pm` and `pmm` reflect one or both axes. The fold is idempotent.
- One fold in `src/state/evaluator/symmetry.ts`; C++ twin
  `symmetryHelperCpp.ts` (`needsSymmetry`). The helper returns folded X/Y
  through float references, not a struct, because Arduino's prototype
  preprocessor hoists a function declaration above its struct.

## Turing Field and Reaction Diffusion

`TuringField` draws McCabe's multi-scale Turing patterns (not Gray-Scott).

- `reset` (bool): each rising edge increments an epoch and restarts from that
  epoch's seeded noise `worleyHash(x + 31*epoch, y - 17*epoch, seed) * 2 - 1`
  (exact in float32, so both sides start from the same bits).
- `speed` is iterations a frame (1-4); `stepSize` 0.01-0.2; scale `k` of `n`
  (finest first) steps by `stepSize * (k + 1) / n`, so coarse scales take the
  larger step (the finest-dominant alternative left the field as noise).
  `scales` 2-5 and `baseRadius` 1-8 are baked: activator radius
  `round(baseRadius * 2^k)`, inhibitor twice as wide. Output `(a + 1) / 2`.
- Step (`src/state/evaluator/turing.ts`, twin `turingHelperCpp.ts`,
  `needsTuring`): build a summed-area table of `a - mean(a)`; per pixel and
  scale read activator and inhibitor box means (the canvas is a torus); keep
  the scale with the smallest `|activator - inhibitor|` and step toward the
  activator side (below 1e-6 no move); stretch the state to -1..1 by its
  min and max (a range below 1e-6 is left alone).
- Small-panel rules: each radius clamps per axis to `(size - 1) / 2` (a wider
  box counted columns twice and drew stripes); a scale whose two boxes clamp
  to the same box is skipped (it would win with 0 and freeze every pixel).
  Radii under half the canvas mean a box wraps at most once per side.
- **Why a summed-area table:** separable blurs need a blur scratch, an
  activator array and a best-step array (16 bytes per LED); the table needs
  4 plus a row and column, and costs the same at radius 1 or 64.
- RAM: `TuringField: 8` plus `(W+1)(H+1)` floats (about 33 KB at 64x64). Five
  scales and four iterations at 64x64 is the heaviest field node, so the
  defaults are three scales and two iterations. No frame rate is measured on
  either board; start ESP8266 at 16x16 with one or two iterations. No RAM gate:
  a 32x32 fixture with Reaction Diffusion compiled at 88% of ESP8266 RAM and the
  capacity check prices the node exactly.
- **Parity.** Scale choice turns on near-ties, so one differently rounded
  operation changes which scale a pixel follows. The preview rounds to float32
  after every operation in the C++ order (a double-precision preview drifted
  within ten frames). Fused multiply-add is the other hazard (GCC fuses by
  default in the Arduino GNU dialect), so renormalisation is written
  `(a - mid) * scale` with no add after a multiply. `turingNativeParity.test.ts`
  compiles the helper with host `g++`, fused and unfused, and demands bit-exact
  state after 120 iterations on 16x16, 64x64 and a 30-pixel string; it is
  skipped without `g++`. No bench run has compared controller pixels.

**Reaction Diffusion companions.**

- Its V concentration is the `field` output. The sketch keeps V in the node's
  own `field_<id>` buffer (RAM: `ReactionDiffusion: 12` plus that buffer). PSRAM
  turns field buffers into pointers, so the copy into V uses an explicit
  `NUM_LEDS * sizeof(float)`. A multi-render sketch (`nativeMultiRender`)
  reuses one field buffer, so V is a static in each pass and is copied in
  every frame.
- `rdPreset` is `custom` (default, keeps saved feed and kill), `spots`,
  `stripes`, `worms`, `coral` or `mitosis`
  (`src/nodes/simulations/reactionDiffusionPresets.ts`). A named preset bakes
  its pair, ignores Feed and Kill and any wires into them, and
  `isPropertyEnabled` dims both knobs. The pairs are tuned to this solver,
  which diffuses at 0.16 and 0.08 a step (several times slower than the usual
  1.0 and 0.5), so they sit at lower feed than published tables. Each was
  chosen by sweeping at 16x16, 32x32 and 64x64.

## Fourier Epicycles

`FourierEpicycles` redraws a closed outline with a chain of rotating circles
from the outline's discrete Fourier transform.

- Inputs in order: `base` (frame), `color`, `harmonics`, `speed`, `scale`,
  `thickness`, `persistence`, `r`, `g`, `b`. A wired `color` wins over the
  channels.
- `outline`: `circle`, `heart`, `lissajous`, `rose`, `star`, `square`,
  `infinity`, `custom` (append-only; the first four are Path's curves from
  `src/nodes/shapes/pathShapes.ts`). `customPoints` is x,y pairs from -1 to 1,
  3-128 points, closed; anything invalid (non-number, odd count, wrong count,
  zero length) draws the circle. The inspector shows it only for `custom`.
- `maxHarmonics` (4-64) sizes the baked table while `harmonics` is wired. With
  `harmonics` fixed the table is `ceil(harmonics)` terms (`fourierTableSize`)
  and `maxHarmonics` greys out. `harmonics` (1-64, fractional) is the circles
  in use; the next circle draws at the fractional radius, so the morph is
  smooth. `speed` -2 to 2 turns a second; `scale` 0.1-1 of half the shorter
  side; `thickness` 0.5-4 px.
- `persistence` 0-1 is the trail half-life through `trailFadeSteps` /
  `trailFadeCpp` (1 is 2 s, 0 is none; see the trail rule in
  [graph and nodes](../development/patterns/graph-and-nodes.md)).
  `showCircles` draws guide rings; `showPen` draws the pen dot.
- **Transform** (`src/nodes/shapes/fourierOutline.ts`): 128 samples (curves
  even in parameter, polygons even by length); built-in outlines are centred
  and scaled to -1..1, custom keeps the author's coordinates. Keep c_k for k
  -64..63, drop terms below 1e-6 of the largest, sort largest first (ties by
  lower |k|, then positive), keep `maxHarmonics`. Terms needed: heart 9,
  Lissajous 4, rose 2, square 32; star and custom use all 64 and come within
  a hundredth. The table is computed in TypeScript, cached per outline, text
  and size, and baked as `static const float [n][3] PROGMEM` (12 bytes a term),
  so outline names and text never reach C++.
- **Per frame** with `turn = speed * t` wrapped: start from the base or black;
  walk the chain from the canvas centre drawing each circle as a thin ring at
  35% pen colour when at least half a pixel across; fade the trail (its own
  state, so base and circles never smear); draw the pen's path since last
  frame into the trail keeping the brighter channel, one splat per half pixel
  up to 64, each a fresh chain evaluation at an in-between turn (more than a
  quarter turn since last frame is a seek and draws only the new point); add
  the trail, then the pen head.
- **One-row canvas** runs the pen flat (`flatPathRow`): only the horizontal
  sum, sweeping the strip on the middle row, no guide circles, scale half the
  strip length (`sizingSide`). Two rows and up draw the full outline.
- **Parity.** Byte arithmetic is written out on both sides (FastLED `scale8`,
  `(c * (1 + s)) >> 8`, truncating casts, saturating adds).
  `fourierNativeParity.test.ts` compiles the block with host `g++` and compares
  120-300 frames on three outlines and a 60x1 strip; 1% of the canvas may
  differ for another libm's sine. Skipped without `g++`.
- Cost: `FourierEpicycles: 3` bytes per LED for the trail (it cannot fade the
  node's own buffer because that holds the base and circles). One sine and
  cosine per term per frame, plus up to 64 extra chain evaluations on a slow
  frame.

## Strings and rings: the track contract

A node built for a string or ring draws along a track.
`src/state/evaluator/stringTrack.ts` is the one place that maps a track
position to a canvas pixel; String Particles and Gauge use it.

| `track` | Positions | Canvas pixel |
|---|---|---|
| `row` | `WIDTH` | middle row, `(HEIGHT/2)*WIDTH + k` |
| `column` | `HEIGHT` | middle column, `k*WIDTH + WIDTH/2` |
| `ring` | `ringLeds` (3-4096) | `ringSampleMap(ringLeds, 0, 'cw', W, H)[k]` |

- The ring is the inscribed circle through pixel centres an LED Ring reads.
  The sketch builds its index table once at start-up with the same rounding,
  so it stays correct when the output is supersampled.
- `ledSource` is `match` for a new node: the first ring or strip LED output on
  the board partition sets the track and LED count
  (`src/state/output/ledOutputMatch.ts`). `custom`, and Match with no such
  output, read `track` and `ringLeds`. A node saved without `ledSource` is
  custom.
- A track wraps. `trackSplat` splits a sub-pixel position across two
  neighbours and the far one wraps.

**String Particles.** A pool of `count` (1-64) particles, about 17 bytes each
(float position, velocity, life, hue; one-byte kind). The trail is one byte per
channel per track cell: each frame scaled by `fade` (`scale8`), then each live
particle adds (`qadd8`), with the same integer maths in the preview.
`drift`: a dead slot respawns with probability `spawn`; power falls 1 to 0 and
drives speed, brightness and washout together. `meteors`: a noise bed, ambient
sparks at `0.3 * spawn`, and a fast meteor with three debris on each rising
edge of `trigger` (detected inside the node).
Known gap: the preview uses a seeded LCG and simplex noise, the sketch
`random16` and `inoise8`; structure matches, exact paths do not.

## Segment networks and millimetre string positions

**Positioned strings.** `stripLayout: 'positions'`
(`src/state/output/stringPositions.ts`) stores one `(x, y)` per LED in canvas
units, sampled bilinearly and baked as PROGMEM (4 bytes per LED).
`positionsMmPerUnit` (default 10, 1-200) is the length of one canvas unit on
the bench; the Build Diagram needs it for the physical span. The catenary
preset ignores it and sets `mmPerUnit = ledCount * pitchMm / arcLength(points)`
from the part catalogue's `pitchMm`. One point list and one scale; no second
coordinate system. A positioned string takes the full output card
(`PositionedString`: polyline, dots, span in mm) and the run-break rule does
not apply. A custom list with consecutive points closer than the LED pitch is
a Graph Health warning (`<output>-positions-spacing`), not an error.

**Network model.** A string laid along the edges of a planar graph (the
Chromancer model):

```ts
interface SegmentNetwork {
  nodes: Array<[number, number]>   // canvas units
  edges: Array<[number, number]>   // node indices, from -> to
  ledsPerEdge: number              // 2-100, same on every edge
}
```

- LEDs are the edges concatenated in edge order, each in its own direction,
  so the edge list is the wiring order. Positions are
  `from + (i + 0.5) / ledsPerEdge * (to - from)`, so a network is a generator
  of positions and sampling, the baked table, the LED Output pane, the player
  and the Build Diagram reuse the positioned-string path unchanged.
- `stripLayout: 'network'`; `networkPreset` is `hexagons` (16 nodes, 19 edges),
  `triangles` (10 nodes, 18 edges) or `custom` (JSON in `network`).
  `ledCount` is derived (`edges * ledsPerEdge`, `stringLedCount`) and hidden.
  Unparseable JSON falls back to hexagons (`source: 'fallback'`).
- Limits in `src/state/output/segmentNetwork.ts`: 64 nodes, 128 edges, 300
  LEDs (`NETWORK_MAX_LEDS`). Other strings reach 4096, but `ledsPerEdge`
  clamps silently, so raising the network ceiling would re-lay saved
  networks on builds already wired.
- Editor: `SegmentNetworkEditor` (`src/components/Canvas/`), opened by the
  pencil beside the `network` row; Apply writes JSON (`networkToJson`) and
  selects `custom`. The JSON stays the saved form.

**Network Ripple** (`NetworkRipple`, pattern, Simulations). Ripples start at a
node and travel edges. `ledSource` works as for String Particles and takes
`networkPreset`, `network` and `ledsPerEdge` from the matched output.

- Inputs `trigger`, `speed`, `rate`, `fade`, `palette`; properties
  `behaviour`, `startNode` (-1 random), `lifetime` 0.2-10 s, `width` 1-8,
  `seed`. At most 16 ripples.
- Behaviours: `straight`, `left`, `right`, `angry` (sharpest turn), `explode`
  (one ripple down every edge), `random`. A ripple never reuses its arrival
  edge unless it is the only one.
- A ripple advances `speed * dt` LEDs (speed 1 is 60 a second) and carries
  leftover distance across nodes; each is born one palette step (37/256) after
  the last. Rendering fades the node's frame by `fade`, then draws each head
  over `width` LEDs behind it at the network fitted to the pattern canvas
  (`fitNetworkToCanvas`, the output's own rule).
- The turning rule runs once per (edge, end) in
  `src/nodes/shared/rippleNetwork.ts` (`buildRippleTables`): the preview walks
  the tables and the sketch bakes them as PROGMEM, so both choose the same
  edge with no trigonometry on the device. Only `random` diverges (LCG vs
  `random16`). The frame persists (`PERSISTENT_FRAME_NODE_TYPES`).
- Cost: nodes 4 bytes, edges 2 bytes, adjacency `2 * edges` bytes, 12 bytes
  per ripple. No RAM beyond the node's frame buffer.

## Simulations, fractals and classics

Shared maths lives in `src/state/evaluator/`; helpers over a few lines emit
once behind a `needs` flag.

**Fluid** (`FluidSim`). Stam's stable fluids on a wrapping canvas
(`evaluator/fluid.ts`, twin `fluidHelperCpp.ts`, `needsFluid`). Per frame:
sources (Gaussian injection that also pushes up, a puff on a rising `trigger`,
force fields, buoyancy), then velocity (optional diffusion, project, advect,
project), then dye (optional diffusion, advect, decay by `dissipation`).
`quality` is 4-20 Gauss-Seidel passes. Velocity and dye clamp to four cells a
frame. Outputs: dye 0..1 and two velocity fields at `0.5 + v * 0.25`, so Frame
Warp can follow them. `buoyancy` makes the default plume rise. Velocity
outputs write only while a wire reads them. RAM `FluidSim: 24`. Known gap: the
preview accumulates in double per cell, the sketch in float32; no native
parity test.

**Fractal** (`FractalField`, `evaluator/fractal.ts`). Julia, Mandelbrot and
Burning Ship are escape-time sets (bailout |z|^2 above 16); Newton iterates
z^3 - 1. Escape returns `n / iterations` (or the smooth count); Newton returns
`(root + 1 - n / iterations) / 3`. Zoom 1 spans 1.5 units to the edge of the
shorter side; each set has its own origin (`FRACTAL_ORIGIN`). Iterations clamp
to 8-64; the capacity check prices RAM only, so that clamp is the only time
bound.

**Automaton** (`evaluator/automaton.ts`): `elementary` (Wolfram rule scrolling
down from one centre cell or a seeded row), `cyclic`, `brianBrain`
(encoded 0 off, 1 dying, 2 on), `sand` (grains slide a diagonal chosen by
parity of `x + y + step`). Output `state / (states - 1)`. Steps accrue on the
clock (`automatonStepDue`), at most one a frame; a rising `reset` or a canvas
resize restarts.

**Digital Rain** keeps head, speed and length per lane; `direction` picks
columns or rows, `rainIndex` maps lane and position to a pixel (a one-row
string runs along its length); flicker uses the shared integer hash.

**Gauge** (`evaluator/gauge.ts`): cells each own a slice of the 0..1 value. Bar
and dot lay them on an axis; ring and arc take the string-track pixels inside
the sweep. One coverage rule fills all four styles; `segments` makes whole
blocks. The peak marker holds `peakHold` seconds then falls a full range a
second, timed on the wall clock (`elapsedT` in the preview, whole `millis()` in
the sketch) like any hardware timer, so Master Speed and the animation clock's
wrap never touch it. Coverage becomes a byte with a 0.001 lift so a full gauge is 255.

**Classics** (Candle, Lightning, Heartbeat, Sunrise, TV Simulator) share
`evaluator/classics.ts` with one integer hash (`classicHash`), exact in float32
and float64, so both sides draw the same random numbers. Candle and Sunrise
are pure functions of time; TV Simulator counts cuts on an integrated phase;
the heartbeat is a Breathe curve (`src/nodes/generative/classics1d.ts`);
Lightning keeps a strike schedule (two to five flashes plus afterglow, next
strike 0.5-1.5 intervals away, `trigger` fires one now).

**Variants.** Pride 2015 `palette` is the rainbow at `none` (FastLED CHSV wheel,
`nodes/shared/hsvRainbow.ts`) and Kriegsman's colorwaves when a palette is
picked or wired. Fire `fireStyle: smoke` multiplies heat by `1 - 0.65 n` from a
second drifting noise layer (`evaluator/fireSmoke.ts`). Particles `luminova` is
up to eight noise-steered spiralling emitters (pool 240 in the sketch, dots
1.5x larger). `variantGoldens.test.ts` holds each default to hashes of the
pre-variant frames.

**Where preview and sketch differ.** Noise and Field Noise do not: their simplex
types run the `_snoise2` twin on both sides, and FastLED Noise (`inoise8`, Field
Noise's default `fbm`) runs FastLED's integer `inoise8` kernel on both sides
(`shared/integerPatterns.ts`). Fire smoke, Luminova and String Particles' bed
sample `_snoise2` in the preview and `inoise8` in the sketch (one noise unit is
256 in its fixed point), an approximation gap; Flow Field has none (both sides
use the `_snoise2` twin). Random draws in
Digital Rain, Automaton and Luminova come from a seeded LCG in the preview and
`random8`/`random16` in the sketch: a seed gives the same statistics, not the
same picture. The classics avoid this by hashing.
