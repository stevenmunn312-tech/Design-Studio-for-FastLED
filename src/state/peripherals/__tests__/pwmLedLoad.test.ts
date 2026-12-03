// A plain LED strip on a Power Switch or a PWM Driver: a library part the node
// names, checked against the board and sized for its supply. The sketch is untouched.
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
import { generateCpp } from '../../../codegen/cppGenerator'
import { pwmStripValidationIssues } from '../../../utils/validateGraph'
import { useGraphStore, type StudioNode } from '../../graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY, propertyOptions, selectOptionLabel } from '../../nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../player/buttonBank'
import {
  pwmDriverLoadIssues, pwmDriverLoadOptions, pwmDriverStripChannels, pwmStripLoad, pwmLoadFitsSwitch, pwmLoadIssues, pwmLoadOptions,
  pwmLoadSupplyIssues, pwmLoadType,
} from '../pwmLedLoad'
import { stripSupplyFor } from '../powerSupply'
import { ledSupplyRatingMa, supplyCoverage, supplyCoverageSentences, supplySegments } from '../../../build/power/powerCap'
import { partTitleWidth, peripheralTitleBudget, stripLeadsCaption } from '../../../components/BuildDiagram/physicalDiagramLayout'

afterEach(() => resetRegisteredPartsForTests())

const FOUR_CHANNEL = 'yynmos-4-lr7843-mosfet-module' // 7-28 V, 5 A a channel, dimmable
const ONE_CHANNEL = 'lr7843-mosfet-module'           // 6-28 V, 15 A, dimmable
const MOSFETTI = 'monkmakes-mosfetti'                // 3-16 V, 2 A a channel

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
const ALL = [RGB12, RGBW24, WHITE24, CCT24]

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
})

describe('naming a strip on the node', () => {
  it('offers only the strips the board can carry', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmLoadOptions(FOUR_CHANNEL)).toEqual(ALL.map((manifest) => manifest.partId))
    // One channel: a single white, nothing with more leads.
    expect(pwmLoadOptions(ONE_CHANNEL)).toEqual(['test-white-strip-24v'])
    expect(pwmLoadFitsSwitch('mikroe-efuse-5-click', WHITE24.pwmLedLoad!)).toBe(false)
    expect(propertyOptions('PowerSwitchOutput', 'loadPartId', { partId: ONE_CHANNEL })).toEqual(['', 'test-white-strip-24v'])
    // A strip saved on a board that cannot carry it stays in the list, so the field shows it.
    expect(propertyOptions('PowerSwitchOutput', 'loadPartId', { partId: ONE_CHANNEL, loadPartId: 'test-rgb-strip-12v' }))
      .toEqual(['', 'test-white-strip-24v', 'test-rgb-strip-12v'])
    expect(selectOptionLabel('PowerSwitchOutput', 'loadPartId', '')).toBe('Not stated')
    expect(selectOptionLabel('PowerSwitchOutput', 'loadPartId', 'test-rgb-strip-12v')).toBe('Test test-rgb-strip-12v')
  })

  it('shows the length only with a strip, and lets the strip decide the load type', () => {
    registerParts(ALL, 'downloaded')
    const none = { partId: FOUR_CHANNEL }
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadPartId', none)).toBe(true)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadLengthM', none)).toBe(false)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadType', none)).toBe(true)
    const named = { partId: FOUR_CHANNEL, loadPartId: 'test-rgb-strip-12v' }
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadLengthM', named)).toBe(true)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadType', named)).toBe(false)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadPartId', { partId: 'mikroe-efuse-5-click' })).toBe(false)
    expect(pwmLoadType(RGBW24.pwmLedLoad!)).toBe('rgb')
    expect(pwmLoadType(CCT24.pwmLedLoad!)).toBe('channels')
  })

  it('puts the node on an RGB strip load when a colour strip is chosen, and back for a white one', () => {
    registerParts(ALL, 'downloaded')
    useGraphStore.setState({ nodes: [node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL })], edges: [] })
    const props = () => useGraphStore.getState().nodes[0].data.properties
    expect(props().loadType).toBe('channels')
    useGraphStore.getState().updateNodeProperty('sw', 'loadPartId', 'test-rgbw-strip-24v')
    expect(props()).toMatchObject({ loadPartId: 'test-rgbw-strip-24v', loadType: 'rgb' })
    useGraphStore.getState().updateNodeProperty('sw', 'loadPartId', 'test-cct-strip-24v')
    expect(props().loadType).toBe('channels')
    // Clearing the strip leaves the load type where it was: it is the user's again.
    useGraphStore.getState().updateNodeProperty('sw', 'loadPartId', '')
    expect(props().loadType).toBe('channels')
  })

  it('travels in the save with the node that names it', () => {
    registerParts(ALL, 'downloaded')
    const parts = collectSavedParts([node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL, loadPartId: 'test-rgb-strip-12v' })])
    expect(Object.keys(parts).sort()).toEqual(['test-rgb-strip-12v', FOUR_CHANNEL].sort())
    expect(Object.keys(collectSavedParts([node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL })]))).toEqual([FOUR_CHANNEL])
  })
})

