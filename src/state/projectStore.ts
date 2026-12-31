import { create } from 'zustand'
import { listProjects, saveProjectToDisk, deleteProjectFromDisk } from '../utils/backendClient'
import { buildToolsOfflineHint } from '../utils/buildTools'
import type { PersistedWorkspace } from './workspacePersistence'
import { blankWorkspace, cloneWorkspace, ownedWorkspace } from './workspacePersistence'
import { useUiStore } from './uiStore'
import { withoutRetiredProperties } from './runtimeFields'
import { readableSaves } from './saveFormat'
import { dropOldestSnapshot, holdSnapshotsInDb, planSnapshotDb } from './snapshotHistory'
import { openProjectDb, readProjectDb, writeProjectDb } from './browserProjectDb'
import { sanitizeProject } from '../utils/projectFileIO'
import { EMBEDDED } from '../utils/embedMode'
import {
  normalizeProjectUploadTargets,
  normalizeUploadTarget,
  sameUploadTarget,
  type ProjectUploadTarget,
  type ProjectUploadTargets,
} from './uploadTargets'

export type { ProjectUploadTarget, ProjectUploadTargets } from './uploadTargets'

export interface SavedProject {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  workspace: PersistedWorkspace
  /** One target per Board node id; see docs/design/multi-board.md. */
  uploadTargets?: ProjectUploadTargets
  /**
   * Browser-only bookkeeping, never written to disk: the `updatedAt` of the
   * disk version this copy descends from, stamped when a copy is taken from
   * disk and when the helper acknowledges a save. A copy that is newer than
   * the disk file but descends from an *older* disk version was edited from a
   * stale base (another tab saved since, or the browser copy fell behind
   * because storage was full while the helper was offline), and must not
   * replace the file: see `reconcileProjectsFromDisk`.
   */
  diskBase?: number
  /**
   * Browser-only: `diskBase` was taken from a file opened by hand, and the
   * Projects folder has not been seen since. It may hold another version of
   * this project, so it is read before this one is saved there.
   */
  unseenFile?: true
  /**
   * Opened from a start choice (a starter or a help example) and never saved
   * by the person. Autosave still writes it, so a reload keeps it, but leaving
   * it with Continue without saving discards it instead of leaving a "Juggle
   * 2", "Juggle 3"… behind every time a starter is tried.
   */
  draft?: true
  /** The save format the file was written in; stamped on every write. See
   *  saveFormat.ts. */
  formatVersion?: number
}

interface PersistedState {
  currentProjectId: string
  projects: SavedProject[]
  recentProjectIds: string[]
}

interface PersistedCurrentWorkspace {
  projectId: string
  name?: string
  createdAt?: number
  updatedAt: number
  workspace: PersistedWorkspace
  uploadTargets?: ProjectUploadTargets
  diskBase?: number
  unseenFile?: true
  draft?: true
}

interface ProjectState {
  projects: SavedProject[]
  currentProjectId: string
  recentProjectIds: string[]
  createProject: (
    name: string,
    workspace?: PersistedWorkspace,
    options?: {
      uploadTargets?: ProjectUploadTargets
      /** Open it as a draft: see `SavedProject.draft`. */
      draft?: boolean
      /** A draft the new project takes the place of: removed, and its name freed. */
      replaces?: string
    },
  ) => SavedProject
  upsertProject: (project: SavedProject, options?: { makeCurrent?: boolean }) => SavedProject
  /**
   * Add a project opened from a file and make it current. A file whose id
   * this browser already holds opens as a copy beside it, never over it.
   */
  addOpenedProject: (project: SavedProject) => SavedProject
  renameProject: (id: string, name: string, options?: { draft?: boolean }) => void
  deleteProject: (id: string) => SavedProject | null
  /** Delete a project left with Continue without saving, if it is a draft. */
  discardDraft: (id: string) => void
  switchProject: (id: string) => SavedProject | null
  /** `userSave` is the person saving (Save, Save and continue), which keeps a
   *  draft; autosave and the save before a switch leave it a draft. */
  /** Save the canvas into the open project. False when nothing could be saved
   *  yet, because startup is still reading that project. */
  saveCurrentWorkspace: (workspace: PersistedWorkspace, options?: { userSave?: boolean }) => boolean
  /** Record the board and port one Board node (`boardId`) uploads to. The
   *  primary's is keyed by `PRIMARY_UPLOAD_TARGET_KEY` whatever its node id. */
  setProjectUploadTarget: (boardId: string, uploadTarget: ProjectUploadTarget, id?: string) => void
  /** Resolves to the names of browser copies kept beside a newer disk save.
   *  `startup` is the refresh before any project is on the canvas: only then
   *  may it choose which project is open. */
  refreshFromDisk: (options?: { startup?: boolean }) => Promise<string[]>
}

const KEY = 'design-studio-for-fastled.projects.v1'
const CURRENT_PROJECT_KEY = 'design-studio-for-fastled.current-project.v1'
const CURRENT_WORKSPACE_KEY = 'design-studio-for-fastled.current-workspace.v1'
const SYNC_KEY = 'design-studio-for-fastled.projects-sync.v1'
const TAB_CHANNEL = 'design-studio-for-fastled.projects'
const LEGACY_AUTOSAVE_KEY = 'design-studio-for-fastled-graph'
const DISK_SYNC = !import.meta.env.VITEST
const RECENT_PROJECT_LIMIT = 6
const SENT_VERSION_LIMIT = 20

// ── Helper sync journal ──────────────────────────────────────────────────────
// Mirrors the pattern library's journal (patternLibrary.ts). Disk is
// authoritative for projects the helper has confirmed it wrote, but a write it
// never acknowledged must not be mistaken for "the user deleted this file" —
// otherwise a browser-only session (helper never installed, every
// `saveProjectToDisk` silently failing) loses every project the first time the
// helper does come online and reports an empty folder.
interface ProjectSyncJournal {
  pendingUpserts: string[]
  pendingDeletes: string[]
  /**
   * The `updatedAt` of each save sent and not yet acknowledged, per project.
   * A reload between the helper writing a save and the tab hearing back finds
   * the file at one of these versions: this browser wrote it, so it is a base
   * the browser copy descends from, not another writer's save.
   */
  sent?: Record<string, number[]>
}

function loadSyncJournal(): ProjectSyncJournal {
  try {
    const raw = localStorage.getItem(SYNC_KEY)
    const parsed = raw ? JSON.parse(raw) as Partial<ProjectSyncJournal> : {}
    const ids = (value: unknown) => Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === 'string' && !!id))]
      : []
    const sent: Record<string, number[]> = {}
    if (parsed.sent && typeof parsed.sent === 'object') {
      for (const [id, versions] of Object.entries(parsed.sent)) {
        const valid = Array.isArray(versions)
          ? versions.filter((version): version is number => typeof version === 'number' && Number.isFinite(version))
          : []
        if (valid.length > 0) sent[id] = valid
      }
    }
    return {
      pendingUpserts: ids(parsed.pendingUpserts),
      pendingDeletes: ids(parsed.pendingDeletes),
      ...(Object.keys(sent).length > 0 ? { sent } : {}),
    }
  } catch {
    return { pendingUpserts: [], pendingDeletes: [] }
  }
}

function withSent(journal: ProjectSyncJournal, id: string, versions: number[]): ProjectSyncJournal {
  const sent = { ...journal.sent }
  if (versions.length > 0) sent[id] = versions
  else delete sent[id]
  const next: ProjectSyncJournal = { pendingUpserts: journal.pendingUpserts, pendingDeletes: journal.pendingDeletes }
  if (Object.keys(sent).length > 0) next.sent = sent
  return next
}

