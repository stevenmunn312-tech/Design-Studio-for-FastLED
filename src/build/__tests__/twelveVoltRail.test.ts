import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../boards/boardProfiles'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { backupDataInput, injectionCapacitorFor, PLANNED_ONE_WIRE_CHIPSETS } from '../power/ledRail'
import { buildHardwareManifest } from '../hardwareManifest'
import { partById } from '../parts/partCatalogue'
import { stampLedProduct } from '../../state/output/ledProduct'
import type { StudioNode } from '../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const S3 = 'esp32:esp32:esp32s3'
const board = () => node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' })

function product(id: string, partId: string, ledCount: number, extra: Record<string, unknown> = {}): StudioNode {
  return node(id, 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount }, partId)!, dataPin: 14, ...extra })
}

function planFor(nodes: StudioNode[]) {
  const exactBoard = boardProfileById('espressif-esp32-s3-devkitc-1')
  const manifest = buildHardwareManifest([board(), ...nodes], [], S3)
  const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), exactBoard)
  return {
    manifest,
    plan,
    rows: buildConnectionRows(manifest.primaryItems, plan, exactBoard),
    bom: buildBomRows(manifest, plan, ensureBuildProfile({ version: 1 }), exactBoard),
  }
}

describe('the three 12 V products', () => {
  it('are catalogued with their rail, current and pixel geometry', () => {
    expect(partById('ws2815-strip-60')?.ledOutput).toEqual(expect.objectContaining({
      chipset: 'WS2815', supplyVolts: 12, fullWhiteMa: 25, pitchMm: 16.7, maxCount: 300, colorOrder: 'GRB',
    }))
    expect(partById('ws2811-strip-12v-60')?.ledOutput).toEqual(expect.objectContaining({
      chipset: 'WS2811', supplyVolts: 12, fullWhiteMa: 60, pitchMm: 50, maxCount: 100, ledsPerPixel: 3,
    }))
    expect(partById('ws2811-bullet-string-12mm')?.ledOutput).toEqual(expect.objectContaining({
      chipset: 'WS2811', supplyVolts: 12, fullWhiteMa: 25, count: 50,
    }))
  })

  it.each(['ws2815-strip-60', 'ws2811-strip-12v-60', 'ws2811-bullet-string-12mm'])('%s is drawn on a 12 V rail', (partId) => {
    const { manifest, plan } = planFor([product('out', partId, 50)])
    const item = manifest.primaryItems.find((candidate) => candidate.kind === 'matrix-output')!
    expect(item.supported).toBe(true)
    expect(item.facts.nominalVoltage).toBe(12)
    expect(plan.blockers.filter((issue) => issue.id !== 'exact-board')).toEqual([])
    expect(plan.totals?.supplies.map((supply) => supply.voltage)).toEqual([12])
  })
})

