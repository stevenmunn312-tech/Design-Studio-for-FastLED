import { create } from 'zustand'
import { chipCheckApplies, chipMismatch, chipMismatchMessage } from './chipCheck'
import {
  checkBackend, detectChip, listPorts, listCores, uploadSketch, uploadShow, locateCli, installCli, installCore,
  monitorSerial, checkCoreUpdates, upgradeCores as requestCoreUpgrade, setEngine as requestSetEngine,
  copyToSdCard, compileCheck, cancelBuild, cancelCompileCheck, exportBinary as requestBinaryExport,
  type BackendHealth, type SerialPort, type ShowUploadFile, type CoreUpdate,
} from '../../utils/backendClient'
import { HelperRefusedError } from '../../utils/helperRefusedError'
import { EMBEDDED } from '../../utils/embedMode'
import { buildToolsOfflineHint } from '../../utils/buildTools'
import { useProjectStore } from '../projectStore'
import { useUiStore } from '../uiStore'
import { PRIMARY_UPLOAD_TARGET_KEY } from '../uploadTargets'
import { useStreamStore } from '../output/streamStore'
import { useStreamReceiverRecord } from '../output/streamReceiverRecord'
import { boardPartitionOf, useGraphStore, rootGraphEdges, rootGraphNodes } from '../graphStore'
import { boardNodesIn, primaryBoardId } from '../../build/boardPartition'
import { boardLinkFingerprint } from './boardLinkFlash'
import { wirelessTargetIn, wirelessUpdatesIn, type WirelessTarget } from '../peripherals/wirelessUpdates'
import { selectedBoardFlashMb } from '../../build/boards/boardProfiles'
import { controllerSettings } from '../../build/controllerSettings'
import { resolveUsbCdcOnBoot } from './serialRouting'
import { BOARD_GPIO_BY_FQBN, type BoardGpio } from '../../build/boards/boardGpio'
import { useDeviceTelemetryStore } from './deviceTelemetryStore'
import { telemetryNodeLabels } from './deviceTelemetry'
import { platformioExportBlocker, platformioProject } from '../../codegen/platformio/platformioProject'
import { zipStore } from '../../utils/zipStore'

export type { BoardGpio, PinNote } from '../../build/boards/boardGpio'

// ── Board catalogue ───────────────────────────────────────────────────────────
// Each board maps to an arduino-cli FQBN and the core that provides it. ESP32,
// RP2040 and Teensy are third-party cores (their board-manager URL is registered
// by the helper when their core is installed).
//
// `psram` lists the board's external-PSRAM build options (FQBN menu values):
// PSRAM is a chip-package option that can't be probed from the host before
// flashing, so the catalogue records which MCUs *can* have it and the generated
// firmware checks `psramFound()` at runtime. Boards without the field (AVR,
// RP2040, Teensy) have no PSRAM support.
export interface PsramOption { id: string; label: string; opt: string }

/**
 * Boards with a native USB socket *and* a separate UART bridge, where the
 * sketch's `Serial` reaches one or the other depending on a build flag.
 *
 * Keyed on FQBN because it is a property of the chip, not of a particular
 * board: every ESP32-S3/S2/C3 has the USB-Serial/JTAG peripheral. The classic
 * ESP32 has none, so offering the choice there would offer a cable that does
 * not exist.
 */
const USB_CDC_FQBNS = new Set([
  'esp32:esp32:esp32s3',
  'esp32:esp32:esp32s2',
  'esp32:esp32:esp32c3',
])

export function boardHasUsbCdc(fqbn: string): boolean {
  return USB_CDC_FQBNS.has(fqbn)
}

export interface Board {
  label: string
  fqbn: string
  core: string
  thirdParty?: boolean
  psram?: PsramOption[]
  /** Board-manager index URL — present on user-added custom boards, so their
   *  core can be installed/updated without a hardcoded `_CORE_URLS` entry. */
  boardUrl?: string
  /** Optional GPIO reference for a user-added board. Built-in boards use the
   *  complete BOARD_GPIO_BY_FQBN capability catalogue. */
  gpio?: BoardGpio
}

