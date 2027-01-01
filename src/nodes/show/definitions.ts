// Show node definitions: ports, default properties, sidebar
// placement and Help descriptions. src/state/nodeLibrary.ts merges every
// category's definitions into NODE_LIBRARY in sidebar order.
import { DEFAULT_BEAT_FLASHES, DEFAULT_PARTICLE_BURSTS } from '../../state/player/performanceAccents'
import type { NodeDefinition } from '../../types'
import {
  PLAYER_CONTROL_FUNCTIONS, PLAYER_CONTROLS_DEFAULT_EXPOSED, PLAYER_CONTROLS_INPUTS, playerControlActionPortsFor,
} from '../../state/player/playerControlAssignments'
import { SONG_INFO_PORTS } from '../../state/player/songInfo'
import { DEFAULT_BLUETOOTH_NAME } from '../../state/player/bluetoothSink'

export const SHOW_DEFINITIONS: NodeDefinition[] = [
  // ── Show pipeline source ───────────────────────────────────────────────
  {
    // Music source for the pre-planned show pipeline. Double-click on the canvas
    // opens the Music Library panel (drop MP3s, analyse, export).
    //
    // Portless, as the SD Card is. Its Music wire carried only `true`: the
    // songs live in the global music store, which the Performance Generator
    // reads whether or not a cable is drawn, and validation nagged until one
    // was. The node is where songs are added, not a stage a show flows through.
    type: 'MusicLibrary',
    label: 'Music Library',
    category: 'show',
    inputs: [],
    outputs: [],
    defaultProperties: {},
  },

  // ── Transition nodes ──────────────────────────────────────────────────
  {
    // Bundled transitions — `transitionType` selects one of 21 A→B effects.
    // All share the (a, b, t)→frame signature; the variant-specific properties
    // (`direction`, `axis`, `tileSize`, `count`, `turns`) only apply to some
    // variants (the inline editor disables the others via isPropertyEnabled).
    // See the `Transition` case in graphEvaluator/cppGenerator.
    type: 'Transition',
    label: 'Transition',
    category: 'show',
    inputs: [
      { id: 'a', label: 'From', dataType: 'frame' },
      { id: 'b', label: 'To', dataType: 'frame' },
      { id: 't', label: 'T (0–1)', dataType: 'float' },
    ],
    propertyInputs: { t: 't' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: {
      transitionType: 'crossfade', t: 0.5,
      direction: 'right', axis: 'horizontal', tileSize: 4, count: 4, turns: 2,
    },
  },

  // ── Music Player controls and effects ───────────────────────────────
  {
    // Shown as Player Controls; `ControlMap` stays the code identifier so
    // saved projects keep loading. Every function is declared, and each is
    // an action input: hidden until exposed or wired, so the node shows the
    // transport rows a panel usually has and grows only on request.
    type: 'ControlMap',
    label: 'Player Controls',
    category: 'show',
    inputs: [...PLAYER_CONTROLS_INPUTS],
    actionInputs: PLAYER_CONTROL_FUNCTIONS.map((entry) => entry.id),
    defaultExposedInputs: [...PLAYER_CONTROLS_DEFAULT_EXPOSED],
    outputs: [{ id: 'controls', label: 'Controls', dataType: 'playercontrols' }],
    defaultProperties: {
      debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05,
      repeatDelayMs: 400, repeatIntervalMs: 120,
    },
  },
  {
    type: 'PlayerParticles',
    label: 'Player Particles',
    category: 'show',
    inputs: [
      { id: 'enabled', label: 'Enabled', dataType: 'bool' },
      { id: 'color', label: 'Color', dataType: 'color' },
      { id: 'intensity', label: 'Intensity', dataType: 'float' },
      { id: 'randomStyle', label: 'Random Style', dataType: 'bool' },
      { id: 'randomColor', label: 'Random Color', dataType: 'bool' },
    ],
    propertyInputs: {
      enabled: 'enabled', intensity: 'intensity',
      randomStyle: 'randomStyle', randomColor: 'randomColor',
    },
    outputs: [{ id: 'particleFx', label: 'Particle FX', dataType: 'playerparticles' }],
    defaultProperties: {
      // Style is a name (state/player/particleStyles.ts); its position in that
      // list is the id the preview and firmware switches dispatch on.
      enabled: true, style: 'rise', color: '#ff8000', intensity: 0.8,
      randomColor: false, randomStyle: false,
      // Burst frequency: this many beats in a row each burst, then the sparks
      // rest. See particleVolleyFire in playerDynamics.ts.
      volleyBursts: 3, restSec: 4,
      // Mean band energy a beat needs to burst; 0 lets every beat through.
      energyGate: 0,
    },
  },

  // ── Music Player — the live, decoder-driven pattern player ───────────────
  {
    // Runs a sequential or random show from a Pattern Collection: holds a pattern for
    // a random dwell (minTime…maxTime), then transitions (a random style from
    // the chosen pool) into another. Beat Transitions waits for a fresh beat
    // after that dwell. See docs/design/pattern-shows.md.
    type: 'PatternMaster',
    label: 'Music Player',
    category: 'show',
    inputs: [
      { id: 'audio',       label: 'Audio',       dataType: 'audio' },
      { id: 'controls',    label: 'Controls',    dataType: 'playercontrols' },
      { id: 'patternset',  label: 'Patterns',    dataType: 'patternset' },
      { id: 'transitions', label: 'Transitions', dataType: 'transitionset' },
      { id: 'particleFx',  label: 'Particle FX', dataType: 'playerparticles' },
      { id: 'beat',        label: 'Beat',        dataType: 'bool' },
      { id: 'volume',      label: 'Volume',      dataType: 'float' },
      { id: 'autoChange',  label: 'Auto Change', dataType: 'bool' },
      { id: 'minTime',     label: 'Min Time',    dataType: 'float' },
      { id: 'maxTime',     label: 'Max Time',    dataType: 'float' },
      { id: 'transitionSec', label: 'Transition', dataType: 'float' },
      { id: 'beatTransitions', label: 'Beat Transitions', dataType: 'bool' },
      { id: 'energyPacing', label: 'Energy Pacing', dataType: 'bool' },
      { id: 'dwellsAndBursts', label: 'Dwells & Bursts', dataType: 'bool' },
      ...playerControlActionPortsFor('player'),
    ],
    propertyInputs: { volume: 'volume', autoChange: 'autoChange', minTime: 'minTime', maxTime: 'maxTime', transitionSec: 'transitionSec',
      beatTransitions: 'beatTransitions', energyPacing: 'energyPacing', dwellsAndBursts: 'dwellsAndBursts' },
    actionInputs: playerControlActionPortsFor('player').map((port) => port.id),
    outputs: [
      { id: 'frame', label: 'Frame', dataType: 'frame' },
      // Everything the player knows about what it is playing, in one envelope:
      // the track, and the selection identifying the pattern running under it.
      // A panel's Pattern Browser reads the selection from here; no separate
      // port carries it.
      // The thirteen per-field ports this replaces are minted by the Song Info
      // node instead, which appears on a canvas only when a graph genuinely
      // needs a field on a wire.
      { id: 'display', label: 'Display', dataType: 'display' },
    ],
    defaultProperties: {
      volume: 1, order: 'Random', autoChange: true, beatTransitions: false, minTime: 4, maxTime: 12, transitionSec: 1,
      energyPacing: false, dwellsAndBursts: false,
      // Bluetooth makes the board an A2DP speaker a phone pairs with, under
      // bluetoothName; only the classic ESP32 has Bluetooth Classic.
      musicSource: 'SD Card', bluetoothName: DEFAULT_BLUETOOTH_NAME,
      // Internet Radio streams `stations` (edited in the node body) over the
      // Board's network, and can serve a phone page for picking and adding
      // stations at the Board's hostname.
      stations: [], stationPage: false,
      // Transition styles come from a wired TransitionPool; unwired ⇒ crossfade.
      // Controls and particle FX are supplied by their dedicated bundle nodes.
      seed: 0,
    },
  },
  {
    /*
     * The player's track report, opened up.
     *
     * Music Player used to declare these thirteen as outputs, which meant
     * every player graph drew thirteen sockets whether or not anything read
     * one. A panel takes the whole `display` envelope and a custom screen
     * reads widget roles by name, so nothing consumes them one wire at a time
     * any more — except the occasional graph that genuinely wants a field
     * (text into a pattern, say, or gating on `playing`). This is that graph's
     * node, and it costs nothing to the rest.
     *
     * It takes the same envelope a panel does, because that envelope already
     * carries a whole `SongInfo` for the player arm. `songInfo.ts` stays the
     * one list behind these ports; only the node that spreads it changed.
     */
    type: 'SongInfo',
    label: 'Song Info',
    category: 'show',
    inputs: [{ id: 'display', label: 'Player', dataType: 'display' }],
    outputs: SONG_INFO_PORTS.map((port) => ({ id: port.id, label: port.label, dataType: port.dataType })),
    defaultProperties: {},
  },
  {
    // Timeline-as-a-node: cycles its inputs with a timed crossfade.
    // Labelled Crossfade Cycle: "Sequencer" sent people looking here for the
    // step editor that the Music Player and Pattern Slideshow call Sequence.
    type: 'CrossfadeCycle',
    label: 'Crossfade Cycle',
    category: 'show',
    inputs: [
      { id: 'p0', label: 'Pattern 1', dataType: 'frame' },
      { id: 'p1', label: 'Pattern 2', dataType: 'frame' },
      { id: 'p2', label: 'Pattern 3', dataType: 'frame' },
      { id: 'p3', label: 'Pattern 4', dataType: 'frame' },
    ],
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { interval: 4.0, fade: 1.0 },
  },

  // ── Generative pattern show (Phase 2) ──────────────────────────────────
  {
    // Holds a chosen subset of pattern groups for a show. Wire a Group node's
    // frame output here and confirm to *absorb* it into the collection's list
    // (it leaves the canvas). Outputs a `patternset` for the Show Engine.
    // See docs/design/pattern-shows.md.
    type: 'PatternCollection',
    label: 'Pattern Collection',
    category: 'show',
    inputs: [{ id: 'pattern', label: 'Pattern', dataType: 'frame' }],
    outputs: [{ id: 'patternset', label: 'Patterns', dataType: 'patternset' }],
    defaultProperties: { patternIds: [], patternSections: {} },
  },
  {
    // Two Pattern Collections and a switch, for one Pattern Slideshow: both
    // sets are compiled and Select picks which one plays. Pattern Slideshow
    // only; a Music Player or Performance Generator refuses it. See
    // docs/design/pattern-shows.md#pattern-set-switch.
    type: 'PatternSetSwitch',
    label: 'Pattern Set Switch',
    category: 'show',
    inputs: [
      { id: 'a', label: 'Patterns A', dataType: 'patternset' },
      { id: 'b', label: 'Patterns B', dataType: 'patternset' },
      { id: 'select', label: 'Select', dataType: 'bool' },
    ],
    propertyInputs: { select: 'select' },
    defaultExposedInputs: ['select'],
    outputs: [{ id: 'patternset', label: 'Patterns', dataType: 'patternset' }],
    defaultProperties: { select: false },
  },
  {
    // A pool of transition styles (toggled via the chip grid, same catalogue
    // as the Transition node) for a show engine's `transitions` input. A
    // Music Player and a Pattern Slideshow pick one of them at each change;
    // a Performance Generator's generateShow mixes them into its rule-based
    // crossfade/wipe/dissolve picks instead of only ever using those three.
    type: 'TransitionPool',
    label: 'Transition Pool',
    category: 'show',
    inputs: [],
    outputs: [{ id: 'transitions', label: 'Transitions', dataType: 'transitionset' }],
    defaultProperties: { transitions: [] },
  },
  {
    /*
     * The same show as the Music Player, without the music.
     *
     * `showGenerator.ts` never needed a card, an amplifier or a decoder, but
     * the only way to reach it was a Music Player with no card attached — a
     * node whose every port is music, standing in for the music-free case. So
     * the workflow existed and was undiscoverable. This node is the way in, and
     * `isPatternShow` keys on it, so the three generators are told apart by
     * which node is present rather than by which hardware is absent.
     *
     * Timing is the player's: the same Min/Max hold, read by the same
     * resolver, with Beat Transitions, Energy Pacing and Dwells & Bursts
     * waiting on Audio Reactive. What differs is what a
     * slideshow actually needs: transitions that default to a fade without
     * requiring a TransitionPool, and reactivity off unless asked for — the
     * point of the mode is slow patterns that do not twitch at room noise.
     * See docs/design/pattern-shows.md#pattern-slideshow.
     */
    type: 'PatternSlideshow',
    label: 'Pattern Slideshow',
    category: 'show',
    inputs: [
      // Live sources only. A music-free player hosts no decoder to tap, which
      // `findAudioSourceIssues` enforces rather than leaving it to fail on a
      // bench.
      { id: 'audio',       label: 'Audio',       dataType: 'audio' },
      { id: 'controls',    label: 'Controls',    dataType: 'playercontrols' },
      { id: 'patternset',  label: 'Patterns',    dataType: 'patternset' },
      { id: 'transitions', label: 'Transitions', dataType: 'transitionset' },
      // The player's spark overlay, fired by the Audio wire's beat. Wiring
      // an enabled bundle is the ask, so it bursts with Audio Reactive off.
      { id: 'particleFx',  label: 'Particle FX', dataType: 'playerparticles' },
      // The player's explicit trigger, in the player's place: wired, it
      // overrides the Audio wire's beat for Beat Transitions and the sparks.
      { id: 'beat',        label: 'Beat',        dataType: 'bool' },
      { id: 'minTime',     label: 'Min Time',    dataType: 'float' },
      { id: 'maxTime',     label: 'Max Time',    dataType: 'float' },
      { id: 'transitionSec', label: 'Transition', dataType: 'float' },
      // Off, the show waits for a control to change the pattern.
      { id: 'autoChange',  label: 'Auto Change', dataType: 'bool' },
      // A live gate: a Toggle here makes the patterns stop and start listening.
      { id: 'audioReactive', label: 'Audio Reactive', dataType: 'bool' },
      { id: 'beatTransitions', label: 'Beat Transitions', dataType: 'bool' },
      { id: 'energyPacing', label: 'Energy Pacing', dataType: 'bool' },
      { id: 'dwellsAndBursts', label: 'Dwells & Bursts', dataType: 'bool' },
      ...playerControlActionPortsFor('engine'),
    ],
    propertyInputs: { autoChange: 'autoChange', minTime: 'minTime', maxTime: 'maxTime', transitionSec: 'transitionSec', audioReactive: 'audioReactive',
      beatTransitions: 'beatTransitions', energyPacing: 'energyPacing', dwellsAndBursts: 'dwellsAndBursts' },
    actionInputs: playerControlActionPortsFor('engine').map((port) => port.id),
    outputs: [
      { id: 'frame', label: 'Frame', dataType: 'frame' },
      // Carries the selection for a panel to read, exactly as the player's does.
      { id: 'display', label: 'Display', dataType: 'display' },
    ],
    defaultProperties: {
      order: 'Random',
      autoChange: true,
      audioReactive: false,
      // Timing rows draw in the Music Player's order, so the two nodes read
      // alike: Beat Transitions and the hold it gates, the transition, then
      // the pacing. The hold is always Min to Max Time (equal is fixed);
      // Audio Reactive turns on only the rows that listen. An unequal default
      // gives Energy Pacing a range to lean within. Transition 0 is a cut.
      beatTransitions: false,
      minTime: 8,
      maxTime: 30,
      transitionSec: 1.5,
      energyPacing: false,
      dwellsAndBursts: false,
      seed: 0,
    },
  },

  // ── Music-sync pipeline (the Music Library source lives in Show) ───────
  {
    // The `frame` output is the show's destination, and the reason it exists is
    // not that a normal sketch renders it — it doesn't; the SD player drives
    // the LEDs itself, from the card, with no evaluator in the loop.
    //
    // It exists because *something* has to say which output the show plays on,
    // and every alternative was worse. This port used to be deliberately
    // absent, on the reasoning that a firmware-facing frame port could only
    // ever render black. True, and beside the point: with no port, the player
    // took its LED configuration from `nodes.find(n => nodeType ===
    // 'MatrixOutput')` — array order — so a bench with two outputs was chosen
    // between silently, and a bench with none flashed a hardcoded 16x16
    // WS2812B on GPIO18 at a board wired to something else. It also left the
    // chain ending mid-air: the canvas said patterns and music go into a
    // generator, and then nothing, while the LED output sat there asking to be
    // fed and the graph diagnostics told the user to feed it. Building this
    // patch from scratch, the honest reading of that canvas is "I am done",
    // and the reward is a board that lights nothing.
    //
    // So the edge states the thing that matters: this performance goes to
    // that hardware. In the preview it also carries the playing show, so the
    // output and any frame nodes between draw it, as the SD player's
    // post-chain does on the device. It makes the target explicit,
    // makes an unconnected generator dead code like every other unconnected
    // node (`reachableFromOutputs`), and gives validation something concrete to
    // require. `PatternMaster` already works exactly this way — `isPatternShow`
    // demands its frame actually reach a MatrixOutput.
    type: 'PerformanceGenerator',
    label: 'Performance Generator',
    category: 'show',
    inputs: [
      // The collection it schedules, then the pool of styles it moves between
      // them: the order a show is actually described in, and the order a
      // drag-to-splice drop walks (`spliceTargetPorts`). The songs come from
      // the Music Library's store, with no wire.
      { id: 'patternset', label: 'Patterns', dataType: 'patternset' },
      { id: 'transitions', label: 'Transitions', dataType: 'transitionset' },
      // The palettes Mood and Cycle choose from: a Palette Bank's list, or a
      // Palette Selector's one. A show file names its palettes, so only these
      // can feed it; a palette built from colours has no name to write
      // (`wiredShowPalettes`, and Graph Health says so).
      { id: 'palettes', label: 'Palettes', dataType: 'palette' },
      // Last, because it is the only input that is not part of authoring the
      // show. The SD performance player holds the track and the lamp exactly
      // as the SD music player does, so the same bundle drives its transport,
      // volume, blackout and dimming — but not its patterns, which come from
      // the timed show file rather than from a cursor anyone can turn. That is
      // why it is its own `PlayerControlDestination` ('performance') rather
      // than reusing the player's: a Next Pattern button here would mint a
      // port, wire, validate, and be overwritten by the next SET_PATTERN.
      { id: 'controls', label: 'Controls', dataType: 'playercontrols' },
      ...playerControlActionPortsFor('performance'),
    ],
    actionInputs: playerControlActionPortsFor('performance').map((port) => port.id),
    outputs: [
      { id: 'frame', label: 'Show', dataType: 'frame' },
      // The same envelope Music Player publishes, because the firmware behind
      // both is the same SD player sketch: it is holding a file, so it can
      // answer for the track, and the show file says which pattern is running.
      // A panel wired here therefore gets the player layouts and the player
      // field list, not a second vocabulary that means the same things.
      { id: 'display', label: 'Display', dataType: 'display' },
    ],
    defaultProperties: {
      beatIntensity:      0.8,
      beatFlashes:        DEFAULT_BEAT_FLASHES,
      particleBursts:     DEFAULT_PARTICLE_BURSTS,
      energySensitivity:  0.7,
      // The Music Player's names: the shortest hold is Min Time, the change
      // is Transition, on all three show engines.
      transitionSec:      0.5,
      minTime:            10,
      paletteMode:        'mood',
      fixedPalette:       'rainbow',
      useGroupInputs:     true,
    },
  },
  {
    // The SD storage module. Its SPI bus is configured here; audio output is a
    // separate physical part and the LED config belongs to the LED output.
    type: 'SDCard',
    label: 'SD Card',
    category: 'show',
    // Portless. Both of its cables carried nothing: the evaluator returned {}
    // for this node and `{ shows: null }` for the generator feeding it, and no
    // code ever read either edge. Every consumer — buildShowPayload,
    // playerConfigFromGraph — finds this node by scanning the graph. The chain
    // on canvas was a picture of a pipeline rather than the pipeline, and the
    // card is a bench part, so it lives in the hardware view now.
    inputs: [],
    outputs: [],
    defaultProperties: {
      // ESP32-S3 core fallback for a graph with no exact board. Hardware
      // creation and board retargeting replace the complete bus with the
      // selected board/core defaults.
      sdCsPin:     10,
      sdSckPin:    12,
      sdMisoPin:   13,
      sdMosiPin:   11,
      // Audio output is no longer asked here. Adding an Amplifier part *is* the
      // statement that this build uses I2S, and a player with no audio stage
      // on the bench is refused rather than guessed — see
      // state/audio/audioOutput.ts. Volume moved to the amplifier with it:
      // where the music is stored and how loudly it comes out are different
      // questions about different parts.
    },
  },
]

export const SHOW_DESCRIPTIONS: Record<string, string> = {
  MusicLibrary: 'Music source — double-click to drop tracks, analyse and export.',
  Transition: 'Transitions A→B — 21 styles: wipe, iris, push, spiral, dolly, cube + more.',
  ControlMap: 'Gathers player buttons and knobs onto one Controls wire.',
  PlayerParticles: 'Configures the beat-triggered particle overlay of a player or slideshow.',
  PatternMaster: 'Plays SD, Bluetooth or radio music and changes patterns on a timer or its beats.',
  SongInfo: 'Opens the Music Player’s track report into one wire per field.',
  CrossfadeCycle: 'Crossfades through its inputs on a timer.',
  PatternCollection: 'Holds show patterns, each with a weight, energy tags, and restart or resume.',
  PatternSetSwitch: 'Switches a Pattern Slideshow between two collections with a button or switch.',
  TransitionPool: 'Transition styles for a Music Player, Slideshow or Performance Generator.',
  PatternSlideshow: 'Plays a collection on a timer, in order, at random, or from a sequence.',
  PerformanceGenerator: 'Plans a timed show from music. Edit it in lanes, with ramps and locked sections.',
  SDCard: 'SD card on SPI that the music player and shows read; a bench part, not wired.',
}
