import type { SavedProject } from '../state/projectStore'
import type { PersistedWorkspace } from '../state/workspacePersistence'
import { cloneWorkspace } from '../state/workspacePersistence'
import { savedDisplayDocuments } from '../state/displays/mountedDisplays'
import { ROOT_GRAPH_ID } from '../state/graphStoreTypes'
import { normalizeProjectUploadTargets } from '../state/uploadTargets'
import { isWorkspacePayload, sanitizeWorkspacePayload } from './workspacePayload'
import { stripRuntimeFields } from '../state/runtimeFields'
import { NewerSaveFormatError, newerSaveFormat, withSaveFormat } from '../state/saveFormat'

interface FilePickerAcceptType {
  description?: string
  accept: Record<string, string[]>
}

interface FilePickerOptions {
  /** Browsers remember the last folder per id, so Open and Save share one. */
  id?: string
  startIn?: 'documents' | 'downloads' | 'desktop'
  excludeAcceptAllOption?: boolean
  types?: FilePickerAcceptType[]
}

interface SaveFilePickerOptions extends FilePickerOptions {
  suggestedName?: string
}

interface FileSystemWritableFileStream {
  write(data: Blob | BufferSource | string): Promise<void>
  close(): Promise<void>
}

interface FileSystemFileHandle {
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<FileSystemWritableFileStream>
}

interface NativeFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>
  showOpenFilePicker?: (options?: FilePickerOptions) => Promise<FileSystemFileHandle[]>
}

const PROJECT_FILE_SUFFIX = '.fastled-project.json'
// The picker filters on `.json`, not the full suffix: Chrome refuses an
// extension with a second dot ("contains invalid characters") and rejects the
// whole call, so Open and Save never showed a dialog. Saves still get the
// full suffix from `suggestedName`.
const PROJECT_SAVE_FILE_TYPES: FilePickerAcceptType[] = [{
  description: 'Design Studio for FastLED Project',
  accept: { 'application/json': ['.json'] },
}]
// Without the helper a browser picker cannot be pointed at the Projects
// folder; a shared id makes Open start wherever projects were last saved.
const PROJECT_PICKER_OPTIONS: FilePickerOptions = {
  id: 'fastled-projects',
  startIn: 'documents',
  excludeAcceptAllOption: false,
  types: PROJECT_SAVE_FILE_TYPES,
}

function trimProjectName(name: string): string {
  return name.trim().slice(0, 80)
}

function normalizeImportedWorkspace(workspace: PersistedWorkspace): PersistedWorkspace {
  return {
    ...cloneWorkspace(workspace),
    trusted: false,
    displayDocuments: savedDisplayDocuments(
      workspace.displayDocuments,
      (workspace.activeGraphId ?? ROOT_GRAPH_ID) === ROOT_GRAPH_ID
        ? workspace.nodes
        : workspace.graphData?.[ROOT_GRAPH_ID]?.nodes ?? []),
  }
}

export function projectFileBaseName(name: string): string {
  return name
    .replace(/\.fastled-project\.json$/i, '')
    .replace(/\.json$/i, '')
    .trim()
}

