// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import {
  BUILT_IN_PATTERN_CATEGORIES,
  reconcilePatternsFromDisk,
  usePatternLibrary,
} from '../patternLibrary'
import {
  AUDIO_REACTIVE_CATEGORY_ID,
  AUDIO_BUNDLED_PATTERNS,
  BUNDLED_PATTERNS,
  STANDARD_CATEGORY_ID,
  STANDARD_BUNDLED_PATTERNS,
} from '../bundledPatterns'
import { captureWindows } from '../patternRating'
import type { Frame } from '../../palettes/ledColor'
import { useGraphStore, ROOT_GRAPH_ID } from '../../graphStore'
import { isPropertyEnabled } from '../../nodeLibrary'
import type { StudioNode, StudioEdge } from '../../graphStore'

function node(id: string, nodeType: string): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'pattern', properties: {}, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

function resetGraph() {
  useGraphStore.setState({
    nodes: [], edges: [], selectedNodeId: null, clipboard: null,
    activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {},
  })
}

describe('patternLibrary', () => {
  beforeEach(() => {
    localStorage.clear()
    usePatternLibrary.setState({ patterns: [], categories: [...BUILT_IN_PATTERN_CATEGORIES] })
    resetGraph()
  })

  it('saves, renames, deletes and persists to localStorage', () => {
    const lib = usePatternLibrary.getState()
    lib.savePattern({
      name: 'Glow',
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('sc', 'SolidColor')], edges: [] as StudioEdge[] },
    })
    const saved = usePatternLibrary.getState().patterns
    expect(saved).toHaveLength(1)
    expect(saved[0].name).toBe('Glow')
    expect(JSON.parse(localStorage.getItem('design-studio-for-fastled.pattern-library.v1')!)).toHaveLength(1)

    const id = saved[0].id
    usePatternLibrary.getState().renamePattern(id, 'Glow 2')
    expect(usePatternLibrary.getState().patterns[0].name).toBe('Glow 2')

    usePatternLibrary.getState().deletePattern(id)
    expect(usePatternLibrary.getState().patterns).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem('design-studio-for-fastled.pattern-library.v1')!)).toHaveLength(0)
  })

  it('can replace an existing pattern with the same name', () => {
    const lib = usePatternLibrary.getState()
    lib.savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('red', 'SolidColor')], edges: [] as StudioEdge[] },
    })
    const original = usePatternLibrary.getState().patterns[0]

    lib.savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('blue', 'Plasma')], edges: [] as StudioEdge[] },
    }, { replaceByName: true })

    const saved = usePatternLibrary.getState().patterns
    expect(saved).toHaveLength(1)
    expect(saved[0].id).toBe(original.id)
    expect(saved[0].subgraph.nodes.map((n) => n.id)).toEqual(['blue'])
  })

  it('replaces only the newest of two patterns that share the name', () => {
    const lib = usePatternLibrary.getState()
    const entry = (name: string, id: string, type: string) => ({
      name, inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' as const }],
      subgraph: { nodes: [node(id, type)], edges: [] as StudioEdge[] },
    })
    lib.putPattern({ ...entry('Fire', 'red', 'SolidColor'), id: 'pat-old', createdAt: 1 })
    lib.putPattern({ ...entry('fire', 'green', 'Noise'), id: 'pat-new', createdAt: 2 })
    lib.savePattern(entry('Fire', 'blue', 'Plasma'), { replaceByName: true })
    expect(usePatternLibrary.getState().patterns.map((p) => [p.id, p.subgraph.nodes[0].id]))
      .toEqual([['pat-old', 'red'], ['pat-new', 'blue']])
  })

  it('keeps author tags and shelf when an edited pattern replaces its library copy', () => {
    const lib = usePatternLibrary.getState()
    lib.savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('red', 'SolidColor')], edges: [] as StudioEdge[] },
    })
    const original = usePatternLibrary.getState().patterns[0]
    usePatternLibrary.getState().tagPattern(original.id, ['string', 'ring'])
    usePatternLibrary.getState().movePattern(original.id, STANDARD_CATEGORY_ID)

    // The authoring loop is tweak-then-resave; curation must survive it.
    lib.savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('blue', 'Plasma')], edges: [] as StudioEdge[] },
    }, { replaceByName: true })

    const saved = usePatternLibrary.getState().patterns[0]
    expect(saved.subgraph.nodes.map((n) => n.id)).toEqual(['blue'])
    expect(saved.bestOn).toEqual(['string', 'ring'])
    expect(saved.categoryId).toBe(STANDARD_CATEGORY_ID)
  })

  it('stores an empty tag selection as absent, and refuses to tag bundled patterns', () => {
    const lib = usePatternLibrary.getState()
    lib.savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('red', 'SolidColor')], edges: [] as StudioEdge[] },
    })
    const id = usePatternLibrary.getState().patterns[0].id

    usePatternLibrary.getState().tagPattern(id, ['matrix'])
    expect(usePatternLibrary.getState().patterns[0].bestOn).toEqual(['matrix'])
    // "Works anywhere" is one state, so clearing the last tag must land on the
    // same encoding a pattern saved before tags existed already has.
    usePatternLibrary.getState().tagPattern(id, [])
    expect(usePatternLibrary.getState().patterns[0].bestOn).toBeUndefined()

    // Bundled tags are curated in bundledPatterns.ts and dropped by `persist`,
    // so accepting an edit here would only lose it at the next reload.
    const bundled = BUNDLED_PATTERNS[0]
    usePatternLibrary.setState({ patterns: [...usePatternLibrary.getState().patterns, bundled] })
    usePatternLibrary.getState().tagPattern(bundled.id, ['ring'])
    expect(usePatternLibrary.getState().patterns.find((entry) => entry.id === bundled.id)?.bestOn)
      .toEqual(bundled.bestOn)
  })

  it('instantiatePattern drops a Group node and registers its subgraph', () => {
    const saved = {
      id: 'pat-1', name: 'Blue', createdAt: 0,
      inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('sc', 'SolidColor'), node('out', 'GroupOutput')], edges: [] as StudioEdge[] },
    }
    useGraphStore.getState().instantiatePattern(saved, { x: 100, y: 50 })
    const s = useGraphStore.getState()
    const group = s.nodes.find((n) => n.data.nodeType === 'Group')!
    expect(group).toBeTruthy()
    expect(group.position).toEqual({ x: 100, y: 50 })
    const groupId = group.data.properties.groupId as string
    expect(s.graphData[groupId].nodes.map((n) => n.id)).toEqual(['sc', 'out'])
    // Cloned, not aliased to the saved object.
    expect(s.graphData[groupId].nodes).not.toBe(saved.subgraph.nodes)
  })

  it('dedupes repeated puts of the same saved pattern', () => {
    const pattern = {
      id: 'pat-import',
      name: 'Glow',
      createdAt: 123,
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('sc', 'SolidColor')], edges: [] as StudioEdge[] },
    }

    usePatternLibrary.getState().putPattern(pattern)
    usePatternLibrary.getState().putPattern(pattern)

    const saved = usePatternLibrary.getState().patterns
    expect(saved).toHaveLength(1)
    expect(saved[0].id).toBe('pat-import')
  })

  it('treats a pattern missing from the disk snapshot as deleted', () => {
    const diskPattern = {
      id: 'pat-disk', name: 'On disk', createdAt: 1,
      inputs: [], outputs: [], subgraph: { nodes: [], edges: [] },
    }
    const staleBrowserPattern = {
      id: 'pat-stale', name: 'Deleted in folder', createdAt: 2,
      inputs: [], outputs: [], subgraph: { nodes: [], edges: [] },
    }

    expect(reconcilePatternsFromDisk([diskPattern], [diskPattern, staleBrowserPattern]))
      .toEqual([diskPattern])
  })

  it('retains only explicitly pending local writes and honours delete tombstones', () => {
    const diskPattern = {
      id: 'pat-disk', name: 'Delete pending', createdAt: 1,
      inputs: [], outputs: [], subgraph: { nodes: [], edges: [] },
    }
    const pendingPattern = {
      id: 'pat-pending', name: 'Offline save', createdAt: 2,
      inputs: [], outputs: [], subgraph: { nodes: [], edges: [] },
    }

    expect(reconcilePatternsFromDisk(
      [diskPattern],
      [diskPattern, pendingPattern],
      [pendingPattern.id],
      [diskPattern.id],
    )).toEqual([pendingPattern])
  })

  it('ships immutable bundled patterns for both built-in shelves', async () => {
    expect(STANDARD_BUNDLED_PATTERNS).toHaveLength(80)
    expect(AUDIO_BUNDLED_PATTERNS).toHaveLength(133)
    expect(BUNDLED_PATTERNS).toHaveLength(213)
    expect(STANDARD_BUNDLED_PATTERNS.every((pattern) => (
      pattern.bundled && pattern.categoryId === STANDARD_CATEGORY_ID
    ))).toBe(true)
    expect(AUDIO_BUNDLED_PATTERNS.every((pattern) => (
      pattern.bundled && pattern.categoryId === AUDIO_REACTIVE_CATEGORY_ID
    ))).toBe(true)
    const shelfThree = [
      'Juggle After Dark', 'Confetti Cannonade', 'Firefly Congregation',
      'Spectra Mosaic Night', 'Midrange Bloom Cathedral', 'Boid Thunder Flock',
      'Radial Kick Halo', 'Pacifica Whitecap Storm', 'Heartline Tracer',
      'Plasma Beat Lattice',
    ]
    expect(AUDIO_BUNDLED_PATTERNS.slice(40, 50).map((pattern) => pattern.name)).toEqual(shelfThree)
    // Appended after every shelf, so no earlier pattern's positional id moves.
    expect(STANDARD_BUNDLED_PATTERNS.slice(20, 22).map((pattern) => [pattern.id, pattern.name])).toEqual([
      ['bundled-standard-21', 'Breathing Rosette'], ['bundled-standard-22', 'Liquid Mirage'],
    ])
    // The website's featured patterns keep their module's order after the
    // twenty string recipes, then Opaline Sunset.
    expect(STANDARD_BUNDLED_PATTERNS.slice(42, 53).map((pattern) => [pattern.id, pattern.name])).toEqual([
      ['bundled-standard-43', 'Stillwater Halo'], ['bundled-standard-44', 'Roseglass Quietude'],
      ['bundled-standard-45', 'Mosslight Cloister'], ['bundled-standard-46', 'Paper Lantern Drift'],
      ['bundled-standard-47', 'Moonpool Aviary'], ['bundled-standard-48', 'Quiet Filigree'],
      ['bundled-standard-49', 'Tiled Aurora Silk'], ['bundled-standard-50', 'Echo Basin'],
      ['bundled-standard-51', 'Veil of Petals'], ['bundled-standard-52', 'Pearl Tissue'],
      ['bundled-standard-53', 'Opaline Sunset'],
    ])
    // DemoReel100's six, in the sketch's order, then the scenic patterns.
    expect(STANDARD_BUNDLED_PATTERNS.slice(53, 59).map((pattern) => [pattern.id, pattern.name])).toEqual([
      ['bundled-standard-54', 'DemoReel Rainbow'], ['bundled-standard-55', 'DemoReel Rainbow Glitter'],
      ['bundled-standard-56', 'DemoReel Confetti'], ['bundled-standard-57', 'DemoReel Sinelon'],
      ['bundled-standard-58', 'DemoReel Juggle'], ['bundled-standard-59', 'DemoReel BPM'],
    ])
    expect(STANDARD_BUNDLED_PATTERNS[59]).toMatchObject({ id: 'bundled-standard-60', name: 'Pastel Cumulus' })
    expect(STANDARD_BUNDLED_PATTERNS[79]).toMatchObject({ id: 'bundled-standard-80', name: 'Koi Beneath the Willow' })
    expect(AUDIO_BUNDLED_PATTERNS.slice(50, 51).map((pattern) => [pattern.id, pattern.name])).toEqual([
      ['bundled-audio-51', 'Truchet Beat Maze'],
    ])
    for (const pattern of AUDIO_BUNDLED_PATTERNS.slice(40, 51)) {
      expect(pattern.inputs).toEqual([{ id: 'param0', label: 'Audio', dataType: 'audio' }])
      expect(pattern.subgraph.nodes.some((node) => node.data.nodeType === 'GroupInput')).toBe(true)
    }
    expect(BUILT_IN_PATTERN_CATEGORIES.map((category) => category.id)).toEqual([
      STANDARD_CATEGORY_ID,
      AUDIO_REACTIVE_CATEGORY_ID,
    ])

    usePatternLibrary.setState({ patterns: [...BUNDLED_PATTERNS] })
    const bundled = BUNDLED_PATTERNS[0]
    usePatternLibrary.getState().renamePattern(bundled.id, 'Changed')
    expect(await usePatternLibrary.getState().deletePattern(bundled.id)).toBe(false)
    expect(usePatternLibrary.getState().patterns[0].name).toBe(bundled.name)
  })

  it('lights the third audio shelf under a pulse so a silent graph cannot ship', async () => {
    // `captureWindows` yields Frame[][] - windows of frames, each Frame being
    // RGB[][] - so the loop below is four deep. The annotation said three,
    // which made `row` an RGB and its iteration a type error.
    const maxBrightness = (frames: Frame[][]) => {
      let max = 0
      for (const window of frames) for (const frame of window) for (const row of frame) for (const px of row) {
        max = Math.max(max, Math.max(px.r, px.g, px.b) / 255)
      }
      return max
    }
    for (const pattern of AUDIO_BUNDLED_PATTERNS.slice(40, 51)) {
      const windows = await captureWindows(pattern, 16, 16, {}, true, 'pulse', 1)
      expect(maxBrightness(windows), pattern.name).toBeGreaterThan(0.12)
    }
  })

  it('lights the pattern-node expansion starters, the maze under a pulse', async () => {
    const maxBrightness = (frames: Frame[][]) => {
      let max = 0
      for (const window of frames) for (const frame of window) for (const row of frame) for (const px of row) {
        max = Math.max(max, Math.max(px.r, px.g, px.b) / 255)
      }
      return max
    }
    for (const pattern of [...STANDARD_BUNDLED_PATTERNS.slice(20, 22), ...AUDIO_BUNDLED_PATTERNS.slice(50, 51)]) {
      const windows = await captureWindows(pattern, 16, 16, {}, true, 'pulse', 1)
      expect(maxBrightness(windows), pattern.name).toBeGreaterThan(0.12)
    }
  })

  it('keeps the original audio shelves on their settled response baseline', () => {
    // Promoted user graphs retain their authored settings. Release candidates
    // use independent envelope and energy-response tests, including brief accents.
    for (const pattern of AUDIO_BUNDLED_PATTERNS.slice(0, 72)) {
      for (const node of pattern.subgraph.nodes) {
        // The shared energy stage (dyn* nodes) is tuned in energyDynamics.ts
        // for a tight loudness response, not this shelf baseline.
        if (node.id.startsWith('dyn')) continue
        const type = String(node.data.nodeType)
        const props = node.data.properties as Record<string, unknown>
        const label = `${pattern.name} / ${type}`

        if (type === 'FFTAnalyzer') {
          expect(Number(props.smoothing), label).toBeGreaterThanOrEqual(0.72)
        } else if (type === 'SpectrumVisualizer') {
          // Three Band (the old Spectrum Bars) does not read smoothing at all.
          if (isPropertyEnabled(type, 'smoothing', props)) {
            expect(Number(props.smoothing), label).toBeGreaterThanOrEqual(0.7)
          }
        } else if (type === 'Smooth') {
          // A follower that drives a pulse (a band into Bass Rings, Audio
          // Flow, Audio Cascade...) rises in 0.08 s and settles over 0.25 s:
          // the shelf's 0.38 s symmetric follower flattened the bass pulse on
          // real music to a tenth of what the node reads unsmoothed. Hue,
          // speed and structure keep the slow symmetric follower.
          const fall = Number(props.fall ?? 0)
          if (fall > 0) {
            expect(Number(props.response), label).toBeGreaterThanOrEqual(0.08)
            expect(fall, label).toBeGreaterThanOrEqual(0.25)
          } else {
            expect(Number(props.response), label).toBeGreaterThanOrEqual(0.35)
          }
        } else if (type === 'PercussionDetect') {
          expect(Number(props.decay), label).toBeGreaterThanOrEqual(0.72)
        } else if (type === 'BeatFlash') {
          expect(Number(props.attack), label).toBeGreaterThanOrEqual(0.08)
          expect(Number(props.decay), label).toBeGreaterThanOrEqual(0.88)
        }
      }
    }
  })

  it('creates custom shelves, files patterns by drag target, and safely unfiles on removal', () => {
    usePatternLibrary.getState().savePattern({
      name: 'Glow',
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [node('sc', 'SolidColor')], edges: [] },
    })
    const patternId = usePatternLibrary.getState().patterns[0].id
    const categoryId = usePatternLibrary.getState().createCategory('Festival')
    expect(categoryId).toBeTruthy()

    usePatternLibrary.getState().movePattern(patternId, categoryId)
    expect(usePatternLibrary.getState().patterns[0].categoryId).toBe(categoryId)

    usePatternLibrary.getState().deleteCategory(categoryId!)
    expect(usePatternLibrary.getState().categories.some((category) => category.id === categoryId)).toBe(false)
    expect(usePatternLibrary.getState().patterns[0].categoryId).toBeUndefined()
  })

  it('addToCollection absorbs a Group node and removes it from the canvas', () => {
    useGraphStore.setState({
      nodes: [
        { ...node('coll', 'PatternCollection'), data: { ...node('coll', 'PatternCollection').data, properties: { patternIds: [] } } },
        { ...node('g', 'Group'), data: { ...node('g', 'Group').data, properties: { groupId: 'group-1' } } },
        node('up', 'SolidColor'),
      ],
      edges: [
        { id: 'e1', source: 'up', target: 'g', sourceHandle: 'out', targetHandle: 'in' } as unknown as StudioEdge,
      ],
      graphs: { root: { id: 'root', name: 'Main' }, 'group-1': { id: 'group-1', name: 'Glow' } },
      graphData: { 'group-1': { nodes: [node('x', 'SolidColor')], edges: [] } },
    })

    useGraphStore.getState().addToCollection('coll', 'g')
    const s = useGraphStore.getState()
    expect(s.nodes.find((n) => n.id === 'g')).toBeUndefined()      // group left the canvas
    expect(s.edges).toHaveLength(0)                                 // its edges went too
    const coll = s.nodes.find((n) => n.id === 'coll')!
    expect(coll.data.properties.patternIds).toEqual(['group-1'])
    expect(s.graphData['group-1']).toBeTruthy()                     // subgraph retained

    useGraphStore.getState().removeFromCollection('coll', 'group-1')
    const s2 = useGraphStore.getState()
    expect((s2.nodes.find((n) => n.id === 'coll')!.data.properties.patternIds)).toEqual([])
    expect(s2.graphData['group-1']).toBeUndefined()                 // subgraph dropped
  })
})