function persistSyncJournal(journal: ProjectSyncJournal) {
  try {
    if (journal.pendingUpserts.length === 0 && journal.pendingDeletes.length === 0 && !journal.sent) {
      localStorage.removeItem(SYNC_KEY)
    } else {
      localStorage.setItem(SYNC_KEY, JSON.stringify(journal))
    }
  } catch {
    // The in-memory project list still works when storage is unavailable.
  }
}

function updateSyncJournal(update: (journal: ProjectSyncJournal) => ProjectSyncJournal) {
  persistSyncJournal(update(loadSyncJournal()))
}

function markPendingUpsert(id: string, sentVersion?: number) {
  updateSyncJournal((journal) => {
    const next = {
      ...journal,
      pendingUpserts: [...new Set([...journal.pendingUpserts, id])],
      pendingDeletes: journal.pendingDeletes.filter((entry) => entry !== id),
    }
    if (sentVersion === undefined) return next
    // Bounded: with the helper offline every autosave is sent and none lands.
    const versions = [...new Set([...(journal.sent?.[id] ?? []), sentVersion])].slice(-SENT_VERSION_LIMIT)
    return withSent(next, id, versions)
  })
}

function clearPendingUpsert(id: string) {
  updateSyncJournal((journal) => ({
    ...journal,
    pendingUpserts: journal.pendingUpserts.filter((entry) => entry !== id),
  }))
}

/**
 * The helper wrote `version`: it and every earlier save of this tab are
 * settled. The project stays journalled while a later save is still out.
 */
function acknowledgeSave(id: string, version: number) {
  updateSyncJournal((journal) => {
    const later = (journal.sent?.[id] ?? []).filter((entry) => entry > version)
    const next = withSent(journal, id, later)
    return later.length > 0
      ? next
      : { ...next, pendingUpserts: next.pendingUpserts.filter((entry) => entry !== id) }
  })
}

function markPendingDelete(id: string) {
  updateSyncJournal((journal) => withSent({
    ...journal,
    pendingUpserts: journal.pendingUpserts.filter((entry) => entry !== id),
    pendingDeletes: [...new Set([...journal.pendingDeletes, id])],
  }, id, []))
}

function clearPendingDelete(id: string) {
  updateSyncJournal((journal) => ({
    ...journal,
    pendingDeletes: journal.pendingDeletes.filter((entry) => entry !== id),
  }))
}

/** The project as its file holds it: `diskBase` is this browser's bookkeeping. */
function forDisk(project: SavedProject): SavedProject {
  const file = { ...project }
  delete file.diskBase
  delete file.unseenFile
  return file
}

/**
 * True when `local` is newer than the disk file but cannot show it descends
 * from that file: its base is older, or it has none. Saving it would throw
 * away a save made elsewhere. A copy with no base is one localStorage could
 * not hold the stamp for (storage full), so its clock proves nothing; that is
 * how an old 17 KB copy replaced the 1.7 MB Music Player 3 on 2026-10-30.
 */
export function editedFromStaleBase(local: SavedProject, disk: SavedProject): boolean {
  return local.updatedAt > disk.updatedAt
    && (typeof local.diskBase !== 'number' || local.diskBase < disk.updatedAt)
}

/**
 * The newest version of each project this tab has sent. Autosaves overlap, so
 * the second can leave before the first is acknowledged: its base is the first
 * one, which this tab wrote, not something another writer put there.
 */
const sentByThisTab = new Map<string, number>()

/**
 * Projects whose file holds a save made elsewhere that this tab's copy does
 * not descend from. A refused save is never a base: counting it as one let the
 * next autosave through, over the save the refusal had just protected.
 */
const forkedOnDisk = new Set<string>()

/**
 * The open project as this canvas holds it, kept once another tab's save of it
 * takes its place in the list. The list then shows that tab's work and the
 * canvas does not, so a save compares the canvas with this, and an edit here
 * goes into a copy instead of over the other tab's save.
 */
let canvasBehind: { projectId: string; workspace: PersistedWorkspace } | null = null

/** What the canvas would hold if nothing had been edited since its last save. */
function canvasBaseline(open: SavedProject): PersistedWorkspace {
  return canvasBehind?.projectId === open.id ? canvasBehind.workspace : open.workspace
}

/**
 * True while startup is still reading the saved project. The graph store then
 * holds its empty default, and saving that would replace the real project.
 */
let workspaceSavesHeld = false

export function holdWorkspaceSaves(held: boolean): void {
  workspaceSavesHeld = held
}

/** The time to stamp on a save: never before the save it follows, whatever the
 *  PC's clock did since. The helper and the next load both keep the newest. */
function nextSaveTime(previous: SavedProject): number {
  return Math.max(Date.now(), previous.updatedAt + 1)
}

/** The disk version a save descends from, or undefined when unknown. */
function saveBase(project: SavedProject): number | undefined {
  if (forkedOnDisk.has(project.id)) return project.diskBase
  const sent = sentByThisTab.get(project.id)
  if (project.diskBase === undefined) return sent
  return sent === undefined ? project.diskBase : Math.max(project.diskBase, sent)
}

/** One folder read per hand-opened project at a time; its saves queue behind it. */
const folderReads = new Map<string, Promise<SavedProject | null>>()

/**
 * Whether the folder's listing holds a version of `project` other than the one
 * it was opened from, which a save must not replace.
 */
function folderDiffers(project: SavedProject, files: unknown[], unreadable: { id?: string }[]): boolean {
  return unreadable.some((entry) => entry.id === project.id)
    || (files as (Partial<SavedProject> | null)[]).some((file) => file?.id === project.id && file.updatedAt !== project.diskBase)
}

/** The open file's claim on the folder, settled by what the folder holds. */
function settleUnseen(project: SavedProject, differs: boolean): SavedProject {
  const settled = { ...project }
  delete settled.unseenFile
  if (differs) delete settled.diskBase
  return settled
}

/**
 * Read the folder for a project opened by hand. Null when it cannot be listed:
 * nothing is then saved there, and the save stays journalled.
 */
function readFolderFor(id: string): Promise<SavedProject | null> {
  let read = folderReads.get(id)
  if (!read) {
    read = listProjects().then((listed) => {
      folderReads.delete(id)
      const project = useProjectStore.getState().projects.find((entry) => entry.id === id)
      if (!listed || !project) return null
      const differs = !!project.unseenFile && folderDiffers(project, listed.projects, listed.unreadable)
      // Saved with no base from here on, so the helper keeps refusing it and
      // the next load keeps both.
      if (differs) forkedOnDisk.add(id)
      const settled = settleUnseen(project, differs)
      useProjectStore.setState((state) => ({
        projects: state.projects.map((entry) => entry.id === id ? settled : entry),
      }))
      return settled
    })
    folderReads.set(id, read)
  }
  return read
}

/** Write a project to disk, journalling it until the helper acknowledges. */
function queueProjectUpsert(project: SavedProject) {
  if (!DISK_SYNC) return
  markPendingUpsert(project.id, project.updatedAt)
  if (!project.unseenFile) {
    trackDiskSave(sendProjectSave(project))
    return
  }
  trackDiskSave(readFolderFor(project.id).then((settled) => {
    if (settled) return sendProjectSave({ ...project, diskBase: settled.diskBase })
    helperHoldsProjects = false
    if (project.id === useProjectStore.getState().currentProjectId) warnIfSavedNowhere()
  }))
}

function trackDiskSave(pending: Promise<unknown>) {
  const save: Promise<unknown> = pending.finally(() => { diskSavesInFlight.delete(save) })
  diskSavesInFlight.add(save)
}

