import { afterEach, describe, expect, it, vi } from 'vitest'

const signals: AbortSignal[] = []
vi.mock('../../../utils/backendClient', async (original) => ({
  ...(await original<typeof import('../../../utils/backendClient')>()),
  monitorSerial: vi.fn((_port: string, _baud: number, _chunk: unknown, signal: AbortSignal) => {
    signals.push(signal)
    return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
  }),
}))
import { useUploadStore } from '../uploadStore'

const initial = useUploadStore.getState()
afterEach(() => {
  useUploadStore.getState().stopSerial()
  useUploadStore.setState(initial, true)
  signals.length = 0
})

describe('serial monitor and the selected port', () => {
  it('stops when the port changes, and keeps running when it does not', () => {
    useUploadStore.setState({ selectedPort: 'COM5', busy: false, serialConnected: false, serialLog: 'hello\n' })
    void useUploadStore.getState().startSerial()

    useUploadStore.getState().setSelectedPort('COM5')
    expect(signals[0].aborted).toBe(false)

    useUploadStore.getState().setSelectedPort('COM7')
    expect(signals[0].aborted).toBe(true)
    expect(useUploadStore.getState().serialConnected).toBe(false)
    expect(useUploadStore.getState().serialLog).toContain('the port changed from COM5')
  })
})
