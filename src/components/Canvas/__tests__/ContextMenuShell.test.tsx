import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import ContextMenuShell from '../ContextMenuShell'
import { clampMenuPosition, isContextMenuKey } from '../contextMenuPlacement'

function renderMenu(props: { x?: number; y?: number; onClose?: () => void; onEscape?: () => void } = {}) {
  return render(
    <ContextMenuShell
      x={props.x ?? 20}
      y={props.y ?? 30}
      className="menu"
      label="Test menu"
      onClose={props.onClose ?? (() => {})}
      onEscape={props.onEscape}
    >
      <button>First</button>
      <button disabled>Off</button>
      <button>Second</button>
      <button>Third</button>
    </ContextMenuShell>,
  )
}

describe('clampMenuPosition', () => {
  const viewport = { width: 1000, height: 800 }

  it('opens at the pointer when the menu fits', () => {
    expect(clampMenuPosition(100, 120, { width: 200, height: 300 }, viewport)).toEqual({ left: 100, top: 120, maxHeight: 784 })
  })

  it('pulls a menu back from the right and bottom edges', () => {
    expect(clampMenuPosition(950, 700, { width: 200, height: 300 }, viewport)).toMatchObject({ left: 792, top: 492 })
  })

  it('pins a menu taller than the window to the top margin', () => {
    expect(clampMenuPosition(100, 400, { width: 200, height: 1200 }, viewport)).toMatchObject({ top: 8 })
  })
})

describe('isContextMenuKey', () => {
  it('answers Shift+F10 and the Menu key only', () => {
    expect(isContextMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isContextMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isContextMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
  })
})

describe('ContextMenuShell', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps itself inside the window', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 220, bottom: 300, width: 220, height: 300, x: 0, y: 0, toJSON: () => ({}),
    })
    const view = renderMenu({ x: window.innerWidth - 10, y: window.innerHeight - 10 })
    const menu = view.getByRole('group', { name: 'Test menu' })
    expect(menu.style.left).toBe(`${window.innerWidth - 220 - 8}px`)
    expect(menu.style.top).toBe(`${window.innerHeight - 300 - 8}px`)
  })

  it('takes focus on open and walks enabled items with the arrow keys, Home and End', () => {
    const view = renderMenu()
    const menu = view.getByRole('group', { name: 'Test menu' })
    expect(document.activeElement?.textContent).toBe('First')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('Second')
    fireEvent.keyDown(menu, { key: 'End' })
    expect(document.activeElement?.textContent).toBe('Third')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('First')
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toBe('Third')
    fireEvent.keyDown(menu, { key: 'Home' })
    expect(document.activeElement?.textContent).toBe('First')
  })

  it('closes on Escape and on a press outside it', () => {
    const onClose = vi.fn()
    const onEscape = vi.fn()
    renderMenu({ onClose, onEscape })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onEscape).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('gives focus back to its opener when it closes', async () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const view = renderMenu()
    expect(document.activeElement).not.toBe(opener)
    view.unmount()
    await waitFor(() => expect(document.activeElement).toBe(opener))
    opener.remove()
  })
})
