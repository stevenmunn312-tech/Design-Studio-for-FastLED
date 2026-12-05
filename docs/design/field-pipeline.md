# Field pipeline, formula nodes and transform nodes

The `field` data type and the nodes that make, combine, move and paint it;
the formula-driven generators; and the three nodes that move pixels (Frame
Warp, Frame Transform, Field Transform). Node cards own ports and knobs.
Tiling, symmetry, Turing, Fourier and simulation nodes are in
[pattern nodes](pattern-nodes.md).

## Why a field type

ANIMartRIX-style patterns compute a scalar per pixel from coordinates (trig,
polar conversions, distances, warps) and then look the scalar up in a palette.
The frame graph had no scalar layer. A `field` is a `Float32Array` of
`W x H` values in 0-1, row-major (`y * W + x`), with no colour.

```
FieldFormula -> FieldMath -> FieldTransform -> FieldToFrame -> MatrixOutput
```

- `field` has its own port colour; `portsCompatible('field', 'field')` is the
  only compatible pair. Field -> Frame is the only field-to-frame converter
  (Frame -> Field is the inverse), so palette choice is always explicit and
  field nodes stay palette-agnostic.
- In the sketch each field is a `float field_<id>[...]` buffer. A node's
  `field` output is `field_<id>`; any other output is `field_<id>_<port>`
  (`ownField(port)`); `srcField` resolves a wire by the port it leaves. An
  extra field output costs a whole buffer, so it is written only while a wire
  reads it, and `estimateFirmwareRam` prices it by the same rule
  (`EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE`).
- **A field value is an amount, not a position.** The palette lookup holds its
  ends (0 is the first colour, 1 the last) rather than wrapping: preview
  `samplePaletteClamped`, firmware `LINEARBLEND_NOWRAP`. Wrapping gave 1 the
  colour of 0 and made hard-edged fields vanish. Noise's frame output uses the
  same mapping.

## Nodes

- **Field Formula** (`FieldFormula`): a per-pixel expression, output `field`.
  Variables (`NODE_FORMULA_VARIABLES` plus `prev`, `px`, `py` in
  `src/nodes/shared/formulaLang.ts`): `x`, `y` (0-1), `px`, `py` (integer
  pixel), `cx`, `cy` (-1..1 centred), `r` (radius from centre, about 1.41 at a
  corner), `angle` (-pi..pi), `t` (seconds), `W`, `H`, wired `a`, `b`
  (default 0), `fieldIn`, and `prev`. Constants `PI` and `PHI`; a formula using
  `PHI` makes the sketch define it (`needsPhi`). The FastLED fixed-point shims
  (`sin8`, `cos8`, `sin16`, `beatsin8/16`, `scale8`, `qadd8`, `qsub8`, ...) come
  from the shared `src/nodes/shared/fastledShims.ts`; Custom Formula, Code and
  Field Formula accept the same vocabulary. Shims clamp and round to match
  `uint8_t` firmware, but patterns that depend on exact uint8 wrap-around
  differ slightly (the same caveat as Custom Formula).
