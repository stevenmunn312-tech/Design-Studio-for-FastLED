import type { AudioData } from './audioEngine'
import { AnalysisDelay, analysisHoldMs } from './analysisDelay'
import { FastLedAudioAnalyzer } from './fastledReactive'
import { foldBeat, hopPlanes, type BeatFold } from './hopAssembler'
import { openHopTap, type HopTap } from './hopTap'
import {
  MIC_FFT_SIZE,
  MIC_SAMPLE_RATE,
  MIC_SPECTRUM_BARS,
} from './micAnalysis'
import { decodedLoudness, levelsFromSampleChannels, type StereoLevels } from './stereoLevels'

const silentSpectrum = () => Array(MIC_SPECTRUM_BARS).fill(0)

function silentDecoderAudio(): AudioData {
  return {
    active: false,
    nativeFastLed: true,
    bass: 0,
    mids: 0,
    treble: 0,
    beat: false,
    beatConfidence: 0,
    bpm: 120,
    spectrum: silentSpectrum(),
    detectorSpectrum: silentSpectrum(),
    previewSpectrum: silentSpectrum(),
    micActive: false,
    micBass: 0,
    micMids: 0,
    micTreble: 0,
    micSpectrum: silentSpectrum(),
    micDetectorSpectrum: silentSpectrum(),
    leftLevel: 0,
    rightLevel: 0,
    channelCount: 2,
    loudness: 0,
    vibe: undefined,
    structure: undefined,
    pitch: undefined,
    samples: undefined,
  }
}

/** Analyse the audio element used by the in-app music player. The media source
 * remains connected to the AudioContext destination when analysis is detached,
 * so changing the Audio node back to Microphone never mutes normal playback.
 *
 * Volume is applied after the analysis tap. A media element's own `volume`
 * scales the samples its source node hands to the graph, so with the volume
 * on the element the meters, the spectrum and every pattern that follows
 * Loudness tracked the volume slider: half volume, half the light. The
 * firmware analyses the decoder's stream before its volume
 * (`_decoderVolumeComp`), and the preview has to match. So an element this
 * engine has taken over plays at full level into the graph, and a gain node
 * between the source and the speakers carries the volume; see `setVolume`.
 *
 * Volume zero is the one level analysis does follow. A muted player is
 * silent, a board whose decoder is at volume 0 measures silence and its
 * lights rest, and lights that kept dancing to music nobody can hear would
 * be the surprise. So analysis is fed through a gate that is open at any
 * audible volume and closed at zero. */
const clampVolume = (volume: number): number => (Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1)

export class DecoderAudioEngine {
  private static singleton: DecoderAudioEngine | null = null

  static get instance(): DecoderAudioEngine {
    if (!DecoderAudioEngine.singleton) DecoderAudioEngine.singleton = new DecoderAudioEngine()
    return DecoderAudioEngine.singleton
  }

  private context: AudioContext | null = null
  private sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>()
  private audibleSources = new WeakSet<HTMLMediaElement>()
  private volumeGains = new WeakMap<HTMLMediaElement, GainNode>()
  private analysisGate: GainNode | null = null
  private element: HTMLMediaElement | null = null
  private source: MediaElementAudioSourceNode | null = null
  private analyser: AnalyserNode | null = null
  private splitter: ChannelSplitterNode | null = null
  private leftAnalyser: AnalyserNode | null = null
  private rightAnalyser: AnalyserNode | null = null
  private timeSamples: Float32Array | null = null
  private leftSamples: Float32Array | null = null
  private rightSamples: Float32Array | null = null
  private analyzer: FastLedAudioAnalyzer | null = null
  private listeners = new Set<(data: AudioData) => void>()
  private animationFrame = 0
  // Contiguous 512-sample hops from an AudioWorklet (hopTap.ts); until it
  // opens, or where it cannot, each animation frame samples the AnalyserNodes.
  private hopTap: HopTap | null = null
  private hopTapVersion = 0
  private pending: {
    result: ReturnType<FastLedAudioAnalyzer['process']>
    levels: StereoLevels
    fold: BeatFold
    spectrum: number[]
  } | null = null
  // Frames wait here until the device has played the sound they describe;
  // see analysisDelay.ts. Each frame owns its spectrum array because a held
  // frame must not watch the next frame overwrite it.
  private delay = new AnalysisDelay()

