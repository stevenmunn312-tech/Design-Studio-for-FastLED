// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersistedWorkspace } from '../../workspacePersistence'
import type { StudioNode } from '../../graphStore'

function node(id: string): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: 'SolidColor', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

function workspace(ids: string[]): PersistedWorkspace {
  return { nodes: ids.map(node), edges: [] }
}

function board(properties: Record<string, unknown>): StudioNode {
  return {
    id: 'board',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: 'Board', nodeType: 'Board', category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const mocks = vi.hoisted(() => ({
  checkBackend: vi.fn(),
  detectChip: vi.fn(),
  listPorts: vi.fn(),
  listCores: vi.fn(),
  uploadSketch: vi.fn(),
  uploadShow: vi.fn(),
  locateCli: vi.fn(),
  installCli: vi.fn(),
  installCore: vi.fn(),
  monitorSerial: vi.fn(),
  listProjects: vi.fn(),
  saveProjectToDisk: vi.fn(),
  deleteProjectFromDisk: vi.fn(),
  copyToSdCard: vi.fn(),
  compileCheck: vi.fn(),
  cancelBuild: vi.fn(),
  cancelCompileCheck: vi.fn(),
}))

vi.mock('../../../utils/backendClient', () => ({
  checkBackend: mocks.checkBackend,
  detectChip: mocks.detectChip,
  listPorts: mocks.listPorts,
  listCores: mocks.listCores,
  uploadSketch: mocks.uploadSketch,
  uploadShow: mocks.uploadShow,
  locateCli: mocks.locateCli,
  installCli: mocks.installCli,
  installCore: mocks.installCore,
  monitorSerial: mocks.monitorSerial,
  listProjects: mocks.listProjects,
  saveProjectToDisk: mocks.saveProjectToDisk,
  deleteProjectFromDisk: mocks.deleteProjectFromDisk,
  copyToSdCard: mocks.copyToSdCard,
  compileCheck: mocks.compileCheck,
  cancelBuild: mocks.cancelBuild,
  cancelCompileCheck: mocks.cancelCompileCheck,
}))

async function freshStores() {
  vi.resetModules()
  const projectStore = await import('../../projectStore')
  const uploadStore = await import('../uploadStore')
  return { ...projectStore, ...uploadStore }
}

describe('uploadStore', () => {
  // The stores pull in most of the app, and the first cold import transforms
  // all of it: close to five seconds on its own. Pay that once here, with its
  // own budget, so the first test's timeout measures the test. When it was
  // charged to that test instead, a slightly larger app timed it out, and its
  // upload then landed in the next test's mocks.
  beforeAll(async () => {
    await import('../../projectStore')
    await import('../uploadStore')
  }, 60_000)

  beforeEach(() => {
    localStorage.clear()
    Object.values(mocks).forEach((mock) => mock.mockReset())
    mocks.listPorts.mockResolvedValue([])
    mocks.listCores.mockResolvedValue([])
    mocks.checkBackend.mockResolvedValue(null)
    // No answer from the board: what every board without auto-reset gives.
    mocks.detectChip.mockResolvedValue(null)
    mocks.uploadSketch.mockResolvedValue(undefined)
    mocks.uploadShow.mockImplementation(async (_payload: unknown, onLog: (chunk: string) => void) => {
      onLog('All done — songs/shows are on the card and the player is flashed.\n')
    })
    mocks.listProjects.mockResolvedValue(null)
    mocks.saveProjectToDisk.mockResolvedValue(false)
    mocks.deleteProjectFromDisk.mockResolvedValue(false)
    mocks.copyToSdCard.mockImplementation(async (_payload: unknown, onLog: (chunk: string) => void) => {
      onLog('\nCard written — 2 file(s) copied, 0 already present.\n')
    })
    mocks.cancelCompileCheck.mockResolvedValue(true)
    mocks.compileCheck.mockResolvedValue({ ok: true, overflow: false, target: '', flash: null, ram: null, error: null })
  })

  it('runUpload says whether the board was flashed', async () => {
    const { useUploadStore } = await freshStores()
    const ready = {
      helper: { ok: true, engine: 'fbuild' as const, fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7',
    }
    useUploadStore.setState({ ...ready, selectedPort: '' })
    expect(await useUploadStore.getState().runUpload('ino')).toBe(false)
    useUploadStore.setState({ ...ready, busy: true })
    expect(await useUploadStore.getState().runUpload('ino')).toBe(false)
    useUploadStore.setState({ busy: false })
    mocks.uploadSketch.mockImplementation(async (_c, _f, _p, onLog: (chunk: string) => void) => onLog('*** FAILED ***\n'))
    expect(await useUploadStore.getState().runUpload('ino')).toBe(false)
    mocks.uploadSketch.mockImplementation(async (_c, _f, _p, onLog: (chunk: string) => void) => onLog('Upload complete\n'))
    expect(await useUploadStore.getState().runUpload('ino')).toBe(true)
  })

  describe('upload over the network', () => {
    const PASSWORD = 'a-good-long-password'

    async function wirelessStore(properties: Record<string, unknown> = { wirelessUpdates: true }) {
      const { useProjectStore, useUploadStore } = await freshStores()
      const { useNetworkCredentialsStore } = await import('../../peripherals/networkCredentials')
      const { useGraphStore } = await import('../../graphStore')
      const root = { ...board({ wifiHostname: 'lamp', ...properties }), id: 'board-root' }
      useProjectStore.getState().createProject('Main', { nodes: [root], edges: [] })
      useGraphStore.setState({ nodes: [root], edges: [] })
      useNetworkCredentialsStore.getState().setCredentials('board-root', { otaPassword: PASSWORD })
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32', selectedPort: 'COM7',
      })
      useUploadStore.getState().setOverNetwork(true)
      mocks.uploadSketch.mockImplementation(async (_c, _f, _p, onLog: (chunk: string) => void) => onLog('Upload complete\n'))
      return { useProjectStore, useUploadStore, useNetworkCredentialsStore }
    }
    const network = { host: 'lamp.local', password: PASSWORD }

    it('sends the board’s name and password, and asks no chip on the USB port', async () => {
      const { useUploadStore } = await wirelessStore()
      expect(await useUploadStore.getState().runUpload('ino')).toBe(true)
      expect(mocks.uploadSketch.mock.calls[0].at(-1)).toEqual(network)
      expect(mocks.detectChip).not.toHaveBeenCalled()
      expect(useUploadStore.getState().log).toContain('lamp.local over the network')
      expect(useUploadStore.getState().log).not.toContain(PASSWORD)
    })

    it('goes back to USB when the board’s switch is turned off', async () => {
      const { useUploadStore } = await wirelessStore({ wirelessUpdates: false })
      await useUploadStore.getState().runUpload('ino')
      expect(mocks.uploadSketch.mock.calls[0][2]).toBe('COM7')
      expect(mocks.uploadSketch.mock.calls[0].at(-1)).toBeUndefined()
    })

    it('asks for a usable password before it builds', async () => {
      const { useUploadStore, useNetworkCredentialsStore } = await wirelessStore()
      useNetworkCredentialsStore.getState().setCredentials('board-root', { otaPassword: '' })
      expect(await useUploadStore.getState().runUpload('ino')).toBe(false)
      expect(useUploadStore.getState().boardPopupOpen).toBe(true)
      expect(mocks.uploadSketch).not.toHaveBeenCalled()
    })

    it('keeps a one-off sketch, which takes no update after it, on USB', async () => {
      const { useUploadStore } = await wirelessStore()
      expect(await useUploadStore.getState().runUpload('test', undefined, { cache: false })).toBe(false)
      expect(useUploadStore.getState().status.message).toMatch(/USB port/)
      expect(mocks.uploadSketch).not.toHaveBeenCalled()
    })

    it('sends a player with no files, or files written by hand, and refuses the rest', async () => {
      const { useUploadStore } = await wirelessStore()
      const files = [{ path: '/music/Song.mp3', data: new Blob(['x']) }]
      await useUploadStore.getState().runShowUpload({ player: 'ino', files })
      expect(mocks.uploadShow).not.toHaveBeenCalled()
      expect(useUploadStore.getState().status.detail).toMatch(/over USB/)

      await useUploadStore.getState().runShowUpload({ player: 'ino', files: [] })
      expect(mocks.uploadShow.mock.calls[0][0].network).toEqual(network)
    })

    it('is remembered for the board with its project, through a port scan and an upload', async () => {
      const { useProjectStore, useUploadStore } = await wirelessStore()
      useUploadStore.getState().setSelectedPort('COM9')
      await useUploadStore.getState().runUpload('ino')
      const saved = () => Object.values(useProjectStore.getState().projects[0].uploadTargets ?? {})[0]
      expect(saved()).toMatchObject({ selectedPort: 'COM9', overNetwork: true })
      expect(JSON.stringify(useProjectStore.getState().projects)).not.toContain(PASSWORD)
      useUploadStore.getState().setOverNetwork(false)
      expect(saved()).not.toHaveProperty('overNetwork')
    })
  })

  describe('show upload — serial vs card reader', () => {
    const showPayload = () => ({
      player: 'player-ino',
      files: [
        { path: '/music/Song.mp3', data: new Blob(['x'.repeat(64)]) },
        { path: '/shows/Song.show', data: new Blob(['y'.repeat(16)]) },
      ],
    })

    async function readyStore() {
      const { useProjectStore, useUploadStore } = await freshStores()
      useProjectStore.getState().createProject('Main', workspace(['main']))
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      return useUploadStore
    }

    it('sends the files over serial when no reader is available', async () => {
      const useUploadStore = await readyStore()
      await useUploadStore.getState().runShowUpload(showPayload())

      expect(mocks.copyToSdCard).not.toHaveBeenCalled()
      expect(mocks.uploadShow).toHaveBeenCalledTimes(1)
      expect(mocks.uploadShow.mock.calls[0][0].files).toHaveLength(2)
      expect(useUploadStore.getState().sdPrompt).toBeNull()
    })

    it('uses the player payload PSRAM option for the real show upload', async () => {
      const useUploadStore = await readyStore()
      await useUploadStore.getState().runShowUpload({ ...showPayload(), fqbnOpt: 'PSRAM=opi' })

      expect(mocks.uploadShow.mock.calls[0][0].fqbn).toBe('esp32:esp32:esp32s3:PSRAM=opi')
      expect(useUploadStore.getState().log).toContain('(esp32:esp32:esp32s3:PSRAM=opi)')
    })

    it('passes the Board native-USB route and physical flash size to show uploads', async () => {
      const useUploadStore = await readyStore()
      const { useGraphStore } = await import('../../graphStore')
      useGraphStore.setState({
        nodes: [board({
          profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc',
          serialRoute: 'native',
        })],
      })

      await useUploadStore.getState().runShowUpload({ ...showPayload(), fqbnOpt: 'PSRAM=opi' })

      expect(mocks.uploadShow.mock.calls[0][0]).toMatchObject({
        fqbn: 'esp32:esp32:esp32s3:PSRAM=opi',
        flashMb: 16,
        usbCdcOnBoot: true,
      })
    })

    it('automatically routes Serial to an Espressif native USB port', async () => {
      const useUploadStore = await readyStore()
      const { useGraphStore } = await import('../../graphStore')
      useGraphStore.setState({
        nodes: [board({
          profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc',
          serialRoute: 'auto',
        })],
      })
      useUploadStore.setState({
        ports: [{
          address: 'COM7', label: 'COM7 (USB JTAG/serial debug unit)', protocol: 'serial',
          boards: [], vid: 0x303a, pid: 0x1001,
        }],
      })

      await useUploadStore.getState().runShowUpload(showPayload())

      expect(mocks.uploadShow.mock.calls[0][0]).toMatchObject({ usbCdcOnBoot: true })
    })

    it('writes the card directly, then flashes with nothing left to transfer', async () => {
      const useUploadStore = await readyStore()
      useUploadStore.getState().setCardReader(true)

      const done = useUploadStore.getState().runShowUpload(showPayload())

      // Stage one: choose a drive.
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      expect(useUploadStore.getState().sdPrompt).toMatchObject({ fileCount: 2, totalBytes: 80 })
      useUploadStore.getState().resolveSdPrompt('E:\\')

      // Stage two: acknowledge the card is back before the flash.
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('reinsert'))
      expect(mocks.copyToSdCard).toHaveBeenCalledTimes(1)
      expect(mocks.copyToSdCard.mock.calls[0][0]).toMatchObject({ drive: 'E:\\' })
      expect(mocks.uploadShow).not.toHaveBeenCalled()   // not until the card is back
      useUploadStore.getState().resolveSdPrompt('')

      await done
      // The files are already on the card; sending them again over serial
      // would undo the entire point of the reader path.
      expect(mocks.uploadShow).toHaveBeenCalledTimes(1)
      expect(mocks.uploadShow.mock.calls[0][0].files).toEqual([])
      expect(useUploadStore.getState().sdPrompt).toBeNull()
    })

    it('checks the player fits before asking for the card', async () => {
      // The flash is last on this path, so without the check the user does two
      // card swaps and only then learns the design overflows DRAM. The live
      // capacity meter does not cover it — that measures the normal sketch,
      // not the player.
      const useUploadStore = await readyStore()
      useUploadStore.getState().setCardReader(true)
      mocks.compileCheck.mockResolvedValue({
        ok: false, overflow: true, target: '', flash: null, ram: null, error: null,
      })

      await useUploadStore.getState().runShowUpload(showPayload())

      expect(useUploadStore.getState().sdPrompt).toBeNull()
      expect(mocks.copyToSdCard).not.toHaveBeenCalled()
      expect(mocks.uploadShow).not.toHaveBeenCalled()
      expect(useUploadStore.getState().status).toMatchObject({ phase: 'error' })
      expect(useUploadStore.getState().log).toContain('will not fit')
    })

    it('uses the Board hardware target for the card-reader fit check', async () => {
      const useUploadStore = await readyStore()
      const { useGraphStore } = await import('../../graphStore')
      useGraphStore.setState({
        nodes: [board({
          profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc',
          serialRoute: 'native',
        })],
      })
      useUploadStore.getState().setCardReader(true)

      const done = useUploadStore.getState().runShowUpload({ ...showPayload(), fqbnOpt: 'PSRAM=opi' })
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      useUploadStore.getState().resolveSdPrompt(null)
      await done

      expect(mocks.compileCheck).toHaveBeenCalledWith(
        'player-ino',
        'esp32:esp32:esp32s3:PSRAM=opi',
        expect.any(AbortSignal),
        16,
        true,
        // In the player's own sketch folder, so the flash that follows reuses it.
        'player',
      )
    })

    it('Cancel stops the fit check and asks for no card', async () => {
      const useUploadStore = await readyStore()
      useUploadStore.getState().setCardReader(true)
      mocks.cancelBuild.mockResolvedValue(false)
      mocks.compileCheck.mockImplementation((_code, _fqbn, signal: AbortSignal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }))

      const done = useUploadStore.getState().runShowUpload(showPayload())
      await vi.waitFor(() => expect(mocks.compileCheck).toHaveBeenCalled())
      await useUploadStore.getState().cancelUpload()
      await done

      expect(mocks.cancelCompileCheck).toHaveBeenCalled()
      expect(useUploadStore.getState().status.phase).toBe('cancelled')
      expect(useUploadStore.getState().sdPrompt).toBeNull()
      expect(mocks.copyToSdCard).not.toHaveBeenCalled()
      expect(mocks.uploadShow).not.toHaveBeenCalled()
    })

    it('serial uploads skip the pre-check — that path already builds first', async () => {
      const useUploadStore = await readyStore()
      await useUploadStore.getState().runShowUpload(showPayload())
      expect(mocks.compileCheck).not.toHaveBeenCalled()
    })

    it('a helper that vanishes mid-check does not block the upload', async () => {
      // The real build runs next and reports properly; refusing here would
      // turn a transient helper blip into a dead button.
      const useUploadStore = await readyStore()
      useUploadStore.getState().setCardReader(true)
      mocks.compileCheck.mockRejectedValue(new Error('offline'))

      const done = useUploadStore.getState().runShowUpload(showPayload())
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      useUploadStore.getState().resolveSdPrompt(null)
      await done
    })

    it('cancelling the card swap writes nothing and flashes nothing', async () => {
      // Falling back to serial here would silently do the slow thing the user
      // just declined, on hardware they may not have plugged in.
      const useUploadStore = await readyStore()
      useUploadStore.getState().setCardReader(true)

      const done = useUploadStore.getState().runShowUpload(showPayload())
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      useUploadStore.getState().resolveSdPrompt(null)
      await done

      expect(mocks.copyToSdCard).not.toHaveBeenCalled()
      expect(mocks.uploadShow).not.toHaveBeenCalled()
      expect(useUploadStore.getState().busy).toBe(false)
      expect(useUploadStore.getState().sdPrompt).toBeNull()
    })

    it('remembers the reader across reloads — it describes the desk, not the upload', async () => {
      const first = await readyStore()
      first.getState().setCardReader(true)

      const { useUploadStore: reloaded } = await freshStores()
      expect(reloaded.getState().cardReader).toBe(true)
    })
  })

  it('tracks board and port per project when switching', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const mainId = useProjectStore.getState().createProject('Main', workspace(['main'])).id

    useUploadStore.getState().setSelectedFqbn('esp32:esp32:esp32s3')
    useUploadStore.getState().setSelectedPort('COM7')

    const showA = useProjectStore.getState().createProject('Show A', workspace(['a']), {
      uploadTargets: { 'board-root': {
        selectedFqbn: 'rp2040:rp2040:rpipico',
        selectedPort: 'COM9',
      } },
    })

    expect(useUploadStore.getState().selectedFqbn).toBe('rp2040:rp2040:rpipico')
    expect(useUploadStore.getState().selectedPort).toBe('COM9')

    useProjectStore.getState().switchProject(mainId)
    expect(useUploadStore.getState().selectedFqbn).toBe('esp32:esp32:esp32s3')
    expect(useUploadStore.getState().selectedPort).toBe('COM7')

    useProjectStore.getState().switchProject(showA.id)
    expect(useUploadStore.getState().selectedFqbn).toBe('rp2040:rp2040:rpipico')
    expect(useUploadStore.getState().selectedPort).toBe('COM9')
  })

  it('re-uploads the last cached sketch for the current project', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    useProjectStore.getState().createProject('Main', workspace(['main']))
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })

    await useUploadStore.getState().runUpload('void loop() {}', 'PSRAM=opi')
    expect(mocks.uploadSketch).toHaveBeenCalledWith(
      'void loop() {}',
      'esp32:esp32:esp32s3:PSRAM=opi',
      'COM7',
      expect.any(Function),
      expect.any(AbortSignal),
      // No board profile on this graph, so nothing overrides the board id's own
      // flash manifest — the behaviour every unrecorded board keeps.
      undefined,
      // And no Board node, so `Serial` stays on the UART bridge.
      false,
      undefined,
      // And a USB port, not the network.
      undefined,
    )

    mocks.uploadSketch.mockClear()
    await useUploadStore.getState().runLastUpload()
    expect(mocks.uploadSketch).toHaveBeenCalledWith(
      'void loop() {}',
      'esp32:esp32:esp32s3:PSRAM=opi',
      'COM7',
      expect.any(Function),
      expect.any(AbortSignal),
      // No board profile on this graph, so nothing overrides the board id's own
      // flash manifest — the behaviour every unrecorded board keeps.
      undefined,
      // And no Board node, so `Serial` stays on the UART bridge.
      false,
      undefined,
      // And a USB port, not the network.
      undefined,
    )

    const other = useProjectStore.getState().createProject('Other', workspace(['b']))
    expect(other.id).toBe(useProjectStore.getState().currentProjectId)
    mocks.uploadSketch.mockClear()
    await useUploadStore.getState().runLastUpload()
    expect(mocks.uploadSketch).not.toHaveBeenCalled()
  })

  describe('wrong chip on the port', () => {
    async function classicEsp32Project() {
      const { useUploadStore } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32',
        selectedPort: 'COM3',
      })
      return useUploadStore
    }

    it('stops before building when another chip answers, and says which', async () => {
      const useUploadStore = await classicEsp32Project()
      mocks.detectChip.mockResolvedValue('ESP32-S3')
      await useUploadStore.getState().runUpload('void loop() {}')
      expect(mocks.detectChip).toHaveBeenCalledWith('COM3')
      expect(mocks.uploadSketch).not.toHaveBeenCalled()
      const state = useUploadStore.getState()
      expect(state.busy).toBe(false)
      expect(state.status).toEqual({ phase: 'error', message: 'Wrong board: COM3 is an ESP32-S3' })
      expect(state.log).toContain('The board on COM3 is an ESP32-S3, but this project is set to build for an ESP32.')
      expect(state.consoleOpen).toBe(true)
    })

    it('builds anyway on the next press, without asking the board again', async () => {
      const useUploadStore = await classicEsp32Project()
      mocks.detectChip.mockResolvedValue('ESP32-S3')
      await useUploadStore.getState().runUpload('void loop() {}')
      await useUploadStore.getState().runUpload('void loop() {}')
      expect(mocks.detectChip).toHaveBeenCalledTimes(1)
      expect(mocks.uploadSketch).toHaveBeenCalledTimes(1)
    })

    it('uploads when the chip matches or the board does not answer', async () => {
      const useUploadStore = await classicEsp32Project()
      mocks.detectChip.mockResolvedValueOnce('ESP32').mockResolvedValueOnce(null)
      await useUploadStore.getState().runUpload('void loop() {}')
      await useUploadStore.getState().runUpload('void loop() {}')
      expect(mocks.uploadSketch).toHaveBeenCalledTimes(2)
    })

    it('does not ask a board that is not an Espressif chip', async () => {
      const useUploadStore = await classicEsp32Project()
      useUploadStore.setState({ selectedFqbn: 'rp2040:rp2040:rpipico' })
      await useUploadStore.getState().runUpload('void loop() {}')
      expect(mocks.detectChip).not.toHaveBeenCalled()
      expect(mocks.uploadSketch).toHaveBeenCalledTimes(1)
    })

    it('stops a show upload the same way, before the card is asked for', async () => {
      const useUploadStore = await classicEsp32Project()
      mocks.detectChip.mockResolvedValue('ESP32-C3')
      await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: [] })
      expect(mocks.uploadShow).not.toHaveBeenCalled()
      expect(useUploadStore.getState().sdPrompt).toBeNull()
      expect(useUploadStore.getState().status.message).toBe('Wrong board: COM3 is an ESP32-C3')
    })
  })

  it('hands the telemetry card the timed nodes of a sketch that uploaded', async () => {
    const { useUploadStore } = await freshStores()
    const { useDeviceTelemetryStore } = await import('../deviceTelemetryStore')
    const { telemetryNodeMapLine } = await import('../deviceTelemetry')
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })
    mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => {
      onLog('Upload complete\n')
    })
    await useUploadStore.getState().runUpload(`${telemetryNodeMapLine(['Field Formula'])}\nvoid loop() {}`)
    expect(useDeviceTelemetryStore.getState().nodeLabels).toEqual(['Field Formula'])
  })

  it('records the Stream Receiver a port runs, and forgets it when anything else is flashed', async () => {
    const { useUploadStore } = await freshStores()
    const { useStreamReceiverRecord } = await import('../../output/streamReceiverRecord')
    useStreamReceiverRecord.setState({ receivers: {} })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })
    mocks.uploadSketch.mockImplementation(async (_code, _fqbn, _port, onLog) => {
      onLog('Upload complete\n')
    })
    try {
      await useUploadStore.getState().runUpload('// receiver', undefined, { cache: false, streamReceiver: 'abc123' })
      expect(useStreamReceiverRecord.getState().receivers).toEqual({ COM7: 'abc123' })

      await useUploadStore.getState().runUpload('void loop() {}')
      expect(useStreamReceiverRecord.getState().receivers).toEqual({})
    } finally {
      mocks.uploadSketch.mockReset()
      mocks.uploadSketch.mockResolvedValue(undefined)
    }
  })

  it('returns a successful upload to the normal Upload state after five seconds', async () => {
    vi.useFakeTimers()
    try {
      const { useUploadStore } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => {
        onLog('Upload complete\n')
      })

      await useUploadStore.getState().runUpload('void loop() {}')
      expect(useUploadStore.getState().status.phase).toBe('done')

      vi.advanceTimersByTime(4999)
      expect(useUploadStore.getState().status.phase).toBe('done')

      vi.advanceTimersByTime(1)
      expect(useUploadStore.getState().status.phase).toBe('idle')
    } finally {
      vi.runOnlyPendingTimers()
      vi.useRealTimers()
    }
  })

  // Five seconds is less time than it takes to look up from the board, and a
  // failure is the one status that has to be read.
  it('keeps a failed upload on screen until the log is cleared or a run starts', async () => {
    vi.useFakeTimers()
    try {
      const { useUploadStore } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => {
        onLog('*** UPLOAD FAILED (exit code 2) *** The sketch compiled, but flashing failed.\n')
      })

      await useUploadStore.getState().runUpload('void loop() {}')
      expect(useUploadStore.getState().status).toMatchObject({
        phase: 'error', message: 'Upload failed — check the board and port', detail: 'The sketch compiled, but flashing failed.',
      })

      vi.advanceTimersByTime(60_000)
      expect(useUploadStore.getState().status.phase).toBe('error')

      useUploadStore.getState().clearLog()
      expect(useUploadStore.getState().status.phase).toBe('idle')
    } finally {
      vi.runOnlyPendingTimers()
      vi.useRealTimers()
    }
  })

  it('times a run from when it goes busy to when it stops', async () => {
    const { useUploadStore } = await freshStores()
    expect(useUploadStore.getState().runStartedAt).toBeNull()
    useUploadStore.setState({ busy: true })
    expect(typeof useUploadStore.getState().runStartedAt).toBe('number')
    useUploadStore.setState({ busy: false })
    expect(useUploadStore.getState().runStartedAt).toBeNull()
  })

  it('returns a cancelled upload to the normal Upload state after five seconds', async () => {
    vi.useFakeTimers()
    try {
      const { useUploadStore } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => {
        onLog('*** CANCELLED *** Stopped at your request.\n')
      })

      await useUploadStore.getState().runUpload('void loop() {}')
      expect(useUploadStore.getState().status.phase).toBe('cancelled')

      vi.advanceTimersByTime(4999)
      expect(useUploadStore.getState().status.phase).toBe('cancelled')

      vi.advanceTimersByTime(1)
      expect(useUploadStore.getState().status.phase).toBe('idle')
    } finally {
      vi.runOnlyPendingTimers()
      vi.useRealTimers()
    }
  })

  // Cancel stops the run on the helper, which ends the stream. A helper that
  // never ends it (stopped answering) used to leave the app busy for good.
  it('gives up on a run whose stream the helper never ends after Cancel', async () => {
    vi.useFakeTimers()
    try {
      const { useUploadStore, CANCEL_GRACE_MS } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      mocks.cancelBuild.mockResolvedValue(true)
      let seen: AbortSignal | undefined
      mocks.uploadSketch.mockImplementationOnce((_code, _fqbn, _port, _onLog, signal: AbortSignal) => {
        seen = signal
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
      })

      const upload = useUploadStore.getState().runUpload('void loop() {}')
      await vi.waitFor(() => expect(seen).toBeDefined())
      await useUploadStore.getState().cancelUpload()
      expect(mocks.cancelBuild).toHaveBeenCalledTimes(1)
      expect(seen?.aborted).toBe(false)

      await vi.advanceTimersByTimeAsync(CANCEL_GRACE_MS)
      await upload
      expect(seen?.aborted).toBe(true)
      expect(useUploadStore.getState().busy).toBe(false)
      expect(useUploadStore.getState().status.phase).toBe('cancelled')
    } finally {
      vi.runOnlyPendingTimers()
      vi.useRealTimers()
    }
  })

  it('stops a run at once when Cancel finds nothing running on the helper', async () => {
    const { useUploadStore } = await freshStores()
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })
    mocks.cancelBuild.mockResolvedValue(false)
    let seen: AbortSignal | undefined
    mocks.uploadSketch.mockImplementationOnce((_code, _fqbn, _port, _onLog, signal: AbortSignal) => {
      seen = signal
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    })
    const upload = useUploadStore.getState().runUpload('void loop() {}')
    await vi.waitFor(() => expect(seen).toBeDefined())
    await useUploadStore.getState().cancelUpload()
    await upload
    expect(useUploadStore.getState().status.phase).toBe('cancelled')
    expect(useUploadStore.getState().busy).toBe(false)
  })

  it('asks before the page closes while a run is in progress, and only then', async () => {
    const { useUploadStore, watchHelper } = await freshStores()
    const stop = watchHelper()
    // Let its first health check (mocked offline) settle before the helper is set.
    await vi.waitFor(() => expect(mocks.checkBackend).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    try {
      expect(closing()).toBe(false)
      let finish: (() => void) | undefined
      mocks.uploadSketch.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
      const upload = useUploadStore.getState().runUpload('void loop() {}')
      await vi.waitFor(() => expect(finish).toBeDefined())
      expect(closing()).toBe(true)
      finish?.()
      await upload
      expect(closing()).toBe(false)
    } finally {
      stop()
    }
  })

  describe('an upload is Done only when the helper says it finished', () => {
    async function readyUpload() {
      const { useUploadStore } = await freshStores()
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
        selectedFqbn: 'esp32:esp32:esp32s3',
        selectedPort: 'COM7',
      })
      return useUploadStore
    }

    it('reports a refused upload with the helper’s reason, never Done', async () => {
      const useUploadStore = await readyUpload()
      // Same module instance the store sees: freshStores reset the registry.
      const { HelperRefusedError } = await import('../../../utils/helperRefusedError')
      mocks.uploadSketch.mockRejectedValueOnce(new HelperRefusedError(409, 'COM7 is in use by a live stream'))

      await useUploadStore.getState().runUpload('void loop() {}')

      expect(useUploadStore.getState().status).toMatchObject({
        phase: 'error',
        message: 'Refused — COM7 is in use by a live stream',
      })
      expect(useUploadStore.getState().log).toContain('COM7 is in use by a live stream')
    })

    it('settles a stream that ends without a result as an error', async () => {
      const useUploadStore = await readyUpload()
      mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => {
        onLog('Compiling sketch...\n')
      })

      await useUploadStore.getState().runUpload('void loop() {}')

      expect(useUploadStore.getState().status.phase).toBe('error')
    })

    it('does not record a show flash the helper did not finish', async () => {
      const useUploadStore = await readyUpload()
      const { useStreamReceiverRecord } = await import('../../output/streamReceiverRecord')
      useStreamReceiverRecord.setState({ receivers: { COM7: 'abc123' } })
      mocks.uploadShow.mockImplementationOnce(async (_payload: unknown, onLog: (chunk: string) => void) => {
        onLog('Writing 2 file(s)...\n')
      })

      await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: [] })

      expect(useUploadStore.getState().status.phase).toBe('error')
      // The receiver is still what the board runs: the flash never finished.
      expect(useStreamReceiverRecord.getState().receivers).toEqual({ COM7: 'abc123' })
    })

    it('stops the card-reader path when the card write did not finish', async () => {
      const useUploadStore = await readyUpload()
      useUploadStore.getState().setCardReader(true)
      mocks.copyToSdCard.mockImplementationOnce(async (_payload: unknown, onLog: (chunk: string) => void) => {
        onLog('[error] E:\\ is read-only\n')
      })

      const done = useUploadStore.getState().runShowUpload({
        player: 'player-ino',
        files: [{ path: '/music/Song.mp3', data: new Blob(['x']) }],
      })
      await vi.waitFor(() => expect(useUploadStore.getState().sdPrompt?.stage).toBe('insert'))
      useUploadStore.getState().resolveSdPrompt('E:\\')
      await done

      expect(mocks.uploadShow).not.toHaveBeenCalled()
      expect(useUploadStore.getState().status.phase).toBe('error')
    })
  })

  it('re-syncs the selected port when it disappears from a refresh (board re-enumerated on a new port)', async () => {
    const { useUploadStore } = await freshStores()
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM5', label: 'COM5', boards: [] }])
    await useUploadStore.getState().refreshPorts()
    expect(useUploadStore.getState().selectedPort).toBe('COM5')

    // The board was unplugged and replugged; it now enumerates on COM4 and
    // COM5 is gone. A stale `selectedPort` would otherwise keep uploads
    // silently targeting a port that no longer exists.
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM4', label: 'COM4', boards: [] }])
    await useUploadStore.getState().refreshPorts()
    expect(useUploadStore.getState().selectedPort).toBe('COM4')
  })

  it('keeps a remembered port through an empty scan, so it reads as selected but disconnected', async () => {
    const { useUploadStore } = await freshStores()
    const { describePort } = await import('../../../utils/portStatus')
    const status = () => {
      const s = useUploadStore.getState()
      return describePort({ helper: { ok: true } as never, selectedPort: s.selectedPort, ports: s.ports, portsScanned: s.portsScanned })
    }
    useUploadStore.getState().setSelectedPort('COM6')
    // Nothing is known until a scan has come back.
    expect(useUploadStore.getState().portsScanned).toBe(false)
    expect(status().state).toBe('checking')

    mocks.listPorts.mockResolvedValueOnce([])
    await useUploadStore.getState().refreshPorts()
    expect(useUploadStore.getState().selectedPort).toBe('COM6')
    expect(status().text).toBe('COM6 selected · disconnected')

    // Replugged on the same port: a refresh alone turns it back to connected.
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM6', label: 'COM6', boards: [] }])
    await useUploadStore.getState().refreshPorts()
    expect(status().text).toBe('COM6 · connected')
  })
})

