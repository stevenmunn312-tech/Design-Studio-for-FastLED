# Todo

Active steps only. 1.1.0 is released on GitHub, the website and the Microsoft
Store (2026-12-05). The open steps are the findings of the two 2026-12-05 app
review passes, below; none is assigned to a release yet. Tick each when its outcome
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

Two read-throughs of the whole app for weak implementations: sections A to F
are the first pass, G to L the second. Each step was traced
or reproduced during the review; **(seen)** marks the ones whose code was read
a second time, and the rest should be confirmed before they are fixed. Sizes
are S, M or L. Sections run from most to least harmful.

**A. Wrong result reported, or work lost**

- [x] **A1 · A refused upload shows "Done" (S, seen).** `uploadSketch`,
  `uploadShow` and `copyToSdCard` (`src/utils/backendClient.ts:450`, `:603`,
  `:660`) never check `res.ok`, and `runUpload`
  (`src/state/upload/uploadStore.ts:862`) settles `working` to `done`. A busy
  port, a missing toolchain and a pulled SD card all end as success. Treat
  `!res.ok` as an error and require a positive success marker.
- [x] **A2 · Open Project File overwrites the live project with the same id
  (S, seen).** `parseProjectFile` keeps the file's id
  (`src/utils/projectFileIO.ts:155`) and `upsertProject` replaces by id
  (`src/state/projectStore.ts:717`); "save first" saves into that id just
  before it is replaced (`MenuBar.tsx:533-551`). Open as a copy, or ask.
- [x] **A3 · Two tabs overwrite each other without the helper (M).** `persist`
  (`projectStore.ts:675-685`) rewrites every project from this tab's memory,
  and the hide flush (`src/App.tsx:441-453`) runs changed or not. There is no
  `storage` listener. The Pattern Library `persist`
  (`src/state/patterns/patternLibrary.ts:159-165`) does the same.
- [x] **A4 · A full localStorage loses saves silently (S stopgap, M/L real
  fix).** The project-list write fails in a bare `catch`
  (`projectStore.ts:417-444`) while five whole-workspace snapshots stay. Stopgap:
  clear snapshots, retry, and say so when it still fails. Real fix: project
  bodies and snapshots in IndexedDB.
  - [x] Done 2026-12-09. Projects and recovery snapshots live in IndexedDB
    (`src/state/browserProjectDb.ts`), a record each; a save writes only the
    project that changed. The first load moves the localStorage copies across
    and removes them only once that write has committed. localStorage keeps
    the open project as a spare copy for a tab that closes mid-save. The
    stopgap remains only as the path for a browser with no IndexedDB.
- [x] **A5 · Recovery snapshots are global, not per project (S/M, seen).**
  `Snapshot` has no project id (`src/state/snapshotHistory.ts:3`), so Recover
  can restore one project's graph into another. Do with A4.
- [x] **A6 · Autosave has no maximum wait (S, seen).** Every graph or music
  store change resets the 10 s timer (`src/App.tsx:404`). Add a maximum wait
  and skip the write when the captured workspace is unchanged.
- [x] **A7 · Project files get shallow validation; the Projects folder gets
  none (M).** `src/utils/workspacePayload.ts:9-23` needs only `id` and
  `nodeType`; `listProjects` (`backendClient.ts:730`) casts helper JSON as-is.
  A node with no `position` crashes the canvas after the project is made
  current. One `sanitizeProject()` for file open, share link and listing; load
  before making the project current.
- [x] **A8 · Undo does not cover the Performance Deck (S/M).** Deleting a node
  drops its pins (`src/state/graphStore.ts:1051-1071`) and `partialize`
  (`:3809`) omits `performanceDeck`, so undo restores the node without them.
- [x] **A9 · Music audio is never deleted from IndexedDB, and failed writes
  are silent (M).** `src/state/player/musicLibraryPersistence.ts:92-105` has no
  delete; `removeEntry` and `clearAll` leave the blobs.
- [x] **A10 · Smaller save-path items (S each).** The service worker reloads
  the tab unconditionally on `controllerchange` (`src/main.tsx:41`). Project
  switch sets the current project before the load finishes
  (`MenuBar.tsx:508-513`). A share-link boot skips `refreshFromDisk`
  (`src/App.tsx:254-299`). One malformed Pattern Library entry blanks the
  library (`patternLibrary.ts:146-157`, suspected).

**B. Validation that points at the wrong thing**

- [x] **B1 · "Move to a free pin" can move the wrong part (S, seen).**
  `movablePinRepair` (`src/utils/validateGraph.ts:5258`) matches on label
  prefix; so do the cards' `nodeIds` (`:5577`, `:5619`). Return structured
  findings from the pin checks instead of re-parsing messages.
- [x] **B2 · Multi-board merge drops the second board's cards (S/M, seen).**
  `src/utils/multiBoardValidation.ts:209-240` merges by id, and index- or
  pin-based ids are not board-scoped, so Upload is blocked with no card.
