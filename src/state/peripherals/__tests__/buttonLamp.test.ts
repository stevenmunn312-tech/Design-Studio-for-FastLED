// A lit push button's lamp is always on: the Build Diagram wires it to its rail
// and ground, the lists name its resistor, and the electrical plan states its draw.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { buildBomRows, buildConnectionRows } from '../../../build/buildExports'
import { ensureBuildProfile } from '../../../build/buildProfile'
import { calculateElectricalPlan } from '../../../build/power/electricalPlan'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { lampFeed, type LampBlock } from '../../../build/parts/manifest/lampBlock'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import {
  itemLayouts,
  lampResistor,
  lampTerminals,
  peripheralGroundPadIndex,
  peripheralPowerPadIndex,
  peripheralSignalPadIndex,
} from '../../../components/BuildDiagram/physicalDiagramLayout'
import type { StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { singleButtonRow } from '../../player/buttonBank'

afterEach(() => resetRegisteredPartsForTests())

const PADS = ['NO', 'COM', '+', '-']

function litButton(partId: string, lamp: LampBlock, extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`, partTypes: ['ButtonBank'],
    categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 30, height: 30 }, pinLabelsLeftToRight: PADS, supplyRail: 'none',
    button: { contact: 'no', output: 'contact' }, lamp, ...extra,
  } as PartManifest
}

const lamp = (kind: LampBlock['kind'], volts: number, currentMa: number): LampBlock =>
  ({ kind, volts, currentMa, positivePad: '+', negativePad: '-' })

const ARCADE_12V = litButton('test-arcade-12v', lamp('rated', 12, 20))
const BARE_RED = litButton('test-bare-red', lamp('bare-led', 2, 20))

function node(id: string, nodeType: string, properties: Record<string, unknown>): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

function buttonsOn(partId: string, rows = 1) {
  const buttons = Array.from({ length: rows }, (_, index) => ({ ...singleButtonRow(4 + index)[0], id: `row-${index}` }))
  const manifest = buildHardwareManifest([node('b', 'ButtonBank', { partId, buttons })], [], 'esp32:esp32:esp32')
  return { manifest, item: manifest.primaryItems.find((entry) => entry.kind === 'button-input')! }
}

describe('how a lamp is fed', () => {
  it('runs a rated lamp from the highest rail that does not exceed its rating', () => {
    expect(lampFeed(lamp('rated', 12, 20))).toMatchObject({ rail: 'v12', seriesOhms: null, currentMa: 20 })
    expect(lampFeed(lamp('rated', 5, 15))).toMatchObject({ rail: 'v5', seriesOhms: null })
    // A 6 V lamp runs a little dim on 5 V; 12 V would burn it out.
    expect(lampFeed(lamp('rated', 6, 20))).toMatchObject({ rail: 'v5' })
    expect(lampFeed(lamp('rated', 3, 20))).toBeNull()
  })

  it('feeds a bare LED from 5 V through the smallest pictured resistor that holds its current', () => {
    // (5 - 2) / 20 mA = 150 ohm: 330 ohm is the smallest pictured at or above it.
    expect(lampFeed(lamp('bare-led', 2, 20))).toMatchObject({ rail: 'v5', seriesOhms: 330, currentMa: 9.1 })
    expect(lampFeed(lamp('bare-led', 3, 2))).toMatchObject({ seriesOhms: 1000, currentMa: 2 })
    expect(lampFeed(lamp('bare-led', 1.5, 1))).toMatchObject({ seriesOhms: 4700 })
    expect(lampFeed(lamp('bare-led', 4.5, 20))).toBeNull()
  })
})

describe('a lamp block in a part manifest', () => {
  it('is accepted on a bare-contact button', () => {
    expect(validatePartManifest(ARCADE_12V, 'downloaded').status).toBe('ok')
    expect(validatePartManifest(BARE_RED, 'downloaded').status).toBe('ok')
  })

  it('is refused where nothing could feed it', () => {
    const issue = (manifest: unknown) => {
      const result = validatePartManifest(manifest, 'downloaded')
      return result.status === 'invalid' ? result.errors.find((error) => error.startsWith('lamp')) : result.status
    }
    expect(issue({ ...ARCADE_12V, button: { contact: 'no', output: 'active-low' } })).toMatch(/bare-contact button/)
    expect(issue({ ...ARCADE_12V, supplyRail: 'v5' })).toMatch(/supplyRail is "none"/)
    expect(issue({ ...ARCADE_12V, lamp: { ...ARCADE_12V.lamp, positivePad: 'LED+' } })).toMatch(/"LED\+" is not in pinLabelsLeftToRight/)
    expect(issue({ ...ARCADE_12V, lamp: { ...ARCADE_12V.lamp, negativePad: '+' } })).toMatch(/same pad/)
    expect(issue({ ...ARCADE_12V, lamp: lamp('rated', 3, 20) })).toMatch(/no rail/)
    expect(issue({ ...ARCADE_12V, lamp: { ...lamp('rated', 12, 20), kind: 'neon' } })).toMatch(/^lamp/)
  })
})

describe('a lit button on the Build Diagram', () => {
  it('wires the contact as any bare button and the lamp to its rail and ground', () => {
    registerParts([ARCADE_12V], 'downloaded')
    const { item } = buttonsOn('test-arcade-12v', 2)
    expect(item.facts.lampCount).toBe(2)
    expect(peripheralPowerPadIndex(item)).toBeNull()
    expect(PADS[peripheralSignalPadIndex(item, 0)]).toBe('NO')
    // The lamp's minus is its own return; the contact's common still takes ground.
    expect(PADS[peripheralGroundPadIndex(item)]).toBe('COM')
    expect(lampTerminals(item)).toMatchObject({ positive: 2, negative: 3, feed: { rail: 'v12' } })
    expect(lampResistor(itemLayouts([item])[0])).toBeNull()
  })

  it('draws a bare LED’s series resistor below the part, away from the contact’s wire', () => {
    registerParts([BARE_RED], 'downloaded')
    const layout = itemLayouts([buttonsOn('test-bare-red').item])[0]
    const resistor = lampResistor(layout)!
    expect(resistor.ohms).toBe(330)
    expect(resistor.y).toBeGreaterThan(layout.y)
    // NO, the switched pad, is left of the plus pad, so the resistor runs right.
    expect(resistor.supply.x).toBeGreaterThan(resistor.positivePad.x)
    expect(resistor.padLead.startsWith(`M${resistor.positivePad.x} ${resistor.positivePad.y}`)).toBe(true)
  })

  it('leaves a button with no lamp as it was', () => {
    registerParts([litButton('test-plain', lamp('rated', 5, 10), { lamp: undefined })], 'downloaded')
    const { item } = buttonsOn('test-plain')
    expect(item.facts.lampCount).toBeUndefined()
    expect(lampTerminals(item)).toBeNull()
  })
})

describe('a lit button in the lists and the electrical plan', () => {
  it('feeds a 12 V lamp from its own supply and states the draw', () => {
    registerParts([ARCADE_12V], 'downloaded')
    const { manifest, item } = buttonsOn('test-arcade-12v', 2)
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }))
    expect(buildConnectionRows(manifest.primaryItems, plan)).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: 'Lamp 12 V supply', fromTerminal: '+12V', to: item.title, toTerminal: '+' }),
      expect.objectContaining({ fromTerminal: 'GND', to: item.title, toTerminal: '-', purpose: 'Lamp return, one per button (2)' }),
    ]))
    expect(plan.recommendations).toContainEqual(expect.stringMatching(
      new RegExp(`^Light the ${item.title} lamps from a separate 12 V supply, never the controller: 2 lamps at 20 mA, 40 mA together, always on\\.`)))
  })

  it('puts a bare LED’s resistor in the connection table and the BOM', () => {
    registerParts([BARE_RED], 'downloaded')
    const { manifest, item } = buttonsOn('test-bare-red', 3)
    const profile = ensureBuildProfile({ version: 1 })
    const plan = calculateElectricalPlan(manifest, profile)
    const resistor = `${item.title} 330 ohm lamp resistor`
    expect(buildConnectionRows(manifest.primaryItems, plan)).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: '5V / VIN', to: resistor, toTerminal: 'Input' }),
      expect.objectContaining({ from: resistor, fromTerminal: 'Output', to: item.title, toTerminal: '+' }),
    ]))
    expect(buildBomRows(manifest, plan, profile)).toContainEqual(expect.objectContaining({ quantity: '3', item: 'Lamp resistor' }))
    expect(plan.recommendations).toContainEqual(expect.stringContaining("from the controller's 5 V rail, each through a 330 Ω resistor on +: 3 lamps at 9.1 mA, 27.3 mA together"))
  })
})
