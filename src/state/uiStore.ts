import { create } from 'zustand'
import { ROOT_BOARD_NODE_ID } from '../build/hardware'
import type { StatusLevel } from '../types'
import type { NodeCategory } from '../types'
import type { PreviewStyle } from '../components/Preview/previewStyles'
import { nextPreviewStyle } from '../components/Preview/previewStyles'
import {
  isSpectrumVisualizerMode,
  type SpectrumVisualizerMode,
} from '../components/Preview/spectrumVisualizerModes'
import {
  clampPanelWidth,
  DEFAULT_PREVIEW_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_PRESETS,
  MAX_PREVIEW_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_PREVIEW_WIDTH,
  MIN_SIDEBAR_WIDTH,
  savedSidebarWidth,
  type LayoutPresetId,
} from './layoutPresets'

export type StagePresentationStatus = 'idle' | 'requesting' | 'active' | 'unavailable'
export type AppTheme = 'dark' | 'midnight' | 'nord' | 'dracula' | 'gruvbox' | 'solarized' | 'light'
export type NewProjectDecision = 'yes' | 'no' | 'cancel'
export type AppDialogTone = 'default' | 'danger'
export type StartChoice = string | 'blank' | null
export type HelpTab = 'quickstart' | 'hardware' | 'displays' | 'shortcuts' | 'nodes' | 'upload' | 'about'
/** The bottom pane shows the bench, or the tools that flash it. */
export type HardwarePaneTab = 'hardware' | 'upload'
/**
 * Which workspace has the canvas.
 *
 * Four peers rather than a graph with a hardware pane bolted under it — see
 * docs/design/workspace-layout.md. `graph` is where the hours go, so
 * it is where a session lands; the tab order tells the build story instead.
 */
export type WorkspaceMode = 'hardware' | 'build' | 'graph' | 'upload'
export interface WorkspacePanelLayout {
  sidebarOpen: boolean
  previewPanelOpen: boolean
  sidebarWidth: number
  previewWidth: number
  layoutPreset: LayoutPresetId | 'custom'
}
export type WorkspacePanelLayouts = Record<WorkspaceMode, WorkspacePanelLayout>
/** Which authoring surface occupies the design workspace. Build Diagram stays
 * a separate workspace mode because it replaces all authoring chrome. */
export type DesignWorkspaceView =
  | { kind: 'graph' }
  | { kind: 'display'; displayId: string }

export interface ConnectionDragHint {
  sourceNodeId: string
  sourceNodeType: string
  sourcePortId: string
  sourceDataType: string
  /** Authored numeric domain when the source declares one (for range hints). */
  sourceRange?: { min: number; max: number }
  /**
   * Whether a Ctrl-drop from this source would land its new control on glass
   * the author can see. Resolved once when the drag starts — the live touch
   * overlay cannot open or change panels mid-noodle — so a property row can
   * offer the shortcut without each row asking the store.
   */
  canPlaceOnVisibleScreen?: boolean
}

export interface HelpNodeReferenceState {
  search: string
  expandedCategory: NodeCategory | null
  selectedType: string
}
export interface NewProjectPromptState {
  open: boolean
  projectName: string
  actionLabel: string
  destinationLabel: string
}

interface AppDialogBase {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string | null
  tone?: AppDialogTone
}

export interface AppAlertOptions extends AppDialogBase {
  confirmLabel?: string
}

export interface AppConfirmOptions extends AppDialogBase {
  cancelLabel?: string
}

export interface AppPromptOptions extends AppDialogBase {
  initialValue?: string
  inputLabel?: string
  placeholder?: string
  readOnly?: boolean
  selectText?: boolean
  monospace?: boolean
}

export type AppDialogState =
  | ({ kind: 'alert'; nonce: number } & Required<Pick<AppAlertOptions, 'title' | 'message'>> & Omit<AppAlertOptions, 'title' | 'message'>)
  | ({ kind: 'confirm'; nonce: number } & Required<Pick<AppConfirmOptions, 'title' | 'message'>> & Omit<AppConfirmOptions, 'title' | 'message'>)
  | ({ kind: 'prompt'; nonce: number } & Required<Pick<AppPromptOptions, 'title' | 'message'>> & Omit<AppPromptOptions, 'title' | 'message'>)

const THEME_KEY = 'design-studio-for-fastled-theme'
const MOTION_KEY = 'design-studio-for-fastled-reduced-motion'
const CONTRAST_KEY = 'design-studio-for-fastled-high-contrast'
const PREVIEW_STYLE_KEY = 'design-studio-for-fastled-preview-style'
const SPECTRUM_VISUALIZER_KEY = 'design-studio-for-fastled-spectrum-visualizer'
const TEST_SIGNAL_KEY = 'design-studio-for-fastled-test-signal'
const UI_EFFECTS_KEY = 'design-studio-for-fastled-ui-effects-enabled'
const SIGNAL_PATH_DIM_KEY = 'design-studio-for-fastled-signal-path-dim-enabled'
const HARDWARE_TAB_KEY = 'design-studio-for-fastled-hardware-pane-tab'
const START_CHOICE_KEY = 'design-studio-for-fastled-last-start-choice'
const GRAPH_HEALTH_KEY = 'design-studio-for-fastled-graph-health-open'
/** The parts-shelf category a blank bench opens on: the LED outputs, since a
 *  board with nothing to light is the first thing a new bench lacks. */