function sendProjectSave(project: SavedProject): Promise<void> {
  const baseUpdatedAt = saveBase(project)
  sentByThisTab.set(project.id, Math.max(sentByThisTab.get(project.id) ?? -Infinity, project.updatedAt))
  return saveProjectToDisk(forDisk(project), {
    baseUpdatedAt,
    // Kept journalled: the next load's reconcile keeps both versions.
    onConflict: () => {
      forkedOnDisk.add(project.id)
      useUiStore.getState().setStatus(
        `Not saved: ${project.name} on disk is not the save this tab started from. Reload to keep both versions.`,
        'error',
      )
    },
  }).then((saved) => {
    helperHoldsProjects = saved
    if (!saved) {
      // It never landed, so later saves do not descend from it: named as their
      // base, it would let them over a save made elsewhere in the meantime.
      if (sentByThisTab.get(project.id) === project.updatedAt) sentByThisTab.delete(project.id)
      if (project.id === useProjectStore.getState().currentProjectId) warnIfSavedNowhere()
      return
    }
    forkedOnDisk.delete(project.id)
    acknowledgeSave(project.id, project.updatedAt)
    // The file now holds this version, so later edits descend from it. Kept
    // in memory; the next persist carries it to storage.
    useProjectStore.setState((state) => ({
      projects: state.projects.map((entry) => entry.id === project.id
        && (entry.diskBase ?? -Infinity) < project.updatedAt
        ? { ...entry, diskBase: project.updatedAt }
        : entry),
    }))
  })
}

/**
 * Settle the saves this browser sent that the disk listing shows landed: each
 * file at a sent version becomes the browser copy's base. Versions the file
 * has passed are dropped; any later one is still in flight.
 */
function adoptOwnSaves(disk: SavedProject[]) {
  const sent = loadSyncJournal().sent
  if (!sent) return
  const landed = new Map<string, number>()
  for (const file of disk) {
    if (sent[file.id]?.includes(file.updatedAt)) landed.set(file.id, file.updatedAt)
  }
  updateSyncJournal((journal) => {
    let next = journal
    for (const file of disk) {
      const versions = journal.sent?.[file.id]
      if (versions) next = withSent(next, file.id, versions.filter((version) => version > file.updatedAt))
    }
    return next
  })
  if (landed.size === 0) return
  useProjectStore.setState((state) => ({
    projects: state.projects.map((project) => {
      const version = landed.get(project.id)
      return version !== undefined && (project.diskBase ?? -Infinity) < version
        ? { ...project, diskBase: version }
        : project
    }),
  }))
}

/** The helper answered but left the file where it is. The delete stays
 *  journalled, so the next folder read retries it. */
function reportDeleteRefused(reason: string) {
  useUiStore.getState().setStatus(`${reason} Studio also retries the next time it reads the folder.`, 'error')
}

/** Delete a project's file, journalling it until the helper acknowledges. */
function queueProjectDelete(id: string) {
  if (!DISK_SYNC) return
  markPendingDelete(id)
  void deleteProjectFromDisk(id, reportDeleteRefused).then((deleted) => {
    if (deleted) clearPendingDelete(id)
  })
}

function trimName(name: string): string {
  return name.trim().slice(0, 80)
}

function sortProjects(projects: SavedProject[]): SavedProject[] {
  return [...projects].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
}

/**
 * Whether leaving the open project would lose anything a save would keep: the
 * graph differs from the project's last save, or the project is a draft that
 * leaving unsaved discards. Autosave has usually written every edit already,
 * and then there is nothing to ask about.
 */
export function openProjectHasUnsavedWork(workspace: PersistedWorkspace): boolean {
  const { projects, currentProjectId } = useProjectStore.getState()
  const open = projects.find((project) => project.id === currentProjectId)
  if (!open) return false
  if (open.draft) return true
  return (JSON.stringify(ownedWorkspace(workspace)) ?? 'null') !== workspaceJson(canvasBaseline(open))
}

export function uniqueProjectName(existing: SavedProject[], preferred: string): string {
  const base = trimName(preferred) || 'Untitled Project'
  const used = new Set(existing.map((project) => project.name.toLocaleLowerCase()))
  if (!used.has(base.toLocaleLowerCase())) return base
  let suffix = 2
  for (;;) {
    const candidate = `${base} ${suffix}`
    if (!used.has(candidate.toLocaleLowerCase())) return candidate
    suffix += 1
  }
}

