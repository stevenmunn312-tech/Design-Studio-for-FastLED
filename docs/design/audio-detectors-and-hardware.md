# Audio detectors and audio hardware

Two halves. **Detectors** covers the FastLED analysis nodes (Vibe, Song Structure,
Pitch Detect, Waveform), how each browser mirror differs from the C++, and how a
baked show carries them. **Hardware** covers the microphone and amplifier parts
beyond the INMP441 and the I2S amplifiers. Switching sources at run time is in
[switching audio sources](../user/switching-audio-sources.md).

## Detectors

The generated firmware hosts one `fl::audio::Processor`. A detector is four small
things: a global the engine sketch publishes, a browser mirror in
`src/audio/fastledReactive.ts` (or a sibling), an optional field on `AudioSignal`,
and a node that reads it.

Rules every detector node shares:

- An unwired node, a source with no live analysis, and a payload without the
  detector's field (old shows and recordings) all read as **inactive**: numbers
  0, bools false.
- `audioEngineForGraph` registers a detector only when its node exists in the
  graph or a group, because each lazy detector allocates. The node's emitter
  reads the engine globals only with a live FastLED source
  (`nativeFastLedAudio`); otherwise it emits the inactive constants, as the
  preview does.
- Outputs listed in `NORMALIZED_OUTPUTS` (`src/nodes/shared/signalRange.ts`) are
  0-1. Others are not, and Graph Health asks for a Map Range before a 0-1 input.
- `MIC_DEBUG` prints one extra line per present node: Vibe, `structure` (beat
  number, phase, building, progress, drop, impact, tempo stable, valence,
  arousal), `pitch` (Hz, note, confidence, velocity, key) and `wave` (min and
  max of the 128 samples).
