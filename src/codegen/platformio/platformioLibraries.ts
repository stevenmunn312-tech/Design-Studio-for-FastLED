import { IR_REMOTE_INCLUDE, IR_REMOTE_VERSION } from '../peripherals/irRemoteCpp'
import { VL53L0X_VERSION, VL53L1X_VERSION, VL53L4CD_VERSION } from '../peripherals/distanceSensorCpp'
import { BLUETOOTH_A2DP_INCLUDE } from '../player/bluetoothSinkCpp'
import { LVGL_INCLUDE } from './lvglConfig'

/**
 * The libraries a generated sketch is written against, at the releases the
 * app's own builds use.
 *
 * Every pin here repeats one in `backend/toolchain.py`, where the helper
 * fetches the same tag for fbuild and Arduino CLI and checks the archive's
 * SHA-256 (`_PINNED_ARCHIVE_SHA256`). `helperBuildTables.test.ts`
 * reads that file and fails when a repository, a tag or a flag differs. The
 * codegen reads driver tables, start-up sequences and API names from these
 * exact releases, so an exported project must not float to a newer one.
 */
export interface PinnedLibrary {
  name: string
  /** The GitHub repository the tag belongs to, without `.git`. */
  repository: string
  tag: string
}

export interface LibraryRule {
  /** The line a generated sketch includes the library with. */
  include: string
  libraries: PinnedLibrary[]
  /** Compiler flags the helper passes when the library is in the build. */
  buildFlags?: string[]
}

export const FASTLED: PinnedLibrary = {
  name: 'FastLED', repository: 'https://github.com/FastLED/FastLED', tag: '3.10.10',
}

/** Passed to the sketch and to FastLED's own translation units by every build. */
export const FASTLED_BUILD_FLAGS: readonly string[] = ['-DFASTLED_DISABLE_DBG=1']

/** Makes each separately compiled LVGL file read the project's `lv_conf.h`. */
export const LVGL_CONF_FLAG = '-DLV_CONF_INCLUDE_SIMPLE'

export const LIBRARY_RULES: readonly LibraryRule[] = [
  {
    include: '#include <Audio.h>',
    libraries: [{ name: 'ESP32-audioI2S', repository: 'https://github.com/schreibfaul1/ESP32-audioI2S', tag: '3.0.12' }],
  },
  {
    include: BLUETOOTH_A2DP_INCLUDE,
    libraries: [
      { name: 'ESP32-A2DP', repository: 'https://github.com/pschatzmann/ESP32-A2DP', tag: 'v1.8.9' },
      { name: 'arduino-audio-tools', repository: 'https://github.com/pschatzmann/arduino-audio-tools', tag: 'v1.2.6' },
    ],
  },
  {
    include: '#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>',
    libraries: [{
      name: 'ESP32-HUB75-MatrixPanel-DMA',
      repository: 'https://github.com/mrcodetastic/ESP32-HUB75-MatrixPanel-DMA',
      tag: '3.0.14',
    }],
    // Built without Adafruit GFX, which no generated sketch calls.
    buildFlags: ['-DNO_GFX=1'],
  },
  {
    include: '#include <Adafruit_ZeroI2S.h>',
    // Zero DMA first. Zero I2S names it in `depends`, and PlatformIO fetches a
    // dependency that is not installed yet from its registry at the newest
    // release. Already installed from the pinned tag, it is left alone.
    libraries: [
      { name: 'Adafruit Zero DMA', repository: 'https://github.com/adafruit/Adafruit_ZeroDMA', tag: '1.1.4' },
      { name: 'Adafruit Zero I2S', repository: 'https://github.com/adafruit/Adafruit_ZeroI2S', tag: '1.2.4' },
    ],
  },
  {
    include: LVGL_INCLUDE,
    libraries: [{ name: 'LVGL', repository: 'https://github.com/lvgl/lvgl', tag: 'v9.5.0' }],
    buildFlags: [LVGL_CONF_FLAG],
  },
  {
    include: IR_REMOTE_INCLUDE,
    libraries: [{
      name: 'Arduino-IRremote',
      repository: 'https://github.com/Arduino-IRremote/Arduino-IRremote',
      tag: `v${IR_REMOTE_VERSION}`,
    }],
  },
  {
    include: '#include <VL53L0X.h>',
    libraries: [{ name: 'VL53L0X', repository: 'https://github.com/pololu/vl53l0x-arduino', tag: VL53L0X_VERSION }],
  },
  {
    include: '#include <VL53L1X.h>',
    libraries: [{ name: 'VL53L1X', repository: 'https://github.com/pololu/vl53l1x-arduino', tag: VL53L1X_VERSION }],
  },
  {
    include: '#include <VL53L4CD.h>',
    libraries: [{ name: 'VL53L4CD', repository: 'https://github.com/pololu/vl53l4cd-arduino', tag: VL53L4CD_VERSION }],
  },
]

/** The archive GitHub serves for the pinned tag: the bytes the helper vendors. */
export function libraryArchiveUrl(library: PinnedLibrary): string {
  return `${library.repository}/archive/refs/tags/${library.tag}.zip`
}

export interface SketchLibraries {
  /** FastLED first, then each library the sketch includes, in table order. */
  libraries: PinnedLibrary[]
  buildFlags: string[]
}

/**
 * What a sketch needs beside the board's core, decided the way the helper
 * decides it: by the include line the generator writes.
 */
export function sketchLibraries(code: string): SketchLibraries {
  const used = LIBRARY_RULES.filter((rule) => code.includes(rule.include))
  return {
    libraries: [FASTLED, ...used.flatMap((rule) => rule.libraries)],
    buildFlags: used.flatMap((rule) => rule.buildFlags ?? []),
  }
}
