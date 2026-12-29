import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import PerformanceGeneratorBody from '../PerformanceGeneratorBody'
import { useMusicStore, type MusicEntry } from '../../../../state/player/musicStore'
import { waitForMusicLibraryRestore } from '../../../../state/player/musicLibraryPersistence'
import { useShowPlayback } from '../../../../state/player/showPlayback'
import { usePlayerTransport } from '../../../../state/player/playerTransport'
import { useGraphStore } from '../../../../state/graphStore'
import type { ShowFile } from '../../../../types/showFile'
import { renderShowFrame } from '../../../../state/player/showPreview'
import { usePerformanceBakeStore } from '../../../../state/player/performanceBakeStore'
import { useDecoderAudioStore } from '../../../../state/audio/decoderAudioStore'

// The device's entry policies come from the code generator; showEntryPolicies'
// own test holds that. Here only the wiring is under test.
vi.mock('../../../../state/player/showEntryPolicies', () => ({ showEntryPolicies: vi.fn(() => ['resume']) }))
vi.mock('../../../../state/player/showPreview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../state/player/showPreview')>()
  return { ...actual, renderShowFrame: vi.fn(() => [[{ r: 0, g: 0, b: 0 }]]) }
})

const show: ShowFile = {
  version: 1,
  songTitle: 'Song',
  durationMs: 4000,
  bpm: 120,
  events: [{ t: 0, cmd: 'SET_PATTERN', params: { name: 'SolidColor' } }],
}

const entry: MusicEntry = {
  id: 'track-1',
  file: new File([new Uint8Array([0])], 'song.mp3', { type: 'audio/mpeg' }),
  analysis: null,
  show,
  status: 'done',
}

/*
 * The body draws no show itself: the generator's Show wire carries it to the
 * LED output. The body used to carry a "Show in main LED preview" switch and,
 * with it off, a canvas of its own; a show could then play in the node while
 * the LED output it names stayed black.
 */
describe('PerformanceGeneratorBody', () => {
  beforeEach(async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:song', revokeObjectURL: () => undefined }))
    useGraphStore.getState().loadGraph([], [])
    await waitForMusicLibraryRestore()
    useMusicStore.setState({ entries: [entry] })
  })
  afterEach(() => {
    cleanup()
    useMusicStore.setState({ entries: [] })
    vi.unstubAllGlobals()
  })

  it('hands the selected show to the main LED preview, with no switch and no canvas of its own', async () => {
    const { container, unmount } = render(<PerformanceGeneratorBody nodeId="perf" />)

    expect(await screen.findByRole('button', { name: /song\.mp3/ })).toBeTruthy()
    expect(useShowPlayback.getState()).toMatchObject({ nodeId: 'perf', show, posMs: 0, playing: false })
    // Its transport is the player under that preview.
    expect(usePlayerTransport.getState().transport?.nodeId).toBe('perf')

    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    expect(container.querySelector('canvas')).toBeNull()
    expect(screen.queryByText(/main LED preview/i)).toBeNull()
    expect(screen.queryByText(/under the LED preview/i)).toBeNull()

    unmount()
    expect(useShowPlayback.getState()).toMatchObject({ nodeId: null, show: null })
  })

  /*
   * On the board an SD show's Audio Decoder is the song decoded from the card,
   * so a Stereo VU Meter on the decoder follows it. In the preview the decoder
   * listens to this body's element while the show owns the player.
   */
  it('hands its audio element to the decoder when the Audio node listens to it', async () => {
    const attach = vi.spyOn(useDecoderAudioStore.getState(), 'attachPlayer').mockImplementation(() => undefined)
    const detach = vi.spyOn(useDecoderAudioStore.getState(), 'detachPlayer').mockImplementation(() => undefined)
    const audioNode = (sourceId: string) => ({
      id: 'audio', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Audio', nodeType: 'Audio', category: 'input', properties: { sourceId }, inputs: [], outputs: [] },
    }) as never
    // Loading a graph clears the library, so the songs go back after it.
    useGraphStore.getState().loadGraph([audioNode('kind:microphone')], [])
    await waitForMusicLibraryRestore()
    useMusicStore.setState({ entries: [entry] })
    const { container, unmount } = render(<PerformanceGeneratorBody nodeId="perf" />)
    await screen.findByRole('button', { name: /song\.mp3/ })
    expect(attach).not.toHaveBeenCalled()

    useGraphStore.getState().updateNodeProperty('audio', 'sourceId', 'kind:decoder')
    const audio = container.querySelector('audio')
    expect(audio).toBeTruthy()
    await waitFor(() => expect(attach).toHaveBeenCalledWith(audio))
    unmount()
    expect(detach).toHaveBeenCalledWith(audio)
    attach.mockRestore()
    detach.mockRestore()
  })

  /*
   * The live LED preview keeps drawing while a bake renders the song in
   * chunks. A bake sharing its render state moved the live entry clocks and
   * stepped the live patterns, and both played every pattern as Restart.
   */
  it('publishes the device entry policies and bakes in a render context of its own', async () => {
    vi.mocked(renderShowFrame).mockClear()
    render(<PerformanceGeneratorBody nodeId="perf" />)
    await screen.findByRole('button', { name: /song\.mp3/ })
    expect(useShowPlayback.getState().entry).toEqual(['resume'])

    fireEvent.click(screen.getByRole('button', { name: 'Bake' }))
    await waitFor(() => expect(usePerformanceBakeStore.getState().byNode.perf?.status).toBe('baked'))
    const calls = vi.mocked(renderShowFrame).mock.calls
    expect(calls.length).toBeGreaterThan(1)
    const context = calls[0][8]
    expect(context).toBeDefined()
    for (const call of calls) {
      expect(call[7]).toEqual(['resume'])
      expect(call[8]).toBe(context)
    }
    usePerformanceBakeStore.getState().clearBake('perf')
  })

  // A new source URL makes the audio element reload and lose its place.
  it('keeps the loaded song when an edit changes only the show', async () => {
    let made = 0
    URL.createObjectURL = () => `blob:song-${++made}`
    const { container } = render(<PerformanceGeneratorBody nodeId="perf" />)
    await screen.findByRole('button', { name: /song\.mp3/ })
    const before = container.querySelector('audio')!.getAttribute('src')
    act(() => useMusicStore.getState().updateShow('track-1', {
      ...show, events: [...show.events, { t: 1000, cmd: 'SET_PALETTE', params: { name: 'fire' } }],
    }))
    expect(useMusicStore.getState().entries[0].show!.events).toHaveLength(2)
    expect(container.querySelector('audio')!.getAttribute('src')).toBe(before)
  })

  it('keeps following the audio after a seek back while playing', async () => {
    let frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const frame = () => act(() => { const run = frames; frames = []; run.forEach((callback) => callback(0)) })
    const { container } = render(<PerformanceGeneratorBody nodeId="perf" />)
    await screen.findByRole('button', { name: /song\.mp3/ })
    let now = 0
    Object.defineProperty(container.querySelector('audio')!, 'currentTime', { configurable: true, get: () => now, set: (value: number) => { now = value } })
    await act(async () => { usePlayerTransport.getState().transport!.toggle() })
    now = 3; frame()
    expect(usePlayerTransport.getState().posMs).toBe(3000)
    act(() => { usePlayerTransport.getState().transport!.seek(500) })
    now = 1; frame(); frame()
    expect(usePlayerTransport.getState().posMs).toBe(1000)
    vi.restoreAllMocks()
  })
})
