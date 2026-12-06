import { afterEach, describe, expect, it, vi } from 'vitest'
import { PreviewWorkerClient } from '../previewWorkerClient'
import type { PreviewWorkerResponse } from '../previewWorker'

/*
 * A node that threw in the worker dropped the answer and logged once, so the
 * preview froze on its last frame with nothing on screen to say why. The
 * client now keeps the failure until a pass succeeds, for the preview to show.
 */

class FakeWorker {
  static last: FakeWorker | null = null
  onmessage: ((event: MessageEvent<PreviewWorkerResponse>) => void) | null = null
  onerror: (() => void) | null = null
  onmessageerror: (() => void) | null = null
  constructor() { FakeWorker.last = this }
  postMessage(): void {}
  terminate(): void {}
  answer(response: Partial<PreviewWorkerResponse>): void {
    this.onmessage?.({ data: { terminal: null, routed: [], sawBeat: false, outputs: null, liveOutputs: [], playerCommands: [], ...response } } as unknown as MessageEvent<PreviewWorkerResponse>)
  }
}

describe('preview worker client', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps a pass failure until a pass succeeds', () => {
    vi.stubGlobal('Worker', FakeWorker)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const client = PreviewWorkerClient.create()!
    const worker = FakeWorker.last!
    expect(client.error).toBeNull()
    worker.answer({ error: 'boom in Fire', fatal: false })
    expect(client.error).toBe('boom in Fire')
    expect(client.take()).toBeNull()
    expect(client.failed).toBe(false)
    worker.answer({})
    expect(client.error).toBeNull()
    expect(client.take()).not.toBeNull()
  })
})
