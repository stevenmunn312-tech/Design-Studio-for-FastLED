export interface ZoomAxis {
  panOffset: number
  pointerOffset: number
  contentOrigin: number
}

/**
 * Returns the pan offset that leaves the same diagram coordinate underneath
 * the pointer after a zoom. The canvas origin matters because the interactive
 * diagram surface has fixed padding around the transformed canvas.
 */
export function panOffsetForPointerZoom(
  axis: ZoomAxis,
  currentZoom: number,
  nextZoom: number,
): number {
  const safeCurrentZoom = Math.max(currentZoom, 0.001)
  const diagramCoordinate = (
    axis.pointerOffset - axis.contentOrigin - axis.panOffset
  ) / safeCurrentZoom

  return Number((
    axis.pointerOffset - axis.contentOrigin - (diagramCoordinate * nextZoom)
  ).toFixed(2))
}

/**
 * The zoom range, shared by fit and the zoom controls. One floor: when manual
 * zoom stopped at 0.55 while fit could reach 0.2, a large build fitted to 0.2
 * and the first press of Zoom out jumped *in* to 0.55.
 */
export const DIAGRAM_MIN_ZOOM = 0.2
export const DIAGRAM_MAX_ZOOM = 2.8
export const DIAGRAM_ZOOM_STEP = 0.15

export function clampDiagramZoom(value: number): number {
  return Math.min(DIAGRAM_MAX_ZOOM, Math.max(DIAGRAM_MIN_ZOOM, Number(value.toFixed(2))))
}

/**
 * One zoom step in or out. Monotonic: zooming out never ends closer than it
 * started, and zooming in never ends further away, whatever the clamp does.
 */
export function stepDiagramZoom(current: number, direction: 'in' | 'out'): number {
  const next = clampDiagramZoom(direction === 'in' ? current + DIAGRAM_ZOOM_STEP : current - DIAGRAM_ZOOM_STEP)
  return direction === 'in' ? Math.max(current, next) : Math.min(current, next)
}
