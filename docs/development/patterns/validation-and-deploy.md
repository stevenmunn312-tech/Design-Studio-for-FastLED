# Validation and deploy

The deploy gate, Graph Health diagnostics and repairs, and the readings the
Upload tab shows on the way to a board.

Record new patterns for this area here.

- **`validateGraph.ts` is the entry point, not the home of every rule.** It keeps the
  gate (`findDeployBlockingErrors`), `buildGraphDiagnostics`, `validateGraph` and the rules
  with no better home, and re-exports the rest, so `from '../utils/validateGraph'` still
  finds every name. Rules live beside it in `src/utils/`, and imports run one way, toward
  `validateGraph.ts`; a rule module never imports it:
  - `graphDiagnostics.ts`: the `GraphDiagnostic` types, `nodeLabel`, `validationIssueMessage`.
  - `powerEstimate.ts`, `firmwareRamEstimate.ts`: supply current and the firmware RAM model.
  - `boardPinValidation.ts`: pin conflicts, strap addresses, board pin compatibility.
  - `partValidation.ts`: one part or feature at a time (remotes, Ethernet, RTC, buzzer,
    switches, UART and serial parts, DMX fixtures, the players).
  - `busValidation.ts`: I2C, multiplexer, SPI, ADC and expander rules.
  - `showControlValidation.ts`, `displayGeneratorValidation.ts`: shows and player
    controls; generator selection and what displays may do under it.

  A new rule goes in the module for its subject and is called from the gate or
  diagnostics builder. A helper two modules need goes in the lower one, never in
  `validateGraph.ts`. The split of 2026-12-10 moved code only
  (statement-for-statement).

- A part this version cannot build is held, never substituted ([downloadable parts](../../design/parts-library.md), "Saves"). The one rule is `src/build/parts/partResolution.ts`: a missing `partId` (`model` for an Amplifier) is the type's default part; a non-empty id that is no option of that type (by id or `aliases`) is **unknown**, as is a node holding a `{ part, pin }` pin or an `i2cBus` ([hardware patterns](hardware-and-build-diagram.md#pins-and-boards)).
  - A held node keeps its properties, ports and wires through load and save (`keepsSavedPorts`).
  - `findDeployBlockingErrors` reports it once (`unresolvedPartValidationIssues`) and runs every other rule without it. `uploadBlockReason` names it first (`unresolvedParts`).
  - Codegen entry points (`generateCpp`, `generateShowSketch`, `playerConfigFromGraph`) drop held nodes and wires (`withoutUnresolved`) and lead the sketch with `// Not generated:`.
  - Per-kind spec readers (`distanceSensorSpec`, `micModuleFor`, `irReceiverModuleFor` and the rest under `src/state/peripherals/`) never return another part's facts: a missing id looks up the default (`partIdOrDefault`), an unknown id returns `null`, and the caller treats that as inert. Node defaults use `requireDefaultSpec`, which throws on a broken bundle.
  - Gate on `partResolution`, never in a reader. A new part-backed node type needs a `PART_OPTIONS` row, and a renamed id needs an `aliases` entry.
- Option lists and slider bounds that depend on the part come from the node's own
  `partId`, not from one bundled id: `PART_SELECT_OPTIONS` and
  `PART_SLIDER_BOUNDS` in `nodeLibrary.ts` feed `propertyOptions` and
  `propertyMetaFor`, and a select `PartField` may carry `optionsFor`. The static
  `PROPERTY_META` entry is the type's default part, for callers with no node.
  The relay pin tables use `relayMaxPinKeys()` (bounded by `MAX_RELAY_CHANNELS`),
  never a particular relay board.

- A PowerAmplifier with no line-level source (no I2S DAC, no DFPlayer on Line
  Out) is reported on every board, with or without a board chosen: the board's
  own DAC is no feed, because ESP32-audioI2S 3.0.12 under IDF 5 never drives
  it, so the player's `Audio audio(true)` is silent. `powerAmplifierFeedIssues`
  is the one rule for Graph Health, `validateGraph` and the deploy gate. It is
  an error when a player build or a Performance Generator would play through
  the amplifier, and a warning on a bench with nothing playing yet, since the
  LED firmware still builds. The repair opens the Audio outputs shelf; adding
  a DAC or DFPlayer line output clears it. Each board's partition owns its
  audio source.

