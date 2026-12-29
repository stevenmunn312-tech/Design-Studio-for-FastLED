// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Frame, RGB } from '../../graphEvaluator'
import { hsv } from '../../palettes/ledColor'
import { BUNDLED_PATTERNS, STANDARD_BUNDLED_PATTERNS } from '../bundledPatterns'
import { captureWindows, combineDisplayScores, inferPatternIntent, judgedForms, judgingDisplay, patternRatingKey, rateAllPatterns, ratePattern, timeRenderBlocks, usePatternRatingStore, verdictForScore } from '../patternRating'
import type { SavedPattern } from '../patternLibrary'
import type { PatternFormTag } from '../patternTags'
import {
  clearPatternContentTrustForTests,
  isPatternContentTrusted,
  trustPatternContent,
} from '../patternTrust'
import type { StudioNode, StudioEdge } from '../../graphStore'
import type { GraphDiagnostic } from '../../../utils/validateGraph'
import {
  scoreStructure,
  scoreStructuralHealth,
  isAudioReactiveSubgraph,
  scoreAudioCorrectness,
  scorePattern,
  frameThumbnailScore,
} from '../patternRating'

// ── Frame builders ───────────────────────────────────────────────────────────
function buildFrame(w: number, h: number, fn: (x: number, y: number) => RGB): Frame {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => fn(x, y)))
}
const solid = (w: number, h: number, c: RGB): Frame => buildFrame(w, h, () => ({ ...c }))
const black = (w: number, h: number): Frame => solid(w, h, { r: 0, g: 0, b: 0 })

describe('scoreStructure', () => {
  it('scores a shaped, multi-hue pattern high', () => {
    const frame = buildFrame(8, 8, (x, y) =>
      (x + y) % 3 === 0 ? hsv(x * 45, 1, 1) : { r: 0, g: 0, b: 0 },
    )
    expect(scoreStructure([frame])).toBeGreaterThan(0.5)
  })
  it('scores an all-black frame near zero', () => {
    expect(scoreStructure([black(8, 8)])).toBeLessThan(0.15)
  })
  it('scores a flat solid fill low', () => {
    expect(scoreStructure([solid(8, 8, { r: 128, g: 128, b: 128 })])).toBeLessThan(0.35)
  })
  it('reads a few bright features on a dark ground as composition, not absence', () => {
    const indigo = { r: 44, g: 11, b: 134 }, gold = { r: 255, g: 207, b: 106 }
    const ring = buildFrame(16, 16, (x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5)
      return d > 3.5 && d < 5.5 ? gold : indigo
    })
    expect(scoreStructure([ring])).toBeGreaterThan(0.75)
  })
  it('does not demand more than two hues from a deliberate palette', () => {
    const twoHue = buildFrame(16, 16, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? hsv(260, 1, 0.6) : hsv(45, 1, 1))
    const fourHue = buildFrame(16, 16, (x, y) => hsv((((x >> 2) + (y >> 2)) % 4) * 90, 1, 1))
    expect(scoreStructure([twoHue])).toBeGreaterThan(scoreStructure([fourHue]) - 0.1)
  })
  it('prefers a shaped frame over per-pixel noise', () => {
    let seed = 7
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const noise = buildFrame(16, 16, () => hsv(rand() * 360, 1, rand()))
    const shaped = buildFrame(16, 16, (x, y) => hsv(((x >> 3) + (y >> 3)) % 2 ? 200 : 20, 1, (y & 4) ? 1 : 0.2))
    expect(scoreStructure([shaped])).toBeGreaterThan(scoreStructure([noise]))
  })
  it('sets the darkest third of a run aside so a breathing pattern is judged lit', () => {
    const lit = buildFrame(8, 8, (x, y) => (x + y) % 3 === 0 ? hsv(x * 45, 1, 1) : { r: 0, g: 0, b: 0 })
    const breathing = [lit, lit, lit, lit, lit, lit, lit, black(8, 8), black(8, 8), black(8, 8)]
    expect(scoreStructure(breathing)).toBeCloseTo(scoreStructure([lit]), 6)
  })
})

