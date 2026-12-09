import { describe, expect, it } from 'vitest'
import type { Edge } from '@xyflow/react'
import type { StudioNode } from '../../graphStore'
import { wiredShowPalettes } from '../patternCollectionWiring'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: id, nodeType, category: 'color', properties } }) as StudioNode
const wire = (source: string): Edge => ({ id: 'e', source, sourceHandle: 'palette', target: 'gen', targetHandle: 'palettes' })

describe('wiredShowPalettes', () => {
  it('is null with nothing wired', () => {
    expect(wiredShowPalettes([node('gen', 'PerformanceGenerator')], [], 'gen')).toBeNull()
  })

  it('reads a Palette Bank in order, without unknown names or repeats', () => {
    const bank = node('bank', 'PaletteBank', { palettes: ['lava', 'Opal', 'nope', 'lava'] })
    expect(wiredShowPalettes([node('gen', 'PerformanceGenerator'), bank], [wire('bank')], 'gen')?.palettes).toEqual(['lava', 'opal'])
  })

  it('reads a Palette Selector as its one palette', () => {
    const pick = node('pick', 'PaletteSelector', { palette: 'ocean' })
    expect(wiredShowPalettes([node('gen', 'PerformanceGenerator'), pick], [wire('pick')], 'gen')?.palettes).toEqual(['ocean'])
  })

  it('offers no names from a palette built out of colours', () => {
    const custom = node('custom', 'CustomPalette')
    const wired = wiredShowPalettes([node('gen', 'PerformanceGenerator'), custom], [wire('custom')], 'gen')
    expect(wired?.source.id).toBe('custom')
    expect(wired?.palettes).toBeNull()
  })
})
