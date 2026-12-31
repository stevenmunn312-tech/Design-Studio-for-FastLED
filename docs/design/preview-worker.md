# Preview worker: evaluating the graph off the main thread

The live preview evaluates the graph in one module worker for every graph that
passes a closed allow-list, and on the main thread otherwise. This note records
the architecture, the rules a node change must respect, and the measurements
that justified it (2026-11-25, Node/V8 with the real evaluator; repeat before
relying on a number).

**Status.** All four phases are built: store-free types, then audio and Master
Speed, then hardware inputs/MIDI/DMX/DDP, then shows and the Music Player. The
Touch node and the display panels stay on the main thread on purpose.

## Decisions

| Question | Decision | Why |
|---|---|---|
| What moves | The whole evaluation of a graph that passes the gate | Moving only field nodes needs two evaluators sharing a pass and is throwaway code |
| Live state | A snapshot every frame (about 12 KB, 0.05 ms to clone) | Mirroring stores is a second copy of each store's update logic |
| The graph | Changes only, by object identity; the worker patches its last copy | Cloning the Music Player's 100 collected patterns is 20 ms |
| Frame format | `Frame` stays `RGB[][]`; frames cross packed in a transferred `Float64Array` | Packing costs 0.07 ms at 128x128 against 9.8 ms to send objects; routed frames carry fractional channels (a 2x smooth average) |
| Where it is drawn | On the main thread, as before | It needs the frame anyway (Canvas 2D shapes, stage, ambilight, stream, node previews); `transferControlToOffscreen` is one-way |
| Lateness | The worker renders for the time the frame will be shown (next tick on the `frameGate` clock); one request in flight; if late, the main thread redraws the last frame | The preview stutters, the editor does not |
| Fallback | Today's main-thread path, chosen each frame | No `Worker`, worker not started or thrown, or graph fails the gate |

Measurements (field-warp starter, one hot pass): 4.0 ms at 64x64, 15.5 ms at
128x128 (11.6 ms in three Field Noise nodes); `structuredClone` of a `Frame`
of `RGB` objects 9.8 ms at 128x128, of the packed bytes 0.03 ms; a full pass's
outputs for node previews 17.9 ms (so the worker sends only what
`usePreviewStore` keeps, with frames and fields packed). Nothing needs
`SharedArrayBuffer`.

## The gate

`workerEvaluable(nodes, edges, groups)` in `src/components/Preview/workerGate.ts`
admits a graph only when every node, through every group and Pattern
Collection (`patternIds` followed like a Group's `groupId`), is an allowed type.
It is a closed list, not per-category, because a category can import a
store-reading helper (colour imports `toggleTapPress`, which reads
`useGraphStore` and `useDisplayRuntimeStore`).

- Allowed: the colour, composite, field, generative, graph, math, shapes,
  signal, simulations, audio, audioReactive, input, show tables, Formula
  Pattern, the LED output, Master Speed, Stereo VU, and any type with no
  preview (Board, hardware parts, mic and line input). Excluded
  (`WORKER_EXCLUDED_TYPES`): `SDVideo` (reads a cache the main thread fills
  from IndexedDB), `TouchInput`, the display panels (`TransportDisplay`,
  `InfoDisplay`, `SegmentDisplay`), the Performance Generator (draws the show
  from the main thread's playback and bake stores, rendering its collection
  nested in the pass), and Code (own worker).
- **Touch and displays stay on the main thread** because the display runtime
  (`displayRuntimeStore`) is written by panels, sampled by the Touch node and
  drawn from by the app; replaying those writes every frame and keeping two
  copies is not worth it for a bench project with a small graph.
- **A store read in the worker turns the worker off for the session** (console
  warning). The gate test is what prevents this: `workerGate.test.ts` spies on
  every store, evaluates each allowed type at its defaults wired and unwired,
  with the test signal off and on, and fails on any read of a field the
  snapshot does not carry (a negative control proves it can fail).
- Inside the worker the stores exist but are empty; a missed read would
  silently read defaults, so the test is the guard.
- A node that starts reading another store, UI field or main-thread cache must
  leave the list or join the snapshot. A new store the evaluator reaches joins
  `EVALUATOR_STORES` (`evaluatorStores.ts`, fourteen stores today, checked by
  `evaluatorStores.test.ts` against an esbuild bundle).
- A graph moving in or out of the gate (an edit) starts stateful nodes cold
  once.

## Files

| Piece | Where |
|---|---|
| Gate and allow-list | `src/components/Preview/workerGate.ts` |
| Blocked stores, and the list the test spies on | `src/components/Preview/evaluatorStores.ts` |
| One frame's evaluation, shared by both threads | `src/components/Preview/previewEvaluation.ts` |
| Protocol, packing, snapshot, handler | `src/components/Preview/previewWorker.ts` |
| Worker entry | `src/components/Preview/previewEvaluation.worker.ts` |
| Main-thread client | `src/components/Preview/previewWorkerClient.ts` |
| Loop's choice of path | `LEDPreview.tsx`, the `loop` function |
| Names and screen designs without the graph store | `src/state/graphReader.ts` |

## Live state

- Each request carries the data of the audio and decoder-audio stores, the
  hardware-input, MIDI, DMX and DDP stores, `usePlayerTransport` (whole), the Web
  Remotes' controls (module maps, `snapshotWebRemotes`; presses are released after
  `post` like beats), the
  test-signal switch, and of `useGraphStore` only `graphs` and the names a show
  publishes (`snapshotLiveState`, `LIVE_STATE_STORES`, `LIVE_FIELDS` in
  `previewWorker.ts`). The handler `setState`s them before the pass, so nodes read
  them exactly as on the main thread. `plainData` keeps maps, sets and typed
  arrays. The local track's position is a clock function on the main thread, so
  the snapshot sends its reading (`playerPositionMs`).
