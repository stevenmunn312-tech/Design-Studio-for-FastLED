// Two chips that change how their part type is wired: an HT16K33 puts a
// 7-segment display on the I2C bus, and a DHT22 or DHT11 takes an environment
// sensor off it, onto one data pin.
import { afterEach, describe, expect, it } from 'vitest'
import { collectPinUses } from '../../../build/hardwareManifest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { i2cAddressFor } from '../../../build/pins/busTopology'
import { generateCpp } from '../../../codegen/cppGenerator'
import { segmentDisplayHelperProfile, segmentDisplayHelpersCpp } from '../../../codegen/displays/segmentDisplayCpp'
import { environmentSensorLoopCpp } from '../../../codegen/peripherals/environmentSensorCpp'
import { SEGMENT_CONTROLLERS, segmentControllerFor, segmentControllerIsI2c, segmentI2cAddress } from '../../displays/segmentDisplay'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import { BME280_PART_ID, environmentPinKeys, environmentTransport } from '../environmentSensor'
import { mayUseI2cMultiplexer } from '../i2cMultiplexer'

afterEach(() => resetRegisteredPartsForTests())

const base = (partId: string, partTypes: string[]) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
  partTypes, categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 27, height: 50 }, supplyRail: 'v3v3',
})

const HT = 'test-ht16k33-backpack'
const DHT = 'test-dht22-module'
const dht = (extra: Record<string, unknown> = {}, top: Partial<PartManifest> = {}) => ({
  ...base(DHT, ['EnvironmentInput']), pinLabelsLeftToRight: ['VCC', 'DATA', 'GND'],
  environmentSensor: {
    device: 'DHT22', interface: 'GPIO', temperatureMinC: -40, temperatureMaxC: 80, humidityMinPercent: 0, humidityMaxPercent: 100, ...extra,
  },
  ...top,
}) as unknown as PartManifest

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
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
const tail = () => [node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })]
const ledWire = edge('fill', 'frame', 'out', 'frame')
const ESP32 = 'esp32:esp32:esp32'

describe('an HT16K33 7-segment display', () => {
  it('is four digits and a colon on the I2C bus, at a strapped address', () => {
    const controller = segmentControllerFor('HT16K33')
    expect(controller).toBe(SEGMENT_CONTROLLERS.HT16K33)
    expect(controller).toMatchObject({ digits: 4, hasColon: true, brightnessMax: 15, pins: ['sdaPin', 'sclPin'] })
    expect(segmentControllerIsI2c(controller)).toBe(true)
    expect(segmentControllerIsI2c(SEGMENT_CONTROLLERS.TM1637)).toBe(false)
    expect(segmentI2cAddress({})).toBe(0x70)
    expect(segmentI2cAddress({ i2cAddress: '0x73' })).toBe(0x73)
    expect(segmentI2cAddress({ i2cAddress: '0x3C' })).toBeNull()
  })

  // The display block needs a registered part to resolve the controller, so
  // these read the helpers and the model directly.
  it('carries its driver only in a sketch with one, and reuses the TM1637 glyphs', () => {
    const without = segmentDisplayHelpersCpp(segmentDisplayHelperProfile([{ controller: 'TM1637' }, { controller: 'MAX7219' }]))
    expect(without).not.toContain('HT16K33')
    expect(without).not.toContain('_ht')
    const only = segmentDisplayHelpersCpp(segmentDisplayHelperProfile([{ controller: 'HT16K33' }]))
    expect(only).toContain('#define SEG_KIND_HT16K33 2')
    expect(only).toContain('#define SEG_HAS_TM1637 0')
    expect(only).toContain('#if SEG_HAS_TM1637 || SEG_HAS_HT16K33')
    expect(only).toContain('static void _htFlush(SegDisplay &d, const char *text, int decimalMask, bool colon, bool lit) {')
    // Oscillator on and brightness at begin, with no pin driven; the colon is bit 1 of position 2.
    expect(only).toContain('_htCommand(d, 0x21);')
    expect(only).toContain('if (lit && colon) byte = 0x02;')
    expect(only.indexOf('if (kind == SEG_KIND_HT16K33) {')).toBeLessThan(only.indexOf('pinMode(clk, OUTPUT); pinMode(data, OUTPUT);'))
    expect(only).toContain('if (d.kind == SEG_KIND_HT16K33) _htFlush(d, text, decimalMask, colon, lit);')
  })

  it('shows the I2C pair and the address only for an I2C module', () => {
    // The bundled TM1637: its own two pins, no address.
    const tm = libraryDefaults('SegmentDisplay')
    expect(isPropertyEnabled('SegmentDisplay', 'clkPin', tm)).toBe(true)
    expect(isPropertyEnabled('SegmentDisplay', 'sdaPin', tm)).toBe(false)
    expect(isPropertyEnabled('SegmentDisplay', 'i2cAddress', tm)).toBe(false)
    expect(collectPinUses([node('seg', 'SegmentDisplay')], ESP32).map((use) => use.propertyKey)).toEqual(['clkPin', 'dioPin'])
    expect(i2cAddressFor('SegmentDisplay', { i2cAddress: '0x71' })).toBe(0x71)
    expect(HT).toBeTruthy()
  })
})

