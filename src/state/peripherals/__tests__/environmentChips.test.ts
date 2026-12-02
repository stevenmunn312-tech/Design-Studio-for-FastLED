// The chips an Environment Sensor part may be besides the BME280: each has its
// own small driver, a sketch carries only the drivers it uses, and an output
// the chip does not measure reads 0 and is named when wired.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { controlInputCpp } from '../../../codegen/controlInputCpp'
import {
  environmentSensorForwardsCpp, environmentSensorHelperBlocksCpp,
} from '../../../codegen/peripherals/environmentSensorCpp'
import { unmeasuredEnvironmentOutputIssues } from '../../../utils/validateGraph'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import {
  BME280_PART_ID, ENVIRONMENT_SENSOR_DEVICES, environmentMeasures, environmentPreviewReading, environmentSensorBlockIssue,
  environmentSensorSpec,
} from '../environmentSensor'

afterEach(() => resetRegisteredPartsForTests())

const TEMPERATURE = { temperatureMinC: -40, temperatureMaxC: 85 }
const HUMIDITY = { humidityMinPercent: 0, humidityMaxPercent: 100 }
const PRESSURE = { pressureMinHpa: 300, pressureMaxHpa: 1100 }

function part(partId: string, device: string, addresses: number[], ranges: Record<string, number>): PartManifest {
  const source = JSON.parse(JSON.stringify(PART_CATALOGUE[BME280_PART_ID])) as PartManifest
  const copy = { ...source.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...source, copy, partId, label: `Test ${device}`, manifestVersion: 2, revision: 1, categories: [],
    verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    environmentSensor: { device, interface: 'I2C', i2cAddresses: addresses, defaultI2cAddress: addresses[0], ...TEMPERATURE, ...ranges },
  } as PartManifest
}

const BMP = part('test-bmp280', 'BMP280', [0x76, 0x77], PRESSURE)
const AHT = part('test-aht20', 'AHT20', [0x38], HUMIDITY)
const SHT3 = part('test-sht31', 'SHT31', [0x44, 0x45], HUMIDITY)
const SHT4 = part('test-sht40', 'SHT40', [0x44], HUMIDITY)
const ALL = [BMP, AHT, SHT3, SHT4]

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
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as StudioEdge
const sensor = (id: string, partId: string, address: string) => node(id, 'EnvironmentInput', { partId, i2cAddress: address })

/** A sketch that reads one output of each given sensor. */
function sketch(sensors: StudioNode[], port = 'temperature'): string {
  const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
  const nodes = [...sensors, ...sensors.map((s) => node(`map-${s.id}`, 'MapRange', {})), node('fill', 'SolidColor', {}), node('fade', 'BrightnessMod', {}), out]
  const edges = [
    ...sensors.map((s) => edge(`r-${s.id}`, s.id, port, `map-${s.id}`, 'value')),
    // Every further sensor feeds the first one's range, so each is live in the sketch.
    ...sensors.slice(1).map((s) => edge(`chain-${s.id}`, `map-${s.id}`, 'result', `map-${sensors[0].id}`, 'outMax')),
    edge('amount', `map-${sensors[0].id}`, 'result', 'fade', 'brightness'),
    edge('frame', 'fill', 'frame', 'fade', 'frame'),
    edge('output', 'fade', 'frame', 'out', 'frame'),
  ]
  return generateCpp(nodes, edges)
}

