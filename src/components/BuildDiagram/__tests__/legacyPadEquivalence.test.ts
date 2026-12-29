import { describe, expect, it } from 'vitest'
import legacy from './fixtures/legacyPadFacts.json'
import { PART_CATALOGUE } from '../../../build/parts/partCatalogue'
import type { HardwareManifestItem } from '../../../build/hardwareManifest'
import { distanceSensorTransport } from '../../../state/peripherals/distanceSensor'
import { lightSensorTransport } from '../../../state/peripherals/lightSensor'
import {
  modulePadGeometry, peripheralGroundPadIndex, peripheralPadCount, peripheralPadPoint, peripheralPadRadius,
  peripheralPowerNet, peripheralPowerPadIndex,
} from '../physicalDiagramLayout'

/*
 * `fixtures/legacyPadFacts.json` was captured from the Build Diagram before its
 * per-part tables moved into the manifests: for every bundled part, under every
 * kind it is drawn as, each pad's point, the pad count, the hole radius, the
 * supply pad and rail, and the ground pad, all computed by the old
 * `MODULE_PAD_GEOMETRY`, `MODULE_PAD_HOLE_RADIUS`, `peripheralPowerNet` and
 * `peripheralPowerPadIndex`. This holds the manifest-driven code to exactly
 * those numbers. Do not regenerate it from current code: that would make the
 * comparison say nothing.
 *
 * The last two records (the RAM1A23D25 panel SSR and the Finder 22.44
 * contactor, 2026-11-30) are parts added after the tables were retired. They
 * were captured from the manifest-driven code when the parts were imported,
 * so they hold those pads in place from then on rather than against a table.
 */
/*
 * Deliberate corrections to the frozen record. The retired table put the
 * HC-SR501 PIR on the 3.3 V rail, but the module's own regulator wants 4.5 to
 * 20 V (its datasheets, cited in the part's `sources`) and its wiring note and
 * `motionSensor.supplyVolts` already said 5 V. Only OUT is 3.3 V logic. The
 * diagram now wires VCC to 5 V; the pad positions are unchanged.
 */
const CORRECTED_NET: Record<string, 'v5'> = { 'hc-sr501-pir-sensor': 'v5' }
/*
 * Remodelled boards whose render frame changed. The BME280 and MAX98357A were
 * drawn 25.4 mm tall; measured from Adafruit's photographs they are 19.05 and
 * 19.1 mm, so their renders (and the MAX98357A stereo pair built from it) are
 * shorter and their header pads moved. Pad count, rail and ground still match
 * the record; only the points and hole radius are new.
 */
const REMODELLED_FRAME = new Set(['adafruit-bme280-environment-sensor', 'max98357a-i2s-amplifier', 'max98357a-stereo-pair'])
/*
 * Parts added after the record was captured. There is no retired table to
 * hold them to, so each is held to its own render by its own tests instead
 * (the eFuse 5 Click: `state/peripherals/__tests__/protectedSwitch.test.ts`).
 */
const ADDED_AFTER_CAPTURE = new Set(['mikroe-efuse-5-click', 'omron-ss-01gl-microswitch', 'dfrobot-sen0193-soil-moisture'])

interface LegacyRecord {
  partId: string
  kind: HardwareManifestItem['kind']
  nodeType: string
  count: number
  points: Array<{ x: number; y: number }>
  radius: number
  net: 'v3v3' | 'v5' | 'v12' | null
  index: number | null
  ground: number
}

function itemFor({ kind, partId, nodeType }: LegacyRecord): HardwareManifestItem {
  const entry = PART_CATALOGUE[partId]
  const facts: Record<string, unknown> = { partId }
  if (nodeType === 'PowerAmplifier') facts.stage = 'power'
  if (nodeType === 'DFPlayerOutput') facts.stage = 'player'
  if (kind === 'distance-input') facts.transport = distanceSensorTransport(partId)
  if (kind === 'light-input') facts.transport = lightSensorTransport(partId)
  if (kind === 'digital-sensor-input' && entry?.digitalSensor?.supplyVolts !== undefined) {
    facts.supplyVoltage = entry.digitalSensor.supplyVolts
  }
  if (kind === 'analog-sensor-input' && entry?.analogSensor) facts.supplyVoltage = entry.analogSensor.supplyVolts
  return { kind, facts, pins: [], title: partId } as unknown as HardwareManifestItem
}

describe('manifest-driven Build Diagram facts match the retired per-part tables', () => {
  const records = legacy as LegacyRecord[]

  it('covers every bundled part that was measured', () => {
    const covered = new Set(records.map((record) => record.partId))
    // A level shifter is drawn by its own graphic from its `levelShifter` block, not as a module header.
    const measured = Object.keys(PART_CATALOGUE).filter((partId) => modulePadGeometry(partId) && !PART_CATALOGUE[partId].levelShifter)
    expect(measured.filter((partId) => !covered.has(partId) && !ADDED_AFTER_CAPTURE.has(partId))).toEqual([])
  })

  it.each(records.map((record) => [`${record.partId || '(uncatalogued)'} as ${record.kind}`, record] as const))(
    '%s',
    (_name, record) => {
      const item = itemFor(record)
      const layout = { item, x: 0, y: 0, width: 100, height: 100 }
      expect(peripheralPadCount(item)).toBe(record.count)
      if (!REMODELLED_FRAME.has(record.partId)) {
        expect(Array.from({ length: record.count }, (_, index) => peripheralPadPoint(layout, index))).toEqual(record.points)
        expect(peripheralPadRadius(item)).toBe(record.radius)
      }
      expect(peripheralPowerNet(item)).toBe(CORRECTED_NET[record.partId] ?? record.net)
      expect(peripheralPowerPadIndex(item)).toBe(record.index)
      expect(peripheralGroundPadIndex(item)).toBe(record.ground)
    },
  )
})
