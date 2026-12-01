// A 24 V LED product is planned on its own rail: supply, capacitor, fuse, wire
// and every caption name 24 V, and nothing 5 V or 12 V is fed from it.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import PhysicalAssemblyDiagram from '../../components/BuildDiagram/PhysicalAssemblyDiagram'
import { boardProfileById } from '../boards/boardProfiles'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { injectionCapacitorFor, ledHighRailLabel } from '../power/ledRail'
import { boardPinForUse, boardPinLabelForUse, buildHardwareManifest } from '../hardwareManifest'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../parts/partCatalogue'
import { validatePartManifest, type PartManifest } from '../parts/manifest/partManifest'
import { ledOutputBlockIssue } from '../parts/manifest/ledOutputBlock'
import { stampLedProduct } from '../../state/output/ledProduct'
import type { StudioNode } from '../../state/graphStore'

afterEach(() => resetRegisteredPartsForTests())

const STRIP = 'test-ws2811-strip-24v-60'

/** A 24 V WS2811 strip: six LEDs to an addressed pixel, 60 mA a pixel at 24 V. */
function strip24(manifestVersion = 2): PartManifest {
  const source = JSON.parse(JSON.stringify(PART_CATALOGUE['ws2811-strip-12v-60'])) as PartManifest
  const copy = { ...source.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...source, copy, partId: STRIP, label: 'Test 24 V WS2811 strip', manifestVersion, revision: 1, categories: [],
    verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    ledOutput: { ...source.ledOutput!, supplyVolts: 24, ledsPerPixel: 6, pitchMm: 100 },
  }
}

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const S3 = 'esp32:esp32:esp32s3'
const board = () => node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' })
const output = (ledCount: number, extra: Record<string, unknown> = {}) =>
  node('out', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount }, STRIP)!, dataPin: 14, ...extra })

function planFor(nodes: StudioNode[]) {
  const exactBoard = boardProfileById('espressif-esp32-s3-devkitc-1')
  const manifest = buildHardwareManifest([board(), ...nodes], [], S3)
  const profile = ensureBuildProfile({ version: 1 })
  const plan = calculateElectricalPlan(manifest, profile, exactBoard)
  const items = manifest.primaryItems
  const connections = items.flatMap((item) => item.pins.map((pin) => ({
    id: `${item.id}:${pin.propertyKey}`, itemId: item.id, pinLabel: boardPinLabelForUse(exactBoard, pin),
    useLabel: pin.label, boardAnchorId: boardPinForUse(exactBoard, pin)?.anchorId,
  })))
  const sheet = () => renderToStaticMarkup(createElement(PhysicalAssemblyDiagram, {
    boardProfile: exactBoard, items, plan, connections, selectedItemId: 'controller', onSelectItem: () => undefined,
    exportScope: 'complete-build',
  } as never))
  return {
    manifest, plan, sheet,
    rows: buildConnectionRows(manifest.primaryItems, plan, exactBoard),
    bom: buildBomRows(manifest, plan, profile, exactBoard),
  }
}

describe('a 24 V LED product as a part', () => {
  it('is a valid manifest at format 2, and refused at format 1', () => {
    expect(ledOutputBlockIssue(strip24().ledOutput)).toBeNull()
    expect(ledOutputBlockIssue({ ...strip24().ledOutput, supplyVolts: 36 })).toMatch(/supplyVolts must be one of 5, 12, 24/)
    expect(validatePartManifest(strip24(), 'downloaded').status).toBe('ok')
    const low = validatePartManifest(strip24(1), 'downloaded')
    expect(low.status === 'invalid' && low.errors.join('\n')).toContain('needs format 2')
  })
})