- [x] **B3 · Checks drawer throws on a held TFT panel wired to a player (S).**
  `buildGraphDiagnostics` (`validateGraph.ts:6180`) and `validateGraph`
  (`:6433`) skip the `withoutUnresolved` step the deploy gate takes (`:1908`).
  Also give `GraphHealthDrawer` its own `ErrorBoundary`.
- [x] **B4 · I2C clash advice leads into `i2c-split-bus` (S).** The card at
  `validateGraph.ts:5482` suggests a second bus; its Fix button restores the
  clash. Offer the strap address or a multiplexer channel.
- [x] **B5 · No SPI split-bus rule (M).** One `SPI` host serves panel, touch
  and SD (`src/codegen/helpers/spiBusCpp.ts`), and two pin sets pass with no
  finding. Check the CYD's own SD slot while there.
- [x] **B6 · RAM pre-check is a flat 40,000 bytes on 51 of 67 profiles
  (S/M).** `INTERNAL_RAM_WARN_BYTES` (`validateGraph.ts:1113`) exceeds the whole
  RAM of AVR, SAMD21 and STM32F103 parts. Add a per-family advisory budget.
- [x] **B7 · Level shifter added for outputs that are already 5 V (S/M).**
  `boardNeedsLevelShifter` (`src/state/peripherals/levelShifter.ts:26`) is
  board-wide; QuinLED Dig-Uno and Sparkle Motion get a redundant 74AHCT125.
- [x] **B8 · Analog pin auto-assignment ignores ADC2 and Wi-Fi (M).**
  `assignPartPins` (`src/build/parts/partPinAssignment.ts:106-141`) never
  offers the input-only ADC1 pins, and the warning
  (`src/build/boards/boardGpio.ts:132`) ignores whether the graph uses a
  network.
- [x] **B9 · Smaller validation items.** The Debug node calls
  `buildGraphDiagnostics` with no FQBN (`DebugNodeBody.tsx:164`, S). Build
  Diagram corridors may overflow past about 16 outputs
  (`BuildDiagram/wireRouting.ts`, suspected).

**C. Device differs from the preview**

- [x] **C1 · Amount-style palette lookups wrap on the device (M, seen).** Fire
  (`src/nodes/simulations/codegen.ts:195`) and Gauge
  (`src/nodes/shapes/codegen.ts:163`) use the default `LINEARBLEND`; the
  hottest cells go dark on hardware. Classify all 57 `ColorFromPalette` calls
  as position or amount and use `LINEARBLEND_NOWRAP` for amounts.
- [x] **C2 · Transition with a wired T is unclamped in firmware (S, seen).**
  `src/nodes/show/codegen.ts:279` casts T straight to a byte; zoom lacks the
  preview's ≤0 and ≥1 branches. Clamp once for all styles.
- [x] **C3 · Timer and Tempo Clock drift on long runs (S, seen).** `timerCpp`
  and `clockCpp` (`src/codegen/signalControlCpp.ts:247-291`) work in float. Count
  whole `uint32_t` milliseconds.
- [x] **C4 · Format Number uses `%llu` (S).**
  `src/codegen/displays/displayTextCpp.ts:111` prints nothing after the sign on
  avr-libc and newlib-nano, by their documentation. Not run on a board.
- [x] **C5 · Show control graph refuses Smooth, Ease, Switch, Not, Sample &
  Hold, Timer and Expression (M).** `src/codegen/controlGraph.ts:88-119`. Hue
  Cycle there also bypasses `speedPhase`.
- [x] **C6 · Gauge peak hold uses the animation clock in firmware (S).**
  `src/nodes/shapes/codegen.ts:150` against `evaluate.ts:527`. The two pattern
  docs disagree; settle them with the fix.
- [x] **C7 · Music Player silence fade steps per pass (S).**
  `src/nodes/show/evaluate.ts:1269` and
  `src/codegen/playerSketchGenerator.ts:3085`.
- [x] **C8 · SD show loader trusts the file; transfer ignores failed writes
  (S, seen).** `loadShowFile` (`playerSketchGenerator.ts:2018`) checks no read
  and does not bound `eventCount`; `provReceive` (`:2712`) ignores `f.write`.
- [x] **C9 · Frame pacing re-sends for dithering that cannot act (S).**
  `src/codegen/loopPacing.ts:89-152`.
- [x] **C10 · Show pattern lifting drops setup lines silently (S interim, L
  real fix).** `buildPattern` (`src/codegen/showGenerator.ts:337-517`) is safe
  only because validation refuses hardware in groups. Interim: throw on
  unlifted setup or file-scope names. Decided 2026-12-07: the refusal stays
  for DDP and SD Video patterns in shows; their setup is not lifted.

**D. Preview and audio**

- [x] **D1 · Frame pool never recycles outside `evaluateGraphFull` (S,
  seen).** `allocFrame` (`src/state/evaluator/memory.ts:101`) against the one
  `advanceFramePool` call (`src/state/graphEvaluator.ts:448`). Baking, rating,
  thumbnails and unbaked show playback leak.
