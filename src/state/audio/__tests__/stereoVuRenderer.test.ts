import { beforeEach, describe, expect, it } from 'vitest'
import {
  blankStereoVuState,
  renderStereoVu,
  STEREO_VU_MODES,
  stereoVuSettings,
  type StereoVuFrame,
  type StereoVuSettings,
} from '../stereoVuMeter'
import { evaluateGraphFull, resetEvaluatorState, type AudioOverride } from '../../graphEvaluator'
import { NODE_LIBRARY } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'

function settings(overrides: Record<string, unknown> = {}, instanceKey = 'fixture-a'): StereoVuSettings {
  return stereoVuSettings({
    leftLedCount: 8,
    rightLedCount: 8,
    enabled: true,
    visualizationMode: 'Classic Ladder',
    visualizationPolicy: 'Manual',
    cycleInterval: 1,
    palette: 'party',
    leftColor: '#20ff70',
    rightColor: '#20a0ff',
    gain: 1,
    noiseGate: 0,
    responseCurve: 1,
    attackMs: 0,
    releaseMs: 0,
    peakHoldMs: 0,
    peakFall: 1,
    trailAmount: 0.72,
    beatAccent: 0.7,
    brightness: 1,
    ...overrides,
  }, instanceKey)
}

function renderAt(config: StereoVuSettings, left = 0.625, right = 0.25, beat = false, timeSec = 0.1) {
  const initial = blankStereoVuState(config, 0)
  return renderStereoVu({ active: true, left, right, beat, timeSec }, config, initial)
}

function frameHash(frame: StereoVuFrame): string {
  let value = 2166136261
  for (const pixel of [...frame.left, ...frame.right]) {
    for (const channel of [pixel.r, pixel.g, pixel.b]) {
      value ^= channel
      value = Math.imul(value, 16777619)
    }
  }
  return (value >>> 0).toString(16).padStart(8, '0')
}

