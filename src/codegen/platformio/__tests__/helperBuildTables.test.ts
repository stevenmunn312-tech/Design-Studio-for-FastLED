import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { WIRELESS_UPDATE_MARKER } from '../../peripherals/wirelessUpdateCpp'
import { BUILD_BOARDS, type PlatformioBoard } from '../platformioBoards'
import {
  FASTLED, FASTLED_BUILD_FLAGS, LIBRARY_RULES, LVGL_CONF_FLAG, libraryArchiveUrl,
} from '../platformioLibraries'
import { LVGL_FONT_SIZES, LVGL_INCLUDE, LVGL_WIDGET_MODULES, LV_CONF_TEXT } from '../lvglConfig'
import { ESP32_PLATFORM, OTA_PARTITIONS, platformioProject } from '../platformioProject'

/**
 * An exported PlatformIO project repeats what the helper builds with: the
 * board table, the library pins, the compiler flags and the LVGL
 * configuration. These tests read the helper's source and fail when the two
 * stop agreeing, so a pin bumped or a board added in `backend/` cannot leave
 * the export building something else.
 */
const toolchain = readFileSync('backend/toolchain.py', 'utf8').replace(/\r\n/g, '\n')
const firmware = readFileSync('backend/firmware.py', 'utf8').replace(/\r\n/g, '\n')

/** Module-level `_NAME = "text"` assignments, by name. */
const constants = new Map<string, string>()
for (const match of toolchain.matchAll(/^(_[A-Z0-9_]+) = (?:"([^"\n]*)"|'([^'\n]*)')$/gm)) {
  constants.set(match[1], match[2] ?? match[3])
}
function constant(name: string): string {
  const value = constants.get(name)
  if (value === undefined) throw new Error(`backend/toolchain.py no longer assigns ${name} a plain string`)
  return value
}

function sourceBlock(pattern: RegExp, name: string): string {
  const block = pattern.exec(toolchain)?.[1]
  if (block === undefined) throw new Error(`backend/toolchain.py: ${name} was not found in its expected form`)
  return block
}

/**
 * A Python literal of dicts, lists, double-quoted strings, integers and
 * booleans, as the value JSON gives for it. Anything else in the literal (a
 * name, a call) fails in `JSON.parse`, which is the right outcome: the mirror
 * then needs a person to look at it.
 */
function pythonLiteral(source: string): unknown {
  const withoutComments = source.split('\n').map((line) => {
    let inString = false
    for (let index = 0; index < line.length; index++) {
      if (line[index] === '"') inString = !inString
      else if (line[index] === '#' && !inString) return line.slice(0, index)
    }
    return line
  }).join('\n')
  const json = withoutComments.replace(
    /"[^"\n]*"|,(?=\s*[}\]])|\b(?:True|False)\b|\b\d+(?=\s*:)/g,
    (token) => {
      if (token.startsWith('"')) return token
      if (token === ',') return ''
      if (token === 'True') return 'true'
      if (token === 'False') return 'false'
      return `"${token}"`
    },
  )
  return JSON.parse(json)
}

type PythonDict = Record<string, unknown>

function onlyKeys(value: PythonDict, allowed: string[], where: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key))
  if (unknown.length > 0) {
    throw new Error(`${where} has ${unknown.join(', ')}: decide whether an exported project needs it`)
  }
}

function mapValues<T>(value: unknown, map: (entry: PythonDict, key: string) => T): Record<string, T> {
  return Object.fromEntries(Object.entries(value as Record<string, PythonDict>)
    .map(([key, entry]) => [key, map(entry, key)]))
}

/** A helper board entry as `BUILD_BOARDS` records it. */
function mirrored(fqbn: string, meta: PythonDict): PlatformioBoard {
  // The `arduino_*` keys are arduino-cli menu options and never reach PlatformIO.
  onlyKeys(meta, [
    'platform', 'board', 'usb_cdc', 'build_flags', 'flash_variants', 'psram_memory_type',
    'arduino_board', 'arduino_huge_app', 'arduino_options', 'arduino_ota_scheme', 'flash_size',
  ], fqbn)
  return {
    platform: meta.platform as string,
    board: meta.board as string,
    ...(meta.usb_cdc ? { usbCdc: true } : {}),
    ...(meta.flash_size ? { flashSize: meta.flash_size as string } : {}),
    ...(meta.build_flags ? { buildFlags: meta.build_flags as string[] } : {}),
    ...(meta.flash_variants ? {
      flashVariants: mapValues(meta.flash_variants, (flash, key) => {
        onlyKeys(flash, ['flash_size', 'partitions', 'arduino_options'], `${fqbn} flash ${key}`)
        return { flashSize: flash.flash_size as string, partitions: flash.partitions as string }
      }),
    } : {}),
    ...(meta.psram_memory_type ? {
      psram: mapValues(meta.psram_memory_type, (psram, key) => {
        onlyKeys(psram, [
          'memory_type', 'flash_size', 'partitions', 'flash_mode', 'f_flash', 'arduino_options',
        ], `${fqbn} PSRAM ${key}`)
        return {
          memoryType: psram.memory_type as string,
          flashSize: psram.flash_size as string,
          partitions: psram.partitions as string,
          ...(psram.flash_mode ? { flashMode: psram.flash_mode as string, fFlash: psram.f_flash as string } : {}),
        }
      }),
    } : {}),
  }
}

