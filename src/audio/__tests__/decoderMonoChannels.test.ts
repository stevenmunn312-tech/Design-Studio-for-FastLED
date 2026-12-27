// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A mono track with no AudioWorklet, over a small model of Web Audio's channel
 * rules: a node in `explicit` mode mixes its input to `channelCount`, and a
 * ChannelSplitter mixes discretely, so a channel it was not given is silent.
 */

vi.mock('../fastledReactive', () => ({
  FastLedAudioAnalyzer: class {
    process() { return { bass: 0, mids: 0, treble: 0, beat: false, beatConfidence: 0, bpm: 120 } }
  },
}))

type Signal = number[]
class FakeNode {
  inputs: { from: FakeNode; output: number }[] = []
  channelCount = 2
  channelCountMode = 'max'
  channelInterpretation = 'speakers'
  gain = { value: 1 }
  fftSize = 0
  smoothingTimeConstant = 0
  constructor(private readonly kind: 'source' | 'gain' | 'analyser' | 'splitter') {}
  connect(to: FakeNode, output = 0) { to.inputs.push({ from: this, output }) }
  disconnect() {}
  signal(output: number): Signal {
    if (this.kind === 'source') return [0.5]
    const input = this.inputs[0]
    const heard = input ? input.from.signal(input.output) : [0]
    if (this.kind === 'splitter') return [heard[output] ?? 0]
    if (this.channelCountMode === 'explicit' && this.channelCount === 2 && heard.length === 1) {
      return this.channelInterpretation === 'speakers' ? [heard[0], heard[0]] : [heard[0], 0]
    }
    return heard
  }
  getFloatTimeDomainData(out: Float32Array) {
    const heard = this.signal(0)
    out.fill(heard.reduce((sum, sample) => sum + sample, 0) / heard.length)
  }
}

describe('decoded mono track without AudioWorklet', () => {
  let frames: FrameRequestCallback[]
  beforeEach(() => {
    vi.resetModules()
    frames = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal('AudioContext', function AudioContext() {
      return {
        destination: new FakeNode('gain'),
        sampleRate: 44100,
        createMediaElementSource: () => new FakeNode('source'),
        createGain: () => new FakeNode('gain'),
        createAnalyser: () => new FakeNode('analyser'),
        createChannelSplitter: () => new FakeNode('splitter'),
        resume: () => Promise.resolve(),
      }
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads equal levels on both channels', async () => {
    const { DecoderAudioEngine } = await import('../decoderAudioEngine')
    const engine = DecoderAudioEngine.instance
    const levels: [number, number][] = []
    engine.subscribe((data) => { if (data.active) levels.push([data.leftLevel!, data.rightLevel!]) })
    const element = document.createElement('audio')
    Object.defineProperty(element, 'paused', { value: false })
    engine.attach(element)
    for (let i = 0; i < 3; i++) frames.shift()?.(0)
    const [left, right] = levels.at(-1)!
    expect(left).toBeGreaterThan(0)
    expect(right).toBe(left)
    engine.detach(element)
  })
})