describe('board catalogue covers the Board node', () => {
  it('offers an upload target for every physical board profile', async () => {
    // The Board node picks a *profile*; upload picks an FQBN. If a profile's
    // target is missing here, the board can be chosen on the canvas and then
    // not as an upload target — which reads as a broken board rather than a
    // gap between two lists.
    const { BOARDS } = await import('../uploadStore')
    const { BOARD_PROFILES } = await import('../../../build/boards/boardProfiles')
    const catalogue = new Set(BOARDS.map((b) => b.fqbn))

    const missing = BOARD_PROFILES
      .flatMap((p) => p.compatibleFqbns)
      .filter((fqbn) => !catalogue.has(fqbn))
    expect([...new Set(missing)]).toEqual([])
  })

  it('carries no duplicate FQBNs', async () => {
    const { BOARDS } = await import('../uploadStore')
    const fqbns = BOARDS.map((b) => b.fqbn)
    expect(new Set(fqbns).size).toBe(fqbns.length)
  })

  it('only declares PSRAM options the ESP32 core actually exposes', async () => {
    // Verified against `arduino-cli board details` per board. LOLIN S2 Mini and
    // LOLIN S3 carry PSRAM on the module but expose no PSRAM menu, so declaring
    // one would append an option the core rejects and break the upload.
    const { BOARDS } = await import('../uploadStore')
    const byFqbn = new Map(BOARDS.map((b) => [b.fqbn, b]))
    for (const fqbn of ['esp32:esp32:lolin_s2_mini', 'esp32:esp32:lolin_s3', 'esp32:esp32:nodemcu-32s']) {
      expect(byFqbn.get(fqbn)?.psram, fqbn).toBeUndefined()
    }
    expect(byFqbn.get('esp32:esp32:adafruit_feather_esp32s3')?.psram?.map((p) => p.opt))
      .toEqual(['PSRAM=opi', 'PSRAM=enabled'])
  })
})

