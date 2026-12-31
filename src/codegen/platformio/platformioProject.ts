import { splitSketchBundle } from '../sketchBundle'
import { WIRELESS_UPDATE_MARKER } from '../peripherals/wirelessUpdateCpp'
import { PLATFORM_RELEASES, baseFqbn, platformioBoard, type PlatformioBoard } from './platformioBoards'
import { FASTLED_BUILD_FLAGS, libraryArchiveUrl, sketchLibraries, type PinnedLibrary } from './platformioLibraries'
import { LVGL_INCLUDE, lvConfForSketch } from './lvglConfig'

/**
 * A generated sketch as a PlatformIO project: `platformio.ini` for the chosen
 * board, the libraries pinned to the releases the sketch was generated
 * against, and the sketch under `src/`.
 *
 * The environment is the one the helper writes for fbuild
 * (`_write_fbuild_ini` in `backend/toolchain.py`), reduced to the single board
 * and module being exported, with three differences PlatformIO needs.
 * Libraries are `lib_deps` entries, where the helper vendors them into the
 * project's `lib/`. The PSRAM bus is also written under the key PlatformIO
 * reads (see `psramLines`). `lib_ignore` names the bundled libraries
 * PlatformIO would build and fail on (`IGNORED_CORE_LIBRARIES`).
 *
 * The helper's `fls_core_serial.cpp` is left out. Arduino CLI needs it to link
 * the library an Adafruit nRF52 core keeps `Serial` in. PlatformIO finds that
 * library through FastLED, which includes the core's SPI library: a Feather
 * nRF52840 project built without the file holds `Serial` and is the same size.
 *
 * Nothing here asks the helper for anything, so the export works wherever
 * Export .ino does.
 */

/**
 * Arduino core 3.3.12 on ESP-IDF 5.5, the release every ESP32 build in the app
 * uses (`_FBUILD_ESP32_PLATFORM`). A bare `platform = espressif32` would give
 * PlatformIO's own platform, which stops at core 2.0.17.
 */
export const ESP32_PLATFORM =
  'https://github.com/pioarduino/platform-espressif32/releases/download/55.03.312-1/platform-espressif32.zip'

/** What the pinned ESP32 platform is, for the project's notes. */
const ESP32_PLATFORM_NOTE = 'Arduino core 3.3.12 (pioarduino platform release 55.03.312-1)'

/** The oldest PlatformIO Core the pinned ESP32 platform accepts. */
export const ESP32_PLATFORMIO_CORE = '6.2.0'

/** The helper's name for an FQBN's `PSRAM=` menu value (`_FQBN_PSRAM_VALUES`). */
const FQBN_PSRAM_IDS: Record<string, string> = { opi: 'opi', enabled: 'qspi' }

export interface PlatformioProjectRequest {
  /** The sketch as the app carries it: one string, a show's headers as marked blocks. */
  code: string
  /** The board as the helper is told it, menu options included (`esp32:esp32:esp32s3:PSRAM=opi`). */
  fqbn: string
  /** The module's flash size from the selected board profile, when one is recorded. */
  flashMb?: number
  /** `Serial` is the board's native USB socket, not its UART bridge. */
  usbCdcOnBoot?: boolean
  projectName?: string
  /** The board's name in the app, for the project's notes. */
  boardLabel?: string
  appVersion: string
}

export interface PlatformioProject {
  /** The project folder's name, and the archive's without `.zip`. */
  name: string
  /** Text files by their path inside the folder, with forward slashes. */
  files: Record<string, string>
}

/**
 * A project or board name as it is written into `platformio.ini` and the
 * notes: one line, with no control characters. A project file can come from
 * anyone, and a name holding a line break would otherwise end the comment it
 * sits in and continue as configuration, where PlatformIO runs the scripts an
 * environment names.
 */
function oneLine(text: string | undefined): string {
  return (text ?? '').replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim().slice(0, 120)
}