const SKETCH = '#include <FastLED.h>\nvoid setup() {}\nvoid loop() {}\n'

describe('the board table and the helper', () => {
  const helperBoards = pythonLiteral(
    sourceBlock(/^_PIO_BOARDS: dict\[str, dict\] = (\{\n[\s\S]*?\n\})$/m, '_PIO_BOARDS'),
  ) as Record<string, PythonDict>

  it('lists the helper boards in the helper order', () => {
    expect(Object.keys(helperBoards).length).toBeGreaterThan(50)
    expect(Object.keys(BUILD_BOARDS)).toEqual(Object.keys(helperBoards))
  })

  it.each(Object.keys(helperBoards))('builds %s as the helper does', (fqbn) => {
    expect(BUILD_BOARDS[fqbn]).toEqual(mirrored(fqbn, helperBoards[fqbn]))
  })

  it('builds ESP32 boards on the platform release the helper pins', () => {
    const pinned = sourceBlock(/^_FBUILD_ESP32_PLATFORM = \(\n\s*"([^"\n]+)"\n\)$/m, '_FBUILD_ESP32_PLATFORM')
    expect(ESP32_PLATFORM).toBe(pinned)
    // The flag an ESP32 environment gets beside the platform.
    expect(toolchain).toContain('"-DCORE_DEBUG_LEVEL=0"')
  })

  it('gives a sketch that takes wireless updates two program slots', () => {
    expect(OTA_PARTITIONS).toEqual(JSON.parse(
      sourceBlock(/^_OTA_PARTITIONS = (\{[^}\n]*\})$/m, '_OTA_PARTITIONS'),
    ))
    expect(WIRELESS_UPDATE_MARKER.startsWith(constant('_WIRELESS_MARKER'))).toBe(true)
    const partitions = (code: string, fqbn: string, flashMb?: number) => /partitions = (.*)/.exec(
      platformioProject({ code, fqbn, flashMb, appVersion: '0.0.0' })!.files['platformio.ini'],
    )?.[1]
    const wireless = `${WIRELESS_UPDATE_MARKER}\n${SKETCH}`
    expect(partitions(SKETCH, 'esp32:esp32:esp32')).toBe('huge_app.csv')
    expect(partitions(wireless, 'esp32:esp32:esp32')).toBe('min_spiffs.csv')
    expect(partitions(wireless, 'esp32:esp32:esp32s3', 16)).toBe('default_16MB.csv')
    expect(partitions(wireless, 'esp32:esp32:esp32s3:PSRAM=opi')).toBe('default_16MB.csv')
    expect(partitions(wireless, 'esp32:esp32:adafruit_feather_esp32_v2')).toBe('default_8MB.csv')
    expect(partitions(wireless, 'esp8266:esp8266:d1_mini')).toBeUndefined()
  })

  it('reads the PSRAM menu option of an FQBN as the helper does', () => {
    const menuValues = JSON.parse(
      sourceBlock(/^_FQBN_PSRAM_VALUES = (\{[^}\n]*\})$/m, '_FQBN_PSRAM_VALUES'),
    ) as Record<string, string>
    expect(Object.keys(menuValues).length).toBeGreaterThan(0)
    const psram = BUILD_BOARDS['esp32:esp32:esp32s3'].psram!
    for (const [menuValue, psramId] of Object.entries(menuValues)) {
      const project = platformioProject({
        code: SKETCH, fqbn: `esp32:esp32:esp32s3:PSRAM=${menuValue}`, appVersion: '0.0.0',
      })
      const ini = project?.files['platformio.ini']
      expect(ini).toContain(`board_build.memory_type = ${psram[psramId].memoryType}\n`)
      expect(ini).toContain(`board_build.arduino.memory_type = ${psram[psramId].memoryType}\n`)
    }
  })
})

