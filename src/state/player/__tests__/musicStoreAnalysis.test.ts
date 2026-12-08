import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SongAnalysis } from '../../../types/showFile'

vi.mock('../../../audio/songAnalyzer', () => ({ analyzeSong: vi.fn() }))

import { analyzeSong } from '../../../audio/songAnalyzer'
import { useMusicStore, type MusicEntry } from '../musicStore'
import { useGraphStore, ROOT_GRAPH_ID, type StudioNode } from '../../graphStore'
import { saveMusicFile, waitForMusicLibraryRestore } from '../musicLibraryPersistence'

const analysis: SongAnalysis = {
  title: 'Test Song',
  durationMs: 8000,
  beats: { timestamps: [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000], bpm: 120, confidence: 0.9 },
  energy: [],
  sections: [
    { startMs: 0, endMs: 4000, type: 'verse', energy: 0.5 },
    { startMs: 4000, endMs: 8000, type: 'drop', energy: 0.9 },
  ],
  mood: { energy: 0.7, valence: 0.6, key: 'C major' },
  spectrum: { rateHz: 50, data: '' },
  channelLevels: [],
  channelCount: 1,
}

const generator = (properties: Record<string, unknown>): StudioNode => ({
  id: 'gen', type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'Performance Generator', nodeType: 'PerformanceGenerator', category: 'show', properties },
}) as unknown as StudioNode

const pending = (id: string): MusicEntry => ({
  id, file: new File(['x'], `${id}.mp3`, { type: 'audio/mpeg' }), analysis: null, show: null, status: 'pending',
})

const palettes = (entry: MusicEntry | undefined) =>
  new Set(entry?.show?.events.filter((e) => e.cmd === 'SET_PALETTE').map((e) => e.params.name))

const FIXED = { paletteMode: 'fixed', fixedPalette: 'forest' }

beforeEach(async () => {
  await waitForMusicLibraryRestore()
  useMusicStore.setState({ entries: [] })
  useGraphStore.setState({
    nodes: [], edges: [], selectedNodeId: null, clipboard: null,
    activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    graphData: {},
  })
  vi.mocked(analyzeSong).mockReset()
  vi.mocked(analyzeSong).mockResolvedValue(analysis)
})

afterEach(() => useMusicStore.getState().clearAll())

/*
 * Songs a reload finds unanalysed are queued by the restore with no options.
 * They were generated with the defaults, whatever the Performance Generator
 * said, until its knobs next moved.
 */
describe('musicStore generation options', () => {
  it('generates a show with the Performance Generator\'s options when the queue is given none', async () => {
    useGraphStore.setState({ nodes: [generator(FIXED)] as unknown as ReturnType<typeof useGraphStore.getState>['nodes'] })
    useMusicStore.setState({ entries: [pending('song')] })
    await useMusicStore.getState().analyzeAll()
    expect(palettes(useMusicStore.getState().entries[0])).toEqual(new Set(['forest']))
  })

  it('falls back to the caller\'s options in a project with no generator', async () => {
    useMusicStore.setState({ entries: [pending('song')] })
    await useMusicStore.getState().analyzeAll()
    expect(palettes(useMusicStore.getState().entries[0])).not.toEqual(new Set(['forest']))
    useMusicStore.setState({ entries: [pending('again')] })
    await useMusicStore.getState().analyzeAll({ paletteMode: 'fixed', fixedPalette: 'forest' })
    expect(palettes(useMusicStore.getState().entries[0])).toEqual(new Set(['forest']))
  })

  it('reads the generator on the root graph while a pattern group is open', async () => {
    useGraphStore.setState({
      activeGraphId: 'group-1',
      graphData: { [ROOT_GRAPH_ID]: { nodes: [generator(FIXED)], edges: [] } } as unknown as ReturnType<typeof useGraphStore.getState>['graphData'],
    })
    useMusicStore.setState({ entries: [pending('song')] })
    await useMusicStore.getState().analyzeAll()
    expect(palettes(useMusicStore.getState().entries[0])).toEqual(new Set(['forest']))
  })

  it('analyses a song a reload queued with the generator\'s options', async () => {
    const file = new File(['saved audio'], 'reload.mp3', { type: 'audio/mpeg', lastModified: 1 })
    await saveMusicFile('reload-song', file)
    useGraphStore.getState().loadGraph([generator(FIXED)], [], {
      musicLibrary: [{
        id: 'reload-song', name: file.name, type: file.type, size: file.size, lastModified: file.lastModified,
        analysis: null, show: null, status: 'pending',
      }],
    })
    await vi.waitFor(() => expect(useMusicStore.getState().entries[0]?.status).toBe('done'))
    expect(palettes(useMusicStore.getState().entries[0])).toEqual(new Set(['forest']))
  })
})

/*
 * Removing a song or clearing the library while its analysis runs used to let
 * the work run on to the end for a result nobody would see.
 */
describe('musicStore analysis cancellation', () => {
  function blockedAnalysis() {
    const signals: AbortSignal[] = []
    vi.mocked(analyzeSong).mockImplementation((_file, _progress, signal) => new Promise((_resolve, reject) => {
      signals.push(signal!)
      signal!.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')))
    }))
    return signals
  }

  it('stops the analysis of a song that is removed, and goes on to the next', async () => {
    const signals = blockedAnalysis()
    useMusicStore.setState({ entries: [pending('first'), pending('second')] })
    const run = useMusicStore.getState().analyzeAll()
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    useMusicStore.getState().removeEntry('second')
    expect(signals[0].aborted).toBe(false)
    vi.mocked(analyzeSong).mockResolvedValue(analysis)
    useMusicStore.setState((s) => ({ entries: [...s.entries, pending('third')] }))
    useMusicStore.getState().removeEntry('first')
    expect(signals[0].aborted).toBe(true)
    await run
    const entries = useMusicStore.getState().entries
    expect(entries.map((e) => [e.id, e.status, e.error])).toEqual([['third', 'done', undefined]])
  })

  it('stops the analysis in flight when the library is cleared', async () => {
    const signals = blockedAnalysis()
    useMusicStore.setState({ entries: [pending('song')] })
    const run = useMusicStore.getState().analyzeAll()
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    useMusicStore.getState().clearAll()
    expect(signals[0].aborted).toBe(true)
    await run
    expect(useMusicStore.getState().entries).toEqual([])
  })
})
