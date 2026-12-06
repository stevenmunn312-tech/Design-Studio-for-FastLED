// Where a canvas context menu opens, and the keys that open one.

/** Gap kept between a menu and the window edge. */
export const MENU_EDGE_MARGIN = 8

/**
 * Where a menu of this size opens so it stays wholly in the window: at the
 * pointer when it fits, pulled back from the right and bottom edges when it
 * does not, and pinned to the top-left margin when it is larger than the
 * window (it then scrolls; see `maxHeight`).
 */
export function clampMenuPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = MENU_EDGE_MARGIN,
): { left: number; top: number; maxHeight: number } {
  const clamp = (at: number, extent: number, room: number) =>
    Math.max(margin, Math.min(at, room - extent - margin))
  return {
    left: clamp(x, size.width, viewport.width),
    top: clamp(y, size.height, viewport.height),
    maxHeight: Math.max(0, viewport.height - margin * 2),
  }
}

/** The key presses that open a context menu from the keyboard. */
export function isContextMenuKey(event: { key: string; shiftKey: boolean }): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
}
