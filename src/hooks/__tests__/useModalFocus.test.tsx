import { useRef, useState } from 'react'
import { fireEvent, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { trapTabKey, useModalFocus } from '../useModalFocus'

function Modal({ onClose }: { onClose: () => void }) {
  const ref = useModalFocus<HTMLDivElement>(onClose)
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Test modal" tabIndex={-1}>
      <button>First action</button>
      <button>Last action</button>
    </div>
  )
}

function PreferredModal() {
  const preferred = useRef<HTMLButtonElement>(null)
  const ref = useModalFocus<HTMLDivElement>(() => {}, { initialFocus: () => preferred.current })
  return (
    <div ref={ref} role="dialog" aria-label="Preferred modal">
      <button>Other</button>
      <button ref={preferred}>Preferred</button>
    </div>
  )
}

function Harness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open modal</button>
      {open && <Modal onClose={() => setOpen(false)} />}
    </>
  )
}

describe('useModalFocus', () => {
  it('enters, traps, closes, and restores modal focus', async () => {
    const view = render(<Harness />)
    const opener = view.getByRole('button', { name: 'Open modal' })
    opener.focus()
    fireEvent.click(opener)

    const first = view.getByRole('button', { name: 'First action' })
    const last = view.getByRole('button', { name: 'Last action' })
    await waitFor(() => expect(document.activeElement).toBe(first))

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)

    fireEvent.keyDown(last, { key: 'Escape' })
    expect(view.queryByRole('dialog', { name: 'Test modal' })).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('opens on the element a modal names', async () => {
    const view = render(<PreferredModal />)
    await waitFor(() => expect(document.activeElement).toBe(view.getByRole('button', { name: 'Preferred' })))
  })

  it('shares its Tab trap with modals that keep their own key handler', () => {
    const root = document.createElement('div')
    root.innerHTML = '<button>One</button><button>Two</button>'
    document.body.appendChild(root)
    const [one, two] = Array.from(root.querySelectorAll('button'))
    two.focus()
    const event = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() }
    trapTabKey(event, root)
    expect(document.activeElement).toBe(one)
    expect(event.preventDefault).toHaveBeenCalled()
    root.remove()
  })
})
