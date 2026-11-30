import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import PhysicalAssemblyDiagram from '../../../components/BuildDiagram/PhysicalAssemblyDiagram'
import type { StudioNode } from '../../../state/graphStore'
import { powerSupplyPart, powerSupplyPartFacts, powerSupplyRating } from '../../../state/peripherals/powerSupply'
import { boardPinForUse, boardPinLabelForUse, buildHardwareManifest } from '../../hardwareManifest'
import { boardProfileById } from '../../boards/boardProfiles'
import { ensureBuildProfile } from '../../buildProfile'
import { partById } from '../../parts/partCatalogue'
import { partOptionsFor, resolvePartIdentity } from '../../parts/partOptions'
import { unknownPartId } from '../../parts/partResolution'
import { calculateElectricalPlan } from '../electricalPlan'

// A Power Supply that names an exact catalogue part (the Mean Well LRS-350-5
// and LRS-350-12) takes its output and rating from the datasheet; one that
// names none is still the user's own, rated off its label.

const BOARD = boardProfileById('espressif-esp32-s3-devkitc-1')!

function node(id: string, nodeType: string, properties: Record<string, unknown>, label?: string): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: label ?? nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const strip = (id: string, chipset: string, extra: Record<string, unknown> = {}) =>
  node(id, 'MatrixOutput', { form: 'strip', ledCount: 300, chipset, dataPin: 14, ...extra })

function plan(nodes: StudioNode[]) {
  const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3')
  return { manifest, plan: calculateElectricalPlan(manifest, ensureBuildProfile(undefined), BOARD) }
}

function sheet(nodes: StudioNode[]): string {
  const { manifest, plan: electrical } = plan(nodes)
  const items = manifest.primaryItems
  const connections = items.flatMap((item) => item.pins.map((pin) => ({
    id: `${item.id}:${pin.propertyKey}`, itemId: item.id, pinLabel: boardPinLabelForUse(BOARD, pin),
    useLabel: pin.label, boardAnchorId: boardPinForUse(BOARD, pin)?.anchorId,
  })))
  return renderToStaticMarkup(createElement(PhysicalAssemblyDiagram, {
    boardProfile: BOARD, items, plan: electrical, connections, selectedItemId: 'controller', onSelectItem: () => undefined,
    exportScope: 'complete-build',
  }))
}

