import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import MatrixOutputDeployPopup from '../MatrixOutputDeployPopup'
import CapacityWatcher from '../CapacityWatcher'
import TrustBanner from '../../TrustBanner/TrustBanner'
import { clearPatternContentTrustForTests } from '../../../state/patterns/patternTrust'
import { useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useMusicStore } from '../../../state/player/musicStore'
import { useProjectStore } from '../../../state/projectStore'
import { useStreamStore } from '../../../state/output/streamStore'
import { streamReceiverSignature, useStreamReceiverRecord } from '../../../state/output/streamReceiverRecord'
import { useCapacityStore } from '../../../state/upload/capacityStore'
import { generateCpp } from '../../../codegen/cppGenerator'
import { generateWiringDiagnosticSketch } from '../../../codegen/sketches/wiringDiagnosticGenerator'
import { buildGraphDiagnostics, findDeployBlockingErrors, findFirmwareRamBudgetIssue, findHub75TopologyDiagnosticErrors } from '../../../utils/validateGraph'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import { bakeCustomDisplayAssets, type BakedCustomDisplayAssets } from '../../../utils/bakeCustomDisplayAssets'
import { customDisplayAssetRequests } from '../../../state/displays/customDisplayResources'

vi.mock('../../../utils/bakeCustomDisplayAssets', () => ({ bakeCustomDisplayAssets: vi.fn() }))

vi.mock('../../../codegen/cppGenerator', () => ({
  generateCpp: vi.fn(() => '// sketch'),
}))

vi.mock('../../../codegen/showGenerator', () => ({
  generateShowSketch: vi.fn(() => '// show sketch'),
  isPatternShow: vi.fn(() => false),
}))

vi.mock('../../../codegen/sketches/streamReceiverGenerator', () => ({
  generateStreamReceiverSketch: vi.fn(() => '// stream receiver'),
  streamLayoutForGraph: vi.fn(() => ({ width: 16, height: 16, map: [0] })),
  streamReceiverCapabilityNotes: vi.fn(() => []),
}))

vi.mock('../../../codegen/sketches/wiringDiagnosticGenerator', () => ({
  generateWiringDiagnosticSketch: vi.fn(() => '// wiring diagnostic'),
}))

vi.mock('../../../utils/showUpload', () => ({
  sdShowConnected: vi.fn((nodes: Array<{ data: { nodeType: string } }>) =>
    nodes.some((node) => node.data.nodeType === 'SDCard')
      && nodes.some((node) => node.data.nodeType === 'PerformanceGenerator')),
  readySongCount: vi.fn(() => 0),
  musicPlayerUsesDemoTrack: vi.fn(() => false),
  analysedShows: vi.fn(() => []),
  // Fresh by default: the drift refusal has its own coverage in
  // utils/__tests__/showUpload.test.ts, and every case here is about the
  // upload path rather than about a stale show.
  showPackagingIssues: vi.fn(() => []),
  buildShowPayload: vi.fn(() => null),
  buildShowPlayerForMeasurement: vi.fn(() => '// player sketch'),
}))

// The graph rules themselves are proven against real graphs in
// utils/__tests__/deployGates.test.ts. What this file owns is the wiring: that
// whatever findDeployBlockingErrors reports actually disables the buttons.
vi.mock('../../../utils/validateGraph', () => ({
  findDeployBlockingErrors: vi.fn(() => []),
  findMirroredOutputMismatches: vi.fn(() => []),
  findHub75TopologyDiagnosticErrors: vi.fn(() => []),
  findFirmwareRamBudgetIssue: vi.fn(() => null),
  buildGraphDiagnostics: vi.fn(() => []),
}))

function setMatrixGraph() {
  useGraphStore.setState({
    nodes: [{
      id: 'matrix',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: 'Matrix Output',
        nodeType: 'MatrixOutput',
        category: 'output',
        properties: { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 },
        inputs: [],
        outputs: [],
      },
    }] as never[],
    edges: [],
    selectedNodeId: null,
    graphData: {},
    graphs: { root: { id: 'root', name: 'Main' } },
    activeGraphId: 'root',
  })
}

function setDisplayOnlyGraph() {
  useGraphStore.setState({
    nodes: [{
      id: 'rtc', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'RTC Clock', nodeType: 'RTCInput', category: 'input', properties: {}, inputs: [], outputs: [] },
    }, {
      id: 'panel', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Display Panel', nodeType: 'TransportDisplay', category: 'output',
        properties: { enabled: true, partId: 'st7789v-xpt2046-touch-240x320' }, inputs: [], outputs: [],
      },
    }] as never[],
    edges: [{
      id: 'clock-panel', source: 'rtc', sourceHandle: 'display',
      target: 'panel', targetHandle: 'display',
    }] as never[],
    selectedNodeId: null,
    graphData: {},
    graphs: { root: { id: 'root', name: 'Main' } },
    activeGraphId: 'root',
  })
}

function setHub75Grid() {
  setMatrixGraph()
  useGraphStore.setState({
    nodes: useGraphStore.getState().nodes.map((matrix) => ({
      ...matrix,
      data: {
        ...matrix.data,
        properties: {
          ...matrix.data.properties,
          width: 64,
          height: 64,
          form: 'hub75',
          layout: 'panels',
          tilesX: 2,
          tilesY: 2,
          tileSerpentine: true,
          tileRotations: '0,90,180,270',
        },
      },
    })) as never[],
  })
}