- [x] **D2 · Music Player and Pattern Slideshow mutate the pattern's own
  buffer (S, seen).** `src/nodes/show/evaluate.ts:1254-1279`. Copy the frame
  before the overlay and fade; check `renderShowFrame` too.
- [x] **D3 · Live audio analysis samples once per animation frame (M).**
  `src/audio/audioEngine.ts:205-257` and `decoderAudioEngine.ts:219-274`. Feed
  contiguous 512-sample hops from an AudioWorklet.
- [x] **D4 · Worker path reallocates and double-copies thumbnail frames
  (S/M).** `src/components/Preview/previewWorker.ts:150-158`.
  The worker unpack now reuses its frames (2026-12-06). Still open: the second
  copy in `previewStore.setOutputs`, which double-buffers each port so a
  publish changes identity; dropping it needs another change signal.
  Decided 2026-12-08: a later task (a frame counter as the change signal),
  not urgent: no visible fault, only CPU and memory churn on big projects.
  Done 2026-12-09: one store buffer per port, rewritten in place. No change
  signal was needed: every frame consumer paints from `subscribe`, which runs
  on each publish. The one copy stays, because a route's frame is reused and
  dimmed in place and the main-thread evaluator's frames are pooled.
- [x] **D5 · Evaluation failures are invisible (S/M).** A throwing node
  freezes the preview with no message
  (`src/components/Preview/previewWorkerClient.ts:139`).
- [x] **D6 · Smaller preview items.** `dispatchControls` is a single slot
  (`playerTransport.ts:160`). AnimARTrix clamps `dt` and bypasses
  `speedPhase` (`src/animartrix/preview.ts:69`). `evaluateScalar` and
  `evaluateScalarSeries` have no app caller.

**E. Workspace UI**

- [x] **E1 · Graph shortcuts fire behind dialogs and on other tabs (S,
  seen).** The handler at `src/App.tsx:622-778` and Ctrl+G in
  `GroupControls.tsx:28` check neither open layers nor `workspaceMode`.
- [x] **E2 · Custom screen editor number fields clamp per keystroke (S,
  seen).** `src/components/DisplayEditor/DisplayEditor.tsx:953`, `:1421`,
  `:1605`. Use `ClampedNumberInput`; check minimum ≤ maximum.
- [x] **E3 · Right-click Copy, Duplicate and Delete ignore a multi-selection
  (S, seen).** `src/components/Canvas/NodeContextMenu.tsx:186-191`, `:241`.
  Decided 2026-12-07: Delete on a selection disconnects hardware nodes
  rather than removing them, the same as the Delete key.
- [x] **E4 · Node search picker has no Enter or arrow keys and searches labels
  only (S/M).** `src/components/Canvas/CanvasContextMenu.tsx:371-481`.
- [x] **E5 · Context menus open off-screen and are pointer-only (M).**
  `CanvasContextMenu.tsx:404`, `NodeContextMenu.tsx:179`. One shared shell
  that clamps, takes focus and opens on Shift+F10.
- [x] **E6 · One malformed node takes down the canvas (S).** No per-node
  boundary in `StudioNode.tsx`; guard `patternIds` with `Array.isArray`.
- [x] **E7 · Every node and edge wrapper re-renders on any node change (M).**
  `accessibleNodes` and `displayEdges` in
  `src/components/Canvas/NodeGraphCanvas.tsx:1255-1361`; uncached
  `compositionDims` selectors in `StudioNode.tsx:1206`.
- [x] **E8 · Show lane editor drags miss `pointercancel` and unmount (S).**
  `src/components/Canvas/ShowLaneEditor.tsx:249-407`.
- [x] **E9 · Smaller UI items.** Separate actions within 400 ms merge into one
  undo step (`graphStore.ts:3853`). Bare `useGraphStore()` in the two context
  menus. Three hand-rolled Tab traps beside `useModalFocus`.

**F. Upload helper**

- [x] **F1 · Cancel has three holes (M).** A queued build ignores it
  (`backend/firmware.py:240-276`), an SD serial transfer has no run to cancel
  (`:1013-1184`), and upload fetches carry no `AbortSignal`.
- [x] **F2 · Helper health is probed once at page load (S/M).** `listPorts`
  returns `[]` for both "no ports" and "fetch failed"
  (`backendClient.ts:137`), so a dead helper reads as an unplugged board.
- [x] **F3 · Live-stream serial port is orphaned on tab close or reload (S).**
  `backend/streaming.py:26-110` has no idle timeout.
- [x] **F4 · arduino-cli: an overlapping build rebuilds cold (S).** The
  sketch-dir lock is taken before the build-lock wait
  (`backend/firmware.py:77-135`).
- [x] **F5 · Build-lock stale reclaim keys on silence and leaves the old
  holder running (S).** `backend/toolchain.py:768-861`; library downloads
  never `touch()`.
- [x] **F6 · Export Binary on fbuild yields an app-only ESP32 image with no
  offset stated (M).** `backend/firmware.py:1824-1960`. Inferred from the
  code; no build was run. Fixed 2026-12-08 with a merged image; still to
  check: an fbuild export for ESP32 and ESP32-S3, flashed at 0x0 on an erased
  board, boots, and matches the arduino-cli export at each offset.