describe('frameThumbnailScore', () => {
  const colourful = buildFrame(8, 8, (x) => hsv(x * 45, 1, 1))
  const whiteFlash = solid(8, 8, { r: 255, g: 255, b: 255 })
  it('prefers a colourful frame over a blown-out white flash', () => {
    expect(frameThumbnailScore(colourful)).toBeGreaterThan(frameThumbnailScore(whiteFlash))
  })
  it('prefers a colourful frame over an all-black frame', () => {
    expect(frameThumbnailScore(colourful)).toBeGreaterThan(frameThumbnailScore(black(8, 8)))
  })
  it('scores a black frame at zero', () => {
    expect(frameThumbnailScore(black(8, 8))).toBe(0)
  })
})

describe('scoreStructuralHealth', () => {
  const err: GraphDiagnostic = {
    id: 'x', severity: 'error', category: 'connection',
    title: 't', message: 'm', fix: 'f', nodeIds: ['n1'],
  }
  it('is perfect with no diagnostics', () => {
    expect(scoreStructuralHealth([])).toBe(1)
  })
  it('drops with an error present', () => {
    expect(scoreStructuralHealth([err])).toBeLessThan(1)
  })
})

// ── Audio ────────────────────────────────────────────────────────────────────
function node(id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}
function edge(id: string, source: string, target: string, sourceHandle: string, targetHandle: string): StudioEdge {
  return { id, source, target, sourceHandle, targetHandle } as unknown as StudioEdge
}

describe('audio detection & correctness', () => {
  it('detects an audio-reactive subgraph', () => {
    const nodes = [node('a', 'FFTAnalyzer', 'audio'), node('b', 'BassPulse', 'pattern')]
    expect(isAudioReactiveSubgraph(nodes)).toBe(true)
    expect(isAudioReactiveSubgraph([node('s', 'SolidColor', 'pattern')])).toBe(false)
  })

  it('scores a correctly wired audio chain high', () => {
    const nodes = [
      node('mic', 'MicInput', 'input'),
      node('fft', 'FFTAnalyzer', 'audio'),
      node('bp', 'BassPulse', 'pattern'),
    ]
    const edges = [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
    ]
    expect(scoreAudioCorrectness(nodes, edges)).toBeGreaterThanOrEqual(0.8)
  })

  it('flags an audio-reactive pattern with no audio source wired', () => {
    const nodes = [
      node('fft', 'FFTAnalyzer', 'audio'),
      node('bp', 'BassPulse', 'pattern'),
    ]
    const wired = scoreAudioCorrectness(nodes, [edge('e2', 'fft', 'bp', 'bass', 'bass')])
    const unwired = scoreAudioCorrectness(nodes, [])
    expect(unwired).toBeLessThan(wired)
    expect(unwired).toBeLessThan(0.4)
  })
})

describe('bundled audio patterns light up after warm-up', () => {
  // These four use slow-warming nodes (FrameFeedback / Smooth / audio build-up)
  // and rendered near-black when captured cold from t=0. The warm-up prefix in
  // captureSubgraph should let them reach a visibly lit state.
  const names = ['Prismatic Waterfall Cathedral', 'Spectral Field Vortex', 'Aurora Echo Choir', 'Glass Rain Resonator']
  const maxBrightness = (frames: Frame[]) => {
    let max = 0
    for (const frame of frames) for (const row of frame) for (const px of row) {
      max = Math.max(max, Math.max(px.r, px.g, px.b) / 255)
    }
    return max
  }
  for (const name of names) {
    it(`${name} is not near-black`, async () => {
      const saved = BUNDLED_PATTERNS.find((p) => p.name === name)
      expect(saved, `bundled pattern "${name}" exists`).toBeTruthy()
      const windows = await captureWindows(saved!, 16, 16, {})
      expect(maxBrightness(windows.flat())).toBeGreaterThan(0.12)
    })
  }
})

