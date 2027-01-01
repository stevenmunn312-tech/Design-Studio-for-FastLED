# Pattern shows

How the studio runs a set of patterns as a show: a Pattern Collection played by a
Music Player or a Pattern Slideshow, the Performance Generator that schedules a
collection against one song, and the sequencing rules all of them share. Preview,
the slideshow sketch, the generic SD player and the Performance Generator follow one
contract; where code is the authority this note says which module.

## Three show paths

| Path | Nodes | Scheduling |
|---|---|---|
| Live single graph | pattern -> LED output | none; one pattern |
| Generative show | `PatternCollection` -> `PatternMaster` (**Music Player**) or `PatternSlideshow` -> LED output | runtime: random or sequential pick, or a `sequence`, on a timer, beat or drop |
| Music-synced show | Music Library (a store, no wire) + `PatternCollection` + `PerformanceGenerator` -> SD Card (bench part) | deterministic, analysis-driven, baked to one song |

```
[Library] --drag--> pattern groups --> Collection --patternset--+
Player Controls ------------------------controls--------------->+--> Music Player --frame--> LED output
Player Particles -----------------------particleFx-------------->+         ^
                                                      transition pool + beat triggers
```

A lone pattern wired to `MatrixOutput` (the LED output) still compiles and uploads
just that pattern. A Music Player is the SD/Bluetooth/radio workflow only: without
an SD card (or another music source) and an amplifier it is a validation error that
names the Slideshow (`showEngineIssues`).

## Model

1. **Library.** A persistent vault of saved pattern groups (`patternLibrary.ts`).
   Browser-local state is the first cache; the local helper mirrors user patterns
   into JSON files when available.
2. **Collection.** A subset of the Library for one show. The on-canvas
   `PatternCollection` node absorbs patterns into an internal list (reusing the
   group/subgraph machinery) and outputs the `patternset` type.
3. **Music Player.** The show engine. Inputs: `patternset`, a `transitions` pool
   (`TransitionPool`), `audio`, `beat`, `controls`, `particleFx`, and timing inputs
   (`minTime`, `maxTime`, `transitionSec`). The beat and drop triggers are offered
   only with an audio source wired; otherwise changes are timer-based.

Pattern Order is **Random** (default; never repeats the current pattern on an
advance), **Sequential** (starts at the first entry and wraps) or **Sequence**
(below). `asSlideshowOrder` resolves it for the preview and the SD player alike.

**Auto Change** (on by default, and an input) decides whether the show changes by
itself. Off, the order still picks the opening pattern, and only a control, a Pattern
Set Switch or a Home Assistant light moves the cursor. Off with no wire, both players
ignore `AUTO_CHANGE_TIMING`, the node greys those rows, and the sketch has no timing
code. Wired, the hold is pinned at its start while the switch is off, so turning it on
begins a whole hold. The transition plays either way. A Sequence ignores the switch.
Checks warns when nothing can move the cursor.

**Beat Transitions.** After each transition finishes, the player picks a cooldown
between Min Time and Max Time, ignores beats during it, then changes on the next
fresh beat. Max Time bounds the cooldown, not the pattern's duration: with no beat,
the pattern keeps playing. A wired Beat input overrides the Audio input's beat in the
preview and the decoder beat in the SD player. With the checkbox off the player
changes on the random timer alone. Beat-triggered particles are independent of it.

**Energy Pacing** leans each hold toward Min Time when the track is intense relative
to its own recent range, and toward Max Time when calm. **Dwells & Bursts** sometimes
holds twice Max Time and sometimes makes eight changes in quick succession. Both feed
the same cooldown, so Beat Transitions still puts every change on a beat. Rules:
`src/state/player/patternPacing.ts`.

`PatternMaster` is the internal type of Music Player. `CrossfadeCycle` is the smaller
fixed four-input alternative; `Transition` stays the manual two-input A->B primitive.

## Which pattern is playing

`src/state/patterns/patternSelection.ts` is the one definition, shared by an encoder
on a panel, the OLED Pattern Browser, the show advancing itself, and the SD player on
a device with no app. There is one cursor: the pattern the LEDs show or head to.

- **No confirm step.** Previous, Next and an encoder move the cursor and the LEDs
  follow. A highlight-then-confirm design was removed: in use, changing the pattern
  was the point of turning the knob.
- **Wrapping.** Past the end goes to the start and back. An encoder has no ends.
- **Stepping and transitions.** A step while a pattern holds gets the show's
  transition. A step landing mid-transition cuts straight to the new pattern, so
  fast stepping lands on each pattern instead of queueing transitions. The cursor
  names where the LEDs are heading, so a panel names the step at once and a
  transition names its incoming pattern from its first frame. Every step restarts
  the dwell.