function makeProjectId(): string {
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function suggestProjectFileName(name: string): string {
  const safe = trimProjectName(name)
    // eslint-disable-next-line no-control-regex -- control chars are invalid in filenames; stripping them is the point
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  return `${safe || 'Untitled Project'}${PROJECT_FILE_SUFFIX}`
}

export function nextDefaultProjectName(existingNames: string[]): string {
  const used = new Set(existingNames.map((name) => name.trim().toLocaleLowerCase()))
  if (!used.has('new project')) return 'New Project'
  let suffix = 1
  for (;;) {
    const candidate = `New Project(${suffix})`
    if (!used.has(candidate.toLocaleLowerCase())) return candidate
    suffix += 1
  }
}

export function buildProjectSnapshot(
  workspace: PersistedWorkspace,
  options?: {
    sourceProject?: SavedProject
    name?: string
    duplicate?: boolean
  },
): SavedProject {
  const now = Date.now()
  const sourceProject = options?.sourceProject
  const nextName = trimProjectName(options?.name ?? sourceProject?.name ?? 'Untitled Project') || 'Untitled Project'
  return {
    id: sourceProject && !options?.duplicate ? sourceProject.id : makeProjectId(),
    name: nextName,
    createdAt: sourceProject && !options?.duplicate ? sourceProject.createdAt : now,
    updatedAt: now,
    workspace: cloneWorkspace(workspace),
    ...normalizeProjectUploadTargets(sourceProject),
  }
}

export function serializeProject(project: SavedProject): string {
  return JSON.stringify(withSaveFormat({ ...project, workspace: stripRuntimeFields(project.workspace) }), null, 2)
}

export interface ParsedProjectFile {
  project: SavedProject
  /** Nodes and edges left out because they had no loadable shape. */
  dropped: number
}

export function parseProjectFile(text: string, fallbackName: string): ParsedProjectFile {
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid project file')
  }
  // Refused before sanitizing: sanitizing would drop what a later format
  // added, and the next autosave would write the loss back (saveFormat.ts).
  const newer = newerSaveFormat(parsed)
  if (newer !== null) throw new NewerSaveFormatError('project', newer)

  const sanitized = sanitizeProject(parsed, fallbackName)
  if (!sanitized) throw new Error('Invalid project file')
  return {
    dropped: sanitized.dropped,
    // Never trust a project file's own `trusted` claim: imported content
    // must not self-declare its way past the trust gate.
    project: { ...sanitized.project, workspace: normalizeImportedWorkspace(sanitized.project.workspace) },
  }
}

/**
 * The one shape check for a project from outside this tab's memory: a file
 * being opened, or an entry the helper lists from the Projects folder. Null
 * when it is not a project at all; otherwise the loadable parts, with what
 * had to be left out counted in `dropped`. Trust is the caller's to decide.
 */
export function sanitizeProject(value: unknown, fallbackName: string): ParsedProjectFile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const candidate = value as Partial<SavedProject> & { workspace?: unknown }
  if (!isWorkspacePayload(candidate.workspace)) return null
  const sanitized = sanitizeWorkspacePayload(candidate.workspace)
  if (!sanitized) return null
  const derivedName = trimProjectName(fallbackName) || 'Imported Project'
  const now = Date.now()
  return {
    dropped: sanitized.dropped,
    project: {
      id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : makeProjectId(),
      name: trimProjectName(typeof candidate.name === 'string' ? candidate.name : derivedName) || derivedName,
      createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : now,
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : now,
      ...normalizeProjectUploadTargets(candidate),
      ...(candidate.draft === true ? { draft: true as const } : {}),
      workspace: sanitized.workspace,
    },
  }
}

export async function saveProjectWithNativePicker(project: SavedProject): Promise<SavedProject | null> {
  const pickerWindow = window as NativeFilePickerWindow
  if (typeof pickerWindow.showSaveFilePicker !== 'function') return null
  const handle = await pickerWindow.showSaveFilePicker({
    ...PROJECT_PICKER_OPTIONS,
    suggestedName: suggestProjectFileName(project.name),
  })
  const normalized = {
    ...project,
    name: trimProjectName(projectFileBaseName(handle.name) || project.name) || project.name,
  }
  const writable = await handle.createWritable()
  await writable.write(serializeProject(normalized))
  await writable.close()
  return normalized
}

/**
 * Open a project through the browser's native picker. Returns null when the
 * browser has none. Call it during the click: awaiting first consumes user
 * activation and the picker is then blocked.
 */
export function openProjectWithNativePicker(): Promise<File> | null {
  const pickerWindow = window as NativeFilePickerWindow
  if (typeof pickerWindow.showOpenFilePicker !== 'function') return null
  return pickerWindow.showOpenFilePicker(PROJECT_PICKER_OPTIONS)
    .then(([handle]) => handle.getFile())
}