describe('intent-aware critic', () => {
  it('classifies every bundled standard pattern without enforcing an aesthetic score floor', () => {
    for (const saved of STANDARD_BUNDLED_PATTERNS) {
      expect(['ambient', 'showpiece', 'accent', 'audio-reactive', 'static-utility']).toContain(
        inferPatternIntent(saved.subgraph.nodes),
      )
    }
  })

  it('does not punish a functional solid fill for being static or spatially flat', () => {
    const nodes = [node('solid', 'SolidColor', 'pattern')]
    const frames = [solid(8, 8, { r: 45, g: 100, b: 180 }), solid(8, 8, { r: 45, g: 100, b: 180 })]
    const utility = scorePattern(frames, [], nodes, [], 'static-utility')
    const showpiece = scorePattern(frames, [], nodes, [], 'showpiece')
    expect(utility.criteria.find((criterion) => criterion.id === 'composition')?.score).toBeGreaterThanOrEqual(0.85)
    expect(utility.overall).toBeGreaterThan(showpiece.overall)
  })

  it('caps a graph with an error below Promising', () => {
    const nodes = [node('solid', 'SolidColor', 'pattern')]
    const frames = [solid(8, 8, { r: 45, g: 100, b: 180 })]
    const diagnostic: GraphDiagnostic = {
      id: 'broken', severity: 'error', category: 'connection', title: 'Broken',
      message: 'Broken graph', fix: 'Repair it', nodeIds: ['solid'],
    }
    expect(scorePattern(frames, [diagnostic], nodes, [], 'static-utility').overall).toBeLessThanOrEqual(49)
  })

  it('uses the agreed verdict thresholds', () => {
    expect(verdictForScore(90).label).toBe('Exceptional')
    expect(verdictForScore(75).label).toBe('Strong')
    expect(verdictForScore(60).label).toBe('Promising')
    expect(verdictForScore(40).label).toBe('Needs work')
    expect(verdictForScore(39).label).toBe('Fundamentally weak')
  })

  it('keeps rename out of the cache key but includes the judged displays and intent', () => {
    const pattern: SavedPattern = {
      id: 'one', name: 'Before', createdAt: 0, inputs: [], outputs: [],
      subgraph: { nodes: [node('solid', 'SolidColor', 'pattern')], edges: [] },
    }
    const context = { groups: {} }
    expect(patternRatingKey({ ...pattern, name: 'After' }, context)).toBe(patternRatingKey(pattern, context))
    expect(patternRatingKey({ ...pattern, bestOn: ['string'] }, context)).not.toBe(patternRatingKey(pattern, context))
    expect(patternRatingKey(pattern, context, 'ambient')).not.toBe(patternRatingKey(pattern, context, 'showpiece'))
  })
})

describe('scorePattern', () => {
  const frames = [solid(8, 8, { r: 40, g: 90, b: 160 }), solid(8, 8, { r: 42, g: 92, b: 162 })]

  it('omits the audio criterion (and renormalises) for a non-audio pattern', () => {
    const nodes = [node('s', 'SolidColor', 'pattern')]
    const result = scorePattern(frames, [], nodes, [])
    expect(result.audioReactive).toBe(false)
    expect(result.criteria.map((c) => c.id)).not.toContain('audio')
    expect(result.criteria).toHaveLength(5)
    expect(result.overall).toBeGreaterThanOrEqual(0)
    expect(result.overall).toBeLessThanOrEqual(100)
  })

  it('includes the audio criterion for an audio-reactive pattern', () => {
    const nodes = [node('fft', 'FFTAnalyzer', 'audio'), node('bp', 'BassPulse', 'pattern')]
    const result = scorePattern(
      frames,
      [],
      nodes,
      [edge('e', 'fft', 'bp', 'bass', 'bass')],
      'audio-reactive',
      {
        silent: [black(8, 8)],
        steady: [solid(8, 8, { r: 40, g: 80, b: 120 })],
        pulse: [solid(8, 8, { r: 180, g: 40, b: 100 })],
      },
    )
    expect(result.audioReactive).toBe(true)
    expect(result.criteria.map((c) => c.id)).toContain('audio')
    expect(result.criteria).toHaveLength(6)
    expect(result.criteria.find((criterion) => criterion.id === 'audio')?.score).toBeGreaterThan(0)
  })

  it('judges an audio-reactive pattern with music playing, so silence being dark costs nothing', () => {
    const nodes = [node('fft', 'FFTAnalyzer', 'audio'), node('bp', 'BassPulse', 'pattern')]
    const edges = [edge('e', 'fft', 'bp', 'bass', 'bass')]
    const indigo = { r: 44, g: 11, b: 134 }, gold = { r: 255, g: 207, b: 106 }
    const ring = (phase: number) => buildFrame(16, 16, (x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5)
      return d > 2.5 + phase && d < 4.5 + phase ? gold : indigo
    })
    const music = Array.from({ length: 10 }, (_, i) => ring(i * 0.3))
    const darkInSilence = scorePattern(
      [...Array.from({ length: 10 }, () => black(16, 16)), ...music, ...music], [], nodes, edges, 'audio-reactive',
      { silent: Array.from({ length: 10 }, () => black(16, 16)), steady: music, pulse: music },
    )
    const litInSilence = scorePattern(
      [...music, ...music, ...music], [], nodes, edges, 'audio-reactive',
      { silent: music, steady: music, pulse: music },
    )
    const composition = (result: ReturnType<typeof scorePattern>) => result.criteria.find((c) => c.id === 'composition')?.score ?? 0
    expect(composition(darkInSilence)).toBeCloseTo(composition(litInSilence), 6)
    expect(composition(darkInSilence)).toBeGreaterThan(0.8)
    // Only the audio criterion tells the two apart: silence that looks like music is unresponsive.
    const audio = (result: ReturnType<typeof scorePattern>) => result.criteria.find((c) => c.id === 'audio')?.score ?? 0
    expect(audio(darkInSilence)).toBeGreaterThan(audio(litInSilence))
  })
})

