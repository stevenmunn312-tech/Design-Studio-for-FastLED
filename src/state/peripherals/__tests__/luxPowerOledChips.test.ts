// Chips added to existing part types: the VEML7700 and TSL2591 lux sensors,
// the INA260 power monitor and the SSD1309 OLED controller.
import { afterEach, describe, expect, it } from 'vitest'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { controlInputCpp } from '../../../codegen/controlInputCpp'
import { lightSensorHelperBlocksCpp, lightSensorLoopCpp, lightSensorSetupCpp } from '../../../codegen/peripherals/lightSensorCpp'
import {
  powerMonitorHelperCpp, powerMonitorIsIna226, powerMonitorLoopCpp, powerMonitorSetupCpp,
} from '../../../codegen/peripherals/powerMonitorCpp'
import { oledControllerFor } from '../../displays/oledSurface'
import { oledControllerForProps } from '../../nodeLibrary'
import { BH1750_PART_ID, LIGHT_SENSOR_DEVICES, lightSensorAddressOptions, lightSensorDevice } from '../lightSensor'
import { INA226_PART_ID } from '../powerMonitor'

afterEach(() => resetRegisteredPartsForTests())

function copyOf(source: string, partId: string, extra: Partial<PartManifest>): PartManifest {
  const entry = JSON.parse(JSON.stringify(PART_CATALOGUE[source])) as PartManifest
  const copy = { ...entry.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...entry, copy, partId, label: `Test ${partId}`, manifestVersion: 2, revision: 1, categories: [],
    verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }], ...extra,
  }
}

const lux = (partId: string, device: string, address: number, maxLux: number) => copyOf(BH1750_PART_ID, partId, {
  partTypes: ['LightInput'],
  lightSensor: { device, interface: 'I2C', i2cAddresses: [address], defaultI2cAddress: address, maxLux },
})
const VEML = lux('test-veml7700', 'VEML7700', 0x10, 30000)
const TSL = lux('test-tsl2591', 'TSL2591', 0x29, 6000)

describe('lux sensor chips', () => {
  it('are parts of the Light Sensor type, each on its own fixed address', () => {
    expect(LIGHT_SENSOR_DEVICES).toEqual(['BH1750FVI', 'VEML7700', 'TSL2591'])
    for (const manifest of [VEML, TSL]) expect(validatePartManifest(manifest, 'downloaded').status).toBe('ok')
    expect(validatePartManifest(lux('test-opt', 'OPT3001', 0x44, 80000), 'downloaded').status).toBe('needs-newer-app')
    registerParts([VEML, TSL], 'downloaded')
    expect(lightSensorDevice('test-veml7700')).toBe('VEML7700')
    expect(lightSensorAddressOptions('test-veml7700')).toEqual(['0x10'])
    expect(lightSensorAddressOptions('test-tsl2591')).toEqual(['0x29'])
  })

  it('carry only the driver of the chip a sketch reads', () => {
    registerParts([VEML, TSL], 'downloaded')
    const veml = lightSensorHelperBlocksCpp([{ partId: 'test-veml7700' }])
    expect(veml).toHaveLength(1)
    expect(veml[0]).toContain('static bool _vemlRead(')
    expect(veml[0]).not.toContain('_bh1750')
    expect(lightSensorHelperBlocksCpp([{ partId: BH1750_PART_ID }, { partId: 'test-tsl2591' }, { partId: 'test-tsl2591' }])).toHaveLength(2)
    // An LDR module is read as an analog level and needs no driver at all.
    expect(lightSensorHelperBlocksCpp([{}])).toEqual([])
  })

  it('read a VEML7700 at gain 1/8 and 100 ms, 0.4608 lux a count, corrected above 1000 lux', () => {
    registerParts([VEML], 'downloaded')
    const props = { partId: 'test-veml7700', i2cAddress: '0x10', maxLux: 30000 }
    expect(lightSensorSetupCpp(props)).toEqual(['  _vemlBegin(0x10);'])
    const helper = lightSensorHelperBlocksCpp([props])[0]
    // Configuration word 0x1000, low byte first: gain bits 12:11 = 10, integration 0000, powered on.
    expect(helper).toContain('Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x10);')
    expect(helper).toContain('float x = (float)raw * 0.4608f;')
    expect(helper).toContain('lux = (((6.0135e-13f * x - 9.3924e-9f) * x + 8.1488e-5f) * x + 1.0023f) * x;')
    const loop = lightSensorLoopCpp(props, 'n', (port) => `v_${port}`).join('\n')
    expect(loop).toContain('_vemlRead(0x10, v_lux);')
    expect(loop).toContain('>= 150u)')
    expect(loop).toContain('float v_level = constrain(v_lux / 30000.0f, 0.0f, 1.0f);')
  })

  it('read a TSL2591 on both channels, stepping its gain to the light', () => {
    registerParts([TSL], 'downloaded')
    const props = { partId: 'test-tsl2591', i2cAddress: '0x29' }
    expect(lightSensorSetupCpp(props)).toEqual(['  _tslBegin(0x29);'])
    const helper = lightSensorHelperBlocksCpp([props])[0]
    // Command 0xA0 | register: control (0x01) = gain in bits 5:4 and 100 ms, enable (0x00) = power and ALS on.
    expect(helper).toContain('Wire.write((uint8_t)0xA1); Wire.write((uint8_t)(gain << 4));')
    expect(helper).toContain('Wire.write((uint8_t)0xA0); Wire.write((uint8_t)0x01);')
    expect(helper).toContain('Wire.write((uint8_t)0xA0); Wire.write((uint8_t)0x03);')
    expect(helper).toContain('  _tslSetGain(addr, 1);')
    expect(helper).toContain('Wire.write((uint8_t)0xB4);')
    // Counts per lux = 100 ms x gain / 408, for 1x, 25x, 428x and 9876x.
    const cpl = [1, 25, 428, 9876].map((gain) => (100 * gain / 408).toFixed(4))
    expect(helper).toContain(`{${cpl.map((value) => `${value}f`).join(', ')}}`)
    expect(helper).toContain('/ _tslCountsPerLux[gain];')
    // Clipped: held, except at 1x, where it is the top of the range.
    expect(helper).toContain('  if (full < 36863) {')
    expect(helper).toContain('  } else if (gain == 0) {\n    lux = 88000.0f;')
    expect(helper).toContain('if (full >= 33000 && gain > 0) _tslSetGain(addr, --gain);')
    expect(helper).toContain('< 22000.0f) _tslSetGain(addr, ++gain);')
    // No flapping: a step down by ratio r leaves at least 33000 / r counts, above
    // the 22000 / r that would step that gain back up.
    expect(33000).toBeGreaterThan(22000)
    // Each sensor keeps its own gain.
    const loop = lightSensorLoopCpp(props, 'n', (port) => `v_${port}`).join('\n')
    expect(loop).toContain('static uint8_t _tslGain_n = 1;')
    expect(loop).toContain('_tslRead(0x29, v_lux, _tslGain_n);')
  })

  it('leave the BH1750 sketch as it was', () => {
    const emitted = controlInputCpp('LightInput', 'n', { partId: BH1750_PART_ID, i2cAddress: '0x23', sdaPin: 21, sclPin: 22 })!
    expect(emitted.setup).toEqual(['  Wire.begin(21, 22);  // BH1750 I2C bus', '  _bh1750Begin(0x23);'])
    expect(emitted.loop.join('\n')).toContain('static uint32_t _bhLast_n = 0;')
    expect(emitted.loop.join('\n')).toContain('>= 180u)')
    expect(emitted.helpers).toHaveLength(1)
  })
})

