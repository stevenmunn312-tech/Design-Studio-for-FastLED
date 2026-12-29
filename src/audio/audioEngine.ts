import { FastLedAudioAnalyzer } from './fastledReactive'
import {
  MIC_DEFAULTS,
  MIC_FFT_SIZE,
  MIC_MAX_GAIN,
  MIC_MAX_NOISE_GATE,
  MIC_SAMPLE_RATE,
  MIC_SPECTRUM_BARS,
} from './micAnalysis'
import { foldBeat, hopPlanes, type BeatFold } from './hopAssembler'
import { openHopTap, type HopTap } from './hopTap'
import { levelsFromSampleChannels, type StereoLevels } from './stereoLevels'
import type { PitchSignal, SongStructureSignal, VibeSignal } from '../state/evaluator/types'

const FFT_SIZE = MIC_FFT_SIZE
export const NUM_SPECTRUM_BARS = MIC_SPECTRUM_BARS

// Ask the browser for the physical microphone signal without conferencing DSP.
// In particular, Chrome's echo canceller can recognize audio played by this
// tab and remove it from the mic while leaving audio from an external player
// comparatively untouched. That makes identical speaker playback produce very
// different FFT balances. The FastLED analysis pipeline owns conditioning and
// normalization itself, and firmware receives a raw INMP441 signal, so browser
// processing belongs off.
export const MIC_CAPTURE_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: { ideal: 2 },
}

export interface AudioData {
  active: boolean
  nativeFastLed: boolean
  bass: number
  mids: number
  treble: number
  beat: boolean
  /** FastLED's confidence for this frame's beat, 0–1 (0 without one). */
  beatConfidence: number
  bpm: number
  spectrum: number[]  // logarithmically spaced values, low → high
  detectorSpectrum: number[]
  previewSpectrum: number[]
  micActive: boolean
  micBass: number
  micMids: number
  micTreble: number
  micSpectrum: number[]
  micDetectorSpectrum: number[]
  leftLevel: number
  rightLevel: number
  channelCount: 1 | 2
  /** Audio Features' Loudness when the source states its own; see
   *  `audioLoudness` in audio/stereoLevels.ts. Capture leaves it out. */
  loudness?: number
  /** Absent while stopped: readers treat a missing field as inactive. */
  vibe?: VibeSignal
  structure?: SongStructureSignal
  pitch?: PitchSignal
  samples?: readonly number[]
}

// Mirrors FastLED Processor::setGain and the SignalConditioner noise gate.
// Adaptive band normalization and beat detection are owned by the FastLED
// pipeline.
export interface MicConfig {
  gain: number
  noiseGate: number
}

export class AudioEngine {
  private static _instance: AudioEngine | null = null
  static get instance() {
    if (!AudioEngine._instance) AudioEngine._instance = new AudioEngine()
    return AudioEngine._instance
  }

  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private micSource: AudioNode | null = null
  private channelSplitter: ChannelSplitterNode | null = null
  private leftAnalyser: AnalyserNode | null = null
  private rightAnalyser: AnalyserNode | null = null
  private stream: MediaStream | null = null
  private timeBuf: Float32Array | null = null
  private leftTimeBuf: Float32Array | null = null
  private rightTimeBuf: Float32Array | null = null
  private inputChannelCount: 1 | 2 = 1
  private analyzer: FastLedAudioAnalyzer | null = null
  private listeners = new Set<(data: AudioData) => void>()
  private rafId = 0
  private lifecycleVersion = 0
  // Contiguous 512-sample hops from an AudioWorklet (hopTap.ts). While it is
  // open every hop is analysed as it arrives and the animation frame only
  // publishes; before it opens, or where it cannot, the frame samples the
  // AnalyserNodes itself.
  private hopTap: HopTap | null = null
  private pending: {
    result: ReturnType<FastLedAudioAnalyzer['process']>
    levels: StereoLevels
    fold: BeatFold
  } | null = null
  private workSpectrum: number[] = []
  // Per-frame spectrum output buffers, alternating: consumers (the audio store
  // and its subscribers) dedupe on array identity, so each frame must publish
  // a *different* array object — flipping between two reused buffers gives
  // that without allocating fresh arrays per animation frame.
  private specBufs: [number[], number[]] = [[], []]
  private specFlip = 0
  private micConfig: MicConfig = {
    ...MIC_DEFAULTS,
  }

