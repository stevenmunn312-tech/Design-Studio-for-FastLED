import type { DisplayWidgetPropertyControl } from '../../state/displays/displayRegistry'

export interface FieldRange {
  min: number
  max: number
}

type Bounds = { x: number; y: number; width: number; height: number }

/**
 * What one bounds field of a placed widget may hold: a position keeps the
 * widget's current size on the screen, and a size stops at the screen edge
 * from its current position. Typing a position never resizes the widget.
 */
export function boundsFieldRange(
  key: keyof Bounds,
  bounds: Bounds,
  screen: { width: number; height: number },
): FieldRange {
  const room = (extent: number) => Math.max(0, extent)
  switch (key) {
    case 'x': return { min: 0, max: room(screen.width - bounds.width) }
    case 'y': return { min: 0, max: room(screen.height - bounds.height) }
    case 'width': return { min: 1, max: Math.max(1, screen.width - bounds.x) }
    case 'height': return { min: 1, max: Math.max(1, screen.height - bounds.y) }
  }
}

/**
 * What one numeric widget property may hold: the registry's own range, with a
 * widget's Minimum held at or below its Maximum and the Maximum at or above
 * the Minimum.
 */
export function propertyFieldRange(
  key: string,
  control: Extract<DisplayWidgetPropertyControl, { control: 'number' }>,
  properties: Record<string, unknown>,
): FieldRange {
  const other = (name: string) => {
    const value = properties[name]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  const maximum = key === 'min' ? other('max') : null
  const minimum = key === 'max' ? other('min') : null
  return {
    min: minimum === null ? control.min : Math.min(control.max, Math.max(control.min, minimum)),
    max: maximum === null ? control.max : Math.max(control.min, Math.min(control.max, maximum)),
  }
}