  subscribe(listener: (data: AudioData) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Call from the player's pointer/file gesture so browser autoplay policy
   * can resume the analysis context before the media element starts. */
  resume(): void {
    const resumed = this.context?.resume()
    if (resumed) void resumed.catch(() => {})
  }

  attach(element: HTMLMediaElement): void {
    if (this.element === element) {
      if (!element.paused && !element.ended) this.startSampling()
      return
    }
    this.detach()

    const context = this.context ?? new AudioContext({ sampleRate: MIC_SAMPLE_RATE })
    this.context = context
    let source = this.sources.get(element)
    if (!source) {
      source = context.createMediaElementSource(element)
      this.sources.set(element, source)
    }
    if (!this.audibleSources.has(element)) {
      // Speakers hear the source through the volume gain; analysis below taps
      // the source itself. The element's own volume moves onto the gain.
      const gain = context.createGain()
      gain.gain.value = clampVolume(element.volume)
      element.volume = 1
      source.connect(gain)
      gain.connect(context.destination)
      this.volumeGains.set(element, gain)
      this.audibleSources.add(element)
    }

    const analyser = context.createAnalyser()
    analyser.fftSize = MIC_FFT_SIZE
    analyser.smoothingTimeConstant = 0
    const splitter = context.createChannelSplitter(2)
    const leftAnalyser = context.createAnalyser()
    const rightAnalyser = context.createAnalyser()
    for (const channelAnalyser of [leftAnalyser, rightAnalyser]) {
      channelAnalyser.fftSize = MIC_FFT_SIZE
      channelAnalyser.smoothingTimeConstant = 0
    }

    const analysisGate = context.createGain()
    analysisGate.gain.value = (this.volumeGains.get(element)?.gain.value ?? 1) > 0 ? 1 : 0
    // A mono track feeds both channels. The splitter mixes discretely, so on
    // its own it would leave the right one silent.
    analysisGate.channelCount = 2
    analysisGate.channelCountMode = 'explicit'
    analysisGate.channelInterpretation = 'speakers'
    source.connect(analysisGate)
    analysisGate.connect(analyser)
    analysisGate.connect(splitter)
    splitter.connect(leftAnalyser, 0)
    splitter.connect(rightAnalyser, 1)

    this.element = element
    this.source = source
    this.analyser = analyser
    this.analysisGate = analysisGate
    this.splitter = splitter
    this.leftAnalyser = leftAnalyser
    this.rightAnalyser = rightAnalyser
    this.timeSamples = new Float32Array(MIC_FFT_SIZE)
    this.leftSamples = new Float32Array(MIC_FFT_SIZE)
    this.rightSamples = new Float32Array(MIC_FFT_SIZE)
    this.analyzer = new FastLedAudioAnalyzer(MIC_FFT_SIZE)
    element.addEventListener('play', this.startSampling)
    element.addEventListener('pause', this.stopSampling)
    element.addEventListener('ended', this.stopSampling)
    element.addEventListener('emptied', this.stopSampling)
    if (!element.paused && !element.ended) this.startSampling()
    else this.emit(silentDecoderAudio())
    void this.attachHopTap(++this.hopTapVersion, context, analysisGate)
  }

  private async attachHopTap(version: number, context: AudioContext, gate: GainNode): Promise<void> {
    const tap = await openHopTap(context, (planar, timeMs) => {
      if (version !== this.hopTapVersion || !this.analyzer) return
      const element = this.element
      if (!element || element.paused || element.ended) return
      const { mono, left, right } = hopPlanes(planar)
      this.analyse(mono, left, right, timeMs)
    })
    if (!tap) return
    if (version !== this.hopTapVersion || this.analysisGate !== gate) {
      tap.close()
      return
    }
    gate.connect(tap.input)
    this.hopTap = tap
  }

  /**
   * Set how loud `element` plays, without changing what analysis hears.
   *
   * Before this engine has taken the element over, its sound goes straight to
   * the speakers and its own `volume` is the only control there is. After,
   * the gain node carries it and the element stays at full level.
   */
  setVolume(element: HTMLMediaElement, volume: number): void {
    const gain = this.volumeGains.get(element)
    if (gain) {
      gain.gain.value = clampVolume(volume)
      if (element.volume !== 1) element.volume = 1
      // Silence is the one volume the lights follow; see the class comment.
      if (element === this.element && this.analysisGate) this.analysisGate.gain.value = gain.gain.value > 0 ? 1 : 0
    } else {
      element.volume = clampVolume(volume)
    }
  }

  detach(element?: HTMLMediaElement): void {
    if (element && this.element !== element) return
    const current = this.element
    if (current) {
      current.removeEventListener('play', this.startSampling)
      current.removeEventListener('pause', this.stopSampling)
      current.removeEventListener('ended', this.stopSampling)
      current.removeEventListener('emptied', this.stopSampling)
    }
    this.stopSampling()
    this.hopTapVersion++
    this.hopTap?.close()
    this.hopTap = null
    this.pending = null
    if (this.source && this.analysisGate) this.source.disconnect(this.analysisGate)
    this.analysisGate?.disconnect()
    this.splitter?.disconnect()
    this.analyser?.disconnect()
    this.leftAnalyser?.disconnect()
    this.rightAnalyser?.disconnect()
    this.element = null
    this.source = null
    this.analyser = null
    this.analysisGate = null
    this.splitter = null
    this.leftAnalyser = null
    this.rightAnalyser = null
    this.timeSamples = null
    this.leftSamples = null
    this.rightSamples = null
    this.analyzer = null
  }

  private startSampling = (): void => {
    if (this.animationFrame) return
    this.resume()
    this.animationFrame = requestAnimationFrame(this.sample)
  }

  private stopSampling = (): void => {
    if (this.animationFrame) cancelAnimationFrame(this.animationFrame)
    this.animationFrame = 0
    this.delay.clear()
    this.pending = null
    this.emit(silentDecoderAudio())
  }

  private sample = (): void => {
    this.animationFrame = 0
    const element = this.element
    if (!element || element.paused || element.ended) {
      this.stopSampling()
      return
    }
    if (!this.analyser || !this.leftAnalyser || !this.rightAnalyser
      || !this.timeSamples || !this.leftSamples || !this.rightSamples || !this.analyzer) return

    const now = performance.now()
    if (!this.hopTap) {
      this.analyser.getFloatTimeDomainData(this.timeSamples)
      this.leftAnalyser.getFloatTimeDomainData(this.leftSamples)
      this.rightAnalyser.getFloatTimeDomainData(this.rightSamples)
      this.analyse(this.timeSamples, this.leftSamples, this.rightSamples, now)
    }
    this.publish(now)
    const due = this.delay.takeDue(now, analysisHoldMs(this.context))
    if (due) this.emit(due)
    this.animationFrame = requestAnimationFrame(this.sample)
  }

  /** One analysis step over one block: the hop path calls it per worklet hop,
   *  the fallback once per animation frame. */
  private analyse(mono: Float32Array, left: Float32Array, right: Float32Array, now: number): void {
    if (!this.analyzer) return
    // Owned by the frame it ends up in: a held frame must not watch the next
    // one overwrite it, so each step gets a fresh array.
    const spectrum: number[] = new Array(MIC_SPECTRUM_BARS).fill(0)
    const result = this.analyzer.process(mono, this.context?.sampleRate ?? MIC_SAMPLE_RATE, now, 1, spectrum)
    const levels = levelsFromSampleChannels(left, right, 2, 1)
    this.pending = { result, levels, spectrum, fold: foldBeat(this.pending?.fold ?? null, result) }
  }

  private publish(now: number): void {
    const pending = this.pending
    if (pending) {
      this.pending = null
      const { result, levels, spectrum, fold } = pending
      this.delay.push(now, {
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
        // These aliases remain populated because recorded/group audio envelopes
        // predate named source kinds and still use the mic-prefixed fields.
        micActive: false,
        micBass: result.bass,
        micMids: result.mids,
        micTreble: result.treble,
        micSpectrum: spectrum,
        micDetectorSpectrum: spectrum,
        leftLevel: levels.left,
        rightLevel: levels.right,
        channelCount: levels.channelCount,
        loudness: decodedLoudness(levels.left, levels.right),
        vibe: result.vibe,
        structure: result.structure,
        pitch: result.pitch,
        samples: result.samples,
      })
    }
    const due = this.delay.takeDue(now, analysisHoldMs(this.context))
    if (due) this.emit(due)
  }

  private emit(data: AudioData): void {
    this.listeners.forEach((listener) => listener(data))
  }
}
