// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOP_PLANES, HOP_SIZE } from '../hopAssembler'

const processed: Float32Array[] = []

vi.mock('../fastledReactive', () => ({
  FastLedAudioAnalyzer: class {
    process(samples: Float32Array) {
      processed.push(Float32Array.from(samples))
      return { bass: 0, mids: 0, treble: 0, beat: false, beatConfidence: 0, bpm: 120 }
    }
  },
}))

type FakeNode = { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }
const fakeNode = (): FakeNode => ({ connect: vi.fn(), disconnect: vi.fn() })

function fakeContext(withWorklet: boolean) {
  const analyserReads = { count: 0 }
  const context = {
    destination: fakeNode(),
    sampleRate: 44100,
    createMediaElementSource: vi.fn(() => fakeNode()),
    createGain: vi.fn(() => ({ ...fakeNode(), gain: { value: 1 } })),
    createAnalyser: vi.fn(() => ({
      ...fakeNode(),
      fftSize: 0,
      smoothingTimeConstant: 0,
      getFloatTimeDomainData: () => { analyserReads.count++ },
    })),
    createChannelSplitter: vi.fn(() => fakeNode()),
    resume: vi.fn(() => Promise.resolve()),
    ...(withWorklet ? { audioWorklet: { addModule: vi.fn(() => Promise.resolve()) } } : {}),
  }
  return { context, analyserReads }
}

function playingElement(): HTMLAudioElement {
  const element = document.createElement('audio')
  Object.defineProperty(element, 'paused', { value: false })
  return element
}

const hopOf = (value: number) => new Float32Array(HOP_PLANES * HOP_SIZE).fill(value)

describe('decoder analysis from worklet hops', () => {
  let frames: FrameRequestCallback[]
  let workletNodes: Array<{ port: { onmessage: ((event: { data: unknown }) => void) | null }; disconnect: ReturnType<typeof vi.fn> }>

  beforeEach(() => {
    vi.resetModules()
    processed.length = 0
    frames = []
    workletNodes = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })
  afterEach(() => vi.unstubAllGlobals())

  function stubWorkletNode() {
    vi.stubGlobal('AudioWorkletNode', function AudioWorkletNode() {
      const node = { ...fakeNode(), port: { onmessage: null as ((event: { data: unknown }) => void) | null } }
      workletNodes.push(node)
      return node
    })
  }

  it('analyses every queued hop once, in order, whatever the frame rate', async () => {
    stubWorkletNode()
    const fake = fakeContext(true)
    vi.stubGlobal('AudioContext', function AudioContext() { return fake.context })
    const { DecoderAudioEngine } = await import('../decoderAudioEngine')
    const engine = DecoderAudioEngine.instance
    const element = playingElement()
    engine.attach(element)
    await vi.waitFor(() => expect(workletNodes.length).toBe(1))
    await Promise.resolve()

    // Five hops arrive before the single animation frame that follows them.
    for (const value of [1, 2, 3, 4, 5]) {
      workletNodes[0].port.onmessage?.({ data: { hop: hopOf(value), endFrame: value * HOP_SIZE } })
    }
    expect(processed.map(samples => samples[0])).toEqual([1, 2, 3, 4, 5])
    expect(processed.every(samples => samples.length === HOP_SIZE)).toBe(true)

    frames.shift()?.(0)
    expect(fake.analyserReads.count).toBe(0)
    engine.detach(element)
    expect(workletNodes[0].disconnect).toHaveBeenCalled()
    expect(workletNodes[0].port.onmessage).toBeNull()
  })

  it('samples the analysers once per frame where AudioWorklet is missing', async () => {
    const fake = fakeContext(false)
    vi.stubGlobal('AudioContext', function AudioContext() { return fake.context })
    const { DecoderAudioEngine } = await import('../decoderAudioEngine')
    const engine = DecoderAudioEngine.instance
    const element = playingElement()
    engine.attach(element)
    await Promise.resolve()

    frames.shift()?.(0)
    frames.shift()?.(0)
    expect(processed.length).toBe(2)
    expect(fake.analyserReads.count).toBe(2 * 3)
    engine.detach(element)
  })

  it('falls back when the worklet module fails to load', async () => {
    stubWorkletNode()
    const fake = fakeContext(true)
    fake.context.audioWorklet!.addModule.mockRejectedValue(new Error('blocked'))
    vi.stubGlobal('AudioContext', function AudioContext() { return fake.context })
    const { DecoderAudioEngine } = await import('../decoderAudioEngine')
    const engine = DecoderAudioEngine.instance
    const element = playingElement()
    engine.attach(element)
    await new Promise(resolve => setTimeout(resolve, 0))

    frames.shift()?.(0)
    expect(processed.length).toBe(1)
    expect(workletNodes.length).toBe(0)
    engine.detach(element)
  })
})