describe('uploadStore — one target per board', () => {
  function boardNode(id: string): StudioNode {
    return {
      id,
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: { label: 'Board', nodeType: 'Board', category: 'output', properties: { profileId: 'esp32-generic-devkit-38pin' }, inputs: [], outputs: [] },
    } as unknown as StudioNode
  }

  it('reloads the selection when the active board changes and saves per board', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore } = await import('../../graphStore')
    const id = useProjectStore.getState().createProject('Rig', workspace(['main'])).id
    useGraphStore.getState().loadGraph([boardNode('board-root'), boardNode('board-2')], [])
    expect(useUiStore.getState().activeBoardId).toBe('board-root')

    useUploadStore.getState().setSelectedFqbn('esp32:esp32:esp32s3')
    useUploadStore.getState().setSelectedPort('COM7')

    useUiStore.getState().setActiveBoardId('board-2')
    useUploadStore.getState().setSelectedFqbn('rp2040:rp2040:rpipico')
    useUploadStore.getState().setSelectedPort('COM9')

    useUiStore.getState().setActiveBoardId('board-root')
    expect(useUploadStore.getState().selectedFqbn).toBe('esp32:esp32:esp32s3')
    expect(useUploadStore.getState().selectedPort).toBe('COM7')

    useUiStore.getState().setActiveBoardId('board-2')
    expect(useUploadStore.getState().selectedFqbn).toBe('rp2040:rp2040:rpipico')
    expect(useUploadStore.getState().selectedPort).toBe('COM9')

    const project = useProjectStore.getState().projects.find((entry) => entry.id === id)
    expect(project?.uploadTargets).toEqual({
      'board-root': { selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' },
      'board-2': { selectedFqbn: 'rp2040:rp2040:rpipico', selectedPort: 'COM9' },
    })
  })

  it('a second board with no target yet keeps the board type but not the other board’s port', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore } = await import('../../graphStore')
    useProjectStore.getState().createProject('Rig', workspace(['main']))
    useGraphStore.getState().loadGraph([boardNode('board-root'), boardNode('board-2')], [])
    useUploadStore.getState().setSelectedFqbn('esp32:esp32:esp32s3')
    useUploadStore.getState().setSelectedPort('COM8')

    // Board 2 is a different device on a different port: COM8 is Board 1's.
    useUiStore.getState().setActiveBoardId('board-2')
    expect(useUploadStore.getState().selectedFqbn).toBe('esp32:esp32:esp32s3')
    expect(useUploadStore.getState().selectedPort).toBe('')
  })

  it('re-uploads only the active board’s own last sketch', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore } = await import('../../graphStore')
    useProjectStore.getState().createProject('Rig', workspace(['main']))
    useGraphStore.getState().loadGraph([boardNode('board-root'), boardNode('board-2')], [])
    useUploadStore.setState({ helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false } })
    useUploadStore.getState().setSelectedPort('COM7')
    await useUploadStore.getState().runUpload('// board one')

    useUiStore.getState().setActiveBoardId('board-2')
    useUploadStore.getState().setSelectedPort('COM9')
    mocks.uploadSketch.mockClear()
    await useUploadStore.getState().runLastUpload()
    expect(mocks.uploadSketch).not.toHaveBeenCalled()

    await useUploadStore.getState().runUpload('// board two')
    useUiStore.getState().setActiveBoardId('board-root')
    mocks.uploadSketch.mockClear()
    await useUploadStore.getState().runLastUpload()
    expect(mocks.uploadSketch.mock.calls.map((call) => [call[0], call[2]])).toEqual([['// board one', 'COM7']])
  })

  it('builds the active board with its own flash size and serial route', async () => {
    const { useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore } = await import('../../graphStore')
    const first = boardNode('board-root')
    first.data.properties = { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc', serialRoute: 'native' }
    const second = boardNode('board-2')
    second.data.properties = { profileId: 'espressif-esp32-s3-devkitc-1', serialRoute: 'uart' }
    useGraphStore.getState().loadGraph([first, second], [])
    useUiStore.getState().setActiveBoardId('board-2')
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM9',
    })

    await useUploadStore.getState().runUpload('// board two')
    expect([mocks.uploadSketch.mock.calls[0][5], mocks.uploadSketch.mock.calls[0][6]]).toEqual([undefined, false])

    await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: [] })
    expect(mocks.uploadShow.mock.calls[0][0]).toMatchObject({ flashMb: undefined, usbCdcOnBoot: false })
  })

  it('picks a free port for a board, never the one another board uploads through', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore } = await import('../../graphStore')
    useProjectStore.getState().createProject('Rig', workspace(['main']))
    useGraphStore.getState().loadGraph([boardNode('board-root'), boardNode('board-2')], [])
    useUploadStore.getState().setSelectedPort('COM8')
    useUiStore.getState().setActiveBoardId('board-2')

    // Both boards plugged in; COM8 is listed first and is Board 1's.
    mocks.listPorts.mockResolvedValueOnce([
      { address: 'COM8', label: 'COM8', boards: [] }, { address: 'COM5', label: 'COM5', boards: [] },
    ])
    await useUploadStore.getState().refreshPorts()
    expect(useUploadStore.getState().selectedPort).toBe('COM5')

    // Only Board 1 plugged in: nothing free, so nothing is chosen for Board 2.
    useUploadStore.getState().setSelectedPort('')
    useProjectStore.getState().setProjectUploadTarget('board-2', { selectedFqbn: 'esp32:esp32:esp32', selectedPort: '' })
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM8', label: 'COM8', boards: [] }])
    await useUploadStore.getState().refreshPorts()
    expect(useUploadStore.getState().selectedPort).toBe('')
  })

  it('notices an unplugged board with a quick check that keeps the names it knew', async () => {
    const { useUploadStore } = await freshStores()
    useUploadStore.setState({
      helper: { ok: true, engine: 'arduino-cli', fbuild: false, arduinoCli: true } as never,
      ports: [{ address: 'COM8', label: 'COM8 (ESP32-S3)', boards: [{ name: 'ESP32-S3', fqbn: 'esp32:esp32:esp32s3' }] }] as never,
      portsScanned: true,
      selectedPort: 'COM8',
    })
    mocks.listPorts.mockResolvedValueOnce([
      { address: 'COM8', label: 'COM8 (USB JTAG)', boards: [] }, { address: 'COM5', label: 'COM5 (CH340)', boards: [] },
    ])
    await useUploadStore.getState().checkPorts()
    expect(mocks.listPorts).toHaveBeenLastCalledWith(true)
    expect(useUploadStore.getState().ports.map((port) => port.label)).toEqual(['COM8 (ESP32-S3)', 'COM5 (CH340)'])

    // Unplugged: gone from the list on the next check.
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM5', label: 'COM5 (CH340)', boards: [] }])
    await useUploadStore.getState().checkPorts()
    expect(useUploadStore.getState().ports.map((port) => port.address)).toEqual(['COM5'])

    // Nothing is scanned during an upload.
    mocks.listPorts.mockClear()
    useUploadStore.setState({ busy: true })
    await useUploadStore.getState().checkPorts()
    expect(mocks.listPorts).not.toHaveBeenCalled()
  })

  // A helper that stopped answering used to read as an unplugged board, and
  // the app never asked again until a reload.
  it('reads a helper that stops answering as offline, and picks it up when it is back', async () => {
    const { useUploadStore } = await freshStores()
    const health = { ok: true, engine: 'arduino-cli', fbuild: false, arduinoCli: true }
    useUploadStore.setState({
      helper: health as never,
      ports: [{ address: 'COM8', label: 'COM8', boards: [] }] as never,
      portsScanned: true,
      selectedPort: 'COM8',
    })
    mocks.checkBackend.mockClear()
    mocks.listPorts.mockResolvedValueOnce(null)
    await useUploadStore.getState().checkPorts()
    expect(useUploadStore.getState().helper).toBeNull()
    expect(useUploadStore.getState().ports.map((port) => port.address)).toEqual(['COM8'])
    expect(useUploadStore.getState().selectedPort).toBe('COM8')

    // Still away: the poll asks for health, not for ports.
    mocks.listPorts.mockClear()
    await useUploadStore.getState().checkPorts()
    expect(mocks.checkBackend).toHaveBeenCalledTimes(1)
    expect(mocks.listPorts).not.toHaveBeenCalled()

    // Back: one full rescan and a fresh core list.
    mocks.checkBackend.mockResolvedValueOnce(health)
    mocks.listPorts.mockResolvedValueOnce([{ address: 'COM8', label: 'COM8 (CP2102)', boards: [] }])
    await useUploadStore.getState().checkPorts()
    await vi.waitFor(() => expect(useUploadStore.getState().ports[0]?.label).toBe('COM8 (CP2102)'))
    expect(useUploadStore.getState().helper).toEqual(health)
    expect(mocks.listPorts).toHaveBeenLastCalledWith()
    expect(mocks.listCores).toHaveBeenCalled()
  })

  it('does not probe the helper during an upload', async () => {
    const { useUploadStore } = await freshStores()
    useUploadStore.setState({ helper: null, busy: true })
    mocks.checkBackend.mockClear()
    await useUploadStore.getState().probeHelper()
    expect(mocks.checkBackend).not.toHaveBeenCalled()
  })

  it('names a full disk when the helper refuses a core install for it', async () => {
    const { useUploadStore } = await freshStores()
    mocks.installCore.mockImplementation(async (_core: string, onLog: (chunk: string) => void) => {
      onLog('[disk-space] Only 1.2 GB is free on the drive holding C:\\Arduino15.\n')
    })
    await useUploadStore.getState().installCore('esp32:esp32')
    expect(useUploadStore.getState().status).toEqual({ phase: 'error', message: 'Not enough disk space — see output' })

    mocks.installCore.mockImplementation(async (_core: string, onLog: (chunk: string) => void) => {
      onLog('*** core install failed (exit 1) ***\n')
    })
    await useUploadStore.getState().installCore('esp32:esp32')
    expect(useUploadStore.getState().status.message).toBe('Core install failed')
  })

  it('does not call a core installed when its FastLED library failed', async () => {
    const { useUploadStore } = await freshStores()
    mocks.listCores.mockResolvedValue(['esp32:esp32'])
    mocks.installCore.mockImplementation(async (_core: string, onLog: (chunk: string) => void) => {
      onLog('*** FastLED library install failed (exit 1) ***\n')
    })
    await useUploadStore.getState().installCore('esp32:esp32')
    expect(useUploadStore.getState().status).toEqual({ phase: 'error', message: 'FastLED install failed — see output' })
  })

  it('records the board link each board was last flashed with, from project firmware only', async () => {
    const { useProjectStore, useUploadStore } = await freshStores()
    const { useUiStore } = await import('../../uiStore')
    const { useGraphStore, rootGraphEdges, rootGraphNodes } = await import('../../graphStore')
    const { boardLinkFingerprint } = await import('../boardLinkFlash')
    const part = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
    }) as unknown as StudioNode
    const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
      ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle })
    const id = useProjectStore.getState().createProject('Rig', workspace(['main'])).id
    // Board 1 shows a pattern whose brightness is a pot on Board 2.
    useGraphStore.getState().loadGraph([
      boardNode('board-root'), boardNode('board-2'),
      part('p1', 'SolidColor'), part('fade', 'BrightnessMod'), part('out1', 'MatrixOutput'),
      part('pot', 'PotInput', { boardId: 'board-2' }), part('knob', 'PotInput', { boardId: 'board-2' }),
    ], [wire('p1', 'frame', 'fade', 'frame'), wire('fade', 'frame', 'out1', 'frame'), wire('pot', 'value', 'fade', 'brightness')])
    const hash = () => {
      const state = useGraphStore.getState()
      return boardLinkFingerprint(rootGraphNodes(state), rootGraphEdges(state))
    }
    const flashedHash = () => useProjectStore.getState().projects
      .find((entry) => entry.id === id)?.uploadTargets?.['board-2']?.flashedLink
    const first = hash()
    expect(first).not.toBe(0)

    useUiStore.getState().setActiveBoardId('board-2')
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedFqbn: 'esp32:esp32:esp32',
      selectedPort: 'COM9',
    })
    mocks.uploadSketch.mockImplementation(async (_code, _fqbn, _port, onLog) => { onLog('Upload complete\n') })
    await useUploadStore.getState().runUpload('void loop() {}')
    expect(flashedHash()).toBe(first)

    // The link changes; a one-off test sketch is not the project's firmware.
    useGraphStore.setState({ edges: [...useGraphStore.getState().edges, wire('knob', 'value', 'fade', 'speed')] as never[] })
    const second = hash()
    expect(second).not.toBe(first)
    await useUploadStore.getState().runUpload('void loop() {}', undefined, { cache: false })
    expect(flashedHash()).toBe(first)
    // Re-sending the cached sketch flashes the link it was generated against.
    await useUploadStore.getState().runLastUpload()
    expect(flashedHash()).toBe(first)
    // Picking a port says nothing about what the board runs.
    useUploadStore.getState().setSelectedPort('COM10')
    expect(flashedHash()).toBe(first)

    // A failed upload records nothing.
    mocks.uploadSketch.mockImplementationOnce(async (_code, _fqbn, _port, onLog) => { onLog('*** FAILED ***\n') })
    await useUploadStore.getState().runUpload('void loop() {}')
    expect(useUploadStore.getState().status.phase).toBe('error')
    expect(flashedHash()).toBe(first)

    await useUploadStore.getState().runShowUpload({ player: 'player-ino', files: [] })
    expect(flashedHash()).toBe(second)
  })
})

describe('serial monitor hand-over', () => {
  it('stays connected when the monitor it replaced finishes late', async () => {
    const releases: (() => void)[] = []
    mocks.monitorSerial.mockReset().mockImplementation(() => new Promise<void>((resolve) => { releases.push(resolve) }))
    const { useUploadStore } = await freshStores()
    useUploadStore.setState({ selectedPort: 'COM7', busy: false })

    void useUploadStore.getState().startSerial()
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    useUploadStore.getState().stopSerial()
    void useUploadStore.getState().startSerial()
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    releases[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(useUploadStore.getState().serialConnected).toBe(true)
    useUploadStore.getState().stopSerial()
    releases[1]()
  })
})