- A board-pin card never offers `move-pin` for an I2C line: moving one part's SDA or SCL splits
  the bus, so `movablePinRepair` offers `move-i2c-pins`.
- Pin diagnostics open the affected part's wiring inspector. The split-I2C card offers `move-i2c-pins`; `moveI2cPartsToBoardPins` rechecks live root hardware, assigns the SDA/SCL pair atomically and refuses unrelated pin claims. On multi-board projects, board-wide repairs carry `boardId` (primary and alternative fixes) and keep diagnostic ids distinct per board so a merge cannot drop one. Repairs allocate and check collisions within the owning partition and write to the root graph. A deleted target board refuses a stale repair rather than falling back to the primary. Upload-target lookup lives in `src/build/boardUploadTargets.ts` and must not import validation or codegen (the graph store would initialize the evaluator recursively).
- A library node whose source needs a bench part (Clock on DS3231, DMX on DMX512, MIDI on DIN) is judged in one walk for the gate and Graph Health (`rtcModuleValidationIssues`, `serialPartValidationIssues`). A wired reader with no part on its board is an error whose repair adds it (`add-rtc-module`, `add-bench-part` through `addProviderPartToBoard`). A part nothing reads is a warning. A second DMX transceiver or MIDI interface is an error. UART clashes are the allocator's (`uartValidationIssues`). These walks see the board's own graph, not a collected pattern's: a show or Music Player compiles each pattern as a bare render function, so a part reader or sender inside one does nothing. A wired MIDI-DIN node or any DMX Fixture in a wired collection's pattern is therefore an error on the collection (`COLLECTED_PATTERN_RULES`, one rule each). Add a rule there for the next such part.
- An SD player sketch is also held to what the linker has room for:
  `sdPlayerStaticRamBytes` adds the player's own libraries, live audio analysis and
  each pattern's audio history to the graph estimate, and
  `playerStaticRamCeiling` (`src/build/ramBudgets.ts`) is the limit: the linker's
  region less 8,192 bytes on classic ESP32, because the estimate can read up to
  about 6 KB low, and less 24,000 on ESP32-S3, for the heap the decoder, card and
  audio processor need. A show can therefore link and still be refused. Its constants
  are fitted to compiled `pattern-collections` slices, which
  `playerStaticRam.test.ts` holds it to. Bluetooth, radio and slideshow sketches
  are judged on the graph budget alone.
- The RAM budget (`estimateFirmwareRam`, `findFirmwareRamBudgetIssue`) prices
  a show's collected patterns only when it is given the group registry. Pass
  `groups` at every caller. Without it a Pattern Collection costs nothing and
  a show that overflows DRAM reaches the linker. `collectionAllocations`
  mirrors `buildPatternRenderers`: scratch pooled at the largest pattern,
  persistent buffers, Frame Feedback rings and static state summed per pattern.
  Scratch buffers count as they share storage (`sharedScratch`, for a plain
  sketch too), over whole-node lifetimes dealt into slots by the generator's own
  `storageSlots`, so the buffer count never falls below what the sketch declares.
  `sharedScratchRam.test.ts` holds that against every bundled pattern's C++.

- Deploy blocking is one list: **`findDeployBlockingErrors(nodes, edges, selectedFqbn)`** in `validateGraph.ts` holds every graph rule that must stop a build, flash or export. `validateGraph` and `MatrixOutputDeployPopup` both read it; the popup adds only measured facts (display-asset preparation, live capacity overflow, RAM budget) and dedupes, since a control-routing error arrives from two sources. Never assemble the list in a component: rules went missing from the buttons that way. Graph shape stays out because which port must be wired depends on the action.
  - `deployGates.test.ts` provokes one graph per failure class and asserts the gate refuses it, the message names the node/pin/property, Graph Health explains it with a repair, and `validateGraph` and the gate agree exactly. The last assertion is load-bearing: an error with no diagnostic blocks Upload with nothing in the drawer to explain it.
  - A scalar expression the parser rejects falls back to the property's library default, so `findScalarExpressionErrors` is in the gate.
- A Pattern Collection wired into any engine's `patternset` holds at most
  `MAX_FIRMWARE_PATTERNS` (255): the show and SD-player sketches keep their
  pattern cursors in `uint8_t` and draw with `random8(PATTERN_COUNT)`, so a
  256th pattern wraps the cursor. `findPatternCountErrors` is in the gate and
  `<collectionId>-too-many-patterns` is its Graph Health error; an unwired
  collection is not compiled and is left alone. Widen the cursors before
  raising the limit, never the other way round.
