import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { supplyCoverage, supplySegments, zoneFullWhite, zoneSupplySegments } from '../../build/power/powerCap'
import { emptyBuildProfile } from '../../build/buildProfile'
import { buildHardwareManifest } from '../../build/hardwareManifest'
import { calculateElectricalPlan } from '../../build/power/electricalPlan'
import { buildGraphDiagnostics } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const build = (volts: number) => [
  node('board-root', 'Board'), node('psu', 'PowerSupply', { voltage: volts, ratedCurrentA: 20 }),
  node('out', 'MatrixOutput', { width: 16, height: 16 }),
]
const railCards = (nodes: StudioNode[]) => buildGraphDiagnostics(nodes, []).filter((card) => card.id.includes('-led-'))
const planFor = (nodes: StudioNode[]) => calculateElectricalPlan(buildHardwareManifest(nodes, []), emptyBuildProfile())

describe('a 5 V supply labelled or trimmed a little high', () => {
  for (const volts of [4.8, 5.1, 5.25]) {
    it(`at ${volts} V feeds 5 V LEDs`, () => {
      expect(railCards(build(volts))).toEqual([])
      expect(planFor(build(volts)).blockers.map((entry) => entry.id)).not.toContain('matrix-output:out:supply-voltage')
    })
  }

  it('still sizes the power cap, on the 5 V rail', () => {
    const segments = supplySegments(build(5.1))
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({ voltage: 5, ratingMa: 20000 })
    const totals = planFor(build(5.1)).totals!
    const full = zoneFullWhite(totals.supplies, totals.designCurrentMa)!
    expect(supplyCoverage(zoneSupplySegments(totals.supplies), full.fullWhiteMa, 'esp32', full.volts)!.ratingMa).toBe(20000)
  })

  it('leaves 12 V on 5 V LEDs, and anything past ten percent, in red', () => {
    for (const volts of [12, 5.6, 4.4]) {
      expect(railCards(build(volts)).map((card) => card.severity)).toEqual(['error'])
      expect(supplySegments(build(volts))).toEqual([])
    }
  })
})
