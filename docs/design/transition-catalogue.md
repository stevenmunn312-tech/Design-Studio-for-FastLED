# Transition catalogue

How an A-to-B transition style is defined, where its pieces live, and the
rules that keep the browser preview and the three generators drawing the same
frame. The show that chooses transitions is
[pattern shows](pattern-shows.md); this note covers what a
style is. The catalogue has 26 styles.

## The shape of a style

Every transition is an inverse per-pixel sample: for each output pixel, a style
decides where to read from A and from B and how to combine them. A style is a
pure function of `(A, B, t, W, H)`: no forward blit, no particles, no state.
Anything that cannot be one inverse sample (a correspondence morph, say)
needs a new decision first.

## Where a style lives

Missing one site fails quietly and differently each time.

| Site | What it is | Failure if omitted |
|---|---|---|
| `src/nodes/show/evaluate.ts`, `compositeTransition` (re-exported by `graphEvaluator.ts`) | Browser preview | Preview falls through to crossfade |
| `src/codegen/helpers/transitionHelperCpp.ts`, `COMPOSITE_TRANSITION_CPP` | Show generator and SD player, narrowed per sketch by `transitionHelperCpp(ids)` | Device crossfades where the preview does not |
| `src/nodes/show/codegen.ts`, the `Transition` emitter | A normal sketch's `Transition` node | Normal export crossfades |
| `src/codegen/performanceGenerator.ts`, `TRANSITION_IDS` | The numeric id | Style cannot be named in a show or pool |
| `src/state/propertyMetaTables.ts`, `PROPERTY_META.transitionType` | Option list and labels | Nobody can pick it |

Everything else is derived. `SHOW_TRANSITIONS` is `Object.keys(TRANSITION_IDS)`;
the node's chip grid and the `TransitionPool` picker read
`PROPERTY_META.transitionType.options` and render live thumbnails with
`compositeTransition`; the Performance timeline reads `SHOW_TRANSITIONS`;
`showGenerator` maps pool names through the same list. `isPropertyEnabled`
gates the variant properties (`direction`, `axis`, `tileSize`, `count`,
`turns`). Prefer extending a derivation over adding a fifth list.

`transitionType.options` and `SHOW_TRANSITIONS` must hold the same names in
the same order; `transition3d.test.ts` asserts it.

## Ids are append-only, dense and ordered

A style's id is written into exported `.show` files, so ids are never
renumbered or reused. The table must also stay dense and ascending, because
`performanceGenerator.ts` writes `TRANSITION_IDS[name]` (by value) while
`showGenerator.ts` uses `SHOW_TRANSITIONS.indexOf(name)` (by position). They
agree only while every value equals its index. A gap or reorder makes a
generated show pick a different transition with no error. If a gap is ever
needed, fix the position lookup first.

## A style reaches its endpoints geometrically

At `t=0` the output equals A exactly and at `t=1` equals B exactly, through
the maths. The evaluator may keep `tt <= 0` / `tt >= 1` fast-path guards, but
generators loop over a runtime `t` and cannot branch on it, so a style that
only lands via a guard diverges from firmware at both ends.

- Cube Rotate: a real cube's side face ends nearer the camera than its front
  started. Focal length `depth - 1` puts the face square to the camera on the
  screen plane at both ends.
- Split Flap and Page Turn: the leaf folds toward the viewer about the centre line
  on the screen plane, so it lies flat, unshaded and 1:1 at both ends.
- Slab Tilt: a hinge never moves, so B slides in over the tipping panel to end
  exact.

`transition3d.test.ts` checks the guarded endpoints and, separately,
convergence at `t=0.0001` / `0.9999` with guards bypassed. The second catches
firmware divergence; it asserts convergence, not equality, because depth
shading is continuous.

## Parity hazards

- **Rounding ties.** C++ `roundf` breaks .5 away from zero, JS `Math.round`
  toward +Infinity. Coordinates floor, and the one quantisation is explicit
  `floor(v + 0.5)`.
