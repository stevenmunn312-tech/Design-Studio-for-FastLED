import { afterEach, describe, expect, it, vi } from 'vitest'
import { PreviewWorkerClient } from '../previewWorkerClient'
import type { PreviewWorkerRequest, PreviewWorkerResponse } from '../previewWorker'
import type { PreviewWorkerFrame } from '../previewWorkerClient'
import { NO_DEVICE_ENTRY_RESETS } from '../../../state/player/deviceEntryResets'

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
  posted: PreviewWorkerRequest[] = []
  constructor() { FakeWorker.last = this }
  postMessage(request: PreviewWorkerRequest): void { this.posted.push(request) }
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

  // The worker cannot work out which patterns the firmware restarts, so the
  // answer rides in the request: once, and again whenever it changes.
  it('sends the device entry answer with a request when it changes', () => {
    vi.stubGlobal('Worker', FakeWorker)
    const client = PreviewWorkerClient.create()!
    const worker = FakeWorker.last!
    const frame = (deviceEntryResets: PreviewWorkerFrame['deviceEntryResets']): PreviewWorkerFrame => ({
      nodes: [], edges: [], groups: {}, groupIds: [], trusted: true, tick: 1, elapsedTick: 1, gridW: 4, gridH: 4,
      fullPass: false, selectedRouteId: '', streamOutputId: undefined, live: {}, openGroupAudioKind: null, deviceEntryResets,
    })
    const answer = { show: { plasma: false } }
    client.post(frame(NO_DEVICE_ENTRY_RESETS))
    expect(worker.posted[0].deviceEntryResets).toBe(NO_DEVICE_ENTRY_RESETS)
    worker.answer({})
    client.post(frame(NO_DEVICE_ENTRY_RESETS))
    expect(worker.posted[1]).not.toHaveProperty('deviceEntryResets')
    worker.answer({})
    client.post(frame(answer))
    expect(worker.posted[2].deviceEntryResets).toEqual(answer)
  })
})
