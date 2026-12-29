// Plain LED strips on a Power Switch or a PWM Driver: library parts the node
// lists, checked against the board and sized for their supply. The sketch is untouched.
import { afterEach, describe, expect, it } from 'vitest'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../build/buildProfile'
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { pwmLedLoadBlockIssue } from '../../../build/parts/manifest/pwmLedLoadBlock'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { partOptionsFor } from '../../../build/parts/partOptions'
import { collectSavedParts } from '../../../build/parts/signedParts'
import { calculateElectricalPlan } from '../../../build/power/electricalPlan'
import { pwmLoadSizing } from '../../../build/power/pwmLoadPlan'
import { WIRE_RULES } from '../../../build/power/electricalRules'
import { generateCpp } from '../../../codegen/cppGenerator'
import { pwmStripValidationIssues } from '../../../utils/validateGraph'
import { useGraphStore, type StudioNode } from '../../graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../player/buttonBank'
import {
  pwmLoadFitsSwitch, pwmLoadType, pwmStripBoardChannels, pwmStripIssues, pwmStripLoad, pwmStripOptions, pwmStrips,
  pwmStripSettings, pwmStripsSupplyCurrentIssue,
} from '../pwmLedLoad'
import { stripSupplyFor } from '../powerSupply'
import { ledSupplyRatingMa, supplyCoverage, supplyCoverageSentences, supplySegments } from '../../../build/power/powerCap'
import { partTitleWidth, peripheralTitleBudget, stripLeadsCaption } from '../../../components/BuildDiagram/physicalDiagramLayout'

afterEach(() => resetRegisteredPartsForTests())

const FOUR_CHANNEL = 'yynmos-4-lr7843-mosfet-module' // 7-28 V, 5 A a channel, dimmable
const ONE_CHANNEL = 'lr7843-mosfet-module'           // 6-28 V, 15 A, dimmable
const MOSFETTI = 'monkmakes-mosfetti'                // 3-16 V, 2 A a channel
const EFUSE = 'mikroe-efuse-5-click'

