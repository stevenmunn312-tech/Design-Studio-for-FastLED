// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelBuild, checkBackend, checkCoreUpdates, compileCheck, detectChip, engineVersionNumber,
  getSystemInfo, listCores, type BackendHealth, type CompileCheckResult, type SystemInfo,
} from '../../../utils/backendClient'
import { summarizeCapacity } from '../../../utils/capacityFormat'
import type { UploadStatus } from '../uploadStore'

// The browser half of the helper contract. `backend/tests/test_helper_contract.py`
// drives the real helper with stub build tools and records what it sends in
// `fixtures/helper-contract/`; this file plays each recording back through the
// browser's own code (the real `backendClient`, `parseStatus` and the upload
// store, with only `fetch` replaced) and checks what a person would see. If the
// helper's output changes, the Python test fails until the fixtures are
// refreshed, and then this one says whether the browser still reads them.
// See docs/development/patterns/testing.md, "Browser–helper contract".

const FIXTURE_DIR = join(process.cwd(), 'src', 'state', 'upload', '__tests__', 'fixtures', 'helper-contract')
const ESP32S3 = 'esp32:esp32:esp32s3'
const UNO = 'arduino:avr:uno'
const EXPORT_ID = '0123456789abcdef0123456789abcdef'
const HEX_IMAGE = ':100000000C9434000C943E000C943E000C943E0082\n:00000001FF\n'

interface JsonFixture { status: number; body: Record<string, unknown> }

function fixtureText(name: string): string {
  return readFileSync(join(FIXTURE_DIR, name), 'utf8').replace(/\r\n/g, '\n')
}

function fixtureJson(name: string): JsonFixture {
  return JSON.parse(fixtureText(name)) as JsonFixture
}

/** A streamed answer cut into 7-byte pieces, so chunks end inside the
 *  multi-byte `·`, `—`, `✓` and `✗` the helper writes, and markers arrive
 *  split across reads, as they can from a real socket. */
function streamedResponse(text: string): Response {
  const bytes = Buffer.from(text, 'utf8')
  let offset = 0
  return new Response(new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close()
        return
      }
      controller.enqueue(bytes.subarray(offset, offset + 7))
      offset += 7
    },
  }), { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

function fixtureResponse(name: string): Response {
  if (name.endsWith('.txt')) return streamedResponse(fixtureText(name))
  const { status, body } = fixtureJson(name)
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Answer each helper path with its fixture; anything else is a helper that
 *  does not know the route. Returns the paths requested, in order. */
function serveHelper(routes: Record<string, string | (() => Response)>): string[] {
  const requested: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).pathname
    requested.push(path)
    const route = routes[path]
    if (route === undefined) return new Response('not found', { status: 404 })
    return typeof route === 'string' ? fixtureResponse(route) : route()
  }))
  return requested
}

async function freshStores() {
  vi.resetModules()
  const projectStore = await import('../../projectStore')
  const uploadStore = await import('../uploadStore')
  return { ...projectStore, ...uploadStore }
}

const FBUILD_HELPER: BackendHealth = { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: true }
const ARDUINO_HELPER: BackendHealth = { ok: true, engine: 'arduino-cli', fbuild: false, arduinoCli: true }

/** An upload store ready to upload to COM7, and every status it passes through. */
async function readyStore(fqbn: string, helper: BackendHealth) {
  const stores = await freshStores()
  stores.useUploadStore.setState({ helper, selectedFqbn: fqbn, selectedPort: 'COM7' })
  const seen: UploadStatus[] = []
  stores.useUploadStore.subscribe((state, previous) => {
    if (state.status !== previous.status) seen.push(state.status)
  })
  return { ...stores, seen }
}

const DONE_FBUILD: UploadStatus = { phase: 'done', message: 'Done · flash 9% · 1.0s', elapsed: '1.0s' }
// A failed run settles on the helper's own closing sentence: which step
// failed for the pill, the sentence itself as the detail shown beside Upload.
// A reworded line in backend/firmware.py changes the fixture and fails here.
const DID_NOT_COMPILE: UploadStatus = {
  phase: 'error', message: "Sketch didn't compile — see output",
  detail: "The sketch didn't compile, so nothing was sent to the board — see the errors above.",
}
const DID_NOT_FLASH: UploadStatus = {
  phase: 'error', message: 'Upload failed — check the board and port',
  detail: "The sketch compiled, but flashing failed. If it couldn't connect, put the board in download mode (hold BOOT, tap RST) and retry.",
}
const PLAYER_DID_NOT_BUILD: UploadStatus = {
  phase: 'error', message: 'Player build failed — see output',
  detail: 'Nothing was flashed and the card was not touched. See the errors above.',
}
const DOWNLOAD_FAILED: UploadStatus = { phase: 'error', message: 'Download failed — check the connection' }