describe('the strip against its switch board', () => {
  it('totals the draw from watts a metre and length, shared between the channels', () => {
    registerParts(ALL, 'downloaded')
    const load = pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })!
    expect(load).toMatchObject({ volts: 12, watts: 72, amps: 6, channelAmps: 2 })
    expect(pwmStripLoad({ loadPartId: '' })).toBeNull()
    expect(pwmStripLoad({ loadPartId: 'no-such-strip' })).toBeNull()
    // Length is held to what the field allows.
    expect(pwmStripLoad({ loadPartId: 'test-white-strip-24v', loadLengthM: 900 })!.lengthM).toBe(50)
  })

  it('passes a strip inside the board\'s voltage and current', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmLoadIssues(FOUR_CHANNEL, pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })!)).toEqual([])
  })

  it('refuses a rail the board cannot switch', () => {
    registerParts(ALL, 'downloaded')
    // The Mosfetti switches 3 to 16 V.
    const [issue] = pwmLoadIssues(MOSFETTI, pwmStripLoad({ loadPartId: 'test-rgbw-strip-24v', loadLengthM: 1 })!)
    expect(issue).toMatchObject({ id: 'voltage', blocking: true })
    expect(issue.detail).toBe('Test test-rgbw-strip-24v runs from 24 V, and this board switches 3 to 16 V.')
  })

  it('refuses more current than a channel switches, and says how much strip fits', () => {
    registerParts(ALL, 'downloaded')
    // 30 m of 14.4 W/m at 12 V is 36 A, 12 A a channel; the board switches 5 A a channel.
    const [issue] = pwmLoadIssues(FOUR_CHANNEL, pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 30 })!)
      .filter((entry) => entry.id === 'current')
    expect(issue).toMatchObject({ blocking: true })
    expect(issue.detail).toContain('draws 12.0 A a channel at full brightness, and this board switches 5.0 A a channel')
    // 5 A x 3 channels x 12 V / 14.4 W/m = 12.5 m.
    expect(issue.fix).toBe('Fit 12.5 m or less on this board, or split the strip across two switch boards.')
  })

  it('judges each lead by its own watts when the part gives them', () => {
    // A 24 V RGBW strip whose white draws 12 W/m and each colour 3.6 W/m; 19.2 W/m every channel on.
    const uneven = strip('test-rgbw-uneven-24v', ['r', 'g', 'b', 'w'], 24, 19.2, {})
    uneven.pwmLedLoad!.channelWattsPerMeter = [3.6, 3.6, 3.6, 12]
    expect(validatePartManifest(uneven, 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(uneven as unknown as Record<string, unknown>).version).toBe(2)
    registerParts([uneven], 'downloaded')

    const fits = pwmStripLoad({ loadPartId: 'test-rgbw-uneven-24v', loadLengthM: 10 })!
    // The supply still sees every channel on: 19.2 W/m x 10 m at 24 V.
    expect(fits).toMatchObject({ watts: 192, amps: 8, channelAmps: 5, heaviestChannel: 'w' })
    expect(pwmLoadIssues(FOUR_CHANNEL, fits)).toEqual([])

    // 12 m: an even share would be 2.4 A a lead, but the white lead carries 6 A.
    const [issue] = pwmLoadIssues(FOUR_CHANNEL, pwmStripLoad({ loadPartId: 'test-rgbw-uneven-24v', loadLengthM: 12 })!)
      .filter((entry) => entry.id === 'current')
    expect(issue.detail).toContain('draws 6.0 A on its white (w) lead at full brightness')
    // 5 A x 24 V / 12 W/m = 10 m.
    expect(issue.fix).toBe('Fit 10 m or less on this board, or split the strip across two switch boards.')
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

  it('warns past the run one feed lights evenly', () => {
    registerParts(ALL, 'downloaded')
    const issues = pwmLoadIssues(FOUR_CHANNEL, pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 8 })!)
    expect(issues).toEqual([expect.objectContaining({ id: 'run', blocking: false })])
  })

  it('refuses a strip with more leads than the board has channels', () => {
    registerParts(ALL, 'downloaded')
    const [issue] = pwmLoadIssues(ONE_CHANNEL, pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 1 })!)
    expect(issue).toMatchObject({ id: 'board', blocking: true })
  })
})

