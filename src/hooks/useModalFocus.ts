import { useEffect, useRef, useState } from 'react'
import { useEscapeLayer } from './useEscapeLayer'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/** The elements Tab can reach inside `root`, in document order. */
export function focusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true')
}

/**
 * Keep Tab inside a modal: Tab on its last item wraps to the first, Shift+Tab
 * on its first wraps to the last. `aria-modal` hides the page behind from
 * assistive tech, but without this the keyboard still walks out into it. The
 * one trap every modal shares, whether it uses `useModalFocus` whole or (like
 * the app dialog host, which outlives each dialog) calls this from its own
 * key handler.
 */
export function trapTabKey(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, root: HTMLElement | null): void {
  if (event.key !== 'Tab' || !root) return
  const items = focusableElements(root)
  if (items.length === 0) {
    event.preventDefault()
    root.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

interface ModalFocusOptions {
  /** What takes focus on open; the first focusable element when absent. */
  initialFocus?: () => HTMLElement | null | undefined
}

/** Give a custom modal the same focus entry, trap, Escape, and restoration
 * behavior as AppDialogHost without coupling it to the app-dialog store. */
export function useModalFocus<T extends HTMLElement>(onClose: () => void, options: ModalFocusOptions = {}) {
  const dialogRef = useRef<T>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const initialFocusRef = useRef(options.initialFocus)
  initialFocusRef.current = options.initialFocus
  // Escape goes through the shared stack, so a modal opened from a menu closes
  // alone. Live only once the effect below has found the dialog.
  const [mounted, setMounted] = useState(false)
  useEscapeLayer(onClose, mounted)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMounted(true)
    const timer = window.setTimeout(() => {
      const first = initialFocusRef.current?.() ?? focusableElements(dialog)[0]
      ;(first ?? dialog).focus()
    }, 0)

    const handleKeyDown = (event: KeyboardEvent) => trapTabKey(event, dialog)

    dialog.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      dialog.removeEventListener('keydown', handleKeyDown)
      const target = restoreFocusRef.current
      if (target?.isConnected && target !== document.body) target.focus()
      restoreFocusRef.current = null
    }
  }, [])

  return dialogRef
}
