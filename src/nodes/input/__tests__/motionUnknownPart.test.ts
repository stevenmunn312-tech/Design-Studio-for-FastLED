import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

describe('MotionInput naming a part this version does not have', () => {
  it('is held out of the sketch with its wires, so nothing reads an undeclared motion', () => {
    const sketch = (partId: string) => generateCpp(
      [node('m', 'MotionInput', { partId }), node('g', 'Switch'), node('s', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8 })],
      [
        { id: 'a', source: 'm', sourceHandle: 'motion', target: 'g', targetHandle: 'select' },
        { id: 'b', source: 'g', sourceHandle: 'result', target: 's', targetHandle: 'r' },
        { id: 'c', source: 's', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      ] as StudioEdge[],
    )
    // A known part is read and declared, so the chain is live.
    expect(sketch('hc-sr501-pir-sensor')).toContain('bool n_m_motion = ')
    const cpp = sketch('a-sensor-nobody-catalogued')
    expect(cpp).not.toContain('n_m_motion')
  })
})
