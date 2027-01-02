# Player, shows and controls

Implementation rules and traps for the Music Player, per-output LED runtime,
control passes, pattern shows and audio levels. Behaviour and rationale are in
[pattern shows](../../design/pattern-shows.md) and
[touch controls](../../design/touch-controls.md); transition styles are in the
[transition catalogue](../../design/transition-catalogue.md).

## Music Player

- **Clock.** Preview holds, transitions and pattern animation use the loaded
  transport's `posMs`, as the SD player does. Pausing holds it; a backward seek
  starts a new hold. With no loaded track, preview scheduling uses unscaled
  elapsed time. Timers inside patterns and button debounce always use elapsed
  time. On the board the SD players' `posMs` is a `millis()` song clock
  (`songClockStep`), never `getAudioCurrentTime()`, which ESP32-audioI2S 3.0.12
  gives in whole seconds refreshed every 500 ms. It starts at the first decoded
  frame, stops while paused, restarts with each track, jumps ahead when the
  library leads by more than `SONG_CLOCK_SLACK_MS`, and waits when a stalled
  decoder falls behind; it never steps back within a track.
  Song Info's elapsed time and progress (`songElapsedSec` in
  `playerSongInfoCpp.ts`) still read `getAudioCurrentTime()` in whole
  seconds; that is enough for a time readout (decided 2026-12-08).
- **Song changes on the Performance SD player** (decided 2026-12-08). A card
  with one song replays it at the end. Across a song change, the pattern and
  palette on screen carry over until the new song's show sends its first
  events; the player does not blank or reset them.
- **Motion clock.** Pattern animation advances by each `posMs` step times a rate
  from loudness (0.4x silent to 1.25x at the peak, smoothed 0.6 s) and detected
  tempo folded into 80-160 BPM (smoothed 4 s, relative to 120):
  `state/player/motionClock.ts`; the sketch emits `motionMs` from
  `codegen/player/motionClockCpp.ts`, and restart epochs read it. Holds,
  transitions and envelopes keep track or real time. It runs only when the
  collection's patterns listen (`decoderTap` in the sketch,
  `isAudioReactiveSubgraph` in the preview). The slideshow does not warp.