describe('the INA260 power monitor', () => {
  const INA260 = copyOf(INA226_PART_ID, 'test-ina260', {
    partTypes: ['PowerMonitorInput'],
    powerMonitor: { ...PART_CATALOGUE[INA226_PART_ID].powerMonitor!, device: 'INA260', shuntOhms: 0.002, currentMaxA: 15 },
  })

  it('is read with the INA226 driver through its built-in 2 milliohm shunt', () => {
    expect(validatePartManifest(INA260, 'downloaded').status).toBe('ok')
    registerParts([INA260], 'downloaded')
    const props = { partId: 'test-ina260', i2cAddress: '0x40' }
    expect(powerMonitorIsIna226(props)).toBe(true)
    // 2.5 uV a bit across 2 milliohms is the INA260's own 1.25 mA a bit.
    expect(0.0000025 / 0.002).toBeCloseTo(0.00125, 9)
    const loop = powerMonitorLoopCpp(props, (port) => `v_${port}`).join('\n')
    expect(loop).toContain('_ina226Measure(0x40, 0.0020f, v_volts, v_amps);')
    const helpers = powerMonitorHelperCpp([props]).join('\n')
    expect(helpers).toContain('_ina226Measure')
    expect(helpers).not.toContain('_ina219')
  })

  it('is set to its own configuration word, and named by the Debug output', () => {
    registerParts([INA260], 'downloaded')
    const props = { partId: 'test-ina260', i2cAddress: '0x40' }
    expect(powerMonitorSetupCpp(props)).toBe('  Wire.beginTransmission(0x40); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x61); Wire.write((uint8_t)0x27); Wire.endTransmission();  // INA260')
    expect(powerMonitorSetupCpp({ ...props, debug: true })).toContain('_powerMonitorDebugBegin(0x40, 2, 0.0020f,')
    const debug = powerMonitorHelperCpp([{ ...props, debug: true }]).join('\n')
    expect(debug).toContain('chip == 2 ? F("INA260")')
    expect(debug).toContain('uint16_t config = chip == 2 ? 0x6127 : chip == 1 ? 0x4127 : 0x399F;')
    // The other two keep their own begin calls.
    expect(powerMonitorSetupCpp({ partId: INA226_PART_ID, i2cAddress: '0x40' })).toBe('  _ina226Begin(0x40);')
    expect(powerMonitorSetupCpp({ i2cAddress: '0x40' })).toBe('  _ina219Begin(0x40);')
  })
})

describe('the SSD1309 OLED controller', () => {
  it('is driven as an SSD1306: same commands, same 128-column RAM, no column offset', () => {
    expect(oledControllerFor('SSD1309')).toEqual(oledControllerFor('SSD1306'))
    expect(oledControllerFor('SSD1309')).toMatchObject({ id: 'SSD1306', width: 128, height: 64, columnOffset: 0 })
    expect(oledControllerFor('SH1106G')?.id).toBe('SH1106')
    const source = 'ssd1306-oled-128x64'
    const panel = copyOf(source, 'test-ssd1309-242', {
      partTypes: ['InfoDisplay'], display: { ...PART_CATALOGUE[source].display!, controller: 'SSD1309' },
    })
    expect(validatePartManifest(panel, 'downloaded').status).toBe('ok')
    registerParts([panel], 'downloaded')
    expect(oledControllerForProps({ partId: 'test-ssd1309-242' })).toMatchObject({ id: 'SSD1306', width: 128, height: 64 })
  })
})
