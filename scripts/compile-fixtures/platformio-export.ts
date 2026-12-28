/**
 * Generate the PlatformIO export gate: what the Export PlatformIO button
 * downloads, for sketches the other gates already generate. Each project is
 * written as a folder to build with `pio run -d <folder>` and as the ZIP the
 * button hands the browser.
 *
 * The sketches are read from the other generators' default folders, so those
 * run first:
 *
 *   npm run gen:compile-fixtures -- control-graph
 *   npm run gen:compile-fixtures -- custom-board
 *   npm run gen:compile-fixtures -- families
 *   npm run gen:compile-fixtures -- samd51
 *   npm run gen:compile-fixtures -- platformio-export
 *
 * Three projects carry what a plain sketch does not: an ESP32-S3 module with
 * octal PSRAM, native USB serial, a custom screen (LVGL and its `lv_conf.h`)
 * and a show's pattern header; the Music Player's audio library on a classic
 * ESP32; and a SAMD51 I2S microphone, whose library names a second pinned
 * library as a dependency. The rest are the family sketch on one board of
 * each PlatformIO platform and Arduino core the export offers, because the
 * settings a core needs from PlatformIO show only in a build of it.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { baseFqbn } from '../../src/codegen/platformio/platformioBoards'
import { platformioProject, type PlatformioProjectRequest } from '../../src/codegen/platformio/platformioProject'
import { boardByFqbn } from '../../src/state/upload/uploadStore'
import { zipStore } from '../../src/utils/zipStore'

/** The board's name comes from the app's board list, as it does for the button. */
interface Fixture extends Omit<PlatformioProjectRequest, 'code' | 'appVersion' | 'boardLabel'> {
  sketch: string
  /** The generator that writes `sketch`. */
  from: string
}

const FIXTURES: Fixture[] = [
  {
    sketch: 'artifacts/control-graph-compile/show.ino', from: 'control-graph',
    fqbn: 'esp32:esp32:esp32s3:PSRAM=opi', flashMb: 16, usbCdcOnBoot: true,
    projectName: 'S3 Show Screen',
  },
  {
    sketch: 'artifacts/custom-board-compile/esp32-player.ino', from: 'custom-board',
    fqbn: 'esp32:esp32:esp32', projectName: 'Classic Player',
  },
  {
    sketch: 'backend/sketches/family-fixtures/pattern.ino', from: 'families',
    fqbn: 'arduino:avr:uno', projectName: 'Uno Scanner',
  },
  {
    sketch: 'backend/sketches/family-fixtures/pattern.ino', from: 'families',
    fqbn: 'adafruit:nrf52:feather52840', projectName: 'Feather nRF52 Scanner',
  },
  {
    sketch: 'backend/sketches/samd51-fixtures/mic.ino', from: 'samd51',
    fqbn: 'adafruit:samd:adafruit_feather_m4', projectName: 'Feather M4 Mic',
  },
  ...Object.entries({
    'ESP32 C3 Scanner': 'esp32:esp32:esp32c3',
    'D1 Mini Scanner': 'esp8266:esp8266:d1_mini',
    'Nano Every Scanner': 'arduino:megaavr:nona4809',
    'Teensy 41 Scanner': 'teensy:avr:teensy41',
    'Feather M0 Scanner': 'adafruit:samd:adafruit_feather_m0',
    'Nano 33 IoT Scanner': 'arduino:samd:nano_33_iot',
    'Black Pill Scanner': 'STMicroelectronics:stm32:blackpill_f411ce',
    'Uno R4 WiFi Scanner': 'arduino:renesas_uno:unor4wifi',
  }).map(([projectName, fqbn]) => ({
    sketch: 'backend/sketches/family-fixtures/pattern.ino', from: 'families', fqbn, projectName,
  })),
]

const appVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version
const outputDir = resolve(process.argv[2] ?? 'artifacts/platformio-export')

for (const { sketch, from, ...request } of FIXTURES) {
  if (!existsSync(sketch)) {
    throw new Error(`${sketch} is missing: run "npm run gen:compile-fixtures -- ${from}" first`)
  }
  const project = platformioProject({
    ...request,
    code: readFileSync(sketch, 'utf8'),
    boardLabel: boardByFqbn(baseFqbn(request.fqbn))?.label,
    appVersion,
  })
  if (!project) throw new Error(`no PlatformIO project for ${request.fqbn}`)

  const folder = resolve(outputDir, project.name)
  // The sources are written afresh, so a header a sketch no longer has does
  // not stay behind. PlatformIO's `.pio` build folder beside them is kept.
  for (const sources of ['src', 'include']) rmSync(resolve(folder, sources), { recursive: true, force: true })
  for (const [path, text] of Object.entries(project.files)) {
    const target = resolve(folder, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text, 'utf8')
  }
  writeFileSync(resolve(outputDir, `${project.name}.zip`), zipStore(Object.fromEntries(
    Object.entries(project.files).map(([path, text]) => [`${project.name}/${path}`, text]),
  )))
  console.log(`${project.name}: ${Object.keys(project.files).join(', ')}`)
}
console.log(`wrote ${FIXTURES.length} PlatformIO projects to ${outputDir}`)
