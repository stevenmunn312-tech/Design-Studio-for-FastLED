// The screen someone asked for, carried across a reload the app made itself.
//
// After an update the old page's lazy chunks are gone, so the first screen
// opened that had not been loaded yet cannot load: src/main.tsx reloads onto
// the new build. The project comes back, saved on the way out, but the click
// was lost: Help, the Build Diagram or a board popup did not open, and the
// app seemed to have blinked for nothing. The stores still say what was asked
// for when the reload is decided, so that is written down here and opened
// again once the project is back.
//
// Only what a store can name on its own is carried: a flag, a workspace, a
// node id. A dialog that holds callbacks or a half-filled form is not.

import { usePerformanceDeckSession } from './player/performanceDeckSessionStore'
import { useUiStore, type WorkspaceMode } from './uiStore'
import { useUploadStore } from './upload/uploadStore'

const KEY = 'design-studio-for-fastled.reopen-after-reload'

/** How long a note is good for: a reload, not a later visit in the same tab. */
export const REOPEN_WINDOW_MS = 60_000

const WORKSPACES: readonly WorkspaceMode[] = ['hardware', 'build', 'graph', 'upload']

interface OpenScreens {
  at: number
  workspace?: WorkspaceMode
  /** The custom display whose editor was open: a sub-view of Graph. */
  display?: string
  /** The screen design the live touch overlay was opened on. */
  liveTouch?: string
  help?: true
  recover?: true
  templates?: true
  projects?: true
  ratings?: true
  deck?: true
  boardPopup?: true
  cliPopup?: true
  pinout?: string
  setupWizard?: true
  deployPopup?: true
  outputNodeId?: string
}

/**
 * Whether a build or an upload is running. A reload then would cut the page
 * off from it mid-compile or mid-flash, so the app does not reload itself
 * until it has finished.
 */
export function uploadUnderWay(): boolean {
  const { phase } = useUploadStore.getState().status
  return phase === 'compiling' || phase === 'uploading' || phase === 'working'
}

type NoteStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function sessionNotes(): NoteStore | undefined {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
}

/** Writes down the screens that are open, just before the app reloads itself. */
export function rememberOpenScreens(now = Date.now(), notes = sessionNotes()): void {
  if (!notes) return
  const ui = useUiStore.getState()
  const upload = useUploadStore.getState()
  const open: OpenScreens = { at: now }
  if (ui.workspaceMode !== 'graph') open.workspace = ui.workspaceMode
  if (ui.designWorkspaceView.kind === 'display') open.display = ui.designWorkspaceView.displayId
  if (ui.liveTouchScreenDisplayId) open.liveTouch = ui.liveTouchScreenDisplayId
  if (ui.helpOpen) open.help = true
  if (ui.recoverOpen) open.recover = true
  if (ui.templatesOpen) open.templates = true
  if (ui.projectsOpen) open.projects = true
  if (ui.ratingsOpen) open.ratings = true
  if (usePerformanceDeckSession.getState().deckOpen) open.deck = true
  if (upload.boardPopupOpen) open.boardPopup = true
  if (upload.cliPopupOpen) open.cliPopup = true
  if (upload.pinoutProfileId) open.pinout = upload.pinoutProfileId
  if (upload.setupWizardOpen) open.setupWizard = true
  if (upload.deployPopupOpen) open.deployPopup = true
  if ((open.setupWizard || open.deployPopup) && upload.activeOutputNodeId) open.outputNodeId = upload.activeOutputNodeId
  try {
    // Nothing open is still written: it replaces a note from an earlier reload.
    notes.setItem(KEY, JSON.stringify(open))
  } catch {
    // A full or blocked store only costs the reopening.
  }
}

function readNote(now: number, notes: NoteStore): OpenScreens | null {
  let raw: string | null
  try {
    raw = notes.getItem(KEY)
    notes.removeItem(KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const note: unknown = JSON.parse(raw)
    if (typeof note !== 'object' || note === null) return null
    const at = (note as { at?: unknown }).at
    if (typeof at !== 'number' || now - at < 0 || now - at > REOPEN_WINDOW_MS) return null
    return note as OpenScreens
  } catch {
    return null
  }
}

/**
 * Opens what `rememberOpenScreens` wrote down, once, after the project has
 * loaded: a popup for an LED output needs its node on the canvas, and the
 * display editor its design. The note is read through the app's own storage,
 * so every value is checked before use.
 */
export function reopenRememberedScreens(
  project: { hasNode: (nodeId: string) => boolean; hasDisplay: (displayId: string) => boolean },
  now = Date.now(),
  notes = sessionNotes(),
): void {
  if (!notes) return
  const open = readNote(now, notes)
  if (!open) return
  const ui = useUiStore.getState()
  const upload = useUploadStore.getState()
  // First: opening the overlay lands on the Graph tab and leaves the editor,
  // and it stays open, unseen, behind whichever of those is chosen next.
  if (typeof open.liveTouch === 'string' && project.hasDisplay(open.liveTouch)) ui.openLiveTouchScreen(open.liveTouch)
  if (open.workspace && WORKSPACES.includes(open.workspace)) ui.setWorkspaceMode(open.workspace)
  // After the workspace: choosing one leaves the editor. Without its design
  // the editor would open on nothing.
  if (typeof open.display === 'string' && project.hasDisplay(open.display)) ui.openDisplayWorkspace(open.display)
  if (open.help === true) ui.openHelp()
  if (open.recover === true) ui.openRecover()
  if (open.templates === true) ui.openTemplates()
  if (open.projects === true) ui.openProjects()
  if (open.ratings === true) ui.openRatings()
  if (open.deck === true) usePerformanceDeckSession.getState().setDeckOpen(true)
  if (open.cliPopup === true) upload.openCliPopup()
  else if (open.boardPopup === true) upload.openBoardPopup()
  if (typeof open.pinout === 'string' && open.pinout) upload.openPinout(open.pinout)
  const nodeId = typeof open.outputNodeId === 'string' && project.hasNode(open.outputNodeId) ? open.outputNodeId : undefined
  // Without its node the popup would open on some other output, or on none.
  if (open.outputNodeId === undefined || nodeId) {
    if (open.setupWizard === true) upload.openSetupWizard(nodeId)
    if (open.deployPopup === true) upload.openDeployPopup(nodeId)
  }
}
