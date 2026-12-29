import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor, within } from '@testing-library/react'
import MenuBar from '../MenuBar'
import { useGraphStore } from '../../../state/graphStore'
import { useProjectStore } from '../../../state/projectStore'
import { useUiStore } from '../../../state/uiStore'
import { useAudioStore } from '../../../state/audio/audioStore'
import { useShowPlayback } from '../../../state/player/showPlayback'
import type { SavedProject } from '../../../state/projectStore'
import { openCommunityTab, postToCommunityTab } from '../../../utils/communityUpload'
import { captureSharePreview } from '../../../utils/sharePreviewCapture'
import { readSharedWorkspace, SHARE_URL_WARN_BYTES } from '../../../utils/shareGraph'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { MIC_NO_BOARD_MESSAGE, micUnsupportedMessage } from '../../../build/pins/micPinDefaults'
import { BOARD_PROFILES } from '../../../build/boards/boardProfiles'
import { usePerformanceDeckSession } from '../../../state/player/performanceDeckSessionStore'
import { usePatternLibrary, type SavedPattern } from '../../../state/patterns/patternLibrary'
import { exportLibraryBundle, bundledPatternFromLibrary } from '../../../state/library/libraryBundle'

// The rest of the module stays real: the upload store reads the public site's
// address from it (through utils/buildTools) as soon as it is imported.
vi.mock('../../../utils/communityUpload', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../utils/communityUpload')>(),
  openCommunityTab: vi.fn().mockReturnValue({ target: 'design-studio-community-test', opened: true }),
  postToCommunityTab: vi.fn().mockResolvedValue(undefined),
  suggestPatternFileName: (name: string) => `${name}.fastled-pattern.json`,
}))

vi.mock('../../../utils/sharePreviewCapture', () => ({
  captureSharePreview: vi.fn().mockResolvedValue(null),
}))

// Every loaded root graph carries a hidden root Board node — the hardware view
// owns it and it is not authored content, so these assertions look past it.
const authoredNodes = () =>
  useGraphStore.getState().nodes.filter((node) => node.data.nodeType !== 'Board')
const authoredNodeIds = () => authoredNodes().map((node) => node.id)

const defaultRequestNewProjectDecision = useUiStore.getState().requestNewProjectDecision
const defaultResolveNewProjectDecision = useUiStore.getState().resolveNewProjectDecision
const defaultRequestPrompt = useUiStore.getState().requestPrompt

