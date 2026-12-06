import type { SongAnalysis, ShowFile } from '../../types/showFile'
import { DEMO_TRACK_FILE, fetchDemoTrack } from './demoTrack'

/** JSON-safe half of a Music Library entry. The audio bytes live in
 * IndexedDB: putting multi-megabyte tracks in the project/localStorage JSON
 * would make otherwise-small project autosaves fail their storage quota. */
export interface PersistedMusicEntry {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  analysis: SongAnalysis | null
  show: ShowFile | null
  status: 'pending' | 'done' | 'error'
  edited?: boolean
  error?: string
}

/** The Music Library entry id of the bundled demo track, in every project
 * that holds it. Its bytes ship with the app, so they are fetched from there
 * and never written to IndexedDB: a per-project id stored another copy of the
 * MP3 each time a show starter was opened. */
export const DEMO_MUSIC_ENTRY_ID = `demo:${DEMO_TRACK_FILE}`

const DB_NAME = 'design-studio-for-fastled.music.v1'
const STORE_NAME = 'files'

// The cache also makes a just-dropped file immediately restorable if the user
// switches projects before IndexedDB's transaction has finished. It is the
// test/browser-private-mode fallback when IndexedDB is unavailable.
const memoryFiles = new Map<string, Blob>()

let captureHandler: () => PersistedMusicEntry[] = () => []
let restoreHandler: (entries: PersistedMusicEntry[]) => void | Promise<void> = () => undefined
let pendingRestore: Promise<void> = Promise.resolve()
let requestedRestore = 0
let completedRestore = 0

export function registerMusicLibraryPersistence(
  capture: () => PersistedMusicEntry[],
  restore: (entries: PersistedMusicEntry[]) => void | Promise<void>,
): void {
  captureHandler = capture
  restoreHandler = restore
}

export function captureMusicLibrary(): PersistedMusicEntry[] {
  return structuredClone(captureHandler())
}

export function restoreMusicLibrary(entries: PersistedMusicEntry[] | undefined): void {
  const restore = ++requestedRestore
  pendingRestore = Promise.resolve(
    restoreHandler(Array.isArray(entries) ? structuredClone(entries) : []),
  ).then(() => { completedRestore = Math.max(completedRestore, restore) })
}

/** Resolves when the most recently requested project library has finished
 * replacing the live store. Autosave must not capture the temporary empty
 * state used while IndexedDB files are being restored. */
export async function waitForMusicLibraryRestore(): Promise<void> {
  // A second project switch can start while the first IndexedDB read is still
  // resolving. Follow the moving target so callers never resume between the
  // two restores and capture that intermediate library.
  for (;;) {
    const restore = requestedRestore
    await pendingRestore
    if (restore === requestedRestore) return
  }
}

export function isMusicLibraryRestoring(): boolean {
  return completedRestore !== requestedRestore
}

// `saved` records when each track was stored, so a clean-up never removes a
// track another tab has just added and not yet autosaved into a project.
const SAVED_STORE = 'saved'
/** A stored track no project references is removed only once it is this old. */
export const UNUSED_MUSIC_GRACE_MS = 60 * 60 * 1000

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME)
      }
      if (!request.result.objectStoreNames.contains(SAVED_STORE)) {
        request.result.createObjectStore(SAVED_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

/**
 * Keep a track's audio in this browser. Resolves false when it could not be
 * stored (storage full, IndexedDB unavailable): the track plays this session
 * but is gone after a reload, which the caller says.
 */
export async function saveMusicFile(id: string, file: File): Promise<boolean> {
  memoryFiles.set(id, file)
  if (id === DEMO_MUSIC_ENTRY_ID) return true
  const db = await openDatabase()
  if (!db) return false
  const stored = await new Promise<boolean>((resolve) => {
    const tx = db.transaction([STORE_NAME, SAVED_STORE], 'readwrite')
    tx.objectStore(STORE_NAME).put(file, id)
    tx.objectStore(SAVED_STORE).put(Date.now(), id)
    tx.oncomplete = () => resolve(true)
    tx.onerror = () => resolve(false)
    tx.onabort = () => resolve(false)
  })
  db.close()
  return stored
}

function requestResult<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
    tx.onabort = () => resolve()
  })
}

/** The stored track ids `removeUnusedMusicFiles` removes; see there. */
export function pickUnusedMusicFiles(
  fileKeys: readonly IDBValidKey[],
  savedAt: ReadonlyMap<IDBValidKey, unknown>,
  referenced: ReadonlySet<string>,
  now: number,
): string[] {
  return fileKeys.filter((key): key is string => {
    if (typeof key !== 'string' || referenced.has(key) || memoryFiles.has(key)) return false
    const at = savedAt.get(key)
    // A track stored before the time was recorded counts as old.
    return !(typeof at === 'number' && now - at < UNUSED_MUSIC_GRACE_MS)
  })
}

/**
 * Remove stored audio that no project uses any more. A track removed from a
 * Music Library is not deleted on the spot: a duplicated project, an undo or a
 * recovery snapshot can still name it. Run where nothing else can: `referenced`
 * must hold every id any project, snapshot or open library names. Tracks this
 * tab holds in memory, and any stored within the grace period, are kept.
 * Resolves to the number removed.
 */
export async function removeUnusedMusicFiles(referenced: ReadonlySet<string>, now = Date.now()): Promise<number> {
  const db = await openDatabase()
  if (!db) return 0
  const read = db.transaction([STORE_NAME, SAVED_STORE], 'readonly')
  const [fileKeys, savedKeys, savedTimes] = await Promise.all([
    requestResult(read.objectStore(STORE_NAME).getAllKeys()),
    requestResult(read.objectStore(SAVED_STORE).getAllKeys()),
    requestResult(read.objectStore(SAVED_STORE).getAll()),
  ])
  await transactionDone(read)
  const savedAt = new Map<IDBValidKey, unknown>()
  ;(savedKeys ?? []).forEach((key, index) => savedAt.set(key, savedTimes?.[index]))
  const unused = pickUnusedMusicFiles(fileKeys ?? [], savedAt, referenced, now)
  if (unused.length > 0) {
    const write = db.transaction([STORE_NAME, SAVED_STORE], 'readwrite')
    for (const key of unused) {
      write.objectStore(STORE_NAME).delete(key)
      write.objectStore(SAVED_STORE).delete(key)
    }
    await transactionDone(write)
  }
  db.close()
  return unused.length
}

export async function loadMusicFile(id: string): Promise<Blob | null> {
  const cached = memoryFiles.get(id)
  if (cached) return cached
  if (id === DEMO_MUSIC_ENTRY_ID) {
    const track = await fetchDemoTrack().catch(() => null)
    if (track) memoryFiles.set(id, track)
    return track
  }
  const db = await openDatabase()
  if (!db) return null
  const result = await new Promise<Blob | null>((resolve) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null)
    request.onerror = () => resolve(null)
  })
  db.close()
  if (result) memoryFiles.set(id, result)
  return result
}
