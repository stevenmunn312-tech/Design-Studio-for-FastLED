import { describe, expect, it } from 'vitest'
import { BOARD_PROFILES } from '../boards/boardProfiles'
import { ensureBuildProfile, normalizeBuildProfile, targetFamilyFromFqbn, type BuildTargetFamily } from '../buildProfile'

describe('buildProfile', () => {
  it('recognizes ESP32 variants in generic and vendor-specific FQBNs', () => {
    expect(targetFamilyFromFqbn('esp32:esp32:esp32s3')).toBe('esp32-s3')
    expect(targetFamilyFromFqbn('esp32:esp32:lolin_s2_mini')).toBe('esp32-s2')
    expect(targetFamilyFromFqbn('esp32:esp32:lolin_c3_mini')).toBe('esp32-c3')
    expect(targetFamilyFromFqbn('esp32:esp32:esp32')).toBe('esp32')
    // Named after its u-blox module rather than the chip.
    expect(targetFamilyFromFqbn('esp32:esp32:nano_nora')).toBe('esp32-s3')
  })

  it('maps every esp32-core board in the catalogue to its own chip', () => {
    const chips: Record<string, BuildTargetFamily> = {
      esp32: 'esp32',
      'esp32doit-devkit-v1': 'esp32',
      esp32wrover: 'esp32',
      'nodemcu-32s': 'esp32',
      'wt32-eth01': 'esp32',
      adafruit_feather_esp32_v2: 'esp32',
      esp32s2: 'esp32-s2',
      lolin_s2_mini: 'esp32-s2',
      adafruit_feather_esp32s2: 'esp32-s2',
      adafruit_qtpy_esp32s2: 'esp32-s2',
      esp32s3: 'esp32-s3',
      lolin_s3: 'esp32-s3',
      nano_nora: 'esp32-s3',
      adafruit_feather_esp32s3: 'esp32-s3',
      esp32c3: 'esp32-c3',
      lolin_c3_mini: 'esp32-c3',
      XIAO_ESP32C3: 'esp32-c3',
      esp32c6: 'esp32-c6',
      XIAO_ESP32C6: 'esp32-c6',
      esp32h2: 'esp32-h2',
    }
    const fqbns = new Set(BOARD_PROFILES.flatMap((profile) => profile.compatibleFqbns)
      .filter((fqbn) => fqbn.startsWith('esp32:')))
    expect(fqbns.size).toBeGreaterThan(0)
    for (const fqbn of fqbns) expect([fqbn, targetFamilyFromFqbn(fqbn)]).toEqual([fqbn, chips[fqbn.split(':')[2]]])
  })

  it.each<[string, BuildTargetFamily]>([
    ['um_tinys2', 'esp32-s2'],
    ['um_feathers2', 'esp32-s2'],
    ['um_tinys3', 'esp32-s3'],
    ['um_pros3', 'esp32-s3'],
    ['m5stack_atoms3', 'esp32-s3'],
    ['heltec_wifi_lora_32_V3', 'esp32-s3'],
    ['um_tinyc6', 'esp32-c6'],
    ['codecell', 'esp32-c3'],
  ])('reads the chip of %s, whose id has no chip tag', (board, family) => {
    expect(targetFamilyFromFqbn(`esp32:esp32:${board}`)).toBe(family)
  })

  it.each<[string, BuildTargetFamily]>([
    ['esp32:esp32:um_tinys3:PSRAM=opi', 'esp32-s3'],
    ['esp32:esp32:um_tinyc6:CDCOnBoot=cdc,UploadSpeed=115200', 'esp32-c6'],
    ['esp32:esp32:codecell:CPUFreq=80', 'esp32-c3'],
    ['esp32:esp32:esp32:PSRAM=enabled', 'esp32'],
  ])('reads the board id of %s, not its options', (fqbn, family) => {
    expect(targetFamilyFromFqbn(fqbn)).toBe(family)
  })

  it('keeps a valid export mode when normalizing build profile data', () => {
    expect(normalizeBuildProfile({
      version: 1,
      exportMode: 'current-view',
    })?.exportMode).toBe('current-view')
  })

  it('defaults back to complete-build semantics when export mode is missing or invalid', () => {
    expect(normalizeBuildProfile({
      version: 1,
      exportMode: 'not-real',
    })?.exportMode).toBeUndefined()
    expect(ensureBuildProfile(undefined).exportMode).toBeUndefined()
  })

  it('keeps signal-conditioning choices and drops malformed values', () => {
    const profile = normalizeBuildProfile({
      version: 1,
      signalConditioning: { output: true, pending: false, bad: 'yes' },
    })
    expect(profile?.signalConditioning).toEqual({ output: true, pending: false })
  })

  it('drops the retired owned-parts record: the Power Supply node holds the supply now', () => {
    const profile = normalizeBuildProfile({
      version: 1,
      ownedParts: { supplies: { a: { id: 'a', voltage: 5, continuousCurrentMa: 10000 } } },
    })
    expect(profile).not.toHaveProperty('ownedParts')
  })
})
