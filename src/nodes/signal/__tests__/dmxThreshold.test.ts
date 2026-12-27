import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioNode } from '../../../state/graphStore'
import { clampDmxByte } from '../../../state/peripherals/dmx'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

describe('DMX Channel fractional threshold', () => {
  it('rounds on the board as the preview does', () => {
    const cpp = generateCpp([node('c', 'DMXChannel', { activeThreshold: 127.6 })], [])
    const line = cpp.match(/uint8_t _dmxThr_c = \(uint8_t\)floorf\(constrain\(([\d.]+)f?,0\.0f,255\.0f\)\+0\.5f\);/)
    expect(line).not.toBeNull()
    expect(Math.floor(Number(line![1]) + 0.5)).toBe(clampDmxByte(127.6, 1))
    expect(clampDmxByte(127.6, 1)).toBe(128)
  })
})
