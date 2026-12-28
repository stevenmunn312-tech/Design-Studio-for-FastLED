import { describe, expect, it } from 'vitest'
import { sketchFileBlock } from '../../sketchBundle'
import { BUILD_BOARDS, platformioBoard } from '../platformioBoards'
import { lvConfForSketch } from '../lvglConfig'
import { sketchLibraries } from '../platformioLibraries'
import {
  ESP32_PLATFORM, platformioExportBlocker, platformioProject, platformioProjectName,
  type PlatformioProjectRequest,
} from '../platformioProject'

const SKETCH = [
  '#include <FastLED.h>',
  'void setup() {',
  '  Serial.begin(115200);',
  '}',
  'void loop() {}',
  '',
].join('\n')

const FASTLED_URL = 'https://github.com/FastLED/FastLED/archive/refs/tags/3.10.10.zip'

function project(request: Partial<PlatformioProjectRequest> & { fqbn: string }) {
  const built = platformioProject({ code: SKETCH, appVersion: '1.2.0', ...request })
  if (!built) throw new Error(`no project for ${request.fqbn}`)
  return built
}

/** The lines of the one environment in `platformio.ini`, without its comments. */
function iniLines(request: Partial<PlatformioProjectRequest> & { fqbn: string }): string[] {
  return project(request).files['platformio.ini'].split('\n').filter((line) => line !== '' && !line.startsWith(';'))
}

/** The indented values under a multi-line `platformio.ini` option. */
function listOption(lines: string[], option: string): string[] {
  const start = lines.indexOf(`${option} =`)
  expect(start, option).toBeGreaterThanOrEqual(0)
  const values: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('    ')) break
    values.push(line.trim())
  }
  return values
}

