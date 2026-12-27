import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGraphStore } from '../../../../state/graphStore'
import { useUiStore } from '../../../../state/uiStore'
import { HelperRefusedError } from '../../../../utils/helperRefusedError'
import { copyToSdCard } from '../../../../utils/backendClient'
import SdVideoNodeBody from '../SdVideoNodeBody'

vi.mock('../../../../utils/backendClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/backendClient')>(),
  copyToSdCard: vi.fn(),
  listRemovableDrives: vi.fn(async () => [{ path: 'E:\\', label: 'CARD', freeBytes: 1, totalBytes: 1 }]),
}))
vi.mock('../../../../state/sdVideoStore', () => ({
  getSdVideoBytes: () => new Uint8Array([1]),
  loadSdVideo: vi.fn(async () => {}),
  onSdVideoChange: () => () => {},
  saveSdVideo: vi.fn(),
  deleteSdVideo: vi.fn(),
}))

async function writeToCard() {
  render(<SdVideoNodeBody nodeId="v" />)
  fireEvent.focus(screen.getByLabelText('SD card drive'))
  const button = screen.getByRole('button', { name: 'Write to card' })
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(useUiStore.getState().statusLevel).not.toBe('idle'))
  return useUiStore.getState()
}

const streams = (text: string) => vi.mocked(copyToSdCard).mockImplementation(async (_opts, onLog) => onLog(text))

describe('SD Video write to card', () => {
  beforeEach(() => {
    useGraphStore.setState({ nodes: [{
      id: 'v', type: 'studio', position: { x: 0, y: 0 },
      data: { nodeType: 'SDVideo', label: 'SD Video', properties: {
        clip: { id: 'c', name: 'clip.mp4', w: 4, h: 4, fps: 30, frames: 1 },
      } },
    }] } as never)
    useUiStore.setState({ statusText: 'Ready', statusLevel: 'idle' })
  })
  afterEach(cleanup)

  it('says when the card was written', async () => {
    streams('\nCard written — 1 file(s) copied, 0 already present.\n')
    const status = await writeToCard()
    expect(status.statusText).toMatch(/^Wrote \/video\/.+ to E:/)
  })

  it('says when the clip was already there and nothing was written', async () => {
    streams('\nCard written — 0 file(s) copied, 1 already present.\n')
    const status = await writeToCard()
    expect(status.statusText).toContain('nothing was written')
  })

  it('reports a failure the helper streamed', async () => {
    streams('=== Writing ===\n\n[error] No space left on device\n')
    const status = await writeToCard()
    expect(status).toMatchObject({ statusLevel: 'error', statusText: '[error] No space left on device' })
  })

  it('gives the helper reason for a refusal, not "not running"', async () => {
    vi.mocked(copyToSdCard).mockRejectedValue(new HelperRefusedError(400, 'E: is not a mounted removable drive'))
    const status = await writeToCard()
    expect(status.statusText).toBe('The card could not be written: E: is not a mounted removable drive')
  })

  it('says the build tools are not running when nothing answers', async () => {
    vi.mocked(copyToSdCard).mockRejectedValue(new TypeError('Failed to fetch'))
    const status = await writeToCard()
    expect(status.statusText).toContain('build tools are not running')
  })
})