describe('the planner on a 12 V rail', () => {
  it('plans every one-wire chipset it draws, and a WS2815 alone carries a backup data line', () => {
    expect([...PLANNED_ONE_WIRE_CHIPSETS]).toEqual(expect.arrayContaining(['WS2811', 'WS2815']))
    expect(backupDataInput('WS2815')).toBe('BI')
    expect(backupDataInput('WS2811')).toBeUndefined()
    expect(backupDataInput('WS2812B')).toBeUndefined()
  })

  it('sizes a 300-pixel WS2815 run per pixel at 12 V: 7.5 A, two end feeds, a 12 V supply', () => {
    const { plan } = planFor([product('out', 'ws2815-strip-60', 300)])
    const output = plan.outputs[0]
    expect(output).toEqual(expect.objectContaining({ nominalVoltage: 12, currentPerLedMa: 25, designCurrentMa: 7500 }))
    expect(output.injections.map((injection) => injection.role)).toEqual(['start', 'end'])
    // 60 LEDs/m from the product's own 16.7 mm pitch.
    expect(output.estimatedDensityPerMeter).toBe(60)
    const supply = plan.totals!.supplies[0]
    expect(supply.voltage).toBe(12)
    expect(supply.recommendedWattage).toBe(Number(((supply.recommendedCurrentMa / 1000) * 12).toFixed(1)))
  })

  it('counts a 12 V WS2811 strip per three-LED pixel at 60 mA, 20 pixels a metre', () => {
    const { plan } = planFor([product('out', 'ws2811-strip-12v-60', 100)])
    expect(plan.outputs[0]).toEqual(expect.objectContaining({ designCurrentMa: 6000, estimatedDensityPerMeter: 20, physicalLengthMm: 5000 }))
    expect(plan.recommendations.join('\n')).toMatch(/3-LED segment drawing 60 mA/)
  })

  it('never puts a 5 V strip and a 12 V strip on one zone', () => {
    const { plan } = planFor([
      product('twelve', 'ws2815-strip-60', 60),
      product('five', 'ws2812b-strip', 60, { dataPin: 15 }),
    ])
    const supplies = plan.totals!.supplies
    expect(supplies.map((supply) => supply.voltage).sort()).toEqual([12, 5])
    for (const supply of supplies) {
      const voltages = plan.outputs.filter((output) => supply.outputIds.includes(output.itemId)).map((output) => output.nominalVoltage)
      expect(new Set(voltages)).toEqual(new Set([supply.voltage]))
    }
    // Watts are summed per zone, at each zone's own voltage.
    expect(plan.totals!.recommendedSupplyWattage).toBe(Number(supplies.reduce((sum, supply) => sum + supply.recommendedWattage, 0).toFixed(1)))
  })

  it('gives a 12 V strip its own 12 V supply beside a 5 V rail converter, and says the converter feeds nothing', () => {
    const { plan } = planFor([
      product('out', 'ws2815-strip-60', 60),
      node('sd', 'PowerConverter', { partId: 'mean-well-sd-100a-5', sourceVoltage: 12 }),
    ])
    expect(plan.blockers.map((issue) => issue.id)).not.toContain('output:out:rail-voltage')
    expect(plan.totals!.supplies.map((supply) => [supply.voltage, Boolean(supply.converter)])).toEqual([[12, false]])
    expect(plan.totals!.source).toBeUndefined()
    expect(plan.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'power-converter:sd:rail-unused', detail: expect.stringMatching(/makes a 5 V LED rail, and no LED output runs from 5 V/) }),
    ]))
  })

  it('blocks a 5 V strip on a 12 V supply, and a 12 V strip on a 5 V one', () => {
    const on = (partId: string, voltage: number) => planFor([
      product('out', partId, 60),
      node('psu', 'PowerSupply', { voltage, ratedCurrentA: 10 }),
    ]).plan.blockers.map((issue) => issue.id)
    expect(on('ws2812b-strip', 12)).toContain('output:out:supply-voltage')
    expect(on('ws2815-strip-60', 5)).toContain('output:out:supply-voltage')
    expect(on('ws2815-strip-60', 12)).not.toContain('output:out:supply-voltage')
  })

  it('feeds the controller from the 12 V LED supply through the buck, and sizes the supply for both', () => {
    const { plan, rows, bom } = planFor([
      product('out', 'ws2815-strip-60', 120),
      node('buck', 'PowerConverter', { partId: 'lm2596-buck-module', sourceVoltage: 12 }),
    ])
    const supply = plan.totals!.supplies[0]
    expect(plan.controllerSupply?.sourceSupplyId).toBe(supply.id)
    expect(supply.controllerInputMa).toBe(plan.controllerSupply!.inputCurrentMa)
    // 3 A of LEDs plus the buck's 1.04 A rated input, with 20% headroom.
    expect(supply.recommendedCurrentMa).toBeGreaterThanOrEqual(Math.ceil((3000 + 1042) * 1.2))
    // The buck's trunk is its own: the LED trunk stays sized for the LEDs.
    expect(supply.trunk.designCurrentMa).toBe(3000)
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: '12 V PSU 1', fromTerminal: '+V', toTerminal: 'Input', purpose: expect.stringMatching(/ahead of the LED main fuse/) }),
    ]))
    expect(bom.find((row) => row.item === 'Recommended 12 V DC power supply 1')?.specification).toMatch(/controller converter's .* rated input/)
  })

  it("warns when a buck is set to another source than the 12 V LED rail", () => {
    const { plan } = planFor([
      product('out', 'ws2815-strip-60', 60),
      node('buck', 'PowerConverter', { partId: 'lm2596-buck-module', sourceVoltage: 24 }),
    ])
    expect(plan.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'power-converter:buck:led-rail-source', detail: expect.stringMatching(/set its source voltage to 12 V/) }),
    ]))
  })

  it('tells a USB-powered controller never to take 12 V on its 5 V pin', () => {
    const { plan } = planFor([product('out', 'ws2815-strip-60', 60)])
    expect(plan.recommendations.join('\n')).toMatch(/Never connect 12 V to the controller's 5 V or VIN pin/)
  })
})

