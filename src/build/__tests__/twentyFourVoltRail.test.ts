// A 24 V LED product is planned on its own rail: supply, capacitor, fuse, wire
// and every caption name 24 V, and nothing 5 V or 12 V is fed from it.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import PhysicalAssemblyDiagram from '../../components/BuildDiagram/PhysicalAssemblyDiagram'
import { peripheralPowerNet } from '../../components/BuildDiagram/physicalDiagramLayout'
import { boardProfileById } from '../boards/boardProfiles'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { calculateElectricalPlan } from '../power/electricalPlan'
import {
  backupDataInput, customLedRailVolts, injectionCapacitorFor, ledHighRailLabel, ledRailOptionsVolts, PLANNED_ONE_WIRE_CHIPSETS,
} from '../power/ledRail'
import { CHIPSET_WIRE } from '../ledDrivers'
import { CHIPSET_OPTIONS } from '../../state/output/chipsetOptions'
import { generateCpp } from '../../codegen/cppGenerator'
import { ledLoads } from '../power/powerCap'
import { controllerSettings, ledSupplyVolts } from '../controllerSettings'
import { isPropertyEnabled, libraryDefaults, propertyOptions } from '../../state/nodeLibrary'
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

describe('a Custom output that states its strip voltage', () => {
  const custom = (chipset: string, supplyVolts?: number) =>
    node('out', 'MatrixOutput', { form: 'strip', ledCount: 100, chipset, dataPin: 14, ...(supplyVolts === undefined ? {} : { supplyVolts }) })

  it('offers a choice only for a chipset sold at more than one voltage', () => {
    expect(ledRailOptionsVolts('WS2811')).toEqual([12, 5, 24])
    expect(ledRailOptionsVolts('WS2815')).toEqual([12])
    expect(ledRailOptionsVolts('WS2812B')).toEqual([5])
    expect(propertyOptions('MatrixOutput', 'supplyVolts', { chipset: 'WS2811' })).toEqual(['5', '12', '24'])
    expect(isPropertyEnabled('MatrixOutput', 'supplyVolts', { form: 'strip', chipset: 'WS2811' })).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'supplyVolts', { form: 'strip', chipset: 'WS2812B' })).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'supplyVolts', { form: 'strip', chipset: 'WS2815' })).toBe(false)
  })

  it('keeps an output saved before the setting on its chipset\'s usual rail', () => {
    expect(ledSupplyVolts('WS2811')).toBe(12)
    expect(ledSupplyVolts('WS2811', undefined, 0)).toBe(12)
    expect(ledSupplyVolts('WS2812B', undefined, 0)).toBe(5)
    expect(libraryDefaults('MatrixOutput').supplyVolts).toBe(0)
  })

  it('ignores a voltage the chipset is not sold at', () => {
    // Left behind by a WS2811 after the chipset was changed.
    expect(ledSupplyVolts('WS2812B', undefined, 24)).toBe(5)
    expect(ledSupplyVolts('WS2815', undefined, 5)).toBe(12)
    expect(customLedRailVolts('WS2811', 9)).toBe(12)
  })

  it('plans a 24 V WS2811 on a 24 V zone at 60 mA a pixel', () => {
    const { manifest, plan, bom } = planFor([custom('WS2811', 24)])
    expect(manifest.primaryItems.find((item) => item.kind === 'matrix-output')!.facts.nominalVoltage).toBe(24)
    expect(plan.outputs[0]).toEqual(expect.objectContaining({ nominalVoltage: 24, currentPerLedMa: 60, designCurrentMa: 6000 }))
    expect(plan.totals!.supplies.map((supply) => supply.voltage)).toEqual([24])
    expect(bom.find((row) => row.item.startsWith('Power-output electrolytic capacitor'))?.specification).toMatch(/50 V/)
  })

  it('plans a 5 V and an unset WS2811 on their own rails', () => {
    expect(planFor([custom('WS2811', 5)]).plan.totals!.supplies.map((supply) => supply.voltage)).toEqual([5])
    expect(planFor([custom('WS2811')]).plan.totals!.supplies.map((supply) => supply.voltage)).toEqual([12])
  })

  it('caps the firmware at the stated voltage, and checks the supply against it', () => {
    const nodes = [board(), custom('WS2811', 24)]
    expect(controllerSettings(nodes).volts).toBe(24)
    expect(ledLoads(nodes)[0]).toMatchObject({ volts: 24, fullWhiteMw: 100 * 60 * 24 })
    const wrong = [...nodes, node('psu', 'PowerSupply', { voltage: 12, ratedCurrentA: 10 })]
    expect(planFor(wrong.slice(1)).plan.blockers.map((issue) => issue.id)).toContain('output:out:supply-voltage')
  })

  it('leaves a named product on the product\'s own voltage', () => {
    registerParts([strip24()], 'downloaded')
    const props: Record<string, unknown> = { ...stampLedProduct({ form: 'strip', ledCount: 60 }, STRIP)!, supplyVolts: 5 }
    expect(ledSupplyVolts(props.chipset, props.partId, props.supplyVolts)).toBe(24)
    expect(isPropertyEnabled('MatrixOutput', 'supplyVolts', props)).toBe(false)
    expect(propertyOptions('MatrixOutput', 'supplyVolts', props)).toContain('24')
  })
})