// The boards below (past Uno/Nano/Mega/Nano 33 IoT) were added from fbuild's
// own board-support reference (BOARD_STATUS.md) to widen the fbuild catalogue.
// None are hardware-validated by this project yet — see beta-support-matrix.md,
// which already treats "all boards except ESP32-S3" as experimental. A few
// entries carry an extra inline caveat where the exact arduino-cli FQBN or
// fbuild/PlatformIO board id couldn't be verified against a real toolchain in
// this environment; fbuild is expected to work for all of them via
// `_PIO_BOARDS` in `backend/toolchain.py` — arduino-cli may not
// for the Zero entry flagged below.
export const BOARDS: Board[] = [
  { label: 'ESP32-S3',      fqbn: 'esp32:esp32:esp32s3',   core: 'esp32:esp32',   thirdParty: true,
    psram: [
      { id: 'opi',  label: 'OPI (R8 modules, e.g. N16R8)', opt: 'PSRAM=opi' },
      { id: 'qspi', label: 'QSPI (R2 modules, e.g. N8R2)', opt: 'PSRAM=enabled' },
    ],
  },
  { label: 'ESP32',         fqbn: 'esp32:esp32:esp32',     core: 'esp32:esp32',   thirdParty: true,
    psram: [
      { id: 'qspi', label: 'QSPI (WROVER modules)', opt: 'PSRAM=enabled' },
    ],
  },
  // The 30-pin DOIT-style DevKit built around an ESP32-WROOM-32D module (silk
  // "ESP-32D"). Same classic ESP32 silicon as the entry above — it gets its own
  // catalogue entry because its header only breaks out a subset of the pads, so
  // the pin picker and the Build Diagram board profile can be header-accurate.
  // WROOM-32D carries no external PSRAM, hence no `psram` options.
  { label: 'ESP32 DevKit v1 (ESP-32D, 30-pin)', fqbn: 'esp32:esp32:esp32doit-devkit-v1', core: 'esp32:esp32', thirdParty: true },
  { label: 'ESP32-S2',      fqbn: 'esp32:esp32:esp32s2',   core: 'esp32:esp32',   thirdParty: true },
  { label: 'ESP32-C3',      fqbn: 'esp32:esp32:esp32c3',   core: 'esp32:esp32',   thirdParty: true },
  { label: 'ESP32-C6',      fqbn: 'esp32:esp32:esp32c6',   core: 'esp32:esp32',   thirdParty: true },
  { label: 'ESP32-H2',      fqbn: 'esp32:esp32:esp32h2',   core: 'esp32:esp32',   thirdParty: true },

  // Named boards that have a physical profile in the Board node. The two lists
  // have to agree: a board offered on the canvas but absent here can be chosen
  // as a design target and then not as an upload target, which reads as a bug.
  // `uploadStore.test.ts` asserts every profile FQBN resolves to an entry.
  //
  // The PSRAM options below are what `arduino-cli board details` actually
  // reports per board, not what the module datasheet implies — LOLIN's two
  // carry PSRAM yet expose no PSRAM menu at all, and inventing one would append
  // an option the core rejects.
  { label: 'NodeMCU-32S',   fqbn: 'esp32:esp32:nodemcu-32s', core: 'esp32:esp32', thirdParty: true },
  // Listed by the ESP32-DevKitC V4 profile, which ships in WROOM and WROVER
  // builds. No PSRAM menu: the WROVER board definition enables it inherently.
  { label: 'ESP32 Wrover Module', fqbn: 'esp32:esp32:esp32wrover', core: 'esp32:esp32', thirdParty: true },
  { label: 'LOLIN S2 Mini', fqbn: 'esp32:esp32:lolin_s2_mini', core: 'esp32:esp32', thirdParty: true },
  { label: 'LOLIN S3',      fqbn: 'esp32:esp32:lolin_s3',   core: 'esp32:esp32',   thirdParty: true },
  // Its NORA-W106 module carries octal PSRAM, which this board definition
  // enables without a menu. The helper builds it with GPIO pin numbering.
  { label: 'Arduino Nano ESP32', fqbn: 'esp32:esp32:nano_nora', core: 'esp32:esp32', thirdParty: true },
  // No USB on the board: it uploads through a USB-to-serial adapter's port.
  { label: 'WT32-ETH01', fqbn: 'esp32:esp32:wt32-eth01', core: 'esp32:esp32', thirdParty: true },
  { label: 'Adafruit Feather ESP32-S2', fqbn: 'esp32:esp32:adafruit_feather_esp32s2', core: 'esp32:esp32', thirdParty: true,
    psram: [{ id: 'qspi', label: 'QSPI (2 MB)', opt: 'PSRAM=enabled' }],
  },
  { label: 'Adafruit Feather ESP32-S3', fqbn: 'esp32:esp32:adafruit_feather_esp32s3', core: 'esp32:esp32', thirdParty: true,
    psram: [
      { id: 'opi',  label: 'OPI',                    opt: 'PSRAM=opi' },
      { id: 'qspi', label: 'QSPI (2 MB, stock part)', opt: 'PSRAM=enabled' },
    ],
  },
  { label: 'Adafruit QT Py ESP32-S2', fqbn: 'esp32:esp32:adafruit_qtpy_esp32s2', core: 'esp32:esp32', thirdParty: true,
    psram: [{ id: 'qspi', label: 'QSPI (2 MB)', opt: 'PSRAM=enabled' }],
  },
  { label: 'Adafruit Feather ESP32 V2', fqbn: 'esp32:esp32:adafruit_feather_esp32_v2', core: 'esp32:esp32', thirdParty: true },
  { label: 'LOLIN C3 Mini', fqbn: 'esp32:esp32:lolin_c3_mini', core: 'esp32:esp32', thirdParty: true },
  { label: 'Seeed XIAO ESP32-C3', fqbn: 'esp32:esp32:XIAO_ESP32C3', core: 'esp32:esp32', thirdParty: true },
  { label: 'Seeed XIAO ESP32-C6', fqbn: 'esp32:esp32:XIAO_ESP32C6', core: 'esp32:esp32', thirdParty: true },

  { label: 'ESP8266',       fqbn: 'esp8266:esp8266:nodemcuv2', core: 'esp8266:esp8266', thirdParty: true },
  { label: 'Adafruit Feather HUZZAH ESP8266', fqbn: 'esp8266:esp8266:huzzah', core: 'esp8266:esp8266', thirdParty: true },
  { label: 'LOLIN D1 Mini', fqbn: 'esp8266:esp8266:d1_mini', core: 'esp8266:esp8266', thirdParty: true },
  { label: 'Generic ESP8266', fqbn: 'esp8266:esp8266:generic', core: 'esp8266:esp8266', thirdParty: true },
  { label: 'WEMOS D1 R2', fqbn: 'esp8266:esp8266:d1', core: 'esp8266:esp8266', thirdParty: true },
  { label: 'Arduino Uno',   fqbn: 'arduino:avr:uno',       core: 'arduino:avr' },
  { label: 'Arduino Nano',  fqbn: 'arduino:avr:nano',      core: 'arduino:avr' },
  { label: 'Arduino Leonardo', fqbn: 'arduino:avr:leonardo', core: 'arduino:avr' },
  { label: 'Arduino Micro', fqbn: 'arduino:avr:micro', core: 'arduino:avr' },
  // Same arduino:avr core as Uno/Nano above (built-in board index, no
  // board-manager URL to register) — just a bigger chip with more pins.
  // Not yet hardware-validated by this project; see beta-support-matrix.md.
  { label: 'Arduino Mega (experimental)', fqbn: 'arduino:avr:mega', core: 'arduino:avr' },
  // Arduino's own MegaAVR core (0-series), part of arduino-cli's built-in
  // board index like arduino:samd below — no board-manager URL to register.
  { label: 'Arduino Nano Every', fqbn: 'arduino:megaavr:nona4809', core: 'arduino:megaavr' },
  { label: 'Teensy 4.1',    fqbn: 'teensy:avr:teensy41',   core: 'teensy:avr',    thirdParty: true },
  { label: 'Teensy 4.0',    fqbn: 'teensy:avr:teensy40',   core: 'teensy:avr',    thirdParty: true },
  { label: 'Teensy MicroMod', fqbn: 'teensy:avr:teensyMM', core: 'teensy:avr', thirdParty: true },
  { label: 'Teensy 3.6',    fqbn: 'teensy:avr:teensy36',   core: 'teensy:avr',    thirdParty: true },
  { label: 'Teensy 3.5',    fqbn: 'teensy:avr:teensy35',   core: 'teensy:avr',    thirdParty: true },
  // Teensy 3.1 and 3.2 are the same MK20DX256 board revision and share this fqbn.
  { label: 'Teensy 3.1 / 3.2', fqbn: 'teensy:avr:teensy31', core: 'teensy:avr',  thirdParty: true },
  { label: 'Teensy 3.0',    fqbn: 'teensy:avr:teensy30',   core: 'teensy:avr',    thirdParty: true },
  { label: 'Teensy LC',     fqbn: 'teensy:avr:teensyLC',   core: 'teensy:avr',    thirdParty: true },
  { label: 'RP2040 (Pico)', fqbn: 'rp2040:rp2040:rpipico', core: 'rp2040:rp2040', thirdParty: true },
  { label: 'RP2350 (Pico 2)', fqbn: 'rp2040:rp2040:rpipico2', core: 'rp2040:rp2040', thirdParty: true },
  { label: 'Raspberry Pi Pico W', fqbn: 'rp2040:rp2040:rpipicow', core: 'rp2040:rp2040', thirdParty: true },
  { label: 'Raspberry Pi Pico 2 W', fqbn: 'rp2040:rp2040:rpipico2w', core: 'rp2040:rp2040', thirdParty: true },
  { label: 'Adafruit KB2040', fqbn: 'rp2040:rp2040:adafruit_kb2040', core: 'rp2040:rp2040', thirdParty: true },
  // arduino:samd is also part of arduino-cli's built-in board index (Arduino's
  // own core, unlike the ESP32/RP2040/Teensy third-party packages above). Not
  // yet hardware-validated by this project; see beta-support-matrix.md.
  { label: 'Arduino Nano 33 IoT (experimental)', fqbn: 'arduino:samd:nano_33_iot', core: 'arduino:samd' },
  // The exact fbuild/PlatformIO board id for a bare Arduino Zero (vs. the
  // Adafruit Feather M0 below, which shares the same SAMD21 chip) could not be
  // confirmed against a real toolchain here — flagged experimental until
  // someone validates the `_PIO_BOARDS` entry compiles.
  { label: 'Arduino Zero (experimental)', fqbn: 'arduino:samd:arduino_zero_native', core: 'arduino:samd' },
  { label: 'Adafruit Feather M0 (SAMD21)', fqbn: 'adafruit:samd:adafruit_feather_m0', core: 'adafruit:samd', thirdParty: true },
  // The Express has its own variant: SDA and SCL are pins 26 and 27, and pins
  // 2-4 run its SPI flash.
  { label: 'Adafruit Feather M0 Express (SAMD21)', fqbn: 'adafruit:samd:adafruit_feather_m0_express', core: 'adafruit:samd', thirdParty: true },
  { label: 'Adafruit QT Py M0 (SAMD21)', fqbn: 'adafruit:samd:adafruit_qtpy_m0', core: 'adafruit:samd', thirdParty: true },
  { label: 'Adafruit Feather M4 (SAMD51)', fqbn: 'adafruit:samd:adafruit_feather_m4', core: 'adafruit:samd', thirdParty: true },
  { label: 'Adafruit Grand Central M4 (SAMD51)', fqbn: 'adafruit:samd:adafruit_grandcentral_m4', core: 'adafruit:samd', thirdParty: true },
  { label: 'Adafruit Matrix Portal M4 (SAMD51)', fqbn: 'adafruit:samd:adafruit_matrixportal_m4', core: 'adafruit:samd', thirdParty: true },
  // These ids are PlatformIO's, which fbuild builds directly. STM32duino's
  // Arduino core has no board by these names: it takes a series board and the
  // chip as a `pnum` menu value (`GenF4:pnum=BLACKPILL_F411CE`), which
  // `_arduino_fqbn` in `backend/toolchain.py` substitutes for arduino-cli.
  { label: 'STM32F103C8 (Blue Pill, experimental)', fqbn: 'STMicroelectronics:stm32:bluepill_f103c8', core: 'STMicroelectronics:stm32', thirdParty: true },
  { label: 'STM32F411CE (Black Pill, experimental)', fqbn: 'STMicroelectronics:stm32:blackpill_f411ce', core: 'STMicroelectronics:stm32', thirdParty: true },
  { label: 'Nucleo F429ZI (experimental)', fqbn: 'STMicroelectronics:stm32:nucleo_f429zi', core: 'STMicroelectronics:stm32', thirdParty: true },
  { label: 'Nucleo F439ZI (experimental)', fqbn: 'STMicroelectronics:stm32:nucleo_f439zi', core: 'STMicroelectronics:stm32', thirdParty: true },
  { label: 'Arduino UNO R4 WiFi', fqbn: 'arduino:renesas_uno:unor4wifi', core: 'arduino:renesas_uno' },
  { label: 'Arduino UNO R4 Minima', fqbn: 'arduino:renesas_uno:minima', core: 'arduino:renesas_uno' },
  { label: 'nRF52840 DK', fqbn: 'adafruit:nrf52:pca10056', core: 'adafruit:nrf52', thirdParty: true },
  { label: 'Adafruit Feather nRF52840 Express', fqbn: 'adafruit:nrf52:feather52840', core: 'adafruit:nrf52', thirdParty: true },
  { label: 'Seeed XIAO nRF52840', fqbn: 'Seeeduino:nrf52:xiaonRF52840', core: 'Seeeduino:nrf52', thirdParty: true },
  { label: 'SparkFun Pro Micro 5V', fqbn: 'SparkFun:avr:promicro', core: 'SparkFun:avr', thirdParty: true },
]

export function boardByFqbn(fqbn: string): Board | undefined {
  return BOARDS.find((b) => b.fqbn === fqbn) ?? useUploadStore.getState().customBoards.find((b) => b.fqbn === fqbn)
}

/** GPIO capability reference for a built-in board, or an optional custom-board
 *  table. Custom boards without one use conservative numeric entry. */
export function boardGpioInfo(fqbn: string): BoardGpio | undefined {
  return BOARD_GPIO_BY_FQBN[fqbn] ?? boardByFqbn(fqbn)?.gpio
}

/** Built-in catalogue plus any user-added custom boards, in display order. */
export function allBoards(): Board[] {
  return [...BOARDS, ...useUploadStore.getState().customBoards]
}

// Whether the helper's *active* engine is actually usable — fbuild needs no
// per-board core install, so its readiness is just "the binary is there";
// arduino-cli additionally needs a core installed per board, checked
// separately by callers (BoardPopup's per-row status).
export function engineReady(helper: BackendHealth | null | undefined): boolean {
  if (!helper) return false
  return helper.engine === 'fbuild' ? !!helper.fbuild : !!helper.arduinoCli
}

// ── Live upload status ────────────────────────────────────────────────────────
export type UploadPhase = 'idle' | 'compiling' | 'uploading' | 'done' | 'error' | 'working' | 'cancelled'
export interface UploadStatus {
  phase: UploadPhase
  percent?: number
  message: string
  /** How long the whole compile+upload took, already formatted by the helper
   *  (`8.4s`, `1m 04s`). Present once a run has finished — both engines report
   *  it the same way, so nothing here needs to know which one ran. A failed
   *  run's total is in the log but not here: the pill has one line, and what
   *  went wrong matters more there than how long it took to go wrong. */
  elapsed?: string
  /** A failed run's fuller sentence: the helper's own closing line, or what a
   *  thrown request said. The pill has room for `message` only; this goes
   *  beside the Upload button, where someone who never opens the console
   *  still reads what to do next. */
  detail?: string
}

const IDLE: UploadStatus = { phase: 'idle', message: '' }

