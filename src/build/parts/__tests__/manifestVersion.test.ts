import { afterEach, describe, expect, it } from 'vitest'
import { HCSR04_PART_ID } from '../../../state/peripherals/distanceSensor'
import { BME280_PART_ID } from '../../../state/peripherals/environmentSensor'
import { PART_CATALOGUE, resetRegisteredPartsForTests } from '../partCatalogue'
import { requiredManifestVersion } from '../manifest/manifestVersion'
import { validatePartManifest, type PartManifest } from '../manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../manifest/vocabulary'

afterEach(() => resetRegisteredPartsForTests())

function downloaded(source: string, extra: Partial<PartManifest>): PartManifest {
  const entry = JSON.parse(JSON.stringify(PART_CATALOGUE[source])) as PartManifest
  const copy = { ...entry.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...entry, ...(entry.copy ? { copy } : {}),
    partId: 'test-versioned-part', label: 'Test part', manifestVersion: 1, revision: 1, categories: [],
    verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    ...extra,
  }
}

describe('the manifest format a part needs', () => {
  // Mirrored by `required_manifest_version` in scripts/assets/import-part-assets.py.
  it.each([
    [{ distanceSensor: { interface: 'Trig/Echo', echoVolts: 5 } }, 1],
    [{ distanceSensor: { interface: 'Trig/Echo' } }, 1],
    [{ distanceSensor: { interface: 'Trig/Echo', echoVolts: 3.3 } }, 2],
    [{ distanceSensor: { interface: 'I2C', i2cAddresses: [0x29], defaultI2cAddress: 0x29 } }, 1],
    [{ environmentSensor: { i2cAddresses: [0x76, 0x77], defaultI2cAddress: 0x77, humidityMinPercent: 0, pressureMinHpa: 300 } }, 1],
    [{ environmentSensor: { i2cAddresses: [0x76, 0x77], defaultI2cAddress: 0x76, humidityMinPercent: 0, pressureMinHpa: 300 } }, 2],
    [{ environmentSensor: { i2cAddresses: [0x38], defaultI2cAddress: 0x38, humidityMinPercent: 0 } }, 2],
    [{ environmentSensor: { i2cAddresses: [0x77], defaultI2cAddress: 0x77, pressureMinHpa: 300 } }, 2],
    [{ lightSensor: { i2cAddresses: [0x10], defaultI2cAddress: 0x10 } }, 1],
    [{ motionSensor: { activeLevel: 'high', supplyVolts: 5 } }, 1],
    [{ ledOutput: { form: 'strip', supplyVolts: 12 } }, 1],
    [{ ledOutput: { form: 'strip', supplyVolts: 24 } }, 2],
    [{ ledOutput: { form: 'strip', chipset: 'SK6822', supplyVolts: 5 } }, 1],
    [{ ledOutput: { form: 'strip', chipset: 'APA102', supplyVolts: 5 } }, 3],
    [{ ledOutput: { form: 'strip', chipset: 'HD107HD', supplyVolts: 5 } }, 3],
  ])('%j needs format %i', (manifest, version) => {
    expect(requiredManifestVersion(manifest).version).toBe(version)
  })

  it('is format 1 for every part published or bundled so far', () => {
    for (const entry of Object.values(PART_CATALOGUE)) {
      expect(requiredManifestVersion(entry as unknown as Record<string, unknown>), entry.partId).toEqual({ version: 1, reason: null })
    }
  })
})

describe('a manifest stamped lower than its facts need', () => {
  const lowEcho = () => ({
    partTypes: ['DistanceInput'],
    distanceSensor: { ...PART_CATALOGUE[HCSR04_PART_ID].distanceSensor!, echoVolts: 3.3 },
  })

  it('is refused, so it cannot be published to versions that would misread it', () => {
    const result = validatePartManifest(downloaded(HCSR04_PART_ID, lowEcho()), 'downloaded')
    expect(result.status).toBe('invalid')
    expect(result.status === 'invalid' && result.errors.join('\n')).toContain('needs format 2')
  })

  it('loads once it carries the format', () => {
    expect(validatePartManifest(downloaded(HCSR04_PART_ID, { ...lowEcho(), manifestVersion: 2 }), 'downloaded').status).toBe('ok')
    const moved = { ...PART_CATALOGUE[BME280_PART_ID].environmentSensor!, defaultI2cAddress: 0x76 }
    expect(validatePartManifest(downloaded(BME280_PART_ID, { partTypes: ['EnvironmentInput'], environmentSensor: moved }), 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(downloaded(BME280_PART_ID, { partTypes: ['EnvironmentInput'], environmentSensor: moved, manifestVersion: 2 }), 'downloaded').status).toBe('ok')
  })

  it('is still read at format 1 when its facts need no more', () => {
    expect(validatePartManifest(downloaded(HCSR04_PART_ID, { partTypes: ['DistanceInput'] }), 'downloaded').status).toBe('ok')
  })

  it('waits for a newer app past the format this version reads', () => {
    const result = validatePartManifest(downloaded(HCSR04_PART_ID, { partTypes: ['DistanceInput'], manifestVersion: PART_MANIFEST_VERSION + 1 }), 'downloaded')
    expect(result.status).toBe('needs-newer-app')
  })
})
