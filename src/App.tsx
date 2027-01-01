import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useUiStore, visibleLiveTouchScreen } from './state/uiStore'
import { boardPartitionOf, loadWorkspaceAfterParts, rootGraphEdges, rootGraphNodes, useGraphStore } from './state/graphStore'
import { getPartsLibrary } from './build/parts/partsLibrary'
import { boardIdOf, primaryBoardId } from './build/boardPartition'
import { useAudioStore } from './state/audio/audioStore'
import { useShowPlayback } from './state/player/showPlayback'
import { AudioEngine } from './audio/audioEngine'
import { graphPreviewsComputerInput } from './state/audio/audioCapabilities'
import { previewCaptureSource } from './state/audio/audioSourceSwitch'
import { graphConsumesAudio } from './components/Preview/previewAudioUsage'
import { MIC_DEFAULTS } from './audio/micAnalysis'
import MenuBar from './components/MenuBar/MenuBar'
import Sidebar from './components/Sidebar/Sidebar'
import NodeGraphCanvas from './components/Canvas/NodeGraphCanvas'
import LEDPreview from './components/Preview/LEDPreview'
import StatusBar from './components/StatusBar/StatusBar'
import { useUploadStore, watchHelper } from './state/upload/uploadStore'
import { micSupportedForBoardProfile } from './build/pins/micPinDefaults'
import { isEsp32S3Fqbn } from './state/audio/audioOutput'
import { selectedBoardResolution, selectedPhysicalBoardProfile } from './build/boards/boardProfiles'
import { usePatternLibrary } from './state/patterns/patternLibrary'
import { useMusicStore } from './state/player/musicStore'
import { captureMusicLibrary, isMusicLibraryRestoring, removeUnusedMusicFiles, waitForMusicLibraryRestore } from './state/player/musicLibraryPersistence'
import { holdWorkspaceSaves, saveAtRiskOnExit, savesSettled, useProjectStore } from './state/projectStore'
import { reopenRememberedScreens } from './state/reopenAfterReload'
import { readSharedWorkspace, clearShareHash } from './utils/shareGraph'
import { NewerSaveFormatError } from './state/saveFormat'
import { clearLibraryHash, importLibraryBundle, libraryImportStatus, readLibraryHash } from './state/library/libraryBundle'
import { workspaceLoadStatus } from './utils/workspacePayload'
import { loadAllSnapshots, pushSnapshot } from './state/snapshotHistory'
import { hasOpenEscapeLayer } from './hooks/useEscapeLayer'
import { reloadPage } from './utils/reloadPage'
import { blankWorkspace, captureWorkspace, hasAuthoredWorkspaceContent } from './state/workspacePersistence'
import { nextDefaultProjectName } from './utils/projectFileIO'
import { landOnStartingWorkspace, openEmbedStarter, openShowcaseShow, settleShowcaseProject } from './utils/startFlow'
import { EMBED_REQUEST } from './utils/embedMode'
import TrustBanner from './components/TrustBanner/TrustBanner'
import GraphHealthDrawer from './components/GraphHealth/GraphHealthDrawer'
import PerformanceDeckMidiBridge from './components/PerformanceDeck/PerformanceDeckMidiBridge'
import { usePerformanceDeckSession } from './state/player/performanceDeckSessionStore'
import { serializeKeyCombo } from './state/player/performanceDeck'
import { deckActionRepeats, dispatchDeckAction } from './state/player/performanceDeckActions'
import { PanelResizeHandle } from './components/Layout/PanelResizeHandle'
import { ErrorBoundary } from './components/Layout/ErrorBoundary'
import { DEFAULT_PREVIEW_WIDTH, DEFAULT_SIDEBAR_WIDTH, MAX_PREVIEW_WIDTH, MAX_SIDEBAR_WIDTH, MIN_PREVIEW_WIDTH, MIN_SIDEBAR_WIDTH } from './state/layoutPresets'
import { enterStagePresentation, exitStagePresentation } from './utils/stagePresentation'
import { HARDWARE_SHELF_HOST_ID } from './components/Hardware/hardwareShelfHost'
import { UPLOAD_CONTROLS_HOST_ID } from './components/Upload/uploadControlsHost'
import { BUILD_DIAGRAM_SHELF_HOST_ID } from './components/BuildDiagram/buildDiagramShelfHost'
import WorkspaceTabs from './components/Layout/WorkspaceTabs'
import LiveTouchScreen from './components/DisplayEditor/LiveTouchScreen'
import styles from './App.module.css'

const PerformanceDeck = lazy(() => import('./components/PerformanceDeck/PerformanceDeck'))

const BoardPopup = lazy(() => import('./components/Upload/BoardPopup'))
const BoardPinoutPopup = lazy(() => import('./components/Upload/BoardPinoutPopup'))
import FirstProjectGuide from './components/FirstProject/FirstProjectGuide'
import NetworkInputListeners from './components/Canvas/NetworkInputListeners'
const MatrixOutputSetupWizard = lazy(() => import('./components/Upload/MatrixOutputSetupWizard'))
const CapacityWatcher = lazy(() => import('./components/Upload/CapacityWatcher'))
const MatrixOutputDeployPopup = lazy(() => import('./components/Upload/MatrixOutputDeployPopup'))
const ArduinoCliPopup = lazy(() => import('./components/Upload/ArduinoCliPopup'))
const SdCardPrompt = lazy(() => import('./components/Upload/SdCardPrompt'))
const AppDialogHost = lazy(() => import('./components/AppDialog/AppDialogHost'))
const HelpModal = lazy(() => import('./components/HelpModal/HelpModal'))
const NewProjectPrompt = lazy(() => import('./components/NewProjectPrompt/NewProjectPrompt'))
const RecoverPopup = lazy(() => import('./components/Recover/RecoverPopup'))
const TemplatesPopup = lazy(() => import('./components/Templates/TemplatesPopup'))
// The show that greets a first visit; File > Watch the Intro opens it again.
const FirstLaunchShowcase = lazy(() => import('./components/Showcase/FirstLaunchShowcase'))
const PatternRatingsPopup = lazy(() => import('./components/PatternRatings/PatternRatingsPopup'))

