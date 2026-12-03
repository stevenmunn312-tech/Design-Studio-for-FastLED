// Chips added to existing part types: the ST motion sensors beside the
// MPU-6050, and the CAP1188 beside the MPR121.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import { motionVectorLoopCpp } from '../../../codegen/peripherals/motionVectorCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { ROOT_GRAPH_ID, useGraphStore } from '../../graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import { MPU6050_PART_ID, motionVectorDriver, motionVectorMeasuresGyro, motionVectorPreviewReading, motionVectorSpec } from '../motionVector'
import { MPR121_PART_ID, touchPadChip, touchPadGainIndex, touchPadThreshold } from '../touchPad'

afterEach(() => resetRegisteredPartsForTests())

function part(partId: string, partTypes: string[], block: Record<string, unknown>, extra: Partial<PartManifest> = {}): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
    partTypes, categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 18, height: 20 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
    ...block, ...extra,
  } as PartManifest
}

const motion = (partId: string, device: string, addresses: number[], ranges: Record<string, number>, extra: Partial<PartManifest> = {}) =>
  part(partId, ['MotionVectorInput'], {
    motionVectorSensor: { device, interface: 'I2C', i2cAddresses: addresses, defaultI2cAddress: addresses[0], ...ranges },
  }, extra)
const LSM = 'test-lsm6ds3'
const LIS = 'test-lis3dh'
const lsm = () => motion(LSM, 'LSM6DS3', [0x6a, 0x6b], { accelRangeG: 4, gyroRangeDps: 500 })
const lis = (extra: Partial<PartManifest> = {}) => motion(LIS, 'LIS3DH', [0x18, 0x19], { accelRangeG: 16 }, extra)

const CAP = 'test-cap1188'
const cap = (touch = 64, electrodes = 8) => part(CAP, ['TouchPadInput'], {
  touchPad: { device: 'CAP1188', interface: 'I2C', electrodes, i2cAddresses: [0x29, 0x28], defaultI2cAddress: 0x29, touchThreshold: touch, releaseThreshold: 32 },
})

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
const v = (port: string) => `n_${port}`

