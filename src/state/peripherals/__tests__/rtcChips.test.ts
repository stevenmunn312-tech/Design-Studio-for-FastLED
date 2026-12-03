// Clock chips beside the DS3231: the part names the chip, and the sketch
// carries that chip's driver for every Clock set to the clock module.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { i2cAddressFor } from '../../../build/pins/busTopology'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import { ds3231HelperCpp, rtcChipHelperCpp, rtcChipReadFn } from '../../../codegen/peripherals/rtcCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY, selectOptionLabel } from '../../nodeLibrary'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import { rtcTimeSource } from '../rtc'
import { moduleClocks, rtcModuleDevice } from '../rtcModule'

afterEach(() => resetRegisteredPartsForTests())

function clockPart(partId: string, device: string, address: number, extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${device} module`,
    partTypes: ['RtcModule'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 22, height: 26 }, pinLabelsLeftToRight: ['GND', 'VCC', 'SDA', 'SCL'], supplyRail: 'v3v3',
    rtc: { device, i2cAddress: address },
    ...extra,
  } as PartManifest
}
const PARTS = [clockPart('test-ds1307', 'DS1307', 0x68, { supplyRail: 'v5' }), clockPart('test-pcf8523', 'PCF8523', 0x68), clockPart('test-pcf8563', 'PCF8563', 0x51)]

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: `${definition.label} ${id}`, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

function graph(partId?: string) {
  const nodes = [
    node('module', 'RtcModule', partId ? { partId } : {}),
    node('clock', 'RTCInput', { timeSource: 'DS3231' }),
    node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ]
  return { nodes, edges: [edge('clock', 'second', 'fill', 'r'), edge('fill', 'frame', 'out', 'frame')] }
}

describe('clock chip parts', () => {
  it('pass on the address their chip answers on, and on no other', () => {
    for (const part of PARTS) expect(validatePartManifest(part, 'downloaded').status, part.partId).toBe('ok')
    expect(validatePartManifest(clockPart('wrong', 'PCF8563', 0x68), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(clockPart('other', 'RV3028', 0x52), 'downloaded').status).not.toBe('ok')
  })

  it('make a DS1307 name the 5 V rail, which it needs to keep time', () => {
    const result = validatePartManifest(clockPart('low', 'DS1307', 0x68), 'downloaded')
    expect(result.status).toBe('invalid')
    expect(JSON.stringify(result)).toContain('needs 4.5 to 5.5 V')
  })

  it('answer for the bus on their own address', () => {
    registerParts(PARTS, 'downloaded')
    expect(i2cAddressFor('RtcModule', { partId: 'test-pcf8563' })).toBe(0x51)
    expect(i2cAddressFor('RtcModule', { partId: 'test-pcf8523' })).toBe(0x68)
  })
})

describe('the time source', () => {
  it('is still saved as DS3231 and reads as Clock module', () => {
    expect(rtcTimeSource({ timeSource: 'DS3231' })).toBe('DS3231')
    expect(selectOptionLabel('RTCInput', 'timeSource', 'DS3231')).toBe('Clock module')
    expect(selectOptionLabel('RTCInput', 'timeSource', 'NTP')).toBe('NTP')
    expect(moduleClocks(graph().nodes).map((entry) => entry.id)).toEqual(['clock'])
  })

  it('reads the chip from the module on the bench, a DS3231 when there is none', () => {
    registerParts(PARTS, 'downloaded')
    expect(rtcModuleDevice(graph().nodes)).toBe('DS3231')
    expect(rtcModuleDevice(graph('test-pcf8523').nodes)).toBe('PCF8523')
    expect(rtcModuleDevice([])).toBe('DS3231')
  })
})

describe('the drivers', () => {
  it('leave the DS3231 exactly as it was', () => {
    expect(rtcChipHelperCpp('DS3231')).toEqual(ds3231HelperCpp())
    expect(rtcChipReadFn('DS3231')).toBe('_rtcReadDs3231')
    // A name with no driver here is read as the default chip, never as nothing.
    expect(rtcChipReadFn('RV3028')).toBe('_rtcReadDs3231')
  })

  it('read a DS1307 from register 0, weekday before day, and call a halted clock stale', () => {
    const text = rtcChipHelperCpp('DS1307').join('\n')
    expect(text).toContain('bool _rtcReadDs1307(_RtcDateTime &out, bool &oscillatorStopped) {')
    expect(text).toContain('Wire.write((uint8_t)0x00);\n  if (Wire.endTransmission() != 0) return false;')
    expect(text).toContain('if (rawHour & 0x40u) {')
    expect(text).toContain('oscillatorStopped = (rawSecond & 0x80u) != 0;')
    expect(text).toContain('year < 2000 || year > 2099) return false;')
    expect(text).toContain('Wire.write(_rtcDecToBcd(weekday)); Wire.write(_rtcDecToBcd(day));')
    expect(text).toContain('&& _rtcWriteDs1307((int16_t)year')
    expect(text).not.toContain('0x80u : 0u')
  })

  it('read a PCF8523 from register 3, day before weekday, and turn its battery switch-over on when set', () => {
    const text = rtcChipHelperCpp('PCF8523').join('\n')
    // The time from register 3, behind the three control registers it is read with.
    expect(text).toContain('Wire.beginTransmission(0x68);\n  Wire.write((uint8_t)0x00);\n  if (Wire.endTransmission() != 0) return false;')
    expect(text).toContain('Wire.requestFrom((uint8_t)0x68, (uint8_t)10) != 10')
    expect(text).toContain('const uint8_t rawDay = Wire.read();\n  Wire.read();  // chip day-of-week')
    // Left in 12-hour mode by other software, Control_1 bit 3: 1 to 12 and a PM bit.
    expect(text).toContain('const bool twelveHour = (Wire.read() & 0x08u) != 0;  // Control_1 12_24\n  Wire.read(); Wire.read();')
    expect(text).toContain('  if (twelveHour) {\n    hour = _rtcBcdToDec(rawHour & 0x1fu);')
    expect(text).toContain('if (rawHour & 0x20u) hour = (uint8_t)(hour + 12u);')
    expect(text).not.toContain('rawHour & 0x40u')
    // The set still writes the time from register 3.
    expect(text).toContain('Wire.beginTransmission(0x68);\n  Wire.write((uint8_t)0x03);')
    expect(text).toContain('Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x00);')
    expect(text).toContain('Wire.write(_rtcDecToBcd(day)); Wire.write(weekday);')
    // Weekday 0 to 6 on this family: no +1.
    expect(text).toContain('_rtcWeekdayFromDays(_rtcDaysFromCivil(year, month, day)));')
  })

  it('read a PCF8563 at 0x51 from register 2, with a century bit', () => {
    const text = rtcChipHelperCpp('PCF8563').join('\n')
    expect(text).toContain('Wire.beginTransmission(0x51);\n  Wire.write((uint8_t)0x02);')
    expect(text).toContain('Wire.requestFrom((uint8_t)0x51, (uint8_t)7)')
    expect(text).toContain('((rawMonth & 0x80u) ? 100 : 0)')
    expect(text).toContain('const uint8_t hour = _rtcBcdToDec(rawHour & 0x3fu);')
    expect(text).toContain('year > 2199) return false;')
    expect(text).not.toContain('0x68')
  })
})

describe('the sketch', () => {
  it('carries the one driver of the module on the bench', () => {
    registerParts(PARTS, 'downloaded')
    const stock = graph()
    const ds = generateCpp(stock.nodes, stock.edges)
    expect(ds).toContain('_rtcReadDs3231(_rtcCandidate_clock, _rtcOscillatorStopped_clock)')
    const { nodes, edges } = graph('test-pcf8563')
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('_rtcReadPcf8563(_rtcCandidate_clock, _rtcOscillatorStopped_clock)')
    expect(cpp.split('bool _rtcReadPcf8563(').length - 1).toBe(1)
    expect(cpp).toContain('&& _rtcWritePcf8563((int16_t)year')
    expect(cpp).toContain('  _rtcHandleSerialSet();')
    expect(cpp).not.toContain('Ds3231')
    expect(cpp).not.toContain('0x68')
  })

  it('warns when a 5 V clock module sits on a 3.3 V controller, and not on a 5 V one', () => {
    registerParts(PARTS, 'downloaded')
    const { nodes, edges } = graph('test-ds1307')
    const esp = buildGraphDiagnostics([node('board', 'Board', { profileId: 'esp32-devkit-v1' }), ...nodes], edges)
    const card = esp.find((entry) => entry.id === 'module-rtc-rail')
    expect(card?.severity).toBe('warning')
    expect(card?.title).toContain("runs from 5 V but the controller's I2C lines are 3.3 V")
    expect(card?.message).toContain('A DS1307 keeps time only on 4.5 to 5.5 V')
    const uno = buildGraphDiagnostics([node('board', 'Board', { profileId: 'arduino-uno-r3-dip' }), ...nodes], edges)
    expect(uno.some((entry) => entry.id === 'module-rtc-rail')).toBe(false)
    // A 3.3 V module on a 3.3 V controller is fine.
    const pcf = graph('test-pcf8523')
    const fine = buildGraphDiagnostics([node('board', 'Board', { profileId: 'esp32-devkit-v1' }), ...pcf.nodes], pcf.edges)
    expect(fine.some((entry) => entry.id === 'module-rtc-rail')).toBe(false)
  })

  it('names the module, not a chip, when a Clock has none to read', () => {
    const { nodes, edges } = graph()
    const cards = buildGraphDiagnostics(nodes.filter((entry) => entry.id !== 'module'), edges)
    expect(cards.find((card) => card.id === 'clock-rtc-module')?.title).toContain('has no clock module to read')
  })
})