function loadCurrentProjectHint(): string | null {
  try {
    const raw = localStorage.getItem(CURRENT_PROJECT_KEY)
    return raw ? String(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function persistCurrentProjectHint(projectId: string): void {
  try {
    localStorage.setItem(CURRENT_PROJECT_KEY, JSON.stringify(projectId))
  } catch {
    // Keep running when storage is unavailable or full.
  }
}

function loadCurrentWorkspaceSnapshot(): SavedProject | null {
  try {
    const raw = localStorage.getItem(CURRENT_WORKSPACE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedCurrentWorkspace>
    if (typeof parsed?.projectId !== 'string' || typeof parsed?.updatedAt !== 'number') return null
    const workspace = parsed.workspace
    if (!workspace || !Array.isArray(workspace.nodes) || !Array.isArray(workspace.edges)) return null
    return {
      id: parsed.projectId,
      name: typeof parsed.name === 'string' ? (trimName(parsed.name) || 'Recovered Project') : 'Recovered Project',
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : parsed.updatedAt,
      updatedAt: parsed.updatedAt,
      workspace: cloneWorkspace(workspace),
      ...normalizeProjectUploadTargets(parsed),
      ...(typeof parsed.diskBase === 'number' ? { diskBase: parsed.diskBase } : {}),
      ...(parsed.unseenFile === true ? { unseenFile: true as const } : {}),
      ...(parsed.draft === true ? { draft: true as const } : {}),
    }
  } catch {
    return null
  }
}

// A project's text for storage, kept for as long as that project object
// lives. A save replaces one project and leaves the others as they were, so
// the others are not written out as text again, and the open project's
// workspace, which two storage keys both hold, is serialised once. With a
// dozen projects an autosave used to serialise every one of them, on the
// main thread, ten seconds after each edit.
const workspaceJsonCache = new WeakMap<PersistedWorkspace, string>()
const projectJsonCache = new WeakMap<SavedProject, string>()

function workspaceJson(workspace: PersistedWorkspace): string {
  let json = workspaceJsonCache.get(workspace)
  if (json === undefined) {
    json = JSON.stringify(workspace) ?? 'null'
    workspaceJsonCache.set(workspace, json)
  }
  return json
}

/** `JSON.stringify({ ...fields, workspace })`, reusing the workspace's text. */
function jsonWithWorkspace(fields: Record<string, unknown>, workspace: PersistedWorkspace): string {
  const head = JSON.stringify(fields)
  return `${head.slice(0, -1)}${head.length > 2 ? ',' : ''}"workspace":${workspaceJson(workspace)}}`
}

function projectJson(project: SavedProject): string {
  let json = projectJsonCache.get(project)
  if (json === undefined) {
    const { workspace, ...fields } = project
    json = jsonWithWorkspace(fields, workspace)
    projectJsonCache.set(project, json)
  }
  return json
}

function persistCurrentWorkspaceSnapshot(project: SavedProject | undefined): void {
  if (!project) {
    // No current project: drop the snapshot too, so a deleted project can't
    // resurrect from it on the next load.
    try {
      localStorage.removeItem(CURRENT_WORKSPACE_KEY)
    } catch {
      // Keep running when storage is unavailable.
    }
    return
  }
  try {
    localStorage.setItem(CURRENT_WORKSPACE_KEY, jsonWithWorkspace({
      projectId: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      uploadTargets: project.uploadTargets,
      diskBase: project.diskBase,
      unseenFile: project.unseenFile,
      draft: project.draft,
    }, project.workspace))
    browserCopySaved = true
    spareCopySaved = true
  } catch {
    spareCopySaved = false
    // Keep running when storage is unavailable or full, but remember it: with
    // the helper also offline, this save landed nowhere. With IndexedDB this
    // is only the spare copy a closing tab leaves, and the save is there. The
    // copy that did not fit must not leave an older one behind: that could be
    // a project deleted since, which the next load would bring back.
    if (!projectDb) browserCopySaved = false
    else try { localStorage.removeItem(CURRENT_WORKSPACE_KEY) } catch { /* storage unavailable */ }
  }
}

/** Whether the open project's last save reached this browser's storage. */
let browserCopySaved = true
/** Whether localStorage took the open project's last save, synchronously. */
let spareCopySaved = true
/** Saves sent to the helper and not yet answered. */
const diskSavesInFlight = new Set<Promise<unknown>>()
/**
 * Whether the helper is keeping the project files: it listed them, or took
 * the last save. While it is, a browser copy too big for storage loses
 * nothing, and the desktop app's project files outgrow a WebView's storage.
 */
let helperHoldsProjects = false
let lastUnsavedWarningMs = 0

/**
 * A save that reached neither the helper nor the browser is lost when the tab
 * closes or reloads, and the next load shows an older copy (or a blank one)
 * as if it were current. Say so while the tab still holds the work.
 */
function warnIfSavedNowhere() {
  if (browserCopySaved || Date.now() - lastUnsavedWarningMs < 30_000) return
  lastUnsavedWarningMs = Date.now()
  useUiStore.getState().setStatus(
    `Not saved: this browser’s storage is full and the build tools, which also keep your projects, are not running. Keep this tab open. ${buildToolsOfflineHint()}`,
    'error',
  )
}

function makeProject(
  name: string,
  workspace: PersistedWorkspace = blankWorkspace(),
  targets?: { uploadTargets?: ProjectUploadTargets; draft?: boolean },
): SavedProject {
  const now = Date.now()
  return {
    id: `proj-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: trimName(name) || 'Untitled Project',
    createdAt: now,
    updatedAt: now,
    workspace: cloneWorkspace(workspace),
    ...normalizeProjectUploadTargets(targets),
    ...(targets?.draft ? { draft: true as const } : {}),
  }
}

function normalizeProject(project: SavedProject): SavedProject {
  return {
    id: project.id,
    name: trimName(project.name) || 'Untitled Project',
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    workspace: cloneWorkspace(project.workspace),
    ...normalizeProjectUploadTargets(project),
    ...(typeof project.diskBase === 'number' ? { diskBase: project.diskBase } : {}),
    ...(project.unseenFile ? { unseenFile: true as const } : {}),
  }
}

function sanitizeRecentProjectIds(
  recentProjectIds: readonly string[],
  validIds: Set<string>,
  currentProjectId: string | null,
): string[] {
  const recent: string[] = []
  for (const entry of recentProjectIds) {
    if (entry === currentProjectId) continue
    if (!validIds.has(entry)) continue
    if (recent.includes(entry)) continue
    recent.push(entry)
    if (recent.length >= RECENT_PROJECT_LIMIT) break
  }
  return recent
}

function normalizeRecentProjectIds(
  value: unknown,
  projects: SavedProject[],
  currentProjectId: string | null,
): string[] {
  if (!Array.isArray(value)) return []
  return sanitizeRecentProjectIds(
    value.filter((entry): entry is string => typeof entry === 'string'),
    new Set(projects.map((project) => project.id)),
    currentProjectId,
  )
}

function rememberRecentProject(
  recentProjectIds: string[],
  projectId: string,
  validIds: Set<string>,
  currentProjectId?: string,
): string[] {
  if (!projectId || !validIds.has(projectId)) {
    return sanitizeRecentProjectIds(recentProjectIds, validIds, currentProjectId ?? null)
  }
  const next = sanitizeRecentProjectIds(recentProjectIds, validIds, currentProjectId ?? null)
    .filter((entry) => entry !== projectId)
  return [projectId, ...next].slice(0, RECENT_PROJECT_LIMIT)
}

function buildState(
  projects: SavedProject[],
  currentProjectId: string,
  recentProjectIds: string[],
): PersistedState {
  const validIds = new Set(projects.map((project) => project.id))
  return {
    currentProjectId,
    projects,
    recentProjectIds: sanitizeRecentProjectIds(recentProjectIds, validIds, currentProjectId),
  }
}

/** Disk is authoritative for projects the helper has acknowledged: an entry
 *  missing from the folder is a deletion, not a reason to recreate the file
 *  from browser cache. Projects whose write the helper never acknowledged
 *  (`pendingUpserts` — the whole browser-only case, where the helper was
 *  offline for every save) are the exception: dropping those would silently
 *  destroy work that only ever existed locally. `pendingDeletes` suppresses a
 *  disk entry whose deletion request has not gone through yet, so a slow retry
 *  never resurrects a removed project. `keepIds` are projects whose absence
 *  is no deletion (the one on the canvas, a file that could not be read): the
 *  browser's copy stays in the list, and is written only when next saved. */
export function reconcileProjectsFromDisk(
  diskProjects: SavedProject[],
  stateProjects: SavedProject[],
  pendingUpserts: Iterable<string> = [],
  pendingDeletes: Iterable<string> = [],
  keepIds: Iterable<string> = [],
): { projects: SavedProject[]; projectsToSave: SavedProject[]; keptCopies: SavedProject[] } {
  const upsertIds = new Set(pendingUpserts)
  const deletedIds = new Set(pendingDeletes)
  const keptIds = new Set(keepIds)
  const merged = new Map<string, SavedProject>()
  const projectsToSave: SavedProject[] = []
  const keptCopies: SavedProject[] = []
  for (const project of diskProjects) {
    if (deletedIds.has(project.id)) continue
    // Two files of one project: a save made while the first was unreadable
    // went beside it. The newer is the project.
    if ((merged.get(project.id)?.updatedAt ?? -Infinity) > project.updatedAt) continue
    // A copy taken from disk descends from exactly this version.
    merged.set(project.id, { ...forDisk(project), diskBase: project.updatedAt })
  }
  for (const project of stateProjects) {
    if (deletedIds.has(project.id)) continue
    const existing = merged.get(project.id)
    if (!existing) {
      // Never written to disk successfully — keep it and retry the write.
      if (upsertIds.has(project.id)) {
        merged.set(project.id, project)
        projectsToSave.push(project)
      } else if (keptIds.has(project.id)) {
        merged.set(project.id, project)
      }
      continue
    }
    if (editedFromStaleBase(project, existing)) {
      // Both are someone's work. The file keeps its place; the browser's
      // version is kept beside it under its own id and name, never over it.
      const now = Date.now()
      const copy: SavedProject = {
        ...forDisk(project),
        id: `proj-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: uniqueProjectName([...merged.values(), ...keptCopies], `${project.name} (browser copy)`),
        createdAt: now,
      }
      keptCopies.push(copy)
      projectsToSave.push(copy)
      continue
    }
    if (project.updatedAt > existing.updatedAt) {
      merged.set(project.id, project)
      projectsToSave.push(project)
    }
  }
  for (const copy of keptCopies) merged.set(copy.id, copy)
  return { projects: sortProjects([...merged.values()]), projectsToSave, keptCopies }
}

/** The stored records that have a project's shape, tidied. */
function validStoredProjects(raw: unknown): SavedProject[] {
  return (Array.isArray(raw) ? raw as (SavedProject | null | undefined)[] : [])
    .filter((project): project is SavedProject =>
      !!project
      && typeof project.id === 'string'
      && typeof project.name === 'string'
      && typeof project.createdAt === 'number'
      && typeof project.updatedAt === 'number'
      && !!project.workspace
      && Array.isArray(project.workspace.nodes)
      && Array.isArray(project.workspace.edges))
    .map((project) => ({
      ...project,
      workspace: withoutRetiredProperties(project.workspace),
      name: trimName(project.name) || 'Untitled Project',
      ...normalizeProjectUploadTargets(project),
    }))
}

function normalizeState(parsed: Partial<PersistedState> | null | undefined): PersistedState {
  const currentWorkspace = loadCurrentWorkspaceSnapshot()
  const projects = validStoredProjects(parsed?.projects)
  const sorted = sortProjects(projects)
  const preferredProjectId =
    loadCurrentProjectHint()
    ?? (typeof parsed?.currentProjectId === 'string' ? parsed.currentProjectId : null)
    ?? currentWorkspace?.id
    ?? null
  const projectsWithSnapshot = currentWorkspace
    ? (() => {
        const existing = sorted.find((project) => project.id === currentWorkspace.id)
        if (!existing) return sortProjects([currentWorkspace, ...sorted])
        return sortProjects(sorted.map((project) =>
          project.id === currentWorkspace.id && currentWorkspace.updatedAt >= project.updatedAt
            ? currentWorkspace
            : project))
      })()
    : sorted
  if (projectsWithSnapshot.length === 0) {
    persistCurrentProjectHint('')
    persistCurrentWorkspaceSnapshot(undefined)
    return { currentProjectId: '', projects: [], recentProjectIds: [] }
  }
  const currentProjectId = projectsWithSnapshot.some((project) => project.id === preferredProjectId)
    ? String(preferredProjectId)
    : projectsWithSnapshot[0].id
  const recentProjectIds = normalizeRecentProjectIds(parsed?.recentProjectIds, projectsWithSnapshot, currentProjectId)
  persistCurrentProjectHint(currentProjectId)
  persistCurrentWorkspaceSnapshot(projectsWithSnapshot.find((project) => project.id === currentProjectId))
  return { currentProjectId, projects: projectsWithSnapshot, recentProjectIds }
}

function load(): PersistedState {
  try {
    // The pre-projects single-slot autosave is dead weight: it was only ever
    // read to mint an implicit "Main" project, which kept resurrecting an
    // ancient graph whenever the project blob failed to load. Projects are
    // only ever created by the user now, so drop the stale payload (and
    // reclaim its localStorage quota) permanently.
    localStorage.removeItem(LEGACY_AUTOSAVE_KEY)
  } catch {
    // Keep running when storage is unavailable.
  }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return normalizeState(undefined)
    return normalizeState(JSON.parse(raw) as Partial<PersistedState>)
  } catch {
    return normalizeState(undefined)
  }
}

/** Write the project list and the open project's copy; false when either did not fit. */
function writeProjects(state: PersistedState): boolean {
  persistCurrentProjectHint(state.currentProjectId)
  const current = state.projects.find((project) => project.id === state.currentProjectId)
  persistCurrentWorkspaceSnapshot(current)
  try {
    localStorage.setItem(KEY, `{"currentProjectId":${JSON.stringify(state.currentProjectId)},"projects":[${
      state.projects.map(projectJson).join(',')
    }],"recentProjectIds":${JSON.stringify(state.recentProjectIds)}}`)
  } catch {
    return false
  }
  return !current || browserCopySaved
}

let lastStorageFullWarningMs = 0
let snapshotsDroppedSaid = false

function persist(state: PersistedState) {
  if (projectDb) {
    // The open project also goes to localStorage, synchronously: a tab that
    // closes before the write below commits leaves its last save there, and
    // the next load takes whichever copy is newer.
    persistCurrentProjectHint(state.currentProjectId)
    persistCurrentWorkspaceSnapshot(state.projects.find((project) => project.id === state.currentProjectId))
    queueDbWrite(state)
    return
  }
  if (writeProjects(state)) return
  // Storage is full. The recovery snapshots (up to five whole workspaces) are
  // the one large thing kept there that projects can do without; they give
  // way oldest first, so Recover keeps what still fits.
  while (dropOldestSnapshot()) {
    if (writeProjects(state)) {
      saySnapshotsDropped()
      return
    }
  }
  sayBrowserCopyStale()
}

/**
 * The browser's copy could not be written. Keep the in-memory copy, and say
 * so: until 2026-12 this failed in silence. Not while the helper keeps the
 * files: then the work is on disk, and a warning every 30 s about the
 * browser's spare copy only alarms.
 */
function sayBrowserCopyStale() {
  if (helperHoldsProjects || Date.now() - lastStorageFullWarningMs < 30_000) return
  lastStorageFullWarningMs = Date.now()
  useUiStore.getState().setStatus(
    'Browser storage is full, so this browser’s copy of your projects is out of date. Keep the upload helper running, or save the project to a file, so nothing is lost.',
    'error',
  )
}

/**
 * Once a session, and not while the helper keeps the files. Snapshots fill
 * whatever room the list leaves, so near the limit every snapshot tick is
 * followed by this; on 2026-12-08 the desktop app said it every few minutes.
 */
function saySnapshotsDropped() {
  if (helperHoldsProjects || snapshotsDroppedSaid) return
  snapshotsDroppedSaid = true
  useUiStore.getState().setStatus('Browser storage is full: dropped the oldest recovery snapshots to keep saving projects.', 'info')
}

// ── IndexedDB copy ──────────────────────────────────────────────────────────
// Set by `hydrateProjectStorage`. From then on the project list lives in
// IndexedDB (browserProjectDb.ts), a record per project, and `persist` writes
// behind: the store's in-memory list is the live copy. Null, the list is the
// one localStorage string it always was.
let projectDb: IDBDatabase | null = null
/** Each project as IndexedDB holds it, by identity: a save writes the rest. */
let storedProjects = new Map<string, SavedProject>()
let storedRecentIds = ''
let dbWriteQueued: PersistedState | null = null
let dbWriting = false
/** Opened with the database: tabs tell each other when they have written. */
let tabChannel: BroadcastChannel | null = null

/** Write `state` when the write under way finishes; a newer state replaces one still waiting. */
function queueDbWrite(state: PersistedState) {
  dbWriteQueued = state
  if (!dbWriting) void drainDbWrites()
}

async function drainDbWrites() {
  dbWriting = true
  try {
    while (dbWriteQueued && projectDb) {
      const state = dbWriteQueued
      dbWriteQueued = null
      const putProjects = state.projects.filter((project) => storedProjects.get(project.id) !== project)
      const ids = new Set(state.projects.map((project) => project.id))
      const deleteProjectIds = [...storedProjects.keys()].filter((id) => !ids.has(id))
      const recentIds = JSON.stringify(state.recentProjectIds)
      if (putProjects.length === 0 && deleteProjectIds.length === 0 && recentIds === storedRecentIds) continue
      try {
        await writeProjectDb(projectDb, { putProjects, deleteProjectIds, recentProjectIds: state.recentProjectIds })
      } catch {
        // Nothing of this write applied; the next save sends it all again.
        browserCopySaved = false
        sayBrowserCopyStale()
        continue
      }
      for (const project of putProjects) storedProjects.set(project.id, project)
      for (const id of deleteProjectIds) storedProjects.delete(id)
      storedRecentIds = recentIds
      browserCopySaved = true
      tabChannel?.postMessage('projects')
    }
  } finally {
    dbWriting = false
  }
}

/** Resolves when every save queued so far is in IndexedDB (or has failed). */
export async function projectStorageSettled(): Promise<void> {
  while (dbWriting || dbWriteQueued) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Resolves when every save under way has landed or failed: IndexedDB's and the helper's. */
export async function savesSettled(): Promise<void> {
  while (dbWriting || dbWriteQueued || diskSavesInFlight.size > 0) {
    await Promise.allSettled([projectStorageSettled(), ...diskSavesInFlight])
  }
}

/**
 * True while closing the page now could lose the last save: it is not yet
 * anywhere that outlives the page. A save is safe once localStorage took it
 * (synchronously, the usual case), or IndexedDB committed it, or the helper
 * wrote the file. What is left is a project too big for localStorage whose
 * IndexedDB write and helper save are both still on their way, or one that
 * could be stored nowhere.
 */
export function saveAtRiskOnExit(): boolean {
  const inBrowser = projectDb
    ? spareCopySaved || (!dbWriting && !dbWriteQueued && browserCopySaved)
    : browserCopySaved
  const onDisk = helperHoldsProjects && diskSavesInFlight.size === 0
  return !inBrowser && !onDisk
}

/**
 * The list to open with: IndexedDB's projects and the ones localStorage still
 * holds (the whole list before the move, afterwards only the open project's
 * spare copy), each project in its newer version. On a tie the localStorage
 * copy wins only when it knows a later disk base.
 */
export function mergeStoredProjects(inDb: SavedProject[], inLocalStorage: SavedProject[]): SavedProject[] {
  const merged = new Map(inDb.map((project) => [project.id, project]))
  for (const project of inLocalStorage) {
    const existing = merged.get(project.id)
    if (!existing
      || project.updatedAt > existing.updatedAt
      || (project.updatedAt === existing.updatedAt && (project.diskBase ?? -Infinity) > (existing.diskBase ?? -Infinity))) {
      merged.set(project.id, project)
    }
  }
  return sortProjects([...merged.values()])
}

let hydration: Promise<void> | null = null
/** The app opened without waiting any longer: the move must change nothing now. */
let hydrationAbandoned = false
/** How long the app waits on IndexedDB before opening on localStorage's list. */
const HYDRATION_WAIT_MS = 8_000

/**
 * Move the project list and the recovery snapshots into IndexedDB, and from
 * then on keep them there. Await it before the first render: until it
 * resolves the store holds only what localStorage had.
 *
 * The first run on a browser that saved before 2026-12 is the migration: every
 * project and snapshot in localStorage is written to IndexedDB in one
 * transaction, and the localStorage copies are removed only once that has
 * committed. If IndexedDB is missing, or the write fails, nothing is removed
 * and the app goes on saving to localStorage as before; the next load tries
 * again. A list an older build's tab writes later is folded in the same way.
 */
export function hydrateProjectStorage(): Promise<void> {
  hydration ??= Promise.race([
    moveToProjectDb().catch(() => undefined),
    // A database that never answers (blocked by another tab's upgrade, a
    // broken profile) must not keep the app shut.
    new Promise<void>((resolve) => setTimeout(() => {
      hydrationAbandoned = true
      resolve()
    }, HYDRATION_WAIT_MS)),
  ])
  return hydration
}

async function moveToProjectDb(): Promise<void> {
  // An embedded demo keeps everything in memory (docs/design/embed-mode.md).
  if (EMBEDDED) return
  const db = await openProjectDb()
  if (!db) return
  const contents = await readProjectDb(db)
  if (hydrationAbandoned) return
  const state = useProjectStore.getState()
  const inDb = validStoredProjects(contents.projects)
  const projects = mergeStoredProjects(inDb, state.projects)
  const currentProjectId = [bootProjectHint, state.currentProjectId].find((id) => projects.some((project) => project.id === id))
    ?? projects[0]?.id ?? ''
  // The recent list rides with the project list: localStorage's until the
  // move, IndexedDB's after it.
  let listInLocalStorage = false
  try { listInLocalStorage = localStorage.getItem(KEY) !== null } catch { /* storage unavailable */ }
  const recentProjectIds = contents.migrated && !listInLocalStorage
    ? normalizeRecentProjectIds(contents.recentProjectIds, projects, currentProjectId)
    : state.recentProjectIds
  const next = buildState(projects, currentProjectId, recentProjectIds)
  const snapshots = planSnapshotDb(contents.snapshots)
  const stored = new Set(inDb)
  await writeProjectDb(db, {
    ...snapshots.write,
    putProjects: next.projects.filter((project) => !stored.has(project)),
    recentProjectIds: next.recentProjectIds,
    markMigrated: true,
  })
  // Committed: IndexedDB holds everything, so the old copies can go. Unless
  // the app has opened meanwhile: it is saving to localStorage, so that stays
  // the copy in use and the next load folds the two together again.
  if (hydrationAbandoned) return
  projectDb = db
  storedProjects = new Map(next.projects.map((project) => [project.id, project]))
  storedRecentIds = JSON.stringify(next.recentProjectIds)
  holdSnapshotsInDb(db, snapshots.snapshots)
  try { localStorage.removeItem(KEY) } catch { /* storage unavailable */ }
  useProjectStore.setState(next)
  persistCurrentProjectHint(next.currentProjectId)
  persistCurrentWorkspaceSnapshot(next.projects.find((project) => project.id === next.currentProjectId))
  if (typeof BroadcastChannel !== 'undefined') {
    tabChannel = new BroadcastChannel(TAB_CHANNEL)
    tabChannel.onmessage = () => { void adoptOtherTabDbWrite() }
  }
}

/** Another tab wrote to IndexedDB: read the list it left and fold it in. */
async function adoptOtherTabDbWrite() {
  if (!projectDb) return
  let theirs: SavedProject[]
  try {
    theirs = validStoredProjects((await readProjectDb(projectDb)).projects)
  } catch {
    return
  }
  // These are the records as stored, so a project this tab holds newer is
  // written back by the persist below and nothing else is.
  storedProjects = new Map(theirs.map((project) => [project.id, project]))
  adoptOtherTabProjects(theirs)
}

/**
 * Fold another tab's write of the project list into this tab's. Each project
 * keeps whichever copy is newer; one the other tab no longer lists was deleted
 * there, unless it is the project open here, which is kept so this tab's work
 * is not lost under it. The open project stays open.
 */
export function mergeOtherTabProjects(
  mine: SavedProject[],
  theirs: SavedProject[],
  currentProjectId: string,
): { projects: SavedProject[]; currentChangedElsewhere: boolean; differsFromTheirs: boolean } {
  const mineById = new Map(mine.map((project) => [project.id, project]))
  const theirIds = new Set(theirs.map((project) => project.id))
  let currentChangedElsewhere = false
  let differsFromTheirs = false
  const merged = theirs.map((their) => {
    const own = mineById.get(their.id)
    if (!own || their.updatedAt >= own.updatedAt) {
      if (own && their.id === currentProjectId && their.updatedAt > own.updatedAt) currentChangedElsewhere = true
      return their
    }
    differsFromTheirs = true
    return own
  })
  const keptOpen = mine.find((project) => project.id === currentProjectId && !theirIds.has(project.id))
  if (keptOpen) {
    merged.push(keptOpen)
    differsFromTheirs = true
  }
  return { projects: sortProjects(merged), currentChangedElsewhere, differsFromTheirs }
}

/** Another tab wrote the localStorage project list: take its changes rather than overwrite them on our next save. */
function adoptOtherTabWrite(raw: string) {
  let theirs: PersistedState
  try {
    theirs = normalizeState(JSON.parse(raw) as Partial<PersistedState>)
  } catch {
    return
  }
  adoptOtherTabProjects(theirs.projects)
}

function adoptOtherTabProjects(theirs: SavedProject[]) {
  const state = useProjectStore.getState()
  const { projects, currentChangedElsewhere, differsFromTheirs } = mergeOtherTabProjects(
    state.projects, theirs, state.currentProjectId,
  )
  const currentProjectId = projects.some((project) => project.id === state.currentProjectId)
    ? state.currentProjectId
    : (projects[0]?.id ?? '')
  const open = state.projects.find((project) => project.id === state.currentProjectId)
  const theirOpen = projects.find((project) => project.id === state.currentProjectId)
  if (currentChangedElsewhere && open && theirOpen) {
    const workspace = canvasBaseline(open)
    // A rename or a new upload target changes nothing the canvas shows.
    canvasBehind = workspaceJson(workspace) === workspaceJson(theirOpen.workspace)
      ? null
      : { projectId: open.id, workspace }
  }
  const next = buildState(projects, currentProjectId, state.recentProjectIds)
  useProjectStore.setState(next)
  // Only when this tab holds something newer, so two tabs settle rather than
  // answering each other's writes for ever.
  if (differsFromTheirs) persist(next)
  if (currentChangedElsewhere && canvasBehind) {
    useUiStore.getState().setStatus(
      `"${theirOpen?.name}" was changed in another tab. Reload this tab to see those changes. Changes made here are kept as a copy.`,
      'info',
    )
  }
}

// Read before `load`, which rewrites the hint to a project it could find:
// after the move to IndexedDB localStorage holds at most the open project.
const bootProjectHint = loadCurrentProjectHint()
const initial = load()

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: initial.projects,
  currentProjectId: initial.currentProjectId,
  recentProjectIds: initial.recentProjectIds,

  createProject: (name, workspace = blankWorkspace(), options) => {
    const state = get()
    // Only the open draft, the one being left, is ever replaced.
    const replaced = options?.replaces && options.replaces === state.currentProjectId
      ? state.projects.find((project) => project.id === options.replaces && project.draft)
      : undefined
    const kept = replaced ? state.projects.filter((project) => project.id !== replaced.id) : state.projects
    const project = makeProject(uniqueProjectName(kept, name), workspace, options)
    const projects = sortProjects([project, ...kept])
    const next = buildState(
      projects,
      project.id,
      state.currentProjectId
        ? rememberRecentProject(state.recentProjectIds, state.currentProjectId, new Set(projects.map((entry) => entry.id)), project.id)
        : state.recentProjectIds,
    )
    persist(next)
    set(next)
    if (replaced) queueProjectDelete(replaced.id)
    queueProjectUpsert(project)
    return project
  },

  addOpenedProject: (project) => {
    const existing = get().projects
    const known = existing.find((entry) => entry.id === project.id)
    // This copy descends from the version the file holds. Saying so lets a
    // save reach that same file in the Projects folder, while a newer one there
    // is still refused. The folder may hold another version, older ones too, so
    // the claim is checked there before anything is saved over it.
    if (!known) return get().upsertProject({ ...project, diskBase: project.updatedAt, unseenFile: true })
    // The file is this project's own last save (its file in the Projects
    // folder, picked through Open Project File): the project is already here
    // as that file has it, so open it. A copy each time would fill the folder
    // with "Name 2", "Name 3" that nobody asked for.
    if (known.updatedAt === project.updatedAt) return get().switchProject(known.id) ?? known
    // The file carries the id of a project this browser already has, saved at
    // another time. Replacing by id would overwrite that project with the
    // file, including edits made since; open it beside it.
    const fresh = makeProject(project.name)
    return get().upsertProject({
      ...project,
      id: fresh.id,
      name: uniqueProjectName(existing, project.name),
      createdAt: fresh.createdAt,
    })
  },

  upsertProject: (project, options) => {
    const state = get()
    const normalized = normalizeProject(project)
    const projects = sortProjects([
      normalized,
      ...state.projects.filter((entry) => entry.id !== normalized.id),
    ])
    const validIds = new Set(projects.map((entry) => entry.id))
    const currentProjectId = options?.makeCurrent === false ? state.currentProjectId : normalized.id
    const recentProjectIds = state.currentProjectId && state.currentProjectId !== currentProjectId
      ? rememberRecentProject(state.recentProjectIds, state.currentProjectId, validIds, currentProjectId)
      : normalizeRecentProjectIds(state.recentProjectIds, projects, currentProjectId)
    const next = buildState(projects, currentProjectId, recentProjectIds)
    persist(next)
    set(next)
    queueProjectUpsert(normalized)
    return normalized
  },

  renameProject: (id, name, options) => {
    const nextName = trimName(name)
    if (!nextName) return
    const state = get()
    const projects = state.projects.map((project) => {
      if (project.id !== id) return project
      const renamed: SavedProject = { ...project, name: nextName, updatedAt: nextSaveTime(project) }
      if (options?.draft === true) renamed.draft = true
      else if (options?.draft === false) delete renamed.draft
      return renamed
    })
    const next = buildState(sortProjects(projects), state.currentProjectId, state.recentProjectIds)
    persist(next)
    set(next)
    const renamed = next.projects.find((project) => project.id === id)
    if (renamed) queueProjectUpsert(renamed)
  },

  deleteProject: (id) => {
    const state = get()
    const projects = sortProjects(state.projects.filter((project) => project.id !== id))
    const currentProjectId = state.currentProjectId === id
      ? (projects[0]?.id ?? '')
      : state.currentProjectId
    const next = buildState(projects, currentProjectId, state.recentProjectIds.filter((entry) => entry !== id))
    persist(next)
    set(next)
    queueProjectDelete(id)
    return next.projects.find((project) => project.id === next.currentProjectId) ?? null
  },

  discardDraft: (id) => {
    const state = get()
    // The open project is never discarded from under the canvas.
    if (id === state.currentProjectId) return
    if (!state.projects.some((project) => project.id === id && project.draft)) return
    get().deleteProject(id)
  },

  switchProject: (id) => {
    const state = get()
    const project = state.projects.find((entry) => entry.id === id) ?? null
    if (!project) return null
    // The caller loads what the list holds, so the canvas is no longer behind.
    canvasBehind = null
    const validIds = new Set(state.projects.map((entry) => entry.id))
    const recentProjectIds = state.currentProjectId && state.currentProjectId !== id
      ? rememberRecentProject(state.recentProjectIds, state.currentProjectId, validIds, id)
      : normalizeRecentProjectIds(state.recentProjectIds, state.projects, id)
    const next = buildState(state.projects, id, recentProjectIds)
    persist(next)
    set({ currentProjectId: id, recentProjectIds: next.recentProjectIds })
    return project
  },

  saveCurrentWorkspace: (workspace, options) => {
    if (workspaceSavesHeld) {
      if (options?.userSave) useUiStore.getState().setStatus('Still loading the saved workspace — nothing saved yet', 'info')
      return false
    }
    const state = get()
    let snapshot = ownedWorkspace(workspace)
    const open = state.projects.find((project) => project.id === state.currentProjectId)
    if (open && canvasBehind?.projectId === open.id) {
      if ((JSON.stringify(snapshot) ?? 'null') !== workspaceJson(canvasBehind.workspace)) {
        // Both are someone's work: the other tab's save keeps the project, and
        // this canvas goes on in a copy of its own.
        const copy = makeProject(uniqueProjectName(state.projects, `${open.name} (other tab)`), snapshot, {
          uploadTargets: open.uploadTargets,
        })
        canvasBehind = null
        get().upsertProject(copy)
        useUiStore.getState().setStatus(
          `"${open.name}" was changed in another tab, so the changes made here were saved as "${copy.name}".`,
          'info',
        )
        return true
      }
      // Nothing edited here. Only a draft has anything left to save: that it
      // is kept, with the other tab's work in it.
      if (!options?.userSave || !open.draft) return true
      snapshot = open.workspace
    }
    if (open && !options?.userSave) {
      // An autosave or tab-hide flush of an unchanged graph writes nothing: a
      // rewrite would bump `updatedAt` and win over another tab's newer save.
      // A save the person asked for always writes (and retries the disk).
      const json = JSON.stringify(snapshot) ?? 'null'
      workspaceJsonCache.set(snapshot, json)
      if (json === workspaceJson(open.workspace)) return true
    }
    const projects = state.projects.map((project) => {
      if (project.id !== state.currentProjectId) return project
      const saved: SavedProject = { ...project, workspace: snapshot, updatedAt: nextSaveTime(project) }
      if (options?.userSave) delete saved.draft
      return saved
    })
    const next = buildState(sortProjects(projects), state.currentProjectId, state.recentProjectIds)
    persist(next)
    set({ projects: next.projects })
    const current = next.projects.find((project) => project.id === next.currentProjectId)
    if (current) queueProjectUpsert(current)
    return true
  },

  setProjectUploadTarget: (boardId, uploadTarget, id) => {
    const state = get()
    const projectId = id ?? state.currentProjectId
    const current = state.projects.find((project) => project.id === projectId)
    // Choosing a board or port says nothing about what the board runs, so the
    // link schema hash its last upload recorded stays unless one is given.
    // The same goes for whether it is reached over the network.
    const previous = current?.uploadTargets?.[boardId]
    const normalized = normalizeUploadTarget({
      ...uploadTarget,
      flashedLink: uploadTarget.flashedLink ?? previous?.flashedLink,
      overNetwork: uploadTarget.overNetwork ?? previous?.overNetwork,
    })
    if (!current || !boardId || !normalized) return
    if (sameUploadTarget(current.uploadTargets?.[boardId], normalized)) return
    const uploadTargets = normalizeProjectUploadTargets({
      uploadTargets: { ...current.uploadTargets, [boardId]: normalized },
    })
    const projects = state.projects.map((project) =>
      project.id === projectId
        ? {
            ...project,
            uploadTargets: uploadTargets.uploadTargets,
            updatedAt: nextSaveTime(project),
          }
        : project)
    const next = buildState(sortProjects(projects), state.currentProjectId, state.recentProjectIds)
    persist(next)
    set({ projects: next.projects })
    const updated = next.projects.find((project) => project.id === projectId)
    if (updated) queueProjectUpsert(updated)
  },

  refreshFromDisk: async (options) => {
    if (!DISK_SYNC) return []
    const listed = await listProjects()
    helperHoldsProjects = !!listed
    if (!listed) return []  // helper offline — keep the localStorage copy as-is
    // A file a newer version wrote is left out, as if absent: loading it
    // would drop what this version does not know (saveFormat.ts).
    const { readable, newer } = readableSaves(listed.projects)
    // The helper's listing is file contents, not something this app wrote
    // just now: give it the same shape check as an opened file. An entry with
    // no id or no workspace is left on disk and out of the list.
    const unreadable = [...listed.unreadable]
    const disk = readable.flatMap((entry) => {
      const id = (entry as Partial<SavedProject> | null)?.id
      if (typeof id !== 'string' || !id.trim()) return []
      const sanitized = sanitizeProject(entry, 'Untitled Project')
      if (!sanitized) unreadable.push({ id })
      return sanitized ? [{ ...sanitized.project, workspace: withoutRetiredProperties(sanitized.project.workspace) }] : []
    })
    if (unreadable.length > 0) {
      const one = unreadable.length === 1
      useUiStore.getState().setStatus(
        `${unreadable.length} project file${one ? '' : 's'} in the Projects folder could not be read. This browser keeps its own copy of ${one ? 'that project' : 'those projects'}, if it has one.`,
        'error',
      )
    }
    if (newer > 0) {
      useUiStore.getState().setStatus(
        `${newer} project${newer === 1 ? ' was' : 's were'} saved by a newer Design Studio and ${newer === 1 ? 'is' : 'are'} not shown. Update Design Studio to open ${newer === 1 ? 'it' : 'them'}.`,
        'info',
      )
    }

    // A save this browser sent can land on disk without the tab hearing back,
    // when it reloads in between. The file then holds this browser's own
    // version, so the copy here descends from it: stamp that base before the
    // stale-base checks below, or they keep a false "(browser copy)".
    adoptOwnSaves(disk)

    // Projects opened by hand meet the folder here, before their retries below.
    useProjectStore.setState((state) => ({
      projects: state.projects.map((project) => project.unseenFile
        ? settleUnseen(project, folderDiffers(project, listed.projects, listed.unreadable))
        : project),
    }))

    // Replay unacknowledged deletions first, and filter the already-fetched
    // snapshot regardless of whether the retry succeeded, so a slow or failing
    // request never resurrects a project the user removed.
    const deleteIds = loadSyncJournal().pendingDeletes
    for (const id of deleteIds) {
      if (await deleteProjectFromDisk(id, reportDeleteRefused)) clearPendingDelete(id)
    }
    let nextDisk = disk.filter((project) => !deleteIds.includes(project.id))

    // Retry unacknowledged writes, so a session that only ever ran without the
    // helper lands its projects on disk the first time one is available. A
    // successful retry has to be folded into the snapshot by hand — `disk` was
    // fetched before the write, so reconcile would otherwise see the project
    // as absent from disk with its journal entry already cleared.
    for (const id of loadSyncJournal().pendingUpserts) {
      const project = get().projects.find((entry) => entry.id === id)
      if (!project) {
        clearPendingUpsert(id)
        continue
      }
      const existing = nextDisk.find((entry) => entry.id === id)
      // The browser snapshot can be stale when its storage quota was exceeded,
      // even though the helper saved the newer workspace. A pending journal
      // entry is a retry request, not permission to overwrite that newer save.
      if (existing && existing.updatedAt >= project.updatedAt) {
        clearPendingUpsert(id)
        continue
      }
      // Newer, but edited from an older save than the file holds: reconcile
      // keeps both rather than this retry writing over the file.
      if (existing && editedFromStaleBase(project, existing)) {
        clearPendingUpsert(id)
        continue
      }
      if (await saveProjectToDisk(forDisk(project), { baseUpdatedAt: project.diskBase })) {
        clearPendingUpsert(id)
        nextDisk = [...nextDisk.filter((entry) => entry.id !== id), project]
      }
    }

    // Re-read: an autosave may have landed while the retries were in flight.
    const state = get()
    const journal = loadSyncJournal()
    // The canvas still shows the version the open project was loaded from, so
    // a save made elsewhere must not take its place in the list: the next save
    // of this canvas would then count as an edit of that one and replace it.
    // Left as it is, that save is refused, and the next load keeps both.
    const open = options?.startup ? undefined : state.projects.find((project) => project.id === state.currentProjectId)
    const openElsewhere = open && nextDisk.some((project) => project.id === open.id
      && (project.updatedAt > open.updatedAt || editedFromStaleBase(open, project)))
    for (const id of forkedOnDisk) sentByThisTab.delete(id)
    forkedOnDisk.clear()
    if (openElsewhere) {
      forkedOnDisk.add(open.id)
      nextDisk = nextDisk.filter((project) => project.id !== open.id)
      useUiStore.getState().setStatus(
        `"${open.name}" was saved somewhere else since it was opened here. Reload to load that version. Changes made here are kept as a copy.`,
        'info',
      )
    }
    const { projects, projectsToSave, keptCopies } = reconcileProjectsFromDisk(
      nextDisk,
      state.projects,
      journal.pendingUpserts,
      [...deleteIds, ...journal.pendingDeletes],
      [
        // A file that could not be read is not a deleted one. With its id
        // unknown it may be any project missing from the listing.
        ...(unreadable.some((entry) => !entry.id) ? state.projects.map((project) => project.id) : []),
        ...unreadable.flatMap((entry) => entry.id ?? []),
        ...(options?.startup ? [] : [state.currentProjectId]),
      ],
    )
    // The stored hint is shared by every tab, so it says which project to open
    // and never which one this canvas already shows: changing that here would
    // send the next save of this graph into another project.
    const preferredProjectId = (options?.startup ? loadCurrentProjectHint() : null) ?? state.currentProjectId
    const currentProjectId = projects.some((project) => project.id === preferredProjectId)
      ? preferredProjectId
      : (projects[0]?.id ?? '')
    const next = buildState(projects, currentProjectId, state.recentProjectIds)
    persist(next)
    set(next)
    for (const project of projectsToSave) queueProjectUpsert(project)
    return keptCopies.map((copy) => copy.name)
  },
}))

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    // With IndexedDB the list is not in localStorage: only a tab of an older
    // build writes it there, and the next load folds that in.
    if (projectDb || event.key !== KEY || event.newValue === null) return
    adoptOtherTabWrite(event.newValue)
  })
}