- `estimatePowerLoad` sizes `requiredSupplyMa` from `worstCaseMa` (uncapped full white), never the firmware cap; `configuredMa` is information only ([build diagram](../../architecture/build-diagram.md#generated-electrical-defaults)).
- Mains supply banks (`build/power/mainsBanks.ts`) are Graph Health cards and
  electrical-plan issues, never deploy gates: the firmware is only the relay
  or Power Switch channel, and it compiles and runs whatever the mains side
  holds. `mainsDiagnostics` maps the plan's `blocking` to `error` and keeps
  the plan's ids (`mains:<ref>:<rule>`), so a card and its Build Diagram
  blocker are the same problem. Red only for what would fail or damage
  something (inrush or current over a rating, an AC-only switch on DC, a
  coil driver too small, a channel used twice); a figure the catalogue lacks
  is a warning that says unknown, never a pass. Each card's `propertyKey` is
  the field that fixes it (`switchedBy`, `coilDriver`, `breakerA`,
  `breakerCurve`, `mainsVac`).
- A cable is read through `wiredNetworkIn` (the board's own Ethernet port or
  the bench's module) wherever it stands in for a radio — the Art-Net/NTP
  board gate, the Board's SSID check, the Web Remote and the sync gate alike —
  never `ethernetModuleIn`, which a board with onboard Ethernet does not have.
- A board has one network identity, the Board's (`state/peripherals/boardNetwork.ts`):
  `findNetworkConfigWarnings` asks it once, when anything in the partition
  uses the network, for its Wi-Fi name (unless wired), a hostname the network
  can carry (`boardHostnameProblem`) and a complete static address. Its
  `network-config-*` cards carry the Board's id and `open-board-settings`,
  which the drawer opens on that board. There is no per-node network setting
  left to disagree, so there is no "disagree" warning. A mistyped static address is an error in
  the gate; an empty one and unusable Wi-Fi details are warnings.
- Several boards: the root graph is validated one board at a time. `src/utils/multiBoardValidation.ts` runs `validateGraph` / `buildGraphDiagnostics` on each partition (`boardPartition.ts`) with that board's FQBN (its `uploadTargets` entry, else the primary's, else the caller's default) and merges: diagnostics by finding (`id`, title, message and nodes; the first board wins a repeat), messages by text. Two boards' different findings that share an id (each board's first `board-pin-error-0`) both stay, the later one's id suffixed with its board id. A finding several boards report is said once, unprefixed; one a single board reports gets a "Board N:" prefix once there are two or more boards. With one board the result equals the one-board result (`multiBoardValidation.test.ts` holds this against every starter). The Graph Health drawer calls `buildBoardDiagnostics` for the root graph.
  - Whole-graph findings appended: `cross-board-<source>-<target>` (error; a wire no board link can carry, from `findCrossBoardIssues`, with `edgeIds`), `board-drives-nothing-<boardId>` (warning; replaces the per-board "LED output is missing" while another board has an output), and with `clockSync` on `board-sync-network-<boardId>`, `board-sync-credentials-<boardId>` (errors) and `board-sync-collection-<boardId>` (warning: follower's first Pattern Collection has a different `patternIds` order). `saidOfSyncingBoard` drops the one-board network messages from a syncing board's run so each fault is said once. `network-config-*` card ids are keyed by message, not index.
  - A cross-board error belongs to both boards' deploy gates: the Upload tab gates on `findDeployBlockingErrorsForBoard(nodes, edges, boardId, fqbn, ...)`, not the partition alone. `readinessLayers` and `uploadBlockReason` stay pure counts fed by that list.
- Board links (`src/utils/boardLinkValidation.ts`, appended by `multiBoardFindings`; [board links](../../design/multi-board.md#board-links)) are checked from `boardLinkSchema`. Errors: `board-link-radio-<boardId>` (FQBN fails `fqbnHasEspNow`; skipped while the FQBN is unknown), `board-link-network-<boardId>` (linked Wi-Fi boards with different SSIDs; never a password), `board-link-slots-` / `board-link-text-<boardId>` (over 64 slots or 8 text slots; sender's gate only), `board-link-key` (no `linkId` on the primary or no key on this machine; repair `renew-board-link-key` re-checks first, since a second key strands boards flashed with the first). Warnings: `board-link-channel-<boardId>` and `board-link-picture-<panelId>`. `estimateFirmwareRam`'s `radioBytes` adds `BOARD_LINK_WIFI_DRIVER_RAM_BYTES` (a placeholder until a bench row measures it). The Upload tab notes, never blocks, a board whose `linkSchemaHash` differs (`boardLinkUploadNotes` in `src/state/upload/boardLinkFlash.ts`).
- The capacity meter names what a reading establishes. `summarizeCapacity` (`src/utils/capacityFormat.ts`) derives a `CapacityVerdict` (`unknown`/`checking`/`fits`/`tight`/`overflow`/`failed`/`stale`) separate from `level` (colour). "Fits" is true only of a measurement of the design as it stands, so an older pass is `stale` and a compile with no figures is `failed`. `tone` demotes `ok` to `pending` unless the verdict is `fits`. `MatrixOutputDeployPopup.tsx` reads `capacitySummary.tone` and `.line`. CSS trap: `.capacityLine` (`overflow: hidden`) in the flex column `.deployControls` collapses to a 2px rule without `flex: 0 0 auto`; `capacityLineHeight.test.ts` asserts it against the stylesheet text.
- `CapacityWatcher` publishes a capacity target as a `generate` function plus an `inputKey` fingerprint (root and subgraph `codegenSignature`, build options, identity tokens), never the sketch text; only `check()` calls `generate`. Generating a large collection's sketch is seconds of main-thread work and froze the editor on every edit. `useGroupRegistry` must ignore the root's nodes (React Flow changes them on every click) and key an open subgraph on its codegen content. Anything memoised on the registry must keep that property.
- A port being *selected* and a board being *connected* on it are separate facts, resolved once in `describePort` (`src/utils/portStatus.ts`): the selection is remembered per project, presence is only as fresh as the helper's last scan. `PortState` is `checking` (helper not probed or `portsScanned` false), `offline`, `none`, `disconnected` (selected, missing from the last scan) or `connected`, each with matched `text`/`detail`. Every surface that names the port calls it (Upload heading and Connection row, `StatusBar.tsx`, `BoardPopup.tsx`, `MatrixOutputSetupWizard.tsx`, `OutputConsole.tsx`), and `portDetected` is `state === 'connected'`. `uploadStore.refreshPorts` sets `portsScanned`; a test that sets `ports` directly must set it too, or Upload stays disabled. The serial monitor reads Monitoring / Monitor off, never Connected.
- **The network is a flag beside the port, never a port.** `overNetwork` in `uploadStore` counts only while the active Board's `wirelessUpdates` is on, and `selectedPort` stays the USB port for every serial reader. A surface that says where Upload goes uses `useUploadPort`; one that talks serial uses `describePort` on the USB port alone. `runUpload` refuses a `cache: false` sketch over the network, because it does not listen for the next one ([design](../../design/wireless-updates.md)).
- **The chip on the port is asked before anything is built.** `runUpload` and `runShowUpload` call `stoppedByWrongChip` first: for an Espressif target the helper's `/api/serial/chip` runs `esptool --no-stub chip-id` and `chipMismatch` (`src/state/upload/chipCheck.ts`) compares it with `targetFamilyFromFqbn`. A mismatch stops the upload naming the chip. It must never trap anyone: no answer stops nothing, non-Espressif targets are not asked, and a second press for the same port and target builds anyway. `--no-stub` leaves a hand-set download-mode board in that mode for the flash.
- What makes a graph buildable is `resolveBuildMode`'s `capabilities`
  (`src/state/upload/buildMode.ts`), and `validateGraph`'s "LED output is
  missing" reads the same object: a frame into an LED output, a standalone
  Stereo VU Meter, a wired display, a board-link send, a Power Switch RGB
  strip with a wire into On, Color or Brightness (`analogOutput`, the inputs
  its gate reads) or a Frame Stream with a frame wired (`streamOutput`). A new sink joins the capabilities, never a
  second node-type list in a validator.
- A gate the upload handler would refuse on is said before the button is
  pressed: a drifted SD show (`showPackagingIssues`) is a `blockingErrors`
  entry in `MatrixOutputDeployPopup.tsx`, so Upload is disabled with the
  reason in its title and the handler's own check is only a backstop. The
  status bar is not where a refusal is first learned.
- Readiness is separate steps (`readinessLayers`: Preview, Graph, Capacity, Connection; **Getting to your board**, one `<details>` per row), each saying what comes next. Each row reads its own authority: Graph is `findDeployBlockingErrors` (suggestions from `buildGraphDiagnostics` warnings), Capacity is `summarizeCapacity`'s `verdict`, Connection is `describePort`. Bench testing is deliberately not a row (almost every setup is untested, so it read orange for everyone): tested builds live in the README and `docs/release/beta-support-matrix.md` (mirrored by the recorded rows in `hardwareValidation.ts`), and the report form opens only from **Share a report...**. Untested hardware beside a recorded target is a gap: `untestedHardwareFeatures` names the 1.1.0 nodes (expanders, multiplexer, DMX Fixture), LED rails above 5 V, plain strips on a switch or driver, RGBW White modes and every online library part not published as `bench`. The tools expander is **Build tools & port** with a plain Ready badge.
  - Tone (from `docs/development/patterns/validation-and-deploy.md` item 8): red only for what blocks the action, a repair button wherever the fix is knowable, each issue said once (Upload never copies Graph Health), and "not yet" is not a fault.
  - A blocked Upload/Flash button goes grey and carries one sentence (`aria-describedby`) from `uploadBlockReason.ts`: the first thing in the way, in work order (something to upload, trust, graph fixes, display images, size, Build tools & port). A new blocker belongs in that ordering, not a line of its own.
  - `MatrixOutputDeployPopup.test.tsx` mocks `validateGraph`; add any new export the popup imports to that mock.
- A Graph Health card offers a button whenever Studio can know the fix (`GraphDiagnosticAction` plus a `GraphRepair` payload in `validateGraph.ts`, handled in `GraphHealthDrawer.tsx`'s `runAction`, performed by a `graphStore.ts` function). Repairs: `movePartPinToFree` (reuses `assignPartPins`), `connectShowOutput`, `addPatternCollectionTo`, `routeControlsToEngine`, `connectTemplateControls`, `insertMapRangeOnEdge`, `placeTouchControl`. Every repair re-checks the graph, reports "already changed" rather than a false success, writes hardware to the root graph, and is one undo. A fix that depends on intent (which control to keep, deleting a node, a supply rating) stays advice, and `open-board-settings` only navigates. Tests: `graphHealthRepairs.test.ts`, `repairJourney.test.tsx`.
  - Locate goes to the cause: a connection card sets `edgeIds` (**Show the wire** lights them through `uiStore.locatedEdgeIds`), a screen card sets `screenDesignId`. Output- and display-firmware checks report plain strings, so `buildGraphDiagnostics` recovers the node from a leading `Name:` or `Name.Widget:`; keep that prefix on any new message.
- SDVideo clip bytes live in IndexedDB (`sdVideoStore`), not the project; the node keeps only `properties.clip`. A moved project loses the bytes, so re-import. `findSdVideoErrors` blocks mixing SDVideo with the music player or show builds, which mount the card themselves. Design: [sd-video](../../design/sd-video.md).
  Pass the group registry: the same gate follows expanded groups and reachable
  collected patterns. An unused collection does not block a normal sketch.
- Wire time is one estimate, `estimateWireTime(rootNodes, rootEdges)` in `src/utils/wireTime.ts`, read by Graph Health and the readiness **Frame** chip; every figure comes from `src/build/ledDrivers.ts` ([board capabilities](../../architecture/board-capabilities.md#led-drivers)). Each leading LED output (mirrors share a pin), each `dataLanes` lane (`ceil(leds / lanes)`) and both rails of a wired Stereo VU Meter is one output; HUB75 is left out. Clockless outputs are list-scheduled longest first over `ledOutputConcurrency(...)` slots, because FastLED's RMT5 engine queues every output. On RMT chips the slots are every channel that fits single-buffered with no network, and `rmtOutputsThatFit` (at least one) once `networkUsedIn` finds a Wi-Fi or Ethernet user. The IR receiver's RX symbols (`IR_RMT_RX_SYMBOLS`) come out of the pool only where RX shares TX memory (zero today; the S3's RX memory is separate). Clocked outputs send at `effectiveDataRateMhz`, added one after another. A chosen Board `ledDriver`'s `parallelOutputs` sets concurrency; `auto` uses the family default.
- When wire time exceeds the frame period, `wireTimeAdvice` gives a `warning` (never an error or gate) naming the reachable frame rate. Fixes come only from `wireTimeFixes`, in order: **Lower to N fps** (`setBoardFrameRate`), **Clock at N MHz** per faster clocked output (`setOutputDataRate`), **Split across N pins** per clockless output (`splitOutputAcrossPins`; only where the driver sends several outputs at once and `splitAcrossPinsForGraph` can give free pins; lane count capped at driver concurrency). The first is the card's `action`; the rest are `moreFixes`. Each re-checks the root graph and reports "already changed". With a network up on an RMT board, `wire-time-rmt-network` says outputs take turns for lack of RMT memory.
- A card names its node from a structured finding, never by matching message
  text: the board pin checks return `BoardPinFinding`s (`boardPinCompatibilityFindings`,
  `exactBoardPinFindings`) carrying `nodeId`, `propertyKey` and the pin, and
  both the card's `nodeIds` and its `move-pin` repair read them. The string
  forms (`findBoardPinCompatibility`) are maps over the same findings.
- Held nodes do not take the checks down. `buildGraphDiagnostics` and
  `validateGraph` run every rule except the graph-shape ones on
  `withoutUnresolved(...)`; the held node's own card comes first, and the
  shape cards (missing output, disconnected, empty) still read the whole
  graph. A rule that resolves a part (a TFT controller, a module spec) may
  throw on a held part, so it must never see one. The Checks drawer also sits
  in its own `ErrorBoundary`, reset by the next graph change.
- An I2C address clash is repaired on its own bus: `set-i2c-address` moves one
  device (a later one first) to a strap address its part lists
  (`partI2cAddressFacts`) that nothing else on that SDA/SCL pair answers to;
  the drawer rechecks with `i2cStrapAddressAvailable` before writing. Without
  a free strap the advice is an I2C Multiplexer channel, never "a second bus",
  which the split-I2C rule rejects.
- One SPI host: firmware drives every SPI client through the one `SPI` object,
  which keeps the first SCK/MOSI it starts on. `spiBusValidationIssues`
  (`spi-split-bus`, error, in the gate as `findSpiBusErrors`) groups SPI
  panels and a mounted SD card (a player build, or any SDVideo) by SCK/MOSI
  and fails on two groups. Ethernet keeps its own rule. On a CYD the card slot
  and panel are soldered to separate buses, so the card says to leave one out
  instead of moving pins.
  Placement avoids the split (`build/pins/sharedSpiBus.ts`): a new panel or card
  joins the bus the other is on, and a board change moves both onto one, led by
  the pins the user chose for that board.
- The advisory RAM warning on a board with no measured
  `internalRamBudgetBytes` is `advisoryRamBudgetFor`: 60 % of the chip's own
  SRAM where the FQBN names the chip (`chipSramForFqbn` in
  `src/build/ramBudgets.ts`), never more than the flat 40,000 bytes, which
  stays for unknown chips.
- The ADC2 caveat is about the radio: `pinWarningForCapability` drops it when
  the caller says the radio is off (`{ wifiRadio: false }`), and the graph
  checks pass `wifiRadioUsedIn(nodes)` (a network user with no cable, or a
  board link).
- A failed run's wording has one source: the helper's closing line
  (`_upload_result_lines` and the show upload in `backend/firmware.py`), read
  by `parseStatus` in `src/state/upload/uploadStore.ts`. `failureStatus` takes
  the line's kind for `status.message` and its sentence for `status.detail`,
  which the Upload tab prints under the button. Add a new failure kind in the
  helper first, then a branch there; never compose advice in a component.
  `helperContract.test.ts` plays the recorded lines back, so rewording one in
  the helper means refreshing the fixture and the expected status together.
- An `error` status is not reset on a timer. `done` and `cancelled` return to
  idle after `STATUS_RESET_MS`; an error lasts until the next run starts or
  `clearLog` runs, and the Upload button goes back to its own label meanwhile
  because pressing it is the retry. A caller that waits for the status to
  clear after a failure will wait for good.
- `runStartedAt` follows `busy` through a store subscriber, so every run kind
  is timed without its action setting anything. Elapsed time is added where it
  is drawn (`useElapsedSeconds`); `parseStatus` stays a pure function of the
  log.