describe('platformioProject', () => {
  it('writes one environment for an ESP32-S3 with the pinned platform and FastLED', () => {
    expect(iniLines({ fqbn: 'esp32:esp32:esp32s3' })).toEqual([
      '[env:esp32-s3-devkitc-1]',
      `platform = ${ESP32_PLATFORM}`,
      'board = esp32-s3-devkitc-1',
      'framework = arduino',
      'build_flags =',
      '    -DFASTLED_DISABLE_DBG=1',
      '    -DCORE_DEBUG_LEVEL=0',
      'board_build.partitions = huge_app.csv',
      'monitor_speed = 115200',
      'lib_deps =',
      `    ${FASTLED_URL}`,
    ])
  })

  it('lays the project out as PlatformIO expects', () => {
    const built = project({ fqbn: 'esp32:esp32:esp32s3', projectName: 'Stage Wall' })
    expect(built.name).toBe('stage-wall-platformio')
    expect(Object.keys(built.files)).toEqual(['platformio.ini', 'README.md', '.gitignore', 'src/main.ino'])
    expect(built.files['src/main.ino']).toBe(SKETCH)
    expect(built.files['.gitignore']).toBe('.pio/\n')
    expect(built.files['platformio.ini'].startsWith('; Stage Wall\n; Exported from Design Studio for FastLED 1.2.0.'))
      .toBe(true)
  })

  it('describes an octal PSRAM module as the helper does', () => {
    const lines = iniLines({ fqbn: 'esp32:esp32:esp32s3:PSRAM=opi', flashMb: 16 })
    expect(listOption(lines, 'build_flags')).toEqual([
      '-DFASTLED_DISABLE_DBG=1', '-DCORE_DEBUG_LEVEL=0', '-DBOARD_HAS_PSRAM',
    ])
    expect(lines).toEqual(expect.arrayContaining([
      'board_upload.flash_size = 16MB',
      'board_build.flash_mode = dio',
      'board_build.f_flash = 80000000L',
      'board_build.partitions = default_16MB.csv',
    ]))
    // The PSRAM variant fixes its own flash size and table.
    expect(lines).not.toContain('board_build.partitions = huge_app.csv')
  })

  it('names the PSRAM bus under the key PlatformIO reads and the key fbuild reads', () => {
    // PlatformIO's ESP32 core script takes the SDK folder from the nested key
    // and falls back to `dio_qspi` without it; fbuild knows only the plain one.
    for (const [option, bus] of [['PSRAM=opi', 'dio_opi'], ['PSRAM=enabled', 'qio_qspi']]) {
      const lines = iniLines({ fqbn: `esp32:esp32:esp32s3:${option}` })
      expect(lines.filter((line) => line.includes('memory_type'))).toEqual([
        `board_build.arduino.memory_type = ${bus}`,
        `board_build.memory_type = ${bus}`,
      ])
    }
  })

  it('reads the quad PSRAM menu option', () => {
    const lines = iniLines({ fqbn: 'esp32:esp32:esp32s3:PSRAM=enabled' })
    expect(lines).toEqual(expect.arrayContaining([
      'board_build.memory_type = qio_qspi',
      'board_upload.flash_size = 8MB',
      'board_build.flash_mode = qio',
      'board_build.partitions = default_8MB.csv',
    ]))
  })

  it('leaves out the flash mode where the board states none', () => {
    const lines = iniLines({ fqbn: 'esp32:esp32:esp32:PSRAM=enabled' })
    expect(lines).toContain('board_build.memory_type = qio_qspi')
    expect(lines.some((line) => line.startsWith('board_build.flash_mode'))).toBe(false)
    expect(lines.some((line) => line.startsWith('board_build.f_flash'))).toBe(false)
  })

  it('ignores a PSRAM option the board does not declare', () => {
    const lines = iniLines({ fqbn: 'esp32:esp32:esp32:PSRAM=opi' })
    expect(lines.some((line) => line.includes('memory_type'))).toBe(false)
    expect(listOption(lines, 'build_flags')).not.toContain('-DBOARD_HAS_PSRAM')
    expect(lines).toContain('board_build.partitions = huge_app.csv')
  })

  it('sizes the flash only where the board declares that module', () => {
    const declared = iniLines({ fqbn: 'esp32:esp32:esp32s3', flashMb: 16 })
    expect(declared).toEqual(expect.arrayContaining([
      'board_upload.flash_size = 16MB', 'board_build.partitions = huge_app.csv',
    ]))
    const undeclared = iniLines({ fqbn: 'esp32:esp32:esp32s3', flashMb: 32 })
    expect(undeclared.some((line) => line.startsWith('board_upload.flash_size'))).toBe(false)
    expect(undeclared).toContain('board_build.partitions = huge_app.csv')
  })

  it('routes Serial to native USB only on a board with both sockets', () => {
    const cdc = '-DARDUINO_USB_CDC_ON_BOOT=1'
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:esp32s3', usbCdcOnBoot: true }), 'build_flags')).toContain(cdc)
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:esp32s3', usbCdcOnBoot: false }), 'build_flags'))
      .not.toContain(cdc)
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:esp32', usbCdcOnBoot: true }), 'build_flags')).not.toContain(cdc)
    // Beside a PSRAM variant, as the helper writes the pair.
    expect(listOption(
      iniLines({ fqbn: 'esp32:esp32:esp32s3:PSRAM=opi', usbCdcOnBoot: true }), 'build_flags',
    )).toEqual(['-DFASTLED_DISABLE_DBG=1', '-DCORE_DEBUG_LEVEL=0', '-DBOARD_HAS_PSRAM', cdc])
  })

  it('keeps a board manifest flag in front of the shared ones', () => {
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:nano_nora' }), 'build_flags')).toEqual([
      '-DBOARD_USES_HW_GPIO_NUMBERS', '-DFASTLED_DISABLE_DBG=1', '-DCORE_DEBUG_LEVEL=0',
    ])
  })

  it('writes a board outside ESP32 with its registry platform at a release and no ESP32 settings', () => {
    expect(iniLines({ fqbn: 'arduino:avr:uno' })).toEqual([
      '[env:uno]',
      'platform = atmelavr@5.3.0',
      'board = uno',
      'framework = arduino',
      'build_flags =',
      '    -DFASTLED_DISABLE_DBG=1',
      'monitor_speed = 115200',
      'lib_deps =',
      `    ${FASTLED_URL}`,
    ])
  })

  it('leaves the monitor speed out of a sketch that opens no serial port', () => {
    const lines = iniLines({ fqbn: 'arduino:avr:uno', code: '#include <FastLED.h>\nvoid setup() {}\nvoid loop() {}\n' })
    expect(lines.some((line) => line.startsWith('monitor_speed'))).toBe(false)
  })

  it.each([
    ['teensy:avr:teensyLC', 'teensylc'],
    ['adafruit:samd:adafruit_qtpy_m0', 'adafruit_qt_py_m0'],
    ['adafruit:samd:adafruit_matrixportal_m4', 'adafruit_matrix_portal_m4'],
    ['adafruit:nrf52:pca10056', 'nrf52840_dk_adafruit'],
  ])('names %s by its PlatformIO board id, %s', (fqbn, id) => {
    const lines = iniLines({ fqbn })
    expect(lines).toContain(`[env:${id}]`)
    expect(lines).toContain(`board = ${id}`)
  })

  it.each([
    'rp2040:rp2040:rpipico', 'rp2040:rp2040:rpipico2', 'rp2040:rp2040:rpipicow',
    'rp2040:rp2040:rpipico2w', 'rp2040:rp2040:adafruit_kb2040', 'Seeeduino:nrf52:xiaonRF52840',
  ])('has no project for %s, which PlatformIO has no board for', (fqbn) => {
    expect(platformioBoard(fqbn)).toBeUndefined()
    expect(platformioProject({ code: SKETCH, fqbn, appVersion: '1.2.0' })).toBeNull()
  })

  it('has no project for a board the helper has no build entry for', () => {
    expect(platformioProject({ code: SKETCH, fqbn: 'esp32:esp32:nodemcu-32s', appVersion: '1.2.0' })).toBeNull()
    expect(platformioProject({ code: SKETCH, fqbn: '', appVersion: '1.2.0' })).toBeNull()
  })

  it('offers every other board with an environment of its own id', () => {
    const fqbns = Object.keys(BUILD_BOARDS).filter((fqbn) => platformioBoard(fqbn))
    expect(fqbns.length).toBeGreaterThan(40)
    for (const fqbn of fqbns) {
      const board = platformioBoard(fqbn)!
      const lines = iniLines({ fqbn })
      expect(lines[0], fqbn).toBe(`[env:${board.board}]`)
      // Every platform at a release: a newer one can outrun the pinned FastLED.
      expect(lines[1], fqbn).toMatch(
        board.platform === 'espressif32' ? /^platform = https:\/\/\S+\.zip$/ : /^platform = [a-z0-9-]+@\d+\.\d+\.\d+$/,
      )
      // An environment name PlatformIO accepts: letters, digits, `_` and `-`.
      expect(board.board, fqbn).toMatch(/^[A-Za-z0-9_-]+$/)
    }
  })

  it('puts the pattern headers of a show beside the sketch', () => {
    const code = [
      '#include <FastLED.h>',
      sketchFileBlock('pattern_0.h', 'void render_p0(uint32_t ms) {}'),
      sketchFileBlock('pattern_1.h', 'void render_p1(uint32_t ms) {}'),
      'void setup() {}', 'void loop() {}', '',
    ].join('\n')
    const built = project({ fqbn: 'esp32:esp32:esp32s3', code })
    expect(Object.keys(built.files)).toEqual([
      'platformio.ini', 'README.md', '.gitignore', 'src/main.ino', 'src/pattern_0.h', 'src/pattern_1.h',
    ])
    expect(built.files['src/main.ino']).toBe([
      '#include <FastLED.h>', '#include "pattern_0.h"', '#include "pattern_1.h"',
      'void setup() {}', 'void loop() {}', '',
    ].join('\n'))
    expect(built.files['src/pattern_1.h']).toBe('void render_p1(uint32_t ms) {}\n')
    expect(built.files['README.md'])
      .toContain('- `src/pattern_0.h` to `src/pattern_1.h`: one header for each pattern of the show.')
  })

  it('finds a library a show includes from a pattern header', () => {
    const code = [
      '#include <FastLED.h>', sketchFileBlock('pattern_0.h', '#include <VL53L1X.h>'), 'void setup() {}', 'void loop() {}',
    ].join('\n')
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:esp32s3', code }), 'lib_deps')).toEqual([
      FASTLED_URL, 'https://github.com/pololu/vl53l1x-arduino/archive/refs/tags/1.3.1.zip',
    ])
  })

  it('adds no source to link Serial on an Adafruit nRF52 core', () => {
    // The helper writes `fls_core_serial.cpp` for Arduino CLI. PlatformIO links
    // that library through FastLED and the core's SPI library without it.
    const built = project({ fqbn: 'adafruit:nrf52:feather52840' })
    expect(Object.keys(built.files)).toEqual(['platformio.ini', 'README.md', '.gitignore', 'src/main.ino'])
  })

  it('names the bundled libraries an Adafruit SAMD build stops on', () => {
    for (const fqbn of ['adafruit:samd:adafruit_feather_m4', 'adafruit:samd:adafruit_feather_m0']) {
      const built = project({ fqbn })
      const lines = built.files['platformio.ini'].split('\n')
      expect(listOption(lines, 'lib_ignore'), fqbn).toEqual(['Adafruit TinyUSB Library', 'I2S'])
      expect(built.files['README.md'], fqbn).toContain('`lib_ignore` names libraries')
    }
  })

  it('names the I2S library a Renesas build stops on', () => {
    const lines = project({ fqbn: 'arduino:renesas_uno:unor4wifi' }).files['platformio.ini'].split('\n')
    expect(listOption(lines, 'lib_ignore')).toEqual(['I2S'])
  })

  it('ignores no library on a core that builds without it', () => {
    // The Adafruit nRF52 core needs the TinyUSB library its SAMD core must leave out.
    for (const fqbn of ['adafruit:nrf52:feather52840', 'arduino:samd:nano_33_iot', 'arduino:avr:uno', 'esp32:esp32:esp32s3']) {
      const built = project({ fqbn })
      expect(built.files['platformio.ini'], fqbn).not.toContain('lib_ignore')
      expect(built.files['README.md'], fqbn).not.toContain('lib_ignore')
    }
  })
})

