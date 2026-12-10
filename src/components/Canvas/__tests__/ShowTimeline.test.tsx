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

  // The strip could only be clicked: a keyboard could not move the playhead.
  it('is a slider the arrow keys move, five seconds a press', () => {
    const onSeek = vi.fn()
    const long: ShowFile = { ...show, durationMs: 60_000 }
    const { getByRole } = render(<ShowTimeline show={long} posMs={20_000} onSeek={onSeek} />)
    const slider = getByRole('slider', { name: 'Show position' })
    expect(slider.getAttribute('tabindex')).toBe('0')
    expect(slider.getAttribute('aria-valuenow')).toBe('20')
    expect(slider.getAttribute('aria-valuemax')).toBe('60')

    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(onSeek).toHaveBeenLastCalledWith(25_000)
    fireEvent.keyDown(slider, { key: 'ArrowLeft', shiftKey: true })
    expect(onSeek).toHaveBeenLastCalledWith(0)
    fireEvent.keyDown(slider, { key: 'End' })
    expect(onSeek).toHaveBeenLastCalledWith(60_000)
    fireEvent.keyDown(slider, { key: 'Home' })
    expect(onSeek).toHaveBeenLastCalledWith(0)

    onSeek.mockClear()
    fireEvent.keyDown(slider, { key: 'a' })
    expect(onSeek).not.toHaveBeenCalled()
  })

  // Event kinds differed by colour alone. A mark takes the pointer so its
  // tooltip shows, and a click on it still seeks, through the track.
  it('names each mark, and a click on a mark still seeks', () => {
    const onSeek = vi.fn()
    const { container } = render(<ShowTimeline show={show} posMs={0} onSeek={onSeek} />)
    const marks = [...container.querySelectorAll('span[aria-hidden="true"]')] as HTMLElement[]
    expect(marks.map((mark) => mark.title)).toEqual(['Pattern · 0:00.0', 'Beat flash · 0:02.0'])

    const track = container.firstElementChild as HTMLElement
    track.getBoundingClientRect = () => ({ left: 0, width: 400, top: 0, height: 22, right: 400, bottom: 22, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.click(marks[1], { clientX: 200 })
    expect(onSeek).toHaveBeenCalledWith(2000)
  })
})
