import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SongAnalysisCore } from '../../types/showFile'
import type { AnalyzeRequest } from '../songAnalyzer.worker'

// Hoisted, so the analyzer re-imported by each test (for a clean worker) gets
// the same mocks.
const { decodeToMono, analyzeSongSamples } = vi.hoisted(() => ({ decodeToMono: vi.fn(), analyzeSongSamples: vi.fn() }))
vi.mock('../songAnalysisCommon', () => ({ decodeToMono }))
vi.mock('../fastledSongAnalysis', () => ({ analyzeSongSamples }))

const core = { title: 'song', durationMs: 1000 } as unknown as SongAnalysisCore
const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' })

/** What the page's worker does with each request, set per test. */
let behaviour: (worker: FakeWorker, req: AnalyzeRequest) => void = () => {}
let created: FakeWorker[] = []
let constructorThrows = false

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminated = false
  posted: { req: AnalyzeRequest; transfer: Transferable[] }[] = []
  constructor() {
    if (constructorThrows) throw new Error('workers are blocked')
    created.push(this)
  }
  postMessage(req: AnalyzeRequest, transfer: Transferable[]) {
    // A transfer detaches the sender's buffer, as the browser does.
    const moved = structuredClone(req, { transfer })
    this.posted.push({ req: moved, transfer })
    queueMicrotask(() => behaviour(this, moved))
  }
  answer(data: unknown) { this.onmessage?.({ data } as MessageEvent) }
  terminate() { this.terminated = true }
}

function decoded() {
  return { mono: new Float32Array([0.1, 0.2, 0.3]), sampleRate: 44100, durationMs: 1000, channelLevels: [], channelCount: 1 as const }
}

async function freshAnalyzer() {
  vi.resetModules()
  return import('../songAnalyzer')
}

beforeEach(() => {
  created = []
  constructorThrows = false
  behaviour = () => {}
  vi.stubGlobal('Worker', FakeWorker)
  decodeToMono.mockReset().mockImplementation(async () => decoded())
  analyzeSongSamples.mockReset().mockReturnValue(core)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('analyzeSong', () => {
  it('transfers the decoded samples to the worker instead of copying them', async () => {
    const { analyzeSong } = await freshAnalyzer()
    let sent: Float32Array | null = null
    decodeToMono.mockImplementation(async () => {
      const d = decoded()
      sent = d.mono
      return d
    })
    behaviour = (w, req) => w.answer({ id: req.id, ok: true, analysis: core })
    await expect(analyzeSong(file)).resolves.toMatchObject({ title: 'song', channelCount: 1 })
    expect(created[0].posted[0].transfer).toEqual([sent!.buffer])
    expect(sent!.byteLength).toBe(0)
    expect(Array.from(created[0].posted[0].req.mono)).toEqual(Array.from(decoded().mono))
  })

  /*
   * The analysis is deterministic: running it again on the main thread froze
   * the page on the way to the same error.
   */
  it('reports an error the analysis returned without rerunning it on the main thread', async () => {
    const { analyzeSong } = await freshAnalyzer()
    behaviour = (w, req) => w.answer({ id: req.id, ok: false, error: 'no beats in this file' })
    await expect(analyzeSong(file)).rejects.toThrow('no beats in this file')
    expect(analyzeSongSamples).not.toHaveBeenCalled()
  })

  it('analyses on the main thread when no worker can be created', async () => {
    const { analyzeSong } = await freshAnalyzer()
    constructorThrows = true
    await expect(analyzeSong(file)).resolves.toMatchObject({ title: 'song' })
    expect(analyzeSongSamples).toHaveBeenCalledTimes(1)
    expect(decodeToMono).toHaveBeenCalledTimes(1)
  })

  it('decodes again and analyses on the main thread when the worker dies before answering', async () => {
    const { analyzeSong } = await freshAnalyzer()
    behaviour = (w) => w.onerror?.({ message: 'worker crashed' } as ErrorEvent)
    await expect(analyzeSong(file)).resolves.toMatchObject({ title: 'song' })
    expect(decodeToMono).toHaveBeenCalledTimes(2)
    const samples = analyzeSongSamples.mock.calls[0][0]
    expect(Array.from(samples)).toEqual(Array.from(decoded().mono))
    expect(created[0].terminated).toBe(true)
  })

  it('cancels a request and stops the worker it was running in', async () => {
    const { analyzeSong } = await freshAnalyzer()
    const controller = new AbortController()
    const run = analyzeSong(file, undefined, controller.signal)
    await vi.waitFor(() => expect(created[0]?.posted).toHaveLength(1))
    controller.abort()
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(created[0].terminated).toBe(true)
    expect(analyzeSongSamples).not.toHaveBeenCalled()

    // The next song gets a fresh worker.
    behaviour = (w, req) => w.answer({ id: req.id, ok: true, analysis: core })
    await expect(analyzeSong(file)).resolves.toMatchObject({ title: 'song' })
    expect(created).toHaveLength(2)
  })

  it('does not start a song whose analysis is already cancelled', async () => {
    const { analyzeSong } = await freshAnalyzer()
    const controller = new AbortController()
    controller.abort()
    await expect(analyzeSong(file, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(decodeToMono).not.toHaveBeenCalled()
  })
})