function project(id: string, name: string, nodeId: string, updatedAt: number): SavedProject {
  return {
    id,
    name,
    createdAt: updatedAt - 1000,
    updatedAt,
    workspace: {
      nodes: [{
        id: nodeId,
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: { label: 'SolidColor', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
    },
  }
}

function shareLinkNoise() {
  return Array.from({ length: 2700 }, (_, i) => (i * 7919).toString(36) + (i * 104729).toString(16)).join('')
}

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
}

function boardNodeForFqbn(fqbn: string) {
  const profile = BOARD_PROFILES.find((entry) => entry.compatibleFqbns.includes(fqbn))
  if (!profile) throw new Error(`Missing physical board profile for ${fqbn}`)
  return {
    id: 'board', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Board', nodeType: 'Board', category: 'output', properties: { profileId: profile.id }, inputs: [], outputs: [] },
  }
}

describe('MenuBar file menu', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useGraphStore.setState({ nodes: [], edges: [], selectedNodeId: null, graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root' })
    useGraphStore.temporal.getState().clear()
    useUiStore.setState({
      helpOpen: false,
      recoverOpen: false,
      templatesOpen: false,
      projectsOpen: false,
      workspaceMode: 'graph',
      evaluationRunning: true,
      stageMode: false,
      uiEffectsEnabled: true,
      signalPathDimEnabled: false,
      preview3d: false,
      previewStyle: 'standard',
      reducedMotion: false,
      highContrast: false,
      theme: 'dark',
      newProjectPrompt: { open: false, projectName: '', actionLabel: 'creating a new project', destinationLabel: 'a new blank project' },
      requestNewProjectDecision: defaultRequestNewProjectDecision,
      resolveNewProjectDecision: defaultResolveNewProjectDecision,
      requestPrompt: defaultRequestPrompt,
    })
    useAudioStore.setState({ micActive: false, active: false })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', helper: undefined })
    useShowPlayback.setState({ playing: false, nodeId: null, show: null, posMs: 0, useGroupInputs: false })
    usePerformanceDeckSession.setState({ deckOpen: false })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    delete (window as Window & { showOpenFilePicker?: unknown }).showOpenFilePicker
    delete (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker
  })

  it('copies the values PANIC holds into a share link, not its zeros', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard(writeText)
    const board = boardNodeForFqbn('esp32:esp32:esp32s3')
    useGraphStore.setState({
      nodes: [{ ...board, data: { ...board.data, properties: { ...board.data.properties, brightness: 200 } } }] as never[],
    })
    useGraphStore.getState().panic()

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Copy Graph Link' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())

    window.location.hash = new URL(writeText.mock.calls[0][0] as string).hash
    const shared = readSharedWorkspace()
    window.location.hash = ''
    useGraphStore.getState().restorePanic()
    expect(shared?.workspace.nodes.find((node) => node.id === 'board')?.data.properties.brightness).toBe(200)
  })

  it('reads the Projects folder before opening a file the list does not hold', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const friend = project('friend', 'friend', 'friend-node', 100)
    const refreshFromDisk = useProjectStore.getState().refreshFromDisk
    const readFolder = vi.fn(async () => {
      useProjectStore.setState((state) => ({ projects: [...state.projects, friend] }))
      return []
    })
    useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id, refreshFromDisk: readFolder })
    try {
      const { container, getByRole, getByText } = render(<MenuBar />)
      const input = container.querySelector<HTMLInputElement>('input[accept=".json,.fastled-project.json"]')!
      fireEvent.click(getByRole('button', { name: 'File menu' }))
      fireEvent.click(getByText('Open Project File…'))
      fireEvent.change(input, {
        target: { files: [new File([JSON.stringify(friend)], 'friend.fastled-project.json', { type: 'application/json' })] },
      })

      await waitFor(() => expect(useProjectStore.getState().currentProjectId).toBe('friend'))
      expect(readFolder).toHaveBeenCalledOnce()
      expect(useProjectStore.getState().projects.map((entry) => entry.id).sort()).toEqual(['alpha', 'friend'])
    } finally {
      useProjectStore.setState({ refreshFromDisk })
    }
  })

  it('shows a File dropdown with project actions and recents', () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const pg = project('pg', 'pg', 'pg-node', 100)
    useProjectStore.setState({ projects: [alpha, pg], currentProjectId: alpha.id, recentProjectIds: [] })

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))

    expect(getByRole('menu', { name: 'File' })).toBeTruthy()
    expect(getByText('New Project')).toBeTruthy()
    expect(getByText('Open Project File…')).toBeTruthy()
    expect(getByText('Save Project File As…')).toBeTruthy()
    expect(getByText('Recent Projects')).toBeTruthy()
    expect(getByText('No recent projects yet')).toBeTruthy()
  })

  it('names the open project in the menu bar and opens the manager from it', () => {
    const alpha = project('alpha', 'Neon Show', 'alpha-node', 200)
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id, recentProjectIds: [] })

    const { getByRole } = render(<MenuBar />)
    const chip = getByRole('button', { name: 'Neon Show' })

    fireEvent.click(chip)
    expect(useUiStore.getState().projectsOpen).toBe(true)
  })

  it('warns in the menu bar when no project is open, so unsaved work is visible', () => {
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })

    const { getByRole } = render(<MenuBar />)
    const chip = getByRole('button', { name: 'No project — not saving' })

    expect(chip.getAttribute('title')).toContain('not being saved')
    fireEvent.click(chip)
    expect(useUiStore.getState().projectsOpen).toBe(true)
  })

  it('opens the projects manager from the File menu', () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id, recentProjectIds: [] })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Manage Projects…' }))

    expect(useUiStore.getState().projectsOpen).toBe(true)
    expect(getByRole('button', { name: 'File menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('offers a persistent Start button outside the File menu', () => {
    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'Open Start Gallery' }))
    expect(useUiStore.getState().templatesOpen).toBe(true)
  })

  it('freezes and unfreezes the preview from the main workflow controls', () => {
    const { getByRole } = render(<MenuBar />)

    const freeze = getByRole('button', { name: 'Freeze the preview' })
    expect(freeze.textContent).toBe('Freeze preview')
    fireEvent.click(freeze)
    expect(useUiStore.getState().evaluationRunning).toBe(false)
    expect(getByRole('button', { name: 'Unfreeze the preview' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(getByRole('button', { name: 'Unfreeze the preview' }))
    expect(useUiStore.getState().evaluationRunning).toBe(true)
  })

  it('keeps preview controls mounted while stage mode is active', () => {
    useUiStore.setState({ stageMode: true })

    const { getByRole } = render(<MenuBar />)

    expect(getByRole('button', { name: 'Stage' }).getAttribute('aria-pressed')).toBe('true')
    expect(getByRole('button', { name: 'Toggle 3D preview' })).toBeTruthy()
    expect(getByRole('button', { name: 'Add a microphone on the Hardware tab to enable' }).textContent).toBe('Mic Off')
  })

  it('offers Deck and Stage as toggles in one View housing', () => {
    const { getByRole } = render(<MenuBar />)
    const view = within(getByRole('group', { name: 'View' }))
    const deck = view.getByRole('button', { name: 'Toggle Control Deck' })
    const stage = view.getByRole('button', { name: 'Stage' })

    expect(view.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(stage.getAttribute('aria-pressed')).toBe('false')
    expect(stage.getAttribute('title')).toContain('preview-first operator view')
    expect(deck.textContent).toBe('Deck')
    expect(deck.getAttribute('title')).toContain('pinned controls')
    expect(deck.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(deck)
    expect(usePerformanceDeckSession.getState().deckOpen).toBe(true)
    fireEvent.click(stage)
    expect(useUiStore.getState().stageMode).toBe(true)
    expect(stage.getAttribute('aria-pressed')).toBe('true')
    // A second click leaves Stage: the full workspace is the unpressed state.
    fireEvent.click(stage)
    expect(useUiStore.getState().stageMode).toBe(false)

    if (import.meta.env.DEV) {
      expect(getByRole('button', { name: 'Toggle Developer Metrics' }).textContent).toBe('Metrics')
    }
  })

  it('marks which edges of the nav rail have buttons beyond them, and scrolls it with the wheel', () => {
    const { getByRole } = render(<MenuBar />)
    const nav = getByRole('group', { name: 'View' }).parentElement as HTMLElement
    Object.defineProperty(nav, 'clientWidth', { configurable: true, value: 500 })
    Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 650 })

    fireEvent.scroll(nav)
    expect(nav.dataset.overflowStart).toBeUndefined()
    expect(nav.dataset.overflowEnd).toBe('true')

    fireEvent.wheel(nav, { deltaY: 70 })
    fireEvent.scroll(nav)
    expect(nav.scrollLeft).toBe(70)
    expect(nav.dataset.overflowStart).toBe('true')
    expect(nav.dataset.overflowEnd).toBe('true')

    nav.scrollLeft = 150
    fireEvent.scroll(nav)
    expect(nav.dataset.overflowStart).toBe('true')
    expect(nav.dataset.overflowEnd).toBeUndefined()
  })

  it('disables the microphone with the compatibility message for an unsupported board', async () => {
    useGraphStore.setState({
      nodes: [{
        id: 'mic', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Microphone', nodeType: 'MicInput', category: 'input', properties: {}, inputs: [], outputs: [] },
      }, boardNodeForFqbn('arduino:avr:uno')] as never[],
    })
    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    useAudioStore.setState({ micActive: true, active: true })

    const { getByRole } = render(<MenuBar />)
    const mic = getByRole('button', { name: micUnsupportedMessage(undefined) })

    expect((mic as HTMLButtonElement).disabled).toBe(true)
    expect(mic.textContent).toBe('Mic Off')
    expect(mic.getAttribute('aria-pressed')).toBe('false')
    expect(mic.getAttribute('title')).toBe(micUnsupportedMessage(undefined))
    await waitFor(() => expect(useAudioStore.getState().micActive).toBe(false))
  })

  it('says no board is selected and forces the microphone off', async () => {
    useGraphStore.setState({
      nodes: [{
        id: 'mic', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Microphone', nodeType: 'MicInput', category: 'input', properties: {}, inputs: [], outputs: [] },
      }] as never[],
    })
    useAudioStore.setState({ micActive: true, active: true })

    const { getByRole } = render(<MenuBar />)
    const mic = getByRole('button', { name: MIC_NO_BOARD_MESSAGE })

    expect((mic as HTMLButtonElement).disabled).toBe(true)
    expect(mic.textContent).toBe('Mic Off')
    expect(mic.getAttribute('aria-pressed')).toBe('false')
    expect(mic.getAttribute('title')).toBe(MIC_NO_BOARD_MESSAGE)
    await waitFor(() => expect(useAudioStore.getState().micActive).toBe(false))
  })

  it('enables Mic On for a Teensy 4.0 with a MicInput node', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'mic', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Microphone', nodeType: 'MicInput', category: 'input', properties: {}, inputs: [], outputs: [] },
      }, boardNodeForFqbn('teensy:avr:teensy40')] as never[],
    })
    useUploadStore.setState({ selectedFqbn: 'teensy:avr:teensy40' })

    const { getByRole } = render(<MenuBar />)
    expect((getByRole('button', { name: 'Toggle microphone preview input' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('enables the browser audio input for PCM1802 hardware on ESP32-S3', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'line', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Line In', nodeType: 'LineInput', category: 'input', properties: {}, inputs: [], outputs: [] },
      }, boardNodeForFqbn('esp32:esp32:esp32s3')] as never[],
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })

    const { getByRole } = render(<MenuBar />)
    expect((getByRole('button', { name: 'Toggle microphone preview input' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('keeps computer microphone capture off while Audio Decoder is selected', async () => {
    useGraphStore.setState({
      nodes: [{
        id: 'audio', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Audio', nodeType: 'Audio', category: 'input', properties: { sourceId: 'kind:decoder' }, inputs: [], outputs: [] },
      }] as never[],
    })
    useAudioStore.setState({ micActive: true, active: true })

    const { getByRole } = render(<MenuBar />)
    const message = 'Audio source is set to Audio Decoder. Preview listens to the in-app music player.'
    const mic = getByRole('button', { name: message }) as HTMLButtonElement

    expect(mic.disabled).toBe(true)
    await waitFor(() => expect(useAudioStore.getState().micActive).toBe(false))
  })

  it('moves appearance toggles into a compact View menu', () => {
    const { getByRole, getByText, queryByRole } = render(<MenuBar />)

    expect(queryByRole('button', { name: 'Toggle high contrast' })).toBeNull()
    expect(queryByRole('button', { name: 'Toggle reduced motion' })).toBeNull()

    fireEvent.click(getByRole('button', { name: 'View menu' }))

    expect(getByRole('menu', { name: 'View' })).toBeTruthy()
    // Theme and preview style are radio lists; the current one is ticked.
    expect(getByRole('menuitemradio', { name: 'Dark ✓' }).getAttribute('aria-checked')).toBe('true')
    expect(getByRole('menuitemradio', { name: 'Solarized' }).getAttribute('aria-checked')).toBe('false')
    expect(getByRole('menuitemradio', { name: '✓ Standard' }).getAttribute('aria-checked')).toBe('true')
    // A setting that is on or off is a checkbox item: a name that stays put,
    // ticked when on and unmarked when off, never the radio lists' ○.
    const checkbox = (name: string) => getByRole('menuitemcheckbox', { name })
    expect(checkbox('Reduced motion').getAttribute('aria-checked')).toBe('false')
    expect(checkbox('High contrast').textContent).toBe(' High contrast')
    expect(checkbox('UI effects').getAttribute('aria-checked')).toBe('true')
    expect(checkbox('UI effects').textContent).toBe('✓ UI effects')
    expect(checkbox('Signal dimming').getAttribute('aria-checked')).toBe('false')
    // The four workspace tabs are radio items; a layout preset is not a tab.
    expect(getByRole('menuitemradio', { name: '✓ Graph' }).getAttribute('aria-checked')).toBe('true')
    expect(getByRole('menuitemradio', { name: '○ Build Diagram' }).getAttribute('aria-checked')).toBe('false')
    expect(getByText('○ Balanced')).toBeTruthy()
  })

  it('opens a workspace tab from the View menu', () => {
    const { getByRole } = render(<MenuBar />)

    fireEvent.click(getByRole('button', { name: 'View menu' }))
    fireEvent.click(getByRole('menuitemradio', { name: '○ Build Diagram' }))

    expect(useUiStore.getState().workspaceMode).toBe('build')
  })

  it('opens Help on the About tab from the View menu', () => {
    const { getByRole } = render(<MenuBar />)

    fireEvent.click(getByRole('button', { name: 'View menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'ℹ About Design Studio for FastLED' }))

    expect(useUiStore.getState().helpOpen).toBe(true)
    expect(useUiStore.getState().helpTab).toBe('about')
    expect(getByRole('button', { name: 'View menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('still toggles view preferences from the View menu', () => {
    const { getByRole } = render(<MenuBar />)

    fireEvent.click(getByRole('button', { name: 'View menu' }))
    fireEvent.click(getByRole('menuitemcheckbox', { name: 'High contrast' }))

    expect(useUiStore.getState().highContrast).toBe(true)
    expect(getByRole('button', { name: 'View menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('supports roving keyboard focus inside menus', async () => {
    const { getByRole } = render(<MenuBar />)
    const fileButton = getByRole('button', { name: 'File menu' })

    fireEvent.click(fileButton)
    const menu = getByRole('menu', { name: 'File' })

    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe('New Project')
    })

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('Open Project File…')

    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toBe('New Project')

    fireEvent.keyDown(menu, { key: 'End' })
    expect(document.activeElement?.textContent).toBe('Recover Snapshot…')

    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(fileButton.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(fileButton)
  })

  it('opens a recent project directly from the File menu', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const pg = project('pg', 'pg', 'pg-node', 100)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('yes')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha, pg], currentProjectId: alpha.id, recentProjectIds: [pg.id] })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('pg'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).toBe(pg.id)
    })
    expect(authoredNodeIds()).toEqual(['pg-node'])
    expect(useProjectStore.getState().projects.find((entry) => entry.id === alpha.id)?.workspace.nodes.map((node) => node.id)).toEqual(['scratch'])
    expect(useProjectStore.getState().recentProjectIds).toEqual([alpha.id])
    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'continuing', 'project "pg"')
  })

  it('creates a default New Project without opening a save dialog when no project is open', async () => {
    useProjectStore.setState({ projects: [], currentProjectId: '' })
    useGraphStore.setState({
      nodes: [],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('New Project'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).not.toBe('')
    })
    const current = useProjectStore.getState().projects.find((entry) => entry.id === useProjectStore.getState().currentProjectId)
    expect(current?.name).toBe('New Project')
    expect(authoredNodes()).toEqual([])
    expect((window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker).toBeUndefined()
  })

  it('supports the yes path before creating a new project', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('yes')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('New Project'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).not.toBe(alpha.id)
    })
    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'creating a new project', 'a new blank project')
    const current = useProjectStore.getState().projects.find((entry) => entry.id === useProjectStore.getState().currentProjectId)
    expect(current?.name).toBe('New Project')
    expect(useProjectStore.getState().projects.find((entry) => entry.id === alpha.id)?.workspace.nodes.map((node) => node.id)).toEqual(['scratch'])
    expect(authoredNodes()).toEqual([])
  })

  it('supports the no path before creating a new project', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('no')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('New Project'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).not.toBe(alpha.id)
    })
    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'creating a new project', 'a new blank project')
    const current = useProjectStore.getState().projects.find((entry) => entry.id === useProjectStore.getState().currentProjectId)
    expect(current?.name).toBe('New Project')
    expect(useProjectStore.getState().projects.find((entry) => entry.id === alpha.id)?.workspace.nodes.map((node) => node.id)).toEqual(['alpha-node'])
    expect(authoredNodes()).toEqual([])
    expect((window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker).toBeUndefined()
  })

  it('supports the cancel path before creating a new project', () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('cancel')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('New Project'))

    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'creating a new project', 'a new blank project')
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
    expect(authoredNodeIds()).toEqual(['scratch'])
    expect((window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker).toBeUndefined()
  })

  it('opens a project file through the file input while the menu click is active', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const pg = project('pg', 'pg', 'pg-node', 100)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('yes')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { container, getByRole, getByText } = render(<MenuBar />)
    const input = container.querySelector<HTMLInputElement>('input[accept=".json,.fastled-project.json"]')
    expect(input).toBeTruthy()
    const inputClick = vi.spyOn(input!, 'click')
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Open Project File…'))
    expect(inputClick).toHaveBeenCalledOnce()

    fireEvent.change(input!, {
      target: {
        files: [new File([JSON.stringify(pg)], 'pg.fastled-project.json', { type: 'application/json' })],
      },
    })

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).toBe(pg.id)
    })
    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'continuing', 'project "pg"')
    expect(authoredNodeIds()).toEqual(['pg-node'])
    expect(useProjectStore.getState().projects.find((entry) => entry.id === alpha.id)?.workspace.nodes.map((node) => node.id)).toEqual(['scratch'])
  })

  it('opens a project file without a save prompt when the current graph only has its automatic Board node', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const pg = project('pg', 'pg', 'pg-node', 100)
    const requestNewProjectDecision = vi.fn()
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [boardNodeForFqbn('esp32:esp32:esp32s3')] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { container, getByRole, getByText } = render(<MenuBar />)
    const input = container.querySelector<HTMLInputElement>('input[accept=".json,.fastled-project.json"]')
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Open Project File…'))
    fireEvent.change(input!, {
      target: {
        files: [new File([JSON.stringify(pg)], 'pg.fastled-project.json', { type: 'application/json' })],
      },
    })

    await waitFor(() => expect(useProjectStore.getState().currentProjectId).toBe(pg.id))
    expect(requestNewProjectDecision).not.toHaveBeenCalled()
    expect(authoredNodeIds()).toEqual(['pg-node'])
  })

  it('opens a project file through the browser picker, sharing the Save picker folder, when the helper is offline', async () => {
    const pg = project('pg', 'pg', 'pg-node', 100)
    const file = new File([JSON.stringify(pg)], 'pg.fastled-project.json', { type: 'application/json' })
    const showOpenFilePicker = vi.fn().mockResolvedValue([{ getFile: async () => file }])
    Object.defineProperty(window, 'showOpenFilePicker', { configurable: true, value: showOpenFilePicker })

    try {
      const { container, getByRole, getByText } = render(<MenuBar />)
      const input = container.querySelector<HTMLInputElement>('input[accept=".json,.fastled-project.json"]')
      const inputClick = vi.spyOn(input!, 'click')
      fireEvent.click(getByRole('button', { name: 'File menu' }))
      fireEvent.click(getByText('Open Project File…'))

      expect(showOpenFilePicker).toHaveBeenCalledWith(expect.objectContaining({ id: 'fastled-projects' }))
      await waitFor(() => expect(useProjectStore.getState().currentProjectId).toBe(pg.id))
      expect(inputClick).not.toHaveBeenCalled()
    } finally {
      delete (window as Window & { showOpenFilePicker?: unknown }).showOpenFilePicker
    }
  })

  it('opens a project file through the helper dialog, which starts in the Projects folder', async () => {
    const pg = project('pg', 'pg', 'pg-node', 100)
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/projects/dialog/open')) {
        return new Response(JSON.stringify({ ok: true, canceled: false, text: JSON.stringify(pg), name: 'pg.fastled-project.json' }))
      }
      throw new Error('offline')
    })
    vi.stubGlobal('fetch', fetchMock)
    useUploadStore.setState({ helper: { ok: true, arduinoCli: true } })

    const { container, getByRole, getByText } = render(<MenuBar />)
    const input = container.querySelector<HTMLInputElement>('input[accept=".json,.fastled-project.json"]')
    const inputClick = vi.spyOn(input!, 'click')
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Open Project File…'))

    await waitFor(() => expect(useProjectStore.getState().currentProjectId).toBe(pg.id))
    expect(inputClick).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/projects/dialog/open'), { method: 'POST' })
    expect(authoredNodeIds()).toEqual(['pg-node'])
  })

  it('saves a project file through the helper dialog first when the helper is online', async () => {
    const showSaveFilePicker = vi.fn()
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: showSaveFilePicker })
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/projects/dialog/save')) {
        return new Response(JSON.stringify({ ok: true, canceled: false, project: JSON.parse(String(init?.body)) }))
      }
      throw new Error('offline')
    }))
    useUploadStore.setState({ helper: { ok: true, arduinoCli: true } })

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Save Project File As…'))

    try {
      await waitFor(() => expect(useProjectStore.getState().projects).toHaveLength(1))
      expect(showSaveFilePicker).not.toHaveBeenCalled()
    } finally {
      delete (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker
    }
  })

  it('supports cancel before opening a recent project', () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const pg = project('pg', 'pg', 'pg-node', 100)
    const requestNewProjectDecision = vi.fn().mockResolvedValue('cancel')
    useUiStore.setState({ requestNewProjectDecision })
    useProjectStore.setState({ projects: [alpha, pg], currentProjectId: alpha.id, recentProjectIds: [pg.id] })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('pg'))

    expect(requestNewProjectDecision).toHaveBeenCalledWith('alpha', 'continuing', 'project "pg"')
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
    expect(authoredNodeIds()).toEqual(['scratch'])
  })

  it('saves a copy through the native save dialog', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    let written = ''
    const showSaveFilePicker = vi.fn().mockResolvedValue({
      name: 'pg-copy.fastled-project.json',
      createWritable: async () => ({
        write: async (data: string) => { written = data },
        close: async () => {},
      }),
    })
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    ;(window as Window & { showSaveFilePicker?: typeof showSaveFilePicker }).showSaveFilePicker = showSaveFilePicker

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Save Project File As…'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).not.toBe(alpha.id)
    })

    const current = useProjectStore.getState().projects.find((entry) => entry.id === useProjectStore.getState().currentProjectId)
    expect(current?.name).toBe('pg-copy')
    expect(current?.workspace.nodes.map((node) => node.id)).toEqual(['scratch'])
    expect(useProjectStore.getState().projects.find((entry) => entry.id === alpha.id)?.workspace.nodes.map((node) => node.id)).toEqual(['scratch'])
    expect(showSaveFilePicker).toHaveBeenCalledWith(expect.objectContaining({
      suggestedName: 'alpha Copy.fastled-project.json',
      types: [{
        description: 'Design Studio for FastLED Project',
        // Chrome refuses an accept extension with a second dot; the full
        // suffix comes from suggestedName.
        accept: { 'application/json': ['.json'] },
      }],
    }))
    expect(JSON.parse(written)).toMatchObject({
      name: 'pg-copy',
      workspace: {
        nodes: [{ id: 'scratch' }],
      },
    })
  })

  it('falls back to the helper save dialog when the browser picker errors', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({
        ok: true,
        project: {
          ...alpha,
          id: 'helper-copy-id',
          name: 'helper-copy',
          workspace: {
            nodes: [{ id: 'scratch', type: 'studioNode', position: { x: 10, y: 10 }, data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] } }],
            edges: [],
          },
        },
      }),
    })
    const showSaveFilePicker = vi.fn().mockRejectedValue(new DOMException('Blocked', 'SecurityError'))
    vi.stubGlobal('fetch', fetchMock)
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [{
        id: 'scratch',
        type: 'studioNode',
        position: { x: 10, y: 10 },
        data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
      }] as never[],
      edges: [],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    ;(window as Window & { showSaveFilePicker?: typeof showSaveFilePicker }).showSaveFilePicker = showSaveFilePicker

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Save Project File As…'))

    await waitFor(() => {
      expect(useProjectStore.getState().currentProjectId).toBe('helper-copy-id')
    })

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:8008/api/projects/dialog/save', expect.objectContaining({
      method: 'POST',
    }))
    expect(showSaveFilePicker).toHaveBeenCalled()
    expect(useProjectStore.getState().projects.find((entry) => entry.id === 'helper-copy-id')?.name).toBe('helper-copy')
  })

  it('leaves a project opened during Save As open, with its own graph', async () => {
    const alpha: SavedProject = { ...project('alpha', 'alpha', 'alpha-node', 200), draft: true }
    const beta = project('beta', 'beta', 'beta-node', 100)
    let answer!: (response: unknown) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = resolve })))
    const showSaveFilePicker = vi.fn().mockRejectedValue(new DOMException('Blocked', 'SecurityError'))
    ;(window as Window & { showSaveFilePicker?: typeof showSaveFilePicker }).showSaveFilePicker = showSaveFilePicker
    useProjectStore.setState({ projects: [alpha, beta], currentProjectId: alpha.id })
    useGraphStore.getState().loadGraph(alpha.workspace.nodes, [])

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Save Project File As…'))
    await waitFor(() => expect(answer).toBeTruthy())
    useProjectStore.getState().switchProject(beta.id)
    useGraphStore.getState().loadGraph(beta.workspace.nodes, [])
    const copy = project('copy', 'copy', 'alpha-node', 300)
    answer({ ok: true, json: async () => ({ ok: true, path: 'C:\\Temp\\copy.json', project: copy }) })

    await waitFor(() => expect(useProjectStore.getState().projects.some((entry) => entry.id === 'copy')).toBe(true))
    expect(useProjectStore.getState().currentProjectId).toBe(beta.id)
    expect(authoredNodeIds()).toEqual(['beta-node'])
  })

  it('cancels Save As without falling through when the location picker is canceled', async () => {
    const alpha = project('alpha', 'alpha', 'alpha-node', 200)
    const showSaveFilePicker = vi.fn().mockRejectedValue(new DOMException('Canceled', 'AbortError'))
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    ;(window as Window & { showSaveFilePicker?: typeof showSaveFilePicker }).showSaveFilePicker = showSaveFilePicker

    const { getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Save Project File As…'))

    await waitFor(() => expect(showSaveFilePicker).toHaveBeenCalled())
    expect(fetch).not.toHaveBeenCalled()
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
  })

  it('shares the current project as a hardware-agnostic pattern, stripping Matrix Output', async () => {
    vi.mocked(openCommunityTab).mockClear()
    vi.mocked(postToCommunityTab).mockClear()
    vi.mocked(captureSharePreview).mockClear()
    const alpha = project('alpha', 'Aurora Grid', 'alpha-node', 200)
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })
    useGraphStore.setState({
      nodes: [
        {
          id: 'fx',
          type: 'studioNode',
          position: { x: 0, y: 0 },
          data: { label: 'Animartrix', nodeType: 'Animartrix', category: 'pattern', properties: { effect: 'Polar Waves' }, inputs: [], outputs: [] },
        },
        {
          id: 'out',
          type: 'studioNode',
          position: { x: 100, y: 0 },
          data: { label: 'Matrix Output', nodeType: 'MatrixOutput', category: 'output', properties: { width: 16, height: 16 }, inputs: [], outputs: [] },
        },
      ] as never[],
      edges: [{ id: 'e1', source: 'fx', target: 'out' }] as never[],
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Share to Community…' }))

    await waitFor(() => expect(postToCommunityTab).toHaveBeenCalledTimes(1))
    expect(openCommunityTab).toHaveBeenCalledTimes(1)
    const call = vi.mocked(postToCommunityTab).mock.calls[0][1]
    expect(call.name).toBe('Aurora Grid')
    expect(call.ledCount).toBe(256)

    const shared = JSON.parse(call.patternJson) as {
      name: string
      subgraph: { nodes: Array<{ id: string; data: { nodeType: string } }>; edges: unknown[] }
    }
    expect(shared.name).toBe('Aurora Grid')
    expect(shared.subgraph.nodes.map((node) => node.data.nodeType)).toEqual(['Animartrix'])
    expect(shared.subgraph.edges).toHaveLength(0)
  })

  it('shares the real top-level canvas — not a stray nested GroupOutput — as groups instead of one flattened node list', async () => {
    vi.mocked(openCommunityTab).mockClear()
    vi.mocked(postToCommunityTab).mockClear()
    vi.mocked(captureSharePreview).mockClear()
    const alpha = project('alpha', 'Nested Share', 'alpha-node', 200)
    useProjectStore.setState({ projects: [alpha], currentProjectId: alpha.id })

    const groupNode = {
      id: 'g', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Pattern', nodeType: 'Group', category: 'composite', properties: { groupId: 'g1' }, inputs: [], outputs: [] },
    }
    const outputNode = {
      id: 'out', type: 'studioNode', position: { x: 100, y: 0 },
      data: { label: 'Matrix Output', nodeType: 'MatrixOutput', category: 'output', properties: { width: 16, height: 16 }, inputs: [], outputs: [] },
    }
    const groupInnerNode = {
      id: 'sc', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
    }

    // The editor is currently drilled INTO the group — its content is the
    // "active" nodes/edges, while the real top-level canvas (groupNode +
    // outputNode) is stashed under graphData[ROOT_GRAPH_ID], exactly as
    // enterGraph leaves it.
    useGraphStore.setState({
      nodes: [groupInnerNode] as never[],
      edges: [] as never[],
      graphData: { root: { nodes: [groupNode, outputNode] as never[], edges: [] as never[] } },
      graphs: { root: { id: 'root', name: 'Main' }, g1: { id: 'g1', name: 'Pattern' } },
      activeGraphId: 'g1',
    })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Share to Community…' }))

    await waitFor(() => expect(postToCommunityTab).toHaveBeenCalledTimes(1))
    const call = vi.mocked(postToCommunityTab).mock.calls[0][1]

    const shared = JSON.parse(call.patternJson) as {
      subgraph: { nodes: Array<{ id: string; data: { nodeType: string } }>; edges: unknown[] }
      groups: Record<string, { nodes: Array<{ id: string; data: { nodeType: string } }> }>
    }
    // The top-level canvas — Group reference, Matrix Output stripped — not
    // the group's own inner SolidColor.
    expect(shared.subgraph.nodes.map((node) => node.data.nodeType)).toEqual(['Group'])
    // The group's content travels alongside as a labeled registry entry,
    // not merged into subgraph.nodes where it could be mistaken for a
    // second, competing terminal.
    expect(shared.groups.g1.nodes.map((node) => node.data.nodeType)).toEqual(['SolidColor'])

    const previewCall = vi.mocked(captureSharePreview).mock.calls[0][0]
    expect(previewCall.groups).toEqual({ g1: { nodes: [groupInnerNode], edges: [] } })
  })

  it('shares only pattern nodes, from the canvas and from each group', async () => {
    vi.mocked(postToCommunityTab).mockClear()
    const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
    })
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board'), node('mic', 'MicInput', { i2sWsPin: 25 }), node('btn', 'ButtonBank'),
        node('amp', 'Amplifier'), node('audio', 'Audio'), node('g', 'Group', { groupId: 'g1' }), node('out', 'MatrixOutput'),
      ] as never[],
      edges: [{ id: 'e1', source: 'mic', target: 'g' }] as never[],
      graphData: { g1: {
        nodes: [node('fx', 'Fire', { wifiPassword: 'hunter2' }), node('pot', 'PotInput', { pin: 34 })] as never[],
        edges: [{ id: 'e2', source: 'pot', target: 'fx' }] as never[],
      } },
      graphs: { root: { id: 'root', name: 'Main' }, g1: { id: 'g1', name: 'Pattern' } },
      activeGraphId: 'root',
    })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Share to Community…' }))

    await waitFor(() => expect(postToCommunityTab).toHaveBeenCalledTimes(1))
    const shared = JSON.parse(vi.mocked(postToCommunityTab).mock.calls[0][1].patternJson) as {
      subgraph: { nodes: Array<{ id: string }>; edges: unknown[] }
      groups: Record<string, { nodes: Array<{ id: string }>; edges: unknown[] }>
    }
    expect(shared.subgraph.nodes.map((n) => n.id)).toEqual(['g'])
    expect(shared.subgraph.edges).toEqual([])
    expect(shared.groups.g1.nodes.map((n) => n.id)).toEqual(['fx'])
    expect(shared.groups.g1.edges).toEqual([])
    expect(vi.mocked(postToCommunityTab).mock.calls[0][1].patternJson).not.toContain('hunter2')
  })

  it('copies a short share link without a size warning', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
    stubClipboard(writeText)
    useUiStore.setState({ appDialog: null, statusText: 'Ready', statusLevel: 'idle' })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Copy Graph Link' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0].length).toBeLessThanOrEqual(SHARE_URL_WARN_BYTES)
    expect(useUiStore.getState().statusText).toBe('Share link copied to clipboard')
    expect(useUiStore.getState().appDialog).toBeNull()
  })

  it('warns when a share link is past about 30 KB and still copies it', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
    stubClipboard(writeText)
    useUiStore.setState({ appDialog: null, statusText: 'Ready', statusLevel: 'idle' })
    useGraphStore.setState({
      nodes: [{
        id: 'n1',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          label: 'Solid',
          nodeType: 'SolidColor',
          category: 'pattern',
          properties: { noise: shareLinkNoise() },
          inputs: [],
          outputs: [],
        },
      }] as never[],
    })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Copy Graph Link' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0].length).toBeGreaterThan(SHARE_URL_WARN_BYTES)
    const dialog = useUiStore.getState().appDialog
    expect(dialog?.kind).toBe('alert')
    expect(dialog?.title).toBe('Share link is very long')
    expect(dialog?.message).toContain('Save Project File')
    expect(dialog?.message).toContain('30 KB')
    expect(useUiStore.getState().statusText).toBe(dialog?.message)
    useUiStore.getState().resolveAppDialog()
  })

  it('keeps the size warning in the copy field when the clipboard refuses the link', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied'))
    stubClipboard(writeText)
    useUiStore.setState({ appDialog: null })
    useGraphStore.setState({
      nodes: [{
        id: 'n1',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          label: 'Solid',
          nodeType: 'SolidColor',
          category: 'pattern',
          properties: { noise: shareLinkNoise() },
          inputs: [],
          outputs: [],
        },
      }] as never[],
    })

    const { getByRole } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByRole('menuitem', { name: 'Copy Graph Link' }))

    await waitFor(() => expect(useUiStore.getState().appDialog?.kind).toBe('prompt'))
    const dialog = useUiStore.getState().appDialog
    expect(dialog?.message).toContain('Save Project File')
    const shareUrl = dialog && 'initialValue' in dialog ? dialog.initialValue : undefined
    expect(shareUrl?.length ?? 0).toBeGreaterThan(SHARE_URL_WARN_BYTES)
    useUiStore.getState().resolveAppDialog()
  })
})

