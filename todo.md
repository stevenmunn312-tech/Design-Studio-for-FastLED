# Todo

Active steps only. 1.1.0 is released on GitHub, the website and the Microsoft
Store (2026-12-05). The open steps are the findings of the 2026-12-05 app
review, below; none is assigned to a release yet. Tick each when its outcome
is recorded where it belongs, and empty this file when they are done.

- **Bench and community testing** is in the
  [bench backlog](docs/plans/bench-backlog.md).
- **Deferred and follow-on work**, including macOS and Linux signing, is in the
  [post-v1 list](docs/plans/post-v1.md).
- **Completed release work** is recorded in the
  [changelog](CHANGELOG.md), the
  [support matrix](docs/release/beta-support-matrix.md), the
  [smoke tests](docs/release/clean-machine-smoke-test.md) and Git history.

## App review findings (2026-12-05)

A read-through of the whole app for weak implementations. Each step was traced
or reproduced during the review; **(seen)** marks the ones whose code was read
a second time, and the rest should be confirmed before they are fixed. Sizes
are S, M or L. Sections run from most to least harmful.

**A. Wrong result reported, or work lost**

- [ ] **A1 · A refused upload shows "Done" (S, seen).** `uploadSketch`,
  `uploadShow` and `copyToSdCard` (`src/utils/backendClient.ts:450`, `:603`,
  `:660`) never check `res.ok`, and `runUpload`
  (`src/state/upload/uploadStore.ts:862`) settles `working` to `done`. A busy
  port, a missing toolchain and a pulled SD card all end as success. Treat
  `!res.ok` as an error and require a positive success marker.
- [ ] **A2 · Open Project File overwrites the live project with the same id
  (S, seen).** `parseProjectFile` keeps the file's id
  (`src/utils/projectFileIO.ts:155`) and `upsertProject` replaces by id
  (`src/state/projectStore.ts:717`); "save first" saves into that id just
  before it is replaced (`MenuBar.tsx:533-551`). Open as a copy, or ask.
- [ ] **A3 · Two tabs overwrite each other without the helper (M).** `persist`
  (`projectStore.ts:675-685`) rewrites every project from this tab's memory,
  and the hide flush (`src/App.tsx:441-453`) runs changed or not. There is no
  `storage` listener. The Pattern Library `persist`
  (`src/state/patterns/patternLibrary.ts:159-165`) does the same.
- [ ] **A4 · A full localStorage loses saves silently (S stopgap, M/L real
  fix).** The project-list write fails in a bare `catch`
  (`projectStore.ts:417-444`) while five whole-workspace snapshots stay. Stopgap:
  clear snapshots, retry, and say so when it still fails. Real fix: project
  bodies and snapshots in IndexedDB.
- [ ] **A5 · Recovery snapshots are global, not per project (S/M, seen).**
  `Snapshot` has no project id (`src/state/snapshotHistory.ts:3`), so Recover
  can restore one project's graph into another. Do with A4.
- [ ] **A6 · Autosave has no maximum wait (S, seen).** Every graph or music
  store change resets the 10 s timer (`src/App.tsx:404`). Add a maximum wait
  and skip the write when the captured workspace is unchanged.
- [ ] **A7 · Project files get shallow validation; the Projects folder gets
  none (M).** `src/utils/workspacePayload.ts:9-23` needs only `id` and
  `nodeType`; `listProjects` (`backendClient.ts:730`) casts helper JSON as-is.
  A node with no `position` crashes the canvas after the project is made
  current. One `sanitizeProject()` for file open, share link and listing; load
  before making the project current.
- [ ] **A8 · Undo does not cover the Performance Deck (S/M).** Deleting a node
  drops its pins (`src/state/graphStore.ts:1051-1071`) and `partialize`
  (`:3809`) omits `performanceDeck`, so undo restores the node without them.
- [ ] **A9 · Music audio is never deleted from IndexedDB, and failed writes
  are silent (M).** `src/state/player/musicLibraryPersistence.ts:92-105` has no
  delete; `removeEntry` and `clearAll` leave the blobs.
- [ ] **A10 · Smaller save-path items (S each).** The service worker reloads
  the tab unconditionally on `controllerchange` (`src/main.tsx:41`). Project
  switch sets the current project before the load finishes
  (`MenuBar.tsx:508-513`). A share-link boot skips `refreshFromDisk`
  (`src/App.tsx:254-299`). One malformed Pattern Library entry blanks the
  library (`patternLibrary.ts:146-157`, suspected).

**B. Validation that points at the wrong thing**

- [ ] **B1 · "Move to a free pin" can move the wrong part (S, seen).**
  `movablePinRepair` (`src/utils/validateGraph.ts:5258`) matches on label
  prefix; so do the cards' `nodeIds` (`:5577`, `:5619`). Return structured
  findings from the pin checks instead of re-parsing messages.
- [ ] **B2 · Multi-board merge drops the second board's cards (S/M, seen).**
  `src/utils/multiBoardValidation.ts:209-240` merges by id, and index- or
  pin-based ids are not board-scoped, so Upload is blocked with no card.