- [x] **F7 · Native file dialogs block without bound (S/M).** The Windows
  Open dialog lacks the Save dialog's owner form (`backend/storage.py:353-492`);
  Tk runs off the main thread on macOS (suspected).
- [x] **F8 · Part-packages learned key state is unauthenticated (M).**
  `src/build/parts/remote/client.ts:176-244`, `keyring.ts:25-99`. Re-derive
  key state from signed envelopes on each load.
- [x] **F9 · Project storage reads every project on each autosave and listing
  (M).** `backend/storage.py:205-757`.
- [ ] **F10 · Smaller helper items.** `/api/health` spawns two version
  subprocesses per call. POSIX cancel signals the parent only
  (`toolchain.py:1946`). macOS "removable drives" is every non-boot volume
  (`backend/sd_card.py:68`). Vendored library archives have no pinned hash.
  The radio relay resolves its host twice (`backend/radio.py:76-115`).
  - [ ] Done 2026-12-08, all five in code: version answers cached
    (`tool_versions.py`), POSIX cancel signals the process group, macOS lists
    only `diskutil` removable media, the radio relay connects to the addresses
    it checked, archive hashes pinned. `macOS Helper Check` ran
    2026-12-09 on macos-15 (Apple silicon): 574 passed after three harness
    fixes (wait for the panel's window, Chrome already in /Applications,
    FAT32 too small for an 8 MB image). Still open, for a person's Mac: a
    real card reader; and whether the Open/Save panel takes the keyboard by
    itself. On the runner it drew on top but Finder stayed frontmost in all
    three dialogs (`*-frontmost.txt` in the run's screenshots), so the test
    brings it forward; a runner has no browser in front, so this may differ
    on a real desktop.

**G. Shows, players and live performance**

- [x] **G1 · SD-player show clock moves once a second (S/M, seen, needs a
  bench check).** `posMs = audio.getAudioCurrentTime() * 1000`
  (`src/codegen/playerSketchGenerator.ts:2963`); in the pinned ESP32-audioI2S
  3.0.12 that call returns whole seconds, refreshed every 500 ms. Events,
  transitions, ramps and pattern motion step on the second. Keep a `millis()`
  song clock as the Bluetooth and radio players do
  (`bluetoothSinkCpp.ts:117`, `internetRadioCpp.ts:644`).
- [x] **G2 · The Performance SD player always replays one song (S/M, seen).**
  `buildShowPayload` compiles `PREFERRED_TRACK = done[0]`
  (`src/utils/showUpload.ts:424`); the show-file `startPlayback()`
  (`playerSketchGenerator.ts:2563-2620`) never reads `genericTrackIndex`, and
  the end-of-track advance (`:2946`) is emitted for the generic player only.
- [x] **G3 · Songs analysed after a reload get default Performance Generator
  options (S).** `musicStore.ts:336` calls `analyzeAll()` with no options and
  `freshShow` uses `DEFAULT_OPTIONS` (`performanceGenerator.ts:413`).
- [x] **G4 · Live preview corrupts a Performance bake (S/M).** `bakePreview`
  (`PerformanceGeneratorBody.tsx:196-209`) and LEDPreview's `renderShowFrame`
  share `entrySlots`, motion clock and pattern state. Give `renderShowFrame`
  a per-caller context and skip the live render while a bake runs.
- [x] **G5 · Show preview ignores each pattern's Restart/Resume setting (S).**
  Neither caller passes `entry` to `renderShowFrame`
  (`showPlaybackSignal.ts:34`, `PerformanceGeneratorBody.tsx:204`); firmware
  honours it and rebases only stateful Restart patterns (`entryReset.ts:134`).
- [x] **G6 · Show beat flash decays per loop pass on the device (S).**
  `playerSketchGenerator.ts:2365`, `:3097` against `showPreview.ts:183-195`.
  Same family as C7.
- [x] **G7 · Deck MIDI and key bindings re-fire actions (S, seen).**
  `applyMidiEventToBindings`
  (`src/state/player/performanceDeckActions.ts:62-76`) fires on every message,
  so a sustain pedal toggles Panic on press and off on release; the key path
  (`src/App.tsx:688-695`) ignores `e.repeat`. Fire actions on the rising edge
  and hold pins while Panic is on.
- [x] **G8 · Song analysis rides in every autosave and snapshot (M).**
  `captureWorkspace` stores the full `analysis` and `show`
  (`workspacePersistence.ts:91`), about 1 MB per two-minute song, with the
  spectrum twice. Feeds A4; move the analysis beside the audio in IndexedDB.
- [x] **G9 · Song analysis falls back to the main thread on any worker error
  (S).** `songAnalyzer.ts:68-75` reruns a deterministic failure on the UI
  thread and keeps a second full PCM copy; there is no cancel.
- [x] **G10 · Music Player and slideshow preview rebase every Restart pattern
  (S).** Found with G5: `renderAt`/`beginEntry` in `src/nodes/show/evaluate.ts`
  restart every Restart pattern, while the firmware (`renderCollected`,
  `entryClock`) rebases only those with an entry reset. `showEntryPolicies.ts`
  has the answer but imports codegen, which must stay out of the evaluator
  bundle.
  Decided 2026-12-08: fix now. Bigger than S: the show preview runs in the
  preview worker, so the entry-reset answer is worked out on the main thread
  (codegen lazy-loaded) and sent in with each frame.
  Done: `deviceEntryResets.ts` and `deviceEntryResetsRefresh.ts`; the worker
  gets the answer only when it changes. The Music Player's answer counts the
  analysed songs' show inputs too (`showParams.ts`, shared with the upload).
- [ ] **G, H and I bench checks.** In the
  [bench checklist](docs/plans/bench-checklist-2026-12-review.md), ordered by
  rig. The W5500 and STM32/SAMD51 checks moved to the bench backlog.

**H. Displays and custom screens**

- [x] **H1 · XPT2046 touch with no IRQ pin reads as always pressed (S,
  seen).** `_xptPoint` (`src/codegen/displays/tftTouchCpp.ts:106-114`) has no
  pressure test, though the inspector says to leave IRQ unwired to poll. Read
  Z1/Z2, take a median of three and drop the first conversion.
- [x] **H2 · Toggle widget reads "OFF" on the device whatever its state
  (S/M).** `controlContentsLines` (`customDisplayLvglCpp.ts:989-1020`) lays the
  off label over a stretched `lv_switch` and `_cdSetChecked` (`:1124`) never
  changes it.
- [x] **H3 · Inspector options the device ignores (M).** Colour Swatch
  "Show hex" and "Show RGB", Pattern Browser "Show thumbnail" and "Show
  position", and Value Meter warning zones (drawn by neither side).
- [x] **H4 · Text differs between preview and glass (S/M).** The Numeric
  Readout preview bypasses `formatNumberText` (`DisplayWidgetPreview.tsx:267`);
  16-character prefix and suffix are cut to 8 (`displayText.ts:191`); every
  non-ASCII character becomes "?" on the device (`displayText.ts:328`) with no
  warning ("°C" shows as "?C").
- [x] **H5 · Font sizes above 48 or odd sizes snap on the device (S).**
  Inspectors allow 8–96 px; the device uses even Montserrat sizes 8–48.
- [x] **H6 · Touch calibration maps target centres to the glass edge (S).**
  `touchCalibrationFromSamples` (`transportTouch.ts:131-165`) stretches the
  axis about 1.13× on 240 px.
- [x] **H7 · The 65th widget disappears without a message (S, seen).**
  `normalizeDisplayDocument` keeps the first 64
  (`src/state/displays/displayDocument.ts:466`); add, paste and duplicate are
  not capped.
- [x] **H8 · LVGL pool has no occupancy estimate, and overflow hangs silently
  (M, suspected).** 64 KiB fixed pool, `while(1)` assert, no log
  (`backend/toolchain.py:394-415`). Share one style per theme state, estimate
  pool use, and print on assert.
- [x] **H9 · A disabled custom panel still flushes over SPI (S, seen).**
  `_cdFlush_*` (`customDisplayPanelCpp.ts:267`) never checks `_cdPanelOn_*`.
- [x] **H10 · `displayAssetFlashCost` is test-only and prices the wrong pixel
  format (S).** `displayAssets.ts:132`.

- [x] **H bench checks.** Moved to the bench checklist (see G).

**I. Network, board links and audio firmware**

- [x] **I1 · Hardware RTC clocks ignore daylight saving (M).**
  `rtcInputCpp.ts:221-251` reads the chip's local wall time with no zone;
  "Set from computer" writes browser-local time. Store UTC and convert with
  `_rtcTzOffset` (`rtcCpp.ts:23-46`).
- [x] **I2 · Schedule Trigger fires falsely when NTP lands after boot (S).**
  `signalControlCpp.ts:170-176`, `:199-203`. Treat a clock step or a change in
  `synced` as a fresh start; mirror it in `nodes/signal/evaluate.ts`.
- [x] **I3 · Clock-sync datagrams carry no project identity (S).**
  `boardSyncCpp.ts:37`, `:214-254`. Two synced projects on one network follow
  each other. Add the `linkId` and a collection hash; reset the offset window
  when the leader reboots.
- [x] **I4 · A send-only link board drops the link once a minute (S, seen).**
  Its 13-channel rescan (~1.6 s) outlasts `LINK_LOST_MS = 1000`
  (`espNowLinkCpp.ts:56`, `:66-68`). Try the last channel first.
- [x] **I5 · A clock sent over a board link loses its synced and stale flags
  (S).** `espNowLinkCpp.ts:270`, `:356`.
- [x] **I6 · NTP "synced" follows Wi-Fi association, not the sync (S, seen).**
  `rtcInputCpp.ts:152-153`, `:207-208`. A router reboot turns off
  `requireSync` schedules.
- [x] **I7 · Switched mic plus line-in: Loudness is the band peak while the mic
  is active (S, seen).** `audioEngineCpp.ts:409-417`; use the chunk RMS as
  the unswitched mic path does.
- [x] **I8 · SD player swallows `FLS_RTC_SET` (S).** `provServiceSerial`
  (`playerSketchGenerator.ts:2779-2825`) drops it before the RTC handler, so
  "Set from computer" always times out.
- [x] **I9 · STM32 and SAMD51 I2S capture is polled and never re-aligns (M,
  suspected).** `audioEngineCpp.ts:761-893`.
- [x] **I10 · A board link dies when its router is absent (M, suspected).**
  `espNowLinkCpp.ts:942-945`, `:1022-1031`, `networkCpp.ts:182-194`.
- [x] **I11 · W5500 `ETH.begin` is one-shot (S).** `ethernetCpp.ts:83-90`.

- [x] **I bench checks.** Moved to the bench checklist (see G).

**J. Node catalogue, groups and formulas**

- [x] **J1 · Ungrouping one copy of a shared group deletes it for every copy
  (S, seen).** `ungroupNode` (`src/state/graphStore.ts:3516-3519`),
  `removeFromCollection` (`:3714`) and `clearCollection` (`:3733`) delete the
  shared subgraph; reuse `pruneOrphanGraphs`.
- [x] **J2 · Blur2D only dims an LED string, and black at amount 1 (S).**
  `evalBlur2D` (`src/nodes/composite/evaluate.ts:178-201`) and `blur2d` both
  run a column pass on 1-pixel columns. Lantern Orbit loses 47% on 60×1; Kick
  Drum Wavefield is black on a strip. Use `blur1d` when one side is 1.
- [x] **J3 · Changing a group input's role cuts the outside wire silently
  (S/M).** `setGroupInputRole` (`graphStore.ts:3785-3803`); reverting always
  writes `param0`.
- [x] **J4 · A group can be pasted into its own subgraph (S).** `pasteNode`
  (`graphStore.ts:2458-2470`); the deploy error title misleads.
- [x] **J5 · Formula NaN truthiness and float range differ between preview and
  board (S).** `src/nodes/shared/formulaLang.ts:299-385`; `beatsin8/16` run on
  `millis()` with byte BPM; shim `scale8` lacks FastLED's `+1`.
- [x] **J6 · Patterns with a Code node rate on stale frames and always "light"
  (M).** `evalCodeAsync` (`codeSandboxRuntime.ts:842-867`) and
  `patternRating.ts:911-985`.
- [x] **J7 · Library bundles skip the save-format version check (S).**
  `libraryBundle.ts:160-178`, `:326-378`.
- [x] **J8 · Seeded simulation nodes re-seed FastLED's global random (S/M,
  seen).** `random16_set_seed` in `simulations/codegen.ts:229` and seven other
  sites; use a per-node LCG as Random, Confetti and Glitter do.
