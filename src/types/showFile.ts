// ── Show file types ───────────────────────────────────────────────────────────
// A .show file is a sorted array of timed events that the ESP32 player
// executes in sync with audio playback.

import type { SpectrumTrack } from '../audio/spectrumTrack'
import type { DetectorTracks } from '../audio/detectorTrack'

export type ShowCommand =
  | 'SET_PATTERN'      // switch to a named pattern
  | 'SET_PALETTE'      // switch colour palette
  | 'SET_SPEED'        // animation speed multiplier (0-1 → slow-fast)
  | 'SET_BRIGHTNESS'   // global brightness (0-255)
  | 'SET_ENERGY'       // section energy 0-1 — drives the `energy` group-input role
  | 'BEAT_FLASH'       // instantaneous brightness spike + decay
  | 'PARTICLE_BURST'   // a burst of short-lived colored sparks overlaid on the frame
  | 'TRANSITION'       // crossfade/wipe/dissolve (+ extras from a wired TransitionPool) to next pattern
  | 'SET_PARAM'        // named float input, by index into ShowFile.params, optional rampMs

export interface ShowEvent {
  t: number            // timestamp in milliseconds from song start
  cmd: ShowCommand
  params: Record<string, number | string>
}

export interface ShowFile {
  version: 1 | 2
  songTitle: string
  durationMs: number
  bpm: number
  events: ShowEvent[]
  /**
   * Collection shows (version 2): the ordered group ids the show draws from,
   * parallel to `PatternCollection.patternIds`. A `SET_PATTERN` event then
   * carries `params.index` (a position in this array) instead of `params.name`,
   * and the player maps that index to its compiled `render_pN()` function.
   * Absent on enum shows (version 1), where `SET_PATTERN` uses `params.name`.
   */
  patternSet?: string[]
  /**
   * Baked per-frame audio envelope for music-sync shows: fixed-rate bass/mids/
   * treble levels (0–1) resampled from the song analysis. The player feeds these
   * into the `_audioBass`/`_audioMids`/`_audioTreble` globals each frame so a
   * pattern's FFTAnalyzer reacts in perfect sync with the track (deterministic,
   * no live mic). Absent when the analysis had no energy envelope.
   */
  audio?: AudioEnvelope
  /**
   * Named float inputs addressed by SET_PARAM's `params.index`. Omitted when
   * the show never names one, so the binary has no PARM trailer.
   */
  params?: string[]
  /**
   * Spans regeneration must keep. Omitted when nothing is locked. An edited
   * music entry whose show has no `locks` is the legacy whole-show freeze.
   */
  locks?: { startMs: number; endMs: number }[]
  /**
   * Section bands saved with the song after a move or a retype. Regeneration
   * reads these instead of the analysis when they are present.
   */
  sections?: SongSection[]
}

export interface AudioEnvelope {
  /**
   * The tagged `AENV` trailer version. 4 is the one baked now; 3 has the same
   * layout with its channel levels on the Loudness scale, from before the
   * meter's full scale moved, and is read through `envelopeChannelLevel`.
   */
  version: 3 | 4
  rateHz: number         // frames per second (e.g. 50)
  bass: number[]         // 0–1, one entry per frame
  mids: number[]         // 0–1
  treble: number[]       // 0–1
  leftLevel: number[]    // 0–1 short-window RMS, one entry per frame
  rightLevel: number[]   // 0–1; mirrors left for mono sources
  channelCount: 1 | 2
  /** Base64 of one SPECTRUM_TRACK_BINS-byte equalizer frame per envelope frame. */
  spectrum: string
  /**
   * Baked detector output, one record per envelope frame (layouts in
   * audio/detectorTrack). Each is optional and additive: a show baked before
   * the detectors existed has none, and its Vibe, Song Structure and Pitch
   * Detect nodes read inactive. The firmware reads them from the `ADET` trailer.
   */
  vibe?: string
  structure?: string
  pitch?: string
}

// ── Song analysis output from musicAnalyzer ───────────────────────────────────

export interface BeatInfo {
  timestamps: number[]   // ms of each detected beat
  bpm: number
  confidence: number     // 0-1
}

export interface EnergyPoint {
  t: number              // ms
  bass: number           // 0-1
  mids: number           // 0-1
  treble: number         // 0-1
  overall: number        // 0-1
}

/** Lightweight channel envelope retained beside the mono musical analysis.
 * It is deliberately not a second FFT path. */
export interface StereoLevelPoint {
  t: number
  left: number
  right: number
}

export interface SongSection {
  startMs: number
  endMs: number
  type: 'intro' | 'verse' | 'buildup' | 'drop' | 'chorus' | 'bridge' | 'outro'
  energy: number         // 0-1, average energy of the section
}

export interface SongAnalysis {
  title: string
  durationMs: number
  beats: BeatInfo
  energy: EnergyPoint[]  // sampled every ~100ms
  /** FastLED equalizer bins over the whole song (see audio/spectrumTrack). */
  spectrum: SpectrumTrack
  /** Vibe, Song Structure and Pitch Detect run over the whole song at the
   * live chunk cadence and sampled per envelope frame (audio/detectorTrack).
   * Absent on analyses from before the detectors were baked. */
  detectors?: DetectorTracks
  channelLevels: StereoLevelPoint[]
  /** The RMS that `channelLevels` reads 1 at (`VU_RMS_REFERENCE` when it was
   *  measured). Absent on analyses whose levels are on the Loudness scale. */
  channelLevelReference?: number
  channelCount: 1 | 2
  sections: SongSection[]
  mood: {
    energy: number       // 0-1 (calm → energetic)
    valence: number      // 0-1 (dark → bright)
    key: string          // e.g. "C major", "A minor"
  }
}

/** What song analysis produces from mono samples; the per-channel
 * levels come from decoding and are added by `analyzeSong`. */
export type SongAnalysisCore = Omit<SongAnalysis, 'channelLevels' | 'channelLevelReference' | 'channelCount'>