- **Quantising twice.** The depth shade is folded into the sampler's weights so
  a channel reduces to 8 bits once.
- **float vs double.** Generators emit `float`, the evaluator uses double; near
  a pixel boundary they can pick different source pixels. Inherent; do not add
  more precision-sensitive per-pixel state.
- **Restated constants.** The 3D family's shared parts (depth curve, rounding,
  unit sampler) live once in `TRANSITION_3D_HELPERS_CPP`, emitted by both the
  shared helper and the normal-sketch generator. Geometry up to Slab
  Tilt is transcribed three times. Later styles are written twice: the normal
  sketch lifts the shared arm with `transitionArmCpp`, whose arm must read A and B
  only through the samplers, which take a null buffer for an unwired side.

## What reads at LED resolution

The default frame is 16x16 (a large HUB75 panel is 64x32), where a perspective
divide gives about four depth slabs. Silhouette-driven styles work (a growing
rectangle, a narrowing card, a seam sweeping a cube, swinging panels, a tipping
slab); shading-gradient depth, multi-axis tumbles and sphere wraps become
noise. Cost is not the gate: `clockwipe`, `iris`, `ripple` and `spiral`
already run `atan2f`/`sqrtf` per pixel. LED String, Ring and Corkscrew are
effectively `H = 1`; styles degrade rather than blank, and tests assert a
one-row output still lights.

## Sampling

The 3D styles read bilinearly; older styles stay nearest-neighbour (they are
threshold reveals and axis-aligned scales that do not shimmer, and converting
them would restyle existing shows). Nearest makes a rotating edge crawl; four
weighted reads trade softness for temporal stability. Out-of-frame neighbours
clamp, so a turning surface keeps a solid border. An integral coordinate reads
exactly one pixel, so endpoint exactness survives interpolation. Bilinear still
aliases where a style minifies hard (the far side of a cube); fixing that needs
mip levels, not worth it at this size. There is no smoothing toggle, because a
show or the player composites from a style id and progress alone.

## Flash

`transitionHelperCpp(styleIds)` strips `case` arms a sketch cannot reach. The
show generator knows its pool and narrows; the SD player selects styles at
runtime and emits every arm. The narrowing scans for `    case N: {` at a fixed
indent, so a new arm must match that shape and keep braces out of comments.

## Not here

- Bilinear on the legacy arms (a decision, see Sampling; `zoom` is the only one
  that would clearly gain).
- A correspondence morph: authored feature lines need a human in the loop and
  optical flow between unrelated procedural patterns is out of budget and
  meaningless. A moment-matching morph (warp each frame toward the other's
  luminance centroid and second moment, then crossfade) would fit but breaks
  the pure per-pixel property, so it needs its own decision.
- A noise-displaced liquefy: the sides share no noise (`inoise8` vs TS), so it
  would need a bit-exact `inoise8` port or a shared analytic hash like `prnd()`.

## Adding a style

1. Check it reads at 16x16 from its silhouette, and what it does on `H = 1`.
2. Evaluator `eval*` function plus a `compositeTransition` case; read through
   `sampleUnitShaded` / `sampleShaded` unless the read is an exact identity.
3. `COMPOSITE_TRANSITION_CPP`: a `    case N: {` arm. A 3D style also joins
   `TRANSITION_3D_STYLE_IDS`.
4. The `Transition` emitter in `src/nodes/show/codegen.ts`: reuse the shared arm
   through `transitionArmCpp` unless the style has a variant property.
5. `TRANSITION_IDS`: next free id.
6. `PROPERTY_META.transitionType` in the same order; an `isPropertyEnabled` row
   only for a variant property.
7. Tests: endpoint exactness and guard-free convergence at several sizes, plus
   an assertion that identifies the style by where B appears (a coverage curve
   alone passes for anything that ends on B).
8. Render it before believing it: a vertical-bar test pattern is invariant under
   vertical compression and makes a tilt look like a wipe.
