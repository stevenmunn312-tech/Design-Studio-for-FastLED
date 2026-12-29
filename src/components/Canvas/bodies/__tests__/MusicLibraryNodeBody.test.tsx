import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import MusicLibraryNodeBody from '../MusicLibraryNodeBody'
import { useMusicStore } from '../../../../state/player/musicStore'
import { useUiStore } from '../../../../state/uiStore'
import { shouldConsumeFocusedWheel, shouldConsumeWheel } from '../../wheelBehavior'

describe('MusicLibraryNodeBody wheel behavior', () => {
  it('lets the canvas zoom when the song list does not overflow', () => {
    expect(shouldConsumeWheel({ scrollTop: 0, clientHeight: 180, scrollHeight: 180 }, 40)).toBe(false)
  })

  it('consumes downward wheel input while the list can scroll down', () => {
    expect(shouldConsumeWheel({ scrollTop: 20, clientHeight: 180, scrollHeight: 360 }, 40)).toBe(true)
  })

  it('consumes upward wheel input while the list can scroll up', () => {
    expect(shouldConsumeWheel({ scrollTop: 20, clientHeight: 180, scrollHeight: 360 }, -40)).toBe(true)
  })

  it('lets the canvas zoom when already at the bottom of the list', () => {
    expect(shouldConsumeWheel({ scrollTop: 180, clientHeight: 180, scrollHeight: 360 }, 40)).toBe(false)
  })

  it('lets the canvas zoom when already at the top of the list', () => {
    expect(shouldConsumeWheel({ scrollTop: 0, clientHeight: 180, scrollHeight: 360 }, -40)).toBe(false)
  })

  it('consumes wheel input for a focused editor only while it is active', () => {
    const target = {} as Element
    expect(shouldConsumeFocusedWheel(target, target)).toBe(true)
    expect(shouldConsumeFocusedWheel(target, null)).toBe(false)
    expect(shouldConsumeFocusedWheel(target, {} as Element)).toBe(false)
  })
})

// Clear drops every song's analysis, minutes of work to redo; it used to go
// on one click.
describe('MusicLibraryNodeBody Clear', () => {
  it('asks first, and clears only on a yes', async () => {
    const clearAll = vi.fn()
    const entry = { id: 'a', file: new File(['x'], 'one.mp3'), status: 'done' }
    useMusicStore.setState({ entries: [entry, { ...entry, id: 'b' }] as never, clearAll })
    const requestConfirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    useUiStore.setState({ requestConfirm })

    const { getByText, getAllByLabelText } = render(<MusicLibraryNodeBody />)
    fireEvent.click(getByText('Clear'))
    await vi.waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1))
    expect(requestConfirm.mock.calls[0][0].message).toContain('all 2 songs')
    expect(clearAll).not.toHaveBeenCalled()

    fireEvent.click(getByText('Clear'))
    await vi.waitFor(() => expect(clearAll).toHaveBeenCalledTimes(1))
    // Each remove button says which song it removes.
    expect(getAllByLabelText('Remove one.mp3')).toHaveLength(2)
  })
})

describe('MusicLibraryNodeBody file picker', () => {
  it('empties itself after a pick, so the same song can be chosen again', () => {
    const addFiles = vi.fn()
    useMusicStore.setState({ entries: [], addFiles } as never)
    const { container } = render(<MusicLibraryNodeBody />)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const cleared = vi.fn()
    Object.defineProperty(input, 'value', { configurable: true, get: () => 'C:\\fakepath\\a.mp3', set: cleared })
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.mp3', { type: 'audio/mpeg' })] } })
    expect(addFiles).toHaveBeenCalledTimes(1)
    expect(cleared).toHaveBeenCalledWith('')
  })
})