describe('the planner on a 24 V rail', () => {
  it('plans the strip on a 24 V zone at its own current', () => {
    registerParts([strip24()], 'downloaded')
    const { manifest, plan } = planFor([output(100)])
    const item = manifest.primaryItems.find((candidate) => candidate.kind === 'matrix-output')!
    expect(item.supported).toBe(true)
    expect(item.facts.nominalVoltage).toBe(24)
    expect(plan.blockers.filter((issue) => issue.id !== 'exact-board')).toEqual([])
    expect(plan.outputs[0]).toEqual(expect.objectContaining({ nominalVoltage: 24, currentPerLedMa: 60, designCurrentMa: 6000 }))
    const supply = plan.totals!.supplies[0]
    expect(supply.voltage).toBe(24)
    expect(supply.recommendedWattage).toBe(Number(((supply.recommendedCurrentMa / 1000) * 24).toFixed(1)))
  })

  it('names 24 V in its advice and fits a 50 V capacitor', () => {
    registerParts([strip24()], 'downloaded')
    const { plan, rows, bom } = planFor([output(60)])
    const advice = plan.recommendations.join('\n')
    expect(advice).toMatch(/Never connect 24 V to the controller's 5 V or VIN pin/)
    expect(advice).toMatch(/never from the 24 V LED rail/)
    expect(advice).toMatch(/1000 uF, 50 V low-ESR electrolytic capacitor across \+24V and GND/)
    expect(injectionCapacitorFor(24)).toEqual({ partNumber: 'Panasonic EEU-FR1H102', ratedVolts: 50, rating: '1000 µF, 50 V' })
    expect(injectionCapacitorFor(36)).toBeUndefined()
    expect(rows.find((row) => row.purpose.startsWith('Level-shifter power')))
      .toEqual(expect.objectContaining({ fromTerminal: '5V / VIN', purpose: expect.stringMatching(/never the 24 V LED rail/) }))
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ fromTerminal: '+24V bus', toTerminal: 'Input' })]))
    expect(bom.find((row) => row.item.startsWith('Power-output electrolytic capacitor'))?.specification).toMatch(/1000 uF, 50 V.*EEU-FR1H102.*\+24V and GND/)
  })

  it('blocks the strip on a 12 V supply and accepts a 24 V one', () => {
    registerParts([strip24()], 'downloaded')
    const on = (voltage: number) => planFor([output(60), node('psu', 'PowerSupply', { voltage, ratedCurrentA: 10 })]).plan.blockers.map((issue) => issue.id)
    expect(on(12)).toContain('output:out:supply-voltage')
    expect(on(24)).not.toContain('output:out:supply-voltage')
  })

  it('never shares a zone with a 12 V or a 5 V strip', () => {
    registerParts([strip24()], 'downloaded')
    const { plan } = planFor([
      output(60),
      node('twelve', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount: 60 }, 'ws2815-strip-60')!, dataPin: 15 }),
      node('five', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount: 60 }, 'ws2812b-strip')!, dataPin: 16 }),
    ])
    expect(plan.totals!.supplies.map((supply) => supply.voltage).sort((a, b) => a - b)).toEqual([5, 12, 24])
  })
})

describe('the Build Diagram on a 24 V rail', () => {
  it('captions the LED rail +24V on the output card, the zone and the shared-nets note', () => {
    registerParts([strip24()], 'downloaded')
    const svg = planFor([output(60)]).sheet()
    expect(svg).toContain('LED +24V · fused supply')
    expect(svg).toContain('LED loads use the fused +24V bus')
    expect(svg).toContain('-led-24v-net')
    expect(svg).not.toContain('+12V')
  })

  it('still captions a 12 V rail +12V', () => {
    const twelve = node('out', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount: 60 }, 'ws2815-strip-60')!, dataPin: 14 })
    const svg = planFor([twelve]).sheet()
    expect(svg).toContain('LED +12V · fused supply')
    expect(svg).toContain('-led-12v-net')
    expect(svg).not.toContain('+24V')
  })
})

describe('naming the LED rail when no output is 5 V', () => {
  it('names each high rail by its own voltage', () => {
    expect(ledHighRailLabel([24])).toBe('+24V')
    expect(ledHighRailLabel([24, 12, 24])).toBe('+12V / +24V')
    expect(ledHighRailLabel([24, 5])).toBeUndefined()
    expect(ledHighRailLabel([])).toBeUndefined()
  })
})
