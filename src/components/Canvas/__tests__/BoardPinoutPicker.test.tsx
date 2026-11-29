import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import BoardPinoutPicker from '../BoardPinoutPicker'
import { boardProfileById } from '../../../build/boards/boardProfiles'

describe('BoardPinoutPicker', () => {
  /*
   * The Mega's 36-pin double header crosses the top of its card. A label per
   * pad in 140 px is unreadable, so the row gets one caption instead.
   */
  it('captions a crowded header row once instead of labelling every pad', () => {
    const mega = boardProfileById('arduino-mega-2560-rev3')!
    const { container } = render(<BoardPinoutPicker profiles={[mega]} onPick={() => {}} onClose={() => {}} />)
    expect(container.querySelector('[data-row-summary="top"]')?.textContent).toBe('D22 to D53, 36 pins')
    const topPads = container.querySelectorAll('[data-pin-side="top"]')
    expect(topPads).toHaveLength(36)
    expect([...topPads].every((pad) => pad.querySelector('text') === null)).toBe(true)
  })

  it('still labels each pad of a short row', () => {
    const uno = boardProfileById('arduino-uno-r3-dip')!
    const { container } = render(<BoardPinoutPicker profiles={[uno]} onPick={() => {}} onClose={() => {}} />)
    expect(container.querySelector('[data-row-summary]')).toBeNull()
    expect(container.querySelectorAll('[data-pin-side="left"]')).toHaveLength(18)
  })
})
