import { afterEach, describe, expect, it, vi } from 'vitest'
import { getArtnetStatus, startArtnetListener, stopArtnetListener } from '../../../utils/backendClient'
import { useDmxStore } from '../dmxStore'

vi.mock('../../../utils/backendClient', () => ({
  getArtnetStatus: vi.fn(async () => ({ listening: true, live: true, packetRate: 30 })),
  getArtnetSnapshot: vi.fn(async () => null),
  startArtnetListener: vi.fn(async () => ({ ok: true })),
  stopArtnetListener: vi.fn(async () => ({ ok: true })),
}))

describe('DMX input polling', () => {
  afterEach(() => vi.useRealTimers())

  it('stays stopped when stop lands while the helper is still opening the listener', async () => {
    vi.useFakeTimers()
    let opened: (result: { ok: boolean }) => void = () => {}
    vi.mocked(startArtnetListener).mockImplementationOnce(() => new Promise((resolve) => { opened = resolve }) as never)
    const configuring = useDmxStore.getState().configure({ listenPort: 6454, universe: 1 })
    await useDmxStore.getState().stop()
    vi.mocked(stopArtnetListener).mockClear()
    opened({ ok: true })
    await configuring
    await vi.advanceTimersByTimeAsync(2000)
    expect(getArtnetStatus).not.toHaveBeenCalled()
    expect(useDmxStore.getState().listening).toBe(false)
    expect(stopArtnetListener).toHaveBeenCalledTimes(1)
  })
})