export const BLANK_BENCH_SHELF_CATEGORY = 'led-outputs'
const SIDEBAR_WIDTH_KEY = 'design-studio-for-fastled-sidebar-width'
const PREVIEW_WIDTH_KEY = 'design-studio-for-fastled-preview-width'
const LAYOUT_PRESET_KEY = 'design-studio-for-fastled-layout-preset'
const HARDWARE_RATIO_KEY = 'design-studio-for-fastled-hardware-pane-ratio'
const HARDWARE_SHELF_CATEGORY_KEY = 'design-studio-for-fastled-hardware-shelf-category'
// v2: Build Diagram's panel moved into the shared sidebar, so its layout
// starts open like the other workspaces'; a v1 record said closed because the
// sidebar was switched off there and the value was never the user's choice.
const WORKSPACE_LAYOUTS_KEY = 'design-studio-for-fastled-workspace-panel-layouts-v2'

function clampHardwarePaneRatio(value: unknown, fallback = 0.5): number {
  const ratio = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.max(0, Math.min(0.75, ratio))
}

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v !== null ? JSON.parse(v) : fallback } catch { return fallback }
}

/** Persist a UI preference, tolerating unavailable or full storage.
 *
 *  These writes all happen *before* the matching `set()`, so an unguarded
 *  `localStorage.setItem` throwing (Safari private mode, or a quota the app
 *  can genuinely exhaust — `snapshotHistory` already trims for it) took the
 *  whole action down with it: the theme/contrast/preview-style toggle would
 *  throw and the UI state would never change. A preference that fails to
 *  persist should still apply for this session. */
function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Preference is session-only when storage is unavailable or full.
  }
}

function defaultWorkspaceLayouts(): WorkspacePanelLayouts {
  const graphSidebarWidth = savedSidebarWidth(load<unknown>(SIDEBAR_WIDTH_KEY, null), DEFAULT_SIDEBAR_WIDTH)
  const graphPreviewWidth = clampPanelWidth(
    load<number>(PREVIEW_WIDTH_KEY, DEFAULT_PREVIEW_WIDTH),
    MIN_PREVIEW_WIDTH,
    MAX_PREVIEW_WIDTH,
  )
  const savedGraphPreset = load<unknown>(LAYOUT_PRESET_KEY, 'custom')
  const graphPreset = validLayoutPreset(savedGraphPreset) ? savedGraphPreset : 'custom'

  return {
    graph: {
      sidebarOpen: true,
      previewPanelOpen: true,
      sidebarWidth: graphSidebarWidth,
      previewWidth: graphPreviewWidth,
      layoutPreset: graphPreset,
    },
    hardware: {
      sidebarOpen: true,
      previewPanelOpen: false,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      previewWidth: LAYOUT_PRESETS.build.previewWidth,
      layoutPreset: 'custom',
    },
    upload: {
      sidebarOpen: true,
      previewPanelOpen: false,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      previewWidth: LAYOUT_PRESETS.build.previewWidth,
      layoutPreset: 'custom',
    },
    build: {
      sidebarOpen: true,
      previewPanelOpen: false,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      previewWidth: LAYOUT_PRESETS.build.previewWidth,
      layoutPreset: 'custom',
    },
  }
}

function validLayoutPreset(value: unknown): value is LayoutPresetId | 'custom' {
  return value === 'build' || value === 'tune' || value === 'preview' || value === 'custom'
}

function loadWorkspaceLayouts(): WorkspacePanelLayouts {
  const defaults = defaultWorkspaceLayouts()
  const saved = load<unknown>(WORKSPACE_LAYOUTS_KEY, null)
  if (!saved || typeof saved !== 'object') return defaults

  const result = { ...defaults }
  for (const mode of ['hardware', 'build', 'graph', 'upload'] as const) {
    const candidate = (saved as Partial<Record<WorkspaceMode, unknown>>)[mode]
    if (!candidate || typeof candidate !== 'object') continue
    const value = candidate as Partial<WorkspacePanelLayout>
    result[mode] = {
      sidebarOpen: typeof value.sidebarOpen === 'boolean' ? value.sidebarOpen : defaults[mode].sidebarOpen,
      previewPanelOpen: typeof value.previewPanelOpen === 'boolean' ? value.previewPanelOpen : defaults[mode].previewPanelOpen,
      sidebarWidth: savedSidebarWidth(value.sidebarWidth, defaults[mode].sidebarWidth),
      previewWidth: clampPanelWidth(
        typeof value.previewWidth === 'number' ? value.previewWidth : defaults[mode].previewWidth,
        MIN_PREVIEW_WIDTH,
        MAX_PREVIEW_WIDTH,
      ),
      layoutPreset: validLayoutPreset(value.layoutPreset) ? value.layoutPreset : defaults[mode].layoutPreset,
    }
  }
  return result
}

function loadPreviewStyle(): PreviewStyle {
  try {
    const style = localStorage.getItem(PREVIEW_STYLE_KEY)
    if (style) {
      const parsed = JSON.parse(style) as PreviewStyle
      if (['standard', 'soft', 'dreamy', 'cyberpunk', 'neon', 'crt'].includes(parsed)) return parsed
    }
  } catch {
    // Ignore malformed preview-style storage and fall back to the default.
  }
  return 'standard'
}

function loadSpectrumVisualizerMode(): SpectrumVisualizerMode {
  const mode = load<unknown>(SPECTRUM_VISUALIZER_KEY, 'bars')
  return isSpectrumVisualizerMode(mode) ? mode : 'bars'
}