- **Ordering.** An auto-advance and a press on the same frame resolve in the user's
  favour.
- **Choosing one outright.** A Home Assistant light's effect list names a pattern
  rather than a direction. The choice is a step to that pattern and nothing more: it
  moves the same cursor, so the transition, the cut, the restarted dwell and the show
  carrying on from there all follow from the rules above. Choosing the pattern the
  LEDs already head to changes nothing. A choice lands after any step of the same
  pass. A show in Sequence order plays its own steps and takes none; behind a Pattern
  Set Switch a choice outside the set in play is ignored
  ([networking](networking.md#effects-from-a-show)).
- **The collection changing underneath.** The cursor carries an id and an index. The
  id survives a reorder (dragging a pattern does not change what is on the LEDs);
  the index survives a deletion (the running pattern's slot goes to its successor).
  Do not reintroduce a bare `% count` or key show state on the pattern count: that
  restarted the whole show whenever the collection was edited. On a device the
  collection is fixed at compile time, so reconciliation is browser-only.
- **Encoder counts are not steps.** A KY-040 detent is four quadrature counts.
  `encoderSteps` divides by a caller-supplied `ENCODER_COUNTS_PER_STEP` (the browser
  encoder body produces mouse drag, a different unit), ignores the first reading, and
  treats a jump beyond `ENCODER_RESEAT_COUNTS` as a re-seat (Reset On Press slamming
  the count to zero).
- **Firmware.** Wrapping, detents and step rules are the shared half
  (`patternSelectionCpp.ts`). The show sketch publishes `transitioning ? nxt : cur`
  into the cursor every pass; any other value at the top of the next pass is a step
  (holding starts the transition; mid-transition cuts). The SD player does the same
  with its `patternId` and transition clock. Both seed the cursor with the opening
  pick.

### The player owns the selection, not the panel

An early Pattern Browser kept its own cursor on the Info Display, so choosing
changed what the panel said while the LEDs carried on: a display describing
something the hardware is not doing. The player holds the patterns, so it owns the
cursor; controls control it; the display displays it.

```
Encoder -+
Buttons -+-> Player Controls --playercontrols--> Music Player --display--> OLED Display
                                                      | frame
                                                  LED output
```

| Player Controls input | Type | Source |
| --- | --- | --- |
| Pattern Selection | `float` | rotary encoder position |
| Previous Pattern | `bool` | button |
| Next Pattern | `bool` | button |

Buttons and encoder both exist because a panel may have three buttons and no encoder.
The Music Player publishes the whole selection (collection, names, running pattern,
count) inside its `display` envelope; a display reads it from that one wire and does
not decide or wire the collection itself.

### Player Controls and Player Particles

`PlayerControls` carries physical and touch inputs to the player as one
`Controls` bundle. Its functions, chaining and edge rules are in
[touch controls](touch-controls.md#player-controls).

`PlayerParticles` owns the beat-particle overlay: enabled, colour, random colour and
style, style, intensity. Its `Particle FX` output wires to `particleFx` on a Music
Player or Pattern Slideshow; the existing beat input stays the trigger (a slideshow
bursts on its Audio wire's beat). It is distinct from the standalone Particles frame
generator. `playerParticlesWiredTo` (`src/codegen/player/playerParticlesConfig.ts`)
is the one resolver both generators freeze it with, and `PARTICLE_OVERLAY_CPP` the one
function the slideshow sketch draws it with.

Patterns react to audio individually: each generated `render_<name>()` gets the
shared mic-derived globals (`bass/mids/treble/beat`); the preview reads the audio
store.

## Pattern Slideshow

`PatternCollection -> PatternSlideshow -> MatrixOutput`: a collection on a timer for
slow patterns on a wall, with no card, amplifier or transport.

`isPatternShow` keys the generator on `PatternSlideshow`, so the three generators are
told apart by which node is present, not by absent hardware. The slideshow publishes a
`display` output like the other sources (see [displays](displays.md#content-the-wire-chooses)).

Differences from Music Player, each with its reason:

- **The player's hold, with listening switched off.** A hold is random between Min
  Time and Max Time with or without Audio Reactive; equal values are a fixed hold and
  compile to one constant. Audio Reactive turns on only the listening timing: Beat
  Transitions, Energy Pacing, Dwells & Bursts. Defaults are an unequal 8 to 30 s so
  pacing has range. The preview and
  `showGenerator.ts` both read `slideshowSettings`; the inline editor disables the
  listening rows without Audio Reactive.
- **Audio Reactive is a live gate.** Its socket starts hidden; expose it, or drop a
  wire on the row. Off, wired or not, the patterns hear silence, nothing fades, and
  holds run on their timer (a Sequence hold counts seconds, not beats). Unwired and
  off, the sketch compiles the patterns deaf (`slideshowPatternsListen`). Wired, it
  compiles everything that listens and gates it on `_showReactive`: `mutedAudioCpp`
  zeroes the audio globals the patterns read around their render and restores them,
  so VU rails, particles and frame nodes after the show still hear the room.
- **The timing switches are live too**, here and on the Music Player: Beat Transitions,
  Energy Pacing and Dwells & Bursts each take a wire. Wired, its timing is compiled in
  and read every pass, together with Audio Reactive on a slideshow. A wired Beat
  Transitions keeps a Sequence's holds both ways, in seconds and in beats
  (`seqHoldBeats`).
- **A built-in fade.** Transition 0 is a cut; above it, with nothing wired, a fade,
  so the one everybody wants first needs no `TransitionPool`.
- **Audio is live-only and off by default.** No decoder to tap, so `audio` accepts a
  microphone or line input. Slow relaxing patterns should not twitch at room noise
  unless asked.
- **Ports and rows are the player's.** The slideshow declares the player's `beat`
  input and draws Timing rows in the player's order. A wired Beat overrides the Audio
  wire's detector for Beat Transitions and particles in preview and
  `showGenerator.ts` (`showControlRouting` reads it as a bool control and forwards a
  Beat Detect fed by the show's Audio node, with the node's Threshold). Beat
  Transitions is live only with a Beat or Audio wire, Energy Pacing only with Audio:
  `isPropertyEnabled` greys the row, and `slideshowSettings` takes `beatSource` so an
  unfed switch runs as a timer instead of waiting for a beat that never comes.
- **Player Particles on the same wire.** `Particle FX` bursts on the Audio wire's
  beat with Audio Reactive on or off: wiring an enabled bundle is itself the ask. The
  sparks never move the patterns. The firmware draws them with `particleOverlay`
  before the silence fade.
- **Same step rules.** The slideshow owns a `PatternSelectionState`; a step
  transitions or cuts as on the player.
- **Controls reach the show.** `showControlTargets` names the LED outputs (blackout
  and dimming latch) and the slideshow itself (pattern intent). The loop applies the
  bundle through `_selUpdate` before rendering. The cursor is emitted for anything
  that reads or commands it, including a headless three-button build.
- **Master Speed changes motion, not the programme.** Holds and transition durations
  are wall-clock. The preview and sketch keep an unscaled elapsed clock for those and
  pass a separate accumulated animation clock into collected patterns, so speed 0
  freezes motion inside patterns without freezing the changeover. A Music Player
  refuses Master Speed because its animation clock is the track position.

### Pattern Set Switch

`PatternCollection x2 -> PatternSetSwitch -> PatternSlideshow`: one slideshow, two
collections, and a Select wire that picks which plays. One engine renders a build, so
two slideshows behind a Frame Switch are refused; this is the supported route.

- **One list of slots.** `patternSetSources` (`src/state/patterns/patternSets.ts`) is
  the one answer to what feeds an engine. A live switch (Select wired, a pattern on
  both sides) gives A's patterns then B's, and a set is a run of slots. Names,
  thumbnails, displays ("7 of 12") and board sync all count slots. With Select unwired
  the field picks a side when the sketch is built and only that side is compiled.
- **Shared patterns.** A pattern in both sets has a slot in each, with that
  collection's weight and entry policy, and one compiled function.
- **A change** uses the show's own transition, or cuts mid-transition as a step does.
  Each set remembers the pattern it was left on and opens with its ordinary first pick.
  Picks, Next and Previous stay inside the set. The board opens on whichever set Select
  names at power-on.
- **Silence fade.** With Audio Reactive on, only slots whose pattern listens
  (`isAudioReactiveSubgraph`) fade. A slideshow on one collection fades every pattern.
- **Sync.** A locked follower plays the leader's set and ignores its own Select.
- **Not supported:** Sequence order, a switch feeding a switch, and the Music Player
  or Performance Generator (`patternSetSwitchIssues`).

## Choosing patterns for a Collection

Filling a Collection is browsing. The add-patterns dialog uses facet chips (OR within
a facet, AND across) with a count per chip computed with its own facet excluded (a
chip reading zero while selected would make a narrowed list look like a thin
library). Facets: Output, Audio (Standard / Audio Reactive, from the pattern's graph),
Intent (scored intents minus audio-reactive), Rating (All / Strong 75-89 /
Exceptional 90+). Sort is a `<select>`. The shelf sorts and searches but does not
filter or label a row.

### Where a pattern looks best is authored

`src/state/patterns/patternTags.ts` holds three tags (`string`, `matrix`, `ring`) and
`SavedPattern.bestOn` holds the author's claim. Whether a pattern *renders* is
mechanical and almost always yes; where it *shines* is taste, so it is authored and
it **promotes rather than excludes**:

| State | Source | In a search for that output |
| --- | --- | --- |
| `best` | author tagged | sorted first |
| `works` | default, untagged | under "Also works here" |
| `poor` | derived | behind a count and "Show anyway" |

Only `poor` is derived, narrowly: content whose substance is a 2-D form (clock face,
text banner, wireframe). A plasma or noise field sampled along one row is still a
plasma. An author naming an output beats the derivation for that output. A tag on one
pattern never hides another. The three tags are coarser than `LedOutputForm` on
purpose (a corkscrew is a ring, a HUB75 panel is a matrix); `formTagForOutputForm`
maps a bench output onto one, which defaults the dialog's Output facet from
`outputRoutes` on the root graph.

Tagging is curation, so it lives where patterns are browsed: a bulk toggle in the
Library context menu (on/mixed/off), a chip row on each Pattern Insights card, and
the create-group dialog. The three context-menu saves stay one click (a modal on the
tweak-and-resave loop gets dismissed by the third iteration), so `savePattern` carries
`bestOn` and `categoryId` across a `replaceByName` save. Bundled patterns are curated
in `bundledPatterns.ts`, read-only, and each carries one or two tags (Pattern
Insights judges a pattern on the displays its tags name, an untagged one on a matrix
only; changing tags rejudges it).

## Firmware generation for shows

`src/codegen/showGenerator.ts` emits the controller `.ino` (pattern table,
current/next index, timer and beat logic, transition state machine reusing the
transition emitters) with one `render_pN()` per pattern, each in its own header. The
generator returns one string (every app surface handles one string), so headers
travel as marked blocks (`src/codegen/sketchBundle.ts`, comments in the one-file
form). At the helper boundary `splitSketchBundle` turns each block into `pattern_N.h`
with an `#include`, and the helper writes them beside the `.ino` in its cached
workspace and the fbuild scaffold.

Every pattern renders into `leds`, the composition canvas. A shape-mapped chain or
wired matrix then drives its own `ledsOut` through the PROGMEM table the normal sketch
bakes (`src/codegen/output/shapeMapCpp.ts`), so a ring, corkscrew or positioned string
plays a show like any other output. Traps for collected patterns and transitions are
in [player, shows and controls](../development/patterns/player-shows-and-controls.md).

## Collection-driven Performance Generator

The Performance Generator draws from a user-curated Pattern Collection instead of the
built-in section patterns, and its analysis can modulate each pattern. It keeps the
deterministic, beat- and section-aware scheduling of the music-synced path and borrows
the generative path's subgraph codegen, so any studio pattern plays on a device.

Inputs, in the order a show is described: `patternset`, `transitions`, `controls`
(declaration order is load-bearing: `spliceTargetPorts` walks it for drag-to-splice, so
the primary input stays first). Songs come from the Music Library store, not a wire.
Outputs: `frame` and `display`. With no `patternset` wired, built-in section patterns
play as before and `.show` version-1 shows stay readable. A collection with no song
warns ("Performance Generator has no music source").

### Pattern reference across four layers

`SET_PATTERN` is an **index into the collection that ships with the show**, not a
global enum.

| Layer | Collection mode |
|---|---|
| Generator (`choosePattern`) | index into the wired `patternIds`, among patterns eligible for the section (below) |
| `.show` | `ShowFile.version` 2 with `patternSet: string[]` (ordered group ids); `SET_PATTERN` carries `params.index`. Version 1 enum shows use `params.name` and have no `patternSet` |
| Browser preview (`showPreview.ts`) | evaluates the indexed group's subgraph through the group registry |
| Firmware player | the one `render_pN()` table from `buildPatternRenderers`, dispatched by index |

`buildShowPayload` (`src/utils/showUpload.ts`) compiles the player's one `render_pN`
table from the **first ready show's** `patternSet`, so every packaged show must share
one vocabulary. `showFreshnessIssues` (`showFreshness.ts`) compares stored shows with
the wired collection and the live group registry, and `buildShowPayload` refuses
rather than warns (`showPackagingIssues` is the one funnel, so the refusal reads as a
sentence). An unlocked show regenerates when the collection changes. Only a locked
span, or a legacy `edited` show with no `locks`, can go stale; the message names the
span or Revert. The packaged sketch is self-contained; the preview reads the live graph.

The timeline's `SET_PATTERN` dropdown lists the collection's patterns by name for a
version-2 show and edits by index.

### Section-aware pick

Each collection pattern can carry section chips (`patternSections`, set through
`graphStore.togglePatternSection`). A pattern is eligible if untagged or tagged with
the section's type; with no match the whole set is eligible, so a section always
renders. Weights, energy tags and the full pick rule are under
[Show sequencing](#show-sequencing).

### Palettes

Palette Mode chooses a palette per section (`performanceGenerator.ts`). Mood keys each
section on its energy (above 0.55 is energetic) and the song's valence, and draws one
palette per mood for the song, so a returning mood returns to its palette. Cycle steps
through the palettes in order, one per section. Fixed keeps `fixedPalette`.

The `palettes` input replaces the built-in sets for Mood and Cycle. A show file names
its palettes, so `wiredShowPalettes` (`patternCollectionWiring.ts`) reads only a Palette
Bank (its ticked presets, in order) or a Palette Selector (its one). A palette built
from colours offers no names, and Graph Health warns. With a bank, Cycle starts at its
first palette; Mood ranks it by `paletteVividness` (mean stop chroma) and gives calm
sections the quieter half and energetic ones the vivid half. Generation, the body's
regenerate trigger and upload's `paletteNames` all read the same resolver, so the
firmware compiles only the palettes the bank holds.

### Group-input roles ("Use Group Inputs")

`useGroupInputs` (default on) lets the generator modulate a pattern through exposed
`GroupInput` nodes tagged with a **role**, not a numbered port:

| Role | Type | Source |
|---|---|---|
| `reactivity` | float 0-1 | section energy (`SET_ENERGY`), an analysis value the pattern interprets freely |
| `speed` | float 0-1 | reuses `SET_SPEED`; its 0-2 multiplier is normalised (`min(1, speed/2)` in preview, `constrain(params[0]*0.5f, 0, 1)` in the player). Built-in show patterns take the raw multiplier (`PatternRenderers.rawSpeed`) |
| `palette` | palette | reuses `SET_PALETTE`; opt-in per input (below) |

- **One value per role, broadcast** to every input carrying it. The generator has one
  reactivity, one speed, one palette at any instant, so numbered inputs would have
  nothing distinct to fill. How the value combines is authored inside the pattern: a
  two-layer pattern that multiplies `speed` against each layer's constant keeps its
  ratio; wiring straight in replaces. The generator stays dumb.
- **Palette is opt-in per input.** A palette cannot be multiplied, and broadcasting
  one song palette to both anchors of a blend collapses it. Tag the one that should
  track the mood.
- **Role assignment.** The `GroupInput` body has a role dropdown (`setGroupInputRole`,
  writing `paramId` and the output `dataType`: `palette` or `float`). The `+ Input`
  button inside a group (`addGroupInput`) mints one. A plain-named Group Input that is
  a legal identifier gets its own lane via `SET_PARAM` (below).
- **Preview.** `renderShowFrame` evaluates the group subgraph with a `groupInputs` map
  keyed by role from `showStateAt`, the same `Group`-node binding path as the
  evaluator.
- **Codegen.** `buildPattern` keeps role-tagged `GroupInput` nodes; `generateCpp`
  emits `float n_<id>_out = <paramId>;` (float roles) or `CRGBPalette16 pal_<id> =
  palette;`. `buildPatternRenderers(..., roleParams)` widens each `render_pN` to
  `(uint32_t ms, float reactivity, float speed, const CRGBPalette16& palette)` (type per
  role from `ROLE_CPP_TYPE`; only the roles its patterns read). With the toggle off,
  or no roles, `render_pN(ms)` keeps its self-contained signature. `paletteFromId()`
  is narrowed to palettes `SET_PALETTE` can name.
- **Not built:** per-input distinct-signal mapping (Speed1 <- tempo, Speed2 <- bass).
  Hand-automate named inputs in the lanes instead.
- `beatIntensity` (generator option) and `BEAT_FLASH.intensity` (flash magnitude) are
  unrelated to the `reactivity` role; do not rename them.

### The generator is a player

The firmware behind it is already a player: `resolveBuildMode` selects
`performance-show`, which builds `playerSketchGenerator.ts` (mounts the card, decodes
a track, drives an amplifier, blits to one LED output).

- **`display` out** is Music Player's envelope on the same `player` kind;
  `DISPLAY_SOURCE_NODE_TYPES` and `templateDisplaySourceIds` in `buildMode.ts` now
  follow the selected engine (they were hardcoded to the two engines with a Display
  output, leaving a wired panel at Waiting).
- **`controls` in, but not all of them.** It holds the track and the lamp (transport,
  volume, blackout, dimming reach `playerControlApplyCpp`) but not the cursor: its
  patterns come from the timed show file and a Next Pattern press would be overwritten
  by the next `SET_PATTERN`. Hence its own `PlayerControlDestination`
  (`'performance'`).
- **The cursor follows the pixels.** `_sel_player` is what a panel reads to name the
  pattern, so the show's `patternId` is pushed through `_selSetActive` each pass;
  otherwise a panel names pattern 0 all song.
- The Music-synced SD Show starter ships a Pattern Collection wired to `patternset`.
  Optional would mean the song is scheduled against built-in patterns instead of the
  user's own.

## Show sequencing

One contract for weighted picks, entry policy, song lanes, ramps, named inputs and
looping sequences. New fields are additive: a missing field loads as the default
below, and a `.show` that uses no new command stays byte-identical.

### Pick rule

Each Pattern Collection entry has a weight 0-16 (default 1) and optional energy tags
(`calm`, `lively`, `peak`). Section tags are the ones `patternSections` stores. Weight,
energy and entry live on the collection node (`patternWeights`, `patternEnergy`,
`patternEntry`); the `patternset` port stays a list of group ids.

`src/state/patterns/patternPick.ts` chooses the next index; its C++ twin
`src/codegen/player/patternPickCpp.ts` is emitted only when the collection has at
least two patterns and some weight is 0, weights differ, any entry has an energy tag,
or a sequence step picks by section tag. Otherwise the four historical expressions
stay in source, draw for draw:

- preview: `(cur + 1 + Math.floor(rnd() * (n - 1))) % n`
- slideshow: `(cur + 1 + random8(PATTERN_COUNT - 1)) % PATTERN_COUNT`
- SD player selection: `(selActive + 1 + random(PATTERN_COUNT - 1)) % PATTERN_COUNT`
- SD player rotate: `(rotateIndex + 1 + random(patternCount - 1)) % patternCount`

Eligibility, in order:

1. Filter only the dimensions the moment supplies; an empty tag list matches
   anything. The slideshow has no energy moment, so energy tags do not change its draw.
   The Music Player's moment is the band from `pacingIntensity` (calm below 1/3,
   lively below 2/3, else peak), and only when some entry is tagged. The Performance
   Generator's moment is the section type plus the band of that section's energy
   against the song's section-energy range (a spread under 0.05 counts as 0.5, the
   pacing floor). Automatic slideshow and player rotation pass no section mask.
2. If nobody matches, the whole collection is eligible.
3. Drop weight 0. If nobody is left, stay. Weight 0 is never auto-picked; a Previous or
   Next step, a timeline `SET_PATTERN`, or a sequence step naming the index can still
   reach it.
4. Sequential order walks forward through the positive eligible indices.
5. One remaining choice is taken without a draw.
6. Equal positive weights over the whole collection use the historical formula and
   draw once (sequential does not draw). Anything else draws `floor(rand *
   totalWeight)` once; the sketch uses `random8` while the total is at most 255 and
   `random` above, so a large total still spreads.

A tagged Music Player turns the decoder tap on as Energy Pacing does and reads that
intensity (reusing Energy Pacing's `intensity` when on; otherwise the sketch emits the
same tracker without leaning the hold). Dwells & Bursts alone do not gain the tracker.

### Entry policy

Each entry is `restart` (default, stored by omission) or `resume`
(`patternEntry[id] = 'resume'`), applying from the first rendered frame of the incoming
transition. Restart clears that pattern's preview state by key prefix and runs its
clock from zero. Resume keeps state and the show clock; while a show runs, the preview
touches every Resume prefix each frame so the 30 s idle sweep does not reap it.

A position that goes back past a Restart pattern's entry (a seek in the preview, a new
song on the SD player) starts its clock again from the new position, keeping its state.

The sketch adds `, bool entry` only on a Restart pattern whose render function has a
non-const static or a persistent buffer; it is true on that first frame. A post-pass
resets each non-const static to its initializer and `memset`s arrays and persistent
buffers (`static const`/`constexpr` are left alone). Resume, stateless and ordinary
sketches do not gain the parameter. A transition keeps two slots; committing copies
the incoming slot so the next frame is not a second entry, and a same-pattern
transition renders once and is not a new entry.

### Song lanes

`ShowTimeline` is the read-only strip on the Performance Generator: one mark per event
and the playhead; a click seeks. All editing is in the lane editor: **Open editor**
opens the full-size "Show lanes" dialog (`ShowLaneEditor`). Escape goes through
`useEscapeLayer`: it closes the shortcut list first, then clears the selection, then
closes the dialog. Under the overview strip and a time ruler sit the section bands, the
beat grid (every fourth beat a bar line), the song energy envelope, the pattern clips
and event lanes: transition, palette, speed, brightness, energy, beat flash, particles,
and one lane per named input. There is no anonymous param lane: an unnamed `SET_PARAM`
has nothing to drive.

- A pattern clip runs from one `SET_PATTERN` to the next, labelled by name; a returning
  pattern keeps its colour. The transition is the overlap at the boundary; dragging it
  changes `duration`. A palette runs to the next palette and is drawn as its gradient.
- Speed, brightness, energy and named inputs are drawn as the line the players follow
  (`channelPath` in `showLanes.ts`, the `showRamp.ts` rule): a dot where each event
  starts, a diamond where its ramp ends. An unramped dot drags in time and value; a
  ramped dot drags in time, and its diamond drags the ramp length and the value it
  ramps to (`valueFromDrag`, `setEventValue`). Shift holds a drag to one axis. A tag by
  the pointer shows the time or value while dragging.
- Selecting an event opens the inspector, which edits time, ramp and params through
  `ShowEventFields` (names, colours, defaults in `showEventMeta.ts`, shared with the
  overview strip). A slider drag on one event is one undo step. A lane's + button
  (at the playhead when it is in view, else mid-view) or a double-click on an empty
  stretch adds an event that starts on the value already in force (`newLaneEvent`).
  Zoom (buttons, Fit, Ctrl+wheel, double-click a section band), the overview strip
  (drag the window box to scroll, an edge to zoom), drag-to-retime with snap to beat,
  section or nothing (only snaps with marks), box, shift and Ctrl+A selection, copy,
  paste, delete, nudges, undo/redo. Only the visible window is drawn. Clicking a lane
  name folds the lane; the folded set is kept in localStorage for every show. The `?`
  button lists the shortcuts. The inspector stays pinned to the bottom of the dialog.
- Edits save as they are made. A song edit locks the section it touches
  (`locksAfterEdit` in `showLocks.ts`, the same rule as the store's auto lock), and the
  header says which section locked while its band flashes. While any lock stands the
  header keeps a "N sections locked" note with Unlock all, and the ruler marks each
  locked span; both explain the hatching in a tooltip.
- The Performance Generator hands the editor its position and transport: a playhead,
  seeking ruler, Space to play/pause, page turn when the playhead leaves a zoomed view.
  A locked span is hatched across every lane.

### Ramps and named inputs

`SET_SPEED`, `SET_BRIGHTNESS`, `SET_ENERGY` and `SET_PARAM` take an optional `rampMs`
(`showRamp.ts`; `sampleRamp` in a player). At the start instant the value is still the
previous one; a missing or zero ramp lands at once; in between it interpolates.
`showStateAt` and the performance player sample it every frame. `sample` and `begin`
are methods on `ShowRamp`: a free function would be prototyped by Arduino above the
type.

The generator writes one ramp where it used to write a ladder: a buildup ramp to
`min(3, baseSpeed * (1 + 1.5 * energySensitivity))` and brightness 255, a silence ramp
to 0 and back, and the five-second boundary (a brightness step to 0 at t = 0, then a
ramp to the section brightness over five seconds, so 0 at the start, half at 2.5 s,
full at 5 s). The closing ramp reaches 0 at the end. A track that opens silent
starts the opening ramp where the sound begins. Section steps and buildup ramps
yield to both boundary ramps; a buildup carries on after the opening one. A silence
comes back to wherever the fades and sections have got to, then carries on with
them. When less than ten seconds remain from the first sound, the two boundary
ramps share that time equally; sound that first starts inside the last five seconds
comes back on the closing ramp instead. The same sharing applies when under ten
seconds of the track lie between the first sound and a silence that lasts to the
end: the closing ramp then reaches 0 where that silence starts. A show
with ramps accepts `count` or `count + 1` params on those four commands; a show
without keeps the one-float parameter and the exact loader check.

`SET_PARAM` (command byte 8) carries an index into `ShowFile.params`, a float and an
optional ramp. The name list is a `PARM` trailer after the events and before `AENV`,
written only when the show has one. A Group Input whose name is on that list and is a
legal identifier becomes a `float` argument of `render_pN` (the `ROLE_CPP_TYPE`
widening) and a `groupInputs` entry in the preview; a pattern that does not read the
input drops the argument. `CMD_TRANSITION` copies the outgoing values with the roles.

`ShowFile.version` stays `1 | 2`. Optional fields:

| Field | When absent |
| --- | --- |
| `params` | The show names no inputs. |
| `locks` | No locked span. With `edited` on the music entry, the whole duration is locked (the legacy freeze). |
| `sections` | Regeneration reads the analysis sections. |

### Locked ranges

An edit locks the section containing the changed event. A section band can also be
locked, unlocked, moved or retyped; moved sections are `ShowFile.sections`, and
regeneration reads those. `regenerateShow` keeps events inside each lock and
regenerates the rest: at `lock.start` it restates the locked show's pattern, palette,
speed, energy and brightness; at `lock.end` it restates the fresh show's five
channels. A ramp still running at an edge (a boundary fade, a buildup) is restated
with its remaining time, so the edge does not hold a half-way level. Locked
brightness events are kept as they are, even over a boundary fade: a lock keeps the
section the user saw. Revert clears the locks and regenerates everything. The generator node
regenerates even when the entry is edited; the locks protect manual spans.
`regenerateShow` (musicStore) reads the wired collection live, so
`PerformanceGeneratorBody`'s regenerate effect keys on it as well as the generator's
options. `showFreshnessIssues` reports a stale collection or missing group only when a
locked span depends on it.

### Sequences

`Sequence` sits beside Random and Sequential on the Pattern Slideshow and the Music
Player. `sequence` is a list of steps; each names a collection pattern by group id
(`patternId`) or is a tag pick (the pick rule; a named pattern may be weight 0), with a
hold, a transition style and length, and optional role and named-input values with a
ramp. An empty list holds the current pattern.

`asPatternSteps` resolves each `patternId` to its index in the wired collection, so a
reorder keeps every step on its pattern. A step whose pattern left the collection keeps
the id and picks by its tags until the pattern returns; the sketches see `-1` and never
render past the collection. The opening step resolves without a draw, in the preview and
both sketches: a named pattern, else the first eligible one.

The lane editor edits the sequence on an axis that is the sum of the holds. Steps are
numbered on their clips, flash and particle lanes are left out, and a value event snaps
to the nearest step start (`showToSequence` reads values only where a step begins). A
beat-counted sequence snaps to its beats, and the arrow keys move its clips one beat.
A clip stands for its whole step: drag, retime, delete, copy and paste take its
transition and values along. No two steps share a start: a paste, drag, typed time or new
clip that would land on a step start goes part way into that step, and an arrow-key nudge
stops short of it.
What the axis does not draw (tags, a missing pattern's id, named-input values, the
opening transition) rides on the step's `SET_PATTERN` event, never matched by position.
The first step always starts the axis at zero.
With Beat Transitions on, a Music Player hold
counts beats from the player's beat source, and only while the step holds: beats heard
during its incoming transition are not counted (preview, slideshow sketch and SD player).
A hold in seconds runs from the step's start, transition included. Energy Pacing and Dwells & Bursts do not
run during a sequence. Next and Previous move between steps and do not walk the
collection index. The slideshow sketch compiles the steps into a PROGMEM table, drops
the dwell and next-pattern logic and narrows transition arms to the named styles; it
needs no card. The generic SD player reads the same table.

A step's Speed, Energy, Brightness and named-input values are group inputs of the
collected patterns (`speed`, `reactivity`, `brightness`, and the input's own name), not
show-wide settings: a pattern with no such Group Input ignores them. A value holds until
another step sets that input, and since the list loops, an input opens on the value the
last step that sets it leaves behind (`sequenceRoleStart`), so the first pass plays as
every later one. A step with a ramp moves each input it sets from what the input held as
the step began, over the ramp, sampled every frame, through the transition too.
`sequenceRoleNames` is the one list of driven inputs: the preview (`evalPatternShow`),
both sketches (`sequenceRolesCpp`: one PROGMEM value table per input a compiled pattern
reads, NAN where a step leaves it) and the preview's entry-reset answer
(`playerEntryResets`) take it from there. A build with live audio (a slideshow with a
microphone or line input, every Music Player) fills `reactivity` and the band inputs from
the audio, in the preview and on the board, so a step value for one of them is not
played there. A step's palette is stored but not played, and the lane editor offers no
palette lane for a sequence.

## Open

- Hardware validation of the group-input modulation player (support matrix).
- Sharing beyond the helper-backed local JSON mirror: see
  [library sharing](library-sharing.md).
- The slideshow does not warp its animation clock to the music (the Music Player
  does).