describe('a DHT22 environment sensor', () => {
  it('passes as a part with no addresses, needs format 2, and refuses a pressure range', () => {
    expect(validatePartManifest(dht(), 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(dht() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(dht({}, { manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(dht({ i2cAddresses: [0x40], defaultI2cAddress: 0x40 }), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(dht({ pressureMinHpa: 300, pressureMaxHpa: 1100 }), 'downloaded').status).toBe('invalid')
  })

  it('is wired to one data pin, not the bus', () => {
    registerParts([dht()], 'downloaded')
    expect(environmentTransport(DHT)).toBe('gpio')
    expect(environmentTransport(BME280_PART_ID)).toBe('i2c')
    expect(environmentPinKeys(DHT)).toEqual(['pin'])
    expect(isPropertyEnabled('EnvironmentInput', 'pin', { partId: DHT })).toBe(true)
    expect(isPropertyEnabled('EnvironmentInput', 'sdaPin', { partId: DHT })).toBe(false)
    expect(isPropertyEnabled('EnvironmentInput', 'i2cAddress', { partId: DHT })).toBe(false)
    expect(isPropertyEnabled('EnvironmentInput', 'pin', { partId: BME280_PART_ID })).toBe(false)
    expect(isPropertyEnabled('EnvironmentInput', 'sclPin', { partId: BME280_PART_ID })).toBe(true)
    const uses = collectPinUses([node('air', 'EnvironmentInput', { partId: DHT, pin: 27 })], ESP32)
    expect(uses.map((use) => [use.propertyKey, use.pin])).toEqual([['pin', 27]])
    expect(i2cAddressFor('EnvironmentInput', { partId: DHT })).toBeNull()
    expect(mayUseI2cMultiplexer('EnvironmentInput', { partId: DHT })).toBe(false)
    expect(mayUseI2cMultiplexer('EnvironmentInput', { partId: BME280_PART_ID })).toBe(true)
  })

  it('is read every 2.5 s after 2 s of power, and holds its reading through two bad reads', () => {
    registerParts([dht()], 'downloaded')
    const lines = environmentSensorLoopCpp({ partId: DHT, pin: 27 }, 'air', (port) => `n_air_${port}`).join('\n')
    expect(lines).toContain('if (_dhtRead_air ? (uint32_t)(millis() - _dhtAt_air) >= 2500u : millis() >= 2000u) {')
    expect(lines).toContain('if (_dhtRead(27, _dhtT_air, _dhtH_air)) _dhtMissed_air = 0;')
    expect(lines).toContain('else if (_dhtMissed_air < 3 && ++_dhtMissed_air == 3) { _dhtT_air = 0.0f; _dhtH_air = 0.0f; }')
    expect(lines).toContain('float n_air_temperature = _dhtT_air, n_air_humidity = _dhtH_air, n_air_pressure = 0.0f;')
  })

  it('starts no I2C bus by itself, and warns when its pressure output is wired', () => {
    registerParts([dht()], 'downloaded')
    const nodes = [node('air', 'EnvironmentInput', { partId: DHT, pin: 27 }), ...tail()]
    const cpp = generateCpp(nodes, [edge('air', 'humidity', 'fill', 'r'), ledWire])
    expect(cpp.split('static bool _dhtRead(').length - 1).toBe(1)
    expect(cpp).toContain('_dhtRead(27, _dhtT_air, _dhtH_air)')
    expect(cpp).not.toContain('Wire')
    expect(cpp).not.toContain('_bme')
    const ids = (port: string) => buildGraphDiagnostics(nodes, [edge('air', port, 'fill', 'r'), ledWire], { selectedFqbn: ESP32 })
      .filter((issue) => /unmeasured|i2c-address/.test(issue.id)).map((issue) => issue.id)
    expect(ids('pressure')).toEqual(['air-unmeasured-pressure'])
    expect(ids('humidity')).toEqual([])
  })
})

describe('a DHT11 environment sensor', () => {
  const DHT11 = 'test-dht11-module'
  const dht11 = () => ({
    ...dht({ device: 'DHT11', temperatureMinC: 0, temperatureMaxC: 50, humidityMinPercent: 20, humidityMaxPercent: 90 }),
    partId: DHT11,
  }) as unknown as PartManifest

  it('is a one-pin part like a DHT22: no addresses, format 2, no pressure', () => {
    expect(validatePartManifest(dht11(), 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(dht11() as unknown as Record<string, unknown>).version).toBe(2)
    registerParts([dht11()], 'downloaded')
    expect(environmentTransport(DHT11)).toBe('gpio')
    expect(environmentPinKeys(DHT11)).toEqual(['pin'])
    expect(i2cAddressFor('EnvironmentInput', { partId: DHT11 })).toBeNull()
    expect(mayUseI2cMultiplexer('EnvironmentInput', { partId: DHT11 })).toBe(false)
  })

  it('holds its start low across passes, so no frame waits 18 ms on it', () => {
    registerParts([dht11()], 'downloaded')
    const lines = environmentSensorLoopCpp({ partId: DHT11, pin: 26 }, 'room', (port) => `n_room_${port}`).join('\n')
    // One pass drives the line low and returns; a pass 20 ms or more later reads.
    expect(lines).toContain('} else if (_dhtRead_room ? (uint32_t)(millis() - _dhtAt_room) >= 2500u : millis() >= 2000u) {')
    expect(lines).toContain('_dhtRead_room = true; _dhtLow_room = true; _dhtAt_room = millis();')
    expect(lines).toContain('pinMode(26, OUTPUT); digitalWrite(26, LOW);')
    expect(lines).toContain('if ((uint32_t)(millis() - _dhtAt_room) >= 20u) {')
    expect(lines).toContain('if (_dht11Read(26, _dhtT_room, _dhtH_room)) _dhtMissed_room = 0;')
    expect(lines).toContain('else if (_dhtMissed_room < 3 && ++_dhtMissed_room == 3) { _dhtT_room = 0.0f; _dhtH_room = 0.0f; }')
    expect(lines).not.toMatch(/delay\(|delayMicroseconds/)
  })

  it('carries its own decode and the shared receive, and not the DHT22 read', () => {
    registerParts([dht11()], 'downloaded')
    const nodes = [node('room', 'EnvironmentInput', { partId: DHT11, pin: 26 }), ...tail()]
    const cpp = generateCpp(nodes, [edge('room', 'temperature', 'fill', 'r'), ledWire])
    expect(cpp.split('static bool _dhtReceive(').length - 1).toBe(1)
    expect(cpp.split('static bool _dht11Read(').length - 1).toBe(1)
    expect(cpp).not.toContain('static bool _dhtRead(')
    expect(cpp).not.toContain('Wire')
    // Whole number plus a tenths digit; below zero the whole number counts down from -1.
    expect(cpp).toContain('humidity = constrain((float)data[0] + (float)data[1] * 0.1f, 0.0f, 100.0f);')
    expect(cpp).toContain('temperature = ((data[3] & 0x80) ? -1.0f - (float)data[2] : (float)data[2]) + (float)(data[3] & 0x0F) * 0.1f;')
  })

  it('shares one receive with a DHT22 in the same sketch', () => {
    registerParts([dht(), dht11()], 'downloaded')
    const nodes = [node('air', 'EnvironmentInput', { partId: DHT, pin: 27 }), node('room', 'EnvironmentInput', { partId: DHT11, pin: 26 }), ...tail()]
    const cpp = generateCpp(nodes, [edge('air', 'humidity', 'fill', 'r'), edge('room', 'temperature', 'fill', 'g'), ledWire])
    expect(cpp.split('static bool _dhtReceive(').length - 1).toBe(1)
    expect(cpp.split('static bool _dhtHeld(').length - 1).toBe(1)
    expect(cpp.indexOf('static bool _dhtReceive(')).toBeLessThan(cpp.indexOf('static bool _dhtRead('))
    expect(cpp.indexOf('static bool _dhtReceive(')).toBeLessThan(cpp.indexOf('static bool _dht11Read('))
    expect(cpp).toContain('_dhtRead(27, _dhtT_air, _dhtH_air)')
    expect(cpp).toContain('_dht11Read(26, _dhtT_room, _dhtH_room)')
  })
})
