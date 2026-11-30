import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { libraryDefaults } from '../../state/nodeLibrary'
import { buildHardwareManifest } from '../hardwareManifest'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { ensureBuildProfile } from '../buildProfile'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { MAINS_WIRING_STATEMENT } from '../power/mainsBanks'
import { mainsDiagnostics } from '../../utils/mainsValidation'
import { buildGraphDiagnostics, findDeployBlockingErrors } from '../../utils/validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}, label = nodeType): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label, nodeType, category: 'hardware', properties: { ...libraryDefaults(nodeType), ...properties }, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const SSR = 'Carlo Gavazzi RAM1A23D25 panel SSR, 25 A zero cross'

const supply = (id: string, switchedBy: string) =>
  node(id, 'PowerSupply', { partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentA: 60, switchedBy }, id)

/** A relay channel switching a contactor that feeds two supplies, and a panel SSR feeding a third. */
function bench(): StudioNode[] {
  return [
    node('relay', 'RelayOutput', { partId: 'relay-module-1ch-5v', in1Pin: 16 }, 'Coil relay'),
    node('k1', 'Contactor', { coilDriver: 'relay#1', breakerA: 16, breakerCurve: 'D' }, 'Bank A contactor'),
    node('ssr', 'RelayOutput', { partId: 'carlo-gavazzi-ram1a23d25', in1Pin: 5, breakerA: 10, breakerCurve: 'D' }, 'Bank B SSR'),
    supply('PSU 1', 'k1'),
    supply('PSU 2', 'k1'),
    supply('PSU 3', 'ssr#1'),
  ]
}

describe('mains switching through the manifest, the plan and the exports', () => {
  const nodes = bench()
  const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32')
  const plan = calculateElectricalPlan(manifest, ensureBuildProfile(undefined), undefined)

  it('draws the contactor as a part with its coil and bank facts, and the SSR with its ground terminal', () => {
    const contactor = manifest.items.find((item) => item.sourceNodeId === 'k1')
    expect(contactor).toMatchObject({ kind: 'contactor', supported: true, pins: [] })
    expect(contactor?.facts).toMatchObject({
      partId: 'finder-22-44-0-024-4310',
      coilDrivenBy: 'Coil relay',
      coilPadLabels: ['RELAY NO', '24 V 0 V'],
      mainsCaption: 'MAINS 7.56 A · 132 A PEAK · BREAKER 16 A D',
      mainsTerminals: '1, 3, 5, 7, 2, 4, 6, 8',
    })
    const ssr = manifest.items.find((item) => item.sourceNodeId === 'ssr')
    expect(ssr?.facts).toMatchObject({ groundTerminal: 'A2-', mainsTerminals: '1/L1, 2/T1' })
    expect(manifest.items.find((item) => item.sourceNodeId === 'relay')?.facts.coilCaption).toBe('COIL Coil relay → BANK A CONTACTOR')
    expect(manifest.items.find((item) => item.sourceNodeId === 'PSU 3')?.facts).toMatchObject({ switchedBy: 'Bank B SSR' })
  })

  it('carries the AC plan, its assumptions and the mains statement in the electrical plan', () => {
    expect(plan.mains?.banks.map((bank) => bank.ref)).toEqual(['k1', 'ssr#1'])
    expect(plan.blockers.filter((issue) => issue.id.startsWith('mains:'))).toEqual([])
    expect(plan.recommendations).toContain(MAINS_WIRING_STATEMENT)
    expect(plan.assumptionsUsed.some((line) => line.includes('Omron SSR technical guide'))).toBe(true)
  })

  it('lists the coil circuit terminal to terminal and the mains side as not routed', () => {
    const rows = buildConnectionRows(manifest.primaryItems, plan)
    // A relay is listed under its part's name, as its signal rows are.
    expect(rows).toContainEqual(expect.objectContaining({ from: '1-channel 5 V relay module', fromTerminal: 'NO', to: 'Bank A contactor', toTerminal: 'A1' }))
    expect(rows).toContainEqual(expect.objectContaining({ from: 'Bank A contactor', fromTerminal: 'A2', to: '24 V DC coil supply', toTerminal: '0 V' }))
    expect(rows).toContainEqual(expect.objectContaining({ to: SSR, toTerminal: 'A2-', purpose: 'Common ground reference' }))
    const mainsRows = rows.filter((row) => row.toTerminal === 'mains input (not routed)')
    expect(mainsRows.map((row) => row.from)).toEqual(['Bank A contactor', SSR])
    for (const row of mainsRows) expect(row.purpose).toContain(MAINS_WIRING_STATEMENT)
    // No controller ground reaches a contactor.
    expect(rows.some((row) => row.to === 'Bank A contactor' && row.toTerminal === 'GND')).toBe(false)
  })

  it('names the breakers, the SSR heatsink, the coil supply and who wires the mains in the parts list', () => {
    const rows = buildBomRows(manifest, plan, ensureBuildProfile(undefined))
    expect(rows).toContainEqual(expect.objectContaining({ item: 'Upstream breaker for Bank A contactor', status: 'configured' }))
    expect(rows).toContainEqual(expect.objectContaining({ item: `Heatsink for ${SSR}`, status: 'calculated' }))
    expect(rows).toContainEqual(expect.objectContaining({ item: '24 V DC coil supply for Bank A contactor' }))
    expect(rows).toContainEqual(expect.objectContaining({ item: 'Mains wiring', specification: MAINS_WIRING_STATEMENT }))
  })
})

describe('Graph Health for mains switching', () => {
  it('maps blocking plan issues to errors and keeps their ids', () => {
    const nodes = [
      node('ssr', 'RelayOutput', { partId: 'carlo-gavazzi-ram1a23d25', in1Pin: 5 }, 'Panel SSR'),
      supply('PSU 1', 'ssr#1'), supply('PSU 2', 'ssr#1'), supply('PSU 3', 'ssr#1'),
    ]
    const cards = mainsDiagnostics(nodes)
    expect(cards.map((card) => `${card.severity}:${card.id}`)).toEqual([
      'error:mains:ssr#1:inrush',
      'warning:mains:ssr:breaker-missing',
    ])
    expect(cards[1]).toMatchObject({ category: 'power', nodeIds: ['ssr', 'PSU 1', 'PSU 2', 'PSU 3'], propertyKey: 'breakerA', nodeLabel: 'Panel SSR' })
  })

  it('reaches Graph Health on the root graph, and never the deploy gate', () => {
    const nodes = [node('ssr', 'RelayOutput', { partId: 'carlo-gavazzi-ram1a23d25', in1Pin: 5 }), node('k1', 'Contactor', { coilDriver: 'ssr#1' })]
    const cards = buildGraphDiagnostics(nodes, [], { selectedFqbn: 'esp32:esp32:esp32' })
    expect(cards.some((card) => card.id === 'mains:k1:coil-ac-only' && card.severity === 'error')).toBe(true)
    expect(findDeployBlockingErrors(nodes, [], 'esp32:esp32:esp32').some((message) => message.includes('AC-only'))).toBe(false)
  })
})