describe('the 12 V connection list and parts list', () => {
  it('powers the level shifter from the controller 5 V pin, never the 12 V rail', () => {
    const { rows } = planFor([product('out', 'ws2815-strip-60', 60)])
    const shifterPower = rows.find((row) => row.purpose.startsWith('Level-shifter power'))
    expect(shifterPower).toEqual(expect.objectContaining({ fromTerminal: '5V / VIN', purpose: expect.stringMatching(/never the 12 V LED rail/) }))
    expect(rows.some((row) => row.fromTerminal === '+12V bus' && row.to.includes('level shifter'))).toBe(false)
  })

  it('keeps the level shifter on a 5 V zone when the build has one', () => {
    const { rows } = planFor([
      product('twelve', 'ws2815-strip-60', 60),
      product('five', 'ws2812b-strip', 60, { dataPin: 15 }),
    ])
    expect(rows.find((row) => row.purpose === 'Level-shifter power')).toEqual(expect.objectContaining({ fromTerminal: '+5V bus', from: expect.stringMatching(/^5 V PSU/) }))
  })

  it('ties a WS2815 BI to ground and feeds +12V through a 25 V capacitor', () => {
    const { rows, bom } = planFor([product('out', 'ws2815-strip-60', 60)])
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: 'BI', toTerminal: 'GND', purpose: expect.stringMatching(/first pixel/) }),
      expect.objectContaining({ fromTerminal: '+12V bus', toTerminal: 'Input' }),
      expect.objectContaining({ fromTerminal: '+', toTerminal: '+12V' }),
    ]))
    expect(rows.some((row) => row.to.includes('6.3 V'))).toBe(false)
    const capacitor = bom.find((row) => row.item.startsWith('Power-output electrolytic capacitor'))
    expect(capacitor?.specification).toMatch(/1000 uF, 25 V.*EEU-FR1E102.*\+12V and GND/)
  })

  it('draws no BI row for a WS2811', () => {
    const { rows } = planFor([product('out', 'ws2811-strip-12v-60', 20)])
    expect(rows.some((row) => row.fromTerminal === 'BI')).toBe(false)
  })

  it('lists a capacitor per rail when 5 V and 12 V zones share a build', () => {
    const { bom } = planFor([
      product('twelve', 'ws2815-strip-60', 60),
      product('five', 'ws2812b-strip', 60, { dataPin: 15 }),
    ])
    const capacitors = bom.filter((row) => row.item.startsWith('Power-output electrolytic capacitor'))
    expect(capacitors.map((row) => row.item)).toEqual([
      'Power-output electrolytic capacitor (5 V zones)',
      'Power-output electrolytic capacitor (12 V zones)',
    ])
  })

  it('rates the bulk capacitor at twice the rail or more', () => {
    expect(injectionCapacitorFor(5)?.ratedVolts).toBe(6.3)
    expect(injectionCapacitorFor(12)?.ratedVolts).toBe(25)
    expect(injectionCapacitorFor(24)?.ratedVolts).toBe(50)
    expect(injectionCapacitorFor(36)).toBeUndefined()
  })
})