/** Input types with no text of their own to undo. */
const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file'])
const ProjectsPopup = lazy(() => import('./components/Projects/ProjectsPopup'))
const BuildDiagramWorkspace = lazy(() => import('./components/BuildDiagram/BuildDiagramWorkspace'))
const HardwarePane = lazy(() => import('./components/Hardware/HardwarePane'))
const DisplayEditor = lazy(() => import('./components/DisplayEditor/DisplayEditor'))
/** Every Music Library track id and analysis key a project, a recovery snapshot or the open library names. */
function referencedMusicIds(): Set<string> {
  const ids = new Set<string>()
  // A hand-edited save can hold anything here; only a real id names a file.
  const add = (entries: ({ id: string; analysisKey?: string } | null)[] | undefined) => {
    for (const entry of entries ?? []) {
      if (typeof entry?.id === 'string') ids.add(entry.id)
      if (typeof entry?.analysisKey === 'string') ids.add(entry.analysisKey)
    }
  }
  for (const project of useProjectStore.getState().projects) add(project.workspace.musicLibrary)
  for (const snapshot of loadAllSnapshots()) add(snapshot.workspace.musicLibrary)
  add(captureMusicLibrary())
  return ids
}

const AUTOSAVE_INTERVAL = 10_000
// Steady editing keeps resetting the 10 s wait; this caps how long it can go unsaved.
const AUTOSAVE_MAX_WAIT = 60_000
const AUTOSAVE_IDLE_TIMEOUT = 2_000
const SNAPSHOT_INTERVAL = 120_000
const STAGE_CURSOR_IDLE_MS = 2_000

interface IdleWindow {
  requestIdleCallback?: Window['requestIdleCallback']
  cancelIdleCallback?: Window['cancelIdleCallback']
}

