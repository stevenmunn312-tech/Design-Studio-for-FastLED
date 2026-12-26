import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../../boards/boardProfiles'
import { ensureBuildProfile } from '../../buildProfile'
import { calculateElectricalPlan, injectionLocation, planProblems } from '../electricalPlan'
import { buildHardwareManifest } from '../../hardwareManifest'
import type { StudioNode } from '../../../state/graphStore'

function outputNode(width = 16, height = 16, extra: Record<string, unknown> = {}): StudioNode {
  return {
    id: 'out',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'Matrix Output',
      nodeType: 'MatrixOutput',
      category: 'output',
      properties: { width, height, chipset: 'WS2812B', dataPin: 14, ...extra },
      inputs: [],
      outputs: [],
    },
  } as unknown as StudioNode
}

function boardNode(properties: Record<string, unknown>): StudioNode {
  return {
    id: 'board',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'Board', nodeType: 'Board', category: 'output',
      properties, inputs: [], outputs: [],
    },
  } as unknown as StudioNode
}

describe('electricalPlan', () => {
  it('generates the complete recommendation from graph hardware before board confirmation', () => {
    const manifest = buildHardwareManifest([outputNode()], [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile(undefined), undefined)

    expect(plan.status).toBe('blocked')
    expect(plan.blockers.map((entry) => entry.id)).toEqual(['exact-board'])
    expect(plan.requirementsCalculatedText).toBe('waiting for exact-board confirmation')
    expect(plan.outputs).toEqual([
      expect.objectContaining({
        pixelCount: 256,
        designCurrentMa: 15360,
        recommendedFeedCount: 3,
        pixelsPerFeed: 128,
        branchDesignCurrentMa: 7680,
        recommendedSupplyCurrentMa: 20000,
        conductor: expect.objectContaining({ awg: 16, crossSectionMm2: 1.3 }),
        connectorMinimumMa: 15000,
        fuse: expect.objectContaining({ ratingMa: 15000 }),
        injections: [
          expect.objectContaining({ role: 'start', designCurrentMa: 3840, maximumCurrentMa: 5000, positionMm: 0, ledIndex: 1, fuse: expect.objectContaining({ ratingMa: 7500 }) }),
          expect.objectContaining({ role: 'center', designCurrentMa: 7680, maximumCurrentMa: 10000, positionMm: 2134, ledIndex: 129, fuse: expect.objectContaining({ ratingMa: 15000 }) }),
          expect.objectContaining({ role: 'end', designCurrentMa: 3840, maximumCurrentMa: 5000, positionMm: 4267, ledIndex: 256, fuse: expect.objectContaining({ ratingMa: 7500 }) }),
        ],
      }),
    ])
    expect(plan.unresolved).toEqual([])
    // A 16 x 16 panel is about 16 cm across; its feeds are named by the LED
    // they land on, never by metres of an assumed 60/m strip.
    expect(plan.outputs[0].injections.map(injectionLocation)).toEqual(['LED 1', 'LED 129', 'LED 256'])
  })

  it('names a power-plan problem in readiness instead of blaming the board', () => {
    const converter = {
      id: 'rail',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: 'Rail converter', nodeType: 'PowerConverter', category: 'input',
        properties: { partId: 'mean-well-sd-100b-5', sourceVoltage: 12 }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    const manifest = buildHardwareManifest([outputNode(), converter], [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), boardProfileById('espressif-esp32-s3-devkitc-1'))

    expect(planProblems(plan).map((entry) => entry.id)).toEqual(['power-converter:rail:source-voltage'])
    expect(plan.requirementsCalculatedText).toContain('generated from graph with build-rules-')
    expect(plan.powerReadyText).toBe('blocked by 1 power-plan problem listed under Fix before building')
    expect(plan.powerReadyPasses).toBe(false)
  })

  it('gives an unsupported part its own reason rather than the LED chipset advice', () => {
    const trigger = {
      id: 'pd',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: 'PD trigger', nodeType: 'PdTriggerSource', category: 'input',
        properties: { partId: 'zy12pdn-usb-c-pd-trigger', requestedVoltage: '7' }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    const manifest = buildHardwareManifest([outputNode(), trigger], [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), boardProfileById('espressif-esp32-s3-devkitc-1'))
    const [problem] = planProblems(plan)

    expect(problem.detail).toBe('7 V is not a voltage this trigger can request.')
    expect(problem.detail).not.toContain('chipset')
  })

  it('becomes ready immediately after exact-board confirmation', () => {
    const manifest = buildHardwareManifest([outputNode()], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const profile = ensureBuildProfile({ version: 1 })
    const plan = calculateElectricalPlan(manifest, profile, board)

    expect(plan.status).toBe('calculated')
    expect(plan.requirementsCalculatedText).toContain('generated from graph with build-rules-')
    expect(plan.controllerPowerPath).toBe('USB-C power (controller only)')
    expect(plan.powerReadyPasses).toBe(true)
    expect(plan.powerReadyText).toContain('recommended supply')
  })

  it('splits large matrices into practical feeds and multiple supplies automatically', () => {
    const manifest = buildHardwareManifest([outputNode(64, 64)], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.outputs[0]).toEqual(expect.objectContaining({
      pixelCount: 4096,
      designCurrentMa: 245760,
      recommendedFeedCount: 26,
      pixelsPerFeed: 166,
    }))
    expect(plan.totals).toEqual(expect.objectContaining({
      recommendedSupplyCurrentMa: 310000,
      recommendedSupplyWattage: 1550,
      recommendedSupplyCount: 4,
      headroomPercent: 20,
    }))
    expect(plan.outputs[0].injections[0]).toEqual(expect.objectContaining({ role: 'start', designCurrentMa: 4980, conductor: expect.objectContaining({ awg: 18 }) }))
    expect(plan.outputs[0].injections[1]).toEqual(expect.objectContaining({ role: 'center', designCurrentMa: 9960, conductor: expect.objectContaining({ awg: 16 }) }))
    expect(plan.outputs[0].injections.every((injection) => injection.designCurrentMa <= injection.maximumCurrentMa)).toBe(true)
    // 5% of the 5 V rail, the reviewed branch allowance.
    expect(plan.outputs[0].injections.every((injection) => (injection.conductor?.voltageDrop ?? Infinity) <= 0.25)).toBe(true)
    expect(plan.totals?.supplies.every((supply) => supply.recommendedCurrentMa <= 100000)).toBe(true)
  })

  // The strip's own +5 V copper joins every feed along it, so one output on
  // two supplies would parallel them.
  it('keeps every feed of an output on one supply when the output fits one', () => {
    const second = { ...outputNode(20, 10, { dataPin: 15 }), id: 'out2' } as StudioNode
    const manifest = buildHardwareManifest([outputNode(64, 20), second], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.outputs).toHaveLength(2)
    for (const output of plan.outputs) {
      expect(new Set(output.injections.map((injection) => injection.supplyId)).size, output.title).toBe(1)
    }
    expect(plan.warnings.some((warning) => warning.id.endsWith(':supply-zone-cuts'))).toBe(false)
  })

  it('gives an output too large for one supply a run of feeds on each, and says where to cut +5 V', () => {
    const manifest = buildHardwareManifest([outputNode(64, 64)], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
    const zones = plan.outputs[0].injections.map((injection) => injection.supplyId)

    // Each zone appears as one unbroken run along the chain.
    const runs = zones.filter((zone, index) => zone !== zones[index - 1])
    expect(new Set(runs).size).toBe(runs.length)
    expect(runs.length).toBe(plan.totals?.recommendedSupplyCount)

    const cuts = plan.warnings.find((warning) => warning.id.endsWith(':supply-zone-cuts'))
    expect(cuts?.severity).toBe('warning')
    // One cut at each change of zone, after the last LED the earlier zone feeds.
    const expected: number[] = []
    let leds = 0
    plan.outputs[0].injections.forEach((injection, index) => {
      if (index > 0 && zones[index] !== zones[index - 1]) expected.push(leds)
      leds += injection.pixelCount
    })
    expect(expected).toHaveLength(runs.length - 1)
    for (const led of expected) expect(cuts?.detail).toContain(`LED ${led}`)
  })

  it('never changes sizing for the firmware cap', () => {
    const manifest = buildHardwareManifest([
      boardNode({ powerLimit: true, milliamps: 9000 }),
      outputNode(16, 16),
    ], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.outputs[0]?.operatingCurrentCapMa).toBe(9000)
    expect(plan.outputs[0]?.designCurrentMa).toBe(15360)
    expect(plan.outputs[0]?.recommendedSupplyCurrentMa).toBe(20000)
    expect(plan.outputs[0]?.injections.map((injection) => injection.fuse.ratingMa)).toEqual([7500, 15000, 7500])
    expect(plan.totals?.recommendedSupplyCurrentMa).toBe(20000)
  })

  it("never shrinks two capped outputs' supply below their combined full-white load", () => {
    const first = outputNode(16, 16)
    const second = outputNode(16, 16, { dataPin: 27 })
    second.id = 'out-2'
    const manifest = buildHardwareManifest([
      boardNode({ powerLimit: true, milliamps: 10000 }), first, second,
    ], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.totals).toEqual(expect.objectContaining({
      operatingCurrentCapMa: 10000,
      designCurrentMa: 30720,
      recommendedSupplyCurrentMa: 40000,
      recommendedSupplyWattage: 200,
      recommendedSupplyCount: 1,
    }))
    expect(plan.totals?.supplies[0]).toEqual(expect.objectContaining({
      designCurrentMa: 30720,
      recommendedCurrentMa: 40000,
      recommendedWattage: 200,
    }))
    expect(plan.outputs.every((output) => output.recommendedFeedCount === 3)).toBe(true)
  })

  it('sizes for the supply, not the cap: a 5 A supply on a 15 A load', () => {
    const supply = {
      id: 'psu', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Power Supply', nodeType: 'PowerSupply', category: 'hardware', properties: { voltage: 5, ratedCurrentA: 5 }, inputs: [], outputs: [] },
    } as unknown as StudioNode
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const planFor = (nodes: StudioNode[]) =>
      calculateElectricalPlan(buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3'), ensureBuildProfile({ version: 1 }), board)
    const uncapped = planFor([outputNode(16, 16)])
    const capped = planFor([boardNode({ powerLimit: true, milliamps: 4000 }), outputNode(16, 16)])
    const onSupply = planFor([boardNode({ powerLimit: true, milliamps: 4000 }), supply, outputNode(16, 16)])
    const zone = (plan: typeof uncapped) => plan.totals!.supplies[0]

    // The cap alone changes nothing.
    expect(zone(capped).trunk).toEqual(zone(uncapped).trunk)
    expect(capped.outputs[0].injections.map((feed) => feed.fuse)).toEqual(uncapped.outputs[0].injections.map((feed) => feed.fuse))
    // The supply does: no more than 5 A can flow.
    expect(zone(uncapped).trunk.mainFuse.ratingMa).toBe(25000)
    expect(zone(onSupply).trunk.sizingCurrentMa).toBe(5000)
    expect(zone(onSupply).trunk.mainFuse.ratingMa).toBe(7500)
    expect(onSupply.outputs[0].injections.map((feed) => feed.sizingCurrentMa)).toEqual([3840, 5000, 3840])
    expect(onSupply.outputs[0].injections[1].fuse.ratingMa).toBeLessThan(uncapped.outputs[0].injections[1].fuse.ratingMa!)
    // The cap is still reported, and still never sizes anything.
    expect(onSupply.totals?.operatingCurrentCapMa).toBe(4000)
    expect(onSupply.assumptionsUsed.some((entry) => entry.includes('350 mA for the esp32-s3 family'))).toBe(true)
  })

  it('holds a zone made by a fixed-limit rail converter to its rating, which full white never reaches', () => {
    const converter = {
      id: 'rail', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Rail converter', nodeType: 'PowerConverter', category: 'input', properties: { partId: 'mean-well-sd-100a-5', sourceVoltage: 12 }, inputs: [], outputs: [] },
    } as unknown as StudioNode
    const manifest = buildHardwareManifest([outputNode(16, 16), converter], [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), boardProfileById('espressif-esp32-s3-devkitc-1'))
    const [zone] = plan.totals!.supplies

    expect(zone.converter?.outputCurrentLimit).toBe('fixed')
    expect(zone.ceilingMa).toBe(zone.converter?.ratedCurrentMa)
    // Zones are packed to the derated output, so the ceiling never binds.
    expect(zone.trunk.sizingCurrentMa).toBe(zone.designCurrentMa)
    expect(zone.converter?.plannedOutputCurrentMa).toBe(Math.ceil(zone.designCurrentMa * 1.2))
  })

  it('ignores obsolete planner answers and always regenerates from graph hardware', () => {
    const manifest = buildHardwareManifest([outputNode()], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({
      version: 1,
      outputs: {
        'output:out': {
          physicalLengthMm: 99_000,
          ledDensityPerMeter: 1,
          feedCableLengthMm: 25_000,
          desiredCurrentCapMa: 100,
        },
      },
      assumptions: {
        supplyHeadroomPercent: 1,
        allowedVoltageDropPercent: 99,
      },
    }), board)

    expect(plan.outputs[0]).toEqual(expect.objectContaining({
      physicalLengthMm: 4267,
      estimatedDensityPerMeter: 60,
      operatingCurrentCapMa: undefined,
      recommendedSupplyCurrentMa: 20000,
      recommendedFeedCount: 3,
    }))
    expect(plan.totals?.headroomPercent).toBe(20)
  })

  it('lets multiple modest data routes share one adequately sized PSU', () => {
    const second = outputNode(8, 8)
    second.id = 'out-2'
    const manifest = buildHardwareManifest([outputNode(), second], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.outputs).toHaveLength(2)
    expect(plan.totals?.supplies).toHaveLength(1)
    expect(plan.totals?.supplies[0].outputIds).toEqual(['output:out', 'output:out-2'])
  })

  it('rounds a headroom target up to the next 10 A even just past a 10 A boundary', () => {
    const manifest = buildHardwareManifest([outputNode(19, 23)], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    // 26.22 A plus 20% headroom is 31.46 A, so a 30 A supply would eat it.
    expect(plan.totals?.designCurrentMa).toBe(26220)
    expect(plan.totals?.recommendedSupplyCurrentMa).toBe(40000)
    expect(plan.totals?.recommendedSupplyWattage).toBe(200)
  })

  it('plans a HUB75 panel at its own draw, not as WS2812B', () => {
    const manifest = buildHardwareManifest([outputNode(64, 64, { form: 'hub75' })], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
    const output = plan.outputs[0]

    expect(output?.currentPerLedMa).toBe(1)
    expect(output?.designCurrentMa).toBe(4096)
  })

  it('keeps reduced-confidence boards usable while warning against board-powered LED loads', () => {
    const manifest = buildHardwareManifest([outputNode()], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('generic-esp32-s3-n16r8-44pin-dual-usbc')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.powerReadyPasses).toBe(true)
    expect(plan.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'board-power-confidence' }),
    ]))
  })

  it('blocks readiness rather than drawing unsupported output wiring', () => {
    const manifest = buildHardwareManifest([outputNode(8, 8, { chipset: 'APA102', clockPin: 13 })], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)

    expect(plan.outputs).toEqual([])
    expect(plan.powerReadyPasses).toBe(false)
    expect(plan.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'unsupported:output:out' })]))
  })
  it('puts a main fuse on each supply and sizes its trunk to carry that fuse', () => {
    // 1088 pixels: about 65 A at full white on one 80 A supply.
    const manifest = buildHardwareManifest([outputNode(32, 34)], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
    const [supply] = plan.totals?.supplies ?? []

    expect(plan.totals?.supplies).toHaveLength(1)
    expect(supply.recommendedCurrentMa).toBe(80000)
    expect(supply.trunk.designCurrentMa).toBe(65280)
    expect(supply.trunk.mainFuse.ratingMa).toBe(100000)
    expect(supply.trunk.conductor).toEqual(expect.objectContaining({ awg: 2 }))
    // The wire carries the fuse, and the fuse carries the load at 75%.
    expect(supply.trunk.conductor!.deratedAmpacityMa).toBeGreaterThanOrEqual(supply.trunk.mainFuse.ratingMa!)
    expect(supply.trunk.mainFuse.ratingMa! * 0.75).toBeGreaterThanOrEqual(supply.trunk.designCurrentMa)
    expect(plan.unresolved).toEqual([])
  })

  it("sizes a capped zone's supply, main fuse and trunk exactly as an uncapped one", () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const planFor = (nodes: StudioNode[]) => calculateElectricalPlan(
      buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3'), ensureBuildProfile({ version: 1 }), board)
    const capped = planFor([boardNode({ powerLimit: true, milliamps: 20000 }), outputNode(32, 34)])
    const uncapped = planFor([outputNode(32, 34)])

    expect(capped.outputs[0].operatingCurrentCapMa).toBe(20000)
    expect(capped.totals?.supplies).toEqual(uncapped.totals?.supplies)
    expect(capped.totals?.supplies[0].trunk.mainFuse.ratingMa).toBe(100000)
  })
})

describe('injection feeds', () => {
  it('carry every LED of the output between them', () => {
    for (const count of [1, 300, 333, 334, 667, 1000, 1777, 3333, 4096]) {
      const manifest = buildHardwareManifest([outputNode(16, 16, { form: 'strip', ledCount: count })], [], 'esp32:esp32:esp32s3')
      const [output] = calculateElectricalPlan(manifest, ensureBuildProfile(undefined), undefined).outputs
      expect(output.injections.reduce((total, feed) => total + feed.pixelCount, 0), `${count} LEDs`).toBe(count)
    }
  })
})