interface UiState {
  statusText: string
  statusLevel: StatusLevel
  /** A newer build is installed and this page still runs the old one. Stays
   *  set until the page reloads: the status message that says so is gone in
   *  five seconds, and the next lazy screen opened would reload unasked. */
  updateReady: boolean
  workspaceMode: WorkspaceMode
  /** Session-only navigation. Display documents remain persisted beside
   * graphData in GraphState; this only says which editor is currently open. */
  designWorkspaceView: DesignWorkspaceView
  sidebarOpen: boolean
  previewPanelOpen: boolean
  sidebarWidth: number
  previewWidth: number
  hardwarePaneRatio: number
  /** Which named panel-width preset is active, or 'custom' after a manual drag. */
  layoutPreset: LayoutPresetId | 'custom'
  /** Panel visibility and widths are remembered independently for each main
   * workspace. The flat fields above are always the active workspace's view. */
  workspacePanelLayouts: WorkspacePanelLayouts
  graphHealthOpen: boolean
  /** Whether the live graph evaluator advances and publishes preview frames. */
  evaluationRunning: boolean
  /** Show-ready layout that gives the live matrix and transport the viewport. */
  stageMode: boolean
  /** Browser Fullscreen API state for the current Stage session. */
  stageFullscreenStatus: StagePresentationStatus
  /** Whether this Stage session has been fullscreen, so double-click steps back out. */
  stageFullscreenVisited: boolean
  /** Screen Wake Lock API state for the current Stage session. */
  stageWakeLockStatus: StagePresentationStatus
  /**
   * Whether Stage has gone quiet: nobody has moved the pointer for a couple of
   * seconds, so the cursor and every piece of chrome step out and leave the
   * lights on their own. Session-only and always false outside Stage: it is a
   * moment, not a preference.
   */
  stageIdle: boolean
  uiEffectsEnabled: boolean
  /** When on, selecting a node dims everything outside its signal path. */
  signalPathDimEnabled: boolean
  preview3d: boolean
  /** Session-only LED output route displayed by the preview/recorder. */
  previewOutputId: string
  previewStyle: PreviewStyle
  /** Presentation used by the browser-only spectrum below the LED preview. */
  spectrumVisualizerMode: SpectrumVisualizerMode
  /** When on, audio-reactive nodes with no live mic run off a synthetic demo
   *  oscillation so their motion can be previewed without a microphone. */
  testSignal: boolean
  fps: number
  /** Browser JavaScript heap usage in MiB, when exposed by the runtime. */
  memoryMb: number | null
  sparkPort: { nodeId: string; portId: string } | null
  /** Sidebar node currently being dragged, used for canvas drop affordances. */
  draggingNodeType: string | null
  /** Output noodle currently being dragged, used to mark compatible targets. */
  connectionDrag: ConnectionDragHint | null
  /** Centre of the visible canvas in flow coordinates — where click-to-add
   *  drops a node so it lands on screen wherever the user has panned. */
  viewCenter: { x: number; y: number }
  /** Which half of the bottom pane is showing: the bench, or the upload
   *  tools that act on it. Persisted — it is a workspace preference, not a
   *  moment. */
  hardwarePaneTab: HardwarePaneTab
  /** Hardware-owned module requested from Graph search. The parts shelf
   * consumes this after it opens the matching section and focuses the part. */
  hardwareShelfTarget: string | null
  /** The Board node the Hardware pane, Build Diagram and Upload tab are
   *  working on. Session-only; reset to the primary when a project loads.
   *  See docs/design/multi-board.md. */
  activeBoardId: string
  /** A request to open the Board's settings popup on the bench; the pane
   *  consumes it, so a later visit does not reopen a stale one. */
  hardwareBoardMenuRequested: boolean
  /** Hardware part whose physical wiring inspector is open. Session-only. */
  hardwareInspectorNodeId: string | null
  /**
   * Whether the blank bench's "click the controller" nudge has been answered.
   *
   * Set by clicking the controller, and cleared only when a blank project
   * begins. Session state rather than the project's: it records that this
   * person has been shown the thing, so it must survive leaving the tab and
   * coming back — a hint that returns after you have acted on it is nagging.
   */
  controllerHintDismissed: boolean
  /** Monotonic fit-view request consumed by the canvas. */
  fitViewRequest: { nonce: number; nodeIds?: string[] }
  /** Wires a Graph Health card pointed at. The canvas lights these and dims
   *  the rest until the next click on the canvas clears it. */
  locatedEdgeIds: string[]
  /**
   * "That one" — a node asked to announce itself, after the view has moved to
   * it. Carries a nonce so clicking the same part twice flashes twice; without
   * one the second click would set an unchanged value and nothing would happen.
   */
  nodeFlash: { nodeId: string | null; nonce: number }
  /** Long Web Remote nodes showing their unwired rows (`webRemoteRows.ts`).
   *  A view choice: session-only, and outside the graph's undo history. */
  webRemoteShownUnwired: Record<string, true>
  setWebRemoteUnwiredShown: (nodeId: string, shown: boolean) => void
  theme: AppTheme
  reducedMotion: boolean
  highContrast: boolean
  helpOpen: boolean
  helpTab: HelpTab
  helpNodeReference: HelpNodeReferenceState
  recoverOpen: boolean
  templatesOpen: boolean
  /** The first-launch showcase: a full-screen show that greets a first visit
   *  and can be watched again from the File menu. Session-only. */
  showcaseOpen: boolean
  projectsOpen: boolean
  ratingsOpen: boolean
  newProjectPrompt: NewProjectPromptState
  lastStartChoice: StartChoice
  appDialog: AppDialogState | null
  setStatus: (text: string, level?: StatusLevel) => void
  setUpdateReady: () => void
  setWorkspaceMode: (mode: WorkspaceMode) => void
  /** The Graph workspace with its preview panel open: where a freshly loaded
   *  starter or example lands, so the first thing seen is it running. */
  showGraphWithPreview: () => void
  /**
   * Which hardware shelf category is open, or null for all closed.
   *
   * Persisted rather than component state: the shelf unmounts whenever the
   * user visits another workspace, and finding your category again every
   * time is the sort of small tax that adds up over an evening. A blank
   * sketch resets it, because there is nothing on the bench yet and an
   * accordion left open on someone else's session is noise.
   */
  hardwareShelfCategory: string | null
  setHardwareShelfCategory: (id: string | null) => void
  openHardwareBoardMenu: () => void
  clearHardwareBoardMenuRequest: () => void
  openHardwareShelf: (nodeType: string) => void
  clearHardwareShelfTarget: () => void
  dismissControllerHint: () => void
  restoreControllerHint: () => void
  closeBuildDiagram: () => void
  openDisplayWorkspace: (displayId: string) => void
  closeDisplayWorkspace: () => void
  /**
   * Which screen design is shown as a live touch overlay on Graph.
   * Session-only: Run in the designer leaves the editor and opens this
   * instead of an in-editor preview, so finger values reach the same
   * runtime the graph already samples.
   */
  liveTouchScreenDisplayId: string | null
  openLiveTouchScreen: (displayId: string) => void
  closeLiveTouchScreen: () => void
  toggleSidebar: () => void
  togglePreviewPanel: () => void
  setSidebarWidth: (px: number) => void
  setPreviewWidth: (px: number) => void
  setHardwarePaneRatio: (ratio: number) => void
  applyLayoutPreset: (preset: LayoutPresetId) => void
  toggleGraphHealth: () => void
  toggleEvaluation: () => void
  setStageMode: (active: boolean) => void
  setStageFullscreenStatus: (status: StagePresentationStatus) => void
  setStageWakeLockStatus: (status: StagePresentationStatus) => void
  setStageIdle: (idle: boolean) => void
  setHardwarePaneTab: (tab: HardwarePaneTab) => void
  setHardwareInspectorNodeId: (nodeId: string | null) => void
  setActiveBoardId: (boardId: string) => void
  toggleUiEffects: () => void
  toggleSignalPathDim: () => void
  togglePreview3d: () => void
  setPreviewOutputId: (nodeId: string) => void
  toggleTestSignal: () => void
  setPreviewStyle: (style: PreviewStyle) => void
  cyclePreviewStyle: () => void
  setSpectrumVisualizerMode: (mode: SpectrumVisualizerMode) => void
  setFps: (fps: number) => void
  setMemoryMb: (memoryMb: number | null) => void
  setSparkPort: (port: { nodeId: string; portId: string } | null) => void
  setDraggingNodeType: (nodeType: string | null) => void
  setConnectionDrag: (drag: ConnectionDragHint | null) => void
  setViewCenter: (center: { x: number; y: number }) => void
  requestFitView: (nodeIds?: string[]) => void
  /** Bring the graph canvas to the front and frame `nodeIds` on it. Every
   *  "take me to that node" affordance outside the canvas has to go through
   *  this rather than `requestFitView` alone: the canvas is unmounted in the
   *  Hardware and Upload workspaces and under the display editor, so a bare
   *  fit request there moves a view nobody is looking at. */
  revealGraphNodes: (nodeIds?: string[]) => void
  /** Bring the canvas forward, frame the wires' ends, and light the wires. */
  revealGraphEdges: (edgeIds: string[], nodeIds: string[]) => void
  clearLocatedEdges: () => void
  /** Ask a node to announce itself once the view has moved to it. */
  flashNode: (nodeId: string) => void
  setTheme: (theme: AppTheme) => void
  toggleReducedMotion: () => void
  toggleHighContrast: () => void
  setHelpTab: (tab: HelpTab) => void
  setHelpNodeReference: (state: Partial<HelpNodeReferenceState>) => void
  openHelp: () => void
  closeHelp: () => void
  openRecover: () => void
  closeRecover: () => void
  openTemplates: () => void
  closeTemplates: () => void
  openShowcase: () => void
  closeShowcase: () => void
  openProjects: () => void
  closeProjects: () => void
  openRatings: () => void
  closeRatings: () => void
  setLastStartChoice: (choice: StartChoice) => void
  requestAlert: (options: AppAlertOptions) => Promise<void>
  requestConfirm: (options: AppConfirmOptions) => Promise<boolean>
  requestPrompt: (options: AppPromptOptions) => Promise<string | null>
  resolveAppDialog: (value?: boolean | string | null) => void
  requestNewProjectDecision: (projectName: string, actionLabel?: string, destinationLabel?: string) => Promise<NewProjectDecision>
  resolveNewProjectDecision: (decision: NewProjectDecision) => void
}


