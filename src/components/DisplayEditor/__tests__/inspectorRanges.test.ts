import { describe, expect, it } from 'vitest'
import { boundsFieldRange, propertyFieldRange } from '../inspectorRanges'

const control = { control: 'number' as const, min: -1000, max: 1000, step: 0.01 }

describe('inspector field ranges', () => {
  it('holds a Minimum at or below the Maximum and the Maximum at or above the Minimum', () => {
    expect(propertyFieldRange('min', control, { min: 0, max: 40 })).toEqual({ min: -1000, max: 40 })
    expect(propertyFieldRange('max', control, { min: 12, max: 40 })).toEqual({ min: 12, max: 1000 })
    expect(propertyFieldRange('step', control, { min: 12, max: 40 })).toEqual({ min: -1000, max: 1000 })
  })

  it('keeps a typed position from pushing a widget off the screen, and a size to the edge', () => {
    const bounds = { x: 100, y: 50, width: 80, height: 40 }
    const screen = { width: 320, height: 240 }
    expect(boundsFieldRange('x', bounds, screen)).toEqual({ min: 0, max: 240 })
    expect(boundsFieldRange('y', bounds, screen)).toEqual({ min: 0, max: 200 })
    expect(boundsFieldRange('width', bounds, screen)).toEqual({ min: 1, max: 220 })
    expect(boundsFieldRange('height', bounds, screen)).toEqual({ min: 1, max: 190 })
  })
})