describe('stereo VU renderer', () => {
  it('keeps a golden vector for every visualization', () => {
    const hashes = Object.fromEntries(STEREO_VU_MODES.map((mode) => {
      const rendered = renderAt(settings({ visualizationMode: mode }), 0.625, 0.25, mode === 'Beat Spark')
      return [mode, frameHash(rendered.frame)]
    }))
    expect(hashes).toEqual({
      'Classic Ladder': 'a06d7203',
      'Palette Fill': '5a5dd8e7',
      'Solid Channel': 'f1ca6d8d',
      'Segmented Blocks': 'd53362fb',
      'Peak Cap': 'd3e62f59',
      'Falling Comet': '06faa65c',
      'Center Burst': '97fea0ad',
      'Frame-Inward': 'fc076976',
      'Dot Runner': '35bf1c3d',
      'History Trail': 'd8a53d5b',
      'Stereo Balance': '76dfca0b',
      'Beat Spark': '08f0ed93',
    })
    expect(new Set(Object.values(hashes)).size).toBe(STEREO_VU_MODES.length)
  })

  it.each([1, 2, 7, 8])('renders edge-case rail length %i', (ledCount) => {
    const rendered = renderAt(settings({ leftLedCount: ledCount, rightLedCount: ledCount, visualizationMode: 'Center Burst' }))
    expect(rendered.frame.left).toHaveLength(ledCount)
    expect(rendered.frame.right).toHaveLength(ledCount)
    expect(rendered.frame.left.every((pixel) => Object.values(pixel).every(Number.isFinite))).toBe(true)
  })

  it('renders unequal rails each at its own resolution from its own level', () => {
    // A 40-LED left and a 32-LED right (docs/user/stereo-vu-meter.md#implementation-rules).
    const unequal = settings({ leftLedCount: 40, rightLedCount: 32 })
    const rendered = renderAt(unequal, 0.5, 0.5)
    expect(rendered.frame.left).toHaveLength(40)
    expect(rendered.frame.right).toHaveLength(32)
    expect(rendered.frame.leftPhysical).toHaveLength(40)
    expect(rendered.frame.rightPhysical).toHaveLength(32)
    // Same level, so each rail is half full of its own length: nothing maps
    // one rail's pixels onto the other's.
    const lit = (pixels: Array<{ r: number; g: number; b: number }>) => pixels.filter((p) => p.r + p.g + p.b > 0).length
    expect(lit(rendered.frame.left)).toBe(20)
    expect(lit(rendered.frame.right)).toBe(16)
    expect(rendered.state.leftHistory).toHaveLength(40)
    expect(rendered.state.rightHistory).toHaveLength(32)

    // Every mode draws both lengths without reading past a rail.
    for (const mode of STEREO_VU_MODES) {
      const frame = renderAt(settings({ leftLedCount: 5, rightLedCount: 9, visualizationMode: mode }), 0.8, 0.3, true).frame
      expect(frame.left).toHaveLength(5)
      expect(frame.right).toHaveLength(9)
      expect([...frame.left, ...frame.right].every((pixel) => Object.values(pixel).every(Number.isFinite))).toBe(true)
    }

    // The inactive frame is black at each rail's own length too.
    const dark = renderStereoVu({ active: false, left: 0, right: 0, beat: false, timeSec: 1 }, unequal, rendered.state).frame
    expect(dark.left).toHaveLength(40)
    expect(dark.right).toHaveLength(32)
  })

  it('scrolls History Trail on each rail by one shared clock, bounded by the longer rail', () => {
    const config = settings({ leftLedCount: 3, rightLedCount: 6, visualizationMode: 'History Trail', attackMs: 0, releaseMs: 0 })
    let state = blankStereoVuState(config, 0)
    // Ten history periods elapse at once; the short rail cannot scroll past
    // its own length, the long one takes every step it has room for.
    const result = renderStereoVu({ active: true, left: 1, right: 0.5, beat: false, timeSec: 10 / 30 + 0.001 }, config, state)
    state = result.state
    expect(state.leftHistory).toEqual([1, 1, 1])
    expect(state.rightHistory).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
    expect(state.historyAt).toBeCloseTo(6 / 30)
  })

  it('maps logical bottom-to-top pixels into each physical data direction', () => {
    const normal = renderAt(settings({ leftDirection: 'Bottom', rightDirection: 'Top' })).frame
    expect(normal.leftPhysical).toEqual(normal.left)
    expect(normal.rightPhysical).toEqual([...normal.right].reverse())
  })

  it('conditions stereo independently and swaps channels without swapping rails', () => {
    const normal = renderAt(settings(), 0.8, 0.2).frame
    const swapped = renderAt(settings({ swapChannels: true }), 0.8, 0.2).frame
    expect(normal.leftLevel).toBeCloseTo(0.8)
    expect(normal.rightLevel).toBeCloseTo(0.2)
    expect(swapped.leftLevel).toBeCloseTo(0.2)
    expect(swapped.rightLevel).toBeCloseTo(0.8)
  })

  it('uses elapsed-time ballistics rather than the number of renders', () => {
    const config = settings({ attackMs: 120, releaseMs: 300 })
    const run = (steps: number) => {
      let state = blankStereoVuState(config, 0)
      let frame: StereoVuFrame | undefined
      for (let i = 1; i <= steps; i++) {
        const rendered = renderStereoVu({ active: true, left: 0.8, right: 0.4, beat: false, timeSec: i / steps }, config, state)
        state = rendered.state
        frame = rendered.frame
      }
      return frame!
    }
    expect(run(60).leftLevel).toBeCloseTo(run(10).leftLevel, 8)
    expect(run(60).rightLevel).toBeCloseTo(run(10).rightLevel, 8)
  })

  it('turns fully black and resets retained state while disabled or inactive', () => {
    const config = settings({ visualizationMode: 'Peak Cap', peakHoldMs: 1000 })
    const lit = renderAt(config, 1, 1).state
    const inactive = renderStereoVu({ active: false, left: 1, right: 1, beat: true, timeSec: 0.2 }, config, lit)
    expect(inactive.frame.active).toBe(false)
    expect(inactive.frame.left.every((pixel) => pixel.r + pixel.g + pixel.b === 0)).toBe(true)
    expect(inactive.state.leftPeak).toBe(0)
  })

  it('resets ballistics when the source identity or rail geometry changes', () => {
    const original = settings({ peakHoldMs: 1000, releaseMs: 1000 }, 'source-a')
    const lit = renderAt(original, 1, 1).state
    const newSource = settings({ peakHoldMs: 1000, releaseMs: 1000 }, 'source-b')
    const sourceReset = renderStereoVu(
      { active: true, left: 0, right: 0, beat: false, timeSec: 0.2 }, newSource, lit,
    )
    expect(sourceReset.state.leftPeak).toBe(0)

    const resized = settings({ leftLedCount: 3, rightLedCount: 3, peakHoldMs: 1000, releaseMs: 1000 }, 'source-a')
    const geometryReset = renderStereoVu(
      { active: true, left: 0, right: 0, beat: false, timeSec: 0.2 }, resized, lit,
    )
    expect(geometryReset.frame.left).toHaveLength(3)
    expect(geometryReset.state.leftPeak).toBe(0)
  })

  it('cycles by time, advances beat policy on rate-limited edges, and shuffles deterministically', () => {
    const timed = settings({ visualizationMode: 'Palette Fill', visualizationPolicy: 'Timed cycle', cycleInterval: 1 })
    expect(renderAt(timed, 0.5, 0.5, false, 2.1).frame.mode).toBe('Segmented Blocks')

    const beat = settings({ visualizationMode: 'Classic Ladder', visualizationPolicy: 'Beat cycle' })
    let state = blankStereoVuState(beat, 0)
    let result = renderStereoVu({ active: true, left: 0.5, right: 0.5, beat: true, timeSec: 0.4 }, beat, state)
    expect(result.frame.mode).toBe('Palette Fill')
    state = result.state
    result = renderStereoVu({ active: true, left: 0.5, right: 0.5, beat: false, timeSec: 0.5 }, beat, state)
    state = result.state
    result = renderStereoVu({ active: true, left: 0.5, right: 0.5, beat: true, timeSec: 0.6 }, beat, state)
    expect(result.frame.mode).toBe('Palette Fill')

    const shuffleA = settings({ visualizationPolicy: 'Shuffle', cycleInterval: 1 }, 'stable-seed')
    const shuffleB = settings({ visualizationPolicy: 'Shuffle', cycleInterval: 1 }, 'stable-seed')
    expect([0.1, 1.1, 2.1].map((time) => renderAt(shuffleA, 0.5, 0.5, false, time).frame.mode))
      .toEqual([0.1, 1.1, 2.1].map((time) => renderAt(shuffleB, 0.5, 0.5, false, time).frame.mode))
  })

  it('keeps History Trail rendering for two 1024-pixel rails inside a 60 fps frame budget', () => {
    const config = settings({ leftLedCount: 1024, rightLedCount: 1024, visualizationMode: 'History Trail' })
    let state = blankStereoVuState(config, 0)
    const frames = 120
    const started = performance.now()
    for (let i = 0; i < frames; i++) {
      const rendered = renderStereoVu({
        active: true,
        left: (i % 60) / 60,
        right: 1 - (i % 60) / 60,
        beat: i % 30 === 0,
        timeSec: i / 60,
      }, config, state)
      state = rendered.state
    }
    const averageMs = (performance.now() - started) / frames

    expect(state.leftHistory).toHaveLength(1024)
    expect(averageMs).toBeLessThan(1000 / 60)
  })
})

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((candidate) => candidate.type === nodeType)!
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition.label,
      nodeType,
      category: definition.category,
      properties: { ...definition.defaultProperties, ...properties },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as StudioNode
}

