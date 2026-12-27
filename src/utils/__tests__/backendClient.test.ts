import { afterEach, describe, expect, it, vi } from 'vitest'
import { deletePatternFromDisk, deleteProjectFromDisk, engineVersionNumber, listPorts, openProjectDialog, saveProjectToDisk, saveProjectWithDialog, uploadShow } from '../backendClient'
import { HelperRefusedError } from '../helperRefusedError'

describe('backendClient uploadShow', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('serializes the physical flash size and native-USB route in show metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)

    await uploadShow({
      fqbn: 'esp32:esp32:esp32s3:PSRAM=opi',
      port: 'COM7',
      player: 'player-ino',
      files: [],
      flashMb: 16,
      usbCdcOnBoot: true,
    }, vi.fn())

    const body = fetchMock.mock.calls[0][1]?.body as FormData
    expect(JSON.parse(String(body.get('meta')))).toEqual({
      fqbn: 'esp32:esp32:esp32s3:PSRAM=opi',
      port: 'COM7',
      paths: [],
      flashMb: 16,
      usbCdcOnBoot: true,
    })
  })

  // A refusal (port busy, bad request) used to be piped into the log as text,
  // and the store then settled the run as Done.
  it('throws the helper’s reason when it refuses the upload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ ok: false, error: 'COM7 is in use by a live stream' }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    )))
    const onLog = vi.fn()

    const err = await uploadShow({ fqbn: 'esp32:esp32:esp32', port: 'COM7', player: 'p', files: [] }, onLog)
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(HelperRefusedError)
    expect(err).toMatchObject({ status: 409, message: 'COM7 is in use by a live stream' })
    expect(onLog).not.toHaveBeenCalled()
  })
})

describe('backendClient request timeout', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // A helper that takes the connection and never answers counts as offline.
  it('gives up on a save the helper never answers', async () => {
    // Fake timers do not reach AbortSignal.timeout, so fire it by hand.
    const timer = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal)
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })))
    const saved = saveProjectToDisk({
      id: 'p', name: 'P', createdAt: 1, updatedAt: 1, workspace: { nodes: [], edges: [] },
    })
    expect(timeout).toHaveBeenCalledWith(15_000)
    timer.abort(new DOMException('timed out', 'TimeoutError'))
    await expect(saved).resolves.toBe(false)
  })
})

describe('backendClient saveProjectWithDialog', () => {
  afterEach(() => vi.unstubAllGlobals())

  // Review 2026-11-18: the save that follows a Save As named no base, and the
  // helper refused it against the file the dialog had just written.
  it('takes the version the dialog wrote as the copy\'s disk base', async () => {
    const project = { id: 'p', name: 'Lamp', createdAt: 1, updatedAt: 500, workspace: { nodes: [], edges: [] } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true, canceled: false, project })))
    await expect(saveProjectWithDialog(project)).resolves.toEqual({ ...project, diskBase: 500 })
  })
})

describe('engineVersionNumber', () => {
  it('keeps only the version from each tool banner', () => {
    expect(engineVersionNumber('fbuild 2.5.45')).toBe('2.5.45')
    expect(engineVersionNumber('arduino-cli  Version: 1.3.1 Commit: 08ff7e2b Date: 2025-08-28T12:00:00Z')).toBe('1.3.1')
    expect(engineVersionNumber('2.5.51')).toBe('2.5.51')
  })

  it('passes an unrecognised banner through and drops an empty one', () => {
    expect(engineVersionNumber('nightly')).toBe('nightly')
    expect(engineVersionNumber('  ')).toBeNull()
    expect(engineVersionNumber(null)).toBeNull()
  })
})

describe('backendClient listPorts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('tells "no ports" apart from "the helper did not answer"', async () => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ ok: true, ports: [] })))
    expect(await listPorts(true)).toEqual([])

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ ok: false, error: 'arduino-cli not found' })))
    expect(await listPorts()).toEqual([])

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')))
    expect(await listPorts(true)).toBeNull()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ detail: 'boom' }, 500)))
    expect(await listPorts(true)).toBeNull()
  })
})

describe('backendClient openProjectDialog', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('says so when another file dialog is still open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ ok: false, busy: true, error: 'A file dialog is already open.' }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    )))
    const err = await openProjectDialog().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HelperRefusedError)
    expect(err).toMatchObject({ status: 409, message: 'A file dialog is already open.' })
  })
})

describe('backendClient deletes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['project', deleteProjectFromDisk], ['pattern', deletePatternFromDisk],
  ] as const)('hands on why the helper kept a %s file', async (_noun, remove) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ ok: false, error: 'the file is in use' }), { status: 500 },
    )))
    const onRefused = vi.fn()
    await expect(remove('a', onRefused)).resolves.toBe(false)
    expect(onRefused).toHaveBeenCalledWith('the file is in use')
  })

  it('reports no refusal when the helper is not there', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const onRefused = vi.fn()
    await expect(deleteProjectFromDisk('a', onRefused)).resolves.toBe(false)
    expect(onRefused).not.toHaveBeenCalled()
  })
})
