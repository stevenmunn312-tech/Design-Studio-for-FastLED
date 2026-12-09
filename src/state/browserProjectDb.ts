// The browser's own copy of the projects and recovery snapshots, in IndexedDB.
//
// localStorage held them until 2026-12: one string per origin, about 5 MB in
// all, rewritten whole on every save. A few projects with music filled it, and
// a save that did not fit was lost in silence. IndexedDB has the disk's room
// and stores each project as a record of its own, so a save writes only what
// changed.
//
// This module is storage only. `projectStore.ts` and `snapshotHistory.ts` keep
// the live copies in memory and write behind through `writeProjectDb`; both
// fall back to localStorage when `openProjectDb` gives null (no IndexedDB:
// some private modes, a test environment without it).

const DB_NAME = 'design-studio-for-fastled.projects.v1'
const PROJECTS = 'projects'
const SNAPSHOTS = 'snapshots'
const META = 'meta'
const RECENT_KEY = 'recentProjectIds'
/** Set once the localStorage copies have been brought across. */
const MIGRATED_KEY = 'migratedFromLocalStorage'

/** What the database holds. Records are as stored: the caller validates them. */
export interface ProjectDbContents {
  projects: unknown[]
  snapshots: unknown[]
  recentProjectIds: unknown
  migrated: boolean
}

/** One transaction's worth of changes. Every record is keyed by its `id`. */
export interface ProjectDbWrite {
  putProjects?: readonly { id: string }[]
  deleteProjectIds?: readonly string[]
  putSnapshots?: readonly { id: string }[]
  deleteSnapshotIds?: readonly string[]
  recentProjectIds?: readonly string[]
  markMigrated?: boolean
}

let opening: Promise<IDBDatabase | null> | null = null

/** The database, or null when this browser has no IndexedDB to give. */
export function openProjectDb(): Promise<IDBDatabase | null> {
  opening ??= new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, 1)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(SNAPSHOTS)) db.createObjectStore(SNAPSHOTS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
    }
    request.onsuccess = () => {
      const db = request.result
      // Another tab on a later version wants to upgrade: let go, and stop
      // using this handle. The next call opens again.
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return opening
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

export async function readProjectDb(db: IDBDatabase): Promise<ProjectDbContents> {
  const tx = db.transaction([PROJECTS, SNAPSHOTS, META], 'readonly')
  const [projects, snapshots, recentProjectIds, migrated] = await Promise.all([
    requestResult(tx.objectStore(PROJECTS).getAll() as IDBRequest<unknown[]>),
    requestResult(tx.objectStore(SNAPSHOTS).getAll() as IDBRequest<unknown[]>),
    requestResult(tx.objectStore(META).get(RECENT_KEY) as IDBRequest<unknown>),
    requestResult(tx.objectStore(META).get(MIGRATED_KEY) as IDBRequest<unknown>),
  ])
  return { projects, snapshots, recentProjectIds, migrated: migrated === true }
}

/**
 * Apply `write` in one transaction. Resolves when it has committed, so what it
 * wrote is on disk; rejects when any part failed, and then none of it applied.
 */
export function writeProjectDb(db: IDBDatabase, write: ProjectDbWrite): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction
    try {
      tx = db.transaction([PROJECTS, SNAPSHOTS, META], 'readwrite')
    } catch (error) {
      reject(error instanceof Error ? error : new Error('IndexedDB transaction failed'))
      return
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    try {
      const projects = tx.objectStore(PROJECTS)
      for (const project of write.putProjects ?? []) projects.put(project)
      for (const id of write.deleteProjectIds ?? []) projects.delete(id)
      const snapshots = tx.objectStore(SNAPSHOTS)
      for (const snapshot of write.putSnapshots ?? []) snapshots.put(snapshot)
      for (const id of write.deleteSnapshotIds ?? []) snapshots.delete(id)
      const meta = tx.objectStore(META)
      if (write.recentProjectIds) meta.put([...write.recentProjectIds], RECENT_KEY)
      if (write.markMigrated) meta.put(true, MIGRATED_KEY)
    } catch (error) {
      // A record that cannot be cloned, or a store gone: undo what was queued.
      try { tx.abort() } catch { /* already finished */ }
      reject(error instanceof Error ? error : new Error('IndexedDB write failed'))
    }
  })
}
