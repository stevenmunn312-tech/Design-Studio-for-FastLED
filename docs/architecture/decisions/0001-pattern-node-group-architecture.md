# 1. Pattern node-group architecture (two-tier dataflow)

- **Status:** Accepted
- **Date:** 2026-06-23
- **Deciders:** Project owner, Claude

## Context

Users wire nodes to design an LED effect, see a live preview and generate
FastLED C++. Two questions shape everything downstream:

1. **Dataflow or imperative?** Nodes produce and consume typed values
   (`color`, `frame`, `float`), or the graph holds control flow (a `Loop` node,
   a `leds[i] = color` write) that mirrors a hand-written sketch.
2. **How do effects compose?** The target workflow, by analogy to Blender's
   node groups, is to build a pattern from low-level blocks (numbers, math,
   `beatsin8`, colours, palettes, audio, shapes, text), name it, then use it as
   one node in a higher-level compositing graph that blends patterns,
   sequences transitions and takes hardware input.

## Decision

1. **The graph is dataflow, not imperative.** Pixel iteration and array
   indexing are not graph primitives; the code generator emits them, inside a
   node's codegen. Dataflow is what the preview already assumes (pure
   value-producing nodes, topologically evaluated per frame), "all LEDs blue"
   is three nodes instead of five, and a graph of hand-wired loops is C++ with
   extra steps. A per-pixel `f(x, y, t)` formula node is the sanctioned escape
   hatch, not a `Loop` node.
2. **One engine, two workspaces, via encapsulation.** A pattern group is a
   subgraph that outputs a `frame`. Named, it becomes a node
   indistinguishable from a built-in generator. The compositing workspace is
   itself a pattern graph whose generator leaves are user groups wired through
   blend and transition nodes. There is one evaluator and one code generator.
3. **Patterns are frames, not fields.** A pattern outputs a discrete `frame`
   (`RGB[][]`), not a resolution-independent field. LED matrices are
   low-resolution and field semantics add a conceptual rewrite for negligible
   benefit. (The later scalar `field` type is an intermediate layer that
   always ends in a frame; see the [field pipeline](../../design/field-pipeline.md).)
4. **Compositing is a graph with a sequencer node, not a timeline workspace.**
   Time sequencing ("A for 30 s, crossfade to B") lives in a `CrossfadeCycle`
   node that holds a small timeline of its inputs, which keeps one paradigm
   while giving a real timeline affordance.

## Consequences

- `evaluateGraph` and `generateCpp` serve both tiers; the architecture is
  additive.
- Codegen maps cleanly: each frame node renders into its own `CRGB buf_<id>`,
  the LED output copies the final buffer to `leds`, and groups are inlined into
  the root graph by `expandGroups` (the shared firmware boundary resolver).
- Boundary inputs of a group become `GroupInput` nodes and ports on the
  `Group` node, so external values (math, audio, a hardware knob) drive a
  group in preview and firmware; this is also how hardware-driven transitions
  are built.
- **Per-instance state.** Stateful nodes key state by instance path plus node
  id, never node id alone, or two instances of a group collide.
- **Group registry and recursion.** User groups register at runtime in a
  multi-graph store, and a group must not contain itself (a group-level analog
  of the value-level cycle guard).
- **Buffer memory.** Each layer costs `NUM_LEDS * 3` bytes, so composite
  blending and transitions must stay inside the target board's budget.

## Resolved questions

- **Node categories** group by the job the user is doing, not by output type:
  `input`, `audio`, `signal`, `math`, `color`, `pattern`, `field`, `composite`
  (displayed "Effects"), `show`, `output`, `note` (displayed "Tools"). The real
  type system is the per-port `dataType`. The `CATEGORIES` table in
  `src/state/nodeLibrary.ts` is the authority.
- **Serpentine wiring.** Buffers stay row-major in grid space; the LED output's
  `serpentine` toggle makes codegen emit an `XY(x, y)` helper and remap on the
  final copy to `leds[]`. Progressive layouts keep the fast `memmove`.
- **Custom palettes.** `palette` is `string | RGB[]` (a preset name or colours),
  `samplePalette` interpolates either, and codegen emits a `CRGBPalette16` for
  custom ones while presets map to FastLED constants.
