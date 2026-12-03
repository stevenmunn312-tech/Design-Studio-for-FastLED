// Each LED output takes the source that makes its own rail: the converter
// that makes its voltage, or its supply directly (build/power/ledRailSource.ts).
// So a 24 V strip straight on a 24 V supply sits beside 5 V pixels behind a
// 24 V to 5 V converter, and converters of different rails share a build.
import { afterEach, describe, expect, it } from 'vitest'
import { boardProfileById } from '../boards/boardProfiles'
import { ensureBuildProfile } from '../buildProfile'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { railConverterFor } from '../power/ledRailSource'
import { buildHardwareManifest } from '../hardwareManifest'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../parts/partCatalogue'
import type { PartManifest } from '../parts/manifest/partManifest'
import type { StudioNode } from '../../state/graphStore'
import { ledRailDiagnostics } from '../../utils/ledRailValidation'

afterEach(() => resetRegisteredPartsForTests())

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const board = boardProfileById('espressif-esp32-s3-devkitc-1')
const supply = (voltage: number, ratedCurrentA = 20, id = 'psu') => node(id, 'PowerSupply', { voltage, ratedCurrentA })
/** 64 WS2812B pixels: 3.84 A at 5 V. */
const pixels = (extra: Record<string, unknown> = {}) =>
  node('pixels', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin: 14, ...extra })