describe('MatrixOutputDeployPopup', () => {
  beforeEach(() => {
    vi.mocked(bakeCustomDisplayAssets).mockReset()
    vi.mocked(generateCpp).mockClear().mockReturnValue('// sketch')
    localStorage.clear()
    setMatrixGraph()
    useGraphStore.setState({ displayDocuments: {}, trusted: true })
    useMusicStore.setState({ entries: [] })
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useStreamStore.setState({ streaming: false, fps: 0, error: '', start: vi.fn(), stop: vi.fn() })
    useCapacityStore.getState().clear()
    useUploadStore.setState({
      helper: null,
      installedCores: [],
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: '',
      portsScanned: true,
      ports: [],
      busy: false,
      status: { phase: 'idle', message: '' },
      codeViewOpen: false,
      deployPopupOpen: true,
      refreshHelper: vi.fn(),
      refreshPorts: vi.fn(),
      installCore: vi.fn(),
      openBoardPopup: vi.fn(),
      openCliPopup: vi.fn(),
      openConsole: vi.fn(),
      openCodeView: vi.fn(),
      closeDeployPopup: vi.fn(),
      runUpload: vi.fn(),
      runLastUpload: vi.fn(),
      runShowUpload: vi.fn(),
      exportIno: vi.fn(),
      exportPlatformio: vi.fn(),
      exportBinary: vi.fn(),
    })
  })

  afterEach(() => {
    vi.mocked(findDeployBlockingErrors).mockReturnValue([])
    vi.mocked(findHub75TopologyDiagnosticErrors).mockReturnValue([])
    vi.mocked(findFirmwareRamBudgetIssue).mockReturnValue(null)
  })

  it('says it is preparing before the sketch is generated, and takes one click', async () => {
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'sc', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [{ id: 'e', source: 'sc', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }] as never[],
    })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedPort: 'COM4',
      ports: [{ address: 'COM4', label: 'COM4', protocol: 'serial', boards: [] }],
      status: { phase: 'error', message: 'Error — see output' },
    })
    const view = render(<MatrixOutputDeployPopup />)
    const upload = view.getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement
    await waitFor(() => expect(upload.disabled, upload.title).toBe(false))
    expect(view.getByRole('alert').textContent).toBe('Error — see output')
    vi.mocked(generateCpp).mockClear()

    fireEvent.click(upload)
    expect(upload.textContent).toBe('Preparing…')
    expect(upload.disabled).toBe(true)
    expect(view.queryByRole('alert')).toBeNull()
    expect(generateCpp).not.toHaveBeenCalled()
    fireEvent.click(upload)

    await waitFor(() => expect(useUploadStore.getState().runUpload).toHaveBeenCalledWith('// sketch', undefined))
    await waitFor(() => expect(upload.textContent).toBe('↑ Upload'))
    expect(useUploadStore.getState().runUpload).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('waits for the banner decision, including an open pattern (%s)', (openPattern) => {
    clearPatternContentTrustForTests()
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'foreign-code', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Code', nodeType: 'Code', category: 'pattern',
          properties: { code: 'return foreignUploadRevision()' }, inputs: [], outputs: [] },
      }] as never[],
      edges: [{ id: 'frame', source: 'foreign-code', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }],
      trusted: false,
    })
    if (openPattern) {
      const [matrix, code] = useGraphStore.getState().nodes
      const group = {
        ...code, id: 'pattern-instance',
        data: { ...code.data, nodeType: 'Group', properties: { groupId: 'foreign-pattern' } },
      }
      useGraphStore.setState({
        nodes: [code, {
          ...code, id: 'group-output',
          data: { ...code.data, nodeType: 'GroupOutput', properties: {},
            inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], outputs: [] },
        }],
        edges: [{ id: 'inside', source: code.id, sourceHandle: 'frame', target: 'group-output', targetHandle: 'frame' }],
        activeGraphId: 'foreign-pattern',
        graphs: { root: { id: 'root', name: 'Main' }, 'foreign-pattern': { id: 'foreign-pattern', name: 'Foreign' } },
        graphData: { root: { nodes: [matrix, group], edges: [
          { id: 'frame', source: group.id, sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' },
        ] } },
      })
    }
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedPort: 'COM7', portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [] }],
    })
    const view = render(<><TrustBanner /><MatrixOutputDeployPopup /></>)
    const upload = view.getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement
    expect(upload.disabled).toBe(true)
    expect(view.getAllByRole('button', { name: 'Run it' })).toHaveLength(1)
    fireEvent.click(view.getByRole('button', { name: 'Review question' }))
    expect(document.activeElement).toBe(view.getByRole('button', { name: 'Run it' }))
    expect(useGraphStore.getState().trusted).toBe(false)
    expect(useUploadStore.getState().runUpload).not.toHaveBeenCalled()
    fireEvent.click(view.getByRole('button', { name: 'Run it' }))
    expect(useGraphStore.getState().trusted).toBe(true)
    expect(view.queryByRole('button', { name: 'Review question' })).toBeNull()
    // This fixture has no saved project target, so saving the permission
    // clears its session-only port. Restore that separate readiness input.
    act(() => useUploadStore.setState({ selectedPort: 'COM7' }))
    expect(upload.disabled, upload.title).toBe(false)
  })

  it.each([false, true])('shares artwork with capacity and waits before upload/export (retry: %s)', async (failFirst) => {
    const document = createDisplayDocument('document')
    document.widgets = [{ id: 'art', type: 'Image/Icon', label: 'Art',
      bounds: { x: 0, y: 0, width: 24, height: 24 },
      properties: { assetId: 'icon:power', tint: true } }]
    const page = createPhoneDocument('page', [])
    const request = customDisplayAssetRequests(document)[0]
    const baked = [{ ...request, data: new Uint8Array(24 * 24).fill(255) }]
    let resolve!: (value: BakedCustomDisplayAssets) => void
    vi.mocked(bakeCustomDisplayAssets).mockReturnValue(new Promise((done) => { resolve = done }))
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        // The panel carries the screen drawn on it; artwork is prepared for it.
        id: 'screen', type: 'studioNode', position: { x: 0, y: 0 },
        data: { nodeType: 'TransportDisplay', label: 'Touch panel', category: 'output',
          properties: { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'document' },
          inputs: [], outputs: [] },
      }, {
        // Its page design draws no art, which is still told apart from art that is missing.
        id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
        data: { nodeType: 'WebRemoteInput', label: 'Web Remote', category: 'input',
          properties: { controls: [], displayId: 'page' }, inputs: [], outputs: [] },
      }] as never[],
      edges: [
        { id: 'frame', source: 'pattern', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' },
      ],
      displayDocuments: { document, page },
    })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [] }],
    })
    const { getByRole, getByText } = render(<><CapacityWatcher /><MatrixOutputDeployPopup /></>)
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(1)
    expect(generateCpp).not.toHaveBeenCalled()
    expect(useCapacityStore.getState().status).toBe('preparing')
    expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBeNull()
    expect(getByText('Preparing display images…')).toBeTruthy()
    expect((getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: /View Code/ }) as HTMLButtonElement).disabled).toBe(true)
    if (failFirst) {
      const message = 'Could not bake Power at 24x24: SVG decoder failed'
      await act(async () => resolve({ assets: [], issues: [{ code: 'asset-data', message }] }))
      expect(getByText(`Touch panel: ${message}`)).toBeTruthy()
      expect(useCapacityStore.getState().status).toBe('preparation-failed')
      expect(useCapacityStore.getState().target?.preparationError).toBe(`Touch panel: ${message}`)
      expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBeNull()
      expect(generateCpp).not.toHaveBeenCalled()
      expect((getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(true)
      expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(true)
      vi.mocked(bakeCustomDisplayAssets).mockResolvedValue({ assets: baked, issues: [] })
      fireEvent.click(getByRole('button', { name: 'Retry display images' }))
      await waitFor(async () => expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBe('// sketch'))
      expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(2)
    } else {
      await act(async () => resolve({ assets: baked, issues: [] }))
    }
    expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBe('// sketch')
    expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(false)
    vi.mocked(generateCpp).mockClear()
    fireEvent.click(getByRole('button', { name: /Export .ino/ }))
    await waitFor(() => expect(useUploadStore.getState().exportIno).toHaveBeenCalledWith('// sketch'))
    expect(generateCpp).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ displayDocuments: { document, page }, customDisplayAssets: { document: baked }, phonePageArt: { page: {} } }))
    vi.mocked(generateCpp).mockClear()
    fireEvent.click(getByRole('button', { name: '↑ Upload' }))
    await waitFor(() => expect(useUploadStore.getState().runUpload).toHaveBeenCalledWith('// sketch', undefined))
    expect(generateCpp).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ displayDocuments: { document, page }, customDisplayAssets: { document: baked }, phonePageArt: { page: {} } }))
  })

  it('generates the sketch for View Code only once the open code view has painted', async () => {
    // A large show sketch takes seconds; generating it on mount froze the
    // switch to the Upload tab, and generating it inside the click froze that.
    const { findByText, getByText } = render(<MatrixOutputDeployPopup />)
    expect(generateCpp).not.toHaveBeenCalled()

    act(() => useUploadStore.setState({ codeViewOpen: true }))
    expect(getByText('// generating the sketch…')).toBeTruthy()
    expect(generateCpp).not.toHaveBeenCalled()
    expect(await findByText('// sketch')).toBeTruthy()
    expect(generateCpp).toHaveBeenCalledTimes(1)
  })

  it('keeps readiness collapsed behind the action-needed gate', () => {
    const { getByRole, queryByText } = render(<MatrixOutputDeployPopup />)

    expect(queryByText(/^Build tools are not running\./)).toBeNull()
    fireEvent.click(getByRole('button', { name: /Build tools & port/i }))
    // A source checkout: the page is not served by the build tools themselves.
    expect(queryByText(/^Build tools are not running\. In a source checkout, run npm run helper/)).toBeTruthy()
  })

  it('shows the board-derived RAM verdict as a pre-build blocker', () => {
    const message = 'Estimated internal RAM (~75 KB) exceeds Generic ESP32 DevKit, 38-pin\'s ~48 KB design budget. Largest contributor: display allocations (~74 KB).'
    vi.mocked(findFirmwareRamBudgetIssue).mockReturnValue({ message } as never)
    useGraphStore.setState({
      edges: [{ id: 'frame', source: 'pattern', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }] as never[],
    })

    const { getByRole, getByText } = render(<MatrixOutputDeployPopup />)

    expect(getByText(message)).toBeTruthy()
    expect((getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps output visible beside the inline controls without a launcher button', () => {
    const { getByRole, getByText, queryByRole } = render(<MatrixOutputDeployPopup inline />)

    expect(getByRole('log', { name: 'Upload and serial output' })).toBeTruthy()
    expect(queryByRole('button', { name: /Output \/ Serial/i })).toBeNull()
    expect(getByText('Firmware')).toBeTruthy()
    expect(getByText('Diagnostics')).toBeTruthy()
    expect(getByText('Live control')).toBeTruthy()
  })

  it('docks the deploy controls in the host panel and leaves the console the pane', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)

    const { getByRole, getByText } = render(
      <MatrixOutputDeployPopup inline controlsHost={host} />)

    // The tools move whole: the heading, the upload button and the sections
    // are all in the panel that replaced the node library.
    expect(host.contains(getByText('Deploy to hardware'))).toBe(true)
    expect(host.contains(getByRole('button', { name: '↑ Upload' }))).toBe(true)
    expect(host.contains(getByText('Firmware'))).toBe(true)
    // The console stays where it was, outside the docked panel.
    expect(host.contains(getByRole('log', { name: 'Upload and serial output' }))).toBe(false)

    host.remove()
  })

  it('keeps the controls beside the console when there is no host panel', () => {
    const { getByRole, getByText } = render(<MatrixOutputDeployPopup inline />)

    // A collapsed sidebar removes the host, and the tools must not go with it.
    // The console sits in its column, and the column in the workbench.
    const workbench = getByRole('log', { name: 'Upload and serial output' }).parentElement?.parentElement
    expect(workbench?.contains(getByText('Deploy to hardware'))).toBe(true)
  })

  /*
   * The bench instrument, and the one place it can go missing.
   *
   * HW-11's four runs and its hour-long soak read this card and nothing else,
   * and the card was unmounted once already when telemetry stopped being a
   * user-facing feature. The docked branch is the hazard: it renders the
   * console alone rather than the whole workbench, so a card attached to the
   * workbench body would simply not exist on the Upload tab — which is the
   * only place anyone would look for it.
   */
  describe('the device telemetry card', () => {
    const askForTelemetry = () => {
      useGraphStore.setState({
        nodes: [...useGraphStore.getState().nodes, {
          id: 'board', type: 'studioNode', position: { x: 0, y: 0 },
          data: {
            label: 'Board', nodeType: 'Board', category: 'output',
            properties: { profileId: 'esp32-generic-devkit-38pin', reportTelemetry: true },
            inputs: [], outputs: [],
          },
        }] as never[],
      })
    }

    it('stays out of the way until the Board asks for it', () => {
      const { queryByText } = render(<MatrixOutputDeployPopup inline />)
      expect(queryByText('Device telemetry')).toBeNull()
    })

    it('appears once the Board property is on, before any upload', () => {
      askForTelemetry()
      const { getByRole, getByText } = render(<MatrixOutputDeployPopup inline />)
      expect(getByText('Device telemetry')).toBeTruthy()
      // In the console's own column, under it. As a sibling grid item it fell
      // into a row below a console filling the height, and was clipped away.
      const column = getByRole('log', { name: 'Upload and serial output' }).parentElement
      expect(column?.contains(getByText('Device telemetry'))).toBe(true)
    })

    it('follows the console into the docked layout rather than the controls', () => {
      askForTelemetry()
      const host = document.createElement('div')
      document.body.appendChild(host)

      const { getByText } = render(<MatrixOutputDeployPopup inline controlsHost={host} />)

      const card = getByText('Device telemetry')
      expect(card).toBeTruthy()
      // Beside the console, not portaled into the sidebar with the controls.
      expect(host.contains(card)).toBe(false)

      host.remove()
    })
  })

  it('shows normal upload tools for a display-only build', () => {
    setDisplayOnlyGraph()

    const { getByRole, getByText } = render(<MatrixOutputDeployPopup inline />)

    expect(getByText('Deploy to hardware')).toBeTruthy()
    expect(getByRole('button', { name: '↑ Upload' })).toBeTruthy()
    expect(getByText('Firmware')).toBeTruthy()
    expect((getByRole('button', { name: 'Setup…' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: 'Flash Stream Receiver' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: 'Live Stream' }) as HTMLButtonElement).disabled).toBe(true)
    expect(getByText('Diagnostics')).toBeTruthy()
    expect(getByText('Live control')).toBeTruthy()
  })

  it('keeps the compiler picker under Build tools & port as an advanced choice', () => {
    const setEngine = vi.fn()
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: true },
      setEngine,
    })

    const { getByRole, queryByRole } = render(<MatrixOutputDeployPopup inline />)
    expect(queryByRole('group', { name: 'Compiler' })).toBeNull()
    fireEvent.click(getByRole('button', { name: /Build tools & port/i }))
    const enginePicker = getByRole('group', { name: 'Compiler' })
    const engineButtons = Array.from(enginePicker.querySelectorAll('button'))
    expect(engineButtons.map((button) => button.textContent)).toEqual(['fbuild', 'arduino-cli'])

    fireEvent.click(getByRole('button', { name: 'arduino-cli' }))
    expect(setEngine).toHaveBeenCalledWith('arduino-cli')
  })

  it('offers single-step fixes for missing core and missing port', () => {
    const installCore = vi.fn()
    const openBoardPopup = vi.fn()
    useUploadStore.setState({
      helper: { ok: true, engine: 'arduino-cli', arduinoCli: true, fbuild: false, version: '1.1.0' },
      installedCores: [],
      selectedPort: '',
      portsScanned: true,
      ports: [],
      installCore,
      openBoardPopup,
    })

    const { getByRole, getByText } = render(<MatrixOutputDeployPopup />)
    fireEvent.click(getByRole('button', { name: /Build tools & port/i }))

    expect(getByText('ESP32-S3 needs its board support package (esp32:esp32) installed.')).toBeTruthy()
    fireEvent.click(getByRole('button', { name: 'Install board support: Board support' }))
    expect(installCore).toHaveBeenCalledWith('esp32:esp32')

    fireEvent.click(getByRole('button', { name: 'Choose port: Connection' }))
    expect(openBoardPopup).toHaveBeenCalled()
  })

  it('lists each step to the board separately and never says "Ready to upload" for the tools alone', () => {
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [] }],
    })
    vi.mocked(findDeployBlockingErrors).mockReturnValueOnce(['LED output: frame input is not connected'])

    const view = render(<MatrixOutputDeployPopup />)
    const section = view.getByRole('region', { name: 'Getting to your board' })
    const rows = Array.from(section.querySelectorAll('summary')).map((row) => row.getAttribute('aria-label'))
    expect(rows).toEqual([
      expect.stringMatching(/^Preview: /),
      'Graph: 1 thing to fix (needed before upload)',
      expect.stringMatching(/^Capacity: Not checked yet/),
      'Connection: USB Serial · connected (done)',
    ])
    // Tools and port can be ready while the graph is not; the badge must not
    // speak for the rest.
    expect(view.queryByText('Ready to upload')).toBeNull()
    expect(view.getByRole('button', { name: /Build tools & port/i }).textContent).toMatch(/Ready$/)
  })

  it('counts a Checks error the deploy gate does not list on the Graph row', () => {
    vi.mocked(buildGraphDiagnostics).mockReturnValue([{
      id: 'matrix-input', severity: 'error', category: 'connection', title: 'LED output has no input',
      message: '', fix: '', nodeIds: ['matrix'],
    }])

    const view = render(<MatrixOutputDeployPopup />)
    const section = view.getByRole('region', { name: 'Getting to your board' })
    const rows = Array.from(section.querySelectorAll('summary')).map((row) => row.getAttribute('aria-label'))
    expect(rows).toContain('Graph: 1 thing to fix (needed before upload)')
    vi.mocked(buildGraphDiagnostics).mockReturnValue([])
  })

  it('names a remembered, absent port as selected but disconnected, and a refresh restores it', async () => {
    const refreshPorts = vi.fn(async () => {
      useUploadStore.setState({ ports: [{ address: 'COM6', label: 'COM6', protocol: 'serial', boards: [] }] })
    })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM6',
      portsScanned: true,
      ports: [],
      refreshPorts,
    })

    const view = render(<MatrixOutputDeployPopup />)
    // The heading keeps the selection and says the board is not on it.
    expect(view.getAllByText(/COM6 selected · disconnected/).length).toBeGreaterThan(0)
    expect((view.getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(view.getByRole('button', { name: /Build tools & port/i }))
    expect(view.getAllByText(/COM6 is selected but no board is connected to it/).length).toBeGreaterThan(0)

    fireEvent.click(view.getByRole('button', { name: 'Refresh ports: Connection' }))
    await waitFor(() => expect(view.getAllByText(/COM6 · connected/).length).toBeGreaterThan(0))
    expect(view.queryByText(/disconnected/)).toBeNull()
  })

  it('can flash the blink test with no LED output and a graph that cannot deploy', () => {
    const runUpload = vi.fn()
    setDisplayOnlyGraph()
    vi.mocked(findDeployBlockingErrors).mockReturnValue(['The graph has a blocking error'])
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)

    expect((getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
    const blinkButton = getByRole('button', { name: 'Flash Blink' }) as HTMLButtonElement
    expect(blinkButton.disabled).toBe(false)

    fireEvent.click(blinkButton)
    expect(runUpload).toHaveBeenCalledWith(expect.stringContaining('FLS blink'), undefined, { cache: false })
    vi.mocked(findDeployBlockingErrors).mockReturnValue([])
  })

  it('keeps the blink test off until a board can be flashed', () => {
    useUploadStore.setState({ helper: null, selectedPort: '', ports: [] })
    const { getByRole } = render(<MatrixOutputDeployPopup />)
    expect((getByRole('button', { name: 'Flash Blink' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('can flash the wiring test without a frame input and without caching it as the last sketch', () => {
    const runUpload = vi.fn()
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)

    const uploadButton = getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement
    const wiringButton = getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement

    expect(uploadButton.disabled).toBe(true)
    expect(wiringButton.disabled).toBe(false)

    fireEvent.click(wiringButton)
    expect(runUpload).toHaveBeenCalledWith('// wiring diagnostic', undefined, { cache: false })
  })

  it("holds Live Stream until this output's receiver is the last thing flashed to the port", () => {
    buildableGraph()
    const runUpload = vi.fn()
    const start = vi.fn()
    useStreamStore.setState({ start })
    useStreamReceiverRecord.setState({ receivers: {} })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole, getByText } = render(<MatrixOutputDeployPopup />)
    const live = getByRole('button', { name: 'Live Stream' }) as HTMLButtonElement
    expect(live.disabled).toBe(true)
    expect(getByText(/Flash the Stream Receiver first/)).toBeTruthy()

    fireEvent.click(getByRole('button', { name: 'Flash Stream Receiver' }))
    const signature = streamReceiverSignature('// stream receiver')
    expect(runUpload).toHaveBeenCalledWith('// stream receiver', undefined, { cache: false, streamReceiver: signature })

    // What uploadStore records once that flash finishes.
    act(() => useStreamReceiverRecord.getState().recordFlash('COM7', signature))
    expect(live.disabled).toBe(false)
    fireEvent.click(live)
    expect(start).toHaveBeenCalled()

    // Any other sketch through the port replaces the receiver.
    act(() => useStreamReceiverRecord.getState().recordFlash('COM7', null))
    expect(live.disabled).toBe(true)
  })

  function buildableGraph() {
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'sc', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [{ id: 'e', source: 'sc', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }] as never[],
      trusted: true,
    })
  }

  it('compiles the current sketch for Export Binary, below the two source exports', async () => {
    const exportBinary = vi.fn()
    buildableGraph()
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
      exportBinary,
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    const exportIno = getByRole('button', { name: /Export .ino/ })
    const exportPio = getByRole('button', { name: /Export PlatformIO/ })
    const exportBin = getByRole('button', { name: /Export Binary/ })
    expect(exportIno.nextElementSibling).toBe(exportPio)
    expect(exportPio.nextElementSibling).toBe(exportBin)

    // Regenerated at the click, like Upload — not the memoized View Code text.
    vi.mocked(generateCpp).mockReturnValue('// freshly regenerated sketch')
    fireEvent.click(exportBin)

    await waitFor(() => expect(exportBinary).toHaveBeenCalledWith(
      '// freshly regenerated sketch',
      undefined,
    ))
  })

  it('exports the current sketch as a PlatformIO project with no helper running', async () => {
    const exportPlatformio = vi.fn()
    buildableGraph()
    useUploadStore.setState({ helper: null, exportPlatformio })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    const button = getByRole('button', { name: /Export PlatformIO/ }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    expect(button.title).toContain('platformio.ini for this board')

    // Regenerated at the click, like the other exports.
    vi.mocked(generateCpp).mockReturnValue('// freshly regenerated sketch')
    fireEvent.click(button)
    await waitFor(() => expect(exportPlatformio).toHaveBeenCalledWith('// freshly regenerated sketch', undefined))
  })

  it('offers no PlatformIO project for a board PlatformIO has no entry for', () => {
    buildableGraph()
    useUploadStore.setState({ selectedFqbn: 'rp2040:rp2040:rpipico' })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    const button = getByRole('button', { name: /Export PlatformIO/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('No PlatformIO board is recorded for RP2040 (Pico). Use Export .ino for this board.')
    // The sketch itself still exports.
    expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('cannot export a binary with no helper to compile it', () => {
    // The .ino is generated in the browser and needs no toolchain; an image
    // does, so the two buttons do not share a disabled rule.
    buildableGraph()
    useUploadStore.setState({ helper: null })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    expect((getByRole('button', { name: /Export .ino/ }) as HTMLButtonElement).disabled).toBe(false)
    expect((getByRole('button', { name: /Export Binary/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('regenerates the normal sketch when Upload is clicked', async () => {
    const runUpload = vi.fn()
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'sc', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [{ id: 'e', source: 'sc', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }] as never[],
      trusted: true,
    })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.5.20' },
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    // Simulate a generator module changing after the popup's displayed sketch
    // was memoized, as happens during local hot reload while validating hardware.
    vi.mocked(generateCpp).mockReturnValue('// freshly regenerated sketch')
    fireEvent.click(getByRole('button', { name: '↑ Upload' }))

    await waitFor(() => expect(runUpload).toHaveBeenCalledWith(
      '// freshly regenerated sketch',
      undefined,
    ))
  })

  describe('the capacity meter only blocks on a current measurement', () => {
    const OVERFLOW = {
      ok: false, overflow: true, target: 'esp32:esp32:esp32s3',
      flash: { usedBytes: 0, limitBytes: 0, percent: 122 }, ram: null, error: 'Design is too large for this board',
    }

    function readyToUploadAFrame() {
      useGraphStore.setState({
        nodes: [...useGraphStore.getState().nodes, {
          id: 'sc',
          type: 'studioNode',
          position: { x: 0, y: 0 },
          data: { label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
        }] as never[],
        edges: [{ id: 'e', source: 'sc', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }] as never[],
      })
      useUploadStore.setState({
        helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.5.16' },
        selectedPort: 'COM7',
        portsScanned: true,
        ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      })
    }

    it('blocks Upload on an overflow measured against this exact design', () => {
      readyToUploadAFrame()
      useCapacityStore.setState({ status: 'measured', result: OVERFLOW as never })

      const { getByRole } = render(<MatrixOutputDeployPopup />)
      expect((getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(true)
    })

    it('does not block Upload on an overflow the user may already have fixed', () => {
      // Checks are user-initiated, so a reading goes stale the moment the graph
      // changes — including the change that shrank the design. Blocking on a
      // stale overflow would trap someone behind a number they are under no
      // obligation to refresh, for a build that now fits.
      readyToUploadAFrame()
      useCapacityStore.setState({ status: 'stale', result: OVERFLOW as never })

      const { getByRole } = render(<MatrixOutputDeployPopup />)
      expect((getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(false)
    })

    it('holds every flash behind a running check, with its own Cancel', () => {
      readyToUploadAFrame()
      const cancel = vi.fn()
      useCapacityStore.setState({ status: 'checking', checkStartedAt: Date.now(), cancel })

      const view = render(<MatrixOutputDeployPopup />)
      expect((view.getByRole('button', { name: /^Checking capacity · / }) as HTMLButtonElement).disabled).toBe(true)
      expect((view.getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
      expect((view.getByRole('button', { name: /Flash Stream Receiver/ }) as HTMLButtonElement).disabled).toBe(true)

      view.getByRole('button', { name: /Cancel capacity check/ }).click()
      expect(cancel).toHaveBeenCalledTimes(1)

      act(() => { useCapacityStore.setState({ status: 'idle' }) })
      expect((view.getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement).disabled).toBe(false)
      expect(view.queryByRole('button', { name: /Cancel capacity check/ })).toBeNull()
    })

    it('leads the meter with what the reading establishes', () => {
      // A current overflow is a verdict; the same figures from an older graph
      // are only the last check, and a design never measured has no verdict.
      readyToUploadAFrame()
      useCapacityStore.setState({ status: 'measured', result: OVERFLOW as never })
      const view = render(<MatrixOutputDeployPopup />)
      expect(view.getByText(/^Too big: .*flash 122%/)).toBeTruthy()

      act(() => { useCapacityStore.setState({ status: 'stale' }) })
      expect(view.getByText(/^Last check: .*flash 122%.*before your last edits/)).toBeTruthy()

      act(() => { useCapacityStore.setState({ status: 'idle', result: null }) })
      expect(view.getByText(/^Capacity: .*not checked/)).toBeTruthy()
      expect(view.queryByText(/^Fits:/)).toBeNull()
    })
  })

  it('blocks Flash Wiring Test on an unsupported HUB75 config', () => {
    // Regression: findHub75ConfigErrors (multi-route/non-Matrix-layout/
    // supersample) used to be surfaced only in the Graph Health drawer, never
    // in this popup's own blockingErrors — so Flash Wiring Test (which needs
    // no frame input, unlike Upload) stayed clickable for a HUB75 shape
    // cppGenerator.ts can't actually emit. It reaches the buttons through the
    // shared deploy gate now.
    vi.mocked(findDeployBlockingErrors).mockReturnValue([
      'Matrix Output: a HUB75 panel supports only the Matrix layout or a Panels chain so far — switch layout to Matrix or Panels, or replace the panel with an addressable LED matrix on the Hardware tab.',
    ])
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)

    const wiringButton = getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement
    expect(wiringButton.disabled).toBe(true)
  })

  it('lists a problem once when two sources report it', () => {
    // Real pair: a control-routing error blocks the display-asset bake (so
    // useCustomDisplayAssets reports it, deduping its own two sources for the
    // same reason) and is also an output-runtime error in the deploy gate, which
    // now enforces those. Two mocked sources stand in for that overlap here —
    // getByText is the assertion, since it throws on a duplicate render.
    const shared = 'Panel: a generated show controller cannot read these Controls wires.'
    vi.mocked(findDeployBlockingErrors).mockReturnValue([shared])
    vi.mocked(findFirmwareRamBudgetIssue).mockReturnValue({ message: shared } as never)
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
    })

    const { getByRole, queryAllByText, getByText } = render(<MatrixOutputDeployPopup />)

    // A graph problem is Graph Health's to explain: said here once, as a
    // count that opens it, and never repeated as its own line.
    expect(queryAllByText(shared)).toHaveLength(0)
    expect(getByText(/to have something to upload/)).toBeTruthy()
    expect((getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('names the first thing in the way beside a quietly disabled Upload, with the button that clears it', () => {
    useUiStore.setState({ workspaceMode: 'upload' } as never)
    const { getByRole } = render(<MatrixOutputDeployPopup />)
    const upload = getByRole('button', { name: '↑ Upload' }) as HTMLButtonElement
    expect(upload.disabled).toBe(true)
    const reason = document.getElementById(upload.getAttribute('aria-describedby') ?? '')
    expect(reason?.textContent).toBe('Connect a pattern to an LED output to have something to upload.')
    fireEvent.click(getByRole('button', { name: 'Go to Graph' }))
    expect(useUiStore.getState().workspaceMode).toBe('graph')
  })

  it('blocks deploy actions when a numeric property expression is invalid', () => {
    // The gap the shared gate closed. validateGraph and Graph Health both call
    // an unparseable expression an error, but this popup assembled its own
    // blocker list and omitted findScalarExpressionErrors — so Upload/Export
    // shipped a sketch in which the property had silently fallen back to its
    // library default (resolveNodeNumericProperties), doing something other
    // than what the node's editor says.
    vi.mocked(findDeployBlockingErrors).mockReturnValue([
      'Random max has an invalid numeric expression: unknown + 1',
    ])
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
    })

    const { getByRole, getByText } = render(<MatrixOutputDeployPopup />)

    expect((getByRole('button', { name: '↓ Export .ino' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
    expect(getByText(/to have something to upload/)).toBeTruthy()
  })

  it('blocks Export .ino when a formula node would not survive codegen validation', () => {
    // The C++ generator refuses to emit unvalidated formula source (it falls
    // back to a blank render), so an invalid formula must block export rather
    // than quietly shipping a sketch that does something else.
    vi.mocked(findDeployBlockingErrors).mockReturnValue([
      'Formula Pattern has an invalid formula: 0.0f; digitalWrite(2, HIGH); float _x = 0',
    ])
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)

    expect((getByRole('button', { name: '↓ Export .ino' }) as HTMLButtonElement).disabled).toBe(true)
    expect((getByRole('button', { name: 'Flash Wiring Test' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers a dedicated HUB75 topology flash for a valid folded grid', () => {
    setHub75Grid()
    const runUpload = vi.fn()
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole } = render(<MatrixOutputDeployPopup />)
    const topologyButton = getByRole('button', { name: 'Flash HUB75 Topology' }) as HTMLButtonElement
    expect(topologyButton.disabled).toBe(false)

    fireEvent.click(topologyButton)
    expect(generateWiringDiagnosticSketch).toHaveBeenCalledWith(
      expect.any(Array),
      'matrix',
      'hub75-panel-topology',
    )
    expect(runUpload).toHaveBeenCalledWith('// wiring diagnostic', undefined, { cache: false })
  })

  it('disables the HUB75 topology flash when the topology validator rejects the grid', () => {
    setHub75Grid()
    vi.mocked(findHub75TopologyDiagnosticErrors).mockReturnValue(['Set Panels Y to at least 2.'])
    const { getByRole } = render(<MatrixOutputDeployPopup />)
    expect((getByRole('button', { name: 'Flash HUB75 Topology' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('invites a report after a successful upload of an untested setup, without opening a form', async () => {
    const runUpload = vi.fn(async () => {
      useUploadStore.setState({ status: { phase: 'done', message: 'Done' } })
      return true
    })
    useUploadStore.setState({
      helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false, fbuildVersion: '2.4.0' },
      installedCores: [],
      selectedPort: 'COM7',
      portsScanned: true,
      ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [{ name: 'ESP32-S3' }] }],
      runUpload,
    })

    const { getByRole, queryByRole } = render(<MatrixOutputDeployPopup />)
    fireEvent.click(getByRole('button', { name: 'Flash Wiring Test' }))

    await waitFor(() => expect(useUiStore.getState().statusText).toMatch(/Share a report/))
    expect(queryByRole('dialog', { name: 'Hardware validation report' })).toBeNull()
  })
})

describe('MatrixOutputDeployPopup SD-show upload', () => {
  // With an SD Card on the bench, the board runs the music-sync player rather
  // than a normal sketch. That path used to live on its own button while
  // Upload sat disabled saying "connect a frame" — so the obvious control was
  // the wrong one and the right one was easy to miss entirely.
  function setSdShowGraph() {
    setMatrixGraph()
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes,
        {
          id: 'performance', type: 'studioNode', position: { x: 0, y: 0 },
          data: { label: 'Performance Generator', nodeType: 'PerformanceGenerator', category: 'show', properties: {}, inputs: [], outputs: [] },
        },
        {
          id: 'sd', type: 'studioNode', position: { x: 0, y: 0 },
          data: { label: 'SD Card', nodeType: 'SDCard', category: 'show', properties: {}, inputs: [], outputs: [] },
        },
      ] as never[],
      edges: [{
        id: 'show-output', source: 'performance', target: 'matrix',
        sourceHandle: 'frame', targetHandle: 'frame',
      }] as never[],
    })
  }

  beforeEach(() => {
    localStorage.clear()
    setSdShowGraph()
    useGraphStore.setState({ displayDocuments: {}, trusted: true })
    vi.mocked(bakeCustomDisplayAssets).mockReset()
    useMusicStore.setState({ entries: [] })
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useStreamStore.setState({ streaming: false, fps: 0, error: '', start: vi.fn(), stop: vi.fn() })
    useUploadStore.setState({
      helper: { ok: true, arduinoCli: true, engine: 'fbuild', fbuild: true } as never,
      installedCores: ['esp32:esp32'],
      selectedFqbn: 'esp32:esp32:esp32', selectedPort: 'COM4',
      portsScanned: true,
      ports: [{ address: 'COM4', label: 'COM4', protocol: 'serial', boards: [] }] as never,
      busy: false, status: { phase: 'idle', message: '' },
      codeViewOpen: false, deployPopupOpen: true,
      refreshHelper: vi.fn(), refreshPorts: vi.fn(), installCore: vi.fn(),
      openBoardPopup: vi.fn(), openCliPopup: vi.fn(), openConsole: vi.fn(),
      openCodeView: vi.fn(), closeDeployPopup: vi.fn(),
      runUpload: vi.fn(), runLastUpload: vi.fn(), runShowUpload: vi.fn(), exportIno: vi.fn(),
    })
  })

  it('waits for custom artwork and forwards the prepared document and bytes to SD upload', async () => {
    const showUpload = await import('../../../utils/showUpload')
    vi.mocked(showUpload.readySongCount).mockReturnValue(1)
    vi.mocked(showUpload.buildShowPayload).mockClear()
    const document = createDisplayDocument('panel', 240, 320)
    document.widgets = [{ id: 'art', type: 'Image/Icon', label: 'Art',
      bounds: { x: 0, y: 0, width: 2, height: 1 }, properties: { assetId: 'icon:power', tint: true } }]
    const page = createPhoneDocument('page', [])
    const baked = [{ ...customDisplayAssetRequests(document)[0], data: new Uint8Array([1, 2]) }]
    let resolve!: (value: BakedCustomDisplayAssets) => void
    vi.mocked(bakeCustomDisplayAssets).mockReturnValue(new Promise((done) => { resolve = done }))
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        // The module, its rotation and the screen drawn on it are all the
        // panel's, so one node decides whether artwork is baked at all.
        id: 'screen', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Screen', nodeType: 'TransportDisplay', category: 'output',
          properties: { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'panel' },
          inputs: [], outputs: [] },
      }, {
        // Its page design draws no art, which is still told apart from art that is missing.
        id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
        data: { nodeType: 'WebRemoteInput', label: 'Web Remote', category: 'input',
          properties: { controls: [], displayId: 'page' }, inputs: [], outputs: [] },
      }] as never[],
      edges: [...useGraphStore.getState().edges] as never[],
      displayDocuments: { panel: document, page },
    })
    const { getByRole } = render(<MatrixOutputDeployPopup />)
    expect((getByRole('button', { name: /Upload show/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(showUpload.buildShowPayload).not.toHaveBeenCalled()
    await act(async () => resolve({ assets: baked, issues: [] }))
    expect((getByRole('button', { name: /Upload show/ }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(getByRole('button', { name: /Upload show/ }))
    await waitFor(() => expect(showUpload.buildShowPayload).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ displayDocuments: { panel: document, page }, customDisplayAssets: { panel: baked }, phonePageArt: { page: {} } }),
    ))
  })

  it('says why a drifted show is not uploaded, before the button is pressed', async () => {
    // `buildShowPayload` refuses a drifted set by returning null, which on its
    // own looks like a dead button. The reason used to reach the status bar
    // only after a press; it is a blocker now, said beside the disabled button
    // like every other gate, and the handler's own check stays as a backstop.
    const showUpload = await import('../../../utils/showUpload')
    vi.mocked(showUpload.readySongCount).mockReturnValue(1)
    vi.mocked(showUpload.buildShowPayload).mockClear()
    vi.mocked(showUpload.showPackagingIssues).mockReturnValue([{
      songTitle: 'Track', kind: 'collection', message: 'Track was generated from a different set of patterns.',
    }])
    try {
      const { getByRole } = render(<MatrixOutputDeployPopup />)
      const btn = getByRole('button', { name: /Upload show/ }) as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      expect(btn.title).toContain('Track was generated from a different set of patterns.')
      fireEvent.click(btn)
      expect(showUpload.buildShowPayload).not.toHaveBeenCalled()
    } finally {
      vi.mocked(showUpload.showPackagingIssues).mockReturnValue([])
    }
  })

  it('drops the separate show-upload button', async () => {
    const showUpload = await import('../../../utils/showUpload')
    vi.mocked(showUpload.readySongCount).mockReturnValue(2)
    const { queryByRole } = render(<MatrixOutputDeployPopup />)
    expect(queryByRole('button', { name: /Upload show to SD/i })).toBeNull()
  })

  it('turns the main Upload button into the show upload', async () => {
    const showUpload = await import('../../../utils/showUpload')
    vi.mocked(showUpload.readySongCount).mockReturnValue(2)
    const { getByRole } = render(<MatrixOutputDeployPopup />)

    const btn = getByRole('button', { name: /Upload show/i }) as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    // It must not say "connect a frame": an SD show has no frame by design.
    expect(btn.title).not.toMatch(/Connect a frame/i)
    expect(btn.title).toMatch(/SD card/i)
  })

  it('explains an unanalysed library instead of just disabling itself', async () => {
    const showUpload = await import('../../../utils/showUpload')
    vi.mocked(showUpload.readySongCount).mockReturnValue(0)
    const { getByRole } = render(<MatrixOutputDeployPopup />)

    const btn = getByRole('button', { name: /Upload show/i }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    expect(btn.title).toMatch(/Analyse at least one song/i)
  })

  it('keeps a standalone SD card on the normal sketch upload path', () => {
    setMatrixGraph()
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'sd', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'SD Card', nodeType: 'SDCard', category: 'show', properties: {}, inputs: [], outputs: [] },
      }] as never[],
    })
    const { getByRole, queryByText } = render(<MatrixOutputDeployPopup />)

    expect(getByRole('button', { name: '↑ Upload' })).toBeTruthy()
    expect(queryByText('Card reader available')).toBeNull()
  })
})

/*
 * Several boards: the Upload tab builds and gates the active board's
 * partition, and its heading says which board that is. One board draws no
 * selector and no prefix. See docs/design/multi-board.md.
 */
describe('MatrixOutputDeployPopup with several boards', () => {
  function boardNode(id: string) {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 }, hidden: true,
      data: {
        label: 'Board', nodeType: 'Board', category: 'output',
        properties: { profileId: 'espressif-esp32-s3-devkitc-1' }, inputs: [], outputs: [],
      },
    }
  }

  beforeEach(() => {
    vi.mocked(findDeployBlockingErrors).mockClear().mockReturnValue([])
    setMatrixGraph()
    const [matrix] = useGraphStore.getState().nodes
    useGraphStore.setState({
      nodes: [
        boardNode('board-root'),
        boardNode('board-2'),
        matrix,
        { ...matrix, id: 'matrix-2', data: { ...matrix.data, properties: { ...matrix.data.properties, dataPin: 7, boardId: 'board-2' } } },
      ] as never[],
      displayDocuments: {},
      trusted: true,
    })
    useUiStore.setState({ activeBoardId: 'board-root' })
    useMusicStore.setState({ entries: [] })
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useCapacityStore.getState().clear()
    useUploadStore.setState({
      helper: null, installedCores: [], selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: '',
      portsScanned: true, ports: [], busy: false, status: { phase: 'idle', message: '' },
      codeViewOpen: false, deployPopupOpen: true,
      refreshHelper: vi.fn(), refreshPorts: vi.fn(), installCore: vi.fn(), openBoardPopup: vi.fn(),
      openCliPopup: vi.fn(), openConsole: vi.fn(), openCodeView: vi.fn(), closeDeployPopup: vi.fn(),
      runUpload: vi.fn(), runLastUpload: vi.fn(), runShowUpload: vi.fn(), exportIno: vi.fn(), exportBinary: vi.fn(),
    })
  })

  afterEach(() => {
    useUiStore.setState({ activeBoardId: 'board-root' })
  })

  const gatedIds = () => {
    const calls = vi.mocked(findDeployBlockingErrors).mock.calls
    const nodes = calls[calls.length - 1][0] as Array<{ id: string }>
    return nodes.map((node) => node.id)
  }

  it('gates and names the active board, and switches with the selector', () => {
    const { getByRole, getByText, queryByText } = render(<MatrixOutputDeployPopup />)

    expect(getByText(/^Board 1 · /)).toBeTruthy()
    expect(getByRole('tab', { name: /^Board 1/ }).getAttribute('aria-selected')).toBe('true')
    expect(gatedIds()).toEqual(['board-root', 'matrix'])

    fireEvent.click(getByRole('tab', { name: /^Board 2/ }))

    expect(useUiStore.getState().activeBoardId).toBe('board-2')
    expect(getByText(/^Board 2 · /)).toBeTruthy()
    expect(queryByText(/^Board 1 · /)).toBeNull()
    expect(gatedIds()).toEqual(['board-2', 'matrix-2'])
  })

  it('says which other linked board runs an older link, without blocking', () => {
    // A pot on Board 2 sets Board 1's brightness: Board 2 sends one slot.
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, {
        id: 'pot', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Pot', nodeType: 'PotInput', category: 'input', properties: { boardId: 'board-2' }, inputs: [], outputs: [] },
      }] as never[],
      edges: [{ id: 'pot-matrix', source: 'pot', sourceHandle: 'value', target: 'matrix', targetHandle: 'brightness' }] as never[],
    })
    useProjectStore.setState({
      projects: [{
        id: 'rig', name: 'Rig', createdAt: 0, updatedAt: 0, workspace: { nodes: [], edges: [] },
        // Board 2 was last flashed with a link that is not this one.
        uploadTargets: { 'board-2': { selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM8', flashedLink: 1 } },
      }],
      currentProjectId: 'rig',
    })
    const note = 'The link changed since Board 2 was uploaded. Upload Board 2 as well.'
    const { getByRole, getByText, queryByText } = render(<MatrixOutputDeployPopup />)
    expect(getByText(note)).toBeTruthy()

    // Board 1 has no recorded flash, so from Board 2 there is nothing to say.
    fireEvent.click(getByRole('tab', { name: /^Board 2/ }))
    expect(queryByText(note)).toBeNull()
    expect(queryByText(/The link changed since/)).toBeNull()
  })

  it('draws no selector and no board prefix with one board', () => {
    useGraphStore.setState({ nodes: [boardNode('board-root'), useGraphStore.getState().nodes[2]] as never[] })
    const { queryByRole, queryByText, getByText } = render(<MatrixOutputDeployPopup />)

    expect(queryByRole('tablist', { name: 'Boards' })).toBeNull()
    expect(queryByText(/^Board 1 · /)).toBeNull()
    expect(getByText(/ · No port/)).toBeTruthy()
  })
})

describe('MatrixOutputDeployPopup View Code gates', () => {
  it('blocks its Upload during a capacity check and its Download behind a deploy blocker', async () => {
    setMatrixGraph()
    useGraphStore.setState({ displayDocuments: {}, trusted: true })
    useCapacityStore.getState().clear()
    useCapacityStore.setState({ status: 'checking' })
    vi.mocked(findDeployBlockingErrors).mockReturnValue(['Two parts share pin 5'])
    useUploadStore.setState({
      helper: null, installedCores: [], ports: [], portsScanned: true, busy: false,
      status: { phase: 'idle', message: '' }, codeViewOpen: true, deployPopupOpen: true,
      refreshHelper: vi.fn(), refreshPorts: vi.fn(),
    })
    const view = render(<MatrixOutputDeployPopup />)
    await view.findByText('// sketch')
    const upload = view.getAllByRole('button', { name: '↑ Upload' })
    expect(upload.every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    expect(view.getAllByTitle('A capacity check is running. Cancel it, or wait for it to finish.').length).toBeGreaterThan(0)
    expect((view.getByRole('button', { name: /Download/ }) as HTMLButtonElement).disabled).toBe(true)
    vi.mocked(findDeployBlockingErrors).mockReturnValue([])
    useCapacityStore.getState().clear()
  })
})