- [ ] **B3 · Checks drawer throws on a held TFT panel wired to a player (S).**
  `buildGraphDiagnostics` (`validateGraph.ts:6180`) and `validateGraph`
  (`:6433`) skip the `withoutUnresolved` step the deploy gate takes (`:1908`).
  Also give `GraphHealthDrawer` its own `ErrorBoundary`.
- [ ] **B4 · I2C clash advice leads into `i2c-split-bus` (S).** The card at
  `validateGraph.ts:5482` suggests a second bus; its Fix button restores the
  clash. Offer the strap address or a multiplexer channel.
- [ ] **B5 · No SPI split-bus rule (M).** One `SPI` host serves panel, touch
  and SD (`src/codegen/helpers/spiBusCpp.ts`), and two pin sets pass with no
  finding. Check the CYD's own SD slot while there.
- [ ] **B6 · RAM pre-check is a flat 40,000 bytes on 51 of 67 profiles
  (S/M).** `INTERNAL_RAM_WARN_BYTES` (`validateGraph.ts:1113`) exceeds the whole
  RAM of AVR, SAMD21 and STM32F103 parts. Add a per-family advisory budget.
- [ ] **B7 · Level shifter added for outputs that are already 5 V (S/M).**
  `boardNeedsLevelShifter` (`src/state/peripherals/levelShifter.ts:26`) is
  board-wide; QuinLED Dig-Uno and Sparkle Motion get a redundant 74AHCT125.
- [ ] **B8 · Analog pin auto-assignment ignores ADC2 and Wi-Fi (M).**
  `assignPartPins` (`src/build/parts/partPinAssignment.ts:106-141`) never
  offers the input-only ADC1 pins, and the warning
  (`src/build/boards/boardGpio.ts:132`) ignores whether the graph uses a
  network.
- [ ] **B9 · Smaller validation items.** The Debug node calls
  `buildGraphDiagnostics` with no FQBN (`DebugNodeBody.tsx:164`, S). Build
  Diagram corridors may overflow past about 16 outputs
  (`BuildDiagram/wireRouting.ts`, suspected).

**C. Device differs from the preview**

- [ ] **C1 · Amount-style palette lookups wrap on the device (M, seen).** Fire
  (`src/nodes/simulations/codegen.ts:195`) and Gauge
  (`src/nodes/shapes/codegen.ts:163`) use the default `LINEARBLEND`; the
  hottest cells go dark on hardware. Classify all 57 `ColorFromPalette` calls
  as position or amount and use `LINEARBLEND_NOWRAP` for amounts.
- [ ] **C2 · Transition with a wired T is unclamped in firmware (S, seen).**
  `src/nodes/show/codegen.ts:279` casts T straight to a byte; zoom lacks the
  preview's ≤0 and ≥1 branches. Clamp once for all styles.
- [ ] **C3 · Timer and Tempo Clock drift on long runs (S, seen).** `timerCpp`
  and `clockCpp` (`src/codegen/signalControlCpp.ts:247-291`) work in float. Count
  whole `uint32_t` milliseconds.
- [ ] **C4 · Format Number uses `%llu` (S).**
  `src/codegen/displays/displayTextCpp.ts:111` prints nothing after the sign on
  avr-libc and newlib-nano, by their documentation. Not run on a board.
- [ ] **C5 · Show control graph refuses Smooth, Ease, Switch, Not, Sample &
  Hold, Timer and Expression (M).** `src/codegen/controlGraph.ts:88-119`. Hue
  Cycle there also bypasses `speedPhase`.
- [ ] **C6 · Gauge peak hold uses the animation clock in firmware (S).**
  `src/nodes/shapes/codegen.ts:150` against `evaluate.ts:527`. The two pattern
  docs disagree; settle them with the fix.
- [ ] **C7 · Music Player silence fade steps per pass (S).**
  `src/nodes/show/evaluate.ts:1269` and
  `src/codegen/playerSketchGenerator.ts:3085`.
- [ ] **C8 · SD show loader trusts the file; transfer ignores failed writes
  (S, seen).** `loadShowFile` (`playerSketchGenerator.ts:2018`) checks no read
  and does not bound `eventCount`; `provReceive` (`:2712`) ignores `f.write`.
- [ ] **C9 · Frame pacing re-sends for dithering that cannot act (S).**
  `src/codegen/loopPacing.ts:89-152`.
- [ ] **C10 · Show pattern lifting drops setup lines silently (S interim, L
  real fix).** `buildPattern` (`src/codegen/showGenerator.ts:337-517`) is safe
  only because validation refuses hardware in groups. Interim: throw on
  unlifted setup or file-scope names.

**D. Preview and audio**

- [ ] **D1 · Frame pool never recycles outside `evaluateGraphFull` (S,
  seen).** `allocFrame` (`src/state/evaluator/memory.ts:101`) against the one
  `advanceFramePool` call (`src/state/graphEvaluator.ts:448`). Baking, rating,
  thumbnails and unbaked show playback leak.
- [ ] **D2 · Music Player and Pattern Slideshow mutate the pattern's own
  buffer (S, seen).** `src/nodes/show/evaluate.ts:1254-1279`. Copy the frame
  before the overlay and fade; check `renderShowFrame` too.
