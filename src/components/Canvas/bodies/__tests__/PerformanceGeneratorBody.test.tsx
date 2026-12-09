import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import PerformanceGeneratorBody from '../PerformanceGeneratorBody'
import { useMusicStore, type MusicEntry } from '../../../../state/player/musicStore'
import { waitForMusicLibraryRestore } from '../../../../state/player/musicLibraryPersistence'
import { useShowPlayback } from '../../../../state/player/showPlayback'
import { usePlayerTransport } from '../../../../state/player/playerTransport'
import { useGraphStore } from '../../../../state/graphStore'
import type { ShowFile } from '../../../../types/showFile'
import { renderShowFrame } from '../../../../state/player/showPreview'
import { usePerformanceBakeStore } from '../../../../state/player/performanceBakeStore'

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

})