/** A Custom WS2814 strip, which runs from 24 V. */
const strip24 = (extra: Record<string, unknown> = {}) =>
  node('strip', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2814', dataPin: 15, ...extra })
/** A Custom WS2815 strip, which runs from 12 V. */
const strip12 = (extra: Record<string, unknown> = {}) =>
  node('strip12', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2815', dataPin: 16, ...extra })
const buck = (sourceVoltage = 24, partId = 'mean-well-sd-100b-5', id = 'buck') =>
  node(id, 'PowerConverter', { partId, sourceVoltage })

const TWELVE = 'test-24-to-12-converter'
function twelveVoltConverter(): PartManifest {
  const source = JSON.parse(JSON.stringify(PART_CATALOGUE['mean-well-sd-100b-5'])) as PartManifest
  const copy = { ...source.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...source, copy, partId: TWELVE, label: 'Test 24 V to 12 V converter', manifestVersion: 2, revision: 1,
    categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    powerConverter: { ...source.powerConverter!, outputSetV: 12 },
  }
}

function planFor(nodes: StudioNode[]) {
  const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3')
  return calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
}

const zones = (plan: ReturnType<typeof planFor>) => plan.totals!.supplies.map((zone) => ({
  voltage: zone.voltage,
  converter: zone.converter?.partId ?? null,
  supply: zone.ownedSupply?.itemId ?? null,
  outputs: zone.outputIds,
}))

describe('choosing an LED output\'s source', () => {
  it('takes the converter that makes its rail, unless its own supply already is that rail', () => {
    const five = { outputV: 5, sourceV: 24 }
    expect(railConverterFor(5, [five], undefined)).toBe(five)
    expect(railConverterFor(5, [five], 24)).toBe(five)
    // A 5 V supply named for 5 V LEDs feeds them directly.
    expect(railConverterFor(5, [five], 5)).toBeUndefined()
    // A supply at neither voltage is the converter's problem to report, not a reason to skip it.
    expect(railConverterFor(5, [five], 12)).toBe(five)
    // No converter makes 24 V.
    expect(railConverterFor(24, [five], 24)).toBeUndefined()
    // A supply that is both the rail and the converter's source stays behind the converter.
    const isolated = { outputV: 12, sourceV: 12 }
    expect(railConverterFor(12, [isolated], 12)).toBe(isolated)
  })
})

describe('a 24 V strip on the supply beside 5 V pixels behind a buck', () => {
  const bench = (rating = 20) => [
    supply(24, rating),
    buck(),
    pixels({ poweredBy: 'psu' }),
    strip24({ poweredBy: 'psu' }),
  ]

  it('plans a converter zone for the pixels and a direct zone for the strip, on one source', () => {
    const plan = planFor(bench())
    expect(plan.blockers).toEqual([])
    expect(zones(plan)).toEqual([
      { voltage: 5, converter: 'mean-well-sd-100b-5', supply: null, outputs: ['output:pixels'] },
      { voltage: 24, converter: null, supply: 'power-supply:psu', outputs: ['output:strip'] },
    ])
    expect(plan.totals!.source).toEqual(expect.objectContaining({ voltage: 24, ownedSupply: expect.objectContaining({ itemId: 'power-supply:psu' }) }))
    expect(plan.warnings.map((issue) => issue.id)).not.toContain('power-converter:buck:rail-unused')
  })

  it('counts the strip beside the converters against the supply they share', () => {
    const plan = planFor(bench(2))
    const warning = plan.warnings.find((issue) => issue.id === 'power-supply:psu:source-undersized')
    expect(warning?.detail).toMatch(/^The converters and LED String 2 draw up to /)
    expect(warning?.detail).toMatch(/which is rated 2 A/)
  })

  it('raises no Graph Health card for either output', () => {
    const nodes = [node('board', 'Board'), ...bench()]
    for (const id of ['pixels', 'strip']) {
      expect(ledRailDiagnostics(nodes.find((candidate) => candidate.id === id)!, nodes, id)).toEqual([])
    }
  })
})

describe('converters of different rails', () => {
  it('gives each output the converter that makes its voltage, and advises on each', () => {
    registerParts([twelveVoltConverter()], 'downloaded')
    const plan = planFor([
      supply(24),
      buck(),
      buck(24, TWELVE, 'twelve'),
      pixels({ poweredBy: 'psu' }),
      strip12({ poweredBy: 'psu' }),
    ])
    expect(plan.blockers).toEqual([])
    expect(zones(plan)).toEqual([
      { voltage: 5, converter: 'mean-well-sd-100b-5', supply: null, outputs: ['output:pixels'] },
      { voltage: 12, converter: TWELVE, supply: null, outputs: ['output:strip12'] },
    ])
    const advice = plan.recommendations.join('\n')
    expect(advice).toMatch(/per 5 V distribution zone/)
    expect(advice).toMatch(/Use one Test 24 V to 12 V converter per 12 V distribution zone/)
    expect(advice).toMatch(/Set each Test 24 V to 12 V converter to 12 V with a meter/)
    // Both are isolated Mean Well bodies: one bonding sentence, not two.
    expect(advice.match(/Bond every isolated converter output/g)).toHaveLength(1)
  })

  it('still refuses two models that make the same rail', () => {
    const plan = planFor([pixels(), buck(12, 'mean-well-sd-100a-5', 'a'), buck(24, 'mean-well-sd-100b-5', 'b')])
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'rail-converter-part-types', detail: expect.stringMatching(/both make the 5 V LED rail/) }),
    ]))
  })
})

describe('a 5 V supply named for 5 V pixels beside a 5 V converter', () => {
  it('feeds the pixels directly and says the converter feeds nothing', () => {
    const plan = planFor([supply(5), buck(), pixels({ poweredBy: 'psu' })])
    expect(plan.blockers).toEqual([])
    expect(zones(plan)).toEqual([{ voltage: 5, converter: null, supply: 'power-supply:psu', outputs: ['output:pixels'] }])
    expect(plan.totals!.source).toBeUndefined()
    expect(plan.warnings.map((issue) => issue.id)).toContain('power-converter:buck:rail-unused')
  })
})

describe('a strip on a supply no source fits', () => {
  it('is refused in the plan and in Graph Health, naming the converters\' rails', () => {
    const nodes = [node('board', 'Board'), supply(24), buck(), strip12({ poweredBy: 'psu' })]
    const plan = planFor(nodes.slice(1))
    expect(plan.blockers.map((issue) => issue.id)).toContain('output:strip12:supply-voltage')
    const [card] = ledRailDiagnostics(nodes[3], nodes, 'strip12')
    expect(card).toMatchObject({ id: 'strip12-led-rail-converter', severity: 'error' })
    expect(card.message).toMatch(/psu is a 24 V supply, and the converters on the bench make 5 V/)
  })
})