describe('environment sensor chips as parts', () => {
  it('are accepted for every chip the type names, and refused for one it does not', () => {
    expect(ENVIRONMENT_SENSOR_DEVICES).toEqual(['BME280', 'BMP280', 'AHT20', 'AHT21', 'SHT30', 'SHT31', 'SHT35', 'SHT40', 'SHT41', 'SHT45', 'DHT22', 'AM2302', 'DHT11'])
    for (const manifest of ALL) expect(validatePartManifest(manifest, 'downloaded').status, manifest.partId).toBe('ok')
    expect(validatePartManifest(part('test-hdc', 'HDC1080', [0x40], HUMIDITY), 'downloaded').status).toBe('needs-newer-app')
    // A DHT22 is driven, on a data pin of its own: one that claims I2C addresses is malformed.
    expect(validatePartManifest(part('test-dht', 'DHT22', [0x40], HUMIDITY), 'downloaded').status).toBe('invalid')
  })

  it('carry the ranges of exactly what the chip measures', () => {
    expect(environmentSensorBlockIssue(BMP.environmentSensor)).toBeNull()
    expect(environmentSensorBlockIssue({ ...BMP.environmentSensor, ...HUMIDITY })).toMatch(/BMP280 measures no humidity/)
    expect(environmentSensorBlockIssue({ ...AHT.environmentSensor, ...PRESSURE })).toMatch(/AHT20 measures no pressure/)
    expect(environmentSensorBlockIssue({ ...AHT.environmentSensor, humidityMinPercent: undefined, humidityMaxPercent: undefined })).toMatch(/needs its humidity range/)
    expect(environmentSensorBlockIssue({ ...AHT.environmentSensor, humidityMaxPercent: undefined })).toMatch(/go together/)
    expect(validatePartManifest({ ...BMP, environmentSensor: { ...BMP.environmentSensor!, ...HUMIDITY } }, 'downloaded').status).toBe('invalid')
    // The bundled BME280 still carries all three.
    expect(environmentSensorBlockIssue(PART_CATALOGUE[BME280_PART_ID].environmentSensor)).toBeNull()
  })

  it('need manifest format 2, because earlier versions demand all three ranges', () => {
    for (const manifest of ALL) expect(requiredManifestVersion(manifest as unknown as Record<string, unknown>).version).toBe(2)
    expect(requiredManifestVersion(PART_CATALOGUE[BME280_PART_ID] as unknown as Record<string, unknown>).version).toBe(1)
    const low = validatePartManifest({ ...AHT, manifestVersion: 1 }, 'downloaded')
    expect(low.status === 'invalid' && low.errors.join('\n')).toContain('needs format 2')
  })
})

describe('what each chip measures', () => {
  it('reads 0 in the preview for a quantity the chip has no sensor for', () => {
    registerParts(ALL, 'downloaded')
    expect(environmentMeasures(environmentSensorSpec('test-bmp280'))).toEqual({ humidity: false, pressure: true })
    expect(environmentMeasures(environmentSensorSpec('test-aht20'))).toEqual({ humidity: true, pressure: false })
    expect(environmentMeasures(environmentSensorSpec(BME280_PART_ID))).toEqual({ humidity: true, pressure: true })
    expect(environmentPreviewReading('test-bmp280', 0.5, 0.5, 0.5)).toEqual({ temperature: 22.5, humidity: 0, pressure: 700 })
    expect(environmentPreviewReading('test-aht20', 0.5, 0.5, 0.5)).toEqual({ temperature: 22.5, humidity: 50, pressure: 0 })
  })

  it('lists only the measured ranges on the Build Diagram', () => {
    registerParts(ALL, 'downloaded')
    const facts = (partId: string, address: string) => buildHardwareManifest([sensor('s', partId, address)], [], 'esp32:esp32:esp32')
      .primaryItems.find((item) => item.kind === 'environment-input')!.facts
    expect(Object.keys(facts('test-bmp280', '0x76'))).not.toContain('humidityRange')
    expect(facts('test-bmp280', '0x76')).toHaveProperty('pressureRange')
    expect(Object.keys(facts('test-sht40', '0x44'))).not.toContain('pressureRange')
  })

  it('names a wire from an output that always reads 0', () => {
    registerParts(ALL, 'downloaded')
    const aht = sensor('weather', 'test-aht20', '0x38')
    expect(unmeasuredEnvironmentOutputIssues([aht], [edge('e', 'weather', 'pressure', 'x', 'value')]))
      .toEqual([expect.objectContaining({ severity: 'warning', title: 'This sensor does not measure pressure', message: expect.stringMatching(/is an AHT20, which has no pressure sensor/) })])
    expect(unmeasuredEnvironmentOutputIssues([aht], [edge('e', 'weather', 'humidity', 'x', 'value')])).toEqual([])
    const bme = sensor('weather', BME280_PART_ID, '0x77')
    expect(unmeasuredEnvironmentOutputIssues([bme], [edge('e', 'weather', 'pressure', 'x', 'value')])).toEqual([])
  })
})