- **`prev` makes the buffer persistent.** A formula that reads `prev` writes
  the buffer it reads back next frame, so decay, accumulation and feedback are
  one expression. `fieldFormulaReadsPrev` decides from the validated text, so
  other formulas cost nothing. Preview: `fieldFormulaState`, an
  `instanceState` map (never a pooled buffer), cleared on a Restart entry and
  by the idle sweep. Firmware: `ownField('field', { persists: true })` and
  `float prev=field_<id>[...]` before the expression; a show keeps it per
  pattern, `applyEntryReset` clears it on a Restart entry
  ([entry policy](pattern-shows.md#entry-policy)). RAM: counted in
  `persistentFieldBytes`.
- **Field -> Frame** (`FieldToFrame`): `palette` (or a wired palette),
  `brightness`, and `low`/`high` (wireable, Field Levels' remap through
  `fieldRange`, so a mid-range field such as noise can reach the palette's
  ends; at 0 and 1 the sketch reads the field straight). Firmware:
  `ColorFromPalette(pal, v * 255, brightness * 255, LINEARBLEND_NOWRAP)`.
- **Field Math** (`FieldMath`): `fieldOp` is add, subtract, multiply, mix, min,
  max or difference. An unwired A is zero; an unwired B reads the wireable
  `value`. `t` is the A-to-B crossfade, used only by `mix`.
- **Field Levels** (`FieldLevels`): `clamp01((field - low) / max(1e-4, high -
  low))`, then `steps` (1-16, 1 is smooth) and `invert`. With `low >= high` it
  is a hard threshold `field >= low`, the last step of a signed-distance
  morph.
- **Shape Field** (`ShapeField`): `shape` is one of `SHAPE_FIELD_KINDS` (rect,
  ellipse, polygon, rose, superformula); `fieldMode` is Fill (antialiased
  coverage), Distance (outline 0.5, interior toward 1, exterior toward 0 over
  `range`) or Falloff (distance from a point). Centres are 0-1, `size` is a
  fraction of the shorter side, `rotation` degrees, `spin` degrees a second on
  `speedPhase`; fractional `sides` morph. Only the chosen kind's knobs are
  read. Rose and superformula measure distance along the radius, not to the
  nearest outline point: fine for fill and glow, wrong for Shape's stroke,
  so the frame `Shape` node keeps three kinds. Recipe: Lerp two Distance Shape
  Fields with Field Math `mix`, then Field Levels at `low = high = 0.5` for a
  closed-region morph. Primitives: `src/state/evaluator/sdf.ts`, twin
  `sdfHelperCpp.ts` (`needsSdf`), shared with `Shape` so polygon maths cannot
  drift.
- **Geometry Field** (`GeometryField`): a curated closed-form field chosen by
  `formulaType`, with no ports: `fibonacciSpiral` (`turns`, `tightness`,
  `bandWidth`), `goldenTiling` (`density`, `phase`, a static ring-index offset)
  and `lissajousField` (`freqA`, `freqB`, `thickness`). `speed` is denormalised
  per variant (`GEOMETRY_FIELD_SPEED_MAX`). The firmware emits only the chosen
  variant (the variant is never wired), with every knob hoisted to a per-frame
  local. The maths is exact on both sides (`GOLDEN_RATIO` exported once), except
  `lissajousField`, which has no closed-form point-to-curve distance and
  samples the curve `LISSAJOUS_FIELD_SAMPLES` (48) times per pixel on both
  sides. Its two former variants `rose` and `superformula` are Shape Field
  kinds; saves using the old `FormulaField` id are not migrated.
- **Formula Points** (`FormulaPoints`, pattern, Simulations): a stateful
  point generator that outputs a frame and owns its persistence. `palette` is
  a property with an optional `paletteIn`. `formulaType`:
  `phyllotaxis` (golden-angle scatter, `r = sqrt(i / count)`, stateless),
  `lissajousPath` and `rosePath` (a comet; only the trail persists),
  `logisticMap` (running `x`, plotted around a ring) and `attractor` (de Jong
  map, bounded to [-2, 2] for any coefficients, presets `classic`/`swirl`/`web`).
  `speed` applies to the time-driven variants; `persistence` to the trail
  variants; `count` (8-300) to phyllotaxis, logistic map and attractor. State
  is keyed by `stateKey(id)`. Trail variants return their persistent buffer by
  reference and mutate it next call, so a test that compares two calls must
  serialise each result immediately. Firmware bakes only the chosen variant,
  function-local `static` state, and needs 8-digit precision on the golden
  angle so outer phyllotaxis arms do not drift from the JS angle.
- **Field Noise**, **Gradient Field**, **Field Blur**, **Wave Sim** and the
  Noise node's `field` output are plain field sources and filters; see the
  node cards.

Preview and firmware for `FormulaPattern`, Field Formula and Code share one
parsed grammar (no `new Function`); see [code node](code-node.md) for the
sandbox that runs pasted C++.

## Transform nodes

Frame Warp displaces a finished frame per pixel, Frame Transform turns,
scales, flips and slides a whole frame, and Field Transform (`FieldTransform`)
does both for a field. Each has one kernel per side. One node owns each job:
whole-frame moves are Frame Transform's (it absorbed Transform and Frame
Warp's zoom and rotate), every field move is Field Transform's (it absorbed
Field Rotate and Field Tile). Array, Frame Feedback and Tile Symmetry keep
their own offset, turn and scale because they repeat or feed back a frame.

### Frame Warp

`FrameWarp` reads the source at a different coordinate per output pixel; in
front of Frame Feedback it gives a Milkdrop-style swirl and smear without
importing projectM's expression evaluator.

- Inputs: `Frame`, `Offset X`, `Offset Y`, wireable `Strength` (0-8 source
  pixels). `Edges` is `clamp`, `wrap` or `black`; sampling `bilinear` (default;
  fractional reads stay stable) or `nearest`. Output pixel `(x, y)` reads the
  source at itself plus `((2*dx) - 1) * strength` and the same for y. An unwired
  offset reads 0.5, so with Motion `none` and no offsets the node is an exact
  identity.
- With neither offset wired, `motion` supplies the push: `swirl` (default),
  `ripple` or `turbulence` (plain sines in
  `src/nodes/composite/frameWarpMotion.ts`, spanning about -1..1 per unit of
  Strength, measured from the centre in half-sizes of the longer side). The
  phase is `motionSpeed` cycles a second integrated through `speedPhase`. One
  wired field turns the motion off; the other axis reads 0.5. A moving warp
  reads its phase, so the first-frame-only freeze never takes it.

### Frame Transform

`FrameTransform` (`src/nodes/composite/frameTransform.ts`) applies a turn,
scale, two flips and a slide, in that order; a destination pixel undoes them
in reverse. Rotate (degrees), Scale and Offset X/Y each have a Rate beside
them (degrees a second, percent of a doubling a second, LEDs a second), every
value and rate is a property input, and each rate is integrated through
`speedPhase` (terms `rotate`, `scale`, `x`, `y`) so a wired rate never jumps.
The Scale rate keeps the breathing zoom (`transformZoom.ts`), between double
and half the set Scale.

`mode`:

- **Exact**: whole pixels. The turn snaps to the nearest quarter turn on
  normalised coordinates (a turned picture stretches to fit a non-square
  matrix); the slide is `floor(v + 0.5)` on both sides and wraps. Every output
  pixel is a copy of an input pixel; Scale, Edges and Sampling are hidden.
- **Smooth**: any angle about the centre, scale, fractional slide, read through
  the shared frame sampler with its own edge mode (`black` default, `clamp`,
  `wrap`) and sampling.

On a square matrix a Smooth quarter turn lands on Exact's pixels. The sketch
emits nothing for a step the graph can never move (unwired value at rest,
unwired rate 0); a fixed Exact turn unrolls into quarter turns and becomes a
run-time loop only when a wire or rate moves it; a node with nothing to do is
a `memmove` that scratch sharing turns into running in place. Conversions
from the removed nodes: Transform's rotate and scale are Smooth with `nearest`
and `black`; its translate is Exact with the slide on the direction's rate;
Frame Warp's zoom and rotate are Smooth with the warp's edge and sampling.
`frameTransform.test.ts` holds each against a copy of the removed code and
both kernels against their C++ through `compileCppSnippet`.

### Field Transform

`FieldTransform` (`src/nodes/field/fieldTransform.ts`): a destination pixel is
pushed by `(2v - 1) * Strength` pixels from the Offset X/Y fields, turned by
Angle plus integrated Spin about the centre, zoomed (above 1 enlarges), then
tiled (Tiles X/Y, whole copies 1-8, from the top-left corner). `edgeMode`
resolves every read past the edge index by index: `clamp` (default), `wrap`,
or `mirror` (reflects alternate copies, repeating the edge pixel so copies
join without a seam). Reads are bilinear by default or nearest.

- The turn holds the edge unless Wrap is chosen (the old Field Rotate always
  wrapped and pulled far sides into corners). A pixel that tiles or a zoom
  below 1 squeeze several source pixels into averages an `n x n` grid of reads
  across its area, `n = ceil(max(tilesX, tilesY) / zoom)`, at most 4; with whole
  tiles and no turn that is an exact box average.
- The sketch emits only steps the graph can move (no push without an offset
  field, no turn while Angle and Spin are unwired at 0, no zoom at 1, no tiles
  at 1 x 1) and the read count is constant unless Zoom or Tiles is wired.
  `fieldTransform.test.ts` runs the emitted loop through `compileCppSnippet`
  against the preview for every edge mode and step.

### Shared sampler

Floating-point frame reads share `sampleFrame` in
`src/state/evaluator/frames.ts` and `_sampleFrame` in
`src/codegen/helpers/frameSampleHelperCpp.ts` (`needsFrameSample`). Each
bilinear neighbour goes through the edge policy independently and the
weighted RGB sum rounds once. Change edge policies or rounding there, not in
a node. The five 3D transitions use its scaled form so depth shading stays in
the weighted sum ([transition catalogue](transition-catalogue.md)). Field
reads have their own pair (`sampleField`, `fieldEdge`, `fieldEdgeCpp`). These
nodes allocate only their output buffer and keep no state beyond `speedPhase`;
Frame Feedback owns history.