describe('the plan and Graph Health for a strip', () => {
  const switchNode = (extra: Record<string, unknown>) =>
    node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL, signalPin: 4, signal2Pin: 5, signal3Pin: 6, signal4Pin: 7, ...extra })

  it('lists the strip on the Build Diagram and sizes its supply, fuse and wire', () => {
    registerParts(ALL, 'downloaded')
    const { manifest, plan } = planFor([switchNode({ loadType: 'rgb', loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })])
    const item = manifest.items.find((entry) => entry.kind === 'power-switch-output')!
    expect(item.facts).toMatchObject({
      loadPartId: 'test-rgb-strip-12v', loadLengthM: 5, strip: '5 m of Test test-rgb-strip-12v', stripRail: '12 V',
      stripDraw: '6.0 A at full brightness (72 W), 2.0 A a channel',
    })
    expect(plan.blockers.filter((issue) => issue.id.includes(':strip-'))).toEqual([])
    const advice = plan.recommendations.find((line) => line.includes('Test test-rgb-strip-12v'))!
    // 6 A with 20% headroom; a fuse loaded to 75% at most.
    expect(advice).toContain('draws 6 A at 12 V with every channel full (72 W)')
    expect(advice).toMatch(/Give it a 12 V supply rated \d+(\.\d)? A or more, a \d+(\.\d)? A fuse on the strip's \+ lead, and AWG \d+ wire/)
    expect(advice).toContain('is not counted with theirs')
    expect(pwmLoadSizing('x', pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })!)).toBe(advice.replace(/^[^:]+/, 'x'))
  })

  it('blocks the build and raises a Graph Health error for the same finding', () => {
    registerParts(ALL, 'downloaded')
    const over = switchNode({ loadType: 'rgb', loadPartId: 'test-rgb-strip-12v', loadLengthM: 30 })
    const { plan } = planFor([over])
    expect(plan.blockers.map((issue) => issue.id)).toContain('power-switch-output:sw:strip-current')
    const health = pwmStripValidationIssues([board(), over]).filter((issue) => issue.id.startsWith('sw-strip-'))
    expect(health.map((issue) => [issue.id, issue.severity, issue.propertyKey]))
      .toEqual(expect.arrayContaining([['sw-strip-current', 'error', 'loadLengthM']]))
  })

  it('warns about a strip this version does not have, without holding the node', () => {
    const health = pwmStripValidationIssues([board(), switchNode({ loadPartId: 'strip-from-a-newer-library' })])
    expect(health.find((issue) => issue.id === 'sw-strip-unknown')).toMatchObject({ severity: 'warning', propertyKey: 'loadPartId' })
  })

  it('says nothing for a node that names no strip', () => {
    const { manifest, plan } = planFor([switchNode({})])
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts).not.toHaveProperty('strip')
    expect(plan.recommendations.some((line) => line.includes('every channel full'))).toBe(false)
  })

  it('leaves the sketch exactly as it was', () => {
    registerParts(ALL, 'downloaded')
    const sketch = (extra: Record<string, unknown>) => generateCpp(
      [board(), node('button', 'ButtonBank', { buttons: singleButtonRow(15) }), switchNode({ loadType: 'rgb', ...extra })],
      [{ id: 'e', source: 'button', sourceHandle: FIRST_BUTTON_HANDLE, target: 'sw', targetHandle: 'on' }] as never,
    )
    expect(sketch({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })).toBe(sketch({}))
  })
})

