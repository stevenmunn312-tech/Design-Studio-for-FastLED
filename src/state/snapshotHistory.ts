import type { PersistedWorkspace } from './workspacePersistence'
import { writeProjectDb, type ProjectDbWrite } from './browserProjectDb'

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

// With IndexedDB (browserProjectDb.ts) the snapshots are records there and
// `held` is the live copy, written behind; without it they are one
// localStorage string, as they were for every browser before 2026-12.
let snapshotDb: IDBDatabase | null = null
let held: Snapshot[] = []

const newestFirst = (a: Snapshot, b: Snapshot) => b.timestamp - a.timestamp

/**
 * The snapshots to hold once IndexedDB takes over: what it has stored
 * together with any localStorage still holds, newest first and capped, and the
 * write that makes the database match. Changes nothing itself.
 */
export function planSnapshotDb(stored: readonly unknown[]): { snapshots: Snapshot[]; write: ProjectDbWrite } {
  const inDb = stored.filter(isSnapshot)
  const ids = new Set(inDb.map((snapshot) => snapshot.id))
  const fromLocal = readLocalSnapshots().filter((snapshot) => !ids.has(snapshot.id))
  const snapshots = [...inDb, ...fromLocal].sort(newestFirst).slice(0, MAX_SNAPSHOTS)
  const kept = new Set(snapshots.map((snapshot) => snapshot.id))
  return {
    snapshots,
    write: {
      putSnapshots: fromLocal.filter((snapshot) => kept.has(snapshot.id)),
      deleteSnapshotIds: inDb.filter((snapshot) => !kept.has(snapshot.id)).map((snapshot) => snapshot.id),
    },
  }
}

/** IndexedDB holds `snapshots` now: keep them there, and drop the localStorage copy. */
export function holdSnapshotsInDb(db: IDBDatabase, snapshots: Snapshot[]): void {
  snapshotDb = db
  held = snapshots
  removeLocalSnapshots()
}

/** A snapshot is a safety net: one that cannot be stored is not worth a message. */
function writeBehind(db: IDBDatabase, write: ProjectDbWrite): void {
  void writeProjectDb(db, write).catch(() => undefined)
}

/** Every stored snapshot, newest first. Entries without a project are dropped. */
export function loadAllSnapshots(): Snapshot[] {
  return snapshotDb ? held : readLocalSnapshots()
}

function readLocalSnapshots(): Snapshot[] {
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
  if (snapshotDb) {
    held = next
    writeBehind(snapshotDb, {
      putSnapshots: [snapshot],
      deleteSnapshotIds: existing.slice(MAX_SNAPSHOTS - 1).map((entry) => entry.id),
    })
    return next
  }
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
 * Drop the oldest snapshot to free localStorage; false when there was none.
 * There the project list gives way to nothing: recovery snapshots take
 * whatever room is left, so a project list that grows has to take it back from
 * them. Not used once IndexedDB holds both.
 */
export function dropOldestSnapshot(): boolean {
  const existing = readLocalSnapshots()
  if (existing.length === 0) {
    removeLocalSnapshots()
    return false
  }
  const kept = existing.slice(0, -1)
  try {
    if (kept.length === 0) localStorage.removeItem(SNAPSHOT_KEY)
    else localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(kept))
  } catch {
    // Shorter than what is stored, so this only fails with storage gone.
    removeLocalSnapshots()
  }
  return true
}

export function clearSnapshots() {
  if (snapshotDb) {
    writeBehind(snapshotDb, { deleteSnapshotIds: held.map((snapshot) => snapshot.id) })
    held = []
    return
  }
  removeLocalSnapshots()
}

function removeLocalSnapshots() {
  try { localStorage.removeItem(SNAPSHOT_KEY) } catch { /* ignore */ }
}
