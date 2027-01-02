import { MUSIC_PLAYER_BOARD_PROFILE_ID } from '../../../build/hardware'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import { example, MATRIX } from './example'
import type { NodeReferenceMap } from './types'

const SHOW_OUTCOME = 'Add saved patterns to the Pattern Collection to see the show play.'

export const SHOW_REFERENCE: NodeReferenceMap = {
  MusicLibrary: {
    overview: [
      'Music Library holds the songs for a music-synced show. Drop MP3 files onto the node, or click its drop area to choose them, and Studio analyses each one — beats, sections, energy and mood — in the browser.',
      'It carries no wires: the Performance Generator reads the library’s songs directly and turns each analysis into a timed light show. The songs and their shows are written to the SD card when you upload.',
    ],
    steps: [
      'Drop MP3 files onto the node, or click its drop area to choose them. Wait for each analysis to finish.',
      'Add a Performance Generator and wire its Show into the LED output.',
      'Add an SD Card part and an amplifier on the Hardware tab, then upload to write the card and flash the player.',
    ],
    outcome: 'Drop songs into the library and the Performance Generator builds a show for each one.',
    example: example({
      featured: 'MusicLibrary',
      title: 'Songs in, timed shows out',
      nodes: {
        songs: ['MusicLibrary'],
        shows: ['PerformanceGenerator', { paletteMode: 'mood' }],
      },
      demoTrack: true,
      boardProfile: MUSIC_PLAYER_BOARD_PROFILE_ID,
      explanation: 'Music Library opens with the demo track already analysed. It analyses the songs you drop into it, and Performance Generator plans a show for each, with no wire between them: patterns on the sections, flashes on the beats, palettes from the mood. A pattern changes on the beat a section starts and wherever the song changes character, and otherwise holds for whole phrases of at least Min Time. Audio patterns in a wired collection follow the song as they do in a Music Player: they fade to black in silence and move faster as the music gets louder. The generator’s Show goes to the LED output that will play it.',
      preview: 'The {output} plays the generated show once songs are analysed; press play under the LED preview to watch it.',
      workflow: true,
    }),
  },

  Transition: {
    overview: [
      'Transition moves from one frame to another in one of twenty-six styles: crossfade, wipe, dissolve, iris, clock wipe, push, checkerboard, blinds, ripple, spiral, curtain, zoom, dolly, card flip, cube rotate, door swing, split flap, page turn, tile flip and more.',
      'T is how far the change has gone: 0 shows only From, 1 only To. Wire a ramp, a beat envelope or a knob into T. Direction, axis, tile size, slat count and turns tune the styles that use them.',
      'On the canvas the node takes the name of its style. The Music Player picks transitions for itself from a Transition Pool; this node is for building your own.',
    ],
    inputs: {
      a: 'The frame to change from.',
      b: 'The frame to change to.',
      t: 'How far through the change, 0 (From) to 1 (To).',
    },
    outputs: {
      frame: 'The mix of the two frames at T.',
    },
    example: example({
      featured: 'Transition',
      title: 'An iris opening from night into day',
      nodes: {
        night: ['Starfield', { speed: 0.25, palette: 'ice' }],
        day: ['Sunrise', { mode: 'manual', progress: 0.9 }],
        open: ['Wave', { frequency: 0.1, amplitude: 1, unipolar: true, waveform: 'triangle' }],
        iris: ['Transition', { transitionType: 'iris' }],
      },
      wires: ['night.frame > iris.a', 'day.frame > iris.b', 'open.result > iris.t'],
      explanation: 'A slow triangle Wave drives Transition’s T from 0 to 1 and back. In Iris style a circle of warm daylight opens from the centre over the starfield, grows to fill the matrix, then closes again.',
      preview: 'The {output} shows a circle of warm light opening over a field of stars.',
    }),
  },

  ControlMap: {
    overview: [
      'Player Controls gathers buttons, knobs and other controls onto one Controls wire for a Music Player, a Pattern Slideshow, a Performance Generator or an LED output.',
      'Each function has its own input: play/pause, previous and next track, volume, volume up and down, LED on/off, brightness and its steps, and pattern selection. A fresh node shows the four transport rows; Expose input… reveals the rest.',
      'Debounce cleans up mechanical buttons, and the step and repeat settings decide how far a held Up or Down button moves volume or brightness and how fast. Controls In chains another bundle — a touch screen, another Player Controls — into this one.',
    ],
    inputs: {
      controlsIn: 'Another Controls bundle to merge in: a touch screen or a second Player Controls.',
    },
    outputs: {
      controls: 'Every connected control, as one Controls bundle.',
    },
    outcome: 'Add patterns to the collection, then press the Button node to pause and turn the knob to set the volume.',
    example: example({
      featured: 'ControlMap',
      title: 'A play button and a volume knob for the player',
      nodes: {
        play: ['ButtonBank', { buttons: singleButtonRow(4) }],
        volume: ['PotInput'],
        controls: ['ControlMap'],
        patterns: ['PatternCollection'],
        player: ['PatternMaster'],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: [`play.${FIRST_BUTTON_HANDLE} > controls.playPause`, 'volume.value > controls.volume', 'controls.controls > player.controls', 'patterns.patternset > player.patternset'],
      explanation: 'Player Controls takes a Button on Play / Pause and a Potentiometer on Volume, and sends both to the Music Player on one Controls wire. Add more buttons on the other rows without adding more wires to the player.',
      preview: SHOW_OUTCOME + ' The Button then pauses and resumes it, and the knob sets the music volume of the {output} show.',
      workflow: true,
    }),
  },

  PlayerParticles: {
    overview: [
      'Player Particles configures the burst of sparks a Music Player or a Pattern Slideshow can throw over its patterns on the beat. It starts switched on: pick one of twenty-five spark styles, set the colour and intensity, or let each burst choose a random style or colour.',
      'The bursts are independent of pattern changes: they follow the beat whether or not Beat Transitions is on. Under Frequency, Bursts in a Row sets how many beats in a row each throw a burst, and Rest sets the pause before the next run; a Rest of 0 bursts on every beat. Min energy skips beats while the track is quieter than its level, so sparks keep to the loud passages. Wire buttons, knobs or colours into its inputs to change the effect live.',
    ],
    inputs: {
      color: 'Spark colour while Random Color is off.',
    },
    outputs: {
      particleFx: 'The overlay settings, for the Particle FX input of a Music Player or a Pattern Slideshow.',
    },
    outcome: SHOW_OUTCOME + ' With Enabled on, sparks burst over them in runs of beats with a rest between.',
    example: example({
      featured: 'PlayerParticles',
      title: 'Golden sparks on the beat, at the press of a button',
      nodes: {
        sparks: ['ButtonBank', { buttons: singleButtonRow(4) }],
        gold: ['Color', { color: '#ffb020' }],
        fx: ['PlayerParticles', { style: 'swirl', intensity: 0.85 }],
        mic: ['MicInput'],
        patterns: ['PatternCollection'],
        player: ['PatternMaster'],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: [`sparks.${FIRST_BUTTON_HANDLE} > fx.enabled`, 'gold.color > fx.color', 'fx.particleFx > player.particleFx', 'mic.audio > player.audio', 'patterns.patternset > player.patternset'],
      explanation: 'Player Particles sets up a golden spark burst and hands it to the Music Player. The Button enables the overlay while held, so a performer can add sparks to the beat on demand.',
      preview: 'Once patterns play on the {output}, hold the Button node and golden sparks burst on the beat.',
      workflow: true,
    }),
  },

  PatternMaster: {
    overview: [
      'Music Player runs saved patterns from a Pattern Collection and sends the finished frame to an LED output. Sequential follows collection order and skips a weight of 0. Random chooses a different pattern at each change, and a higher weight is chosen more often. Calm, lively and peak tags on the collection limit both to that part of the track. An empty collection produces a black preview. Pattern Slideshow is the same show with the music taken out: it takes the same patterns and timing rows and needs no card or amplifier.',
      'Sequence plays the steps you edit with Add step and Edit sequence. Each step names a pattern or a tag, a hold and a transition, and can ramp speed, brightness, energy or a named number input. With Beat Transitions on, the hold counts beats. An empty sequence stays on the current pattern. Energy Pacing and Dwells & Bursts stay off.',
      'Turn Auto Change off to change patterns yourself. The player then stays on one pattern until a control moves it. Previous Pattern and Next Pattern appear on the node: wire a button, IR remote, Web Remote or touch screen to them, or send them through Player Controls. An encoder goes to Pattern Selection on Player Controls. The hold, beat and pacing rows are greyed; Transition still sets how each change looks. Choose Sequential to open on the first pattern, or Random to open on any. Auto Change is also an input: wire a Web Remote toggle, a switch or a Toggle node into it to go between the two while the show runs.',
      'With Beat Transitions off, each pattern holds for a random time between Min Time and Max Time before changing. With it on, that time becomes a cooldown: once it expires, the next fresh beat starts the transition. The next cooldown begins after the transition finishes. No new beat means no automatic pattern change.',
      'Two options vary that rhythm. Energy Pacing leans each hold toward Min Time while the music is intense and toward Max Time while it is calm, judged against the track’s own recent loud and quiet passages. Dwells & Bursts now and then keeps one pattern for twice Max Time, and now and then changes eight patterns in quick succession. With Beat Transitions on, every change still lands on a beat.',
      'Audio supplies the collected patterns and the default beat signal in preview. Connect a separate Beat Detect output to Beat when you want an explicit trigger; that wire takes priority. Player Particles can add beat-triggered bursts independently of whether Beat Transitions is enabled.',
      'Use the preview transport for local music. On hardware, the SD music player needs an SD Card and an audio output stage, and can play tracks without pre-analysed show files. Performance Generator is the separate workflow for an authored, track-timed show. The SD player uses decoder beats when Beat is unwired.',
    ],
    steps: [
      'Add saved patterns to Pattern Collection, connect its Patterns output to Music Player’s Patterns input, then connect Frame to the LED output. Use at least two patterns to see automatic changes.',
      'Connect Audio to the player. Choose the microphone, line input, or Audio Decoder source on the Audio node. For explicit beat control in preview, feed the same Audio into Beat Detect and connect Beat Detect’s Beat output to the player’s Beat input.',
      'Choose Pattern Order and set Min Time, Max Time, and the transition duration. Enable Beat Transitions to wait for a beat after each cooldown. For example, 4–12 seconds means a random cooldown in that range, then a wait for the next beat; 12 seconds is not a forced change deadline.',
      'Optionally connect a Transition Pool for transition styles, Player Particles for bursts, and Player Controls for transport or lighting controls. Use Expose input… to reveal individual control actions or timing and volume sockets. Previous and Next track change the song. In Random or Sequential, Previous and Next Pattern change the pattern on the LEDs straight away, with the usual transition; a press during a transition cuts to the new pattern. In Sequence they move between steps. A connected socket remains visible.',
    ],
    propertyNote: 'Values below are factory defaults. Timing values are in seconds. Wired Auto Change, Beat Transitions, Energy Pacing, Dwells & Bursts, Min Time, Max Time, Transition and Volume inputs override their matching fields. Beat Transitions starts off, so adding a player does not require a beat source. Music Source can also play from a phone over Bluetooth or stream internet radio over Wi-Fi instead of the card; both are experimental, and their settings below say what each needs.',
    inputs: {
      audio: 'Audio for the collected patterns and, in preview, the default beat signal. Choose the source on an Audio node. Without Audio or a wired Beat signal, beat-driven changes cannot advance in preview; timed changes still work.',
      controls: 'A Player Controls node or compatible Controls bundle supplies play/pause, previous/next track, volume, LED on/off, brightness, and pattern-selection commands. Without this wire, use the preview transport and the player’s own settings. For one or two buttons, wire them straight to the engine’s own action inputs (Expose input…); for a whole panel, a touch screen or a remote, gather them on Player Controls and wire its Controls here. A Home Assistant node’s Controls plug in here too: the player’s patterns become the light’s effects, to choose from Home Assistant.',
      patternset: 'Connect Pattern Collection’s Patterns output. Collection order defines Sequential playback, and each row’s weight and energy tags change which pattern comes next. No selected patterns produces a black frame; one pattern keeps playing without automatic transitions.',
      transitions: 'Connect a Transition Pool to choose the styles the player picks from, in preview and on the board. An unwired or empty pool uses crossfade.',
      particleFx: 'Connect Player Particles to configure beat-triggered bursts, colour, style, and intensity. Bursts do not wait for the pattern cooldown and do not require Beat Transitions to be enabled. Unwired means no overlay.',
      beat: 'An optional boolean trigger that overrides the default audio beat. A false-to-true edge can start a pattern change only after the cooldown and with Beat Transitions enabled. A held true value cannot trigger repeatedly. For SD builds, use decoder-fed Beat Detect or a supported control signal; microphone-fed Beat Detect is not supported by the SD control graph.',
    },
    outputs: {
      frame: 'The current pattern, including any transition and particle overlay. Connect it to the LED output, or process it through frame effects first.',
      display: 'The player’s track, playback, and pattern information in one connection. Feed a display panel for a now-playing screen, or Song Info to expose fields such as title and artist. Missing track metadata stays blank.',
    },
    outcome: 'Add saved patterns in Pattern Collection, then choose timed or beat-triggered changes on Music Player.',
    example: example({
      featured: 'PatternMaster',
      title: 'Run a collection from a song',
      nodes: {
        patterns: ['PatternCollection'],
        mic: ['MicInput'],
        transitions: ['TransitionPool'],
        beat: ['BeatDetect'],
        controls: ['ControlMap'],
        particles: ['PlayerParticles'],
        target: ['PatternMaster'],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      showPatterns: true,
      boardProfile: MUSIC_PLAYER_BOARD_PROFILE_ID,
      wires: [
        'patterns.patternset > target.patternset',
        'mic.audio > target.audio',
        'mic.audio > beat.audio',
        'beat.beat > target.beat',
        'transitions.transitions > target.transitions',
        'controls.controls > target.controls',
        'particles.particleFx > target.particleFx',
      ],
      explanation: 'Pattern Collection opens holding a set of the best built-in audio-reactive patterns; add your own beside them. Audio feeds the player and Beat Detect; Beat Detect supplies the explicit Beat trigger. Enable Beat Transitions on Music Player to wait for a fresh beat after the Min Time–Max Time cooldown. Transition Pool chooses the transition styles, Player Controls carries transport and lighting commands, and Player Particles configures independent beat bursts. The SD Card and the Amplifier go on the bench: the player needs both to play music on the board.',
      preview: 'The collection opens with a set of built-in audio-reactive patterns, so the {output} is lit at once. With Beat Transitions off, patterns change on the random timer. With it on, early beats are ignored and the next beat after the cooldown starts the change.',
      workflow: true,
    }),
  },

  SongInfo: {
    overview: [
      'Song Info opens a Music Player’s report into one wire per field: title, artist, album, genre, year, status, whether it is playing, elapsed, duration, remaining, progress, volume and bitrate.',
      'You rarely need it for a display — a TFT Display reads the player’s Display wire directly. Use Song Info when one field must travel on its own cable: a title scrolling across the LEDs, a progress bar, a light that turns on only while music plays.',
    ],
    inputs: {
      display: 'A Music Player’s or Performance Generator’s Display output.',
    },
    outputs: {
      title: 'Track title.',
      artist: 'Artist.',
      album: 'Album.',
      genre: 'Genre.',
      year: 'Year, as text.',
      status: 'Playback state, as text.',
      playing: 'True while a track is playing.',
      elapsed: 'Seconds into the track.',
      duration: 'Track length in seconds.',
      remaining: 'Seconds left.',
      progress: 'How far through the track, 0 to 1.',
      volume: 'Playback volume, 0 to 1.',
      bitrate: 'The file’s bitrate in kbit/s.',
    },
    outcome: 'Play a track with tags and the title scrolls along the bottom of the show.',
    example: example({
      featured: 'SongInfo',
      title: 'Scroll the song title over the show',
      nodes: {
        patterns: ['PatternCollection'],
        player: ['PatternMaster'],
        info: ['SongInfo'],
        title: ['Text', { scroll: 8, wrap: true, y: 1, vAlign: 'bottom', r: 255, g: 255, b: 255 }],
        overlay: ['Blend', { blendMode: 'screen', amount: 1 }],
        output: ['MatrixOutput', MATRIX(32, 16)],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: ['patterns.patternset > player.patternset', 'player.display > info.display', 'info.title > title.text', 'player.frame > overlay.a', 'title.frame > overlay.b'],
      explanation: 'Song Info pulls the track title out of the Music Player’s Display wire. Text scrolls it along the bottom of the matrix, and Blend screens it over the player’s own frame.',
      preview: 'With patterns in the collection and a tagged track playing, the {output} shows the show with the song title scrolling along its bottom edge.',
      workflow: true,
    }),
  },

  CrossfadeCycle: {
    overview: [
      'Crossfade Cycle plays up to four frames in turn: each has Interval seconds, and the last Fade seconds of that crossfade into the next. Unwired slots are skipped.',
      'It is the simplest way to rotate between a few looks without a Pattern Collection. For many patterns, random order, music, or a step-by-step Sequence, use Pattern Slideshow or Music Player.',
    ],
    inputs: {
      p0: 'The first frame.',
      p1: 'The second frame.',
      p2: 'The third frame.',
      p3: 'The fourth frame.',
    },
    outputs: {
      frame: 'The current frame, or the crossfade between two.',
    },
    example: example({
      featured: 'CrossfadeCycle',
      title: 'Four moods on rotation',
      nodes: {
        sea: ['Pacifica', { palette: 'ocean' }],
        hearth: ['Fire', { fireStyle: 'classic', palette: 'fire' }],
        aurora: ['Noise', { noiseType: 'fbm', palette: 'aurora', speed: 0.25 }],
        stars: ['TwinkleFox', { palette: 'party', density: 0.5 }],
        rotation: ['CrossfadeCycle', { interval: 3, fade: 1 }],
      },
      wires: ['sea.frame > rotation.p0', 'hearth.frame > rotation.p1', 'aurora.frame > rotation.p2', 'stars.frame > rotation.p3'],
      explanation: 'Crossfade Cycle holds each of four looks — sea, hearth, aurora and twinkling lights — for three seconds, spends the last of them crossfading into the next, then loops.',
      preview: 'The {output} moves from ocean waves to fire to aurora clouds to twinkling lights, blending between each.',
    }),
  },

  PatternCollection: {
    overview: [
      'Pattern Collection is the set of patterns a show plays. Pick saved patterns from your Pattern Library in its body, in the order you want them, or wire a group’s frame into Pattern and confirm to absorb it. Quickest of all: select patterns in the library, right-click, and choose New collection, played by Slideshow, Music Player or Generator — the player lands beside the collection, already wired to it and on to the LED output.',
      'Each pattern in a collection is a copy of the library pattern. Editing the library afterwards does not change the show; when the two differ, the row offers Update from library.',
      'Each row has a Weight from 0 to 16. 1 is the usual pick, and a higher weight is chosen more often. Weight 0 is skipped by Random and Sequential, and can still be chosen by hand, from a show timeline, or by a sequence step that names it. When every weight is the same, Random keeps its old order.',
      'The section chips — intro, verse, buildup, drop, chorus, bridge, outro — limit where a Performance Generator may use the pattern. No chip means any section. Calm, lively and peak are separate: they steer the Music Player from the track and the Performance Generator from the section. A Pattern Slideshow ignores them unless a sequence step asks. If nothing matches the moment, any pattern may play.',
      'Restart, the chip’s usual label, clears the pattern as the transition that brings it in begins. Resume keeps what it was doing, including while another pattern is showing. The Patterns output feeds a Music Player, a Pattern Slideshow, a Performance Generator or a Pattern Set Switch, and each collected pattern is compiled as its own function.',
    ],
    inputs: {
      pattern: 'Wire a group’s frame here and confirm to absorb it into the collection. It leaves the canvas.',
    },
    outputs: {
      patternset: 'The collected patterns, in play order.',
    },
    outcome: 'Pick saved patterns in the collection’s body and the slideshow starts showing them.',
    example: example({
      featured: 'PatternCollection',
      title: 'The smallest show there is',
      nodes: {
        patterns: ['PatternCollection'],
        slideshow: ['PatternSlideshow', { order: 'Sequential', minTime: 8, maxTime: 8 }],
      },
      wires: ['patterns.patternset > slideshow.patternset'],
      explanation: 'Pattern Collection holds the patterns; Pattern Slideshow plays them eight seconds each, in order, blending between them. Swap the slideshow for a Music Player to make the same collection dance to music.',
      preview: SHOW_OUTCOME + ' The {output} then shows each one for eight seconds.',
      workflow: true,
    }),
  },

  PatternSetSwitch: {
    overview: [
      'Pattern Set Switch gives one Pattern Slideshow two Pattern Collections and picks which one plays. Off plays Patterns A, which is what the board shows at power-on; on plays Patterns B.',
      'Wire a Button through a Trigger set to Toggle into Select, and each press swaps sets. A switch that stays where you put it can go straight into Select. The show blends into the other set with its usual transition and goes back to the pattern that set was left on; a press during a transition cuts. Next and Previous stay inside the set that is playing.',
      'Both sets are compiled into the sketch, but only the pattern on screen is drawn. A pattern in both sets is compiled once. With nothing wired to Select, the field picks a set and only that one is built.',
      'For a set of audio patterns, wire a microphone or line-in Audio node into the slideshow and turn on Audio Reactive. In silence only the patterns that listen fade to black. Pattern Order must be Random or Sequential, and a Music Player or Performance Generator cannot use this node.',
    ],
    inputs: {
      a: 'The Pattern Collection that plays while Select is off.',
      b: 'The Pattern Collection that plays while Select is on.',
      select: 'Off plays Patterns A, on plays Patterns B.',
    },
    outputs: {
      patternset: 'Both sets, for a Pattern Slideshow’s Patterns input.',
    },
    outcome: 'Add saved patterns to both Pattern Collections, then press the Button to swap between them.',
    example: example({
      featured: 'PatternSetSwitch',
      title: 'A button swaps the whole show',
      nodes: {
        calm: ['PatternCollection'],
        lively: ['PatternCollection'],
        button: ['ButtonBank', { buttons: singleButtonRow(4) }],
        toggle: ['Trigger', { triggerOp: 'toggle' }],
        sets: ['PatternSetSwitch'],
        slideshow: ['PatternSlideshow', { minTime: 8, maxTime: 20 }],
      },
      wires: [
        'calm.patternset > sets.a', 'lively.patternset > sets.b',
        `button.${FIRST_BUTTON_HANDLE} > toggle.trigger`, 'toggle.out > sets.select',
        'sets.patternset > slideshow.patternset',
      ],
      explanation: 'The slideshow starts on the first collection. Trigger turns each press of the Button into on or off, and Pattern Set Switch plays the second collection while it is on.',
      preview: 'Once both collections hold patterns, the {output} plays the first. Press the Button node to blend into the second, and again to come back.',
      workflow: true,
    }),
  },

  TransitionPool: {
    overview: [
      'Transition Pool is a set of transition styles for a show to choose from. Tick the styles you want in its body; the player picks among them at each pattern change.',
      'Wire it into a Music Player or a Pattern Slideshow for live shows, or a Performance Generator for a music-synced one. Without a pool, a Music Player or Pattern Slideshow crossfades, and a Performance Generator chooses between wipe, dissolve and crossfade.',
    ],
    outputs: {
      transitions: 'The chosen styles.',
    },
    outcome: SHOW_OUTCOME + ' Each change then uses one of the ticked transition styles.',
    example: example({
      featured: 'TransitionPool',
      title: 'Give a show its own set of moves',
      nodes: {
        patterns: ['PatternCollection'],
        moves: ['TransitionPool', { transitions: ['iris', 'spiral', 'cube', 'blinds'] }],
        player: ['PatternMaster'],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: ['patterns.patternset > player.patternset', 'moves.transitions > player.transitions'],
      explanation: 'Transition Pool offers iris, spiral, cube and blinds, and the Music Player picks one of them at random each time it changes pattern instead of always crossfading.',
      preview: 'Once patterns play on the {output}, each change uses one of the four chosen transitions.',
      workflow: true,
    }),
  },

  PatternSlideshow: {
    overview: [
      'Pattern Slideshow plays a Pattern Collection on a timer — the show without the music. Each pattern holds for a random time between Min Time and Max Time, then blends into the next over Transition seconds; set Min and Max the same for a fixed hold, and Transition to 0 for a cut.',
      'Sequential walks the collection in order and skips a weight of 0. Random never repeats the pattern just shown, and a higher weight is chosen more often. Sequence loops the steps you edit with Add step and Edit sequence: a pattern or a tag, a hold, and a transition, and a step can ramp speed, brightness, energy or a named input. An empty sequence holds the current pattern. Previous and Next move between those steps. The slideshow does not read energy tags unless a step asks for a band. Display feeds a panel that shows which pattern is playing.',
      'Turn Auto Change off to change patterns yourself. The slideshow then stays on one pattern until a control moves it. Previous Pattern and Next Pattern appear on the node: wire a button, IR remote, Web Remote or touch screen to them, or send them through Player Controls. An encoder goes to Pattern Selection on Player Controls. The hold, beat and pacing rows are greyed; Transition still sets how each change looks. Choose Sequential to open on the first pattern, or Random to open on any. Auto Change is also an input: wire a Web Remote toggle, a switch or a Toggle node into it to go between the two while the show runs.',
      'Turn on Audio Reactive to let audio patterns in the collection listen to a wired Audio source; in silence they fade to black. To switch listening on and off while the show runs, drop a wire from a Toggle or a switch on the Audio Reactive row, or add its input with Expose input…. Off, the patterns play as if the room were silent, without fading, and holds run on their timer.',
      'Wire Player Particles into Particle FX to throw sparks over the patterns on the beats of the Audio source. The sparks need no Audio Reactive: wiring an enabled bundle is the ask.',
      'Audio Reactive also turns on the Music Player’s timing that listens. Beat Transitions waits for a beat after each hold, and a Sequence hold counts beats; the beat comes from the Audio source, or from a Beat wire when one is connected. Energy Pacing shortens holds while the sound is intense. Dwells & Bursts now and then holds one pattern longer or changes several in quick succession. Beat Transitions and Energy Pacing stay greyed until the wire that feeds them is connected.',
    ],
    propertyNote: 'Values below are factory defaults. Timing values are in seconds. Wired Auto Change, Beat Transitions, Energy Pacing, Dwells & Bursts, Min Time, Max Time, Transition and Audio Reactive inputs override their matching fields.',
    inputs: {
      audio: 'Sound for audio patterns in the collection, Beat Transitions and Energy Pacing, when Audio Reactive is on, and the beat Player Particles bursts on.',
      controls: 'A Controls bundle for stepping through the patterns. For one or two buttons, wire them straight to the engine’s own action inputs (Expose input…); for a whole panel, a touch screen or a remote, gather them on Player Controls and wire its Controls here. A Home Assistant node’s Controls plug in here too: the show’s patterns become the light’s effects, to choose from Home Assistant.',
      patternset: 'The patterns to play, from a Pattern Collection, or from two of them through a Pattern Set Switch.',
      transitions: 'A Transition Pool to choose blend styles from.',
      particleFx: 'Connect Player Particles for beat-triggered sparks over the patterns, with or without Audio Reactive. Unwired means no overlay.',
      beat: 'An optional trigger that overrides the Audio source’s beat, for Beat Transitions and Player Particles alike. A false-to-true edge counts as one beat; a held true value cannot trigger repeatedly. Wire a button, a Trigger, or a Beat Detect fed by the same Audio node.',
    },
    outputs: {
      frame: 'The current pattern, including any blend and particle overlay.',
      display: 'Which pattern is playing, for a display.',
    },
    outcome: SHOW_OUTCOME + ' The Button then skips to the next one.',
    example: example({
      featured: 'PatternSlideshow',
      title: 'A slideshow with a skip button',
      nodes: {
        patterns: ['PatternCollection'],
        skip: ['ButtonBank', { buttons: singleButtonRow(4) }],
        slideshow: ['PatternSlideshow', { order: 'Random', minTime: 20, maxTime: 20, transitionSec: 1.5 }],
      },
      wires: ['patterns.patternset > slideshow.patternset', `skip.${FIRST_BUTTON_HANDLE} > slideshow.patternNext`],
      explanation: 'Pattern Slideshow shows a random pattern from the collection every twenty seconds, blending over a second and a half. A Button on Next Pattern lets anyone skip ahead.',
      preview: 'Once the collection holds patterns, the {output} shows one for twenty seconds before blending to the next. Press the Button node to skip.',
      workflow: true,
    }),
  },

  PerformanceGenerator: {
    overview: [
      'Performance Generator turns analysed songs into choreographed light shows. It reads each song’s beats, sections and energy, and plans what plays when: which pattern for the verse and the chorus, flashes on the beats, surges in loud passages, palettes from the mood. The strip on the node shows every event and the playhead; click it to jump there. Open editor shows the show in lanes under the section bands, beat grid and energy envelope: pattern, transition, palette, speed, brightness, energy, flash, particles, and one lane per named number input. Speed, brightness, energy and those inputs can ramp. An edit locks the section it falls in. A section band can be locked or unlocked on its own. Regenerate keeps a locked span, and Revert clears the locks and rebuilds the show.',
      'With a Pattern Collection wired, it schedules your own patterns. Section chips and calm, lively and peak tags decide which pattern a section may use. Use Group Inputs feeds each pattern’s reactivity, speed and palette inputs from the music, and any other plainly named number input gets its own lane. Without a collection it uses its built-in patterns. A Transition Pool widens the styles it moves between.',
      'Beat Flashes and Particle Bursts set how many accent beats get each effect, from 0 (none) to 1 (every one). Palette Mode picks the colours: Mood follows the mood of each section, Cycle moves to the next palette at every section, and Fixed keeps one. Wire a Palette Bank or a Palette Selector into Palettes to choose what Mood and Cycle use. A palette built from colours cannot be used there, and Checks says so.',
      'Its Show output names the LED output the show plays on. The shows and songs are written to the SD card at upload, and the board plays them with no graph running. To watch a show first, press play under the LED preview.',
    ],
    steps: [
      'Add a Music Library and drop your songs into it; the generator reads them with no wire. Optionally wire a Pattern Collection, a Transition Pool and a Palette Bank.',
      'Wire Show to the LED output the show should play on.',
      'Press play under the LED preview to watch a show. Click the strip to jump through the show. Open editor is where you change it: drag a value dot up or down to change it, press + on a lane to add an event, and press ? for every shortcut. An edit locks that section, and Revert rebuilds the show from the song.',
      'Add an SD Card part and an amplifier on the Hardware tab, then upload.',
    ],
    inputs: {
      patternset: 'Your patterns to schedule, from a Pattern Collection. Unwired, the built-in patterns are used.',
      transitions: 'Transition styles to choose from, from a Transition Pool.',
      palettes: 'The palettes Mood and Cycle choose from, from a Palette Bank (in its order) or a Palette Selector. Mood gives calm sections the bank’s quieter palettes and loud ones its more vivid ones. Unwired, the built-in palettes are used. Fixed keeps its own palette.',
      controls: 'A Controls bundle for the SD player’s transport, volume and lights. For one or two buttons, wire them straight to the engine’s own action inputs (Expose input…); for a whole panel, a touch screen or a remote, gather them on Player Controls and wire its Controls here.',
    },
    outputs: {
      frame: 'Names the LED output the show plays on. The board plays the show from the card, not from this wire.',
      display: 'The playing track and pattern, for a display.',
    },
    outcome: 'Analyse songs in the Music Library, then press play under the LED preview to watch the show.',
    example: example({
      featured: 'PerformanceGenerator',
      title: 'A show planned from the music',
      nodes: {
        music: ['MusicLibrary'],
        patterns: ['PatternCollection'],
        transitions: ['TransitionPool'],
        generator: ['PerformanceGenerator', { paletteMode: 'mood', minTime: 8 }],
      },
      wires: ['patterns.patternset > generator.patternset', 'transitions.transitions > generator.transitions'],
      showPatterns: true,
      demoTrack: true,
      boardProfile: MUSIC_PLAYER_BOARD_PROFILE_ID,
      explanation: 'The example opens with the demo track analysed and a set of the best built-in audio-reactive patterns collected. Performance Generator plans a show for every song in the Music Library, choosing among the collected patterns at each section and change of character, otherwise holding each for at least eight seconds, and moving between them with styles from the Transition Pool.',
      preview: 'Press play under the LED preview to watch what the {output} will do for the demo track; each song you add gets a show of its own.',
      workflow: true,
    }),
  },

  SDCard: {
    overview: [
      'SD Card is the card module that the Music Player and music-synced shows read from. It is a bench part, not something you wire: it configures the four SPI pins, and upload writes the songs and shows onto it.',
      'The audio itself goes through a separate Amplifier part, and the LED settings come from the LED output.',
    ],
    steps: [
      'Add the SD Card from the Hardware tab and wire CS, SCK, MISO and MOSI to the pins shown.',
      'Format the card FAT32 and insert it. Upload writes the songs and show files.',
    ],
    outcome: 'The card holds the songs and shows; nothing changes in the LED preview.',
    example: example({
      featured: 'SDCard',
      title: 'Where the songs and shows are stored',
      nodes: {
        music: ['MusicLibrary'],
        generator: ['PerformanceGenerator'],
        card: ['SDCard'],
      },
      explanation: 'The SD Card sits on the bench without wires. When you upload, the songs from the Music Library and the shows from the Performance Generator are written to it, and the player reads them from there.',
      preview: 'SD Card has no picture of its own; the {output} plays whatever the generator planned.',
      workflow: true,
    }),
  },
}