describe('a strip on a bench supply', () => {
  const switchNode = (extra: Record<string, unknown>) =>
    node('sw', 'PowerSwitchOutput', { partId: FOUR_CHANNEL, signalPin: 4, signal2Pin: 5, signal3Pin: 6, signal4Pin: 7, loadType: 'rgb', loadPartId: 'test-rgb-strip-12v', loadLengthM: 5, ...extra })
  const supply = (voltage: number, ratedCurrentA: number) => node('psu', 'PowerSupply', { voltage, ratedCurrentA })
  /** 60 WS2815 pixels on the same 12 V supply: 1.5 A at full white. */
  const leds = () => node('out', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2815', dataPin: 14, poweredBy: 'psu' })

  it('keeps its own supply unless it names one, as it always had', () => {
    registerParts(ALL, 'downloaded')
    const own = switchNode({})
    const nodes = [board(), supply(12, 20), leds(), own]
    expect(stripSupplyFor(nodes, own.data.properties)).toBeUndefined()
    expect(supplySegments(nodes).map((segment) => segment.stripMa)).toEqual([0])
    const { manifest, plan } = planFor(nodes.slice(1))
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts).not.toHaveProperty('stripSupplyItemId')
    expect(plan.recommendations.join('\n')).toContain('is not counted with theirs')
  })

  it('shares a supply it names: checked against it, and the LEDs\' cap leaves its draw spare', () => {
    registerParts(ALL, 'downloaded')
    const nodes = [board(), supply(12, 20), leds(), switchNode({ poweredBy: 'psu' })]
    const { manifest, plan } = planFor(nodes.slice(1))
    expect(manifest.items.find((entry) => entry.kind === 'power-switch-output')!.facts).toMatchObject({ stripSupplyItemId: 'power-supply:psu' })
    expect(plan.blockers.filter((issue) => issue.id.includes(':strip-'))).toEqual([])
    expect(plan.warnings.filter((issue) => issue.id.includes(':strip-'))).toEqual([])
    expect(plan.recommendations.join('\n')).toMatch(/draws 6 A at 12 V with every channel full \(72 W\)\. Take it from Power Supply at the supply terminal, through a \d+ A fuse/)
    expect(plan.totals!.supplies.find((zone) => zone.ownedSupply?.itemId === 'power-supply:psu')?.stripLoadMa).toBe(6000)
    // 20 A less the strip's 6 A is what the LEDs and their default cap get.
    expect(supplySegments(nodes)).toEqual([expect.objectContaining({ ratingMa: 20000, stripMa: 6000 })])
    expect(ledSupplyRatingMa(nodes)).toBe(14000)
    const coverage = supplyCoverage(supplySegments(nodes), 1500, 'esp32', 12)!
    expect(supplyCoverageSentences(coverage).allows).toBe('Your 20 A supply, less 6 A for the LED strip on it, covers full white.')
  })

  it('refuses a supply at another voltage, in the plan and Graph Health', () => {
    registerParts(ALL, 'downloaded')
    const strip = switchNode({ poweredBy: 'psu' })
    const nodes = [board(), supply(24, 20), strip]
    const { plan } = planFor(nodes.slice(1))
    expect(plan.blockers.map((issue) => issue.id)).toContain('power-switch-output:sw:strip-supply-voltage')
    const health = pwmStripValidationIssues(nodes).find((issue) => issue.id === 'sw-strip-supply-voltage')
    expect(health).toMatchObject({ severity: 'error', propertyKey: 'poweredBy' })
    expect(health?.message).toContain('That voltage can damage the strip')
  })

  it('warns when the strip alone draws more than the supply it names', () => {
    registerParts(ALL, 'downloaded')
    const nodes = [board(), supply(12, 5), switchNode({ poweredBy: 'psu' })]
    expect(planFor(nodes.slice(1)).plan.warnings.map((issue) => issue.id)).toContain('power-switch-output:sw:strip-supply-current')
    expect(pwmStripValidationIssues(nodes).find((issue) => issue.id === 'sw-strip-supply-current'))
      .toMatchObject({ severity: 'warning', propertyKey: 'poweredBy' })
    const load = pwmStripLoad({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5 })!
    expect(pwmLoadSupplyIssues(load, { name: 'psu', voltage: 12, ratedCurrentMa: 6000 })).toEqual([])
  })

  it('counts a strip on the converters\' source with them', () => {
    registerParts(ALL, 'downloaded')
    const { plan } = planFor([
      supply(24, 5),
      node('buck', 'PowerConverter', { partId: 'mean-well-sd-100b-5', sourceVoltage: 24 }),
      node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin: 14, poweredBy: 'psu' }),
      switchNode({ loadType: 'channels', loadPartId: 'test-rgbw-strip-24v', poweredBy: 'psu' }),
    ])
    const warning = plan.warnings.find((issue) => issue.id === 'power-supply:psu:source-undersized')
    expect(warning?.detail).toMatch(/^The converters and .*'s strip draw up to /)
  })
})

