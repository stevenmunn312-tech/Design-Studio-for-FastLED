// ── Song analyzer (main-thread client) ────────────────────────────────────────
// Decodes a file to mono PCM here (decodeAudioData is main-thread only), hands
// the samples to `songAnalyzer.worker.ts` and awaits the finished analysis. One
// worker is created on first use and reused; requests are matched to responses
// by id.
//
// The samples are transferred, not copied, so the page never holds the song
// twice. The analysis runs here instead only when there is no worker to run it:
// one cannot be created, or it dies before answering (a crash, a module that
// failed to load), and then the file is decoded again. An error the analysis
// itself reported is final: it is deterministic, and running it again on the
// UI thread would only freeze the page on the way to the same failure.
//
// An AbortSignal cancels a request. The worker is stopped when nothing else is
// waiting on it, and the next request starts a fresh one.

import type { SongAnalysis, SongAnalysisCore } from '../types/showFile'
import { decodeToMono } from './songAnalysisCommon'
import { VU_RMS_REFERENCE } from './stereoLevels'
import { analyzeSongSamples } from './fastledSongAnalysis'
import type { AnalyzeRequest, AnalyzeResponse } from './songAnalyzer.worker'
import { recordPerfTask } from '../dev/perfMonitor'

const SAMPLE_RATE = 44100

/** The worker could not run the request: not created, or gone before it answered. */
class WorkerUnavailableError extends Error {}

/** A failure the analysis itself reported. */
export class SongAnalysisError extends Error {}

function abortError(): DOMException {
  return new DOMException('Song analysis cancelled', 'AbortError')
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (a: SongAnalysisCore) => void; reject: (e: Error) => void }>()

function stopWorker(): void {
  worker?.terminate()
  worker = null
}

/** The worker died: everything waiting on it is told so, and may run here. */
function failAll(reason: string): void {
  const waiting = [...pending.values()]
  pending.clear()
  stopWorker()
  for (const p of waiting) p.reject(new WorkerUnavailableError(reason))
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./songAnalyzer.worker.ts', import.meta.url), { type: 'module', name: 'song-analyzer' })
  w.onmessage = (e: MessageEvent<AnalyzeResponse>) => {
    const msg = e.data
    const p = pending.get(msg.id)
    if (!p) return
    pending.delete(msg.id)
    if (msg.ok) p.resolve(msg.analysis)
    else p.reject(new SongAnalysisError(msg.error))
  }
  w.onerror = (e) => failAll(e.message || 'song analyzer worker error')
  w.onmessageerror = () => failAll('song analyzer worker message error')
  worker = w
  return w
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => failAll('song analyzer reloaded'))
}

/** Analyse in the worker. `mono` is transferred: it is empty here afterwards. */
function analyzeViaWorker(
  mono: Float32Array, sampleRate: number, durationMs: number, title: string, signal?: AbortSignal,
): Promise<SongAnalysisCore> {
  let w: Worker
  try {
    w = getWorker()
  } catch (err) {
    return Promise.reject(new WorkerUnavailableError(String(err)))
  }
  const id = nextId++
  return new Promise<SongAnalysisCore>((resolve, reject) => {
    const onAbort = () => {
      if (!pending.delete(id)) return
      // Nothing else is waiting on it: stop the analysis rather than let it run on.
      if (pending.size === 0) stopWorker()
      reject(abortError())
    }
    const settle = <T>(fn: (value: T) => void) => (value: T) => {
      signal?.removeEventListener('abort', onAbort)
      fn(value)
    }
    pending.set(id, { resolve: settle(resolve), reject: settle(reject) })
    signal?.addEventListener('abort', onAbort, { once: true })
    const req: AnalyzeRequest = { id, mono, sampleRate, durationMs, title }
    try {
      w.postMessage(req, [mono.buffer])
    } catch (err) {
      // A failed post transfers nothing, so the samples are still here.
      pending.delete(id)
      signal?.removeEventListener('abort', onAbort)
      reject(new WorkerUnavailableError(String(err)))
    }
  })
}

export async function analyzeSong(
  file: File, onProgress?: (p: number) => void, signal?: AbortSignal,
): Promise<SongAnalysis> {
  signal?.throwIfAborted()
  const decodeStart = performance.now()
  const { mono, sampleRate, durationMs, channelLevels, channelCount } = await decodeToMono(file, SAMPLE_RATE)
  recordPerfTask('musicDecode', performance.now() - decodeStart)
  signal?.throwIfAborted()
  // Decoding is the only stage measured from here; the worker reports once.
  onProgress?.(0.3)
  const title = file.name.replace(/\.[^/.]+$/, '')
  const analyzeStart = performance.now()
  let analysis: SongAnalysisCore
  let mode: 'worker' | 'main-thread' = 'worker'
  try {
    analysis = await analyzeViaWorker(mono, sampleRate, durationMs, title, signal)
  } catch (err) {
    if (!(err instanceof WorkerUnavailableError)) throw err
    console.warn('Song analyzer worker unavailable; analysing on the main thread.', err)
    signal?.throwIfAborted()
    mode = 'main-thread'
    // Samples handed to a worker that then died are gone: decode them again.
    const samples = mono.byteLength > 0 ? mono : (await decodeToMono(file, SAMPLE_RATE)).mono
    signal?.throwIfAborted()
    analysis = analyzeSongSamples(samples, sampleRate, durationMs, title)
  }
  recordPerfTask('musicAnalyze', performance.now() - analyzeStart, { mode })
  return { ...analysis, channelLevels, channelLevelReference: VU_RMS_REFERENCE, channelCount }
}
