import { describe, expect, it } from 'vitest'
import { clampDiagramZoom, DIAGRAM_MIN_ZOOM, panOffsetForPointerZoom, stepDiagramZoom } from '../viewportZoom'

describe('Build Diagram pointer-focused zoom', () => {
  it('keeps the diagram coordinate under the pointer fixed across zoom levels', () => {
    const currentZoom = 0.85
    const nextZoom = 1
    const pointerOffset = 240
    const contentOrigin = 18
    const panOffset = -310
    const diagramCoordinate = (
      pointerOffset - contentOrigin - panOffset
    ) / currentZoom

    const nextPanOffset = panOffsetForPointerZoom({
      panOffset,
      pointerOffset,
      contentOrigin,
    }, currentZoom, nextZoom)

    expect(
      (pointerOffset - contentOrigin - nextPanOffset) / nextZoom,
    ).toBeCloseTo(diagramCoordinate)
  })

  it('accounts for the unscaled padding before the canvas', () => {
    expect(panOffsetForPointerZoom({
      panOffset: 0,
      pointerOffset: 100,
      contentOrigin: 18,
    }, 1, 1.15)).toBeCloseTo(-12.3)
  })

  it('allows free panning beyond the former scroll boundaries', () => {
    expect(panOffsetForPointerZoom({
      panOffset: 0,
      pointerOffset: 100,
      contentOrigin: 18,
    }, 1, 0.55)).toBeCloseTo(36.9)
  })
})

describe('stepDiagramZoom', () => {
  it('zooms out from a large build fitted below the old 0.55 floor, never in', () => {
    // A 16-output sheet fits at 0.2: the first Zoom out once jumped to 0.55.
    expect(stepDiagramZoom(0.2, 'out')).toBe(0.2)
    expect(stepDiagramZoom(0.3, 'out')).toBeCloseTo(0.2)
    expect(stepDiagramZoom(0.31, 'out')).toBeLessThan(0.31)
  })

  it('is monotonic across the whole range', () => {
    for (let zoom = DIAGRAM_MIN_ZOOM; zoom <= 2.8; zoom = Number((zoom + 0.01).toFixed(2))) {
      expect(stepDiagramZoom(zoom, 'out')).toBeLessThanOrEqual(zoom)
      expect(stepDiagramZoom(zoom, 'in')).toBeGreaterThanOrEqual(zoom)
    }
  })

  it('lets the controls reach the level fit chooses', () => {
    expect(clampDiagramZoom(0.2)).toBe(0.2)
    expect(clampDiagramZoom(0.05)).toBe(DIAGRAM_MIN_ZOOM)
  })
})
