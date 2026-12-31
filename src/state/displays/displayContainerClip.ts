import { displayWidgetParent, type DisplayBounds, type DisplayDocument, type DisplayTheme, type PlacedDisplayWidget } from './displayDocument'
import { displayWidgetContentBounds } from './displayRegistry'
import { displayWidgetTextTokens, resolveDisplayThemeTokens } from './displayTheme'

/**
 * The pixels inside a Container's border that its children are drawn in:
 * LVGL's content area for an object with no padding, below any caption.
 */
export function displayContainerInnerBounds(container: PlacedDisplayWidget, theme: DisplayTheme): DisplayBounds {
  const box = displayWidgetContentBounds(container, displayWidgetTextTokens(container, theme).fontSize)
  const border = resolveDisplayThemeTokens(theme).borderWidth
  return {
    x: box.x + border,
    y: box.y + border,
    width: Math.max(0, box.width - 2 * border),
    height: Math.max(0, box.height - 2 * border),
  }
}

/**
 * How far each edge of a Container's child is cut back to the inside of its
 * container's border, as LVGL clips a child to its parent and then paints the
 * border over it. Null for a widget on the screen itself or one wholly inside
 * its container.
 */
export function displayWidgetClip(
  document: DisplayDocument,
  widget: PlacedDisplayWidget,
): { top: number; right: number; bottom: number; left: number } | null {
  const parent = displayWidgetParent(document, widget)
  if (!parent) return null
  const inner = displayContainerInnerBounds(parent, document.theme)
  const { x, y, width, height } = widget.bounds
  const top = Math.max(0, inner.y - y)
  const right = Math.max(0, x + width - (inner.x + inner.width))
  const bottom = Math.max(0, y + height - (inner.y + inner.height))
  const left = Math.max(0, inner.x - x)
  return top === 0 && right === 0 && bottom === 0 && left === 0 ? null : { top, right, bottom, left }
}
