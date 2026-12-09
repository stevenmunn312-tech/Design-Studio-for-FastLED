import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import ShowTimeline from '../ShowTimeline'
import type { ShowFile } from '../../../types/showFile'

const show: ShowFile = {
  version: 1, songTitle: 'S', durationMs: 4000, bpm: 120,
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
    { t: 2000, cmd: 'BEAT_FLASH', params: { intensity: 200, decay: 200 } },
  ],
}

describe('ShowTimeline', () => {
  it('is a read-only strip: no controls, and a click seeks to that point', () => {
    const onSeek = vi.fn()
    const { container } = render(<ShowTimeline show={show} posMs={1000} onSeek={onSeek} />)
    expect(container.querySelectorAll('button, input, select')).toHaveLength(0)
    expect(container.textContent).toBe('0:01.0 / 0:04.0')

    const track = container.firstElementChild as HTMLElement
    track.getBoundingClientRect = () => ({ left: 0, width: 400, top: 0, height: 22, right: 400, bottom: 22, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.click(track, { clientX: 300 })
    expect(onSeek).toHaveBeenCalledWith(3000)
  })

  it('bounds the marks drawn for a dense generated show', () => {
    const denseShow: ShowFile = {
      version: 1,
      songTitle: 'Long show',
      durationMs: 300_000,
      bpm: 120,
      events: Array.from({ length: 2_000 }, (_, i) => ({
        t: i * 150,
        cmd: 'BEAT_FLASH' as const,
        params: { intensity: 200, decay: 200 },
      })),
    }
    const { container } = render(<ShowTimeline show={denseShow} posMs={0} onSeek={() => {}} />)
    expect(container.firstElementChild!.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(240)
  })
})
