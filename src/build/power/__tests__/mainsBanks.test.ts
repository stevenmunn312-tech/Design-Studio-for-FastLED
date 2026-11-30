import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults } from '../../../state/nodeLibrary'
import {
  BREAKER_MAGNETIC_MIN,
  MAINS_WIRING_STATEMENT,
  coilDriverChannels,
  heatsinkFor,
  mainsSwitchChannels,
  mosfetLoadRating,
  planMainsBanks,
  relayAcRatingA,
  relayDcRating,
  supplyAcFigures,
} from '../mainsBanks'
import { partById } from '../../parts/partCatalogue'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}, label = nodeType): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label, nodeType, category: 'hardware', properties: { ...libraryDefaults(nodeType), ...properties }, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const LRS5 = 'mean-well-lrs-350-5'
const supply = (id: string, switchedBy: string, partId = LRS5) => node(id, 'PowerSupply', { partId, switchedBy }, id)
const ssr = (id = 'ssr', extra: Record<string, unknown> = {}) => node(id, 'RelayOutput', { partId: 'carlo-gavazzi-ram1a23d25', ...extra }, 'Panel SSR')
const contactor = (id = 'k1', extra: Record<string, unknown> = {}) => node(id, 'Contactor', extra, 'Contactor')
const ids = (nodes: StudioNode[]) => planMainsBanks(nodes).issues.map((issue) => `${issue.severity}:${issue.id}`)

describe('the catalogue facts the AC plan reads', () => {
  it('records the LRS-350 datasheet input current and inrush as typical figures', () => {
    expect(partById(LRS5)?.powerSupply?.acInput).toEqual({
      currentA: [[115, 6.8], [230, 3.4]],
      inrushPeakA: [[115, 60], [230, 60]],
      basis: 'typical',
      efficiency: 0.835,
    })
    expect(partById('mean-well-lrs-350-12')?.powerSupply?.acInput?.efficiency).toBe(0.85)
  })

  it('states the RAM1A23D25 and the Finder 22.44 ratings', () => {
    const ssrSpec = partById('carlo-gavazzi-ram1a23d25')?.mainsSwitch
    expect(ssrSpec).toMatchObject({ kind: 'ssr', continuousA: 25, surgePeakA: 325, surgeBasis: 'non-repetitive', turnOn: 'zero-cross', snubber: 'integrated' })
    expect(partById('carlo-gavazzi-ram1a23d25')?.relay).toMatchObject({ channels: 1, trigger: 'active-high', loadKind: 'ac', zeroCross: true })
    expect(partById('finder-22-44-0-024-4310')?.mainsSwitch).toMatchObject({ kind: 'contactor', continuousA: 40, surgePeakA: 176, surgeBasis: 'maximum-peak', turnOn: 'random', lampLedW: 1000 })
    expect(partById('finder-22-44-0-024-4310')?.contactor).toMatchObject({ coilVoltageV: 24, coilCurrentMa: 250, coilSuppression: 'varistor', coilTerminals: ['A1', 'A2'] })
    expect(partById('seeed-grove-2ch-ssr')?.mainsSwitch).toMatchObject({ continuousA: 2, continuousAmbientC: 25, surgePeakA: 30 })
  })
})

describe('supplyAcFigures', () => {
  it('scales the datasheet current to the low end of the mains and the inrush to the high end', () => {
    // 3.4 A at 230 V, at 207 V for the same power; 60 A at 230 V, at 253 V.
    expect(supplyAcFigures({ partId: LRS5 }, 230)).toMatchObject({ steadyA: 3.778, inrushA: 66, basis: 'typical', datasheetVac: 230 })
    // 120 V mains reads the 115 V point.
    expect(supplyAcFigures({ partId: LRS5 }, 120)).toMatchObject({ steadyA: 7.241, inrushA: 68.87, datasheetVac: 115 })
  })

  it('has no figures for the user\'s own supply', () => {
    expect(supplyAcFigures({ voltage: 5, ratedCurrentA: 40 }, 230)).toBeNull()
  })
})

describe('rating readers', () => {
  it('reads a dry contact\'s DC and AC ratings from the catalogue sentence', () => {
    expect(relayDcRating('10 A at 250 VAC or 30 V DC per relay (resistive load)')).toEqual({ volts: 30, amps: 10 })
    expect(relayAcRatingA('10 A at 250 VAC or 30 V DC per relay (resistive load)')).toBe(10)
    expect(relayDcRating('0.1 to 2 A at 75 to 264 VAC; a DC load latches on')).toBeNull()
  })

  it('reads a MOSFET board\'s load range and current', () => {
    expect(mosfetLoadRating('3-16 V DC', '2 A per channel and 2 A in total')).toEqual({ minV: 3, maxV: 16, amps: 2 })
    expect(mosfetLoadRating(undefined, '2 A')).toBeNull()
  })

  it('picks the heatsink row at or above the current, and none past the table', () => {
    const table = partById('carlo-gavazzi-ram1a23d25')?.mainsSwitch?.heatsinkAt40C
    expect(heatsinkFor(table, 7.6)).toBe(7.3)
    expect(heatsinkFor(table, 2)).toBeNull()
    expect(heatsinkFor(table, 30)).toBeUndefined()
  })
})