describe('catalogue power supplies', () => {
  it('are the Power Supply options, in shelf order, and a supply naming none is the user\'s own', () => {
    expect(partOptionsFor('PowerSupply').map((option) => option.id)).toEqual(['mean-well-lrs-350-5', 'mean-well-lrs-350-12'])
    expect(resolvePartIdentity('PowerSupply', { voltage: 5, ratedCurrentA: 10 })).toBeNull()
    expect(resolvePartIdentity('PowerSupply', { partId: 'mean-well-lrs-350-12' })?.option.id).toBe('mean-well-lrs-350-12')
    expect(unknownPartId('PowerSupply', {})).toBeNull()
    expect(unknownPartId('PowerSupply', { partId: 'mean-well-hlg-600h-12' })).toBe('mean-well-hlg-600h-12')
  })

  it('carry the LRS-350 datasheet facts', () => {
    const five = partById('mean-well-lrs-350-5')?.powerSupply
    const twelve = partById('mean-well-lrs-350-12')?.powerSupply
    expect(five).toEqual(expect.objectContaining({ outputV: 5, ratedCurrentMa: 60000, outputAdjustMinV: 4.5, outputAdjustMaxV: 5.5 }))
    expect(twelve).toEqual(expect.objectContaining({ outputV: 12, ratedCurrentMa: 29000, outputAdjustMinV: 10.2, outputAdjustMaxV: 13.8 }))
    for (const spec of [five!, twelve!]) {
      expect(spec.inputRangesVac).toEqual([[90, 132], [180, 264]])
      expect(spec.inputRangeSwitch).toBe(true)
      expect(spec.terminals).toEqual(['L', 'N', 'FG', '-V', '-V', '-V', '+V', '+V', '+V'])
      // One screw per terminal, left to right along the block on the render's top edge.
      const positions = spec.terminalPositions!
      expect(positions).toHaveLength(9)
      positions.slice(1).forEach(([x, y], index) => {
        expect(x).toBeGreaterThan(positions[index][0])
        expect(y).toBeCloseTo(positions[0][1], 3)
      })
      expect(positions[0][1]).toBeLessThan(0.1)
    }
    expect(partById('mean-well-lrs-350-5')?.dimensionsMm).toEqual({ width: 115, height: 215 })
  })

  it('rate a supply from the part, whatever figures the node holds', () => {
    expect(powerSupplyPartFacts('mean-well-lrs-350-5')).toEqual({ voltage: 5, ratedCurrentA: 60 })
    expect(powerSupplyPartFacts('mean-well-lrs-350-12')).toEqual({ voltage: 12, ratedCurrentA: 29 })
    expect(powerSupplyRating({ partId: 'mean-well-lrs-350-5', voltage: 12, ratedCurrentA: 2 }))
      .toEqual({ voltage: 5, ratedCurrentA: 60, wattage: 300 })
    expect(powerSupplyRating({ partId: 'mean-well-lrs-350-12' })).toEqual({ voltage: 12, ratedCurrentA: 29, wattage: 348 })
    // The user's own supply and a part this version lacks keep the typed figures.
    expect(powerSupplyPart({ voltage: 5, ratedCurrentA: 10 })).toBeNull()
    expect(powerSupplyRating({ partId: '', voltage: 5, ratedCurrentA: 10 })).toEqual({ voltage: 5, ratedCurrentA: 10, wattage: 50 })
    expect(powerSupplyRating({ partId: 'not-a-part', voltage: 24, ratedCurrentA: 4 })).toEqual({ voltage: 24, ratedCurrentA: 4, wattage: 96 })
  })

  it('size a 5 V zone to the LRS-350-5 and name the part in the plan', () => {
    const { manifest, plan: result } = plan([
      node('psu', 'PowerSupply', { partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentA: 60 }),
      strip('a', 'WS2812B'),
    ])
    expect(manifest.primaryItems.find((item) => item.kind === 'power-supply')?.facts)
      .toEqual({ partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentMa: 60000, wattage: 300 })
    expect(result.totals?.supplies).toEqual([expect.objectContaining({
      ownedSupply: expect.objectContaining({ partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentMa: 60000 }),
      outputIds: ['output:a'],
    })])
    expect(result.blockers.filter((issue) => issue.id.includes('supply'))).toEqual([])
  })

  it('feed SD-100A-5 rail converters from the LRS-350-12, and block a 5 V output put on it directly', () => {
    // A 12 V LED rail is planned separately; today a 12 V supply feeds 5 V LEDs through rail converters.
    const twelve = node('psu', 'PowerSupply', { partId: 'mean-well-lrs-350-12', voltage: 12, ratedCurrentA: 29 })
    const converter = node('conv', 'PowerConverter', { partId: 'mean-well-sd-100a-5', sourceVoltage: 12 })
    const sourced = plan([twelve, converter, strip('a', 'WS2812B')]).plan
    expect(sourced.totals?.source?.ownedSupply).toEqual(expect.objectContaining({ partId: 'mean-well-lrs-350-12', voltage: 12, ratedCurrentMa: 29000 }))
    expect(sourced.blockers.filter((issue) => issue.id.includes('supply') || issue.id.includes('source'))).toEqual([])
    const direct = plan([twelve, strip('a', 'WS2812B')]).plan
    expect(direct.blockers.find((issue) => issue.id.endsWith(':supply-voltage'))?.detail).toMatch(/is a 12 V supply/)
  })

  it('draw the part\'s own terminal block and the mains-side notes, and route no mains wire', () => {
    const svg = sheet([
      node('psu', 'PowerSupply', { partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentA: 60 }),
      strip('a', 'WS2812B'),
    ])
    expect(svg).toContain('data-component-render="mean-well-lrs-350-5"')
    expect(svg).not.toContain('data-component-render="5v-psu"')
    for (const terminal of ['L', 'N', 'FG']) expect(svg).not.toContain(`-mains-${terminal}"`)
    expect(svg).toContain('MAINS SIDE · 90-132 / 180-264 VAC BY SWITCH')
    expect(svg).toContain('Set the 115/230 VAC switch')
    expect(svg).toContain('L, N and FG are mains: for a licensed electrician')
    expect(svg).not.toContain('earth FG (green) first')
    expect(svg).toContain('Set +V ADJ. to 5 V with a meter before connecting the LEDs (4.5-5.5 V).')
    expect(svg).toContain('MEAN WELL LRS-350-5 5 V')
  })

  it('leave the user\'s own supply drawn as before', () => {
    const svg = sheet([node('psu', 'PowerSupply', { voltage: 5, ratedCurrentA: 60 }), strip('a', 'WS2812B')])
    expect(svg).toContain('data-component-render="5v-psu"')
    expect(svg).not.toContain('data-catalogue-supply-mains')
    expect(svg).toContain('YOUR SUPPLY 5 V')
  })
})