  active = false

  configureMic(config: Partial<MicConfig>): void {
    this.micConfig = {
      gain: Number.isFinite(config.gain ?? NaN) ? Math.max(0, Math.min(MIC_MAX_GAIN, Number(config.gain))) : this.micConfig.gain,
      noiseGate: Number.isFinite(config.noiseGate ?? NaN)
        ? Math.max(0, Math.min(MIC_MAX_NOISE_GATE, Math.round(Number(config.noiseGate))))
        : this.micConfig.noiseGate,
    }
  }

  async start(): Promise<void> {
    if (this.active) return
    this.stop()
    const version = ++this.lifecycleVersion
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: MIC_CAPTURE_CONSTRAINTS,
      video: false,
    })
    if (version !== this.lifecycleVersion) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    this.stream = stream
    if (!this.ctx || this.ctx.state === 'closed') this.ctx = new AudioContext({ sampleRate: MIC_SAMPLE_RATE })
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = FFT_SIZE
    // Use AnalyserNode only as a time-domain sampler. The FastLED-ported
    // analyzer owns windowing, FFT, and magnitude scaling so preview and
    // firmware share the same transform.
    this.analyser.smoothingTimeConstant = 0
    this.micSource = this.ctx.createMediaStreamSource(this.stream)
    this.micSource.connect(this.analyser)
    this.channelSplitter = this.ctx.createChannelSplitter(2)
    this.leftAnalyser = this.ctx.createAnalyser()
    this.rightAnalyser = this.ctx.createAnalyser()
    for (const channelAnalyser of [this.leftAnalyser, this.rightAnalyser]) {
      channelAnalyser.fftSize = FFT_SIZE
      channelAnalyser.smoothingTimeConstant = 0
    }
    this.micSource.connect(this.channelSplitter)
    this.channelSplitter.connect(this.leftAnalyser, 0)
    this.channelSplitter.connect(this.rightAnalyser, 1)
    this.timeBuf = new Float32Array(FFT_SIZE)
    this.leftTimeBuf = new Float32Array(FFT_SIZE)
    this.rightTimeBuf = new Float32Array(FFT_SIZE)
    const reportedChannels = this.stream.getAudioTracks()[0]?.getSettings().channelCount
    this.inputChannelCount = reportedChannels != null && reportedChannels >= 2 ? 2 : 1
    this.analyzer = new FastLedAudioAnalyzer(FFT_SIZE)
    this.active = true
    await this.ctx.resume()
    if (version !== this.lifecycleVersion) return
    this.tick()
    void this.attachHopTap(version)
  }

  private async attachHopTap(version: number): Promise<void> {
    const tap = await openHopTap(this.ctx, (planar, timeMs) => {
      if (version !== this.lifecycleVersion || !this.analyzer) return
      const { mono, left, right } = hopPlanes(planar)
      // The hop's own time: queued hops handled back to back keep their spacing.
      this.analyse(mono, left, right, timeMs)
    })
    if (!tap) return
    if (version !== this.lifecycleVersion || !this.micSource) {
      tap.close()
      return
    }
    this.micSource.connect(tap.input)
    this.hopTap = tap
  }

  stop(): void {
    this.lifecycleVersion++
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.hopTap?.close()
    this.hopTap = null
    this.pending = null
    this.micSource?.disconnect()
    this.analyser?.disconnect()
    this.channelSplitter?.disconnect()
    this.leftAnalyser?.disconnect()
    this.rightAnalyser?.disconnect()
    this.stream?.getTracks().forEach(t => t.stop())
    this.analyser = null
    this.micSource = null
    this.channelSplitter = null
    this.leftAnalyser = null
    this.rightAnalyser = null
    this.stream = null
    this.timeBuf = null
    this.leftTimeBuf = null
    this.rightTimeBuf = null
    this.inputChannelCount = 1
    this.analyzer = null
    this.active = false
    this.ctx?.close()
    this.ctx = null
    this.emit({
      active: false,
      nativeFastLed: false,
      bass: 0,
      mids: 0,
      treble: 0,
      beat: false,
      beatConfidence: 0,
      bpm: 120,
      spectrum: Array(NUM_SPECTRUM_BARS).fill(0),
      detectorSpectrum: Array(NUM_SPECTRUM_BARS).fill(0),
      previewSpectrum: Array(NUM_SPECTRUM_BARS).fill(0),
      micActive: false,
      micBass: 0,
      micMids: 0,
      micTreble: 0,
      micSpectrum: Array(NUM_SPECTRUM_BARS).fill(0),
      micDetectorSpectrum: Array(NUM_SPECTRUM_BARS).fill(0),
      leftLevel: 0,
      rightLevel: 0,
      channelCount: 1,
    })
  }

  subscribe(cb: (data: AudioData) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private tick = () => {
    this.rafId = requestAnimationFrame(this.tick)
    if (!this.analyser || !this.timeBuf || !this.analyzer
      || !this.leftAnalyser || !this.rightAnalyser || !this.leftTimeBuf || !this.rightTimeBuf) {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
      return
    }
    if (!this.hopTap) {
      this.analyser.getFloatTimeDomainData(this.timeBuf)
      this.leftAnalyser.getFloatTimeDomainData(this.leftTimeBuf)
      this.rightAnalyser.getFloatTimeDomainData(this.rightTimeBuf)
      this.analyse(this.timeBuf, this.leftTimeBuf, this.rightTimeBuf, performance.now())
    }
    this.publish()
  }

  /** One analysis step over one block: the hop path calls it per worklet hop,
   *  the fallback once per animation frame. */
  private analyse(mono: Float32Array, left: Float32Array, right: Float32Array, now: number): void {
    if (!this.analyzer) return
    const sampleRate = this.ctx?.sampleRate ?? MIC_SAMPLE_RATE
    const work = this.workSpectrum
    work.length = NUM_SPECTRUM_BARS
    const result = this.analyzer.process(mono, sampleRate, now, this.micConfig.gain, work, this.micConfig.noiseGate)
    const levels = levelsFromSampleChannels(left, right, this.inputChannelCount, this.micConfig.gain)
    this.pending = { result, levels, fold: foldBeat(this.pending?.fold ?? null, result) }
  }

  private publish(): void {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    const { result, levels: channelLevels, fold } = pending
    this.specFlip = 1 - this.specFlip
    const spectrum = this.specBufs[this.specFlip]
    spectrum.length = NUM_SPECTRUM_BARS
    for (let i = 0; i < NUM_SPECTRUM_BARS; i++) spectrum[i] = this.workSpectrum[i] ?? 0

    this.emit({
      active: true,
      nativeFastLed: true,
      bass: result.bass,
      mids: result.mids,
      treble: result.treble,
      beat: fold.beat,
      beatConfidence: fold.beatConfidence,
      bpm: result.bpm,
      spectrum,
      detectorSpectrum: spectrum,
      previewSpectrum: spectrum,
      micActive: true,
      micBass: result.bass,
      micMids: result.mids,
      micTreble: result.treble,
      micSpectrum: spectrum,
      micDetectorSpectrum: spectrum,
      leftLevel: channelLevels.left,
      rightLevel: channelLevels.right,
      channelCount: channelLevels.channelCount,
      vibe: result.vibe,
      structure: result.structure,
      pitch: result.pitch,
      samples: result.samples,
    })
  }

  private emit(data: AudioData) {
    this.listeners.forEach(cb => cb(data))
  }
}