/**
 * How far esptool says the write has got — in either of the two formats it has
 * used.
 *
 * v4 drew `Writing at 0x0001a000... (42 %)`; v5.3 draws a bar,
 * `Writing at 0x0001a000 [====>   ]  42.0%  86016/204800 bytes...`. Matching
 * only the older shape is why an upload reported nothing and then jumped to
 * done: the lines were arriving and being displayed, but no percentage in them
 * was ever recognised. The `]` anchors the newer form to its bar, so the
 * flash/RAM figures in a `[size]` line can never be mistaken for progress.
 */
const ESPTOOL_PERCENT = /\((\d+)\s*%\)|\]\s*([\d.]+)%/g

// Derive a compact status from the helper's streamed compile/upload log. The
// helper emits `=== … compile ===` / `=== … upload ===` markers, esptool prints
// `(NN %)` during the write, and each phase ends with `[… exit code: N]`.
/** What the build tools print when fetching a toolchain, core or library fails.
 *  `no such host` is Go's resolver (arduino-cli); the four after
 *  `HTTP Error` are fbuild's broken-off package download, the phrases the
 *  helper's `_FBUILD_DOWNLOAD_BROKE` (backend/firmware.py) retries on.
 *  `src/state/upload/__tests__/helperContract.test.ts` plays both back. */
const DOWNLOAD_FAILURE = /getaddrinfo failed|Could not resolve host|Name or service not known|Temporary failure in name resolution|No such host|Connection (?:reset|refused|timed out|aborted)|ConnectTimeout|ReadTimeout|Failed to (?:download|fetch)|download failed|HTTP Error 5\d\d|error decoding response body|failed to read response body|body read stalled|ended early: got/i

/**
 * The helper's closing line for a failed run: `_upload_result_lines` and the
 * show upload in backend/firmware.py. It already says which step failed and
 * what to do, so the status takes its kind for the pill and its sentence for
 * `detail` rather than sending everyone to the log.
 * `src/state/upload/__tests__/helperContract.test.ts` holds the wording.
 */
const FAILURE_BANNER = /\*\*\* (BUILD FAILED|UPLOAD FAILED|Player build failed|Player flash failed|SD transfer failed|WIRELESS UPLOAD FAILED)(?: \(exit[^)]*\))?(?: \*\*\*| —)? ?([^\n]*)/g

function failureStatus(log: string): UploadStatus {
  const banner = [...log.matchAll(FAILURE_BANNER)].pop()
  if (!banner) return { phase: 'error', message: 'Error — see output' }
  const kind = banner[1]
  const sentence = banner[2].replace(/\s*\*\*\*\s*$/, '').trim()
  const detail = sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : undefined
  const message =
    kind === 'UPLOAD FAILED' || kind === 'Player flash failed' ? 'Upload failed — check the board and port'
    : kind === 'WIRELESS UPLOAD FAILED' ? 'Upload over the network failed'
    : kind === 'SD transfer failed' ? 'SD transfer failed — retry'
    : /not enough free disk space/i.test(sentence) ? 'Not enough disk space — see output'
    : /download the build needs/i.test(sentence) ? 'Download failed — check the connection'
    : /build engine could not set up/i.test(sentence) ? "Build tools couldn't set up this board"
    : kind === 'Player build failed' ? 'Player build failed — see output'
    : "Sketch didn't compile — see output"
  return { phase: 'error', message, ...(detail ? { detail } : {}) }
}

/** The helper's own refusal, before a build or a core install downloads anything. */
const DISK_SPACE_REFUSAL = /\[disk-space\]/
const DISK_SPACE_MESSAGE = 'Not enough disk space — see output'
/** The helper's line for a core an update run could not install (`core_upgrade`). */
const CORE_NOT_UPDATED = /\*\*\* \S+ not updated \(exit -?\d+\) \*\*\*/
/** The helper's line for a core install that left the FastLED library out
 *  (`core_install`): the core itself is listed as installed. */
const CORE_LIBRARY_FAILED = /\*\*\* FastLED library install failed \(exit -?\d+\) \*\*\*/

export function parseStatus(log: string): UploadStatus {
  // A capacity overflow is a compile failure — the helper tags it `[size-error]`
  // so we can show a specific "won't fit" message instead of the generic one
  // (the console auto-opens with the full explanation).
  // Checked before every failure rule below: a killed process exits non-zero,
  // and reporting that as a build failure would send someone hunting for a
  // fault in a graph they simply changed their mind about.
  if (/\*\*\* CANCELLED \*\*\*/.test(log)) {
    return { phase: 'cancelled', message: 'Cancelled' }
  }
  if (/\[size-error\]/.test(log)) {
    return { phase: 'error', message: "Won't fit — too big for this board" }
  }
  // Builds are serialized on one shared project directory, so a request can be
  // refused without anything being compiled. That is not a build error and the
  // sketch is fine — checked before the generic rule below so it can say what
  // actually happened and what to do, rather than "Error — see output".
  if (/\*\*\* DID NOT RUN \*\*\*/.test(log)) {
    return { phase: 'error', message: 'Another build is running — try again' }
  }
  // A machine that cannot build, rather than a sketch that will not: say
  // which, so nobody hunts for a fault in a graph that is fine. The helper
  // refuses up front when the disk is too full; the rest are what the tools
  // print when a download or a write fails part way.
  if (/\[disk-space\]|No space left on device|ENOSPC|not enough space on the disk/i.test(log)) {
    return { phase: 'error', message: DISK_SPACE_MESSAGE }
  }
  if (/\*\*\* FAILED|\*\*\* .*failed|\[error\]|exit code: [1-9]/i.test(log)) {
    if (DOWNLOAD_FAILURE.test(log)) return { phase: 'error', message: 'Download failed — check the connection' }
    return failureStatus(log)
  }
  // Flash/RAM headroom parsed from the compile step (`[size] flash N% · ram M%`),
  // shown alongside the later phases; `[size-warning]` flags a tight fit.
  const sizeM = [...log.matchAll(/\[size\] flash (\d+)%/g)].pop()
  const sizeTag = sizeM ? ` · flash ${sizeM[1]}%${/\[size-warning\]/.test(log) ? ' ⚠' : ''}` : ''
  // How long the run took, as the helper formatted it (`[time] total 1m 04s`).
  // The last one wins: a show upload builds and flashes the player before it
  // starts pushing files, so a completed run can carry more than one.
  const timeM = [...log.matchAll(/\[time\] total ([^\n]+)/g)].pop()
  const elapsed = timeM ? timeM[1].trim() : undefined
  if (/Upload complete|All done|ready\.\n/i.test(log)) {
    return { phase: 'done', message: `Done${sizeTag}${elapsed ? ` · ${elapsed}` : ''}`, elapsed }
  }
  const upIdx = log.lastIndexOf('upload ===')
  if (upIdx >= 0) {
    const pcts = [...log.slice(upIdx).matchAll(ESPTOOL_PERCENT)]
    const raw = pcts.length ? Number(pcts[pcts.length - 1][1] ?? pcts[pcts.length - 1][2]) : undefined
    const p = raw == null || Number.isNaN(raw) ? undefined : Math.round(raw)
    return { phase: 'uploading', percent: p, message: p != null ? `Uploading ${p}%` : 'Uploading…' }
  }
  if (/compile ===/.test(log)) return { phase: 'compiling', message: `Compiling…${sizeTag}` }
  // Queued behind another build — the helper runs one build at a time, either
  // engine, and emits `[waiting]` while it holds. Checked after the
  // compile marker because a run that got the lock has moved past this.
  // A first build fetches its libraries before anything compiles (the helper's
  // `=== vendoring … ===` blocks): minutes in which "Working…" says nothing.
  // Whichever of the two the helper said last is what is happening now.
  const fetching = log.lastIndexOf('=== vendoring')
  const waiting = log.lastIndexOf('[waiting]')
  if (fetching > waiting) return { phase: 'working', message: 'Fetching libraries (first build)…' }
  if (waiting >= 0) return { phase: 'working', message: 'Queued behind another build…' }
  return { phase: 'working', message: 'Working…' }
}

/** The helper's own last line for each kind of run. */
export const UPLOAD_SUCCESS = /Upload complete/
export const SHOW_UPLOAD_SUCCESS = /All done/
export const CARD_WRITE_SUCCESS = /Card written/

/**
 * The status a finished run settles on. A failure or cancel the log names
 * wins; otherwise success needs the helper's own success line. A stream that
 * ended without one (a refusal, a dropped connection, a run the helper gave
 * up on) is not success, whatever phase it had reached.
 */
export function settledStatus(log: string, success: RegExp): UploadStatus {
  const status = parseStatus(log)
  if (status.phase === 'error' || status.phase === 'cancelled') return status
  if (success.test(log)) {
    return status.phase === 'done' ? status : { phase: 'done', message: 'Done', elapsed: status.elapsed }
  }
  return { phase: 'error', message: 'Ended without a result — see output' }
}

/** What a run that threw says: the helper's refusal reason, that it is
 *  unreachable (`fetch` rejects with a `TypeError` when nothing answers), or
 *  the error's own words. Never a guess. */
export function thrownStatus(err: unknown): UploadStatus {
  if (err instanceof DOMException && err.name === 'AbortError') return { phase: 'cancelled', message: 'Cancelled' }
  if (err instanceof HelperRefusedError) return { phase: 'error', message: `Refused — ${err.message}` }
  if (err instanceof TypeError) {
    return { phase: 'error', message: 'Build tools stopped responding', detail: buildToolsOfflineHint() }
  }
  const detail = err instanceof Error ? err.message : String(err)
  return { phase: 'error', message: 'Error — see output', ...(detail ? { detail } : {}) }
}

// ── Persistence ───────────────────────────────────────────────────────────────
const KEY = 'design-studio-for-fastled-upload'
interface Persisted { myBoards: string[]; selectedFqbn: string; selectedPort: string; customBoards: Board[]; cardReader: boolean; verboseOutput: boolean }
/** `flashedLink` is the link the cached sketch was generated against, so
 *  a re-upload records what it actually flashes rather than today's link. */
interface CachedSketchUpload { code: string; fqbnOpt?: string; flashedLink?: number }

