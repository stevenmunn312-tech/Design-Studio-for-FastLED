import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDdpFrame, startDdpListener, stopDdpListener } from '../../../utils/backendClient'
import { useDdpStore } from '../ddpStore'

vi.mock('../../../utils/backendClient', () => ({
  getDdpFrame: vi.fn(),
  startDdpListener: vi.fn(async () => ({ ok: true })),
  stopDdpListener: vi.fn(async () => ({ ok: true })),
}))

const frame = { listening: true, live: true, packetRate: 30, pixels: '' }

describe('DDP input polling', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(getDdpFrame).mockReset().mockResolvedValue(frame as never)
    vi.mocked(startDdpListener).mockClear()
  })
  afterEach(async () => {
    await useDdpStore.getState().stop()
    vi.useRealTimers()
  })

  it('asks twenty times a second while the helper answers, and once a second while it does not', async () => {
    await useDdpStore.getState().configure({ listenPort: 4048, pixelCount: 16 })
    vi.mocked(getDdpFrame).mockClear()
    await vi.advanceTimersByTimeAsync(1000)
    expect(vi.mocked(getDdpFrame).mock.calls.length).toBeGreaterThanOrEqual(18)

    vi.mocked(getDdpFrame).mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(100)
    expect(useDdpStore.getState().helperOnline).toBe(false)
    vi.mocked(getDdpFrame).mockClear()
    await vi.advanceTimersByTimeAsync(3000)
    expect(vi.mocked(getDdpFrame).mock.calls.length).toBeLessThanOrEqual(4)

    // Back at full rate as soon as it answers again.
    vi.mocked(getDdpFrame).mockResolvedValue(frame as never)
    await vi.advanceTimersByTimeAsync(1100)
    expect(useDdpStore.getState().helperOnline).toBe(true)
    vi.mocked(getDdpFrame).mockClear()
    await vi.advanceTimersByTimeAsync(1000)
    expect(vi.mocked(getDdpFrame).mock.calls.length).toBeGreaterThanOrEqual(18)
  })

  it('stays stopped when stop lands while the helper is still opening the listener', async () => {
    let opened: (result: { ok: boolean }) => void = () => {}
    vi.mocked(startDdpListener).mockImplementationOnce(() => new Promise((resolve) => { opened = resolve }) as never)
    const configuring = useDdpStore.getState().configure({ listenPort: 4048, pixelCount: 16 })
    await useDdpStore.getState().stop()
    vi.mocked(stopDdpListener).mockClear()
    vi.mocked(getDdpFrame).mockClear()
    opened({ ok: true })
    await configuring
    await vi.advanceTimersByTimeAsync(1000)
    expect(getDdpFrame).not.toHaveBeenCalled()
    expect(useDdpStore.getState().listening).toBe(false)
    // The listener the late start opened is closed again.
    expect(stopDdpListener).toHaveBeenCalledTimes(1)
  })
})
