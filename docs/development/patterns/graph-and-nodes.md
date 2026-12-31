# Graph and nodes

The graph model, workspace trust, evaluation, and the rules for authoring nodes
and the property inputs that let a wire drive a setting. Read it before working
in this area and record new patterns here, not in `CLAUDE.md`. Pattern-node
contracts are in [pattern nodes](../../design/pattern-nodes.md) and the
[field pipeline](../../design/field-pipeline.md). What a property input looks
like to the user is in [touch controls](../../design/touch-controls.md#property-inputs).

## Graph model and trust

- **`graphStore.ts` holds the store; its pure helpers live beside it.** It keeps
  `useGraphStore`, undo history, workspace loading and every function that calls the
  store, and re-exports the public names, so `from '../state/graphStore'` still finds
  them. In `src/state/`: `graphStoreTypes.ts` (`StudioNode`, `GraphState` and the rest),
  `rootGraphScope.ts` (`rootGraphNodes`, `withRootNodes`), `displayNodeSync.ts`,
  `boardNodes.ts`, `graphConnections.ts`, `graphGroups.ts` and `graphNodeHelpers.ts`.
  None of them imports `graphStore.ts`: a helper that needs `useGraphStore`, or one of
  the module's `let` variables, stays in `graphStore.ts`. The split of 2026-12-10 moved
  code only.

### Bundled patterns and the audio energy stage

- Bundled library ids are positional: append new seeds after existing shelves in
  `bundledPatterns.ts` so saved collections and ratings keep their targets. The
  Standard shelf ends with `STANDARD_LATE_SEEDS`, which opens with the website's
  featured patterns (`websiteFeaturedPatterns.ts`; add a featured pattern at that
  module's end), then DemoReel100, then the scenic matrix patterns
  (`bundledScenicPatterns.ts`, whose countryside scenes are Code nodes written in
  `scenicSceneCode.ts`). Keep new seeds after the original shelves and promoted user
  graphs. A promoted graph is merged into the bundle: the bundled entry is the
  only copy.
- **Slow patterns show every small step.** Two sources of a visible hitch, both
  avoided in the scenic patterns: turning a palette with Palette Transform resamples
  it into sixteen entries, so it jumps at each one (move the field through a fixed
  palette instead), and FastLED's 2-D `inoise8` can wrap from 0 to 255 (use a slice
  of the 3-D one). `bundledScenicPatterns.test.ts` measures frame-to-frame change.
- `bundledPatternWiring.test.ts` holds every bundled pattern to four rules: every
  node reaches the output, Graph Health reports nothing, names and ports match
  `fixtures/bundledPatternPorts.json` (a port change would drop a project copy's
  wires, so edit the fixture only for a new pattern), and the sketch generates.
- LED string recipes live in `bundledStringPatterns.ts` with `bestOn: ['string']`.
  Seed-level display tags beat the legacy name-based curation table; untagged means
  unrestricted display.
- Release audition scenes use `audioReleaseBuilder.ts`, whose range helper clamps
  before Map Range (which extrapolates). Test musical gestures with explicit
  `AudioSignal.structure` payloads; the rating tool's pulse scenario never emits
  buildups or drops.
- **Every bundled audio pattern ends with the shared energy stage**
  (`energyDynamics.ts`): brightness rises linearly with Audio Features' Loudness
  from a 0.05 floor at silence to full at the loud peak (0.3), and colour lifts
  over the louder half. No sparkle. Each pattern should be near-linear from 0% to
  100% volume; check with 0-100% reactivity sheets, not one track by ear.
  `bundledPatterns.ts` applies it to JSON and string seeds, the release builder in
  `finish()`, and promoted graphs at load. Retune it in its table. Two promoted
  slots (Peacock Mosaic Drift, Prism Fracture) hold it as saved `dyn*` nodes; edit
  those too, or `energyDynamics.test.ts` fails.
  - **It reads Loudness, never Energy and never a beat.** Energy comes from the
    spectrum, which FastLED normalises to each band's recent peak. Loudness is the
    input's absolute RMS on the VU scale (`audioLoudness`, `audio/stereoLevels.ts`;
    firmware `_audioLoudness`), so the Audio node's gain sets how loud "loud" is.
    Ranges fit a laptop microphone at gain 1 hearing room music (median near 0.09,
    peaks near 0.34). Decoded music publishes `loudness` on that room scale
    (`decodedLoudness`, meter x `DECODED_LOUDNESS_SCALE`; firmware
    `decodedLoudnessCpp`); a line input at line level holds the stage open until its
    gain comes down.
  - **Raw Loudness plus the stage's own Smooth**, not Audio Features' Level output
    (`nodes/audio/audioLevel.ts`: Loudness x Sensitivity, eased 0.15 s, clamped),
    which is for a 0-1 input; Level would change the tuned ranges and stack a
    second smoother. Audio Features' Silence reads the same loudness against a Gate
    (`AUDIO_SILENCE`), so a test payload without channel meters reads as silence:
    rating and release fixtures carry `leftLevel`/`rightLevel`.
  - Keep the response one short Smooth (a stacked smoother lagged the swell 0.6 s)
    and share one floor across patterns. `energyStageLoudness.test.ts` runs
    synthesised verse/chorus audio through the real analyser; the rating fixtures
    feed synthetic energy and cannot see this.
- **Map Loudness into speed over 0 to 0.3**, the room scale above, never 0 to 0.8 or
  0.9: that is the raw meter at line level, and in a room the pattern then stays near
  its slowest. `bundledPatternMovement.test.ts` fails any audio pattern that does, and
  holds a least movement and a most flashing for retuned patterns; add a pattern
  there when its response is retuned.
- **Pulse followers rise fast and settle slowly.** A band wired into a pulse input
  (Bass Rings, Audio Flow and Cascade, Treble Prism and Sparks, Spectrum Visualizer
  bands) gets its own Smooth with Response 0.08 and Fall 0.25; hue, speed and
  structure inputs keep the slow symmetric follower. The release builder does the
  same (`lightEnergy`); `patternLibrary.test.ts` holds the shelf to both.

### Registry, wiring and state

- Node behaviour is registry-driven through `NODE_LIBRARY`, with a matching
  evaluator, codegen, description/help and tests.
- A placed node with one obvious partner wires itself: sidebar add, canvas drop
  and bare right-click add call `autoConnectPlacedNode`, which uses
  `dropConnections` (`src/state/dropAutoConnect.ts`). It covers `audio`,
  `transitionset`, `patternset`, `playerparticles`, `music`, `datetime`, `dmx` and
  `image` ports, plus `frame` only between a show engine (Music Player, Pattern
  Slideshow, Performance Generator) and the LED output. An output wires to the
  only unwired input of its type and never replaces a wire; an input wires to the
  only source of its type (which may already feed others). Hidden hardware parts
  (the Board, the microphone an Audio node resolves to) are never partners. Add a
  data type there rather than special-casing a node.
