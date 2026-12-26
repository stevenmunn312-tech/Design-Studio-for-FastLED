import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { evalCodeAsync, disposeCodeSandbox, getCodeError, codeSandboxComputeMs, codeSandboxesBusy, settleCodeSandboxes } from '../codeSandboxRuntime'
import type { RunRequest } from '../codeSandbox.worker'

// jsdom has no real Worker implementation, so codeSandboxRuntime's message
// protocol / timeout / respawn logic is exercised here against a fake Worker
// that the test controls directly (grabbing the constructed instance to fire
// a simulated response, or letting a timeout elapse with no response at all).
// `Worker` is looked up as a global at call time (inside evalCodeAsync), so
// stubbing it in beforeEach — before any test body runs — is sufficient; no
// module re-import is needed.

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  posted: RunRequest[] = []
  terminated = false
  constructor() {
    FakeWorker.instances.push(this)
  }
  postMessage(msg: RunRequest) { this.posted.push(msg) }
  terminate() { this.terminated = true }
}

/** What the real worker posts once its script has loaded. */
function ready(worker: FakeWorker) {
  worker.onmessage?.({ data: { ready: true } } as MessageEvent)
}

function respond(worker: FakeWorker, postedIndex: number, pixels: Uint8ClampedArray, error: string | null = null, computeMs = 0) {
  const id = worker.posted[postedIndex].id
  worker.onmessage?.({ data: { id, pixels, error, computeMs } } as MessageEvent)
}

