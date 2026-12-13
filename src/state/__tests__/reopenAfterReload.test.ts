import { beforeEach, describe, expect, it, vi } from 'vitest'
import { REOPEN_WINDOW_MS, rememberOpenScreens, reopenRememberedScreens, uploadUnderWay } from '../reopenAfterReload'
import { usePerformanceDeckSession } from '../player/performanceDeckSessionStore'
import { useUiStore } from '../uiStore'
import { useUploadStore } from '../upload/uploadStore'

function notes() {
  const held = new Map<string, string>()
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => { held.set(key, value) },
    removeItem: (key: string) => { held.delete(key) },
  }
}

function closeEverything(): void {
  useUiStore.setState({
    workspaceMode: 'graph', designWorkspaceView: { kind: 'graph' }, liveTouchScreenDisplayId: null, helpOpen: false, recoverOpen: false, templatesOpen: false, projectsOpen: false, ratingsOpen: false,
  })
  useUploadStore.setState({
    boardPopupOpen: false, cliPopupOpen: false, pinoutProfileId: null, setupWizardOpen: false, deployPopupOpen: false,
    activeOutputNodeId: null,
    // Opening a board popup asks the helper for ports and cores.
    refreshPorts: vi.fn(async () => undefined), refreshCores: vi.fn(async () => undefined),
  } as never)
  usePerformanceDeckSession.setState({ deckOpen: false })
}

const anyNode = { hasNode: () => true, hasDisplay: () => true }

describe('the screen asked for, across a reload the app made', () => {
  beforeEach(closeEverything)

  it('opens Help again on the new build', () => {
    const store = notes()
    useUiStore.getState().openHelp()
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 3000, store)
    expect(useUiStore.getState().helpOpen).toBe(true)
  })

  it('returns to the workspace that was loading, with its popup', () => {
    const store = notes()
    useUiStore.getState().setWorkspaceMode('build')
    useUploadStore.setState({ pinoutProfileId: 'esp32-devkit' })
    usePerformanceDeckSession.setState({ deckOpen: true })
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 3000, store)
    expect(useUiStore.getState().workspaceMode).toBe('build')
    expect(useUploadStore.getState().pinoutProfileId).toBe('esp32-devkit')
    expect(usePerformanceDeckSession.getState().deckOpen).toBe(true)
  })

  it('opens once: a later reload by hand opens nothing', () => {
    const store = notes()
    useUiStore.getState().openHelp()
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 3000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 4000, store)
    expect(useUiStore.getState().helpOpen).toBe(false)
    expect(store.held.size).toBe(0)
  })

  it('forgets a note the reload did not follow at once', () => {
    const store = notes()
    useUiStore.getState().openHelp()
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 1000 + REOPEN_WINDOW_MS + 1, store)
    expect(useUiStore.getState().helpOpen).toBe(false)
  })

  it('opens the deploy popup on its own LED output, and not at all when that node is gone', () => {
    const store = notes()
    useUploadStore.setState({ deployPopupOpen: true, activeOutputNodeId: 'out-2' })
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens({ hasNode: () => false, hasDisplay: () => true }, 2000, store)
    expect(useUploadStore.getState().deployPopupOpen).toBe(false)

    useUploadStore.setState({ deployPopupOpen: true, activeOutputNodeId: 'out-2' })
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens({ hasNode: (id) => id === 'out-2', hasDisplay: () => true }, 2000, store)
    expect(useUploadStore.getState().deployPopupOpen).toBe(true)
    expect(useUploadStore.getState().activeOutputNodeId).toBe('out-2')
  })

  it('opens the display editor on its design, and stays on the graph when that design is gone', () => {
    const store = notes()
    useUiStore.getState().openDisplayWorkspace('screen-1')
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens({ hasNode: () => true, hasDisplay: () => false }, 2000, store)
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'graph' })

    useUiStore.getState().openDisplayWorkspace('screen-1')
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens({ hasNode: () => true, hasDisplay: (id) => id === 'screen-1' }, 2000, store)
    expect(useUiStore.getState().designWorkspaceView).toEqual({ kind: 'display', displayId: 'screen-1' })
    expect(useUiStore.getState().workspaceMode).toBe('graph')
  })

  it('brings the live touch screen back, also when it was open behind another tab', () => {
    const store = notes()
    useUiStore.getState().openLiveTouchScreen('screen-1')
    useUiStore.getState().openHelp()
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens({ hasNode: () => true, hasDisplay: () => false }, 2000, store)
    expect(useUiStore.getState().liveTouchScreenDisplayId).toBeNull()

    useUiStore.getState().openLiveTouchScreen('screen-1')
    useUiStore.getState().setWorkspaceMode('build')
    rememberOpenScreens(1000, store)
    closeEverything()
    reopenRememberedScreens(anyNode, 2000, store)
    expect(useUiStore.getState().liveTouchScreenDisplayId).toBe('screen-1')
    expect(useUiStore.getState().workspaceMode).toBe('build')
  })

  it('opens nothing from a note it cannot read', () => {
    const store = notes()
    store.held.set('design-studio-for-fastled.reopen-after-reload', '{"at":"soon","help":true')
    reopenRememberedScreens(anyNode, 2000, store)
    store.held.set('design-studio-for-fastled.reopen-after-reload', JSON.stringify({ at: 1000, workspace: 'cellar', help: 1 }))
    reopenRememberedScreens(anyNode, 2000, store)
    expect(useUiStore.getState().helpOpen).toBe(false)
    expect(useUiStore.getState().workspaceMode).toBe('graph')
  })
})

describe('a reload the app would make itself', () => {
  it('waits for a build or an upload, and for nothing else', () => {
    const phase = (p: string) => useUploadStore.setState({ status: { phase: p, message: '' } } as never)
    for (const busy of ['compiling', 'uploading', 'working']) {
      phase(busy)
      expect(uploadUnderWay(), busy).toBe(true)
    }
    for (const quiet of ['idle', 'done', 'error', 'cancelled']) {
      phase(quiet)
      expect(uploadUnderWay(), quiet).toBe(false)
    }
  })
})