describe('the libraries of an exported project', () => {
  const archive = (repository: string, tag: string) => `https://github.com/${repository}/archive/refs/tags/${tag}.zip`

  it.each([
    ['#include <Audio.h>', [archive('schreibfaul1/ESP32-audioI2S', '3.0.12')]],
    ['#include "BluetoothA2DPSink.h"', [
      archive('pschatzmann/ESP32-A2DP', 'v1.8.9'), archive('pschatzmann/arduino-audio-tools', 'v1.2.6'),
    ]],
    ['#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>', [archive('mrcodetastic/ESP32-HUB75-MatrixPanel-DMA', '3.0.14')]],
    ['#include <Adafruit_ZeroI2S.h>', [
      // The dependency before the library that declares it: see LIBRARY_RULES.
      archive('adafruit/Adafruit_ZeroDMA', '1.1.4'), archive('adafruit/Adafruit_ZeroI2S', '1.2.4'),
    ]],
    ['#include <lvgl.h>', [archive('lvgl/lvgl', 'v9.5.0')]],
    ['#include <IRremote.hpp>', [archive('Arduino-IRremote/Arduino-IRremote', 'v4.7.1')]],
    ['#include <VL53L0X.h>', [archive('pololu/vl53l0x-arduino', '1.3.1')]],
    ['#include <VL53L1X.h>', [archive('pololu/vl53l1x-arduino', '1.3.1')]],
    ['#include <VL53L4CD.h>', [archive('pololu/vl53l4cd-arduino', '1.0.0')]],
  ])('pins what %s needs', (include, archives) => {
    const lines = iniLines({ fqbn: 'esp32:esp32:esp32s3', code: `${include}\n${SKETCH}` })
    expect(listOption(lines, 'lib_deps')).toEqual([FASTLED_URL, ...archives])
  })

  it('names only FastLED for a sketch that includes nothing else', () => {
    expect(sketchLibraries(SKETCH).libraries.map((library) => library.name)).toEqual(['FastLED'])
    expect(sketchLibraries(SKETCH).buildFlags).toEqual([])
  })

  it('builds a HUB75 panel without Adafruit GFX', () => {
    const lines = iniLines({
      fqbn: 'esp32:esp32:esp32s3', code: `#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>\n${SKETCH}`,
    })
    expect(listOption(lines, 'build_flags')).toEqual([
      '-DFASTLED_DISABLE_DBG=1', '-DCORE_DEBUG_LEVEL=0', '-DNO_GFX=1',
    ])
  })

  it('gives a custom screen its LVGL configuration and the flags that find it', () => {
    const code = `// FLS-LVGL-FONTS:14,22\n// FLS-LVGL-WIDGETS:chart\n#include <lvgl.h>\n${SKETCH}`
    const built = project({ fqbn: 'esp32:esp32:esp32s3', code })
    expect(built.files['include/lv_conf.h']).toBe(lvConfForSketch(code))
    expect(listOption(iniLines({ fqbn: 'esp32:esp32:esp32s3', code }), 'build_flags')).toEqual([
      '-DFASTLED_DISABLE_DBG=1', '-DCORE_DEBUG_LEVEL=0', '-DLV_CONF_INCLUDE_SIMPLE', '-Iinclude',
    ])
    expect(built.files['README.md']).toContain('`include/lv_conf.h`')
    expect(project({ fqbn: 'esp32:esp32:esp32s3' }).files['include/lv_conf.h']).toBeUndefined()
  })
})