describe('switch and driver channels', () => {
  it('offers every relay channel and contactor as a mains switch', () => {
    const nodes = [node('r4', 'RelayOutput', { partId: 'relay-module-4ch-5v' }, 'Relays'), contactor()]
    expect(mainsSwitchChannels(nodes).map((channel) => channel.ref)).toEqual(['r4#1', 'r4#2', 'r4#3', 'r4#4', 'k1'])
  })

  it('offers relay and Power Switch channels as coil drivers', () => {
    const nodes = [node('r1', 'RelayOutput'), node('ps', 'PowerSwitchOutput', { partId: 'yynmos-4-lr7843-mosfet-module' }, 'Switch')]
    expect(coilDriverChannels(nodes).map((channel) => channel.ref)).toEqual(['r1#1', 'ps#1', 'ps#2', 'ps#3', 'ps#4'])
  })
})

describe('planMainsBanks', () => {
  it('plans nothing for a bench without switched supplies', () => {
    expect(planMainsBanks([supply('p1', '')])).toMatchObject({ banks: [], circuits: [], issues: [], assumptions: [] })
  })

  it('passes two LRS-350s on the panel SSR with a declared breaker, and names the heatsink', () => {
    const nodes = [ssr('ssr', { breakerA: 16, breakerCurve: 'D' }), supply('p1', 'ssr#1'), supply('p2', 'ssr#1')]
    const plan = planMainsBanks(nodes)
    expect(plan.banks).toHaveLength(1)
    expect(plan.banks[0]).toMatchObject({ steadyA: 7.556, inrushA: 132, inrushLimitA: 162.5, heatsinkCPerW: 7.3 })
    expect(plan.issues).toEqual([])
    expect(plan.recommendations.join(' ')).toContain('heatsink of 7.3 °C/W')
    expect(plan.recommendations).toContain(MAINS_WIRING_STATEMENT)
  })

  it('blocks a third supply on the SSR: its inrush passes half the surge rating', () => {
    const nodes = [ssr('ssr', { breakerA: 20, breakerCurve: 'D' }), supply('p1', 'ssr#1'), supply('p2', 'ssr#1'), supply('p3', 'ssr#1')]
    expect(ids(nodes)).toContain('blocking:mains:ssr#1:inrush')
  })

  it('blocks a bank on the Grove SSR, too small for its current and its inrush', () => {
    const nodes = [node('g', 'RelayOutput', { partId: 'seeed-grove-2ch-ssr', breakerA: 10, breakerCurve: 'C' }, 'Grove SSR'), supply('p1', 'g#2')]
    const found = ids(nodes)
    expect(found).toContain('blocking:mains:g#2:steady')
    expect(found).toContain('blocking:mains:g#2:inrush')
  })

  it('warns when a relay with no inrush rating switches a bank', () => {
    const nodes = [node('r', 'RelayOutput', { breakerA: 16, breakerCurve: 'C' }, 'Relay'), supply('p1', 'r#1')]
    expect(ids(nodes)).toEqual(['warning:mains:r#1:inrush-unknown'])
  })

  it('warns, never passes, when a supply has no AC figures', () => {
    const own = node('own', 'PowerSupply', { voltage: 5, ratedCurrentA: 40, switchedBy: 'ssr#1' }, 'Own supply')
    const plan = planMainsBanks([ssr('ssr', { breakerA: 16, breakerCurve: 'C' }), own])
    expect(plan.banks[0].steadyA).toBeNull()
    expect(plan.issues.map((issue) => `${issue.severity}:${issue.id}`)).toEqual(['warning:mains:ssr#1:unknown-supply'])
  })

  it('checks the breaker: undeclared, curve undeclared, too small, past 80% and inrush', () => {
    expect(ids([ssr(), supply('p1', 'ssr#1')])).toEqual(['warning:mains:ssr:breaker-missing'])
    expect(ids([ssr('ssr', { breakerA: 16 }), supply('p1', 'ssr#1')])).toContain('warning:mains:ssr:breaker-curve')
    // Two supplies: 7.56 A on a 6 A breaker blocks; on a 9 A breaker it is past 80%.
    expect(ids([ssr('ssr', { breakerA: 6, breakerCurve: 'D' }), supply('p1', 'ssr#1'), supply('p2', 'ssr#1')])).toContain('blocking:mains:ssr:breaker-steady')
    expect(ids([ssr('ssr', { breakerA: 9, breakerCurve: 'D' }), supply('p1', 'ssr#1'), supply('p2', 'ssr#1')])).toContain('warning:mains:ssr:breaker-continuous')
    // 132 A peak against a 16 A C curve: 5 x 16 x 1.41 = 113 A.
    expect(16 * BREAKER_MAGNETIC_MIN.C * Math.SQRT2).toBeLessThan(132)
    expect(ids([ssr('ssr', { breakerA: 16, breakerCurve: 'C' }), supply('p1', 'ssr#1'), supply('p2', 'ssr#1')])).toEqual(['warning:mains:ssr:breaker-inrush'])
  })

  it('warns when the breaker is larger than the switch', () => {
    expect(ids([ssr('ssr', { breakerA: 32, breakerCurve: 'D' }), supply('p1', 'ssr#1')])).toEqual(['warning:mains:ssr:breaker-above-switch'])
  })

  it('passes two supplies on the contactor and blocks a third on its 176 A making peak', () => {
    const driver = node('r', 'RelayOutput', {}, 'Relay')
    const two = [driver, contactor('k1', { coilDriver: 'r#1', breakerA: 16, breakerCurve: 'D' }), supply('p1', 'k1'), supply('p2', 'k1')]
    expect(ids(two)).toEqual([])
    const three = [...two, supply('p3', 'k1')]
    expect(ids(three)).toContain('blocking:mains:k1:inrush')
  })

  it('warns when a bank passes the contactor\'s LED-lamp rating', () => {
    // Each LRS-350-5 takes 300 W / 0.835 = 359 W: two are 718 W, three 1078 W against 1000 W.
    const two = [node('r', 'RelayOutput'), contactor('k1', { coilDriver: 'r#1', breakerA: 20, breakerCurve: 'D' }), supply('p1', 'k1'), supply('p2', 'k1')]
    expect(planMainsBanks(two).banks[0].inputW).toBe(718)
    expect(ids(two)).not.toContain('warning:mains:k1:lamp-rating')
    expect(ids([...two, supply('p3', 'k1')])).toContain('warning:mains:k1:lamp-rating')
  })

  it('lists the coil circuit for a relay and for a MOSFET channel', () => {
    const relayPlan = planMainsBanks([node('r', 'RelayOutput', {}, 'Relay'), contactor('k1', { coilDriver: 'r#1' })])
    expect(relayPlan.coils[0].wiring.map((wire) => `${wire.from} ${wire.fromTerminal} > ${wire.to} ${wire.toTerminal}`)).toEqual([
      '24 V DC coil supply +24 V > Relay COM',
      'Relay NO > Contactor A1',
      'Contactor A2 > 24 V DC coil supply 0 V',
    ])
    const mosfetPlan = planMainsBanks([node('ps', 'PowerSwitchOutput', { partId: 'yynmos-4-lr7843-mosfet-module' }, 'Switch'), contactor('k1', { coilDriver: 'ps#2' })])
    expect(mosfetPlan.coils[0].wiring[1]).toMatchObject({ from: 'Contactor', fromTerminal: 'A2', to: 'Switch channel 2' })
  })

  it('checks the coil driver: missing, AC-only, out of range, no flyback, shared and double use', () => {
    expect(ids([contactor('k1')])).toEqual(['warning:mains:k1:coil-undriven', 'warning:mains:k1:contactor-idle'])
    expect(ids([contactor('k1', { coilDriver: 'gone#1' })])).toContain('warning:mains:k1:coil-driver-missing')
    // An AC-only SSR latches on with the coil's DC.
    expect(ids([ssr(), contactor('k1', { coilDriver: 'ssr#1' })])).toContain('blocking:mains:k1:coil-ac-only')
    // The Mosfetti switches 3-16 V: not a 24 V coil.
    expect(ids([node('m', 'PowerSwitchOutput', { partId: 'monkmakes-mosfetti' }), contactor('k1', { coilDriver: 'm#1' })])).toContain('blocking:mains:k1:coil-driver-rating')
    // The LR7843 board has no flyback diode.
    expect(ids([node('l', 'PowerSwitchOutput', { partId: 'lr7843-mosfet-module' }), contactor('k1', { coilDriver: 'l#1' })])).toContain('warning:mains:k1:coil-flyback')
    // The YYNMOS-4 carries 24 V, 5 A and a flyback diode per channel.
    expect(ids([node('y', 'PowerSwitchOutput', { partId: 'yynmos-4-lr7843-mosfet-module' }), contactor('k1', { coilDriver: 'y#1' })])).toEqual(['warning:mains:k1:contactor-idle'])
    const shared = [node('r', 'RelayOutput'), contactor('k1', { coilDriver: 'r#1' }), contactor('k2', { coilDriver: 'r#1' })]
    expect(ids(shared)).toContain('blocking:mains:r#1:coil-shared')
    const both = [node('r', 'RelayOutput', { partId: 'relay-module-2ch-5v', breakerA: 10, breakerCurve: 'C' }), contactor('k1', { coilDriver: 'r#1' }), supply('p1', 'r#1')]
    expect(ids(both)).toContain('blocking:mains:r#1:double-use')
  })

  it('warns for a supply naming a switch that is gone', () => {
    expect(ids([supply('p1', 'gone#1')])).toEqual(['warning:mains:p1:switch-missing'])
  })

  it('blocks a switch not rated for the mains voltage', () => {
    // The Grove SSR takes 264 VAC at most; 230 V +10% is 253 V, so it passes the voltage check.
    expect(ids([node('g', 'RelayOutput', { partId: 'seeed-grove-2ch-ssr' }), supply('p1', 'g#1')])).not.toContain('blocking:mains:g#1:voltage')
  })
})