describe('personal pattern preferences', () => {
  beforeEach(() => {
    localStorage.removeItem('design-studio-for-fastled.pattern-preferences.v2')
    usePatternRatingStore.setState({ userRatingsByPatternId: {}, intentOverridesByPatternId: {} })
  })

  it('persists personal stars independently from Studio analysis', () => {
    usePatternRatingStore.getState().setUserRating('pat-1', 5)
    expect(usePatternRatingStore.getState().userRatingsByPatternId['pat-1']).toBe(5)
    expect(JSON.parse(localStorage.getItem('design-studio-for-fastled.pattern-preferences.v2') ?? '{}').userRatingsByPatternId['pat-1']).toBe(5)

    usePatternRatingStore.getState().setUserRating('pat-1', 0)
    expect(usePatternRatingStore.getState().userRatingsByPatternId['pat-1']).toBeUndefined()
  })

  it('stores an explicit intent override without changing personal stars', () => {
    usePatternRatingStore.getState().setUserRating('pat-1', 4)
    usePatternRatingStore.getState().setIntentOverride('pat-1', 'accent')
    expect(usePatternRatingStore.getState().intentOverridesByPatternId['pat-1']).toBe('accent')
    expect(usePatternRatingStore.getState().userRatingsByPatternId['pat-1']).toBe(4)
  })
})