describe('MenuBar library bundles', () => {
  function savedPattern(id: string, name: string): SavedPattern {
    return {
      id,
      name,
      createdAt: 1,
      inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes: [], edges: [] },
    }
  }

  beforeEach(() => {
    localStorage.clear()
    usePatternLibrary.setState({ patterns: [], categories: [] })
    useGraphStore.setState({ nodes: [], edges: [], selectedNodeId: null, graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root' })
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useUiStore.setState({ viewCenter: { x: 0, y: 0 } })
  })

  it('imports a library bundle file into the Pattern Library without touching the workspace', async () => {
    useGraphStore.setState({ nodes: [{
      id: 'keep', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'SolidColor', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
    }] as never[] })
    const text = exportLibraryBundle({ patterns: [bundledPatternFromLibrary(savedPattern('pat-1', 'Shared Glow'), {})] })

    const { container, getByRole, getByText } = render(<MenuBar />)
    fireEvent.click(getByRole('button', { name: 'File menu' }))
    fireEvent.click(getByText('Import Library Bundle…'))
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Choose library bundle files"]')!
    fireEvent.change(input, { target: { files: [new File([text], 'set.fastled-library.json', { type: 'application/json' })] } })

    await waitFor(() => expect(usePatternLibrary.getState().patterns.map((p) => p.name)).toEqual(['Shared Glow']))
    expect(usePatternLibrary.getState().patterns[0].origin).toBe('imported')
    expect(authoredNodeIds()).toEqual(['keep'])
    expect(useUiStore.getState().statusText).toBe('Imported 1 pattern')
  })

  it('exports the saved library, leaving bundled examples out', () => {
    const clicks: string[] = []
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(`${this.download}|${decodeURIComponent(this.href.replace(/^data:[^,]*,/, ''))}`)
    })
    usePatternLibrary.setState({ patterns: [
      { ...savedPattern('bundled-1', 'Shipped'), bundled: true },
      savedPattern('pat-1', 'Mine'),
    ] })
    try {
      const { getByRole, getByText } = render(<MenuBar />)
      fireEvent.click(getByRole('button', { name: 'File menu' }))
      fireEvent.click(getByText('Export Library…'))
      expect(clicks).toHaveLength(1)
      const [name, json] = clicks[0].split('|')
      expect(name).toBe('Pattern Library.fastled-library.json')
      const bundle = JSON.parse(json) as { kind: string; patterns: { name: string }[] }
      expect(bundle.kind).toBe('fastled-library')
      expect(bundle.patterns.map((p) => p.name)).toEqual(['Mine'])
      expect(useUiStore.getState().statusText).toBe('Exported 1 pattern as a library file')
    } finally {
      spy.mockRestore()
    }
  })
})
