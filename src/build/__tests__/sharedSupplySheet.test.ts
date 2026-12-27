import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { buildBoardDiagnostics } from '../../utils/multiBoardValidation'
import { supplyForLoad } from '../../state/peripherals/powerSupply'
import { boardPartition } from '../boardPartition'
import { PART_MANIFEST_VERSION } from '../parts/manifest/vocabulary'
import type { PartManifest } from '../parts/manifest/partManifest'
import { registerParts, resetRegisteredPartsForTests } from '../parts/partCatalogue'
import { emptyBuildProfile } from '../buildProfile'
import { buildHardwareManifest } from '../hardwareManifest'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { supplyCoverage, supplyCoverageSentences, zoneFullWhite, zoneSupplySegments } from '../power/powerCap'
import { planMainsBanks } from '../power/mainsBanks'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const boards = [node('board-root', 'Board'), node('board-2', 'Board')]
const onTwo = { boardId: 'board-2' }
const supply = (id: string, ratedCurrentA: number, extra: Record<string, unknown> = {}) =>
  node(id, 'PowerSupply', { voltage: 5, ratedCurrentA, ...extra })
const output = (id: string, properties: Record<string, unknown> = {}) =>
  node(id, 'MatrixOutput', { width: 16, height: 16, ...properties })
const view = (nodes: StudioNode[], boardId: string) => boardPartition(nodes, [], boardId).nodes

/** What the Build Diagram says for one board: its plan and supply sentences. */
function sheet(nodes: StudioNode[], boardId: string) {
  const manifest = buildHardwareManifest(view(nodes, boardId), [])
  const plan = calculateElectricalPlan(manifest, emptyBuildProfile())
  const totals = plan.totals!
  const fullWhite = zoneFullWhite(totals.supplies, totals.designCurrentMa)!
  const coverage = supplyCoverage(zoneSupplySegments(totals.supplies), fullWhite.fullWhiteMa, manifest.targetFamily, fullWhite.volts)
  return { plan, coverage, said: coverage && supplyCoverageSentences(coverage) }
}

describe('the Build Diagram sheet of a board on a shared supply', () => {
  const nodes = [...boards, supply('psu', 20), output('outA', { poweredBy: 'psu' }),
    output('outB', { ...onTwo, poweredBy: 'psu' })]

  it('does not say the supply covers full white when the two boards together need more', () => {
    // One 16x16 panel is 15.4 A, so 20 A covers either alone and not both.
    for (const board of ['board-root', 'board-2']) {
      const { coverage, said } = sheet(nodes, board)
      expect(coverage!.coversFullWhite).toBe(false)
      expect(said!.allows).toContain('for LEDs on other boards')
    }
  })

  it('counts the other board in the warning about one of several supplies', () => {
    const several = [...nodes, supply('spare', 40), output('outC', { poweredBy: 'spare' })]
    const warning = sheet(several, 'board-root').plan.warnings.find((entry) => entry.id.endsWith('psu:segment-undersized'))
    expect(warning?.detail).toContain('other boards')
  })
})

describe('plain strips on a shared supply', () => {
  beforeEach(() => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-rgb-strip-12v', label: 'Test strip',
      partTypes: ['PowerSwitchOutput'], categories: [], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 100, height: 10 }, supplyRail: 'none',
      pwmLedLoad: { channels: ['r', 'g', 'b'], supplyVolts: 12, wattsPerMeter: 14.4 },
    } as unknown as PartManifest], 'downloaded')
  })
  afterEach(() => resetRegisteredPartsForTests())

  const strips = (id: string, extra: Record<string, unknown> = {}) => node(id, 'PowerSwitchOutput', {
    partId: 'yynmos-4-lr7843-mosfet-module', loadType: 'rgb', poweredBy: 'psu',
    strips: [{ partId: 'test-rgb-strip-12v', lengthM: 3 }], ...extra,
  })
  // Each 3 m strip is 3.6 A at 12 V: inside 5 A alone, over it together.
  const nodes = [...boards, node('psu', 'PowerSupply', { voltage: 12, ratedCurrentA: 5 }), strips('a'), strips('b', onTwo)]

  it('are judged together by Checks, said once', () => {
    const cards = buildBoardDiagnostics(nodes, [], { targets: {} }).filter((card) => card.id.startsWith('psu-strips-'))
    expect(cards).toHaveLength(1)
    expect(cards[0].message).toContain('The 2 LED strips')
    expect(cards[0].nodeIds).toEqual(['psu', 'a', 'b'])
  })

  it('are judged together by the sheet of either board', () => {
    for (const board of ['board-root', 'board-2']) {
      const plan = calculateElectricalPlan(buildHardwareManifest(view(nodes, board), []), emptyBuildProfile())
      expect(plan.warnings.map((entry) => entry.id)).toContain('power-supply:psu:strips-supply-current')
    }
  })
})

describe('a contactor whose coil is driven from another board', () => {
  const nodes = [...boards, node('relay', 'RelayOutput', onTwo),
    node('contactor', 'Contactor', { partId: 'finder-22-44-0-024-4310', coilDriver: 'relay#1' }),
    supply('psu', 60, { partId: 'mean-well-lrs-350-5', switchedBy: 'contactor' }), output('outA'), output('outB', onTwo)]

  it('is not reported as driven by a missing channel', () => {
    const cards = buildBoardDiagnostics(nodes, [], { targets: {} })
    expect(cards.map((card) => card.id)).not.toContain('mains:contactor:coil-driver-missing')
    expect(planMainsBanks(view(nodes, 'board-root')).coils[0]?.driverNodeId).toBe('relay')
  })

  it('is still reported when the relay is on no board', () => {
    const gone = nodes.filter((entry) => entry.id !== 'relay')
    expect(buildBoardDiagnostics(gone, [], { targets: {} }).map((card) => card.id))
      .toContain('mains:contactor:coil-driver-missing')
  })
})

describe('a supply that a board only switches', () => {
  const nodes = [...boards, node('relay', 'RelayOutput', onTwo),
    supply('psu', 60, { partId: 'mean-well-lrs-350-5', switchedBy: 'relay#1' }),
    output('outA'), output('outB', onTwo)]

  it('is not the supply of that board\'s output that names none', () => {
    const view2 = view(nodes, 'board-2')
    expect(view2.map((entry) => entry.id)).toContain('psu')
    expect(supplyForLoad(view2, {})).toBeUndefined()
    const item = buildHardwareManifest(view2, []).items.find((entry) => entry.sourceNodeId === 'outB')!
    expect(item.facts.supplyItemId).toBeUndefined()
  })

  it('gives way to a supply the board does name', () => {
    const named = [...nodes, supply('other', 40), output('outC', { ...onTwo, poweredBy: 'other' })]
    expect(supplyForLoad(view(named, 'board-2'), {})?.id).toBe('other')
  })

  it('stays the default on the board whose outputs it feeds', () => {
    expect(supplyForLoad(view(nodes, 'board-root'), {})?.id).toBe('psu')
  })
})