describe('scan cancellation', () => {
  it('stops before starting another pattern', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(rateAllPatterns([], { groups: {}, signal: controller.signal })).resolves.toEqual([])
    const saved: SavedPattern = {
      id: 'cancel', name: 'cancel', createdAt: 0, inputs: [], outputs: [],
      subgraph: { nodes: [node('solid', 'SolidColor', 'pattern')], edges: [] },
    }
    await expect(rateAllPatterns([saved], { groups: {}, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})

// ── Trust gate ───────────────────────────────────────────────────────────────
// Rating renders a saved pattern, so it has to clear the same trust boundary
// the live preview does. `ratePattern` asks the user (via the injectable
// `confirmTrust`) only when running the pattern would actually execute gated
// Formula/Code logic; a decline returns a `skipped` rating and never renders.
describe('ratePattern trust gate', () => {
  const opts = { groups: {} }

  const savedPattern = (id: string, nodes: StudioNode[], edges: StudioEdge[] = []): SavedPattern => ({
    id, name: `pattern ${id}`, createdAt: 0, inputs: [], outputs: [],
    subgraph: { nodes, edges },
  })
  const formulaPattern = (id: string) => savedPattern(id, [
    node('cf', 'FormulaPattern', 'pattern', { formula: `sin(x*6+t)*0.5+0.${id.length}` }),
    node('out', 'GroupOutput', 'output'),
  ], [edge('e1', 'cf', 'out', 'frame', 'frame')])

  beforeEach(() => clearPatternContentTrustForTests())

  it('does not ask about a pattern with no Formula or Code nodes', async () => {
    const confirmTrust = vi.fn(async () => true)
    const saved = savedPattern('plain-1', [
      node('s', 'SolidColor', 'pattern', { r: 200, g: 40, b: 90 }),
      node('out', 'GroupOutput', 'output'),
    ], [edge('e1', 's', 'out', 'frame', 'frame')])

    const rating = await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).not.toHaveBeenCalled()
    expect(rating.skipped).toBeFalsy()
  })

  it('skips an untrusted pattern the user declines, without rendering it', async () => {
    const confirmTrust = vi.fn(async () => false)
    const saved = formulaPattern('decline')

    const rating = await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).toHaveBeenCalledTimes(1)
    expect(rating.skipped).toBe(true)
    expect(rating.criteria).toHaveLength(0)
    expect(rating.thumbnails).toBeUndefined()
    // A decline is "not now" — it must not harden into a remembered verdict.
    expect(isPatternContentTrusted(saved.subgraph)).toBe(false)
  })

  it('asks again on the next run after a skip, rather than caching it', async () => {
    const confirmTrust = vi.fn(async () => false)
    const saved = formulaPattern('reask')
    await ratePattern(saved, { ...opts, confirmTrust })
    await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).toHaveBeenCalledTimes(2)
  })

  it('rates a pattern the user trusts, and remembers the decision', async () => {
    const saved = formulaPattern('accept')
    const confirmTrust = vi.fn(async () => {
      // The real prompt records trust on a yes; mirror that here.
      trustPatternContent(saved.subgraph)
      return true
    })

    const rating = await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).toHaveBeenCalledTimes(1)
    expect(rating.skipped).toBeFalsy()
    expect(rating.failed).toBeFalsy()
    // The formula actually ran, so the pattern isn't blank.
    expect(rating.overall).toBeGreaterThan(0)
    expect(isPatternContentTrusted(saved.subgraph)).toBe(true)
  })

  it('does not ask about an already-trusted pattern', async () => {
    const saved = formulaPattern('pretrusted')
    trustPatternContent(saved.subgraph)
    const confirmTrust = vi.fn(async () => true)

    const rating = await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).not.toHaveBeenCalled()
    expect(rating.skipped).toBeFalsy()
  })

  it('asks about a formula held in a nested group, and skips it on a no', async () => {
    const groups = {
      inner: {
        nodes: [node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x*3+t)*0.5+0.37' }), node('o', 'GroupOutput', 'output')],
        edges: [edge('e2', 'cf', 'o', 'frame', 'frame')],
      },
    }
    const saved = savedPattern('nested', [
      node('g', 'Group', 'pattern', { groupId: 'inner' }),
      node('out', 'GroupOutput', 'output'),
    ], [edge('e1', 'g', 'out', 'frame', 'frame')])
    const confirmTrust = vi.fn(async () => false)

    const rating = await ratePattern(saved, { groups, confirmTrust })
    expect(confirmTrust).toHaveBeenCalledTimes(1)
    expect(rating.skipped).toBe(true)
    expect(isPatternContentTrusted(saved.subgraph, groups)).toBe(false)
  })

  it('does not ask about a bundled pattern', async () => {
    const confirmTrust = vi.fn(async () => true)
    const saved = { ...formulaPattern('bundled'), bundled: true }

    await ratePattern(saved, { ...opts, confirmTrust })
    expect(confirmTrust).not.toHaveBeenCalled()
  })
})

// A declined pattern must render blank even if it reaches the renderer — the
// trust value is threaded into evaluateGraph rather than hardcoded, so the
// gate holds independently of `patternNeedsTrust`'s scoping.
describe('captureWindows trust threading', () => {
  const saved: SavedPattern = {
    id: 'thread', name: 'thread', createdAt: 0, inputs: [], outputs: [],
    subgraph: {
      nodes: [
        node('cf', 'FormulaPattern', 'pattern', { formula: '0.9' }),
        node('out', 'GroupOutput', 'output'),
      ],
      edges: [edge('e1', 'cf', 'out', 'frame', 'frame')],
    },
  }
  const anyLit = (windows: Frame[][]) =>
    windows.some((frames) => frames.some((f) => f.some((row) => row.some((p) => p.r || p.g || p.b))))

  it('renders the formula when trusted and blank when not', async () => {
    expect(anyLit(await captureWindows(saved, 4, 4, {}, true))).toBe(true)
    expect(anyLit(await captureWindows(saved, 4, 4, {}, false))).toBe(false)
  })
})