function load(): Persisted {
  const fallback: Persisted = { myBoards: BOARDS.map((b) => b.fqbn), selectedFqbn: BOARDS[0].fqbn, selectedPort: '', customBoards: [], cardReader: false, verboseOutput: false }
  try {
    const v = localStorage.getItem(KEY)
    if (!v) return fallback
    const parsed = { ...fallback, ...(JSON.parse(v) as Partial<Persisted>) }
    // A custom board's core must also be selectable, so a stale save (e.g.
    // the board was removed elsewhere) doesn't leave `myBoards` pointing at
    // a core with nothing behind it.
    const customFqbns = new Set(parsed.customBoards.map((b) => b.fqbn))
    parsed.myBoards = parsed.myBoards.filter((f) => BOARDS.some((b) => b.fqbn === f) || customFqbns.has(f))
    return parsed
  } catch {
    return fallback
  }
}

/**
 * The project's upload-target key for the active board: the primary's slot
 * is always `PRIMARY_UPLOAD_TARGET_KEY` whatever the primary Board node is
 * called, so a project saved before multi-board still finds its one target.
 * The default active board is that key, which also means the graph store is
 * not consulted at module load, when it may still be mid-import.
 */
function activeUploadTargetKey(): string {
  const { activeBoardId } = useUiStore.getState()
  if (activeBoardId === PRIMARY_UPLOAD_TARGET_KEY) return activeBoardId
  return activeBoardId === primaryBoardId(rootGraphNodes(useGraphStore.getState()))
    ? PRIMARY_UPLOAD_TARGET_KEY
    : activeBoardId
}

/**
 * The active board's own node id, the key of its cached sketch. Not the upload
 * target's key: a cached sketch is wired to one Board node's pins, so it must
 * not pass to whichever board becomes primary when that node is deleted.
 */
function activeSketchKey(): string {
  const { activeBoardId } = useUiStore.getState()
  const boards = boardNodesIn(rootGraphNodes(useGraphStore.getState()))
  return (boards.find((board) => board.id === activeBoardId) ?? boards[0])?.id ?? activeBoardId
}

/** The sketch the project last uploaded to the active board, if any. */
export function lastSketchFor(
  state: Pick<UploadState, 'lastSketchByProject'>,
  projectId: string | null | undefined,
): CachedSketchUpload | undefined {
  return projectId ? state.lastSketchByProject[projectId]?.[activeSketchKey()] : undefined
}

/**
 * The flash size and serial route a build for the active board is given beside
 * its FQBN, which cannot say either. Read from that board's partition, as the
 * capacity check does: another Board node's facts would build for its module.
 */
function activeBoardBuildFacts(fqbn: string, port: SerialPort | undefined) {
  const { nodes } = boardPartitionOf(useGraphStore.getState(), useUiStore.getState().activeBoardId)
  return {
    // `esp32:esp32:esp32s3` is generic and resolves to the 8MB N8 board id, so
    // a 16MB part would otherwise build against half its flash.
    flashMb: selectedBoardFlashMb(nodes),
    // Only meaningful on a board that has both sockets; elsewhere the helper
    // ignores it, but there is no reason to send a claim we cannot make.
    usbCdcOnBoot: boardHasUsbCdc(fqbn)
      && resolveUsbCdcOnBoot(controllerSettings(nodes).serialRoute, port),
  }
}

/**
 * Where the active board's uploads go when the network is chosen: the board's
 * address and update password, null while its Network settings cannot be used,
 * or undefined for a USB upload.
 */
function activeNetworkTarget(overNetwork: boolean): WirelessTarget | null | undefined {
  if (!overNetwork) return undefined
  const { nodes } = boardPartitionOf(useGraphStore.getState(), useUiStore.getState().activeBoardId)
  return wirelessUpdatesIn(nodes) ? wirelessTargetIn(nodes) : undefined
}

function projectSelection(fallback: Persisted): Pick<UploadState, 'selectedFqbn' | 'selectedPort' | 'overNetwork'> {
  const { currentProjectId, projects } = useProjectStore.getState()
  const current = projects.find((project) => project.id === currentProjectId)
  const key = activeUploadTargetKey()
  const target = current?.uploadTargets?.[key]
  return {
    selectedFqbn: target?.selectedFqbn || fallback.selectedFqbn,
    // The last port used anywhere is a fair guess for the project's one board,
    // and a wrong one for a second board, which is a different device on a
    // different port: it starts with none, and the next scan picks a free one.
    selectedPort: target?.selectedPort || (key === PRIMARY_UPLOAD_TARGET_KEY ? fallback.selectedPort : ''),
    overNetwork: target?.overNetwork === true,
  }
}

/** Ports another board of this project last uploaded through. */
function portsOfOtherBoards(): Set<string> {
  const { currentProjectId, projects } = useProjectStore.getState()
  const targets = projects.find((project) => project.id === currentProjectId)?.uploadTargets ?? {}
  const key = activeUploadTargetKey()
  return new Set(Object.entries(targets)
    .filter(([board, target]) => board !== key && target?.selectedPort)
    .map(([, target]) => target!.selectedPort))
}

function persistFallback(s: Pick<UploadState, 'myBoards' | 'selectedFqbn' | 'selectedPort' | 'customBoards' | 'cardReader' | 'verboseOutput'>) {
  persistedPrefs = {
    myBoards: s.myBoards, selectedFqbn: s.selectedFqbn, selectedPort: s.selectedPort,
    customBoards: s.customBoards, cardReader: s.cardReader, verboseOutput: s.verboseOutput,
  }
  try { localStorage.setItem(KEY, JSON.stringify(persistedPrefs)) } catch { /* quota */ }
}

/**
 * A pause in the upload while the user physically moves the SD card.
 *
 * `insert` also carries the drive list and needs one chosen; `reinsert` is an
 * acknowledgement, since by then the card is out of the reader and there is
 * nothing left to enumerate.
 */
export interface SdPrompt {
  stage: 'insert' | 'reinsert'
  /** What the copy will write, so the dialog can say so before it happens. */
  fileCount: number
  totalBytes: number
}

// ── Store ─────────────────────────────────────────────────────────────────────
export interface UploadState {
  // helper / hardware
  helper: BackendHealth | null | undefined   // undefined = still probing
  ports: SerialPort[]
  /** Whether a port scan has returned since startup. Until one has, an empty
   *  `ports` means "not asked yet" rather than "no board connected". */
  portsScanned: boolean
  installedCores: string[]
  // selection (persisted)
  myBoards: string[]
  selectedFqbn: string
  selectedPort: string
  /** Upload over the network instead of through `selectedPort`. Counts only
   *  while the active board has Wireless updates on. */
  overNetwork: boolean
  /** User-added boards (custom board-manager URL), merged with the built-in
   *  catalogue by `allBoards()`/`boardByFqbn()`. */
  customBoards: Board[]
  /** By project, then by the Board node the sketch was uploaded to. */
  lastSketchByProject: Record<string, Record<string, CachedSketchUpload>>
  // core-update check (arduino-cli engine only)
  checkingUpdates: boolean
  availableUpdates: CoreUpdate[]
  updatesPopupOpen: boolean
  // run state
  busy: boolean
  /** When the run in progress began (`Date.now()`), or null between runs. Set
   *  by the `busy` subscriber at the foot of this file, so every kind of run
   *  has it and no action has to remember to. */
  runStartedAt: number | null
  status: UploadStatus
  /** Whether the run `status` describes is the project itself, rather than a
   *  bench instrument flashed in its place (a wiring test, touch calibration)
   *  — the ones uploaded with `cache: false`. */
  statusIsProject: boolean
  log: string
  serialLog: string
  serialConnected: boolean
  serialError: string
  serialBaud: number
  // overlays
  boardPopupOpen: boolean
  /** Board profile id whose pinout view is open, or null. Holds the id rather
   *  than a boolean so the view survives a board change underneath it. */
  pinoutProfileId: string | null
  setupWizardOpen: boolean
  deployPopupOpen: boolean
  cliPopupOpen: boolean
  consoleOpen: boolean
  codeViewOpen: boolean
  /** LED output whose node-local Setup/Upload button opened the overlay. */
  activeOutputNodeId: string | null

  // helper / hardware
  refreshHelper: () => Promise<void>
  /** Ask the helper whether it still answers, opening no port: what the app
   *  repeats while it runs, so a helper that stops or comes back is noticed.
   *  Coming back rescans the ports and cores. Skipped during an upload. */
  probeHelper: () => Promise<void>
  refreshPorts: () => Promise<void>
  /** A quick presence check (no port opened), for polling while the Upload tab
   *  is open: an unplugged board stops reading as connected. */
  checkPorts: () => Promise<void>
  refreshCores: () => Promise<void>
  /** Switch the helper's build engine. `fbuild` manages its own per-board
   *  toolchains; `arduino-cli` additionally supports custom boards-by-URL and
   *  core update checks. Only takes effect when that engine's binary exists. */
  setEngine: (engine: 'fbuild' | 'arduino-cli') => Promise<void>
  // selection
  setMyBoards: (fqbns: string[]) => void
  toggleBoard: (fqbn: string) => void
  setSelectedFqbn: (fqbn: string) => void
  setSelectedPort: (port: string) => void
  setOverNetwork: (overNetwork: boolean) => void
  /** Reload `selectedFqbn`/`selectedPort` for the board the user switched
   *  to. Runs on every active-board change; see docs/design/multi-board.md. */
  syncSelectionToActiveBoard: () => void
  // custom boards (add-by-URL)
  addCustomBoard: (input: { label: string; fqbn: string; core: string; boardUrl: string }) => { ok: boolean; error?: string }
  removeCustomBoard: (fqbn: string) => void
  // overlays
  openBoardPopup: () => void
  closeBoardPopup: () => void
  openPinout: (profileId: string) => void
  closePinout: () => void
  openSetupWizard: (nodeId?: string) => void
  closeSetupWizard: () => void
  openDeployPopup: (nodeId?: string) => void
  closeDeployPopup: () => void
  openCliPopup: () => void
  closeCliPopup: () => void
  openConsole: () => void
  closeConsole: () => void
  openCodeView: () => void
  closeCodeView: () => void
  // logging
  appendLog: (chunk: string) => void
  clearLog: () => void
  startSerial: () => Promise<void>
  stopSerial: () => void
  clearSerialLog: () => void
  setSerialBaud: (baud: number) => void
  // actions
  // `fqbnOpt` is an optional FQBN board option appended at upload time (e.g.
  // 'PSRAM=opi' when the MatrixOutput "Use PSRAM" toggle is on).
  // `cache: false` skips saving this sketch as the project's "re-upload last
  // sketch" target — used for one-off flashes like the live-stream receiver,
  // which shouldn't clobber the cached pattern sketch.
  // `flashedLink` overrides the board link the sketch was generated
  // against, for a re-upload of a cached sketch.
  // `streamReceiver` is the signature of a Stream Receiver sketch, recorded
  // against the port so Live Stream knows the board can take its frames.
  /** Resolves true only when the board was flashed. */
  runUpload: (code: string, fqbnOpt?: string, opts?: { cache?: boolean; reuseCompiled?: boolean; flashedLink?: number; streamReceiver?: string }) => Promise<boolean>
  runLastUpload: () => Promise<void>
  runShowUpload: (payload: { player: string; files: ShowUploadFile[]; fqbnOpt?: string }) => Promise<void>

