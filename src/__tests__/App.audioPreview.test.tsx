// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import App from '../App'
import { useGraphStore } from '../state/graphStore'
import { useUiStore } from '../state/uiStore'
import { useAudioStore } from '../state/audio/audioStore'
import { useProjectStore } from '../state/projectStore'

// Only App's own capture effects are under test.
const blank = vi.hoisted(() => () => ({ default: () => null }))
vi.mock('../components/MenuBar/MenuBar', blank)
vi.mock('../components/Sidebar/Sidebar', blank)
vi.mock('../components/Canvas/NodeGraphCanvas', blank)
vi.mock('../components/Preview/LEDPreview', blank)
vi.mock('../components/StatusBar/StatusBar', blank)
vi.mock('../components/TrustBanner/TrustBanner', blank)
vi.mock('../components/GraphHealth/GraphHealthDrawer', blank)
vi.mock('../components/PerformanceDeck/PerformanceDeckMidiBridge', blank)
vi.mock('../components/Layout/WorkspaceTabs', blank)
vi.mock('../components/DisplayEditor/LiveTouchScreen', blank)
vi.mock('../components/FirstProject/FirstProjectGuide', blank)
vi.mock('../components/Layout/PanelResizeHandle', () => ({ PanelResizeHandle: () => null }))

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] },
})

const audio = useAudioStore.getState()

describe('App microphone preview', () => {
  afterEach(() => useAudioStore.setState({ startAudio: audio.startAudio, stopAudio: audio.stopAudio }))

  it('keeps listening when a board without a microphone is viewed', async () => {
    const startAudio = vi.fn(async () => {})
    const stopAudio = vi.fn()
    useAudioStore.setState({ startAudio, stopAudio })
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useUiStore.setState({ lastStartChoice: 'blank', templatesOpen: false, activeBoardId: 'board-root' })
    render(<App />)
    await act(async () => { await new Promise((done) => setTimeout(done, 50)) })
    await act(async () => {
      useGraphStore.setState({ activeGraphId: 'root', graphData: {}, edges: [], nodes: [
        node('board-root', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
        node('board-2', 'Board', { profileId: 'arduino-uno-r3' }),
        node('mic', 'MicInput'),
      ] as never })
    })
    expect(startAudio).toHaveBeenCalled()
    stopAudio.mockClear()
    await act(async () => { useUiStore.getState().setActiveBoardId('board-2') })
    expect(stopAudio).not.toHaveBeenCalled()
  })
})
