/**
 * The PlatformIO environment each board builds with.
 *
 * `BUILD_BOARDS` mirrors `_PIO_BOARDS` in `backend/toolchain.py`, the table the
 * helper writes fbuild's `platformio.ini` from, entry for entry and in the same
 * order: `helperBuildTables.test.ts` reads that file and fails when the
 * two differ. The reasons behind each value (why an N16R8 is DIO flash with
 * octal PSRAM, why the Nano ESP32 needs GPIO numbering) are recorded there,
 * beside the bench traces that found them. The Arduino CLI menu options kept in
 * that table are not copied: an exported project never passes through
 * arduino-cli.
 *
 * fbuild ships its own board manifests, so a few of its ids are not ones
 * PlatformIO knows. `platformioBoard` is the PlatformIO reading of an entry:
 * the id PlatformIO's own board list uses where it differs, the bundled
 * libraries PlatformIO must leave out, and nothing at all for a board that
 * list does not hold.
 */

export interface PlatformioFlashVariant {
  flashSize: string
  partitions: string
}

export interface PlatformioPsramVariant {
  memoryType: string
  flashSize: string
  partitions: string
  flashMode?: string
  fFlash?: string
}

export interface PlatformioBoard {
  platform: string
  board: string
  /** A native USB socket beside a UART bridge: `Serial` reaches one of them. */
  usbCdc?: boolean
  /** Flash on the board's own manifest where it is not 4 MB: picks the two-slot table. */
  flashSize?: string
  buildFlags?: string[]
  /** Libraries its core bundles that PlatformIO must not build: see `IGNORED_CORE_LIBRARIES`. */
  ignoredLibraries?: string[]
  /** Module flash sizes in MB the board is sold in beside its stock manifest's. */
  flashVariants?: Record<number, PlatformioFlashVariant>
  /** By the app's PSRAM option id (`opi`, `qspi`). */
  psram?: Record<string, PlatformioPsramVariant>
}

