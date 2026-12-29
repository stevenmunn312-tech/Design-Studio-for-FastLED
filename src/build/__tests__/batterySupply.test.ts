import { describe, expect, it, vi } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { boardProfileById } from '../boards/boardProfiles'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { buildHardwareManifest } from '../hardwareManifest'
import { PART_CATALOGUE } from '../parts/partCatalogue'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { prospectiveShortCircuitA } from '../../state/peripherals/battery'

vi.mock('../../state/peripherals/battery', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../state/peripherals/battery')>()
  return { ...actual, prospectiveShortCircuitA: vi.fn(actual.prospectiveShortCircuitA) }
})

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const board = boardProfileById('espressif-esp32-s3-devkitc-1')
const pack = (series: number, parallel: number) => node('pack', 'BatteryPack', {
  partId: 'samsung-inr18650-35e', series, parallel,
})
const module = (id: string, partId: string) => node(id, 'BatteryModule', { partId })
const output = (width: number, height: number) => node('out', 'MatrixOutput', {
  form: 'matrix', width, height, chipset: 'WS2812B', dataPin: 14,
})
const converter = (partId: string) => node('rail', 'PowerConverter', { partId, sourceVoltage: 12 })

function planFor(nodes: StudioNode[]) {
  const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3')
  const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
  return { manifest, plan }
}

function issueIds(nodes: StudioNode[]) {
  const plan = planFor(nodes).plan
  return [...plan.blockers, ...plan.warnings].map((entry) => entry.id)
}

