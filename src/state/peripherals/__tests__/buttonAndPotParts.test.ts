// A Button or Potentiometer node that names a library part is read the way
// that part works; one that names none is the generic module, unchanged.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { peripheralGroundPadIndex, peripheralPowerNet, peripheralPowerPadIndex, peripheralSignalPadIndex } from '../../../components/BuildDiagram/physicalDiagramLayout'
import { buildConnectionRows } from '../../../build/buildExports'
import { ensureBuildProfile } from '../../../build/buildProfile'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { calculateElectricalPlan } from '../../../build/power/electricalPlan'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { partOptionsFor } from '../../../build/parts/partOptions'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { controlInputCpp } from '../../../codegen/controlInputCpp'
import { inputPartEntries } from '../../../components/Hardware/hardwarePartCatalog'
import type { StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { singleButtonRow } from '../../player/buttonBank'
import { buttonRead, buttonRowPullupApplies, buttonSummary } from '../button'
import { potPosition, potPositionCpp, potWiperLevel, potentiometerSummary } from '../potentiometer'

afterEach(() => resetRegisteredPartsForTests())

function part(partId: string, partType: string, extra: Partial<PartManifest>): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`, partTypes: [partType],
    categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 30, height: 30 }, pinLabelsLeftToRight: ['GND', 'SIG', 'VCC'], ...extra,
  } as PartManifest
}

const NC = part('test-stop-button', 'ButtonBank', { pinLabelsLeftToRight: ['NC', 'COM'], button: { contact: 'nc', output: 'contact' } })
const MODULE = part('test-button-module', 'ButtonBank', { button: { contact: 'no', output: 'active-high' } })
const FADER = part('test-audio-fader', 'PotInput', { potentiometer: { resistanceOhms: 10000, taper: 'log', travel: 'slide' } })
const REVERSE = part('test-reverse-pot', 'PotInput', { potentiometer: { resistanceOhms: 50000, taper: 'reverse-log', travel: 'rotary' } })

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

describe('button and potentiometer parts', () => {
  it('are accepted as downloaded parts and offered on the node and the shelf', () => {
    for (const manifest of [NC, MODULE, FADER, REVERSE]) expect(validatePartManifest(manifest, 'downloaded').status).toBe('ok')
    registerParts([NC, FADER], 'downloaded')
    expect(partOptionsFor('ButtonBank').map((option) => option.id)).toContain('test-stop-button')
    expect(partOptionsFor('PotInput').map((option) => option.id)).toContain('test-audio-fader')
    const shelf = inputPartEntries()
    expect(shelf.find((entry) => entry.partId === 'test-stop-button')).toMatchObject({ nodeType: 'ButtonBank', properties: { partId: 'test-stop-button' } })
    expect(shelf.find((entry) => entry.partId === 'test-audio-fader')).toMatchObject({
      nodeType: 'PotInput', properties: { partId: 'test-audio-fader' }, pinRequests: [{ key: 'pin', capability: 'analogInput' }],
    })
  })

  it('refuses a block with a word it does not know', () => {
    expect(validatePartManifest({ ...NC, button: { contact: 'changeover', output: 'contact' } }, 'downloaded').status).toBe('invalid')
    expect(validatePartManifest({ ...FADER, potentiometer: { resistanceOhms: 10000, taper: 'w', travel: 'slide' } }, 'downloaded').status).toBe('invalid')
  })
})

describe('how a button is read', () => {
  it('reads the generic module as it always has', () => {
    expect(buttonRead({}, true)).toEqual({ pullup: true, pressedLevel: 'low' })
    expect(buttonRead({}, false)).toEqual({ pullup: false, pressedLevel: 'high' })
    expect(buttonRowPullupApplies({})).toBe(true)
    const emitted = controlInputCpp('ButtonBank', 'b', { buttons: singleButtonRow(4) })!
    expect(emitted.setup).toEqual(['  pinMode(4, INPUT_PULLUP);'])
    expect(emitted.loop).toEqual(['  bool n_b_button_1 = digitalRead(4) == LOW;'])
  })

  it('reads a normally closed contact the other way round', () => {
    registerParts([NC], 'downloaded')
    const props = { partId: 'test-stop-button' }
    expect(buttonRead(props, true)).toEqual({ pullup: true, pressedLevel: 'high' })
    expect(buttonRead(props, false)).toEqual({ pullup: false, pressedLevel: 'low' })
    const emitted = controlInputCpp('ButtonBank', 'b', { ...props, buttons: singleButtonRow(4) })!
    expect(emitted.setup).toEqual(['  pinMode(4, INPUT_PULLUP);'])
    expect(emitted.loop).toEqual(['  bool n_b_button_1 = digitalRead(4) == HIGH;'])
    expect(buttonSummary(NC.button!)).toBe('Normally closed contact')
  })

  it('reads a module at the level it drives, with no pull-up to choose', () => {
    registerParts([MODULE], 'downloaded')
    const props = { partId: 'test-button-module' }
    expect(buttonRead(props, true)).toEqual({ pullup: false, pressedLevel: 'high' })
    expect(buttonRowPullupApplies(props)).toBe(false)
    const emitted = controlInputCpp('ButtonBank', 'b', { ...props, buttons: singleButtonRow(4) })!
    expect(emitted.setup).toEqual(['  pinMode(4, INPUT);'])
    expect(emitted.loop).toEqual(['  bool n_b_button_1 = digitalRead(4) == HIGH;'])
    // The pin no longer needs a pull-up of its own, so an input-only pin will do.
    const [use] = collectPinUses([node('b', 'ButtonBank', { ...props, buttons: singleButtonRow(34) })])
    expect(use.requirement).toEqual({ capability: 'digitalInput', pullup: false })
  })
})

describe('a bare push button on the Build Diagram', () => {
  it('wires its switched terminal to the pin and its common to ground, with no supply', () => {
    registerParts([{ ...NC, supplyRail: 'none' }], 'downloaded')
    const bank = node('b', 'ButtonBank', { partId: 'test-stop-button', buttons: singleButtonRow(4) })
    const item = buildHardwareManifest([bank], [], 'esp32:esp32:esp32').primaryItems.find((entry) => entry.kind === 'button-input')!
    expect(item.facts.partId).toBe('test-stop-button')
    expect(peripheralPowerPadIndex(item)).toBeNull()
    expect(NC.pinLabelsLeftToRight![peripheralSignalPadIndex(item, 0)]).toBe('NC')
    expect(NC.pinLabelsLeftToRight![peripheralGroundPadIndex(item)]).toBe('COM')
  })

  it('keeps the generic module on VCC, SIG and GND', () => {
    const bank = node('b', 'ButtonBank', { buttons: singleButtonRow(4) })
    const item = buildHardwareManifest([bank], [], 'esp32:esp32:esp32').primaryItems.find((entry) => entry.kind === 'button-input')!
    expect([peripheralPowerPadIndex(item), peripheralSignalPadIndex(item, 0), peripheralGroundPadIndex(item)]).toEqual([0, 1, 2])
  })
})

describe('an encoder module on the Build Diagram', () => {
  it('lands A and B on a KY-040’s CLK and DT', () => {
    registerParts([part('test-ky040', 'EncoderInput', {
      pinLabelsLeftToRight: ['GND', '+', 'SW', 'DT', 'CLK'], supplyRail: 'v3v3',
      encoder: { device: 'KY-040', pulsesPerRevolution: 20, detents: 20, switchActive: 'low', onboardPullUps: true },
    } as Partial<PartManifest>)], 'downloaded')
    const encoder = node('e', 'EncoderInput', { partId: 'test-ky040', pinA: 4, pinB: 5, pinSW: 13 })
    const item = buildHardwareManifest([encoder], [], 'esp32:esp32:esp32').primaryItems.find((entry) => entry.kind === 'encoder-input')!
    expect([0, 1, 2].map((signal) => peripheralSignalPadIndex(item, signal))).toEqual([4, 3, 2])
    expect([peripheralPowerPadIndex(item), peripheralGroundPadIndex(item)]).toEqual([1, 0])
  })
})

describe('a potentiometer’s supply on the Build Diagram', () => {
  const ESP32 = { fqbn: 'esp32:esp32:esp32', board: node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }) }
  const UNO = { fqbn: 'arduino:avr:uno', board: node('board', 'Board', { profileId: 'arduino-uno-r3-dip' }) }
  const potOn = (target: typeof ESP32, properties: Record<string, unknown>, extra: StudioNode[] = []) => {
    const manifest = buildHardwareManifest([target.board, node('pot', 'PotInput', properties), ...extra], [], target.fqbn)
    return { manifest, item: manifest.primaryItems.find((entry) => entry.kind === 'pot-input')! }
  }

  it('follows the board’s logic rail, so the wiper spans the whole ADC range', () => {
    expect(peripheralPowerNet(potOn(ESP32, { pin: 34 }).item)).toBe('v3v3')
    expect(peripheralPowerNet(potOn(UNO, { pin: 14 }).item)).toBe('v5')
    // A library pot names 3V3, written for a 3.3 V controller; the board still decides.
    registerParts([{ ...FADER, supplyRail: 'v3v3' }], 'downloaded')
    expect(peripheralPowerNet(potOn(ESP32, { partId: 'test-audio-fader', pin: 34 }).item)).toBe('v3v3')
    expect(peripheralPowerNet(potOn(UNO, { partId: 'test-audio-fader', pin: 14 }).item)).toBe('v5')
  })

  it('follows an external ADC’s rail when the wiper is on one', () => {
    registerParts([part('test-ads1115', 'AdcExpander', {
      pinLabelsLeftToRight: ['VDD', 'GND', 'SCL', 'SDA', 'A0', 'A1', 'A2', 'A3'], supplyRail: 'v3v3',
      adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 },
    } as Partial<PartManifest>)], 'downloaded')
    const adc = node('adc', 'AdcExpander', { partId: 'test-ads1115', sdaPin: 18, sclPin: 19 })
    const { item } = potOn(UNO, { pin: { part: 'adc', pin: 0 } }, [adc])
    expect(item.facts.supplyVoltage).toBe(3.3)
    expect(peripheralPowerNet(item)).toBe('v3v3')
  })

  it('wires a bare pot’s numbered lugs: 3 to the supply, 2 the wiper, 1 to ground', () => {
    registerParts([part('test-b10k', 'PotInput', {
      pinLabelsLeftToRight: ['1', '2', '3'], supplyRail: 'v3v3',
      potentiometer: { resistanceOhms: 10000, taper: 'linear', travel: 'rotary' },
    })], 'downloaded')
    const { item } = potOn(ESP32, { partId: 'test-b10k', pin: 34 })
    expect([peripheralPowerPadIndex(item), peripheralSignalPadIndex(item, 0), peripheralGroundPadIndex(item)]).toEqual([2, 1, 0])
  })

  it('names the same rail in the connection table', () => {
    const { manifest } = potOn(UNO, { pin: 14 })
    const profile = boardProfileById('arduino-uno-r3-dip')!
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), profile)
    expect(buildConnectionRows(manifest.primaryItems, plan, profile)).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: '5V', to: manifest.primaryItems.find((entry) => entry.kind === 'pot-input')!.title, purpose: 'Logic power' }),
    ]))
  })
})

describe('how a potentiometer is read', () => {
  it('reads a linear or uncatalogued pot as its level', () => {
    expect(potPositionCpp({}, 'LEVEL')).toBe('LEVEL')
    expect(potPosition('linear', 0.3)).toBe(0.3)
    expect(controlInputCpp('PotInput', 'p', { pin: 4 })!.loop.at(-1)).toBe('  float n_p_value = analogRead(4) / DS_ANALOG_FULL_SCALE;')
  })

  it('turns an audio taper back into position', () => {
    // A standard audio track is at 10% of its resistance at half travel.
    expect(potWiperLevel('log', 0.5)).toBeCloseTo(0.1, 6)
    expect(potWiperLevel('reverse-log', 0.5)).toBeCloseTo(0.9, 6)
    for (const taper of ['linear', 'log', 'reverse-log'] as const) {
      for (const position of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
        expect(potPosition(taper, potWiperLevel(taper, position))).toBeCloseTo(position, 6)
      }
    }
  })

  it('emits the same curve in the sketch', () => {
    registerParts([FADER, REVERSE], 'downloaded')
    expect(controlInputCpp('PotInput', 'p', { pin: 4, partId: 'test-audio-fader' })!.loop.at(-1))
      .toBe('  float n_p_value = (logf(1.0f + (analogRead(4) / DS_ANALOG_FULL_SCALE) * 80.0f) / 4.394449f);')
    expect(potPositionCpp({ partId: 'test-reverse-pot' }, 'L')).toBe('(1.0f - logf(1.0f + (1.0f - (L)) * 80.0f) / 4.394449f)')
    expect(potentiometerSummary(FADER.potentiometer!)).toBe('10 kΩ audio (log) taper slider')
    expect(potentiometerSummary(REVERSE.potentiometer!)).toBe('50 kΩ reverse-log taper knob')
  })
})
