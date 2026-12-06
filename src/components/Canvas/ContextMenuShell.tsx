import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer } from '../../hooks/useEscapeLayer'
import { restoreFocusSoon } from './canvasFocus'
import { clampMenuPosition } from './contextMenuPlacement'

const ITEMS = 'button:not([disabled]), input:not([disabled])'

function menuItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(ITEMS))
}

interface Props {
  x: number
  y: number
  className: string
  label: string
  /** Called on Escape; defaults to `onClose`. */
  onEscape?: () => void
  onClose: () => void
  children: ReactNode
}

/**
 * The one frame both canvas context menus share. It keeps the menu inside the
 * window, closes it on an outside press and (through `useEscapeLayer`) on
 * Escape, moves focus into it on open, walks its items with the arrow keys,
 * Home and End, and gives focus back to whatever held it when the menu closes
 * without handing focus on (an action that focuses a new node keeps it).
 */
export default function ContextMenuShell({ x, y, className, label, onEscape, onClose, children }: Props) {
  const menuRef = useRef<HTMLDivElement>(null)

  // Position on every render: the search picker grows and shrinks as it
  // filters, and a menu switched from its main list to the picker is taller.
  // Written to the element directly so React never resets it to the raw point.
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    const { left, top, maxHeight } = clampMenuPosition(
      x,
      y,
      { width: rect.width, height: rect.height },
      { width: window.innerWidth, height: window.innerHeight },
    )
    menu.style.left = `${left}px`
    menu.style.top = `${top}px`
    menu.style.maxHeight = `${maxHeight}px`
  })

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!menu.contains(document.activeElement)) (menuItems(menu)[0] ?? menu).focus()
    return () => restoreFocusSoon(opener)
  }, [])

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [onClose])
  useEscapeLayer(onEscape ?? onClose)

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = menuItems(event.currentTarget)
    if (items.length === 0) return
    const active = document.activeElement as HTMLElement | null
    // Home and End inside the search field move its caret, as in any field.
    if (active instanceof HTMLInputElement && (event.key === 'Home' || event.key === 'End')) return
    event.preventDefault()
    const at = active ? items.indexOf(active) : -1
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
        : event.key === 'ArrowDown' ? (at + 1) % items.length
          : (at <= 0 ? items.length : at) - 1
    items[next].focus()
  }

  return createPortal(
    <div
      ref={menuRef}
      className={className}
      aria-label={label}
      role="group"
      tabIndex={-1}
      style={{ overflowY: 'auto' }}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>,
    document.body,
  )
}