// A Code node runs in a worker, so the renderer only ever sees the last frame
// the worker finished. The rating loop renders back to back, so without waiting
// it kept reading the same stale frame; each kept frame must be a distinct,
// consecutive result.
describe('captureWindows Code node frames', () => {
  class EchoWorker {
    static runs = 0
    onmessage: ((e: MessageEvent) => void) | null = null
    onerror: (() => void) | null = null
    postMessage(msg: { id: number }) {
      // The worker answers on a later task, as a real one does.
      setTimeout(() => {
        const pixels = new Uint8ClampedArray(2 * 2 * 3)
        pixels[0] = (++EchoWorker.runs % 250) + 1
        this.onmessage?.({ data: { id: msg.id, pixels, error: null } } as MessageEvent)
      }, 2)
    }
    terminate() {}
  }
  afterEach(() => vi.unstubAllGlobals())

  it('keeps one distinct, consecutive worker result per frame', async () => {
    vi.stubGlobal('Worker', EchoWorker)
    EchoWorker.runs = 0
    const saved: SavedPattern = {
      id: 'codeframes', name: 'codeframes', createdAt: 0, inputs: [], outputs: [],
      subgraph: {
        nodes: [node('code', 'Code', 'code', { code: 'leds[0] = CRGB::Red;' }), node('out', 'GroupOutput', 'output')],
        edges: [edge('e1', 'code', 'out', 'frame', 'frame')],
      },
    }
    const windows = await captureWindows(saved, 2, 2, {}, true, 'pulse', 1)
    const reds = windows[0].map((frame) => frame[0][0].r)
    for (let k = 1; k < reds.length; k++) expect((reds[k] - reds[k - 1] + 250) % 250).toBe(1)
  })
})

// Vibe, Song Structure and Pitch Detect read fields of the audio payload that
// used to be missing from the critic's synthetic audio, so a pattern taking its
// volume from Vibe read as silent and was judged on a black screen.
describe('captureWindows detector audio', () => {
  const audioIn = {
    ...node('in', 'GroupInput', 'group', { paramId: 'audio' }),
  } as StudioNode
  ;(audioIn.data as unknown as { outputs: unknown[] }).outputs = [{ id: 'out', label: 'Audio', dataType: 'audio' }]
  const saved: SavedPattern = {
    id: 'vibe', name: 'vibe', createdAt: 0, inputs: [], outputs: [],
    subgraph: {
      nodes: [
        audioIn,
        node('vibe', 'Vibe', 'audio', { gain: 1 }),
        node('sc', 'SolidColor', 'pattern', { r: 255, g: 96, b: 24 }),
        node('fade', 'BrightnessMod', 'composite', { brightness: 0 }),
        node('out', 'GroupOutput', 'output'),
      ],
      edges: [
        edge('e1', 'in', 'vibe', 'out', 'audio'),
        edge('e2', 'vibe', 'fade', 'volume', 'brightness'),
        edge('e3', 'sc', 'fade', 'frame', 'frame'),
        edge('e4', 'fade', 'out', 'frame', 'frame'),
      ],
    },
  }
  const brightness = (windows: Frame[][]) =>
    windows.flat().reduce((sum, f) => sum + f.reduce((rows, row) => rows + row.reduce((px, p) => px + p.r + p.g + p.b, 0), 0), 0)

  it('feeds Vibe a volume, so the brightness differs between silence and pulse', async () => {
    // Brightness with brightness = volume: silence leaves the colour dark,
    // music lights it. An inactive Vibe read 0 in both and the two scenarios
    // were identical.
    const silent = brightness(await captureWindows(saved, 4, 4, {}, true, 'silent'))
    const pulse = brightness(await captureWindows(saved, 4, 4, {}, true, 'pulse'))
    expect(pulse).toBeGreaterThan(0)
    expect(silent).toBeLessThan(pulse)
  })
})

