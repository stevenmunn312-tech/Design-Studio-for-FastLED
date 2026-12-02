// The VL53L4CD: the short-range laser distance chip, a third driver in the
// Distance Sensor beside the VL53L0X and VL53L1X, through its own pinned library.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import {
  VL53L4CD_VERSION, distanceSensorIncludes, distanceSensorLibraryInclude, distanceSensorLoopCpp,
} from '../../../codegen/peripherals/distanceSensorCpp'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import { VL53L0X_PART_ID, VL53L1X_PART_ID, distanceSensorDevice, distanceSensorTransport } from '../distanceSensor'
import { mayUseI2cMultiplexer } from '../i2cMultiplexer'

afterEach(() => resetRegisteredPartsForTests())

const L4 = 'test-vl53l4cd-board'
const part = (device = 'VL53L4CD'): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: L4, label: 'Test VL53L4CD board',
  partTypes: ['DistanceInput'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 18, height: 25 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SCL', 'SDA', 'GPIO', 'XSHUT'], supplyRail: 'v3v3',
  distanceSensor: { device, interface: 'I2C', minMm: 1, maxMm: 1300, i2cAddresses: [0x29], defaultI2cAddress: 0x29 },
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
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
const local = (port: string) => `n_s_${port}`

describe('the part', () => {
  it('is a Distance Sensor part this version drives, on the bus', () => {
    expect(validatePartManifest(part(), 'downloaded').status).toBe('ok')
    // A chip of the family with no driver here is still refused.
    expect(validatePartManifest(part('VL53L5CX'), 'downloaded').status).not.toBe('ok')
    registerParts([part()], 'downloaded')
    expect(distanceSensorDevice(L4)).toBe('VL53L4CD')
    expect(distanceSensorTransport(L4)).toBe('i2c')
    expect(mayUseI2cMultiplexer('DistanceInput', { partId: L4 })).toBe(true)
  })
})

describe('the library', () => {
  it('is its own, at one pinned release, and the other two chips keep theirs', () => {
    registerParts([part()], 'downloaded')
    expect(VL53L4CD_VERSION).toBe('1.0.0')
    expect(distanceSensorLibraryInclude(L4)).toBe('#include <VL53L4CD.h>')
    expect(distanceSensorIncludes(L4)).toEqual(['#include <Wire.h>', '#include <VL53L4CD.h>'])
    expect(distanceSensorLibraryInclude(VL53L1X_PART_ID)).toBe('#include <VL53L1X.h>')
    expect(distanceSensorLibraryInclude(VL53L0X_PART_ID)).toBe('#include <VL53L0X.h>')
  })
})

describe('the driver', () => {
  it('sets a timeout, a 50 ms budget and back-to-back ranging, and keeps only a clean reading', () => {
    registerParts([part()], 'downloaded')
    const cpp = distanceSensorLoopCpp({ partId: L4 }, 's', local).join('\n')
    expect(cpp).toContain('static VL53L4CD _vl_s;')
    // The timeout comes before init, so an absent chip cannot hold the sketch.
    expect(cpp.indexOf('_vl_s.setTimeout(500);')).toBeLessThan(cpp.indexOf('_vlReady_s = _vl_s.init();'))
    expect(cpp).toContain('_vl_s.setRangeTiming(50, 0);')
    expect(cpp).toContain('_vl_s.startContinuous(); _vlSeen_s = millis();')
    expect(cpp).toContain('if (_vlReady_s && _vl_s.dataReady()) {')
    expect(cpp).toContain('uint16_t _vlRaw_s = _vl_s.read(false);')
    expect(cpp).toContain('if (_vl_s.ranging_data.range_status == 0) _vlMm_s = (float)_vlRaw_s;')
    // Set up again after a second of silence.
    expect(cpp).toContain('if (_vlReady_s && millis() - _vlSeen_s >= 1000) _vlReady_s = false;')
    // Nothing of the other chips' calls.
    expect(cpp).not.toContain('setDistanceMode')
    expect(cpp).not.toContain('readRangeContinuousMillimeters')
    // A lone sensor on 0x29 is not reset or moved.
    expect(cpp).not.toContain('setAddress')
    expect(cpp).not.toContain('digitalWrite')
  })

  it('is released from reset, set up on 0x29 and moved, when it shares the bus', () => {
    registerParts([part()], 'downloaded')
    const cpp = distanceSensorLoopCpp({ partId: L4, xshutPin: 16, i2cAddress: '0x30' }, 's', local).join('\n')
    const order = ['digitalWrite(16, LOW); delay(10);', 'digitalWrite(16, HIGH); delay(10);', '_vl_s = VL53L4CD();', '_vl_s.init();', '_vl_s.setAddress(0x30);', '_vl_s.setRangeTiming(50, 0);']
      .map((text) => cpp.indexOf(text))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // A failed set-up parks it in reset again.
    expect(cpp).toContain('} else digitalWrite(16, LOW);')
  })

  it('brings its header, and only its header, into the sketch', () => {
    registerParts([part()], 'downloaded')
    const sketch = generateCpp([
      node('range', 'DistanceInput', { partId: L4, sdaPin: 21, sclPin: 22 }),
      node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [edge('range', 'distance', 'fill', 'r'), edge('fill', 'frame', 'out', 'frame')])
    expect(sketch.split('#include <VL53L4CD.h>').length - 1).toBe(1)
    expect(sketch).not.toContain('#include <VL53L1X.h>')
    expect(sketch).not.toContain('#include <VL53L0X.h>')
    expect(sketch).toContain('static VL53L4CD _vl_range;')
  })
})