describe('lvConfForSketch', () => {
  const enabledFonts = (config: string) => [...config.matchAll(/^#define LV_FONT_MONTSERRAT_(\d+) 1$/gm)]
    .map((match) => Number(match[1]))

  it('enables the 14 px font alone for a sketch that names none', () => {
    const config = lvConfForSketch('#include <lvgl.h>\n')
    expect(enabledFonts(config)).toEqual([14])
    expect(config).toContain('#define LV_FONT_DEFAULT &lv_font_montserrat_14\n')
  })

  it('enables the named sizes and makes the smallest the default', () => {
    const config = lvConfForSketch('// FLS-LVGL-FONTS:22,12\n// FLS-LVGL-FONTS:30\n')
    expect(enabledFonts(config)).toEqual([12, 22, 30])
    expect(config).toContain('#define LV_FONT_DEFAULT &lv_font_montserrat_12\n')
  })

  it('ignores a size LVGL does not ship', () => {
    expect(enabledFonts(lvConfForSketch('// FLS-LVGL-FONTS:7,50,13,16\n'))).toEqual([16])
  })

  it('switches on the modules of a named widget and no other', () => {
    const plain = lvConfForSketch('#include <lvgl.h>\n')
    expect(plain).toContain('#define LV_USE_KEYBOARD 0\n')
    expect(plain).toContain('#define LV_USE_CHART 0\n')
    const keyboard = lvConfForSketch('// FLS-LVGL-WIDGETS:keyboard,unknown\n')
    for (const module of ['KEYBOARD', 'BUTTONMATRIX', 'TEXTAREA']) {
      expect(keyboard).toContain(`#define LV_USE_${module} 1\n`)
    }
    expect(keyboard).toContain('#define LV_USE_CHART 0\n')
  })

  it('reads a marker only on a line of its own', () => {
    expect(enabledFonts(lvConfForSketch('  // FLS-LVGL-FONTS:22\nint x; // FLS-LVGL-FONTS:30\n'))).toEqual([14])
  })
})

describe('the name and the notes of an exported project', () => {
  it.each([
    ['Stage Wall', 'stage-wall-platformio'],
    ['  Café: Lights #2!  ', 'cafe-lights-2-platformio'],
    ['', 'fastled-pattern-platformio'],
    [undefined, 'fastled-pattern-platformio'],
    ['...', 'fastled-pattern-platformio'],
    ['A very long project name that would make a deep folder path on Windows', 'a-very-long-project-name-that-would-make-platformio'],
  ])('names the folder of %j %s', (projectName, folder) => {
    expect(platformioProjectName(projectName)).toBe(folder)
  })

  it('keeps a project name inside the comment and the heading it is written in', () => {
    const projectName = 'Wall\r\n[env:other]\nextra_scripts = pre:run.py\u2028lib_deps = x\u0085y'
    const plain = project({ fqbn: 'arduino:avr:uno' }).files['platformio.ini'].split('\n')
    const named = project({ fqbn: 'arduino:avr:uno', projectName }).files['platformio.ini'].split('\n')
    expect(named[0]).toBe('; Wall [env:other] extra_scripts = pre:run.py lib_deps = x y')
    // Only the comment differs: the name added no line and no section.
    expect(named.slice(1)).toEqual(plain.slice(1))
    const readme = project({ fqbn: 'arduino:avr:uno', projectName, boardLabel: 'Uno\n## Injected' }).files['README.md']
    expect(readme.split('\n')[0]).toBe('# Wall [env:other] extra_scripts = pre:run.py lib_deps = x y')
    expect(readme).toContain('- Board: Uno ## Injected (PlatformIO board `uno`)\n')
  })

  it('says why a board has no project', () => {
    expect(platformioExportBlocker('esp32:esp32:esp32s3')).toBeNull()
    expect(platformioExportBlocker('rp2040:rp2040:rpipico', 'Raspberry Pi Pico'))
      .toBe('No PlatformIO board is recorded for Raspberry Pi Pico. Use Export .ino for this board.')
    expect(platformioExportBlocker('esp32:esp32:nodemcu-32s:PSRAM=opi'))
      .toBe('No PlatformIO board is recorded for esp32:esp32:nodemcu-32s. Use Export .ino for this board.')
  })

  it('records the board, the module and the pins in the notes', () => {
    const readme = project({
      fqbn: 'esp32:esp32:esp32s3:PSRAM=opi', boardLabel: 'ESP32-S3', projectName: 'Stage Wall',
      usbCdcOnBoot: true, code: `#include <Audio.h>\n${SKETCH}`,
    }).files['README.md']
    expect(readme.startsWith('# Stage Wall\n')).toBe(true)
    expect(readme).toContain('- Board: ESP32-S3 (PlatformIO board `esp32-s3-devkitc-1`)')
    expect(readme).toContain(
      '- Module: 16 MB flash, octal PSRAM. The `board_build` and `board_upload` lines in `platformio.ini` set it, '
      + 'whatever module PlatformIO prints for `esp32-s3-devkitc-1`.\n',
    )
    expect(readme).toContain('- Serial: the native USB socket.')
    expect(readme).toContain(
      '- Arduino core 3.3.12 (pioarduino platform release 55.03.312-1). It needs PlatformIO Core 6.2.0 or newer. '
      + 'On its first build the platform installs its own build of PlatformIO Core (pioarduino) '
      + 'and its Python tools into the `penv` folder of PlatformIO\'s data folder.\n',
    )
    expect(readme).toContain('- FastLED 3.10.10 (https://github.com/FastLED/FastLED)')
    expect(readme).toContain('- ESP32-audioI2S 3.0.12 (https://github.com/schreibfaul1/ESP32-audioI2S)')
    // The ESP32 platform has its own line above, not the registry platforms' one.
    expect(readme).not.toContain('- PlatformIO platform `')
  })

  it('lists the platform release among what is pinned', () => {
    const built = project({ fqbn: 'arduino:avr:uno', boardLabel: 'Arduino Uno' })
    expect(built.files['platformio.ini']).toContain('platform = atmelavr@5.3.0\n')
    expect(built.files['README.md']).toContain(
      '- PlatformIO platform `atmelavr` 5.3.0, which holds the Arduino core and the compiler.\n',
    )
  })

  it('keeps STM32 on the platform release FastLED 3.10.10 builds with', () => {
    // ststm32 20 ships STM32 core 3, whose `enableTimerClock` FastLED collides with.
    expect(iniLines({ fqbn: 'STMicroelectronics:stm32:blackpill_f411ce' })[1]).toBe('platform = ststm32@19.7.1')
  })

  it('says nothing about ESP32 or a serial choice for a board with neither', () => {
    const readme = project({ fqbn: 'arduino:avr:uno', boardLabel: 'Arduino Uno' }).files['README.md']
    expect(readme).toContain('- Board: Arduino Uno (PlatformIO board `uno`)')
    expect(readme).not.toContain('PlatformIO Core')
    expect(readme).not.toContain('- Serial:')
    expect(readme).not.toContain('- Module:')
  })
})