// ── Render weight ────────────────────────────────────────────────────────────
// A short pass of its own times the pattern on a fixed grid, and the result is
// stored on the rating as a weight relative to a plain Plasma pattern timed
// the same way on the same machine.
describe('render weight', () => {
  const opts = { groups: {} }
  const plain = (id: string): SavedPattern => ({
    id, name: `pattern ${id}`, createdAt: 0, inputs: [], outputs: [],
    subgraph: {
      nodes: [node('s', 'SolidColor', 'pattern', { r: 200, g: 40, b: 90 }), node('out', 'GroupOutput', 'output')],
      edges: [edge('e1', 's', 'out', 'frame', 'frame')],
    },
  })

  it('times a pattern in blocks, each a positive frame time', async () => {
    const blocks = await timeRenderBlocks(plain('timed'), {})
    expect(blocks.length).toBeGreaterThan(1)
    expect(blocks.every((ms) => Number.isFinite(ms) && ms > 0)).toBe(true)
  })

  // A Code node runs in a worker. The weight counts the time its code ran, as
  // the worker reports it, not the round trip: a worker that answers 12 ms
  // later after 3 ms of work weighs about 3 ms a frame.
  it('times a Code node by the work its worker reports, not the wait', async () => {
    class SlowWorker {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: (() => void) | null = null
      postMessage(msg: { id: number; W: number; H: number }) {
        setTimeout(() => {
          const pixels = new Uint8ClampedArray(msg.W * msg.H * 3)
          this.onmessage?.({ data: { id: msg.id, pixels, error: null, computeMs: 3 } } as MessageEvent)
        }, 12)
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', SlowWorker)
    try {
      const saved: SavedPattern = {
        id: 'codeweight', name: 'codeweight', createdAt: 0, inputs: [], outputs: [],
        subgraph: {
          nodes: [node('code', 'Code', 'code', { code: 'leds[0] = CRGB::Red;' }), node('out', 'GroupOutput', 'output')],
          edges: [edge('e1', 'code', 'out', 'frame', 'frame')],
        },
      }
      const blocks = await timeRenderBlocks(saved, {})
      for (const ms of blocks) {
        expect(ms).toBeGreaterThanOrEqual(3)
        expect(ms).toBeLessThan(8)
      }
    } finally {
      vi.unstubAllGlobals()
    }
  }, 20_000)

  it('stops timing when the scan is cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(timeRenderBlocks(plain('cancelled'), {}, true, 'pulse', controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
  })

  it('stores a render cost on the rating', async () => {
    const rating = await ratePattern(plain('weighed'), opts)
    expect(rating.failed).toBeFalsy()
    expect(rating.renderCost!.usPerFrame).toBeGreaterThan(0)
    expect(rating.renderCost!.relative).toBeGreaterThan(0)
    expect(usePatternRatingStore.getState().ratingsByPatternId.weighed.renderCost).toEqual(rating.renderCost)
  })

  it('times on its own grid, so the weight is not a property of the judged display', async () => {
    // The stored cost names no grid: it is the same measurement whichever
    // display the pattern was judged on.
    const rating = await ratePattern({ ...plain('gridless'), bestOn: ['string'] }, opts)
    expect(Object.keys(rating.renderCost!).sort()).toEqual(['relative', 'usPerFrame'])
  })

  it('bumped the cache version, so ratings weighed the old way are rescanned', () => {
    expect(patternRatingKey(plain('versioned'), opts)).toMatch(/^v6:/)
  })

  it('leaves a skipped pattern without a cost rather than inventing one', async () => {
    clearPatternContentTrustForTests()
    const formula: SavedPattern = {
      id: 'cost-skip', name: 'cost skip', createdAt: 0, inputs: [], outputs: [],
      subgraph: {
        nodes: [node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x*6+t)*0.5+0.31' }), node('out', 'GroupOutput', 'output')],
        edges: [edge('e1', 'cf', 'out', 'frame', 'frame')],
      },
    }
    const rating = await ratePattern(formula, { ...opts, confirmTrust: async () => false })
    expect(rating.skipped).toBe(true)
    expect(rating.renderCost).toBeUndefined()
  })
})

// ── Repeatable judging on the tagged displays ────────────────────────────────
describe('judging displays', () => {
  const confetti = (id: string, bestOn?: PatternFormTag[]): SavedPattern => ({
    id, name: id, createdAt: 0, inputs: [], outputs: [], bestOn,
    subgraph: {
      // Seed 0 draws from Math.random, as the live preview wants.
      nodes: [node('c', 'Confetti', 'pattern', { seed: 0 }), node('out', 'GroupOutput', 'output')],
      edges: [edge('e1', 'c', 'out', 'frame', 'frame')],
    },
  })

  it('renders the same frames every time, whatever Math.random does meanwhile', async () => {
    const first = await captureWindows(confetti('again'), 8, 8, {}, true, 'pulse', 1)
    Math.random()
    const second = await captureWindows(confetti('again'), 8, 8, {}, true, 'pulse', 1)
    expect(second).toEqual(first)
    expect(first.flat().some((frame) => frame.some((row) => row.some((px) => px.r || px.g || px.b)))).toBe(true)
  })

  it('leaves Math.random free-running outside the rating render', async () => {
    const before = Math.random
    await captureWindows(confetti('free'), 4, 4, {}, true, 'pulse', 1)
    expect(Math.random).toBe(before)
  })

  it('judges on the tagged displays, and an untagged pattern on a matrix', () => {
    expect(judgedForms(confetti('none'))).toEqual(['matrix'])
    expect(judgedForms(confetti('tagged', ['ring', 'string']))).toEqual(['string', 'ring'])
    expect(judgingDisplay('string')).toMatchObject({ w: 60, h: 1 })
    expect(judgingDisplay('matrix')).toMatchObject({ w: 16, h: 16 })
    const ring = judgingDisplay('ring')
    expect(ring.sampleMap).toHaveLength(60)
  })

  it('records the displays on the rating and draws a string as one row', async () => {
    const rating = await ratePattern(confetti('on-string', ['string']), { groups: {} })
    expect(rating.judgedOn).toEqual(['string'])
    expect(rating.thumbnails?.typical).toMatchObject({ width: 60, height: 1 })
  })

  it('holds a pattern tagged for two displays to both', () => {
    const one = scorePattern([solid(4, 4, { r: 200, g: 0, b: 0 })], [], [], [], 'ambient')
    const other = { ...one, overall: one.overall - 20, criteria: one.criteria.map((c) => ({ ...c, score: c.score / 2 })) }
    const both = combineDisplayScores([one, other])
    expect(both.overall).toBe(Math.round(one.overall - 10))
    expect(both.criteria[0].score).toBeCloseTo(one.criteria[0].score * 0.75)
  })
})

describe('library pattern with nested groups', () => {
  const frame = { id: 'frame', label: 'Frame', dataType: 'frame' }
  const make = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[], outputs: unknown[]) =>
    ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } }) as unknown as StudioNode
  const wireFrame = (source: string, target: string) =>
    ({ id: `${source}-${target}`, source, target, sourceHandle: 'frame', targetHandle: 'frame' }) as StudioEdge
  const saved: SavedPattern = {
    id: 'nested', name: 'nested', createdAt: 0, inputs: [], outputs: [frame] as never,
    subgraph: {
      nodes: [make('g', 'Group', { groupId: 'inner' }, [], [frame]), make('out', 'GroupOutput', {}, [frame], [])],
      edges: [wireFrame('g', 'out')],
    },
    groups: {
      inner: {
        nodes: [make('s', 'SolidColor', { r: 200, g: 40, b: 90 }, [], [frame]), make('o', 'GroupOutput', {}, [frame], [])],
        edges: [wireFrame('s', 'o')],
      },
    },
  }

  it('renders the groups it carries in a project that does not have them', async () => {
    const windows = await captureWindows(saved, 8, 8, {}, true, 'pulse', 1)
    expect(windows.flat().some((f) => f.some((row) => row.some((p) => p.r || p.g || p.b)))).toBe(true)
  })

  it('keys a rating on the carried groups', () => {
    const changed = { ...saved, groups: { inner: { nodes: [], edges: [] } } }
    expect(patternRatingKey(saved, { groups: {} })).not.toBe(patternRatingKey(changed, { groups: {} }))
  })
})
