// A bare electrode on an ESP32 touch pin: which pins can sense it, how the
// part says so, and what the sketch reads.
import { afterEach, describe, expect, it } from 'vitest'
import { BOARD_GPIO_BY_FQBN, pinSupports } from '../../../build/boards/boardGpio'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { buildHardwareManifest, collectPinUses } from '../../../build/hardwareManifest'
import { assignHardwarePartPins } from '../../../build/pins/i2cPinAssignment'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { controlInputCpp } from '../../../codegen/controlInputCpp'
import { generateCpp } from '../../../codegen/cppGenerator'
import {
  peripheralHasGround, peripheralPowerPadIndex, peripheralSignalPadIndex,
} from '../../../components/BuildDiagram/physicalDiagramLayout'
import { inputPartEntries } from '../../../components/Hardware/hardwarePartCatalog'
import { debugProfileFor } from '../../debug/debugProfiles'
import type { StudioNode } from '../../graphStore'
import { gpioRequirementForProperty, libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { findBoardPinCompatibility } from '../../../utils/validateGraph'
import { DEFAULT_TOUCH_BUTTON_PART_ID, nativeTouchCpp, touchButtonTransport } from '../touchButton'

afterEach(() => resetRegisteredPartsForTests())

const PAD = 'test-copper-touch-pad'

function pad(extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: PAD, label: 'Test copper touch pad',
    partTypes: ['TouchButtonInput'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 30, height: 30 }, pinLabelsLeftToRight: ['PAD'], supplyRail: 'none',
    touchElectrode: { thresholdPercent: 20 }, ...extra,
  } as PartManifest
}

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

const touchPins = (fqbn: string) => BOARD_GPIO_BY_FQBN[fqbn].recommended.filter((pin) => pinSupports(pin, 'touch')).map((pin) => pin.pin)

