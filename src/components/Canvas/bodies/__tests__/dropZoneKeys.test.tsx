import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { dropZoneButtonProps } from '../dropZoneKeys'

// The file drop zones were plain divs with a click handler: a mouse could
// open the file picker and a keyboard could not reach them at all.
describe('drop zone keyboard access', () => {
  function zone(onClick: () => void) {
    return render(
      <div onClick={onClick} {...dropZoneButtonProps}>
        Drop a file
        <input type="text" aria-label="inner" />
      </div>,
    )
  }

  it('takes focus and announces as a button', () => {
    const { getByRole } = zone(() => {})
    const button = getByRole('button')
    expect(button.getAttribute('tabindex')).toBe('0')
  })

  it.each(['Enter', ' '])('does what a click does on %j', (key) => {
    const onClick = vi.fn()
    const { getByRole } = zone(onClick)
    fireEvent.keyDown(getByRole('button'), { key })
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('leaves other keys, and keys typed into a control inside it, alone', () => {
    const onClick = vi.fn()
    const { getByRole, getByLabelText } = zone(onClick)
    fireEvent.keyDown(getByRole('button'), { key: 'a' })
    fireEvent.keyDown(getByLabelText('inner'), { key: 'Enter' })
    fireEvent.keyDown(getByLabelText('inner'), { key: ' ' })
    expect(onClick).not.toHaveBeenCalled()
  })
})