export const BUILD_BOARDS: Record<string, PlatformioBoard> = {
  'esp32:esp32:esp32s3': { platform: 'espressif32', board: 'esp32-s3-devkitc-1', usbCdc: true,
    flashVariants: {
      16: { flashSize: '16MB', partitions: 'huge_app.csv' },
    },
    psram: {
      opi: { memoryType: 'dio_opi', flashSize: '16MB', partitions: 'default_16MB.csv', flashMode: 'dio', fFlash: '80000000L' },
      qspi: { memoryType: 'qio_qspi', flashSize: '8MB', partitions: 'default_8MB.csv', flashMode: 'qio', fFlash: '80000000L' },
    },
  },
  'esp32:esp32:esp32': { platform: 'espressif32', board: 'esp32dev',
    psram: {
      qspi: { memoryType: 'qio_qspi', flashSize: '4MB', partitions: 'default.csv' },
    },
  },
  'esp32:esp32:esp32doit-devkit-v1': { platform: 'espressif32', board: 'esp32doit-devkit-v1' },
  'esp32:esp32:wt32-eth01': { platform: 'espressif32', board: 'wt32-eth01' },
  'arduino:avr:uno': { platform: 'atmelavr', board: 'uno' },
  'arduino:avr:nano': { platform: 'atmelavr', board: 'nanoatmega328new' },
  'arduino:avr:leonardo': { platform: 'atmelavr', board: 'leonardo' },
  'arduino:avr:mega': { platform: 'atmelavr', board: 'megaatmega2560' },
  'arduino:megaavr:nona4809': { platform: 'atmelmegaavr', board: 'nano_every' },
  'esp32:esp32:esp32s2': { platform: 'espressif32', board: 'esp32-s2-saola-1', usbCdc: true },
  'esp32:esp32:esp32c3': { platform: 'espressif32', board: 'esp32-c3-devkitm-1', usbCdc: true },
  'esp32:esp32:esp32c6': { platform: 'espressif32', board: 'esp32-c6-devkitc-1' },
  'esp32:esp32:nano_nora': { platform: 'espressif32', board: 'arduino_nano_esp32', flashSize: '16MB', buildFlags: ['-DBOARD_USES_HW_GPIO_NUMBERS'] },
  'esp32:esp32:esp32h2': { platform: 'espressif32', board: 'esp32-h2-devkitm-1' },
  'esp8266:esp8266:nodemcuv2': { platform: 'espressif8266', board: 'nodemcuv2' },
  'esp8266:esp8266:d1_mini': { platform: 'espressif8266', board: 'd1_mini' },
  'teensy:avr:teensy41': { platform: 'teensy', board: 'teensy41' },
  'teensy:avr:teensy40': { platform: 'teensy', board: 'teensy40' },
  'teensy:avr:teensyMM': { platform: 'teensy', board: 'teensymm' },
  'teensy:avr:teensy36': { platform: 'teensy', board: 'teensy36' },
  'teensy:avr:teensy35': { platform: 'teensy', board: 'teensy35' },
  'teensy:avr:teensy31': { platform: 'teensy', board: 'teensy31' },
  'teensy:avr:teensy30': { platform: 'teensy', board: 'teensy30' },
  'teensy:avr:teensyLC': { platform: 'teensy', board: 'teensyLC' },
  'rp2040:rp2040:rpipico': { platform: 'raspberrypi', board: 'rpipico' },
  'rp2040:rp2040:rpipico2': { platform: 'raspberrypi', board: 'rpipico2' },
  'rp2040:rp2040:adafruit_kb2040': { platform: 'raspberrypi', board: 'adafruit_kb2040' },
  'arduino:samd:nano_33_iot': { platform: 'atmelsam', board: 'nano_33_iot' },
  'arduino:samd:arduino_zero_native': { platform: 'atmelsam', board: 'zeroUSB' },
  'adafruit:samd:adafruit_feather_m0': { platform: 'atmelsam', board: 'adafruit_feather_m0' },
  'adafruit:samd:adafruit_feather_m0_express': { platform: 'atmelsam', board: 'adafruit_feather_m0_express' },
  'adafruit:samd:adafruit_qtpy_m0': { platform: 'atmelsam', board: 'adafruit_qtpy_m0' },
  'adafruit:samd:adafruit_feather_m4': { platform: 'atmelsam', board: 'adafruit_feather_m4' },
  'adafruit:samd:adafruit_grandcentral_m4': { platform: 'atmelsam', board: 'adafruit_grandcentral_m4' },
  'adafruit:samd:adafruit_matrixportal_m4': { platform: 'atmelsam', board: 'adafruit_matrixportal_m4' },
  'STMicroelectronics:stm32:bluepill_f103c8': { platform: 'ststm32', board: 'bluepill_f103c8' },
  'STMicroelectronics:stm32:blackpill_f411ce': { platform: 'ststm32', board: 'blackpill_f411ce' },
  'STMicroelectronics:stm32:nucleo_f429zi': { platform: 'ststm32', board: 'nucleo_f429zi' },
  'STMicroelectronics:stm32:nucleo_f439zi': { platform: 'ststm32', board: 'nucleo_f439zi' },
  'arduino:renesas_uno:unor4wifi': { platform: 'renesas-ra', board: 'uno_r4_wifi' },
  'esp32:esp32:XIAO_ESP32C3': { platform: 'espressif32', board: 'seeed_xiao_esp32c3' },
  'esp32:esp32:XIAO_ESP32C6': { platform: 'espressif32', board: 'seeed_xiao_esp32c6' },
  'esp32:esp32:adafruit_feather_esp32_v2': { platform: 'espressif32', board: 'adafruit_feather_esp32_v2', flashSize: '8MB' },
  'esp32:esp32:adafruit_feather_esp32s2': { platform: 'espressif32', board: 'adafruit_feather_esp32s2' },
  'esp32:esp32:adafruit_feather_esp32s3': { platform: 'espressif32', board: 'adafruit_feather_esp32s3' },
  'esp32:esp32:adafruit_qtpy_esp32s2': { platform: 'espressif32', board: 'adafruit_qtpy_esp32s2' },
  'esp32:esp32:lolin_c3_mini': { platform: 'espressif32', board: 'lolin_c3_mini' },
  'esp32:esp32:lolin_s2_mini': { platform: 'espressif32', board: 'lolin_s2_mini' },
  'esp32:esp32:lolin_s3': { platform: 'espressif32', board: 'lolin_s3', flashSize: '16MB' },
  'esp8266:esp8266:d1': { platform: 'espressif8266', board: 'd1' },
  'esp8266:esp8266:huzzah': { platform: 'espressif8266', board: 'huzzah' },
  'rp2040:rp2040:rpipico2w': { platform: 'raspberrypi', board: 'rpipico2w' },
  'arduino:avr:micro': { platform: 'atmelavr', board: 'micro' },
  'adafruit:nrf52:pca10056': { platform: 'nordicnrf52', board: 'nrf52840_dk' },
  'adafruit:nrf52:feather52840': { platform: 'nordicnrf52', board: 'adafruit_feather_nrf52840' },
  'rp2040:rp2040:rpipicow': { platform: 'raspberrypi', board: 'rpipicow' },
  'Seeeduino:nrf52:xiaonRF52840': { platform: 'nordicnrf52', board: 'xiaoble_adafruit' },
  'SparkFun:avr:promicro': { platform: 'atmelavr', board: 'sparkfun_promicro16' },
}