- **Beat Transitions** (behaviour:
  [pattern shows](../../design/pattern-shows.md#model)). Preview and generic SD
  player pick the cooldown from `minTime` through `maxTime` and wait for a fresh
  rising edge; a wired Beat input beats preview Audio and the SD decoder.
- **Particles fire in volleys**, independently of Beat Transitions: Player
  Particles' `volleyBursts` consecutive beats burst, then the sparks rest
  `restSec` (`PARTICLE_VOLLEY_BURSTS`, `PARTICLE_REST_MS`; `particleVolleyBursts`,
  `particleRestMs`, `particleVolleyFire` in `src/state/player/playerDynamics.ts`).
  The preview's `evalPatternShow` and the SD player's `_audioBeat` gate make the
  same moves from the same values, and a rewound clock (seek, new track) starts a
  fresh volley on both. `energyGate` (Min Energy) drops beats below it before the
  volley sees them (`particleEnergyPasses`); the sketch emits that test only when
  the gate is above 0.
  - A wired Enabled, Intensity, Color, Random Style or Random Color is read live
    through the control graph (`playerParticleBurstCpp`,
    `src/codegen/player/playerParticlesConfig.ts`): Enabled gates new bursts and
    drawn sparks, Intensity is read while drawing, colour and style are rolled
    at burst start. The rest bake.
  - Style is stored by name. `src/state/player/particleStyles.ts` is the one list;
    a name's position is the id that `renderParticleBurst`, the
    firmware's `PARTICLE_STYLE_SWITCH_CPP` (shared by the show sketch and the SD
    player) and a show's PARTICLE_BURST dispatch on, so it is
    append-only (`particleStyles.test.ts`).
  - Every port that `LIVE_PLAYER_SHOW_PROPERTIES`
    (`src/state/player/runtimeControlScope.ts`) calls live must be read by the
    firmware too. `liveInputsReachFirmware.test.ts` wires each from a button or
    knob and fails unless the show sketch or SD player reads it. Add a port only
    once both generators read it. `musicPlayerTiming` normalises stored timing;
    SD control routing also resolves wired timing and Beat inputs.
- **Hold pacing is one module on both sides.** `src/state/player/patternPacing.ts`
  decides each hold; `codegen/player/patternPacingCpp.ts` emits the SD twin from
  the same constants. Energy Pacing measures against the track's own recent
  loudest and quietest smoothed energy; Dwells & Bursts always returns to a normal
  hold. Holds are re-read every frame. With both off the preview draws exactly one
  random number per hold and the sketch emits the old `rotateMs` rotation byte for
  byte; with either on the sketch compares against `rotateLeadMs + paceHoldMs()`.
  Energy Pacing turns the decoder tap on (it reads `_audioBass/_audioMids/_audioTreble`).
- **Silence fades only patterns that listen.** With audio wired the player steps
  one `audioFade` from the mean of the three bands (floor, range, attack/release
  from `playerDynamics.ts`) and scales a collected pattern by it only when
  `isAudioReactiveSubgraph` (`src/state/patterns/audioReactiveSubgraph.ts`) says it
  listens. Mid-transition the factor crosses with the composite.
  `buildPatternRenderers` records `audioReactive` per pattern and the SD player
  emits it as `PATTERN_AUDIO_REACTIVE[]` with the same constants. A decoder or
  Audio node that is not live reads as silence on both sides. The Slideshow never
  fades. Decoder-fed Beat Detect nodes can supply SD control pulses; any other
  unsupported audio or control source must fail validation, not silently use the
  decoder. Authored Performance Generator schedules do not use this option.
- **A collection show takes its song the same two ways.** When a Performance
  Generator show's collection listens and the show carries a baked envelope,
  `renderShowFrame` (`showPreview.ts`) and the show-file player (`bakedListening`
  in `playerSketchGenerator.ts`) run the motion clock and silence fade from that
  envelope with the Music Player's constants and `PATTERN_AUDIO_REACTIVE[]`. Tempo
  is the show's `bpm` (`showBpm`). Events, ramps and transitions keep song time.
  Each show render context (`createShowRenderContext`) keeps one clock and one
  fade: the live preview has one, and a bake, the stream output and a recording
  each make their own, so none steps another's patterns. It steps the
  fade by frames moved (`silenceFadeStep`'s third argument), so a bake at another
  frame rate fades alike and a pause holds. The authored `SET_BRIGHTNESS`
  blackout for a silent gap still applies, including to built-in patterns.
- **Generated shows switch on the beat grid.** `audio/songStructure.ts`:
  `detectSections` reads a two-second envelope, so boundaries come about a second
  early; `alignSectionsToMusic` moves each onto the strongest step within 2.5 s
  and leaves one already on a step alone (safe to apply twice: analysis,
  `generateShow` and `regenerateShow` each apply it). Inside a section,
  `structureChanges` peaks take a switch, and each stretch between changes
  switches on whole phrases from its own start (`holdBeats`: minimum hold rounded
  up to 16, 8, 4 or 2 beats), never within the minimum hold of the next change.
  `songGrid` continues tracked beats over trimmed quiet ends and lays an even grid
  at the tempo when fewer than eight beats were tracked.
- **Music Source is where the music comes from, not a second player.**
  `musicSource` is `SD Card`, `Bluetooth` or `Internet Radio`; `musicPlayerSource`
  and `musicPlayerHasMusic` (`src/state/upload/buildMode.ts`) are the one answer
  for build mode, decoder capability, validation and RMT network accounting.
  - Bluetooth builds the generic player with `opts.bluetooth`:
    `codegen/player/bluetoothSinkCpp.ts` gives the A2DP sink the shape of
    ESP32-audioI2S's `Audio` (`BluetoothAudio audio`), so transport, panels and
    song accessors keep calling `audio.*`; only the card, track walk and serial
    transfer drop out. Its clock is the time the phone's track has streamed,
    rewound on an AVRCP track change. The tap reads the raw stream before the
    sink's volume, so `_decoderVolumeComp` stays 1. AVRCP metadata arrives on the
    Bluetooth task and reaches song fields only through `songPoll()` in the loop.
    Classic ESP32 only, I2S stage only, arduino-cli only (fbuild compiles every
    cached `lib/` directory into every board).
  - Internet Radio builds the same template with `opts.radio` (the real `Audio`
    with `connecttohost`). `sdPlayer` (neither Bluetooth nor radio) is the one flag
    for the card's track walk, retry mount and serial transfer. Radio functions go
    after the controls (they read `playerPaused`); its state and a `radioSelect`
    forward go with the audio globals, ahead of the song helpers and
    `changePlayerTrack`. A panel's fault card is per source (`mediaFault`): the
    card player's `sdMounted`/`playbackReady` are never declared for a streamed
    source. The player is a `usesNetwork` user, so Wi-Fi credentials, hostname and
    RMT accounting are the shared network's; a Web Remote already brings
    `_netEnsureConnected`, and the radio then emits none. Anything that can block
    on the network goes through the radio task: `playerPlayPause()` sets
    `_radioPauseToggle` and `radioService()` acts on it, because
    `audio.pauseResume()` on a connecting stream waits on the socket. Every
    Play/Pause site emits `playerPlayPause();` and nothing else.
  - The preview plays local tracks for SD Card and Bluetooth, and relays stations
    through the helper for radio (`state/player/radioPreview.ts`,
    `backend/radio.py`). Station sources and the phone page's security:
    [internet radio](../../design/internet-radio.md).
- **The bundled demo track fills an empty SD player.** `state/player/demoTrack.ts`
  names `public/demo-music/Ethereal Pulse.mp3`. The preview queues it (never
  autoplays) while a non-radio Music Player is on the root graph; the user's files
  replace it and Clear dismisses it. `musicPlayerUsesDemoTrack`
  (`utils/showUpload.ts`) is the one card rule: an `SD Card` Music Player with no
  analysed Music Library song. The deploy popup then fetches the file and
  `buildShowPayload` writes it to `DEMO_TRACK_SD_PATH`; card writes are additive.
  Keep the file tag-free: an ID3 header can hit the decoder's start timeout.
- **Music Player's `order`** uses `asSlideshowOrder`, as the Slideshow does.
  Preview passes it into `evalPatternShow`; `buildShowPlayer` passes the selected
  engine's choice to the SD player's `patternOrder`. Physical steps own the cursor
  and its dwell; timed Performance Generator shows keep their schedule.
- **Auto Change** off, with no wire to turn it on (`changedOnlyByControls`,
  `patternSlideshow.ts`), ignores every key in `AUTO_CHANGE_TIMING`. The two timing
  resolvers turn them off, `isPropertyEnabled` greys them, and `timingPortsRead` keeps
  their wires out of the sketch. `inputsShownBySettings` (`propertyInputs.ts`) draws
  the two step inputs without changing the saved `exposedInputs`. Wired, all timing is
  compiled and the hold's start is pinned while the switch is off. A new timing
  property that causes a change belongs in `AUTO_CHANGE_TIMING`.
  Transition code is compiled only when something can move the cursor.
- **Player Controls rows.** `PatternMaster` is the Music Player; Player Controls
  keeps the code id `ControlMap` so saves load. Every function in
  `src/state/player/playerControlAssignments.ts` is a declared input and an
  `actionInputs` entry; the node draws `PLAYER_CONTROLS_DEFAULT_EXPOSED` and keeps
  the rest behind **Expose input** (a wired row always shows). Behaviour:
  [touch controls](../../design/touch-controls.md#player-controls).
  - **The port id is the function id**: evaluator, generators, validation and
    firmware read rows by name, so never give rows ids of their own.
  - Each function names the `PlayerControlDestination` kinds that act on it.
    `ControlChainSink` (`codegen/player/playerDisplays.ts`) is an alias of that
    union, not a second copy. `controlChainSinks` says which kinds a bundle
    reaches; `controlChainDestinations` names them on the node body.
  - `unusablePlayerControlIssues` (`validateGraph.ts`) warns on a wired row no
    reached kind can act on, and on a button wired to a continuous row or a knob
    to a press, because `portsCompatible` lets bool and float interconvert. The
    same `controlKindMismatch` rule judges a control wired straight into a
    job-named input such as the LED output's Brightness (Enabled is not judged).
    A chain plugged into nothing yet is not judged.
    `sharedControlSourceIssues` warns when one source drives two rows.
  - Debounce and rising-edge rules live once in `state/player/transportBridge.ts`.
    Only a contact is debounced: `state/player/pressSource.ts` names the bouncing
    sources (Button, Touch Button, and a Group Input that may forward one); every
    other wired press has a 0 ms window, because a 30 ms window swallowed one-frame
    pulses (an Interval into a Palette Bank's Next never changed the palette).
    Every press sink asks that module. To test debounce use a Button row
    (`ButtonBank`) driven through `useHardwareInputStore` at `buttonPressKey`; a
    `Compare` standing in for a held button tests the clean path.
- **Song info.** `SONG_INFO_PORTS` (`state/player/songInfo.ts`) lists the
  track-report outputs, but the node that spreads them is the `SongInfo`
  unpacker, not Music Player: the player publishes one `display` envelope (three
  outputs) and `SongInfo` opens it. It reports blanks for any other source, so an
  unwired field never shows stale music. `playerControlGraph.ts` offers sampled
  sources for custom-display widgets only from `SongInfo` nodes wired to the
  player (`PLAYER_SONG_EXPRESSIONS`). A normal sketch emits blanks as
  definitions, not omissions, since downstream code names the symbols. Tags are
  read, never guessed from a filename: the device reads ID3 in `audio_id3data`;
  the preview reads the same frames from a local track (`src/audio/id3Tags.ts`,
  ID3v2.2-2.4 then v1), an ID3 title replacing the filename. Bitrate and a show
  transport's tags stay blank in preview. With no `ShowTransport` owning the
  player, the preview envelope falls back to `usePlayerTransport.localTrack`
  (published by `LEDPreview.tsx`; title via `localTrackTitle`, mirroring
  `songResetFromFile` in `codegen/player/playerSongInfoCpp.ts`); firmware has no
  such fallback.
- **The player owns the selection, not the panel** (rules:
  [pattern shows](../../design/pattern-shows.md#which-pattern-is-playing)).
  - `PatternMaster` keeps one `PatternSelectionState` per instance
    (`patternSelectionState` in `src/nodes/show/evaluate.ts`) and passes it into
    `evalPatternShow`, so the show's advance and a user step move one cursor.
    Intent arrives through `PlayerControls` (`patternSelect`/`patternPrevious`/
    `patternNext` become the bundle's `patternSteps`, whole detents), never through
    a display.
  - An Encoder's Position reads in clicks, so a `patternSelect` reader multiplies
    by `ENCODER_COUNTS_PER_STEP` back into quadrature steps (the evaluator before
    `encoderSteps`, `CtlDetent` through `lroundf`) and keeps the carry and re-seat
    rules; the player sketch's own encoder counts steps from the pins.
  - Do not reintroduce a bare `% count` or key show state on the pattern count.
    A step while holding gets the normal transition; mid-transition it cuts
    (`evalPatternShow`, the show sketch's `selTarget` block, the player's `cut`).
  - A Home Assistant light's Controls choose a pattern outright
    ([networking](../../design/networking.md#effects-from-a-show)). A choice is a
    step to that position through the same cursor, applied after the pass's
    steps, so the rules above are the only ones: do not give it a second path
    into the show. In the preview it rides the bundle as `patternChoice`
    (`PatternSelectionInput.choice`), on the one evaluation it was made in. In
    firmware the show reads the light itself (`patternChoiceCpp`,
    `templateControlRouting`'s `showLight`), so no bundle struct grows a field
    for it. Sequence order takes none, and a Pattern Set Switch bounds it to the
    set in play. Call it a choice, never a pick: a pick is the show's own
    weighted draw.
  - There is no Confirm port and no separate selection port: the result is
    published once as `selection` (`PatternSelectValue`) in the engine's `display`
    envelope. Pattern browsing belongs to `PatternSlideshow`; a Music Player
    screen is transport only.
  - Firmware: `src/codegen/player/patternSelectionCpp.ts` (`PATTERN_SELECTION_CPP`);
    the three actions are `PlayerControlAction` values in
    `playerSketchGenerator.ts`; `_selSetActive` routes the SD player's own rotation
    through the same selection. Emit `PatternSel` when either an OLED Pattern
    Browser or physical pattern controls need it; tying it to the browser alone
    generates `_sel_player` calls with no type in a headless-control build.
    Collection reconciliation is browser-only.

- **Song analysis lives beside the audio.** `captureMusicLibrary` stores each
  entry's analysis and show in the music database's `analysis` store and leaves
  them out of a save only once that write is confirmed; a hand-edited show stays
  in the save. `restoreMusicLibrary` reads them back for a `done` entry with no
  analysis, and one it cannot find goes back to `pending`, analysed again from
  its audio. A record is never overwritten: entry ids are shared by duplicated
  projects, and the demo track's by every project, so each stored pair gets its
  own key, which the save names as `analysisKey`. A save without one reads the
  record under the entry id, except an unedited demo track, which is analysed
  again. A browser holding neither keeps the key in its own saves, and its
  missing-audio error is ignored where the audio is found. The boot clean-up removes records no save names; an older app ignores
  the key and re-analyses.

## Controls and LED output runtime

- **Live Stream.** Reserve `starting` before opening a port so overlapping starts
  cannot install several send intervals. Stop invalidates the session; late sends
  cannot stop or change a newer one, and a late successful open is closed. Keep
  sends local to their session and clear in-flight state on success and rejection.
- **Live Stream needs the matching receiver.** It starts only when the selected
  port last took this output's exact receiver. `uploadStore` records each upload in
  `streamReceiverRecord.ts`: a receiver flash stores its sketch signature, any
  other sketch or show clears the port. Anything the receiver bakes in (size, pins,
  wiring, power cap) changes the signature.
- **Time and Wave share `_controlTime`.** The slideshow emits its animation clock
  before the control graph, then resolves a wired Master Speed for the next pass;
  pattern rendering reads the same `animNow`, dwell and transitions keep `now`.
  The SD player defaults the snapshot to elapsed milliseconds before transport
  actions and decoder work; its renderer's `t` stays track position. Keep the
  scopes separate. Time's two outputs are emitted once, and the control graph
  reserves every emitted output symbol even when one is requested.
- **Preview presses queue.** `dispatchControls` appends to `pendingControls`
  (capped at 16) and the preview player drains it with `takeControls()`: React
  runs the effect once for several dispatches in a frame, and reading only the
  latest `controlCommand` lost the others.
- **Template presses** use `pressSourceBounces` in `templateControlRouting.ts`,
  as normal sketches and preview do. Interval's firmware timer is shared through
  `intervalCpp.ts`.
- **One flattener.** Normal sketches and template routing share `expandGroups`
  (`src/state/expandGroups.ts`); never add another. Grouping keeps each outgoing
  port; a contact forwarded through a group input still debounces. Boundary rules:
  [graph and nodes](graph-and-nodes.md#groups).
- **Signal nodes** Tempo Clock, Envelope, Noise LFO and Schedule Trigger share
  `signalControlCpp.ts` with normal sketches. They read `millis()`, keep static
  locals keyed by node id and do not request `_controlTime`, so Master Speed does
  not scale them. Clock's firmware reset is the reset wire's rising edge; the
  evaluator also resets a Clock when elapsed time jumps backward (leave that in
  the preview). The 0-1 ramp and beatsin are Wave, which reads the control graph's
  clock like Time. Schedule Trigger's unwired Enable uses the property and defaults
  on; other unwired bools are false. Its DateTime is a `datetime` timed input: the
  control graph accepts it only from a Clock, resolves that clock through one of
  its scalars so it is emitted first, and passes `_RtcDateTimeValue` by name.
  In Trigger mode a clock that steps (moves more than `SCHEDULE_STEP_TOLERANCE_SECONDS`
  away from the wall time between passes: NTP landing, a correction, Set from
  computer) or changes Synced starts the trigger fresh, so a step across the
  trigger time never fires it. `scheduleClockStepped` in `nodes/signal/schedule.ts`
  is the preview's rule and `signalControlCpp.ts` emits the same test.
  Smooth, Ease, Switch, Not, Sample & Hold, Expression and Timer take the
  builders normal sketches use (`graphControlNodesCpp.ts`, Timer in
  `signalControlCpp.ts`), so a show accepts what a normal sketch emits; an
  unwired bool follows its own property. Random and DMX Channel stay refused.
- **Clocks.** A wired Clock is resolved by `clockFor`, beside `ledStatusFor`.
  Every time source emits through `rtcInputCpp.ts`; an NTP clock also carries the
  sketch's network (headers, bootstrap, setup line) from `networkCpp.ts`.
  Resolving `valid` emits the node, and displays read `n_<id>_dateTime` from the
  Display edge's source. `dateTime` is not a control type. The first emitted DS3231
  owns `_rtcHandleSerialSet()`; templates already call `Serial.begin`, so never add
  another. In `controlGraphCpp` a `Wire.begin` line naming the bus parts wins over a
  power-monitor start; a display that already starts I2C still drops the control
  graph's. `RTC_CPP_FORWARD` is returned when a helper contains
  `struct _RtcDateTime {`.
- **Panel bindings.** A Colour Swatch packs its `CRGB` at the binding; palette,
  image and harmony colours stay explicit failures. A Pattern Browser wire is
  accepted only from the template engine's `patternSelect` and publishes the
  running pattern's name (`patternPositionExpr`, `patternNameExpr`; the name table
  and cursor follow). LED status uses the output's own runtime for an output the
  template drives; Show status shares `ledOutputRuntimeExpressions` with the pixel
  latch; Player status is the driven output's manual settings with the latch off
  and must not include `playerBrightness`. Bind the panel's source table after
  scalar outputs exist, or LED fields record as unresolved. A power-monitor table
  still wins when one matches the panel.
- **Shaped outputs in show and player sketches.** Every pattern and transition
  composes into `leds` (`WIDTH x HEIGHT`). That array is the chain only for a
  straight string or row-major matrix; a ring, corkscrew, positioned string,
  serpentine, tiled or custom-mapped matrix drives a second array `ledsOut` that
  FastLED is registered on, copied from `leds` through the PROGMEM table just
  before `show()`. One emitter, `src/codegen/output/shapeMapCpp.ts` (`shapeMapFor`,
  `shapeTableCpp`, `shapeCopyCpp`), serves all three sketches and the preview's
  `routeFrame`. `PlayerConfig` carries `ledShape` and `ledXyTable`; its
  `ledWidth`/`ledHeight` are `outputCanvasDims`, not raw grid properties (a
  60-LED string is 60 x 1, a 24-LED ring an 8 x 8 canvas). Multi-output shows map
  each route against the shared composition. Keep `ledsOut` out of a sketch whose
  output needs no table: the plain path stays byte-identical. See
  [firmware generation](firmware-generation.md#c-emission-hazards).
- **Per-output blackout and dimming are wires.** `src/state/output/ledOutputRuntime.ts`
  resolves an output's `enabled`/`brightness`, defaulting unwired to lit and
  undimmed so adding ports cannot black out an old project.
  `applyLedOutputRuntime` copies the pooled `Frame` only when there is work:
  frames are shared across consumers of one upstream node, so dimming in place
  would dim other previews.
  - Firmware: `codegen/output/ledOutputRuntimeCpp.ts` emits after an output's blit
    and before `show()`, where every geometry branch has converged on the physical
    array. It uses `nscale8_video` (not `nscale8`, which crushes dim colours) and a
    separate `fill_solid` for blackout, not brightness 0. HUB75 has no CRGB array,
    so `hub75OutputRuntimeCpp` emits before the blit, through the driver's
    `setBrightness8`/clear.
  - The third port, `controls`, takes the `playercontrols` bundle: a toggle and a
    delta, so it needs a per-output latch (`blankLedOutputLatch`/`applyLedControls`;
    `ledOutputLatchCpp` in `codegen/player/playerControlsCpp.ts`). An output reads
    only `ledToggle`/`brightnessDelta`/`brightness` (`LedControlSignal`, structural
    to avoid a cycle); play/pause, volume and pattern intent are ignored.
  - All three combine, none overrides: `composeLedOutputRuntime` ANDs blackout and
    multiplies level, so an unwired port contributes identity.
  - `playerControlsCpp.ts` gives `PlayerControls` its first emit case in a normal
    sketch (bundle from ordinary wires with `transportBridge.ts` debounce/repeat and
    `patternSelection.ts` detent size), which makes a touch panel routable there.
    `tftTouchServiceCpp` takes a sink (the player's transport functions, or a bundle
    local) so hit geometry resolves once. `controlChainSinks` answers "does this
    bundle reach anything this generator can act on": an LED output's latch counts,
    a Music Player in a plain sketch does not (it renders as a black fill).
- **Control pass order is stated once.** `CONTROL_PHASES`
  (`src/state/player/controlPhases.ts`) names seven phases in an input half and an
  output half; the contract, the prior-sample rule and the test are in
  [touch controls](../../design/touch-controls.md#evaluation-order). Each phase
  carries regex `anchors` matched against emitted sketch text, so
  `controlPhaseViolation(loopSource)` judges all three generators alike. Output
  phases are judged by where each begins, since the SD player repaints on its
  track-advance exit too. `controlPhaseOrder.test.ts` also runs any compile
  fixtures under `artifacts/display-compile/` and keeps a scrambled negative
  control.
- **Node labels.** Nothing persists a node label (`normalizeLoadedGraph`
  overwrites it with the library default), so a title read from `node.data.label`
  says "LED Matrix" for an LED String. Resolve every title through
  `nodeDisplayLabel(nodeType, properties, fallback)` (`nodeLibrary.ts`, via
  `LED_OUTPUT_FORM_LABELS`): the LED output evaluator
  (`src/nodes/output/evaluate.ts`), `ledStatusEmit` in `cppGenerator.ts` and
  `documentDisplaySourceLabel` in `mountedDisplays.ts` (raw label only for an
  unrecognised `DISPLAY_SOURCE_NODE_TYPES` kind). A status panel's second row is
  `ledStatusCountText`. `directControlWorkflow.test.ts` asks the cross-feature
  questions (preview/firmware agreement, fallback when an input is unplugged,
  save/reload/undo) over one realistic graph.

- **Deck actions fire once per press.** A MIDI CC bound to an action fires
  when its value rises through 0.5 (a pedal's release does nothing); a note
  fires on each note-on. A held key repeats only a pin nudge. While Panic is
  on, pins, nudges, the morph and scene recalls hold still; only Panic itself
  answers (`performanceDeckActions.ts`).
- Panic writes its zeros into the graph's own properties and holds the real values in
  `panicRestoreValues`. Anything that stores the graph reads it through
  `withPanicRestored` (`src/state/panicValues.ts`), as `captureWorkspace` and undo history
  do, or the blackout becomes the project's own values.

## Shows, collections and transitions

- **Ask `patternSetSources` what feeds an engine**, never the `patternset` wire's own
  source: a Pattern Set Switch may sit between, and then a show has two collections and
  its indices are slots, so one pattern id can appear twice
  ([design](../../design/pattern-shows.md#pattern-set-switch)).
- **A Performance Generator's show plays down its Show wire.**
  `PerformanceGeneratorBody` owns the audio clock and publishes show and position
  to `showPlayback.ts`; the generator's evaluate handler draws it there (its bake
  when one fits the canvas, else `renderShowFrame` with a render context per pass
  prefix), so the LED output, its node preview and any post-chain draw it as the
  SD player does. A recording steps its own pass through `setShowPassPosition`.
  The body has no canvas. Reading those main-thread stores keeps the generator
  out of the preview worker (`WORKER_EXCLUDED_TYPES`).
- **The Performance SD player plays every ready song.** `SHOW_TRACKS[]` lists them
  in library order from the first ready song (`showTrackOrder`), each with its own
  show; at the end the tail frame draws at `showDurationMs` and the next song
  loads, wrapping. Next and Previous step through the list. Each song starts with
  the last one's transition, burst and ramps cleared.
- **Beat accents are shares, rolled once per beat.** `generateShow` rolls one
  number per accent beat (every beat in a chorus or drop, every second in a
  verse, none in an intro or outro): below Particle Bursts it is a burst, below
  Particle Bursts plus Beat Flashes a flash, otherwise bare. So a beat is never
  both, and bursts win when the shares add past 1. Defaults and the old Beat
  Flash checkbox's reading are in `state/player/performanceAccents.ts`;
  `normalizeLoadedGraph` rewrites a saved `beatFlash`. Both are bake-time
  properties (`BAKE_TIME_PROPERTIES`): a change needs the shows generated again.
- **The beat flash is time-based on both sides.** The device's `showFlashAt`
  scans the served events on the song clock with the preview `beatFlashAt`'s
  `BEAT_FLASH_*` constants and brightest-flash rule.
- **Frame nodes after an engine are its post-chain.** A Music Player,
  Performance Generator or Pattern Slideshow may reach its LED output through
  Brightness, Blur, Blend and other frame nodes. `engineFrameOutputs`
  (`state/upload/buildMode.ts`) is the one reach rule (build mode, show target,
  slideshow routing, validation); never test for a direct `frame` wire.
  `enginePostChain` (`codegen/enginePostChain.ts`) collects the chain; its number
  and switch inputs are resolved by the engine's control routing as `scalarInputs`,
  and a remote, link or touch source reaching it any other way is an error. A
  number worked out from an Audio node is compiled in the chain instead. That
  Audio node becomes an audio `GroupInput` so its readers use the host's globals,
  and `showAudioEngine` hosts the engine even when the node sits inside a Group.
  `buildPostFrame` compiles it with `buildPattern` into `postFrame()`, unpooled,
  behind an `EngineFrame` that copies `leds` (`::memcpy`; FastLED overloads
  `memcpy`), after the engine composites and before the strip copy. A slideshow
  driving several outputs refuses a chain (shared canvas).
- **A player applies its output's wired Enabled and Brightness** through
  `ledOutputRuntimeCpp`, as a normal sketch does. The output's Controls and LED
  actions still go to the player's own lamp (`routeControlsToEngine`).
- **Pattern Slideshow** (`src/state/patterns/patternSlideshow.ts`):
  `slideshowSettings` resolves order, timing, transition, audio-reactive and seed
  once, read by both the evaluator and `showGenerator.ts`, so a wired Min Time, Max
  Time or Transition overrides the property the same way on both sides.
  `isPatternShow` keys the generator on this node, not on a Music Player with no
  card; a Music Player with no SD card and amplifier is a validation error
  (`showEngineIssues`). Behaviour:
  [pattern shows](../../design/pattern-shows.md#pattern-slideshow).
- **Author tags** (`patternTags.ts`, `SavedPattern.bestOn`) promote and never
  exclude, and curation lives where patterns are browsed, so one-click saves stay
  one click and `savePattern` carries `bestOn` and `categoryId` across a
  `replaceByName` save. `formTagForOutputForm` defaults the picker's Output facet
  from `outputRoutes` on the root graph
  ([rules](../../design/pattern-shows.md#choosing-patterns-for-a-collection)).
- **Pattern cost is two estimates with two sources, and neither is a second model.**
  - Firmware RAM is `estimatePatternFirmwareRam` (`validateGraph.ts`): the same
    `graphAllocations` walk the deploy gate uses, asked about one pattern at
    `currentFirmwareDims()`. A node that holds state is added there
    (`STATEFUL_EXTRA_BYTES_PER_LED` and neighbours). It is banded against the
    board's `internalRamBudgetBytes` (`patternRamBudget`), per LED only when the
    board declares none; on a PSRAM build only state and palettes count.
  - Flash is `patternFlashEstimate`: generated pattern code with comments and
    spacing removed, times `FLASH_BYTES_PER_CODE_CHAR`, a ratio fitted to the
    `pattern-collections` compile fixtures and refitted by recompiling them.
  - Render weight is timed in its own pass (`timeRenderBlocks`) on the fixed
    `RENDER_WEIGHT_GRID` whatever grid the pattern is rated on, stored as a
    multiple of a plain Plasma pattern timed the same way in the same session. The
    fixed grid makes it one number per pattern. Each block is timed whole with a
    clock read at each end (browsers coarsen `performance.now()` past a light
    frame) and the fastest block is kept. It is a browser timing for ranking, never
    microcontroller frame time, and the copy says so.
  - The rating render and the timing pass both release their evaluator namespace;
    a Node script that rates must call `resetEvaluatorState()` between patterns.
    Changing what a rating stores means bumping `ANALYSIS_VERSION`
    (`patternRating.ts`; it is in every cache key). The popup and picker must rate
    with the same `currentRatingContext()`. Bands and formatting:
    `src/state/patterns/patternCost.ts`.
- **Transitions.** Style rules, the five registration sites, id density, endpoint
  maths and parity hazards are in the
  [transition catalogue](../../design/transition-catalogue.md). Show-side traps:
  the generator narrows `TRANSITION_HELPER_CPP` by scanning for `    case N: {`,
  so a new arm's braces must balance with none inside comments, and the SD player
  cannot narrow.
- **A collected pattern reaches a show as pieces of its own sketch, and what no
  rule lifts is dropped silently.** `buildPattern` (`src/codegen/showGenerator.ts`)
  compiles each pattern with `generateCpp`, then keeps only what it recognises:
  per-node globals renamed with the `p<N>_` prefix (`buf_`/`field_` buffers,
  `_fb_` histories, image palettes, Slice Tiling's `_bits_`/`_bitsB_` tables),
  formula shims, `_xyMap`, Code-node globals, the one-function helpers in
  `HELPER_SIGS` (signature to the first line that is exactly `}`), the blocks in
  `SHARED_HELPER_BLOCKS` (found by exact constant text, since several functions
  and a struct defeat the brace capture) and the loop body. A new file-scope helper
  or per-node global needs a lifting rule: when Shape moved onto the shared SDF
  helper and Slice Tiling arrived with the lattice helper, every show holding
  either stopped compiling while every text-level test passed.
  `showGenerator.test.ts` sweeps every field, frame and composite node at every
  select option through a one-pattern show and names any file-scope name the
  pattern's own sketch declares, its render function uses and the show never
  declares (the show category is out of the sweep).
  - A Transition node's 3D helpers lift as the `transition3d` shared block and
    dedupe against `transitionSupportCpp`.
  - Show transitions embed `FRAME_SAMPLE_HELPER_CPP`. When collected patterns also
    lift that block (Frame Warp, Smooth Frame Transform, Tile Symmetry), emit it
    only when transitions are disabled: deduplicating the standalone list cannot
    remove a block embedded in the transition helper. Test both modes.
  - `buildPattern` lifts file-scope declarations and the `loop()` body only.
    Until a pattern's `setup()` is lifted, it throws on a setup line an empty
    pattern does not have, or on a referenced file-scope name no rule lifts
    (`paldef_*` and forward declarations of lifted helpers excepted), rather
    than emit a show that skips the step or does not compile.
  - Collected text patterns lift the display-text blocks and wired-font tables with
    their render body. Helpers expose individual blocks so show, player, post-chain
    and control graph dedupe each operation. Remove shared blocks before capturing
    Code-node globals, which can contain them.
- **Firmware compiles only what can run.** Transition arms, 3D support, the frame
  sampler, palette tables and built-in show patterns are narrowed at generation to
  the reachable set: a Music Player's or slideshow's wired pool (crossfade alone
  when unwired); for an SD performance player, what its shows composite and name,
  edits included (`showTransitionStyles`, `showPaletteNames`, `showPatternNames`),
  or before any show exists what a generated show can reach
  (`performanceTransitionStyles`, `generatedShowPaletteNames`,
  `generatedShowPatternNames`). A player whose shows composite no transition
  (a one-pattern collection included) compiles no dispatcher, no `showA`/`showB`
  and no `CMD_TRANSITION` arm. The capacity meter measures with the analysed shows
  on hand.
  - A show without a collection plays built-in patterns compiled from the same
    nodes the preview draws (`src/state/player/builtinShowPatterns.ts`), numbered
    by the slots the player on that card compiled. An effect built-in names its
    `source` node (Kaleidoscope is a radial Mirror over a fine Plasma); every node
    with a `speed` or `paletteIn` port takes the show's raw speed and palette (set
    as properties in preview, wired as role inputs in the sketch).
  - A built-in whose node tops out below the old rate carries a `clock`:
    Simplex2D (now Noise fbm, whose speed arrives clamped at 1.2 against 3) runs
    its animation `SIMPLEX_SPEED_AS_FBM` (2.5) times as fast. The preview multiplies
    the pattern's tick and keeps elapsed time unscaled; `buildPatternRenderers`'
    `clocks` emits `t = ms / 1000.0f * 2.5f` in that `render_pN` alone, and
    `millis()` timers keep real time. Scaling the clock, not fbm's range, leaves
    other fbm uses alone.
- **A pattern on both sides of a transition renders once**, or its state steps
  twice a frame (a Trails fade, a simulation). A transition runs from the pattern
  playing before it to whichever its live `SET_PATTERN` state names, until it ends
  or the next starts, and composites only while those differ. `renderShowFrame`
  compares `showRendererKey` of the two sides; the performance player guards its
  composite with `prevPatternId != patternId`; a Music Player and slideshow only
  start a transition to a different pattern, so carry no guard. `showTransitionStyles`
  applies the same rule, so a style only a same-pattern transition names is not
  compiled. The preview keys a built-in pattern's state by name
  (`builtinShowPatternGroupId`), not node type: Fire and Fire2012 have separate
  state, as the player compiles them. `generateShow` carries its repeat exclusion
  across section boundaries and drops a switch into the pattern already playing;
  a hand edit still can name one.
- **The outgoing pattern keeps its settings through a transition.** `generateShow`
  sets a section's palette, speed and energy at its boundary `TRANSITION`. The
  preview renders the outgoing side from the state just before
  (`showStateAt(show, tr.startMs - 1)`) and the incoming side from the live state.
  The performance player matches: `CMD_TRANSITION` sorts first at its instant and
  copies the role values `render_pN` takes into `prevReactivity`/`prevSpeed`/
  `prevPalette` beside `prevPatternId`; `renderPattern` takes the values to render
  with from its caller. Only a show-file player that compiles a transition and
  passes role values carries the copies (built-in patterns always pass speed and
  palette; a collection only with Use group inputs and only the roles its patterns
  read). The dead-code corpus reaches them through `performance-builtin` and
  `performance-collection`.
- **A collection show schedules by position.** `SET_PATTERN` indexes the show's own
  `ShowFile.patternSet` (version 2 only). `buildShowPayload`
  (`src/utils/showUpload.ts`) compiles the one `render_pN` table from the first
  ready show's `patternSet`, so every packaged show must share one vocabulary.
  Drift is a comparison, not a timestamp: `showFreshnessIssues` (`showFreshness.ts`)
  compares stored shows with the wired collection and live group registry, and
  `buildShowPayload` refuses rather than warns; `showPackagingIssues` is the one
  funnel the deploy popup calls. Only a locked span (`show.locks`) or a legacy
  `edited` show with no `locks` (a full-duration lock whose message names Revert)
  can go stale. `regenerateShow` reads the wired collection live, so
  `PerformanceGeneratorBody`'s regenerate effect keys on it
  ([behaviour](../../design/pattern-shows.md#collection-driven-performance-generator)).

## Show sequencing

The contract is [show sequencing](../../design/pattern-shows.md#show-sequencing).
Traps where preview and firmware split:

- One pick module, `patternPick.ts`, with the C++ twin `patternPickCpp`. Equal
  positive weights over the whole collection keep the historical one-draw formula,
  so a seeded slideshow and an unweighted sketch stay byte-identical. The table is
  emitted only when weights differ, a weight is 0, an energy tag is set or a
  sequence step picks by tag.
- Weight 0 is never an automatic choice; a step, timeline or sequence naming the
  index still reaches it. Section tags steer the Performance Generator only; the
  slideshow filters no energy.
- The `entry` flag is added only to a Restart pattern with a non-const static or
  persistent buffer; a stateless Restart pattern's device clock stays the show
  clock. The show preview gets the same answer from `showEntryPolicies.ts`,
  which asks `buildPatternRenderers`; the Performance Generator body publishes
  it as `showPlayback.entry`. It imports codegen, so it stays out of the
  startup bundle. The Music Player and Pattern Slideshow are evaluated in the
  preview worker, so the live preview works their answer out on the main
  thread (`deviceEntryResetsRefresh.ts`, codegen lazy-loaded, built with each
  engine's audio and role inputs, and for the Music Player the analysed songs'
  show inputs: `state/player/showParams.ts`, which the upload uses too) and
  hands it to the evaluator as data
  (`deviceEntryResets.ts`, the worker request's `deviceEntryResets`).
  `entryPolicyAt` plays a Restart pattern answered false as Resume; with no
  answer yet it restarts.
- `SET_PARAM` indexes `ShowFile.params`; the PARM trailer is written only when a
  show names one. `ShowRamp` carries `sample` and `begin` as methods because
  Arduino prototypes a free function above the type.

## Audio levels

- **Live analysis runs once per contiguous 512-sample hop.** `audioEngine.ts`
  and `decoderAudioEngine.ts` take hops from an AudioWorklet (`hopTap.ts`,
  `hopAssembler.ts`), as the firmware analyses every block; a frame reports a
  beat if any hop since the last one had it (`foldBeat`). Where AudioWorklet is
  unavailable they fall back to one AnalyserNode read per animation frame. A
  mono decoded track feeds the same samples to left and right.
- **Beat Detect gates FastLED's beat; it does not replace it.** Every live source
  arrives with FastLED's beat found. `gateNativeBeat`
  (`src/audio/beatDetection.ts`) lets one through only when FastLED's confidence
  reaches Threshold (default 0.4) and `nativeBeatCooldownMs` (0.6 of the beat
  period, 250-600 ms) has passed since the last. The cooldown sits above the
  half-beat, so an offbeat or flam gives one response, not two. The preview reads
  the unscaled clock (FastLED's beat is real time; firmware reads `millis()`).
  `nativeBeatGateCpp` is the firmware twin; every host publishing `_audioBeat` from
  a FastLED processor also publishes `_audioBeatConfidence`
  (`getBeatConfidence()`), and the SD player's decoder-fed control sample runs the
  same gate, reading Threshold from the node and refusing a wire into it. A payload
  without `beatConfidence` counts every beat as certain. Attack, Decay and the
  flux/onset/contrast outputs belong to the spectral-flux detector, reached only by
  audio FastLED did not analyse (a baked show envelope).
- **An audio source switch shares one Processor and never resets it.**
  `state/audio/audioSourceSwitch.ts` changes which source feeds FastLED's
  `Processor`, so every reader keeps its `_audio*` globals. `_audioSourceApply`
  changes gain, noise gate and mic profile only where the processor runs (the
  decoder tap's analysis task, or `updateAudio`). `Processor::reset()` is off
  limits: it drops the detectors and the `onBeat` callback. Each source holds its
  own I2S port: ESP32-audioI2S 3.0.12 and arduino-audio-tools both take I2S0, so a
  capture source beside the decoder opens on I2S1 through the FastLED factory's
  `i2s_num`, and the PCM1802 and SPH0645 adapters are rewritten onto it
  (`onI2sPort`). An idle capture input is drained and, while a capture is active,
  the decoder ring is dropped, so a switch never analyses stale audio. The meter's
  decoder volume undo applies only while the decoder is heard.
- **Decoder analysis waits for the speaker (browser).** The in-app player taps the
  media element before the output device, so a frame published at once runs ahead
  by `baseLatency + outputLatency`. `DecoderAudioEngine` holds each frame in an
  `AnalysisDelay` (`src/audio/analysisDelay.ts`) and publishes the newest frame
  whose sound has played, folding a beat from a dropped older frame into it; each
  frame owns its spectrum array. The hold is the speaker delay less
  `PICTURE_LATENCY_MS` (`analysisHoldMs`; a released frame still waits about 50 ms
  at 60 Hz for the preview step and display), and the loop also subtracts the
  preview worker's one step (`setPreviewPipelineMs`). Microphone and line-in get no
  hold: capture latency is not reported by the browser.
- **A baked show's spectrum is FastLED's equalizer, run offline.** Song analysis
  feeds every hop through the same `EqualizerSpectrum` the live analyzer uses and
  stores 16 bins at 50 Hz (`src/audio/spectrumTrack.ts`). Preview and player fill
  the 32 slots as `bin[slot >> 1]`, like `getEqBin(b >> 1)` live. Preview
  `FFTAnalyzer`, Beat Detect and Percussion read these slots, not the envelope's
  bass/mids/treble, so a show fixture setting only `bass` reads silent. The
  firmware loads the equalizer block only when a pattern reads `_audioSpectrum`
  and falls back to a three-band fill when it does not fit in memory.
- **A baked show's Vibe, Song Structure and Pitch Detect are browser mirrors, run
  offline.** Analysis runs `FastLedAudioAnalyzer` over the song in 512-sample
  chunks and stores one fixed-width record per 50 Hz frame; `src/audio/detectorTrack.ts`
  holds the layouts and encode/decode shared by preview, `showFileToBinary` and the
  player emitter. The writer appends an `ADET` trailer after `AENV` (and `PARM`);
  the player emits its reader only when a collected pattern reads a detector
  global, loads only those blocks, seeks past the rest, and treats an absent or
  unknown trailer as no detectors. One-frame events (`downbeat`, `drop`, `noteOn`)
  fire once per served frame on both sides (preview `ShowDetectorCursor`, sketch
  `audioDetLast`); levels take the frame holding the position, not an
  interpolation. Waveform is not baked. Trap: a sketch that reads a detector global
  but not a particular one loses that store to the dead-code pass, so a reader test
  must read every global it asserts. See
  [audio detectors](../../design/audio-detectors-and-hardware.md#payload-and-baked-shows).
- **An SD show offers the decoder too.** `audioCapabilitySources`
  (`src/state/audio/audioCapabilities.ts`) resolves Audio Decoder for a
  Performance Generator with an SD card and an amplifier, as for a Music Player
  (which wins when both exist), so a Stereo VU Meter wires to it. The show
  player's rails read the decoder tap, falling back to the baked envelope
  (`audioEnvFrames`) while decoding starts. Adding a meter, or the meter's Health
  repair, adds the decoder Audio node when the graph has none. Preview: the show
  plays through `PerformanceGeneratorBody`'s own `<audio>`, so that body hands
  it to the decoder engine while it owns the transport, and `LEDPreview` stands
  its local player down (one engine element at a time). Its volume goes through
  `setPlayerVolume`, never `audio.volume`.
- **VU levels are gated and scaled in one place per side.**
  `src/audio/stereoLevels.ts`'s `VU_RMS_NOISE_GATE`/`VU_RMS_REFERENCE` condition
  every browser producer of `leftLevel`/`rightLevel`;
  `src/codegen/audio/stereoLevelCpp.ts`'s `vuNormalizedLevelCpp` emits the matching
  C++ from the same constants, and both `audioEngineCpp.ts`'s PCM1802 capture and
  `playerSketchGenerator.ts`'s decoder tap call it instead of measuring raw RMS.
  - **The meter and Loudness have different full scales.** The meter fills at
    `VU_RMS_REFERENCE` (0.5 RMS); Loudness stays on `LOUDNESS_RMS_REFERENCE`
    (0.25 RMS), the scale its readers were tuned on, so every Loudness producer
    multiplies the meter by `METER_TO_LOUDNESS` (`audioLoudness`,
    `decodedLoudness`, `captureLoudnessCpp`, `decodedLoudnessCpp`; the mic's
    chunk RMS reads `LOUDNESS_RMS_REFERENCE` directly). A pattern that maps a
    raw Left/Right level onto a 0–1 range must allow for it, as String Stereo
    Lanterns does. Levels stored on the old scale are restated, never
    re-analysed: `channelLevelReference` absent on a `SongAnalysis`, or an
    `AENV` version 3 envelope, goes through `legacyChannelLevel` /
    `envelopeChannelLevel` (firmware: `audioEnvLevelScale`), and the binary
    writer always emits version 4.
  - **The decoder volume is undone.** ESP32-audioI2S scales decoded PCM by
    `volumetable[vol]/64` in `Gain()` before the tap, so the rails tracked the
    volume knob (bench: 0.75 low at default volume 18). `rmsScaleExpr` multiplies
    the RMS before the gate is subtracted (folding it into `gainExpr` would scale a
    level the gate already subtracted from). `playerSketchGenerator.ts` mirrors the
    table as `DECODER_VOLUME_TABLE`, states the starting `_decoderVolumeComp` in
    setup and recomputes it beside `audio.setVolume()`. The mono FFT feed stays
    uncompensated (FastLED's adaptive normalisation has no absolute scale).
  - **Browser: never set `player.volume`.** It scales the samples the
    `MediaElementAudioSourceNode` hands the graph, so meters and Loudness tracked
    the slider. Use `DecoderAudioEngine.setVolume`, which keeps the element at 1 and
    applies volume on a gain node after the analysis tap. Volume zero is the one
    level analysis follows: a gate before the analysers closes, so a muted player
    rests the lights, as a board at decoder volume 0 measures silence.
- **The decoder tap analyses in its own task on core 0, never the LED loop.**
  FastLED's `Processor` with every detector a collection reads costs about 10 ms
  per 512-sample block on an ESP32-S3; in the loop it took 38 ms of every frame
  (16 fps on a 256 kbps station, 2026-10-30). `_decoderAnalysisLoop` is woken by the
  producer, updates the processor, publishes plain values (`audioFeatureReadCpp`)
  and yields a tick per block so core 0's idle task feeds the watchdog. After setup
  nothing else may call `_audioProcessor->`: the loop keeps only the one-frame
  events (`audioFeatureEdgesCpp`, from callback counters), and Pitch and Waveform
  read a copy of the newest block (`_decoderTapSample()`) because `getSample()` is
  replaced mid-read.
- **A slideshow analyses its live input the same way.** On a dual-core ESP32
  `audioEngineForGraph(..., { ownCore: true })` emits `_audioAnalysisLoop`, which
  owns the capture input and the processor; an S2, C or H part keeps the
  `fl::task::run(0)` pump in the loop. In the loop, a frame slower than a block
  finds more blocks waiting and analyses all of them, so a show of audio patterns
  settled near 10 fps whatever it drew (442 LEDs, S3, 2026-12-31). The task writes
  `_live*` values and `updateAudio()` copies them into `_audio*` once a frame:
  `mutedAudioCpp` zeroes and restores `_audio*` around the patterns, which a task
  writing them directly would undo. It rests a tick only once caught up, or every
  eighth block: with every detector on, a block takes 11 to 12 ms of the 11.6 ms it
  lasts, so the task runs nearly flat out (97 to 100% of blocks kept at Full or Half, 90% at
  2x smooth). A wireless update ends the task first (`AUDIO_ANALYSIS_STOP_CPP`).
- **The decoder tap analyses a block only once the speaker has played it.**
  `audio_process_i2s` runs just before `i2s_channel_write`, which blocks until the
  DMA queue has room, so every tapped sample is still `dma_desc_num *
  dma_frame_num` frames from the listener: 16 x 512 in ESP32-audioI2S 3.0.12
  (186 ms at 44.1 kHz), 6 x 512 bytes of 16-bit stereo (768 frames) in
  arduino-audio-tools' `I2SStream` behind the Bluetooth sink. `DECODER_TAP_OUTPUT_FRAMES`
  states the queue for the sink in use, `DECODER_TAP_DELAY_BLOCKS` rounds it to
  512-sample blocks (16 or 2, the same at every sample rate), and the task takes a
  block only while more than that many newer blocks are queued; the ring is that
  depth plus four blocks of slack (20 KB static on the SD and radio players). Held
  blocks are never analysed after a pause and drain ahead of the next track's first
  blocks. The browser twin is `AnalysisDelay`.
- **Tap levels wait in the ring with their block.** The I2S callback sums each
  block's squares into `_decoderTapSquares`; the analysis task adds them to
  `_decoderLeftSquares`/`_decoderRightSquares` when it takes the block. Summed in
  the callback, the VU rails and Loudness ran the whole queue ahead of the bands
  and beat.
- **Golden vectors freeze a renderer with a planned cross-language twin.**
  `src/state/audio/__tests__/stereoVuGoldenVectors.ts` holds the fixed input
  (`STEREO_VU_GOLDEN_STEPS`, `STEREO_VU_GOLDEN_PROPERTIES`) in its own module so a
  C++ replay harness can import the same steps. Recorded output lives in a sibling
  `.vectors.json`, regenerated only deliberately
  (`STEREO_VU_UPDATE_GOLDEN=1 npx vitest run <file>`), never by letting a failing
  test rewrite its expectation. Steps land mid-behaviour (partway through a
  release, just past a hold), because a settled comparison cannot tell a broken
  ballistic from a correct one.