describe('a strip on a PWM Driver', () => {
  const driver = (extra: Record<string, unknown> = {}) => node('drv', 'PwmDriverOutput', { loadPartId: 'test-rgb-strip-12v', loadLengthM: 5, ...extra })
  const itemOf = (nodes: StudioNode[]) => planFor(nodes).manifest.items.find((entry) => entry.kind === 'pwm-driver-output')!

  it('offers every strip the driver has channels for, and shows its settings only once one is named', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmDriverLoadOptions(undefined)).toEqual(ALL.map((manifest) => manifest.partId))
    expect(propertyOptions('PwmDriverOutput', 'loadPartId', {})).toEqual(['', ...ALL.map((manifest) => manifest.partId)])
    expect(selectOptionLabel('PwmDriverOutput', 'loadPartId', '')).toBe('Not stated')
    expect(isPropertyEnabled('PwmDriverOutput', 'loadLengthM', {})).toBe(false)
    expect(isPropertyEnabled('PwmDriverOutput', 'loadFirstChannel', {})).toBe(false)
    expect(isPropertyEnabled('PwmDriverOutput', 'loadFirstChannel', { loadPartId: 'test-rgb-strip-12v' })).toBe(true)
    const parts = collectSavedParts([driver()])
    expect(Object.keys(parts)).toContain('test-rgb-strip-12v')
  })

  it('gives each lead the channels from the first one on', () => {
    registerParts(ALL, 'downloaded')
    expect(pwmDriverStripChannels({ loadFirstChannel: 4 }, RGBW24.pwmLedLoad!))
      .toEqual([{ lead: 'r', channel: 4 }, { lead: 'g', channel: 5 }, { lead: 'b', channel: 6 }, { lead: 'w', channel: 7 }])
    const item = itemOf([driver({ loadFirstChannel: 4 })])
    expect(item.facts).toMatchObject({
      loadPartId: 'test-rgb-strip-12v', loadLengthM: 5, loadFirstChannel: 4, stripRail: '12 V',
      stripDraw: '6.0 A at full brightness (72 W), 2.0 A a channel', stripLeads: 'FET GATES R G B → CH4–6',
    })
    expect(stripLeadsCaption(item)).toBe('FET GATES R G B → CH4–6')
    expect(itemOf([driver({ loadPartId: 'test-white-strip-24v' })]).facts.stripLeads).toBe('FET GATE W → CH0')
  })

  it('fits a five-lead caption on one line over the board', () => {
    const rgbcct = strip('test-rgbcct-strip-24v', ['r', 'g', 'b', 'cw', 'ww'], 24, 24)
    registerParts([rgbcct], 'downloaded')
    const caption = stripLeadsCaption(itemOf([driver({ loadPartId: 'test-rgbcct-strip-24v', loadFirstChannel: 10 })]))
    expect(caption).toBe('FET GATES R G B CW WW → CH10–14')
    expect(partTitleWidth(`STRIP ${caption}`) * (11 / 16)).toBeLessThanOrEqual(peripheralTitleBudget())
  })

  it('refuses leads past the last channel, in the plan and Graph Health', () => {
    registerParts(ALL, 'downloaded')
    const over = driver({ loadFirstChannel: 14 })
    const [issue] = pwmDriverLoadIssues(over.data.properties, pwmStripLoad(over.data.properties)!)
    expect(issue).toMatchObject({ id: 'board', blocking: true })
    expect(issue.detail).toBe('Test test-rgb-strip-12v has 3 leads, which would take channels 14 to 16, and this driver\'s channels are 0 to 15.')
    expect(issue.fix).toBe('Start the strip at channel 13 or lower.')
    const { plan } = planFor([over])
    expect(plan.blockers.map((entry) => entry.id)).toContain('pwm-driver-output:drv:strip-board')
    // Leads that do not fit get no MOSFET advice.
    expect(plan.recommendations.some((line) => line.includes('logic-level N-MOSFET'))).toBe(false)
    expect(pwmStripValidationIssues([board(), over]).find((entry) => entry.id === 'drv-strip-board'))
      .toMatchObject({ severity: 'error', propertyKey: 'loadFirstChannel' })
  })

  it('names a MOSFET for each lead, sized from the heaviest lead with a margin', () => {
    registerParts(ALL, 'downloaded')
    const { plan } = planFor([driver({ loadFirstChannel: 4 })])
    const advice = plan.recommendations.find((line) => line.includes('logic-level N-MOSFET'))!
    expect(advice).toContain('(R on channel 4, G on channel 5, B on channel 6)')
    // 2 A a lead at 12 V: twice each.
    expect(advice).toContain('Choose one rated 24 V and 4 A or more')
    expect(advice).not.toContain('heatsink')
    expect(plan.recommendations.join('\n')).toContain('draws 6 A at 12 V with every channel full (72 W)')
    expect(plan.blockers.filter((entry) => entry.id.includes(':strip-'))).toEqual([])
  })

  it('has no channel current limit of its own, but asks for a heatsink on a heavy lead', () => {
    registerParts(ALL, 'downloaded')
    // 30 m: 12 A a lead, which a Power Switch board would refuse.
    const long = driver({ loadLengthM: 30 })
    const issues = pwmDriverLoadIssues(long.data.properties, pwmStripLoad(long.data.properties)!)
    expect(issues.map((entry) => entry.id)).toEqual(['run'])
    expect(issues[0].fix).toContain('the same MOSFETs\' drains')
    const advice = planFor([long]).plan.recommendations.find((line) => line.includes('logic-level N-MOSFET'))!
    expect(advice).toContain('rated 24 V and 24 A or more, with its on-resistance given at a gate voltage of 2.5 V')
    expect(advice).toContain('fit it to a heatsink: a lead carries 12.0 A')
  })

  it('shares a bench supply it names, like a Power Switch strip', () => {
    registerParts(ALL, 'downloaded')
    const supply = node('psu', 'PowerSupply', { voltage: 12, ratedCurrentA: 20 })
    const leds = node('out', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2815', dataPin: 14, poweredBy: 'psu' })
    const nodes = [board(), supply, leds, driver({ poweredBy: 'psu' })]
    expect(supplySegments(nodes)).toEqual([expect.objectContaining({ ratingMa: 20000, stripMa: 6000 })])
    expect(itemOf(nodes.slice(1)).facts).toMatchObject({ stripSupplyItemId: 'power-supply:psu' })
    const wrong = [board(), node('psu', 'PowerSupply', { voltage: 24, ratedCurrentA: 20 }), driver({ poweredBy: 'psu' })]
    expect(pwmStripValidationIssues(wrong).find((entry) => entry.id === 'drv-strip-supply-voltage'))
      .toMatchObject({ severity: 'error', propertyKey: 'poweredBy' })
  })

  it('leaves the sketch exactly as it was', () => {
    registerParts(ALL, 'downloaded')
    const sketch = (extra: Record<string, unknown>) => generateCpp(
      [board(), node('wave', 'Wave', { frequency: 0.2 }), node('drv', 'PwmDriverOutput', extra)],
      [{ id: 'e', source: 'wave', sourceHandle: 'result', target: 'drv', targetHandle: 'channel0' }] as never,
    )
    expect(sketch({ loadPartId: 'test-rgb-strip-12v', loadLengthM: 5, loadFirstChannel: 0 })).toBe(sketch({}))
    expect(sketch({})).toContain('_pcaSet(')
  })
})