- [x] **J9 · Smaller catalogue items.** `kaleidoSource` handles `H===1` but not
  `W===1` (`integerPatterns.ts:1165`), so 16 bundled patterns are blank on
  1×30. Unit drift (Polar Gradient `spin` in turns, others in degrees; `speed`
  0–1 on 43 nodes but 1–60 on three). The `audio-spectrum` starter opens with
  an unconnected-node warning.
  Done: `kaleidoSource` folds a one-column canvas as a row; the starter
  warning is gone. Unit drift is left as it is: labelling units on the
  1-60 speed nodes, or a migration, is a decision still open.
  Decided 2026-12-08: labels only (units shown beside speed and spin); no
  save migration. Done: labels and socket labels carry units; keys and
  saved values unchanged.
- [ ] **J follow-ups.** J5, done 2026-12-09: `sin8`, `cos8` and `sin16` are
  exact ports of FastLED 3.10.9's tables, and the board's `beatsin8/16` shims
  run on the formula's `t` as the preview does, not `millis()`; a host g++
  test holds both to the C (`fastledShimsNative.test.ts`), and
  `review-gaps/formula-beat-uno` and `formula-beat-esp32` built on arduino-cli
  (not on fbuild). J6, decided 2026-12-08:
  the weight times only the code's own work, reported by the sandbox worker,
  not the message round trip. Done; a light Code pattern now takes about
  2 s to weigh, since each frame still waits for the worker; kept as it is
  (decided 2026-12-08). Compile legs: built in the full GitHub run of
  2026-12-09 (`review-gaps/blur-*`, `seeded-*`, `mirror-radial-column`,
  `formula-beat-*`). All passed but `seeded-uno`, whose three nodes needed
  4.4 KB of an Uno's 2 KB; cut to two nodes it builds on both engines
  (1,680 B). The same run found fbuild cannot see an AVR core's own libraries
  (`Wire.h` on `debug-probes/i2c-scan-channel-uno`): those sketches now build
  with arduino-cli. Reported 2026-12-09 as
  [FastLED/fbuild#2358](https://github.com/FastLED/fbuild/issues/2358).

**K. Build Diagram, Hardware workbench and deploy UI**

- [x] **K1 · The pin picker offers pins the board does not have (S/M).**
  `boardPinTable` (`src/build/boards/boardPinPolicy.ts:28-60`) keeps every chip
  pin outside the profile's pool; Upload says Ready while the Build Diagram
  says NOT ON BOARD. About 30 profiles (XIAO S3, CYD, QT Py S2, Feather S2/S3).
  Limit the picker to the pool and add a matching validation rule.
- [x] **K2 · Export SVG loses its styling outside the app (S/M).** Wires and
  labels are styled by CSS-module classes the clone drops
  (`BuildDiagramWorkspace.tsx:566-580`); power wires render as black polygons.
- [x] **K3 · At 1280 px the diagram collapses into a 300 px column (S,
  seen).** A second `@media (max-width: 1280px)` block
  (`BuildDiagramWorkspace.module.css:1438`) overrides `.workspaceDocked`.
- [x] **K4 · Fit and zoom fail on large builds; Zoom out can zoom in (S/M).**
  `clampZoom` floors at 0.55 below a fit of 0.2
  (`BuildDiagramWorkspace.tsx:116-120`, `:793-800`); the bench lays every
  output in one row (`hardwareLayout.ts:592-600`).
- [x] **K5 · BOM lists one Button for a multi-row Button Bank (S).**
  `buildExports.ts:529-537`; audit other multi-unit parts.
- [x] **K6 · Print and PDF put all signal wiring on one page (M).**
  `BuildPrintSheets.tsx:14-21`, `:187-200`; 16 outputs print at about 14%.
- [x] **K7 · Serial monitor cannot be scrolled back while the board prints
  (S, seen).** `OutputConsole.tsx:114-116` jumps to the bottom on every change.
- [x] **K8 · Power figures shown with false precision; fuse wording differs
  (S).** "122.88 A", "0.157 V", "7500 mA" against "7.5A", "supply-1 fuse
  block".
- [x] **K9 · Docs promise ceramic decoupling the plan never generates (S).**
  `docs/architecture/build-diagram.md:62-63`; no bypass capacitor per
  74AHCT125 either.
  K5 done for Button Bank (one Button per row; Stereo VU already two).
- [ ] **K follow-ups.** K1: about 31 profiles allow pins their pin maps do
  not show (Teensy 4.0 24-39, 4.1 42-54, 3.6 58-63; Leonardo/Micro/Pro Micro
  22-29; Nucleo-144 morpho; Grand Central 62-66). Decided 2026-12-08: a
  warning, not an error (done); complete those pin maps later, then a
  complete board may make it an error again. K5 and K9, decided 2026-12-08:
  done. Each lane of a split LED output already had its own data resistor
  and shifter channel (now under test), and the sheet draws a 0.1 µF bypass
  under each shifter chip, on the +5V and GND nets (a symbol, not leads to
  pins 14 and 7; kept, decided 2026-12-08).
  2026-12-09: pin numbers that are a second name for a header pin now find
  that pad (`aliasGpios`: Leonardo, Micro and Pro Micro 24-29, Grand Central
  62 and 63, Nano Every 18 and 19). Still open, and each needs board artwork
  or a decision on how to show a pad the top view lacks: the underside pads
  (Teensy 4.0 24-39, 4.1 48-54, the Nucleo-144 morpho pins) and the Grand
  Central's ICSP header (64-66). Teensy 4.1 42-47 and 3.6 58-63 are the SD
  slot's own lines, and a Pro Micro has no pad for 11, 12, 22, 23 or 29:
  the warning is right for those.

**L. Release, packaging, CI and docs**

- [x] **L1 · Release integrity (M, seen).** v1.1.0 was published from
  `1014e30`, whose CI failed, then recreated on `6317102` with a feature
  commit, against the no-moved-tags rule in
  `docs/release/versioning-and-releases.md`. No record of which MSIX the Store
  certified. A tag-triggered release workflow gated on green CI would prevent
  a repeat.
  Decided 2026-12-08: add the tag-triggered release workflow (refuses a
  commit without green CI, builds from it, records package hashes); test
  it on a branch before any real release.
  Built: `.github/workflows/release.yml` and `scripts/release/release_gate.py`
  (gate, checksums, draft release only), tests in
  `backend/tests/test_release_workflow.py`. Untried on GitHub: first try is
  Actions > Release > Run workflow, mode gate-only, once it is on main.
  Decided 2026-12-08: every tag builds all platforms (public repo); submit
  the MSIX within its 30 days (hash kept for good); a tag never moves, a
  broken commit ships as the next patch version.
- [x] **L2 · `PRIVACY.md` omits the automatic parts-library fetch (S, seen).**
  The Hardware tab fetches `parts.designstudioforfastled.com` each session.
  Uninstall text also misses fbuild's cache, `Arduino15` and the Linux
  `.desktop` entry; `desktop/bundle-readme.txt` says Node.js is bundled.
- [x] **L3 · Port and single-instance handling (S/M).** A second launch
  focuses any running copy whatever its version (`desktop/launcher.py:750`);
  the page always calls `localhost:8008` (`backendClient.ts:18`) even when
  `FLS_DESKTOP_PORT` moves the server; the server binds `127.0.0.1` only.
  Fixed: a second launch of another version is refused with both versions
  named; the helper answers `/helper-origin.js` so the page it serves calls
  its own origin. The window stays on `localhost`: moving it to `127.0.0.1`
  would be a new origin and strand every user's saved storage.
- [x] **L4 · Closing the window mid-build or mid-flash (M).** No close
  confirmation; no shutdown hook cancels builds or stops fbuild; Windows
  children survive. Overlaps F5. Fixed: the Windows window asks before
  closing over a build, upload or card transfer (`toolchain.user_run_active`);
  the page asks through `beforeunload` while a run is active; F5's atexit
  stops the trees.
- [x] **L5 · 34 MB of node-card SVG is a background dot grid (S, seen).**
  `scripts/assets/node-cards.ts:1350-1354` emits one `<circle>` per 20 px; use
  an SVG `<pattern>`. The precache also holds `parts/**` and an unused
  `brand-concepts` PNG.
  Fixed: one tiled `<pattern>`; the cards fell to 25 MB, most of it the
  example-graph images. `parts/**` is out of the precache and the PNG is
  deleted.
- [x] **L6 · The browser–helper contract is untested (M).** Every upload suite
  mocks `backendClient`; no test drives the real helper with stub toolchains.
  Two tests read gitignored `artifacts/display-compile` files.
  Fixed: recorded helper answers under
  `src/state/upload/__tests__/fixtures/helper-contract/`; the real helper
  with stub tools must reproduce them (`test_helper_contract.py`) and the
  real browser parsing must read them right (`helperContract.test.ts`).
  It found two download failures labelled "Error". Display tests build
  their sketches in memory. Not covered: core install and upgrade streams,
  the serial monitor; first Ubuntu CI run unverified.
- [x] **L7 · No firmware compile on push or pull request (S/M).**
  `compile-matrix.yml` is manual; 18 codegen commits reached 1.1.0 after its
  last run.
  Decided 2026-12-08: stays manual; the full run happens when Steve asks.
- [x] **L8 · The arduino-cli engine changes the user's own Arduino IDE setup
  (S/M).** Shared `Arduino15` config (`toolchain.py:42`, `:140`), the pinned
  core offered as an "update" that can downgrade, FastLED installed into the
  shared sketchbook, and an `http://` ESP8266 index (`:65`). Partly fixed: the
  ESP8266 index is https, and a core past its pin is neither offered as an
  update nor downgraded. Open, needs Steve's decision: moving arduino-cli to
  its own data folder would stop sharing the IDE's config and sketchbook, but
  every user would download their cores again (several GB for ESP32).
  Decided 2026-12-08: middle way. Cores stay shared with the IDE; the
  app's pinned libraries (FastLED and the rest) move to its own folder, so
  the IDE's libraries are untouched. Done: `ARDUINO_DIRECTORIES_USER`
  points at `<build dir>/.arduino-sketchbook` (arduino-cli reads it over the
  config file; checked with `config dump`). Existing users download the
  pinned libraries once on their next build.
- [x] **L9 · Third-party notices are incomplete (S).** `desktop/build.py:42-61`
  lists twelve packages by hand; the Python runtime, uvicorn's dependencies
  and the d3 modules have no notice.
- [x] **L10 · Embed and hosted-site delivery (S).** The service worker
  registers inside `?iframe=true` embeds; nginx answers missing asset paths
  with `index.html`, which Workbox then caches; no CSP; `nginx:1.27-alpine`
  is out of support.
- [x] **L11 · Dependency hygiene (S).** 23 dev-tree advisories (vite dev
  server, cross-spawn); no Dependabot; actions pinned by tag; no
  `permissions:` block in `ci.yml` or `compile-matrix.yml`; the source
  launchers skip `npm ci` after a lockfile change.
  Done: `npm audit fix` and vitest 4.1.12 leave 4 moderate dev-only
  advisories (glob and minimatch inside `vite-plugin-pwa`'s workbox-build).
  Cleared 2026-12-13: vite-plugin-pwa 2.0.0 alone does not fix them (it
  still takes workbox-build 7.4.1 and its glob 11), so `package.json`
  overrides workbox-build's glob to 15; drop the override once workbox-build
  moves itself. The build's precache list and service worker are unchanged
  but for entry order, and the built app loads with its server stopped.
  Production tree: none. Actions pinned to SHAs, `permissions: contents: read` on the
  workflows, launchers reinstall on a lockfile change. Dependabot, decided
  2026-12-08: security fixes only, grouped (`.github/dependabot.yml`); the
  repository setting "Dependabot security updates" must be switched on.
- [x] **L12 · First-run toolchain UX (S).** No download size or free-space
  check (fbuild needs 5 GB); environment failures all read "Build failed".
  Fixed for fbuild (5 GB before the first build, 1 GB after); a full disk and
  a failed download now read as such. The arduino-cli engine's core install
  and update check it too (2026-12-11): 9 GB for the ESP32 core, measured.