export default function App() {
  const sidebarOpen = useUiStore((s) => s.sidebarOpen)
  const previewPanelOpen = useUiStore((s) => s.previewPanelOpen)
  const workspaceMode = useUiStore((s) => s.workspaceMode)
  const designWorkspaceView = useUiStore((s) => s.designWorkspaceView)
  const stageMode = useUiStore((s) => s.stageMode)
  const stageFullscreenStatus = useUiStore((s) => s.stageFullscreenStatus)
  const deckOpen = usePerformanceDeckSession((s) => s.deckOpen)
  const uiEffectsEnabled = useUiStore((s) => s.uiEffectsEnabled)
  const setStatus = useUiStore((s) => s.setStatus)
  const theme = useUiStore((s) => s.theme)
  const reducedMotion = useUiStore((s) => s.reducedMotion)
  const highContrast = useUiStore((s) => s.highContrast)
  const helpOpen = useUiStore((s) => s.helpOpen)
  const recoverOpen = useUiStore((s) => s.recoverOpen)
  const templatesOpen = useUiStore((s) => s.templatesOpen)
  const showcaseOpen = useUiStore((s) => s.showcaseOpen)
  // Whether this might be a first visit, known before anything is drawn: no
  // project and no start choice in this browser. The helper's project folder
  // is read later and settles it; until then the screen is held black, so a
  // first visit never sees the workspace ahead of its showcase.
  const [firstVisitUndecided, setFirstVisitUndecided] = useState(
    () => useProjectStore.getState().projects.length === 0 && useUiStore.getState().lastStartChoice === null,
  )
  const projectsOpen = useUiStore((s) => s.projectsOpen)
  const ratingsOpen = useUiStore((s) => s.ratingsOpen)
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)
  const togglePreviewPanel = useUiStore((s) => s.togglePreviewPanel)
  const sidebarWidth = useUiStore((s) => s.sidebarWidth)
  const previewWidth = useUiStore((s) => s.previewWidth)
  const setSidebarWidth = useUiStore((s) => s.setSidebarWidth)
  const setPreviewWidth = useUiStore((s) => s.setPreviewWidth)
  const startAudio = useAudioStore((s) => s.startAudio)
  const stopAudio = useAudioStore((s) => s.stopAudio)
  // A Source switch that can reach a microphone or line input keeps capture
  // running while the decoder is live, so switching back is instant.
  const audioInputNode = useGraphStore((s) => previewCaptureSource(rootGraphNodes(s), rootGraphEdges(s))?.node)
  const audioInputProps = (audioInputNode?.data.properties as Record<string, unknown> | undefined) ?? null
  const hasAudioInputNode = audioInputProps !== null
  // A Microphone or Line Input choice whose part is not on the bench yet
  // previews with the computer's input, but only once audio reaches an
  // output, a screen or a phone page, so an Audio node nobody listens to never
  // asks for the microphone.
  const previewsComputerInput = useGraphStore((s) =>
    graphPreviewsComputerInput(rootGraphNodes(s)) && graphConsumesAudio(s.nodes, s.edges, s.displayDocuments))
  // The active board's partition, so switching boards re-mirrors that board's
  // FQBN into the upload store and retargets that board's pins — never the
  // first Board node's. See docs/design/multi-board.md.
  const activeBoardId = useUiStore((s) => s.activeBoardId)
  const selectedBoardProfile = useGraphStore((s) =>
    selectedPhysicalBoardProfile(boardPartitionOf(s, activeBoardId).nodes))
  // A custom board whose definition does not resolve is not a board change:
  // nothing is retargeted until it is repaired.
  const boardUnresolved = useGraphStore((s) => {
    const resolution = selectedBoardResolution(boardPartitionOf(s, activeBoardId).nodes)
    return resolution.kind === 'custom' && !resolution.profile
  })
  const showPreviewPlaying = useShowPlayback((s) => s.playing)
  const boardPopupOpen = useUploadStore((s) => s.boardPopupOpen)
  const pinoutProfileId = useUploadStore((s) => s.pinoutProfileId)
  const setupWizardOpen = useUploadStore((s) => s.setupWizardOpen)
  const deployPopupOpen = useUploadStore((s) => s.deployPopupOpen)
  const cliPopupOpen = useUploadStore((s) => s.cliPopupOpen)
  const selectedFqbn = useUploadStore((s) => s.selectedFqbn)
  // Capture support is judged on the board carrying the input part, so
  // viewing another board's tab leaves the preview listening.
  const audioInputBoardProfile = useGraphStore((s) => {
    const root = rootGraphNodes(s)
    const node = previewCaptureSource(root, rootGraphEdges(s))?.node
    if (!node) return undefined
    return selectedPhysicalBoardProfile(boardPartitionOf(s, boardIdOf(node, primaryBoardId(root))).nodes)
  })
  const audioInputSupported = audioInputNode?.data.nodeType === 'LineInput'
    ? audioInputBoardProfile?.compatibleFqbns.some(isEsp32S3Fqbn) === true
    : micSupportedForBoardProfile(audioInputBoardProfile, audioInputProps?.partId)
  const hadAudioInputNode = useRef(false)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const [stageCursorHidden, setStageCursorHidden] = useState(false)
  const [capacityWatcherReady, setCapacityWatcherReady] = useState(false)
  const displayEditorOpen = designWorkspaceView.kind === 'display'
  const workspaceSidebarVisible = !displayEditorOpen
  // The display editor takes the full width, so the preview collapses while it
  // is open. It stays mounted, though: the preview owns the music player's
  // <audio> element and playlist, and unmounting it would stop the track and
  // drop every loaded file.
  const previewShown = previewPanelOpen && !displayEditorOpen
  // What the left panel holds follows the workspace: parts on the bench,
  // the deploy controls while flashing, the build panel beside the wiring
  // diagram, the node library where a graph is being drawn. Upload has no
  // graph to add nodes to, so the library there was a panel of dead weight
  // beside the one thing the tab is for. Each workspace that owns its panel
  // portals it into the host rendered here, so the width, resize and toggle
  // controls below are the same four times over.
  const sidebarHosted = workspaceMode === 'hardware' || workspaceMode === 'upload' || workspaceMode === 'build'
  const sidebarHostId = workspaceMode === 'hardware' ? HARDWARE_SHELF_HOST_ID
    : workspaceMode === 'upload' ? UPLOAD_CONTROLS_HOST_ID
    : workspaceMode === 'build' ? BUILD_DIAGRAM_SHELF_HOST_ID
    : 'node-library'
  const sidebarLabel = workspaceMode === 'hardware' ? 'parts shelf'
    : workspaceMode === 'upload' ? 'upload tools'
    : workspaceMode === 'build' ? 'build details'
    : 'node library'

  // CapacityWatcher assembles the exact firmware text used by a later manual
  // capacity check. It must remain mounted after startup so stale readings are
  // detected, but it does not need to compete with the editor's first paint.
  useEffect(() => {
    const ready = () => setCapacityWatcherReady(true)
    const idleWindow = window as unknown as IdleWindow
    if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
      const requestId = idleWindow.requestIdleCallback(ready, { timeout: 1000 })
      return () => idleWindow.cancelIdleCallback?.(requestId)
    }
    const timeoutId = window.setTimeout(ready, 150)
    return () => window.clearTimeout(timeoutId)
  }, [])

  // Probe the upload helper on mount and keep probing while the app runs, so a
  // helper that stops or comes back is noticed without a reload.
  useEffect(() => watchHelper(), [])

  // A share link is read as the app starts. One pasted into the address bar of
  // an open tab only changes the hash, so start again: the open project is
  // saved as the page goes, and the link gets the same import and trust steps.
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.startsWith('#share=')) reloadPage()
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Apply theme and accessibility attributes to the root element.
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') delete root.dataset.theme
    else root.dataset.theme = theme
    if (reducedMotion || !uiEffectsEnabled) root.dataset.reducedMotion = ''
    else delete root.dataset.reducedMotion
    if (highContrast) root.dataset.highContrast = ''
    else delete root.dataset.highContrast
    if (!uiEffectsEnabled) root.dataset.uiEffects = 'off'
    else delete root.dataset.uiEffects
  }, [theme, reducedMotion, highContrast, uiEffectsEnabled])

  // Mirror the persisted panel widths onto the CSS vars everything else reads
  // (NodeGraphCanvas's fit-view padding, the panel/handle CSS). A resize drag
  // writes these vars directly for a live feel and only calls the store
  // setter on release, so this effect is what applies presets and reloads.
  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', `${sidebarWidth}px`)
  }, [sidebarWidth])
  useEffect(() => {
    document.documentElement.style.setProperty('--right-panel-width', `${previewWidth}px`)
  }, [previewWidth])
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveIdle = useRef<number | null>(null)
  const latestAutosaveState = useRef<ReturnType<typeof useGraphStore.getState> | null>(null)
  // When the oldest change not yet autosaved was made; null when nothing is waiting.
  const autosavePendingSince = useRef<number | null>(null)
  // Effects below are live while the async project bootstrap is still reading
  // from disk. Until loadGraph has installed that project, the graph and Music
  // Library stores contain their module defaults; saving them during a dev
  // reload would overwrite the real workspace with an empty music manifest.
  const workspaceHydrated = useRef(false)

  // A share link is opened instead of the autosaved workspace — loading one
  // is an explicit act (someone sent you a link) — but into a project of its
  // own, so the project that was open keeps its saved workspace.
  useEffect(() => {
    let cancelled = false
    holdWorkspaceSaves(true)
    const init = async () => {
      // Parts installed from the online library in an earlier session, re-verified
      // before any project loads so a save finds them already registered.
      await getPartsLibrary().restoreInstalled()
      // An embedded demo has no saved project to read (its storage is memory)
      // and no helper. A link that names a starter opens on it. One that names
      // none is greeted by the showcase, as a first visit is, with nothing
      // opened underneath: Play would ask to save a starter already there.
      // The showcase's Skip opens the default starter.
      if (EMBED_REQUEST !== null) {
        // Opening the starter twice would ask to save the first copy.
        if (cancelled) return
        if (EMBED_REQUEST === '') useUiStore.getState().openShowcase()
        else await openEmbedStarter(EMBED_REQUEST)
        setFirstVisitUndecided(false)
        await waitForMusicLibraryRestore()
        if (cancelled) return
        workspaceHydrated.current = true
        holdWorkspaceSaves(false)
        return
      }
      if (window.location.hash.replace(/^#/, '').startsWith('share=')) {
        try {
          const shared = readSharedWorkspace()
          if (!shared) throw new Error('unreadable share link')
          const workspace = shared.workspace
          // Never trust a share link's own `trusted` claim — force it false
          // regardless of what the payload says (see the
          // trust rule in docs/development/patterns/graph-and-nodes.md).
          // Signed parts the link carries are verified and registered first.
          // A link too long to carry envelopes names its parts by id and
          // revision; fetch those from the signed index first.
          const unresolvedParts = workspace.parts
            ? await getPartsLibrary().resolveReferenced(workspace.parts)
            : []
          await loadWorkspaceAfterParts(workspace.nodes, workspace.edges, {
            parts: workspace.parts,
            graphData: workspace.graphData,
            graphs: workspace.graphs,
            activeGraphId: workspace.activeGraphId,
            buildProfile: workspace.buildProfile,
            trusted: false,
            performanceDeck: workspace.performanceDeck,
            displayDocuments: workspace.displayDocuments,
          })
          await waitForMusicLibraryRestore()
          if (cancelled) return
          // Reconcile with the Projects folder first, as a normal boot does:
          // skipped, the list (and the new project's free name) is this
          // browser's copy only, and the next refresh could drop or rename.
          await useProjectStore.getState().refreshFromDisk({ startup: true })
          if (cancelled) return
          const projectStore = useProjectStore.getState()
          projectStore.createProject(
            nextDefaultProjectName(projectStore.projects.map((project) => project.name)),
            {
              ...workspace,
              trusted: false,
              // loadGraph has already normalized this external declarative data.
              displayDocuments: useGraphStore.getState().displayDocuments,
            },
          )
          workspaceHydrated.current = true
          holdWorkspaceSaves(false)
          useGraphStore.temporal.getState().clear()
          clearShareHash()
          useUiStore.getState().setStatus(
            unresolvedParts.length > 0
              ? `Share link opened, but these parts could not be downloaded: ${unresolvedParts.join(', ')}. Their nodes are held until the parts are available.`
              : workspaceLoadStatus('Share link opened', shared.dropped),
            shared.dropped > 0 || unresolvedParts.length > 0 ? 'info' : 'success',
          )
          return
        } catch (error) {
          if (cancelled) return
          clearShareHash()
          useUiStore.getState().setStatus(
            error instanceof NewerSaveFormatError ? error.message : 'Share link could not be opened',
            'error',
          )
        }
      }
      const keptCopies = await useProjectStore.getState().refreshFromDisk({ startup: true })
      if (cancelled) return
      if (keptCopies.length > 0) {
        useUiStore.getState().setStatus(
          `Kept ${keptCopies.join(', ')}: this browser's version was edited from an older save than the one on disk`,
          'info',
        )
      }
      const state = useProjectStore.getState()
      // Nothing saved on this machine at all, here or in the helper's project
      // folder: someone's very first visit. Greet it with the showcase.
      const firstVisit = state.projects.length === 0 && useUiStore.getState().lastStartChoice === null
      const current = state.projects.find((project) => project.id === state.currentProjectId)
        ?? state.projects[0]
        ?? useProjectStore.getState().createProject(
          nextDefaultProjectName(state.projects.map((project) => project.name)),
          blankWorkspace(),
        )
      if (!current) return
      await loadWorkspaceAfterParts(current.workspace.nodes, current.workspace.edges, current.workspace)
      if (cancelled) return
      landOnStartingWorkspace()
      // After a reload the app made itself, the screen that was asked for.
      reopenRememberedScreens({
        hasNode: (nodeId) => rootGraphNodes(useGraphStore.getState()).some((node) => node.id === nodeId),
        hasDisplay: (displayId) => Object.hasOwn(useGraphStore.getState().displayDocuments, displayId),
      })
      // A first visit opens on the showcase. Its Skip leads to the Start
      // Gallery, which is what a first visit used to open on.
      if (firstVisit) useUiStore.getState().openShowcase()
      setFirstVisitUndecided(false)
      await waitForMusicLibraryRestore()
      if (cancelled) return
      workspaceHydrated.current = true
      holdWorkspaceSaves(false)
      useGraphStore.temporal.getState().clear()
      // Undo was just cleared, so every track still wanted is named by a
      // project, a recovery snapshot or the open library: the rest can go.
      void removeUnusedMusicFiles(referencedMusicIds())
      // A `#library=` link adds to the Pattern Library and the open project
      // rather than replacing anything, so it is read once the project is in
      // place. Nothing it brings is remembered as known content: trust is
      // decided when a pattern reaches the canvas (docs/design/library-sharing.md).
      const libraryLink = readLibraryHash()
      if (libraryLink) {
        clearLibraryHash()
        if (libraryLink.error !== undefined) {
          useUiStore.getState().setStatus(`Library link could not be opened: ${libraryLink.error}`, 'error')
        } else {
          const summary = importLibraryBundle(libraryLink.bundle, { origin: 'link', position: useUiStore.getState().viewCenter })
          useUiStore.getState().setStatus(libraryImportStatus(summary), 'success')
        }
      }
    }
    // However start-up ends (a share link, a failure, an early return), the
    // first-visit hold is released, or the screen would stay black.
    void init().finally(() => { if (!cancelled) setFirstVisitUndecided(false) })
    return () => {
      cancelled = true
      holdWorkspaceSaves(false)
    }
  }, [])

  // Repopulate the Pattern Library from its on-disk folder (via the upload helper),
  // migrating any localStorage-only patterns up to disk. No-op when offline.
  useEffect(() => {
    void usePatternLibrary.getState().refreshFromDisk()
  }, [])

  // Autosave every 10 seconds when graph changes
  useEffect(() => {
    const cancelQueuedAutosave = () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
      autosaveTimer.current = null
      if (autosaveIdle.current !== null) {
        if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(autosaveIdle.current)
        else window.clearTimeout(autosaveIdle.current)
        autosaveIdle.current = null
      }
    }

    const whenIdle = (work: () => void): number => (
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(work, { timeout: AUTOSAVE_IDLE_TIMEOUT })
        : window.setTimeout(work, 0)
    )

    const queueAutosave = () => {
      const run = async () => {
        autosaveIdle.current = null
        await waitForMusicLibraryRestore()
        if (!workspaceHydrated.current) return
        const state = latestAutosaveState.current
        if (!state) return
        // Two idle slices, not one. Copying a large project and writing it out
        // each take most of a frame; done together they held the main thread
        // for three. An edit between the two cancels the write, as it cancels
        // any queued autosave, and schedules a save of the newer state.
        const workspace = captureWorkspace(state)
        autosaveIdle.current = whenIdle(() => {
          autosaveIdle.current = null
          autosavePendingSince.current = null
          useProjectStore.getState().saveCurrentWorkspace(workspace)
        })
      }
      autosaveIdle.current = whenIdle(() => { void run() })
    }

    const scheduleAutosave = (state = useGraphStore.getState()) => {
      if (!workspaceHydrated.current) return
      latestAutosaveState.current = state
      cancelQueuedAutosave()
      const now = Date.now()
      autosavePendingSince.current ??= now
      const untilMaxWait = autosavePendingSince.current + AUTOSAVE_MAX_WAIT - now
      autosaveTimer.current = setTimeout(() => {
        autosaveTimer.current = null
        queueAutosave()
      }, Math.max(0, Math.min(AUTOSAVE_INTERVAL, untilMaxWait)))
    }
    const unsubGraph = useGraphStore.subscribe(scheduleAutosave)
    const unsubMusic = useMusicStore.subscribe(() => scheduleAutosave())
    return () => {
      unsubGraph()
      unsubMusic()
      cancelQueuedAutosave()
    }
  }, [])

  // Rolling snapshots: a safety net alongside undo, which is cleared on every
  // load/reload. Skips the tick when nothing changed since the last snapshot
  // so a quiet canvas doesn't pile up identical entries.
  const lastSnapshotRef = useRef<string>('')
  // What the last tick looked at. Every store update makes a new state object,
  // so the same three objects mean nothing was touched, and the tick ends
  // before it copies and serialises the whole workspace to find that out: on
  // the timer's own task, not in idle time, every two minutes of a show.
  const lastSnapshotSeenRef = useRef<readonly [unknown, unknown, unknown] | null>(null)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!workspaceHydrated.current || isMusicLibraryRestoring()) return
      const seen = [useGraphStore.getState(), useMusicStore.getState(), useProjectStore.getState().currentProjectId] as const
      const last = lastSnapshotSeenRef.current
      if (last && last[0] === seen[0] && last[1] === seen[1] && last[2] === seen[2]) return
      lastSnapshotSeenRef.current = seen
      const workspace = captureWorkspace(seen[0])
      if (workspace.nodes.length === 0) return
      const serialized = `${useProjectStore.getState().currentProjectId}:${JSON.stringify(workspace)}`
      if (serialized === lastSnapshotRef.current) return
      lastSnapshotRef.current = serialized
      pushSnapshot(workspace, useProjectStore.getState().currentProjectId)
    }, SNAPSHOT_INTERVAL)
    return () => clearInterval(timer)
  }, [])

  // Flush the autosave immediately when the page is hidden/closed, so a reload
  // right after an edit doesn't lose work waiting on the debounce.
  useEffect(() => {
    const flush = () => {
      if (!workspaceHydrated.current || isMusicLibraryRestoring()) return
      // Only a change still waiting for its autosave: an unconditional write
      // here would put this tab's copy over another tab's newer save.
      if (autosavePendingSince.current === null) return
      autosavePendingSince.current = null
      useProjectStore.getState().saveCurrentWorkspace(captureWorkspace(useGraphStore.getState()))
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    // A save normally lands in localStorage at once, so closing needs no
    // question. One that has not landed anywhere yet (a project too big for
    // localStorage, still on its way to IndexedDB and the helper) gets the
    // browser's "leave site?" prompt, and finishes while that is up.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      flush()
      if (!saveAtRiskOnExit()) return
      event.preventDefault()
      event.returnValue = ''
    }
    // The desktop window on Windows closes without `beforeunload`. Its
    // launcher calls this first and waits for the flag (desktop/launcher.py).
    const desktop = window as unknown as { __flsFinishSaving?: () => void; __flsSavesFinished?: boolean }
    desktop.__flsFinishSaving = () => {
      desktop.__flsSavesFinished = false
      flush()
      void savesSettled().then(() => { desktop.__flsSavesFinished = true })
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      delete desktop.__flsFinishSaving
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Follow every real board change by moving each part onto that board's pins:
  // the user's remembered per-board microphone wiring first, then whatever the
  // profile exposes, and never a pin the user has edited themselves. Loading a
  // project is not itself a board change: its pins are the ones it was saved
  // with, so a load resets the key rather than comparing against the board
  // the previous project had.
  const retargetHardwarePins = useGraphStore((s) => s.retargetHardwarePins)
  const workspaceLoadCount = useGraphStore((s) => s.workspaceLoadCount)
  // Remembered per board: switching the active board from an ESP32 to an S3
  // is not a board change, so the key is reset rather than compared when the
  // board it was taken on is no longer the active one.
  const lastBoardKey = useRef<{ boardId: string; key: string; loads: number } | null>(null)
  useEffect(() => {
    if (boardUnresolved) return
    const remembered = lastBoardKey.current
    const previous = remembered && remembered.boardId === activeBoardId && remembered.loads === workspaceLoadCount
      ? remembered.key
      : null
    const boardFqbn = selectedBoardProfile?.compatibleFqbns[0] ?? selectedFqbn
    // Keyed on the profile: several profiles share one FQBN — `esp32:esp32:esp32`
    // belongs to both the 38-pin generic DevKit and the 30-pin DevKit v1 — so
    // watching the FQBN alone meant swapping between two boards with genuinely
    // different headers registered as no change and nothing was retargeted.
    const boardKey = selectedBoardProfile?.id ?? boardFqbn
    lastBoardKey.current = { boardId: activeBoardId, key: boardKey, loads: workspaceLoadCount }
    if (selectedBoardProfile?.compatibleFqbns[0] && selectedBoardProfile.compatibleFqbns[0] !== selectedFqbn) {
      useUploadStore.getState().setSelectedFqbn(selectedBoardProfile.compatibleFqbns[0])
    }
    if (previous === null || previous === boardKey) return
    const moved = retargetHardwarePins(boardFqbn, previous)
    if (moved > 0) {
      setStatus(`Moved ${moved} part${moved > 1 ? 's' : ''} onto this board's pins`, 'info')
    }
  }, [activeBoardId, boardUnresolved, selectedBoardProfile, selectedFqbn, retargetHardwarePins, setStatus, workspaceLoadCount])

  // Keep the browser analysis gain and noise gate in sync with the selected
  // physical input.
  useEffect(() => {
    const engine = AudioEngine.instance
    if (!audioInputProps) return
    engine.configureMic({
      gain: Number(audioInputProps.gain ?? MIC_DEFAULTS.gain),
      noiseGate: Number(audioInputProps.noiseGate ?? MIC_DEFAULTS.noiseGate),
    })
  }, [audioInputProps])

  // A show preview owns audio while it is playing: suspend the live input so
  // FFT/beat-driven previews reflect the baked song envelope instead.
  useEffect(() => {
    if (showPreviewPlaying) {
      if (hadAudioInputNode.current) stopAudio()
      return
    }
    if ((hasAudioInputNode && audioInputSupported) || previewsComputerInput) {
      hadAudioInputNode.current = true
      startAudio().catch(() => {
        setStatus('Audio input could not start. Check browser permission and the selected input.', 'error')
      })
      return
    }
    hadAudioInputNode.current = false
    stopAudio()
  }, [hasAudioInputNode, audioInputSupported, previewsComputerInput, showPreviewPlaying, startAudio, stopAudio, setStatus])

  useEffect(() => () => {
    if (hadAudioInputNode.current) stopAudio()
  }, [stopAudio])

  // Fullscreen is an optional layer over Stage. Browser-native Esc removes that
  // layer while leaving the windowed Stage layout running.
  useEffect(() => {
    const onFullscreenChange = () => {
      const state = useUiStore.getState()
      if (document.fullscreenElement) {
        if (state.stageMode) state.setStageFullscreenStatus('active')
        return
      }
      if (state.stageMode) state.setStageFullscreenStatus('idle')
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  // Screen wake locks are released by the browser whenever the document is
  // hidden. Reacquire on visibility return for an uninterrupted ambient show.
  useEffect(() => {
    let cancelled = false

    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return
      if (!('wakeLock' in navigator)) {
        useUiStore.getState().setStageWakeLockStatus('unavailable')
        return
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) return

      useUiStore.getState().setStageWakeLockStatus('requesting')
      try {
        const lock = await navigator.wakeLock.request('screen')
        if (cancelled || !useUiStore.getState().stageMode) {
          await lock.release()
          return
        }
        wakeLockRef.current = lock
        useUiStore.getState().setStageWakeLockStatus('active')
        lock.addEventListener('release', () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null
          if (!cancelled && useUiStore.getState().stageMode) {
            useUiStore.getState().setStageWakeLockStatus('idle')
          }
        }, { once: true })
      } catch {
        if (!cancelled) useUiStore.getState().setStageWakeLockStatus('unavailable')
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void requestWakeLock()
    }

    if (stageMode) {
      void requestWakeLock()
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
      const lock = wakeLockRef.current
      wakeLockRef.current = null
      if (lock && !lock.released) void lock.release()
      if (!useUiStore.getState().stageMode) {
        useUiStore.getState().setStageWakeLockStatus('idle')
      }
    }
  }, [stageMode])

  // Windowed Stage is an operator view, so its controls and cursor stay put.
  // Once the user explicitly goes fullscreen, two quiet seconds hide only the
  // cursor; the fullscreen layout itself already removes the operator chrome.
  useEffect(() => {
    const setIdle = (idle: boolean) => {
      setStageCursorHidden(idle)
      useUiStore.getState().setStageIdle(idle)
    }
    const stageFullscreen = stageMode && stageFullscreenStatus === 'active'
    if (!stageFullscreen) {
      setIdle(false)
      return
    }

    let timer = window.setTimeout(() => setIdle(true), STAGE_CURSOR_IDLE_MS)
    const wakeCursor = () => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), STAGE_CURSOR_IDLE_MS)
    }
    window.addEventListener('pointermove', wakeCursor, { passive: true })
    window.addEventListener('pointerdown', wakeCursor, { passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', wakeCursor)
      window.removeEventListener('pointerdown', wakeCursor)
      useUiStore.getState().setStageIdle(false)
    }
  }, [stageMode, stageFullscreenStatus])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Never hijack normal text editing — node property fields, the node
      // search picker, and the graph/song rename inputs all live in plain
      // <input>/<textarea> elements with no shortcut opt-out of their own.
      const el = e.target as HTMLElement | null
      const isTyping = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)

      // Open popups and menus take Escape through `useEscapeLayer`, which stops
      // it before it reaches here; an element that answered it itself marks it.
      if (e.key === 'Escape' && !isTyping && !e.defaultPrevented) {
        // The deck hosts the panic button and MIDI-learn/key-learn capture —
        // close it first so Escape can't leave a "listening…" state armed
        // mid-performance, before falling through to the existing
        // stage/perform/selection-clear priority chain.
        if (usePerformanceDeckSession.getState().deckOpen) {
          usePerformanceDeckSession.getState().setDeckOpen(false)
          return
        }
        if (useUiStore.getState().stageMode) {
          // In fullscreen, the first Escape belongs to the browser. Stage stays
          // open and a second Escape returns to the editor.
          const fullscreenStatus = useUiStore.getState().stageFullscreenStatus
          if (document.fullscreenElement || fullscreenStatus === 'active' || fullscreenStatus === 'requesting') return
          void exitStagePresentation()
          return
        }
        if (useUiStore.getState().workspaceMode === 'build') {
          useUiStore.getState().closeBuildDiagram()
          return
        }
        if (useUiStore.getState().designWorkspaceView.kind === 'display') {
          useUiStore.getState().closeDisplayWorkspace()
          return
        }
        if (visibleLiveTouchScreen(useUiStore.getState())) {
          useUiStore.getState().closeLiveTouchScreen()
          return
        }
        useGraphStore.getState().clearSelection()
        return
      }

      if (e.key === 'F10' && !isTyping) {
        e.preventDefault()
        if (useUiStore.getState().stageMode) void exitStagePresentation()
        else void enterStagePresentation()
        return
      }

      if (e.key === 'F8' && !isTyping) {
        e.preventDefault()
        usePerformanceDeckSession.getState().toggleDeck()
        return
      }

      if ((e.key === '?' || e.key === 'F1') && !isTyping) {
        e.preventDefault()
        useUiStore.getState().openHelp()
        return
      }

      // User-defined performance-deck key bindings — checked after every
      // hardcoded global shortcut above (so they can never be shadowed) and
      // before the Ctrl/Cmd-gated block below (so a plain unmodified key
      // like "F7" isn't swallowed by the `!mod` early return).
      if (!isTyping) {
        const combo = serializeKeyCombo(e)
        const bound = useGraphStore.getState().performanceDeck.keyBindings.find((b) => b.combo === combo)
        if (bound) {
          e.preventDefault()
          if (!e.repeat || deckActionRepeats(bound.action)) dispatchDeckAction(bound.action)
          return
        }
      }

      // A slider, checkbox or colour well has no text undo of its own, so
      // Ctrl/Cmd shortcuts still reach the graph from one: otherwise Ctrl+Z
      // after nudging a property slider with the keyboard did nothing.
      const mod = e.ctrlKey || e.metaKey
      const editsText = isTyping && !(el instanceof HTMLInputElement && NON_TEXT_INPUT_TYPES.has(el.type))
      if (!mod || editsText) return
      // A popup, menu or dialog is in front: its keys are its own, and the
      // graph behind it is not what the person is looking at.
      // Shift and Caps Lock make the letter a capital; Shift is read by itself.
      const key = e.key.toLowerCase()
      if (hasOpenEscapeLayer() && key !== 's') return
      // With Shift only redo is ours: Ctrl+Shift+C is the browser's.
      if (e.shiftKey && key !== 'z') return

      // Ticks, notes and cable lengths are no undo steps: undoing here would
      // take back a graph edit that is not on screen.
      if ((key === 'z' || key === 'y') && useUiStore.getState().workspaceMode === 'build') {
        e.preventDefault()
        setStatus('Undo does not cover the Build Diagram. Switch to Graph or Hardware to undo there.', 'info')
        return
      }
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        useGraphStore.temporal.getState().undo()
      }
      if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault()
        useGraphStore.temporal.getState().redo()
      }
      if (key === 's') {
        e.preventDefault()
        // Until the bootstrap has installed the saved project, the graph store
        // holds its module defaults: saving now would replace the project with
        // an empty graph stamped newer than the real file.
        if (!workspaceHydrated.current) {
          setStatus('Still loading the saved workspace — nothing saved yet', 'info')
          return
        }
        const { projects, currentProjectId } = useProjectStore.getState()
        if (projects.some((project) => project.id === currentProjectId)) {
          useProjectStore.getState().saveCurrentWorkspace(captureWorkspace(useGraphStore.getState()), { userSave: true })
          // Edited behind another tab's save, it went into a copy and said so.
          if (useProjectStore.getState().currentProjectId !== currentProjectId) return
          const current = projects.find((project) => project.id === currentProjectId)
          setStatus(current ? `Saved project "${current.name}"` : 'Saved project', 'success')
        } else {
          useUiStore.getState().openProjects()
          setStatus('No project open — create one to save into', 'info')
        }
      }
      // The remaining shortcuts operate on React Flow selection/clipboard.
      // A custom display is a separate declarative document, so its editor
      // owns those gestures instead of accidentally copying graph nodes that
      // happen to remain selected behind it.
      if (useUiStore.getState().designWorkspaceView.kind !== 'graph') return
      // The Build Diagram and other workspaces cover the canvas; Ctrl+A, C, D
      // and V there must not act on nodes nobody can see.
      if (useUiStore.getState().workspaceMode !== 'graph') return
      if (key === 'a') {
        e.preventDefault()
        useGraphStore.getState().selectAllNodes()
      }
      if (key === 'c') {
        const store = useGraphStore.getState()
        const selectedCount = store.nodes.filter((n) => n.selected).length
        if (selectedCount > 1) {
          store.copySelection()
          setStatus(`${selectedCount} nodes copied`, 'info')
        } else if (store.selectedNodeId) {
          store.copyNode(store.selectedNodeId)
          setStatus('Node copied', 'info')
        }
      }
      if (key === 'd') {
        e.preventDefault()
        const store = useGraphStore.getState()
        const selectedCount = store.nodes.filter((n) => n.selected).length
        // Match Ctrl+C's reading of "the selection": duplicate all of it when
        // several nodes are selected, not just the last-clicked one.
        if (selectedCount > 1) {
          store.duplicateSelection()
          setStatus(`${selectedCount} nodes duplicated`, 'info')
        } else if (store.selectedNodeId) {
          store.duplicateNode(store.selectedNodeId)
        }
      }
      if (key === 'v') {
        const { clipboard, pasteNode } = useGraphStore.getState()
        const { viewCenter } = useUiStore.getState()
        if (clipboard) {
          pasteNode({
            x: viewCenter.x + (Math.random() - 0.5) * 80,
            y: viewCenter.y + (Math.random() - 0.5) * 80,
          })
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [setStatus])

  // What a workspace shows while its code is fetched. Blank read as a broken
  // tab on a slow connection or a cold cache.
  const workspaceLoading = <div className={styles.workspaceLoading} role="status">Loading…</div>

  return (
    <div data-surface={stageMode ? 'dark' : undefined} className={`${styles.app} ${stageMode ? styles.appStage : ''} ${stageCursorHidden ? styles.appStageCursorHidden : ''}`}>
      <div className={styles.menuShell}><MenuBar /></div>
      {!stageMode && <TrustBanner />}
      {/* The main landmark, so a screen reader's landmark keys reach the
          workspace as well as the menu bar, library and status bar. */}
      <main className={`${styles.workspace} ${stageMode ? styles.workspaceStage : ''} ${workspaceMode === 'build' ? styles.workspaceBuild : ''}`}>
        {!stageMode && <WorkspaceTabs />}
        <div className={styles.workspaceCanvas}>
          <div className={`${styles.mainRegion} ${workspaceMode === 'build' && previewPanelOpen ? styles.mainRegionBuildPreviewOpen : ''}`}>
            {workspaceSidebarVisible && (
              <>
                <div className={`${styles.sidebarDock} ${sidebarOpen ? '' : styles.sidebarDockClosed}`}>
                  <div
                    className={`${styles.sidebarPanel} ${sidebarOpen ? '' : styles.sidebarPanelClosed}`}
                    aria-hidden={!sidebarOpen}
                    inert={!sidebarOpen}
                  >
                    {sidebarHosted
                      ? <div id={sidebarHostId} className={styles.sidebarShelfHost} />
                      : <ErrorBoundary label="The node library"><Sidebar /></ErrorBoundary>}
                  </div>
                </div>
                {sidebarOpen && (
                  <PanelResizeHandle
                    side="sidebar"
                    width={sidebarWidth}
                    min={MIN_SIDEBAR_WIDTH}
                    max={MAX_SIDEBAR_WIDTH}
                    defaultWidth={DEFAULT_SIDEBAR_WIDTH}
                    otherPanelWidth={previewPanelOpen ? previewWidth : 0}
                    label={`Resize ${sidebarLabel} panel`}
                    onCommit={setSidebarWidth}
                  />
                )}
                <button
                  className={`${styles.sidebarHandle} ${sidebarOpen ? styles.sidebarHandleOpen : styles.sidebarHandleClosed}`}
                  type="button"
                  onClick={toggleSidebar}
                  aria-label={`${sidebarOpen ? 'Hide' : 'Show'} ${sidebarLabel}`}
                  aria-expanded={sidebarOpen}
                  aria-controls={sidebarHostId}
                  title={`${sidebarOpen ? 'Hide' : 'Show'} ${sidebarLabel}`}
                >
                  <span className={styles.sidebarHandleArrow} aria-hidden="true">{sidebarOpen ? '‹' : '›'}</span>
                </button>
              </>
            )}
            <div className={styles.splitCanvas}>
              <div className={styles.graphPane}>
                <ErrorBoundary label="This workspace" resetKey={`${workspaceMode}:${designWorkspaceView.kind}`}>
                {workspaceMode === 'build' && !stageMode ? (
                  <Suspense fallback={workspaceLoading}>
                    <BuildDiagramWorkspace />
                  </Suspense>
                ) : workspaceMode === 'hardware' || workspaceMode === 'upload' ? (
                  <Suspense fallback={workspaceLoading}>
                    <HardwarePane />
                  </Suspense>
                ) : designWorkspaceView.kind === 'display' ? (
                  <Suspense fallback={workspaceLoading}><DisplayEditor /></Suspense>
                ) : (
                  <NodeGraphCanvas />
                )}
                </ErrorBoundary>
                <FirstProjectGuide />
              </div>
            </div>
          </div>
          <div className={`${styles.previewDock} ${previewShown ? '' : styles.previewDockClosed}`}>
            <div
              className={`${styles.previewPanel} ${previewShown ? '' : styles.previewPanelClosed}`}
              aria-hidden={!previewShown && !stageMode}
              inert={!previewShown && !stageMode}
              id="preview-panel"
            >
              <ErrorBoundary label="The LED preview"><LEDPreview /></ErrorBoundary>
            </div>
          </div>
          {!displayEditorOpen && previewPanelOpen && !stageMode && (
            <PanelResizeHandle
              side="preview"
              width={previewWidth}
              min={MIN_PREVIEW_WIDTH}
              max={MAX_PREVIEW_WIDTH}
              defaultWidth={DEFAULT_PREVIEW_WIDTH}
              otherPanelWidth={workspaceSidebarVisible && sidebarOpen ? sidebarWidth : 0}
              label="Resize LED preview panel"
              onCommit={setPreviewWidth}
            />
          )}
          {!displayEditorOpen && <button
            className={`${styles.previewHandle} ${previewPanelOpen ? styles.previewHandleOpen : styles.previewHandleClosed}`}
            type="button"
            onClick={togglePreviewPanel}
            aria-label={previewPanelOpen ? 'Hide LED preview' : 'Show LED preview'}
            aria-expanded={previewPanelOpen}
            aria-controls="preview-panel"
            title={previewPanelOpen ? 'Hide LED preview' : 'Show LED preview'}
          >
            <span className={styles.previewHandleArrow} aria-hidden="true">{previewPanelOpen ? '›' : '‹'}</span>
          </button>}
          {deckOpen && (
            <ErrorBoundary label="The performance deck" floating>
              <Suspense fallback={null}>
                <PerformanceDeck />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>
        {!stageMode && workspaceMode !== 'build' && <GraphHealthDrawer />}
      </main>
      <div className={styles.statusShell}><StatusBar /></div>
      <PerformanceDeckMidiBridge />
      {/* Headless, so the DDP and Art-Net feeds outlive the canvas. */}
      <NetworkInputListeners />
      <LiveTouchScreen />
      {/* Black from the first frame while the showcase is up or a first visit
          is still being decided. Outside the dialogs' Suspense boundary: that
          one shows nothing while any dialog is still loading, the showcase
          included, and the workspace showed through. */}
      {(showcaseOpen || firstVisitUndecided) && <div className={styles.showcaseCover} />}
      <ErrorBoundary label="This dialog" floating>
      {/* Its own boundary: a confirmation must not wait on, or vanish
          behind, whichever other dialog happens to be loading its code. */}
      <Suspense fallback={null}><AppDialogHost /></Suspense>
      <Suspense fallback={null}>
        {/* Headless. Drives the live capacity check from here rather than a
            node body or the hardware pane, because both can be hidden and the
            measurement should not stop when the view does. */}
        {capacityWatcherReady && <CapacityWatcher />}
        {setupWizardOpen && <MatrixOutputSetupWizard />}
        {deployPopupOpen && <MatrixOutputDeployPopup />}
        {boardPopupOpen && <BoardPopup />}
        {pinoutProfileId && <BoardPinoutPopup />}
        {cliPopupOpen && <ArduinoCliPopup />}
        {/* Renders only mid-upload, and reads its own flag — no App-level
            state to keep in step with the upload it belongs to. */}
        <SdCardPrompt />
        {helpOpen && <HelpModal />}
        <NewProjectPrompt />
        {recoverOpen && <RecoverPopup />}
        {templatesOpen && <TemplatesPopup />}
        {showcaseOpen && (
          <FirstLaunchShowcase
            onPlay={openShowcaseShow}
            onSkip={() => {
              useUiStore.getState().closeShowcase()
              if (EMBED_REQUEST === null) {
                useUiStore.getState().openTemplates()
              } else if (!hasAuthoredWorkspaceContent(useGraphStore.getState())) {
                // An embedded demo has no Start Gallery in the way: Skip leads
                // to its starter, unless File > Watch the Intro opened this
                // over work already there.
                void openEmbedStarter(EMBED_REQUEST)
              }
            }}
            onOpenStudio={() => {
              useUiStore.getState().closeShowcase()
              settleShowcaseProject()
            }}
          />
        )}
        {projectsOpen && <ProjectsPopup />}
        {ratingsOpen && <PatternRatingsPopup />}
      </Suspense>
      </ErrorBoundary>
    </div>
  )
}