- **Beats** are released when the snapshot is taken (`consumeLiveBeats` after
  `post`) and only by the main-thread pass otherwise, so each beat is in
  exactly one pass. A beat seen in the worker returns as `sawBeat` and the
  answer then carries every node's ports so previews publish on that frame.
- **Master Speed, the VU and a Web Remote's live values** come back on every
  answer (`liveOutputs`). Live values are a list by place, so the loop drops an
  answer whose graph held another list (`answeredNodes`). A
  group open on the canvas runs in the worker too: the main thread resolves the
  root graph's audio source (`openGroupAudioKind`) and the worker binds the
  group's audio inputs (`openGroupInputsFor`).
- **The one write that returns.** A Music Player or Performance Generator
  presses the transport through `dispatchControls`; the handler swaps it for a
  collector (`CAUGHT_ACTIONS`), returns the presses as `playerCommands`, and the
  loop makes them on the main thread. The gate test treats that action as the
  one store action an admitted node may call. A node that starts writing any
  other store needs the same treatment. A press during the hand-over (both
  threads evaluating before the worker's first answer) can land twice.
- **The terminal frame unpacks only when read** (`terminalFrameTap` takes a
  function); unpacking every frame cost more than evaluating the microphone
  starter on the main thread.
- **Latency.** Time-driven animation adds none. Live inputs show one step
  later (17 ms at 60 fps). The decoder holds its analysis that step less
  (`setPreviewPipelineMs` in `src/audio/analysisDelay.ts`), absorbing it
  where the speaker delay exceeds the picture's 50 ms plus a step; on a wired
  laptop decoded music is about 8 ms later, and the microphone a full step
  later. Listened 2026-11-25 on the microphone, in-app music and Music Player
  paths: judged fine, no further compensation.

## What stays synchronous

The recorder, pattern thumbnails, Studio Scores, show preview and nested
evaluation inside show and output nodes call the main thread's evaluator, the
same module the worker loads, with its own state namespace (`__output_pass_*`
for the live preview lives in the worker while it runs). Each outermost
`evaluateGraph` or `evaluateGraphFull` call is one frame-pool pass
(`withFramePass`), so these recycle their frames as the live preview does; a
nested call shares its caller's pass. The live stream publishes the frame that
is shown.

## Constraints

- **Parity.** The worker loads the same evaluator modules. A test runs the
  worker's handler in Node on the field-warp, microphone (Beat Detect, eight
  steps and two beats), input (pot, motion, MIDI, DMX, DDP) and Music Player
  (local track, Player Controls press made once) graphs and compares unpacked
  frames, every node's outputs and transport presses with the main thread.
- **Trust.** `trusted` travels with each request and the evaluator applies it
  through groups and patterns.
- **One clock.** The main thread keeps the clock, pause and Master Speed, and
  asks for a tick advanced at that speed. The worker never reads its own clock for animation
  (`performance.now()` has a different origin).
- **No store import in the evaluator.** An evaluator module never imports
  `graphStore.ts` at runtime; `evaluatorStores.test.ts` fails if the store or
  React Flow reaches the worker.

## Bundle and cache

The worker is 1.41 MB minified (344 KB gzipped) in a production build, down
from 2.44 MB before the graph store was cut out. It is in the PWA precache
(`vite.config.ts`, entry-size limit 3 MiB; the build fails above it), so it
works offline from the first visit and starts the first time a graph
qualifies. Until its first answer the main thread evaluates, so the preview
never shows the idle sweep. What remains and why: board profiles and
capability data (about 340 KB, via the multi-board partition's onboard-Ethernet
check that `ledOutputMatch` needs), the part catalogue (183 KB, sensor
previews), the display asset catalogue (114 KB, display widget validation) and
the node library (190 KB); each would need a refactor of the module that owns
it. Memory: a second copy of the evaluator's pools and node state, at most the
live preview's size.

## Results (2026-11-25, `scripts/perf/profile.mjs --no-profile`)

| Scenario | Before the worker | After |
|---|---|---|
| 64x64 at 2x smooth, field-warp | 53.7 fps, 31 dropped, main thread 99% busy | 60.0 fps, 0 dropped, main thread idle |
| Drag a node over that | 23 fps (half-speed machine), 1155 dropped | 57 fps; 59.1 fps at full speed |
| Pan over the Music Player's 64x64 matrix, frame limit lifted (half speed) | 71 fps | 93-95 fps |
| Microphone starter | evaluator ran on the main thread | no evaluator on the main thread |
| Every other scenario | 60 fps | 60 fps |

Not measured: worker start-up time in the browser, real `postMessage` cost in
Chromium (the clones above stand in), Firefox and Safari, the desktop app,
and a real 2x smooth graph with groups. See the
[performance profile](../development/testing/performance-profile.md) for the
method.
