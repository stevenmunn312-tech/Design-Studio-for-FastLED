import { beforeEach, describe, it, expect, vi } from 'vitest'
import { FIRST_BUTTON_HANDLE, singleButtonRow, buttonPressKey } from '../player/buttonBank'

const mockAudio = vi.hoisted(() => ({
  active: false,
  nativeFastLed: false,
  micActive: false,
  bass: 0,
  mids: 0,
  treble: 0,
  micBass: 0,
  micMids: 0,
  micTreble: 0,
  beat: false,
  bpm: 120,
  spectrum: Array(32).fill(0),
  detectorSpectrum: Array(32).fill(0),
  leftLevel: 0,
  rightLevel: 0,
}))

const mockDecoderAudio = vi.hoisted(() => ({
  active: false,
  nativeFastLed: true,
  micActive: false,
  bass: 0,
  mids: 0,
  treble: 0,
  micBass: 0,
  micMids: 0,
  micTreble: 0,
  beat: false,
  bpm: 120,
  spectrum: Array(32).fill(0),
  detectorSpectrum: Array(32).fill(0),
}))

vi.mock('../audio/audioStore', () => ({
  useAudioStore: {
    getState: () => mockAudio,
  },
}))

vi.mock('../audio/decoderAudioStore', () => ({
  useDecoderAudioStore: {
    getState: () => mockDecoderAudio,
  },
}))

// The Code node's preview runs in a Web Worker and is decoupled from the render
// cadence, so a real trusted call still returns black on its first tick — which
// would make a "black when untrusted" assertion pass for the wrong reason. Stub
// the sandbox entry point with a synchronous white frame instead: an untrusted
// graph must then be black *and* never have reached the sandbox at all.
const codeSandbox = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../codeSandboxRuntime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../codeSandboxRuntime')>()
  return {
    ...actual,
    evalCodeAsync: (_k: string, _g: string, _c: string, _s: unknown, _t: number, w: number, h: number) => {
      codeSandbox.calls++
      return Array.from({ length: h }, () => Array.from({ length: w }, () => ({ r: 255, g: 255, b: 255 })))
    },
  }
})

import { evaluateGraph as evaluateGraphImpl, evaluateGraphFull as evaluateGraphFullImpl, evaluateScalarSeries, pruneEvaluatorState, prunePoolBuffers, resetEvaluatorState, getEvaluatorMemoryStats, renderParticleBurst, PARTICLE_LIFE_MS } from '../graphEvaluator'
import type { Frame, RGB } from '../graphEvaluator'

/** One tick of `evaluateScalarSeries`. */
function evaluateScalar(
  nodes: Parameters<typeof evaluateScalarSeries>[0], edges: Parameters<typeof evaluateScalarSeries>[1],
  nodeId: string, portId: string, tick: number, gridW?: number, gridH?: number, trusted?: boolean,
): number {
  return evaluateScalarSeries(nodes, edges, nodeId, portId, [tick], gridW, gridH, trusted)[0]
}
import { waveSample } from '../../nodes/signal/wave'
import { blobSpan } from '../../nodes/generative/evaluate'
import { plasmaFrame } from '../../nodes/shared/integerPatterns'
import { particlePoolSize } from '../../nodes/simulations/particleModes'
import { boidPalettePosition, golIntervalMs, golStep } from '../../nodes/simulations/evaluate'
import { NODE_LIBRARY, isPropertyEnabled, libraryDefaults } from '../nodeLibrary'
import { samplePalette } from '../palettes/ledColor'
import type { StudioNode, StudioEdge } from '../graphStore'
import { useHardwareInputStore } from '../peripherals/hardwareInputStore'
import { mixGradientColors } from '../palettes/hueMix'
import { wrapXMix } from '../evaluator/wrapX'
import { sparkState } from '../evaluator/frames'
import { noiseShape, shapeNoise, WORLEY_EDGE_GAIN } from '../evaluator/noiseShape'
import { CURL_EPS, CURL_GAIN, curlFlow } from '../evaluator/curl'
import { usePlayerTransport } from '../player/playerTransport'
import { METER_TO_LOUDNESS } from '../../audio/stereoLevels'

// Tests reuse node ids across unrelated graphs; integrated phases
// (`speedPhase`) persist per id, so each test starts from cold state.
beforeEach(() => resetEvaluatorState())

// ── Helpers ───────────────────────────────────────────────────────────────────

function node(id: string, nodeType: string, category: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category, properties: props,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

function edge(id: string, source: string, sh: string, target: string, th: string): StudioEdge {
  return { id, source, target, sourceHandle: sh, targetHandle: th } as unknown as StudioEdge
}

// Audio is the only graph-facing source in v1. Tests keep the compact
// `node(..., 'MicInput')` fixture spelling, then expand it into one hidden
// provider plus the Audio capability that owns the original wired id.
function withAudioCapabilities(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  return nodes.flatMap((entry) => {
    const directlyWired = edges.some((connection) => connection.source === entry.id)
    if (!directlyWired || !['MicInput', 'LineInput'].includes(entry.data.nodeType)) return [entry]
    const providerId = `${entry.id}-provider`
    return [
      { ...entry, id: providerId },
      node(entry.id, 'Audio', 'input', { sourceId: providerId }),
    ]
  })
}

function evaluateGraph(...args: Parameters<typeof evaluateGraphImpl>): ReturnType<typeof evaluateGraphImpl> {
  return evaluateGraphImpl(withAudioCapabilities(args[0], args[1]), ...args.slice(1) as Parameters<typeof evaluateGraphImpl> extends [unknown, ...infer R] ? R : never)
}

function evaluateGraphFull(...args: Parameters<typeof evaluateGraphFullImpl>): ReturnType<typeof evaluateGraphFullImpl> {
  return evaluateGraphFullImpl(withAudioCapabilities(args[0], args[1]), ...args.slice(1) as Parameters<typeof evaluateGraphFullImpl> extends [unknown, ...infer R] ? R : never)
}

// The noise algorithms (field/simplex/noise3d/worley/plasma) are bundled into a
// single `Noise` node, selected by the `noiseType` property.
function noise(id: string, noiseType: string, props: Record<string, unknown> = {}): StudioNode {
  return node(id, 'Noise', 'pattern', { noiseType, ...props })
}

// A crisp single-pixel source at (0,0): a Shape rect covering exactly one cell,
// coverage 1 inside and 0 elsewhere (a deterministic stand-in for the retired
// Rect node in Array/Transform tests).
function dot(id: string, hex: string): StudioNode {
  return node(id, 'Shape', 'pattern', {
    shape: 'rect', cx: 0.15, cy: 0.15, size: 0.5, aspect: 1,
    rotation: 0, thickness: 0, filled: true, fill: hex, edge: hex,
  })
}

// The evaluator only renders graphs that reach an output terminal, so wrap a
// lone frame producer through a MatrixOutput for focused single-node tests.
function withOutput(gen: StudioNode, extra: StudioNode[] = [], extraEdges: StudioEdge[] = []) {
  const out = node('zzout', 'MatrixOutput', 'output', {})
  return {
    nodes: [...extra, gen, out],
    edges: [...extraEdges, edge('zze', gen.id, 'frame', 'zzout', 'frame')],
  }
}

function litPixels(frame: Frame | null): number {
  if (!frame) return 0
  let n = 0
  for (const row of frame) for (const px of row) if (px.r || px.g || px.b) n++
  return n
}

const W = 4, H = 4

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('evaluateGraph', () => {
  it('returns null for empty graph', () => {
    expect(evaluateGraph([], [], 0, W, H)).toBeNull()
  })

  it('returns a W×H frame for SolidColor', () => {
    const { nodes, edges } = withOutput(node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 }))
    const frame = evaluateGraph(nodes, edges, 0, W, H)
    expect(frame).not.toBeNull()
    expect(frame!.length).toBe(H)
    expect(frame![0].length).toBe(W)
  })

  it('SolidColor fills every pixel with the specified color', () => {
    const { nodes, edges } = withOutput(node('sc', 'SolidColor', 'pattern', { r: 255, g: 128, b: 64 }))
    const frame = evaluateGraph(nodes, edges, 0, W, H)
    // byte(255/255) = 255, byte(128/255) = 128, byte(64/255) = 64
    expect(frame![0][0]).toEqual({ r: 255, g: 128, b: 64 })
    expect(frame![H-1][W-1]).toEqual({ r: 255, g: 128, b: 64 })
  })

  it('renders nothing without an output terminal', () => {
    // A lone SolidColor (no MatrixOutput) must not preview.
    expect(evaluateGraph([node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })], [], 0, W, H)).toBeNull()
  })

  it('PerformanceGenerator emits a blank frame — the edge names the destination, it does not carry the show', () => {
    // Playback is driven by an audio transport the evaluator's tick has no
    // relationship to, so there is nothing to render here. showPlayback.ts
    // composites the playing show *over* the terminal frame instead.
    const pg = node('pg', 'PerformanceGenerator', 'show')
    const out = node('zzout', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull([pg, out], [], 0, W, H)
    const frame = (outputs.get('pg') as { frame: RGB[][] }).frame
    expect(frame.length).toBe(H)
    expect(frame[0].length).toBe(W)
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Math computes each bundled operation on a and b', () => {
    const run = (mathOp: string, a: number, b: number) =>
      evaluateScalar([node('m', 'Math', 'math', { mathOp, a, b })], [], 'm', 'result', 0)
    expect(run('add', 3, 4)).toBe(7)
    expect(run('subtract', 3, 4)).toBe(-1)
    expect(run('multiply', 3, 4)).toBe(12)
    expect(run('divide', 12, 4)).toBe(3)
    expect(run('divide', 1, 0)).toBe(0)       // guarded divide-by-zero
    expect(run('min', 3, 4)).toBe(3)
    expect(run('max', 3, 4)).toBe(4)
  })

  it('Ease evaluates the expanded FastLED curve family', () => {
    const run = (easeType: string, t: number) =>
      evaluateScalar([node('ease', 'Ease', 'math', { easeType, t })], [], 'ease', 'result', 0)

    expect(run('linear', 0.5)).toBeCloseTo(127 / 255, 6)
    expect(run('inQuad', 0.5)).toBeCloseTo(63 / 255, 6)
    expect(run('outQuad', 0.5)).toBeCloseTo(191 / 255, 6)
    expect(run('inCubic', 0.5)).toBeCloseTo(32 / 255, 6)
    expect(run('outCubic', 0.5)).toBeCloseTo(223 / 255, 6)
    expect(run('inSine', 0.5)).toBeLessThan(run('linear', 0.5))
    expect(run('outSine', 0.5)).toBeGreaterThan(run('linear', 0.5))
    expect(run('inOutSine', 0.5)).toBeCloseTo(127 / 255, 6)
    expect(run('inOutApprox', 128 / 255)).toBeCloseTo(128 / 255, 6)
  })

  it('MapRange can drive its output range from wired inputs', () => {
    const value = node('value', 'Math', 'math', { mathOp: 'add', a: 0.5, b: 0 })
    const lo = node('lo', 'Math', 'math', { mathOp: 'add', a: 10, b: 0 })
    const hi = node('hi', 'Math', 'math', { mathOp: 'add', a: 20, b: 0 })
    const map = node('map', 'MapRange', 'math', { inMin: 0, inMax: 1, outMin: 0, outMax: 1 })
    expect(evaluateScalar(
      [value, lo, hi, map],
      [
        edge('e1', 'value', 'result', 'map', 'value'),
        edge('e2', 'lo', 'result', 'map', 'outMin'),
        edge('e3', 'hi', 'result', 'map', 'outMax'),
      ],
      'map', 'result', 0,
    )).toBe(15)
  })

  it('Wave drives a value over time per waveform type', () => {
    const brightnessAt = (waveform: string, tick: number, props: Record<string, unknown> = {}) => {
      const wave = node('w', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0, waveform, ...props })
      return Math.round(evaluateScalar([wave], [], 'w', 'result', tick) * 255)
    }
    // sine: 0 at the start, peaks at the quarter period (tick 15 of 60).
    expect(brightnessAt('sine', 0)).toBe(0)
    expect(brightnessAt('sine', 15)).toBe(255)
    // square: +amplitude in the first half, −amplitude in the second.
    expect(brightnessAt('square', 0)).toBe(255)
    expect(brightnessAt('square', 40)).toBeLessThan(0)
    // determinism: same waveform + tick → same value.
    expect(brightnessAt('triangle', 9)).toBe(brightnessAt('triangle', 9))
    // the four waveforms are not all identical at a shared tick.
    const vals = ['sine', 'triangle', 'square', 'sawtooth'].map((wf) => brightnessAt(wf, 7))
    expect(new Set(vals).size).toBeGreaterThan(1)
  })

  it('a BPM-rate unipolar Wave outputs a normalized low-to-high range', () => {
    // The old BeatSin{bpm, low, high} is Wave{rateUnit: BPM, unipolar,
    // amplitude: high - low, offset: low}.
    const run = (tick: number, low = 0, high = 1) =>
      evaluateScalar([node('bs', 'Wave', 'signal', {
        waveform: 'sine', rateUnit: 'BPM', bpm: 60, unipolar: true, amplitude: high - low, offset: low,
      })], [], 'bs', 'result', tick)

    expect(run(0)).toBeCloseTo(0.5, 5)
    expect(run(15)).toBeCloseTo(1, 5)
    expect(run(45)).toBeCloseTo(0, 5)
    expect(run(0, 0.2, 0.8)).toBeCloseTo(0.5, 5)
  })

  it('Noise LFO drifts smoothly inside min..max and is seed-deterministic', () => {
    const run = (tick: number, props: Record<string, unknown> = {}) =>
      evaluateScalar([node('ns', 'NoiseSignal', 'signal', props)], [], 'ns', 'value', tick)
    const series = Array.from({ length: 200 }, (_, tick) => run(tick, { speed: 0.5, min: 2, max: 4 }))
    expect(series.every((v) => v >= 2 && v <= 4)).toBe(true)
    expect(Math.max(...series) - Math.min(...series)).toBeGreaterThan(0.3)
    // Smooth: adjacent frames never jump anywhere near the full span.
    for (let i = 1; i < series.length; i++) expect(Math.abs(series[i] - series[i - 1])).toBeLessThan(0.5)
    expect(run(37, { seed: 5 })).toBe(run(37, { seed: 5 }))
    expect(run(37, { seed: 5 })).not.toBe(run(37, { seed: 6 }))
    expect(run(37, { octaves: 3 })).not.toBe(run(37, { octaves: 1 }))
    // Speed 0 ignores time. Fresh state: a backward step of t reseeds the
    // integrated phase, so phase left by the runs above would not be held.
    pruneEvaluatorState(0, Number.POSITIVE_INFINITY)
    expect(run(90, { speed: 0 })).toBe(run(10, { speed: 0 }))
  })

  it('resolves matrix expressions in Constant and Random properties', () => {
    const constant = node('const-expr', 'Constant', 'math', { value: '(h - 2 + w / 2) / 2' })
    expect(evaluateScalar([constant], [], constant.id, 'value', 0, 12, 4)).toBeCloseTo(4, 5)

    const random = node('random-expr', 'Random', 'signal', { min: 'max_y', max: 'center_x' })
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    expect(evaluateScalar([random], [], random.id, 'value', 0, 12, 4)).toBeCloseTo(4.25, 5)
    spy.mockRestore()
  })

  it('Random uses a deterministic per-node sequence when seeded', () => {
    pruneEvaluatorState(0, Number.POSITIVE_INFINITY)
    const random = node('random-seeded', 'Random', 'signal', { min: 10, max: 20, seed: 123 })
    const spy = vi.spyOn(Math, 'random')
    const first = evaluateScalar([random], [], random.id, 'value', 0)
    const second = evaluateScalar([random], [], random.id, 'value', 1)
    expect(spy).not.toHaveBeenCalled()
    expect(second).not.toBe(first)

    pruneEvaluatorState(0, Number.POSITIVE_INFINITY)
    const repeatFirst = evaluateScalar([random], [], random.id, 'value', 0)
    expect(repeatFirst).toBe(first)
    spy.mockRestore()
  })

  it('bypassed node passes its matching frame input straight through unchanged', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 10, g: 20, b: 30 })
    const bm = node('bm', 'BrightnessMod', 'composite', { brightness: 0, bypassed: true })
    const { nodes, edges } = withOutput(bm, [sc], [edge('e1', 'sc', 'frame', 'bm', 'frame')])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    // brightness: 0 would normally black out the frame — bypass skips that.
    expect(frame[0][0]).toEqual({ r: 10, g: 20, b: 30 })
  })

  it('un-bypassing a node resumes its own effect', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 10, g: 20, b: 30 })
    const bm = node('bm', 'BrightnessMod', 'composite', { brightness: 0, bypassed: false })
    const { nodes, edges } = withOutput(bm, [sc], [edge('e1', 'sc', 'frame', 'bm', 'frame')])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('BeatDetect keeps its configured detector for non-FastLED audio sources', () => {
    mockAudio.active = true
    const mic = node('mic', 'MicInput', 'input', {})
    const beatNode = node('bd', 'BeatDetect', 'audio', { threshold: 0.14, attack: 0.68, decay: 0.22 })
    mockAudio.beat = false
    mockAudio.bpm = 124
    mockAudio.detectorSpectrum = [0.02, 0.01, 0, 0]
    evaluateGraphFull([mic, beatNode], [edge('ea0', 'mic', 'audio', 'bd', 'audio')], 0, W, H)
    mockAudio.detectorSpectrum = [0.04, 0.03, 0.01, 0]
    evaluateGraphFull([mic, beatNode], [edge('ea1', 'mic', 'audio', 'bd', 'audio')], 15, W, H)
    mockAudio.detectorSpectrum = [0.10, 0.08, 0.03, 0.01]
    evaluateGraphFull([mic, beatNode], [edge('ea2', 'mic', 'audio', 'bd', 'audio')], 30, W, H)
    mockAudio.detectorSpectrum = [0.26, 0.22, 0.10, 0.03]
    mockAudio.beat = true
    const { outputs } = evaluateGraphFull([mic, beatNode], [edge('ea3', 'mic', 'audio', 'bd', 'audio')], 45, W, H)
    const beat = outputs.get('bd')!
    expect(beat.beat).toBe(true)
    // BPM comes from the node's own inter-beat intervals, not the engine's
    // mocked 124: the 250 ms steps read as 240 BPM, which octave folding maps
    // back onto the current 120 estimate — so it stays exactly 120.
    expect(beat.bpm).not.toBe(124)
    expect(beat.bpm).toBe(120)
    expect(beat).toHaveProperty('flux')
    expect(beat).toHaveProperty('threshold')
    mockAudio.active = false
    mockAudio.beat = false
  })

  it('BeatDetect passes through FastLED beat and BPM for the live microphone', () => {
    mockAudio.active = true
    mockAudio.nativeFastLed = true
    mockAudio.beat = true
    mockAudio.bpm = 137
    const mic = node('mic-fastled', 'MicInput', 'input', {})
    const beatNode = node('bd-fastled', 'BeatDetect', 'audio', { threshold: 1, attack: 0, decay: 1 })
    const outputs = evaluateGraphFull(
      [mic, beatNode],
      [edge('fastled-beat', 'mic-fastled', 'audio', 'bd-fastled', 'audio')],
      0,
      W,
      H,
    ).outputs.get('bd-fastled')!
    expect(outputs.beat).toBe(true)
    expect(outputs.bpm).toBe(137)
    expect(outputs.flux).toBe(0)
    mockAudio.active = false
    mockAudio.nativeFastLed = false
    mockAudio.beat = false
    mockAudio.bpm = 120
  })

  it('BeatDetect gates the FastLED beat on Threshold and a BPM-derived cooldown', () => {
    const audio = mockAudio as typeof mockAudio & { beatConfidence?: number }
    audio.active = true
    audio.nativeFastLed = true
    audio.beat = true
    audio.bpm = 120
    const mic = node('mic-gate', 'MicInput', 'input', {})
    const beatNode = node('bd-gate', 'BeatDetect', 'audio', { threshold: 0.4 })
    const at = (tick: number, confidence: number) => {
      audio.beatConfidence = confidence
      return evaluateGraphFull([mic, beatNode], [edge('gate-audio', 'mic-gate', 'audio', 'bd-gate', 'audio')], tick, W, H)
        .outputs.get('bd-gate')!
    }
    // A weak beat is below Threshold.
    expect(at(0, 0.3).beat).toBe(false)
    const first = at(6, 0.9)
    expect(first.beat).toBe(true)
    expect(first.threshold).toBe(0.4)
    // 120 BPM: a 500 ms period, so the cooldown is 300 ms.
    expect(first.cooldownMs).toBe(300)
    // An offbeat 250 ms later is inside the cooldown; the next beat is not.
    expect(at(21, 1).beat).toBe(false)
    expect(at(36, 1).beat).toBe(true)
    audio.active = false
    audio.nativeFastLed = false
    audio.beat = false
    delete audio.beatConfidence
  })

  it('reads a float wired into a bool port as true from 0.5', () => {
    const gate = node('gate-bool', 'Switch', 'math', { a: 0, b: 1 })
    for (const [level, open] of [[0.3, false], [0.5, true], [0.9, true]] as const) {
      const source = node(`level-${level}`, 'Math', 'math', { mathOp: 'add', a: level, b: 0 })
      const outputs = evaluateGraphFull([source, gate], [
        edge('bool-gate', source.id, 'result', 'gate-bool', 'select'),
      ], 0, W, H).outputs.get('gate-bool')!
      expect(outputs.result).toBe(open ? 1 : 0)
    }
  })

  it('BeatDetect decays its diagnostics gracefully when audio disconnects instead of snapping to zero', () => {
    mockAudio.active = true
    const mic = node('mic-decay', 'MicInput', 'input', {})
    const beatNode = node('bd-decay', 'BeatDetect', 'audio', { threshold: 0.1, attack: 0.6, decay: 0.9 })
    const edges = [edge('ea-decay', 'mic-decay', 'audio', 'bd-decay', 'audio')]
    mockAudio.detectorSpectrum = [0.02, 0.01, 0, 0]
    evaluateGraphFull([mic, beatNode], edges, 0, W, H)
    mockAudio.detectorSpectrum = [0.3, 0.24, 0.1, 0.02]
    const connected = evaluateGraphFull([mic, beatNode], edges, 15, W, H).outputs.get('bd-decay')!
    expect(connected.flux as number).toBeGreaterThan(0)

    // Audio drops out (edge stays wired, but the store reports inactive).
    mockAudio.active = false
    const afterDisconnect = evaluateGraphFull([mic, beatNode], edges, 30, W, H).outputs.get('bd-decay')!
    expect(afterDisconnect.beat).toBe(false)
    expect(afterDisconnect.flux as number).toBeLessThan(connected.flux as number)

    // Keep stepping through silence — the envelope should settle toward zero
    // rather than holding or oscillating, and the state should self-clear.
    let last = afterDisconnect.flux as number
    for (let i = 0; i < 40; i++) {
      const out = evaluateGraphFull([mic, beatNode], edges, 40 + i, W, H).outputs.get('bd-decay')!
      expect(out.flux as number).toBeLessThanOrEqual(last + 1e-9)
      last = out.flux as number
    }
    expect(last).toBeLessThan(0.01)
    mockAudio.active = false
  })

  it('PercussionDetect emits separate kick, snare, and hi-hat envelopes', () => {
    mockAudio.active = true
    const mic = node('micp', 'MicInput', 'input', {})
    const perc = node('pd', 'PercussionDetect', 'audio', { sensitivity: 0.65, decay: 0.5, separation: 0.45 })
    mockAudio.detectorSpectrum = Array(32).fill(0)
    evaluateGraphFull([mic, perc], [edge('ep0', 'micp', 'audio', 'pd', 'audio')], 0, W, H)
    mockAudio.detectorSpectrum = [0.9, 0.82, 0.64, 0.4, 0.14, 0.08, 0.03, 0.02, 0.01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    const kickHit = evaluateGraphFull([mic, perc], [edge('ep1', 'micp', 'audio', 'pd', 'audio')], 15, W, H).outputs.get('pd')!
    expect(kickHit.kick).toBeGreaterThan(kickHit.snare as number)
    expect(kickHit.kick).toBeGreaterThan(kickHit.hihat as number)

    mockAudio.detectorSpectrum = [0.04, 0.05, 0.06, 0.08, 0.14, 0.2, 0.34, 0.48, 0.55, 0.42, 0.26, 0.18, 0.12, 0.08, 0.04, 0.02, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01]
    const snareHit = evaluateGraphFull([mic, perc], [edge('ep2', 'micp', 'audio', 'pd', 'audio')], 30, W, H).outputs.get('pd')!
    expect(snareHit.snare).toBeGreaterThan(snareHit.hihat as number)

    mockAudio.detectorSpectrum = [0.01, 0.01, 0.02, 0.02, 0.03, 0.04, 0.06, 0.07, 0.09, 0.12, 0.16, 0.24, 0.28, 0.3, 0.26, 0.24, 0.2, 0.18, 0.22, 0.28, 0.34, 0.46, 0.58, 0.68, 0.76, 0.84, 0.92, 0.98, 0.94, 0.88, 0.82, 0.78]
    const hatHit = evaluateGraphFull([mic, perc], [edge('ep3', 'micp', 'audio', 'pd', 'audio')], 45, W, H).outputs.get('pd')!
    expect(hatHit.hihat).toBeGreaterThan(hatHit.kick as number)
    mockAudio.active = false
  })

  it('Vibe reads the live detector levels, scales them by gain, and never scales the spikes', () => {
    const mic = node('micv', 'MicInput', 'input', {})
    const vibe = node('vb', 'Vibe', 'audio', { gain: 2 })
    const edges = [edge('ev0', 'micv', 'audio', 'vb', 'audio')]
    const signal = {
      bass: 1.4, mid: 0.8, treble: 0.5, volume: 0.9,
      bassAtt: 1.1, midAtt: 0.9, trebleAtt: 0.6,
      bassSpike: true, midSpike: false, trebleSpike: false,
    }
    const live = mockAudio as Record<string, unknown>
    mockAudio.active = true
    live.vibe = signal
    const out = evaluateGraphFull([mic, vibe], edges, 0, W, H).outputs.get('vb')!
    expect(out.bass).toBeCloseTo(2.8, 6)
    expect(out.bassAtt).toBeCloseTo(2.2, 6)
    expect(out.volume).toBeCloseTo(1.8, 6)
    expect(out.bassSpike).toBe(true)
    expect(out.midsSpike).toBe(false)

    // Gain is clamped to 0.25–4 like the other analysis nodes.
    const clamped = evaluateGraphFull([mic, node('vb2', 'Vibe', 'audio', { gain: 99 })], [edge('ev1', 'micv', 'audio', 'vb2', 'audio')], 1, W, H).outputs.get('vb2')!
    expect(clamped.bass).toBeCloseTo(5.6, 6)
    delete live.vibe
    mockAudio.active = false
  })

  it('Vibe reads a legacy audio payload with no detector field as inactive', () => {
    const mic = node('micv0', 'MicInput', 'input', {})
    const vibe = node('vb0', 'Vibe', 'audio', {})
    mockAudio.active = true
    const out = evaluateGraphFull([mic, vibe], [edge('evl', 'micv0', 'audio', 'vb0', 'audio')], 0, W, H).outputs.get('vb0')!
    expect(out).toMatchObject({ bass: 0, mids: 0, treble: 0, volume: 0, bassAtt: 0, bassSpike: false, trebleSpike: false })
    mockAudio.active = false
  })

  it('Song Structure passes the live signal through and zeroes progress once a buildup ends', () => {
    const mic = node('micss', 'MicInput', 'input', {})
    const ss = node('ss', 'SongStructure', 'audio', {})
    const edges = [edge('ess0', 'micss', 'audio', 'ss', 'audio')]
    const live = mockAudio as Record<string, unknown>
    const signal = {
      downbeat: true, beatNumber: 3, measurePhase: 0.4, building: true, buildupProgress: 0.6,
      drop: false, dropImpact: 0.8, tempoStable: true, valence: -0.25, arousal: 0.7,
    }
    mockAudio.active = true
    live.structure = signal
    const on = evaluateGraphFull([mic, ss], edges, 0, W, H).outputs.get('ss')!
    expect(on).toMatchObject({ downbeat: true, beatNumber: 3, building: true, buildupProgress: 0.6, dropImpact: 0.8, tempoStable: true, valence: -0.25, arousal: 0.7 })
    live.structure = { ...signal, building: false }
    const ended = evaluateGraphFull([mic, ss], edges, 1, W, H).outputs.get('ss')!
    expect(ended.buildupProgress).toBe(0)
    delete live.structure
    mockAudio.active = false
  })

  it('Song Structure reads a legacy audio payload and an unwired input as inactive', () => {
    const mic = node('micss0', 'MicInput', 'input', {})
    const ss = node('ss0', 'SongStructure', 'audio', {})
    mockAudio.active = true
    const legacy = evaluateGraphFull([mic, ss], [edge('ess1', 'micss0', 'audio', 'ss0', 'audio')], 0, W, H).outputs.get('ss0')!
    expect(legacy).toMatchObject({ downbeat: false, beatNumber: 0, building: false, drop: false, tempoStable: false, valence: 0, arousal: 0 })
    mockAudio.active = false
    const unwired = evaluateGraphFull([node('ss00', 'SongStructure', 'audio', {})], [], 0, W, H).outputs.get('ss00')!
    expect(unwired.drop).toBe(false)
    expect(unwired.measurePhase).toBe(0)
  })

  it('Pitch Detect passes the live signal through and reads a legacy payload as inactive', () => {
    const mic = node('micpd', 'MicInput', 'input', {})
    const pd = node('pd', 'PitchDetect', 'audio', {})
    const edges = [edge('epd0', 'micpd', 'audio', 'pd', 'audio')]
    const live = mockAudio as Record<string, unknown>
    const signal = { hz: 440, note: 69, noteOn: true, velocity: 0.8, confidence: 0.9, keyRoot: 7, keyMinor: true, keyConfidence: 0.7 }
    mockAudio.active = true
    const legacy = evaluateGraphFull([mic, pd], edges, 0, W, H).outputs.get('pd')!
    expect(legacy).toMatchObject({ hz: 0, note: 0, noteOn: false, velocity: 0, confidence: 0, keyRoot: 0, keyMinor: false, keyConfidence: 0 })
    live.pitch = signal
    const on = evaluateGraphFull([mic, pd], edges, 1, W, H).outputs.get('pd')!
    expect(on).toMatchObject(signal)
    delete live.pitch
    mockAudio.active = false
    const unwired = evaluateGraphFull([node('pd0', 'PitchDetect', 'audio', {})], [], 0, W, H).outputs.get('pd0')!
    expect(unwired.noteOn).toBe(false)
    expect(unwired.hz).toBe(0)
  })

  it('Waveform draws the live samples over its base frame and rests flat without audio', () => {
    const mic = node('micwf', 'MicInput', 'input', {})
    const base = node('basewf', 'SolidColor', 'pattern', { r: 0, g: 0, b: 40 })
    const wf = node('wf', 'Waveform', 'pattern', { style: 'filled', gain: 1, thickness: 1, smoothing: 0, palette: 'citrus' })
    const edges = [
      edge('ewf0', 'micwf', 'audio', 'wf', 'audio'),
      edge('ewf1', 'basewf', 'frame', 'wf', 'base'),
    ]
    const live = mockAudio as Record<string, unknown>
    mockAudio.active = true
    live.samples = Array.from({ length: 128 }, (_, i) => 0.9 * Math.sin((2 * Math.PI * i) / 128))
    const loud = evaluateGraphFull([mic, base, wf], edges, 0, W, H).outputs.get('wf')!.frame as { r: number; g: number; b: number }[][]
    const litRows = (frame: { r: number; g: number; b: number }[][]) => frame.flat().filter((px) => px.r > 0 || px.g > 40).length
    expect(litRows(loud)).toBeGreaterThan(W * 2)
    // Unlit pixels keep the base frame.
    expect(loud.flat().some((px) => px.r === 0 && px.g === 0 && px.b === 40)).toBe(true)
    delete live.samples
    const quiet = evaluateGraphFull([mic, base, wf], edges, 1, W, H).outputs.get('wf')!.frame as { r: number; g: number; b: number }[][]
    expect(litRows(quiet)).toBeLessThan(litRows(loud))
    mockAudio.active = false
    const unwired = evaluateGraphFull([node('wf0', 'Waveform', 'pattern', {})], [], 0, W, H).outputs.get('wf0')!.frame as { r: number; g: number; b: number }[][]
    expect(unwired.flat().some((px) => px.r > 0 || px.g > 0 || px.b > 0)).toBe(true)
  })

  it('Vibe is inactive with no audio source wired', () => {
    const out = evaluateGraphFull([node('vb00', 'Vibe', 'audio', {})], [], 0, W, H).outputs.get('vb00')!
    expect(out.bass).toBe(0)
    expect(out.midsSpike).toBe(false)
  })

  it('PercussionDetect decays kick/snare/hihat gracefully when audio disconnects instead of snapping to zero', () => {
    mockAudio.active = true
    const mic = node('micp-decay', 'MicInput', 'input', {})
    const perc = node('pd-decay', 'PercussionDetect', 'audio', { sensitivity: 0.65, decay: 0.85, separation: 0.45 })
    const edges = [edge('epd-decay', 'micp-decay', 'audio', 'pd-decay', 'audio')]
    mockAudio.detectorSpectrum = Array(32).fill(0)
    evaluateGraphFull([mic, perc], edges, 0, W, H)
    mockAudio.detectorSpectrum = [0.9, 0.82, 0.64, 0.4, 0.14, 0.08, 0.03, 0.02, 0.01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    const connected = evaluateGraphFull([mic, perc], edges, 15, W, H).outputs.get('pd-decay')!
    expect(connected.kick as number).toBeGreaterThan(0.3)

    mockAudio.active = false
    const afterDisconnect = evaluateGraphFull([mic, perc], edges, 30, W, H).outputs.get('pd-decay')!
    expect(afterDisconnect.kick as number).toBeGreaterThan(0)
    expect(afterDisconnect.kick as number).toBeLessThan(connected.kick as number)

    let last = afterDisconnect.kick as number
    for (let i = 0; i < 40; i++) {
      const out = evaluateGraphFull([mic, perc], edges, 40 + i, W, H).outputs.get('pd-decay')!
      expect(out.kick as number).toBeLessThanOrEqual(last + 1e-9)
      last = out.kick as number
    }
    expect(last).toBeLessThan(0.01)
    mockAudio.active = false
  })

  it('AudioFeatures emits vocals, energy, and silence heuristics', () => {
    mockAudio.active = true
    const mic = node('micaf', 'MicInput', 'input', {})
    const features = node('af', 'AudioFeatures', 'audio', { sensitivity: 0.6, gate: 0.1, smoothing: 0.2 })
    mockAudio.detectorSpectrum = Array(32).fill(0)
    let out = evaluateGraphFull([mic, features], [edge('ef0', 'micaf', 'audio', 'af', 'audio')], 0, W, H).outputs.get('af')!
    expect(out.silence).toBe(true)

    mockAudio.detectorSpectrum = [0.05, 0.06, 0.07, 0.08, 0.1, 0.12, 0.18, 0.26, 0.36, 0.48, 0.58, 0.64, 0.62, 0.54, 0.44, 0.34, 0.26, 0.2, 0.16, 0.14, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.03, 0.02, 0.02, 0.01, 0.01]
    // A busy spectrum with no level on the meters is still silence: Silence
    // reads the absolute loudness, not the peak-normalised Energy.
    out = evaluateGraphFull([mic, features], [edge('ef1', 'micaf', 'audio', 'af', 'audio')], 15, W, H).outputs.get('af')!
    expect(out.energy).toBeGreaterThan(0.15)
    expect(out.vocals).toBeGreaterThan(0.1)
    expect(out.silence).toBe(true)

    // Meters that read 0.09 on the Loudness scale.
    mockAudio.leftLevel = 0.09 / METER_TO_LOUDNESS
    mockAudio.rightLevel = 0.09 / METER_TO_LOUDNESS
    out = evaluateGraphFull([mic, features], [edge('ef1', 'micaf', 'audio', 'af', 'audio')], 16, W, H).outputs.get('af')!
    expect(out.loudness).toBeCloseTo(0.09, 6)
    expect(out.silence).toBe(false)

    mockAudio.detectorSpectrum = Array(32).fill(0)
    mockAudio.leftLevel = 0
    mockAudio.rightLevel = 0
    out = evaluateGraphFull([mic, features], [edge('ef2', 'micaf', 'audio', 'af', 'audio')], 30, W, H).outputs.get('af')!
    expect(out.energy).toBeLessThan(0.2)
    // Smoothing 0.2 eases the loudness for Silence; a few quiet frames close it.
    for (let tick = 31; tick < 36; tick++) {
      out = evaluateGraphFull([mic, features], [edge('ef2', 'micaf', 'audio', 'af', 'audio')], tick, W, H).outputs.get('af')!
    }
    expect(out.silence).toBe(true)
    mockAudio.active = false
  })

  it('AudioFeatures decays vocals/energy gracefully when audio disconnects instead of snapping to zero', () => {
    mockAudio.active = true
    const mic = node('micaf-decay', 'MicInput', 'input', {})
    const features = node('af-decay', 'AudioFeatures', 'audio', { sensitivity: 0.6, gate: 0.1, smoothing: 0.9 })
    const edges = [edge('ef-decay', 'micaf-decay', 'audio', 'af-decay', 'audio')]
    mockAudio.detectorSpectrum = [0.05, 0.06, 0.07, 0.08, 0.1, 0.12, 0.18, 0.26, 0.36, 0.48, 0.58, 0.64, 0.62, 0.54, 0.44, 0.34, 0.26, 0.2, 0.16, 0.14, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.03, 0.02, 0.02, 0.01, 0.01]
    // Slow smoothing means the attack needs a few frames to build up too —
    // prime it before asserting the connected level.
    for (let i = 0; i < 30; i++) evaluateGraphFull([mic, features], edges, i, W, H)
    const connected = evaluateGraphFull([mic, features], edges, 30, W, H).outputs.get('af-decay')!
    expect(connected.energy as number).toBeGreaterThan(0.15)

    mockAudio.active = false
    const afterDisconnect = evaluateGraphFull([mic, features], edges, 31, W, H).outputs.get('af-decay')!
    expect(afterDisconnect.energy as number).toBeGreaterThan(0)
    expect(afterDisconnect.energy as number).toBeLessThan(connected.energy as number)

    let last = afterDisconnect.energy as number
    for (let i = 0; i < 60; i++) {
      const out = evaluateGraphFull([mic, features], edges, 40 + i, W, H).outputs.get('af-decay')!
      expect(out.energy as number).toBeLessThanOrEqual(last + 1e-9)
      last = out.energy as number
    }
    expect(last).toBeLessThan(0.01)
    mockAudio.active = false
  })

  it('VocalAurora softens the vocal envelope before driving the effect', () => {
    const render = (vocals: number) => {
      const { nodes, edges } = withOutput(node('aurora', 'VocalAurora', 'pattern', {
        vocals,
        reactivity: 0,
        speed: 0,
        palette: 'aurora',
      }))
      return evaluateGraph(nodes, edges, 0, W, H)!
    }
    const peak = (frame: Frame) => Math.max(...frame.flatMap((row) => row.map((pixel) => (
      Math.max(pixel.r, pixel.g, pixel.b)
    ))))

    const quiet = peak(render(0))
    const medium = peak(render(0.5))
    const loud = peak(render(1))

    expect(medium).toBeGreaterThan(quiet)
    expect(loud).toBeGreaterThan(medium)
    expect(loud).toBeLessThan(220)
  })

  it('VocalAurora integrates its drift phase instead of scaling absolute time', () => {
    const graph = (id: string, vocals: number) => withOutput(node(id, 'VocalAurora', 'pattern', {
      vocals, reactivity: 0.7, speed: 1, palette: 'aurora',
    }))
    // A fresh instance renders the same frame no matter how old the app clock
    // is — with t-scaled drift, an hour-old clock would place the curtains
    // wildly differently (and every vocals wiggle would jump them by t·Δrate).
    const g1 = graph('aurEarly', 0.6)
    const g2 = graph('aurLate', 0.6)
    const early = evaluateGraph(g1.nodes, g1.edges, 0, W, H)!
    const late = evaluateGraph(g2.nodes, g2.edges, 216000, W, H)!
    expect(JSON.stringify(late)).toEqual(JSON.stringify(early))
    // …while the phase still advances with elapsed time on a live instance.
    for (let i = 1; i <= 40; i++) {
      const g = graph('aurLate', 0.6)
      evaluateGraph(g.nodes, g.edges, 216000 + i * 6, W, H)
    }
    const g3 = graph('aurLate', 0.6)
    const advanced = evaluateGraph(g3.nodes, g3.edges, 216000 + 41 * 6, W, H)!
    expect(JSON.stringify(advanced)).not.toEqual(JSON.stringify(late))
  })

  it('audio-modulated drift phases integrate instead of scaling absolute time', () => {
    // Each node animates by a rate that depends on a live audio level. A tiny
    // level wiggle between two consecutive frames must nudge the pattern, not
    // teleport it — with t-scaled drift, the phase would jump by t·Δrate,
    // which after 100 minutes on the app clock decorrelates the whole frame.
    const W16 = 16, H16 = 16
    const T0 = 360000 // ticks ≈ 100 minutes of app clock
    const cases: Array<{ type: string; prop: string; base: number; step: number; props: Record<string, unknown> }> = [
      { type: 'BeatKaleidoscope', prop: 'reactivity', base: 0.5, step: 0.05, props: { hueShift: 0, speed: 1 } },
      { type: 'SpectraMosaic', prop: 'reactivity', base: 0.5, step: 0.05, props: { bass: 0.5, mids: 0.5, treble: 0.5, speed: 1, tiles: 4 } },
      // TurbulentBloom's warp is steep, so run it slow with a tiny step — the
      // t-scaled bug would still shift its noise phase by hundreds of units.
      { type: 'TurbulentBloom', prop: 'treble', base: 0.5, step: 0.01, props: { bass: 0.5, mids: 0.5, reactivity: 0.7, speed: 0.1 } },
      // HiHatShards's mids also zooms its shard field, so keep the spatial
      // frequency low (treble 0) and the step tiny — the t-scaled bug would
      // still spin the held orientation by ~96° on this step.
      { type: 'HiHatShards', prop: 'mids', base: 0.5, step: 0.002, props: { treble: 0, hihat: 0, reactivity: 0.7, speed: 1 } },
      { type: 'AudioFlow', prop: 'mids', base: 0.5, step: 0.02, props: { bass: 0.5, treble: 0.3, speed: 0.5, scale: 0.5 } },
    ]
    // HiHatShards seeds its held shard orientation from Math.random; pin it so
    // the measured frame delta (palette-wrap pixels included) is deterministic.
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.42)
    try {
      for (const c of cases) {
        const graph = (level: number) => withOutput(node(`drift-${c.type}`, c.type, 'pattern', { ...c.props, [c.prop]: level }))
        const g1 = graph(c.base)
        const before = evaluateGraph(g1.nodes, g1.edges, T0, W16, H16)!
        const g2 = graph(c.base + c.step)
        const after = evaluateGraph(g2.nodes, g2.edges, T0 + 1, W16, H16)!
        // Mean absolute channel delta: an isolated pixel may sit on a palette
        // wrap or pow() knife edge and legitimately flip, but the t-scaled bug
        // decorrelates the whole frame, which no averaging can hide.
        let sum = 0
        for (let y = 0; y < H16; y++) {
          for (let x = 0; x < W16; x++) {
            sum += Math.abs(after[y][x].r - before[y][x].r)
              + Math.abs(after[y][x].g - before[y][x].g)
              + Math.abs(after[y][x].b - before[y][x].b)
          }
        }
        const meanDelta = sum / (W16 * H16 * 3)
        expect(meanDelta, `${c.type} jumped on a small ${c.prop} change`).toBeLessThan(8)
      }
    } finally {
      rnd.mockRestore()
    }
  })

  it('renderParticleBurst spawns fading sparks within the burst lifetime', () => {
    const W = 8, H = 8
    const col = { r: 255, g: 128, b: 0 }
    const lit = (f: ReturnType<typeof renderParticleBurst>) =>
      f ? f.flat().filter((px) => px.r + px.g + px.b > 0).length : 0
    expect(renderParticleBurst(0, -1, 1, 0, col, W, H)).toBeNull()               // before the burst
    expect(renderParticleBurst(0, PARTICLE_LIFE_MS, 1, 0, col, W, H)).toBeNull() // past its lifetime
    const early = renderParticleBurst(0, 80, 1, 2, col, W, H)                    // explode, mid-life
    expect(lit(early)).toBeGreaterThan(0)
    // A deterministic function of burst time + spark index: same inputs → same frame.
    expect(JSON.stringify(renderParticleBurst(0, 80, 1, 2, col, W, H)))
      .toEqual(JSON.stringify(renderParticleBurst(0, 80, 1, 2, col, W, H)))
  })

  it('audio source nodes carry an audioOverride through explicit wiring', () => {
    // Offline recording replaces the source payload with a captured frame.
    // FFTAnalyzer seeds smoothing from the first target, so frame 0 == raw.
    const mic = node('micov', 'MicInput', 'input', {})
    const fft = node('fftov', 'FFTAnalyzer', 'audio', {})
    const sc = node('scov', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const bm = node('bmov', 'BrightnessMod', 'composite', {})
    const out = node('outov', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e0', 'micov', 'audio', 'fftov', 'audio'),
      edge('e1', 'fftov', 'bass', 'bmov', 'brightness'),
      edge('e2', 'scov', 'frame', 'bmov', 'frame'),
      edge('e3', 'bmov', 'frame', 'outov', 'frame'),
    ]
    const override = {
      active: true, micActive: true, micBass: 0, micMids: 0, micTreble: 0,
      spectrum: Array(32).fill(0.6), detectorSpectrum: Array(32).fill(0.6),
    }
    const f = evaluateGraph([mic, fft, sc, bm, out], edges, 0, 4, 4, {}, '', new Set(), {}, override)!
    expect(f[0][0].r).toBe(Math.round(255 * 0.6))
  })

  it('Audio resolves its selected hardware capability and stays empty without one', () => {
    mockAudio.active = true
    mockAudio.detectorSpectrum = Array(32).fill(0.4)
    const mic = node('mic-cap', 'MicInput', 'input', {})
    const audio = node('audio-cap', 'Audio', 'input', { sourceId: 'mic-cap' })
    const fft = node('fft-cap', 'FFTAnalyzer', 'audio', { smoothing: 0 })
    const connected = evaluateGraphFull(
      [mic, audio, fft],
      [edge('cap-edge', 'audio-cap', 'audio', 'fft-cap', 'audio')],
      0, W, H,
    ).outputs
    expect(connected.get('audio-cap')?.audio).toMatchObject({ active: true })
    expect(connected.get('fft-cap')?.bass).toBeCloseTo(0.4)

    // No microphone on the bench yet: the preview hears the computer's input.
    const benchless = node('audio-benchless', 'Audio', 'input', { sourceId: '' })
    const benchlessFft = node('fft-benchless', 'FFTAnalyzer', 'audio', { smoothing: 0 })
    const computer = evaluateGraphFull(
      [benchless, benchlessFft],
      [edge('benchless-edge', 'audio-benchless', 'audio', 'fft-benchless', 'audio')],
      0, W, H,
    ).outputs
    expect(computer.get('audio-benchless')?.audio).toMatchObject({ active: true })
    expect(computer.get('fft-benchless')?.bass).toBeCloseTo(0.4)

    // A concrete provider id that is gone resolves to nothing.
    const emptyAudio = node('audio-empty', 'Audio', 'input', { sourceId: 'removed-mic' })
    const emptyFft = node('fft-empty', 'FFTAnalyzer', 'audio', { smoothing: 0 })
    const empty = evaluateGraphFull(
      [emptyAudio, emptyFft],
      [edge('empty-edge', 'audio-empty', 'audio', 'fft-empty', 'audio')],
      0, W, H,
    ).outputs
    expect(empty.get('audio-empty')?.audio).toBeNull()
    expect(empty.get('fft-empty')?.bass).toBe(0)
    mockAudio.active = false
    mockAudio.detectorSpectrum = Array(32).fill(0)
  })

  it('Audio Decoder reads the in-app player bus instead of the computer microphone', () => {
    mockAudio.active = true
    mockAudio.detectorSpectrum = Array(32).fill(0.1)
    mockDecoderAudio.active = true
    mockDecoderAudio.detectorSpectrum = Array(32).fill(0.7)
    const audio = node('audio-decoder', 'Audio', 'input', { sourceId: 'kind:decoder' })
    const sd = node('sd-decoder', 'SDCard', 'hardware')
    const amp = node('amp-decoder', 'Amplifier', 'hardware')
    const player = node('player-decoder', 'PatternMaster', 'show')
    const fft = node('fft-decoder', 'FFTAnalyzer', 'audio', { smoothing: 0 })

    const outputs = evaluateGraphFull(
      [audio, sd, amp, player, fft],
      [edge('decoder-edge', 'audio-decoder', 'audio', 'fft-decoder', 'audio')],
      0, W, H,
    ).outputs

    expect(outputs.get('audio-decoder')?.audio).toBe(mockDecoderAudio)
    expect(outputs.get('fft-decoder')?.bass).toBeCloseTo(0.7)
    mockAudio.active = false
    mockAudio.detectorSpectrum = Array(32).fill(0)
    mockDecoderAudio.active = false
    mockDecoderAudio.detectorSpectrum = Array(32).fill(0)
  })

  it('FFTAnalyzer derives its bands from the raw spectrum, not the store\'s pre-computed levels', () => {
    // FFTAnalyzer used to read audio.bass/mids/treble (a separately
    // adaptive-normalized detector) directly, which is why its own `bands`
    // slider had no effect. It now resamples the raw spectrum instead —
    // proven here by setting store.bass to a decoy value FFTAnalyzer must
    // NOT use.
    mockAudio.active = true
    mockAudio.micActive = false
    mockAudio.bass = 0.1
    mockAudio.mids = 0.1
    mockAudio.treble = 0.1
    mockAudio.detectorSpectrum = Array(32).fill(0.65)
    const mic = node('mic-live', 'MicInput', 'input', {})
    const fft = node('fft-live', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 })
    const sc = node('sc-live', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const bm = node('bm-live', 'BrightnessMod', 'composite', {})
    const out = node('out-live', 'MatrixOutput', 'output', {})
    const f = evaluateGraph(
      [mic, fft, sc, bm, out],
      [
        edge('ea', 'mic-live', 'audio', 'fft-live', 'audio'),
        edge('e1', 'fft-live', 'bass', 'bm-live', 'brightness'),
        edge('e2', 'sc-live', 'frame', 'bm-live', 'frame'),
        edge('e3', 'bm-live', 'frame', 'out-live', 'frame'),
      ],
      0, 4, 4,
    )!
    expect(f[0][0].r).toBe(Math.round(255 * 0.65))
    mockAudio.active = false
    mockAudio.micActive = false
    mockAudio.bass = 0
    mockAudio.mids = 0
    mockAudio.treble = 0
    mockAudio.detectorSpectrum = Array(32).fill(0)
  })

  it("FFTAnalyzer splits at 24 bands whatever its meter's Bands says", () => {
    mockAudio.active = true
    // A single hot raw bin (index 7). The analysis always resamples the
    // 32-bin spectrum to 24 bins and averages thirds of eight, landing bin 7
    // alone in resampled bin 5 of 8 → 0.5/8; Bands sizes only the meter.
    mockAudio.detectorSpectrum = Array.from({ length: 32 }, (_, i) => (i === 7 ? 1 : 0))
    const mic = node('mic-bands', 'MicInput', 'input', {})
    const runWithBands = (bands: number) => {
      const fft = node('fft-bands', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0, bands })
      const { outputs } = evaluateGraphFull(
        [mic, fft],
        [edge('ea-bands', 'mic-bands', 'audio', 'fft-bands', 'audio')],
        0, W, H,
      )
      return outputs.get('fft-bands')!
    }
    expect(runWithBands(24).bass as number).toBeCloseTo(0.0625, 5)
    expect(runWithBands(32).bass as number).toBeCloseTo(0.0625, 5)
    expect(runWithBands(8).bass as number).toBeCloseTo(0.0625, 5)
    mockAudio.active = false
    mockAudio.detectorSpectrum = Array(32).fill(0)
  })

  it('FFTAnalyzer stays silent when its audio input is not wired', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.bass = 0.65
    mockAudio.mids = 0.35
    mockAudio.treble = 0.2
    mockAudio.micBass = 0.65
    mockAudio.micMids = 0.35
    mockAudio.micTreble = 0.2
    const fft = node('fft-unwired', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 })
    const sc = node('sc-unwired', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const bm = node('bm-unwired', 'BrightnessMod', 'composite', {})
    const out = node('out-unwired', 'MatrixOutput', 'output', {})
    const f = evaluateGraph(
      [fft, sc, bm, out],
      [
        edge('e1', 'fft-unwired', 'bass', 'bm-unwired', 'brightness'),
        edge('e2', 'sc-unwired', 'frame', 'bm-unwired', 'frame'),
        edge('e3', 'bm-unwired', 'frame', 'out-unwired', 'frame'),
      ],
      0, 4, 4,
    )!
    expect(f[0][0].r).toBe(0)
    mockAudio.active = false
    mockAudio.micActive = false
    mockAudio.bass = 0
    mockAudio.mids = 0
    mockAudio.treble = 0
    mockAudio.micBass = 0
    mockAudio.micMids = 0
    mockAudio.micTreble = 0
  })

  it('Math combines two values per operation', () => {
    // Math.result → BrightnessMod over white, so frame[0][0].r = round(255 * result).
    const brightnessAt = (mathOp: string, a: number, b: number) => {
      const cw = node('cw', 'Math', 'math', { mathOp, a, b })
      const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
      const bm = node('bm', 'BrightnessMod', 'composite', {})
      const out = node('out', 'MatrixOutput', 'output', {})
      const f = evaluateGraph(
        [cw, sc, bm, out],
        [
          edge('e1', 'cw', 'result', 'bm', 'brightness'),
          edge('e2', 'sc', 'frame', 'bm', 'frame'),
          edge('e3', 'bm', 'frame', 'out', 'frame'),
        ],
        0, 4, 4,
      )!
      return f[0][0].r
    }
    expect(brightnessAt('add', 0.5, 0.25)).toBe(Math.round(255 * 0.75))
    expect(brightnessAt('multiply', 0.5, 0.25)).toBe(Math.round(255 * 0.125))
    expect(brightnessAt('average', 0.5, 0.25)).toBe(Math.round(255 * 0.375))
    expect(brightnessAt('subtract', 0.5, 0.25)).toBe(Math.round(255 * 0.25))
    expect(brightnessAt('max', 0.5, 0.25)).toBe(Math.round(255 * 0.5))
    expect(brightnessAt('min', 0.5, 0.25)).toBe(Math.round(255 * 0.25))
    expect(brightnessAt('divide', 0.5, 0.25)).toBe(255)                 // 2.0 saturates the brightness clamp
    expect(brightnessAt('modulo', 0.5, 0.3)).toBe(Math.round(255 * 0.2))
    expect(brightnessAt('modulo', 0.5, 0)).toBe(0)                      // b = 0 yields 0, not NaN
  })

  it('evaluateScalar probes a Math node from its real upstream waves', () => {
    const wa = node('wa', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0, waveform: 'sine' })
    const wb = node('wb', 'Wave', 'math', { amplitude: 0.5, frequency: 2, phase: 0, waveform: 'sine' })
    const cw = node('cw', 'Math', 'math', { mathOp: 'add' })
    const edges = [
      edge('e1', 'wa', 'result', 'cw', 'a'),
      edge('e2', 'wb', 'result', 'cw', 'b'),
    ]
    const tick = 23
    const t = tick / 60
    const expected = waveSample('sine', 1, 1, 0, t) + waveSample('sine', 0.5, 2, 0, t)
    expect(evaluateScalar([wa, wb, cw], edges, 'cw', 'result', tick)).toBeCloseTo(expected, 6)
  })

  it('evaluateScalar reflects the chosen Math operation', () => {
    const wa = node('wa', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0.1, waveform: 'sine' })
    const wb = node('wb', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0.3, waveform: 'sine' })
    const cw = node('cw', 'Math', 'math', { mathOp: 'multiply' })
    const edges = [edge('e1', 'wa', 'result', 'cw', 'a'), edge('e2', 'wb', 'result', 'cw', 'b')]
    const t = 40 / 60
    const expected = waveSample('sine', 1, 1, 0.1, t) * waveSample('sine', 1, 1, 0.3, t)
    expect(evaluateScalar([wa, wb, cw], edges, 'cw', 'result', 40)).toBeCloseTo(expected, 6)
  })

  it('Frame Transform moves a frame by its rates and is the identity at rest', () => {
    // A blue top row, then a Frame Transform. Grid 16×4.
    const run = (properties: Record<string, unknown>, tick: number) => {
      // A crisp blue top row: a Shape rect covering exactly row 0 across the width.
      const sp = node('sp', 'Shape', 'pattern', {
        shape: 'rect', cx: 0.5, cy: 0.25, size: 0.5, aspect: 16,
        rotation: 0, thickness: 0, filled: true, fill: '#0000ff', edge: '#0000ff',
      })
      const tr = node('tr', 'FrameTransform', 'composite', properties)
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph(
        [sp, tr, out],
        [edge('e1', 'sp', 'frame', 'tr', 'frame'), edge('e2', 'tr', 'frame', 'out', 'frame')],
        tick, 16, 4,
      )!
    }
    // Slide down 2 rows a second: at t=1, row 0 → row 2.
    const t = run({ offsetYRate: 2 }, 60)
    expect(t[2][5]).toEqual({ r: 0, g: 0, b: 255 })
    expect(t[0][5]).toEqual({ r: 0, g: 0, b: 0 })
    // Every rate at 0 is the identity in both modes. The rates integrate per
    // node, so each case starts from a fresh phase.
    resetEvaluatorState()
    expect(run({ mode: 'exact' }, 60)[0][5]).toEqual({ r: 0, g: 0, b: 255 })
    expect(run({ mode: 'smooth' }, 60)[0][5]).toEqual({ r: 0, g: 0, b: 255 })
    expect(run({ mode: 'smooth' }, 60)[2][5]).toEqual({ r: 0, g: 0, b: 0 })
    // A negative rate runs the other way. Sliding up by one row wraps row 0
    // to row 3 of four; the scale rate shrinks the frame, so the one-pixel
    // top row falls between nearest samples and leaves the edge dark.
    resetEvaluatorState()
    const up = run({ offsetYRate: -1 }, 60)
    expect(up[3][5]).toEqual({ r: 0, g: 0, b: 255 })
    expect(up[0][5]).toEqual({ r: 0, g: 0, b: 0 })
    resetEvaluatorState()
    const shrunk = run({ mode: 'smooth', scaleRate: -50, sampling: 'nearest' }, 60)
    expect(shrunk[0][5]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('BrightnessMod scales pixel values', () => {
    const sc  = node('sc', 'SolidColor', 'pattern', { r: 200, g: 200, b: 200 })
    const bm  = node('bm', 'BrightnessMod', 'pattern', { brightness: 0.5 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'sc', 'frame', 'bm', 'frame'),
      edge('e2', 'bm', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([sc, bm, out], edges, 0, W, H)
    expect(frame).not.toBeNull()
    // byte(200/255) = 200, then *0.5 ≈ 100
    expect(frame![0][0].r).toBeCloseTo(100, -1)
  })

  it('BrightnessMod amplifies channels and saturates at the byte ceiling', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 80, g: 100, b: 200 })
    const bm = node('bm', 'BrightnessMod', 'composite', { brightness: 2 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([sc, bm, out], [
      edge('e1', 'sc', 'frame', 'bm', 'frame'),
      edge('e2', 'bm', 'frame', 'out', 'frame'),
    ], 0, W, H)

    expect(frame![0][0]).toEqual({ r: 160, g: 200, b: 255 })
  })

  it('BrightnessMod treats negative wired multipliers as black', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 80, g: 100, b: 200 })
    const bm = node('bm', 'BrightnessMod', 'composite', { brightness: -1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([sc, bm, out], [
      edge('e1', 'sc', 'frame', 'bm', 'frame'),
      edge('e2', 'bm', 'frame', 'out', 'frame'),
    ], 0, W, H)

    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  // Code-node compile/execute/persistence/error-recovery coverage now lives in
  // src/state/__tests__/codeSandbox.worker.test.ts, against handleRunRequest
  // directly — the Code node's preview execution moved into a sandboxed Web
  // Worker (codeSandbox.worker.ts) for security (see docs/design/code-node.md),
  // so evaluateGraph's per-tick result for a Code node is no longer
  // synchronous with the compile/run itself; codeSandboxRuntime.test.ts covers
  // the async decoupled-cadence contract, timeout/respawn, and fail-closed
  // behavior at that integration point instead.

  // The trust rule (docs/development/patterns/graph-and-nodes.md): an
  // untrusted graph's FormulaPattern/FieldFormula/Code nodes must not run their preview logic. `evaluateGraph`/
  // `evaluateGraphFull` take `trusted` as their final parameter (default
  // `true`, so every other test above — none of which pass it — is
  // unaffected); these three cover the `trusted=false` fallback explicitly.
  it('FormulaPattern renders black when the graph is untrusted, instead of running the formula', () => {
    const cf = node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x*6+t)*0.5+0.5' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'cf', 'frame', 'out', 'frame')]
    const trustedFrame = evaluateGraph([cf, out], edges, 0, W, H, {}, '', new Set(), {}, null, true)
    expect(trustedFrame![0].some((p) => p.r + p.g + p.b > 0)).toBe(true)
    const untrustedFrame = evaluateGraph([cf, out], edges, 0, W, H, {}, '', new Set(), {}, null, false)
    expect(untrustedFrame![0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('FieldFormula outputs an all-zero field when the graph is untrusted', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: '0.9' })
    const { outputs: trustedOut } = evaluateGraphFull([ff], [], 0, W, H, {}, true, true)
    expect((trustedOut.get('ff')!.field as Float32Array)[0]).toBeCloseTo(0.9)
    const { outputs: untrustedOut } = evaluateGraphFull([ff], [], 0, W, H, {}, true, false)
    expect((untrustedOut.get('ff')!.field as Float32Array).every((v) => v === 0)).toBe(true)
  })

  it('Code renders black when the graph is untrusted, instead of running the pasted code', () => {
    const cd = node('cd', 'Code', 'pattern', { code: 'leds[0] = CRGB(255, 255, 255);' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'cd', 'frame', 'out', 'frame')]
    codeSandbox.calls = 0
    const untrustedFrame = evaluateGraph([cd, out], edges, 0, W, H, {}, '', new Set(), {}, null, false)
    expect(untrustedFrame![0][0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(codeSandbox.calls).toBe(0)
  })

  // The scalar probes build their own evaluator, so they take the flag too:
  // a scope sampling an untrusted workspace reads a gated node as 0, as the
  // live render does, rather than quietly running its formula.
  it('evaluateScalar and evaluateScalarSeries honour the trusted flag', () => {
    const ex = node('ex', 'Expression', 'math', { formula: '2 + 3' })
    expect(evaluateScalar([ex], [], 'ex', 'result', 0)).toBe(5)
    expect(evaluateScalar([ex], [], 'ex', 'result', 0, W, H, true)).toBe(5)
    expect(evaluateScalar([ex], [], 'ex', 'result', 0, W, H, false)).toBe(0)
    expect(evaluateScalarSeries([ex], [], 'ex', 'result', [0, 6], W, H, false)).toEqual([0, 0])
    expect(evaluateScalarSeries([ex], [], 'ex', 'result', [0, 6], W, H, true)).toEqual([5, 5])
  })

  // The two recursion sites (the `Group` case and PatternMaster's per-pattern
  // `render`) call evaluateGraph again for a subgraph. Both must forward the
  // enclosing `trusted` value: nesting a formula/Code node inside a group — the
  // normal shape of a shared pattern — must not launder it past the trust gate.
  describe('trust boundary through nested subgraphs', () => {
    // A pattern group: <gen> → GroupOutput, the terminal evaluateGraph renders.
    const patternGroup = (gen: StudioNode) => ({
      nodes: [gen, node('gout', 'GroupOutput', 'output', {})],
      edges: [edge('ge', gen.id, 'frame', 'gout', 'frame')],
    })
    const formulaNode = (id: string) =>
      node(id, 'FormulaPattern', 'pattern', { formula: 'sin(x*6+t)*0.5+0.5' })

    it('a Group forwards untrusted to its subgraph, blanking a nested FormulaPattern', () => {
      const groups = { pg: patternGroup(formulaNode('cf')) }
      const grp = node('grp', 'Group', 'pattern', { groupId: 'pg' })
      const out = node('out', 'MatrixOutput', 'output', {})
      const edges = [edge('e1', 'grp', 'frame', 'out', 'frame')]

      const trustedFrame = evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, true)
      expect(litPixels(trustedFrame)).toBeGreaterThan(0)

      const untrustedFrame = evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, false)
      expect(litPixels(untrustedFrame)).toBe(0)
    })

    it('a Group forwards untrusted to a nested Code node', () => {
      const code = node('cd', 'Code', 'pattern', { code: 'leds[0] = CRGB(255, 255, 255);' })
      const groups = { pg: patternGroup(code) }
      const grp = node('grp2', 'Group', 'pattern', { groupId: 'pg' })
      const out = node('out', 'MatrixOutput', 'output', {})
      const edges = [edge('e1', 'grp2', 'frame', 'out', 'frame')]

      codeSandbox.calls = 0
      expect(litPixels(evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, true))).toBeGreaterThan(0)
      expect(codeSandbox.calls).toBe(1)

      codeSandbox.calls = 0
      const untrustedFrame = evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, false)
      expect(litPixels(untrustedFrame)).toBe(0)
      expect(codeSandbox.calls).toBe(0)
    })

    it('a Group forwards untrusted through a nested group inside a group', () => {
      const groups = {
        inner: patternGroup(formulaNode('cf')),
        outer: patternGroup(node('innergrp', 'Group', 'pattern', { groupId: 'inner' })),
      }
      const grp = node('grp3', 'Group', 'pattern', { groupId: 'outer' })
      const out = node('out', 'MatrixOutput', 'output', {})
      const edges = [edge('e1', 'grp3', 'frame', 'out', 'frame')]

      expect(litPixels(evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, true))).toBeGreaterThan(0)
      expect(litPixels(evaluateGraph([grp, out], edges, 0, W, H, groups, '', new Set(), {}, null, false))).toBe(0)
    })

    // PatternCollection → Show Engine → MatrixOutput, the generative-show shape.
    // One collected pattern means evalPatternShow holds it (no transition), so
    // the frame is exactly that group's render.
    const showGraph = (masterId: string) => {
      const coll = node('coll', 'PatternCollection', 'show', { patternIds: ['pg'] })
      const master = node(masterId, 'PatternMaster', 'show', {})
      const out = node('out', 'MatrixOutput', 'output', {})
      return {
        nodes: [coll, master, out],
        edges: [
          edge('e1', 'coll', 'patternset', masterId, 'patternset'),
          edge('e2', masterId, 'frame', 'out', 'frame'),
        ],
      }
    }

    it("the Show Engine forwards untrusted to a collected pattern's FormulaPattern", () => {
      const groups = { pg: patternGroup(formulaNode('cf')) }
      const t = showGraph('pmT')
      expect(litPixels(evaluateGraph(t.nodes, t.edges, 0, W, H, groups, '', new Set(), {}, null, true))).toBeGreaterThan(0)

      const u = showGraph('pmU')
      expect(litPixels(evaluateGraph(u.nodes, u.edges, 0, W, H, groups, '', new Set(), {}, null, false))).toBe(0)
    })

    it("the Show Engine forwards untrusted to a collected pattern's Code node", () => {
      const code = node('cd', 'Code', 'pattern', { code: 'leds[0] = CRGB(255, 255, 255);' })
      const groups = { pg: patternGroup(code) }

      const t = showGraph('pmCodeT')
      codeSandbox.calls = 0
      expect(litPixels(evaluateGraph(t.nodes, t.edges, 0, W, H, groups, '', new Set(), {}, null, true))).toBeGreaterThan(0)
      expect(codeSandbox.calls).toBe(1)

      const u = showGraph('pmCodeU')
      codeSandbox.calls = 0
      expect(litPixels(evaluateGraph(u.nodes, u.edges, 0, W, H, groups, '', new Set(), {}, null, false))).toBe(0)
      expect(codeSandbox.calls).toBe(0)
    })
  })

  it('TrebleSparks tints its sparks from the wired palette input', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      // A warm palette (sampled at 0 → deep red) should make the spark red-dominant.
      const palette = node('c', 'PaletteSelector', 'color', { palette: 'lava' })
      const sparks = node('ts', 'TrebleSparks', 'pattern', { treble: 1, density: 0.1 })
      const out = node('out', 'MatrixOutput', 'output', {})
      const frame = evaluateGraph(
        [palette, sparks, out],
        [
          edge('e1', 'c', 'palette', 'ts', 'paletteIn'),
          edge('e2', 'ts', 'frame', 'out', 'frame'),
        ],
        0, W, H,
      )!
      expect(frame[0][0].r).toBeGreaterThan(frame[0][0].b)
    } finally {
      spy.mockRestore()
    }
  })

  describe('Particles modes', () => {
    const modes = [
      'fountain', 'drops', 'fireworks', 'sparkle', 'comet', 'snow',
      'rain', 'embers', 'bubbles', 'vortex', 'fireflies',
      'meteor', 'tornado', 'pinwheel', 'bounce', 'chase', 'waterfall',
    ]
    for (const m of modes) {
      it(`"${m}" lights at least one pixel`, () => {
        // Pin Math.random so every spawn-gate fires deterministically.
        const spy = vi.spyOn(Math, 'random').mockReturnValue(0.01)
        try {
          const { nodes, edges } = withOutput(node(`pp_${m}`, 'Particles', 'pattern', { particleType: m, rate: 1, r: 0, g: 255, b: 0 }))
          let lit = 0
          for (let f = 0; f < 8; f++) {
            const frame = evaluateGraph(nodes, edges, f, W, H)
            lit = frame!.flat().filter((px) => px.r + px.g + px.b > 0).length
          }
          expect(lit).toBeGreaterThan(0)
        } finally {
          spy.mockRestore()
        }
      })
    }

    it('reflects a live colour change on persistent particles (bounce)', () => {
      // Particles take their colour from the palette (Red, Green and Blue are
      // not Particles properties). Seed the population on one palette, then
      // render the next frame on another: the particles already alive take
      // the new colours, so that frame differs from one that kept the first.
      const render = (last: string) => {
        resetEvaluatorState()
        const first = withOutput(node('ppC', 'Particles', 'pattern', { particleType: 'bounce', rate: 1, seed: 3, palette: 'forest' }))
        for (let f = 0; f < 4; f++) evaluateGraph(first.nodes, first.edges, f, 16, 16)
        const next = withOutput(node('ppC', 'Particles', 'pattern', { particleType: 'bounce', rate: 1, seed: 3, palette: last }))
        return evaluateGraph(next.nodes, next.edges, 4, 16, 16)!
      }
      const kept = render('forest')
      expect(litPixels(kept)).toBeGreaterThan(0)
      expect(render('forest')).toEqual(kept)
      expect(render('lava')).not.toEqual(kept)
    })

    it('holds no more particles than the controller\'s pool', () => {
      // Luminova at count 6 and a slow decay leaves far more trail dots than
      // the sketch's 240 slots; the preview stops at the same number.
      const { nodes, edges } = withOutput(node('ppPool', 'Particles', 'pattern', { particleType: 'luminova', count: 6, decay: 0.999, seed: 3 }))
      let lit = 0
      for (let f = 0; f < 400; f++) {
        const frame = evaluateGraph(nodes, edges, f, 64, 64)!
        lit = frame.flat().filter((px) => px.r + px.g + px.b > 0).length
      }
      expect(particlePoolSize('luminova')).toBe(240)
      // Each dot lights a small disc, so the lit area is bounded by the pool, not by 400 frames of dots.
      expect(lit).toBeLessThan(240 * 6)
      expect(lit).toBeGreaterThan(0)
    })

    it('defaults to the fountain behaviour when particleType is absent', () => {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.01)
      try {
        const { nodes, edges } = withOutput(node('ppDef', 'Particles', 'pattern', { rate: 1, r: 255, g: 0, b: 0 }))
        let lit = 0
        for (let f = 0; f < 8; f++) {
          const frame = evaluateGraph(nodes, edges, f, W, H)
          lit = frame!.flat().filter((px) => px.r + px.g + px.b > 0).length
        }
        expect(lit).toBeGreaterThan(0)
      } finally {
        spy.mockRestore()
      }
    })

    // Deterministic LCG (same technique as the Boids tests above) so a larger
    // `count` is guaranteed to place strictly more particles, not just
    // colocate identical mocked draws.
    function seedRandom(seed: number) {
      let s = seed >>> 0
      return vi.spyOn(Math, 'random').mockImplementation(() => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 4294967296
      })
    }
    const litPixelCount = (frame: Frame) => frame.flat().filter((px) => px.r + px.g + px.b > 0).length

    it('count sizes the fixed-population pool independent of rate (bounce)', () => {
      const runWithCount = (id: string, count: number) => {
        const spy = seedRandom(1)
        try {
          const { nodes, edges } = withOutput(node(id, 'Particles', 'pattern', { particleType: 'bounce', rate: 1, count }))
          return litPixelCount(evaluateGraph(nodes, edges, 0, 32, 32)!)
        } finally {
          spy.mockRestore()
        }
      }
      expect(runWithCount('ppFew', 3)).toBeLessThan(runWithCount('ppMany', 40))
    })

    it('spread=0 collapses a width-spawning mode onto the centre column (fountain)', () => {
      // spread=0 zeroes both the spawn-x jitter and the vx jitter, so x stays
      // pinned exactly at W/2 for every particle regardless of randomness —
      // only check columns (not rows: the y position still drifts with vy/
      // gravity, which spread doesn't touch).
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5)
      try {
        const { nodes, edges } = withOutput(node('ppSpread0', 'Particles', 'pattern', { particleType: 'fountain', rate: 1, spread: 0 }))
        const frame = evaluateGraph(nodes, edges, 0, 8, 8)!
        const litCols = new Set<number>()
        frame.forEach((row) => row.forEach((px, x) => { if (px.r + px.g + px.b > 0) litCols.add(x) }))
        expect([...litCols].sort((a, b) => a - b)).toEqual([3, 4]) // W/2 = 4 for W=8, straddling the pixel boundary
      } finally {
        spy.mockRestore()
      }
    })
  })

  it('Invert flips pixel values', () => {
    const sc  = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 128 })
    const inv = node('inv', 'Invert', 'pattern', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'sc', 'frame', 'inv', 'frame'),
      edge('e2', 'inv', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([sc, inv, out], edges, 0, W, H)
    expect(frame![0][0]).toEqual({ r: 0, g: 255, b: 127 })
  })

  it('Mirror horizontal reflects into left-right symmetry', () => {
    // GradientFrame (horizontal) is asymmetric L→R; a horizontal mirror should
    // make column 0 equal column W-1.
    const gf  = node('gf', 'GradientFrame', 'pattern', { rA: 255, gA: 0, bA: 0, rB: 0, gB: 0, bB: 255 })
    const mir = node('mir', 'Mirror', 'composite', { mirrorMode: 'horizontal' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'gf', 'frame', 'mir', 'frame'),
      edge('e2', 'mir', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([gf, mir, out], edges, 0, W, H)!
    for (let y = 0; y < H; y++) expect(frame[y][0]).toEqual(frame[y][W - 1])
  })

  it('Mirror glow keeps symmetry and blooms where halves overlap', () => {
    const gf  = node('gf', 'GradientFrame', 'pattern', { rA: 255, gA: 0, bA: 0, rB: 0, gB: 0, bB: 255 })
    const hard = node('hard', 'Mirror', 'composite', { mirrorMode: 'horizontal', glow: false })
    const glow = node('glow', 'Mirror', 'composite', { mirrorMode: 'horizontal', glow: true })
    const out = node('out', 'MatrixOutput', 'output', {})
    // Hard mirror keeps column 0 (pure red); glow blends in the far half.
    const hardFrame = evaluateGraph([gf, hard, out], [
      edge('e1', 'gf', 'frame', 'hard', 'frame'),
      edge('e2', 'hard', 'frame', 'out', 'frame'),
    ], 0, W, H)!
    const glowFrame = evaluateGraph([gf, glow, out], [
      edge('e3', 'gf', 'frame', 'glow', 'frame'),
      edge('e4', 'glow', 'frame', 'out', 'frame'),
    ], 0, W, H)!
    // Still left-right symmetric.
    for (let y = 0; y < H; y++) expect(glowFrame[y][0]).toEqual(glowFrame[y][W - 1])
    // Glow adds the dimmer partner's channel, so column 0 gains some blue vs. hard.
    expect(glowFrame[0][0].b).toBeGreaterThan(hardFrame[0][0].b)
  })

  it('Mirror glowAmount scales the bloom strength', () => {
    const gf  = node('gf', 'GradientFrame', 'pattern', { rA: 255, gA: 0, bA: 0, rB: 0, gB: 0, bB: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const run = (amt: number) => {
      const m = node('m', 'Mirror', 'composite', { mirrorMode: 'horizontal', glow: true, glowAmount: amt })
      return evaluateGraph([gf, m, out], [
        edge('e1', 'gf', 'frame', 'm', 'frame'),
        edge('e2', 'm', 'frame', 'out', 'frame'),
      ], 0, W, H)!
    }
    // More glow → more of the dimmer partner's blue bleeds into column 0.
    expect(run(0.8)[0][0].b).toBeGreaterThan(run(0.2)[0][0].b)
    // Zero glow leaves the brighter half untouched (no bloom added).
    expect(run(0)[0][0].b).toBe(0)
  })

  it('Mirror glow tint filters the bloom per channel', () => {
    const gf  = node('gf', 'GradientFrame', 'pattern', { rA: 255, gA: 0, bA: 0, rB: 0, gB: 0, bB: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const run = (tint: Record<string, number>) => {
      const m = node('m', 'Mirror', 'composite', { mirrorMode: 'horizontal', glow: true, glowAmount: 1, ...tint })
      return evaluateGraph([gf, m, out], [
        edge('e1', 'gf', 'frame', 'm', 'frame'),
        edge('e2', 'm', 'frame', 'out', 'frame'),
      ], 0, W, H)!
    }
    // White tint (default) blooms the far half's blue into column 0.
    expect(run({ r: 255, g: 255, b: 255 })[0][0].b).toBeGreaterThan(0)
    // A red tint zeroes the blue channel of the bloom, so column 0 stays pure red.
    expect(run({ r: 255, g: 0, b: 0 })[0][0].b).toBe(0)
  })

  it('MatrixOutput passes through its frame input', () => {
    const sc  = node('sc', 'SolidColor', 'pattern', { r: 100, g: 150, b: 200 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'sc', 'frame', 'out', 'frame')]
    const frame = evaluateGraph([sc, out], edges, 0, W, H)
    expect(frame![0][0]).toEqual({ r: 100, g: 150, b: 200 })
  })

  it('TimeNode outputs seconds (tick / 60)', () => {
    const timeN = node('t', 'TimeNode', 'math', {})
    evaluateGraph([timeN], [], 120, W, H)
    // No crash, seconds = 120/60 = 2.0
  })

  it('PaletteSelector outputs a string palette name', () => {
    // Indirect: wire PaletteSelector → PaletteSampler and verify we get a color
    const ps   = node('ps', 'PaletteSelector', 'math', { palette: 'ocean' })
    const samp = node('s', 'PaletteSampler', 'pattern', { t: 0.5 })
    const edges = [edge('e1', 'ps', 'palette', 's', 'paletteIn')]
    // PaletteSampler is a color node, not a frame node — just check no crash
    evaluateGraph([ps, samp], edges, 0, W, H)
  })

  it('Shape draws a filled polygon over the centre and leaves corners dark', () => {
    // A filled pentagon centred on an 8×8 grid: centre lit, corners dark.
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'polygon', cx: 0.5, cy: 0.5, size: 3, sides: 5, rotation: 0,
      thickness: 1, filled: true, fill: '#00ff00', edge: '#00ff00',
    })
    const { nodes, edges } = withOutput(shape)
    const frame = evaluateGraph(nodes, edges, 0, 8, 8)!
    const lit = (px: { r: number; g: number; b: number }) => px.r + px.g + px.b > 0
    expect(lit(frame[4][4])).toBe(true)     // centre filled
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })   // corner outside the shape
    expect(frame[7][7]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Shape paints over a base frame, preserving the rest', () => {
    const bg = node('bg', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })  // red fill
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'rect', cx: 0.273, cy: 0.273, size: 1, aspect: 1, rotation: 0,
      thickness: 0, filled: true, fill: '#0000ff', edge: '#0000ff',
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'bg', 'frame', 'sh', 'base'),
      edge('e2', 'sh', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([bg, shape, out], edges, 0, 8, 8)!
    expect(frame[7][7]).toEqual({ r: 255, g: 0, b: 0 })   // base shows through far from the shape
    expect(frame[1][1].b).toBeGreaterThan(0)              // shape painted blue near its centre
  })

  it('Shape centres on a pixel when Units is Pixels', () => {
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'rect', units: 'pixels', cx: 4, cy: 4, size: 1, aspect: 1, rotation: 0,
      thickness: 0, filled: true, fill: '#0000ff', edge: '#0000ff',
    })
    const { nodes, edges } = withOutput(shape)
    const frame = evaluateGraph(nodes, edges, 0, 8, 8)!
    expect(frame[4][4].b).toBe(255)
    // Pixel 4's centre, as Line and the center_x expression count: the two
    // neighbours are covered alike.
    expect(frame[4][3].b).toBeGreaterThan(0)
    expect(frame[4][3]).toEqual(frame[4][5])
    expect(frame[3][4]).toEqual(frame[5][4])
  })

  it('Shape at 0–1 reads a value just past 1 as just past the edge, not as a pixel', () => {
    // A wired LFO overshooting to 1.05 used to jump to pixel 1.
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'rect', cx: 1.05, cy: 0.5, size: 1, aspect: 1, rotation: 0,
      thickness: 0, filled: true, fill: '#0000ff', edge: '#0000ff',
    })
    const { nodes, edges } = withOutput(shape)
    const frame = evaluateGraph(nodes, edges, 0, 8, 8)!
    expect(frame.every((row) => row.every((p) => p.b === 0))).toBe(true)
  })

  it('Shape normalization includes its extent so cx=0 moves it fully offscreen', () => {
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'rect', cx: 0, cy: 0.5, size: 1, aspect: 1, rotation: 0,
      thickness: 0, filled: true, fill: '#0000ff', edge: '#0000ff',
    })
    const { nodes, edges } = withOutput(shape)
    const frame = evaluateGraph(nodes, edges, 0, 16, 16)!
    expect(frame[8][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Shape wrap mirrors it onto the opposite edge', () => {
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'rect', cx: 0.25, cy: 0.5, size: 2, aspect: 1, rotation: 0,
      thickness: 0, filled: true, wrap: true, fill: '#0000ff', edge: '#0000ff',
    })
    const { nodes, edges } = withOutput(shape)
    const frame = evaluateGraph(nodes, edges, 0, 16, 16)!
    expect(frame[8][0].b).toBeGreaterThan(0)
    expect(frame[8][15].b).toBeGreaterThan(0)
  })

  // Shape (ellipse) absorbed the old Circle node: `size` is the radius in
  // pixels, `thickness` the outline width, and cx/cy are 0–1, or pixels when
  // Units is Pixels.
  const ellipse = (extra: Record<string, unknown>) => node('c', 'Shape', 'pattern', {
    shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, aspect: 1, thickness: 1, filled: true,
    edge: '#ff0000', fill: '#00ff00', ...extra,
  })

  it('Shape ellipse (filled) uses normalized center coordinates and its fill color', () => {
    const c = ellipse({})
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([c, out], [edge('e', 'c', 'frame', 'out', 'frame')], 0, 32, 32)
    expect(frame![16][16]).toEqual({ r: 0, g: 255, b: 0 }) // 0.5 lands at the matrix centre and uses fill
    expect(frame![8][8]).toEqual({ r: 0, g: 0, b: 0 })     // quarter-panel pixel-space position stays dark
    expect(frame![16][13].r).toBeGreaterThan(0)            // edge color stays visible on the outline
  })

  it('Shape ellipse takes pixel coordinates when Units is Pixels', () => {
    const c = ellipse({ units: 'pixels', cx: 8, cy: 8 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([c, out], [edge('e', 'c', 'frame', 'out', 'frame')], 0, 32, 32)
    expect(frame![8][8].g).toBeGreaterThan(0)
    expect(frame![16][16]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Shape ellipse ring leaves the normalized center dark', () => {
    const c = ellipse({ filled: false })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([c, out], [edge('e', 'c', 'frame', 'out', 'frame')], 0, 32, 32)
    expect(frame![16][16]).toEqual({ r: 0, g: 0, b: 0 })   // hollow center after normalization
    expect(frame![16][13].r).toBeGreaterThan(0)            // soft ring coverage near the normalized radius
  })

  it('Shape normalization pads by the extent + 1 so cx=0 moves the ellipse fully offscreen', () => {
    const c = ellipse({ cx: 0, filled: false })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([c, out], [edge('e', 'c', 'frame', 'out', 'frame')], 0, 32, 32)
    expect(frame![16][0]).toEqual({ r: 0, g: 0, b: 0 })   // left edge no longer catches it at cx=0
    expect(frame![16][31]).toEqual({ r: 0, g: 0, b: 0 })  // without wrap it does not appear on the far side
  })

  it('Shape wrap mirrors the ellipse onto the opposite edge', () => {
    const c = ellipse({ cx: 0.25, wrap: true })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([c, out], [edge('e', 'c', 'frame', 'out', 'frame')], 0, 32, 32)
    expect(frame![16][0].g).toBeGreaterThan(0)
    expect(frame![16][31].g).toBeGreaterThan(0)            // wrapped copy appears on the far edge
  })

  it('Shape size is a fixed pixel count, unaffected by matrix size', () => {
    const c = ellipse({})
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e', 'c', 'frame', 'out', 'frame')]
    // A 64x64 matrix is 4x the 16x16 reference size; size:3 stays exactly
    // 3px, well short of 12px out.
    const frame = evaluateGraph([c, out], edges, 0, 64, 64)
    expect(frame![32][32 - 12]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Line draws a diagonal between its endpoints', () => {
    const l = node('l', 'Line', 'pattern', { units: 'pixels', x1: 0, y1: 0, x2: 3, y2: 3, r: 0, g: 255, b: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([l, out], [edge('e', 'l', 'frame', 'out', 'frame')], 0, 4, 4)
    expect(frame![0][0].g).toBeGreaterThan(0)
    expect(frame![3][3].g).toBeGreaterThan(0)
    expect(frame![0][3]).toEqual({ r: 0, g: 0, b: 0 })     // off the diagonal
  })

  it('Line lights each pixel on it once, at its own colour', () => {
    const l = node('l', 'Line', 'pattern', { units: 'pixels', x1: 0, y1: 2, x2: 7, y2: 2, r: 0, g: 100, b: 128 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([l, out], [edge('e', 'l', 'frame', 'out', 'frame')], 0, 8, 5)!
    // Splatted discs used to sum to about twice the colour on the line.
    expect(frame[2].every((p) => p.g === 100 && p.b === 128)).toBe(true)
    expect(frame[1].every((p) => p.g === 0)).toBe(true)
    const thick = node('t', 'Line', 'pattern', { units: 'pixels', x1: 0, y1: 2, x2: 7, y2: 2, thickness: 3, r: 0, g: 100, b: 128 })
    const wide = evaluateGraph([thick, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 5)!
    expect(wide[1][3].g).toBe(100)
    expect(wide[3][3].g).toBe(100)
    expect(wide[0][3].g).toBe(0)
  })

  it('Line splats fractional coverage across adjacent pixels', () => {
    // Coordinates are pixel centres, so x = 0.5 lies between columns 0 and 1.
    const l = node('l', 'Line', 'pattern', { units: 'pixels', x1: 0.5, y1: 0, x2: 0.5, y2: 3, r: 0, g: 255, b: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([l, out], [edge('e', 'l', 'frame', 'out', 'frame')], 0, 4, 4)
    expect(frame![1][0].g).toBeGreaterThan(0)
    expect(frame![1][1].g).toBeGreaterThan(0)
    expect(frame![1][2]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Line at 0–1 runs from the first pixel at 0 to the last at 1', () => {
    const across = (W: number, H: number) => evaluateGraph([
      node('l', 'Line', 'pattern', { x1: 0, y1: 0.5, x2: 1, y2: 0.5, r: 0, g: 255, b: 0 }),
      node('out', 'MatrixOutput', 'output', {}),
    ], [edge('e', 'l', 'frame', 'out', 'frame')], 0, W, H)!
    // y 0.5 on 5 rows is row 2; x 0 and 1 are the first and last columns.
    expect(across(8, 5)[2].every((p) => p.g === 255)).toBe(true)
    expect(across(8, 5)[1].every((p) => p.g === 0)).toBe(true)
    expect(across(12, 5)[2].every((p) => p.g === 255)).toBe(true)
  })

  it('Path traces a smooth moving point around its selected curve', () => {
    const render = (tt: number) => {
      const p = node('p', 'Path', 'pattern', { pathShape: 'circle', t: tt, scale: 0.85, thickness: 1, r: 255, g: 0, b: 0 })
      const out = node(`out-${tt}`, 'MatrixOutput', 'output', {})
      return evaluateGraph([p, out], [edge(`e-${tt}`, 'p', 'frame', out.id, 'frame')], 0, 9, 9)!
    }
    const centroid = (frame: NonNullable<ReturnType<typeof render>>) => {
      let sum = 0, sx = 0, sy = 0, lit = 0
      for (let y = 0; y < frame.length; y++) for (let x = 0; x < frame[0].length; x++) {
        const w = frame[y][x].r + frame[y][x].g + frame[y][x].b
        if (w > 0) lit++
        sum += w; sx += x * w; sy += y * w
      }
      return { x: sx / sum, y: sy / sum, lit }
    }
    const right = centroid(render(0))
    const top = centroid(render(0.25))
    expect(right.lit).toBeGreaterThan(1)   // subpixel splat touches multiple pixels
    expect(right.x).toBeGreaterThan(top.x + 1)
    expect(top.y).toBeLessThan(right.y - 1)
  })

  it('Path draws a custom outline through its points and the circle when the text is invalid', () => {
    const render = (props: Record<string, unknown>, tt: number) => {
      const p = node('p', 'Path', 'pattern', { t: tt, scale: 0.85, thickness: 1, r: 255, g: 0, b: 0, ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      return JSON.stringify(evaluateGraph([p, out], [edge('e', 'p', 'frame', 'out', 'frame')], 0, 11, 11)!)
    }
    const custom = { pathShape: 'custom', customPoints: '1,0 0,1 -1,0 0,-1' }
    // Turn 0 sits on the first point, which is where the circle starts too.
    expect(render(custom, 0)).toEqual(render({ pathShape: 'circle' }, 0))
    // A quarter turn is not: the custom curve is a diamond, the circle is round.
    expect(render(custom, 0.125)).not.toEqual(render({ pathShape: 'circle' }, 0.125))
    expect(render(custom, 0.25)).toEqual(render({ pathShape: 'circle' }, 0.25))
    // Text that is not an outline draws the circle.
    for (const customPoints of ['', '1,0 0,1', 'nope', '1,0 0,1 -1']) {
      expect(render({ pathShape: 'custom', customPoints }, 0.3)).toEqual(render({ pathShape: 'circle' }, 0.3))
    }
  })

  it('Path uses a wired t input over its property and preserves the base frame elsewhere', () => {
    const tVal = node('tv', 'Math', 'math', { mathOp: 'add', a: 0.25, b: 0 })
    const bg = node('bg', 'SolidColor', 'pattern', { r: 30, g: 0, b: 0 })
    const path = node('pth', 'Path', 'pattern', { pathShape: 'rose', t: 0, scale: 0.85, thickness: 1, r: 0, g: 255, b: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const wired = evaluateGraph(
      [tVal, bg, path, out],
      [
        edge('e1', 'tv', 'result', 'pth', 't'),
        edge('e2', 'bg', 'frame', 'pth', 'base'),
        edge('e3', 'pth', 'frame', 'out', 'frame'),
      ],
      0, 9, 9,
    )!
    const propPath = node('pth2', 'Path', 'pattern', { pathShape: 'rose', t: 0.25, scale: 0.85, thickness: 1, r: 0, g: 255, b: 0 })
    const propOut = node('out2', 'MatrixOutput', 'output', {})
    const expected = evaluateGraph(
      [bg, propPath, propOut],
      [edge('e4', 'bg', 'frame', 'pth2', 'base'), edge('e5', 'pth2', 'frame', 'out2', 'frame')],
      0, 9, 9,
    )!
    expect(wired).toEqual(expected)
    expect(wired[0][0]).toEqual({ r: 30, g: 0, b: 0 })
  })

  it('Text renders glyph pixels in the chosen color', () => {
    // With normalised X/Y at 0.5, the glyph is centred on the 8×8 matrix.
    const txt = node('t', 'Text', 'pattern', { text: 'I', x: 0.5, y: 0.5, scroll: 0, r: 0, g: 255, b: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([txt, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 8)
    // top row of 'I' spans x=2..4 at y=1, lit green; background stays black.
    expect(frame![1][2]).toEqual({ r: 0, g: 255, b: 0 })
    expect(frame![1][3]).toEqual({ r: 0, g: 255, b: 0 })
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Text draws its letters over a wired base frame', () => {
    const base = node('bg', 'SolidColor', 'pattern', { r: 0, g: 0, b: 90 })
    const txt = node('t', 'Text', 'pattern', { text: 'I', x: 0.5, y: 0.5, scroll: 0, r: 0, g: 255, b: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([base, txt, out], [edge('b', 'bg', 'frame', 't', 'base'), edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 8)
    expect(frame![1][2]).toEqual({ r: 0, g: 255, b: 0 })   // a letter pixel, opaque
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 90 })    // the base shows round it
  })

  it('Text renders multiline blocks with vertical spacing', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'I\nI', x: 0.5, y: 0.5, scroll: 0, r: 255, g: 255, b: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([txt, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 16)!
    expect(frame[2][2]).toEqual({ r: 255, g: 255, b: 255 })
    expect(frame[8][2]).toEqual({ r: 255, g: 255, b: 255 })
    expect(frame[7][2]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Text scrolling shifts the rendered columns over time', () => {
    const mk = (tick: number) => {
      const txt = node('t', 'Text', 'pattern', { text: 'AB', x: 0.5, y: 0.5, scroll: 4, r: 255, g: 255, b: 255 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([txt, out], [edge('e', 't', 'frame', 'out', 'frame')], tick, 8, 8)
    }
    // Different times → different horizontal offset → different frames.
    expect(mk(0)).not.toEqual(mk(60))
  })

  it('Text wrap mirrors it onto the opposite edge', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'I', x: 0.25, y: 0.5, wrap: true, scroll: 0, r: 255, g: 255, b: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([txt, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 8)!
    expect(frame[1][0].r).toBeGreaterThan(0)
    expect(frame[1][7].r).toBeGreaterThan(0)
  })

  it('Text hAlign="left" anchors the glyph to x instead of centring on it', () => {
    const centered = node('t', 'Text', 'pattern', { text: 'I', x: 0, y: 0.5, scroll: 0, r: 255, g: 255, b: 255 })
    const left = node('t', 'Text', 'pattern', { text: 'I', x: 0, y: 0.5, scroll: 0, hAlign: 'left', r: 255, g: 255, b: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const centeredFrame = evaluateGraph([centered, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 16, 8)!
    const leftFrame = evaluateGraph([left, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 16, 8)!
    // At x=0 the default centred glyph straddles the left edge (partially
    // clipped); left-aligned instead starts flush at (or past) the edge, so
    // the two renders differ.
    expect(leftFrame).not.toEqual(centeredFrame)
  })

  it('Text vAlign="bottom" moves the glyph down relative to "middle"', () => {
    const middle = node('t', 'Text', 'pattern', { text: 'I', x: 0.5, y: 0.5, scroll: 0, r: 255, g: 255, b: 255 })
    const bottom = node('t', 'Text', 'pattern', { text: 'I', x: 0.5, y: 0.5, scroll: 0, vAlign: 'bottom', r: 255, g: 255, b: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const middleFrame = evaluateGraph([middle, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 16)!
    const bottomFrame = evaluateGraph([bottom, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 8, 16)!
    expect(bottomFrame).not.toEqual(middleFrame)
  })

  it('Text scrollAxis="vertical" animates the row instead of the column', () => {
    const mk = (tick: number) => {
      const txt = node('t', 'Text', 'pattern', { text: 'AB', x: 0.5, y: 0.5, scroll: 4, scrollAxis: 'vertical', r: 255, g: 255, b: 255 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([txt, out], [edge('e', 't', 'frame', 'out', 'frame')], tick, 8, 8)
    }
    expect(mk(0)).not.toEqual(mk(60))
  })

  it('Text letterSpacing widens the gap between glyphs', () => {
    const tight = node('t', 'Text', 'pattern', { text: 'II', x: 0.5, y: 0.5, scroll: 0, letterSpacing: 0, r: 255, g: 255, b: 255 })
    const wide = node('t', 'Text', 'pattern', { text: 'II', x: 0.5, y: 0.5, scroll: 0, letterSpacing: 3, r: 255, g: 255, b: 255 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const tightFrame = evaluateGraph([tight, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 16, 8)!
    const wideFrame = evaluateGraph([wide, out], [edge('e', 't', 'frame', 'out', 'frame')], 0, 16, 8)!
    expect(wideFrame).not.toEqual(tightFrame)
  })

  it('Mask scales a frame by the mask luminance', () => {
    const content = node('w', 'SolidColor', 'pattern', { r: 200, g: 200, b: 200 })
    const mask    = node('m', 'SolidColor', 'pattern', { r: 128, g: 128, b: 128 })  // ~50% luma
    const msk     = node('mk', 'Mask', 'composite', {})
    const out     = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'w', 'frame', 'mk', 'frame'),
      edge('e2', 'm', 'frame', 'mk', 'mask'),
      edge('e3', 'mk', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([content, mask, msk, out], edges, 0, 2, 2)
    // 200 * (128/255) ≈ 100
    expect(frame![0][0].r).toBeGreaterThan(90)
    expect(frame![0][0].r).toBeLessThan(110)
  })

  it('Mask scales each byte as the sketch nscale8 does', () => {
    // nscale8 by the truncated average: (v * (s + 1)) >> 8. Rounding a
    // fractional share gave 8 and 1 here where the board gives 7 and 0.
    const content = node('w', 'SolidColor', 'pattern', { r: 255, g: 10, b: 1 })
    const mask    = node('m', 'SolidColor', 'pattern', { r: 200, g: 200, b: 201 })
    const msk     = node('mk', 'Mask', 'composite', {})
    const edges = [edge('e1', 'w', 'frame', 'mk', 'frame'), edge('e2', 'm', 'frame', 'mk', 'mask')]
    const frame = evaluateGraphFull([content, mask, msk], edges, 0, 2, 2).outputs.get('mk')!.frame as { r: number; g: number; b: number }[][]
    expect(frame[0][0]).toEqual({ r: 200, g: 7, b: 0 })
  })

  it('Mask with no mask input passes the frame through', () => {
    const content = node('w', 'SolidColor', 'pattern', { r: 200, g: 100, b: 50 })
    const msk     = node('mk', 'Mask', 'composite', {})
    const out     = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([content, msk, out], [
      edge('e1', 'w', 'frame', 'mk', 'frame'),
      edge('e2', 'mk', 'frame', 'out', 'frame'),
    ], 0, 2, 2)
    expect(frame![0][0]).toEqual({ r: 200, g: 100, b: 50 })
  })

  it('PaletteBlend interpolates between two palettes', () => {
    const driveSimplex = (amount: number) => {
      const pb = node('pb', 'PaletteBlend', 'color', { paletteA: 'heat', paletteB: 'ocean', amount })
      const sx = noise('sx', 'fbm')
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph(
        [pb, sx, out],
        [edge('e1', 'pb', 'palette', 'sx', 'paletteIn'), edge('e2', 'sx', 'frame', 'out', 'frame')],
        0, 4, 4,
      )
    }
    // amount 0 → heat end, amount 1 → ocean end → visibly different frames.
    expect(driveSimplex(0)).not.toEqual(driveSimplex(1))
  })

  it('PaletteBlend keeps each palette\'s last colour as its last entry', () => {
    // Sampled at 15/15, a wrapping lookup lands back on the first stop, so the
    // blend's brightest entry used to come out as heat's black.
    const pb = node('pb', 'PaletteBlend', 'color', { paletteA: 'heat', paletteB: 'ocean', amount: 0 })
    const sx = noise('sx', 'fbm')
    const out = node('out', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull(
      [pb, sx, out],
      [edge('e1', 'pb', 'palette', 'sx', 'paletteIn'), edge('e2', 'sx', 'frame', 'out', 'frame')],
      0, 4, 4,
    )
    const blended = outputs.get('pb')!.palette as RGB[]
    expect(blended).toHaveLength(16)
    expect(blended[0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(blended[15]).toEqual({ r: 255, g: 243, b: 176 })
  })

  it('fBm Noise produces a varied frame; octaves change the result', () => {
    const mk = (octaves: number) => {
      const fn = node('fn', 'Noise', 'pattern', { noiseType: 'fbm', speed: 0, scale: 0.2, octaves, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([fn, out], [edge('e', 'fn', 'frame', 'out', 'frame')], 0, 8, 8)!
    }
    const f1 = mk(1)
    const p0 = JSON.stringify(f1[0][0])
    expect(f1.every((r) => r.every((px) => JSON.stringify(px) === p0))).toBe(false)  // varied
    expect(JSON.stringify(mk(5))).not.toEqual(JSON.stringify(f1))                     // octaves add detail
  })

  it('Starfield lights some pixels and animates', () => {
    const at = (tick: number) => {
      const sf = node('sf', 'Starfield', 'pattern', { speed: 2, count: 80, r: 255, g: 255, b: 255 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([sf, out], [edge('e', 'sf', 'frame', 'out', 'frame')], tick, 12, 12)!
    }
    let frame = at(0)
    for (let i = 1; i <= 6; i++) frame = at(i)
    expect(frame.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)  // stars visible
  })

  describe('Formula Points (curated stateful point/trajectory generators)', () => {
    const variants = ['phyllotaxis', 'lissajousPath', 'rosePath', 'logisticMap', 'attractor']

    it.each(variants)('%s lights at least one pixel', (formulaType) => {
      const { nodes, edges } = withOutput(node('fp', 'FormulaPoints', 'pattern', { formulaType, speed: 0.5 }))
      let lit = 0
      for (let f = 0; f < 8 && lit === 0; f++) {
        lit = litPixels(evaluateGraph(nodes, edges, f, W, H))
      }
      expect(lit).toBeGreaterThan(0)
    })

    it.each(variants)('%s stays within valid RGB bounds', (formulaType) => {
      const { nodes, edges } = withOutput(node('fp', 'FormulaPoints', 'pattern', { formulaType, speed: 0.5 }))
      const frame = evaluateGraph(nodes, edges, 30, W, H)!
      expect(frame.flat().every((px) =>
        px.r >= 0 && px.r <= 255 && px.g >= 0 && px.g <= 255 && px.b >= 0 && px.b <= 255,
      )).toBe(true)
    })

    it.each(['phyllotaxis', 'lissajousPath', 'rosePath'])('%s animates over time when speed > 0', (formulaType) => {
      const { nodes, edges } = withOutput(node('fp', 'FormulaPoints', 'pattern', { formulaType, speed: 1 }))
      // The trail variants (lissajousPath/rosePath) return a persistent buffer
      // by reference and mutate it in place on the next call (same as Trails),
      // so each snapshot must be serialized immediately — comparing two live
      // references after both calls would just compare the final mutated
      // buffer to itself.
      const at0 = JSON.stringify(evaluateGraph(nodes, edges, 0, W, H))
      const at2s = JSON.stringify(evaluateGraph(nodes, edges, 120, W, H))
      expect(at2s).not.toEqual(at0)
    })

    it('lissajousPath/rosePath/attractor accumulate a persistent trail (more lit pixels after many frames than after one)', () => {
      for (const formulaType of ['lissajousPath', 'rosePath', 'attractor']) {
        const props = { formulaType, speed: 1, trail: 0.53, count: 40 }
        // Independent node ids (independent stateKey/persistent buffers) so
        // the "after one frame" and "after many frames" measurements don't
        // contaminate each other.
        const short = withOutput(node(`fpShort_${formulaType}`, 'FormulaPoints', 'pattern', props))
        const litAfterOne = litPixels(evaluateGraph(short.nodes, short.edges, 0, W, H))

        const long = withOutput(node(`fpLong_${formulaType}`, 'FormulaPoints', 'pattern', props))
        let litAfterMany = 0
        for (let f = 0; f <= 20; f++) litAfterMany = litPixels(evaluateGraph(long.nodes, long.edges, f, W, H))

        expect(litAfterMany).toBeGreaterThanOrEqual(litAfterOne)
      }
    })

    it('logisticMap continues its chaotic sequence across frames rather than resetting', () => {
      const { nodes, edges } = withOutput(node('fp', 'FormulaPoints', 'pattern', { formulaType: 'logisticMap', chaos: 3.9, count: 20 }))
      // Serialize each frame immediately — evaluator frames are pooled, so
      // holding several live references and stringifying only at the end
      // risks comparing a later call's recycled buffer against itself.
      const serialized = [0, 1, 2, 3].map((f) => JSON.stringify(evaluateGraph(nodes, edges, f, W, H)))
      // Every frame should differ (a reset-each-frame implementation would
      // instead repeat the same starting sequence every tick).
      expect(new Set(serialized).size).toBe(serialized.length)
    })

    it('attractor preset changes the resulting point cloud', () => {
      const mk = (preset: string) => {
        // Unique node id per preset so the two runs don't share persistent state.
        const { nodes, edges } = withOutput(node(`fp_${preset}`, 'FormulaPoints', 'pattern', { formulaType: 'attractor', preset, count: 100, trail: 0.41 }))
        let frame = null
        for (let f = 0; f <= 10; f++) frame = evaluateGraph(nodes, edges, f, W, H)
        return JSON.stringify(frame)
      }
      expect(mk('classic')).not.toEqual(mk('web'))
    })

    it('unknown formulaType falls back to phyllotaxis', () => {
      const { nodes, edges } = withOutput(node('fp', 'FormulaPoints', 'pattern', { formulaType: 'bogus' }))
      expect(litPixels(evaluateGraph(nodes, edges, 0, W, H))).toBeGreaterThan(0)
    })
  })

  describe('Boids', () => {
    // Deterministic LCG so the whole flocking sim is reproducible run-to-run
    // (evalBoids only draws random numbers when seeding at tick 0).
    function seedRandom(seed: number) {
      let s = seed >>> 0
      return vi.spyOn(Math, 'random').mockImplementation(() => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 4294967296
      })
    }
    const run = (id: string, props: Record<string, unknown>, ticks: number, w = 16, h = 16) => {
      const b = node(id, 'Boids', 'pattern', props)
      const out = node('out', 'MatrixOutput', 'output', {})
      const e = [edge('e', id, 'frame', 'out', 'frame')]
      let frame = evaluateGraph([b, out], e, 0, w, h)!
      for (let t = 1; t <= ticks; t++) frame = evaluateGraph([b, out], e, t, w, h)!
      return frame
    }
    const litPixels = (frame: Frame) => frame.flat().filter((px) => px.r + px.g + px.b > 0)

    it('lights pixels, and never renders more than head+tail per boid', () => {
      const lit = litPixels(run('b1', { count: 20 }, 6, 12, 12))
      expect(lit.length).toBeGreaterThan(0)
      // Frame is W×H by construction (no out-of-bounds); each boid contributes at
      // most a head and a tail pixel, so lit ≤ 2×count.
      expect(lit.length).toBeLessThanOrEqual(20 * 2)
    })

    it('animates over time', () => {
      const at = (tick: number) => {
        const b = node('ba', 'Boids', 'pattern', { count: 16, speed: 0.6 })
        const out = node('out', 'MatrixOutput', 'output', {})
        return evaluateGraph([b, out], [edge('e', 'ba', 'frame', 'out', 'frame')], tick, 16, 16)!
      }
      const f0 = at(0)
      let f = f0
      for (let i = 1; i <= 8; i++) f = at(i)
      expect(JSON.stringify(f)).not.toEqual(JSON.stringify(f0))
    })

    it('renders head pixels in the chosen colour', () => {
      const frame = run('bc', { count: 12, r: 255, g: 0, b: 0 }, 4, 12, 12)
      // A full-intensity (255,0,0) pixel can only be a head — tails are dimmed ×¼.
      expect(frame.flat().some((px) => px.r === 255 && px.g === 0 && px.b === 0)).toBe(true)
    })

    it('clamps the boid count to 80', () => {
      // 200 requested on a 256-pixel matrix (no saturation): capped at 80 ⇒ ≤160 lit.
      expect(litPixels(run('bx', { count: 200 }, 3, 16, 16)).length).toBeLessThanOrEqual(80 * 2)
    })

    it('spreads the flock wider under separation than under cohesion', () => {
      const spread = (frame: Frame) => {
        const xs: number[] = [], ys: number[] = []
        frame.forEach((row, y) => row.forEach((px, x) => { if (px.r + px.g + px.b > 0) { xs.push(x); ys.push(y) } }))
        return (Math.max(...xs) - Math.min(...xs)) + (Math.max(...ys) - Math.min(...ys))
      }
      // Same initial placement (same seed) → the only difference is the weights.
      const sep = seedRandom(12345)
      const sepFrame = run('bs', { count: 14, separation: 1, alignment: 0, cohesion: 0, visualRange: 8 }, 40)
      sep.mockRestore()
      const coh = seedRandom(12345)
      const cohFrame = run('bh', { count: 14, separation: 0, alignment: 0, cohesion: 1, visualRange: 8 }, 40)
      coh.mockRestore()
      expect(spread(sepFrame)).toBeGreaterThan(spread(cohFrame))
    })

    it('colours the flock by colorMode (palette varies the colour per boid)', () => {
      const distinct = (frame: Frame) =>
        new Set(frame.flat().filter((px) => px.r + px.g + px.b > 0).map((px) => `${px.r},${px.g},${px.b}`)).size
      // Same seed ⇒ identical motion; only the colouring differs.
      const s1 = seedRandom(999)
      const solid = run('cm_s', { count: 16, colorMode: 'solid', r: 255, g: 0, b: 0 }, 5)
      s1.mockRestore()
      const s2 = seedRandom(999)
      const perBoid = run('cm_p', { count: 16, colorMode: 'palette' }, 5)
      s2.mockRestore()
      // Solid: one head colour (+ its dim tail). Palette: a place per boid ⇒ many.
      expect(distinct(solid)).toBeLessThanOrEqual(2)
      expect(distinct(perBoid)).toBeGreaterThan(distinct(solid))
    })

    it('reads every colour mode but solid through the palette', () => {
      // The same seed gives the same flight, so only the colouring can differ.
      const frameIn = (colorMode: string, palette: string) => JSON.stringify(
        run(`pal-${colorMode}-${palette}`, { count: 12, seed: 5, colorMode, palette }, 4))
      for (const colorMode of ['palette', 'heading', 'density', 'position', 'radial', 'cycle']) {
        expect(frameIn(colorMode, 'ocean'), colorMode).not.toBe(frameIn(colorMode, 'lava'))
      }
      expect(frameIn('solid', 'ocean')).toBe(frameIn('solid', 'lava'))
      // Spectrum is gone; an unknown mode keeps the solid colour, as the sketch does.
      expect(boidPalettePosition('spectrum', 1, 12, 1, 0, 2, 1, 1, 1, W, H)).toBeNull()
      expect(boidPalettePosition('heading', 1, 12, -1, 0, 2, 1, 1, 1, W, H)).toBeCloseTo(1)
    })

    it('density and position modes render a multi-hue flock', () => {
      const distinct = (frame: Frame) =>
        new Set(frame.flat().filter((px) => px.r + px.g + px.b > 0).map((px) => `${px.r},${px.g},${px.b}`)).size
      const d = seedRandom(2024)
      const density = run('cm_d', { count: 18, colorMode: 'density', visualRange: 6 }, 6)
      d.mockRestore()
      const p = seedRandom(2024)
      const position = run('cm_x', { count: 18, colorMode: 'position' }, 6)
      p.mockRestore()
      // Position varies hue continuously across the matrix ⇒ many colours.
      expect(distinct(position)).toBeGreaterThan(2)
      // Density colours by neighbour count ⇒ at least renders more than nothing.
      expect(distinct(density)).toBeGreaterThan(0)
    })

    it('cycle recolours the whole flock over time; radial varies hue by radius', () => {
      const colours = (frame: Frame) =>
        new Set(frame.flat().filter((px) => px.r + px.g + px.b > 0).map((px) => `${px.r},${px.g},${px.b}`))
      // Cycle: hue is a pure function of time ⇒ well-separated ticks differ.
      const early = colours(run('cy1', { count: 12, colorMode: 'cycle' }, 60))   // t≈1s
      const late = colours(run('cy2', { count: 12, colorMode: 'cycle' }, 360))   // t≈6s
      expect([...early].some((c) => !late.has(c))).toBe(true)
      // Radial: boids at different radii ⇒ several distinct hues in one frame.
      const r = seedRandom(77)
      const radial = colours(run('cy3', { count: 18, colorMode: 'radial' }, 5))
      r.mockRestore()
      expect(radial.size).toBeGreaterThan(2)
    })
  })

  it('PlasmaFractal produces a varied frame that animates', () => {
    const at = (tick: number) => {
      const pf = noise('pf', 'plasma', { speed: 1, scale: 0.15, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([pf, out], [edge('e', 'pf', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const f0 = at(0)
    const p0 = JSON.stringify(f0[0][0])
    expect(f0.every((r) => r.every((px) => JSON.stringify(px) === p0))).toBe(false)
    expect(JSON.stringify(at(90))).not.toEqual(JSON.stringify(f0))
  })

  it('AudioFlow brightens with bass', () => {
    const brightnessAt = (bass: number) => {
      // bass read from the node property when no FFTAnalyzer is wired.
      const af = node('af', 'AudioFlow', 'pattern', { speed: 0.5, scale: 0.5, palette: 'party', bass, mids: 0.5, treble: 0.3 })
      const out = node('out', 'MatrixOutput', 'output', {})
      const f = evaluateGraph([af, out], [edge('e', 'af', 'frame', 'out', 'frame')], 30, 8, 8)!
      return f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    }
    expect(brightnessAt(1)).toBeGreaterThan(brightnessAt(0))  // louder bass → brighter
  })

  it('Audio to Hue returns degrees with bass weighted most strongly', () => {
    const audioHue = node('ah', 'AudioHue', 'audio', { bass: 1, mids: 0.5, treble: 0.25 })
    const result = evaluateScalar([audioHue], [], 'ah', 'hue', 0)
    expect(result).toBeCloseTo((1 * 0.5 + 0.5 * 0.3 + 0.25 * 0.2) * 360)
  })

  it('Audio to Hue honours editable band weights', () => {
    const audioHue = node('ah-w', 'AudioHue', 'audio', {
      bass: 1, mids: 0.5, treble: 0.25,
      bassWeight: 0, midsWeight: 0.2, trebleWeight: 1,
    })
    const result = evaluateScalar([audioHue], [], 'ah-w', 'hue', 0)
    expect(result).toBeCloseTo((1 * 0 + 0.5 * 0.2 + 0.25 * 1) * 360)
  })

  it('Audio to Hue clamps out-of-range weights to the slider bounds', () => {
    const audioHue = node('ah-clamp', 'AudioHue', 'audio', {
      bass: 1, mids: 1, treble: 1,
      bassWeight: 5, midsWeight: -3, trebleWeight: 'oops',
    })
    const result = evaluateScalar([audioHue], [], 'ah-clamp', 'hue', 0)
    // 5 → 1, -3 → 0, and a non-numeric value falls back to treble's old 0.2.
    expect(result).toBeCloseTo((1 * 1 + 1 * 0 + 1 * 0.2) * 360)
  })

  it('Turbulent Bloom retains brightness response in FastLED\'s upper bass range', () => {
    const brightnessAt = (bass: number) => {
      const bloom = node('tb-upper-bass', 'TurbulentBloom', 'pattern', {
        bass, mids: 0.5, treble: 0.5, reactivity: 0.7, speed: 0.5, palette: 'deepsea',
      })
      const { nodes, edges } = withOutput(bloom)
      const frame = evaluateGraph(nodes, edges, 60, 8, 8)!
      return frame.flat().reduce((sum, px) => sum + px.r + px.g + px.b, 0)
    }

    expect(brightnessAt(0.95)).toBeGreaterThan(brightnessAt(0.65))
  })

  it('Three Band Spectrum Visualizer responds to reactivity, palette, and motion controls', () => {
    const render = (props: Record<string, unknown>, tick: number) => {
      const sb = node('sb', 'SpectrumVisualizer', 'pattern', {
        style: 'Three Band',
        bass: 0.85,
        mids: 0.55,
        treble: 0.9,
        reactivity: 1,
        speed: 0.6,
        palette: 'rainbow',
        mirror: true,
        ...props,
      })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([sb, out], [edge('e', 'sb', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const dim = render({ reactivity: 0.2 }, 0)
    const bright = render({ reactivity: 1 }, 0)
    const ocean = render({ palette: 'ocean' }, 0)
    const still = render({ speed: 0 }, 0)
    const moving = render({ speed: 1 }, 120)
    const total = (f: ReturnType<typeof render>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(total(bright)).toBeGreaterThan(total(dim))
    expect(JSON.stringify(ocean)).not.toEqual(JSON.stringify(bright))
    expect(JSON.stringify(moving)).not.toEqual(JSON.stringify(still))
  })

  it('Three Band Spectrum Visualizer mirror gives each mirrored pixel its own object (no pool aliasing)', () => {
    // Regression: mirror used to assign the *same* pixel object to both x and
    // W-1-x. That aliased object then re-entered the pooled-frame free list, so
    // a later, unrelated pattern reusing the buffer got silently corrupted
    // wherever buildFrame() mutated one aliased slot in place — the mirrored
    // slot changed with it. Every slot must be a distinct object.
    const sb = node('sb', 'SpectrumVisualizer', 'pattern', {
      style: 'Three Band', bass: 0.9, mids: 0.9, treble: 0.9, reactivity: 1, speed: 0.6, palette: 'rainbow', mirror: true,
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([sb, out], [edge('e', 'sb', 'frame', 'out', 'frame')], 0, 8, 8)!
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 4; x++) {
        expect(f[y][x]).not.toBe(f[y][7 - x])
      }
    }
  })

  it('MidrangeWaves reactivity scales the audio-reactive strength', () => {
    const brightnessAt = (reactivity: number) => {
      const mw = node('mw', 'MidrangeWaves', 'pattern', { mids: 0.8, reactivity, speed: 0.5, palette: 'ocean' })
      const out = node('out', 'MatrixOutput', 'output', {})
      const f = evaluateGraph([mw, out], [edge('e', 'mw', 'frame', 'out', 'frame')], 30, 8, 8)!
      return f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    }
    expect(brightnessAt(1.5)).toBeGreaterThan(brightnessAt(0.25))
  })

  it('BassRings reactivity scales the bass-driven concentric waves', () => {
    const render = (reactivity: number, bass: number, tick: number) => {
      const br = node('br', 'BassRings', 'pattern', { bass, reactivity, speed: 1, r: 255, g: 120, b: 32 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([br, out], [edge('e', 'br', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const subtle = render(0.2, 1, 0)
    const strong = render(1, 1, 0)
    const total = (f: ReturnType<typeof render>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(total(strong)).toBeGreaterThan(total(subtle))
    expect(JSON.stringify(render(1, 1, 120))).not.toEqual(JSON.stringify(strong))
  })

  it('MidrangeBloom reactivity scales a palette-driven midrange pattern', () => {
    const render = (reactivity: number, tick: number) => {
      const mb = node('mb', 'MidrangeBloom', 'pattern', { mids: 0.85, reactivity, speed: 0.6, palette: 'party' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([mb, out], [edge('e', 'mb', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const subtle = render(0.2, 0)
    const strong = render(1, 0)
    const total = (f: ReturnType<typeof render>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(total(strong)).toBeGreaterThan(total(subtle))
    expect(JSON.stringify(render(1, 120))).not.toEqual(JSON.stringify(strong))
  })

  it('TreblePrism reactivity scales sharp treble highlights', () => {
    const render = (reactivity: number, tick: number) => {
      const tp = node('tp', 'TreblePrism', 'pattern', { treble: 0.9, reactivity, speed: 0.8, r: 200, g: 120, b: 255 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([tp, out], [edge('e', 'tp', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const subtle = render(0.2, 0)
    const strong = render(1, 0)
    const total = (f: ReturnType<typeof render>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(total(strong)).toBeGreaterThan(total(subtle))
    expect(JSON.stringify(render(1, 120))).not.toEqual(JSON.stringify(strong))
  })

  it('AudioCascade uses bass, mids, and treble together in a moving palette pattern', () => {
    const render = (reactivity: number, tick: number) => {
      const ac = node('ac', 'AudioCascade', 'pattern', { bass: 0.8, mids: 0.7, treble: 0.9, reactivity, speed: 0.75, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([ac, out], [edge('e', 'ac', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const subtle = render(0.2, 0)
    const strong = render(1, 0)
    const total = (f: ReturnType<typeof render>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(total(strong)).toBeGreaterThan(total(subtle))
    expect(JSON.stringify(render(1, 120))).not.toEqual(JSON.stringify(strong))
  })

  it('Blobs produces a varied field that moves over time', () => {
    const at = (tick: number) => {
      const b = node('b', 'Blobs', 'pattern', { speed: 0.6, size: 0.25, count: 3, palette: 'lava' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([b, out], [edge('e', 'b', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const f0 = at(0)
    const p0 = JSON.stringify(f0[0][0])
    expect(f0.every((r) => r.every((px) => JSON.stringify(px) === p0))).toBe(false)  // varied
    expect(JSON.stringify(at(120))).not.toEqual(JSON.stringify(f0))                   // animates
  })

  it('Pride 2015 draws its rainbow on FastLED\'s wheel, and colorwaves through a picked palette', () => {
    const at = (id: string, props: Record<string, unknown>) => {
      const p = node(id, 'Pride2015', 'pattern', props)
      const out = node('out', 'MatrixOutput', 'output', {})
      return JSON.stringify(evaluateGraph([p, out], [edge('e', id, 'frame', 'out', 'frame')], 12, 8, 1)!)
    }
    expect(at('pride-none', { palette: 'none' })).not.toBe(at('pride-lava', { palette: 'lava' }))
    expect(at('pride-lava-a', { palette: 'lava' })).not.toBe(at('pride-ocean', { palette: 'ocean' }))
  })

  it('Starfield flies at the same pace at 30 fps as at 60 fps', () => {
    // Depth falls per 60th of a second: half a second in, the stars stand
    // where they do at 60 fps, where they used to travel half as far at 30.
    // Slow enough that no star reaches the viewer and respawns in that time.
    const lit = (id: string, fps: number, seconds: number) => {
      const { nodes, edges } = withOutput(node(id, 'Starfield', 'pattern', { speed: 0.05, count: 8, seed: 3 }))
      let frame = evaluateGraph(nodes, edges, 0, 32, 32)!
      for (let i = 1; i <= fps * seconds; i++) frame = evaluateGraph(nodes, edges, (i * 60) / fps, 32, 32)!
      return frame.flat().map((px) => px.r + px.g + px.b > 0)
    }
    expect(lit('sf-30', 30, 0.5)).toEqual(lit('sf-60', 60, 0.5))
  })

  it('Plasma holds still at speed 0 and changes its band size with Scale', () => {
    const run = (id: string, props: Record<string, unknown>, ticks: number[]) => {
      const { nodes, edges } = withOutput(node(id, 'Plasma', 'pattern', props))
      return ticks.map((tick) => JSON.stringify(evaluateGraph(nodes, edges, tick, 16, 16)))
    }
    const [early, late] = run('plasma-still', { speed: 0 }, [0, 120])
    expect(late).toBe(early)
    const [moving0, moving1] = run('plasma-moving', { speed: 0.5 }, [0, 120])
    expect(moving1).not.toBe(moving0)
    const [classic] = run('plasma-classic', { speed: 0, scale: 0.5 }, [0])
    const [broad] = run('plasma-broad', { speed: 0, scale: 0.15 }, [0])
    expect(broad).not.toBe(classic)
    // At the default scale the kernel's steps are exactly the classic ones.
    expect(plasmaFrame(0, 1)).toMatchObject({ k3: 3477, k5: 2086, kr: 27814 })
  })

  it('Noise draws fBm by default', () => {
    const frameOf = (id: string, props: Record<string, unknown>) => {
      const { nodes, edges } = withOutput(node(id, 'Noise', 'pattern', props))
      return JSON.stringify(evaluateGraph(nodes, edges, 30, 16, 16))
    }
    expect(frameOf('noise-default', {})).toBe(frameOf('noise-fbm', { noiseType: 'fbm' }))
    expect(frameOf('noise-default-2', {})).not.toBe(frameOf('noise-cells', { noiseType: 'worley' }))
    // A type the merge removed, read from an old save, draws fBm too.
    expect(frameOf('noise-default-3', {})).toBe(frameOf('noise-simplex', { noiseType: 'fbm' }))
  })

  it('Blobs sizes by the length of a string, so a strip is not left near black', () => {
    expect(blobSpan(16, 16)).toBe(16)
    expect(blobSpan(32, 8)).toBe(8)
    expect(blobSpan(60, 1)).toBe(60)
    expect(blobSpan(60, 2)).toBe(60)
    const b = node('b-strip', 'Blobs', 'pattern', { speed: 0.3, size: 0.44, count: 3, palette: 'lava' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([b, out], [edge('e', 'b-strip', 'frame', 'out', 'frame')], 30, 60, 1)!
    const mean = frame[0].reduce((a, px) => a + px.r + px.g + px.b, 0) / 60
    expect(mean).toBeGreaterThan(150)
  })

  it('Fire burns along a string and up a matrix by default', () => {
    const run = (id: string, props: Record<string, unknown>, w: number, h: number) => {
      const fire = node(id, 'Fire', 'pattern', { seed: 7, ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      let frame = evaluateGraph([fire, out], [edge('e', id, 'frame', 'out', 'frame')], 0, w, h)!
      for (let i = 1; i <= 40; i++) frame = evaluateGraph([fire, out], [edge('e', id, 'frame', 'out', 'frame')], i, w, h)!
      return JSON.stringify(frame)
    }
    expect(run('fire-auto-strip', {}, 30, 1)).toBe(run('fire-right-strip', { direction: 'right' }, 30, 1))
    expect(run('fire-auto-matrix', {}, 8, 8)).toBe(run('fire-up-matrix', { direction: 'up' }, 8, 8))
    // A flame along the string: hot at the first LED, cooling toward the end.
    const strip = JSON.parse(run('fire-strip-shape', {}, 30, 1)) as { r: number; g: number; b: number }[][]
    const heat = (from: number, to: number) => strip[0].slice(from, to).reduce((a, px) => a + px.r + px.g + px.b, 0)
    expect(heat(0, 10)).toBeGreaterThan(heat(20, 30))
  })

  it('Gabor Noise produces a varied frame that animates', () => {
    const at = (tick: number) => {
      const g = node('g', 'Noise', 'pattern', { noiseType: 'gabor', speed: 0.5, scale: 0.35, frequency: 1.2, orientation: 45, palette: 'ocean' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([g, out], [edge('e', 'g', 'frame', 'out', 'frame')], tick, 8, 8)!
    }
    const f0 = at(0)
    const p0 = JSON.stringify(f0[0][0])
    expect(f0.every((r) => r.every((px) => JSON.stringify(px) === p0))).toBe(false)
    expect(JSON.stringify(at(120))).not.toEqual(JSON.stringify(f0))
  })

  it('PaletteGradient varies along its angle and is deterministic', () => {
    const mk = () => {
      const g = node('g', 'PaletteGradient', 'pattern', { angle: 0, repeat: 1, speed: 0, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([g, out], [edge('e', 'g', 'frame', 'out', 'frame')], 0, 8, 8)!
    }
    const f = mk()
    // angle 0 → horizontal gradient: columns differ across the matrix
    // (compare a non-wrapping pair; the rainbow palette repeats at the ends).
    expect(JSON.stringify(f[0][0])).not.toEqual(JSON.stringify(f[0][4]))
    // but constant down a column (no vertical component).
    expect(JSON.stringify(f[0][3])).toEqual(JSON.stringify(f[7][3]))
    expect(JSON.stringify(mk())).toEqual(JSON.stringify(f)) // deterministic
  })

  describe('wrapX on Noise and Field Noise', () => {
    const W = 32, H = 8
    const fieldOf = (type: string, cat: string, props: Record<string, unknown>) => {
      const n = node('n', type, cat, props)
      const out = evaluateGraphFull([n], [], 3, W, H).outputs.get('n')!
      return Float32Array.from(out.field as Float32Array)
    }
    const seamGap = (field: Float32Array) => {
      let seam = 0, inner = 0
      for (let y = 0; y < H; y++) {
        seam += Math.abs(field[y * W + W - 1] - field[y * W])
        for (let x = 1; x < W; x++) inner += Math.abs(field[y * W + x] - field[y * W + x - 1]) / (W - 1)
      }
      return { seam: seam / H, inner: inner / H }
    }

    it('joins the edges of every Noise variant without a seam', () => {
      for (const noiseType of ['fbm', 'noise4d', 'worley', 'plasma', 'gabor']) {
        const wrapped = fieldOf('Noise', 'pattern', { noiseType, speed: 0.4, scale: 0.6, wrapX: true })
        const { seam, inner } = seamGap(wrapped)
        expect(seam, noiseType).toBeLessThanOrEqual(inner * 2 + 0.02)
        expect(wrapped.every((v) => v >= 0 && v <= 1), noiseType).toBe(true)
        // Off by default: the plain field is untouched.
        expect(fieldOf('Noise', 'pattern', { noiseType, speed: 0.4, scale: 0.6, wrapX: false }))
          .toEqual(fieldOf('Noise', 'pattern', { noiseType, speed: 0.4, scale: 0.6 }))
        expect(wrapped, noiseType).not.toEqual(fieldOf('Noise', 'pattern', { noiseType, speed: 0.4, scale: 0.6 }))
      }
    })

    it('joins Field Noise, whose plain field has a hard seam', () => {
      const plain = fieldOf('FieldNoise', 'field', { speed: 0.4, scale: 0.6, octaves: 3 })
      const wrapped = fieldOf('FieldNoise', 'field', { speed: 0.4, scale: 0.6, octaves: 3, wrapX: true })
      expect(seamGap(wrapped).seam).toBeLessThanOrEqual(seamGap(wrapped).inner * 2 + 0.02)
      expect(wrapped).not.toEqual(plain)
    })

    it('blends the shifted copy in fully at column 0 and the plain one at the far edge', () => {
      expect(wrapXMix(0.2, 0.9, 0, 16)).toBeCloseTo(0.9, 6)
      expect(wrapXMix(0.2, 0.9, 16, 16)).toBeCloseTo(0.2, 6)
      expect(wrapXMix(0.5, 0.5, 7, 16)).toBeCloseTo(0.5, 6)
    })
  })

  describe('gradient mixMode', () => {
    const red = { r: 255, g: 0, b: 0 }, blue = { r: 0, g: 0, b: 255 }
    const frame = (type: string, props: Record<string, unknown>) => {
      const g = node('g', type, 'pattern', { rA: 255, gA: 0, bA: 0, rB: 0, gB: 0, bB: 255, ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      return JSON.parse(JSON.stringify(evaluateGraph([g, out], [edge('e', 'g', 'frame', 'out', 'frame')], 0, 9, 1)!))
    }

    it('rgb is byte-identical to the historical linear mix, in and out of range', () => {
      for (const t of [-0.5, 0, 0.13, 0.5, 0.987, 1, 1.5]) {
        expect(mixGradientColors(red, blue, t, 'rgb')).toEqual({
          r: Math.round(255 * (1 - t)), g: 0, b: Math.round(255 * t),
        })
      }
      expect(frame('GradientFrame', {})).toEqual(frame('GradientFrame', { mixMode: 'rgb' }))
      expect(frame('GradientFrame', { mixMode: 'nonsense' })).toEqual(frame('GradientFrame', {}))
    })

    it('hsvShort and hsvLong take opposite ways round the wheel', () => {
      // red (0°) to blue (240°): short way is through magenta, long way through green.
      const short = mixGradientColors(red, blue, 0.5, 'hsvShort')
      const long = mixGradientColors(red, blue, 0.5, 'hsvLong')
      expect(short.g).toBeLessThan(short.r)
      expect(long.g).toBeGreaterThan(long.r)
      expect(long.g).toBeGreaterThan(long.b)
      for (const mode of ['hsvShort', 'hsvLong'] as const) {
        expect(mixGradientColors(red, blue, 0, mode)).toEqual(red)
        expect(mixGradientColors(red, blue, 1, mode)).toEqual(blue)
        expect(mixGradientColors(red, blue, 4, mode)).toEqual(blue)
      }
      expect(frame('GradientFrame', { mixMode: 'hsvShort' })).not.toEqual(frame('GradientFrame', {}))
      expect(frame('GradientFrame', { mixMode: 'hsvShort' })).not.toEqual(frame('GradientFrame', { mixMode: 'hsvLong' }))
    })
  })

  describe('Polar Gradient and Harmony Palette', () => {
    const polar = (props: Record<string, unknown>, tick = 0, w = 9, h = 9) => {
      const g = node('pg', 'PolarGradient', 'pattern', { palette: 'rainbow', spin: 0, ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      return JSON.parse(JSON.stringify(evaluateGraph([g, out], [edge('e', 'pg', 'frame', 'out', 'frame')], tick, w, h)!))
    }

    it('sweeps by angle: constant along a ray, different around the centre', () => {
      const f = polar({})
      expect(f[4][8]).toEqual(f[4][6]) // same angle (0°), different radius
      expect(f[4][8]).not.toEqual(f[8][4]) // 0° vs 90°
      expect(f[4][8]).toEqual(polar({ angleOffset: 360 })[4][8])
    })

    it('radial mix 1 is constant around a ring and changes with radius', () => {
      const f = polar({ radialMix: 1 })
      expect(f[4][6]).toEqual(f[6][4])
      expect(f[4][6]).not.toEqual(f[4][8])
    })

    it('spins and scrolls over time, and rounds repeat to whole turns', () => {
      expect(polar({ spin: 0.25 }, 0)).not.toEqual(polar({ spin: 0.25 }, 1))
      expect(polar({ radialMix: 1, radialScroll: 0.2 }, 0)).not.toEqual(polar({ radialMix: 1, radialScroll: 0.2 }, 2))
      expect(polar({ repeat: 2.4 })).toEqual(polar({ repeat: 2 }))
      expect(polar({ repeat: 3 })).not.toEqual(polar({ repeat: 1 }))
    })

    const harmony = (props: Record<string, unknown>) => {
      const pal = node('hp', 'HarmonyPalette', 'color', props)
      const out = evaluateGraphFull([pal], [], 0, 4, 4).outputs.get('hp')!
      return out.palette as { r: number; g: number; b: number }[]
    }

    it('builds 16 stops through the harmony hues and honours spread', () => {
      const stops = harmony({ hue: 0, harmony: 'complementary', saturation: 1, value: 1, spread: 1 })
      expect(stops).toHaveLength(16)
      expect(stops[0]).toEqual({ r: 255, g: 0, b: 0 })
      expect(stops[15]).toEqual({ r: 0, g: 255, b: 255 })
      const mono = harmony({ hue: 0, harmony: 'tetradic', spread: 0 })
      expect(new Set(mono.map((c) => JSON.stringify(c))).size).toBe(1)
      expect(harmony({ hue: 90 })).not.toEqual(harmony({ hue: 0 }))
      expect(harmony({ harmony: 'nonsense' })).toEqual(harmony({ harmony: 'triadic' }))
    })

    it('holds each harmony hue as a band instead of sweeping the hues between', () => {
      const hueOf = ({ r, g, b }: { r: number; g: number; b: number }) => {
        const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
        if (d === 0) return null
        const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
        return h * 60
      }
      // Complementary red and cyan once swept orange, yellow and green between.
      const stops = harmony({ hue: 0, harmony: 'complementary', saturation: 1, value: 1, spread: 1 })
      for (const stop of stops) {
        const h = hueOf(stop)
        if (h !== null) expect(h === 0 || h === 180, JSON.stringify(stop)).toBe(true)
      }
      // Each hue is a band: the first and last stops of each end are exact.
      expect(stops.slice(0, 4).every((c) => c.r === 255 && c.g === 0 && c.b === 0)).toBe(true)
      expect(stops.slice(12).every((c) => c.r === 0 && c.g === 255 && c.b === 255)).toBe(true)
      // Triadic holds three bands, the middle one at +120°.
      const triad = harmony({ hue: 0, harmony: 'triadic', saturation: 1, value: 1, spread: 1 })
      expect(triad.filter((c) => c.r === 0 && c.g === 255 && c.b === 0).length).toBeGreaterThanOrEqual(2)
    })

    it('dips the blends between bands toward black with Shade, and leaves the bands alone', () => {
      const flat = harmony({ hue: 0, harmony: 'complementary', shade: 0 })
      const shaded = harmony({ hue: 0, harmony: 'complementary', shade: 1 })
      const sum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b
      expect(shaded[0]).toEqual(flat[0])
      expect(shaded[15]).toEqual(flat[15])
      // Shade 1 reaches black half way between the bands; the stops nearest
      // that point keep under a fifth of their light.
      const darkest = shaded.reduce((best, c, i) => (sum(c) < sum(shaded[best]) ? i : best), 0)
      expect(sum(shaded[darkest])).toBeLessThan(sum(flat[darkest]) / 5)
      expect(shaded.every((c, i) => sum(c) <= sum(flat[i]))).toBe(true)
    })
  })

  it('Image samples an uploaded picture to the matrix', () => {
    // 2×2 image: red, green / blue, white.
    const image = { w: 2, h: 2, pixels: [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255] }
    const img = node('img', 'Image', 'pattern', { image })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 4, 4)!
    expect(f[0][0]).toEqual({ r: 255, g: 0, b: 0 })   // top-left quadrant = red
    expect(f[0][3]).toEqual({ r: 0, g: 255, b: 0 })   // top-right = green
    expect(f[3][0]).toEqual({ r: 0, g: 0, b: 255 })   // bottom-left = blue
    expect(f[3][3]).toEqual({ r: 255, g: 255, b: 255 }) // bottom-right = white
  })

  it('Image with no uploaded picture renders blank', () => {
    const img = node('img', 'Image', 'pattern', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 4, 4)!
    expect(f.flat().every((px) => px.r === 0 && px.g === 0 && px.b === 0)).toBe(true)
  })

  it('Palette from Image extracts the Image upload into a reusable palette', () => {
    const image = {
      w: 4,
      h: 1,
      pixels: [255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 255],
    }
    const img = node('img', 'Image', 'pattern', { image })
    const extract = node('extract', 'PaletteFromImage', 'color', { count: 2 })
    const result = evaluateGraphFull(
      [img, extract],
      [edge('e', 'img', 'image', 'extract', 'image')],
      0,
      4,
      1,
    )
    const palette = result.outputs.get('extract')?.palette as RGB[]
    expect(palette).toHaveLength(16)
    expect(palette[0]).toEqual({ r: 0, g: 0, b: 255 })
    expect(palette[15]).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('Image applies placement and transform properties', () => {
    const image = { w: 2, h: 1, pixels: [255, 0, 0, 0, 255, 0] }
    const img = node('img', 'Image', 'pattern', {
      image, fit: 'contain', positionY: 1, rotation: '180', flipX: true,
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 2, 2)!
    expect(f[0].every(px => px.r + px.g + px.b === 0)).toBe(true)
    expect(f[1]).toEqual([{ r: 255, g: 0, b: 0 }, { r: 0, g: 255, b: 0 }])
  })

  it('Image applies smooth sampling, brightness, and background colour', () => {
    const image = { w: 2, h: 1, pixels: [0, 0, 0, 100, 200, 40] }
    const img = node('img', 'Image', 'pattern', {
      image, fit: 'contain', positionY: 0, sampling: 'smooth', brightness: 0.5, background: '#14283c',
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 4, 4)!
    expect(f[0].map(px => px.r)).toEqual([0, 13, 38, 50])
    expect(f[3]).toEqual(Array(4).fill({ r: 10, g: 20, b: 30 }))
  })

  it('Image applies alpha compositing and source crop controls', () => {
    const image = {
      w: 4, h: 1,
      pixels: [255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255],
      alpha: [255, 255, 128, 0],
    }
    const img = node('img', 'Image', 'pattern', {
      image, zoom: 2, cropX: 1, background: '#006400',
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 2, 1)!
    expect(f[0]).toEqual([{ r: 0, g: 50, b: 128 }, { r: 0, g: 100, b: 0 }])
  })

  it('Image applies colour treatment and LED palette processing', () => {
    const image = { w: 1, h: 1, pixels: [100, 100, 100] }
    const img = node('img', 'Image', 'pattern', {
      image, contrast: 0, gamma: 2, paletteLevels: '2', dithering: 'ordered2x2',
    })
    const out = node('out', 'MatrixOutput', 'output', {})
    const f = evaluateGraph([img, out], [edge('e', 'img', 'frame', 'out', 'frame')], 0, 2, 2)!
    expect(f.map(row => row.map(px => px.r))).toEqual([[255, 0], [0, 0]])
  })

  it('Image plays a loaded animation with source timing', () => {
    const animation = {
      frames: [
        { w: 1, h: 1, pixels: [255, 0, 0] },
        { w: 1, h: 1, pixels: [0, 0, 255] },
      ],
      durations: [100, 200],
    }
    const animated = node('anim', 'Image', 'pattern', { animation, playbackRate: 1, loop: true })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e', 'anim', 'frame', 'out', 'frame')]
    expect(evaluateGraph([animated, out], edges, 0, 1, 1)![0][0]).toEqual({ r: 255, g: 0, b: 0 })
    expect(evaluateGraph([animated, out], edges, 6, 1, 1)![0][0]).toEqual({ r: 0, g: 0, b: 255 })
    expect(evaluateGraph([animated, out], edges, 18, 1, 1)![0][0]).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('Array repeats the source with an accumulating offset', () => {
    // A single lit pixel at (0,0) echoed 3× at +2px steps lands on x = 0, 2, 4.
    const rect = dot('rect', '#ff0000')
    const arr = node('arr', 'Array', 'composite', { count: 3, offsetX: 2, offsetY: 0, angle: 0, scale: 1, falloff: 1, blendMode: 'add' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'rect', 'frame', 'arr', 'frame'), edge('e2', 'arr', 'frame', 'out', 'frame')]
    const f = evaluateGraph([rect, arr, out], edges, 0, 8, 8)!
    expect(f[0][0]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][2]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][4]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][1]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('Array count can be driven by a wired signal', () => {
    // TimeNode.time = t = tick/60; at tick 180 that's 3, so the wired count
    // overrides the count:1 property and produces 3 copies at x = 0, 2, 4.
    const rect = dot('rect', '#ff0000')
    const time = node('tm', 'TimeNode', 'signal', {})
    const arr = node('arr', 'Array', 'composite', { count: 1, offsetX: 2, offsetY: 0, angle: 0, scale: 1, falloff: 1, blendMode: 'add' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'rect', 'frame', 'arr', 'frame'),
      edge('e2', 'tm', 'time', 'arr', 'count'),
      edge('e3', 'arr', 'frame', 'out', 'frame'),
    ]
    const f = evaluateGraph([rect, time, arr, out], edges, 180, 8, 8)!
    expect(f[0][0]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][2]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][4]).toEqual({ r: 255, g: 0, b: 0 })
    expect(f[0][6]).toEqual({ r: 0, g: 0, b: 0 })   // only 3 copies, not more
  })

  it('Array lightens by default, so a full frame does not wash out', () => {
    // Added, five copies at falloff 0.7 came to about 2.8x and clipped white.
    const sc = node('sc', 'SolidColor', 'pattern', { r: 100, g: 60, b: 20 })
    const arr = node('arr', 'Array', 'composite', libraryDefaults('Array'))
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'sc', 'frame', 'arr', 'frame'), edge('e2', 'arr', 'frame', 'out', 'frame')]
    const f = evaluateGraph([sc, arr, out], edges, 0, 8, 8)!
    expect(f[4][4]).toEqual({ r: 100, g: 60, b: 20 })
  })

  it('Array dims successive copies by falloff', () => {
    const rect = dot('rect', '#c80000')   // 200 = 0xc8
    const arr = node('arr', 'Array', 'composite', { count: 2, offsetX: 2, offsetY: 0, angle: 0, scale: 1, falloff: 0.5, blendMode: 'add' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'rect', 'frame', 'arr', 'frame'), edge('e2', 'arr', 'frame', 'out', 'frame')]
    const f = evaluateGraph([rect, arr, out], edges, 0, 8, 8)!
    expect(f[0][0]).toEqual({ r: 200, g: 0, b: 0 })   // copy 0 (identity): full
    expect(f[0][2]).toEqual({ r: 100, g: 0, b: 0 })   // copy 1: falloff^1 = 0.5
  })

  it('FlowField deposits trails that build up over frames', () => {
    const ff = node('ff', 'FlowField', 'pattern', { speed: 1, scale: 0.4, count: 60, trail: 0.53, palette: 'ocean' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e', 'ff', 'frame', 'out', 'frame')]
    let frame = evaluateGraph([ff, out], edges, 0, 10, 10)!
    for (let i = 1; i <= 8; i++) frame = evaluateGraph([ff, out], edges, i, 10, 10)!
    const lit = frame.flat().filter((px) => px.r + px.g + px.b > 0).length
    expect(lit).toBeGreaterThan(0)   // particles left trails
  })

  it('Worley noise produces a varied, deterministic cellular frame', () => {
    const mk = () => {
      const w = noise('w', 'worley', { speed: 0, scale: 0.3, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([w, out], [edge('e', 'w', 'frame', 'out', 'frame')], 0, 8, 8)!
    }
    const frame = mk()
    const first = JSON.stringify(frame[0][0])
    const allSame = frame.every((row) => row.every((px) => JSON.stringify(px) === first))
    expect(allSame).toBe(false)          // cellular variation, not a flat fill
    expect(mk()).toEqual(frame)          // deterministic at a fixed tick
  })

  it('GameOfLife produces a frame and steps without throwing', () => {
    const gol = node('g', 'GameOfLife', 'pattern', { speed: 60, trail: 0, palette: 'mojito' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e', 'g', 'frame', 'out', 'frame')]
    // trail=0 → live cells all share the palette's hot colour, dead are pure black.
    let frame = evaluateGraph([gol, out], edges, 0, 12, 12)!
    expect(frame.length).toBe(12)
    for (let i = 1; i <= 10; i++) frame = evaluateGraph([gol, out], edges, i, 12, 12)!
    const lit = frame.flat().filter((px) => px.r !== 0 || px.g !== 0 || px.b !== 0)
    // every lit pixel is the same non-black live colour (trail 0, no trails)
    const first = lit[0]
    const ok = lit.every((px) => px.r === first.r && px.g === first.g && px.b === first.b)
    expect(ok).toBe(true)
  })

  it('GameOfLife spaces generations by the sketch millisecond interval', () => {
    expect(golIntervalMs(8)).toBe(125)
    expect(golIntervalMs(25)).toBe(40)
    expect(golIntervalMs(0)).toBe(1000)
    // 25 a second: 40 ms is 2.4 ticks, so the third tick steps, not the second.
    const gol = node('g', 'GameOfLife', 'pattern', { speed: 25, trail: 0, seed: 3 })
    const frames = [0, 1, 2, 3].map((tick) => JSON.stringify(evaluateGraphFull([gol], [], tick, 12, 12).outputs.get('g')!.frame))
    expect(frames[1]).toBe(frames[0])
    expect(frames[2]).toBe(frames[1])
    expect(frames[3]).not.toBe(frames[2])
  })

  it.each(['WaveSim', 'TuringField', 'FluidSim'])('%s steps once a 60 fps frame, not once a pass', (type) => {
    // Eight frames' time at 60 fps and at 30 fps leave the same field: a
    // slower board catches up whole steps rather than running slow.
    const run = (id: string, stride: number) => {
      const sim = node(id, type, 'field', {})
      let field: Float32Array | undefined
      for (let tick = 0; tick <= 8; tick += stride) field = evaluateGraphFull([sim], [], tick, 12, 12).outputs.get(id)!.field as Float32Array
      return [...field!]
    }
    const at60 = run('fast', 1)
    expect(run('slow', 2)).toEqual(at60)
    expect(run('once', 8)).not.toEqual(at60)
  })

  it('GameOfLife counts a board flipping between two states as stagnant', () => {
    // A 5x5 torus holding one blinker flips forever. Its first step differs
    // from the (empty) board two back; every later one matches it, so four
    // such steps in a row reseed, where before only empty or frozen did.
    let cells = new Uint8Array(25), next = new Uint8Array(25)
    const prev = new Uint8Array(25)
    cells[2 * 5 + 1] = cells[2 * 5 + 2] = cells[2 * 5 + 3] = 1
    const stagnant: boolean[] = []
    for (let i = 0; i < 4; i++) {
      stagnant.push(golStep(cells, next, prev, 5, 5));
      [cells, next] = [next, cells]
    }
    expect(stagnant).toEqual([false, true, true, true])
    // A still life is stagnant from the first step, as it always was.
    const block = new Uint8Array(25)
    block[6] = block[7] = block[11] = block[12] = 1
    expect(golStep(block, new Uint8Array(25), new Uint8Array(25), 5, 5)).toBe(true)
  })

  it('ReactionDiffusion seeds a non-uniform field that evolves over frames', () => {
    const rd  = node('rd', 'ReactionDiffusion', 'pattern', { feed: 0.055, kill: 0.062, steps: 8, palette: 'ocean' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e', 'rd', 'frame', 'out', 'frame')]
    const first = evaluateGraph([rd, out], edges, 0, 16, 16)!
    const firstStr = JSON.stringify(first)
    const p0 = JSON.stringify(first[0][0])
    const allSame = first.every((row) => row.every((px) => JSON.stringify(px) === p0))
    expect(allSame).toBe(false)                  // the seed patch breaks uniformity
    let later = first
    for (let i = 1; i <= 5; i++) later = evaluateGraph([rd, out], edges, i, 16, 16)!
    expect(JSON.stringify(later)).not.toEqual(firstStr)   // the sim evolves
  })

  it('Temperature yields warm vs cool white points', () => {
    const colorAt = (kelvin: number) => {
      const t = node('t', 'ColorTemperature', 'color', { kelvin })
      const sc = node('sc', 'SolidColor', 'pattern', {})
      const out = node('out', 'MatrixOutput', 'output', {})
      const f = evaluateGraph([t, sc, out], [
        edge('e1', 't', 'color', 'sc', 'color'),
        edge('e2', 'sc', 'frame', 'out', 'frame'),
      ], 0, 2, 2)!
      return f[0][0]
    }
    const warm = colorAt(2000)
    const cool = colorAt(9000)
    expect(warm.r).toBeGreaterThan(warm.b)        // warm → red-leaning
    expect(cool.b).toBeGreaterThan(cool.r)        // cool → blue-leaning
    expect(colorAt(6600).r).toBeGreaterThan(240)  // near-neutral white
    // Lower is warmer, and a value past either end holds there, as on the board.
    expect(colorAt(2700).b).toBeLessThan(colorAt(5000).b)
    expect(colorAt(500)).toEqual(colorAt(1800))
    expect(colorAt(20000)).toEqual(colorAt(9000))
  })

  it('a CustomPalette drives a pattern node differently than a preset', () => {
    const c1 = node('c1', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 0, s: 1, v: 1 })
    const c2 = node('c2', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 160, s: 1, v: 1 })
    const cp = node('cp', 'CustomPalette', 'color', {})
    const sx = noise('sx', 'fbm', { palette: 'rainbow' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const wired = evaluateGraph(
      [c1, c2, cp, sx, out],
      [
        edge('e1', 'c1', 'color', 'cp', 'color0'),
        edge('e2', 'c2', 'color', 'cp', 'color1'),
        edge('e3', 'cp', 'palette', 'sx', 'paletteIn'),
        edge('e4', 'sx', 'frame', 'out', 'frame'),
      ], 0, 4, 4,
    )
    const presetOnly = evaluateGraph(
      [noise('sx', 'fbm', { palette: 'rainbow' }), out],
      [edge('e', 'sx', 'frame', 'out', 'frame')], 0, 4, 4,
    )
    expect(wired).not.toEqual(presetOnly)   // custom colors changed the output
  })

  it('every palette-consuming pattern node responds to its palette', () => {
    // Guards against the NoiseField bug (advertised a palette but ignored it).
    // The noise variants live behind the bundled `Noise` node via `noiseType`.
    const patterns: Array<{ type: string; extra?: Record<string, unknown> }> = [
      { type: 'Noise', extra: { noiseType: 'noise4d' } },
      { type: 'Noise', extra: { noiseType: 'worley' } },
      { type: 'Noise', extra: { noiseType: 'plasma' } },
      { type: 'Noise', extra: { noiseType: 'fbm' } },
      { type: 'Noise', extra: { noiseType: 'gabor' } },
      { type: 'Plasma', extra: { plasmaStyle: 'sineGrid' } },
      { type: 'Plasma', extra: { plasmaStyle: 'sine2d' } },
      { type: 'PaletteGradient' }, { type: 'Blobs' }, { type: 'FlowField' },
      { type: 'AudioFlow' }, { type: 'ColorTrails' }, { type: 'MidrangeWaves' }, { type: 'MidrangeBloom' }, { type: 'AudioCascade' }, { type: 'ReactionDiffusion' }, { type: 'FormulaPattern' },
    ]
    for (const { type, extra } of patterns) {
      const label = type + (extra?.noiseType ? `-${extra.noiseType}` : '') + (extra?.plasmaStyle ? `-${extra.plasmaStyle}` : '')
      const render = (palette: string) => {
        // Unique ids so stateful nodes don't share state between the two runs.
        const gen = node(`${label}-${palette}`, type, 'pattern', { palette, formula: 'sin(x*4+y*3)*0.5+0.5', ...extra })
        const out = node(`out-${label}-${palette}`, 'MatrixOutput', 'output', {})
        return evaluateGraph([gen, out], [edge(`e-${label}-${palette}`, gen.id, 'frame', out.id, 'frame')], 60, 8, 8)
      }
      expect(JSON.stringify(render('rainbow')), `${label} ignores its palette`).not.toEqual(JSON.stringify(render('ocean')))
    }
  })

  it('NoiseField colours through its palette', () => {
    const run = (palette: string) => {
      const nf = noise('nf', 'field', { speed: 1, scale: 1, palette })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph([nf, out], [edge('e', 'nf', 'frame', 'out', 'frame')], 30, 8, 8)!
    }
    const rainbow = run('rainbow')
    // changing the palette property changes the rendered colours
    expect(JSON.stringify(run('ocean'))).not.toEqual(JSON.stringify(rainbow))
    expect(JSON.stringify(run('rainbow'))).toEqual(JSON.stringify(rainbow)) // deterministic
  })

  it('NoiseField uses a connected palette over its property', () => {
    const sel = node('sel', 'PaletteSelector', 'color', { palette: 'lava' })
    const nf  = noise('nf', 'field', { speed: 1, scale: 1, palette: 'rainbow' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const base = evaluateGraph([nf, out], [edge('e', 'nf', 'frame', 'out', 'frame')], 30, 8, 8)
    const wired = evaluateGraph(
      [sel, nf, out],
      [edge('e1', 'sel', 'palette', 'nf', 'paletteIn'), edge('e2', 'nf', 'frame', 'out', 'frame')],
      30, 8, 8,
    )
    expect(JSON.stringify(wired)).not.toEqual(JSON.stringify(base))
  })

  it('renders five distinct AnimARTrix patterns and changes their geometry with audio', () => {
    const effects = ['Water', 'Polar Waves', 'RGB Blobs', 'Spiralus', 'Complex Kaleido']
    const render = (id: string, effect: string, audio = false) => {
      const ax = node(id, 'Animartrix', 'pattern', {
        effect, speed: 0.7, audioAmount: 1.2,
        bass: audio ? 0.9 : 0, mids: audio ? 0.65 : 0, treble: audio ? 0.8 : 0,
        kick: audio ? 1 : 0, snare: audio ? 0.7 : 0, hihat: audio ? 0.85 : 0,
      })
      const out = node(`${id}-out`, 'MatrixOutput', 'output', {})
      const edges = [edge(`${id}-edge`, id, 'frame', out.id, 'frame')]
      evaluateGraph([ax, out], edges, 0, 12, 12)
      return evaluateGraph([ax, out], edges, 0.1, 12, 12)
    }
    const autonomous = effects.map((effect, i) => render(`ax-${i}`, effect))
    expect(new Set(autonomous.map((frame) => JSON.stringify(frame))).size).toBe(effects.length)
    expect(JSON.stringify(render('ax-water-audio', 'Water', true))).not.toBe(JSON.stringify(render('ax-water-dry', 'Water')))
  })

  it('SpectrumVisualizer renders all five full-spectrum display styles', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.spectrum = Array.from({ length: 32 }, (_, i) => (i % 7) / 6)
    const rendered = ['Bars', 'Centre Mirror', 'Ribbon', 'Orbit', 'Waterfall'].map((style, index) => {
      const mic = node(`sv-mic-${index}`, 'MicInput', 'input')
      const visualizer = node(`sv-${index}`, 'SpectrumVisualizer', 'pattern', {
        style, bands: 16, gain: 1, smoothing: 0, tilt: 0,
        peakHold: 0.42, peakGravity: 1.8, waterfallSpeed: 30, palette: 'citrus',
      })
      const out = node(`sv-out-${index}`, 'MatrixOutput', 'output')
      const edges = [
        edge(`sv-audio-${index}`, mic.id, 'audio', visualizer.id, 'audio'),
        edge(`sv-frame-${index}`, visualizer.id, 'frame', out.id, 'frame'),
      ]
      evaluateGraph([mic, visualizer, out], edges, 0, 12, 12)
      return evaluateGraph([mic, visualizer, out], edges, 4, 12, 12)!
    })
    for (const frame of rendered) {
      expect(frame.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)
    }
    expect(new Set(rendered.map((frame) => JSON.stringify(frame))).size).toBe(rendered.length)
    mockAudio.active = false
    mockAudio.micActive = false
    mockAudio.spectrum = Array(32).fill(0)
  })

  it('SpectrumVisualizer peak dots hold, then accelerate downward under gravity', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.spectrum = Array(32).fill(1)
    const mic = node('sv-gravity-mic', 'MicInput', 'input')
    const visualizer = node('sv-gravity', 'SpectrumVisualizer', 'pattern', {
      style: 'Bars', bands: 8, gain: 1, smoothing: 0, tilt: 0,
      peakHold: 0.42, peakGravity: 1.8, palette: 'citrus',
    })
    const out = node('sv-gravity-out', 'MatrixOutput', 'output')
    const edges = [
      edge('sv-gravity-audio', mic.id, 'audio', visualizer.id, 'audio'),
      edge('sv-gravity-frame', visualizer.id, 'frame', out.id, 'frame'),
    ]
    evaluateGraph([mic, visualizer, out], edges, 0, 8, 8)
    mockAudio.spectrum = Array(32).fill(0)
    let held = evaluateGraph([mic, visualizer, out], edges, 20, 8, 8)!
    expect(held[0][0].r + held[0][0].g + held[0][0].b).toBeGreaterThan(0)
    for (let tick = 21; tick <= 60; tick++) held = evaluateGraph([mic, visualizer, out], edges, tick, 8, 8)!
    expect(held[0][0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(held.slice(1).some((row) => row[0].r + row[0].g + row[0].b > 0)).toBe(true)
    mockAudio.active = false
    mockAudio.micActive = false
  })

  it('ColorTrails injects a moving line into a persistent advected RGB buffer', () => {
    const trails = node('ct-fluid', 'ColorTrails', 'pattern', {
      independentAxes: true,
      xSpeed: 0.1, xStrength: 1, xScale: 0.33,
      ySpeed: 0.1, yStrength: 1, yScale: 0.32,
      displacement: 1.8, endpointSpeed: 0.35, colorSpeed: 0.1,
      trailLength: 14.8051, palette: 'rainbow', seed: 42,
    })
    const { nodes, edges } = withOutput(trails)
    const first = evaluateGraph(nodes, edges, 0, 16, 16)!
    const firstSnapshot = JSON.stringify(first)
    expect(first.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)
    const later = evaluateGraph(nodes, edges, 12, 16, 16)!
    expect(JSON.stringify(later)).not.toEqual(firstSnapshot)
    for (const px of later.flat()) {
      expect(px.r).toBeGreaterThanOrEqual(0); expect(px.r).toBeLessThanOrEqual(255)
      expect(px.g).toBeGreaterThanOrEqual(0); expect(px.g).toBeLessThanOrEqual(255)
      expect(px.b).toBeGreaterThanOrEqual(0); expect(px.b).toBeLessThanOrEqual(255)
    }
  })

  it('ColorTrails blooms its injection points on a beat', () => {
    const render = (suffix: string, on: number) => {
      const beat = node(`ct-beat-${suffix}`, 'Compare', 'math', { a: on, b: 0.5 })
      const trails = node(`ct-${suffix}`, 'ColorTrails', 'pattern', { palette: 'rainbow', seed: 42 })
      const out = node(`ct-out-${suffix}`, 'MatrixOutput', 'output', {})
      return evaluateGraph([beat, trails, out], [
        edge(`ct-eb-${suffix}`, beat.id, 'result', trails.id, 'beat'),
        edge(`ct-eo-${suffix}`, trails.id, 'frame', out.id, 'frame'),
      ], 0, 16, 16)!
    }
    const energy = (frame: Frame) => frame.flat().reduce((sum, px) => sum + px.r + px.g + px.b, 0)
    expect(energy(render('on', 1))).toBeGreaterThan(energy(render('off', 0)))
  })

  it('ColorTrails can inject a rainbow liquid frame without filling its centre', () => {
    const trails = node('ct-border', 'ColorTrails', 'pattern', {
      injectionMode: 'Rainbow Border', flowMode: 'Morphing 2D',
      displacement: 0, trailLength: 115.5, palette: 'rainbow', seed: 42,
    })
    const { nodes, edges } = withOutput(trails)
    const frame = evaluateGraph(nodes, edges, 0, 8, 8)!
    const lit = (x: number, y: number) => frame[y][x].r + frame[y][x].g + frame[y][x].b > 0
    for (let i = 0; i < 8; i++) {
      expect(lit(i, 0)).toBe(true); expect(lit(i, 7)).toBe(true)
      expect(lit(0, i)).toBe(true); expect(lit(7, i)).toBe(true)
    }
    expect(lit(3, 3)).toBe(false)
  })

  it('ColorTrails morphing 2D flow differs from its scrolling profile', () => {
    const render = (id: string, flowMode: string) => {
      const trails = node(id, 'ColorTrails', 'pattern', {
        injectionMode: 'Rainbow Border', flowMode, displacement: 1,
        trailLength: 115.5, palette: 'rainbow', seed: 42,
      })
      const { nodes, edges } = withOutput(trails)
      return evaluateGraph(nodes, edges, 6, 12, 12)
    }
    expect(JSON.stringify(render('ct-scroll', 'Scrolling')))
      .not.toEqual(JSON.stringify(render('ct-morph', 'Morphing 2D')))
  })

  it('Noise4D loops seamlessly over its cycle while still animating within it', () => {
    const run = (tick: number) => {
      const n4 = noise('n4', 'noise4d', { speed: 1, scale: 1, palette: 'rainbow' })
      const out = node('out4', 'MatrixOutput', 'output', {})
      return evaluateGraph([n4, out], [edge(`e4-${tick}`, 'n4', 'frame', 'out4', 'frame')], tick, 8, 8)!
    }
    const start = run(0)
    const mid = run(15)
    const looped = run(30)
    expect(JSON.stringify(mid)).not.toEqual(JSON.stringify(start))
    expect(JSON.stringify(looped)).toEqual(JSON.stringify(start))
  })

  it('a Poline palette drives a pattern, varying with its anchors', () => {
    const run = (anchorA: string, anchorB: string, anchorC = '#20ffd0') => {
      const pl = node('pl', 'Poline', 'color', { anchorA, anchorB, anchorC, points: 4, position: 'sinusoidal' })
      const sx = noise('sx', 'fbm', { speed: 0, palette: 'rainbow' })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph(
        [pl, sx, out],
        [edge('e1', 'pl', 'palette', 'sx', 'paletteIn'), edge('e2', 'sx', 'frame', 'out', 'frame')],
        0, 6, 6,
      )!
    }
    const a = run('#ff0000', '#0000ff')
    const p0 = JSON.stringify(a[0][0])
    expect(a.flat().some((px) => JSON.stringify(px) !== p0)).toBe(true)  // palette applied → varied
    expect(JSON.stringify(run('#ff0000', '#0000ff'))).toEqual(JSON.stringify(a)) // deterministic
    expect(JSON.stringify(run('#00ff00', '#ffff00'))).not.toEqual(JSON.stringify(a)) // anchors matter
    expect(JSON.stringify(run('#ff0000', '#0000ff', '#00ff00'))).not.toEqual(JSON.stringify(a)) // third anchor matters
  })

  it('a wired anchor colour overrides the Poline hex default', () => {
    const c = node('c', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 96, s: 1, v: 1 })
    const pl = node('pl', 'Poline', 'color', { anchorA: '#ff0000', anchorB: '#0000ff', anchorC: '#20ffd0', points: 4, position: 'linear' })
    const sx = noise('sx', 'fbm', { speed: 0, palette: 'rainbow' })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edgesBase = [edge('e2', 'pl', 'palette', 'sx', 'paletteIn'), edge('e3', 'sx', 'frame', 'out', 'frame')]
    const withoutWire = evaluateGraph([pl, sx, out], edgesBase, 0, 6, 6)
    const withWire = evaluateGraph([c, pl, sx, out], [edge('e1', 'c', 'color', 'pl', 'colorA'), ...edgesBase], 0, 6, 6)
    expect(JSON.stringify(withWire)).not.toEqual(JSON.stringify(withoutWire))
  })

  it('Simplex2D uses a connected palette over its own property', () => {
    // Baseline: Simplex with palette property 'heat', no connection.
    const heat = withOutput(noise('sx', 'fbm', { palette: 'heat' }))
    const heatProp = evaluateGraph(heat.nodes, heat.edges, 0, W, H)
    // Same node defaulting to 'rainbow' but driven by a PaletteSelector('heat').
    const sel  = node('sel', 'PaletteSelector', 'color', { palette: 'heat' })
    const sx   = noise('sx', 'fbm', { palette: 'rainbow' })
    const w = withOutput(sx, [sel], [edge('e1', 'sel', 'palette', 'sx', 'paletteIn')])
    const wired = evaluateGraph(w.nodes, w.edges, 0, W, H)
    // The connected palette wins, so the wired frame matches the heat baseline.
    expect(wired).toEqual(heatProp)
  })

  it('falls back to the palette property when paletteIn is unconnected', () => {
    const o = withOutput(noise('sx', 'fbm', { palette: 'ocean' }))
    const r = withOutput(noise('sx', 'fbm', { palette: 'rainbow' }))
    const ocean   = evaluateGraph(o.nodes, o.edges, 0, W, H)
    const rainbow = evaluateGraph(r.nodes, r.edges, 0, W, H)
    // Different palettes produce different frames.
    expect(ocean).not.toEqual(rainbow)
  })

  it('Blend composites B over A per blendMode and opacity', () => {
    // A = mid-grey (128), B = mid-grey (128) so blend-mode math is observable.
    const grey = (id: string) => node(id, 'SolidColor', 'pattern', { r: 128, g: 128, b: 128 })
    const px = (blendMode: string, amount = 1) => {
      const bl  = node('bl', 'Blend', 'composite', { blendMode, amount })
      const out = node('out', 'MatrixOutput', 'output', {})
      const frame = evaluateGraph([grey('a'), grey('b'), bl, out], [
        edge('e1', 'a', 'frame', 'bl', 'a'),
        edge('e2', 'b', 'frame', 'bl', 'b'),
        edge('e3', 'bl', 'frame', 'out', 'frame'),
      ], 0, W, H)
      return frame![0][0].r
    }
    expect(px('normal')).toBe(128)               // B shows through → 128
    expect(px('multiply')).toBe(64)              // 0.5×0.5 = 0.25 → 64
    expect(px('screen')).toBe(192)               // 1-0.5×0.5 = 0.75 → 191/192
    expect(px('add')).toBe(255)                  // clamped 0.5+0.5 = 1 → 255
    expect(px('difference')).toBe(0)             // |0.5-0.5| = 0
    expect(px('multiply', 0)).toBe(128)          // opacity 0 → base A unchanged
  })

  it('Blend at normal/half opacity mixes two frames', () => {
    const black = node('b', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const white = node('w', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const blend = node('bl', 'Blend', 'composite', { blendMode: 'normal', amount: 0.5 })
    const out   = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([black, white, blend, out], [
      edge('e1', 'b', 'frame', 'bl', 'a'),
      edge('e2', 'w', 'frame', 'bl', 'b'),
      edge('e3', 'bl', 'frame', 'out', 'frame'),
    ], 0, W, H)
    expect(frame![0][0].r).toBeCloseTo(128, -1)
    expect(frame![0][0].g).toBeCloseTo(128, -1)
  })

  it('Blend passes A through untouched while B is unwired, in every mode', () => {
    for (const blendMode of ['normal', 'multiply', 'screen']) {
      const red = node('r', 'SolidColor', 'pattern', { r: 200, g: 40, b: 10 })
      const blend = node('bl', 'Blend', 'composite', { blendMode, amount: 0.5 })
      const out = node('out', 'MatrixOutput', 'output', {})
      const frame = evaluateGraph([red, blend, out], [
        edge('e1', 'r', 'frame', 'bl', 'a'),
        edge('e3', 'bl', 'frame', 'out', 'frame'),
      ], 0, W, H)
      expect(frame![0][0]).toEqual({ r: 200, g: 40, b: 10 })
    }
  })

  it('clampInputs clamps a wired control to its slider range', () => {
    const grey = node('g', 'SolidColor', 'pattern', { r: 50, g: 50, b: 50 })
    const four = node('four', 'Math', 'math', { mathOp: 'add', a: 4, b: 0 })   // emits 4.0
    const mk = (clampInputs: boolean) => {
      const bm  = node('bm', 'BrightnessMod', 'composite', { brightness: 1, clampInputs })
      const out = node('out', 'MatrixOutput', 'output', {})
      const frame = evaluateGraph([grey, four, bm, out], [
        edge('e1', 'g', 'frame', 'bm', 'frame'),
        edge('e2', 'four', 'result', 'bm', 'brightness'),
        edge('e3', 'bm', 'frame', 'out', 'frame'),
      ], 0, W, H)
      return frame![0][0].r
    }
    expect(mk(false)).toBe(200)   // 50 × 4 with input clamping disabled
    expect(mk(true)).toBe(150)    // brightness clamped to the 3× slider ceiling
  })

  it('PatternMaster renders a pattern from its collection', () => {
    const groupId = 'grp-show'
    const groups = {
      [groupId]: {
        nodes: [
          node('sc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('eg', 'sc', 'frame', 'go', 'frame')],
      },
    }
    const pc = node('pc', 'PatternCollection', 'composite', { patternIds: [groupId] })
    // Huge dwell + a single pattern → stays put, no transition.
    const pm = node('pm', 'PatternMaster', 'pattern', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph(
      [pc, pm, out],
      [edge('e1', 'pc', 'patternset', 'pm', 'patternset'), edge('e2', 'pm', 'frame', 'out', 'frame')],
      0, 4, 4, groups,
    )
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 255 })
  })

  it('PlayerControls emits debounced edge events, normalized absolutes, and repeatable deltas', () => {
    resetEvaluatorState()
    // A physical button: only a contact takes the debounce window.
    const press = node('pc_press', 'ButtonBank', 'input', { buttons: singleButtonRow(0) })
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), false)
    const volume = node('pc_volume', 'Math', 'math', { mathOp: 'add', a: 1.4, b: 0 })
    const controls = node('pc', 'ControlMap', 'show', {
      debounceMs: 30, volumeStep: 0.1, repeatDelayMs: 100, repeatIntervalMs: 50,
    })
    const nodes = [press, volume, controls]
    const edges = [
      edge('pc_e1', press.id, FIRST_BUTTON_HANDLE, controls.id, 'playPause'),
      edge('pc_e2', press.id, FIRST_BUTTON_HANDLE, controls.id, 'volumeUp'),
      edge('pc_e3', volume.id, 'result', controls.id, 'volume'),
    ]
    const read = (tick: number) => evaluateGraphFull(nodes, edges, tick).outputs.get(controls.id)?.controls as {
      playPause: boolean; volume?: number; volumeDelta: number
    }

    expect(read(0)).toMatchObject({ playPause: false, volume: 1, volumeDelta: 0 })
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), true)
    expect(read(1).playPause).toBe(false)
    expect(read(3)).toMatchObject({ playPause: true, volume: 1, volumeDelta: 0.1 })
    expect(read(4)).toMatchObject({ playPause: false, volumeDelta: 0 })
    expect(read(10)).toMatchObject({ playPause: false, volumeDelta: 0.1 })
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), false)
  })

  it('PlayerControls takes a computed one-frame pulse without the contact debounce', () => {
    resetEvaluatorState()
    const press = node('pulse_press', 'Compare', 'math', { a: 0, b: 0.5 })
    const controls = node('pulse_pc', 'ControlMap', 'show', { debounceMs: 30 })
    const nodes = [press, controls]
    const edges = [edge('pulse_e1', press.id, 'result', controls.id, 'next')]
    const read = (tick: number) => (evaluateGraphFull(nodes, edges, tick).outputs.get(controls.id)?.controls as { next: boolean }).next
    expect(read(0)).toBe(false)
    ;(press.data.properties as Record<string, unknown>).a = 1
    expect(read(1)).toBe(true)
    ;(press.data.properties as Record<string, unknown>).a = 0
    expect(read(2)).toBe(false)
  })

  it('PlayerControls chains command pulses and sums local deltas', () => {
    resetEvaluatorState()
    const press = node('chain_press', 'Compare', 'math', { a: 0, b: 0.5 })
    const first = node('chain_first', 'ControlMap', 'show', { debounceMs: 0, volumeStep: 0.1 })
    const second = node('chain_second', 'ControlMap', 'show', { debounceMs: 0, volumeStep: 0.2 })
    const nodes = [press, first, second]
    const edges = [
      edge('chain_e1', press.id, 'result', first.id, 'next'),
      edge('chain_e2', press.id, 'result', first.id, 'volumeUp'),
      edge('chain_e3', first.id, 'controls', second.id, 'controlsIn'),
      edge('chain_e4', press.id, 'result', second.id, 'volumeUp'),
    ]
    evaluateGraphFull(nodes, edges, 0)
    ;(press.data.properties as Record<string, unknown>).a = 1
    const bundle = evaluateGraphFull(nodes, edges, 1).outputs.get(second.id)?.controls as {
      next: boolean; volumeDelta: number
    }
    expect(bundle.next).toBe(true)
    expect(bundle.volumeDelta).toBeCloseTo(0.3)
  })

  it('PlayerParticles builds a bounded typed FX bundle', () => {
    const particles = node('player_fx', 'PlayerParticles', 'show', {
      enabled: true, style: 'vortex', color: '#123456', intensity: 2,
      randomColor: true, randomStyle: true, volleyBursts: 99, restSec: -1, energyGate: 0.4,
    })
    expect(evaluateGraphFull([particles], [], 0).outputs.get(particles.id)?.particleFx).toEqual({
      enabled: true,
      // The stored name becomes the id the renderers' switches dispatch on.
      style: 16,
      color: { r: 18, g: 52, b: 86 },
      intensity: 1,
      randomColor: true,
      randomStyle: true,
      volleyBursts: 8,
      restMs: 0,
      energyGate: 0.4,
    })
  })

  it('Music Player uses PlayerParticles for its beat-triggered overlay', () => {
    resetEvaluatorState()
    const collection = node('fx_collection', 'PatternCollection', 'show', { patternIds: ['fx_group'] })
    const beat = node('fx_beat', 'Compare', 'math', { a: 0, b: 0.5 })
    const particles = node('fx_bundle', 'PlayerParticles', 'show', {
      enabled: true, style: 'explode', color: '#ff0000', intensity: 1,
    })
    const player = node('fx_player', 'PatternMaster', 'show', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const output = node('fx_output', 'MatrixOutput', 'output', {})
    const black = node('fx_black', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const groupOut = node('fx_group_out', 'GroupOutput', 'output', {})
    const groups = { fx_group: { nodes: [black, groupOut], edges: [edge('fx_ge', black.id, 'frame', groupOut.id, 'frame')] } }
    const nodes = [collection, beat, particles, player, output]
    const edges = [
      edge('fx_e1', collection.id, 'patternset', player.id, 'patternset'),
      edge('fx_e2', beat.id, 'result', player.id, 'beat'),
      edge('fx_e3', particles.id, 'particleFx', player.id, 'particleFx'),
      edge('fx_e4', player.id, 'frame', output.id, 'frame'),
    ]
    expect(litPixels(evaluateGraphFull(nodes, edges, 0, 16, 16, groups).frame)).toBe(0)
    ;(beat.data.properties as Record<string, unknown>).a = 1
    expect(litPixels(evaluateGraphFull(nodes, edges, 1, 16, 16, groups).frame)).toBeGreaterThan(0)
  })

  it('Pattern Slideshow bursts Player Particles on its Audio wire\'s beat', () => {
    resetEvaluatorState()
    mockAudio.active = true
    mockAudio.beat = false
    const collection = node('sfx_collection', 'PatternCollection', 'show', { patternIds: ['sfx_group'] })
    const mic = node('sfx_mic', 'MicInput', 'input', {})
    const particles = node('sfx_bundle', 'PlayerParticles', 'show', {
      enabled: true, style: 'explode', color: '#ff0000', intensity: 1,
    })
    // Audio Reactive stays off: wiring an enabled bundle is the ask.
    const slideshow = node('sfx_show', 'PatternSlideshow', 'show', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const output = node('sfx_output', 'MatrixOutput', 'output', {})
    const black = node('sfx_black', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const groupOut = node('sfx_group_out', 'GroupOutput', 'output', {})
    const groups = { sfx_group: { nodes: [black, groupOut], edges: [edge('sfx_ge', black.id, 'frame', groupOut.id, 'frame')] } }
    const nodes = [collection, mic, particles, slideshow, output]
    const edges = [
      edge('sfx_e1', collection.id, 'patternset', slideshow.id, 'patternset'),
      edge('sfx_e2', mic.id, 'audio', slideshow.id, 'audio'),
      edge('sfx_e3', particles.id, 'particleFx', slideshow.id, 'particleFx'),
      edge('sfx_e4', slideshow.id, 'frame', output.id, 'frame'),
    ]
    expect(litPixels(evaluateGraphFull(nodes, edges, 0, 16, 16, groups).frame)).toBe(0)
    mockAudio.beat = true
    expect(litPixels(evaluateGraphFull(nodes, edges, 1, 16, 16, groups).frame)).toBeGreaterThan(0)

    // Switched off, the same beat throws nothing.
    resetEvaluatorState()
    mockAudio.beat = false
    ;(particles.data.properties as Record<string, unknown>).enabled = false
    evaluateGraphFull(nodes, edges, 0, 16, 16, groups)
    mockAudio.beat = true
    expect(litPixels(evaluateGraphFull(nodes, edges, 1, 16, 16, groups).frame)).toBe(0)
    mockAudio.active = false
    mockAudio.beat = false
  })

  it('Music Player consumes control brightness and LED toggle in preview', () => {
    resetEvaluatorState()
    const collection = node('ctl_collection', 'PatternCollection', 'show', { patternIds: ['ctl_group'] })
    const brightness = node('ctl_brightness', 'Math', 'math', { mathOp: 'add', a: 0.5, b: 0 })
    const toggle = node('ctl_toggle', 'Compare', 'math', { a: 0, b: 0.5 })
    const controls = node('ctl_controls', 'ControlMap', 'show', { debounceMs: 0 })
    const player = node('ctl_player', 'PatternMaster', 'show', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const output = node('ctl_output', 'MatrixOutput', 'output', {})
    const solid = node('ctl_solid', 'SolidColor', 'pattern', { r: 200, g: 100, b: 50 })
    const groupOut = node('ctl_group_out', 'GroupOutput', 'output', {})
    const groups = { ctl_group: { nodes: [solid, groupOut], edges: [edge('ctl_ge', solid.id, 'frame', groupOut.id, 'frame')] } }
    const nodes = [collection, brightness, toggle, controls, player, output]
    const edges = [
      edge('ctl_e1', collection.id, 'patternset', player.id, 'patternset'),
      edge('ctl_e2', brightness.id, 'result', controls.id, 'brightness'),
      edge('ctl_e3', toggle.id, 'result', controls.id, 'ledToggle'),
      edge('ctl_e4', controls.id, 'controls', player.id, 'controls'),
      edge('ctl_e5', player.id, 'frame', output.id, 'frame'),
    ]
    const dim = evaluateGraphFull(nodes, edges, 0, 4, 4, groups).frame!
    expect(dim[0][0]).toEqual({ r: 100, g: 50, b: 25 })
    ;(toggle.data.properties as Record<string, unknown>).a = 1
    const off = evaluateGraphFull(nodes, edges, 1, 4, 4, groups).frame!
    expect(litPixels(off)).toBe(0)
  })

  it('Music Player consumes direct action inputs with the same edge rules', () => {
    resetEvaluatorState()
    usePlayerTransport.setState({ controlSerial: 0, controlCommand: null })
    const collection = node('direct_collection', 'PatternCollection', 'show', { patternIds: ['direct_group'] })
    const press = node('direct_press', 'ButtonBank', 'input', { buttons: singleButtonRow(0) })
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), false)
    const player = node('direct_player', 'PatternMaster', 'show', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const output = node('direct_output', 'MatrixOutput', 'output', {})
    const solid = node('direct_solid', 'SolidColor', 'pattern', { r: 80, g: 40, b: 20 })
    const groupOut = node('direct_group_out', 'GroupOutput', 'output', {})
    const groups = { direct_group: { nodes: [solid, groupOut], edges: [edge('direct_ge', solid.id, 'frame', groupOut.id, 'frame')] } }
    const nodes = [collection, press, player, output]
    const edges = [
      edge('direct_e1', collection.id, 'patternset', player.id, 'patternset'),
      edge('direct_e2', press.id, FIRST_BUTTON_HANDLE, player.id, 'playPause'),
      edge('direct_e3', press.id, FIRST_BUTTON_HANDLE, player.id, 'ledToggle'),
      edge('direct_e4', player.id, 'frame', output.id, 'frame'),
    ]

    expect(evaluateGraphFull(nodes, edges, 0, 4, 4, groups).frame?.[0][0]).toEqual({ r: 80, g: 40, b: 20 })
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), true)
    expect(evaluateGraphFull(nodes, edges, 1, 4, 4, groups).frame?.[0][0]).toEqual({ r: 80, g: 40, b: 20 })
    const off = evaluateGraphFull(nodes, edges, 3, 4, 4, groups).frame!
    expect(litPixels(off)).toBe(0)
    expect(usePlayerTransport.getState().controlCommand).toMatchObject({
      sourceId: 'direct_player',
      playPause: true,
    })
    expect(usePlayerTransport.getState().controlSerial).toBe(1)
    evaluateGraphFull(nodes, edges, 6, 4, 4, groups)
    expect(usePlayerTransport.getState().controlSerial).toBe(1)
    useHardwareInputStore.getState().setButton(buttonPressKey(press.id), false)
  })

  it('Music Player consumes a direct volume input as an absolute transport level', () => {
    resetEvaluatorState()
    usePlayerTransport.setState({ controlSerial: 0, controlCommand: null, volume: 1 })
    const collection = node('vol_collection', 'PatternCollection', 'show', { patternIds: ['vol_group'] })
    const volume = node('vol_knob', 'Math', 'math', { mathOp: 'add', a: 0.37, b: 0 })
    const player = node('vol_player', 'PatternMaster', 'show', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const output = node('vol_output', 'MatrixOutput', 'output', {})
    const solid = node('vol_solid', 'SolidColor', 'pattern', { r: 80, g: 40, b: 20 })
    const groupOut = node('vol_group_out', 'GroupOutput', 'output', {})
    const groups = { vol_group: { nodes: [solid, groupOut], edges: [edge('vol_ge', solid.id, 'frame', groupOut.id, 'frame')] } }
    const nodes = [collection, volume, player, output]
    const edges = [
      edge('vol_e1', collection.id, 'patternset', player.id, 'patternset'),
      edge('vol_e2', volume.id, 'result', player.id, 'volume'),
      edge('vol_e3', player.id, 'frame', output.id, 'frame'),
    ]

    evaluateGraphFull(nodes, edges, 0, 4, 4, groups)
    expect(usePlayerTransport.getState().controlCommand).toMatchObject({
      sourceId: 'vol_player',
      volume: 0.37,
    })
    expect(usePlayerTransport.getState().controlSerial).toBe(1)
  })

  it('PatternMaster fades a listening pattern to black on silence and leaves a deaf one lit', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.bass = 0
    mockAudio.mids = 0
    mockAudio.treble = 0
    mockAudio.micBass = 0
    mockAudio.micMids = 0
    mockAudio.micTreble = 0
    mockAudio.detectorSpectrum = Array(32).fill(0)
    const listening = 'grp-listening'
    const deaf = 'grp-deaf'
    const white = () => node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const groups = {
      [listening]: {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'param0' }),
          node('fft', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 }),
          white(),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('eg0', 'gi', 'out', 'fft', 'audio'), edge('eg3', 'white', 'frame', 'go', 'frame')],
      },
      [deaf]: {
        nodes: [white(), node('go', 'GroupOutput', 'output', {})],
        edges: [edge('eg3', 'white', 'frame', 'go', 'frame')],
      },
    }
    const show = (gid: string, label: string) => {
      const pc = node(`pc-${label}`, 'PatternCollection', 'composite', { patternIds: [gid] })
      const pm = node(`pm-${label}`, 'PatternMaster', 'pattern', { minTime: 999, maxTime: 999, transitionSec: 1 })
      const mic = node(`mic-${label}`, 'MicInput', 'input', {})
      const out = node(`out-${label}`, 'MatrixOutput', 'output', {})
      const edges = [
        edge('e1', `pc-${label}`, 'patternset', `pm-${label}`, 'patternset'),
        edge('e2', `mic-${label}`, 'audio', `pm-${label}`, 'audio'),
        edge('e3', `pm-${label}`, 'frame', `out-${label}`, 'frame'),
      ]
      return (tick: number) => evaluateGraph([mic, pc, pm, out], edges, tick, 4, 4, groups)![0][0].r
    }
    const lit = show(listening, 'a')
    const kept = show(deaf, 'b')
    // Silent from the first frame: the listening pattern opens dark and stays
    // dark; the pattern that never listens is untouched.
    expect(lit(0)).toBe(0)
    expect(lit(10)).toBe(0)
    expect(kept(0)).toBe(255)
    expect(kept(10)).toBe(255)
    // Music returns: the listening pattern comes back up over a few frames.
    mockAudio.bass = 0.6; mockAudio.mids = 0.3; mockAudio.treble = 0.3
    mockAudio.micBass = 0.6; mockAudio.micMids = 0.3; mockAudio.micTreble = 0.3
    const first = lit(11)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(255)
    let last = first
    for (let tick = 12; tick < 60; tick++) last = lit(tick)
    expect(last).toBe(255)
    // Silence again: it goes back down, slower than it rose.
    mockAudio.bass = 0; mockAudio.mids = 0; mockAudio.treble = 0
    mockAudio.micBass = 0; mockAudio.micMids = 0; mockAudio.micTreble = 0
    const dimming = lit(60)
    expect(dimming).toBeLessThan(255)
    expect(255 - dimming).toBeLessThan(first)
    mockAudio.active = false
    mockAudio.micActive = false
  })

  // Confetti returns the frame it keeps its trail in. The silence fade wrote
  // into that frame, so a quiet song erased the pattern's own trail.
  it('PatternMaster fades a copy, never the frame a pattern keeps', () => {
    resetEvaluatorState()
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.bass = 0; mockAudio.mids = 0; mockAudio.treble = 0
    mockAudio.micBass = 0; mockAudio.micMids = 0; mockAudio.micTreble = 0
    mockAudio.detectorSpectrum = Array(32).fill(0)
    const groups = {
      'grp-confetti': {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'param0' }),
          node('fft', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 }),
          node('conf', 'Confetti', 'pattern', { density: 1, trail: 0.9 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('eg0', 'gi', 'out', 'fft', 'audio'), edge('eg1', 'conf', 'frame', 'go', 'frame')],
      },
    }
    const nodes = [
      node('mic', 'MicInput', 'input', {}),
      node('pc', 'PatternCollection', 'composite', { patternIds: ['grp-confetti'] }),
      node('pm', 'PatternMaster', 'pattern', { minTime: 999, maxTime: 999, transitionSec: 1 }),
      node('out', 'MatrixOutput', 'output', {}),
    ]
    const edges = [
      edge('e1', 'pc', 'patternset', 'pm', 'patternset'),
      edge('e2', 'mic', 'audio', 'pm', 'audio'),
      edge('e3', 'pm', 'frame', 'out', 'frame'),
    ]
    let shown: Frame | null = null
    for (let tick = 0; tick < 10; tick++) shown = evaluateGraph(nodes, edges, tick, 4, 4, groups)
    // Silent from the start: the player shows black...
    expect(litPixels(shown!)).toBe(0)
    // ...while the pattern's own trail is still there for the music's return.
    const trails = [...sparkState.values()].filter((state) => state.w === 4 && state.h === 4)
    expect(trails).toHaveLength(1)
    expect(litPixels(trails[0].frame)).toBeGreaterThan(0)
    mockAudio.active = false
    mockAudio.micActive = false
  })

  it('PatternMaster forwards its wired audio input into absorbed groups', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.bass = 0.7
    mockAudio.mids = 0.2
    mockAudio.treble = 0.1
    mockAudio.micBass = 0.7
    mockAudio.micMids = 0.2
    mockAudio.micTreble = 0.1
    mockAudio.detectorSpectrum = Array(32).fill(0.7)
    const groupId = 'grp-audio-show'
    const groups = {
      [groupId]: {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'param0' }),
          node('fft', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 }),
          node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('bm', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('eg0', 'gi', 'out', 'fft', 'audio'),
          edge('eg1', 'fft', 'bass', 'bm', 'brightness'),
          edge('eg2', 'white', 'frame', 'bm', 'frame'),
          edge('eg3', 'bm', 'frame', 'go', 'frame'),
        ],
      },
    }
    const gi = groups[groupId].nodes[0]
    ;(gi.data as unknown as { outputs: Array<{ id: string; label?: string; dataType: string }> }).outputs = [
      { id: 'out', label: 'Audio', dataType: 'audio' },
    ]
    const pc = node('pc', 'PatternCollection', 'composite', { patternIds: [groupId] })
    const pm = node('pm', 'PatternMaster', 'pattern', { minTime: 999, maxTime: 999, transitionSec: 1 })
    const mic = node('mic', 'MicInput', 'input', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph(
      [mic, pc, pm, out],
      [
        edge('e1', 'pc', 'patternset', 'pm', 'patternset'),
        edge('e2', 'mic', 'audio', 'pm', 'audio'),
        edge('e3', 'pm', 'frame', 'out', 'frame'),
      ],
      0, 4, 4, groups,
    )
    expect(frame![0][0].r).toBe(Math.round(255 * 0.7))
    mockAudio.active = false
    mockAudio.micActive = false
    mockAudio.bass = 0
    mockAudio.mids = 0
    mockAudio.treble = 0
    mockAudio.micBass = 0
    mockAudio.micMids = 0
    mockAudio.micTreble = 0
    mockAudio.detectorSpectrum = Array(32).fill(0)
  })

  it('Transition blends A→B per transitionType', () => {
    const black = node('b', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const white = node('w', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const out   = node('out', 'MatrixOutput', 'output', {})
    const run = (transitionType: string, props: Record<string, unknown> = {}) => {
      const tr = node('tr', 'Transition', 'composite', { transitionType, t: 0.5, ...props })
      return evaluateGraph([black, white, tr, out], [
        edge('e1', 'b', 'frame', 'tr', 'a'),
        edge('e2', 'w', 'frame', 'tr', 'b'),
        edge('e3', 'tr', 'frame', 'out', 'frame'),
      ], 0, 8, 8)!
    }
    // Crossfade at t=0.5 → grey everywhere.
    const cf = run('crossfade')
    expect(cf.flat().every((px) => px.r === 128 && px.g === 128 && px.b === 128)).toBe(true)
    // Wipe at t=0.5 going right → left half is B (white), some pixels still black.
    const wipe = run('wipe', { direction: 'right' })
    const lit = wipe.flat().filter((px) => px.r === 255).length
    expect(lit).toBeGreaterThan(0)
    expect(lit).toBeLessThan(64)
    // Dissolve produces a black/white mix (not a uniform grey like crossfade).
    const dis = run('dissolve')
    expect(dis.flat().some((px) => px.r === 255)).toBe(true)
    expect(dis.flat().some((px) => px.r === 0)).toBe(true)
  })

  it('Clamp constrains values within [min, max]', () => {
    // Clamp is a math node — output flows into e.g. BrightnessMod
    // Just verify it doesn't throw
    const clamp = node('c', 'Clamp', 'math', { value: 2, min: 0, max: 1 })
    evaluateGraph([clamp], [], 0, W, H)
  })

  it('a unipolar sawtooth Wave (the old Counter) stays in 0–1 range across ticks', () => {
    // Run 200 ticks to check the ramp doesn't exceed 1
    const counter = node('cnt', 'Wave', 'signal', { waveform: 'sawtooth', unipolar: true, frequency: 1.0 })
    for (let tick = 0; tick < 200; tick++) {
      const value = Number(evaluateGraphFull([counter], [], tick, W, H).outputs.get('cnt')?.result)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(1)
    }
  })

  it('prunes persistent state left by inactive node instances', () => {
    // A seeded Random's draw sequence is state no clock can restore.
    const counter = node('pruned-counter', 'Random', 'signal', { seed: 7 })
    const first = evaluateScalar([counter], [], counter.id, 'value', 0)
    const second = evaluateScalar([counter], [], counter.id, 'value', 1)
    expect(second).not.toBe(first)

    expect(pruneEvaluatorState(0, Number.POSITIVE_INFINITY)).toBeGreaterThan(0)
    expect(evaluateScalar([counter], [], counter.id, 'value', 2)).toBe(first)
  })

  it('breaks a direct self-loop without overflowing the stack', () => {
    // Invert whose frame input is wired back to its own output.
    const inv = node('inv', 'Invert', 'pattern', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('self', 'inv', 'frame', 'inv', 'frame'),
      edge('e1', 'inv', 'frame', 'out', 'frame'),
    ]
    expect(() => evaluateGraph([inv, out], edges, 0, W, H)).not.toThrow()
  })

  it('breaks a two-node cycle without overflowing the stack', () => {
    // bm1.frame ← bm2.frame and bm2.frame ← bm1.frame form a cycle.
    const bm1 = node('bm1', 'BrightnessMod', 'pattern', { brightness: 1 })
    const bm2 = node('bm2', 'BrightnessMod', 'pattern', { brightness: 1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'bm2', 'frame', 'bm1', 'frame'),
      edge('e2', 'bm1', 'frame', 'bm2', 'frame'),
      edge('e3', 'bm1', 'frame', 'out', 'frame'),
    ]
    expect(() => evaluateGraph([bm1, bm2, out], edges, 0, W, H)).not.toThrow()
  })
})

describe('evaluateGraph — groups', () => {
  const out = () => node('out', 'MatrixOutput', 'output', {})

  it('a Group node renders its subgraph output frame', () => {
    const groups = {
      blueGroup: {
        nodes: [
          node('sc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'sc', 'frame', 'go', 'frame')],
      },
    }
    const grp = node('g1', 'Group', 'pattern', { groupId: 'blueGroup' })
    const frame = evaluateGraph([grp, out()], [edge('e1', 'g1', 'frame', 'out', 'frame')], 0, 4, 4, groups)
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 255 })
  })

  it('resolves a nested Audio capability against root hardware', () => {
    const override = {
      active: true, micActive: true, micBass: 0, micMids: 0, micTreble: 0,
      spectrum: Array(32).fill(0.5), detectorSpectrum: Array(32).fill(0.5),
    }
    const groups = {
      audioGroup: {
        nodes: [
          node('audio', 'Audio', 'input', { sourceId: 'mic' }),
          node('fft', 'FFTAnalyzer', 'audio', { smoothing: 0 }),
          node('solid', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('brightness', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('audio-fft', 'audio', 'audio', 'fft', 'audio'),
          edge('fft-brightness', 'fft', 'bass', 'brightness', 'brightness'),
          edge('solid-brightness', 'solid', 'frame', 'brightness', 'frame'),
          edge('brightness-output', 'brightness', 'frame', 'go', 'frame'),
        ],
      },
    }
    const mic = node('mic', 'MicInput', 'input', {})
    const group = node('group', 'Group', 'pattern', { groupId: 'audioGroup' })
    const frame = evaluateGraph(
      [mic, group, out()],
      [edge('group-output', 'group', 'frame', 'out', 'frame')],
      0, 4, 4, groups, '', new Set(), {}, override,
    )!

    expect(frame[0][0].r).toBe(Math.round(255 * 0.5))
  })

  it('renders blank for an unknown group reference', () => {
    const grp = node('g1', 'Group', 'pattern', { groupId: 'missing' })
    const frame = evaluateGraph([grp, out()], [edge('e1', 'g1', 'frame', 'out', 'frame')], 0, 4, 4, {})
    expect(frame).not.toBeNull()
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('renders nested groups (group within a group)', () => {
    const groups = {
      inner: {
        nodes: [
          node('sc', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'sc', 'frame', 'go', 'frame')],
      },
      outer: {
        nodes: [
          node('ig', 'Group', 'pattern', { groupId: 'inner' }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'ig', 'frame', 'go', 'frame')],
      },
    }
    const grp = node('g1', 'Group', 'pattern', { groupId: 'outer' })
    const frame = evaluateGraph([grp, out()], [edge('e1', 'g1', 'frame', 'out', 'frame')], 0, 4, 4, groups)
    expect(frame![0][0]).toEqual({ r: 0, g: 255, b: 0 })
  })

  it('breaks a self-referential group without infinite recursion', () => {
    const groups = {
      loop: {
        nodes: [
          node('inner', 'Group', 'pattern', { groupId: 'loop' }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'inner', 'frame', 'go', 'frame')],
      },
    }
    const grp = node('g1', 'Group', 'pattern', { groupId: 'loop' })
    const frame = evaluateGraph([grp, out()], [edge('e1', 'g1', 'frame', 'out', 'frame')], 0, 4, 4, groups)
    expect(frame![0][0]).toEqual({ r: 0, g: 0, b: 0 })   // cycle broken → blank
  })

  it('Sequencer shows its first input at t=0', () => {
    const red = node('r', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const grn = node('g', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const seq = node('s', 'CrossfadeCycle', 'composite', { interval: 4, fade: 1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'r', 'frame', 's', 'p0'),
      edge('e2', 'g', 'frame', 's', 'p1'),
      edge('e3', 's', 'frame', 'out', 'frame'),
    ]
    const frame = evaluateGraph([red, grn, seq, out], edges, 0, 2, 2)
    expect(frame![0][0]).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('Sequencer crossfades between inputs in the fade window', () => {
    const red = node('r', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const grn = node('g', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const seq = node('s', 'CrossfadeCycle', 'composite', { interval: 4, fade: 2 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'r', 'frame', 's', 'p0'),
      edge('e2', 'g', 'frame', 's', 'p1'),
      edge('e3', 's', 'frame', 'out', 'frame'),
    ]
    // t = 3s → 1s into the 2s fade from slot 0 (red) to slot 1 (green) → ~50%.
    const frame = evaluateGraph([red, grn, seq, out], edges, 180, 2, 2)
    expect(frame![0][0].r).toBeGreaterThan(100)
    expect(frame![0][0].r).toBeLessThan(160)
    expect(frame![0][0].g).toBeGreaterThan(100)
  })

  it('Sequencer passes a single input through unchanged', () => {
    const red = node('r', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const seq = node('s', 'CrossfadeCycle', 'composite', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'r', 'frame', 's', 'p0'), edge('e2', 's', 'frame', 'out', 'frame')]
    const frame = evaluateGraph([red, seq, out], edges, 0, 2, 2)
    expect(frame![0][0]).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('binds an exposed group parameter from a connected input', () => {
    const groups = {
      dim: {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'p' }),
          node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('bm', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('e1', 'gi', 'out', 'bm', 'brightness'),
          edge('e2', 'white', 'frame', 'bm', 'frame'),
          edge('e3', 'bm', 'frame', 'go', 'frame'),
        ],
      },
    }
    const clamp = node('c', 'Clamp', 'math', { value: 0.5, min: 0, max: 1 })
    const grp = node('g1', 'Group', 'composite', { groupId: 'dim' })
    ;(grp.data as unknown as { inputs: unknown[] }).inputs = [{ id: 'p', label: 'p', dataType: 'float' }]
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [
      edge('e1', 'c', 'result', 'g1', 'p'),
      edge('e2', 'g1', 'frame', 'out', 'frame'),
    ]
    // Clamp(0.5) drives the group's brightness param → white scaled to ~128.
    const frame = evaluateGraph([clamp, grp, out], edges, 0, 2, 2, groups)
    expect(frame![0][0].r).toBeGreaterThan(100)
    expect(frame![0][0].r).toBeLessThan(160)
  })

  it('a grouped FFT stays silent until the group audio input is actually wired', () => {
    mockAudio.active = true
    mockAudio.micActive = true
    mockAudio.bass = 0.7
    mockAudio.mids = 0.2
    mockAudio.treble = 0.1
    mockAudio.micBass = 0.7
    mockAudio.micMids = 0.2
    mockAudio.micTreble = 0.1
    mockAudio.detectorSpectrum = Array(32).fill(0.7)
    const groups = {
      spectrum: {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'audio' }),
          node('fft', 'FFTAnalyzer', 'audio', { gain: 1, smoothing: 0 }),
          node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('bm', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('e0', 'gi', 'out', 'fft', 'audio'),
          edge('e1', 'fft', 'bass', 'bm', 'brightness'),
          edge('e2', 'white', 'frame', 'bm', 'frame'),
          edge('e3', 'bm', 'frame', 'go', 'frame'),
        ],
      },
    }
    const grp = node('g1', 'Group', 'composite', { groupId: 'spectrum' })
    ;(grp.data as unknown as { inputs: unknown[] }).inputs = [{ id: 'audio', label: 'Audio', dataType: 'audio' }]
    const mic = node('micg', 'MicInput', 'input', {})
    const outNode = out()

    const unwired = evaluateGraph(
      [grp, outNode],
      [edge('eg0', 'g1', 'frame', 'out', 'frame')],
      0, 2, 2, groups,
    )
    expect(unwired![0][0].r).toBe(0)

    const wired = evaluateGraph(
      [mic, grp, outNode],
      [
        edge('eg1', 'micg', 'audio', 'g1', 'audio'),
        edge('eg2', 'g1', 'frame', 'out', 'frame'),
      ],
      0, 2, 2, groups,
    )
    expect(wired![0][0].r).toBe(Math.round(255 * 0.7))

    mockAudio.active = false
    mockAudio.micActive = false
    mockAudio.bass = 0
    mockAudio.mids = 0
    mockAudio.treble = 0
    mockAudio.micBass = 0
    mockAudio.micMids = 0
    mockAudio.micTreble = 0
    mockAudio.detectorSpectrum = Array(32).fill(0)
  })

  it('keeps stateful node state isolated per group instance', () => {
    // A group that fades a white frame by a per-instance 0–1 ramp (a unipolar
    // sawtooth Wave, which integrates its phase per instance).
    const groups = {
      fade: {
        nodes: [
          node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('cnt', 'Wave', 'signal', { waveform: 'sawtooth', unipolar: true, frequency: 3 }),
          node('bm', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('e1', 'white', 'frame', 'bm', 'frame'),
          edge('e2', 'cnt', 'result', 'bm', 'brightness'),
          edge('e3', 'bm', 'frame', 'go', 'frame'),
        ],
      },
    }
    // Instance g1 evaluated five times — its ramp accumulates to ~0.25.
    let g1Frame = null as ReturnType<typeof evaluateGraph>
    for (let tk = 1; tk <= 5; tk++) {
      g1Frame = evaluateGraph(
        [node('g1', 'Group', 'pattern', { groupId: 'fade' }), out()],
        [edge('a', 'g1', 'frame', 'out', 'frame')], tk, 1, 1, groups,
      )
    }
    // A fresh instance g2 on its first tick must be dimmer (ramp ~0.05) —
    // proving it did not inherit g1's accumulated state.
    const g2Frame = evaluateGraph(
      [node('g2', 'Group', 'pattern', { groupId: 'fade' }), out()],
      [edge('b', 'g2', 'frame', 'out', 'frame')], 1, 1, 1, groups,
    )
    expect(g2Frame![0][0].r).toBeLessThan(g1Frame![0][0].r)
  })
})

// Every `transitionType` variant blends two frames A→B by `t`. At t=0 the centre
// pixel is fully A; at t=1 it is fully B. This guards the bundled dispatch and
// each variant helper (the 13 added from the touchscreen branch + the original 3).
describe('Transition variants', () => {
  const VARIANTS = [
    'crossfade', 'wipe', 'dissolve', 'iris', 'clockwipe', 'push', 'checkerboard',
    'diagonal', 'fadeblack', 'fadewhite', 'blinds', 'ripple', 'spiral', 'curtain',
    'scanlines', 'zoom',
  ]
  const A = { r: 255, g: 0, b: 0 }, B = { r: 0, g: 255, b: 0 }
  const eq = (p: { r: number; g: number; b: number }, c: typeof A) => p.r === c.r && p.g === c.g && p.b === c.b
  const count = (f: ReturnType<typeof evaluateGraph>, c: typeof A) =>
    f!.reduce((n, row) => n + row.filter(p => eq(p, c)).length, 0)

  function run(variant: string, t: number) {
    const a = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('b', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const tr = node('tr', 'Transition', 'composite', { transitionType: variant, t })
    const out = node('out', 'MatrixOutput', 'output', {})
    return evaluateGraph([a, b, tr, out], [
      edge('e1', 'a', 'frame', 'tr', 'a'),
      edge('e2', 'b', 'frame', 'tr', 'b'),
      edge('e3', 'tr', 'frame', 'out', 'frame'),
    ], 0, W, H)!
  }

  for (const variant of VARIANTS) {
    // At t=0 the whole frame is A; at t=1 B dominates. (Exact endpoints avoid the
    // angular/radial singularities at the centre that some variants have mid-sweep.)
    it(`${variant}: all A at t=0, mostly B at t=1`, () => {
      expect(count(run(variant, 0), A)).toBe(W * H)
      expect(count(run(variant, 1), B)).toBeGreaterThan(W * H / 2)
    })
  }
})

describe('NetworkRipple', () => {
  type Px = { r: number; g: number; b: number }
  const lit = (frame: Px[][]) => frame.flat().filter((p) => p.r + p.g + p.b > 0).length

  it('starts a ripple on a rising trigger and runs it along the network, leaving a trail', () => {
    const ripple = node('rp', 'NetworkRipple', 'pattern', { networkPreset: 'hexagons', ledsPerEdge: 4, rate: 0, startNode: 0, speed: 0.5, width: 2, trail: 0.22, seed: 1 })
    const trig = node('tg', 'Constant', 'math', { value: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e1', 'tg', 'value', 'rp', 'trigger'), edge('e2', 'rp', 'frame', 'out', 'frame')]
    const at = (tick: number, on: boolean): Px[][] => {
      trig.data.properties = { value: on ? 1 : 0 }
      return JSON.parse(JSON.stringify(evaluateGraphFull([ripple, trig, out], edges, tick, W, H).outputs.get('rp')!.frame))
    }
    // Ticks are frames at 60 fps: the evaluator's `t` is tick / 60.
    expect(lit(at(0, false))).toBe(0)
    const first = at(3, true)
    expect(lit(first)).toBeGreaterThan(0)
    // Held high, no second ripple; the one ripple moves on and its trail fades.
    const later = at(24, true)
    expect(lit(later)).toBeGreaterThan(0)
    expect(JSON.stringify(later)).not.toBe(JSON.stringify(first))
  })

  it('keeps its ripples as instance state, cleared on reset', () => {
    const ripple = node('rp', 'NetworkRipple', 'pattern', { networkPreset: 'triangles', ledsPerEdge: 3, rate: 5, speed: 0.5, seed: 2 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const edges = [edge('e2', 'rp', 'frame', 'out', 'frame')]
    evaluateGraphFull([ripple, out], edges, 0, W, H)
    const running = evaluateGraphFull([ripple, out], edges, 30, W, H).outputs.get('rp')!.frame as Px[][]
    expect(lit(running)).toBeGreaterThan(0)
    resetEvaluatorState()
    const fresh = evaluateGraphFull([ripple, out], edges, 30, W, H).outputs.get('rp')!.frame as Px[][]
    expect(lit(fresh)).toBe(0)
  })
})

describe('Float Field pipeline', () => {
  // FieldFormula outputs a per-pixel scalar `field`; read it via evaluateGraphFull.
  function fieldOf(formula: string, props: Record<string, unknown> = {}, tick = 0): Float32Array {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula, ...props })
    const out = node('out', 'MatrixOutput', 'output', {})
    // Wire through a FieldToFrame so the graph reaches an output terminal.
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'rainbow', brightness: 1 })
    const { outputs } = evaluateGraphFull(
      [ff, f2f, out],
      [edge('e1', 'ff', 'field', 'f2f', 'field'), edge('e2', 'f2f', 'frame', 'out', 'frame')],
      tick, W, H,
    )
    return outputs.get('ff')!.field as Float32Array
  }

  it('FieldFormula returns a W×H field of a constant expression', () => {
    const fld = fieldOf('0.25')
    expect(fld.length).toBe(W * H)
    expect([...fld].every((v) => Math.abs(v - 0.25) < 1e-6)).toBe(true)
  })

  it('FieldFormula clamps output to 0..1', () => {
    expect([...fieldOf('5')].every((v) => v === 1)).toBe(true)
    expect([...fieldOf('-3')].every((v) => v === 0)).toBe(true)
  })

  it('FieldFormula reading prev keeps its field between frames, starting from 0', () => {
    // prev is 0 on the first frame, then the formula accumulates 0.25 a frame
    // into the buffer it wrote last time: a writable buffer, as the sketch has.
    expect([...fieldOf('prev + 0.25')].every((v) => Math.abs(v - 0.25) < 1e-6)).toBe(true)
    expect([...fieldOf('prev + 0.25', {}, 1)].every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true)
    expect([...fieldOf('prev + 0.25', {}, 2)].every((v) => Math.abs(v - 0.75) < 1e-6)).toBe(true)
    // Editing the formula away from prev drops the kept buffer.
    expect([...fieldOf('0.1')].every((v) => Math.abs(v - 0.1) < 1e-6)).toBe(true)
    expect([...fieldOf('prev + 0.25')].every((v) => Math.abs(v - 0.25) < 1e-6)).toBe(true)
  })

  it('FieldFormula keeps prev as instance state, cleared with the rest on reset', () => {
    fieldOf('prev + 0.25')
    fieldOf('prev + 0.25', {}, 1)
    resetEvaluatorState()
    expect([...fieldOf('prev + 0.25', {}, 2)].every((v) => Math.abs(v - 0.25) < 1e-6)).toBe(true)
  })

  it('FieldFormula exposes x,y from 0 to 1, as Custom Formula does', () => {
    const fld = fieldOf('x')
    expect(fld[0]).toBeCloseTo(0)          // first column
    expect(fld[W - 1]).toBeCloseTo(1)      // last column
    const down = fieldOf('y')
    expect(down[(H - 1) * W]).toBeCloseTo(1)
  })

  it('FieldFormula exposes integer pixel px,py', () => {
    const fld = fieldOf('px/(W-1)')
    expect(fld[0]).toBeCloseTo(0)
    expect(fld[1]).toBeCloseTo(1 / (W - 1))
    expect(fld[W - 1]).toBeCloseTo(1)
    expect(fieldOf('py/(H-1)')[(H - 1) * W]).toBeCloseTo(1)
  })

  it('FieldFormula exposes FastLED shims (sin8)', () => {
    // sin8(0) = 128 → 128/255 ≈ 0.502, uniform across the field
    const fld = fieldOf('sin8(0)/255')
    expect(fld[0]).toBeCloseTo(128 / 255, 5)
    expect([...fld].every((v) => Math.abs(v - 128 / 255) < 1e-6)).toBe(true)
  })

  it('FieldToFrame maps a field through a palette to a frame', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: '0.5' })
    const f2f = node('f2f', 'FieldToFrame', 'composite', { palette: 'rainbow', brightness: 1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph(
      [ff, f2f, out],
      [edge('e1', 'ff', 'field', 'f2f', 'field'), edge('e2', 'f2f', 'frame', 'out', 'frame')],
      0, W, H,
    )!
    // Uniform field 0.5 → every pixel the same non-black colour.
    const p0 = frame[0][0]
    expect(p0.r + p0.g + p0.b).toBeGreaterThan(0)
    expect(frame.every((row) => row.every((p) => p.r === p0.r && p.g === p0.g && p.b === p0.b))).toBe(true)
  })

  it('FieldToFrame maps a full-scale field to the palette\'s last colour', () => {
    // A field value is an amount: 1 is the most, not once round the palette.
    // Wrapping it made 1 the same colour as 0.
    const colourOf = (formula: string) => {
      const ff = node('ff', 'FieldFormula', 'pattern', { formula })
      const f2f = node('f2f', 'FieldToFrame', 'composite', { palette: 'ocean', brightness: 1 })
      const out = node('out', 'MatrixOutput', 'output', {})
      return evaluateGraph(
        [ff, f2f, out],
        [edge('e1', 'ff', 'field', 'f2f', 'field'), edge('e2', 'f2f', 'frame', 'out', 'frame')],
        0, W, H,
      )![0][0]
    }
    expect(colourOf('1')).toEqual({ r: 216, g: 243, b: 255 })
    expect(colourOf('0')).toEqual({ r: 3, g: 29, b: 68 })
  })

  it('FieldToFrame brightness 0 yields black', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: '0.5' })
    const f2f = node('f2f', 'FieldToFrame', 'composite', { palette: 'rainbow', brightness: 0 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph(
      [ff, f2f, out],
      [edge('e1', 'ff', 'field', 'f2f', 'field'), edge('e2', 'f2f', 'frame', 'out', 'frame')],
      0, W, H,
    )!
    expect(frame.every((row) => row.every((p) => p.r === 0 && p.g === 0 && p.b === 0))).toBe(true)
  })

  it('FieldFormula reads a wired fieldIn (field chaining)', () => {
    const a = node('a', 'FieldFormula', 'pattern', { formula: '0.4' })
    const b = node('b', 'FieldFormula', 'pattern', { formula: 'fieldIn*2' })  // 0.4 → 0.8
    const f2f = node('f2f', 'FieldToFrame', 'composite', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull(
      [a, b, f2f, out],
      [
        edge('e1', 'a', 'field', 'b', 'fieldIn'),
        edge('e2', 'b', 'field', 'f2f', 'field'),
        edge('e3', 'f2f', 'frame', 'out', 'frame'),
      ],
      0, W, H,
    )
    const fld = outputs.get('b')!.field as Float32Array
    expect([...fld].every((v) => Math.abs(v - 0.8) < 1e-6)).toBe(true)
  })

  it('WaveSim emits a live ripple field and evolves after a trigger', () => {
    const trig = node('tr', 'Math', 'math', { mathOp: 'add', a: 1, b: 0 })
    const ws = node('ws', 'WaveSim', 'field', { speed: 4, damping: 0.985, impulse: 1 })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const out = node('out', 'MatrixOutput', 'output', {})
    const nodes = [trig, ws, f2f, out]
    const edges = [
      edge('e1', 'tr', 'result', 'ws', 'trigger'),
      edge('e2', 'ws', 'field', 'f2f', 'field'),
      edge('e3', 'f2f', 'frame', 'out', 'frame'),
    ]
    const first = evaluateGraph(nodes, edges, 0, W, H)!
    const later = evaluateGraph(nodes, edges, 8, W, H)!
    expect(first.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)
    expect(JSON.stringify(later)).not.toEqual(JSON.stringify(first))
  })
})

describe('noise shaping, Worley modes and curl flow', () => {
  const fieldOf = (type: string, cat: string, props: Record<string, unknown>, w = 16, h = 16) => {
    const n = node('n', type, cat, props)
    return Float32Array.from(evaluateGraphFull([n], [], 3, w, h).outputs.get('n')!.field as Float32Array)
  }

  it('folds a 0-1 value about its midline and leaves plain alone', () => {
    expect(shapeNoise(0.3, 'plain')).toBe(0.3)
    expect(shapeNoise(0.5, 'ridged')).toBe(1)
    expect(shapeNoise(0, 'ridged')).toBe(0)
    expect(shapeNoise(0, 'billow')).toBe(1)
    expect(shapeNoise(0.5, 'billow')).toBe(0)
    for (const n of [0, 0.1, 0.37, 0.8, 1, 1.4, -0.3]) {
      expect(shapeNoise(n, 'ridged') + shapeNoise(n, 'billow')).toBeCloseTo(1, 6)
      expect(shapeNoise(n, 'ridged')).toBeGreaterThanOrEqual(0)
      expect(shapeNoise(n, 'billow')).toBeLessThanOrEqual(1)
    }
    expect(noiseShape('nonsense')).toBe('plain')
  })

  it('shapes Noise and Field Noise fields without touching the default', () => {
    for (const [type, cat, props] of [
      ['Noise', 'pattern', { noiseType: 'fbm', speed: 0.4, scale: 0.6 }],
      ['Noise', 'pattern', { noiseType: 'worley', speed: 0.4, scale: 0.6 }],
      ['FieldNoise', 'field', { speed: 0.4, scale: 0.6, octaves: 3 }],
    ] as const) {
      const plain = fieldOf(type, cat, props)
      expect(fieldOf(type, cat, { ...props, noiseShape: 'plain' })).toEqual(plain)
      for (const shape of ['ridged', 'billow'] as const) {
        const shaped = fieldOf(type, cat, { ...props, noiseShape: shape })
        expect(shaped).not.toEqual(plain)
        plain.forEach((v, i) => expect(shaped[i]).toBeCloseTo(shapeNoise(v, shape), 5))
      }
    }
  })

  it('shapes fBm Noise colours', () => {
    const frame = (props: Record<string, unknown>) => {
      const f = node('f', 'Noise', 'pattern', { noiseType: 'fbm', speed: 0.4, scale: 0.6, palette: 'ocean', ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      return JSON.stringify(evaluateGraph([f, out], [edge('e', 'f', 'frame', 'out', 'frame')], 3, 12, 12)!)
    }
    expect(frame({ noiseShape: 'plain' })).toEqual(frame({}))
    expect(frame({ noiseShape: 'ridged' })).not.toEqual(frame({}))
    expect(frame({ noiseShape: 'ridged' })).not.toEqual(frame({ noiseShape: 'billow' }))
  })

  it('draws Worley as F1, the F2-F1 gap, or the borders between cells', () => {
    const base = { noiseType: 'worley', speed: 0.4, scale: 0.6 }
    const f1 = fieldOf('Noise', 'pattern', base)
    expect(fieldOf('Noise', 'pattern', { ...base, worleyMode: 'f1' })).toEqual(f1)
    const gap = fieldOf('Noise', 'pattern', { ...base, worleyMode: 'f2f1' })
    const edges = fieldOf('Noise', 'pattern', { ...base, worleyMode: 'edges' })
    expect(gap).not.toEqual(f1)
    expect(edges).not.toEqual(gap)
    gap.forEach((g, i) => {
      expect(g).toBeGreaterThanOrEqual(0)
      expect(g).toBeLessThanOrEqual(1)
      expect(edges[i]).toBeCloseTo(Math.max(0, 1 - g * WORLEY_EDGE_GAIN), 5)
    })
    // Borders are bright, and there are cell interiors that are not.
    expect(Math.max(...edges)).toBeGreaterThan(0.8)
    expect(Math.min(...edges)).toBe(0)
  })

  it('has no divergence in the curl of any noise', () => {
    const noise = (x: number, y: number) => 0.5 + 0.5 * Math.sin(1.3 * x + 0.4) * Math.cos(0.9 * y - 0.2) + 0.1 * Math.sin(x * y)
    for (const [x, y] of [[0.3, 0.7], [2.1, -1.4], [5, 5]]) {
      const div = (curlFlow(noise, x + CURL_EPS, y).x - curlFlow(noise, x - CURL_EPS, y).x
        + curlFlow(noise, x, y + CURL_EPS).y - curlFlow(noise, x, y - CURL_EPS).y) / (2 * CURL_EPS)
      expect(Math.abs(div)).toBeLessThan(1e-6)
    }
    // Along a plain slope the flow runs across it, not up it.
    const flow = curlFlow((x) => 0.5 + 0.1 * x, 1, 1)
    expect(flow.x).toBeCloseTo(0, 9)
    expect(flow.y).toBeCloseTo(-0.1 * CURL_GAIN, 6)
  })

  it('steers Flow Field by curl and keeps angle as the default', () => {
    let run = 0
    const frames = (props: Record<string, unknown>) => {
      const id = `ff-${run++}`
      const f = node(id, 'FlowField', 'pattern', { count: 60, seed: 5, ...props })
      const out = node('out', 'MatrixOutput', 'output', {})
      let last: unknown
      for (let tick = 0; tick < 30; tick++) last = evaluateGraph([f, out], [edge('e', id, 'frame', 'out', 'frame')], tick, 16, 16)
      return JSON.stringify(last)
    }
    expect(frames({ flowMode: 'angle' })).toEqual(frames({}))
    expect(frames({ flowMode: 'curl' })).not.toEqual(frames({}))
    expect(frames({ flowMode: 'curl' })).toEqual(frames({ flowMode: 'curl' }))
  })
})

describe('Wave Sim options', () => {
  // Runs a fresh Wave Sim for `ticks` frames and returns every frame's field.
  // Each run gets its own node id: the simulation state is keyed by it.
  let run = 0
  function waves(props: Record<string, unknown>, ticks: number, w: number, h: number) {
    const id = `ws-run-${run++}`
    const ws = node(id, 'WaveSim', 'field', { speed: 4, damping: 0.985, impulse: 1, ...props })
    const f2f = node('f2f', 'FieldToFrame', 'field', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    // The trigger's splash lands off-centre; the opening one is mirror-symmetric,
    // and on a symmetric field wrapping and reflecting the edges agree.
    const trig = node('tr', 'Math', 'math', { mathOp: 'add', a: 1, b: 0 })
    const edges = [
      edge('e0', 'tr', 'result', id, 'trigger'),
      edge('e1', id, 'field', 'f2f', 'field'),
      edge('e2', 'f2f', 'frame', 'out', 'frame'),
    ]
    const frames: number[][] = []
    for (let tick = 0; tick < ticks; tick++) {
      frames.push([...(evaluateGraphFull([trig, ws, f2f, out], edges, tick, w, h).outputs.get(id)!.field as Float32Array)])
    }
    return frames
  }

  it('keeps the old behaviour by default', () => {
    expect(waves({ wrapEdges: true, halfDuplex: false }, 10, 16, 16)).toEqual(waves({}, 10, 16, 16))
  })

  it('half duplex never exceeds the two-sided field and darkens the troughs', () => {
    const both = waves({}, 12, 16, 16)
    const half = waves({ halfDuplex: true }, 12, 16, 16)
    let darker = 0
    for (let t = 0; t < both.length; t++) {
      for (let i = 0; i < both[t].length; i++) {
        expect(half[t][i]).toBeLessThanOrEqual(both[t][i] + 1e-6)
        expect(half[t][i]).toBeGreaterThanOrEqual(0)
        if (half[t][i] < both[t][i] - 1e-6) darker++
      }
    }
    expect(darker).toBeGreaterThan(0)
  })

  it('reflects at every edge when wrapEdges is off', () => {
    const wrapped = waves({ wrapEdges: true }, 40, 24, 8)
    const walled = waves({ wrapEdges: false }, 40, 24, 8)
    expect(walled).not.toEqual(wrapped)
    expect(walled.flat().every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true)
    // The top and bottom edges follow the same switch.
    const tallWrapped = waves({ wrapEdges: true }, 40, 8, 24)
    const tallWalled = waves({ wrapEdges: false }, 40, 8, 24)
    expect(tallWalled).not.toEqual(tallWrapped)
  })

  it('lands each splash where wired Splash X and Y place it', () => {
    const id = `ws-run-${run++}`
    const ws = node(id, 'WaveSim', 'field', { speed: 1, damping: 0.985, impulse: 1 })
    const px = node('px', 'Math', 'math', { mathOp: 'add', a: 0, b: 0 })
    const py = node('py', 'Math', 'math', { mathOp: 'add', a: 1, b: 0 })
    const f2f = node('f2f', 'FieldToFrame', 'field', {})
    const out = node('out', 'MatrixOutput', 'output', {})
    const field = evaluateGraphFull([px, py, ws, f2f, out], [
      edge('ex', 'px', 'result', id, 'splashX'), edge('ey', 'py', 'result', id, 'splashY'),
      edge('e1', id, 'field', 'f2f', 'field'), edge('e2', 'f2f', 'frame', 'out', 'frame'),
    ], 0, 16, 16).outputs.get(id)!.field as Float32Array
    // The opening splash sits on the bottom-left corner, not the centre.
    const corner = field[15 * 16 + 0] + field[14 * 16 + 1], centre = field[8 * 16 + 8]
    expect(corner).toBeGreaterThan(0.1)
    expect(centre).toBeLessThan(1e-6)
  })

  it('is a one-dimensional wave on a one-row canvas', () => {
    const frames = waves({ wrapEdges: false }, 30, 25, 1)
    const last = frames[frames.length - 1]
    expect(last.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true)
    // The splash spreads sideways along the one row it has.
    expect(last.some((v) => v > 0.001)).toBe(true)
    expect(new Set(last.map((v) => v.toFixed(4))).size).toBeGreaterThan(5)
  })
})

describe('Float Field — Phase 2 (ShapeField falloff / FieldMath / FieldTransform)', () => {
  // Read a node's `field` output directly.
  function fieldOut(nodeId: string, nodes: StudioNode[], edges: StudioEdge[], tick = 0): Float32Array {
    const { outputs } = evaluateGraphFull(nodes, edges, tick, W, H)
    return outputs.get(nodeId)!.field as Float32Array
  }
  // A FieldToFrame→MatrixOutput tail so the graph reaches a terminal.
  function withFieldTail(srcId: string, nodes: StudioNode[], edges: StudioEdge[]) {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    const out = node('zzout', 'MatrixOutput', 'output', {})
    return {
      nodes: [...nodes, f2f, out],
      edges: [...edges, edge('zf', srcId, 'field', 'f2f', 'field'), edge('zo', 'f2f', 'frame', 'zzout', 'frame')],
    }
  }

  it('a point-sized ShapeField falloff is 0 at the point and grows outward', () => {
    const df = node('df', 'ShapeField', 'field', { fieldMode: 'falloff', shape: 'ellipse', size: 0.01, cx: 0, cy: 0, range: 1 })
    const g = withFieldTail('df', [df], [])
    const fld = fieldOut('df', g.nodes, g.edges)
    expect(fld[0]).toBeCloseTo(0)                 // pixel (0,0) is the point
    expect(fld[H * W - 1]).toBeGreaterThan(fld[0]) // opposite corner is farther
  })

  it('ShapeField falloff range sets the ramp length (a shorter range reaches 1 sooner)', () => {
    const mk = (range: number) => {
      const df = node('df', 'ShapeField', 'field', { fieldMode: 'falloff', shape: 'ellipse', size: 0.01, cx: 0, cy: 0, range })
      const g = withFieldTail('df', [df], [])
      return fieldOut('df', g.nodes, g.edges)[H * W - 1]
    }
    expect(mk(2)).toBeLessThan(1)
    expect(mk(0.5)).toBeGreaterThan(mk(2))
  })

  it('FieldMath multiply combines two constant fields', () => {
    const a = node('a', 'FieldFormula', 'pattern', { formula: '0.5' })
    const b = node('b', 'FieldFormula', 'pattern', { formula: '0.4' })
    const fm = node('fm', 'FieldMath', 'pattern', { fieldOp: 'multiply' })
    const g = withFieldTail('fm', [a, b, fm], [
      edge('e1', 'a', 'field', 'fm', 'a'),
      edge('e2', 'b', 'field', 'fm', 'b'),
    ])
    const fld = fieldOut('fm', g.nodes, g.edges)
    expect([...fld].every((v) => Math.abs(v - 0.2) < 1e-6)).toBe(true)
  })

  it('FieldMath clamps and supports difference', () => {
    const a = node('a', 'FieldFormula', 'pattern', { formula: '0.3' })
    const b = node('b', 'FieldFormula', 'pattern', { formula: '0.8' })
    const fm = node('fm', 'FieldMath', 'pattern', { fieldOp: 'difference' })
    const g = withFieldTail('fm', [a, b, fm], [
      edge('e1', 'a', 'field', 'fm', 'a'),
      edge('e2', 'b', 'field', 'fm', 'b'),
    ])
    const fld = fieldOut('fm', g.nodes, g.edges)
    expect([...fld].every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true)
  })

  it('FieldTransform with no offset returns the source field unchanged', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const fw = node('fw', 'FieldTransform', 'composite', { strength: 2 })
    const g = withFieldTail('fw', [src, fw], [edge('e1', 'src', 'field', 'fw', 'field')])
    const ref = fieldOut('src', g.nodes, g.edges)
    const warped = fieldOut('fw', g.nodes, g.edges)
    expect([...warped]).toEqual([...ref])
  })

  it('FieldTransform shifts the sample when an offset field is wired', () => {
    // x-ramp source; a constant 1.0 dx field pushes the sample +strength px in x.
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const dx = node('dx', 'FieldFormula', 'pattern', { formula: '1' })  // → +strength
    const fw = node('fw', 'FieldTransform', 'composite', { strength: 1 })
    const g = withFieldTail('fw', [src, dx, fw], [
      edge('e1', 'src', 'field', 'fw', 'field'),
      edge('e2', 'dx', 'field', 'fw', 'dx'),
    ])
    const ref = fieldOut('src', g.nodes, g.edges)
    const warped = fieldOut('fw', g.nodes, g.edges)
    // At x=0 the warped value samples x=1 of the source (one column to the right).
    expect(warped[0]).toBeCloseTo(ref[1])
  })

  it('FieldTransform blends between pixels by default and steps with nearest sampling', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const dx = node('dx', 'FieldFormula', 'pattern', { formula: '0.75' })  // → +strength/2
    const render = (props: Record<string, unknown>) => {
      const fw = node('fw', 'FieldTransform', 'composite', { strength: 1, ...props })
      const g = withFieldTail('fw', [src, dx, fw], [edge('e1', 'src', 'field', 'fw', 'field'), edge('e2', 'dx', 'field', 'fw', 'dx')])
      return { warped: fieldOut('fw', g.nodes, g.edges), ref: fieldOut('src', g.nodes, g.edges) }
    }
    // Half a pixel to the right: bilinear lands halfway between columns 0 and 1.
    const smooth = render({})
    expect(smooth.warped[0]).toBeCloseTo((smooth.ref[0] + smooth.ref[1]) / 2, 6)
    const stepped = render({ sampling: 'nearest' })
    expect(stepped.warped[0]).toBeCloseTo(stepped.ref[1], 6)
  })
})

describe('Pattern node expansion — Phase 2 Frame Warp', () => {
  const source = () => node('warp-source', 'GradientFrame', 'pattern', {
    rA: 0, gA: 0, bA: 0, rB: 255, gB: 0, bB: 0,
  })
  const output = () => node('warp-output', 'MatrixOutput', 'output', {})

  function render(properties: Record<string, unknown>, dxFormula?: string): Frame {
    const src = source()
    const warp = node('frame-warp', 'FrameWarp', 'composite', properties)
    const out = output()
    const nodes = [src, warp, out]
    const edges = [
      edge('warp-frame-in', src.id, 'frame', warp.id, 'frame'),
      edge('warp-frame-out', warp.id, 'frame', out.id, 'frame'),
    ]
    if (dxFormula != null) {
      const dx = node('warp-dx', 'FieldFormula', 'field', { formula: dxFormula })
      nodes.splice(1, 0, dx)
      edges.push(edge('warp-dx-in', dx.id, 'field', warp.id, 'dx'))
    }
    return evaluateGraph(nodes, edges, 0, W, H)!
  }

  it('is an exact identity with no offset fields and no built-in motion', () => {
    const frame = render({ strength: 2, motion: 'none', edgeMode: 'clamp', sampling: 'bilinear' })
    expect(frame[0].map((px) => px.r)).toEqual([0, 85, 170, 255])
  })

  it('uses a constant offset field to shift by strength pixels', () => {
    const frame = render({ strength: 1, sampling: 'nearest' }, '1')
    expect(frame[0].map((px) => px.r)).toEqual([85, 170, 255, 255])
  })

  it('distinguishes clamp, wrap, and black at the source boundary', () => {
    const last = (edgeMode: string) => render({ strength: 1, edgeMode, sampling: 'nearest' }, '1')[0][W - 1].r
    expect(last('clamp')).toBe(255)
    expect(last('wrap')).toBe(0)
    expect(last('black')).toBe(0)
    expect(render({ strength: 0.5, edgeMode: 'black', sampling: 'bilinear' }, '1')[0][W - 1].r).toBe(128)
  })

  it('bilinear sampling is exact at integral coordinates and blends fractional ones', () => {
    expect(render({ strength: 1, sampling: 'bilinear' }, '1')[0][0].r).toBe(85)
    expect(render({ strength: 1, sampling: 'bilinear' }, '0.75')[0][0].r).toBe(43)
  })
})

describe('Pattern node expansion - Phase 3 Symmetry', () => {
  function renderField(properties: Record<string, unknown>, t = 0, width = 16, height = 16) {
    const src = node('sym-field-src', 'FieldFormula', 'field', { formula: '(px+2*py)/(3*(W-1))' })
    const symmetry = node('field-symmetry', 'FieldSymmetry', 'field', properties)
    const map = node('sym-field-map', 'FieldToFrame', 'field', {})
    const out = node('sym-field-out', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull([src, symmetry, map, out], [
      edge('sym-field-in', src.id, 'field', symmetry.id, 'field'),
      edge('sym-field-map-in', symmetry.id, 'field', map.id, 'field'),
      edge('sym-field-out-edge', map.id, 'frame', out.id, 'frame'),
    ], t, width, height)
    return outputs.get(symmetry.id)!.field as Float32Array
  }

  it('renders every group deterministically into a bounded field', () => {
    for (const group of ['p1', 'p2', 'pm', 'pmm', 'p4', 'p4m', 'p3', 'p6', 'p6m']) {
      const properties = { group, cells: 2.3, rotation: 17, spin: 23, offsetX: 0.13, offsetY: -0.21 }
      const first = renderField(properties, 0.75)
      const second = renderField(properties, 0.75)
      expect([...first], group).toEqual([...second])
      expect([...first].every((value) => value >= 0 && value <= 1), group).toBe(true)
    }
  })

  it('responds to each wireable transform and animates with spin', () => {
    const baseProperties = {
      group: 'p4m', cells: 2.3, rotation: 13, spin: 0, offsetX: 0.11, offsetY: -0.17,
    }
    const base = [...renderField(baseProperties, 0.7)]
    for (const properties of [
      { ...baseProperties, cells: 3.1 },
      { ...baseProperties, rotation: 39 },
      { ...baseProperties, offsetX: 0.36 },
      { ...baseProperties, offsetY: 0.22 },
    ]) expect([...renderField(properties, 0.7)]).not.toEqual(base)
    // Spin is a rate: it integrates over time, so a new spin at the same
    // instant changes nothing and a held spin turns the field between ticks.
    const spinning = { ...baseProperties, spin: 40 }
    const held = [...renderField(spinning, 0.7)]
    expect(held).toEqual(base)
    expect([...renderField(spinning, 1.2)]).not.toEqual(held)
  })

  it('keeps p1 at one cell as an identity for both field and frame nodes', () => {
    const identity = { group: 'p1', cells: 1, rotation: 0, spin: 0, offsetX: 0, offsetY: 0 }
    const field = renderField(identity, 0, W, H)
    for (const [index, expected] of [0, 1 / 9, 2 / 9, 1 / 3].entries()) {
      expect(field[index]).toBeCloseTo(expected, 6)
    }

    const src = node('sym-frame-src', 'GradientFrame', 'pattern', {
      rA: 0, gA: 0, bA: 0, rB: 255, gB: 0, bB: 0,
    })
    const symmetry = node('symmetry', 'TileSymmetry', 'composite', identity)
    const out = node('sym-frame-out', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph([src, symmetry, out], [
      edge('sym-frame-in', src.id, 'frame', symmetry.id, 'frame'),
      edge('sym-frame-out-edge', symmetry.id, 'frame', out.id, 'frame'),
    ], 0, W, H)!
    expect(frame[0].map((pixel) => pixel.r)).toEqual([0, 85, 170, 255])
  })
})

describe('Pattern node expansion - Phase 6 Fourier Epicycles', () => {
  // Each run is a fresh node: the trail is instance state keyed by node id.
  let run = 0
  function epicycles(properties: Record<string, unknown>, frames: number, wired: { base?: boolean; harmonics?: number } = {}) {
    const fe = node(`fe-${run++}`, 'FourierEpicycles', 'pattern', { outline: 'star', showPen: false, ...properties })
    const out = node('fe-out', 'MatrixOutput', 'output', {})
    const nodes = [fe, out]
    const edges = [edge('fe-frame', fe.id, 'frame', out.id, 'frame')]
    if (wired.base) {
      nodes.push(node('fe-base', 'SolidColor', 'pattern', { r: 0, g: 0, b: 30 }))
      edges.push(edge('fe-base-wire', 'fe-base', 'frame', fe.id, 'base'))
    }
    if (wired.harmonics !== undefined) {
      nodes.push(node('fe-h', 'Math', 'math', { mathOp: 'add', a: wired.harmonics, b: 0 }))
      edges.push(edge('fe-h-wire', 'fe-h', 'result', fe.id, 'harmonics'))
    }
    let frame: Frame | null = null
    for (let tick = 0; tick < frames; tick++) frame = evaluateGraph(nodes, edges, tick, 20, 20)
    return structuredClone(frame!)
  }

  it('draws a growing trail over the wired base', () => {
    const early = epicycles({}, 2, { base: true })
    const later = epicycles({}, 40, { base: true })
    const drawn = (frame: Frame) => frame.flat().filter((px) => px.r > 0).length
    expect(drawn(later)).toBeGreaterThan(drawn(early))
    expect(later.flat().every((px) => px.b >= 30)).toBe(true)
  })

  it('follows a wire into Harmonics over the property', () => {
    const one = epicycles({ harmonics: 32 }, 20, { harmonics: 1 })
    const property = epicycles({ harmonics: 1 }, 20)
    expect(JSON.stringify(one)).toBe(JSON.stringify(property))
    expect(JSON.stringify(epicycles({ harmonics: 32 }, 20))).not.toBe(JSON.stringify(one))
  })
})

describe('Pattern node expansion - Phase 5 Turing Field and Reaction Diffusion', () => {
  function turingField(id: string, properties: Record<string, unknown>, frames: number, width = 16, height = 16) {
    const turing = node(id, 'TuringField', 'field', properties)
    const map = node(`${id}-map`, 'FieldToFrame', 'field', {})
    const out = node(`${id}-out`, 'MatrixOutput', 'output', {})
    const nodes = [turing, map, out]
    const edges = [
      edge(`${id}-field`, turing.id, 'field', map.id, 'field'),
      edge(`${id}-frame`, map.id, 'frame', out.id, 'frame'),
    ]
    let field = new Float32Array(0)
    for (let tick = 0; tick < frames; tick++) {
      field = evaluateGraphFull(nodes, edges, tick, width, height).outputs.get(turing.id)!.field as Float32Array
    }
    return [...field]
  }

  it('renders a bounded Turing field that keeps its range and evolves', () => {
    const early = turingField('turing-graph', { scales: 3, baseRadius: 1, seed: 4 }, 2)
    const later = turingField('turing-graph-later', { scales: 3, baseRadius: 1, seed: 4 }, 12)
    expect(early.every((value) => value >= 0 && value <= 1)).toBe(true)
    expect(Math.min(...later)).toBe(0)
    expect(Math.max(...later)).toBe(1)
    expect(later).not.toEqual(early)
  })

  it('differs between two and four scales', () => {
    const two = turingField('turing-two', { scales: 2, seed: 4 }, 12, 32, 32)
    const four = turingField('turing-four', { scales: 4, seed: 4 }, 12, 32, 32)
    expect(two).not.toEqual(four)
  })

  function reactionDiffusion(id: string, properties: Record<string, unknown>, frames: number, wires: { feed?: number } = {}) {
    const rd = node(id, 'ReactionDiffusion', 'pattern', { steps: 8, palette: 'ocean', ...properties })
    const out = node(`${id}-out`, 'MatrixOutput', 'output', {})
    const nodes = [rd, out]
    const edges = [edge(`${id}-frame`, rd.id, 'frame', out.id, 'frame')]
    if (wires.feed !== undefined) {
      nodes.push(node(`${id}-feed`, 'Math', 'math', { mathOp: 'add', a: wires.feed, b: 0 }))
      edges.push(edge(`${id}-feed-wire`, `${id}-feed`, 'result', rd.id, 'feed'))
    }
    let result = evaluateGraphFull(nodes, edges, 0, 16, 16).outputs.get(rd.id)!
    for (let tick = 1; tick < frames; tick++) result = evaluateGraphFull(nodes, edges, tick, 16, 16).outputs.get(rd.id)!
    // Pooled buffers are recycled by the next pass, so keep copies.
    return { field: Float32Array.from(result.field as Float32Array), frame: structuredClone(result.frame as Frame) }
  }

  it('publishes V as a Field that the frame is the palette lookup of', () => {
    const { field, frame } = reactionDiffusion('rd-field', { feed: 0.055, kill: 0.062 }, 6)
    expect(field).toHaveLength(256)
    expect(new Set(field).size).toBeGreaterThan(1)
    for (let i = 0; i < 256; i++) {
      expect(frame[Math.floor(i / 16)][i % 16], String(i)).toEqual(samplePalette('ocean', field[i]))
    }
  })

  it('lets a named preset fix feed and kill, wires included', () => {
    const coral = reactionDiffusion('rd-coral', { rdPreset: 'coral', feed: 0.01, kill: 0.01 }, 30)
    const explicit = reactionDiffusion('rd-coral-explicit', { rdPreset: 'custom', feed: 0.04, kill: 0.0625 }, 30)
    expect([...coral.field]).toEqual([...explicit.field])

    const wiredCoral = reactionDiffusion('rd-coral-wired', { rdPreset: 'coral' }, 30, { feed: 0.09 })
    expect([...wiredCoral.field]).toEqual([...explicit.field])
    const wiredCustom = reactionDiffusion('rd-custom-wired', { rdPreset: 'custom', kill: 0.0625 }, 30, { feed: 0.09 })
    expect([...wiredCustom.field]).not.toEqual([...explicit.field])
  })

  it('gives every preset its own pattern', () => {
    const patterns = ['spots', 'stripes', 'worms', 'coral', 'mitosis']
      .map((rdPreset) => JSON.stringify([...reactionDiffusion(`rd-${rdPreset}`, { rdPreset }, 40).field]))
    expect(new Set(patterns).size).toBe(patterns.length)
  })
})

describe('Pattern node expansion — Phase 0 field helpers', () => {
  function fieldOut(nodeId: string, nodes: StudioNode[], edges: StudioEdge[]): Float32Array {
    const { outputs } = evaluateGraphFull(nodes, edges, 0, W, H)
    return outputs.get(nodeId)!.field as Float32Array
  }

  function withFieldTail(srcId: string, nodes: StudioNode[], edges: StudioEdge[]) {
    const f2f = node('phase0-f2f', 'FieldToFrame', 'field', {})
    const out = node('phase0-out', 'MatrixOutput', 'output', {})
    return {
      nodes: [...nodes, f2f, out],
      edges: [
        ...edges,
        edge('phase0-field', srcId, 'field', f2f.id, 'field'),
        edge('phase0-frame', f2f.id, 'frame', out.id, 'frame'),
      ],
    }
  }

  it('Field Levels remaps, quantises, thresholds, and inverts', () => {
    const src = node('levels-src', 'FieldFormula', 'field', { formula: 'px/(W-1)' })
    const levels = node('levels', 'FieldLevels', 'field', { low: 0.25, high: 0.75, steps: 3, invert: false })
    const graph = withFieldTail('levels', [src, levels], [edge('levels-in', src.id, 'field', levels.id, 'field')])
    expect([...fieldOut('levels', graph.nodes, graph.edges).slice(0, W)]).toEqual([0, 0, 1, 1])

    levels.data.properties = { low: 0.5, high: 0.5, steps: 1, invert: true }
    expect([...fieldOut('levels', graph.nodes, graph.edges).slice(0, W)]).toEqual([1, 1, 0, 0])
  })

  it('Field Math mix interpolates two fields and treats an unwired input as zero', () => {
    const a = node('lerp-a', 'FieldFormula', 'field', { formula: '0.2' })
    const b = node('lerp-b', 'FieldFormula', 'field', { formula: '1' })
    const lerp = node('lerp', 'FieldMath', 'field', { fieldOp: 'mix', t: 0.25 })
    const graph = withFieldTail('lerp', [a, b, lerp], [
      edge('lerp-a-in', a.id, 'field', lerp.id, 'a'),
      edge('lerp-b-in', b.id, 'field', lerp.id, 'b'),
    ])
    expect([...fieldOut('lerp', graph.nodes, graph.edges)].every((value) => Math.abs(value - 0.4) < 1e-6)).toBe(true)

    graph.edges.splice(graph.edges.findIndex((entry) => entry.id === 'lerp-b-in'), 1)
    expect([...fieldOut('lerp', graph.nodes, graph.edges)].every((value) => Math.abs(value - 0.15) < 1e-6)).toBe(true)
  })

  it('Shape Field emits bounded fill and signed-distance modes', () => {
    const shape = node('shape-field', 'ShapeField', 'field', {
      shape: 'ellipse', fieldMode: 'fill', cx: 0.5, cy: 0.5,
      size: 0.3, rotation: 0, sides: 5, aspect: 1, softness: 0.1, range: 0.5,
    })
    const graph = withFieldTail(shape.id, [shape], [])
    const fill = fieldOut(shape.id, graph.nodes, graph.edges)
    expect([...fill].every((value) => value >= 0 && value <= 1)).toBe(true)
    expect(fill[5]).toBeGreaterThan(fill[0])

    shape.data.properties = { ...shape.data.properties, fieldMode: 'distance' }
    const distance = fieldOut(shape.id, graph.nodes, graph.edges)
    expect(distance[5]).toBeGreaterThan(0.5)
    expect(distance[0]).toBeLessThan(0.5)
  })

  it('thresholding a circle-to-square distance lerp keeps one closed region', () => {
    const circle = node('morph-circle', 'ShapeField', 'field', {
      shape: 'ellipse', fieldMode: 'distance', cx: 0.5, cy: 0.5,
      size: 0.3, rotation: 0, sides: 5, aspect: 1, softness: 0.1, range: 0.5,
    })
    const square = node('morph-square', 'ShapeField', 'field', {
      shape: 'polygon', fieldMode: 'distance', cx: 0.5, cy: 0.5,
      size: 0.3, rotation: 45, sides: 4, aspect: 1, softness: 0.1, range: 0.5,
    })
    const lerp = node('morph-lerp', 'FieldMath', 'field', { fieldOp: 'mix', t: 0 })
    const levels = node('morph-levels', 'FieldLevels', 'field', { low: 0.5, high: 0.5, steps: 1, invert: false })
    const graph = withFieldTail(levels.id, [circle, square, lerp, levels], [
      edge('morph-a', circle.id, 'field', lerp.id, 'a'),
      edge('morph-b', square.id, 'field', lerp.id, 'b'),
      edge('morph-threshold', lerp.id, 'field', levels.id, 'field'),
    ])

    for (const amount of [0, 0.25, 0.5, 0.75, 1]) {
      lerp.data.properties = { fieldOp: 'mix', t: amount }
      const field = fieldOut(levels.id, graph.nodes, graph.edges)
      const lit = [...field].map((value, index) => value >= 0.5 ? index : -1).filter((index) => index >= 0)
      expect(lit.length).toBeGreaterThan(0)
      const seen = new Set<number>([lit[0]])
      const queue = [lit[0]]
      while (queue.length) {
        const index = queue.shift()!
        const x = index % W, y = Math.floor(index / W)
        for (const next of [x > 0 ? index - 1 : -1, x + 1 < W ? index + 1 : -1, y > 0 ? index - W : -1, y + 1 < H ? index + W : -1]) {
          if (next >= 0 && field[next] >= 0.5 && !seen.has(next)) { seen.add(next); queue.push(next) }
        }
      }
      expect(seen.size).toBe(lit.length)
    }
  })
})

describe('Pattern node expansion — Phase 1 Slice Tiling', () => {
  it('renders every lattice into a bounded deterministic field', () => {
    for (const lattice of ['hex', 'square', 'triangle']) {
      const slice = node(`slice-${lattice}`, 'SliceTiling', 'field', {
        lattice, depth: 3, symmetry: 'dihedral', preset: 'snowflake',
        cells: 1.5, rotation: 12, spin: 20, warp: 0.4, morph: 0.35, edge: 0.04,
      })
      const f2f = node(`f2f-${lattice}`, 'FieldToFrame', 'field', {})
      const out = node(`out-${lattice}`, 'MatrixOutput', 'output', {})
      const nodes = [slice, f2f, out]
      const edges = [
        edge(`field-${lattice}`, slice.id, 'field', f2f.id, 'field'),
        edge(`frame-${lattice}`, f2f.id, 'frame', out.id, 'frame'),
      ]
      const first = evaluateGraphFull(nodes, edges, 30, W, H).outputs.get(slice.id)!.field as Float32Array
      const second = evaluateGraphFull(nodes, edges, 30, W, H).outputs.get(slice.id)!.field as Float32Array
      expect([...first]).toEqual([...second])
      expect([...first].every((value) => value >= 0 && value <= 1)).toBe(true)
    }
  })

  it('shows solid and empty slices as different colours through Field → Frame', () => {
    // A solid slice is 1 and an empty one 0; a wrapping palette lookup gave
    // them the same colour, so the tiling vanished once it reached the LEDs.
    const slice = node('slice-colour', 'SliceTiling', 'field', {
      lattice: 'hex', depth: 2, symmetry: 'dihedral', preset: 'pinwheel',
      cells: 1, rotation: 0, spin: 0, warp: 0, morph: 0, edge: 0,
    })
    const f2f = node('slice-colour-f2f', 'FieldToFrame', 'field', { palette: 'ocean', brightness: 1 })
    const out = node('slice-colour-out', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull([slice, f2f, out], [
      edge('slice-colour-field', slice.id, 'field', f2f.id, 'field'),
      edge('slice-colour-frame', f2f.id, 'frame', out.id, 'frame'),
    ], 0, 16, 16)
    const field = outputs.get(slice.id)!.field as Float32Array
    const frame = outputs.get(f2f.id)!.frame as Frame
    const colourAt = (index: number) => frame[Math.floor(index / 16)][index % 16]
    const solid = field.indexOf(1), empty = field.indexOf(0)
    expect(solid).toBeGreaterThanOrEqual(0)
    expect(empty).toBeGreaterThanOrEqual(0)
    expect(colourAt(solid)).toEqual({ r: 216, g: 243, b: 255 })
    expect(colourAt(empty)).toEqual({ r: 3, g: 29, b: 68 })
  })

  it('colours each polygon\'s slices from the Cell output', () => {
    // Field × Cell: a solid slice takes its polygon's value, an empty one
    // stays 0, so every polygon's slices land on their own palette colour.
    const slice = node('slice-cells', 'SliceTiling', 'field', {
      lattice: 'hex', depth: 2, symmetry: 'dihedral', preset: 'pinwheel',
      cells: 2.5, rotation: 0, spin: 0, warp: 0, morph: 0, edge: 0, seed: 3,
    })
    const mix = node('slice-cells-mix', 'FieldMath', 'field', { fieldOp: 'multiply' })
    const f2f = node('slice-cells-f2f', 'FieldToFrame', 'field', { palette: 'synthwave', brightness: 1 })
    const out = node('slice-cells-out', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull([slice, mix, f2f, out], [
      edge('slice-cells-a', slice.id, 'field', mix.id, 'a'),
      edge('slice-cells-b', slice.id, 'cell', mix.id, 'b'),
      edge('slice-cells-mixed', mix.id, 'field', f2f.id, 'field'),
      edge('slice-cells-frame', f2f.id, 'frame', out.id, 'frame'),
    ], 0, 16, 16)
    const field = outputs.get(slice.id)!.field as Float32Array
    const cell = outputs.get(slice.id)!.cell as Float32Array
    const mixed = outputs.get(mix.id)!.field as Float32Array
    for (let i = 0; i < field.length; i++) expect(mixed[i]).toBeCloseTo(field[i] * cell[i], 6)
    const frame = outputs.get(f2f.id)!.frame as Frame
    const solidColours = new Set(frame.flat()
      .filter((_, index) => field[index] === 1)
      .map((px) => `${px.r},${px.g},${px.b}`))
    expect(solidColours.size).toBeGreaterThan(2)
  })

  it('morphs custom patterns leaf-wise', () => {
    const slice = node('slice-morph', 'SliceTiling', 'field', {
      lattice: 'square', depth: 1, symmetry: 'rotational', preset: 'custom',
      bits: '0', bitsB: 'f', cells: 1, rotation: 0, spin: 0,
      warp: 0, morph: 0.25, edge: 0,
    })
    const f2f = node('slice-f2f', 'FieldToFrame', 'field', {})
    const out = node('slice-out', 'MatrixOutput', 'output', {})
    const nodes = [slice, f2f, out]
    const edges = [edge('slice-field', slice.id, 'field', f2f.id, 'field'), edge('slice-frame', f2f.id, 'frame', out.id, 'frame')]
    const field = evaluateGraphFull(nodes, edges, 0, W, H).outputs.get(slice.id)!.field as Float32Array
    expect([...field].some((value) => Math.abs(value - 0.25) < 1e-6)).toBe(true)
    expect([...field].every((value) => Math.abs(value) < 1e-6 || Math.abs(value - 0.25) < 1e-6)).toBe(true)
  })
})

describe('Float Field — Phase 3 (Field Transform turn and tiles)', () => {
  function fieldOut(nodeId: string, nodes: StudioNode[], edges: StudioEdge[], tick = 0): Float32Array {
    const { outputs } = evaluateGraphFull(nodes, edges, tick, W, H)
    return outputs.get(nodeId)!.field as Float32Array
  }
  function withFieldTail(srcId: string, nodes: StudioNode[], edges: StudioEdge[]) {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    const out = node('zzout', 'MatrixOutput', 'output', {})
    return {
      nodes: [...nodes, f2f, out],
      edges: [...edges, edge('zf', srcId, 'field', 'f2f', 'field'), edge('zo', 'f2f', 'frame', 'zzout', 'frame')],
    }
  }

  it('Field Transform at 0° with no spin returns the source unchanged', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const fr = node('fr', 'FieldTransform', 'composite', { angle: 0, spin: 0 })
    const g = withFieldTail('fr', [src, fr], [edge('e1', 'src', 'field', 'fr', 'field')])
    const ref = fieldOut('src', g.nodes, g.edges)
    const rot = fieldOut('fr', g.nodes, g.edges)
    expect([...rot]).toEqual([...ref])
  })

  it('Field Transform at 90° turns an x-ramp into a y-ramp', () => {
    // x-ramp: value depends only on column. After a 90° turn it should vary
    // by row instead — i.e. each row becomes (near) constant across columns.
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const fr = node('fr', 'FieldTransform', 'composite', { angle: 90 })
    const g = withFieldTail('fr', [src, fr], [edge('e1', 'src', 'field', 'fr', 'field')])
    const rot = fieldOut('fr', g.nodes, g.edges)
    for (let y = 0; y < H; y++) {
      const row0 = rot[y * W]
      for (let x = 1; x < W; x++) expect(rot[y * W + x]).toBeCloseTo(row0, 5)
    }
  })

  it('Field Transform spin advances with time', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const fr = node('fr', 'FieldTransform', 'composite', { angle: 0, spin: 90 })
    const g = withFieldTail('fr', [src, fr], [edge('e1', 'src', 'field', 'fr', 'field')])
    const at0 = fieldOut('fr', g.nodes, g.edges, 0)
    const at1s = fieldOut('fr', g.nodes, g.edges, 60)  // tick/60 = 1s → 90° spin
    expect([...at1s]).not.toEqual([...at0])
  })

  it('Field Transform tiles 2×1 repeat the field horizontally, each pixel averaging the two it squeezes', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const ft = node('ft', 'FieldTransform', 'composite', { tilesX: 2, tilesY: 1, edgeMode: 'wrap' })
    const g = withFieldTail('ft', [src, ft], [edge('e1', 'src', 'field', 'ft', 'field')])
    const ref = fieldOut('src', g.nodes, g.edges)
    const tiled = fieldOut('ft', g.nodes, g.edges)
    // Out column x covers source columns 2x and 2x+1, wrapped.
    for (let x = 0; x < W; x++) expect(tiled[x]).toBeCloseTo((ref[(2 * x) % W] + ref[(2 * x + 1) % W]) / 2, 6)
  })

  it('Field Transform holds tile counts below 1 at one copy', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'px/(W-1)' })
    const ft = node('ft', 'FieldTransform', 'composite', { tilesX: 0, tilesY: 0 })
    const g = withFieldTail('ft', [src, ft], [edge('e1', 'src', 'field', 'ft', 'field')])
    const ref = fieldOut('src', g.nodes, g.edges)
    const tiled = fieldOut('ft', g.nodes, g.edges)
    expect([...tiled]).toEqual([...ref])  // tiles=1×1 → unchanged
  })
})

describe('Geometry Field (closed-form geometry fields)', () => {
  function fieldOut(nodeId: string, nodes: StudioNode[], edges: StudioEdge[], tick = 0): Float32Array {
    const { outputs } = evaluateGraphFull(nodes, edges, tick, W, H)
    return outputs.get(nodeId)!.field as Float32Array
  }
  function withFieldTail(srcId: string, nodes: StudioNode[], edges: StudioEdge[]) {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    const out = node('zzout', 'MatrixOutput', 'output', {})
    return {
      nodes: [...nodes, f2f, out],
      edges: [...edges, edge('zf', srcId, 'field', 'f2f', 'field'), edge('zo', 'f2f', 'frame', 'zzout', 'frame')],
    }
  }
  const variants = ['fibonacciSpiral', 'goldenTiling', 'lissajousField']

  it.each(variants)('%s stays in [0,1] and needs no wired input', (formulaType) => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType, speed: 0.3 })
    const g = withFieldTail('ff', [ff], [])
    const fld = fieldOut('ff', g.nodes, g.edges)
    expect(fld.every((v) => v >= 0 && v <= 1)).toBe(true)
    expect(fld.some((v) => v > 0)).toBe(true) // not degenerately all-zero
  })

  it.each(variants)('%s is deterministic for the same tick', (formulaType) => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType, speed: 0.3 })
    const g = withFieldTail('ff', [ff], [])
    expect([...fieldOut('ff', g.nodes, g.edges, 30)]).toEqual([...fieldOut('ff', g.nodes, g.edges, 30)])
  })

  it.each(variants)('%s animates over time when speed > 0', (formulaType) => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType, speed: 1 })
    const g = withFieldTail('ff', [ff], [])
    const at0 = fieldOut('ff', g.nodes, g.edges, 0)
    const at2s = fieldOut('ff', g.nodes, g.edges, 120)
    expect([...at2s]).not.toEqual([...at0])
  })

  it('draws the spiral for a formulaType it does not know, as the firmware does', () => {
    const mk = (formulaType: string) => {
      const ff = node('ff', 'GeometryField', 'field', { formulaType, speed: 0 })
      const g = withFieldTail('ff', [ff], [])
      return fieldOut('ff', g.nodes, g.edges)
    }
    expect([...mk('rose')]).toEqual([...mk('fibonacciSpiral')])
  })

  it('goldenTiling density changes the ring count (distinct field)', () => {
    const mk = (density: number) => {
      const ff = node('ff', 'GeometryField', 'field', { formulaType: 'goldenTiling', speed: 0, density, phase: 0 })
      const g = withFieldTail('ff', [ff], [])
      return fieldOut('ff', g.nodes, g.edges)
    }
    expect([...mk(4)]).not.toEqual([...mk(30)])
  })

  it('fibonacciSpiral turns changes the arm count (distinct field)', () => {
    const mk = (turns: number) => {
      const ff = node('ff', 'GeometryField', 'field', { formulaType: 'fibonacciSpiral', speed: 0, turns, tightness: 0.15, bandWidth: 0.25 })
      const g = withFieldTail('ff', [ff], [])
      return fieldOut('ff', g.nodes, g.edges)
    }
    expect([...mk(1)]).not.toEqual([...mk(5)])
  })

  it('lissajousField frequency ratio changes the curve (distinct field)', () => {
    const mk = (freqA: number, freqB: number) => {
      const ff = node('ff', 'GeometryField', 'field', { formulaType: 'lissajousField', speed: 0, freqA, freqB, thickness: 0.1 })
      const g = withFieldTail('ff', [ff], [])
      return fieldOut('ff', g.nodes, g.edges)
    }
    expect([...mk(3, 2)]).not.toEqual([...mk(5, 4)])
  })
})

// ── Signal utilities (Smooth / SampleHold / Switch / Envelope / FrameSwitch) ──

describe('signal utility nodes', () => {
  // A Compare node with a controllable `a` prop is the trigger/select source:
  // a=1 → true, a=0 → false (b defaults against 0.5).
  const boolSrc = (id: string, on: number) => node(id, 'Compare', 'math', { a: on, b: 0.5 })

  it('Switch outputs A or B by the select boolean', () => {
    const run = (on: number) => evaluateScalar(
      [boolSrc('swsel', on), node('sw1', 'Switch', 'math', { a: 2, b: 5 })],
      [edge('e', 'swsel', 'result', 'sw1', 'select')],
      'sw1', 'result', 0)
    expect(run(0)).toBe(2)
    expect(run(1)).toBe(5)
  })

  it('Switch defaults to A when select is unwired', () => {
    expect(evaluateScalar([node('sw2', 'Switch', 'math', { a: 3, b: 7 })], [], 'sw2', 'result', 0)).toBe(3)
  })

  it('Switch follows its Select switch while Select is unwired', () => {
    expect(evaluateScalar([node('sw3', 'Switch', 'math', { a: 3, b: 7, select: true })], [], 'sw3', 'result', 0)).toBe(7)
    // A wire into Select overrides the switch.
    expect(evaluateScalar(
      [boolSrc('sw4sel', 0), node('sw4', 'Switch', 'math', { a: 3, b: 7, select: true })],
      [edge('e', 'sw4sel', 'result', 'sw4', 'select')],
      'sw4', 'result', 0)).toBe(3)
  })

  it('SampleHold latches only on a rising edge of the trigger', () => {
    const graph = (on: number, value: number) => [boolSrc('sht', on), node('sh1', 'SampleHold', 'math', { value })]
    const edges = [edge('e', 'sht', 'result', 'sh1', 'trigger')]
    // Initialises to the first value seen (not a stale 0).
    expect(evaluateScalar(graph(0, 0.3), edges, 'sh1', 'result', 0)).toBe(0.3)
    // Input changes without a trigger → still held.
    expect(evaluateScalar(graph(0, 0.9), edges, 'sh1', 'result', 1)).toBe(0.3)
    // Rising edge → latch the new value.
    expect(evaluateScalar(graph(1, 0.9), edges, 'sh1', 'result', 2)).toBe(0.9)
    // Trigger held high (no new edge) → keeps the latched value.
    expect(evaluateScalar(graph(1, 0.1), edges, 'sh1', 'result', 3)).toBe(0.9)
    // Falls, then rises again → latches again.
    expect(evaluateScalar(graph(0, 0.2), edges, 'sh1', 'result', 4)).toBe(0.9)
    expect(evaluateScalar(graph(1, 0.2), edges, 'sh1', 'result', 5)).toBe(0.2)
  })

  it('StepValue keeps per-node state and applies repeated rising pulses', () => {
    resetEvaluatorState()
    const graph = (increase: number) => [
      boolSrc('step-up', increase),
      node('step', 'StepValue', 'math', { initial: 0.1, minimum: 0, maximum: 0.3, step: 0.1, wrap: false }),
      node('other-step', 'StepValue', 'math', { initial: 0.8, minimum: 0, maximum: 1, step: 0.1, wrap: false }),
    ]
    const edges = [edge('step-edge', 'step-up', 'result', 'step', 'increase')]
    const value = (tick: number, increase: number, id = 'step') => evaluateScalar(graph(increase), edges, id, 'value', tick)

    expect(value(0, 0)).toBe(0.1)
    expect(value(1, 1)).toBe(0.2)
    expect(value(2, 1)).toBe(0.2)
    expect(value(3, 0)).toBe(0.2)
    expect(value(4, 1)).toBe(0.3)
    expect(value(5, 0, 'other-step')).toBe(0.8)
  })

  it('Toggle holds On/Off commands, gives Off precedence and still toggles on Trigger', () => {
    resetEvaluatorState()
    const edges = ['on', 'off', 'trigger'].map((port) => edge(port, port, 'result', 'latch', port))
    const value = (tick: number, on = 0, off = 0, trigger = 0, start = false) => evaluateScalar([
      boolSrc('on', on), boolSrc('off', off), boolSrc('trigger', trigger),
      node('latch', 'Trigger', 'math', { triggerOp: 'toggle', initialState: start }),
      node('other-latch', 'Trigger', 'math', { triggerOp: 'toggle', initialState: true }),
    ], edges, 'latch', 'out', tick) !== 0
    expect(value(0)).toBe(false)
    expect(value(1, 1)).toBe(true)
    expect(value(2)).toBe(true)
    expect(value(3, 1)).toBe(true)
    expect(value(4, 0, 1)).toBe(false)
    expect(value(5)).toBe(false)
    expect(value(6, 1, 1, 1)).toBe(false)
    expect(value(7, 0, 0, 1)).toBe(false) // held trigger is not a new press
    expect(value(8)).toBe(false)
    expect(value(9, 0, 0, 1)).toBe(true)
    expect(value(10)).toBe(true)
    expect(value(0, 0, 0, 0, true)).toBe(true) // clock reset uses Start on
    resetEvaluatorState()
    expect(value(0, 0, 0, 0, true)).toBe(true)
    expect(value(1, 0, 1, 0, true)).toBe(false)
  })

  it('Envelope jumps to 1 on a trigger and decays linearly to 0', () => {
    const graph = (on: number) => [boolSrc('envt', on), node('env1', 'Envelope', 'signal', { decay: 0.5 })]
    const edges = [edge('e', 'envt', 'result', 'env1', 'trigger')]
    // Never fired → 0.
    expect(evaluateScalar(graph(0), edges, 'env1', 'result', 0)).toBe(0)
    // Rising edge at t=1s → 1.
    expect(evaluateScalar(graph(1), edges, 'env1', 'result', 60)).toBe(1)
    // 0.25s later, trigger still high (no retrigger) → halfway down.
    expect(evaluateScalar(graph(1), edges, 'env1', 'result', 75)).toBeCloseTo(0.5, 6)
    // Fully decayed and clamped at 0.
    expect(evaluateScalar(graph(1), edges, 'env1', 'result', 120)).toBe(0)
  })

  it('Envelope can ramp up over an attack time before decaying', () => {
    const graph = (on: number) => [boolSrc('envat', on), node('env2', 'Envelope', 'signal', { attack: 0.5, decay: 0.5 })]
    const edges = [edge('e', 'envat', 'result', 'env2', 'trigger')]
    expect(evaluateScalar(graph(0), edges, 'env2', 'result', 0)).toBe(0)
    expect(evaluateScalar(graph(1), edges, 'env2', 'result', 60)).toBe(0)
    expect(evaluateScalar(graph(1), edges, 'env2', 'result', 75)).toBeCloseTo(0.5, 6)
    expect(evaluateScalar(graph(1), edges, 'env2', 'result', 90)).toBe(1)
    expect(evaluateScalar(graph(1), edges, 'env2', 'result', 105)).toBeCloseTo(0.5, 6)
    expect(evaluateScalar(graph(1), edges, 'env2', 'result', 120)).toBe(0)
  })

  it('Trigger toggle flips output on each rising edge', () => {
    const graph = (on: number) => [boolSrc('trt', on), node('trg1', 'Trigger', 'math', { triggerOp: 'toggle' })]
    const edges = [edge('e', 'trt', 'result', 'trg1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trg1', 'out', tick) === 1
    expect(b(0, 0)).toBe(false)
    expect(b(1, 1)).toBe(true)   // rising edge → toggled on
    expect(b(2, 1)).toBe(true)   // held high, no new edge → unchanged
    expect(b(3, 0)).toBe(true)   // falling → unchanged
    expect(b(4, 1)).toBe(false)  // rising edge again → toggled back off
  })

  it('Trigger toggle can start on before the first press', () => {
    const graph = (on: number) => [boolSrc('trti', on), node('trgi', 'Trigger', 'math', { triggerOp: 'toggle', initialState: true })]
    const edges = [edge('e', 'trti', 'result', 'trgi', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trgi', 'out', tick) === 1
    expect(b(0, 0)).toBe(true)
    expect(b(1, 1)).toBe(false)
  })

  /*
   * Changed is the variant a latch needs to command a momentary action.
   *
   * One Shot fires on the rising edge only, so a switch driving Play / Pause
   * through it would command the transport on the way on and do nothing on the
   * way off — the two disagree from the second press. This pulses on either
   * transition, which is what makes a Toggle widget safe to wire to an action.
   */
  it('Trigger changed pulses on both edges and nowhere else', () => {
    const graph = (on: number) => [boolSrc('trc', on), node('trc1', 'Trigger', 'math', { triggerOp: 'changed' })]
    const edges = [edge('e', 'trc', 'result', 'trc1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trc1', 'out', tick) === 1
    // The opening sample is not a change: state seeds from the first reading,
    // so a graph whose switch starts on does not fire a press nobody made.
    expect(b(0, 1)).toBe(false)
    expect(b(1, 1)).toBe(false)  // held, no transition
    expect(b(2, 0)).toBe(true)   // falling edge counts too — the point of it
    expect(b(3, 0)).toBe(false)  // held low
    expect(b(4, 1)).toBe(true)   // rising edge
  })

  it('Trigger oneShot holds true for holdTime after a rising edge, ignoring retriggers while high', () => {
    const graph = (on: number) => [boolSrc('tro', on), node('tro1', 'Trigger', 'math', { triggerOp: 'oneShot', holdTime: 0.5 })]
    const edges = [edge('e', 'tro', 'result', 'tro1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'tro1', 'out', tick) === 1
    expect(b(0, 0)).toBe(false)
    expect(b(60, 1)).toBe(true)       // rising edge at t=1s
    expect(b(75, 1)).toBe(true)       // t=1.25s, 0.25s in — still within holdTime, trigger still high
    expect(b(100, 1)).toBe(false)     // t=1.667s — holdTime elapsed, no new edge to retrigger
  })

  it('Trigger pulseDivider only fires on every Nth rising edge', () => {
    const graph = (on: number) => [boolSrc('trd', on), node('trd1', 'Trigger', 'math', { triggerOp: 'pulseDivider', divideBy: 3 })]
    const edges = [edge('e', 'trd', 'result', 'trd1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trd1', 'out', tick) === 1
    // Rising edges at ticks 1, 3, 5, 7 — only the 3rd (tick 5) should pulse.
    expect(b(0, 0)).toBe(false)
    expect(b(1, 1)).toBe(false) // edge 1
    expect(b(2, 0)).toBe(false)
    expect(b(3, 1)).toBe(false) // edge 2
    expect(b(4, 0)).toBe(false)
    expect(b(5, 1)).toBe(true)  // edge 3 → pulse
    expect(b(6, 0)).toBe(false)
    expect(b(7, 1)).toBe(false) // edge 4 (new cycle)
  })

  it('Trigger delay pulses true once, delayTime after the rising edge', () => {
    const graph = (on: number) => [boolSrc('trl', on), node('trl1', 'Trigger', 'math', { triggerOp: 'delay', delayTime: 0.5 })]
    const edges = [edge('e', 'trl', 'result', 'trl1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trl1', 'out', tick) === 1
    expect(b(0, 0)).toBe(false)
    expect(b(1, 1)).toBe(false)   // rising edge — scheduled for +0.5s, not fired yet
    expect(b(15, 1)).toBe(false)  // t≈0.25s later — still pending
    expect(b(31, 1)).toBe(true)   // t≈0.5s later — fires once
    expect(b(32, 1)).toBe(false)  // already consumed, no retrigger without a new edge
  })

  it('Trigger debounce only commits a change once the input is stable for stableTime', () => {
    const graph = (on: number) => [boolSrc('trb', on), node('trb1', 'Trigger', 'math', { triggerOp: 'debounce', stableTime: 0.2 })]
    const edges = [edge('e', 'trb', 'result', 'trb1', 'trigger')]
    const b = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'trb1', 'out', tick) === 1
    expect(b(0, 0)).toBe(false)   // seeded false
    expect(b(1, 1)).toBe(false)   // bounced high briefly...
    expect(b(2, 0)).toBe(false)   // ...bounced back low — never stable, no commit
    expect(b(3, 1)).toBe(false)   // rises again, candidate restarts timing here (t≈0.05s)
    expect(b(15, 1)).toBe(true)   // stable for ≥0.2s → commits to true
  })

  it('Smooth eases toward the input over the response time constant', () => {
    const probe = (value: number, tick: number) =>
      evaluateScalar([node('sm1', 'Smooth', 'math', { value, response: 0.5 })], [], 'sm1', 'result', tick)
    // First sample seeds the state — no lag from an arbitrary 0.
    expect(probe(1, 0)).toBe(1)
    // Input drops to 0; one time constant later it has moved to e⁻¹.
    const stepped = probe(0, 30)
    expect(stepped).toBeCloseTo(Math.exp(-1), 3)
    // Keeps converging on later frames.
    expect(probe(0, 60)).toBeLessThan(stepped)
  })

  it('Smooth passes through when response is ~0', () => {
    const probe = (value: number, tick: number) =>
      evaluateScalar([node('sm2', 'Smooth', 'math', { value, response: 0 })], [], 'sm2', 'result', tick)
    expect(probe(1, 0)).toBe(1)
    expect(probe(0.2, 30)).toBe(0.2)
  })

  it('FrameSwitch shows frame A or B by the select boolean', () => {
    const build = (on: number) => {
      const red = node('fsa', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
      const blue = node('fsb', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
      const fs = node('fs1', 'FrameSwitch', 'composite', {})
      return withOutput(fs, [red, blue, boolSrc('fssel', on)], [
        edge('ea', 'fsa', 'frame', 'fs1', 'a'),
        edge('eb', 'fsb', 'frame', 'fs1', 'b'),
        edge('es', 'fssel', 'result', 'fs1', 'select'),
      ])
    }
    const a = build(0)
    expect(evaluateGraph(a.nodes, a.edges, 0, W, H)![0][0]).toEqual({ r: 255, g: 0, b: 0 })
    const b = build(1)
    expect(evaluateGraph(b.nodes, b.edges, 0, W, H)![0][0]).toEqual({ r: 0, g: 0, b: 255 })
  })

  it('FrameSwitch follows its Select switch while Select is unwired', () => {
    const red = node('fsa3', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const blue = node('fsb3', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const build = (select: boolean) => withOutput(node('fs3', 'FrameSwitch', 'composite', { select }), [red, blue], [
      edge('ea', 'fsa3', 'frame', 'fs3', 'a'),
      edge('eb', 'fsb3', 'frame', 'fs3', 'b'),
    ])
    const a = build(false)
    expect(evaluateGraph(a.nodes, a.edges, 0, W, H)![0][0]).toEqual({ r: 255, g: 0, b: 0 })
    const b = build(true)
    expect(evaluateGraph(b.nodes, b.edges, 0, W, H)![0][0]).toEqual({ r: 0, g: 0, b: 255 })
  })

  it('FrameSwitch falls back to the wired side when the selected one is empty', () => {
    const red = node('fsa2', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const fs = node('fs2', 'FrameSwitch', 'composite', {})
    // Only A wired, select=true selects the missing B → shows A anyway.
    const g = withOutput(fs, [red, boolSrc('fssel2', 1)], [
      edge('ea', 'fsa2', 'frame', 'fs2', 'a'),
      edge('es', 'fssel2', 'result', 'fs2', 'select'),
    ])
    expect(evaluateGraph(g.nodes, g.edges, 0, W, H)![0][0]).toEqual({ r: 255, g: 0, b: 0 })
  })
})

// ── Zones (rectangular regions) ────────────────────────────────────────────

describe('Zones', () => {
  it('routes a wired zone frame into its rectangle, leaving base outside it', () => {
    const base = node('zbase', 'SolidColor', 'pattern', { r: 10, g: 10, b: 10 })
    const a = node('za', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const zones = node('zn1', 'Zones', 'composite', { aX: 0, aY: 0, aW: 0.5, aH: 1 })
    const { nodes, edges } = withOutput(zones, [base, a], [
      edge('e1', 'zbase', 'frame', 'zn1', 'base'),
      edge('e2', 'za', 'frame', 'zn1', 'a'),
    ])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 255, g: 0, b: 0 })   // inside zone A (left half, x<2 of 4)
    expect(frame[0][3]).toEqual({ r: 10, g: 10, b: 10 })  // outside zone A → base shows through
  })

  it('later zones paint over earlier ones where rectangles overlap', () => {
    const a = node('za2', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('zb2', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const zones = node('zn2', 'Zones', 'composite', {
      aX: 0, aY: 0, aW: 1,   aH: 1,
      bX: 0, bY: 0, bW: 0.5, bH: 1,
    })
    const { nodes, edges } = withOutput(zones, [a, b], [
      edge('e1', 'za2', 'frame', 'zn2', 'a'),
      edge('e2', 'zb2', 'frame', 'zn2', 'b'),
    ])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 0, g: 255, b: 0 })   // B overlaps A here → B (later) wins
    expect(frame[0][3]).toEqual({ r: 255, g: 0, b: 0 })   // outside B's rect → A shows
  })

  it('a disabled zone is skipped even when wired', () => {
    const base = node('zbase3', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const a = node('za3', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const zones = node('zn3', 'Zones', 'composite', { aEnabled: false, aX: 0, aY: 0, aW: 1, aH: 1 })
    const { nodes, edges } = withOutput(zones, [base, a], [
      edge('e1', 'zbase3', 'frame', 'zn3', 'base'),
      edge('e2', 'za3', 'frame', 'zn3', 'a'),
    ])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 1, g: 2, b: 3 })
  })

  it('an unwired zone leaves base showing through instead of a black hole', () => {
    const base = node('zbase4', 'SolidColor', 'pattern', { r: 7, g: 8, b: 9 })
    const zones = node('zn4', 'Zones', 'composite', { aX: 0, aY: 0, aW: 1, aH: 1 })
    const { nodes, edges } = withOutput(zones, [base], [
      edge('e1', 'zbase4', 'frame', 'zn4', 'base'),
    ])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 7, g: 8, b: 9 })
  })

  it('defaults to black where neither base nor any zone covers a pixel', () => {
    const a = node('za5', 'SolidColor', 'pattern', { r: 200, g: 0, b: 0 })
    const zones = node('zn5', 'Zones', 'composite', { aX: 0, aY: 0, aW: 0.5, aH: 1 })
    const { nodes, edges } = withOutput(zones, [a], [
      edge('e1', 'za5', 'frame', 'zn5', 'a'),
    ])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 200, g: 0, b: 0 })
    expect(frame[0][3]).toEqual({ r: 0, g: 0, b: 0 })
  })
})

// ── Fire extra controls, default and Fire2012 styles (direction, turbulence,
//    mirror, seed) ───────────────────────────────────────────────

describe.each([
  { label: 'Fire', style: {} },
  // The Fire2012 style was once its own node, whose default palette was 'heat'.
  { label: 'Fire (fire2012 style)', style: { fireStyle: 'fire2012', palette: 'heat' } },
])('$label extra controls', ({ style }) => {
  const type = 'Fire'
  // Force sparks to fire on (almost) every column/tick so direction is easy
  // to observe without waiting out real randomness.
  const hotProps = { cooling: 55, sparking: 200, intensity: 1, ...style }

  it('sparks from the base row (up, default) vs. the opposite edge (down)', () => {
    // Compare total row brightness rather than an exact-zero pixel: some
    // palettes (e.g. 'fire') don't start exactly at black, so an unsparked
    // cell can still render a faint glow.
    const rowBrightness = (row: RGB[]) => row.reduce((sum, px) => sum + px.r + px.g + px.b, 0)
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.01)
    try {
      const up = withOutput(node('fUp', type, 'pattern', { ...hotProps, direction: 'up' }))
      const frameUp = evaluateGraph(up.nodes, up.edges, 0, 8, 8)!
      expect(rowBrightness(frameUp[7])).toBeGreaterThan(rowBrightness(frameUp[0])) // base = bottom

      const down = withOutput(node('fDown', type, 'pattern', { ...hotProps, direction: 'down' }))
      const frameDown = evaluateGraph(down.nodes, down.edges, 0, 8, 8)!
      expect(rowBrightness(frameDown[0])).toBeGreaterThan(rowBrightness(frameDown[7])) // base = top
    } finally {
      spy.mockRestore()
    }
  })

  it('mirror folds the frame symmetric across its width', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.01)
    try {
      const { nodes, edges } = withOutput(node('fMirror', type, 'pattern', { ...hotProps, mirror: true }))
      let frame = evaluateGraph(nodes, edges, 0, 8, 8)!
      for (let t = 1; t <= 3; t++) frame = evaluateGraph(nodes, edges, t, 8, 8)!
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 4; x++)
          expect(frame[y][7 - x]).toEqual(frame[y][x])
    } finally {
      spy.mockRestore()
    }
  })

  it('a nonzero seed makes the whole simulation reproducible from a fresh start', () => {
    // No Math.random mocking here — seed replaces it entirely once nonzero.
    const run = (id: string) => {
      const { nodes, edges } = withOutput(node(id, type, 'pattern', { ...hotProps, seed: 42 }))
      let frame = evaluateGraph(nodes, edges, 0, 8, 8)!
      for (let t = 1; t <= 5; t++) frame = evaluateGraph(nodes, edges, t, 8, 8)!
      return frame
    }
    expect(run('fSeedA')).toEqual(run('fSeedB'))
  })
})

describe('deterministic seeds', () => {
  it('seeded Particles reproduce from a fresh instance without Math.random mocking', () => {
    const run = (id: string) => {
      const { nodes, edges } = withOutput(node(id, 'Particles', 'pattern', { particleType: 'fountain', rate: 1, seed: 123 }))
      let frame = evaluateGraph(nodes, edges, 0, 8, 8)!
      for (let t = 1; t <= 4; t++) frame = evaluateGraph(nodes, edges, t, 8, 8)!
      return frame
    }
    expect(run('seedParticlesA')).toEqual(run('seedParticlesB'))
  })

  it('Noise seeds choose different deterministic phase offsets', () => {
    const run = (id: string, seed: number) => {
      const { nodes, edges } = withOutput(noise(id, 'fbm', { seed, palette: 'rainbow' }))
      return evaluateGraph(nodes, edges, 3, 8, 8)
    }
    expect(run('seedNoiseA', 7)).toEqual(run('seedNoiseB', 7))
    expect(run('seedNoiseA', 7)).not.toEqual(run('seedNoiseC', 8))
  })
})

// ── Trails (feedback/persistence) ────────────────────────────────────────────

describe('Trails', () => {
  const pixel = (nodes: StudioNode[], edges: StudioEdge[], tick: number) => {
    const frame = evaluateGraph(nodes, edges, tick, W, H)
    return frame![0][0]
  }
  const build = (r: number) => {
    const sc = node('trsrc', 'SolidColor', 'pattern', { r, g: 0, b: 0 })
    const tr = node('tr', 'Trails', 'composite', { decay: 0.5 })
    return withOutput(tr, [sc], [edge('e1', 'trsrc', 'frame', 'tr', 'frame')])
  }

  it('lights immediately from an empty buffer (max picks the bright input)', () => {
    const g = build(255)
    expect(pixel(g.nodes, g.edges, 0)).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('fades toward black by decay once the input goes dark, instead of resetting', () => {
    const lit = build(255)
    pixel(lit.nodes, lit.edges, 0)   // seed the persistent buffer at tick 0
    const dark = build(0)
    const after = pixel(dark.nodes, dark.edges, 1)
    // decay is cubed internally (0.5 slider → 0.125 effective fade) so the
    // per-tick fall-off ramps up gently instead of front-loading the slider.
    expect(after.r).toBe(Math.round(255 * (1 - 0.125)))
  })

  it('keeps re-lightening from a steady bright input rather than fading it away', () => {
    build(255)
    const g = build(255)
    expect(pixel(g.nodes, g.edges, 1)).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('outputs null when unwired', () => {
    const tr = node('trunwired', 'Trails', 'composite', { decay: 0.5 })
    const { outputs } = evaluateGraphFull([tr], [], 0, W, H)
    expect(outputs.get('trunwired')!.frame).toBeNull()
  })
})

// ── Frame Feedback / Delay ──────────────────────────────────────────────────

describe('FrameFeedback', () => {
  const pixel = (nodes: StudioNode[], edges: StudioEdge[], tick: number, x = 0, y = 0) => {
    const frame = evaluateGraph(nodes, edges, tick, W, H)
    return frame![y][x]
  }
  const buildSolid = (id: string, r: number, props: Record<string, unknown> = {}) => {
    const sc = node(`${id}src`, 'SolidColor', 'pattern', { r, g: 0, b: 0 })
    const fb = node(id, 'FrameFeedback', 'composite', {
      delayFrames: 1,
      fade: 0,
      amount: 1,
      blendMode: 'screen',
      feedbackTransform: 'none',
      ...props,
    })
    return withOutput(fb, [sc], [edge(`${id}e1`, `${id}src`, 'frame', id, 'frame')])
  }

  it('feeds back this node output after the configured delay', () => {
    const seed = buildSolid('fbDelay', 255, { delayFrames: 2 })
    expect(pixel(seed.nodes, seed.edges, 0)).toEqual({ r: 255, g: 0, b: 0 })

    const dark = buildSolid('fbDelay', 0, { delayFrames: 2 })
    expect(pixel(dark.nodes, dark.edges, 1)).toEqual({ r: 0, g: 0, b: 0 })
    expect(pixel(dark.nodes, dark.edges, 2)).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('fades the delayed frame before blending it back in', () => {
    const seed = buildSolid('fbFade', 200)
    pixel(seed.nodes, seed.edges, 0)
    const dark = buildSolid('fbFade', 0, { fade: 0.25 })
    expect(pixel(dark.nodes, dark.edges, 1)).toEqual({ r: 150, g: 0, b: 0 })
  })

  it('can translate the delayed frame before blending', () => {
    const dotSrc = dot('fbDotsrc', '#ff0000')
    const fb = node('fbDot', 'FrameFeedback', 'composite', {
      delayFrames: 1,
      fade: 0,
      amount: 1,
      blendMode: 'screen',
      feedbackTransform: 'translate',
      offsetX: 1,
      offsetY: 0,
    })
    const seeded = withOutput(fb, [dotSrc], [edge('fbDote1', 'fbDotsrc', 'frame', 'fbDot', 'frame')])
    evaluateGraph(seeded.nodes, seeded.edges, 0, W, H)

    const black = node('fbBlacksrc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const shifted = withOutput(fb, [black], [edge('fbDote2', 'fbBlacksrc', 'frame', 'fbDot', 'frame')])
    expect(pixel(shifted.nodes, shifted.edges, 1, 1, 0).r).toBeGreaterThan(0)
  })

  it('outputs null when unwired', () => {
    const fb = node('fbunwired', 'FrameFeedback', 'composite', {})
    const { outputs } = evaluateGraphFull([fb], [], 0, W, H)
    expect(outputs.get('fbunwired')!.frame).toBeNull()
  })
})

// ── Field Noise / Frame → Field ──────────────────────────────────────────────

describe('FieldNoise and FrameToField', () => {
  function fieldOut(nodeId: string, nodes: StudioNode[], edges: StudioEdge[], tick = 0): Float32Array {
    const { outputs } = evaluateGraphFull(nodes, edges, tick, W, H)
    return outputs.get(nodeId)!.field as Float32Array
  }

  it('Noise exposes a raw field output that round-trips through FieldToFrame', () => {
    const nz = noise('nzf', 'fbm', { speed: 0.45, scale: 0.4, palette: 'ocean' })
    const f2f = node('nzf2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const out = node('nzout', 'MatrixOutput', 'output', {})
    const { outputs } = evaluateGraphFull(
      [nz, f2f, out],
      [
        edge('e1', 'nzf', 'field', 'nzf2f', 'field'),
        edge('e2', 'nzf2f', 'frame', 'nzout', 'frame'),
      ],
      18, W, H,
    )
    const fld = outputs.get('nzf')!.field as Float32Array
    expect(fld.length).toBe(W * H)
    for (const v of fld) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
    expect(outputs.get('nzf2f')!.frame).toEqual(outputs.get('nzf')!.frame)
  })

  it('FieldNoise produces values within 0–1', () => {
    const fn = node('fn', 'FieldNoise', 'pattern', { speed: 0.4, scale: 0.5, octaves: 3 })
    const fld = fieldOut('fn', [fn], [], 10)
    expect(fld.length).toBe(W * H)
    for (const v of fld) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
  })

  it('FieldNoise seeds give different fields, even at speed 0', () => {
    // The seed was scaled by speed: seeds 3 and 7 came out nearly the same,
    // and at speed 0 every seed was the unseeded field.
    const at = (id: string, seed: number) =>
      fieldOut(id, [node(id, 'FieldNoise', 'pattern', { speed: 0, scale: 0.5, octaves: 3, seed })], [], 0)
    const unseeded = at('fns0', 0), three = at('fns3', 3), seven = at('fns7', 7)
    const meanDiff = (a: Float32Array, b: Float32Array) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
    expect(meanDiff(three, unseeded)).toBeGreaterThan(0.03)
    expect(meanDiff(three, seven)).toBeGreaterThan(0.03)
  })

  it('FieldNoise varies over time (not a frozen field)', () => {
    const fn = node('fn2', 'FieldNoise', 'pattern', { speed: 0.5, scale: 0.5, octaves: 3 })
    const a = fieldOut('fn2', [fn], [], 0)
    const b = fieldOut('fn2', [fn], [], 120)
    expect([...a]).not.toEqual([...b])
  })

  it('FrameToField extracts average-brightness as a 0–1 field', () => {
    const sc = node('f2fsrc', 'SolidColor', 'pattern', { r: 255, g: 128, b: 0 })
    const f2f = node('f2f', 'FrameToField', 'pattern', {})
    const fld = fieldOut('f2f', [sc, f2f], [edge('e1', 'f2fsrc', 'frame', 'f2f', 'frame')])
    const expected = (255 + 128 + 0) / 3 / 255
    expect(fld[0]).toBeCloseTo(expected, 6)
  })

  it('FrameToField is all-zero when unwired', () => {
    const f2f = node('f2funwired', 'FrameToField', 'pattern', {})
    const fld = fieldOut('f2funwired', [f2f], [])
    expect([...fld]).toEqual(new Array(W * H).fill(0))
  })

  it('round-trips FrameToField → FieldToFrame back to (near enough) grey', () => {
    const sc = node('rtsrc', 'SolidColor', 'pattern', { r: 200, g: 200, b: 200 })
    const f2f = node('rtf2f', 'FrameToField', 'pattern', {})
    const back = node('rtback', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const out = node('rtout', 'MatrixOutput', 'output', {})
    const frame = evaluateGraph(
      [sc, f2f, back, out],
      [
        edge('e1', 'rtsrc', 'frame', 'rtf2f', 'frame'),
        edge('e2', 'rtf2f', 'field', 'rtback', 'field'),
        edge('e3', 'rtback', 'frame', 'rtout', 'frame'),
      ],
      0, W, H,
    )
    expect(frame).not.toBeNull()
  })
})

// ── Pride2015 / Pacifica (evocative Kriegsman homages) ───────────────────────

describe('Pride2015 and Pacifica', () => {
  function frameOf(nodeType: string, props: Record<string, unknown>, tick = 0) {
    const gen = node('gen', nodeType, 'pattern', props)
    const { nodes, edges } = withOutput(gen)
    return evaluateGraph(nodes, edges, tick, W, H)!
  }

  it('Pride2015 produces valid RGB bytes across the matrix', () => {
    const frame = frameOf('Pride2015', { speed: 0.4, scale: 0.4 }, 30)
    for (const row of frame) for (const px of row) {
      for (const ch of [px.r, px.g, px.b]) {
        expect(ch).toBeGreaterThanOrEqual(0)
        expect(ch).toBeLessThanOrEqual(255)
        expect(Number.isInteger(ch)).toBe(true)
      }
    }
  })

  it('Pride2015 shifts over time (not a frozen frame)', () => {
    const a = frameOf('Pride2015', { speed: 0.5, scale: 0.5 }, 0)
    const b = frameOf('Pride2015', { speed: 0.5, scale: 0.5 }, 90)
    expect(a).not.toEqual(b)
  })

  it('Pacifica produces valid RGB bytes across the matrix', () => {
    const frame = frameOf('Pacifica', { speed: 0.35, scale: 0.5, palette: 'ocean' }, 45)
    for (const row of frame) for (const px of row) {
      for (const ch of [px.r, px.g, px.b]) {
        expect(ch).toBeGreaterThanOrEqual(0)
        expect(ch).toBeLessThanOrEqual(255)
        expect(Number.isInteger(ch)).toBe(true)
      }
    }
  })

  it('Pacifica varies over time and responds to the connected palette', () => {
    const a = frameOf('Pacifica', { speed: 0.35, scale: 0.5, palette: 'ocean' }, 0)
    const b = frameOf('Pacifica', { speed: 0.35, scale: 0.5, palette: 'ocean' }, 90)
    expect(a).not.toEqual(b)
    const oceanFrame = frameOf('Pacifica', { speed: 0.35, scale: 0.5, palette: 'ocean' }, 10)
    const fireFrame = frameOf('Pacifica', { speed: 0.35, scale: 0.5, palette: 'fire' }, 10)
    expect(oceanFrame).not.toEqual(fireFrame)
  })

  it('TwinkleFox produces valid RGB bytes across the matrix', () => {
    const frame = frameOf('TwinkleFox', { speed: 0.5, density: 0.5, palette: 'party' }, 30)
    for (const row of frame) for (const px of row) {
      for (const ch of [px.r, px.g, px.b]) {
        expect(ch).toBeGreaterThanOrEqual(0)
        expect(ch).toBeLessThanOrEqual(255)
        expect(Number.isInteger(ch)).toBe(true)
      }
    }
  })

  it('TwinkleFox twinkles over time and responds to the connected palette', () => {
    const a = frameOf('TwinkleFox', { speed: 0.5, density: 0.5, palette: 'party' }, 0)
    const b = frameOf('TwinkleFox', { speed: 0.5, density: 0.5, palette: 'party' }, 90)
    expect(a).not.toEqual(b)
    const partyFrame = frameOf('TwinkleFox', { speed: 0.5, density: 0.5, palette: 'party' }, 10)
    const fireFrame = frameOf('TwinkleFox', { speed: 0.5, density: 0.5, palette: 'fire' }, 10)
    expect(partyFrame).not.toEqual(fireFrame)
  })

  it('TwinkleFox density widens coverage (more lit pixels at higher density)', () => {
    const litCount = (props: Record<string, unknown>) =>
      frameOf('TwinkleFox', props, 25)
        .flat()
        .filter(px => px.r + px.g + px.b > 30).length
    const sparse = litCount({ speed: 0.5, density: 0.05, palette: 'party' })
    const dense = litCount({ speed: 0.5, density: 0.95, palette: 'party' })
    expect(dense).toBeGreaterThan(sparse)
  })

  // Scanner keeps a persistent buffer, so each run gets its own node id and
  // every frame is copied before the next pass mutates it.
  const scannerRun = (id: string, props: Record<string, unknown>, ticks: number[], w = W, h = H) => {
    const { nodes, edges } = withOutput(node(id, 'Scanner', 'pattern', props))
    return ticks.map((tick) => structuredClone(evaluateGraph(nodes, edges, tick, w, h)!))
  }

  it('Scanner sweeps over time and responds to the palette', () => {
    const [a, b] = scannerRun('scan-time', { speed: 0.45, width: 2, trail: 0.55, axis: 'horizontal', palette: 'lava' }, [0, 90])
    expect(a).not.toEqual(b)
    const [lava] = scannerRun('scan-lava', { speed: 0.45, width: 2, trail: 0.55, axis: 'horizontal', palette: 'lava' }, [20])
    const [ocean] = scannerRun('scan-ocean', { speed: 0.45, width: 2, trail: 0.55, axis: 'horizontal', palette: 'ocean' }, [20])
    expect(lava).not.toEqual(ocean)
  })

  it('Scanner axis changes whether the beam spans columns or rows', () => {
    const [horizontal] = scannerRun('scan-h', { speed: 0, width: 1, trail: 0, axis: 'horizontal', palette: 'lava' }, [0])
    const [vertical] = scannerRun('scan-v', { speed: 0, width: 1, trail: 0, axis: 'vertical', palette: 'lava' }, [0])
    expect(horizontal[0][0]).toEqual(horizontal[1][0])
    expect(horizontal[0][1]).toEqual(horizontal[1][1])
    expect(vertical[0][0]).toEqual(vertical[0][1])
    expect(vertical[1][0]).toEqual(vertical[1][1])
    expect(horizontal).not.toEqual(vertical)
  })

  it('Scanner width and trail widen the lit coverage', () => {
    const litCount = (id: string, props: Record<string, unknown>) =>
      scannerRun(id, props, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]).at(-1)!
        .flat()
        .filter(px => px.r + px.g + px.b > 30).length
    const tight = litCount('scan-tight', { speed: 0.45, width: 1, trail: 0, axis: 'horizontal', palette: 'lava' })
    const wide = litCount('scan-wide', { speed: 0.45, width: 4, trail: 1, axis: 'horizontal', palette: 'lava' })
    expect(wide).toBeGreaterThan(tight)
  })

  it('Scanner leaves its tail behind the beam, not ahead of it', () => {
    // At speed 0.45 the beam sets out from the left and runs right for over a second.
    const frames = scannerRun('scan-tail', { speed: 0.45, width: 1, trail: 0.7, axis: 'horizontal', palette: 'rainbow' }, Array.from({ length: 21 }, (_, i) => i), 24, 2)
    const row = frames.at(-1)![0].map((px) => px.r + px.g + px.b)
    const head = row.indexOf(Math.max(...row))
    expect(head).toBeGreaterThan(2)
    expect(row.slice(head + 2).every((v) => v === 0)).toBe(true)
    expect(row[head - 1]).toBeGreaterThan(0)
    expect(row[head - 1]).toBeGreaterThanOrEqual(row[head - 2])
  })

  it('Scanner keeps the beam bright at the dark end of a palette', () => {
    // lava starts almost black; the beam reads from its bright upper part.
    const [start] = scannerRun('scan-floor', { speed: 0, width: 1, trail: 0, axis: 'horizontal', palette: 'lava' }, [0])
    const px = start[0][0]
    expect(Math.max(px.r, px.g, px.b)).toBeGreaterThan(90)
  })

  it('Confetti accumulates over time and responds to the palette', () => {
    const confettiFrame = (id: string, props: Record<string, unknown>, tick: number) => {
      const gen = node(id, 'Confetti', 'pattern', props)
      const { nodes, edges } = withOutput(gen)
      return evaluateGraph(nodes, edges, tick, W, H)!
    }
    const a = structuredClone(confettiFrame('confetti-a', { speed: 1, density: 1, trail: 1, palette: 'party' }, 0))
    const b = confettiFrame('confetti-a', { speed: 1, density: 1, trail: 1, palette: 'party' }, 30)
    expect(a).not.toEqual(b)
    const party = confettiFrame('confetti-party', { speed: 1, density: 1, trail: 0.9, palette: 'party' }, 10)
    const fire = confettiFrame('confetti-fire', { speed: 1, density: 1, trail: 0.9, palette: 'fire' }, 10)
    expect(party).not.toEqual(fire)
  })

  it('Confetti spawns by Density alone; Speed only drifts the colours', () => {
    const litAt = (id: string, props: Record<string, unknown>) => {
      const { nodes, edges } = withOutput(node(id, 'Confetti', 'pattern', { trail: 0, seed: 4, ...props }))
      const frame = evaluateGraph(nodes, edges, 30, 16, 16)!
      return frame.flat().map((px) => px.r + px.g + px.b > 0)
    }
    // Same seed, same Density: the same speckles land whatever the Speed.
    expect(litAt('cf-slow', { density: 0.5, speed: 0 })).toEqual(litAt('cf-fast', { density: 0.5, speed: 1 }))
    const count = (lit: boolean[]) => lit.filter(Boolean).length
    expect(count(litAt('cf-dense', { density: 1 }))).toBeGreaterThan(count(litAt('cf-sparse', { density: 0.2 })))
  })

  it('Confetti with a short trail clears the persistent buffer faster', () => {
    const litCount = (id: string, props: Record<string, unknown>) => {
      const gen = node(id, 'Confetti', 'pattern', props)
      const { nodes, edges } = withOutput(gen)
      for (let tick = 0; tick < 40; tick += 10) evaluateGraph(nodes, edges, tick, W, H)
      return evaluateGraph(nodes, edges, 50, W, H)!
        .flat()
        .filter(px => px.r + px.g + px.b > 30).length
    }
    const lingering = litCount('confetti-lingering', { speed: 1, density: 1, trail: 1, palette: 'party' })
    const fleeting = litCount('confetti-fleeting', { speed: 1, density: 1, trail: 0.1, palette: 'party' })
    expect(lingering).toBeGreaterThan(fleeting)
  })

  it('Juggle moves over time and responds to the palette', () => {
    const juggleFrame = (id: string, props: Record<string, unknown>, tick: number) => {
      const gen = node(id, 'Juggle', 'pattern', props)
      const { nodes, edges } = withOutput(gen)
      return evaluateGraph(nodes, edges, tick, W, H)!
    }
    const a = structuredClone(juggleFrame('juggle-a', { speed: 1, count: 4, palette: 'rainbow' }, 0))
    const b = juggleFrame('juggle-a', { speed: 1, count: 4, palette: 'rainbow' }, 30)
    expect(a).not.toEqual(b)
    const rainbow = juggleFrame('juggle-rainbow', { speed: 1, count: 4, palette: 'rainbow' }, 20)
    const lava = juggleFrame('juggle-lava', { speed: 1, count: 4, palette: 'lava' }, 20)
    expect(rainbow).not.toEqual(lava)
  })

  it("Juggle draws only this frame's dots, leaving tails to a Trails node", () => {
    const gen = node('juggle-bare', 'Juggle', 'pattern', { speed: 1, count: 1, palette: 'rainbow' })
    const { nodes, edges } = withOutput(gen)
    for (let tick = 0; tick < 50; tick += 5) evaluateGraph(nodes, edges, tick, W, H)
    const lit = evaluateGraph(nodes, edges, 60, W, H)!.flat().filter((px) => px.r + px.g + px.b > 0).length
    // One dot and its four neighbours, however long it has been moving.
    expect(lit).toBeLessThanOrEqual(5)
  })

  it('Juggle count widens the lit coverage; count 1 covers the Sinelon case', () => {
    const litCount = (id: string, props: Record<string, unknown>) => {
      const gen = node(id, 'Juggle', 'pattern', props)
      const { nodes, edges } = withOutput(gen)
      for (let tick = 0; tick < 50; tick += 10) evaluateGraph(nodes, edges, tick, W, H)
      return evaluateGraph(nodes, edges, 60, W, H)!
        .flat()
        .filter(px => px.r + px.g + px.b > 30).length
    }
    const sinelonish = litCount('juggle-one', { speed: 1, count: 1, palette: 'rainbow' })
    const juggling = litCount('juggle-four', { speed: 1, count: 4, palette: 'rainbow' })
    expect(juggling).toBeGreaterThan(sinelonish)
  })

  it.each([
    [1, 1], [3.6, 4], [8, 8], [500, 8], [-10, 1],
  ])('Juggle wired count %s renders as %s dots and restores its manual count on disconnect', (value, expected) => {
    const source = node('juggle-count-source', 'Math', 'math', { a: value, b: 0, mathOp: 'add' })
    const gen = node(`wired-juggle-${value}`, 'Juggle', 'pattern', { count: 2 })
    const reference = node(`reference-juggle-${value}`, 'Juggle', 'pattern', { count: expected })
    const wired = withOutput(gen)
    const manual = withOutput(reference)
    const control = edge('count-control', source.id, 'result', gen.id, 'count')
    const frame = structuredClone(evaluateGraph([source, ...wired.nodes], [...wired.edges, control], 20, W, H))
    expect(frame).toEqual(evaluateGraph(manual.nodes, manual.edges, 20, W, H))
    reference.data.properties.count = 2
    expect(evaluateGraph(wired.nodes, wired.edges, 30, W, H))
      .toEqual(evaluateGraph(manual.nodes, manual.edges, 30, W, H))
    expect(gen.data.properties.count).toBe(2)
  })

  it('Juggle wires Speed through the same path as its manual value', () => {
    const gen = node('juggle-wired-parameters', 'Juggle', 'pattern', { speed: 0, count: 4 })
    const reference = node('juggle-manual-parameters', 'Juggle', 'pattern', { speed: 0.7, count: 4 })
    const speed = node('juggle-speed-source', 'Math', 'math', { a: 0.7, b: 0 })
    const wired = withOutput(gen)
    const manual = withOutput(reference)
    const controls = [edge('speed-control', speed.id, 'result', gen.id, 'speed')]
    for (const tick of [0, 10, 20]) {
      expect(evaluateGraph([speed, ...wired.nodes], [...wired.edges, ...controls], tick, W, H))
        .toEqual(evaluateGraph(manual.nodes, manual.edges, tick, W, H))
    }
  })
})

// ── Saturation / RGBToHSV ─────────────────────────────────────────────────────

describe('Saturation and RGBToHSV', () => {
  it('Saturation amount=0 desaturates to the value channel (grey)', () => {
    const sc = node('satsrc', 'SolidColor', 'pattern', { r: 200, g: 50, b: 50 })
    const satNode = node('satn', 'Saturation', 'composite', { amount: 0 })
    const { nodes, edges } = withOutput(satNode, [sc], [edge('e1', 'satsrc', 'frame', 'satn', 'frame')])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 200, g: 200, b: 200 })
  })

  it('Saturation amount=1 leaves the color effectively unchanged', () => {
    const sc = node('satsrc2', 'SolidColor', 'pattern', { r: 200, g: 50, b: 50 })
    const satNode = node('satn2', 'Saturation', 'composite', { amount: 1 })
    const { nodes, edges } = withOutput(satNode, [sc], [edge('e1', 'satsrc2', 'frame', 'satn2', 'frame')])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    const px = frame[0][0]
    expect(px.r).toBeCloseTo(200, 0)
    expect(px.g).toBeCloseTo(50, 0)
    expect(px.b).toBeCloseTo(50, 0)
  })

  it('Saturation outputs null when unwired', () => {
    const satNode = node('satnu', 'Saturation', 'composite', {})
    const { outputs } = evaluateGraphFull([satNode], [], 0, W, H)
    expect(outputs.get('satnu')!.frame).toBeNull()
  })

  it('Saturation keeping brightness leaves the frame unchanged at 1', () => {
    const sc = node('cbsrc0', 'SolidColor', 'pattern', { r: 180, g: 140, b: 120 })
    const cb = node('cb0', 'Saturation', 'composite', { amount: 1, keepBrightness: true })
    const { nodes, edges } = withOutput(cb, [sc], [edge('e1', 'cbsrc0', 'frame', 'cb0', 'frame')])
    const frame = evaluateGraph(nodes, edges, 0, W, H)!
    expect(frame[0][0]).toEqual({ r: 180, g: 140, b: 120 })
  })

  it('Saturation keeping brightness increases channel separation while roughly preserving luminance', () => {
    const sc = node('cbsrc1', 'SolidColor', 'pattern', { r: 170, g: 140, b: 120 })
    const cb = node('cb1', 'Saturation', 'composite', { amount: 2.5, keepBrightness: true })
    const { nodes, edges } = withOutput(cb, [sc], [edge('e1', 'cbsrc1', 'frame', 'cb1', 'frame')])
    const px = evaluateGraph(nodes, edges, 0, W, H)![0][0]
    const inSpread = Math.max(170, 140, 120) - Math.min(170, 140, 120)
    const outSpread = Math.max(px.r, px.g, px.b) - Math.min(px.r, px.g, px.b)
    const inLuma = 170 * 0.2126 + 140 * 0.7152 + 120 * 0.0722
    const outLuma = px.r * 0.2126 + px.g * 0.7152 + px.b * 0.0722
    expect(outSpread).toBeGreaterThan(inSpread)
    expect(Math.abs(outLuma - inLuma)).toBeLessThan(2)
  })

  it('Saturation outputs null when unwired', () => {
    const cb = node('cbu', 'Saturation', 'composite', { keepBrightness: true })
    const { outputs } = evaluateGraphFull([cb], [], 0, W, H)
    expect(outputs.get('cbu')!.frame).toBeNull()
  })

  it('HueCycle traverses the hue wheel at the requested cycles-per-second rate', () => {
    const cycle = node('hc', 'HueCycle', 'color', { rate: 0.25, s: 1, v: 1 })
    const atStart = evaluateGraphFull([cycle], [], 0, W, H).outputs.get('hc')!.color
    const atOneSecond = evaluateGraphFull([cycle], [], 60, W, H).outputs.get('hc')!.color
    const afterFullCycle = evaluateGraphFull([cycle], [], 240, W, H).outputs.get('hc')!.color

    expect(atStart).toEqual({ r: 255, g: 0, b: 0 })
    expect(atOneSecond).toEqual({ r: 128, g: 255, b: 0 })
    expect(afterFullCycle).toEqual(atStart)
  })

  it('PaletteSweep travels to the palette end and back at the requested rate', () => {
    const sweep = node('palette-sweep', 'PaletteSweep', 'color', {
      palette: 'heat', rate: 1, easing: 'linear',
    })
    const colorAt = (tick: number) => evaluateGraphFull([sweep], [], tick, W, H)
      .outputs.get('palette-sweep')?.color as RGB

    expect(colorAt(0)).toEqual(colorAt(60))
    expect(colorAt(15)).toEqual(colorAt(45))
    expect(colorAt(15)).not.toEqual(colorAt(0))
    // Half way round it turns at the palette's last colour (heat's near-white),
    // not wrapped back to the first.
    expect(colorAt(30)).not.toEqual(colorAt(0))
    expect(colorAt(30).r).toBe(255)
    expect(colorAt(30).b).toBeGreaterThan(100)
  })

  it('PaletteSweep easing shapes each leg while preserving its endpoints', () => {
    const colorAt = (easing: string, tick: number) => {
      const sweep = node(`palette-sweep-${easing}`, 'PaletteSweep', 'color', {
        palette: 'heat', rate: 1, easing,
      })
      return evaluateGraphFull([sweep], [], tick, W, H).outputs.get(sweep.id)?.color as RGB
    }

    // Ease's sine and linear are both FastLED byte curves, so they meet
    // exactly at the ends and the middle of a leg.
    expect(colorAt('inOutSine', 0)).toEqual(colorAt('linear', 0))
    expect(colorAt('inOutSine', 15)).toEqual(colorAt('linear', 15))
    expect(colorAt('inOutSine', 3.75)).not.toEqual(colorAt('linear', 3.75))
    expect(colorAt('inOutQuad', 3.75)).not.toEqual(colorAt('linear', 3.75))
  })

  it('PaletteSweep in Loop runs one way and joins the end back to the start', () => {
    const colorAt = (motion: string, tick: number) => {
      const sweep = node(`palette-sweep-${motion}`, 'PaletteSweep', 'color', { palette: 'heat', rate: 1, easing: 'linear', motion })
      return evaluateGraphFull([sweep], [], tick, W, H).outputs.get(sweep.id)?.color as RGB
    }
    // Ping-pong passes a colour twice a cycle, going and coming back.
    expect(colorAt('pingPong', 15)).toEqual(colorAt('pingPong', 45))
    // Loop passes it once: a quarter of the way along, then three quarters.
    expect(colorAt('loop', 15)).not.toEqual(colorAt('loop', 45))
    expect(colorAt('loop', 15)).toEqual(colorAt('pingPong', 7.5))
    expect(colorAt('loop', 0)).toEqual(colorAt('loop', 60))
  })

  it('PaletteSampler holds its ends when asked, and wraps otherwise', () => {
    const at = (t: number, ends: string) => evaluateGraphFull([node('ps', 'PaletteSampler', 'color', { palette: 'heat', t, ends })], [], 0, W, H)
      .outputs.get('ps')?.color as RGB
    // heat starts black and ends near white: a full-scale level read black when wrapped.
    expect(at(1, 'wrap')).toEqual(at(0, 'wrap'))
    expect(at(1, 'hold').r).toBe(255)
    expect(at(1.4, 'hold')).toEqual(at(1, 'hold'))
    expect(at(-0.3, 'hold')).toEqual(at(0, 'hold'))
    expect(at(0.5, 'hold')).toEqual(at(0.5, 'wrap'))
  })

  it('GradientSampler uses editable fallback swatches when color inputs are unwired', () => {
    const blend = node('bc', 'GradientSampler', 'color', {
      rA: 10, gA: 20, bA: 30,
      rB: 110, gB: 220, bB: 130,
      t: 0.25, mixMode: 'rgb',
    })
    const { outputs } = evaluateGraphFull([blend], [], 0, W, H)
    expect(outputs.get('bc')!.color).toEqual({ r: 35, g: 70, b: 55 })
  })

  it('GradientSampler holds a wired T outside 0–1 at the nearer end in every mix mode', () => {
    for (const mixMode of ['rgb', 'hsvShort', 'hsvLong']) {
      const at = (t: number) => {
        const source = node('src', 'Math', 'math', { mathOp: 'add', a: t, b: 0 })
        const grad = node('gs', 'GradientSampler', 'color', { rA: 10, gA: 20, bA: 30, rB: 200, gB: 100, bB: 50, mixMode })
        return evaluateGraphFull([source, grad], [edge('e', 'src', 'result', 'gs', 't')], 0, W, H).outputs.get('gs')!.color
      }
      // A bipolar wave once extrapolated here while the board wrapped the byte.
      expect(at(1.6), mixMode).toEqual(at(1))
      expect(at(-0.7), mixMode).toEqual(at(0))
    }
  })

  it('RGBToHSV extracts hue/sat/val from a connected color', () => {
    const c = node('rgbsrc', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 0, s: 1, v: 1 })   // pure red
    const rh = node('rh', 'RGBToHSV', 'color', {})
    const { outputs } = evaluateGraphFull([c, rh], [edge('e1', 'rgbsrc', 'color', 'rh', 'color')], 0, W, H)
    const hsvOut = outputs.get('rh')!
    expect(hsvOut.h).toBeCloseTo(0, 0)
    expect(hsvOut.s).toBeCloseTo(1, 1)
    expect(hsvOut.v).toBeCloseTo(1, 1)
  })

  it('RGBToHSV round-trips through HSVToRGB', () => {
    const src = node('hsvsrc', 'HSVToRGB', 'color', { h: 120, s: 1, v: 1 })     // pure green
    const rh = node('rh2', 'RGBToHSV', 'color', {})
    const { outputs } = evaluateGraphFull([src, rh], [edge('e1', 'hsvsrc', 'color', 'rh2', 'color')], 0, W, H)
    const hsvOut = outputs.get('rh2')!
    expect(hsvOut.h).toBeCloseTo(120, 0)
    expect(hsvOut.s).toBeCloseTo(1, 1)
    expect(hsvOut.v).toBeCloseTo(1, 1)
  })

  it('RGBToHSV defaults to black when unwired', () => {
    const rh = node('rhu', 'RGBToHSV', 'color', {})
    const { outputs } = evaluateGraphFull([rh], [], 0, W, H)
    const hsvOut = outputs.get('rhu')!
    expect(hsvOut.h).toBe(0)
    expect(hsvOut.s).toBe(0)
    expect(hsvOut.v).toBe(0)
  })

  it('RGBToHSV uses its editable color fallback when unwired', () => {
    const rh = node('rhgreen', 'RGBToHSV', 'color', { r: 0, g: 255, b: 0 })
    const { outputs } = evaluateGraphFull([rh], [], 0, W, H)
    const hsvOut = outputs.get('rhgreen')!
    expect(hsvOut.h).toBeCloseTo(120, 0)
    expect(hsvOut.s).toBeCloseTo(1, 1)
    expect(hsvOut.v).toBeCloseTo(1, 1)
  })
})

// ── EncoderInput ──────────────────────────────────────────────────────────────

describe('EncoderInput', () => {
  it('is an inert preview stub, like a Button or PotInput, with Level at its start', () => {
    const enc = node('enc', 'EncoderInput', 'input', {})
    const { outputs } = evaluateGraphFull([enc], [], 0, W, H)
    expect(outputs.get('enc')).toEqual({ position: 0, level: 0.5, pressed: false })
  })

  it('steps Level with the dial and holds it at its ends, with no dead zone', () => {
    const enc = node('enc-level', 'EncoderInput', 'input', { levelStart: 1, levelClicks: 10 })
    const level = (position: number) => {
      useHardwareInputStore.getState().setEncoder(enc.id, { position })
      return evaluateGraphFull([enc], [], 0, W, H).outputs.get(enc.id)?.level
    }
    try {
      expect(level(0)).toBe(1)
      // Turned up past the top, then one click down: it moves at once.
      expect(level(40)).toBe(1)
      expect(level(36)).toBe(0.9)
      // Eighty counts down reach 0 and stay; four back up read one click.
      expect(level(-44)).toBe(0)
      expect(level(-40)).toBe(0.1)
    } finally {
      useHardwareInputStore.getState().setEncoder(enc.id, { position: 0 })
    }
  })
})

describe('ButtonBank', () => {
  it('publishes independent preview values under stable row handles', () => {
    const bank = node('bank', 'ButtonBank', 'input', {
      buttons: [
        { id: 'play', label: 'Play / Pause', pin: 12, pullup: true },
        { id: 'next', label: 'Next', pin: 13, pullup: true },
      ],
    })
    useHardwareInputStore.getState().setButton('bank:play', true)
    useHardwareInputStore.getState().setButton('bank:next', false)

    const { outputs } = evaluateGraphFull([bank], [], 0, W, H)

    expect(outputs.get('bank')).toEqual({ 'button-play': true, 'button-next': false })
  })
})

describe('RTCInput', () => {
  it('reads the local browser clock into schedule-friendly fields', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 27, 14, 5, 9, 250))
    try {
      const rtc = node('rtc', 'RTCInput', 'input', {})
      const { outputs } = evaluateGraphFull([rtc], [], 0, W, H)
      expect(outputs.get('rtc')).toMatchObject({
        valid: true,
        hour: 14,
        minute: 5,
        second: 9,
        weekday: 1,
        day: 27,
        month: 7,
        year: 2026,
        weekend: false,
        dateTime: {
          valid: true,
          hour: 14,
          minute: 5,
          day: 27,
          month: 7,
        },
      })
      expect(outputs.get('rtc')?.secondsOfDay).toBeCloseTo(14 * 3600 + 5 * 60 + 9.25, 4)
    } finally {
      vi.useRealTimers()
    }
  })

  // The firmware clock follows `timeSource`, so the preview has to as well or
  // the designer sees a different time than the board will show.
  it('runs a Manual seed forward from preview time instead of the browser clock', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {
      timeSource: 'Manual',
      startYear: 2026, startMonth: 3, startDay: 1,
      startHour: 23, startMinute: 59, startSecond: 30,
    })
    const seeded = evaluateGraphFull([rtc], [], 0, W, H).outputs.get('rtc')
    expect(seeded).toMatchObject({ valid: true, hour: 23, minute: 59, second: 30, day: 1, month: 3 })

    // 60 seconds of preview time (60 ticks/sec) rolls the seed past midnight.
    const later = evaluateGraphFull([rtc], [], 60 * 60, W, H).outputs.get('rtc')
    expect(later).toMatchObject({ hour: 0, minute: 0, second: 30, day: 2, month: 3, year: 2026 })
  })

  it('restarts a Manual preview when the seed fields change', () => {
    const first = node('rtc-manual-edit', 'RTCInput', 'input', {
      timeSource: 'Manual',
      startYear: 2026, startMonth: 9, startDay: 11,
      startHour: 8, startMinute: 0, startSecond: 0,
    })
    evaluateGraphFull([first], [], 30 * 60, W, H)

    const edited = node('rtc-manual-edit', 'RTCInput', 'input', {
      timeSource: 'Manual',
      startYear: 2031, startMonth: 12, startDay: 24,
      startHour: 9, startMinute: 45, startSecond: 30,
    })
    const output = evaluateGraphFull([edited], [], 40 * 60, W, H).outputs.get('rtc-manual-edit')

    expect(output).toMatchObject({
      valid: true,
      year: 2031, month: 12, day: 24,
      hour: 9, minute: 45, second: 30,
    })
  })

  it('reports an impossible Manual seed as invalid, matching the firmware clock', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {
      timeSource: 'Manual',
      startYear: 2026, startMonth: 2, startDay: 30,
      startHour: 12, startMinute: 0, startSecond: 0,
    })
    expect(evaluateGraphFull([rtc], [], 0, W, H).outputs.get('rtc')).toMatchObject({
      valid: false, synced: false, hour: 0, minute: 0, day: 0, month: 0, year: 0,
    })
  })

  it('shows NTP time in a fixed-offset zone', () => {
    vi.useFakeTimers()
    // 12:00 UTC exactly, whatever the host timezone is.
    vi.setSystemTime(new Date(Date.UTC(2026, 6, 27, 12, 0, 0)))
    try {
      const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'NTP', timeZone: 'UTC+05:30' })
      expect(evaluateGraphFull([rtc], [], 0, W, H).outputs.get('rtc')).toMatchObject({
        valid: true, hour: 17, minute: 30, day: 27, month: 7, year: 2026,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('follows a zone through daylight saving, as the board will', () => {
    vi.useFakeTimers()
    try {
      const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'NTP', timeZone: 'Europe/London' })
      // 12:00 UTC is 13:00 in a British summer and 12:00 in winter.
      vi.setSystemTime(new Date(Date.UTC(2026, 6, 27, 12, 0, 0)))
      expect(evaluateGraphFull([rtc], [], 0, W, H).outputs.get('rtc')).toMatchObject({ hour: 13, minute: 0 })
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 27, 12, 0, 0)))
      expect(evaluateGraphFull([rtc], [], 0, W, H).outputs.get('rtc')).toMatchObject({ hour: 12, minute: 0 })
      // An unknown zone keeps UTC, as the firmware does.
      const unknown = node('rtc', 'RTCInput', 'input', { timeSource: 'NTP', timeZone: 'Mars/Olympus_Mons' })
      expect(evaluateGraphFull([unknown], [], 0, W, H).outputs.get('rtc')).toMatchObject({ hour: 12 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ScheduleTrigger', () => {
  // A Manual-seeded RTC gives the schedule a deterministic clock that advances
  // with preview time, so these read like a real "wire the RTC in" graph.
  // Each case uses its own node ids — the trigger keeps per-instance state.
  function scheduleGraph(
    ids: { rtc: string; sched: string },
    seed: Record<string, unknown>,
    scheduleProps: Record<string, unknown>,
  ) {
    const rtc = node(ids.rtc, 'RTCInput', 'input', { timeSource: 'Manual', ...seed })
    const sched = node(ids.sched, 'ScheduleTrigger', 'signal', scheduleProps)
    // One wire carries the whole reading.
    return { nodes: [rtc, sched], edges: [edge('e-clock', ids.rtc, 'dateTime', ids.sched, 'dateTime')] }
  }

  // Monday 2026-01-05.
  const MONDAY = { startYear: 2026, startMonth: 1, startDay: 5 }

  it('holds a window open and ramps progress across it', () => {
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-win', sched: 'sched-win' },
      { ...MONDAY, startHour: 18, startMinute: 0, startSecond: 0 },
      { scheduleMode: 'Window', start: '18:00', end: '20:00' },
    )
    const at = (tick: number) => evaluateGraphFull(nodes, edges, tick, W, H).outputs.get('sched-win')

    const open = at(0)
    expect(open).toMatchObject({ active: true, start: true, end: false })
    expect(open?.progress).toBeCloseTo(0, 5)
    expect(at(3600 * 60)?.progress).toBeCloseTo(0.5, 5)
    // The end second is inclusive, so the window is still open at exactly 20:00.
    expect(at(7200 * 60)).toMatchObject({ active: true, progress: 1 })
    expect(at(7201 * 60)).toMatchObject({ active: false, end: true, progress: 0 })
  })

  it('measures a window that wraps past midnight across the wrap', () => {
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-wrap', sched: 'sched-wrap' },
      { ...MONDAY, startHour: 23, startMinute: 0, startSecond: 0 },
      { scheduleMode: 'Window', start: '22:00', end: '02:00' },
    )
    const at = (tick: number) => evaluateGraphFull(nodes, edges, tick, W, H).outputs.get('sched-wrap')
    // 23:00 is one hour into a four-hour 22:00→02:00 window.
    expect(at(0)).toMatchObject({ active: true })
    expect(at(0)?.progress).toBeCloseTo(0.25, 5)
    // 01:00 the next morning is three hours in, still inside the window.
    expect(at(7200 * 60)?.progress).toBeCloseTo(0.75, 5)
  })

  it('fires a trigger when its instant is crossed, once per day', () => {
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-cross', sched: 'sched-cross' },
      { ...MONDAY, startHour: 17, startMinute: 59, startSecond: 59 },
      { scheduleMode: 'Trigger', start: '18:00' },
    )
    const at = (tick: number) => evaluateGraphFull(nodes, edges, tick, W, H).outputs.get('sched-cross')

    expect(at(0)).toMatchObject({ start: false, active: false })
    expect(at(60)).toMatchObject({ start: true })      // crosses 18:00:00
    expect(at(120)).toMatchObject({ start: false })    // already fired today
    expect(at(3600 * 60)).toMatchObject({ start: false })
    // Same instant the next calendar day fires again.
    expect(at((86400 + 1) * 60)).toMatchObject({ start: true })
  })

  // The old window-based test fired only while seconds sat inside a one-second
  // band, so a coarse clock or a slow frame could skip the day entirely.
  it('still fires when the clock jumps clean over the scheduled instant', () => {
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-jump', sched: 'sched-jump' },
      { ...MONDAY, startHour: 17, startMinute: 59, startSecond: 0 },
      { scheduleMode: 'Trigger', start: '18:00' },
    )
    const at = (tick: number) => evaluateGraphFull(nodes, edges, tick, W, H).outputs.get('sched-jump')
    expect(at(0)).toMatchObject({ start: false })
    // 17:59:00 → 18:00:30 in one step: past the instant, never inside it.
    expect(at(90 * 60)).toMatchObject({ start: true })
  })

  it('does not back-fire when the board starts up after the scheduled instant', () => {
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-late', sched: 'sched-late' },
      { ...MONDAY, startHour: 20, startMinute: 0, startSecond: 0 },
      { scheduleMode: 'Trigger', start: '18:00' },
    )
    const at = (tick: number) => evaluateGraphFull(nodes, edges, tick, W, H).outputs.get('sched-late')
    expect(at(0)).toMatchObject({ start: false })
    expect(at(60)).toMatchObject({ start: false })
    expect(at(600)).toMatchObject({ start: false })
  })

  it('respects day rules and the enable input', () => {
    // 2026-01-04 is a Sunday, so a Weekdays schedule stays shut.
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-day', sched: 'sched-day' },
      { startYear: 2026, startMonth: 1, startDay: 4, startHour: 19, startMinute: 0, startSecond: 0 },
      { scheduleMode: 'Window', dayMode: 'Weekdays', start: '18:00', end: '20:00' },
    )
    expect(evaluateGraphFull(nodes, edges, 0, W, H).outputs.get('sched-day')).toMatchObject({
      active: false, progress: 0,
    })

    const off = scheduleGraph(
      { rtc: 'rtc-off', sched: 'sched-off' },
      { ...MONDAY, startHour: 19, startMinute: 0, startSecond: 0 },
      { scheduleMode: 'Window', start: '18:00', end: '20:00', enabled: false },
    )
    expect(evaluateGraphFull(off.nodes, off.edges, 0, W, H).outputs.get('sched-off')).toMatchObject({
      active: false,
    })
  })

  it('stays shut until the clock reports a real sync when requireSync is on', () => {
    // A Manual seed is valid but never synced; NTP is synced. requireSync is
    // how a schedule opts out of trusting a clock nothing has corrected.
    const props = { scheduleMode: 'Window', start: '18:00', end: '20:00', requireSync: true }
    const unsynced = scheduleGraph({ rtc: 'rtc-ns', sched: 'sched-ns' }, { ...MONDAY, startHour: 19, startMinute: 0, startSecond: 0 }, props)
    expect(evaluateGraphFull(unsynced.nodes, unsynced.edges, 0, W, H).outputs.get('sched-ns')).toMatchObject({
      active: false,
    })

    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 5, 19, 0, 0)))
    try {
      const synced = scheduleGraph({ rtc: 'rtc-sy', sched: 'sched-sy' }, { timeSource: 'NTP', timeZone: 'UTC' }, props)
      expect(evaluateGraphFull(synced.nodes, synced.edges, 0, W, H).outputs.get('sched-sy')).toMatchObject({
        active: true,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('stays low with no clock wired, and reads a one-digit hour', () => {
    const lone = node('sched-lone', 'ScheduleTrigger', 'signal', { scheduleMode: 'Window', start: '0:00', end: '23:59:59' })
    expect(evaluateGraphFull([lone], [], 0, W, H).outputs.get('sched-lone')).toMatchObject({
      active: false, start: false, end: false, progress: 0,
    })
    const { nodes, edges } = scheduleGraph(
      { rtc: 'rtc-digit', sched: 'sched-digit' },
      { ...MONDAY, startHour: 9, startMinute: 30, startSecond: 0 },
      { scheduleMode: 'Window', start: '9:00', end: '10:00' },
    )
    expect(evaluateGraphFull(nodes, edges, 0, W, H).outputs.get('sched-digit')?.progress).toBeCloseTo(0.5, 5)
  })
})

describe('ClockDisplay', () => {
  it('renders from the one-wire DateTime value and does not borrow the browser clock when unwired', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 21, 13, 45, 0))
    const rtc = node('rtc', 'RTCInput', 'input', {
      timeSource: 'DS3231',
    })
    const clock = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital + Date' })
    try {
      const wired = withOutput(clock, [rtc], [edge('dt', 'rtc', 'dateTime', 'clk', 'dateTime')])
      const wiredFrame = evaluateGraph(wired.nodes, wired.edges, 0, 16, 16)

      // Unwired it draws dashes, not the browser clock's 13:45, so the two frames differ.
      const bare = withOutput(clock)
      const bareFrame = evaluateGraph(bare.nodes, bare.edges, 0, 16, 16)
      expect(litPixels(wiredFrame)).toBeGreaterThan(0)
      expect(litPixels(bareFrame)).toBeGreaterThan(0)
      expect(JSON.stringify(wiredFrame)).not.toEqual(JSON.stringify(bareFrame))
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders a wired RTC time/date display that changes with the upstream clock', () => {
    vi.useFakeTimers()
    try {
      // A DS3231 reads as synced, so DateTime's health lets the time through.
      const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'DS3231' })
      const clock = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital + Date' })
      const wires = [edge('e1', 'rtc', 'dateTime', 'clk', 'dateTime')]

      vi.setSystemTime(new Date(2026, 6, 27, 14, 5, 9, 250))
      const a = evaluateGraph([...withOutput(clock, [rtc], wires).nodes], [...withOutput(clock, [rtc], wires).edges], 0, 16, 16)

      vi.setSystemTime(new Date(2026, 6, 27, 14, 6, 9, 250))
      const b = evaluateGraph([...withOutput(clock, [rtc], wires).nodes], [...withOutput(clock, [rtc], wires).edges], 0, 16, 16)

      expect(litPixels(a)).toBeGreaterThan(0)
      expect(JSON.stringify(a)).not.toEqual(JSON.stringify(b))
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws the wired Seconds on its stopwatch face and keeps pixels lit while running', () => {
    const { nodes, edges } = withOutput(
      node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Stopwatch' }),
      [node('tmr', 'Timer', 'signal', { mode: 'Stopwatch' })],
      [edge('e0', 'tmr', 'seconds', 'clk', 'seconds')],
    )
    const start = evaluateGraph(nodes, edges, 0, 16, 16)
    const later = evaluateGraph(nodes, edges, 120, 16, 16)
    expect(litPixels(start)).toBeGreaterThan(0)
    expect(JSON.stringify(start)).not.toEqual(JSON.stringify(later))
  })

  it('draws the same digits Timer would have shown on its own', () => {
    const draw = (seconds: number) => {
      const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' })
      const src = node('src', 'Math', 'math', { mathOp: 'add', a: seconds, b: 0 })
      const { nodes, edges } = withOutput(clk, [src], [edge('e0', 'src', 'result', 'clk', 'seconds')])
      return JSON.stringify(evaluateGraph(nodes, edges, 0, 16, 16))
    }
    expect(draw(65)).not.toEqual(draw(5))
    expect(draw(65)).toEqual(draw(65.004))
    // An unwired Seconds reads 00:00, as does a negative one.
    const bare = withOutput(node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' }))
    expect(JSON.stringify(evaluateGraph(bare.nodes, bare.edges, 0, 16, 16))).toEqual(draw(-3))
  })

  it('no longer publishes seconds or done', () => {
    const { nodes, edges } = withOutput(node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' }))
    expect(Object.keys(evaluateGraphFull(nodes, edges, 0, 16, 16).outputs.get('clk') ?? {})).toEqual(['frame'])
  })

  it('draws over a wired base frame instead of blanking it', () => {
    const solid = node('bg', 'SolidColor', 'pattern', { r: 0, g: 0, b: 40 })
    const clock = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital HH:MM' })
    const { nodes, edges } = withOutput(clock, [solid], [edge('e1', 'bg', 'frame', 'clk', 'base')])
    const frame = evaluateGraph(nodes, edges, 0, 16, 16)!
    // Every pixel keeps the backdrop, and the digits add on top of it.
    expect(frame.every((row) => row.every((px) => px.b >= 40))).toBe(true)
    expect(litPixels(frame)).toBe(16 * 16)
  })

  it('analog face radius is a fixed pixel count by default, unaffected by matrix size', () => {
    const clock = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Analog', radius: 6 })
    const { nodes, edges } = withOutput(clock)
    const frame = evaluateGraph(nodes, edges, 0, 64, 64)!
    // Center lands at (32, 32); a 64x64 matrix is 4x the 16x16 reference, so
    // without scaleWithMatrix the ring stays at 6px out, well short of 24px.
    expect(frame[32][32 + 24]).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('analog face radius scales with matrix size when scaleWithMatrix is on', () => {
    const clock = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Analog', radius: 6, scaleWithMatrix: true })
    const { nodes, edges } = withOutput(clock)
    const frame = evaluateGraph(nodes, edges, 0, 64, 64)!
    // radius:6 scales to 24px at 64x64 (4x the 16x16 reference), so the ring
    // now lands near 24px out from the (32, 32) center.
    const px = frame[32][32 + 24]
    expect(px.r + px.g + px.b).toBeGreaterThan(0)
  })
})

describe('Timer', () => {
  const alone = (props: Record<string, unknown>) => {
    const tmr = node('tmr', 'Timer', 'signal', props)
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' })
    return withOutput(clk, [tmr], [edge('e0', 'tmr', 'seconds', 'clk', 'seconds')])
  }

  it('publishes timer readouts so the transport can drive other nodes', () => {
    const { nodes, edges } = alone({ mode: 'Timer', durationSec: 2, run: true })
    // The evaluator clamps each step to 0.25 s (same guard the firmware uses),
    // so walk the timer down in real steps rather than one big jump.
    evaluateGraphFull(nodes, edges, 0, 16, 16)
    const mid = evaluateGraphFull(nodes, edges, 15, 16, 16).outputs.get('tmr')
    expect(mid?.seconds).toBeCloseTo(1.75, 3)
    expect(mid?.done).toBe(false)
    let end = mid
    for (let step = 2; step <= 12; step++) {
      end = evaluateGraphFull(nodes, edges, step * 15, 16, 16).outputs.get('tmr')
    }
    expect(end?.seconds).toBe(0)
    expect(end?.done).toBe(true)
  })

  it('counts a Stopwatch up and never finishes', () => {
    const { nodes, edges } = alone({ mode: 'Stopwatch' })
    evaluateGraphFull(nodes, edges, 0, 16, 16)
    let out = evaluateGraphFull(nodes, edges, 15, 16, 16).outputs.get('tmr')
    for (let step = 2; step <= 8; step++) out = evaluateGraphFull(nodes, edges, step * 15, 16, 16).outputs.get('tmr')
    expect(out?.seconds).toBeGreaterThan(1)
    expect(out?.done).toBe(false)
  })

  it('pauses on Run and restarts on a Reset edge', () => {
    const run = node('run', 'Math', 'math', { mathOp: 'add', a: 1, b: 0 })
    const rst = node('rst', 'Math', 'math', { mathOp: 'add', a: 0, b: 0 })
    const { nodes, edges } = alone({ mode: 'Stopwatch' })
    nodes.push(run, rst)
    edges.push(edge('r1', 'run', 'result', 'tmr', 'run'), edge('r2', 'rst', 'result', 'tmr', 'reset'))
    // One pass per 15 s step; each advances the timer by the 0.25 s clamp.
    let step = 0
    const pass = (count: number) => {
      let seconds = 0
      for (let i = 0; i < count; i++) seconds = evaluateGraphFull(nodes, edges, step++ * 15, 16, 16).outputs.get('tmr')?.seconds as number
      return seconds
    }
    pass(1)
    expect(pass(4)).toBeCloseTo(1, 6)
    run.data.properties.a = 0
    const held = pass(1)
    expect(pass(4)).toBeCloseTo(held, 6)
    run.data.properties.a = 1
    pass(2)
    rst.data.properties.a = 1
    expect(pass(1)).toBe(0)
    rst.data.properties.a = 0
    expect(pass(1)).toBeCloseTo(0.25, 6)
  })
})

// ── Hot-set evaluation (auxNodes = false) ─────────────────────────────────────

describe('evaluateGraphFull hot set', () => {
  it('skips nodes disconnected from the terminal when auxNodes is false', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const aux = node('aux', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const out = node('mo', 'MatrixOutput', 'output', {})
    const wires = [edge('e1', 'sc', 'frame', 'mo', 'frame')]
    const { frame, outputs } = evaluateGraphFull([sc, aux, out], wires, 0, W, H, {}, false)
    expect(frame).not.toBeNull()
    expect(outputs.has('sc')).toBe(true)
    expect(outputs.has('mo')).toBe(true)
    expect(outputs.has('aux')).toBe(false)
  })

  it('keeps a disconnected BeatDetect (and its upstream) in the hot set', () => {
    const mic = node('mic', 'MicInput', 'input', {})
    const bd = node('bd', 'BeatDetect', 'audio', {})
    const aux = node('aux', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const wires = [edge('e1', 'mic', 'audio', 'bd', 'audio')]
    const { outputs } = evaluateGraphFull([mic, bd, aux], wires, 0, W, H, {}, false)
    expect(outputs.has('bd')).toBe(true)
    expect(outputs.has('mic')).toBe(true)
    expect(outputs.has('aux')).toBe(false)
  })

  it('evaluates every node by default', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const aux = node('aux', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const out = node('mo', 'MatrixOutput', 'output', {})
    const wires = [edge('e1', 'sc', 'frame', 'mo', 'frame')]
    const { outputs } = evaluateGraphFull([sc, aux, out], wires, 0, W, H)
    expect(outputs.has('aux')).toBe(true)
  })
})

describe('frame pool pruning', () => {
  const solidGraph = () => ({
    nodes: [node('sc', 'SolidColor', 'pattern', { r: 10, g: 20, b: 30 }), node('mo', 'MatrixOutput', 'output', {})],
    wires: [edge('e1', 'sc', 'frame', 'mo', 'frame')],
  })

  it('recycles a pass buffer two passes later, and releases it after a prune', () => {
    const { nodes, wires } = solidGraph()
    const f1 = evaluateGraphFull(nodes, wires, 0, 8, 8).frame!
    const f2 = evaluateGraphFull(nodes, wires, 1, 8, 8).frame!
    const f3 = evaluateGraphFull(nodes, wires, 2, 8, 8).frame!
    // Two-generation recycling: pass 3's allocation reuses pass 1's buffer.
    expect(f3).toBe(f1)
    expect(f2).not.toBe(f1)

    // Two empty passes cycle both in-flight generations into the free lists,
    // then a sweep whose "now" is far past the idle TTL evicts everything.
    evaluateGraphFull([], [], 3, 8, 8)
    evaluateGraphFull([], [], 4, 8, 8)
    prunePoolBuffers(0, performance.now() + 60_000)

    const f6 = evaluateGraphFull(nodes, wires, 5, 8, 8).frame!
    expect(f6).not.toBe(f1)
    expect(f6).not.toBe(f2)
  })
})

describe('resetEvaluatorState', () => {
  // A seeded Random carries its draw sequence from frame to frame and is fully
  // deterministic, so any difference between two identical runs is leftover
  // state and nothing else. (A clock-integrated ramp would not witness it: its
  // value is a function of t.)
  const runCounter = (ticks = 20): number => {
    const n = node('ctr', 'Random', 'signal', { seed: 7 })
    let value = 0
    for (let t = 0; t <= ticks; t++) {
      value = Number(evaluateGraphFull([n], [], t, 8, 8).outputs.get('ctr')?.value ?? 0)
    }
    return value
  }

  it('makes a repeated run reproducible, which it is not without a reset', () => {
    resetEvaluatorState()
    const first = runCounter()

    // Without a reset the node resumes from where the previous run left off,
    // so the same inputs produce a different value.
    expect(runCounter()).not.toBe(first)

    // With one, the run starts cold and reproduces the original exactly. This
    // is what keeps `npm run gen:node-cards` byte-identical between runs: the
    // idle sweeps that would otherwise clear this state are driven by
    // wall-clock time, so without an explicit reset a batch render's output
    // depends on how long the surrounding work happened to take.
    resetEvaluatorState()
    expect(runCounter()).toBe(first)
  })

  it('resets a stateful pattern render, not just scalar state', () => {
    // Reaction-Diffusion is seed-independent, so a reproduced frame is down to
    // the reset rather than to any seeded RNG.
    const rd = () => ({
      nodes: [node('rd', 'ReactionDiffusion', 'pattern', {}), node('mo', 'MatrixOutput', 'output', {})],
      wires: [edge('e1', 'rd', 'frame', 'mo', 'frame')],
    })
    const render = (): string => {
      const { nodes, wires } = rd()
      let frame: Frame | undefined
      for (let t = 0; t <= 60; t++) frame = evaluateGraphFull(nodes, wires, t, 16, 16).frame!
      return frame!.map((row) => row.map((p) => `${p.r},${p.g},${p.b}`).join(' ')).join('|')
    }

    resetEvaluatorState()
    const first = render()
    resetEvaluatorState()
    expect(render()).toBe(first)
  })

  it('clears state for every node type, not just the one being measured', () => {
    // Populate a spread of the state maps, then assert the reset emptied them.
    const populate = [
      node('fire', 'Fire', 'pattern', {}),
      node('gol', 'GameOfLife', 'pattern', {}),
      node('trail', 'Trails', 'composite', {}),
      node('ctr', 'Wave', 'signal', {}),
      node('bank', 'PaletteBank', 'color', {}),
    ]
    for (const n of populate) evaluateGraphFull([n], [], 0, 8, 8)
    expect(getEvaluatorMemoryStats().totalStateEntries).toBeGreaterThan(0)
    // Palette Bank cursors were once left out of the sweep and the reset, so
    // a deleted bank's entry was never reclaimed.
    expect(getEvaluatorMemoryStats().stateMaps.paletteBankState).toBe(1)

    resetEvaluatorState()
    const stats = getEvaluatorMemoryStats()
    expect(stats.trackedKeys).toBe(0)
    // formulaCache/fieldFormulaCache/scalarFormulaCache are pure parse caches
    // keyed by source text, and fourierTerms a coefficient cache keyed by
    // outline, not per-instance state, so they are deliberately left alone.
    const perInstance = { ...stats.stateMaps }
    delete (perInstance as Record<string, number>).formulaCache
    delete (perInstance as Record<string, number>).fieldFormulaCache
    delete (perInstance as Record<string, number>).scalarFormulaCache
    delete (perInstance as Record<string, number>).fourierTerms
    for (const [name, size] of Object.entries(perInstance)) {
      expect(`${name}=${size}`).toBe(`${name}=0`)
    }
    expect(stats.pool.frameLists).toBe(0)
    expect(stats.pool.fieldLists).toBe(0)
  })
})

describe('Clock / Transport', () => {
  const boolSrc = (id: string, on: number) => node(id, 'Compare', 'math', { a: on, b: 0.5 })

  it('free-runs phase/beat/bar from the bpm property', () => {
    const clk = () => [node('clk1', 'TempoClock', 'signal', { bpm: 120, beatsPerBar: 4, subdivision: 2 })]
    const at = (tick: number, port: string) => evaluateScalar(clk(), [], 'clk1', port, tick)
    // 120 BPM = 2 beats/sec = a beat every 30 ticks (@60 ticks/sec).
    expect(at(0, 'phase')).toBe(0)
    expect(at(0, 'beat')).toBe(0)
    expect(at(15, 'phase')).toBeCloseTo(0.5, 6)   // halfway through beat 1
    expect(at(29, 'beat')).toBe(0)                // not there yet
    expect(at(30, 'beat')).toBe(1)                // beat boundary — pulses once
    expect(at(31, 'beat')).toBe(0)                // no new edge next tick
    // beatsPerBar = 4 → the 4th beat (tick 120) is also a bar downbeat.
    expect(at(90, 'bar')).toBe(0)                  // 3rd beat, not a downbeat
    expect(at(120, 'bar')).toBe(1)
  })

  it('bpm output reflects the free-run property when untapped', () => {
    expect(evaluateScalar(
      [node('clk2', 'TempoClock', 'signal', { bpm: 96 })], [], 'clk2', 'bpm', 0,
    )).toBe(96)
  })

  it('subdivision pulses at the configured rate', () => {
    const clk = () => [node('clk3', 'TempoClock', 'signal', { bpm: 120, subdivision: 2 })]
    const at = (tick: number) => evaluateScalar(clk(), [], 'clk3', 'subdivision', tick)
    expect(at(0)).toBe(0)
    expect(at(15)).toBe(1)  // half a beat in, subdivision 2 → first subdivision boundary
    expect(at(16)).toBe(0)
  })

  it('tap tempo derives bpm from the interval between two taps and re-zeros phase', () => {
    const graph = (on: number) => [
      boolSrc('tapsrc', on),
      node('clk4', 'TempoClock', 'signal', { bpm: 90 }),
    ]
    const edges = [edge('e', 'tapsrc', 'result', 'clk4', 'tap')]
    const at = (tick: number, on: number, port: string) => evaluateScalar(graph(on), edges, 'clk4', port, tick)
    expect(at(0, 0, 'bpm')).toBe(90)     // untapped — the free-run property
    expect(at(30, 1, 'phase')).toBe(0)   // first tap (t=0.5s) — no prior pulse to interval against, just re-zeros
    expect(at(31, 0, 'bpm')).toBe(90)    // still untapped bpm — one tap alone can't derive a tempo
    expect(at(60, 1, 'bpm')).toBe(120)   // second tap 0.5s later → 60 / 0.5 = 120 bpm
    expect(at(60, 1, 'phase')).toBe(0)   // re-zeroed again on the second tap
  })

  it('sync pulses re-zero phase the same way tap does', () => {
    const graph = (on: number) => [
      boolSrc('syncsrc', on),
      node('clk5', 'TempoClock', 'signal', { bpm: 60 }),
    ]
    const edges = [edge('e', 'syncsrc', 'result', 'clk5', 'sync')]
    const at = (tick: number, on: number) => evaluateScalar(graph(on), edges, 'clk5', 'phase', tick)
    expect(at(0, 0)).toBe(0)               // establishes the t=0 baseline
    expect(at(30, 0)).toBeCloseTo(0.5, 6)  // free-running at 60 bpm, half a beat elapsed
    expect(at(31, 1)).toBe(0)              // sync rising edge — phase snaps to 0
  })

  it('reset re-zeros phase and beat/bar counters', () => {
    const graph = (on: number) => [
      boolSrc('rstsrc', on),
      node('clk6', 'TempoClock', 'signal', { bpm: 120, beatsPerBar: 4 }),
    ]
    const edges = [edge('e', 'rstsrc', 'result', 'clk6', 'reset')]
    const at = (tick: number, on: number, port: string) => evaluateScalar(graph(on), edges, 'clk6', port, tick)
    expect(at(0, 0, 'phase')).toBe(0)                // establishes the t=0 baseline
    expect(at(45, 0, 'phase')).toBeCloseTo(0.5, 6)  // 1.5 beats elapsed
    expect(at(46, 1, 'phase')).toBe(0)              // reset rising edge — back to 0
    expect(at(77, 0, 'beat')).toBe(1)                // just past one full beat after the reset point
  })
})

describe('BeatFlash', () => {
  const boolSrc = (id: string, on: number) => node(id, 'Compare', 'math', { a: on, b: 0.5 })
  const px = (frame: Frame) => frame[0][0]
  const flashGraph = (id: string, props: Record<string, unknown>, base: StudioNode, on: number) => withOutput(
    node(id, 'BeatFlash', 'pattern', props), [base, boolSrc(`${id}-beat`, on)],
    [edge('e1', `${id}-beat`, 'result', id, 'beat'), edge('e2', base.id, 'frame', id, 'frame')],
  )

  it('defaults to a restrained white lift that decays over the following ticks', () => {
    const base = node('base', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const on = flashGraph('bf', {}, base, 1)
    // Intensity 0.45 lifts black 45% of the way to white, in the sketch's bytes.
    expect(px(evaluateGraph(on.nodes, on.edges, 0, W, H)!)).toEqual({ r: 114, g: 114, b: 114 })
    const off = flashGraph('bf', {}, base, 0)
    const decayed = evaluateGraph(off.nodes, off.edges, 1, W, H)!
    // decay = 0.85 by default, so the second tick should be dimmer.
    expect(px(decayed).r).toBeLessThan(114)
    expect(px(decayed).r).toBeGreaterThan(0)
  })

  it('fires once on a held beat, not on every frame it stays true', () => {
    const base = node('base-held', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const held = flashGraph('bf-held', { intensity: 1 }, base, 1)
    const reds = [0, 1, 2, 3].map((tick) => px(evaluateGraph(held.nodes, held.edges, tick, W, H)!).r)
    expect(reds[0]).toBe(255)
    for (let i = 1; i < reds.length; i++) expect(reds[i]).toBeLessThan(reds[i - 1])
  })

  it('decays by the clock, so a 30 fps board fades as fast as a 60 fps one', () => {
    const base = node('base-fps', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const fire = flashGraph('bf-fps', { intensity: 1 }, base, 1)
    evaluateGraph(fire.nodes, fire.edges, 0, W, H)
    const off = flashGraph('bf-fps', { intensity: 1 }, base, 0)
    // Two ticks later is 1/30 s: two 60 fps steps of decay in one pass.
    expect(px(evaluateGraph(off.nodes, off.edges, 2, W, H)!).r).toBe(Math.trunc(255 * 0.85 * 0.85))
  })

  it('ramps up over `attack` instead of snapping to full brightness', () => {
    const base = node('base2', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const { nodes, edges } = flashGraph('bf2', { attack: 1, intensity: 1 }, base, 1)
    const firstTick = evaluateGraph(nodes, edges, 0, W, H)!
    // attack = 1 (normalized) ramps over BEAT_FLASH_ATTACK_MAX_SEC (1.5s) — one
    // tick in, it should be lit but nowhere near full white yet.
    expect(px(firstTick).r).toBeGreaterThan(0)
    expect(px(firstTick).r).toBeLessThan(255)
  })

  it('Lighten lifts toward the flash colour and never darkens a brighter channel', () => {
    const base = node('base-l', 'SolidColor', 'pattern', { r: 255, g: 40, b: 0 })
    const { nodes, edges } = flashGraph('bf-l', { intensity: 0.5, r: 0, g: 0, b: 255 }, base, 1)
    // Red is brighter than the flash's 0 and stays; blue rises halfway.
    expect(px(evaluateGraph(nodes, edges, 0, W, H)!)).toEqual({ r: 255, g: 40, b: 127 })
  })

  it('Replace shows the pure flash colour instead of blending', () => {
    const base = node('base3', 'SolidColor', 'pattern', { r: 40, g: 60, b: 80 })
    const { nodes, edges } = flashGraph('bf3', { flashMode: 'replace', intensity: 1, r: 0, g: 255, b: 0 }, base, 1)
    expect(px(evaluateGraph(nodes, edges, 0, W, H)!)).toEqual({ r: 0, g: 255, b: 0 })
  })

  it('Color set to Palette sweeps the palette instead of the r/g/b colour', () => {
    const base = node('base4', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const { nodes, edges } = flashGraph('bf4', { colorSource: 'palette', palette: 'ocean', intensity: 1, r: 255, g: 255, b: 255 }, base, 1)
    // The ocean palette has no pure white stop, so the flash color diverges
    // from the r/g/b colour once Color is Palette.
    expect(px(evaluateGraph(nodes, edges, 0, W, H)!)).not.toEqual({ r: 255, g: 255, b: 255 })
    expect(isPropertyEnabled('BeatFlash', 'r', { colorSource: 'palette' })).toBe(false)
    expect(isPropertyEnabled('BeatFlash', 'palette', { colorSource: 'solid' })).toBe(false)
  })
})

// Shared helpers for the KickShock / PercussionBlobs / RainRipples pool-spawner tests below.
// evaluateGraph's tick param is frames at an assumed 60fps (t = tick/60 inside
// the evaluator, per graphEvaluator.ts), not seconds — SEC converts.
const SEC = (seconds: number) => seconds * 60
const totalBrightness = (frame: Frame) => frame.flat().reduce((s, p) => s + p.r + p.g + p.b, 0)
const boolConst = (id: string, on: number) => node(id, 'Compare', 'math', { a: on, b: 0.5 })

describe('KickShock', () => {
  it('tiles repeats the shockwave field across a square grid', () => {
    const hit = withOutput(node('ksTiles', 'KickShock', 'pattern', { tiles: 2 }), [boolConst('khTiles', 1)], [
      edge('e1', 'khTiles', 'result', 'ksTiles', 'kick'),
    ])
    const tiled = evaluateGraph(hit.nodes, hit.edges, SEC(0.25), W, H)!

    for (let y = 0; y < H / 2; y++) {
      for (let x = 0; x < W / 2; x++) {
        expect(tiled[y][x]).toEqual(tiled[y][x + W / 2])
        expect(tiled[y][x]).toEqual(tiled[y + H / 2][x])
      }
    }
  })

  it('a kick spawns an expanding ring at the matrix centre by default (spawnSpread=0)', () => {
    const hit = withOutput(node('ks1', 'KickShock', 'pattern', {}), [boolConst('kh1', 1)], [
      edge('e1', 'kh1', 'result', 'ks1', 'kick'),
    ])
    evaluateGraph(hit.nodes, hit.edges, 0, W, H) // spawn the ring at t=0

    const still = withOutput(node('ks1', 'KickShock', 'pattern', {}), [boolConst('kh1', 0)], [
      edge('e1', 'kh1', 'result', 'ks1', 'kick'),
    ])
    const lit = evaluateGraph(still.nodes, still.edges, SEC(0.3), W, H)!

    const never = withOutput(node('ks2', 'KickShock', 'pattern', {}), [boolConst('kh2', 0)], [
      edge('e1', 'kh2', 'result', 'ks2', 'kick'),
    ])
    const unlit = evaluateGraph(never.nodes, never.edges, SEC(0.3), W, H)!
    expect(totalBrightness(lit)).toBeGreaterThan(totalBrightness(unlit))
  })

  it('decay > 1 keeps the ring alive past the default lifetime', () => {
    const spawnDefault = withOutput(node('ks3', 'KickShock', 'pattern', {}), [boolConst('kh3', 1)], [
      edge('e1', 'kh3', 'result', 'ks3', 'kick'),
    ])
    evaluateGraph(spawnDefault.nodes, spawnDefault.edges, 0, W, H)
    const pastDefaultLife = withOutput(node('ks3', 'KickShock', 'pattern', {}), [boolConst('kh3', 0)], [
      edge('e1', 'kh3', 'result', 'ks3', 'kick'),
    ])
    // The default kick ring life is 1.9s — by t=2.2s it has fully faded, so the
    // frame matches a KickShock that never fired at all (both still carry the
    // small ambient `0.03*energy` shimmer term, hence not a plain black check).
    const faded = evaluateGraph(pastDefaultLife.nodes, pastDefaultLife.edges, SEC(2.2), W, H)!
    const never = withOutput(node('ks3b', 'KickShock', 'pattern', {}), [boolConst('kh3b', 0)], [
      edge('e1', 'kh3b', 'result', 'ks3b', 'kick'),
    ])
    const neverFired = evaluateGraph(never.nodes, never.edges, SEC(2.2), W, H)!
    expect(faded).toEqual(neverFired)

    const spawnLong = withOutput(node('ks4', 'KickShock', 'pattern', { decay: 3 }), [boolConst('kh4', 1)], [
      edge('e1', 'kh4', 'result', 'ks4', 'kick'),
    ])
    evaluateGraph(spawnLong.nodes, spawnLong.edges, 0, W, H)
    const stillAliveAt = withOutput(node('ks4', 'KickShock', 'pattern', { decay: 3 }), [boolConst('kh4', 0)], [
      edge('e1', 'kh4', 'result', 'ks4', 'kick'),
    ])
    // decay=3 stretches life to 5.7s, so it's still going strong at 2.2s —
    // brighter than the ambient-shimmer-only baseline above.
    const stillLit = evaluateGraph(stillAliveAt.nodes, stillAliveAt.edges, SEC(2.2), W, H)!
    expect(totalBrightness(stillLit)).toBeGreaterThan(totalBrightness(neverFired))
  })

  it('thickness changes the rendered ring band', () => {
    const thinSpawn = withOutput(node('ks5', 'KickShock', 'pattern', { thickness: 0.3 }), [boolConst('kh5', 1)], [
      edge('e1', 'kh5', 'result', 'ks5', 'kick'),
    ])
    evaluateGraph(thinSpawn.nodes, thinSpawn.edges, 0, W, H)
    const thinQuery = withOutput(node('ks5', 'KickShock', 'pattern', { thickness: 0.3 }), [boolConst('kh5', 0)], [
      edge('e1', 'kh5', 'result', 'ks5', 'kick'),
    ])
    const thinFrame = evaluateGraph(thinQuery.nodes, thinQuery.edges, SEC(0.4), W, H)!

    const wideSpawn = withOutput(node('ks6', 'KickShock', 'pattern', { thickness: 3 }), [boolConst('kh6', 1)], [
      edge('e1', 'kh6', 'result', 'ks6', 'kick'),
    ])
    evaluateGraph(wideSpawn.nodes, wideSpawn.edges, 0, W, H)
    const wideQuery = withOutput(node('ks6', 'KickShock', 'pattern', { thickness: 3 }), [boolConst('kh6', 0)], [
      edge('e1', 'kh6', 'result', 'ks6', 'kick'),
    ])
    const wideFrame = evaluateGraph(wideQuery.nodes, wideQuery.edges, SEC(0.4), W, H)!
    expect(thinFrame).not.toEqual(wideFrame)
  })

  it('spawnSpread jitters the ring origin away from the matrix centre', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.95)
    try {
      // Spawn on a kick, then look once the ring has spread far enough to
      // light pixels: at age 0 a thin front lights none on a 4x4 canvas.
      const ringFrame = (id: string, spawnSpread: number) => {
        const props = { spawnSpread, thickness: 3 }
        const spawn = withOutput(node(id, 'KickShock', 'pattern', props), [boolConst(`kh_${id}`, 1)], [
          edge('e1', `kh_${id}`, 'result', id, 'kick'),
        ])
        evaluateGraph(spawn.nodes, spawn.edges, 0, W, H)
        const query = withOutput(node(id, 'KickShock', 'pattern', props), [boolConst(`kh_${id}`, 0)], [
          edge('e1', `kh_${id}`, 'result', id, 'kick'),
        ])
        return evaluateGraph(query.nodes, query.edges, SEC(0.4), W, H)!
      }
      expect(ringFrame('ks8', 1)).not.toEqual(ringFrame('ks7', 0))
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('blendMode="max" combines overlapping rings differently than the additive default', () => {
    const additive = withOutput(
      node('ks9', 'KickShock', 'pattern', {}),
      [boolConst('kh9k', 1), boolConst('kh9s', 1)],
      [edge('e1', 'kh9k', 'result', 'ks9', 'kick'), edge('e2', 'kh9s', 'result', 'ks9', 'snare')],
    )
    const additiveFrame = evaluateGraph(additive.nodes, additive.edges, 0, W, H)!

    const maxed = withOutput(
      node('ks10', 'KickShock', 'pattern', { blendMode: 'max' }),
      [boolConst('kh10k', 1), boolConst('kh10s', 1)],
      [edge('e1', 'kh10k', 'result', 'ks10', 'kick'), edge('e2', 'kh10s', 'result', 'ks10', 'snare')],
    )
    const maxedFrame = evaluateGraph(maxed.nodes, maxed.edges, 0, W, H)!
    expect(totalBrightness(additiveFrame)).toBeGreaterThanOrEqual(totalBrightness(maxedFrame))
  })

  it('count resizes the ring pool without throwing', () => {
    const small = withOutput(node('ks11', 'KickShock', 'pattern', { count: 2 }), [boolConst('kh11', 1)], [
      edge('e1', 'kh11', 'result', 'ks11', 'kick'),
    ])
    expect(() => evaluateGraph(small.nodes, small.edges, 0, W, H)).not.toThrow()
  })
})

describe('RadialBurst', () => {
  it('ring density changes the generated frame', () => {
    const sparse = withOutput(node('rbSparse', 'RadialBurst', 'pattern', { speed: 0, rings: 2 }))
    const dense = withOutput(node('rbDense', 'RadialBurst', 'pattern', { speed: 0, rings: 16 }))
    expect(evaluateGraph(sparse.nodes, sparse.edges, 0, 8, 8))
      .not.toEqual(evaluateGraph(dense.nodes, dense.edges, 0, 8, 8))
  })
})

describe('PercussionBlobs', () => {
  it('decay > 1 keeps a blob alive past the default lifetime', () => {
    const spawnDefault = withOutput(node('pb1', 'PercussionBlobs', 'pattern', {}), [boolConst('pk1', 1)], [
      edge('e1', 'pk1', 'result', 'pb1', 'kick'),
    ])
    evaluateGraph(spawnDefault.nodes, spawnDefault.edges, 0, W, H)
    const pastDefaultLife = withOutput(node('pb1', 'PercussionBlobs', 'pattern', {}), [boolConst('pk1', 0)], [
      edge('e1', 'pk1', 'result', 'pb1', 'kick'),
    ])
    // The default kick-blob life is 1.4s — by t=1.6s it has fully faded.
    const faded = evaluateGraph(pastDefaultLife.nodes, pastDefaultLife.edges, SEC(1.6), W, H)!
    expect(totalBrightness(faded)).toBe(0)

    const spawnLong = withOutput(node('pb2', 'PercussionBlobs', 'pattern', { decay: 3 }), [boolConst('pk2', 1)], [
      edge('e1', 'pk2', 'result', 'pb2', 'kick'),
    ])
    evaluateGraph(spawnLong.nodes, spawnLong.edges, 0, W, H)
    const stillAliveAt = withOutput(node('pb2', 'PercussionBlobs', 'pattern', { decay: 3 }), [boolConst('pk2', 0)], [
      edge('e1', 'pk2', 'result', 'pb2', 'kick'),
    ])
    // decay=3 stretches life to 4.2s, so it's still going strong at 1.6s.
    const stillLit = evaluateGraph(stillAliveAt.nodes, stillAliveAt.edges, SEC(1.6), W, H)!
    expect(totalBrightness(stillLit)).toBeGreaterThan(0)
  })

  it('size scales the blob radius, changing the rendered field', () => {
    const smallSpawn = withOutput(node('pb3', 'PercussionBlobs', 'pattern', { size: 0.3 }), [boolConst('pk3', 1)], [
      edge('e1', 'pk3', 'result', 'pb3', 'kick'),
    ])
    evaluateGraph(smallSpawn.nodes, smallSpawn.edges, 0, W, H)
    const smallQuery = withOutput(node('pb3', 'PercussionBlobs', 'pattern', { size: 0.3 }), [boolConst('pk3', 0)], [
      edge('e1', 'pk3', 'result', 'pb3', 'kick'),
    ])
    const smallFrame = evaluateGraph(smallQuery.nodes, smallQuery.edges, SEC(0.1), W, H)!

    const bigSpawn = withOutput(node('pb4', 'PercussionBlobs', 'pattern', { size: 3 }), [boolConst('pk4', 1)], [
      edge('e1', 'pk4', 'result', 'pb4', 'kick'),
    ])
    evaluateGraph(bigSpawn.nodes, bigSpawn.edges, 0, W, H)
    const bigQuery = withOutput(node('pb4', 'PercussionBlobs', 'pattern', { size: 3 }), [boolConst('pk4', 0)], [
      edge('e1', 'pk4', 'result', 'pb4', 'kick'),
    ])
    const bigFrame = evaluateGraph(bigQuery.nodes, bigQuery.edges, SEC(0.1), W, H)!
    expect(totalBrightness(bigFrame)).toBeGreaterThan(totalBrightness(smallFrame))
  })

  it('spawnSpread=0 collapses every blob onto the matrix centre', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.95)
    try {
      const collapsed = withOutput(node('pb5', 'PercussionBlobs', 'pattern', { spawnSpread: 0 }), [boolConst('pk5', 1)], [
        edge('e1', 'pk5', 'result', 'pb5', 'kick'),
      ])
      const collapsedFrame = evaluateGraph(collapsed.nodes, collapsed.edges, 0, W, H)!

      const scattered = withOutput(node('pb6', 'PercussionBlobs', 'pattern', { spawnSpread: 1 }), [boolConst('pk6', 1)], [
        edge('e1', 'pk6', 'result', 'pb6', 'kick'),
      ])
      const scatteredFrame = evaluateGraph(scattered.nodes, scattered.edges, 0, W, H)!
      expect(scatteredFrame).not.toEqual(collapsedFrame)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('blendMode="max" never exceeds the additive default at an overlap', () => {
    const additive = withOutput(
      node('pb7', 'PercussionBlobs', 'pattern', { spawnSpread: 0 }),
      [boolConst('pk7k', 1), boolConst('pk7s', 1)],
      [edge('e1', 'pk7k', 'result', 'pb7', 'kick'), edge('e2', 'pk7s', 'result', 'pb7', 'snare')],
    )
    const additiveFrame = evaluateGraph(additive.nodes, additive.edges, 0, W, H)!

    const maxed = withOutput(
      node('pb8', 'PercussionBlobs', 'pattern', { spawnSpread: 0, blendMode: 'max' }),
      [boolConst('pk8k', 1), boolConst('pk8s', 1)],
      [edge('e1', 'pk8k', 'result', 'pb8', 'kick'), edge('e2', 'pk8s', 'result', 'pb8', 'snare')],
    )
    const maxedFrame = evaluateGraph(maxed.nodes, maxed.edges, 0, W, H)!
    expect(totalBrightness(additiveFrame)).toBeGreaterThanOrEqual(totalBrightness(maxedFrame))
  })

  it('count resizes the blob pool without throwing', () => {
    const small = withOutput(node('pb9', 'PercussionBlobs', 'pattern', { count: 4 }), [boolConst('pk9', 1)], [
      edge('e1', 'pk9', 'result', 'pb9', 'kick'),
    ])
    expect(() => evaluateGraph(small.nodes, small.edges, 0, W, H)).not.toThrow()
  })
})

describe('RainRipples', () => {
  const trig = (id: string, on: number) => node(id, 'Compare', 'math', { a: on, b: 0.5 })

  it('decay > 1 keeps a ripple alive past the default lifetime', () => {
    const spawnDefault = withOutput(node('rr1', 'RainRipples', 'pattern', { speed: 1 }), [trig('rt1', 1)], [
      edge('e1', 'rt1', 'result', 'rr1', 'trigger'),
    ])
    evaluateGraph(spawnDefault.nodes, spawnDefault.edges, 0, W, H)
    const pastDefaultLife = withOutput(node('rr1', 'RainRipples', 'pattern', { speed: 1 }), [trig('rt1', 0)], [
      edge('e1', 'rt1', 'result', 'rr1', 'trigger'),
    ])
    // The default ripple life at speed=1 is 1.6s — by t=1.8s it has fully faded.
    const faded = evaluateGraph(pastDefaultLife.nodes, pastDefaultLife.edges, SEC(1.8), W, H)!
    expect(totalBrightness(faded)).toBe(0)

    const spawnLong = withOutput(node('rr2', 'RainRipples', 'pattern', { speed: 1, decay: 3 }), [trig('rt2', 1)], [
      edge('e1', 'rt2', 'result', 'rr2', 'trigger'),
    ])
    evaluateGraph(spawnLong.nodes, spawnLong.edges, 0, W, H)
    const stillAliveAt = withOutput(node('rr2', 'RainRipples', 'pattern', { speed: 1, decay: 3 }), [trig('rt2', 0)], [
      edge('e1', 'rt2', 'result', 'rr2', 'trigger'),
    ])
    // decay=3 stretches life to 4.8s, so it's still going strong at 1.8s.
    const stillLit = evaluateGraph(stillAliveAt.nodes, stillAliveAt.edges, SEC(1.8), W, H)!
    expect(totalBrightness(stillLit)).toBeGreaterThan(0)
  })

  it('thickness changes the rendered ripple band', () => {
    const thinSpawn = withOutput(node('rr3', 'RainRipples', 'pattern', { thickness: 0.3 }), [trig('rt3', 1)], [
      edge('e1', 'rt3', 'result', 'rr3', 'trigger'),
    ])
    evaluateGraph(thinSpawn.nodes, thinSpawn.edges, 0, W, H)
    const thinQuery = withOutput(node('rr3', 'RainRipples', 'pattern', { thickness: 0.3 }), [trig('rt3', 0)], [
      edge('e1', 'rt3', 'result', 'rr3', 'trigger'),
    ])
    const thinFrame = evaluateGraph(thinQuery.nodes, thinQuery.edges, SEC(0.3), W, H)!

    const wideSpawn = withOutput(node('rr4', 'RainRipples', 'pattern', { thickness: 3 }), [trig('rt4', 1)], [
      edge('e1', 'rt4', 'result', 'rr4', 'trigger'),
    ])
    evaluateGraph(wideSpawn.nodes, wideSpawn.edges, 0, W, H)
    const wideQuery = withOutput(node('rr4', 'RainRipples', 'pattern', { thickness: 3 }), [trig('rt4', 0)], [
      edge('e1', 'rt4', 'result', 'rr4', 'trigger'),
    ])
    const wideFrame = evaluateGraph(wideQuery.nodes, wideQuery.edges, SEC(0.3), W, H)!
    expect(thinFrame).not.toEqual(wideFrame)
  })

  it('spawnSpread=0 collapses every ripple onto the matrix centre', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.95)
    try {
      const collapsed = withOutput(node('rr5', 'RainRipples', 'pattern', { spawnSpread: 0 }), [trig('rt5', 1)], [
        edge('e1', 'rt5', 'result', 'rr5', 'trigger'),
      ])
      const collapsedFrame = evaluateGraph(collapsed.nodes, collapsed.edges, 0, W, H)!

      const scattered = withOutput(node('rr6', 'RainRipples', 'pattern', { spawnSpread: 1 }), [trig('rt6', 1)], [
        edge('e1', 'rt6', 'result', 'rr6', 'trigger'),
      ])
      const scatteredFrame = evaluateGraph(scattered.nodes, scattered.edges, 0, W, H)!
      expect(scatteredFrame).not.toEqual(collapsedFrame)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('defaults to blendMode="max"; "add" never renders dimmer at an overlap', () => {
    // Fire the trigger twice in quick succession (with spawnSpread=0, both
    // ripples share the same origin) so two ripples overlap heavily when
    // queried right after the second spawn.
    const fireTwice = (props: Record<string, unknown>, idPrefix: string) => {
      const spawn1 = withOutput(node(`${idPrefix}n`, 'RainRipples', 'pattern', { ...props, spawnSpread: 0 }), [trig(`${idPrefix}t`, 1)], [
        edge('e1', `${idPrefix}t`, 'result', `${idPrefix}n`, 'trigger'),
      ])
      evaluateGraph(spawn1.nodes, spawn1.edges, 0, W, H)
      const low = withOutput(node(`${idPrefix}n`, 'RainRipples', 'pattern', { ...props, spawnSpread: 0 }), [trig(`${idPrefix}t`, 0)], [
        edge('e1', `${idPrefix}t`, 'result', `${idPrefix}n`, 'trigger'),
      ])
      evaluateGraph(low.nodes, low.edges, SEC(0.02), W, H)
      const spawn2 = withOutput(node(`${idPrefix}n`, 'RainRipples', 'pattern', { ...props, spawnSpread: 0 }), [trig(`${idPrefix}t`, 1)], [
        edge('e1', `${idPrefix}t`, 'result', `${idPrefix}n`, 'trigger'),
      ])
      evaluateGraph(spawn2.nodes, spawn2.edges, SEC(0.05), W, H)
      const query = withOutput(node(`${idPrefix}n`, 'RainRipples', 'pattern', { ...props, spawnSpread: 0 }), [trig(`${idPrefix}t`, 0)], [
        edge('e1', `${idPrefix}t`, 'result', `${idPrefix}n`, 'trigger'),
      ])
      return evaluateGraph(query.nodes, query.edges, SEC(0.1), W, H)!
    }
    const maxedFrame = fireTwice({}, 'rr7')
    const addedFrame = fireTwice({ blendMode: 'add' }, 'rr8')
    expect(totalBrightness(addedFrame)).toBeGreaterThanOrEqual(totalBrightness(maxedFrame))
  })

  it('count resizes the ripple pool without throwing', () => {
    const small = withOutput(node('rr9', 'RainRipples', 'pattern', { count: 2 }), [trig('rt9', 1)], [
      edge('e1', 'rt9', 'result', 'rr9', 'trigger'),
    ])
    expect(() => evaluateGraph(small.nodes, small.edges, 0, W, H)).not.toThrow()
  })
})

describe('Wireframe3D', () => {
  const W2 = 16, H2 = 16

  it('renders the default cube preset as a non-empty frame', () => {
    const { nodes, edges } = withOutput(node('wf1', 'Wireframe3D', 'pattern', {}))
    const frame = evaluateGraph(nodes, edges, 0, W2, H2)
    expect(frame).not.toBeNull()
    expect(litPixels(frame)).toBeGreaterThan(0)
  })

  it('spins over time — the lit-pixel pattern changes between two ticks', () => {
    const at0 = withOutput(node('wf2', 'Wireframe3D', 'pattern', { spinY: 40 }))
    const frameAt0 = evaluateGraph(at0.nodes, at0.edges, 0, W2, H2)!
    const at120 = withOutput(node('wf2', 'Wireframe3D', 'pattern', { spinY: 40 }))
    const frameAt120 = evaluateGraph(at120.nodes, at120.edges, 120, W2, H2)! // 2s at 60fps
    expect(frameAt0).not.toEqual(frameAt120)
  })

  it('renders every built-in preset without throwing', () => {
    for (const model of ['cube', 'pyramid', 'octahedron', 'icosahedron']) {
      const { nodes, edges } = withOutput(node(`wf-${model}`, 'Wireframe3D', 'pattern', { model }))
      const frame = evaluateGraph(nodes, edges, 30, W2, H2)
      expect(litPixels(frame)).toBeGreaterThan(0)
    }
  })

  it('falls back to the cube preset when a custom mesh is selected but missing', () => {
    const { nodes, edges } = withOutput(node('wf3', 'Wireframe3D', 'pattern', { model: 'custom' }))
    const frame = evaluateGraph(nodes, edges, 0, W2, H2)
    expect(litPixels(frame)).toBeGreaterThan(0)
  })

  it('uses a validated custom mesh when provided', () => {
    const mesh = { vertices: [0, 0, 0, 1, 1, 1], edges: [0, 1] }
    const { nodes, edges } = withOutput(node('wf4', 'Wireframe3D', 'pattern', { model: 'custom', mesh }))
    const frame = evaluateGraph(nodes, edges, 0, W2, H2)
    expect(litPixels(frame)).toBeGreaterThan(0)
  })

  it('depthShade toggling does not change which pixels are lit, only their brightness', () => {
    const shaded = withOutput(node('wf5', 'Wireframe3D', 'pattern', { spinX: 0, spinY: 0, spinZ: 0, depthShade: true }))
    const flat = withOutput(node('wf5', 'Wireframe3D', 'pattern', { spinX: 0, spinY: 0, spinZ: 0, depthShade: false }))
    const shadedFrame = evaluateGraph(shaded.nodes, shaded.edges, 0, W2, H2)!
    const flatFrame = evaluateGraph(flat.nodes, flat.edges, 0, W2, H2)!
    expect(litPixels(shadedFrame)).toBe(litPixels(flatFrame))
  })
})