const UPLOADS: { fixture: string; fqbn: string; helper: BackendHealth; status: UploadStatus }[] = [
  { fixture: 'upload-fbuild-success.txt', fqbn: ESP32S3, helper: FBUILD_HELPER, status: DONE_FBUILD },
  { fixture: 'upload-fbuild-compile-error.txt', fqbn: ESP32S3, helper: FBUILD_HELPER, status: DID_NOT_COMPILE },
  { fixture: 'upload-fbuild-flash-error.txt', fqbn: ESP32S3, helper: FBUILD_HELPER, status: DID_NOT_FLASH },
  { fixture: 'upload-fbuild-download-broke.txt', fqbn: ESP32S3, helper: FBUILD_HELPER, status: DOWNLOAD_FAILED },
  {
    fixture: 'upload-fbuild-disk-space.txt', fqbn: ESP32S3, helper: FBUILD_HELPER,
    status: { phase: 'error', message: 'Not enough disk space — see output' },
  },
  {
    fixture: 'upload-fbuild-lock-busy.txt', fqbn: ESP32S3, helper: FBUILD_HELPER,
    status: { phase: 'error', message: 'Another build is running — try again' },
  },
  {
    fixture: 'upload-fbuild-cancelled.txt', fqbn: ESP32S3, helper: FBUILD_HELPER,
    status: { phase: 'cancelled', message: 'Cancelled' },
  },
  {
    fixture: 'upload-arduino-success.txt', fqbn: UNO, helper: ARDUINO_HELPER,
    status: { phase: 'done', message: 'Done · flash 11% · 1.0s', elapsed: '1.0s' },
  },
  {
    fixture: 'upload-arduino-overflow.txt', fqbn: UNO, helper: ARDUINO_HELPER,
    status: { phase: 'error', message: "Won't fit — too big for this board" },
  },
  { fixture: 'upload-arduino-library-download-failed.txt', fqbn: UNO, helper: ARDUINO_HELPER, status: DOWNLOAD_FAILED },
  {
    fixture: 'upload-refused-port-in-use.json', fqbn: ESP32S3, helper: FBUILD_HELPER,
    status: { phase: 'error', message: 'Refused — port is in use by a live stream — stop it first' },
  },
]

const COMPILE_CHECKS: { fixture: string; fqbn: string; verdict: string }[] = [
  { fixture: 'compile-check-fits.json', fqbn: ESP32S3, verdict: 'fits' },
  { fixture: 'compile-check-overflow.json', fqbn: UNO, verdict: 'overflow' },
  { fixture: 'compile-check-compile-error.json', fqbn: ESP32S3, verdict: 'failed' },
  // Nothing was compiled: no verdict, and the meter asks again.
  { fixture: 'compile-check-busy.json', fqbn: ESP32S3, verdict: 'unknown' },
]

// A core install or update settles on what the helper's stream said; an
// install is confirmed by the core appearing in `/api/cores` (cores.json lists
// arduino:avr, esp32:esp32 and rp2040:rp2040, not STMicroelectronics:stm32).
const CORE_RUNS: { fixture: string; run: 'install' | 'upgrade'; core?: string; status: UploadStatus }[] = [
  { fixture: 'core-install-success.txt', run: 'install', core: 'esp32:esp32', status: { phase: 'done', message: 'esp32:esp32 installed' } },
  { fixture: 'core-install-failed.txt', run: 'install', core: 'STMicroelectronics:stm32', status: { phase: 'error', message: 'Core install failed' } },
  {
    fixture: 'core-install-disk-space.txt', run: 'install', core: 'STMicroelectronics:stm32',
    status: { phase: 'error', message: 'Not enough disk space — see output' },
  },
  { fixture: 'core-upgrade-success.txt', run: 'upgrade', status: { phase: 'done', message: 'Update complete' } },
  { fixture: 'core-upgrade-failed.txt', run: 'upgrade', status: { phase: 'error', message: 'Update failed — see output' } },
]