function strip(partId: string, channels: string[], supplyVolts: number, wattsPerMeter: number, extra: Record<string, number> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`, partTypes: ['PowerSwitchOutput'],
    categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 100, height: 10 }, supplyRail: 'none',
    pwmLedLoad: { channels, supplyVolts, wattsPerMeter, ...extra },
  } as unknown as PartManifest
}

const RGB12 = strip('test-rgb-strip-12v', ['r', 'g', 'b'], 12, 14.4, { maxRunM: 5 })
const RGBW24 = strip('test-rgbw-strip-24v', ['r', 'g', 'b', 'w'], 24, 19.2)
const WHITE24 = strip('test-white-strip-24v', ['w'], 24, 9.6)
const CCT24 = strip('test-cct-strip-24v', ['cw', 'ww'], 24, 14.4)
const WHITE12 = strip('test-white-strip-12v', ['w'], 12, 9.6)
const ALL = [RGB12, RGBW24, WHITE24, CCT24, WHITE12]

/** A node's `strips` list: [part, metres] or a full entry. */
const list = (...entries: Array<[string, number] | Record<string, unknown>>) =>
  entries.map((entry) => (Array.isArray(entry) ? { partId: entry[0], lengthM: entry[1] } : entry))

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}
const board = () => node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' })
const S3 = 'esp32:esp32:esp32s3'
const switchNode = (extra: Record<string, unknown> = {}) =>
  node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL, signalPin: 4, signal2Pin: 5, signal3Pin: 6, signal4Pin: 7, ...extra })
const driver = (extra: Record<string, unknown> = {}) => node('drv', 'PwmDriverOutput', extra)
const supply = (voltage: number, ratedCurrentA: number) => node('psu', 'PowerSupply', { voltage, ratedCurrentA })
const switchIssues = (partId: string, ...entries: Array<[string, number]>) => pwmStripIssues('PowerSwitchOutput', { partId, strips: list(...entries) })

function planFor(nodes: StudioNode[]) {
  const exactBoard = boardProfileById('espressif-esp32-s3-devkitc-1')
  const manifest = buildHardwareManifest([board(), ...nodes], [], S3)
  return { manifest, plan: calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), exactBoard) }
}

describe('a plain LED strip as a part', () => {
  it('is filed under the Power Switch as its load, never as a board to choose', () => {
    for (const manifest of ALL) expect(validatePartManifest(manifest, 'downloaded').status, manifest.partId).toBe('ok')
    registerParts(ALL, 'downloaded')
    const boards = partOptionsFor('PowerSwitchOutput').map((option) => option.id)
    expect(boards).toContain(FOUR_CHANNEL)
    for (const manifest of ALL) expect(boards).not.toContain(manifest.partId)
  })

  it('lists its leads colour first, then one white or a tunable pair', () => {
    expect(pwmLedLoadBlockIssue(RGBW24.pwmLedLoad)).toBeNull()
    expect(pwmLedLoadBlockIssue({ channels: ['g', 'r', 'b'] })).toMatch(/r, g, b first/)
    expect(pwmLedLoadBlockIssue({ channels: ['r', 'g'] })).toMatch(/r, g, b first/)
    expect(pwmLedLoadBlockIssue({ channels: ['w', 'r', 'g', 'b'] })).toMatch(/r, g, b first/)
    expect(pwmLedLoadBlockIssue({ channels: ['r', 'g', 'b', 'w', 'cw'] })).toMatch(/w alone, or cw then ww/)
    expect(pwmLedLoadBlockIssue({ channels: ['ww', 'cw'] })).toMatch(/cw then ww/)
    expect(pwmLedLoadBlockIssue({ channels: ['w', 'w'] })).toMatch(/twice/)
    expect(validatePartManifest(strip('test-bad', ['b', 'g', 'r'], 12, 10), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(strip('test-36', ['w'], 36, 10), 'downloaded').status).toBe('invalid')
  })

  it('needs manifest format 2, and cannot also be a switch board', () => {
    expect(requiredManifestVersion(RGB12 as unknown as Record<string, unknown>).version).toBe(2)
    const low = validatePartManifest({ ...RGB12, manifestVersion: 1 }, 'downloaded')
    expect(low.status === 'invalid' && low.errors.join('\n')).toContain('needs format 2')
    registerParts(ALL, 'downloaded')
    const both = { ...RGB12, mosfet: { channels: 1, device: 'X', trigger: 'active-high', loadSupply: '', continuousCurrent: '', optoIsolated: false, flybackDiode: false } }
    expect(validatePartManifest(both, 'downloaded').status).toBe('invalid')
  })

  it('refuses per-lead watts that do not agree with the strip\'s total', () => {
    expect(pwmLedLoadBlockIssue({ channels: ['r', 'g', 'b'], wattsPerMeter: 14.4, channelWattsPerMeter: [4.8, 4.8] }))
      .toMatch(/one figure for each channel/)
    expect(pwmLedLoadBlockIssue({ channels: ['w'], wattsPerMeter: 5, channelWattsPerMeter: [6] }))
      .toMatch(/no channel draws more than wattsPerMeter/)
    expect(pwmLedLoadBlockIssue({ channels: ['cw', 'ww'], wattsPerMeter: 20, channelWattsPerMeter: [9.6, 9.6] }))
      .toMatch(/no more than channelWattsPerMeter added up/)
    expect(pwmLedLoadBlockIssue({ channels: ['cw', 'ww'], wattsPerMeter: 14.4, channelWattsPerMeter: [9.6, 9.6] })).toBeNull()
  })
})

describe('listing strips on a node', () => {
  it('offers only the strips the board can carry', () => {
    registerParts(ALL, 'downloaded')
    const ids = ALL.map((manifest) => manifest.partId)
    expect(pwmStripOptions('PowerSwitchOutput', FOUR_CHANNEL)).toEqual(ids)
    // One channel: a single white, nothing with more leads.
    expect(pwmStripOptions('PowerSwitchOutput', ONE_CHANNEL)).toEqual(['test-white-strip-24v', 'test-white-strip-12v'])
    expect(pwmLoadFitsSwitch(EFUSE, WHITE24.pwmLedLoad!)).toBe(false)
    expect(pwmStripBoardChannels('PowerSwitchOutput', EFUSE)).toBe(0)
    expect(pwmStripOptions('PwmDriverOutput', undefined)).toEqual(ids)
    expect(pwmStripBoardChannels('PwmDriverOutput', undefined)).toBe(16)
  })

  it('reads the list held to what its fields allow', () => {
    expect(pwmStripSettings({ strips: 'nope' })).toEqual([])
    expect(pwmStripSettings({
      strips: [{ partId: ' a ', lengthM: 900, firstChannel: -2, poweredBy: 'psu' }, { partId: '' }, null, { partId: 'b', lengthM: 'x', firstChannel: 3.5 }],
    })).toEqual([
      { partId: 'a', lengthM: 50, firstChannel: 0, poweredBy: 'psu' },
      { partId: 'b', lengthM: 1, firstChannel: 0, poweredBy: '' },
    ])
  })

  it('lets the first strip decide a Power Switch\'s load type', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmLoadType([])).toBeNull()
    expect(pwmLoadType(pwmStripSettings({ strips: list(['test-rgbw-strip-24v', 1]) }))).toBe('rgb')
    expect(pwmLoadType(pwmStripSettings({ strips: list(['test-cct-strip-24v', 1]) }))).toBe('channels')
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadType', { partId: FOUR_CHANNEL })).toBe(true)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadType', { partId: FOUR_CHANNEL, strips: list(['test-rgb-strip-12v', 1]) })).toBe(false)

    useGraphStore.setState({ nodes: [switchNode()], edges: [] })
    const props = () => useGraphStore.getState().nodes[0].data.properties
    expect(props().loadType).toBe('channels')
    useGraphStore.getState().updateNodeProperty('sw', 'strips', list(['test-rgb-strip-12v', 1], ['test-white-strip-12v', 1]))
    expect(props().loadType).toBe('rgb')
    useGraphStore.getState().updateNodeProperty('sw', 'strips', list(['test-cct-strip-24v', 1]))
    expect(props().loadType).toBe('channels')
    // Emptying the list leaves the load type where it was: it is the user's again.
    useGraphStore.getState().updateNodeProperty('sw', 'strips', [])
    expect(props().loadType).toBe('channels')
  })

  it('carries every listed strip part in the save', () => {
    registerParts(ALL, 'downloaded')
    const parts = collectSavedParts([switchNode({ strips: list(['test-rgb-strip-12v', 1], ['test-white-strip-12v', 1]) })])
    expect(Object.keys(parts).sort()).toEqual(['test-rgb-strip-12v', 'test-white-strip-12v', FOUR_CHANNEL].sort())
    expect(Object.keys(collectSavedParts([switchNode()]))).toEqual([FOUR_CHANNEL])
    expect(Object.keys(collectSavedParts([driver({ strips: list(['test-cct-strip-24v', 2]) })]))).toContain('test-cct-strip-24v')
  })
})

describe('strips on a Power Switch', () => {
  it('totals each strip\'s draw from watts a metre and length', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmStripLoad({ partId: 'test-rgb-strip-12v', lengthM: 5 })).toMatchObject({ volts: 12, watts: 72, amps: 6, channelAmps: 2 })
    expect(pwmStripLoad({ partId: 'no-such-strip', lengthM: 1 })).toBeNull()
  })

  it('fills the channels in list order', () => {
    registerParts(ALL, 'downloaded')
    const strips = pwmStrips('PowerSwitchOutput', { strips: list(['test-rgb-strip-12v', 2], ['test-white-strip-12v', 2]) })
    expect(strips.map((entry) => entry.leads)).toEqual([
      [{ lead: 'r', channel: 0 }, { lead: 'g', channel: 1 }, { lead: 'b', channel: 2 }],
      [{ lead: 'w', channel: 3 }],
    ])
    expect(switchIssues(FOUR_CHANNEL, ['test-rgb-strip-12v', 2], ['test-white-strip-12v', 2])).toEqual([])
  })

  it('refuses a colour strip anywhere but first', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = switchIssues(FOUR_CHANNEL, ['test-white-strip-12v', 1], ['test-rgb-strip-12v', 1])
    expect(issue).toMatchObject({ id: 'order', strip: 2, blocking: true, title: 'Strip 2: A colour strip has to be the first on a Power Switch' })
    expect(issue.detail).toContain('Here it would start on channel 2')
  })

  it('refuses strips past the board\'s last channel', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = switchIssues(FOUR_CHANNEL, ['test-white-strip-24v', 1], ['test-white-strip-24v', 1], ['test-white-strip-24v', 1], ['test-cct-strip-24v', 1])
    expect(issue).toMatchObject({ id: 'board', strip: 4, blocking: true })
    expect(issue.detail).toBe('Test test-cct-strip-24v has 2 leads to switch, which would take channels 4 to 5, and this board has 4 channels.')
    expect(switchIssues(ONE_CHANNEL, ['test-rgb-strip-12v', 1])[0]).toMatchObject({ id: 'board', strip: 1 })
    expect(switchIssues(EFUSE, ['test-white-strip-24v', 1])[0]).toMatchObject({ id: 'board', title: 'A protected switch cannot carry a strip' })
  })

  it('needs one voltage for every strip on the board', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = switchIssues(FOUR_CHANNEL, ['test-white-strip-12v', 1], ['test-white-strip-24v', 1])
    expect(issue).toMatchObject({ id: 'rail-mix', strip: 2, blocking: true })
    expect(issue.detail).toContain('Test test-white-strip-24v runs from 24 V while Test test-white-strip-12v runs from 12 V')
  })

  it('refuses a rail the board cannot switch', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = switchIssues(MOSFETTI, ['test-rgbw-strip-24v', 1])
    expect(issue).toMatchObject({ id: 'voltage', blocking: true })
    expect(issue.detail).toBe('Test test-rgbw-strip-24v runs from 24 V, and this board switches 3 to 16 V.')
  })

  it('refuses more current than a channel switches, and says how much strip fits', () => {
    registerParts(ALL, 'downloaded')
    // 30 m of 14.4 W/m at 12 V is 36 A, 12 A a channel; the board switches 5 A a channel.
    const [issue] = switchIssues(FOUR_CHANNEL, ['test-rgb-strip-12v', 30]).filter((entry) => entry.id === 'current')
    expect(issue.detail).toContain('draws 12.0 A a channel at full brightness, and this board switches 5.0 A a channel')
    expect(issue.fix).toBe('Fit 12.5 m or less on this board, or split the strip across two switch boards.')
  })

  it('judges each lead by its own watts when the part gives them', () => {
    // A 24 V RGBW strip whose white draws 12 W/m and each colour 3.6 W/m; 19.2 W/m every channel on.
    const uneven = strip('test-rgbw-uneven-24v', ['r', 'g', 'b', 'w'], 24, 19.2, {})
    uneven.pwmLedLoad!.channelWattsPerMeter = [3.6, 3.6, 3.6, 12]
    expect(validatePartManifest(uneven, 'downloaded').status).toBe('ok')
    registerParts([uneven], 'downloaded')
    expect(pwmStripLoad({ partId: 'test-rgbw-uneven-24v', lengthM: 10 })).toMatchObject({ watts: 192, amps: 8, channelAmps: 5, heaviestChannel: 'w' })
    expect(switchIssues(FOUR_CHANNEL, ['test-rgbw-uneven-24v', 10])).toEqual([])
    // 12 m: an even share would be 2.4 A a lead, but the white lead carries 6 A.
    const [issue] = switchIssues(FOUR_CHANNEL, ['test-rgbw-uneven-24v', 12]).filter((entry) => entry.id === 'current')
    expect(issue.detail).toContain('draws 6.0 A on its white (w) lead at full brightness')
    expect(issue.fix).toBe('Fit 10 m or less on this board, or split the strip across two switch boards.')
  })

  it('warns past the run one feed lights evenly', () => {
    registerParts(ALL, 'downloaded')
    expect(switchIssues(FOUR_CHANNEL, ['test-rgb-strip-12v', 8])).toEqual([expect.objectContaining({ id: 'run', blocking: false })])
  })
})

describe('strips on a PWM Driver', () => {
  const driverIssues = (...entries: Record<string, unknown>[]) => pwmStripIssues('PwmDriverOutput', { strips: entries })

  it('gives each strip the channels from its own first channel', () => {
    registerParts(ALL, 'downloaded')
    const strips = pwmStrips('PwmDriverOutput', { strips: [{ partId: 'test-rgbw-strip-24v', lengthM: 1, firstChannel: 4 }] })
    expect(strips[0].leads).toEqual([{ lead: 'r', channel: 4 }, { lead: 'g', channel: 5 }, { lead: 'b', channel: 6 }, { lead: 'w', channel: 7 }])
  })

  it('refuses leads past the last channel', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = driverIssues({ partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 14 })
    expect(issue).toMatchObject({ id: 'board', blocking: true })
    expect(issue.detail).toBe('Test test-rgb-strip-12v has 3 leads, which would take channels 14 to 16, and this driver\'s channels are 0 to 15.')
    expect(issue.fix).toBe('Start the strip at channel 13 or lower.')
  })

  it('refuses two strips on one channel', () => {
    registerParts(ALL, 'downloaded')
    const issues = driverIssues(
      { partId: 'test-rgb-strip-12v', lengthM: 1, firstChannel: 0 },
      { partId: 'test-cct-strip-24v', lengthM: 1, firstChannel: 2 },
    )
    expect(issues).toEqual([expect.objectContaining({ id: 'overlap', strip: 2, blocking: true, title: 'Strip 2: Two strips share a channel' })])
    expect(issues[0].detail).toBe('Test test-cct-strip-24v would take channels 2 to 3, and channel 2 already dims strip 1, Test test-rgb-strip-12v.')
    expect(issues[0].fix).toBe('Give each strip its own channels: start this one at channel 3 or later, if that fits.')
    expect(driverIssues(
      { partId: 'test-rgb-strip-12v', lengthM: 1, firstChannel: 0 },
      { partId: 'test-cct-strip-24v', lengthM: 1, firstChannel: 3 },
    )).toEqual([])
  })

  it('has no channel current limit of its own; a long strip only warns about its run', () => {
    registerParts(ALL, 'downloaded')
    const issues = driverIssues({ partId: 'test-rgb-strip-12v', lengthM: 30, firstChannel: 0 })
    expect(issues.map((entry) => entry.id)).toEqual(['run'])
    expect(issues[0].fix).toContain('the same MOSFETs\' drains')
  })

  it('names a MOSFET a lead for each strip, sized from its heaviest lead', () => {
    registerParts(ALL, 'downloaded')
    const { plan } = planFor([driver({ strips: [
      { partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 4 },
      { partId: 'test-rgb-strip-12v', lengthM: 30, firstChannel: 8 },
    ] })])
    const advice = plan.recommendations.filter((line) => line.includes('logic-level N-MOSFET'))
    expect(advice).toHaveLength(2)
    expect(advice[0]).toMatch(/^Adafruit .*, strip 1: /)
    expect(advice[0]).toContain('(R on channel 4, G on channel 5, B on channel 6)')
    // 2 A a lead at 12 V: twice each.
    expect(advice[0]).toContain('Choose one rated 24 V and 4 A or more, with its on-resistance given at a gate voltage of 2.5 V')
    expect(advice[0]).not.toContain('heatsink')
    // 30 m: 12 A a lead.
    expect(advice[1]).toContain('rated 24 V and 24 A or more')
    expect(advice[1]).toContain('fit it to a heatsink: a lead carries 12.0 A')
    expect(plan.blockers.filter((entry) => entry.id.includes(':strip'))).toEqual([])
  })

  it('names no MOSFET for leads that do not fit, and blocks in the plan and Graph Health', () => {
    registerParts(ALL, 'downloaded')
    const over = driver({ strips: [{ partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 14 }] })
    const { plan } = planFor([over])
    expect(plan.blockers.map((entry) => entry.id)).toContain('pwm-driver-output:drv:strip1-board')
    expect(plan.recommendations.some((line) => line.includes('logic-level N-MOSFET'))).toBe(false)
    expect(pwmStripValidationIssues([board(), over]).find((entry) => entry.id === 'drv-strip1-board'))
      .toMatchObject({ severity: 'error', propertyKey: 'strips' })
  })

  it('lists each strip on the Build Diagram and captions the MOSFET gates on one line', () => {
    registerParts(ALL, 'downloaded')
    const itemOf = (strips: Record<string, unknown>[]) => planFor([driver({ strips })]).manifest.items.find((entry) => entry.kind === 'pwm-driver-output')!
    const one = itemOf([{ partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 4 }])
    expect(one.facts).toMatchObject({
      strips: ['5 m of Test test-rgb-strip-12v on channels 4–6, 12 V, 6.0 A at full brightness (72 W), 2.0 A a channel'],
      stripParts: ['test-rgb-strip-12v'], stripLengthsM: [5], stripFirstChannels: [4], stripSupplies: [''],
      stripLeads: 'FET GATES R G B → CH4–6',
    })
    expect(stripLeadsCaption(one)).toBe('FET GATES R G B → CH4–6')
    expect(itemOf([{ partId: 'test-white-strip-24v', lengthM: 1 }]).facts.stripLeads).toBe('FET GATE W → CH0')
    const several = itemOf([
      { partId: 'test-rgb-strip-12v', lengthM: 1, firstChannel: 0 },
      { partId: 'test-rgb-strip-12v', lengthM: 1, firstChannel: 3 },
      { partId: 'test-cct-strip-24v', lengthM: 1, firstChannel: 6 },
    ])
    expect(stripLeadsCaption(several)).toBe('3 STRIPS · 8 FET GATES')

    const rgbcct = strip('test-rgbcct-strip-24v', ['r', 'g', 'b', 'cw', 'ww'], 24, 24)
    registerParts([rgbcct], 'downloaded')
    const caption = stripLeadsCaption(itemOf([{ partId: 'test-rgbcct-strip-24v', lengthM: 1, firstChannel: 10 }]))
    expect(caption).toBe('FET GATES R G B CW WW → CH10–14')
    expect(partTitleWidth(`STRIP ${caption}`) * (11 / 16)).toBeLessThanOrEqual(peripheralTitleBudget())
  })
})

describe('the plan and Graph Health for a Power Switch\'s strips', () => {
  it('lists each strip on the Build Diagram and sizes the board\'s one supply for them together', () => {
    registerParts(ALL, 'downloaded')
    const { manifest, plan } = planFor([switchNode({ loadType: 'rgb', strips: list(['test-rgb-strip-12v', 5], ['test-white-strip-12v', 5]) })])
    const item = manifest.items.find((entry) => entry.kind === 'power-switch-output')!
    expect(item.facts.strips).toEqual([
      '5 m of Test test-rgb-strip-12v on channels 1–3, 12 V, 6.0 A at full brightness (72 W), 2.0 A a channel',
      '5 m of Test test-white-strip-12v on channel 4, 12 V, 4.0 A at full brightness (48 W), 4.0 A a channel',
    ])
    expect(plan.blockers.filter((issue) => issue.id.includes(':strip'))).toEqual([])
    const advice = plan.recommendations.find((line) => line.includes('Test test-rgb-strip-12v'))!
    expect(advice).toContain('5 m of Test test-rgb-strip-12v and 5 m of Test test-white-strip-12v draw 10 A at 12 V with every channel full (120 W)')
    expect(advice).toMatch(/Give them a 12 V supply rated \d+(\.\d)? A or more, a \d+(\.\d)? A fuse on the strips' shared \+ lead, and AWG \d+ wire/)
    const loads = [pwmStripLoad({ partId: 'test-rgb-strip-12v', lengthM: 5 })!, pwmStripLoad({ partId: 'test-white-strip-12v', lengthM: 5 })!]
    expect(pwmLoadSizing('x', loads)).toBe(advice.replace(/^[^:]+/, 'x'))
    expect(pwmLoadSizing('x', loads.slice(0, 1))).toContain('draws 6 A at 12 V with every channel full (72 W). Give it a 12 V supply')
  })

  it('blocks the build and raises a Graph Health error for the same finding', () => {
    registerParts(ALL, 'downloaded')
    const over = switchNode({ loadType: 'rgb', strips: list(['test-rgb-strip-12v', 30]) })
    expect(planFor([over]).plan.blockers.map((issue) => issue.id)).toContain('power-switch-output:sw:strip1-current')
    const health = pwmStripValidationIssues([board(), over]).filter((issue) => issue.id.startsWith('sw-strip'))
    expect(health.map((issue) => [issue.id, issue.severity, issue.propertyKey])).toEqual(expect.arrayContaining([['sw-strip1-current', 'error', 'strips']]))
  })

  it('warns about a strip this version does not have, without holding the node', () => {
    const health = pwmStripValidationIssues([board(), switchNode({ strips: list(['strip-from-a-newer-library', 1]) })])
    expect(health.find((issue) => issue.id === 'sw-strip1-unknown')).toMatchObject({ severity: 'warning', propertyKey: 'strips' })
    expect(health[0].message).toContain('the strips after it are placed as if it took no channels')
  })

  it('says nothing for a node that lists no strip', () => {
    const { manifest, plan } = planFor([switchNode()])
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts).not.toHaveProperty('strips')
    expect(plan.recommendations.some((line) => line.includes('every channel full'))).toBe(false)
  })

  it('leaves the sketch exactly as it was, on either node', () => {
    registerParts(ALL, 'downloaded')
    const switchSketch = (extra: Record<string, unknown>) => generateCpp(
      [board(), node('button', 'ButtonBank', { buttons: singleButtonRow(15) }), switchNode({ loadType: 'rgb', ...extra })],
      [{ id: 'e', source: 'button', sourceHandle: FIRST_BUTTON_HANDLE, target: 'sw', targetHandle: 'on' }] as never,
    )
    expect(switchSketch({ strips: list(['test-rgb-strip-12v', 5], ['test-white-strip-12v', 1]) })).toBe(switchSketch({}))
    const driverSketch = (extra: Record<string, unknown>) => generateCpp(
      [board(), node('wave', 'Wave', { frequency: 0.2 }), driver(extra)],
      [{ id: 'e', source: 'wave', sourceHandle: 'result', target: 'drv', targetHandle: 'channel0' }] as never,
    )
    expect(driverSketch({ strips: [{ partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 0 }] })).toBe(driverSketch({}))
    expect(driverSketch({})).toContain('_pcaSet(')
  })
})

describe('strips on a bench supply', () => {
  /** 60 WS2815 pixels on the same 12 V supply: 1.5 A at full white. */
  const leds = () => node('out', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2815', dataPin: 14, poweredBy: 'psu' })
  const rgbSwitch = (extra: Record<string, unknown> = {}) => switchNode({ loadType: 'rgb', strips: list(['test-rgb-strip-12v', 5]), ...extra })

  it('keeps their own supply unless the node names one', () => {
    registerParts(ALL, 'downloaded')
    const own = rgbSwitch()
    const nodes = [board(), supply(12, 20), leds(), own]
    expect(stripSupplyFor(nodes, own.data.properties)).toBeUndefined()
    expect(supplySegments(nodes).map((segment) => segment.stripMa)).toEqual([0])
    const { manifest, plan } = planFor(nodes.slice(1))
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts.stripSupplies).toEqual([''])
    expect(plan.recommendations.join('\n')).toContain('is not counted with theirs')
  })

  it('shares a supply the switch names: checked against it, and the LEDs\' cap leaves the strips\' draw spare', () => {
    registerParts(ALL, 'downloaded')
    const nodes = [board(), supply(12, 20), leds(), rgbSwitch({ poweredBy: 'psu' })]
    const { manifest, plan } = planFor(nodes.slice(1))
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts.stripSupplies).toEqual(['power-supply:psu'])
    expect(plan.blockers.filter((issue) => issue.id.includes('strip'))).toEqual([])
    expect(plan.warnings.filter((issue) => issue.id.includes('strip'))).toEqual([])
    expect(plan.recommendations.join('\n')).toMatch(/draws 6 A at 12 V with every channel full \(72 W\)\. Take it from Power Supply at the supply terminal, through a \d+ A fuse/)
    expect(plan.totals!.supplies.find((zone) => zone.ownedSupply?.itemId === 'power-supply:psu')?.stripLoadMa).toBe(6000)
    // 20 A less the strip's 6 A is what the LEDs and their default cap get.
    expect(supplySegments(nodes)).toEqual([expect.objectContaining({ ratingMa: 20000, stripMa: 6000 })])
    expect(ledSupplyRatingMa(nodes)).toBe(14000)
    const coverage = supplyCoverage(supplySegments(nodes), 1500, 'esp32', 12)!
    expect(supplyCoverageSentences(coverage).allows).toBe('Your 20 A supply, less 6 A for LED strips on it, covers full white.')
  })

  it('gives each driver strip its own supply', () => {
    registerParts(ALL, 'downloaded')
    const nodes = [board(), supply(12, 20), leds(), driver({ strips: [
      { partId: 'test-rgb-strip-12v', lengthM: 5, firstChannel: 0, poweredBy: 'psu' },
      { partId: 'test-white-strip-24v', lengthM: 5, firstChannel: 3 },
    ] })]
    expect(supplySegments(nodes)).toEqual([expect.objectContaining({ stripMa: 6000 })])
    const { manifest, plan } = planFor(nodes.slice(1))
    expect(manifest.items.find((entry) => entry.kind === 'pwm-driver-output')!.facts.stripSupplies).toEqual(['power-supply:psu', ''])
    const sizing = plan.recommendations.filter((line) => line.includes('every channel full'))
    expect(sizing[0]).toMatch(/strip 1: .*Take it from Power Supply/)
    expect(sizing[1]).toMatch(/strip 2: .*Give it a 24 V supply/)
  })

  it('refuses a supply at another voltage, in the plan and Graph Health', () => {
    registerParts(ALL, 'downloaded')
    const nodes = [board(), supply(24, 20), rgbSwitch({ poweredBy: 'psu' })]
    expect(planFor(nodes.slice(1)).plan.blockers.map((issue) => issue.id)).toContain('power-switch-output:sw:strip1-supply-voltage')
    const health = pwmStripValidationIssues(nodes).find((issue) => issue.id === 'sw-strip1-supply-voltage')
    expect(health).toMatchObject({ severity: 'error', propertyKey: 'poweredBy' })
    expect(health?.message).toContain('That voltage can damage the strip')
    const onDriver = [board(), supply(24, 20), driver({ strips: [{ partId: 'test-rgb-strip-12v', lengthM: 1, poweredBy: 'psu' }] })]
    expect(pwmStripValidationIssues(onDriver).find((issue) => issue.id === 'drv-strip1-supply-voltage')).toMatchObject({ propertyKey: 'strips' })
  })

  it('warns once for a supply its strips together overload, every board\'s counted', () => {
    registerParts(ALL, 'downloaded')
    // 6 A and 4 A: each fits an 8 A supply alone, not together.
    const nodes = [board(), supply(12, 8), rgbSwitch({ poweredBy: 'psu' }),
      driver({ strips: [{ partId: 'test-white-strip-12v', lengthM: 5, poweredBy: 'psu' }] })]
    const warnings = planFor(nodes.slice(1)).plan.warnings.filter((issue) => issue.id.includes('strips-supply-current'))
    expect(warnings.map((issue) => issue.id)).toEqual(['power-supply:psu:strips-supply-current'])
    const health = pwmStripValidationIssues(nodes).filter((issue) => issue.id.includes('supply-current'))
    expect(health).toEqual([expect.objectContaining({ id: 'psu-strips-supply-current', severity: 'warning', nodeIds: ['psu', 'sw', 'drv'] })])
    expect(health[0].message).toBe('The 2 LED strips on Power Supply draw 10.0 A with every channel full, and Power Supply is rated 8.0 A. Nothing limits a strip\'s current, so the supply is overloaded whenever they are bright.')
    expect(pwmStripsSupplyCurrentIssue({ name: 'psu', voltage: 12, ratedCurrentMa: 6000 }, 6000, 1)).toBeNull()
  })

  it('counts the strips on the converters\' source with them', () => {
    registerParts(ALL, 'downloaded')
    const { plan } = planFor([
      supply(24, 5),
      node('buck', 'PowerConverter', { partId: 'mean-well-sd-100b-5', sourceVoltage: 24 }),
      node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin: 14, poweredBy: 'psu' }),
      // 5 m of 19.2 W/m at 24 V: 4 A beside the converters on a 5 A supply.
      switchNode({ loadType: 'channels', strips: list(['test-rgbw-strip-24v', 5]), poweredBy: 'psu' }),
    ])
    const warning = plan.warnings.find((issue) => issue.id === 'power-supply:psu:source-undersized')
    expect(warning?.detail).toMatch(/^The converters and .*'s strip draw up to /)
  })
})

// The fuse protects the feed wire, so the wire has to carry the fuse's rating:
// sized to the load alone, a fault between the two never blows the fuse.
describe('plain strip feed wire against its fuse', () => {
  it.each([
    [12.8, 24], // a 20 A fuse: AWG 18 carries 14 A
    [24, 12], // a 40 A fuse: AWG 12 carries 30 A
    [6, 12],
    [0.4, 5],
  ])('%f A at %i V: the wire carries the fuse rating', (amps, volts) => {
    const load = { volts, amps, watts: amps * volts, lengthM: 5, label: 'strip' } as Parameters<typeof pwmLoadSizing>[1][number]
    for (const shared of [undefined, { name: 'the bench supply' } as Parameters<typeof pwmLoadSizing>[2]]) {
      const sentence = pwmLoadSizing('x', [load], shared)
      const fuseA = Number(/a (\d+(?:\.\d+)?) A fuse/.exec(sentence)![1])
      const awg = Number(/AWG (\d+) wire/.exec(sentence)![1])
      const ampacityA = WIRE_RULES.find((rule) => rule.awg === awg)!.continuousAmpacityMa / 1000
      expect(ampacityA, sentence).toBeGreaterThanOrEqual(fuseA)
    }
  })
})