  /** Whether the user has a card reader — persisted, because it describes their
   *  desk rather than this upload. Chooses the card-reader path over serial. */
  cardReader: boolean
  /** Show the toolchain's own chatter in the output console, not just the
   *  build's. Persisted, because whether someone wants compiler warnings is a
   *  standing preference rather than a per-upload one. */
  verboseOutput: boolean
  setCardReader: (on: boolean) => void
  setVerboseOutput: (on: boolean) => void
  cancelUpload: () => Promise<void>
  /** The open card-swap prompt, or null. Driven by `runShowUpload`. */
  sdPrompt: SdPrompt | null
  /** Answer the open prompt: a drive path to continue, or null to cancel. */
  resolveSdPrompt: (drive: string | null) => void
  exportIno: (code: string, filename?: string) => void
  /** Download `code` as a PlatformIO project for the selected board: one ZIP
   *  holding `platformio.ini`, the pinned libraries and the sketch. Needs no
   *  helper, like `exportIno`. */
  exportPlatformio: (code: string, fqbnOpt?: string) => void
  /** Compile `code` and download the firmware image it produces. The
   *  compile streams into the output console, same as an upload. */
  exportBinary: (code: string, fqbnOpt?: string) => Promise<void>
  locate: (path: string) => Promise<{ ok: boolean; error?: string }>
  installCli: () => Promise<void>
  installCore: (core: string) => Promise<void>
  // core updates (arduino-cli engine only)
  checkForUpdates: () => Promise<void>
  closeUpdatesPopup: () => void
  upgradeCores: (cores?: string[]) => Promise<void>
}

// Resolves the open card-swap prompt. Module-level rather than store state
// for the same reason uiStore's dialog resolver is: a function in a Zustand
// store would be compared by identity on every render.
let sdPromptResolver: ((drive: string | null) => void) | null = null

let persistedPrefs = load()
const initialSelection = projectSelection(persistedPrefs)
let serialController: AbortController | null = null

// "Done" and "Cancelled" stick around long enough to be noticed, then quietly
// revert to the normal idle button. A failure does not: five seconds is less
// time than it takes to look up from the board, and what went wrong is the one
// status that has to be read. It stays until the next run or until the log is
// cleared.
export const STATUS_RESET_MS = 5000
type PassingPhase = 'done' | 'cancelled'

function isPassingPhase(phase: UploadPhase): phase is PassingPhase {
  return phase === 'done' || phase === 'cancelled'
}
let statusResetTimer: ReturnType<typeof setTimeout> | null = null

function clearStatusReset() {
  if (!statusResetTimer) return
  clearTimeout(statusResetTimer)
  statusResetTimer = null
}

function scheduleStatusReset(
  set: (partial: Partial<UploadState>) => void,
  get: () => UploadState,
  phase: PassingPhase,
) {
  clearStatusReset()
  statusResetTimer = setTimeout(() => {
    statusResetTimer = null
    if (get().status.phase === phase) set({ status: IDLE })
  }, STATUS_RESET_MS)
}

/**
 * Port and target pairs the user has already been told do not match, and
 * pressed Upload on again: their word that the project's board is right. The
 * check reads the family from the board id, which an unusual id can defeat,
 * so it must never be able to trap someone.
 */
const chipMismatchAccepted = new Set<string>()

/**
 * Ask the board on `port` what chip it is before anything is built. Returns
 * true when the upload was stopped because another chip answered; the caller
 * returns. A board that does not answer stops nothing.
 */
async function stoppedByWrongChip(
  fqbn: string,
  port: string,
  set: (partial: Partial<UploadState>) => void,
  get: () => UploadState,
): Promise<boolean> {
  if (!chipCheckApplies(fqbn)) return false
  const key = `${port}|${fqbn}`
  if (chipMismatchAccepted.has(key)) return false
  set({ status: { phase: 'working', message: 'Checking the board…' } })
  const mismatch = chipMismatch(await detectChip(port), fqbn)
  if (!mismatch) return false
  chipMismatchAccepted.add(key)
  get().appendLog(chipMismatchMessage(mismatch, port))
  set({
    status: { phase: 'error', message: `Wrong board: ${port} is ${/^E/i.test(mismatch.detected) ? 'an' : 'a'} ${mismatch.detected}` },
    consoleOpen: true,
  })
  return true
}

function saveProjectSelection(selectedFqbn: string, selectedPort: string, overNetwork?: boolean) {
  useProjectStore.getState().setProjectUploadTarget(activeUploadTargetKey(), { selectedFqbn, selectedPort, overNetwork })
}

/**
 * The board link the project's firmware is generated against right now:
 * read when an upload starts, because the graph can change while it runs.
 */
function currentLinkFingerprint(): number {
  const state = useGraphStore.getState()
  return boardLinkFingerprint(rootGraphNodes(state), rootGraphEdges(state))
}

/**
 * The board link a board now runs, once a project upload to it succeeds. The
 * Upload tab reads it back to say which other linked boards are behind
 * (`boardLinkUploadNotes`). One-off flashes (the wiring test, the stream
 * receiver, calibration) record nothing: they are not the project's firmware,
 * and the next project upload records again.
 */
function recordFlashedLink(boardKey: string, selectedFqbn: string, selectedPort: string, flashedLink: number) {
  useProjectStore.getState().setProjectUploadTarget(boardKey, { selectedFqbn, selectedPort, flashedLink })
}

/**
 * A finished port scan. Defaults to the first detected port when nothing is
 * chosen, or when the selected one has disappeared (a board re-enumerated on
 * another port after a replug); otherwise `selectedPort` keeps pointing at a
 * port that no longer exists while the <select> silently shows the first
 * option, so it looks right while uploads still target the stale one. Never
 * a port another board of the project uploads through: with two boards
 * plugged in, the first port is as likely to be the other board, and
 * flashing it would put this board's sketch on the wrong controller.
 */
function applyPortScan(ports: SerialPort[]) {
  useUploadStore.setState({ ports, portsScanned: true })
  const { selectedPort, setSelectedPort } = useUploadStore.getState()
  if (selectedPort && ports.some((port) => port.address === selectedPort)) return
  const taken = portsOfOtherBoards()
  const free = ports.find((port) => !taken.has(port.address))
  if (free) setSelectedPort(free.address)
}

/**
 * The serial monitor reads the port it was opened on, while everything that
 * shows its stream names the selected one. When the selection moves, stop it
 * and drop the old board's telemetry rather than show it as the new board's.
 */
function stopSerialForPortChange(
  port: string,
  set: (partial: Partial<UploadState>) => void,
  get: () => UploadState,
) {
  const { serialConnected, selectedPort, serialLog, stopSerial } = get()
  if (!serialConnected || port === selectedPort) return
  stopSerial()
  useDeviceTelemetryStore.getState().reset()
  set({
    serialError: '',
    serialLog: `${serialLog}[monitor stopped: the port changed from ${selectedPort}]\n`,
  })
}

/** How long Cancel waits for the helper to end the run's stream itself. */
export const CANCEL_GRACE_MS = 10_000

/**
 * The fetch of the upload, show upload, card write or export in progress.
 * Cancel stops the run on the helper (`cancelBuild`), which ends the stream;
 * this is aborted only when that has not happened within `CANCEL_GRACE_MS`, so
 * a helper that stopped answering cannot leave the app busy for good.
 */
let activeRun: AbortController | null = null

function beginRun(): AbortController {
  activeRun = new AbortController()
  return activeRun
}

function endRun(run: AbortController) {
  if (activeRun === run) activeRun = null
}

/** True while an upload, show upload, card write or export is running. */
export function helperRunActive(): boolean {
  return activeRun !== null
}

/**
 * Asks before the page closes mid-run. In the macOS and Linux desktop app,
 * closing the window ends the helper and the run with it; a board stopped
 * mid-flash may need flashing again. The Windows window asks from the
 * launcher instead, where WebView2 does not run this.
 */
function confirmUnloadDuringRun(event: BeforeUnloadEvent) {
  if (!helperRunActive()) return
  event.preventDefault()
  event.returnValue = ''
}

/** The health probe in flight: a helper that accepts but never answers would
 *  otherwise collect one waiting probe per poll. */
let helperProbe: Promise<BackendHealth | null> | null = null

/**
 * A port listing the helper did not answer. The helper is offline, not the
 * board unplugged: the Upload tab says so and offers a retry, and the port
 * list is left as it was until the helper answers again.
 */
function helperStoppedAnswering() {
  if (useUploadStore.getState().busy) return
  useUploadStore.setState({ helper: null })
}