/**
 * Board ids as PlatformIO's own board list spells them, where fbuild's manifest
 * uses another spelling. Each was read from `pio boards` (PlatformIO Core 6.2.0,
 * 2026-12-28), which lists the id under the same platform with the Arduino
 * framework.
 *
 * The nRF52840 DK is the one entry that names a different board definition, not
 * a different spelling: PlatformIO's plain `nrf52840_dk` builds with Nordic's
 * Arduino core, and the app's board is the Adafruit core's.
 */
const PLATFORMIO_BOARD_IDS: Record<string, string> = {
  'teensy:avr:teensyLC': 'teensylc',
  'adafruit:samd:adafruit_qtpy_m0': 'adafruit_qt_py_m0',
  'adafruit:samd:adafruit_matrixportal_m4': 'adafruit_matrix_portal_m4',
  'adafruit:nrf52:pca10056': 'nrf52840_dk_adafruit',
}

/**
 * Boards fbuild builds from a manifest of its own that PlatformIO's board list
 * has no entry for. The Pico family is here because PlatformIO's `raspberrypi`
 * platform carries only the Mbed core's `pico`; the Earle Philhower core these
 * boards use comes from a community platform that is not pinned or built here.
 */
const NOT_ON_PLATFORMIO = new Set([
  'rp2040:rp2040:rpipico',
  'rp2040:rp2040:rpipico2',
  'rp2040:rp2040:rpipicow',
  'rp2040:rp2040:rpipico2w',
  'rp2040:rp2040:adafruit_kb2040',
  'Seeeduino:nrf52:xiaonRF52840',
])

/**
 * The release of each PlatformIO platform an exported project names: the one a
 * project of that platform was built with. A platform holds the Arduino core
 * and the compiler, and a newer one can outrun the pinned FastLED. `ststm32`
 * 20 ships STM32 core 3, which declares an `enableTimerClock` that FastLED
 * 3.10.10 collides with, so STM32 boards stay on 19.7.1 and core 2.12.0, the
 * core the app's own Arduino CLI builds were run with. Every other release was
 * the newest on 2026-12-29. Raise one only with a build of its project.
 *
 * ESP32 is pinned by URL (`ESP32_PLATFORM`): its platform is not in
 * PlatformIO's registry.
 */
export const PLATFORM_RELEASES: Record<string, string> = {
  atmelavr: '5.3.0',
  atmelmegaavr: '1.10.0',
  atmelsam: '9.1.0',
  espressif8266: '4.2.1',
  nordicnrf52: '11.1.0',
  'renesas-ra': '1.9.0',
  ststm32: '19.7.1',
  teensy: '6.1.0',
}

/**
 * Libraries a core bundles that PlatformIO must be told not to build
 * (`lib_ignore`), by the start of the FQBN.
 *
 * PlatformIO's dependency finder follows every `#include` it reads, whatever
 * `#if` surrounds it, and builds the library that owns the header. Arduino CLI
 * runs the preprocessor first, so the helper's builds never meet these. Each
 * entry stopped a build of an exported project:
 *
 * - The Adafruit SAMD core names `Adafruit_TinyUSB.h` inside
 *   `#ifdef USE_TINYUSB` in its SPI, Wire and Zero DMA sources. A build uses
 *   the core's own USB stack unless it defines that name, and the TinyUSB
 *   library then stops the compile with `#error TinyUSB is not selected`.
 * - FastLED names `I2S.h` for the boards whose Arduino I2S library it can use,
 *   which no SAMD or Renesas board is. The Adafruit SAMD core's `I2S` library
 *   is written for SAMD21 registers and does not compile for a SAMD51. The
 *   Renesas core's includes `r_i2s_api.h`, which that core does not ship;
 *   FastLED's own PlatformIO builds ignore it too (`ci/boards.py`).
 */
const IGNORED_CORE_LIBRARIES: Record<string, string[]> = {
  'adafruit:samd:': ['Adafruit TinyUSB Library', 'I2S'],
  'arduino:renesas_uno:': ['I2S'],
}

/** `esp32:esp32:esp32s3:PSRAM=opi` is the board `esp32:esp32:esp32s3`. */
export function baseFqbn(fqbn: string): string {
  return fqbn.split(':').slice(0, 3).join(':')
}

/** The board as PlatformIO builds it, or undefined when it has no PlatformIO board. */
export function platformioBoard(fqbn: string): PlatformioBoard | undefined {
  const base = baseFqbn(fqbn)
  const board = BUILD_BOARDS[base]
  if (!board || NOT_ON_PLATFORMIO.has(base)) return undefined
  const core = Object.keys(IGNORED_CORE_LIBRARIES).find((prefix) => base.startsWith(prefix))
  return {
    ...board,
    board: PLATFORMIO_BOARD_IDS[base] ?? board.board,
    ...(core ? { ignoredLibraries: IGNORED_CORE_LIBRARIES[core] } : {}),
  }
}