describe('codeSandboxRuntime', () => {
  beforeEach(() => {
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('evalCodeAsync returns a blank frame before any worker response arrives', () => {
    const frame = evalCodeAsync('k-blank', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(FakeWorker.instances.length).toBe(1)
    expect(FakeWorker.instances[0].posted.length).toBe(1)
  })

  it('settleCodeSandboxes waits for every run under a prefix and ignores other prefixes', async () => {
    evalCodeAsync('settle/a', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    evalCodeAsync('other/b', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    const [first, second] = FakeWorker.instances
    expect(codeSandboxesBusy('settle/')).toBe(true)
    let settled = false
    const waiting = settleCodeSandboxes('settle/').then(() => { settled = true })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(settled).toBe(false)
    respond(first, 0, new Uint8ClampedArray(12))
    await waiting
    expect(settled).toBe(true)
    expect(codeSandboxesBusy('settle/')).toBe(false)
    expect(codeSandboxesBusy('other/')).toBe(true)
    respond(second, 0, new Uint8ClampedArray(12))
    disposeCodeSandbox('settle/a')
    disposeCodeSandbox('other/b')
  })

  it('reflects the worker response on the next call (decoupled cadence)', () => {
    evalCodeAsync('k-resp', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    const pixels = new Uint8ClampedArray(2 * 2 * 3)
    pixels[0] = 200; pixels[1] = 100; pixels[2] = 50
    respond(worker, 0, pixels)

    const frame = evalCodeAsync('k-resp', '', 'leds[0] = CRGB::Red;', null, 1 / 60, 2, 2)
    expect(frame[0][0]).toEqual({ r: 200, g: 100, b: 50 })
  })

  it('keeps one request in flight: later calls queue (newest wins) and post on reply', () => {
    evalCodeAsync('k-queue', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    evalCodeAsync('k-queue', '', 'leds[0] = CRGB::Red;', null, 1 / 60, 2, 2)
    evalCodeAsync('k-queue', '', 'leds[0] = CRGB::Red;', null, 2 / 60, 2, 2)
    const worker = FakeWorker.instances[0]
    expect(worker.posted.length).toBe(1) // calls 2 and 3 coalesced, nothing extra queued in the worker

    const pixels = new Uint8ClampedArray(2 * 2 * 3)
    pixels[0] = 9
    respond(worker, 0, pixels)
    // A run slower than one frame still lands: the reply is for the request
    // actually in flight, however many frames elapsed meanwhile.
    expect(evalCodeAsync('k-queue', '', 'leds[0] = CRGB::Red;', null, 3 / 60, 2, 2)[0][0]).toEqual({ r: 9, g: 0, b: 0 })
    // The reply posted the newest queued call (t = 2/60), not the superseded one.
    expect(worker.posted.length).toBe(2)
    expect(worker.posted[1].t).toBeCloseTo(2 / 60)
    expect(worker.posted[1].id).not.toBe(worker.posted[0].id)
  })

  it('ignores a response whose id is not the in-flight request', () => {
    evalCodeAsync('k-stale', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    const stalePixels = new Uint8ClampedArray(2 * 2 * 3)
    stalePixels[0] = 9
    worker.onmessage?.({ data: { id: 999, pixels: stalePixels, error: null } } as MessageEvent)

    const frame = evalCodeAsync('k-stale', '', 'leds[0] = CRGB::Red;', null, 1 / 60, 2, 2)
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(worker.posted.length).toBe(1) // still waiting on request 0, nothing new posted
  })

  it('times out a runaway run even while the preview keeps calling every frame', () => {
    vi.useFakeTimers()
    evalCodeAsync('k-runaway', '', 'while(true){}', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    ready(worker)
    for (let frame = 1; frame <= 12; frame++) {
      vi.advanceTimersByTime(16)
      evalCodeAsync('k-runaway', '', 'while(true){}', null, frame / 60, 2, 2)
    }
    expect(worker.terminated).toBe(true) // ~192 ms with no reply: killed despite the per-frame calls
    expect(worker.posted.length).toBe(1) // the hung worker was never fed more requests
    expect(getCodeError('k-runaway')).toMatch(/timed out/i)
  })

  it('surfaces a worker error via getCodeError, clearing it on the next clean response', () => {
    evalCodeAsync('k-err', '', 'someUndefinedFn();', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    respond(worker, 0, new Uint8ClampedArray(2 * 2 * 3), 'someUndefinedFn is not defined')
    expect(getCodeError('k-err')).toBe('someUndefinedFn is not defined')

    evalCodeAsync('k-err', '', 'leds[0] = CRGB::Red;', null, 1 / 60, 2, 2)
    respond(worker, 1, new Uint8ClampedArray(2 * 2 * 3))
    expect(getCodeError('k-err')).toBeNull()
  })

  it('kills and respawns a worker that does not respond within the timeout budget', () => {
    vi.useFakeTimers()
    evalCodeAsync('k-timeout', '', 'while(true){}', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    ready(worker)
    expect(worker.terminated).toBe(false)

    vi.advanceTimersByTime(150) // past the ~100ms run budget, no response ever sent

    expect(worker.terminated).toBe(true)
    expect(getCodeError('k-timeout')).toMatch(/timed out/i)

    // Next call respawns a fresh worker instance.
    evalCodeAsync('k-timeout', '', 'while(true){}', null, 1 / 60, 2, 2)
    expect(FakeWorker.instances.length).toBe(2)
    expect(FakeWorker.instances[1]).not.toBe(worker)
  })

  // Worker creation and script loading used to spend the run's 100 ms, so a
  // slow computer restarted the worker for ever and drew nothing.
  it('does not count start-up against the run limit', () => {
    vi.useFakeTimers()
    evalCodeAsync('k-slow-start', '', 'while(true){}', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    vi.advanceTimersByTime(3000)
    expect(worker.terminated).toBe(false)
    expect(getCodeError('k-slow-start')).toBeNull()

    ready(worker)
    vi.advanceTimersByTime(90)
    expect(worker.terminated).toBe(false)
    vi.advanceTimersByTime(20)
    expect(worker.terminated).toBe(true)
    expect(getCodeError('k-slow-start')).toMatch(/timed out/i)
  })

  it('replaces a worker that never starts', () => {
    vi.useFakeTimers()
    evalCodeAsync('k-no-start', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    vi.advanceTimersByTime(20_000)
    expect(FakeWorker.instances[0].terminated).toBe(true)
    expect(getCodeError('k-no-start')).toMatch(/did not start/i)
  })

  it('a response arriving just before the timeout cancels it (no spurious respawn)', () => {
    vi.useFakeTimers()
    evalCodeAsync('k-late', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    ready(worker)
    vi.advanceTimersByTime(50)
    respond(worker, 0, new Uint8ClampedArray(2 * 2 * 3))
    vi.advanceTimersByTime(100) // past the original budget, but the timeout was cleared on response

    expect(worker.terminated).toBe(false)
    expect(getCodeError('k-late')).toBeNull()
  })

  it('disposeCodeSandbox terminates the worker and clears its error state', () => {
    evalCodeAsync('k-dispose', '', 'someUndefinedFn();', null, 0, 2, 2)
    const worker = FakeWorker.instances[0]
    respond(worker, 0, new Uint8ClampedArray(2 * 2 * 3), 'boom')
    expect(getCodeError('k-dispose')).toBe('boom')

    disposeCodeSandbox('k-dispose')
    expect(worker.terminated).toBe(true)
    expect(getCodeError('k-dispose')).toBeNull()
  })

  // The render weight counts the time the code ran, not the round trip, so
  // the runtime keeps each worker's own measurement, summed by prefix.
  it('sums the compute time each worker reports, by prefix, until disposed', () => {
    evalCodeAsync('compute/a', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    evalCodeAsync('compute/b', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    evalCodeAsync('elsewhere/c', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    const [a, b, c] = FakeWorker.instances
    respond(a, 0, new Uint8ClampedArray(12), null, 1.5)
    respond(b, 0, new Uint8ClampedArray(12), null, 2)
    respond(c, 0, new Uint8ClampedArray(12), null, 40)
    expect(codeSandboxComputeMs('compute/')).toBeCloseTo(3.5)
    evalCodeAsync('compute/a', '', 'leds[0] = CRGB::Red;', null, 1, 2, 2)
    respond(a, 1, new Uint8ClampedArray(12), null, 0.5)
    expect(codeSandboxComputeMs('compute/')).toBeCloseTo(4)
    // A stale answer is not this run's work.
    a.onmessage?.({ data: { id: 999, pixels: new Uint8ClampedArray(12), error: null, computeMs: 9 } } as MessageEvent)
    expect(codeSandboxComputeMs('compute/')).toBeCloseTo(4)
    disposeCodeSandbox('compute/a')
    disposeCodeSandbox('compute/b')
    disposeCodeSandbox('elsewhere/c')
    expect(codeSandboxComputeMs('compute/')).toBe(0)
    expect(codeSandboxComputeMs('elsewhere/')).toBe(0)
  })

  it('fails closed (blank frame + error) when Worker cannot be constructed, never falling back to unsandboxed eval', () => {
    vi.stubGlobal('Worker', class {
      constructor() { throw new Error('Worker is not defined in this environment') }
    })
    const frame = evalCodeAsync('k-nosupport', '', 'leds[0] = CRGB::Red;', null, 0, 2, 2)
    expect(frame[0][0]).toEqual({ r: 0, g: 0, b: 0 })
    expect(getCodeError('k-nosupport')).toMatch(/unavailable/i)
  })
})