export const useUploadStore = create<UploadState>((set, get) => ({
  helper: undefined,
  ports: [],
  portsScanned: false,
  installedCores: [],
  myBoards: persistedPrefs.myBoards,
  selectedFqbn: initialSelection.selectedFqbn,
  selectedPort: initialSelection.selectedPort,
  overNetwork: initialSelection.overNetwork,
  customBoards: persistedPrefs.customBoards,
  cardReader: persistedPrefs.cardReader,
  verboseOutput: persistedPrefs.verboseOutput,
  sdPrompt: null,
  lastSketchByProject: {},
  checkingUpdates: false,
  availableUpdates: [],
  updatesPopupOpen: false,
  busy: false,
  runStartedAt: null,
  status: IDLE,
  statusIsProject: true,
  log: '',
  serialLog: '',
  serialConnected: false,
  serialError: '',
  serialBaud: 115200,
  boardPopupOpen: false,
  pinoutProfileId: null,
  setupWizardOpen: false,
  deployPopupOpen: false,
  cliPopupOpen: false,
  consoleOpen: false,
  codeViewOpen: false,
  activeOutputNodeId: null,

  refreshHelper: async () => {
    const h = await checkBackend()
    set({ helper: h })
    // Ports/cores enumeration degrades gracefully on its own (empty lists), so
    // just gate on the helper being reachable at all, not on a specific engine.
    if (h?.ok) { get().refreshPorts(); get().refreshCores() }
  },

  setEngine: async (engine) => {
    if (get().busy) return
    const res = await requestSetEngine(engine)
    if (res.ok) await get().refreshHelper()
  },

  probeHelper: async () => {
    if (get().busy || helperProbe) return
    const before = get().helper
    helperProbe = checkBackend()
    let h: BackendHealth | null
    try { h = await helperProbe } finally { helperProbe = null }
    if (get().busy) return
    set({ helper: h })
    // Back from offline: the port and core lists are stale or empty.
    if (h?.ok && !before?.ok) { void get().refreshPorts(); void get().refreshCores() }
  },

  refreshPorts: async () => {
    const ports = await listPorts()
    if (ports === null) { helperStoppedAnswering(); return }
    applyPortScan(ports)
  },

  checkPorts: async () => {
    if (get().busy) return
    if (!get().helper?.ok) { await get().probeHelper(); return }
    const quick = await listPorts(true)
    if (quick === null) { helperStoppedAnswering(); return }
    // Presence from the OS; the names and board matches the last full scan
    // found stay with the ports that are still there.
    const named = new Map(get().ports.map((port) => [port.address, port]))
    const ports = quick.map((port) => {
      const known = named.get(port.address)
      return known ? { ...port, label: known.label, boards: known.boards } : port
    })
    // An unchanged list keeps its array, so nothing reading it re-renders on
    // every poll; the selection is still checked against it.
    const same = get().portsScanned && ports.length === get().ports.length
      && ports.every((port, index) => port.address === get().ports[index]?.address)
    applyPortScan(same ? get().ports : ports)
  },

  refreshCores: async () => set({ installedCores: await listCores() }),

  setMyBoards: (fqbns) => { set({ myBoards: fqbns }); persistFallback({ ...get(), myBoards: fqbns }) },
  toggleBoard: (fqbn) => {
    const has = get().myBoards.includes(fqbn)
    const myBoards = has ? get().myBoards.filter((f) => f !== fqbn) : [...get().myBoards, fqbn]
    // Keep the active selection valid.
    let selectedFqbn = get().selectedFqbn
    if (!myBoards.includes(selectedFqbn)) selectedFqbn = myBoards[0] ?? ''
    const selectedPort = get().selectedPort
    set({ myBoards, selectedFqbn })
    persistFallback({ ...get(), myBoards, selectedFqbn, selectedPort })
    saveProjectSelection(selectedFqbn, selectedPort)
  },
  setSelectedFqbn: (fqbn) => {
    const selectedPort = get().selectedPort
    set({ selectedFqbn: fqbn })
    persistFallback({ ...get(), selectedFqbn: fqbn, selectedPort })
    saveProjectSelection(fqbn, selectedPort)
  },
  addCustomBoard: ({ label, fqbn, core, boardUrl }) => {
    const l = label.trim(), f = fqbn.trim(), c = core.trim(), u = boardUrl.trim()
    if (!l || !f || !c || !u) return { ok: false, error: 'Label, FQBN, core, and board URL are all required.' }
    if (BOARDS.some((b) => b.fqbn === f) || get().customBoards.some((b) => b.fqbn === f)) {
      return { ok: false, error: `A board with FQBN "${f}" already exists.` }
    }
    const board: Board = { label: l, fqbn: f, core: c, boardUrl: u, thirdParty: true }
    const customBoards = [...get().customBoards, board]
    const myBoards = [...get().myBoards, f]
    set({ customBoards, myBoards })
    persistFallback({ ...get(), customBoards, myBoards })
    return { ok: true }
  },
  removeCustomBoard: (fqbn) => {
    const customBoards = get().customBoards.filter((b) => b.fqbn !== fqbn)
    const myBoards = get().myBoards.filter((f) => f !== fqbn)
    let selectedFqbn = get().selectedFqbn
    if (selectedFqbn === fqbn) selectedFqbn = myBoards[0] ?? ''
    const selectedPort = get().selectedPort
    set({ customBoards, myBoards, selectedFqbn })
    persistFallback({ ...get(), customBoards, myBoards, selectedFqbn, selectedPort })
    saveProjectSelection(selectedFqbn, selectedPort)
  },
  syncSelectionToActiveBoard: () => {
    const next = projectSelection(persistedPrefs)
    const current = get()
    if (current.selectedFqbn === next.selectedFqbn && current.selectedPort === next.selectedPort
      && current.overNetwork === next.overNetwork) return
    stopSerialForPortChange(next.selectedPort, set, get)
    set(next)
  },
  setSelectedPort: (port) => {
    const selectedFqbn = get().selectedFqbn
    stopSerialForPortChange(port, set, get)
    set({ selectedPort: port })
    persistFallback({ ...get(), selectedFqbn, selectedPort: port })
    saveProjectSelection(selectedFqbn, port)
  },
  setOverNetwork: (overNetwork) => {
    set({ overNetwork })
    saveProjectSelection(get().selectedFqbn, get().selectedPort, overNetwork)
  },

  openBoardPopup: () => { set({ boardPopupOpen: true }); get().refreshPorts(); get().refreshCores() },
  closeBoardPopup: () => set({ boardPopupOpen: false }),
  openPinout: (profileId) => set({ pinoutProfileId: profileId }),
  closePinout: () => set({ pinoutProfileId: null }),
  openSetupWizard: (nodeId) => { set({ setupWizardOpen: true, activeOutputNodeId: nodeId ?? null }); get().refreshPorts(); get().refreshCores() },
  closeSetupWizard: () => set({ setupWizardOpen: false }),
  openDeployPopup: (nodeId) => { set({ deployPopupOpen: true, activeOutputNodeId: nodeId ?? null }); get().refreshPorts(); get().refreshCores() },
  closeDeployPopup: () => set({ deployPopupOpen: false }),
  openCliPopup: () => set({ cliPopupOpen: true, boardPopupOpen: false }),
  closeCliPopup: () => set({ cliPopupOpen: false }),
  openConsole: () => set({ consoleOpen: true }),
  closeConsole: () => { get().stopSerial(); set({ consoleOpen: false }) },
  openCodeView: () => set({ codeViewOpen: true }),
  closeCodeView: () => set({ codeViewOpen: false }),

  appendLog: (chunk) => set((s) => ({ log: (s.log + chunk).slice(-60000) })),
  // Clearing the log is also how a failure is dismissed: its status would
  // otherwise point at output that is no longer there.
  clearLog: () => set((s) => ({ log: '', ...(s.status.phase === 'error' && !s.busy ? { status: IDLE } : {}) })),
  clearSerialLog: () => set({ serialLog: '' }),
  setSerialBaud: (serialBaud) => set({ serialBaud }),
  stopSerial: () => {
    serialController?.abort()
    serialController = null
    set({ serialConnected: false })
  },
  startSerial: async () => {
    const { selectedPort, serialBaud, busy, serialConnected } = get()
    if (!selectedPort || busy || serialConnected) return
    serialController?.abort()
    const controller = new AbortController()
    serialController = controller
    set({ serialConnected: true, serialError: '' })
    // One reader, two consumers. The helper holds the port exclusively, so the
    // telemetry card cannot open its own connection beside this one — it is fed
    // from here instead. A fresh connection is a fresh measurement.
    useDeviceTelemetryStore.getState().reset()
    try {
      await monitorSerial(selectedPort, serialBaud, (chunk) => {
        useDeviceTelemetryStore.getState().ingest(chunk)
        set((s) => ({ serialLog: (s.serialLog + chunk).slice(-60000) }))
      }, controller.signal)
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err)
        set((s) => ({ serialError: message, serialLog: `${s.serialLog}[error] ${message}\n` }))
      }
    } finally {
      // Only for this connection: a stopped one can finish after a newer one
      // has opened, and `stopSerial` has already said it is closed.
      if (serialController === controller) {
        serialController = null
        set({ serialConnected: false })
      }
    }
  },

  runUpload: async (code, fqbnOpt, opts) => {
    const { selectedFqbn, selectedPort, busy, helper } = get()
    if (busy) return false
    if (!engineReady(helper)) { set({ cliPopupOpen: true }); return false }
    const network = activeNetworkTarget(get().overNetwork)
    if (network === null || (network === undefined && !selectedPort)) { set({ boardPopupOpen: true }); return false }
    clearStatusReset()
    if (network && opts?.cache === false) {
      // Sent this way it would be the last program the board could take: a
      // one-off sketch does not listen for the next one.
      set({ statusIsProject: false, status: {
        phase: 'error', message: 'This one needs the USB port',
        detail: 'Tests and the Stream Receiver do not take wireless updates. Connect the board and choose its USB port.',
      } })
      return false
    }
    const destination = network ? `${network.host} over the network` : selectedPort
    // The board only has one serial port — a live stream and a compile+flash
    // can't hold it at once, so an upload always wins and reclaims it.
    useStreamStore.getState().stop()
    const currentProjectId = useProjectStore.getState().currentProjectId
    const projectUpload = opts?.cache !== false
    const boardKey = activeUploadTargetKey()
    const flashedLink = opts?.flashedLink ?? currentLinkFingerprint()
    // Read with the board and port above, before any await can see another
    // board made active.
    const { flashMb, usbCdcOnBoot } = activeBoardBuildFacts(
      selectedFqbn, get().ports.find((port) => port.address === selectedPort))
    if (currentProjectId && projectUpload) {
      const sketchKey = activeSketchKey()
      set((s) => ({
        lastSketchByProject: {
          ...s.lastSketchByProject,
          [currentProjectId]: {
            ...s.lastSketchByProject[currentProjectId],
            [sketchKey]: { code, fqbnOpt, flashedLink },
          },
        },
      }))
    }
    get().stopSerial()
    const fqbn = fqbnOpt ? `${selectedFqbn}:${fqbnOpt}` : selectedFqbn
    set({
      busy: true, log: `Uploading to ${destination} (${fqbn})…\n`,
      status: { phase: opts?.reuseCompiled ? 'uploading' : 'working', message: opts?.reuseCompiled ? 'Uploading…' : 'Starting…' }, statusIsProject: opts?.cache !== false,
    })
    const run = beginRun()
    try {
      if (!network && await stoppedByWrongChip(selectedFqbn, selectedPort, set, get)) return false
      await uploadSketch(code, fqbn, selectedPort, (chunk) => {
        const log = (get().log + chunk).slice(-60000)
        const status = parseStatus(log)
        set({ log, status })
        if (status.phase === 'error') set({ consoleOpen: true })
      }, run.signal, flashMb, usbCdcOnBoot, opts?.reuseCompiled, network)
      // Settle on a terminal status from the full log: success needs the
      // helper's own success line, not merely the absence of an error.
      const settled = settledStatus(get().log, UPLOAD_SUCCESS)
      set({ status: settled })
      // The board now runs this sketch, so its timed nodes are the ones a
      // `top` report counts.
      if (settled.phase === 'done') useDeviceTelemetryStore.getState().setNodeLabels(telemetryNodeLabels(code))
      if (settled.phase === 'done' && projectUpload) recordFlashedLink(boardKey, selectedFqbn, selectedPort, flashedLink)
      if (settled.phase === 'done' && !network) useStreamReceiverRecord.getState().recordFlash(selectedPort, opts?.streamReceiver ?? null)
      // Pop the output/serial console open whenever an upload finishes, not
      // just on failure, so the result is always visible without an extra click.
      set({ consoleOpen: true })
      return settled.phase === 'done'
    } catch (err) {
      get().appendLog(`\n[error] ${err instanceof Error ? err.message : err}\n`)
      set({ status: thrownStatus(err), consoleOpen: true })
      return false
    } finally {
      endRun(run)
      set({ busy: false })
      const phase = get().status.phase
      if (isPassingPhase(phase)) scheduleStatusReset(set, get, phase)
    }
  },

  runLastUpload: async () => {
    const currentProjectId = useProjectStore.getState().currentProjectId
    const cached = lastSketchFor(get(), currentProjectId)
    if (!cached) return
    await get().runUpload(cached.code, cached.fqbnOpt, { flashedLink: cached.flashedLink })
  },

  setCardReader: (on) => { set({ cardReader: on }); persistFallback({ ...get(), cardReader: on }) },

  setVerboseOutput: (on) => { set({ verboseOutput: on }); persistFallback({ ...get(), verboseOutput: on }) },

  cancelUpload: async () => {
    if (!get().busy) return
    // Say so immediately: the helper still has to kill the process tree and
    // drain the stream, and a button that looks inert until then invites a
    // second press.
    set({ status: { phase: 'cancelled', message: 'Cancelling…' } })
    const run = activeRun
    const stopping = await cancelBuild()
    if (!run) return
    // Nothing running on the helper yet (the board check, or a request still
    // on its way): stop the run here. A run the helper is stopping ends its
    // own stream; give it time before giving up on it.
    if (!stopping) {
      run.abort()
      // The card may have been asked for since; nothing else ends that wait.
      get().resolveSdPrompt(null)
      return
    }
    setTimeout(() => { if (activeRun === run) run.abort() }, CANCEL_GRACE_MS)
  },

  resolveSdPrompt: (drive) => {
    sdPromptResolver?.(drive)
    sdPromptResolver = null
    set({ sdPrompt: null })
  },

  runShowUpload: async (payload) => {
    const { selectedFqbn, selectedPort, busy, helper, cardReader } = get()
    if (busy) return
    if (!engineReady(helper)) { set({ cliPopupOpen: true }); return }
    const network = activeNetworkTarget(get().overNetwork)
    if (network === null || (network === undefined && !selectedPort)) { set({ boardPopupOpen: true }); return }
    clearStatusReset()
    set({ statusIsProject: true })
    if (network && payload.files.length > 0 && !cardReader) {
      set({ status: {
        phase: 'error', message: 'The SD card needs the USB port',
        detail: 'Songs and shows are written to the card over USB. Choose the board’s USB port, or turn on the card reader option and write the card on this computer.',
      } })
      return
    }
    get().stopSerial()
    useStreamStore.getState().stop()
    const boardKey = activeUploadTargetKey()
    const flashedLink = currentLinkFingerprint()

    const onLog = (chunk: string) => {
      const log = (get().log + chunk).slice(-60000)
      const status = parseStatus(log)
      set({ log, status })
      if (status.phase === 'error') set({ consoleOpen: true })
    }

    /* Pause the upload while the user moves the card. Resolves to the chosen
     * drive, or null if they cancelled.
     *
     * The dialog finds the drives itself, and keeps looking: it is asking the
     * user to plug something in *now*, so a list gathered here would be a
     * snapshot from before they were asked — and empty nearly every time. */
    const askForCard = (stage: 'insert' | 'reinsert') => {
      const totalBytes = payload.files.reduce((n, f) => n + f.data.size, 0)
      set({ sdPrompt: { stage, fileCount: payload.files.length, totalBytes } })
      return new Promise<string | null>((resolve) => { sdPromptResolver = resolve })
    }

    const showFqbn = payload.fqbnOpt ? `${selectedFqbn}:${payload.fqbnOpt}` : selectedFqbn
    // Show uploads build a different sketch through a multipart endpoint, but
    // they target the same physical controller as ordinary uploads. Carry the
    // Board node's hardware facts through explicitly so native-USB serial does
    // not silently fall back to UART0 and a known larger flash module does not
    // fall back to the generic board manifest.
    const { flashMb, usbCdcOnBoot } = activeBoardBuildFacts(
      selectedFqbn, get().ports.find((port) => port.address === selectedPort))
    set({
      busy: true,
      consoleOpen: true,
      log: `Uploading show to ${network ? `${network.host} over the network` : selectedPort} (${showFqbn})…\n`,
      status: { phase: 'working', message: 'Uploading…' },
    })
    const run = beginRun()
    try {
      // Before the card is asked for: a show built for the wrong chip would
      // otherwise fail after the files were written.
      if (!network && await stoppedByWrongChip(selectedFqbn, selectedPort, set, get)) return
      // The card-reader path writes the files directly and then flashes the
      // player with nothing to transfer. It is offered rather than chosen for
      // the user because only they know whether a reader is on the desk — and
      // a wrong guess here is minutes of serial transfer, or a dialog asking
      // for hardware that isn't there. With nothing to write (a Bluetooth
      // player) there is no card to ask for.
      let viaReader = false
      if (cardReader && payload.files.length > 0) {
        // Compile the player before asking for the card.
        //
        // On the serial path the build already happens first, so a player that
        // will not fit costs one compile to discover. Here the flash comes
        // last — after two card swaps — so without this the user does the
        // whole dance and *then* learns the design overflows DRAM. The live
        // capacity meter measures this same player sketch
        // (`buildShowPlayerForMeasurement`) and the Upload button is disabled
        // on its overflow, but a meter not yet run or gone stale says nothing,
        // so the check is repeated here as the last word before the swap.
        //
        // It is close to free on the success path — the real build that
        // follows compiles identical source and hits the engine's cache.
        get().appendLog('\n=== Checking the player fits ===\n')
        try {
          const fit = await compileCheck(payload.player, showFqbn, run.signal, flashMb, usbCdcOnBoot, 'player')
          if (!fit.ok) {
            get().appendLog(
              fit.overflow
                ? '\n*** The player will not fit on this board — nothing was written or flashed ***\n'
                  + '  Remove patterns from the collection or reduce the matrix size.\n'
                : `\n*** Could not build the player — nothing was written or flashed ***\n${fit.error ?? ''}\n`,
            )
            // A full disk or a failed download is named; anything else is the build.
            const failed = parseStatus(`*** FAILED ***\n${fit.error ?? ''}`)
            const reason = failed.message === 'Error — see output' ? 'Build failed' : failed.message
            set({ status: { phase: 'error', message: fit.overflow ? "Won't fit" : reason }, consoleOpen: true })
            return
          }
          get().appendLog('  Fits — asking for the card.\n')
        } catch (error) {
          if (run.signal.aborted) {
            void cancelCompileCheck()
            throw error
          }
          // The helper went away mid-check. Fall through rather than block:
          // the real build is about to run anyway and will report properly.
          get().appendLog('  [warn] could not pre-check the player; continuing.\n')
        }

        const drive = await askForCard('insert')
        if (drive === null) {
          // Cancelling the card swap cancels the upload. Falling through to
          // serial instead would silently do the slow thing they opted out of.
          set({ status: { phase: 'idle', message: '' } })
          get().appendLog('\nCancelled — nothing was written or flashed.\n')
          return
        }
        await copyToSdCard({ drive, files: payload.files }, onLog, run.signal)
        const written = settledStatus(get().log, CARD_WRITE_SUCCESS)
        if (written.phase !== 'done') {
          set({ status: written.phase === 'cancelled' ? written : { phase: 'error', message: 'Card write failed' }, consoleOpen: true })
          return
        }
        // Acknowledgement only — the flash needs the board, not the card, but
        // a player that boots without one has nothing to play.
        await askForCard('reinsert')
        viaReader = true
      }

      await uploadShow(
        {
          fqbn: showFqbn,
          port: selectedPort,
          network,
          player: payload.player,
          flashMb,
          usbCdcOnBoot,
          // Already written by hand — the flash is all that is left.
          files: viaReader ? [] : payload.files,
        },
        onLog,
        run.signal,
      )
      const final = settledStatus(get().log, SHOW_UPLOAD_SUCCESS)
      set({ status: final })
      if (final.phase === 'done') {
        // A show or player sketch times no nodes.
        useDeviceTelemetryStore.getState().setNodeLabels([])
        recordFlashedLink(boardKey, selectedFqbn, selectedPort, flashedLink)
        if (!network) useStreamReceiverRecord.getState().recordFlash(selectedPort, null)
      }
    } catch (err) {
      get().appendLog(`\n[error] ${err instanceof Error ? err.message : err}\n`)
      set({ status: thrownStatus(err), consoleOpen: true })
    } finally {
      endRun(run)
      sdPromptResolver = null
      set({ busy: false, sdPrompt: null })
      const phase = get().status.phase
      if (isPassingPhase(phase)) scheduleStatusReset(set, get, phase)
    }
  },

  exportIno: (code, filename = 'fastled_pattern.ino') => {
    const blob = new Blob([code], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  },

  exportPlatformio: (code, fqbnOpt) => {
    const { selectedFqbn, selectedPort, ports } = get()
    const board = boardByFqbn(selectedFqbn)
    const project = platformioProject({
      code,
      fqbn: fqbnOpt ? `${selectedFqbn}:${fqbnOpt}` : selectedFqbn,
      ...activeBoardBuildFacts(selectedFqbn, ports.find((port) => port.address === selectedPort)),
      projectName: useProjectStore.getState().projects
        .find((entry) => entry.id === useProjectStore.getState().currentProjectId)?.name,
      boardLabel: board?.label,
      appVersion: __APP_VERSION__,
    })
    if (!project) {
      useUiStore.getState().setStatus(platformioExportBlocker(selectedFqbn, board?.label) ?? '', 'error')
      return
    }
    const archive = zipStore(Object.fromEntries(
      Object.entries(project.files).map(([path, text]) => [`${project.name}/${path}`, text]),
    ))
    const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${project.name}.zip`
    a.click()
    URL.revokeObjectURL(url)
  },

  exportBinary: async (code, fqbnOpt) => {
    const { selectedFqbn, busy, helper } = get()
    if (busy) return
    if (!engineReady(helper)) { set({ cliPopupOpen: true }); return }
    clearStatusReset()
    const fqbn = fqbnOpt ? `${selectedFqbn}:${fqbnOpt}` : selectedFqbn
    const projectName = useProjectStore.getState().projects
      .find((project) => project.id === useProjectStore.getState().currentProjectId)?.name
    // The same compile an upload runs, so it wants the same two facts.
    const { flashMb, usbCdcOnBoot } = activeBoardBuildFacts(
      selectedFqbn, get().ports.find((port) => port.address === get().selectedPort))
    set({
      busy: true, consoleOpen: true,
      log: `Compiling a firmware image for ${fqbn}…\n`,
      status: { phase: 'working', message: 'Compiling…' },
    })
    const run = beginRun()
    try {
      const built = await requestBinaryExport(code, fqbn, (chunk) => {
        const log = (get().log + chunk).slice(-60000)
        set({ log, status: parseStatus(log) })
      }, { name: projectName, flashMb, usbCdcOnBoot }, run.signal)
      if (!built.url) {
        const failed = parseStatus(get().log)
        set({ status: failed.phase === 'error' && failed.message !== 'Error — see output' ? failed : { phase: 'error', message: 'Build failed' } })
        return
      }
      // Fetched rather than linked: the helper is a different origin, so a
      // plain anchor would navigate the app away instead of downloading.
      const res = await fetch(built.url, { signal: run.signal })
      if (!res.ok) throw new Error(`helper returned ${res.status}`)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = built.filename ?? 'firmware.bin'
      a.click()
      URL.revokeObjectURL(url)
      get().appendLog(`  Saved ${built.filename}.\n`)
      set({ status: { phase: 'done', message: 'Binary exported' } })
    } catch (err) {
      const status = thrownStatus(err)
      get().appendLog(status.phase === 'cancelled' ? '\nCancelled.\n' : `\n[error] ${err}\n`)
      set({ status: status.phase === 'cancelled' ? status : { phase: 'error', message: 'Export failed' } })
    } finally {
      endRun(run)
      set({ busy: false })
      const phase = get().status.phase
      if (isPassingPhase(phase)) scheduleStatusReset(set, get, phase)
    }
  },

  locate: async (path) => {
    const res = await locateCli(path)
    if (res.ok) { set({ cliPopupOpen: false }); await get().refreshHelper() }
    return res
  },

  installCli: async () => {
    if (get().busy) return
    clearStatusReset()
    set({ busy: true, consoleOpen: true, log: get().log + '\n=== Installing arduino-cli ===\n', status: { phase: 'working', message: 'Installing CLI…' } })
    try {
      await installCli((chunk) => get().appendLog(chunk))
      await get().refreshHelper()
      const ok = !!get().helper?.arduinoCli
      set({ status: ok ? { phase: 'done', message: 'CLI installed' } : { phase: 'error', message: 'Install failed' }, cliPopupOpen: !ok })
    } catch (err) {
      get().appendLog(`\n[error] ${err}\n`)
      set({ status: { phase: 'error', message: 'Install failed' } })
    } finally {
      set({ busy: false })
    }
  },

  installCore: async (core) => {
    if (get().busy) return
    clearStatusReset()
    const url = allBoards().find((b) => b.core === core && b.boardUrl)?.boardUrl
    set({ busy: true, consoleOpen: true, log: get().log + `\n=== Installing ${core} ===\n`, status: { phase: 'working', message: `Installing ${core}…` } })
    try {
      let out = ''
      await installCore(core, (chunk) => { out += chunk; get().appendLog(chunk) }, undefined, url)
      await get().refreshCores()
      const libraryFailed = CORE_LIBRARY_FAILED.test(out)
      const ok = !libraryFailed && get().installedCores.includes(core)
      set({ status: ok ? { phase: 'done', message: `${core} installed` } : { phase: 'error', message: DISK_SPACE_REFUSAL.test(out) ? DISK_SPACE_MESSAGE : libraryFailed ? 'FastLED install failed — see output' : 'Core install failed' } })
    } catch (err) {
      get().appendLog(`\n[error] ${err}\n`)
      set({ status: { phase: 'error', message: 'Core install failed' } })
    } finally {
      set({ busy: false })
    }
  },

  checkForUpdates: async () => {
    if (get().checkingUpdates || get().busy) return
    set({ checkingUpdates: true })
    try {
      const urls = get().customBoards.map((b) => b.boardUrl).filter((u): u is string => !!u)
      const updates = await checkCoreUpdates(urls)
      set({ availableUpdates: updates, updatesPopupOpen: true })
    } finally {
      set({ checkingUpdates: false })
    }
  },
  closeUpdatesPopup: () => set({ updatesPopupOpen: false }),
  upgradeCores: async (cores) => {
    if (get().busy) return
    clearStatusReset()
    const list = cores ?? get().availableUpdates.map((u) => u.core)
    const urls = get().customBoards.map((b) => b.boardUrl).filter((u): u is string => !!u)
    set({
      busy: true, consoleOpen: true, updatesPopupOpen: false,
      log: get().log + `\n=== Updating ${list.length ? list.join(', ') : 'all boards'} ===\n`,
      status: { phase: 'working', message: 'Updating…' },
    })
    try {
      let out = ''
      await requestCoreUpgrade(list, urls, (chunk) => { out += chunk; get().appendLog(chunk) })
      await get().refreshCores()
      const updated = await checkCoreUpdates(urls)
      const status: UploadStatus = DISK_SPACE_REFUSAL.test(out) ? { phase: 'error', message: DISK_SPACE_MESSAGE }
        : CORE_NOT_UPDATED.test(out) ? { phase: 'error', message: 'Update failed — see output' }
        : { phase: 'done', message: 'Update complete' }
      set({ availableUpdates: updated, status })
    } catch (err) {
      get().appendLog(`\n[error] ${err}\n`)
      set({ status: { phase: 'error', message: 'Update failed' } })
    } finally {
      set({ busy: false })
    }
  },
}))

// A run's clock starts and stops with `busy`, whichever action set it.
useUploadStore.subscribe((state, previous) => {
  if (state.busy === previous.busy) return
  useUploadStore.setState({ runStartedAt: state.busy ? Date.now() : null })
})

useProjectStore.subscribe(() => {
  useUploadStore.getState().syncSelectionToActiveBoard()
})

// Switching boards switches targets: each Board node remembers its own FQBN
// and port, and the store describes whichever board is active.
useUiStore.subscribe((state, previous) => {
  if (state.activeBoardId === previous.activeBoardId) return
  useUploadStore.getState().syncSelectionToActiveBoard()
  // A board with no port yet takes a free one from what is plugged in now.
  void useUploadStore.getState().checkPorts()
})

/** How often the app asks whether the helper still answers while the page is shown. */
export const HELPER_PROBE_INTERVAL_MS = 20_000

/**
 * Keep `helper` current for as long as the app runs: probe now, again every
 * `HELPER_PROBE_INTERVAL_MS` while the page is visible, and as soon as it is
 * shown again. A helper that stops reads as offline instead of as a board that
 * was unplugged, and one that comes back is picked up without a reload.
 * Returns the stop function. An embedded demo has no helper and watches nothing.
 */
export function watchHelper(): () => void {
  if (EMBEDDED) return () => {}
  const store = useUploadStore.getState
  void store().refreshHelper()
  const probe = () => {
    if (document.visibilityState === 'visible') void store().probeHelper()
  }
  const timer = window.setInterval(probe, HELPER_PROBE_INTERVAL_MS)
  document.addEventListener('visibilitychange', probe)
  window.addEventListener('beforeunload', confirmUnloadDuringRun)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', probe)
    window.removeEventListener('beforeunload', confirmUnloadDuringRun)
  }
}