describe('the chipsets sold on 12 V and 24 V rails', () => {
  const custom = (chipset: string, supplyVolts?: number) =>
    node('out', 'MatrixOutput', { form: 'strip', ledCount: 50, chipset, dataPin: 14, ...(supplyVolts === undefined ? {} : { supplyVolts }) })

  it('are offered, planned, and timed from FastLED\'s own figures', () => {
    for (const chipset of ['WS2813', 'WS2814', 'WS2818', 'UCS1903B', 'UCS2903']) {
      expect(CHIPSET_OPTIONS as readonly string[], chipset).toContain(chipset)
      expect(PLANNED_ONE_WIRE_CHIPSETS.has(chipset), chipset).toBe(true)
      expect(CHIPSET_WIRE[chipset]?.kind, chipset).toBe('clockless')
    }
    // T1 + T2 + T3 and the bytes a pixel takes, from the pinned led_timing.h.
    expect(CHIPSET_WIRE.WS2814).toEqual({ kind: 'clockless', bitNs: 1280, bitsPerLed: 32, resetUs: 300 })
    expect(CHIPSET_WIRE.WS2818).toEqual({ kind: 'clockless', bitNs: 1200, bitsPerLed: 24, resetUs: 300 })
    expect(CHIPSET_WIRE.UCS2903).toEqual({ kind: 'clockless', bitNs: 1250, bitsPerLed: 24, resetUs: 0 })
  })

  it('start on their usual rail and offer the others', () => {
    expect(ledRailOptionsVolts('WS2814')).toEqual([24, 12])
    expect(ledRailOptionsVolts('WS2818')).toEqual([12, 24])
    expect(ledRailOptionsVolts('WS2813')).toEqual([5])
    expect(ledSupplyVolts('WS2814')).toBe(24)
  })

  it('plans a WS2814 strip as four channels on 24 V', () => {
    const { manifest, plan, bom } = planFor([custom('WS2814')])
    expect(manifest.primaryItems.find((item) => item.kind === 'matrix-output')).toMatchObject({ supported: true, facts: { nominalVoltage: 24 } })
    expect(plan.outputs[0]).toEqual(expect.objectContaining({ nominalVoltage: 24, currentPerLedMa: 80, designCurrentMa: 4000 }))
    expect(bom.find((row) => row.item.startsWith('Power-output electrolytic capacitor'))?.specification).toMatch(/50 V/)
  })

  it('ties the backup data line of a WS2813 and a WS2818 to ground', () => {
    expect(backupDataInput('WS2813')).toBe('BI')
    expect(backupDataInput('WS2818')).toBe('BI')
    expect(backupDataInput('WS2814')).toBeUndefined()
    const { rows } = planFor([custom('WS2818', 24)])
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ fromTerminal: 'BI', toTerminal: 'GND' })]))
  })

  it('emits each as its own FastLED controller, and WS2814 with no RGBW call of the app\'s', () => {
    const sketch = (chipset: string) => generateCpp(
      [board(), node('fill', 'SolidColor', {}), custom(chipset)],
      [{ id: 'e', source: 'fill', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }] as never,
    )
    for (const chipset of ['WS2813', 'WS2814', 'WS2818', 'UCS1903B', 'UCS2903']) {
      expect(sketch(chipset), chipset).toContain(`FastLED.addLeds<${chipset}, DATA_PIN, `)
    }
    expect(sketch('WS2814')).not.toContain('.setRgbw(')
  })

  it('caps a 24 V WS2814 at 24 V in the sketch', () => {
    const cpp = generateCpp(
      [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1', powerLimit: true, milliamps: 2000 }), node('fill', 'SolidColor', {}), custom('WS2814')],
      [{ id: 'e', source: 'fill', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }] as never,
    )
    // The budget is rescaled for an LED past what FastLED's power model can state; the voltage is the rail's.
    expect(cpp).toMatch(/FastLED\.setMaxPowerInVoltsAndMilliamps\(24, \d+\);/)
    expect(cpp).not.toMatch(/setMaxPowerInVoltsAndMilliamps\((5|12),/)
  })

  it('keeps the Stereo VU Meter to 5 V chipsets with no backup data line', () => {
    const vu = (chipset: string) => buildHardwareManifest(
      [board(), node('vu', 'StereoVuMeter', { ...libraryDefaults('StereoVuMeter'), chipset })], [], S3,
    ).primaryItems.filter((item) => item.facts.pairedFixtureId === 'vu').map((item) => item.supported).join()
    expect(vu('WS2812B')).toBe('true,true')
    // Neither run is a supported item of the plan.
    expect(vu('WS2813')).not.toContain('true')
    expect(vu('WS2814')).not.toContain('true')
  })
})