describe('the library pins and the helper', () => {
  it('pins exactly the tag archives the helper downloads and checks', () => {
    const helperArchives = [...toolchain.matchAll(
      /^ {4}_github_tag_archive\("([^"]+)", (?:(_[A-Z0-9_]+)|f"v\{(_[A-Z0-9_]+)\}")\): "[0-9a-f]{64}",$/gm,
    )].map((match) => `${match[1]}/archive/refs/tags/${match[2] ? constant(match[2]) : `v${constant(match[3])}`}.zip`)
    const entries = sourceBlock(
      /^_PINNED_ARCHIVE_SHA256: dict\[str, str \| None\] = \{\n([\s\S]*?)\n\}$/m, '_PINNED_ARCHIVE_SHA256',
    ).split('\n').length
    // Every entry was understood, so a pin written another way cannot be skipped.
    expect(helperArchives.length).toBe(entries)

    const exported = [FASTLED, ...LIBRARY_RULES.flatMap((rule) => rule.libraries)].map(libraryArchiveUrl)
    expect([...exported].sort()).toEqual([...helperArchives].sort())
  })

  it('decides each library by the include the helper looks for', () => {
    expect(firmware).toContain('"#include <Audio.h>" in ino')
    const helperIncludes = [
      '#include <Audio.h>',
      constant('_BLUETOOTH_A2DP_INCLUDE'),
      `#include <${constant('_HUB75_HEADER')}>`,
      constant('_ZERO_I2S_INCLUDE'),
      constant('_LVGL_INCLUDE_MARKER'),
      constant('_IRREMOTE_INCLUDE'),
      constant('_VL53L0X_INCLUDE'),
      constant('_VL53L1X_INCLUDE'),
      constant('_VL53L4CD_INCLUDE'),
    ]
    expect(toolchain).toContain('_HUB75_INCLUDE = f"#include <{_HUB75_HEADER}>"')
    expect(LIBRARY_RULES.map((rule) => rule.include).sort()).toEqual([...helperIncludes].sort())
    expect(LVGL_INCLUDE).toBe(constant('_LVGL_INCLUDE_MARKER'))
  })

  it('passes the compiler flags the helper passes', () => {
    expect(FASTLED_BUILD_FLAGS).toEqual(constant('_FASTLED_BUILD_FLAGS').split(' '))
    const flags = (include: string) => LIBRARY_RULES.find((rule) => rule.include === include)?.buildFlags
    expect(flags(`#include <${constant('_HUB75_HEADER')}>`)).toEqual([constant('_HUB75_BUILD_FLAG')])
    expect(flags(LVGL_INCLUDE)).toEqual([LVGL_CONF_FLAG])
    expect(firmware).toContain(` ${LVGL_CONF_FLAG}"`)
  })
})

describe('the LVGL configuration and the helper', () => {
  it('is the header text the helper writes', () => {
    const source = sourceBlock(/^_LV_CONF_TEXT = """\\\n([\s\S]*?)"""$/m, '_LV_CONF_TEXT')
    // The one escape a non-raw Python string spends on this text.
    expect(LV_CONF_TEXT).toBe(source.replace(/\\\\/g, '\\'))
  })

  it('offers the font sizes and widget modules the helper offers', () => {
    const [start, stop, step] = sourceBlock(
      /^_LVGL_FONT_SIZES = tuple\(range\((\d+, \d+, \d+)\)\)$/m, '_LVGL_FONT_SIZES',
    ).split(', ').map(Number)
    const sizes: number[] = []
    for (let size = start; size < stop; size += step) sizes.push(size)
    expect(LVGL_FONT_SIZES).toEqual(sizes)

    const modules = Object.fromEntries([...sourceBlock(
      /^_LVGL_WIDGET_MODULES: dict\[str, tuple\[str, \.\.\.\]\] = \{\n([\s\S]*?)\n\}$/m, '_LVGL_WIDGET_MODULES',
    ).matchAll(/^ {4}"([a-z]+)": \(([^)\n]*)\),$/gm)]
      .map((match) => [match[1], [...match[2].matchAll(/"([A-Z_]+)"/g)].map((module) => module[1])]))
    expect(Object.keys(modules).length).toBeGreaterThan(0)
    expect(LVGL_WIDGET_MODULES).toEqual(modules)
  })
})
