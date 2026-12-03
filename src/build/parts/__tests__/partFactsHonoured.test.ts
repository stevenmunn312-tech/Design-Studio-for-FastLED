// Facts a downloaded part carries that must change what the app builds: the
// address it ships strapped to, the level of its Echo line, and its glass size.
import { afterEach, describe, expect, it } from 'vitest'
import { buildHardwareManifest } from '../../hardwareManifest'
import { dividedInputPinKey, receiveDividerSource } from '../../pins/receiveDivider'
import { useGraphStore, type StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY, oledControllerForProps } from '../../../state/nodeLibrary'
import { distanceEchoNeedsDivider, HCSR04_PART_ID } from '../../../state/peripherals/distanceSensor'
import { BME280_PART_ID } from '../../../state/peripherals/environmentSensor'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../partCatalogue'
import { i2cAddressAfterPartChange, i2cAddressForNewPart, partI2cAddressFacts } from '../partI2cAddress'
import type { PartManifest } from '../manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../manifest/vocabulary'

afterEach(() => resetRegisteredPartsForTests())

/** A valid downloaded manifest built from a bundled part, under a new id. */
function fixture(source: string, partId: string, extra: Partial<PartManifest>): PartManifest {
  const entry = JSON.parse(JSON.stringify(PART_CATALOGUE[source])) as PartManifest
  const copy = { ...entry.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...entry,
    ...(entry.copy ? { copy } : {}),
    partId,
    label: `Test ${partId}`,
    manifestVersion: PART_MANIFEST_VERSION,
    revision: 1,
    categories: [],
    verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    ...extra,
  }
}

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

describe('a part that ships on another I2C address', () => {
  const GY = 'test-gy-bme280'
  const register = () => {
    const base = PART_CATALOGUE[BME280_PART_ID].environmentSensor!
    registerParts([fixture(BME280_PART_ID, GY, {
      partTypes: ['EnvironmentInput'],
      environmentSensor: { ...base, defaultI2cAddress: 0x76 },
    })], 'downloaded')
  }

  it('reads the address facts from the block its part type names', () => {
    register()
    expect(partI2cAddressFacts('EnvironmentInput', BME280_PART_ID)).toEqual({ defaultAddress: 0x77, addresses: [0x76, 0x77] })
    expect(partI2cAddressFacts('EnvironmentInput', GY)?.defaultAddress).toBe(0x76)
    expect(partI2cAddressFacts('EnvironmentInput', 'no-such-part')).toBeNull()
    expect(partI2cAddressFacts('MotionInput', 'hc-sr501-pir-sensor')).toBeNull()
  })

  it('starts a new node on the part\'s own address', () => {
    register()
    expect(i2cAddressForNewPart('EnvironmentInput', GY)).toBe('0x76')
    expect(i2cAddressForNewPart('MotionInput', 'hc-sr501-pir-sensor')).toBeUndefined()
  })

  it('moves an untouched address to the new part\'s default, and keeps one set by hand', () => {
    register()
    expect(i2cAddressAfterPartChange('EnvironmentInput', BME280_PART_ID, GY, '0x77')).toBe('0x76')
    // 0x76 on the Adafruit board is a strap the user moved; the GY board can take it too.
    expect(i2cAddressAfterPartChange('EnvironmentInput', GY, BME280_PART_ID, '0x77')).toBeUndefined()
    // No earlier part to compare with: the new part's default is the safe answer.
    expect(i2cAddressAfterPartChange('EnvironmentInput', undefined, GY, '0x77')).toBe('0x76')
  })

  it('applies it when the part is changed on the node', () => {
    register()
    useGraphStore.setState({ nodes: [node('weather', 'EnvironmentInput')], edges: [] })
    expect(useGraphStore.getState().nodes[0].data.properties.i2cAddress).toBe('0x77')
    useGraphStore.getState().updateNodeProperty('weather', 'partId', GY)
    expect(useGraphStore.getState().nodes[0].data.properties).toMatchObject({ partId: GY, i2cAddress: '0x76' })
  })
})

describe('a ranging module whose Echo is already 3.3 V', () => {
  const LOW = 'test-hc-sr04-3v3'
  const register = () => registerParts([fixture(HCSR04_PART_ID, LOW, {
    partTypes: ['DistanceInput'],
    distanceSensor: { ...PART_CATALOGUE[HCSR04_PART_ID].distanceSensor!, echoVolts: 3.3 },
  })], 'downloaded')

  it('gets no divider, in the pin caption or the Build Diagram', () => {
    register()
    expect(distanceEchoNeedsDivider(HCSR04_PART_ID)).toBe(true)
    expect(distanceEchoNeedsDivider(LOW)).toBe(false)
    expect(receiveDividerSource('distance-input', HCSR04_PART_ID, 'pulse')?.propertyKey).toBe('echoPin')
    expect(receiveDividerSource('distance-input', LOW, 'pulse')).toBeNull()
    expect(dividedInputPinKey('DistanceInput', { partId: LOW }, 3.3)).toBeNull()
    const [item] = buildHardwareManifest([node('ranger', 'DistanceInput', { partId: LOW, trigPin: 27, echoPin: 26 })], [], 'esp32:esp32:esp32').primaryItems
    expect(item.facts).toMatchObject({ echoLevel: '3.3 V' })
    expect(item.facts).not.toHaveProperty('receiveDivider')
  })
})

describe('a 128x32 OLED on a 128x64 controller', () => {
  it('is driven at its own glass size', () => {
    const source = 'ssd1306-oled-128x64'
    registerParts([fixture(source, 'test-ssd1306-128x32', {
      partTypes: ['InfoDisplay'],
      display: { ...PART_CATALOGUE[source].display!, resolutionPx: [128, 32] },
    })], 'downloaded')
    expect(oledControllerForProps({ partId: source })).toMatchObject({ id: 'SSD1306', width: 128, height: 64 })
    expect(oledControllerForProps({ partId: 'test-ssd1306-128x32' })).toMatchObject({ id: 'SSD1306', width: 128, height: 32 })
  })
})