- Zustand stores expose hooks plus imperative `getState()` for animation and
  hardware paths. Stateful evaluation is namespaced by graph/group instance so
  reused groups do not share state.
- Hardware belongs to the root graph and is queried through root-graph selectors,
  not the open pattern group.
- Persisted project and pattern formats froze at v1.0.0 (see
  [selects, units and names](#selects-units-and-names)).

### Trust

Trust follows where content came from, not which file carried it.

- `src/state/patterns/patternTrust.ts` remembers, in localStorage, each
  Formula/Code node and Art-Net `DMXInput` by type and settings (never position or
  id). A project is untrusted only while it holds one this machine has never seen.
  Shipped (`BUNDLED_PATTERNS`) content is known by definition.
- One `useGraphStore.subscribe` in `graphStore.ts` does the rest: while `trusted`
  it remembers everything in the project as it is made (how the user's own code
  becomes known); while untrusted it restores `trusted` once nothing unknown
  remains (how a load path's blanket `trusted: false` opens ordinary shared
  content trusted).
- **Load-bearing:** anything bringing unknown content in must set `trusted: false`
  in the same update, or the subscription remembers foreign code as the user's own.
  Pattern drops do so through `savedPatternUntrustsWorkspace`, a paste through the
  clipboard's `fromUntrusted` flag. An imported pattern can carry nested groups
  (`SavedPattern.groups`); `withRegisteredGroups` (`patternLibrary.ts`) installs
  them under free ids and lowers `trusted` in the same update when any is unknown,
  so every drop site passes a library pattern through it before the store action.
  A library import never calls `rememberContent`
  ([library sharing](../../design/library-sharing.md)).
- The one permission button is Run it in `TrustBanner` (`trustCurrentProject`,
  `src/utils/trustPrompt.ts`). Upload, Check capacity and Export Binary wait and
  focus it rather than granting permission, because each compiles the sketch,
  Code-node C++ included.
- A saved project's own `trusted` flag is believed only where its origin is known.
  `parseProjectFile` and the share-link load force it false; for the Projects
  folder the helper records the files it wrote outside that folder
  (`_projects_written_here` in `backend/storage.py`) and `list_projects` forces
  false on any file whose bytes differ, so a copied-in file opens as an import. A
  new way for a workspace to reach `loadGraph` must do the same.
- Tests: check all workspace nodes plus stored graph data (root nodes alone omit an
  open nested pattern). A test needing an untrusted project must give it unknown
  gated content and call `clearPatternContentTrustForTests`; `trusted: false` alone
  is corrected straight back to true.
- Library collections hold copies. `playCollectionWith` connects a new show player
  through the ordinary drop rules without replacing an occupied LED input. Updating
  a collection row keeps its group id and show profile while replacing content
  under the normal import trust rule (imported groups go through
  `withRegisteredGroups` first). `collectionPatternMatchesLibrary` compares
  authored content only (node id, type, properties, exposed inputs, edge endpoints;
  label and ports only for group-family nodes) with normalised group references,
  because `normalizeLoadedGraph` refreshes a library node's label and ports and the
  canvas adds `selected`, `dragging`, `measured`.

## Evaluation

### The preview worker

The live preview may evaluate a graph in a worker where every store is empty
except the live ones. Design: [preview worker](../../design/preview-worker.md).

- Each request carries the audio, hardware-input, MIDI, DMX, DDP and
  player-transport stores, the test-signal switch and the graphs' names
  (`snapshotLiveState`, `LIVE_STATE_STORES`, `LIVE_FIELDS` in
  `src/components/Preview/previewWorker.ts`). A show's transport presses are caught
  in the worker and made on the main thread (`CAUGHT_ACTIONS`); a node that starts
  writing any other store needs the same.
- Touch and display panels stay on the main thread. An evaluator module never
  imports `graphStore.ts` at runtime: it reads names and screen designs through
  `state/graphReader.ts`, and `evaluatorStores.test.ts` fails if the store or React
  Flow reaches the worker.
- `workerEvaluable` (`workerGate.ts`) admits a graph only when every node, through
  its groups, is a type whose preview reads nothing else. A handler that starts
  reading another store, UI field or main-thread module cache (as SD Video's does)
  must leave that list or add the field to the snapshot. `workerGate.test.ts`
  records every store and live field each allowed type reads; the worker makes any
  other read throw and turns itself off. A new evaluator-reached store joins
  `EVALUATOR_STORES`.
- Live state kept in module maps instead of a store is invisible to those spies,
  and the worker silently reads its own empty copy. The Web Remote's
  (`webRemoteRuntime.ts`) shipped that way: its controls never moved LED Output.
  Such state needs its own entry in the snapshot and a `previewWorker.test.ts`
  case that changes it between passes.

### Coercion, open groups and clocks

- **A float wired into a bool port is a switch at 0.5.** `portsCompatible` lets
  float feed bool; the evaluator's `input` coerces with `floatAsBool` (flagged in
  `buildEvalMaps`) and `cppGenerator.ts`'s `floatIntoBool` emits the same `>= 0.5f`
  in `boolExpr` and `floatExpr` (`FLOAT_TO_BOOL_THRESHOLD`, `nodeLibrary.ts`), so
  `num()`/`f()` see 0 or 1 on both sides. A Kick envelope wired to a Beat once
  fired every frame of its tail.
- **What a new wire may drop on is narrower than what a wire may carry.**
  `wireDropRefusal` (`nodeLibrary.ts`) is the one rule for drops, the drag
  highlight, Create Input and splicing. A bool drops on another bool, and on a
  number only where on and off read as 1 and 0 (`ON_OFF_VALUE_INPUTS`: Math, Smooth
  and the like), so Toggle into Smooth into Brightness fades and Toggle into Min Time
  is refused. A float drops on a trigger (`TRIGGER_INPUTS`), never on a switch.
  `portsCompatible` stays wider, so a saved wire keeps working. The control graph
  converts on the inputs the rule allows and refuses the rest.
- **A wireable switch** declares a bool port with the property's own key. The preview
  reads `input(id, key, setting)`; the emitter reads `sw(key, default)`, a plain
  boolean while unwired and the wire's C++ when wired. `pickCpp`, `whenCpp` and
  `bothCpp` (`cppLiterals.ts`) turn it into code and leave the unwired sketch as it
  was. Rows that depend on the switch check `wiredInputs` in `isPropertyEnabled`.
- A pattern group open on the canvas is evaluated on its own, with no Group node
  and no LED output. `LEDPreview.tsx` shows the subgraph's Group Output frame
  whenever the active graph has no LED output, and binds the project's live audio
  source to every audio-typed GroupInput through `openGroupInputs`
  (`src/state/evaluator/openGroupInputs.ts`, via `liveAudioSignal`). Non-audio
  GroupInputs stay unbound and consumers fall back to their properties.
- **Hardware timers use `elapsedT`/`elapsedTick`**, matching firmware `millis()`:
  Interval, Envelope, Tempo Clock, Noise LFO, Smooth, trigger timing, Palette Bank
  buttons and blending, Game of Life, Automaton, image playback, Gauge peak hold,
  the Timer node, and button debounce and repeat (Clock Display only draws a wired
  Seconds). Animation time can freeze without freezing a button or changing a
  timer's duration.
- **Master Speed scales the one shared time value `t`**, not each node's rate, so
  relative speeds hold. `src/state/player/masterSpeed.ts` accumulates
  (`t += dt*speed`), never multiplies (`t*speed`), which would jump every animation
  when the knob moved. `masterSpeedFromOutputs` reads the previous pass's speed
  (one frame of lag) so zero can be turned back up. The preview accumulates the
  same way, a frame's gap at a time (`masterSpeedOriginShift` is the part of the
  gap held back), so speed 0 holds `t` exactly still.
  `codegen/player/masterSpeedCpp.ts` swaps `float t = millis() / 1000.0f` for a
  static accumulator only when a MasterSpeed node exists, updating `_tSpeed` at the
  foot of the loop. A Pattern Slideshow keeps interval/transition state on unscaled
  time and passes an accumulated `animNow` only to pattern renderers; its Speed
  takes the slider or a bounded scalar wire, with the same one-pass delay. Music
  Player refuses Master Speed (its clock is track position). Behaviour:
  [pattern shows](../../design/pattern-shows.md#pattern-slideshow).
- **A node never animates as `t * rate` when `rate` can move**: multiplying the
  absolute clock re-scales every elapsed second whenever the rate changes, so a
  `speed` wired to audio jumps its phase by `t * delta-rate` each frame. Nodes
  integrate through `speedPhase(stateKey(id), t, rate, term)`
  (`src/nodes/shared/speedClock.ts`; twin `speedPhaseCpp` in `speedClockCpp.ts`).
  Both seed at `t * rate` on first sight and never clamp `dt`, so a constant rate
  reproduces `t * rate` exactly. Constants stay outside the phase (`t*spd*0.8`
  becomes `phase*0.8`); terms not multiplied by a rate stay on `t`. A new node with
  a `speed` or level-modulated rate uses it on both sides from the start. Emission
  rules: [firmware generation](firmware-generation.md#c-emission-hazards).
- The audio patterns in `AUDIO_SPEED_NODE_TYPES` (`nodes/audioReactive/audioSpeed.ts`)
  run at twice their Speed slider (`audioSpeedRate`, `audioSpeedRateCpp`), so the
  tuned rate of 1 sits at 0.5. Doubling is exact in binary: convert content by
  halving a saved value, or what sets a wired one (a Map Range's Out Min and Max, a
  group's `groupmul` constant), or a Math x0.5 on the wire when the source also
  feeds elsewhere.

### Un-normalised inputs

Most numeric inputs are not normalised. `num()` in `graphEvaluator.ts` passes a
wired value straight through, so a raw 0-1 band wired into Fire's `sparking`
(0-255), `ReactionDiffusion.feed`/`kill` (about 0.03-0.065) or `Starfield.count`
silently kills the effect. Only `speed`/`scale`-class inputs are denormalised
(`src/nodes/shared/speedRange.ts`: `SPEED_MAX`, `SCALE_MAX`, used by evaluator and
codegen; `audioFlowRange.ts` for AudioFlow). Wiring anything else needs an
explicit Map Range into the node's own domain.

`src/nodes/shared/signalRange.ts` drives Graph Health's warning. The target's domain
derives from `inputClampRange` (every denormalised input is a 0-1 slider, so a
non-0-1 slider means the number passes through untouched and no second list can
drift). The source's range is a fact in `NORMALIZED_OUTPUTS`, kept short and only
where unambiguous, since a false warning teaches people to ignore the drawer. The
repair (`GraphRepair` kind `signal-range`, action `'insert-map-range'`) runs
`insertMapRangeOnEdge` through the same `spliceTargetPorts` rule as a canvas drag, after checking the edge
still exists.

## Node authoring and property inputs

- **`nodeLibrary.ts` is the entry point for the property tables, not their home.** It
  re-exports them, so `from '../state/nodeLibrary'` still finds every name. The tables
  live beside it in `src/state/`: `propertyMetaTables.ts` (`PROPERTY_META`,
  `PROPERTY_META_OVERRIDES`), `propertyDescriptions.ts`, `propertyLabels.ts`,
  `propertyGroups.ts` and `chipsetOptions.ts`. A new property's control, help text, label
  and group go in those files. They never import `nodeLibrary.ts`: a table that needs
  `NODE_LIBRARY` while the module loads stays in `nodeLibrary.ts`, as
  `DERIVED_COLOR_CHANNEL_META` does. The split of 2026-12-10 moved code only.

### Layout, tables and sanitising

- A node's two implementations sit side by side: preview in
  `src/nodes/<category>/evaluate.ts`, firmware in the same directory's
  `codegen.ts`, each a table keyed by node type; `nodeTables.test.ts` holds every
  type to one table under its library category. A handler gets the pass's
  `EvalContext` (`src/state/evaluator/types.ts`), an emitter the `EmitContext`
  (`src/codegen/emitContext.ts`); each destructures only what it reads.
- Per-instance state is declared beside its node as
  `instanceState('name', new Map())` (`src/state/evaluator/memory.ts`), which puts
  it in the idle sweep and `resetEvaluatorState`; a plain module-level `Map` keyed
  by `stateKey` leaks. State held outside its maps (a Code worker, an AnimARTrix
  instance) registers a disposer with `onInstanceDisposed`; `memory.ts` imports
  only types.
- **Node and shared evaluator modules never import `graphEvaluator.ts` or
  `cppGenerator.ts` back**, not even for a re-export: the dispatch tables are built
  while those modules load, so a cycle reads a table before it exists. It shows
  only on an import order that reaches a category module first, which tests that
  load the evaluator first never exercise. Recurse into a subgraph through
  `ctx.evaluateGraph`.
- Every non-internal property has a tooltip: `propertyDescription(nodeType, key)`
  reads `PROPERTY_DESCRIPTIONS_OVERRIDES` then the global `PROPERTY_DESCRIPTIONS`,
  and `nodeLibrary.test.ts` fails on a property with neither (and on an override
  naming a property or input its node lacks). A global entry is for a key that
  means the same everywhere (`seed`, `palette`, `r`); a key whose meaning or range
  differs (`speed`, `decay`, `t`) gets a per-node override. A property edited by a
  bespoke body still carries a description (Help lists it). `FORMULA_LANG_HELP` is
  built from `formulaLang.ts` and `fastledShims.ts`; extend those, never the string.
- **Handlers and emitters read sanitised numbers.** `resolveNodeNumericProperties`
  (`nodeLibrary.ts`) runs before the evaluator, `cppGenerator.ts` and the control
  graph and makes every property with a numeric library default a finite number
  (expressions resolve, numeric strings convert, anything else takes the default),
  so a node may size an array from `Number(p.count)` without a NaN check. This
  holds only for a key with a numeric library default. A matrix-relative expression
  default is allowed only for a string that changes with the matrix (a bit pattern
  such as `bitsB` must stay text); `scalarExpression.test.ts` lists every
  expression default. `num()` and `floatExpr` keep a finiteness fallback for a key
  without one. A wired signal is not sanitised (firmware cannot intercept a NaN), so
  the preview passes it through too. Stored properties stay untouched.
- A bound that slider, preview and sketch all apply lives in one imported constant
  (`SPIRAL_ARMS` in `nodes/generative/limits.ts`, `FLOW_FIELD_COUNT` in
  `nodes/simulations/limits.ts`, whose `max` also sizes the static pool when `count`
  is wired). Three literals drift (Reaction Diffusion's slider ran to 30 steps while
  both sides stopped at 20). A wireable 0-1 level that becomes a byte is clamped before
  the cast: `(uint8_t)(x * 255)` wraps a wired 1.1 to 25 where the preview's `hsv()`
  clamps. Integer inputs are
  bounded then rounded once at the consumer on both sides.
- **A formula node is a family of four**, and a new one joins every member: the
  sandboxed parser (`compileNodeFormula` per-pixel, `compileScalarFormula` for
  Expression's `a, b, t, W, H`), the evaluator's `trusted` check,
  `TRUST_GATED_NODE_TYPES` in `patternTrust.ts`, `formulaValidator` in
  `validateGraph.ts` (deploy gate and diagnostic), the Code editor body in
  `StudioNode.tsx` with its 320 px width and `formula` row exclusion in
  `studioNodeChrome.ts`, and an emitter that falls back to `0.0f` or a blank frame
  when the parser rejects the text.
- An operation set selected by property lives in one module both sides import
  (`math/mathIdentity.ts`, `math/logic.ts`, `math/mapRange.ts`, `math/compare.ts`,
  `color/adjustColor.ts`) with the preview function, C++ expression and option list
  together, so the control graph's `scalarControlCpp.ts` and `colorControlCpp.ts`
  emit the same text as the normal sketch. Compare's hysteresis is a Schmitt band in
  the level domain; at 0 it is the plain stateless test and emits no state.
- Trigger's Toggle variant accepts boolean `on` and `off` commands as well as its
  rising-edge `trigger`: Off beats On, both override Trigger, state holds between
  commands, `initialState` is labelled Start on. The normal emitter and template
  scalar controls share `toggleCpp`.

### Property inputs

A runtime property that can carry a wire is a **property input**.
`src/state/propertyInputs.ts` is the one registry. A node declares
`propertyInputs` (property key to an input port it already declares) and
`defaultExposedInputs`; `StudioNodeData.exposedInputs` says which sockets a node
draws (bounded to declared ports on load). A number or switch input that shares
its id with a property is that property's wire and must be declared (undeclared,
the port drew as one row and the property as another, and a wire left the property
row editable while nothing read it). `propertyInputs.test.ts` derives the rule from
`NODE_LIBRARY`; math, signal, colour and field nodes that keep every input visible
list ports in `defaultExposedInputs`. Colour and palette ports stay rows.

- An **edge always overrides the list** (`exposedPropertyInputs`): a wired socket
  stays drawn through save, reload and collapse, and `setNodeInputExposed` refuses
  to hide one. A hidden socket is still a drop target: a noodle dropped on the
  property row (`data-property-input`, read by `NodeGraphCanvas`'s `onConnectEnd`)
  exposes and connects in one undo step. So does the input end of an existing
  noodle dragged onto the row (`onReconnectEnd`).
- Three derived readers follow the same rule, not `def.inputs`: `StudioNode`'s port
  rows, the canvas's accessible input count and `scripts/assets/node-cards.ts`. An
  exposed *action* input (`actionInputs`, a press with no property row, such as
  Palette Bank's Next/Previous or an LED output's Toggle blackout) is drawn as a
  port row in declaration order.
- A wire into a property the node currently disables is real but inert:
  `wiredPropertyIsInert` asks `isPropertyEnabled` through the port's property key
  and `GlowEdge` draws it dark (read from the target each render). A wired
  property's inline editor is read-only unless the source is a Touch widget's `out`
  port (`drivenByTouchWidget`), which makes it a remote through
  `touchControlDriver`/`writeTouchControlValue` (`wireFirstControls.ts`);
  `connectTouchControl` seeds the widget from the property's value when the wire is
  made ([wire-first controls](../../design/touch-controls.md#wire-first-controls)).
- An LED output's pair is `enabled` and (deliberately not `brightness`)
  `outputBrightness`, because controller brightness belongs to the Board on its
  native 0-255 scale. Both resolve wire, then field, through
  `ledOutputManualRuntime`/`ledOutputManualExprs`; nothing is emitted at identity.
  The SD player honours both (`playerConfigFromGraph` carries
  `outputEnabled`/`outputBrightness`; only a wire into them is refused there).
  `outputGamma` (1 is off; none on HUB75) is a static curve and the one non-linear
  step (`ledOutputGamma`), run before every dimmer on every side and replacing a
  trailing Gamma node; a multi-output blit applies it per pixel
  (`ledOutputGammaPixelCpp`). Runtime wiring:
  [player, shows and controls](player-shows-and-controls.md#controls-and-led-output-runtime).
- **Making any knob wireable takes all three parts**; fewer reintroduces a
  preview/firmware parity break (preview follows the wire, firmware ignores it):
  1. Declare the `NODE_LIBRARY` input plus its `propertyInputs` row.
  2. The evaluator reads it wire-then-property through
     `num(id, 'knob', props, 'knob', default)`, not `Number(props.knob ?? default)`.
  3. The generator stops baking it and hoists it to a per-frame local via
     `floatExpr` (`f('knob', 'knob', default)`), re-emitting any TypeScript-side
     clamp as `constrain`/`fmaxf`. An unwired knob folds to its literal in the
     local's initialiser.

  Make the evaluator clamp, the generator clamp and the knob's `PROPERTY_META` range
  agree: the slider supplied the bound before the port existed, so a half-applied
  clamp costs nothing until a wire supplies a value no slider could. A per-frame local
  read by only one emitted branch belongs inside that branch; for per-variant knobs
  buffer the variant's lines and emit a knob's local only if that text mentions it
  (Particles), not a hand-listed `usesX` boolean. A knob cannot be wired if it sizes a
  static array (a pool's `count`, `_rrx_<id>[CAP]`) or picks which block is emitted
  (Formula Points' `formulaType`). Check first whether the evaluator and generator
  already read the knob through `num`/`floatExpr`; some only lack the registry row.
- **A declared port's existence is not the contract; both sides reading it is.** This
  extends to a group of properties sharing one shape: a colour is r/g/b (or
  rA/gA/bA, rB/gB/bB), resolved by
  `channelColor(port, dr, dg, db, keys?)` in `cppGenerator.ts` (the whole-colour
  port wins when wired, an unwired channel folds to its literal, a wired channel is
  clamped and rounded `+0.5f` to match the evaluator's `byte()`).
  `gradientChannel(a, b, channel, t)` mixes two resolved `CRGB` locals and rounds as
  `Math.round` does. Channel ports are declared last, after the whole-colour port,
  so the declaration-order splice still lands on the primary input.
  - Channel metadata is derived: `DERIVED_COLOR_CHANNEL_META` gives `{slider, 0-255,
    step 1}` to any node whose `defaultProperties` carry a *complete* triple (names
    collide: `b` is blue on a colour node and a superformula operand on Shape
    Field); order is resolved override, derived, then global. The canvas draws each
    complete triple as one swatch (`rgbSwatches`, `studioNodeChrome.ts`); a channel
    row returns only while its socket is exposed or wired. Gradient Sampler declares
    no channel ports (Color A and B stay Touch-controllable through `colorChannels`).
  - The literal-fallback check parses `channelColor(...)`/`f(...)` out of generator
    source, so a helper that hides a default from that parse silently drops it.
- **A property input's `defaultProperties` entry must be the exact literal the code
  falls back to.** `propertyInputFallbacks.test.ts` reads the evaluators'
  `num(id, 'port', props, 'key', LIT)` and the emitters' `f('port', 'key', LIT)` out
  of `src/nodes/*/evaluate.ts` and `codegen.ts`, cross-checks each declared field
  against both, and compares evaluator literal to generator literal as parity
  (computed fallbacks are skipped; both comparisons refuse an empty parse). A field
  added only to satisfy `propertyInputs.test.ts`'s presence check with a different
  number silently changes every saved graph using the node. The same file derives
  which `pattern`/`show`/`output` nodes must declare
  `propertyInputs.palette = 'paletteIn'`: any with both a `paletteIn` port and a
  `palette` default.
- **Output folding** mirrors the exposure list. `defaultExposedOutputs` folds every
  other output; a folded output is drawn while wired or while the node shows all
  (`StudioNodeData.showAllOutputs`, the "N more outputs" button). `drawnOutputs`
  (`state/outputFolding.ts`) is the one rule, read by `StudioNode`, the accessible
  output count and the node cards. It is presentation only: the evaluator publishes
  every output. A per-item output that costs a line each (Touch Pad's Pad N, Keypad's
  Key N and Digit) is emitted only when wired, from the node's outgoing edges in the
  normal sketch and from the control graph's `ports` (no port set means all).
- A property whose enabled state depends on which *edge* targets its node is gated
  in `StudioNode.tsx`'s `LivePropertyControls`, beside the `wired`/`gated`/`locked`
  cases, never inside `isPropertyEnabled` (which sees only the node's own
  properties). `TransportDisplay`'s `tftLayout` always offers every layout plus
  `CUSTOM_DESIGN_LAYOUT`; having a design (`displayId`) is separate from showing it
  (`shownDesignId`, asked by every mount/evaluate/generate/validate reader). A fixed
  layout sets the design aside with its widget ports and wires kept (read at rest);
  `setAsideDesign.test.ts` holds this end to end. See
  [displays](../../design/displays.md#panel-ownership).

### Groups

- Group boundaries carry typed ports in both directions. `createGroup` creates one
  output per distinct outgoing source port (retaining fanout); the first frame stays
  `frame`. `GroupOutput.inputs` use the same ids. `evaluateGroup` evaluates all
  terminal ports with one memo, preserving a shared timer pulse. Authored
  `GroupOutput` terminals are not library definitions, so the hot-node walk includes
  them explicitly. Keep trust, root capabilities, elapsed time and the instance
  namespace on recursive calls. `groupSourceType` follows transparent boundaries for
  contact debounce (a computed pulse must not acquire debounce by passing through
  Group Input).
- `expandGroups` is the shared firmware boundary resolver; an unwired input removes
  its expanded wire so the property fallback stays. Never add flattening rules in a
  template generator. Pass the current registry through routing, validation and
  asset preparation; `useGroupRegistry` includes edits to an open subgraph.

- Several Group nodes can share one subgraph (copies of a group). Removing one
  reference (`ungroupNode`, `removeFromCollection`, `clearCollection`) releases the
  subgraph through `releaseGraphs`, which keeps it while any other Group or
  collection, or the clipboard, still names it; undo snapshots are ignored there
  and the debounced `pruneOrphanGraphs` sweep collects the rest.
- A Code node runs in a worker, so `evaluate` returns the last finished frame. A
  caller that renders back to back (pattern rating, render weight timing) awaits
  `settleCodeSandboxes(prefix)` after each render: the kept frame is then the
  previous render's result, not one from several frames back, and weight timing
  includes the worker's work instead of the cost of posting a message.
- A formula evaluates as the board does: arithmetic and maths calls round to
  `float` (`Math.fround`), a value is true when it is not zero (NaN is true, as in
  C), and the FastLED shims are the board's integers: `scale8` is
  `i * (1 + scale) >> 8`, `sin8`, `cos8` and `sin16` are exact ports of FastLED's
  tables (`lib8tion.ts`), and `beatsin8/16` cast their BPM and range to a byte or
  word and read the same phase maths as `beat16` (a plain BPM under 256 is shifted
  into Q8.8). A formula's beat runs on its clock `t`, not `millis()`, on both
  sides: the printer hands `t` to `_fbeatsin8/16`, which hold FastLED's beatsin
  bodies, so Master Speed and a Restart entry move the beat on the board too.

### Timing and rates

- **A rate that accumulates does so on the clock, never per pass.** Counter once
  added `rate / 60` per evaluation and ran with the frame rate; its ramp is now
  Wave's unipolar sawtooth through `speedPhase`. Time's `dt` is the time since that
  node's previous pass (0 on its first), measured on both sides.
- **A per-frame simulation multiplies each step by `passFrames`**
  (`src/nodes/shared/passClock.ts`, twin `passFramesCpp`): the 60ths of a second
  since its previous pass, 1 on the first, at most a quarter second after a stall.
  Starfield, Digital Rain, Flow Field, Particles, String Particles, Boids, Fire,
  Reaction Diffusion and Formula Points do so. By kind:
  - a share kept each frame (drag, decay) is raised to the frames (`keepOver`);
  - iterations carry their fraction (`passSteps`);
  - a per-frame chance is tried once per whole frame owed (`passSteps`), never
    folded into one chance a pass (that caps spawns at one);
  - a whole step that works a frame at a time (Fire's heat, Boids' steering,
    Reaction Diffusion's Steps) repeats per whole frame owed through
    `passStepFrames`, capped by `MAX_STEP_FRAMES` (four, full pace down to 15 fps);
  - a trail laid one dot a frame lays each owed dot at its own moment, already
    faded; a pass owing none (above 60 fps) leaves the trail unfaded.

  The preview reads a tick of exactly a 60th as one frame, so 60 fps steps byte for
  byte as before (`simulationClock.test.ts`, recorded frames).
- **A pattern's Beat input fires on its rising edge**, never every frame it reads
  true (Beat Flash, Beat Kaleidoscope, Ember Pulse, Kick Shock, Rain Ripples keep
  the beat they last saw). Envelopes and the FFT Analyzer, Percussion Detect, Audio
  Features and Frequency Band smoothers keep their share per 60th of a second on the
  wall clock (`nodes/shared/envelopeClock.ts`: `envelopeDt`/`keepOver` and C++
  twins), so a 30 fps Board responds as fast as a 60 fps one; a share of 0 follows at
  once. A drum pattern whose drums are triggers (Kick Shock, Percussion Blobs) plays
  the demo kit in `demoDrums.ts` while none of its drum ports is wired; a pattern
  whose band ports are levels shows on drop through 0.5 band defaults. Band and drum
  ports are `defaultExposedInputs`.
- **A band pattern** (bass, mids or treble ports) takes an optional Audio input,
  declared last. While it carries audio, each unwired band port reads its third of
  the spectrum, eased, as FFT Analyzer at its defaults would send it
  (`audioReactive/audioBands.ts`: `audioBands` wraps the pass's `num`,
  `audioBandsCpp` the emitter's `f`, keeping the `num(id, 'bass', ...)` and
  `f('bass', ...)` shape for the fallback parse). A wired band wins. Call
  `audioBandsCpp` before the emitter writes a line (it emits the easing block at the
  node's top level). An Audio wire carrying nothing (a group's unbound input) counts
  as unwired in the preview, because the sketch drops it on group expansion.
- **A trail is one knob, `trail`**: 0 leaves none, 1 the longest, a half-life on a
  log scale applied by elapsed time (Confetti, Juggle, Scanner, Flow Field, Ripple,
  String Particles, Game of Life, Formula Points; Fourier Epicycles' `persistence`).
  - `trailFadeSteps` and `fadeFrameToBlackBy` (`src/nodes/shared/trailFade.ts`) and
    `trailFadeCpp` map 1 to a 2 s half-life and 0 to none. They carry the unspent
    fade between frames and spend at least `TRAIL_MIN_STEP` bytes at a time, because
    FastLED's flooring `fadeToBlackBy` takes about half a level extra per call.
  - The fade steps a 60th of a second at a time, never once per pass, so every frame
    rate spends the same bytes. A pass over `MAX_STEP_FRAMES` fades once for all.
  - A float trail (Flow Field, Game of Life) multiplies by `trailKeep`/`trailKeepCpp`;
    a byte trail shorter than the canvas (String Particles' track) passes its length
    as `count`. Moving a node onto this changes its saved values' meaning: convert
    bundled and help values to the same half-life at 60 fps (`trailFromRetention`).
    Particles `decay` is the share of life kept per 60th, not a trail.
  - Trails keeps its cubed `1 - decay^3` per 60th through `timedFadeSteps`/
    `timedFadeCpp`. Color Trails fades inside its integer column pass (Trail length
    is a half-life in seconds, `colorTrailsHalfLife`, a log slider). Frame Feedback
    carries the unspent fade per ring slot: one carry spent on alternate frames
    would fade one echo chain twice and leave the other lit.
- **A slider's travel can be logarithmic; its value never is.** A `PropertyControl`
  whose range spans decades declares `scale: 'log'` (minimum above zero) and every
  control that turns the range into a position travels it by ratio: the node's
  `EditableRange`, a pinned deck fader with its MIDI learn and scene morph, a Touch
  Slider or Dial wired to it, a Web Remote slider. The stored, typed, wired and
  generated value stays in the property's units. Helpers: `src/state/rangeScale.ts`
  (`rangePosition`, `rangeValueAt`, `snapRangeValue`, `logTravelValue`), C++ twin
  `RANGE_SCALE_LOG_CPP` (`rangeScaleNative.test.ts`) and page twin
  `RANGE_SCALE_LOG_JS`, each emitted only where a log control is; a log LVGL Slider
  or Dial keeps its 0-1 place in its runtime and makes the value where read
  (`_rsLogValue`). Use log for durations and rates whose usual values sat in a
  linear slider's first twentieth (Color Trails' Trail length, Breathe's rate,
  Interval, Sequencer, the Music Player's and Slideshow's holds, Trigger's debounce
  and One Shot) and for pitch; thresholds, calibration, counts, ports and seeds stay
  linear. `rangeScale.test.ts` lists the log rows, so a new one is a decision. A
  pinned control or Touch widget copies the scale when made, so one made before a
  property turned log stays linear until re-pinned.

### Strings and one-row canvases

A string renders on a canvas one row tall, so a pattern that rises, falls or sizes
by the shorter side has nothing to work with.

- Fire and Digital Rain default to an `auto` direction that runs along a string and
  keeps a matrix's usual orientation, and Blobs sizes by a string's length; all ask
  `isRowString` (`src/nodes/shared/stringCanvas.ts`). The sketch resolves `auto` at
  generation time from the one canvas it renders, and per pass from `WIDTH`/`HEIGHT`
  (`IS_ROW_STRING_CPP`, folded per template instance) when outputs render on their
  own canvases.
- Centred coordinates change only on an axis exactly one pixel across:
  `centeredX`/`centeredY` (`state/evaluator/formula.ts`, twin `centeredCpp`) read 0
  there where the matrix formula gave -1. Shape Field, Path, Fourier Epicycles and
  Scale with matrix size by `sizingSide` (`SIZING_SIDE_CPP`), the strip's length where
  the shorter side is one pixel. Two rows and up keep the matrix formulas.
- A field on a strip is the middle slice of the 2D pattern; a moving point is not, so
  one row runs a point flat (`flatPathRow`, `FLAT_PATH_ROW_CPP`): Path and Fourier
  Epicycles drop the y reach and sweep the middle row (no guide circles for Fourier).
  Only `H === 1` counts. The sketch passes `(HEIGHT==1)?true:false`; on a single
  canvas it folds to a literal and `foldConstants` specialises `_fePen`/`_feTrail`.

### Palettes

- **A palette producer is a builder or a selector.** A builder emits its own
  `pal_<id>` `CRGBPalette16`; a selector resolves to a shared `paldef_<name>` preset.
  `PALETTE_BUILDER_NODE_TYPES` (`nodeLibrary.ts`) decides by whether the node carries
  a `palette` property (a selector names a preset, a builder makes one from inputs);
  `cppGenerator.ts`'s `paletteExpr` and `validateGraph.ts`'s RAM estimate both read
  it. A builder may offer a preset of its own under the name of the port that
  replaces it (Palette Blend's `paletteA`/`paletteB`, Palette Transform's
  `paletteIn`), read while that port is unwired. Palette Transform's Black point
  (`paletteBlackPoint.ts`) is a levels floor in whole bytes on both sides, emitted
  only while above 0. The browser's `Palette = string | RGB[]` (`ledColor.ts`)
  resolves at evaluation; firmware decides from the source node at generation time.
- **A palette lookup either wraps or holds its ends.** `samplePalette`
  (`ledColor.ts`) takes a *position* once round the palette (1 wraps to 0; right for
  a hue cycle; FastLED's default `LINEARBLEND`). `samplePaletteClamped` takes an
  *amount* (1 is the last colour; firmware `LINEARBLEND_NOWRAP`). Sampling a
  16-entry table at i/15 is taking amounts: a wrapping sample put every built-in
  palette's first colour in its last slot (`paletteStops16`), so the brightest values
  went dark on hardware while the preview looked right. `sampleStops`
  (`paletteCatalog.ts`) clamps; a caller wanting a cycle wraps first. A node whose
  position can mean either lets the author choose (`nodes/color/paletteMotion.ts`:
  Palette Sampler's Ends, Palette Sweep's Motion). Palette Blend reads its palettes
  entry by entry (`a[_i]`), as `ColorFromPalette(a, i*17)` smears entries. A field's
  value is an amount too (`evalFieldToFrame` clamps; Field -> Frame and Noise's frame
  output emit `LINEARBLEND_NOWRAP`).
  A pattern node states which it reads in one place: firmware through
  `paletteBlendCpp('position' | 'amount')` and the preview through `paletteLookup`
  (`src/nodes/shared/paletteLookup.ts`), so the two cannot drift apart.
- **A palette builder's preview hands downstream the 16-entry table its sketch
  bakes**, not its raw colours (Poline: `polineStops16`/`_polineStops16` blend the
  two neighbours of each sample point by integer arithmetic). Harmony Palette holds
  each harmony hue as a band with a short RGB blend into the next, never
  interpolating hue (complementary would become a rainbow segment); the sketch bakes
  `harmonyStopPlace` as two tables and computes only band colours through `_hsv`.
- **A Palette Bank change blends through a working palette.** The sketch keeps a
  static `CRGBPalette16` and calls `nblendPaletteTowardPalette` with `blend` as
  `maxChanges`, once per 10 ms of `millis()`, at most 32 steps a frame. The preview
  runs `nblendPaletteBytes` (`state/palettes/paletteBank.ts`, held to FastLED's by
  `paletteBlendNative.test.ts`) and outputs the 16-entry table while blending
  (`blend: 0` keeps the name and the cut). Index (`select`) jumps whenever its
  rounded value changes and on the first pass; Next and Previous step on from there,
  whichever moved last winning. Both sides round with `paletteBankChoice`; nothing is
  emitted for an Index left unwired at 0.

### Selects, units and names

- Floating-point frame reads share `sampleFrame` (`evaluator/frames.ts`) and
  `_sampleFrame` (`frameSampleHelperCpp.ts`); add edge policies or rounding there,
  not in a node. Field reads have their own pair in `field/fieldTransform.ts`
  (`sampleField`, `fieldEdge`, `fieldEdgeCpp`, with a mirror edge); see the
  [field pipeline](../../design/field-pipeline.md).
- A select whose values are baked as numeric firmware ids keeps one append-only
  ordered TypeScript constant and derives the id from it (`WALLPAPER_GROUPS`), so
  the browser fold and the C++ switch cannot assign different meanings to a saved
  name. Tests cover the geometry and every name-to-id emission; show codegen lifts
  the complete shared helper.
- **A unit is a property, never read off the value** (a wired LFO overshooting to 1.05
  must not jump to pixel 1). Shape, Text, Clock Display and Line use a Units select, 0-1 or Pixels (`nodes/shapes/positionUnits.ts`);
  pixels are pixel centres (the `center_x`/`max_x` convention); Units is never wired,
  so each sketch resolves it at generation time. `propertyMetaFor` draws a position as
  a 0-1 slider or, in pixels, a free number (Line's takes an expression).
- A rate that is not the usual 0-1 `speed` names its unit in its row and its socket,
  which must read the same (`portLabels.test.ts`): `spin (°/s)`, Polar Gradient's
  `spin (turns/s)`, `steps/s` (Automaton), `generations/s` (Game of Life),
  `steps/frame` (Wave Sim, Turing Field). A node's label column is about 82 px
  (some 14 characters), so a long rate drops the word "speed" and keeps the unit;
  the row's tooltip shows the whole label. Labels only: keys and saved values keep
  their meaning.
- A hue offset is `hueShift`, in degrees, on every node that carries one (Adjust
  Color, Hue Shift, Image, Beat Kaleidoscope), the wheel Hue Cycle, HSV -> RGB,
  Harmony Palette and Audio -> Hue speak. Sliders run -180 to 180 (Beat Kaleidoscope
  0 to 360). FastLED's 0-255 byte wheel is never a saved unit; a node that needs it
  converts when it emits.
- **Port ids follow one vocabulary**, and a port id is the property key it carries:
  bands are `bass`, `mids`, `treble` (never `mid`); a selector is `select`; an on/off
  input `enabled`; a turn `rotation`, its speed `rotationRate`; a colour input
  `color`; a pulse per subdivision `subdivision`. No abbreviation stands for a word
  another node spells out. `r g b h s v x y t` and `a`/`b` stay as channel and
  operand letters; an output named after a wire's job (`out`, `result`, `value`)
  keeps its family's name.
- **A node's type id is its label without spaces** (`TempoClock`, `TileSymmetry`), so
  help, canvas and save agree. The kept exceptions: `RTCInput`, `MatrixOutput`,
  `PatternMaster`, `TransportDisplay`, `InfoDisplay`, `ControlMap`, `BatteryModule`,
  `NoiseSignal`. **The save format froze on 2026-11-21:** renaming or removing a
  type, port or property fails `saveFormatBaseline.test.ts` and needs a migration, a
  raised `SAVE_FORMAT_VERSION` and a release note; there is no alias table
  ([cleanup record](../../release/versioning-and-releases.md#pre-v1-cleanup-record)).
- **Merging nodes.** A merged node keeps each old node's behaviour as a select value,
  not a lookalike (Fire `fire2012`, Noise `fbm`/`gabor`, Wave's `rateUnit`/`unipolar`/
  `offset` reproducing Counter and BeatSin exactly, Frame Transform's `mode`, Mirror's
  `radial` axis; `statefulSignalParity.test.ts`). Where the old nodes were one
  operation split by parameter, merge into one kernel (Field Transform) and put a
  rate beside each value (`rotationRate`, `offsetXRate`) rather than behind a mode. A knob only one value
  reads is gated by `isPropertyEnabled`; an emitter whose value needs a different
  block delegates to its own function (`fire2012Cpp`, `threeBandCpp`) before
  destructuring the context.
  - A select value that only approximated another becomes a built-in preset
    (`BUILT_IN_PRESETS`, `nodePresets.ts`, first in the node menu's Load preset):
    Noise's Simplex and Noise 3D are fbm settings (`NOISE_PRESETS`), matched by
    rendering. A removed value reads as the node's default.
  - Bundled content is converted, not migrated. A conversion that misses one graph
    fails silently (a wire to a missing port or an unread setting drops), so
    `bundledPatternIntegrity.test.ts` holds every bundled graph to the library,
    checking wires and settings against the node's definition, not the port list saved
    in the graph. When an input changes type, rewire its sources in the same change. A
    node another already computes exactly is removed (Lerp was Map Range with In 0-1;
    Gate was Switch with A as fallback). Where a promoted graph (kept byte for byte)
    uses a node that gains a new default mode, the absent key keeps the old behaviour
    (Audio -> Hue reads a missing `mode` as Weighted Sum while new nodes start on
    Balance).
- **Renaming a port** is clean only before the format freeze: change the definition,
  both implementations, the help entry and its live example, and every bundled
  pattern and starter that wires or sets it, then grep the old id.
- Pattern/field twins share their maths. Every Field Noise `noiseType` (its default
  `fbm` is the Noise node's `inoise8`, FastLED Noise) runs
  the Noise node's `evalNoiseFieldByType` (`generative/noiseField.ts`) and its twin
  `emitNoiseVariantCpp` (`noiseFieldCpp.ts`); Automaton's `life` and the Game of Life
  pattern share `stepLife` and `lifeGenerationCpp`. Add a Noise type there with a
  `FIELD_NOISE_TYPES` entry, not a second implementation.

### Network nodes, MIDI and misc

- A node that reads a shared resource through the local helper (DMX input's Art-Net
  or sACN listener, DDP input's pixel feed) is a *network* node on both sides, and
  the fact is asked, never compared: `dmxUsesNetwork`/`dmxNetworkProtocol`
  (`state/peripherals/dmxTransceiver.ts`), a Frame Stream's `streamUsesNetwork`
  (`nodes/output/frameStream.ts`), `usesNetwork` in `networkCpp.ts`, `networkUsers`
  in `validateGraph.ts`, the trust holds in `patternTrust.ts` and the Build Diagram's
  pin walk all read those helpers. The helper's one UDP listener parses both DMX protocols by header, so a
  protocol choice only sets the default port (`dmxListenPort`: the other protocol's
  registered port reads as this one's, so switching mode moves the port) and the sACN
  multicast join; the universe is `dmxListenUniverse` (reads sACN's missing universe 0
  as 1). The Web Remote joined through `usesNetwork` alone; `validateGraph.ts`
  excludes only it where it reports its own board finding.
- The preview's DDP and Art-Net/sACN listeners belong to `NetworkInputListeners`
  (`components/Canvas/`, mounted by `App`), which follows the trusted project's
  nodes. A node body never starts or stops one: bodies unmount on other tabs, and
  several nodes share one listener.
- A firmware source that never deploys (Web MIDI) and one that does (a DIN jack)
  share the MIDI node: `midiUsesUart` (`state/peripherals/midiSource.ts`) is what the
  emitter, preview-only warning, board partition and validation ask. The jack is the
  `MidiInterface` part, whose UART the allocator (`build/pins/uartAssignment.ts`)
  keeps clear of the radar, DMX512 and DFPlayer
  ([hardware](hardware-and-build-diagram.md)). The preview applies the sketch's
  Channel filter (`MidiEngine` keeps per-channel maps and `midiReading` picks, so
  evaluator and node body read one value); the body's note pad and CC slider send
  through `MidiEngine.play`, which reaches every node but no MIDI-learn capture.
- A node's `field` output is `field_<id>` in the sketch; any other is
  `field_<id>_<port>` (`ownField(port)`, `srcField` resolving by the port a wire
  leaves). A second output costs a whole buffer, so it is written only while a wire
  reads it and `estimateFirmwareRam` prices it by the same rule
  (`EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE`, derived from `NODE_LIBRARY`).
- Loop pacing is one helper, `loopPacingCpp` (`codegen/loopPacing.ts`), fed by the
  Board's `frameRate` through `controllerSettings`; `LEDPreview` gates evaluation to
  the same rate. A pacing line is recognised by `isLoopPacing`, not its text; see
  [firmware generation](firmware-generation.md#loop-pacing-polling-and-telemetry).
- `LedPartPicker` is the one control for an LED output's `partId` (node, setup
  wizard); it only calls `setLedOutputPart`/`makeLedOutputCustom`. Locked keys stay
  visible but disabled via `editableProperties` (`ledPropertyLocked`).
- **Match LED output** (`NetworkRipple`, `StringParticles`): `ledSource` is `match`
  for a new node and reads the first fitting LED output on its board partition live
  through `matchedLedProperties` (`state/output/ledOutputMatch.ts`), in evaluator and
  emitter alike; a missing key reads `custom`, so old saves keep their own fields.
  Read the matched properties, never the raw ones, in both handlers. `ledSource.ts`
  stays import-free because `nodeLibrary` imports it and `ledOutputMatch` imports the
  library.
- A rule the preview and the sketch both need is written once, as a twin: the
  preview's function beside the C++ string, in one module the evaluator and
  the emitter both import, with a test that runs the C++ against the function.
  Wave's shapes and level rule are `WAVE_SHAPES`, `waveShapeCpp` and
  `waveLevelCpp` in `nodes/signal/wave.ts` (`statefulSignalParity.test.ts`);
  Fire's heat grid is `firePrimaryLen`/`fireToXY` beside `fireGridCpp`/
  `fireXYCpp` in `simulations/fireDirection.ts`; the audio patterns' drift
  rates are `DRIFT_RATES` with `driftRate`/`driftRateCpp` in
  `audioReactive/driftRates.ts`. A comment saying one file "mirrors" another
  is the smell: the number or formula it describes can move on one side
  alone. Where a whole pixel loop cannot be a twin, keep its kernel in
  `shared/integerPatterns.ts` under a native parity test, and name the
  preview's function and file in the emitter's comment (`graphEvaluator.ts`
  no longer holds the handlers; they are in `nodes/<category>/evaluate.ts`).
