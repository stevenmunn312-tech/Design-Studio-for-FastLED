import { PARTICLE_STYLES } from '../particleStyles'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../audio/audioStore', () => ({
  useAudioStore: { getState: () => ({ active: false, bass: 0, mids: 0, treble: 0, beat: false, bpm: 120, spectrum: Array(16).fill(0) }) },
}))

// Counted, so a test can see how many patterns a frame renders.
vi.mock('../../graphEvaluator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../graphEvaluator')>()
  return { ...actual, evaluateGraph: vi.fn(actual.evaluateGraph) }
})

import { evaluateGraph } from '../../graphEvaluator'
import { showStateAt, beatFlashAt, renderShowFrame, resetShowMusicState, sectionAt } from '../showPreview'
import { MOTION_QUIET } from '../motionClock'
import type { ShowEvent, ShowFile } from '../../../types/showFile'
import { encodeSpectrumBytes, SPECTRUM_TRACK_BINS } from '../../../audio/spectrumTrack'

const show: ShowFile = {
  version: 1,
  songTitle: 'Test',
  durationMs: 2000,
  bpm: 120,
  events: [
    { t: 0,    cmd: 'SET_PATTERN',    params: { name: 'Plasma' } },
    { t: 0,    cmd: 'SET_PALETTE',    params: { name: 'ocean' } },
    { t: 0,    cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
    { t: 500,  cmd: 'BEAT_FLASH',     params: { intensity: 255, decay: 255 } },
    { t: 1000, cmd: 'SET_PATTERN',    params: { name: 'Fire' } },
    { t: 1000, cmd: 'SET_BRIGHTNESS', params: { value: 0 } },
  ],
}

const W = 8, H = 8

describe('showStateAt', () => {
  it('returns the latest state at or before the position', () => {
    expect(showStateAt(show, 200).pattern).toBe('Plasma')
    expect(showStateAt(show, 200).palette).toBe('ocean')
    expect(showStateAt(show, 1500).pattern).toBe('Fire')
    expect(showStateAt(show, 1500).brightness).toBe(0)
  })

  it('routes a SET_PARAM slot named speed or reactivity to that role channel', () => {
    // The sketch scales a `speed` slot like SET_SPEED; the preview does the
    // same by reading it as the speed channel, which the role mapping halves.
    const named: ShowFile = {
      ...show, params: ['speed', 'gain', 'reactivity'],
      events: [
        { t: 0, cmd: 'SET_PARAM', params: { index: 0, value: 2 } },
        { t: 0, cmd: 'SET_PARAM', params: { index: 1, value: 0.25 } },
        { t: 0, cmd: 'SET_PARAM', params: { index: 2, value: 0.75 } },
      ],
    }
    const st = showStateAt(named, 10)
    expect(st.speed).toBe(2)
    expect(st.energy).toBe(0.75)
    expect(st.params).toEqual({ gain: 0.25 })
  })
})

describe('beatFlashAt', () => {
  it('peaks at the flash and decays afterwards', () => {
    expect(beatFlashAt(show, 500)).toBeCloseTo(1, 2)
    const later = beatFlashAt(show, 900)
    expect(later).toBeGreaterThan(0)
    expect(later).toBeLessThan(1)
    expect(beatFlashAt(show, 200)).toBe(0)  // before any flash
  })
})

describe('sectionAt', () => {
  const sections = [
    { startMs: 0, endMs: 1000, type: 'intro' as const, energy: 0.2 },
    { startMs: 1000, endMs: 2000, type: 'verse' as const, energy: 0.5 },
  ]

  it('uses inclusive starts and exclusive ends', () => {
    expect(sectionAt(sections, 999)?.type).toBe('intro')
    expect(sectionAt(sections, 1000)?.type).toBe('verse')
    expect(sectionAt(sections, 2000)).toBeUndefined()
  })
})

describe('renderShowFrame', () => {
  it('renders a W×H frame that is lit while a pattern is active', () => {
    const frame = renderShowFrame(show, 200, W, H)
    expect(frame.length).toBe(H)
    expect(frame[0].length).toBe(W)
    const lit = frame.flat().filter((px) => px.r + px.g + px.b > 0).length
    expect(lit).toBeGreaterThan(0)
  })

  it('goes dark when brightness drops to 0', () => {
    const frame = renderShowFrame(show, 1200, W, H)
    const lit = frame.flat().filter((px) => px.r + px.g + px.b > 0).length
    expect(lit).toBe(0)
  })

  it('renders a collection (v2) show by evaluating the indexed group subgraph', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const groups = {
      g1: {
        nodes: [
          mk('inner', 'SolidColor', { r: 255, g: 0, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'ie', source: 'inner', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const collectionShow: ShowFile = {
      version: 2, songTitle: 'C', durationMs: 1000, bpm: 120,
      patternSet: ['g1'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
      ],
    }
    const frame = renderShowFrame(collectionShow, 0, 4, 4, groups)
    expect(frame.flat().some((px) => px.r > 100)).toBe(true)   // the group's red SolidColor

    // With no registry the group can't resolve, so it renders blank.
    const blankFrame = renderShowFrame(collectionShow, 0, 4, 4)
    expect(blankFrame.flat().every((px) => px.r + px.g + px.b === 0)).toBe(true)
  })

  it('keeps Formula nodes disabled in an untrusted collection preview', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const groups = {
      formulaGroup: {
        nodes: [
          mk('formula', 'FormulaPattern', { formula: '1', palette: 'rainbow' }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'ie', source: 'formula', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]
    const collectionShow: ShowFile = {
      version: 2, songTitle: 'Untrusted formula', durationMs: 1000, bpm: 120,
      patternSet: ['formulaGroup'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
      ],
    }

    const trusted = renderShowFrame(collectionShow, 0, 4, 4, groups, false, true)
    const untrusted = renderShowFrame(collectionShow, 0, 4, 4, groups, false, false)

    expect(trusted.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)
    expect(untrusted.flat().every((px) => px.r + px.g + px.b === 0)).toBe(true)
  })

  it('feeds section energy to the reactivity group-input role only when enabled', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    // A group whose white frame is dimmed by a BrightnessMod driven by the
    // `reactivity` GroupInput, so a lower energy → a darker frame (when enabled).
    const groups = {
      g1: {
        nodes: [
          mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('gi', 'GroupInput', { paramId: 'reactivity' }, [], [{ id: 'out', dataType: 'float' }]),
          mk('bm', 'BrightnessMod', {}, [{ id: 'frame', dataType: 'frame' }, { id: 'brightness', dataType: 'float' }], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [
          { id: 'e1', source: 'white', sourceHandle: 'frame', target: 'bm', targetHandle: 'frame' },
          { id: 'e2', source: 'gi', sourceHandle: 'out', target: 'bm', targetHandle: 'brightness' },
          { id: 'e3', source: 'bm', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' },
        ],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const show: ShowFile = {
      version: 2, songTitle: 'C', durationMs: 1000, bpm: 120, patternSet: ['g1'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 0, cmd: 'SET_ENERGY', params: { value: 0.2 } },
      ],
    }
    const sum = (f: ReturnType<typeof renderShowFrame>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    const modulated = renderShowFrame(show, 0, 4, 4, groups, true)   // energy 0.2 dims it
    const authored  = renderShowFrame(show, 0, 4, 4, groups, false)  // energy ignored → full
    expect(sum(modulated)).toBeLessThan(sum(authored))
  })

  it('feeds the normalised section speed to the speed group-input role only when enabled', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    // A group whose white frame is dimmed by a BrightnessMod driven by the
    // `speed` GroupInput, so a lower speed → a darker frame (when enabled).
    const groups = {
      g1: {
        nodes: [
          mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('gi', 'GroupInput', { paramId: 'speed' }, [], [{ id: 'out', dataType: 'float' }]),
          mk('bm', 'BrightnessMod', {}, [{ id: 'frame', dataType: 'frame' }, { id: 'brightness', dataType: 'float' }], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [
          { id: 'e1', source: 'white', sourceHandle: 'frame', target: 'bm', targetHandle: 'frame' },
          { id: 'e2', source: 'gi', sourceHandle: 'out', target: 'bm', targetHandle: 'brightness' },
          { id: 'e3', source: 'bm', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' },
        ],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const show: ShowFile = {
      version: 2, songTitle: 'C', durationMs: 1000, bpm: 120, patternSet: ['g1'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 0, cmd: 'SET_SPEED', params: { value: 0.4 } },   // 0.4 / 2 = 0.2 → dim
      ],
    }
    const sum = (f: ReturnType<typeof renderShowFrame>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    const modulated = renderShowFrame(show, 0, 4, 4, groups, true)   // speed role dims it
    const authored  = renderShowFrame(show, 0, 4, 4, groups, false)  // speed ignored → full
    expect(sum(modulated)).toBeLessThan(sum(authored))
  })

  it('feeds the section palette to the palette group-input role only when enabled', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    // A Noise pattern coloured by its `palette` input, driven by a palette
    // GroupInput. Role on → the show's palette (ocean); off → the node's own
    // authored palette (rainbow), so the frames differ.
    const groups = {
      g1: {
        nodes: [
          mk('noise', 'Noise', { noiseType: 'fbm', palette: 'rainbow' }, [{ id: 'paletteIn', dataType: 'palette' }], [{ id: 'frame', dataType: 'frame' }]),
          mk('gi', 'GroupInput', { paramId: 'palette' }, [], [{ id: 'out', dataType: 'palette' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [
          { id: 'e1', source: 'gi', sourceHandle: 'out', target: 'noise', targetHandle: 'paletteIn' },
          { id: 'e2', source: 'noise', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' },
        ],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const show: ShowFile = {
      version: 2, songTitle: 'C', durationMs: 1000, bpm: 120, patternSet: ['g1'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 0, cmd: 'SET_PALETTE', params: { name: 'ocean' } },
      ],
    }
    const sum = (f: ReturnType<typeof renderShowFrame>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    const modulated = renderShowFrame(show, 0, 8, 8, groups, true)   // ocean palette
    const authored  = renderShowFrame(show, 0, 8, 8, groups, false)  // rainbow (authored)
    expect(sum(modulated)).not.toBe(sum(authored))
  })

  it('feeds the song envelope to a group FFTAnalyzer (preview ↔ firmware parity)', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    // A white frame dimmed by a BrightnessMod driven by FFTAnalyzer.bass — so the
    // frame is only lit when the show's baked bass envelope is high at that time.
    const makeGroup = () => ({
      nodes: [
        mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
        mk('audio', 'GroupInput', { paramId: 'audio' }, [], [{ id: 'out', dataType: 'audio' }]),
        mk('fft', 'FFTAnalyzer', {}, [{ id: 'audio', dataType: 'audio' }], [{ id: 'bass', dataType: 'float' }, { id: 'mids', dataType: 'float' }, { id: 'treble', dataType: 'float' }]),
        mk('bm', 'BrightnessMod', {}, [{ id: 'frame', dataType: 'frame' }, { id: 'brightness', dataType: 'float' }], [{ id: 'frame', dataType: 'frame' }]),
        mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
      ],
      edges: [
        { id: 'e0', source: 'audio', sourceHandle: 'out', target: 'fft', targetHandle: 'audio' },
        { id: 'e1', source: 'white', sourceHandle: 'frame', target: 'bm', targetHandle: 'frame' },
        { id: 'e2', source: 'fft', sourceHandle: 'bass', target: 'bm', targetHandle: 'brightness' },
        { id: 'e3', source: 'bm', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' },
      ],
    })
    // Separate group ids so the two FFTAnalyzer instances don't share smoothing state.
    const groups = { loud: makeGroup(), quiet: makeGroup() } as unknown as Parameters<typeof renderShowFrame>[4]
    const showFor = (patternSet: string[], bass: number[]): ShowFile => ({
      version: 2, songTitle: 'A', durationMs: 1000, bpm: 120, patternSet,
      audio: {
        version: 3, rateHz: 10, bass, mids: [0], treble: [0], leftLevel: [0], rightLevel: [0], channelCount: 1,
        // FFTAnalyzer reads its bands from the equalizer bins, as on the device.
        spectrum: encodeSpectrumBytes(new Uint8Array(SPECTRUM_TRACK_BINS).fill(Math.round(bass[0] * 255))),
      },
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
      ],
    })
    const sum = (f: ReturnType<typeof renderShowFrame>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)
    const loud = renderShowFrame(showFor(['loud'], [1]), 0, 4, 4, groups)
    const quiet = renderShowFrame(showFor(['quiet'], [0]), 0, 4, 4, groups)
    expect(sum(loud)).toBeGreaterThan(sum(quiet)) // high bass → lit
    expect(sum(quiet)).toBe(0)                     // silent bass → dark
  })

  it('drives an undriven reactivity role from baked audio and binds no retired band names', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const makeGroup = (role: 'reactivity' | 'bass', dataType: 'float') => ({
      nodes: [
        mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
        mk('gi', 'GroupInput', { paramId: role }, [], [{ id: 'out', dataType }]),
        mk('bm', 'BrightnessMod', {}, [{ id: 'frame', dataType: 'frame' }, { id: 'brightness', dataType: 'float' }], [{ id: 'frame', dataType: 'frame' }]),
        mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
      ],
      edges: [
        { id: 'e1', source: 'white', sourceHandle: 'frame', target: 'bm', targetHandle: 'frame' },
        { id: 'e2', source: 'gi', sourceHandle: 'out', target: 'bm', targetHandle: 'brightness' },
        { id: 'e3', source: 'bm', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' },
      ],
    })
    const groups = { reactivity: makeGroup('reactivity', 'float'), bass: makeGroup('bass', 'float') } as unknown as Parameters<typeof renderShowFrame>[4]
    const showFor = (pattern: string, bass: number): ShowFile => ({
      version: 2, songTitle: 'Roles', durationMs: 1000, bpm: 120, patternSet: [pattern],
      audio: { version: 3, rateHz: 10, bass: [bass], mids: [0], treble: [0], leftLevel: [0], rightLevel: [0], channelCount: 1, spectrum: '' },
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
      ],
    })
    const sum = (f: ReturnType<typeof renderShowFrame>) => f.flat().reduce((a, px) => a + px.r + px.g + px.b, 0)

    expect(sum(renderShowFrame(showFor('reactivity', 1), 0, 4, 4, groups))).toBeGreaterThan(0)
    expect(sum(renderShowFrame(showFor('reactivity', 0), 0, 4, 4, groups))).toBe(0)
    // A retired band name is an ordinary unbound input: the audio does not move it.
    expect(sum(renderShowFrame(showFor('bass', 1), 0, 4, 4, groups)))
      .toBe(sum(renderShowFrame(showFor('bass', 0), 0, 4, 4, groups)))
  })

  it('crossfades between patterns during a TRANSITION instead of hard-cutting', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const groups = {
      red: {
        nodes: [
          mk('r', 'SolidColor', { r: 255, g: 0, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('goR', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'eR', source: 'r', sourceHandle: 'frame', target: 'goR', targetHandle: 'frame' }],
      },
      green: {
        nodes: [
          mk('g', 'SolidColor', { r: 0, g: 255, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('goG', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'eG', source: 'g', sourceHandle: 'frame', target: 'goG', targetHandle: 'frame' }],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const xfade: ShowFile = {
      version: 2, songTitle: 'X', durationMs: 3000, bpm: 120, patternSet: ['red', 'green'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 1000, cmd: 'TRANSITION', params: { type: 'crossfade', duration: 1 } },   // 1s crossfade
        { t: 1000, cmd: 'SET_PATTERN', params: { index: 1 } },
      ],
    }
    const before = renderShowFrame(xfade, 500, 4, 4, groups)[0][0]   // pure red
    const mid = renderShowFrame(xfade, 1500, 4, 4, groups)[0][0]     // mid-crossfade
    const after = renderShowFrame(xfade, 2500, 4, 4, groups)[0][0]   // pure green
    expect(before.r).toBeGreaterThan(200); expect(before.g).toBeLessThan(50)
    expect(after.g).toBeGreaterThan(200); expect(after.r).toBeLessThan(50)
    // The midpoint is a genuine blend — both channels meaningfully lit, which a
    // hard cut could never produce.
    expect(mid.r).toBeGreaterThan(40)
    expect(mid.g).toBeGreaterThan(40)
  })

  // Rendering a pattern twice in one frame steps its state twice. The player
  // renders a transition's incoming side from its live SET_PATTERN, so the
  // preview does too, and a pattern on both sides renders once.
  it('renders a transition with one pattern on both sides once', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const solid = (id: string, r: number, g: number) => ({
      nodes: [
        mk(`${id}-c`, 'SolidColor', { r, g, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
        mk(`${id}-o`, 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
      ],
      edges: [{ id: `${id}-e`, source: `${id}-c`, sourceHandle: 'frame', target: `${id}-o`, targetHandle: 'frame' }],
    })
    const groups = { red: solid('red', 255, 0), green: solid('green', 0, 255) } as unknown as Parameters<typeof renderShowFrame>[4]
    const rendersAt = (events: ShowFile['events'], timeMs: number, patternSet?: string[]) => {
      vi.mocked(evaluateGraph).mockClear()
      renderShowFrame({ version: patternSet ? 2 : 1, songTitle: 'S', durationMs: 4000, bpm: 120, patternSet, events }, timeMs, 4, 4, groups)
      return vi.mocked(evaluateGraph).mock.calls.map((call) => (call[0][0] as { id: string }).id)
    }

    const into = (index: number): ShowFile['events'] => [
      { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
      { t: 1000, cmd: 'TRANSITION', params: { type: 'crossfade', duration: 1 } },
      { t: 1000, cmd: 'SET_PATTERN', params: { index } },
    ]
    expect(rendersAt(into(0), 1500, ['red', 'green'])).toHaveLength(1)
    expect(rendersAt(into(1), 1500, ['red', 'green'])).toHaveLength(2)

    // A change inside the transition blends from that moment, as on the device.
    const late: ShowFile['events'] = [...into(0), { t: 1200, cmd: 'SET_PATTERN', params: { index: 1 } }]
    expect(rendersAt(late, 1100, ['red', 'green'])).toHaveLength(1)
    expect(rendersAt(late, 1500, ['red', 'green'])).toHaveLength(2)

    // Built-ins are patterns by name, each with its own state: Fire and
    // Fire2012 share a node type but are two patterns, as the player compiles them.
    const named = (from: string, to: string): ShowFile['events'] => [
      { t: 0, cmd: 'SET_PATTERN', params: { name: from } },
      { t: 1000, cmd: 'TRANSITION', params: { type: 'crossfade', duration: 1 } },
      { t: 1000, cmd: 'SET_PATTERN', params: { name: to } },
    ]
    expect(rendersAt(named('Plasma', 'Plasma'), 1500)).toEqual(['__show_Plasma'])
    expect(rendersAt(named('Fire', 'Fire2012'), 1500)).toEqual(['__show_Fire', '__show_Fire2012'])
  })

  // A section boundary sets its palette, speed and energy at the transition's
  // own instant. The outgoing pattern keeps the values it had and the incoming
  // one takes the live ones, as the player's CMD_TRANSITION copies keep them.
  it('renders the outgoing side with the settings it had before the transition', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const solid = (id: string) => ({
      nodes: [
        mk(`${id}-c`, 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
        mk(`${id}-o`, 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
      ],
      edges: [{ id: `${id}-e`, source: `${id}-c`, sourceHandle: 'frame', target: `${id}-o`, targetHandle: 'frame' }],
    })
    const groups = { a: solid('a'), b: solid('b') } as unknown as Parameters<typeof renderShowFrame>[4]
    const callsAt = (show: ShowFile, timeMs: number) => {
      vi.mocked(evaluateGraph).mockClear()
      renderShowFrame(show, timeMs, 4, 4, groups, true)
      return vi.mocked(evaluateGraph).mock.calls
    }
    const section = (t: number, pattern: ShowEvent['params'], palette: string, speed: number, energy: number): ShowFile['events'] => [
      { t, cmd: 'SET_PATTERN', params: pattern },
      { t, cmd: 'SET_PALETTE', params: { name: palette } },
      { t, cmd: 'SET_SPEED', params: { value: speed } },
      { t, cmd: 'SET_ENERGY', params: { value: energy } },
    ]
    const boundary = (from: ShowEvent['params'], to: ShowEvent['params']): ShowFile['events'] => [
      ...section(0, from, 'ocean', 0.5, 0.2),
      { t: 1000, cmd: 'TRANSITION', params: { type: 'crossfade', duration: 1 } },
      ...section(1000, to, 'lava', 1.5, 0.9),
      // A change inside the transition reaches the incoming side alone.
      { t: 1200, cmd: 'SET_PALETTE', params: { name: 'forest' } },
    ]

    // A built-in takes the palette and the raw speed on its node.
    const builtin = callsAt({ version: 1, songTitle: 'S', durationMs: 4000, bpm: 120, events: boundary({ name: 'Plasma' }, { name: 'Spiral' }) }, 1500)
      .map(([nodes]) => {
        const pattern = nodes[0] as unknown as { id: string; data: { properties: { palette: string; speed: number } } }
        return [pattern.id, pattern.data.properties.palette, pattern.data.properties.speed]
      })
    expect(builtin).toEqual([['__show_Plasma', 'ocean', 0.5], ['__show_Spiral', 'forest', 1.5]])

    // A collection pattern takes them on its role inputs (evaluateGraph's
    // bound group inputs), the speed normalised to 0–1.
    const collection = callsAt({ version: 2, songTitle: 'C', durationMs: 4000, bpm: 120, patternSet: ['a', 'b'], events: boundary({ index: 0 }, { index: 1 }) }, 1500)
      .map((call) => call[8])
    expect(collection).toEqual([
      { reactivity: 0.2, speed: 0.25, palette: 'ocean' },
      { reactivity: 0.9, speed: 0.75, palette: 'forest' },
    ])
  })

  it('overlays colored sparks from a PARTICLE_BURST, then clears after its lifetime', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    // An all-black base so any lit pixel must be a spark.
    const groups = {
      blk: {
        nodes: [
          mk('s', 'SolidColor', { r: 0, g: 0, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'e', source: 's', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    const burstShow: ShowFile = {
      version: 2, songTitle: 'P', durationMs: 3000, bpm: 120, patternSet: ['blk'],
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 100, cmd: 'PARTICLE_BURST', params: { intensity: 255, hue: 120 } },
      ],
    }
    const duringBurst = renderShowFrame(burstShow, 140, 16, 16, groups)   // shortly after the burst
    expect(duringBurst.flat().some((px) => px.r + px.g + px.b > 0)).toBe(true)
    const afterLife = renderShowFrame(burstShow, 1000, 16, 16, groups)     // past the spark lifetime
    expect(afterLife.flat().every((px) => px.r + px.g + px.b === 0)).toBe(true)
  })

  it('renders every particle style with lit sparks mid-life', () => {
    const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
      ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
    const groups = {
      blk: {
        nodes: [
          mk('s', 'SolidColor', { r: 0, g: 0, b: 0 }, [], [{ id: 'frame', dataType: 'frame' }]),
          mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
        ],
        edges: [{ id: 'e', source: 's', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
      },
    } as unknown as Parameters<typeof renderShowFrame>[4]

    for (let style = 0; style < PARTICLE_STYLES.length; style++) {
      const show: ShowFile = {
        version: 2, songTitle: 'P', durationMs: 2000, bpm: 120, patternSet: ['blk'],
        events: [
          { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
          { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
          { t: 0, cmd: 'PARTICLE_BURST', params: { intensity: 255, hue: 40, style } },
        ],
      }
      const lit = renderShowFrame(show, 200, 16, 16, groups).flat().filter((px) => px.r + px.g + px.b > 0).length
      expect(lit, `style ${style} should light sparks`).toBeGreaterThan(0)
    }
  })

  it('scales a beat flash through global brightness like FastLED', () => {
    const dimShow: ShowFile = {
      ...show,
      events: [
        { t: 0, cmd: 'SET_PATTERN', params: { name: 'SolidColor' } },
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 64 } },
        { t: 0, cmd: 'BEAT_FLASH', params: { intensity: 255, decay: 255 } },
      ],
    }
    const px = renderShowFrame(dimShow, 0, 1, 1)[0][0]
    expect(px).toEqual({ r: 64, g: 64, b: 64 })
  })
})

// A collection show takes the music as the Music Player does: the patterns
// that listen go to black in silence, and their clock follows the loudness.
describe('renderShowFrame with a listening collection', () => {
  const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
    ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
  const white = (listening: boolean) => ({
    nodes: [
      mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
      ...(listening ? [mk('audio', 'GroupInput', { paramId: 'audio' }, [], [{ id: 'out', dataType: 'audio' }])] : []),
      mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
    ],
    edges: [{ id: 'e', source: 'white', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
  })
  const groups = { listens: white(true), plain: white(false) } as unknown as Parameters<typeof renderShowFrame>[4]
  /** A 10 Hz envelope with every band and both meters at `levels`. */
  const musicShow = (levels: number[], events: ShowEvent[], patternSet = ['listens', 'plain']): ShowFile => ({
    version: 2, songTitle: 'M', durationMs: levels.length * 100, bpm: 120, patternSet,
    audio: {
      version: 3, rateHz: 10, bass: levels, mids: levels, treble: levels, leftLevel: levels, rightLevel: levels, channelCount: 2,
      spectrum: encodeSpectrumBytes(new Uint8Array(SPECTRUM_TRACK_BINS * levels.length)),
    },
    events: [{ t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } }, ...events],
  })
  const red = (frame: ReturnType<typeof renderShowFrame>) => frame[0][0].r

  it('holds a listening pattern at black in silence and leaves the others lit', () => {
    resetShowMusicState()
    const silent = musicShow(new Array<number>(20).fill(0), [
      { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
      { t: 1000, cmd: 'SET_PATTERN', params: { index: 1 } },
    ])
    expect(red(renderShowFrame(silent, 0, 2, 2, groups))).toBe(0)
    expect(red(renderShowFrame(silent, 500, 2, 2, groups))).toBe(0)
    expect(red(renderShowFrame(silent, 1500, 2, 2, groups))).toBe(255)
  })

  it('fades out as the song goes quiet and back as it returns, at any frame rate', () => {
    // One second loud, two silent, one loud.
    const levels = [...new Array<number>(10).fill(1), ...new Array<number>(20).fill(0), ...new Array<number>(10).fill(1)]
    const song = musicShow(levels, [{ t: 0, cmd: 'SET_PATTERN', params: { index: 0 } }])
    const play = (fps: number) => {
      resetShowMusicState()
      const at: Record<number, number> = {}
      for (let i = 0; i <= 4 * fps; i++) {
        const ms = Math.round((i / fps) * 1000)
        at[ms] = red(renderShowFrame(song, ms, 2, 2, groups))
      }
      return at
    }
    const smooth = play(60)
    expect(smooth[0]).toBe(255)
    // The release is slow: a short pause dims, it does not cut.
    expect(smooth[1200]).toBeGreaterThan(100)
    expect(smooth[1200]).toBeLessThan(255)
    expect(smooth[2800]).toBeLessThan(5)
    expect(smooth[3500]).toBeGreaterThan(250)
    const coarse = play(20)
    for (const ms of [1200, 2000, 2800, 3500]) expect(Math.abs(coarse[ms] - smooth[ms])).toBeLessThan(12)
  })

  it('runs the listening collection on the motion clock and the rest on song time', () => {
    const ticks = (patternSet: string[]) => {
      resetShowMusicState()
      const quiet = musicShow(new Array<number>(30).fill(0), [{ t: 0, cmd: 'SET_PATTERN', params: { index: 0 } }], patternSet)
      vi.mocked(evaluateGraph).mockClear()
      for (let i = 0; i <= 120; i++) renderShowFrame(quiet, (i / 60) * 1000, 2, 2, groups)
      return Number(vi.mocked(evaluateGraph).mock.calls.at(-1)?.[2])
    }
    // Two seconds of song: 120 ticks on song time, 0.4x of that in silence.
    expect(ticks(['plain'])).toBeCloseTo(120, 3)
    expect(ticks(['listens'])).toBeCloseTo(120 * MOTION_QUIET, 3)
  })
})