export const THEMES: AppTheme[] = ['dark', 'midnight', 'nord', 'dracula', 'gruvbox', 'solarized', 'light']

/** A stored theme this build no longer offers falls back to Dark rather than
 *  setting a `data-theme` that no token block answers. */
function loadTheme(): AppTheme {
  const stored = load<unknown>(THEME_KEY, 'dark')
  return THEMES.includes(stored as AppTheme) ? stored as AppTheme : 'dark'
}

// Tracks the pending status auto-clear so a newer message cancels the older
// timer instead of being wiped when a stale one fires.
let statusTimer: ReturnType<typeof setTimeout> | undefined
/** How long a status message shows before the bar returns to "Ready". */
export const STATUS_MS = 5000
export const ERROR_STATUS_MS = 20000
let newProjectDecisionResolver: ((decision: NewProjectDecision) => void) | null = null
let appDialogResolver: ((value: boolean | string | null | undefined) => void) | null = null
let appDialogNonce = 0

/** How long a node announces itself, and stays raised, after the hardware view
 *  jumps to it. Slightly longer than the CSS animation so the node does not
 *  drop back behind a neighbour mid-pulse. */
const NODE_FLASH_MS = 1300
let flashTimer: ReturnType<typeof setTimeout> | null = null

/** Dismiss the display editor when a workspace is chosen, and refit the canvas
 *  it hands back to. Empty when no editor is open, so it composes into a `set`
 *  without disturbing anything. */
