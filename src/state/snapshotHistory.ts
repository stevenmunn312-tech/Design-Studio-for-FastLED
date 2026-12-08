import type { PersistedWorkspace } from './workspacePersistence'

export interface Snapshot {
  id: string
  /**
   * The project the workspace belonged to ('' with no project open). Recover
   * lists only the open project's snapshots: restoring another project's
   * graph into this one would overwrite it on the next autosave.
   */
  projectId: string
  timestamp: number
  nodeCount: number
  workspace: PersistedWorkspace
}

const SNAPSHOT_KEY = 'design-studio-for-fastled-snapshots'
export const MAX_SNAPSHOTS = 5

function isSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<Snapshot>
  return typeof entry.id === 'string'
    && typeof entry.projectId === 'string'
    && typeof entry.timestamp === 'number'
    && typeof entry.nodeCount === 'number'
    && !!entry.workspace && typeof entry.workspace === 'object'
}

/** Every stored snapshot, newest first. Entries without a project are dropped. */
export function loadAllSnapshots(): Snapshot[] {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter(isSnapshot) : []
  } catch {
    return []
  }
}

/** The snapshots taken while `projectId` was open, newest first. */
export function loadSnapshots(projectId: string): Snapshot[] {
  return loadAllSnapshots().filter((snapshot) => snapshot.projectId === projectId)
}

/** Prepend a new snapshot, capped to MAX_SNAPSHOTS. If the full write doesn't
 *  fit in the shared localStorage budget, drop older snapshots until it does
 *  (a rolling safety net degrading gracefully beats throwing it away). */
export function pushSnapshot(workspace: PersistedWorkspace, projectId: string): Snapshot[] {
  const existing = loadAllSnapshots()
  const snapshot: Snapshot = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    projectId,
    timestamp: Date.now(),
    nodeCount: workspace.nodes.length,
    workspace,
  }
  const next = [snapshot, ...existing].slice(0, MAX_SNAPSHOTS)
  for (let keep = next.length; keep > 0; keep--) {
    const attempt = next.slice(0, keep)
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(attempt))
      return attempt
    } catch {
      continue
    }
  }
  return existing
}

/**
 * Drop the oldest snapshot to free storage; false when there was none. The
 * project list gives way to nothing: recovery snapshots take whatever room is
 * left, so a project list that grows has to take it back from them.
 */
export function dropOldestSnapshot(): boolean {
  const existing = loadAllSnapshots()
  if (existing.length === 0) {
    clearSnapshots()
    return false
  }
  const kept = existing.slice(0, -1)
  try {
    if (kept.length === 0) localStorage.removeItem(SNAPSHOT_KEY)
    else localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(kept))
  } catch {
    // Shorter than what is stored, so this only fails with storage gone.
    clearSnapshots()
  }
  return true
}

export function clearSnapshots() {
  try { localStorage.removeItem(SNAPSHOT_KEY) } catch { /* ignore */ }
}