describe('an LED rail converter that does not make 5 V', () => {
  const CONVERTER = 'test-24-to-12-converter'
  const converter = (): PartManifest => {
    const source = JSON.parse(JSON.stringify(PART_CATALOGUE['mean-well-sd-100b-5'])) as PartManifest
    const copy = { ...source.copy }
    delete copy.optionLabel
    delete copy.optionOrder
    return {
      ...source, copy, partId: CONVERTER, label: 'Test 24 V to 12 V converter', manifestVersion: 2, revision: 1,
      categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      powerConverter: { ...source.powerConverter!, outputSetV: 12 },
    }
  }
  const twelve = () => node('out', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount: 60 }, 'ws2815-strip-60')!, dataPin: 14 })

  it('makes a 12 V zone from a 24 V source for a 12 V strip', () => {
    registerParts([converter()], 'downloaded')
    const { plan } = planFor([twelve(), node('dc', 'PowerConverter', { partId: CONVERTER, sourceVoltage: 24 })])
    expect(plan.blockers.filter((issue) => issue.id !== 'exact-board')).toEqual([])
    expect(plan.totals!.supplies.map((supply) => supply.voltage)).toEqual([12])
    expect(plan.totals!.source?.voltage).toBe(24)
    const advice = plan.recommendations.join('\n')
    expect(advice).toMatch(/Use one Test 24 V to 12 V converter per 12 V distribution zone/)
    expect(advice).toMatch(/Set each converter to 12 V with a meter/)
    expect(advice).not.toMatch(/5 V distribution zone/)
  })

  it('blocks a 5 V strip on its 12 V rail', () => {
    registerParts([converter()], 'downloaded')
    const five = node('out', 'MatrixOutput', { ...stampLedProduct({ form: 'strip', ledCount: 60 }, 'ws2812b-strip')!, dataPin: 14 })
    const { plan } = planFor([five, node('dc', 'PowerConverter', { partId: CONVERTER, sourceVoltage: 24 })])
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'output:out:rail-voltage', detail: expect.stringMatching(/makes a 12 V LED rail. That voltage can damage the LEDs/) }),
    ]))
  })
})

describe('a peripheral that takes 24 V', () => {
  const fan = (supplyRail: string): PartManifest => ({
    ...(JSON.parse(JSON.stringify(PART_CATALOGUE['noctua-nf-a4x10-5v-pwm'])) as PartManifest),
    partId: 'test-24v-fan', label: 'Test 24 V fan', manifestVersion: 2, revision: 1, categories: [],
    verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    supplyRail: supplyRail as PartManifest['supplyRail'],
  })

  it('names its rail v24, a word earlier versions refuse', () => {
    expect(validatePartManifest(fan('v24'), 'downloaded').status).toBe('ok')
    expect(validatePartManifest(fan('v48'), 'downloaded').status).toBe('needs-newer-app')
  })

  it('is drawn on a +24V supply of its own, with the note that the controller cannot give it', () => {
    registerParts([fan('v24')], 'downloaded')
    const cooling = node('fan', 'CoolingFanOutput', { ...libraryDefaults('CoolingFanOutput'), partId: 'test-24v-fan' })
    const { manifest, sheet } = planFor([cooling])
    const item = manifest.primaryItems.find((entry) => entry.sourceNodeId === 'fan')!
    expect(peripheralPowerNet(item)).toBe('v24')
    const svg = sheet()
    expect(svg).toContain('data-net-stub="v24"')
    expect(svg).toContain('+24V is a separate supply, never the controller')
    expect(svg).not.toContain('+12V is a separate supply')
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