describe('the sketch for each chip', () => {
  it('carries only the driver of the chip it reads', () => {
    registerParts(ALL, 'downloaded')
    const bmp = sketch([sensor('s', 'test-bmp280', '0x76')])
    expect(bmp).toContain('struct _Bmp280Calibration;')
    expect(bmp).toContain('_bmpBegin(0x76, _bmpCal_s)')
    expect(bmp).not.toContain('_Bme280Calibration')
    expect(bmp).not.toContain('_sht')
    const aht = sketch([sensor('s', 'test-aht20', '0x38')])
    expect(aht).toContain('static bool _ahtRead(uint8_t addr, float &temperature, float &humidity)')
    expect(aht).toContain('_ahtBegin(0x38)')
    expect(aht).not.toContain('Calibration')
    const bme = sketch([sensor('s', BME280_PART_ID, '0x77')])
    expect(bme).toContain('_bmeBegin(0x77, _bmeCal_s)')
    expect(bme).not.toContain('_bmp')
    expect(bme).not.toContain('_aht')
  })

  it('shares the Sensirion read between an SHT3x and an SHT4x, once', () => {
    registerParts(ALL, 'downloaded')
    const cpp = sketch([sensor('a', 'test-sht31', '0x45'), sensor('b', 'test-sht40', '0x44')])
    expect(cpp.split('static uint8_t _shtCrc(').length - 1).toBe(1)
    expect(cpp).toContain('_sht3Start(0x45)')
    expect(cpp).toContain('_sht4Start(0x44)')
    // Sensirion's own figures: 0x2400 and 0xFD, -45 + 175 x / 65535, and the SHT4x's -6 + 125 x / 65535.
    expect(cpp).toContain('Wire.write(0x24); Wire.write(0x00);')
    expect(cpp).toContain('Wire.write(0xFD);')
    expect(cpp).toContain('humidity = constrain(-6.0f + 125.0f * (float)rawH / 65535.0f, 0.0f, 100.0f);')
  })

  it('reads the conversion the pass before started, and never waits on the chip', () => {
    registerParts(ALL, 'downloaded')
    const emitted = controlInputCpp('EnvironmentInput', 's', { partId: 'test-sht40', i2cAddress: '0x44', sdaPin: 21, sclPin: 22 })!
    const loop = emitted.loop.join('\n')
    expect(loop).toContain('if (_envStarted_s && !_sht4Read(0x44, _envT_s, _envH_s))')
    expect(loop).toContain('_envStarted_s = _sht4Start(0x44);')
    expect(loop).toContain('float n_s_temperature = _envT_s, n_s_humidity = _envH_s, n_s_pressure = 0.0f;')
    expect(loop).not.toContain('delay(')
    expect(emitted.outputs).toEqual({ temperature: 'float', humidity: 'float', pressure: 'float' })
    // The show and player generators gather helpers as a set of whole blocks.
    expect(emitted.helpers).toHaveLength(2)
    expect(emitted.setup[0]).toContain('// SHT40 I2C bus')
  })

  it('gives an AHT20 a pass to initialise before its first conversion', () => {
    registerParts(ALL, 'downloaded')
    const loop = controlInputCpp('EnvironmentInput', 's', { partId: 'test-aht20', i2cAddress: '0x38', sdaPin: 21, sclPin: 22 })!.loop.join('\n')
    expect(loop).toContain('if (!_envReady_s) { _envReady_s = _ahtBegin(0x38); _envStarted_s = false; }')
    expect(loop).toContain('else _envStarted_s = _ahtStart(0x38);')
  })

  it('forward-declares only the structs it uses', () => {
    registerParts(ALL, 'downloaded')
    expect(environmentSensorForwardsCpp([{ partId: 'test-bmp280' }])).toEqual(['struct _Bmp280Calibration;'])
    expect(environmentSensorForwardsCpp([{ partId: 'test-aht20' }, { partId: 'test-sht40' }])).toEqual([])
    expect(environmentSensorForwardsCpp([{ partId: BME280_PART_ID }, { partId: 'test-bmp280' }])).toHaveLength(2)
    expect(environmentSensorHelperBlocksCpp([])).toEqual([])
  })
})
