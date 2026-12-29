import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import MatrixOutputDeployPopup from '../MatrixOutputDeployPopup'
import { useGraphStore } from '../../../state/graphStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import * as showUpload from '../../../utils/showUpload'

vi.mock('../../../utils/showUpload', async (original) => ({
  ...(await original<typeof import('../../../utils/showUpload')>()),
  readySongCount: vi.fn(() => 1),
  musicPlayerUsesDemoTrack: vi.fn(() => false),
  showPackagingIssues: vi.fn(() => []),
  buildShowPayload: vi.fn(() => null),
}))
vi.mock('../../../utils/validateGraph', async (original) => ({
  ...(await original<typeof import('../../../utils/validateGraph')>()),
  findDeployBlockingErrors: vi.fn(() => []),
  findFirmwareRamBudgetIssue: vi.fn(() => null),
}))

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

const initial = useUploadStore.getState()
afterEach(() => useUploadStore.setState(initial, true))

// The Nano ESP32 has PSRAM from its board profile; its FQBN has no PSRAM menu.
it('builds the show player with PSRAM on a board whose profile provides it', async () => {
  useGraphStore.setState({
    nodes: [
      node('board', 'Board', 'output', { profileId: 'arduino-nano-esp32' }),
      node('matrix', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
      node('performance', 'PerformanceGenerator', 'show', {}),
      node('sd', 'SDCard', 'show', {}),
    ] as never[],
    edges: [{ id: 'e', source: 'performance', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }] as never[],
    graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root', displayDocuments: {}, trusted: true,
  })
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false }, installedCores: [],
    selectedFqbn: 'esp32:esp32:nano_nora', selectedPort: 'COM4', portsScanned: true,
    ports: [{ address: 'COM4', label: 'COM4', protocol: 'serial', boards: [] }],
    busy: false, codeViewOpen: false, deployPopupOpen: true, refreshPorts: vi.fn(), runShowUpload: vi.fn(),
  })

  const view = render(<MatrixOutputDeployPopup />)
  const button = view.getByRole('button', { name: /Upload show/ }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled, button.title).toBe(false))
  fireEvent.click(button)

  await waitFor(() => expect(showUpload.buildShowPayload).toHaveBeenCalled())
  expect(vi.mocked(showUpload.buildShowPayload).mock.calls[0][4]).toMatchObject({ psramAllowed: true })
})
