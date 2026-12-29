import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import ShowLaneEditor from '../ShowLaneEditor'
import type { ShowFile } from '../../../types/showFile'

const show: ShowFile = {
  version: 2, songTitle: 'Lane', durationMs: 10000, bpm: 120, patternSet: ['a', 'b'], params: [],
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { index: 0, name: 'Pulse' } },
    { t: 1000, cmd: 'SET_BRIGHTNESS', params: { value: 180 } },
    { t: 4000, cmd: 'TRANSITION', params: { type: 'wipe', duration: 1 } },
    { t: 4000, cmd: 'SET_PATTERN', params: { index: 1, name: 'Spark' } },
    { t: 4000, cmd: 'SET_SPEED', params: { value: 2 } },
  ],
}

function open(kind: 'song' | 'sequence', beats: number[]) {
  const onCommit = vi.fn()
  const view = render(
    <ShowLaneEditor show={show} kind={kind} title="Show" sections={[]} beats={beats} energy={[]} locks={[]} onClose={() => {}} onCommit={onCommit} />,
  )
  const times = () => (onCommit.mock.calls.at(-1)?.[0] as ShowFile).events.map((event) => `${event.cmd} ${event.t}`)
  return { view, times }
}

describe('ShowLaneEditor moves', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('nudges an on-beat event by 10 ms under Beat snap', () => {
    const { view, times } = open('song', [0, 500, 1000, 1500])
    fireEvent.click(view.getByRole('button', { name: 'Brightness at 1000 ms' }))
    fireEvent.keyDown(view.getByRole('dialog'), { key: 'ArrowRight' })
    expect(times()).toContain('SET_BRIGHTNESS 1010')
  })

  it('takes a sequence step\'s transition and values along with its clip', () => {
    const { view, times } = open('sequence', [])
    fireEvent.click(view.getByRole('button', { name: /Spark at 4000 ms/ }))
    fireEvent.keyDown(view.getByRole('dialog'), { key: 'ArrowRight', shiftKey: true })
    expect(times()).toEqual(expect.arrayContaining(['TRANSITION 4100', 'SET_PATTERN 4100', 'SET_SPEED 4100', 'SET_BRIGHTNESS 1000']))
    const at = view.getByLabelText('Event time in seconds')
    fireEvent.change(at, { target: { value: '4.5' } })
    fireEvent.blur(at)
    expect(times()).toEqual(expect.arrayContaining(['TRANSITION 4500', 'SET_PATTERN 4500', 'SET_SPEED 4500']))
  })
})