- The engine registers each detector only when its node is live; the processor
  allocates lazily. Compile figures are in the
  [compile record](../reports/compile/patterns-and-shows.md#pattern-node-firmware-compile-checks).

### Vibe

`Vibe` (category `audio`) exposes FastLED's `detector::Vibe`, itself Ryan Geiss's
MilkDrop v2.25c `DoCustomSoundAnalysis`.

- Input `audio`; property input `gain` (0.25-4, default 1).
- Outputs `bass`, `mids`, `treble`, `volume` (their mean), smoothed copies
  `bassAtt`, `midsAtt`, `trebleAtt`, and bools `bassSpike`, `midsSpike`,
  `trebleSpike`. The node says `mids`; the detector's signal fields, the wire
  format and the firmware getters keep `mid`.
- Levels are relative: about 1.0 at the song's running average, unbounded above,
  so they are not in `NORMALIZED_OUTPUTS`. `gain` scales levels and smoothed
  copies; spikes compare the two, so `gain` never changes them.

Both sides run the same arithmetic per frame:

1. Three linear bands over 20-11025 Hz (`Context::getBandEnergy`).
2. Short average `avg = avg*rate + imm*(1-rate)`, attack rate 0.2 rising and
   decay 0.5 falling. Long average: the same update with rate 0.992.
3. Rates are tuned at 30 fps and converted with `(rate^30)^(1/fps)`.
4. `relative = value / longAvg`, pinned to 1.0 while `longAvg < 0.001`. The first
   frame initialises both averages, so there is no startup spike.
5. A silence envelope (tau 0.3 s, target 0) fades the levels to zero when audio
   stops instead of sticking at 1.0.
6. `spike = immediate > smoothed`.

Mirror differences: `VibeDetector` reads the browser's FFT magnitudes, where the
C++ uses FastLED's own 3-bin linear transform (the long-average division cancels
scale). The frame interval is the wall-clock time between analysed frames. The
silence check stands in for `Context::isSilent` with the signal conditioner's noise
gate (the Audio node's `noiseGate`, default 500 raw int16 units, closing at 60%).
Gain applies after the gate, as in `Processor`.

### Song Structure

`SongStructure` exposes `Downbeat`, `BuildupDetector`, `DropDetector`,
`MoodAnalyzer` and `TempoAnalyzer.isStable()` as one node. Ports are in
`src/audio/fastledStructure.ts`, written from `fl/audio/detector/*.cpp.hpp`.

- Input `audio`, no properties: FastLED tunes every threshold inside the
  detectors, and exposing them would fork the firmware from the preview.
- Outputs: `downbeat`, `drop` (bool, true for the frame they fire), `beatNumber`
  (1 to the detected beats per measure, so it can exceed 4), `measurePhase`,
  `building` (bool), `buildupProgress`, `dropImpact`, `tempoStable` (bool),
  `valence` (-1..1), `arousal`. `measurePhase`, `buildupProgress`, `dropImpact`
  and `arousal` are normalised; `beatNumber` and `valence` are not.
- `buildupProgress` reads 0 while `building` is false (the C++ getter keeps the
  last value). `dropImpact` keeps the last drop's impact, as `getDropImpact()` does.

| Output | FastLED source | Thresholds and behaviour |
|---|---|---|
| `downbeat`, `beatNumber`, `measurePhase` | `Downbeat` on the shared `Beat` | Confidence 0.6, accent x1.2, 32-beat accent history, meter vote over 2, 3, 4, 6, 8 with an 8-entry history. The first beat is a downbeat; one is forced after `beatsPerMeasure - 1` beats, so accent only moves it early. |
| `building`, `buildupProgress` | `BuildupDetector` | Starts at intensity >= 0.6 with energy trend >= 0.3 over 8+ frames (Savitzky-Golay over 7); ends past 16 s, on a trend below -0.5, or intensity under 0.3. Intensity is 50% energy trend, 30% treble trend, 20% level. |
| `drop`, `dropImpact` | `DropDetector` | Impact >= 0.75, 2 s since the last drop, previous-frame energy flux >= 0.5 and bass flux >= 0.3 against EMA baselines (alpha 0.9). Impact is 40% energy flux, 35% bass flux, 15% spectral novelty, 10% level. |
| `valence`, `arousal` | `MoodAnalyzer` | Ten-frame mean of spectral centroid and rolloff (valence), level and zero-crossing rate (arousal). |
| `tempoStable` | `TempoAnalyzer` | Up to five onset-interval hypotheses in 60-180 BPM, median-filtered over 21; stable after 10 frames with a BPM standard deviation under 2. |

Mirror differences:

- FastLED reads constant-Q `getFFT(16)`/`getFFT(32)` (90-14080 Hz). The browser
  folds its linear FFT into the same log bins with `aggregateLogBins`. Absolute
  energy differs; thresholds against running baselines are unaffected.
- `Sample::rms()` is in int16 units, so the C++ `min(1, rms)` terms always
  saturate. They are kept as written, with the browser RMS taken on the same
  conditioned int16 samples.
- The processor never enables FFT history, so `getHistoricalFFT(1)` is null and
  mood's spectral flux is always 0. The port uses 0 too.
- Beat and BPM come from `BeatDetector`. Tempo confidence and its 2 s silence
  envelope are not ported; only the stability verdict is.

Firmware: `setup()` registers `onDownbeat`, `onDrop` (each bumps a counter),
`onBuildupStart`/`onBuildupEnd`, `onTempoStable`/`onTempoUnstable`. Each frame
`updateAudio()` publishes phase, beat number, progress, impact, valence and
arousal, and turns the counters into one-frame `_audioDownbeat` and `_audioDrop`
flags the way `_audioBeat` is.

### Pitch Detect

`PitchDetect` exposes pitch, note and key. Pitch and note are our code running
FastLED's arithmetic; key is FastLED's `KeyDetector`. The browser side is
`src/audio/fastledPitch.ts`; the firmware twin is
`src/codegen/helpers/pitchHelperCpp.ts`, which imports its constants from the
TypeScript so the two cannot drift.

**Why not FastLED's `Pitch` on the device.** `detector::Pitch` needs at least
`2 x (44100 / 80)` = 1102 samples per chunk. FastLED's I2S input hands the
processor 512 (`I2S_AUDIO_BUFFER_LEN`, a hard `#define`), and
`Processor::getPitchDetector()` is private, so the range cannot be lowered.
`getPitch()` always reads 0 and `Note` never fires. Key detection uses the FFT
and is unaffected. Upstream ask: a 1024 chunk or a public `setMinFrequency`.

- Input `audio`, no properties.
- Outputs `hz`, `note` (MIDI 0-127, 0 when none), `noteOn` (one frame at a note
  start or a change of a semitone or more), `velocity`, `confidence`, `keyRoot`
  (0 = C to 11 = B), `keyMinor`, `keyConfidence`. `velocity`, `confidence` and
  `keyConfidence` are normalised. Key outputs are 0/false until a key is accepted
  and again after it ends.

Differences from FastLED's `Pitch`:

- **Range 175-1000 Hz** (lags 44-252 at 44.1 kHz), the lowest period that fits two
  periods in 512 samples. Bass notes are out of range.
- **Confidence is normalised.** FastLED's is the raw autocorrelation peak with a
  0.5 threshold, which a half-scale tone scores near 0.09 and never voices. Here
  the peak is divided by the zero-lag power. Clarity weighting (0.7 + 0.3 x
  clarity) and the 0.5 voicing threshold are FastLED's.
- **Octave guard.** FastLED takes the single highest peak, which flips between a
  period and its double. The port takes the smallest local peak within 90% of the
  highest.
- **No smoothing on `hz`**: it is `44100 / lag`, so it steps in whole lags (about
  22 Hz at 1 kHz). `note` rounds to the nearest semitone. The lag range is fixed
  at 44.1 kHz; the real sample rate only converts lag to Hz.

`Note` is FastLED's state machine with its defaults: note-on at confidence 0.6,
note-off below 0.4 or unvoiced (held at least 50 ms), a change event at one
semitone. Velocity saturates as in FastLED (`rms()` is int16 units), so it is
`(int(confidence x 126) + 1) / 127`.

`KeyDetector` folds `getFFT(32)`'s 32 linear bins (437 Hz wide) into 12 pitch
classes and correlates the 8-frame mean with Krumhansl-Schmuckler profiles; it
accepts a key at confidence 0.65 and holds it 2 s. Those bins are far wider than
a semitone below a few kHz, so key is a coarse tonal-colour estimate. It is
ported literally, including that `onKey`'s confidence is the value when the key
was accepted. Experimental until benched.

Firmware: the helper is included only when a `PitchDetect` node exists. Each frame
`_audioPitchStep()` reads `Processor::getSample()`, skips a chunk it already saw
(by timestamp), and runs the autocorrelation (about 60,000 multiply-adds over 209
lags) and the note machine. `setup()` registers `onKey`/`onKeyEnd`. Static RAM is
about 3 KB.

### Waveform

`Waveform` (category `pattern`, Audio-Reactive) draws the raw sound as a trace over
a base frame. It needs no FastLED analysis, only samples. The drawing is
`src/state/evaluator/waveform.ts` in the preview and a line-for-line emitter in
`src/nodes/audioReactive/codegen.ts`; both read constants from that module.

- Inputs `base` (frame, black if unwired), `audio`, `gain`, `paletteIn`,
  `thickness`, `smoothing`; every knob is wire-then-property. Property `style`:
  `line`, `filled`, `mirror`, `ring` (append-only). Defaults: gain 2, thickness 1,
  smoothing 0.3, palette citrus. Output `frame`; lit pixels replace the base.
- Colour is palette position `0.14 + 0.82 x |sample|`, as Spectrum Visualizer.
- No live audio, no samples in the payload, or no audio wire on the device draws
  the flat trace (a centre line, bar or steady ring), not a blank frame.
- `AudioSignal.samples` carries 128 values in -1..1, decimated from the 512
  conditioned samples (/32768): the sample furthest from zero in each block of
  `floor(n/128)`, first on a tie, so peaks survive. The sketch publishes
  `_audioWave[128]` from `Processor::getSample().pcm()` once per new chunk, only
  when a Waveform node exists.
- `line`, `filled`, `mirror`: one value per column, interpolated across the 128
  samples; a row is lit inside the span between this column's line position and
  the next column's. `line` widens it by `thickness/2`, `filled` extends it to the
  centre row, `mirror` lights everything within the larger deviation on both sides
  of centre. `ring`: each pixel takes the sample at its angle and is lit within
  `thickness/2 + 0.35` of a radius from 20% to 90% of the inscribed radius; it is
  the circle `ringSampleMap` reads, so an LED Ring shows it. `thickness` applies
  to `line` and `ring` only.
- Smoothing is a per-sample running mean on the wall clock,
  `retain = smoothing^(dt x 60)`. Gain is clamped to 0.25-8 and applied after
  smoothing; output is clamped to -1..1.
- RAM: 512 bytes of smoothed samples per node, 512 bytes for `_audioWave` once,
  and two width-sized float arrays on the stack per frame.

### Payload and baked shows

`AudioSignal.vibe`, `.structure` and `.pitch` are optional. The audio store,
decoder store and recorder carry them.

A baked show carries the coarse envelope (bass, mids, treble, two stereo levels,
16 equalizer bytes per frame) and one fixed-width record per envelope frame for
Vibe, Song Structure and Pitch Detect. `bakeDetectorTracks`
(`src/audio/fastledSongAnalysis.ts`, in the analysis worker) runs the live
analyzer (conditioner, FFT, the three mirrors) over the decoded mono samples in
512-sample chunks, the device's I2S cadence, with the sample position as its
clock, so the bake is deterministic. State is sampled at the 50 Hz envelope rate:
levels take the last chunk in the frame; one-frame events (`downbeat`, `drop`,
`noteOn`) are OR-ed over the chunks in it. A baked value is the preview's, not the
device processor's, to within the mirror differences above.

Layouts live in `src/audio/detectorTrack.ts`, which the preview, the show writer
and the firmware emitter all import:

| Block | Bytes | Layout |
|---|---|---|
| Vibe | 7 | `bass`, `mid`, `treble`, `bassAtt`, `midAtt`, `trebleAtt` as u8 at scale 32 (1.0 = 32, top 7.97), then flags: bit0 `bassSpike`, bit1 `midSpike`, bit2 `trebleSpike`. `volume` is derived as the mean. |
| Song Structure | 7 | flags (bit0 `downbeat`, bit1 `drop`, bit2 `building`, bit3 `tempoStable`), `beatNumber` u8, `measurePhase` u8 (x255), `buildupProgress` u8 (x255), `dropImpact` u8 (x255), `valence` i8 (x127), `arousal` u8 (x255). |
| Pitch | 8 | `hz` u16 LE (whole Hz), `note` u8, `velocity` u8 (x255), `confidence` u8 (x255), `keyRoot` u8 (0-11, 255 = no key), flags (bit0 `noteOn`, bit1 `keyMinor`), `keyConfidence` u8 (x255). |

- `SongAnalysis.detectors` holds the tracks as base64 at the analysis rate;
  `bakeEnvelope` copies them onto envelope frames (`resampleDetectorBytes`:
  nearest frame, each source frame's events carried once) as
  `AudioEnvelope.vibe`, `.structure`, `.pitch`. All are optional and additive:
  `AudioEnvelope.version` stays 3, and a show baked before them reads the nodes as
  inactive until the song is analysed again.
- **Preview and card.** `showAudioOverride` (`src/state/player/showAudio.ts`)
  decodes the frame holding the playback position (the firmware's `i`, no
  interpolation) into the `AudioSignal`. The preview runs at 60 fps over a 50 Hz
  bake, so `showPreview.ts` keeps the last served frame index per show
  (`ShowDetectorCursor`) and fires events only when it changes, once per flagged
  frame, and again after a rewind lands on one. The pattern card and rating render
  through the same `renderShowFrame`.
- **Firmware.** `showFileToBinary` appends an `ADET` trailer after `AENV` (and the
  optional `PARM`): `'A','D','E','T'`, version u8 = 1, flags u8 (bit0 vibe, bit1
  structure, bit2 pitch), frames u32 LE, then the flagged blocks in that order,
  each `frames x recordBytes`. `playerSketchGenerator.ts` emits the reader only when
  a collected pattern reads a detector global (the `audioFeaturesInCode` regexes
  the decoder tap uses), mallocs only those blocks and `seek`s past the rest. An
  absent block, a block without memory, a show without `ADET` or an unknown version
  leaves the detectors inactive; a player whose patterns read no detector stays
  byte-identical. `updateShowAudio` fills the same `_audioVibe*`, `_audioDownbeat`
  ... `_audioPitch*`, `_audioKey*` globals the live engine fills, and fires
  `_audioDownbeat`, `_audioDrop`, `_audioPitchNoteOn` once per flagged frame
  through `audioDetLast`. With a decoder tap, its own `Processor` over the decoded
  PCM wins while live; the baked records are the startup and failure fallback.
- **RAM.** 22 bytes per frame with all three blocks, 66 KB a minute at 50 Hz,
  beside the envelope's 21. `estimateFirmwareRam` prices neither: buffers are sized
  by the song at load, and a block that does not fit is left inactive.
- **Waveform is not baked.** 128 samples per frame is 1.5 MB for a four-minute
  song, beyond internal RAM. A show preview and the player fallback draw the flat
  trace; only the live decoder tap animates it.

### Offline song analysis

The Music Library analyses whole songs in `src/audio/fastledSongAnalysis.ts`, run
in a worker by `src/audio/songAnalyzer.ts`. It reuses this pipeline's spectrum
scaling, the Beat detector's log-binned spectral flux as the onset measure, and the
Key detector's profiles. Two parts have no device counterpart:

- Beats come from a tempo fit over the onset autocorrelation (log-Gaussian prior
  at 120 BPM, TPS2 octave vote) and a dynamic-programming tracker (Ellis 2007), not
  the causal Beat detector.
- Key reads a harmonic-salience chroma from an 8192-point FFT. Raw peaks put a
  bass note's fifth harmonic on its major third and pull minor songs major.

`scripts/bench/song-analysis-bench.ts` scores tempo against ID3 `TBPM` tags and
kick alignment (kick energy on the beats against half a beat later). Rerun it
after changing any constant there.

## Hardware: microphones and amplifiers

Goal: widen the audio hardware the app can honestly claim, from AliExpress-orderable
parts. The governing rule is the one at the top of
[`partOptions.ts`](../../src/build/parts/partOptions.ts): a dropdown only where a
choice genuinely exists, never a list of plausible part numbers the app treats
identically. Each entry must differ in a way the firmware or wiring can see.

**Status: software landed for every part below; bench rows are open and every part
is experimental.** Nothing is supported until it has a row in
[`beta-support-matrix.md`](../release/beta-support-matrix.md). Open rows are in the
[bench backlog](../plans/bench-backlog.md#audio). Non-goals: no new capture
backend, no change to the mono audio contract, the stereo VU path or the decoder
tap. Every part needs a verified render
([hardware asset import](../development/hardware-asset-import.md)).

### Microphones

`src/state/peripherals/micModules.ts` is the one list of offered modules. It
carries each module's FastLED `Config` factory and `MicProfile`, the two facts
that decide whether it may be offered. `partOptions.ts` rows, the Add Hardware
shelf and the generator's factory choice all derive from it, so a module cannot
reach the menu without the generator being able to build it.
`audioEngineForGraph` reads the mic node's `partId` and passes it to
`audioEngineCpp`, which picks the factory; the normal sketch and the show
generator share that one resolver.

| Module | Why it earns a row | Firmware |
| --- | --- | --- |
| INMP441 | The default | `CreateInmp441` |
| **ICS-43434** (TDK) | Same three-wire I2S wiring, better noise floor, USD 1-3 | `Config::CreateIcs43434` and `MicProfile::ICS43434` |
| **Generic I2S MEMS** (MSM261S4030H0 class) | The sub-USD-1.50 boards often sold as INMP441. One honest generic row beats naming each clone | `CreateGenericMEMS` and `MicProfile::GenericMEMS` |
| **SPH0645LM4H** (Knowles) | The other MEMS mic people own, about USD 4 | App-owned adapter `StudioSph0645Input`; classic ESP32 only |

- **Generic is a claim about characterisation, not quality.** `GenericMEMS`
  applies an average MEMS correction; its `note` says so.
- **Only the ESP32 path reads a profile.** Teensy uses `CreateTeensyI2S` with an
  explicit profile. Pico, SAMD51 and STM32 use the hand-written
  `StudioI2sMicInput` wrapper in `cppGenerator.ts`: plain I2S, no profile, so a mic
  swap there is a naming change, and the generated sketch comments that no profile
  applies. The banner, wrapper class name and Build Diagram picture follow the
  chosen module; pin fields use the board's silkscreen names through
  `PART_PIN_PROPERTY_ALIASES` (an ICS-43434 reads LRCL/BCLK/DOUT).
- **Preview parity is unaffected.** `fastledReactive.ts` records that the C++
  mic-response correction and pink-noise compensation largely cancel in the
  detector's per-bin adaptive normalisation, so the browser models neither. The
  same covers a profile swap. Do not add a second EQ table to the browser.
- **SPH0645LM4H.** FastLED 3.10.5 has no ESP32 factory or profile for it, and its
  ESP32 driver always configures Philips framing and ignores
  `ConfigI2S::mCommFormat`. The classic ESP32 samples DOUT on the edge the chip
  changes it, so each sample arrives one bit left and loses its sign bit. The
  documented fix keeps Philips framing (`I2S_RX_MSB_SHIFT`) and sets the SD input
  delay (`I2S_RX_SD_IN_DELAY`, 2-bit field at bits 8-9 of `I2S_TIMING_REG`, value
  2; see [reversatronics](https://reversatronics.blogspot.com/2020/06/i2s-microphones-on-esp32-how-high-can-i.html);
  [esp-idf#14415](https://github.com/espressif/esp-idf/issues/14415) asks for an
  IDF 5 equivalent and is unanswered). The ESP32-S3's I2S block has no documented
  equivalent, so the module is refused elsewhere by name (`micSupportedForBoard`
  with a `partId`, in validation, Graph Health, the shelf and every availability
  check). The adapter keeps the top 16 of the chip's 18 bits and applies no profile.
  Open: the S3 measurement.

Compile evidence (2026-09-24, Arduino CLI 1.5.1, esp32 core 3.3.11, FastLED 3.10.5,
mic -> FFT -> Bass Pulse -> 8x8 matrix, no warnings):

| Sketch | Board | Result |
|---|---|---|
| ICS-43434 (`CreateIcs43434`) | ESP32-S3 DevKitC | 534,163 B flash (40%), 29,048 B RAM, 6 m 15 s cold. Generic MEMS is identical (only the profile differs). |
| ICS-43434, fbuild 2.5.26 | ESP32-S3 | 793,559 B / 80,056 B |
| SPH0645, pins 32/33/34 | `esp32:esp32:esp32` | 507,795 B (38%) / 29,620 B; fbuild 2.5.26: 699,126 B / 30,536 B; core 2.0.17 (IDF 4.4 legacy-driver branch): 838,093 B (63%) / 32,032 B |

Core 2.0.17 lives in its own arduino-cli data directory
(`%LOCALAPPDATA%/Arduino15-esp32-core2`, own `arduino-cli.yaml`, shared user
libraries) because arduino-cli holds one platform version per data directory; that
leg ran arduino-cli directly. Non-S3 capture backends (Pico, SAMD51, STM32, Teensy)
are not part of this record.

### Amplifiers: the chain model

The forcing case was a DX-0809 (TDA8944/8946J, 12 V; the datasheet says 2x15 W into
8 ohm, so the "2x40 W" listing is marketing): volume and tone pots, a line-level
analog input, no I2S receiver. Modelled as an `Amplifier` option with `input:
'analog'`, it would inherit the PAM8403 footnote (`audioOutputMode` maps any analog
amplifier to `internalDac`, so it works only on a classic ESP32). That is wrong for
a 12 V chassis amplifier. People wire a PCM5102A or UDA1334A line out to the
amplifier's AUX in, and one `nodes.find(...)` over `Amplifier` nodes cannot express
a DAC plus a power amplifier.

**Decision (2026-09-24): model the chain** instead of accepting the footnote, so
every future analog amplifier (TPA3116D2, PAM8610) is a catalogue row.

- Two node types, one per role. `Amplifier` is the I2S stage on the board's pins
  (MAX98357A, PCM5102A, UDA1334A); each option states its `output` (speaker or
  line level). `PowerAmplifier` is the analog stage (PAM8403, PAM8610, DX-0809).
- `src/state/audio/audioOutput.ts` resolves roles, not the first `Amplifier`.
  `powerAmplifierFeed` answers `dac`, `internalDac` or `speakerAmp`;
  `audioOutputMode` is I2S whenever an I2S stage exists. Validation refuses the
  internal-DAC feed (the pinned audio library does not drive the DAC under IDF 5).
- A DAC-fed power amplifier claims **no GPIO**; the manifest marks it complete with
  an empty pin list. It claims GPIO25/26 only when nothing else feeds it.
- A MAX98357A (speaker level) feeding a power amplifier is refused in the deploy
  gate and Graph Health as one structured issue. A DAC alone is deliberately not
  warned about: a DAC into powered speakers is a correct build, and a warning that
  fires on a correct graph teaches people to ignore the drawer. The two "add an
  Amplifier" messages name the chain.
- Volume follows the stage the board drives (`audioVolumeStage`), so a DAC-fed
  amplifier's own volume field is hidden.
- The 12 V boards get their own `+12V` net stub and callout line rather than the
  controller's 5 V rail. Their pad geometry is measured off their renders (per-pad
  points); a derived test holds every offered audio module to one measured point per
  catalogued pad.
- The Build Diagram captions the DAC line source and the connection table carries
  the DAC line-out row. It draws no physical wire, because the PCM5102A's line out
  is a 3.5 mm jack, not a pad.
- No save migration: a pre-1.0 `Amplifier` set to PAM8403 now resolves to the
  MAX98357A default.

**MAX98357A stereo pair** is one `Amplifier` option, `max98357a-stereo-pair`, not two
nodes: both boards share the three I2S lines and each board's channel is set by its
SD pin, so the one-amplifier-per-bench rule stands and no firmware changed. The
Build Diagram wires the controller to the left board; pad lookups ignore the
`L:`/`R:` prefix. `sharedPadsAcrossBoards` (`partCatalogue.ts`) derives the shared
lines (bus, supply, ground, never SD or GAIN) and the connection table carries one
bridging row per shared line. A pair feeding a power amplifier is refused like a
single MAX98357A.

Compile (2026-09-24): SD-player sketch (Music Player, SD card, PCM5102A on GPIO
15/16/17 feeding a DX-0809), ESP32-S3 DevKitC, arduino-cli 1.5.1, core 3.3.11, no
warnings: 1,071,439 B flash (81% of the 1.25 MB app partition), 42,696 B RAM, 11 m
49 s cold. The graph passes `findDeployBlockingErrors`, resolves the feed as `dac`
and emits I2S on the DAC's pins.

### Deliberately excluded

- **MAX9814 and MAX4466 analog electret modules.** Cheap and popular, but
  `fl::audio::Config` is a variant of `ConfigI2S | ConfigPdm` only; there is no ADC
  capture path in FastLED or this app. Supporting them is a capture-backend
  project (sample rate, DMA, noise floor), not a catalogue row. Listing them would
  be the misrepresentation `partOptions.ts` exists to prevent.
- **Standalone PDM microphones.** `CreateSpm1423Pdm` and `CreatePdm` exist, but PDM
  breakouts are rare and PDM pin availability is board-specific in a way
  `MIC_PIN_DEFAULTS_BY_FQBN` does not describe. Revisit if a board with an
  on-module PDM mic enters the supported set.

### Bench evidence required

Compile success and browser tests do not make a part supported. Each part needs its
own row in the support matrix with the board, FQBN, pins, toolchain version, and
what was heard or measured. The stereo VU work found two level-scale defects only
the bench could see.

- Per microphone: live FFT and beat response driving an LED output, compared with
  the INMP441 on the same fixture and source. Open: ICS-43434, Generic MEMS,
  SPH0645 (classic ESP32).
- Per amplifier: audible output at a stated supply voltage and current, plus
  confirmation that the DAC-to-amplifier chain does not inject LED switching noise
  into the audio ground. Open: DX-0809, PAM8610, and a MAX98357A pair that plays
  left and right separately.

Sourcing (indicative AliExpress single-unit prices, 2026-09-07): ICS-43434 USD 1-3,
MSM261S4030H0 about 1.50, SPH0645LM4H about 4, PAM8610 about 2, DX-0809 on hand.