/**
 * The screen design the live touch overlay is actually showing, or null.
 *
 * `liveTouchScreenDisplayId` deliberately survives a tab switch and a trip
 * back into the designer, so the overlay returns with the Graph tab rather
 * than having to be reopened. That makes "one is open" and "one is on
 * screen" different questions, and every consumer must ask the second: the
 * overlay itself to decide whether to render, and Escape to decide whether
 * there is anything here to close. Asking the first let Escape on the
 * Hardware tab close an invisible overlay and never reach Performance mode.
 */
export function visibleLiveTouchScreen(state: {
  liveTouchScreenDisplayId: string | null
  workspaceMode: WorkspaceMode
  designWorkspaceView: DesignWorkspaceView
}): string | null {
  if (!state.liveTouchScreenDisplayId) return null
  if (state.workspaceMode !== 'graph') return null
  if (state.designWorkspaceView.kind !== 'graph') return null
  return state.liveTouchScreenDisplayId
}

function leavingDisplayEditor(state: UiState): Partial<UiState> {
  if (state.designWorkspaceView.kind === 'graph') return {}
  return {
    designWorkspaceView: { kind: 'graph' },
    fitViewRequest: { nonce: state.fitViewRequest.nonce + 1 },
  }
}

function activeWorkspaceLayout(state: UiState): WorkspacePanelLayout {
  return {
    sidebarOpen: state.sidebarOpen,
    previewPanelOpen: state.previewPanelOpen,
    sidebarWidth: state.sidebarWidth,
    previewWidth: state.previewWidth,
    layoutPreset: state.layoutPreset,
  }
}

function activateWorkspace(
  state: UiState,
  workspaceMode: WorkspaceMode,
  overrides: Partial<WorkspacePanelLayout> = {},
): Partial<UiState> {
  const workspacePanelLayouts: WorkspacePanelLayouts = {
    ...state.workspacePanelLayouts,
    [state.workspaceMode]: activeWorkspaceLayout(state),
  }
  const nextLayout = { ...workspacePanelLayouts[workspaceMode], ...overrides }
  workspacePanelLayouts[workspaceMode] = nextLayout
  save(WORKSPACE_LAYOUTS_KEY, workspacePanelLayouts)
  return { workspaceMode, workspacePanelLayouts, ...nextLayout }
}

function updateActiveWorkspaceLayout(
  state: UiState,
  patch: Partial<WorkspacePanelLayout>,
): Partial<UiState> {
  const nextLayout = { ...activeWorkspaceLayout(state), ...patch }
  const workspacePanelLayouts = { ...state.workspacePanelLayouts, [state.workspaceMode]: nextLayout }
  save(WORKSPACE_LAYOUTS_KEY, workspacePanelLayouts)
  return { ...patch, workspacePanelLayouts }
}

const initialWorkspacePanelLayouts = loadWorkspaceLayouts()

