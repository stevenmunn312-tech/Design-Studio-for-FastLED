import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { buildGraphDiagnostics } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

describe('a Stereo VU Meter on a supply of the wrong voltage', () => {
  const build = (volts: number, extra: Record<string, unknown> = {}) => [
    node('board-root', 'Board'), node('psu', 'PowerSupply', { voltage: volts, ratedCurrentA: 10 }),
    node('meter', 'StereoVuMeter', extra),
  ]
  const card = (nodes: StudioNode[]) => buildGraphDiagnostics(nodes, []).find((entry) => entry.id === 'meter-led-supply-voltage')

  it('has a Checks card', () => {
    expect(card(build(12))).toMatchObject({ severity: 'error', propertyKey: 'poweredBy' })
  })

  it('has none on a 5 V supply, or while switched off', () => {
    expect(card(build(5))).toBeUndefined()
    expect(card(build(12, { enabled: false }))).toBeUndefined()
  })
})