const audio: AudioOverride = {
  active: true,
  micActive: true,
  micBass: 0,
  micMids: 0,
  micTreble: 0,
  spectrum: [],
  detectorSpectrum: [],
  leftLevel: 0.75,
  rightLevel: 0.25,
  channelCount: 2,
}

describe('StereoVuMeter evaluator integration', () => {
  beforeEach(() => resetEvaluatorState())

  it('takes a wired Enabled and Brightness over the fields', () => {
    const render = (port: 'enabled' | 'brightness', value: number, fields: Record<string, unknown>) => {
      resetEvaluatorState()
      const nodes = [
        node('mic', 'MicInput'), node('audio', 'Audio', { sourceId: 'mic' }), node('level', 'Constant', { value }),
        node('vu', 'StereoVuMeter', {
          attackMs: 0, noiseGate: 0, visualizationPolicy: 'Manual', visualizationMode: 'Solid Channel',
          leftColor: '#ffffff', responseCurve: 1, leftLedCount: 8, rightLedCount: 8, ...fields,
        }),
      ]
      const constant = NODE_LIBRARY.find((entry) => entry.type === 'Constant')!
      const edges = [
        { id: 'a', source: 'audio', sourceHandle: 'audio', target: 'vu', targetHandle: 'audio' },
        { id: 'b', source: 'level', sourceHandle: constant.outputs[0].id, target: 'vu', targetHandle: port },
      ] as StudioEdge[]
      evaluateGraphFull(nodes, edges, 0, 8, 8, {}, false, true, '', audio)
      return evaluateGraphFull(nodes, edges, 6, 8, 8, {}, false, true, '', audio).outputs.get('vu')?.vu as StereoVuFrame
    }
    expect(render('enabled', 0, { enabled: true, brightness: 1 }).active).toBe(false)
    expect(render('enabled', 1, { enabled: false, brightness: 1 }).active).toBe(true)
    const full = render('brightness', 1, { brightness: 0 }).left[0].r
    expect(full).toBeGreaterThan(0)
    expect(render('brightness', 0.5, { brightness: 1 }).left[0].r).toBeCloseTo(full / 2, -1)
    expect(render('brightness', 0, { brightness: 1 }).left[0].r).toBe(0)
  })

  it('publishes rendered rails from the explicitly wired Audio source on hot-only passes', () => {
    const nodes = [
      node('mic', 'MicInput'),
      node('audio', 'Audio', { sourceId: 'mic' }),
      node('vu', 'StereoVuMeter', { attackMs: 0, releaseMs: 0, noiseGate: 0, responseCurve: 1, brightness: 1, leftLedCount: 8, rightLedCount: 8 }),
    ]
    const edges = [{
      id: 'audio-vu', source: 'audio', sourceHandle: 'audio', target: 'vu', targetHandle: 'audio',
    }] as StudioEdge[]
    evaluateGraphFull(nodes, edges, 0, 8, 8, {}, false, true, '', audio)
    const result = evaluateGraphFull(nodes, edges, 6, 8, 8, {}, false, true, '', audio)
    const frame = result.outputs.get('vu')?.vu as StereoVuFrame
    expect(result.outputs.has('vu')).toBe(true)
    expect(frame.leftLevel).toBeCloseTo(0.75)
    expect(frame.rightLevel).toBeCloseTo(0.25)
  })

  it('keeps an unwired fixture inactive instead of sampling ambient audio', () => {
    const vu = node('vu', 'StereoVuMeter', { leftLedCount: 4, rightLedCount: 4 })
    const frame = evaluateGraphFull([vu], [], 6, 8, 8, {}, false, true, '', audio)
      .outputs.get('vu')?.vu as StereoVuFrame
    expect(frame.active).toBe(false)
    expect(frame.left.every((pixel) => pixel.r + pixel.g + pixel.b === 0)).toBe(true)
  })

  it('renders a palette supplied through the typed Palette input', () => {
    const nodes = [
      node('mic', 'MicInput'),
      node('audio', 'Audio', { sourceId: 'mic' }),
      node('custom', 'CustomPalette', {
        colors: ['#ff0000', '#0000ff'], positions: [0, 1],
      }),
      node('vu', 'StereoVuMeter', {
        attackMs: 0, releaseMs: 0, noiseGate: 0, responseCurve: 1,
        brightness: 1, leftLedCount: 8, rightLedCount: 8, visualizationMode: 'Palette Fill',
        visualizationPolicy: 'Manual', palette: 'party',
      }),
    ]
    const edges = [
      { id: 'audio-vu', source: 'audio', sourceHandle: 'audio', target: 'vu', targetHandle: 'audio' },
      { id: 'palette-vu', source: 'custom', sourceHandle: 'palette', target: 'vu', targetHandle: 'paletteIn' },
    ] as StudioEdge[]
    evaluateGraphFull(nodes, edges, 0, 8, 8, {}, false, true, '', audio)
    const frame = evaluateGraphFull(nodes, edges, 1, 8, 8, {}, false, true, '', audio)
      .outputs.get('vu')?.vu as StereoVuFrame
    expect(frame.left[0]).toEqual({ r: 255, g: 0, b: 0 })
    expect(frame.left[5].b).toBeGreaterThan(frame.left[5].r)
  })
})
