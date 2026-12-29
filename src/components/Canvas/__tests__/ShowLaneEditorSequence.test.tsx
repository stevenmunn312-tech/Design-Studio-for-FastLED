import { useState } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import ShowLaneEditor from '../ShowLaneEditor'
import { sequenceToShow, showToSequence, type PatternStep } from '../../../state/patterns/patternSequence'

const steps: PatternStep[] = [
  { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1, speed: 1, params: { glow: 0.2 } },
  { index: 1, hold: 4, transition: 'wipe', transitionSec: 2, speed: 2, brightness: 0.5, palette: 'Lava', params: { glow: 0.8 }, rampSec: 1 },
  { patternId: 'gone', sections: ['drop'], energy: ['peak'], hold: 4, transition: 'iris', transitionSec: 1 },
]

/** The sequence editor as SequenceBody wires it: each commit becomes the next show. */
function open(initial: PatternStep[] = steps, countBeats = false) {
  let latest = initial
  function Host() {
    const [current, setCurrent] = useState(initial)
    latest = current
    const show = { ...sequenceToShow(current, 500, countBeats), patternSet: ['a', 'b', 'c'] }
    const beats = countBeats ? Array.from({ length: Math.floor(show.durationMs / 500) + 1 }, (_, i) => i * 500) : []
    return (
      <ShowLaneEditor
        show={show} kind="sequence" title="Sequence" sections={[]} beats={beats} locks={[]} onClose={() => {}}
        onCommit={(next) => setCurrent(showToSequence(next, current, 500, countBeats))}
      />
    )
  }
  const view = render(<Host />)
  const clip = (ms: number) => view.getByRole('button', { name: new RegExp(`^Pattern .* at ${ms} ms$`) })
  const key = (name: string, init: object = {}) => act(() => {
    fireEvent.keyDown(view.getByRole('dialog'), { key: name, ...init })
  })
  const retime = (seconds: string) => {
    const at = view.getByLabelText('Event time in seconds')
    fireEvent.change(at, { target: { value: seconds } })
    fireEvent.blur(at)
  }
  return { view, clip, key, retime, saved: () => latest }
}

describe('ShowLaneEditor sequence steps', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('deletes a step with its transition and values', async () => {
    const { clip, key, saved, view } = open()
    fireEvent.click(clip(4000))
    await key('Delete')
    expect(saved()).toEqual([{ ...steps[0], hold: 8 }, steps[2]])
    expect(view.queryByRole('button', { name: 'Speed at 4000 ms' })).toBeNull()
  })

  it('copies and pastes a whole step, without landing on another step start', async () => {
    const { clip, key, saved } = open()
    fireEvent.click(clip(4000))
    await key('c', { ctrlKey: true })
    await key('v', { ctrlKey: true })
    expect(saved()).toEqual([
      { ...steps[0], hold: 2 },
      { ...steps[1], hold: 2 },
      steps[1],
      steps[2],
    ])
  })

  it('keeps each step\'s own tags and values when a clip passes its neighbour', () => {
    const { clip, retime, saved } = open()
    fireEvent.click(clip(4000))
    retime('10')
    expect(saved()).toEqual([
      { ...steps[0], hold: 8 },
      { ...steps[2], hold: 2 },
      { ...steps[1], hold: 2 },
    ])
  })

  it('keeps the axis on the first step when that step is deleted', async () => {
    const { clip, key, saved } = open()
    fireEvent.click(clip(0))
    await key('Delete')
    expect(saved()).toEqual([steps[1], steps[2]])
    expect(clip(0)).toBeTruthy()
    await key('z', { ctrlKey: true })
    expect(saved()).toEqual(steps)
  })

  it('nudges a beat-counted clip by one beat', async () => {
    const { clip, key, saved } = open(steps, true)
    fireEvent.click(clip(2000))
    await key('ArrowRight')
    expect(saved().map((step) => step.hold)).toEqual([5, 3, 4])
  })

  it('keeps named-input values and their ramp through an edit', () => {
    const only: PatternStep[] = [steps[0], { index: 1, hold: 4, transition: 'wipe', transitionSec: 1, params: { glow: 0.8 }, rampSec: 2 }]
    const { clip, retime, saved } = open(only)
    fireEvent.click(clip(4000))
    retime('5')
    expect(saved()).toEqual([{ ...only[0], hold: 5 }, { ...only[1], hold: 3 }])
  })

  it('selects a marker on the first click after a ramp handle drag', () => {
    const { view } = open()
    const handle = view.getAllByRole('button', { name: /Ramp ends at 5000/ })[0]
    fireEvent.pointerDown(handle, { clientX: 100, clientY: 10 })
    fireEvent(window, new MouseEvent('pointermove', { clientX: 160, clientY: 10 }))
    fireEvent(window, new MouseEvent('pointerup', { clientX: 160, clientY: 10 }))
    fireEvent.click(view.getByRole('button', { name: 'Speed at 0 ms' }))
    expect(view.getByRole('button', { name: 'Speed at 0 ms' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps arrow keys from reaching the node behind the dialog', () => {
    let reached = 0
    const view = render(
      <div onKeyDown={() => { reached += 1 }}>
        <ShowLaneEditor show={sequenceToShow(steps, 500, false)} title="Show" sections={[]} beats={[]} locks={[]} onClose={() => {}} onCommit={() => {}} />
      </div>,
    )
    fireEvent.keyDown(view.getByRole('dialog'), { key: 'ArrowRight' })
    fireEvent.keyDown(view.getByRole('slider', { name: 'Timeline scroll' }), { key: 'ArrowLeft' })
    expect(reached).toBe(0)
  })
})