export const useUiStore = create<UiState>((set, get) => ({
  statusText: 'Ready',
  statusLevel: 'idle',
  updateReady: false,
  workspaceMode: 'graph',
  designWorkspaceView: { kind: 'graph' },
  liveTouchScreenDisplayId: null,
  sidebarOpen: initialWorkspacePanelLayouts.graph.sidebarOpen,
  previewPanelOpen: initialWorkspacePanelLayouts.graph.previewPanelOpen,
  sidebarWidth: initialWorkspacePanelLayouts.graph.sidebarWidth,
  previewWidth: initialWorkspacePanelLayouts.graph.previewWidth,
  hardwarePaneRatio: clampHardwarePaneRatio(load<unknown>(HARDWARE_RATIO_KEY, 0.5)),
  layoutPreset: initialWorkspacePanelLayouts.graph.layoutPreset,
  workspacePanelLayouts: initialWorkspacePanelLayouts,
  // Diagnostics should be available without permanently taking a slice out of
  // every workspace. Honour an explicit saved choice, but make a fresh session
  // start on the compact summary rail.
  graphHealthOpen: load<boolean>(GRAPH_HEALTH_KEY, false),
  evaluationRunning: true,
  stageMode: false,
  stageFullscreenStatus: 'idle',
  stageFullscreenVisited: false,
  stageWakeLockStatus: 'idle',
  stageIdle: false,
  // Perform is a presentation state for the current session, like Stage. A
  // previous session must not reopen with the editing chrome unexpectedly
  // hushed, so it always starts off and is intentionally not persisted.
  uiEffectsEnabled: load<boolean>(UI_EFFECTS_KEY, true),
  signalPathDimEnabled: load<boolean>(SIGNAL_PATH_DIM_KEY, false),
  preview3d: false,
  previewOutputId: '',
  previewStyle: loadPreviewStyle(),
  spectrumVisualizerMode: loadSpectrumVisualizerMode(),
  testSignal: load<boolean>(TEST_SIGNAL_KEY, false),
  fps: 0,
  memoryMb: null,
  sparkPort: null,
  draggingNodeType: null,
  connectionDrag: null,
  viewCenter: { x: 300, y: 250 },
  hardwarePaneTab: (load<string>(HARDWARE_TAB_KEY, 'hardware') === 'upload' ? 'upload' : 'hardware') as HardwarePaneTab,
  hardwareShelfTarget: null,
  activeBoardId: ROOT_BOARD_NODE_ID,
  hardwareBoardMenuRequested: false,
  hardwareInspectorNodeId: null,
  controllerHintDismissed: false,
  fitViewRequest: { nonce: 0 },
  locatedEdgeIds: [],
  nodeFlash: { nodeId: null, nonce: 0 },
  webRemoteShownUnwired: {},
  theme: loadTheme(),
  reducedMotion: load<boolean>(MOTION_KEY, false),
  highContrast: load<boolean>(CONTRAST_KEY, false),
  helpOpen: false,
  helpTab: 'quickstart',
  helpNodeReference: {
    search: '',
    expandedCategory: 'input',
    selectedType: '',
  },
  recoverOpen: false,
  templatesOpen: false,
  showcaseOpen: false,
  ratingsOpen: false,
  projectsOpen: false,
  newProjectPrompt: { open: false, projectName: '', actionLabel: 'creating a new project', destinationLabel: 'a new blank project' },
  lastStartChoice: load<StartChoice>(START_CHOICE_KEY, null),
  appDialog: null,

  setUpdateReady: () => set({ updateReady: true }),

  setStatus: (text, level = 'info') => {
    if (statusTimer) clearTimeout(statusTimer)
    set({ statusText: text, statusLevel: level })
    // Every transient level clears itself. An error gets four times as long:
    // it is the one message that has to be read, some run to two sentences,
    // and five seconds was gone before a glance down from the board. The
    // status bar lets it be dismissed sooner.
    if (level !== 'idle') {
      const lifetime = level === 'error' ? ERROR_STATUS_MS : STATUS_MS
      statusTimer = setTimeout(() => set({ statusText: 'Ready', statusLevel: 'idle' }), lifetime)
    }
  },

  // Hardware and Upload share one pane, so choosing either has to tell it
  // which half to show.
  /*
   * Picking a workspace leaves the display editor.
   *
   * The editor is a sub-view of Graph, not a fifth workspace, so it rendered
   * whenever `designWorkspaceView` said `display` — and nothing cleared that.
   * Clicking **Graph** while editing a screen therefore changed nothing at
   * all: same view, no feedback, and the user reasonably believed they were
   * back on the canvas. Everything scoped to the canvas then went to the
   * wrong place, undo most visibly, because history follows the *editor* while
   * it is open (see `enterDisplayHistoryScope`). A tab means show me that
   * workspace.
   */
  setWorkspaceMode: (workspaceMode) => set((state) => ({
    ...activateWorkspace(state, workspaceMode),
    ...(workspaceMode === 'hardware' || workspaceMode === 'upload'
      ? { hardwarePaneTab: workspaceMode }
      : {}),
    ...leavingDisplayEditor(state),
  })),
  showGraphWithPreview: () => set((state) => ({
    ...activateWorkspace(state, 'graph', { previewPanelOpen: true }),
    ...leavingDisplayEditor(state),
  })),
  hardwareShelfCategory: load<string | null>(HARDWARE_SHELF_CATEGORY_KEY, BLANK_BENCH_SHELF_CATEGORY),
  setHardwareShelfCategory: (hardwareShelfCategory) => {
    save(HARDWARE_SHELF_CATEGORY_KEY, hardwareShelfCategory)
    set({ hardwareShelfCategory })
  },
  openHardwareShelf: (hardwareShelfTarget) => set((state) => ({
    ...activateWorkspace(state, 'hardware', { sidebarOpen: true }),
    hardwarePaneTab: 'hardware',
    hardwareShelfTarget,
    ...leavingDisplayEditor(state),
  })),
  clearHardwareShelfTarget: () => set({ hardwareShelfTarget: null }),
  openHardwareBoardMenu: () => set((state) => ({
    ...activateWorkspace(state, 'hardware', {}),
    hardwarePaneTab: 'hardware',
    hardwareBoardMenuRequested: true,
    ...leavingDisplayEditor(state),
  })),
  clearHardwareBoardMenuRequest: () => set({ hardwareBoardMenuRequested: false }),
  dismissControllerHint: () => set({ controllerHintDismissed: true }),
  restoreControllerHint: () => set({ controllerHintDismissed: false }),
  // These set `workspaceMode` directly rather than through
  // `setWorkspaceMode`, so they each have to leave the editor too.
  closeBuildDiagram: () => set((s) => ({ ...activateWorkspace(s, 'graph'), ...leavingDisplayEditor(s) })),
  openDisplayWorkspace: (displayId) => set((state) => ({
    ...activateWorkspace(state, 'graph'),
    designWorkspaceView: { kind: 'display', displayId },
    fitViewRequest: { nonce: state.fitViewRequest.nonce + 1 },
  })),
  closeDisplayWorkspace: () => set((state) => ({
    designWorkspaceView: { kind: 'graph' },
    fitViewRequest: { nonce: state.fitViewRequest.nonce + 1 },
  })),
  openLiveTouchScreen: (displayId) => set((state) => ({
    ...activateWorkspace(state, 'graph'),
    liveTouchScreenDisplayId: displayId,
    ...leavingDisplayEditor(state),
  })),
  closeLiveTouchScreen: () => set({ liveTouchScreenDisplayId: null }),
  toggleSidebar: () => set((s) => updateActiveWorkspaceLayout(s, { sidebarOpen: !s.sidebarOpen })),
  togglePreviewPanel: () => set((s) => updateActiveWorkspaceLayout(s, { previewPanelOpen: !s.previewPanelOpen })),
  setSidebarWidth: (px) => {
    const width = clampPanelWidth(px, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH)
    save(SIDEBAR_WIDTH_KEY, width)
    save(LAYOUT_PRESET_KEY, 'custom')
    set((state) => updateActiveWorkspaceLayout(state, { sidebarWidth: width, layoutPreset: 'custom' }))
  },
  setPreviewWidth: (px) => {
    const width = clampPanelWidth(px, MIN_PREVIEW_WIDTH, MAX_PREVIEW_WIDTH)
    save(PREVIEW_WIDTH_KEY, width)
    save(LAYOUT_PRESET_KEY, 'custom')
    set((state) => updateActiveWorkspaceLayout(state, { previewWidth: width, layoutPreset: 'custom' }))
  },
  setHardwarePaneRatio: (ratio) => {
    const next = clampHardwarePaneRatio(ratio)
    save(HARDWARE_RATIO_KEY, next)
    set({ hardwarePaneRatio: next })
  },
  applyLayoutPreset: (preset) => {
    const config = LAYOUT_PRESETS[preset]
    save(SIDEBAR_WIDTH_KEY, config.sidebarWidth)
    save(PREVIEW_WIDTH_KEY, config.previewWidth)
    save(LAYOUT_PRESET_KEY, preset)
    set((state) => updateActiveWorkspaceLayout(state, {
      sidebarWidth: config.sidebarWidth,
      previewWidth: config.previewWidth,
      sidebarOpen: config.sidebarOpen,
      previewPanelOpen: config.previewPanelOpen,
      layoutPreset: preset,
    }))
  },
  toggleGraphHealth: () => {
    const next = !get().graphHealthOpen
    save(GRAPH_HEALTH_KEY, next)
    set({ graphHealthOpen: next })
  },
  toggleEvaluation: () => set((s) => ({ evaluationRunning: !s.evaluationRunning })),
  setStageMode: (stageMode) => set({ stageMode, stageFullscreenVisited: false }),
  setStageFullscreenStatus: (stageFullscreenStatus) => set((s) => ({
    stageFullscreenStatus,
    stageFullscreenVisited: s.stageFullscreenVisited || stageFullscreenStatus === 'active',
  })),
  setStageWakeLockStatus: (stageWakeLockStatus) => set({ stageWakeLockStatus }),
  setStageIdle: (stageIdle) => set({ stageIdle }),
  setHardwarePaneTab: (hardwarePaneTab) => {
    save(HARDWARE_TAB_KEY, hardwarePaneTab)
    set((state) => ({ ...activateWorkspace(state, hardwarePaneTab), hardwarePaneTab, ...leavingDisplayEditor(state) }))
  },
  setHardwareInspectorNodeId: (hardwareInspectorNodeId) => set({ hardwareInspectorNodeId }),
  setActiveBoardId: (activeBoardId) => set((state) => (state.activeBoardId === activeBoardId ? state : { activeBoardId })),
  toggleUiEffects: () => {
    const next = !get().uiEffectsEnabled
    save(UI_EFFECTS_KEY, next)
    set({ uiEffectsEnabled: next })
  },
  toggleSignalPathDim: () => {
    const next = !get().signalPathDimEnabled
    save(SIGNAL_PATH_DIM_KEY, next)
    set({ signalPathDimEnabled: next })
  },
  togglePreview3d: () => set((s) => ({ preview3d: !s.preview3d })),
  setPreviewOutputId: (previewOutputId) => set({ previewOutputId }),
  toggleTestSignal: () => {
    const next = !get().testSignal
    save(TEST_SIGNAL_KEY, next)
    set({ testSignal: next })
  },
  setPreviewStyle: (style) => {
    save(PREVIEW_STYLE_KEY, style)
    set({ previewStyle: style })
  },
  cyclePreviewStyle: () => {
    const next = nextPreviewStyle(get().previewStyle)
    save(PREVIEW_STYLE_KEY, next)
    set({ previewStyle: next })
  },
  setSpectrumVisualizerMode: (spectrumVisualizerMode) => {
    save(SPECTRUM_VISUALIZER_KEY, spectrumVisualizerMode)
    set({ spectrumVisualizerMode })
  },
  setFps: (fps) => set({ fps }),
  setMemoryMb: (memoryMb) => set({ memoryMb }),
  setSparkPort: (port) => set({ sparkPort: port }),
  setDraggingNodeType: (draggingNodeType) => set({ draggingNodeType }),
  setConnectionDrag: (connectionDrag) => set({ connectionDrag }),
  setViewCenter: (center) => set({ viewCenter: center }),
  requestFitView: (nodeIds) => set((state) => ({
    fitViewRequest: { nonce: state.fitViewRequest.nonce + 1, nodeIds },
  })),
  revealGraphNodes: (nodeIds) => {
    set((state) => ({
      ...activateWorkspace(state, 'graph'),
      ...leavingDisplayEditor(state),
      fitViewRequest: { nonce: state.fitViewRequest.nonce + 1, nodeIds },
    }))
    // Ask a second time once the frame has settled. The canvas may only be
    // mounting on this render (it was another workspace a moment ago), and
    // React Flow measures its nodes a frame after that — a fit computed from
    // unmeasured nodes frames a set of points and zooms to the limit. The
    // same beat covers `focusNode` crossing into another graph, which swaps
    // the canvas's nodes in a microtask of its own. When nothing has changed
    // this re-fits to the viewport already showing, which is invisible.
    if (typeof requestAnimationFrame !== 'function') return
    requestAnimationFrame(() => requestAnimationFrame(() => {
      get().requestFitView(nodeIds)
    }))
  },
  revealGraphEdges: (edgeIds, nodeIds) => {
    set({ locatedEdgeIds: edgeIds })
    get().revealGraphNodes(nodeIds)
  },
  clearLocatedEdges: () => {
    if (get().locatedEdgeIds.length > 0) set({ locatedEdgeIds: [] })
  },
  flashNode: (nodeId) => {
    // Clears itself, the way setStatus does — otherwise a node that unmounts
    // and comes back (scrolled out of view and in again) would read a nonce
    // still sitting in the store and pulse a second time, long after the
    // click that meant it. Staying *on top* is handled by selection, not by
    // this; see the node zIndex in NodeGraphCanvas.
    if (flashTimer !== null) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => {
      flashTimer = null
      useUiStore.setState({ nodeFlash: { nodeId: null, nonce: 0 } })
    }, NODE_FLASH_MS)
    set((state) => ({ nodeFlash: { nodeId, nonce: state.nodeFlash.nonce + 1 } }))
  },

  setWebRemoteUnwiredShown: (nodeId, shown) => set((state) => {
    const next = { ...state.webRemoteShownUnwired }
    if (shown) next[nodeId] = true
    else delete next[nodeId]
    return { webRemoteShownUnwired: next }
  }),

  setTheme: (theme) => {
    save(THEME_KEY, theme)
    set({ theme })
  },

  toggleReducedMotion: () => {
    const next = !get().reducedMotion
    save(MOTION_KEY, next)
    set({ reducedMotion: next })
  },

  toggleHighContrast: () => {
    const next = !get().highContrast
    save(CONTRAST_KEY, next)
    set({ highContrast: next })
  },

  setHelpTab: (helpTab) => set({ helpTab }),
  setHelpNodeReference: (state) => set((current) => ({
    helpNodeReference: { ...current.helpNodeReference, ...state },
  })),
  openHelp: () => set({ helpOpen: true }),
  closeHelp: () => set({ helpOpen: false }),
  openRecover: () => set({ recoverOpen: true }),
  closeRecover: () => set({ recoverOpen: false }),
  openTemplates: () => set({ templatesOpen: true }),
  closeTemplates: () => set({ templatesOpen: false }),
  openShowcase: () => set({ showcaseOpen: true }),
  closeShowcase: () => set({ showcaseOpen: false }),
  openRatings: () => set({ ratingsOpen: true }),
  closeRatings: () => set({ ratingsOpen: false }),
  openProjects: () => set({ projectsOpen: true }),
  closeProjects: () => set({ projectsOpen: false }),
  setLastStartChoice: (lastStartChoice) => {
    save(START_CHOICE_KEY, lastStartChoice)
    set({ lastStartChoice })
  },
  requestAlert: ({ confirmLabel = 'OK', tone = 'default', ...options }) => {
    appDialogResolver?.(undefined)
    appDialogResolver = null
    set({
      appDialog: { kind: 'alert', nonce: ++appDialogNonce, confirmLabel, tone, ...options },
    })
    return new Promise<void>((resolve) => {
      appDialogResolver = () => resolve()
    })
  },
  requestConfirm: ({ confirmLabel = 'Continue', cancelLabel = 'Cancel', tone = 'default', ...options }) => {
    appDialogResolver?.(false)
    appDialogResolver = null
    set({
      appDialog: { kind: 'confirm', nonce: ++appDialogNonce, confirmLabel, cancelLabel, tone, ...options },
    })
    return new Promise<boolean>((resolve) => {
      appDialogResolver = (value) => resolve(Boolean(value))
    })
  },
  requestPrompt: ({
    confirmLabel = 'Save',
    cancelLabel = 'Cancel',
    tone = 'default',
    initialValue = '',
    readOnly = false,
    selectText = false,
    monospace = false,
    ...options
  }) => {
    appDialogResolver?.(null)
    appDialogResolver = null
    set({
      appDialog: {
        kind: 'prompt',
        nonce: ++appDialogNonce,
        confirmLabel,
        cancelLabel,
        tone,
        initialValue,
        readOnly,
        selectText,
        monospace,
        ...options,
      },
    })
    return new Promise<string | null>((resolve) => {
      appDialogResolver = (value) => resolve(typeof value === 'string' ? value : null)
    })
  },
  resolveAppDialog: (value) => {
    set({ appDialog: null })
    const resolver = appDialogResolver
    appDialogResolver = null
    resolver?.(value)
  },
  requestNewProjectDecision: (projectName, actionLabel = 'creating a new project', destinationLabel = 'a new blank project') => {
    if (newProjectDecisionResolver) {
      newProjectDecisionResolver('cancel')
      newProjectDecisionResolver = null
    }
    set({ newProjectPrompt: { open: true, projectName, actionLabel, destinationLabel } })
    return new Promise<NewProjectDecision>((resolve) => {
      newProjectDecisionResolver = resolve
    })
  },
  resolveNewProjectDecision: (decision) => {
    set({ newProjectPrompt: { open: false, projectName: '', actionLabel: 'creating a new project', destinationLabel: 'a new blank project' } })
    const resolver = newProjectDecisionResolver
    newProjectDecisionResolver = null
    resolver?.(decision)
  },
}))

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { useUiStore?: typeof useUiStore }).useUiStore = useUiStore
}
