import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../nodeLibrary'
import { normalizeLoadedGraph } from '../graphNodeHelpers'
import type { StudioNode } from '../graphStore'

function generator(properties: Record<string, unknown>): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'PerformanceGenerator')!
  return {
    id: 'gen', type: 'studio', position: { x: 0, y: 0 },
    data: { nodeType: def.type, label: def.label, category: def.category, inputs: def.inputs, outputs: def.outputs, properties },
  }
}

const loaded = (properties: Record<string, unknown>) =>
  normalizeLoadedGraph([generator(properties)], []).nodes[0].data.properties as Record<string, unknown>

describe('Performance Generator beat accents on load', () => {
  it('starts a new node at the default shares', () => {
    expect(libraryDefaults('PerformanceGenerator')).toMatchObject({ beatFlashes: 0.2, particleBursts: 0.7 })
    expect(libraryDefaults('PerformanceGenerator')).not.toHaveProperty('beatFlash')
  })

  it('turns a saved Beat Flash checkbox into a share and drops the old key', () => {
    expect(loaded({ beatFlash: false, minTime: 8 })).toEqual({ minTime: 8, beatFlashes: 0, particleBursts: 0.7 })
    expect(loaded({ beatFlash: true })).toEqual({ beatFlashes: 0.2, particleBursts: 0.7 })
    expect(loaded({})).toEqual({ beatFlashes: 0.2, particleBursts: 0.7 })
  })

  it('leaves a node that already has shares alone', () => {
    expect(loaded({ beatFlashes: 0.6, particleBursts: 0 })).toEqual({ beatFlashes: 0.6, particleBursts: 0 })
  })
})