/** Why a board has no PlatformIO project, or null when it has one. */
export function platformioExportBlocker(fqbn: string, boardLabel?: string): string | null {
  if (platformioBoard(fqbn)) return null
  return `No PlatformIO board is recorded for ${oneLine(boardLabel) || baseFqbn(fqbn)}. Use Export .ino for this board.`
}

/**
 * A folder name from a project name: lower-case words joined by hyphens, with
 * no spaces or accents for a compiler path to trip on, and short, because
 * PlatformIO nests each library several folders below it.
 */
export function platformioProjectName(projectName: string | undefined): string {
  const plain = (projectName ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  const words = plain.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const slug = words.join('-').slice(0, 40).replace(/-$/, '')
  return `${slug || 'fastled-pattern'}-platformio`
}

function fqbnPsramId(fqbn: string): string | undefined {
  const options = fqbn.split(':')[3] ?? ''
  for (const option of options.split(',')) {
    const [key, value] = option.split('=')
    if (key === 'PSRAM' && value) return FQBN_PSRAM_IDS[value]
  }
  return undefined
}

interface ModuleChoice {
  psramId?: string
  flashMb?: number
  usbCdc: boolean
  /** The sketch takes new programs over the network, so it needs two program slots. */
  wireless: boolean
}

/** The two-slot table for each flash size, as the helper picks it (`_OTA_PARTITIONS`). */
export const OTA_PARTITIONS: Record<string, string> = {
  '4MB': 'min_spiffs.csv', '8MB': 'default_8MB.csv', '16MB': 'default_16MB.csv',
}

/**
 * Which of a board's variants the request names, by the helper's rule
 * (`_fbuild_env_for_fqbn`): a PSRAM option fixes its own flash size, a flash
 * size counts only where the board declares it, and the USB choice exists only
 * on a board with both sockets.
 */
function moduleChoice(board: PlatformioBoard, request: PlatformioProjectRequest): ModuleChoice {
  const usbCdc = request.usbCdcOnBoot === true && board.usbCdc === true
  const wireless = request.code.includes(WIRELESS_UPDATE_MARKER)
  const psramId = fqbnPsramId(request.fqbn)
  if (psramId && board.psram?.[psramId]) return { psramId, usbCdc, wireless }
  if (request.flashMb && board.flashVariants?.[request.flashMb]) return { flashMb: request.flashMb, usbCdc, wireless }
  return { usbCdc, wireless }
}

/**
 * The PSRAM bus, under both spellings, because each build tool reads one.
 * PlatformIO takes the SDK's include and library folder from
 * `board_build.arduino.memory_type`: the core's own build script reads no
 * other key. fbuild reads only `board_build.memory_type`. A build that finds
 * neither falls back to `<flash mode>_qspi` without a word, and an octal
 * module then starts with no PSRAM. A build with the plain key alone was
 * seen to compile against `dio_qspi` in PlatformIO.
 */
function psramLines(board: PlatformioBoard, psramId: string, wireless: boolean): string[] {
  const psram = board.psram![psramId]
  return [
    `board_build.arduino.memory_type = ${psram.memoryType}`,
    `board_build.memory_type = ${psram.memoryType}`,
    `board_upload.flash_size = ${psram.flashSize}`,
    ...(psram.flashMode ? [`board_build.flash_mode = ${psram.flashMode}`, `board_build.f_flash = ${psram.fFlash}`] : []),
    `board_build.partitions = ${wireless ? OTA_PARTITIONS[psram.flashSize] : psram.partitions}`,
  ]
}

function boardLines(board: PlatformioBoard, choice: ModuleChoice): string[] {
  if (choice.psramId) return psramLines(board, choice.psramId, choice.wireless)
  if (choice.flashMb) {
    const flash = board.flashVariants![choice.flashMb]
    return [
      `board_upload.flash_size = ${flash.flashSize}`,
      `board_build.partitions = ${choice.wireless ? OTA_PARTITIONS[flash.flashSize] : flash.partitions}`,
    ]
  }
  if (board.platform !== 'espressif32') return []
  // One 3 MB application slot instead of the stock table's two 1.3 MB OTA
  // slots, unless the sketch takes updates over the network.
  const partitions = choice.wireless ? OTA_PARTITIONS[board.flashSize ?? '4MB'] : 'huge_app.csv'
  return [`board_build.partitions = ${partitions}`]
}

/**
 * `lv_conf.h` is the project's, in `include/`. PlatformIO puts that folder on
 * the compiler path of the project's own sources only, and LVGL's sources are
 * a library's, so the path is given to every compile.
 */
const LV_CONF_PATH = 'include/lv_conf.h'
const LV_CONF_INCLUDE_FLAG = '-Iinclude'

function buildFlags(board: PlatformioBoard, choice: ModuleChoice, libraryFlags: string[], lvgl: boolean): string[] {
  return [
    ...(board.buildFlags ?? []),
    ...FASTLED_BUILD_FLAGS,
    // Arduino's board menu always defines it; PlatformIO's ESP32 platform does
    // not, and ESP32-audioI2S fails to compile without it.
    ...(board.platform === 'espressif32' ? ['-DCORE_DEBUG_LEVEL=0'] : []),
    ...(choice.psramId ? ['-DBOARD_HAS_PSRAM'] : []),
    ...(choice.usbCdc ? ['-DARDUINO_USB_CDC_ON_BOOT=1'] : []),
    ...libraryFlags,
    ...(lvgl ? [LV_CONF_INCLUDE_FLAG] : []),
  ]
}

/** The baud rate the sketch opens `Serial` at, for `pio device monitor`. */
function monitorSpeed(code: string): string | undefined {
  return /^\s*Serial\.begin\((\d+)\);/m.exec(code)?.[1]
}

function moduleSummary(board: PlatformioBoard, choice: ModuleChoice): string | undefined {
  if (choice.psramId) {
    const psram = board.psram![choice.psramId]
    return `${psram.flashSize.replace('MB', ' MB')} flash, ${choice.psramId === 'opi' ? 'octal' : 'quad'} PSRAM`
  }
  if (choice.flashMb) return `${choice.flashMb} MB flash`
  return undefined
}

/** The platform as an environment names it, at the release the project was built with. */
function platformSpec(platform: string): string {
  return platform === 'espressif32' ? ESP32_PLATFORM : `${platform}@${PLATFORM_RELEASES[platform]}`
}

function iniText(
  request: PlatformioProjectRequest, board: PlatformioBoard, choice: ModuleChoice,
  libraries: PinnedLibrary[], flags: string[],
): string {
  const speed = monitorSpeed(request.code)
  return [
    `; ${oneLine(request.projectName) || 'FastLED pattern'}`,
    `; Exported from Design Studio for FastLED ${request.appVersion}. See README.md.`,
    '',
    `[env:${board.board}]`,
    `platform = ${platformSpec(board.platform)}`,
    `board = ${board.board}`,
    'framework = arduino',
    'build_flags =',
    ...flags.map((flag) => `    ${flag}`),
    ...boardLines(board, choice),
    ...(speed ? [`monitor_speed = ${speed}`] : []),
    'lib_deps =',
    ...libraries.map((library) => `    ${libraryArchiveUrl(library)}`),
    ...(board.ignoredLibraries ? ['lib_ignore =', ...board.ignoredLibraries.map((name) => `    ${name}`)] : []),
    '',
  ].join('\n')
}

function readmeText(
  request: PlatformioProjectRequest, board: PlatformioBoard, choice: ModuleChoice,
  libraries: PinnedLibrary[], headers: string[], lvgl: boolean,
): string {
  const esp32 = board.platform === 'espressif32'
  const module = moduleSummary(board, choice)
  return [
    `# ${oneLine(request.projectName) || 'FastLED pattern'}`,
    '',
    `A PlatformIO project exported from Design Studio for FastLED ${request.appVersion}.`,
    '',
    `- Board: ${oneLine(request.boardLabel) || baseFqbn(request.fqbn)} (PlatformIO board \`${board.board}\`)`,
    // PlatformIO prints the stock board's own module at the top of a build.
    ...(module
      ? [`- Module: ${module}. The \`board_build\` and \`board_upload\` lines in \`platformio.ini\` set it, `
        + `whatever module PlatformIO prints for \`${board.board}\`.`]
      : []),
    ...(board.usbCdc
      ? [`- Serial: the ${choice.usbCdc ? 'native USB socket' : 'UART bridge socket'}. `
        + `${choice.usbCdc ? 'Remove' : 'Add'} \`-DARDUINO_USB_CDC_ON_BOOT=1\` ${choice.usbCdc ? 'from' : 'to'} \`build_flags\` `
        + `to use the ${choice.usbCdc ? 'UART bridge' : 'native USB socket'} instead.`]
      : []),
    '',
    '## Build',
    '',
    '```',
    'pio run',
    'pio run -t upload',
    'pio device monitor',
    '```',
    '',
    '## What is pinned',
    '',
    'The project names exact releases. A newer one can change a driver, a start-up',
    'sequence or a name the sketch calls.',
    '',
    ...(esp32
      ? [`- ${ESP32_PLATFORM_NOTE}. It needs PlatformIO Core ${ESP32_PLATFORMIO_CORE} or newer. `
        + 'On its first build the platform installs its own build of PlatformIO Core (pioarduino) '
        + 'and its Python tools into the `penv` folder of PlatformIO\'s data folder.']
      : []),
    ...(esp32
      ? []
      : [`- PlatformIO platform \`${board.platform}\` ${PLATFORM_RELEASES[board.platform]}, `
        + 'which holds the Arduino core and the compiler.']),
    ...libraries.map((library) => `- ${library.name} ${library.tag.replace(/^v/, '')} (${library.repository})`),
    '',
    '## Files',
    '',
    '- `platformio.ini`: the board, its build flags, and the pinned platform and libraries.',
    ...(board.ignoredLibraries
      ? ['  `lib_ignore` names libraries the board\'s Arduino core bundles that this sketch does not use.',
        '  PlatformIO would build them and stop on their errors. Remove a name to use that library.']
      : []),
    '- `src/main.ino`: the generated sketch. PlatformIO builds an `.ino` file as',
    '  Arduino does, adding the function prototypes itself.',
    ...(headers.length > 0
      ? [`- \`src/${headers[0]}\`${headers.length > 1 ? ` to \`src/${headers[headers.length - 1]}\`` : ''}: `
        + 'one header for each pattern of the show.']
      : []),
    ...(lvgl
      ? [`- \`${LV_CONF_PATH}\`: the LVGL configuration, with only the fonts and widgets the screens use.`]
      : []),
    '',
    '## Before sharing this folder',
    '',
    'A design that uses Wi-Fi or MQTT keeps the network name, its password and the',
    'broker login in the sketch as plain text, as they were on the computer that',
    'exported it. Remove them from `src/main.ino` first.',
    '',
    'The app does not read these files back. To change the design, edit it in',
    'the app and export again.',
    '',
  ].join('\n')
}

/** The project for a sketch and board, or null when the board has no PlatformIO board. */
export function platformioProject(request: PlatformioProjectRequest): PlatformioProject | null {
  const board = platformioBoard(request.fqbn)
  if (!board) return null
  const choice = moduleChoice(board, request)
  const { libraries, buildFlags: libraryFlags } = sketchLibraries(request.code)
  const lvgl = request.code.includes(LVGL_INCLUDE)
  const sketch = splitSketchBundle(request.code)
  const headers = Object.keys(sketch.files)
  const flags = buildFlags(board, choice, libraryFlags, lvgl)

  const files: Record<string, string> = {
    'platformio.ini': iniText(request, board, choice, libraries, flags),
    'README.md': readmeText(request, board, choice, libraries, headers, lvgl),
    '.gitignore': '.pio/\n',
    'src/main.ino': sketch.ino,
  }
  for (const name of headers) files[`src/${name}`] = sketch.files[name]
  if (lvgl) files[LV_CONF_PATH] = lvConfForSketch(request.code)
  return { name: platformioProjectName(request.projectName), files }
}