describe('battery power planning', () => {
  it('uses a 1S combined module as one 5 V boost zone', () => {
    const { plan } = planFor([
      pack(1, 1),
      module('power-bank', 'ip5305t-1s-power-module'),
      output(10, 1),
    ])

    expect(plan.battery?.window).toEqual({ minV: 2.4, fullV: 4.2, ceilingV: 4.3 })
    expect(plan.totals?.source).toBeUndefined()
    expect(plan.totals?.supplies).toHaveLength(1)
    expect(plan.totals?.supplies[0].converter).toEqual(expect.objectContaining({
      partId: 'ip5305t-1s-power-module',
      sourceVoltage: 2.4,
      integrated: true,
    }))
    expect(plan.controllerPowerPath).toMatch(/5 V output from the battery pack/)
  })

  it('powers the board from one cell through a boost set to feed the controller', () => {
    const boost = node('ctrl', 'PowerConverter', { partId: 'tps61023-1s-5v-boost-module', feeds: 'Controller' })
    const { manifest, plan } = planFor([
      pack(1, 1),
      module('charger', 'tp4056-usbc-charge-protect-module'),
      boost,
    ])
    const powerIn = board!.pins!.find((pin) => pin.role === 'power-in')!

    expect(manifest.primaryItems.find((item) => item.id.endsWith('ctrl'))?.facts.role).toBe('controller')
    expect(plan.blockers).toEqual([])
    expect([...plan.warnings].map((entry) => entry.id)).not.toContain('battery-controller-usb')
    expect([...plan.warnings].map((entry) => entry.id)).not.toContain('battery-no-load')
    // 5 V x 1 A / 0.9 efficiency / 2.5 V protected minimum
    expect(plan.controllerSupply).toEqual(expect.objectContaining({
      partId: 'tps61023-1s-5v-boost-module',
      sourceVoltage: 2.5,
      outputVoltage: 5,
      inputCurrentMa: 2223,
      powerInPinLabel: powerIn.label,
    }))
    expect(plan.battery?.mainFuse.ratingMa).toBe(3000)
    expect(plan.controllerPowerPath).toContain('battery pack to 5 V')
    expect(plan.recommendations.join(' ')).not.toMatch(/with a meter before it is connected/)
    expect(buildConnectionRows(manifest.primaryItems, plan, board)).toEqual(expect.arrayContaining([
      expect.objectContaining({ to: 'TPS61023 1S 5 V boost module', toTerminal: 'VIN+' }),
      expect.objectContaining({ from: 'TPS61023 1S 5 V boost module', fromTerminal: 'VOUT+', toTerminal: powerIn.label, purpose: 'Controller power at 5 V' }),
    ]))
  })

  it('plans ten LEDs and the board on one cell behind a 10 A protection board', () => {
    const build = (chargerUse?: string) => planFor([
      pack(1, 1),
      module('pcm', '1s-10a-liion-protection-board'),
      node('charger', 'BatteryModule', { partId: 'tp4056-usbc-charge-protect-module', ...(chargerUse ? { use: chargerUse } : {}) }),
      converter('tps61023-1s-5v-boost-module'),
      node('ctrl', 'PowerConverter', { partId: 'tps61023-1s-5v-boost-module', feeds: 'Controller' }),
      output(10, 1),
    ])

    // Two boards protecting one pack is refused until the charger board says it only charges.
    expect(build().plan.blockers.map((entry) => entry.id)).toContain('battery-function-count')

    const { manifest, plan } = build('Charging only')
    expect(plan.blockers).toEqual([])
    expect(plan.battery?.protection?.partId).toBe('1s-10a-liion-protection-board')
    expect(plan.battery?.charger?.partId).toBe('tp4056-usbc-charge-protect-module')
    expect(plan.battery?.charger?.spec.protection).toBeUndefined()
    // The window follows the board that protects, not the charger board's own thresholds.
    expect(plan.battery?.window).toEqual({ minV: 2.3, fullV: 4.2, ceilingV: 4.35 })
    expect(plan.battery?.mainFuse.ratingMa).toBe(7500)
    expect(plan.battery?.limitedBy).toBe('1 parallel cell')
    expect(plan.controllerSupply?.partId).toBe('tps61023-1s-5v-boost-module')
    expect(plan.recommendations).toEqual(expect.arrayContaining([
      expect.stringContaining('Put the battery main fuse on B+'),
      expect.stringContaining('Use protection C- as the one 0 V net'),
      expect.stringContaining('only charges: connect its B+ to +BATT and its B- to protection C-'),
    ]))
    const rows = buildConnectionRows(manifest.primaryItems, plan, board)
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: '1S 10 A Li-ion protection board', fromTerminal: 'C-', to: 'TP4056 USB-C 1S charge and protection module', toTerminal: 'B-' }),
    ]))
  })

  it('ignores a charge-only setting on a board that cannot be wired that way', () => {
    // The IP5305T's 5 V output runs through its own protection.
    const { plan } = planFor([
      pack(1, 1),
      node('bank', 'BatteryModule', { partId: 'ip5305t-1s-power-module', use: 'Charging only' }),
      output(2, 1),
    ])
    expect(plan.battery?.protection?.partId).toBe('ip5305t-1s-power-module')
    expect(plan.blockers.map((entry) => entry.id)).not.toContain('battery-no-protection')
  })

  it('keeps a boost on the LED rail unless it is set to feed the controller', () => {
    const rail = planFor([
      pack(1, 1),
      module('charger', 'tp4056-usbc-charge-protect-module'),
      converter('tps61023-1s-5v-boost-module'),
      output(2, 2),
    ]).plan
    expect(rail.controllerSupply).toBeUndefined()
    expect(rail.totals?.supplies[0].converter?.partId).toBe('tps61023-1s-5v-boost-module')
    expect(rail.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'battery-controller-usb', detail: expect.stringContaining('add a TPS61023 1S 5 V boost module set to feed the controller') }),
    ]))

    // A choice the module does not offer reads as the module's own role.
    const buck = node('rail', 'PowerConverter', { partId: 'dgxby-20a-5v-buck-converter', feeds: 'Controller' })
    const manifest = planFor([pack(4, 5), module('bms', 'hx-4s-f30a-bms-balance'), buck, output(16, 16)]).manifest
    expect(manifest.primaryItems.find((item) => item.kind === 'power-converter')?.facts.role).toBe('led-rail')
  })

  it('sizes a plain boost on one cell for full white, at the pack minimum voltage', () => {
    const { plan } = planFor([
      pack(1, 2),
      module('charger', 'tp4056-usbc-charge-protect-module'),
      converter('tps61023-1s-5v-boost-module'),
      output(2, 2),
    ])
    expect(plan.totals!.supplies).toHaveLength(1)
    const [zone] = plan.totals!.supplies
    const spec = PART_CATALOGUE['tps61023-1s-5v-boost-module'].powerConverter!

    // No output limit, so no ceiling: the boost cannot stop an output short.
    expect(zone.converter?.outputCurrentLimit).toBe('none')
    expect(zone.ceilingMa).toBeUndefined()
    expect(zone.trunk.sizingCurrentMa).toBe(zone.designCurrentMa)
    // Its input is sized from the headroom load at the pack's protected minimum.
    const planned = Math.ceil(zone.designCurrentMa * 1.2)
    expect(zone.converter?.plannedOutputCurrentMa).toBe(planned)
    expect(zone.converter?.sourceVoltage).toBe(plan.battery?.window.minV)
    expect(zone.converter?.inputCurrentMa).toBe(Math.ceil(((spec.outputSetV * planned / 1000) / spec.typicalEfficiency / plan.battery!.window.minV) * 1000))
    expect(plan.battery?.dischargeDesignCurrentMa).toBe(zone.converter?.inputCurrentMa)
  })

  it('plans one 20 A buck for a 16x16 full-white load at pack minimum voltage', () => {
    const { plan } = planFor([
      pack(4, 5),
      module('bms', 'hx-4s-f30a-bms-balance'),
      module('charger', 'ip2368-100w-bidirectional-charger'),
      converter('dgxby-20a-5v-buck-converter'),
      output(16, 16),
    ])

    expect(plan.battery?.window).toEqual({ minV: 10.2, fullV: 16.8, ceilingV: 17 })
    expect(plan.totals?.source).toBeUndefined()
    expect(plan.totals?.supplies).toHaveLength(1)
    expect(plan.totals?.supplies[0].converter?.sourceVoltage).toBe(10.2)
    expect(plan.blockers.map((entry) => entry.id)).not.toContain('battery-led-without-rail')
  })

  it('plans two 60 A bucks for 32x32 and keeps the 30 A limit runtime-only', () => {
    const { plan } = planFor([
      node('board', 'Board', { powerLimit: true, milliamps: 30000 }),
      pack(4, 10),
      module('bms', 'bm3451-4s-60a-active-balance-bms'),
      module('charger', 'ip2368-100w-bidirectional-charger'),
      converter('rcnun-60a-5v-buck-converter'),
      output(32, 32),
    ])

    expect(plan.totals?.designCurrentMa).toBe(61440)
    expect(plan.totals?.operatingCurrentCapMa).toBe(30000)
    expect(plan.totals?.supplies).toHaveLength(2)
    expect(plan.totals?.supplies.every((supply) => supply.converter?.partId === 'rcnun-60a-5v-buck-converter')).toBe(true)
    expect(plan.battery?.dischargeDesignCurrentMa).toBeGreaterThan(30000)
    expect(plan.battery?.mainFuse.ratingMa).toBe(50000)
    expect(plan.battery?.mainFuseClass?.id).toBe('midi')
    expect(plan.battery?.prospectiveShortCircuitA).toBe(1200)
    expect(plan.battery?.limitedRuntimeHours).toBeGreaterThan(plan.battery?.runtimeHours ?? 0)
    expect(plan.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'battery-discharge-rate' })]))
    expect(plan.recommendations.some((entry) => entry.includes('professional with high-power, low-voltage experience'))).toBe(true)
  })

  it('enforces protection, balance, module matching and converter window rules', () => {
    const missing = planFor([pack(4, 1), converter('dgxby-20a-5v-buck-converter'), output(8, 8)]).plan
    expect(missing.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'battery-no-protection' })]))
    expect(missing.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'battery-no-balance' })]))

    const mismatch = planFor([pack(1, 1), module('bms', 'hx-4s-f30a-bms-balance')]).plan
    expect(mismatch.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'battery-hx-4s-f30a-bms-balance-series' })]))

    const high = planFor([
      pack(4, 2),
      module('bms', 'hx-4s-f30a-bms-balance'),
      converter('tps61023-1s-5v-boost-module'),
      output(8, 8),
    ]).plan
    expect(high.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'power-converter:rail:source-window-high' })]))
  })

  it('reports pack, provider, orphan, voltage and load rules', () => {
    expect(issueIds([pack(4, 1), node('pack-2', 'BatteryPack', {
      partId: 'not-a-cell', series: 4, parallel: 1,
    })])).toContain('battery-pack-count')
    expect(issueIds([
      pack(4, 1),
      module('bms-1', 'hx-4s-f30a-bms-balance'),
      module('bms-2', 'bm3451-4s-60a-active-balance-bms'),
    ])).toContain('battery-function-count')
    expect(issueIds([module('bms', 'hx-4s-f30a-bms-balance')])).toContain('battery-module-orphan')
    expect(issueIds([
      pack(40, 1), module('bms', 'hx-4s-f30a-bms-balance'),
      converter('generic-300w-9a-buck-module'), output(8, 8),
    ])).toContain('battery-fuse-interrupt')

    const noLoad = issueIds([pack(1, 1), module('power-bank', 'ip5305t-1s-power-module')])
    expect(noLoad).toContain('battery-no-load')
    expect(noLoad).toContain('battery-charge-temperature')
    expect(noLoad).toContain('battery-cutoff-below-cell')

    expect(issueIds([pack(4, 2), module('bms', 'hx-4s-f30a-bms-balance'), output(8, 8)]))
      .toContain('battery-led-without-rail')
    expect(issueIds([pack(4, 2), module('bms', 'hx-4s-f30a-bms-balance')]))
      .toContain('battery-controller-usb')
    expect(issueIds([
      pack(4, 2), module('bms', 'hx-4s-f30a-bms-balance'),
      node('pd', 'PdTriggerSource', { requestedVoltage: 12 }),
    ])).toContain('pd-trigger-battery')
  })

  it('warns instead of skipping the interrupt check when the cell has no usable internal resistance', () => {
    vi.mocked(prospectiveShortCircuitA).mockReturnValueOnce(undefined)
    const ids = issueIds([pack(4, 2), module('bms', 'hx-4s-f30a-bms-balance'), converter('generic-300w-9a-buck-module'), output(8, 8)])
    expect(ids).toContain('battery-fuse-interrupt-unknown')
    expect(ids).not.toContain('battery-fuse-interrupt')
    expect(issueIds([pack(4, 2), module('bms', 'hx-4s-f30a-bms-balance'), converter('generic-300w-9a-buck-module'), output(8, 8)]))
      .not.toContain('battery-fuse-interrupt-unknown')
  })

  it('reports low, impossible and overcurrent source paths', () => {
    expect(issueIds([
      pack(1, 1), module('bms', 'hx-4s-f30a-bms-balance'),
      converter('dgxby-20a-5v-buck-converter'), output(8, 8),
    ])).toContain('power-converter:rail:source-window-never')
    expect(issueIds([
      pack(2, 2), module('bms', 'hx-4s-f30a-bms-balance'),
      converter('generic-300w-9a-buck-module'), output(8, 8),
    ])).toContain('power-converter:rail:source-window-low')
    expect(issueIds([
      pack(1, 1), module('power-bank', 'ip5305t-1s-power-module'), output(10, 1),
    ])).toContain('battery-main-fuse')
    expect(issueIds([
      pack(4, 1), module('bms', 'hx-4s-f30a-bms-balance'),
      module('charger', 'ip2368-100w-bidirectional-charger'),
    ])).toContain('battery-charge-current')
  })

  it('enforces protection topology, chemistry and charger voltage catalogue facts', () => {
    const entry = PART_CATALOGUE['hx-4s-f30a-bms-balance']
    const original = entry.batteryModule
    entry.batteryModule = {
      ...original!,
      chemistries: ['lifepo4'],
      protection: { ...original!.protection!, port: 'separate' },
      charger: {
        device: 'test charger', chargeVPerCell: 4.3, maxChargeMa: 1000,
        inputMaxW: 20, inputProtocols: 'DC', bidirectional: false,
        batteryTerminals: ['BAT+', 'BAT-'],
      },
    }
    try {
      const ids = issueIds([pack(4, 1), module('bms', 'hx-4s-f30a-bms-balance')])
      expect(ids).toContain('battery-protection-unsupported')
      expect(ids).toContain('battery-hx-4s-f30a-bms-balance-chemistry')
      expect(ids).toContain('battery-charger-voltage')
    } finally {
      entry.batteryModule = original
    }
  })

  it('keeps the P- sentence off a converter fed by a fixed supply', () => {
    const { plan } = planFor([
      converter('dgxby-20a-5v-buck-converter'),
      output(8, 8),
    ])
    const text = plan.recommendations.join(' ')
    expect(text).toContain('Join each converter IN- and OUT- to the supply negative and the common LED ground.')
    expect(text).not.toContain('protected P-')
  })

  it('sizes the main fuse for charge current when the charger shares that fuse', () => {
    const { plan } = planFor([
      pack(4, 3),
      module('bms', 'hx-4s-f30a-bms-balance'),
      module('charger', 'ip2368-100w-bidirectional-charger'),
      converter('dgxby-20a-5v-buck-converter'),
      output(8, 8),
    ])
    expect(plan.battery?.dischargeDesignCurrentMa).toBeLessThan(5950)
    expect(plan.battery?.mainFuse.ratingMa).toBe(10000)
    expect(plan.blockers.map((entry) => entry.id)).not.toContain('battery-main-fuse')
  })

  it('exports the protected port, and does not bond a combined charger back to the cell pads', () => {
    const { manifest, plan } = planFor([
      pack(1, 1),
      module('protect', 'tp4056-usbc-charge-protect-module'),
    ])
    const connections = buildConnectionRows(manifest.primaryItems, plan, board)
    expect(connections).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: 'B+', toTerminal: 'B+' }),
      expect.objectContaining({ fromTerminal: 'OUT+', to: expect.stringContaining('main fuse') }),
      expect.objectContaining({ fromTerminal: 'B-', toTerminal: 'B-' }),
      expect.objectContaining({ fromTerminal: 'OUT-', to: 'Common ground bus' }),
    ]))
    expect(connections.filter((row) => row.toTerminal === 'B-')).toEqual([
      expect.objectContaining({ fromTerminal: 'B-' }),
    ])
    expect(connections.some((row) => row.fromTerminal === 'P-' || row.toTerminal === 'P-')).toBe(false)
    expect(connections.some((row) => row.from === '+BATT bus')).toBe(false)
    const bom = buildBomRows(manifest, plan, ensureBuildProfile({ version: 1 }), board)
    expect(bom.some((row) => row.item === 'Charger branch fuse and holder')).toBe(false)
    expect(bom.some((row) => row.item === 'USB-C PD charger and cable')).toBe(true)

    const integrated = planFor([
      pack(1, 1),
      module('power-bank', 'ip5305t-1s-power-module'),
    ])
    const integratedRows = buildConnectionRows(integrated.manifest.primaryItems, integrated.plan, board)
    expect(integratedRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ toTerminal: '+BAT' }),
      expect.objectContaining({ fromTerminal: '5V-', to: 'Common ground bus' }),
    ]))
    expect(integratedRows.some((row) => row.fromTerminal === 'P-' || row.toTerminal === 'P-')).toBe(false)
    expect(integratedRows.filter((row) => row.toTerminal === '-BAT')).toEqual([
      expect.objectContaining({ fromTerminal: 'B-' }),
    ])
    expect(integratedRows.some((row) => row.from === '+BATT bus')).toBe(false)
    expect(integrated.plan.recommendations.join(' ')).not.toContain('P-')
    expect(integrated.plan.recommendations.join(' ')).toContain('5V-')
  })

  it('exports B+, B-, P- and battery parts without a recommended DC source', () => {
    const { manifest, plan } = planFor([
      pack(4, 5),
      module('bms', 'hx-4s-f30a-bms-balance'),
      module('charger', 'ip2368-100w-bidirectional-charger'),
      converter('dgxby-20a-5v-buck-converter'),
      output(16, 16),
    ])
    const connections = buildConnectionRows(manifest.primaryItems, plan, board)
    const bom = buildBomRows(manifest, plan, ensureBuildProfile({ version: 1 }), board)

    expect(connections).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: 'B+', toTerminal: 'B+', purpose: 'Cell positive onto the protection board' }),
      expect.objectContaining({ fromTerminal: 'P+', to: expect.stringContaining('main fuse') }),
      expect.objectContaining({ fromTerminal: 'B-', toTerminal: 'B-' }),
      expect.objectContaining({ fromTerminal: 'P-', to: 'Common ground bus' }),
      expect.objectContaining({ from: 'battery pack', fromTerminal: '+BATT', to: expect.stringContaining('input fuse') }),
      expect.objectContaining({ from: '+BATT bus', to: expect.stringContaining('charger branch fuse') }),
      expect.objectContaining({ from: expect.stringContaining('charger branch fuse'), toTerminal: 'BAT+' }),
      expect.objectContaining({ fromTerminal: 'P-', toTerminal: 'BAT-', purpose: expect.stringContaining('never connect the charger negative to B-') }),
    ]))
    expect(connections.some((row) => row.toTerminal === 'B-' && row.from === 'Common ground bus')).toBe(false)
    expect(plan.recommendations).toEqual(expect.arrayContaining([
      expect.stringContaining('Put the battery main fuse on P+'),
    ]))
    expect(connections.some((row) => row.from === board?.label && row.to.includes('BMS'))).toBe(false)
    expect(bom).toEqual(expect.arrayContaining([
      expect.objectContaining({ quantity: '20', item: 'Samsung INR18650-35E Li-ion cell' }),
      expect.objectContaining({ item: 'Battery main fuse and insulated holder' }),
    ]))
    expect(bom.some((row) => row.item.startsWith('Recommended ') && row.item.endsWith(' DC source'))).toBe(false)
    expect(bom.find((row) => row.item === 'Battery main fuse and insulated holder')?.specification).toContain('ATO/ATC blade')
  })

  it('sums runtime output by output, whichever rail comes first', () => {
    const source = structuredClone(PART_CATALOGUE['mean-well-sd-100b-5'])
    const twelveVolt = 'test-24-to-12-converter'
    PART_CATALOGUE[twelveVolt] = { ...source, partId: twelveVolt, powerConverter: { ...source.powerConverter!, outputSetV: 12 } }
    try {
      const five = node('five', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin: 14 })
      const twelve = node('twelve', 'MatrixOutput', { form: 'strip', ledCount: 600, chipset: 'WS2815', dataPin: 15 })
      const run = (outputs: StudioNode[]) => planFor([
        pack(7, 4),
        node('buck5', 'PowerConverter', { partId: 'mean-well-sd-100b-5', sourceVoltage: 24 }),
        node('buck12', 'PowerConverter', { partId: twelveVolt, sourceVoltage: 24 }),
        ...outputs,
      ]).plan
      const a = run([five, twelve])
      const b = run([twelve, five])
      const watts = a.outputs.reduce((sum, led) => sum + (led.designCurrentMa / 1000) * led.nominalVoltage, 0)
      const efficiency = source.powerConverter!.typicalEfficiency!
      expect(a.outputs.map((led) => led.nominalVoltage)).toEqual([5, 12])
      expect(a.battery!.runtimeHours).toBe(Number((a.battery!.pack.energyWh / (watts / efficiency)).toFixed(2)))
      expect(b.battery!.runtimeHours).toBe(a.battery!.runtimeHours)
    } finally {
      delete PART_CATALOGUE[twelveVolt]
    }
  })
})