describe('touch-sensing pins', () => {
  it('are the chip\'s own touch pads on an ESP32, S2 and S3', () => {
    // T0 to T9; GPIO0 has no header pad on the 30-pin DevKit v1.
    expect(touchPins('esp32:esp32:esp32')).toEqual([0, 2, 4, 12, 13, 14, 15, 27, 32, 33])
    expect(touchPins('esp32:esp32:esp32s3')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
    expect(touchPins('esp32:esp32:esp32s2')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  })

  it('exist on no other family', () => {
    const others = Object.keys(BOARD_GPIO_BY_FQBN).filter((fqbn) => !fqbn.startsWith('esp32:esp32:'))
    expect(others.length).toBeGreaterThan(5)
    for (const fqbn of others) expect(touchPins(fqbn), fqbn).toEqual([])
    for (const fqbn of ['esp32:esp32:esp32c3', 'esp32:esp32:esp32c6', 'esp32:esp32:esp32h2']) {
      if (BOARD_GPIO_BY_FQBN[fqbn]) expect(touchPins(fqbn), fqbn).toEqual([])
    }
  })

  it('are never assumed for a pin with no capability list', () => {
    expect(pinSupports({ pin: 4 }, 'digitalInput')).toBe(true)
    expect(pinSupports({ pin: 4 }, 'touch')).toBe(false)
  })
})

describe('a bare electrode as a part', () => {
  it('is a Touch Button part at manifest format 2', () => {
    expect(validatePartManifest(pad(), 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(pad() as unknown as Record<string, unknown>).version).toBe(2)
    const low = validatePartManifest(pad({ manifestVersion: 1 }), 'downloaded')
    expect(low.status === 'invalid' && low.errors.join('\n')).toContain('needs format 2')
  })

  it('carries one of the two touch blocks, never both and never neither', () => {
    const module = { device: 'TTP223', interface: 'GPIO', activeLevel: 'high', mode: 'momentary', supplyMinV: 2, supplyMaxV: 5.5, responseMinMs: 60, responseMaxMs: 220 }
    expect(validatePartManifest(pad({ touchSensor: module } as never), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(pad({ touchElectrode: undefined }), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(pad({ touchElectrode: { thresholdPercent: 95 } }), 'downloaded').status).toBe('invalid')
  })

  it('is read natively, and the default module is not', () => {
    registerParts([pad()], 'downloaded')
    expect(touchButtonTransport(PAD)).toBe('native')
    expect(touchButtonTransport(DEFAULT_TOUCH_BUTTON_PART_ID)).toBe('module')
    expect(touchButtonTransport(undefined)).toBe('module')
    expect(touchButtonTransport('no-such-part')).toBeNull()
  })
})

describe('placing a bare electrode', () => {
  it('asks for a touch pin and takes one on an ESP32-S3', () => {
    registerParts([pad()], 'downloaded')
    const entry = inputPartEntries().find((candidate) => candidate.properties?.partId === PAD)!
    expect(entry).toMatchObject({ nodeType: 'TouchButtonInput', pinRequests: [{ key: 'pin', capability: 'touch' }] })
    expect(gpioRequirementForProperty('TouchButtonInput', 'pin', { partId: PAD })).toEqual({ capability: 'touch', pullup: false })
    expect(gpioRequirementForProperty('TouchButtonInput', 'pin', {})).toEqual({ capability: 'digitalInput', pullup: false })
    const profile = boardProfileById('espressif-esp32-s3-devkitc-1')!
    const assigned = assignHardwarePartPins(profile, 'esp32:esp32:esp32s3', [], entry.pinRequests, 'TouchButtonInput', { partId: PAD })
    expect(assigned.ok && assigned.pins.pin >= 1 && assigned.pins.pin <= 14).toBe(true)
  })

  it('is refused, with the way out, on a board with no touch pins', () => {
    registerParts([pad()], 'downloaded')
    const entry = inputPartEntries().find((candidate) => candidate.properties?.partId === PAD)!
    const uno = boardProfileById('arduino-uno-r3')
    const assigned = assignHardwarePartPins(uno, 'arduino:avr:uno', [], entry.pinRequests, 'TouchButtonInput', { partId: PAD })
    expect(assigned.ok).toBe(false)
    expect(!assigned.ok && assigned.reason).toMatch(/touch-sensing pin/)
  })

  it('is a Graph Health error on a pin that cannot sense touch', () => {
    registerParts([pad()], 'downloaded')
    const onTouchPin = findBoardPinCompatibility([node('t', 'TouchButtonInput', { partId: PAD, pin: 4 })], 'esp32:esp32:esp32s3')
    expect(onTouchPin.errors).toEqual([])
    const offTouchPin = findBoardPinCompatibility([node('t', 'TouchButtonInput', { partId: PAD, pin: 21 })], 'esp32:esp32:esp32s3')
    expect(offTouchPin.errors.join('\n')).toMatch(/pin 21, which doesn't support touch sensing/)
    // The module on the same pin is an ordinary digital input.
    expect(findBoardPinCompatibility([node('t', 'TouchButtonInput', { pin: 21 })], 'esp32:esp32:esp32s3').errors).toEqual([])
  })
})

describe('the sketch for a bare electrode', () => {
  it('learns the resting level at start-up and reads a move away from it', () => {
    registerParts([pad()], 'downloaded')
    const emitted = controlInputCpp('TouchButtonInput', 't', { partId: PAD, pin: 4 })!
    // The classic ESP32 reads lower when touched; the S2 and S3 read higher.
    expect(emitted.helpers?.[0]).toContain('#if defined(CONFIG_IDF_TARGET_ESP32)\n#define DS_TOUCH_MOVE(rest, raw) ((rest) - (raw))')
    expect(emitted.helpers?.[0]).toContain('#else\n#define DS_TOUCH_MOVE(rest, raw) ((raw) - (rest))')
    expect(emitted.helpers?.[1]).toBe('static int32_t _tchBase_t = 0;')
    expect(emitted.setup).toEqual(['  for (uint8_t i = 0; i < 8; i++) { _tchBase_t += (int32_t)touchRead(4); delay(2); } _tchBase_t *= 2;'])
    const loop = emitted.loop.join('\n')
    expect(loop).toContain('int32_t _tchRest_t = _tchBase_t / 16;')
    expect(loop).toContain('int32_t _tchMove_t = DS_TOUCH_MOVE(_tchRest_t, _tchRaw_t);')
    expect(loop).toContain('int32_t _tchStep_t = (_tchRest_t * 20) / 100;')
    expect(loop).toContain('bool n_t_touched = _tchMove_t > _tchStep_t;')
    expect(loop).not.toContain('#if')
    expect(emitted.outputs).toEqual({ touched: 'bool' })
  })

  it('puts two pads in one sketch whole: one direction macro, a resting level and a start-up read each', () => {
    registerParts([pad()], 'downloaded')
    const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
    out.data.exposedInputs = ['enabled']
    const cpp = generateCpp(
      [node('a', 'TouchButtonInput', { partId: PAD, pin: 4 }), node('b', 'TouchButtonInput', { partId: PAD, pin: 5 }),
        node('both', 'Logic', {}), node('fill', 'SolidColor', {}), out],
      [
        { id: 'e1', source: 'a', sourceHandle: 'touched', target: 'both', targetHandle: 'a' },
        { id: 'e2', source: 'b', sourceHandle: 'touched', target: 'both', targetHandle: 'b' },
        { id: 'e3', source: 'both', sourceHandle: 'result', target: 'out', targetHandle: 'enabled' },
        { id: 'e4', source: 'fill', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      ] as never,
    )
    const count = (text: string) => cpp.split(text).length - 1
    expect(count('#define DS_TOUCH_MOVE(rest, raw) ((rest) - (raw))')).toBe(1)
    expect(count('static int32_t _tchBase_a = 0;')).toBe(1)
    expect(count('static int32_t _tchBase_b = 0;')).toBe(1)
    expect(count('_tchBase_a += (int32_t)touchRead(4);')).toBe(1)
    expect(count('_tchBase_b += (int32_t)touchRead(5);')).toBe(1)
    // Declared at file scope, before setup() uses it.
    expect(cpp.indexOf('static int32_t _tchBase_a = 0;')).toBeLessThan(cpp.indexOf('void setup()'))
  })

  it('follows a slow downward drift from a low resting level instead of latching as touched', () => {
    // The emitted lines run with C's truncating division, on the classic ESP32's direction.
    const emitted = nativeTouchCpp('t', 4, 20, 'touched')
    const body = emitted.loop.join('\n')
      .replace(/\(int32_t\)/g, '')
      .replace(/\b(int32_t|bool) /g, 'let ')
      .replace(/= ([^=;\n]+) \/ (\d+);/g, '= Math.trunc(($1) / $2);')
    const sketch = new Function(`
      let _tchBase_t = 70 * 16, raw = 70
      const touchRead = () => raw
      const DS_TOUCH_MOVE = (rest, reading) => rest - reading
      return (value) => { raw = value; ${body}; return touched }
    `)() as (value: number) => boolean
    let touched = false
    for (let raw = 70; raw >= 40; raw--) for (let i = 0; i < 200; i++) touched = sketch(raw)
    expect(touched).toBe(false)
    // A real touch from the new resting level still reads.
    expect(sketch(20)).toBe(true)
  })

  it('keeps the threshold inside what a reading can move', () => {
    expect(nativeTouchCpp('a', 4, 500, 'x').loop.join('\n')).toContain('* 90) / 100')
    expect(nativeTouchCpp('a', 4, 0, 'x').loop.join('\n')).toContain('* 1) / 100')
  })

  it('leaves the module\'s digital read as it was', () => {
    const emitted = controlInputCpp('TouchButtonInput', 't', { pin: 4 })!
    expect(emitted.setup).toEqual(['  pinMode(4, INPUT);'])
    expect(emitted.loop).toEqual(['  bool n_t_touched = digitalRead(4) == HIGH;'])
  })
})

describe('a bare electrode on the Build Diagram and the bench', () => {
  it('is one wire to its pin: no supply, no ground', () => {
    registerParts([pad()], 'downloaded')
    const touch = node('t', 'TouchButtonInput', { partId: PAD, pin: 4 })
    const item = buildHardwareManifest([touch], [], 'esp32:esp32:esp32s3').primaryItems.find((entry) => entry.kind === 'touch-button-input')!
    expect(item).toMatchObject({ supported: true, facts: { partId: PAD, transport: 'native', trigger: '20% change from rest' } })
    expect(peripheralPowerPadIndex(item)).toBeNull()
    expect(peripheralHasGround(item)).toBe(false)
    expect(peripheralSignalPadIndex(item, 0)).toBe(0)
    expect(collectPinUses([touch])[0].requirement).toEqual({ capability: 'touch', pullup: false })
  })

  it('has no module checks in the Debug node', () => {
    registerParts([pad()], 'downloaded')
    expect(debugProfileFor(node('t', 'TouchButtonInput', { partId: PAD, pin: 4 }))).toBeUndefined()
    expect(debugProfileFor(node('t', 'TouchButtonInput', { pin: 4 }))).toBeDefined()
  })
})