describe('isSavedPatternEntry', () => {
  it('accepts a saved pattern and rejects malformed entries', async () => {
    const { isSavedPatternEntry } = await import('../patternLibrary')
    const good = {
      id: 'p1', name: 'Good', createdAt: 1, inputs: [], outputs: [{ id: 'out', label: 'Out', dataType: 'frame' }],
      subgraph: { nodes: [], edges: [] },
    }
    expect(isSavedPatternEntry(good)).toBe(true)
    expect(isSavedPatternEntry(null)).toBe(false)
    expect(isSavedPatternEntry({ ...good, name: undefined })).toBe(false)
    expect(isSavedPatternEntry({ ...good, subgraph: { nodes: [] } })).toBe(false)
    expect(isSavedPatternEntry({ ...good, outputs: [{ id: 'out' }] })).toBe(false)
  })

  it('keeps the rest of the library when one stored entry is malformed', async () => {
    const { vi } = await import('vitest')
    const good = {
      id: 'p1', name: 'Good', createdAt: 1, inputs: [], outputs: [],
      subgraph: { nodes: [], edges: [] },
    }
    localStorage.setItem('design-studio-for-fastled.pattern-library.v1', JSON.stringify([good, { id: 'bad' }]))
    vi.resetModules()
    const { usePatternLibrary: reloaded } = await import('../patternLibrary')
    expect(reloaded.getState().patterns.map((pattern) => pattern.id)).toContain('p1')
  })
})
