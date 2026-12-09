import type { KeyboardEvent } from 'react'

/**
 * What makes a click-to-browse drop zone reachable without a mouse: it takes
 * focus, announces as a button, and Enter or Space does what a click does.
 * Spread onto the zone's element beside its own `onClick`.
 */
export const dropZoneButtonProps = {
  role: 'button',
  tabIndex: 0,
  onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.currentTarget.click()
  },
} as const