- [ ] **D3 · Live audio analysis samples once per animation frame (M).**
  `src/audio/audioEngine.ts:205-257` and `decoderAudioEngine.ts:219-274`. Feed
  contiguous 512-sample hops from an AudioWorklet.
- [ ] **D4 · Worker path reallocates and double-copies thumbnail frames
  (S/M).** `src/components/Preview/previewWorker.ts:150-158`.
- [ ] **D5 · Evaluation failures are invisible (S/M).** A throwing node
  freezes the preview with no message
  (`src/components/Preview/previewWorkerClient.ts:139`).
- [ ] **D6 · Smaller preview items.** `dispatchControls` is a single slot
  (`playerTransport.ts:160`). AnimARTrix clamps `dt` and bypasses
  `speedPhase` (`src/animartrix/preview.ts:69`). `evaluateScalar` and
  `evaluateScalarSeries` have no app caller.

**E. Workspace UI**

- [ ] **E1 · Graph shortcuts fire behind dialogs and on other tabs (S,
  seen).** The handler at `src/App.tsx:622-778` and Ctrl+G in
  `GroupControls.tsx:28` check neither open layers nor `workspaceMode`.
- [ ] **E2 · Custom screen editor number fields clamp per keystroke (S,
  seen).** `src/components/DisplayEditor/DisplayEditor.tsx:953`, `:1421`,
  `:1605`. Use `ClampedNumberInput`; check minimum ≤ maximum.
- [ ] **E3 · Right-click Copy, Duplicate and Delete ignore a multi-selection
  (S, seen).** `src/components/Canvas/NodeContextMenu.tsx:186-191`, `:241`.
- [ ] **E4 · Node search picker has no Enter or arrow keys and searches labels
  only (S/M).** `src/components/Canvas/CanvasContextMenu.tsx:371-481`.
- [ ] **E5 · Context menus open off-screen and are pointer-only (M).**
  `CanvasContextMenu.tsx:404`, `NodeContextMenu.tsx:179`. One shared shell
  that clamps, takes focus and opens on Shift+F10.
- [ ] **E6 · One malformed node takes down the canvas (S).** No per-node
  boundary in `StudioNode.tsx`; guard `patternIds` with `Array.isArray`.
- [ ] **E7 · Every node and edge wrapper re-renders on any node change (M).**
  `accessibleNodes` and `displayEdges` in
  `src/components/Canvas/NodeGraphCanvas.tsx:1255-1361`; uncached
  `compositionDims` selectors in `StudioNode.tsx:1206`.
- [ ] **E8 · Show lane editor drags miss `pointercancel` and unmount (S).**
  `src/components/Canvas/ShowLaneEditor.tsx:249-407`.
- [ ] **E9 · Smaller UI items.** Separate actions within 400 ms merge into one
  undo step (`graphStore.ts:3853`). Bare `useGraphStore()` in the two context
  menus. Three hand-rolled Tab traps beside `useModalFocus`.

**F. Upload helper**

- [ ] **F1 · Cancel has three holes (M).** A queued build ignores it
  (`backend/firmware.py:240-276`), an SD serial transfer has no run to cancel
  (`:1013-1184`), and upload fetches carry no `AbortSignal`.
- [ ] **F2 · Helper health is probed once at page load (S/M).** `listPorts`
  returns `[]` for both "no ports" and "fetch failed"
  (`backendClient.ts:137`), so a dead helper reads as an unplugged board.
- [ ] **F3 · Live-stream serial port is orphaned on tab close or reload (S).**
  `backend/streaming.py:26-110` has no idle timeout.
- [ ] **F4 · arduino-cli: an overlapping build rebuilds cold (S).** The
  sketch-dir lock is taken before the build-lock wait
  (`backend/firmware.py:77-135`).
- [ ] **F5 · Build-lock stale reclaim keys on silence and leaves the old
  holder running (S).** `backend/toolchain.py:768-861`; library downloads
  never `touch()`.
- [ ] **F6 · Export Binary on fbuild yields an app-only ESP32 image with no
  offset stated (M).** `backend/firmware.py:1824-1960`. Inferred from the
  code; no build was run.
- [ ] **F7 · Native file dialogs block without bound (S/M).** The Windows
  Open dialog lacks the Save dialog's owner form (`backend/storage.py:353-492`);
  Tk runs off the main thread on macOS (suspected).
- [ ] **F8 · Part-packages learned key state is unauthenticated (M).**
  `src/build/parts/remote/client.ts:176-244`, `keyring.ts:25-99`. Re-derive
  key state from signed envelopes on each load.
- [ ] **F9 · Project storage reads every project on each autosave and listing
  (M).** `backend/storage.py:205-757`.
- [ ] **F10 · Smaller helper items.** `/api/health` spawns two version
  subprocesses per call. POSIX cancel signals the parent only
  (`toolchain.py:1946`). macOS "removable drives" is every non-boot volume
  (`backend/sd_card.py:68`). Vendored library archives have no pinned hash.
  The radio relay resolves its host twice (`backend/radio.py:76-115`).