/** Every fixture this file reads. A fixture the helper side records that no
 *  test here plays back is a contract nobody checks the browser against. */
const COVERED = [
  ...UPLOADS.map((upload) => upload.fixture),
  ...COMPILE_CHECKS.map((check) => check.fixture),
  'serial-chip-no-answer.json',
  'build-cancel.json',
  'upload-show-success.txt',
  'upload-show-flash-only.txt',
  'upload-show-player-build-failed.txt',
  'sd-copy-success.txt',
  'sd-copy-refused-path.txt',
  'compile-binary-success.txt',
  'compile-binary-compile-error.txt',
  'health.json',
  'system-info.json',
  'cores.json',
  'core-updates.json',
  ...CORE_RUNS.map((run) => run.fixture),
  'serial-monitor.txt',
  'serial-monitor-refused-port-in-use.json',
]

describe('browser–helper contract', () => {
  beforeAll(async () => {
    // The stores reach most of the app; pay the cold import once (testing.md).
    await import('../../projectStore')
    await import('../uploadStore')
  }, 60_000)

  beforeEach(() => {
    // The card-reader choice persists; one test's must not choose the next one's path.
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('plays back every fixture the helper side records', () => {
    expect(readdirSync(FIXTURE_DIR).sort()).toEqual([...new Set(COVERED)].sort())
  })

  describe('upload', () => {
    it.each(UPLOADS)('$fixture settles as $status.message', async ({ fixture, fqbn, helper, status }) => {
      const requested = serveHelper({ '/api/upload': fixture, '/api/serial/chip': 'serial-chip-no-answer.json' })
      const { useUploadStore, seen } = await readyStore(fqbn, helper)

      await useUploadStore.getState().runUpload('void setup() {}\nvoid loop() {}\n')

      expect(requested).toContain('/api/upload')
      expect(useUploadStore.getState().status).toEqual(status)
      // Never a Done on the way to a failure, however the stream was cut.
      if (status.phase !== 'done') expect(seen.map((s) => s.phase)).not.toContain('done')
    })

    it('shows esptool’s own progress while the board flashes', async () => {
      serveHelper({ '/api/upload': 'upload-fbuild-success.txt', '/api/serial/chip': 'serial-chip-no-answer.json' })
      const { useUploadStore, seen } = await readyStore(ESP32S3, FBUILD_HELPER)

      await useUploadStore.getState().runUpload('void setup() {}\nvoid loop() {}\n')

      const progress = seen.filter((s) => s.phase === 'uploading').map((s) => s.percent)
      expect(progress).toContain(50)
      expect(progress).toContain(100)
      // Done only once the helper said so, as the last word.
      expect(seen.findIndex((s) => s.phase === 'done')).toBeGreaterThan(seen.findIndex((s) => s.percent === 100))
    })

    it('reads Cancel’s answer as a build the helper is stopping', async () => {
      serveHelper({ '/api/build/cancel': 'build-cancel.json' })
      expect(await cancelBuild()).toBe(true)
    })

    it('carries on when the board did not say what chip it is', async () => {
      serveHelper({ '/api/serial/chip': 'serial-chip-no-answer.json' })
      expect(await detectChip('COM7')).toBeNull()
    })
  })

  describe('show upload', () => {
    const showFiles = () => [
      { path: '/music/Song.mp3', data: new Blob(['x'.repeat(64)]) },
      { path: '/shows/Song.show', data: new Blob(['y'.repeat(16)]) },
    ]

    it('is Done once the files are on the card over serial', async () => {
      serveHelper({ '/api/upload-show': 'upload-show-success.txt', '/api/serial/chip': 'serial-chip-no-answer.json' })
      const { useUploadStore } = await readyStore(ESP32S3, FBUILD_HELPER)

      await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: showFiles() })

      expect(useUploadStore.getState().status).toEqual(DONE_FBUILD)
    })

    it('names a player that did not build, never Done', async () => {
      serveHelper({ '/api/upload-show': 'upload-show-player-build-failed.txt', '/api/serial/chip': 'serial-chip-no-answer.json' })
      const { useUploadStore, seen } = await readyStore(ESP32S3, FBUILD_HELPER)

      await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: showFiles() })

      expect(useUploadStore.getState().status).toEqual(PLAYER_DID_NOT_BUILD)
      expect(seen.map((s) => s.phase)).not.toContain('done')
    })

    async function cardReaderUpload(sdCopyFixture: string) {
      const requested = serveHelper({
        '/api/serial/chip': 'serial-chip-no-answer.json',
        '/api/compile-check': 'compile-check-fits.json',
        '/api/sd-copy': sdCopyFixture,
        '/api/upload-show': 'upload-show-flash-only.txt',
      })
      const { useUploadStore } = await readyStore(ESP32S3, FBUILD_HELPER)
      useUploadStore.getState().setCardReader(true)
      const run = useUploadStore.getState().runShowUpload({ player: 'player-ino', files: showFiles() })
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      useUploadStore.getState().resolveSdPrompt('E:\\')
      return { useUploadStore, requested, run }
    }

    it('writes the card through a reader, then flashes the player', async () => {
      const { useUploadStore, requested, run } = await cardReaderUpload('sd-copy-success.txt')
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('reinsert'))
      useUploadStore.getState().resolveSdPrompt('E:\\')
      await run

      expect(requested.filter((path) => path !== '/api/serial/chip'))
        .toEqual(['/api/compile-check', '/api/sd-copy', '/api/upload-show'])
      expect(useUploadStore.getState().status).toEqual(DONE_FBUILD)
    })

    it('stops when the card write was refused', async () => {
      const { useUploadStore, requested, run } = await cardReaderUpload('sd-copy-refused-path.txt')
      await run

      expect(requested).not.toContain('/api/upload-show')
      expect(useUploadStore.getState().status).toEqual({ phase: 'error', message: 'Card write failed' })
    })
  })

  describe('firmware export', () => {
    function stubDownload() {
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:contract'), revokeObjectURL: vi.fn() })
      return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    }

    it('downloads the image the marker names', async () => {
      const click = stubDownload()
      const requested = serveHelper({
        '/api/compile-binary': 'compile-binary-success.txt',
        [`/api/compile-binary/${EXPORT_ID}`]: () => new Response(HEX_IMAGE, { status: 200 }),
      })
      const { useUploadStore } = await readyStore(UNO, ARDUINO_HELPER)

      await useUploadStore.getState().exportBinary('void setup() {}\nvoid loop() {}\n')

      expect(requested).toEqual(['/api/compile-binary', `/api/compile-binary/${EXPORT_ID}`])
      expect(useUploadStore.getState().status).toEqual({ phase: 'done', message: 'Binary exported' })
      expect(useUploadStore.getState().log).toContain('Saved Contract-Rig.hex.')
      expect(click).toHaveBeenCalledTimes(1)
    })

    it('reports a failed build and fetches nothing', async () => {
      const click = stubDownload()
      const requested = serveHelper({ '/api/compile-binary': 'compile-binary-compile-error.txt' })
      const { useUploadStore } = await readyStore(UNO, ARDUINO_HELPER)

      await useUploadStore.getState().exportBinary('void setup() {}\nvoid loop() {}\n')

      expect(requested).toEqual(['/api/compile-binary'])
      expect(useUploadStore.getState().status).toEqual({ phase: 'error', message: 'Build failed' })
      expect(click).not.toHaveBeenCalled()
    })
  })

  describe('capacity check', () => {
    const RESULT_KEYS: (keyof CompileCheckResult)[] = [
      'ok', 'overflow', 'busy', 'cancelled', 'engine', 'target', 'flash', 'ram', 'error', 'log',
    ]

    it.each(COMPILE_CHECKS)('$fixture reads as $verdict', async ({ fixture, fqbn, verdict }) => {
      serveHelper({ '/api/compile-check': fixture })
      const { boardByFqbn } = await import('../uploadStore')

      const result = await compileCheck('void setup() {}\nvoid loop() {}\n', fqbn)

      // Every field the meter reads is there, and nothing it does not know.
      expect(Object.keys(result).sort()).toEqual([...RESULT_KEYS].sort())
      expect(summarizeCapacity(boardByFqbn(fqbn), 'measured', result).verdict).toBe(verdict)
      // A busy answer is retried by the meter rather than shown as a verdict.
      expect(result.busy).toBe(fixture === 'compile-check-busy.json')
    })
  })

  describe('serial monitor', () => {
    async function monitorStore() {
      const stores = await freshStores()
      const telemetry = await import('../deviceTelemetryStore')
      stores.useUploadStore.setState({ selectedPort: 'COM7' })
      return { ...stores, ...telemetry }
    }

    it('shows what the board sends and feeds the telemetry card, then ends when an upload takes the port', async () => {
      const requested = serveHelper({ '/api/serial/monitor': 'serial-monitor.txt' })
      const { useUploadStore, useDeviceTelemetryStore } = await monitorStore()

      await useUploadStore.getState().startSerial()

      expect(requested).toEqual(['/api/serial/monitor'])
      const { serialLog, serialError, serialConnected } = useUploadStore.getState()
      expect(serialLog).toBe(fixtureText('serial-monitor.txt'))
      expect(serialError).toBe('')
      expect(serialConnected).toBe(false)
      const run = useDeviceTelemetryStore.getState().run
      expect(run?.samples).toBe(1)
      expect(run?.latest.fps).toBe(60)
    })

    it('names the helper’s reason when the port is taken', async () => {
      serveHelper({ '/api/serial/monitor': 'serial-monitor-refused-port-in-use.json' })
      const { useUploadStore } = await monitorStore()

      await useUploadStore.getState().startSerial()

      expect(useUploadStore.getState().serialError).toBe('port is in use by a live stream — stop it first')
      expect(useUploadStore.getState().serialConnected).toBe(false)
    })
  })

  describe('helper status', () => {
    it('reads health as a ready fbuild helper with both engines', async () => {
      serveHelper({ '/api/health': 'health.json' })
      const { engineReady } = await import('../uploadStore')

      const health = await checkBackend()

      const keys: (keyof BackendHealth)[] = ['ok', 'arduinoCli', 'version', 'engine', 'fbuild', 'fbuildVersion']
      expect(Object.keys(health ?? {}).sort()).toEqual([...keys].sort())
      expect(engineReady(health)).toBe(true)
      expect(health?.engine).toBe('fbuild')
      expect(engineVersionNumber(health?.fbuildVersion)).toBe('2.5.56')
      expect(engineVersionNumber(health?.version)).toBe('1.3.1')
    })

    it('reads system info', async () => {
      serveHelper({ '/api/system-info': 'system-info.json' })

      const info = await getSystemInfo()

      const keys: (keyof SystemInfo)[] = ['ok', 'os', 'osVersion']
      expect(Object.keys(info ?? {}).sort()).toEqual([...keys].sort())
      expect(info).toEqual({ ok: true, os: 'Windows 11 Home', osVersion: '10.0.26100' })
    })

    it.each(CORE_RUNS)('$fixture settles as $status.message', async ({ fixture, run, core, status }) => {
      const route = run === 'install' ? '/api/core/install' : '/api/core/upgrade'
      const requested = serveHelper({ [route]: fixture, '/api/cores': 'cores.json', '/api/core/updates': 'core-updates.json' })
      const { useUploadStore, seen } = await readyStore(UNO, ARDUINO_HELPER)

      if (run === 'install') await useUploadStore.getState().installCore(core!)
      else await useUploadStore.getState().upgradeCores()

      expect(requested[0]).toBe(route)
      expect(useUploadStore.getState().status).toEqual(status)
      expect(useUploadStore.getState().busy).toBe(false)
      // The helper's own lines reach the Output console.
      expect(useUploadStore.getState().log).toContain(fixtureText(fixture).trim().split('\n').at(-1))
      if (status.phase !== 'done') expect(seen.map((s) => s.phase)).not.toContain('done')
    })

    it('lists installed cores and the ones with an update', async () => {
      serveHelper({ '/api/cores': 'cores.json', '/api/core/updates': 'core-updates.json' })

      expect(await listCores()).toEqual(['arduino:avr', 'esp32:esp32', 'rp2040:rp2040'])
      expect(await checkCoreUpdates()).toEqual([
        { core: 'esp32:esp32', installed: '3.3.0', latest: '3.3.12' },
        { core: 'rp2040:rp2040', installed: '4.4.0', latest: '4.5.0' },
      ])
    })
  })
})