describe('motion chips', () => {
  it('pass as parts, and one with no gyroscope leaves its range out and needs format 2', () => {
    for (const manifest of [lsm(), lis(), motion('test-dso', 'LSM6DSOX', [0x6a], { accelRangeG: 2, gyroRangeDps: 2000 }), motion('test-2dh', 'LIS2DH12', [0x18], { accelRangeG: 2 })]) {
      expect(validatePartManifest(manifest, 'downloaded').status, manifest.partId).toBe('ok')
    }
    expect(requiredManifestVersion(lis() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(lis({ manifestVersion: 1 }), 'downloaded').status).toBe('invalid')
    // The bundled MPU-6050 part states both ranges, as format 1 demands.
    expect(motionVectorMeasuresGyro(motionVectorSpec(MPU6050_PART_ID))).toBe(true)
  })

  it('refuse a gyroscope a chip lacks, a missing one, and a range with no setting', () => {
    const status = (manifest: PartManifest) => validatePartManifest(manifest, 'downloaded').status
    expect(status(motion('a', 'LIS3DH', [0x18], { accelRangeG: 2, gyroRangeDps: 250 }))).toBe('invalid')
    expect(status(motion('b', 'LSM6DS3', [0x6a], { accelRangeG: 2 }))).toBe('invalid')
    expect(status(motion('c', 'LSM6DS3', [0x6a], { accelRangeG: 3, gyroRangeDps: 250 }))).toBe('invalid')
    expect(status(motion('d', 'BNO055', [0x28], { accelRangeG: 2, gyroRangeDps: 250 }))).not.toBe('ok')
  })

  it('are read by their own driver, with their own codes and scale', () => {
    registerParts([lsm(), lis()], 'downloaded')
    expect(motionVectorDriver(LSM)).toBe('lsm6ds')
    expect(motionVectorDriver(LIS)).toBe('lis3dh')
    const lsmLines = motionVectorLoopCpp({ partId: LSM }, 'a', v).join('\n')
    // 4 g is code 2 on this family; 500 deg/s is 17.5 mdps a count.
    expect(lsmLines).toContain('_lsmReady_a = _lsmBegin(0x6A, 2, 1);')
    expect(lsmLines).toContain('_lsmRead(0x6A, 8192.0f, 57.143f, _lsmV_a)')
    const lisLines = motionVectorLoopCpp({ partId: LIS, i2cAddress: '0x19' }, 'b', v).join('\n')
    // 16 g is 12 mg a 12-bit count: 1333.3 counts of 16 bits to a g.
    expect(lisLines).toContain('_lisReady_b = _lisBegin(0x19, 3, 0);')
    expect(lisLines).toContain('_lisRead(0x19, 1333.3f, 1.0f, _lisV_b)')
    // The MPU-6050 is emitted as it always was.
    const mpu = motionVectorLoopCpp({ partId: MPU6050_PART_ID }, 'c', v).join('\n')
    expect(mpu).toContain('_mpuBegin(0x68, 0, 0)')
    expect(mpu).toContain('_mpuRead(0x68, 16384.0f, 131.072f, _mpuV_c)')
  })

  it('put only the drivers a sketch reads into it', () => {
    registerParts([lsm(), lis()], 'downloaded')
    const cpp = generateCpp(
      [node('a', 'MotionVectorInput', { partId: LSM, i2cAddress: '0x6A' }), node('b', 'MotionVectorInput', { partId: LIS, i2cAddress: '0x18' }), ...tail()],
      [edge('a', 'gyroZ', 'fill', 'r'), edge('b', 'accelX', 'fill', 'g'), ledWire])
    expect(cpp.split('static bool _lsmRead(').length - 1).toBe(1)
    expect(cpp.split('static bool _lisRead(').length - 1).toBe(1)
    expect(cpp).not.toContain('_mpu')
  })

  it('read 0 on a gyro axis the chip lacks, and say so when one is wired', () => {
    registerParts([lsm(), lis()], 'downloaded')
    expect(motionVectorPreviewReading(LIS, 'gyroX', 1)).toBe(0)
    expect(motionVectorPreviewReading(LIS, 'accelX', 1)).toBe(16)
    expect(motionVectorPreviewReading(LSM, 'gyroX', 1)).toBe(500)
    const ids = (partId: string, address: string, port: string) => buildGraphDiagnostics(
      [node('imu', 'MotionVectorInput', { partId, i2cAddress: address }), ...tail()], [edge('imu', port, 'fill', 'r'), ledWire],
    ).filter((issue) => issue.id.includes('unmeasured')).map((issue) => issue.id)
    expect(ids(LIS, '0x18', 'gyroY')).toEqual(['imu-unmeasured-gyro'])
    expect(ids(LIS, '0x18', 'accelY')).toEqual([])
    expect(ids(LSM, '0x6A', 'gyroY')).toEqual([])
  })
})

describe('the CAP1188', () => {
  it('passes as a part with eight electrodes and a seven-bit threshold', () => {
    const status = (manifest: PartManifest) => validatePartManifest(manifest, 'downloaded').status
    expect(status(cap())).toBe('ok')
    expect(status(cap(64, 12))).toBe('invalid')
    expect(status(cap(200))).toBe('invalid')
  })

  it('is read by its own driver, over its own electrodes, with no release threshold', () => {
    registerParts([cap()], 'downloaded')
    expect(touchPadChip(CAP)).toMatchObject({ driver: 'cap1188', electrodes: 8, releaseThreshold: false })
    expect(touchPadChip(MPR121_PART_ID)).toMatchObject({ driver: 'mpr121', electrodes: 12 })
    // A threshold above seven bits is held to what the register takes.
    expect(touchPadThreshold({ partId: CAP, touchThreshold: 250 }, 'touch')).toBe(127)
    expect(isPropertyEnabled('TouchPadInput', 'releaseThreshold', { partId: CAP })).toBe(false)
    expect(isPropertyEnabled('TouchPadInput', 'releaseThreshold', { partId: MPR121_PART_ID })).toBe(true)

    const cpp = generateCpp(
      [node('pads', 'TouchPadInput', { partId: CAP, i2cAddress: '0x28', touchThreshold: 64 }), ...tail()],
      [edge('pads', 'count', 'fill', 'r'), edge('pads', 'pad7', 'out', 'enabled'), ledWire])
    expect(cpp.split('static bool _capRead(').length - 1).toBe(1)
    // Sensitivity 1x by default: gain bits 7:6 clear.
    expect(cpp).toContain('_capReady_pads = _capBegin(0x28, 64, 0x00);')
    expect(cpp).toContain('_capRead(0x28, &_capBits_pads, 0x00)')
    expect(cpp).toContain('for (uint8_t i = 0; i < 8; ++i) if (_capBits_pads & (1u << i))')
    expect(cpp).toContain('(_capBits_pads & (1u << 7)) != 0')
    expect(cpp).not.toContain('_mpr')
  })

  it('takes a Sensitivity, its gain, and keeps it through each read', () => {
    registerParts([cap()], 'downloaded')
    expect(isPropertyEnabled('TouchPadInput', 'sensitivity', { partId: CAP })).toBe(true)
    expect(isPropertyEnabled('TouchPadInput', 'sensitivity', { partId: MPR121_PART_ID })).toBe(false)
    expect(touchPadGainIndex({ partId: CAP, sensitivity: '8x' })).toBe(3)
    expect(touchPadGainIndex({ partId: CAP, sensitivity: '3x' })).toBe(0)
    expect(touchPadGainIndex({ partId: CAP })).toBe(0)
    const cpp = generateCpp(
      [node('pads', 'TouchPadInput', { partId: CAP, i2cAddress: '0x28', touchThreshold: 64, sensitivity: '4x' }), ...tail()],
      [edge('pads', 'count', 'fill', 'r'), ledWire])
    // 4x is gain 10 in bits 7:6 of the main control register, written at start and with every clear.
    expect(cpp).toContain('_capReady_pads = _capBegin(0x28, 64, 0x80);')
    expect(cpp).toContain('_capRead(0x28, &_capBits_pads, 0x80)')
    expect(cpp).toContain('  return _capWrite(addr, 0x00, control);')
    expect(cpp).not.toContain('_capWrite(addr, 0x00, 0x00)')
    // An MPR121 still takes its release threshold in that place.
    const mpr = generateCpp([node('pads', 'TouchPadInput', { sensitivity: '8x' }), ...tail()], [edge('pads', 'count', 'fill', 'r'), ledWire])
    expect(mpr).toContain('_mprBegin(0x5A, 12, 6);')
  })

  it('brings its own thresholds when it replaces another touch chip', () => {
    registerParts([cap()], 'downloaded')
    const pads = node('pads', 'TouchPadInput', {})
    useGraphStore.setState({ nodes: [pads], edges: [], activeGraphId: ROOT_GRAPH_ID })
    const saved = () => useGraphStore.getState().nodes[0].data.properties as Record<string, unknown>
    expect(saved().touchThreshold).toBe(12)
    useGraphStore.getState().updateNodeProperty('pads', 'partId', CAP)
    expect(saved()).toMatchObject({ touchThreshold: 64, i2cAddress: '0x29' })
    useGraphStore.getState().updateNodeProperty('pads', 'partId', MPR121_PART_ID)
    expect(saved()).toMatchObject({ touchThreshold: 12, releaseThreshold: 6 })
  })
})
