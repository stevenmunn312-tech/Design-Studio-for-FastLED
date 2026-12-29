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
  /** Where this save's analysis and show are stored, when the save leaves
   *  them out. Absent in older saves, whose record is under the entry id. */
  analysisKey?: string
}

/** The Music Library entry id of the bundled demo track, in every project
 * that holds it. Its bytes ship with the app, so they are fetched from there
 * and never written to IndexedDB: a per-project id stored another copy of the
 * MP3 each time a show starter was opened. */
export const DEMO_MUSIC_ENTRY_ID = `demo:${DEMO_TRACK_FILE}`

/** The error of a track whose audio this browser does not hold. It is about one
 *  browser, so where the audio is found a saved copy of it is not an error. */
export const MISSING_AUDIO_ERROR = 'The audio file is not available in this browser. Add the track again to restore playback and export.'

const DB_NAME = 'design-studio-for-fastled.music.v1'
const STORE_NAME = 'files'
/**
 * Songs' analyses and generated shows. A record is never overwritten: an entry
 * id is shared by duplicated projects, and the demo track's by every project,
 * so writing under it handed one project's show to another. Each pair gets its
 * own key, which the save names (`analysisKey`).
 */
const ANALYSIS_STORE = 'analysis'
/** A record key, carrying its write time for the clean-up's grace period. */
const newAnalysisKey = (id: string) => `${id}#${Date.now()}#${crypto.randomUUID()}`

interface StoredAnalysis {
  analysis: SongAnalysis
  show: ShowFile | null
}

interface KeyedAnalysis extends StoredAnalysis {
  key: string
}

/** The analysis and show each entry has confirmed stored, by identity: a
 *  save leaves out only what is already safe in IndexedDB. Also the copy a
 *  restore reads when IndexedDB is unavailable. */
const storedAnalyses = new Map<string, KeyedAnalysis>()
/** Writes in flight, so an autosave every few seconds starts one per change. */
const writingAnalyses = new Map<string, StoredAnalysis>()

// The cache also makes a just-dropped file immediately restorable if the user
// switches projects before IndexedDB's transaction has finished. It is the
// test/browser-private-mode fallback when IndexedDB is unavailable.
const memoryFiles = new Map<string, Blob>()

let captureHandler: () => PersistedMusicEntry[] = () => []
let restoreHandler: (entries: PersistedMusicEntry[]) => void | Promise<void> = () => undefined
let pendingRestore: Promise<void> = Promise.resolve()
let requestedRestore = 0
let completedRestore = 0
/** The library a restore under way is putting back, as its project saved it. */
let restoringEntries: PersistedMusicEntry[] | null = null

export function registerMusicLibraryPersistence(
  capture: () => PersistedMusicEntry[],
  restore: (entries: PersistedMusicEntry[]) => void | Promise<void>,
): void {
  captureHandler = capture
  restoreHandler = restore
}

/**
 * The library as a project saves it. A song's analysis and generated show run
 * to about 1 MB for two minutes of music, and rode in every autosave and
 * recovery snapshot. They are kept beside the audio in IndexedDB instead
 * (`ANALYSIS_STORE`), and an entry leaves them out once that copy is
 * confirmed stored; until then the save still carries them. A hand-edited show
 * stays in the save, as the user's own work. An older app ignores
 * `analysisKey` and reads the missing analysis as a song to analyse again.
 *
 * While a restore runs the live library is empty, so a save then keeps the
 * entries being restored: an empty list would lose the project's tracks.
 */
export function captureMusicLibrary(): PersistedMusicEntry[] {
  if (restoringEntries) return structuredClone(restoringEntries)
  return captureHandler().map((entry) => {
    const copy = structuredClone(entry)
    // A browser that lacks the analysis keeps naming it for the one that has it.
    if (!entry.analysis) return copy
    delete copy.analysisKey
    const stored = storedAnalyses.get(entry.id)
    if (stored?.analysis !== entry.analysis) {
      keepAnalysis(entry.id, entry.analysis, entry.show)
      return copy
    }
    copy.analysis = null
    if (stored.key !== entry.id) copy.analysisKey = stored.key
    if (!entry.edited && stored.show === entry.show) copy.show = null
    // An edited show stays in the save, so it needs no new record.
    if (!entry.edited && stored.show !== entry.show) keepAnalysis(entry.id, entry.analysis, entry.show)
    return copy
  })
}

/** Whether a saved value can be read as a track at all. A project file is
 *  text anyone can edit, and a load has replaced the canvas by the time its
 *  library is restored, so a bad entry is left out rather than thrown on. */
function isPersistedEntry(value: unknown): value is PersistedMusicEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<PersistedMusicEntry>
  return typeof entry.id === 'string' && entry.id !== '' && typeof entry.name === 'string'
}

export function restoreMusicLibrary(entries: PersistedMusicEntry[] | undefined): void {
  const restore = ++requestedRestore
  const copies = Array.isArray(entries) ? structuredClone(entries.filter(isPersistedEntry)) : []
  restoringEntries = structuredClone(copies)
  pendingRestore = Promise.resolve(
    copies.some(analysedElsewhere)
      ? withStoredAnalyses(copies).then((hydrated) => restoreHandler(hydrated))
      : restoreHandler(copies),
  ).then(() => {
    completedRestore = Math.max(completedRestore, restore)
    if (restore === requestedRestore) restoringEntries = null
  })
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
    const request = indexedDB.open(DB_NAME, 3)
    request.onupgradeneeded = () => {
      for (const store of [STORE_NAME, SAVED_STORE, ANALYSIS_STORE]) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store)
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

/**
 * Store an entry's analysis and show beside its audio. Once the write is
 * confirmed, `captureMusicLibrary` leaves them out of saves.
 */
function keepAnalysis(id: string, analysis: SongAnalysis, show: ShowFile | null): void {
  const writing = writingAnalyses.get(id)
  if (writing?.analysis === analysis && writing.show === show) return
  const record: StoredAnalysis = { analysis, show }
  writingAnalyses.set(id, record)
  void (async () => {
    const db = await openDatabase()
    if (!db) return
    const key = newAnalysisKey(id)
    const tx = db.transaction(ANALYSIS_STORE, 'readwrite')
    tx.objectStore(ANALYSIS_STORE).put(record, key)
    const stored = await new Promise<boolean>((resolve) => {
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    })
    db.close()
    if (writingAnalyses.get(id) === record) writingAnalyses.delete(id)
    if (stored) storedAnalyses.set(id, { ...record, key })
  })()
}

/** Wait for the analysis writes in flight; for tests. */
export async function settleAnalysisWrites(): Promise<void> {
  while (writingAnalyses.size > 0) await new Promise((resolve) => setTimeout(resolve, 5))
}

/**
 * Put back each saved entry's analysis and show from IndexedDB. A save's own
 * copy wins (an older save, a write not yet confirmed, a hand-edited show).
 * An entry whose analysis is nowhere is left without one, so the library
 * analyses the song again from its audio.
 */
/** An analysed entry whose save left its analysis in IndexedDB. */
function analysedElsewhere(entry: PersistedMusicEntry): boolean {
  return (entry.status === 'done' || entry.error === MISSING_AUDIO_ERROR) && !entry.analysis
}

/** The record an entry's save names, or null when it cannot be trusted: any
 *  project may have written the demo track's id-keyed record, so only an
 *  edited show (which brings its own) takes the analysis from it. */
function recordKeyOf(entry: PersistedMusicEntry): string | null {
  if (typeof entry.analysisKey === 'string' && entry.analysisKey) return entry.analysisKey
  return entry.id === DEMO_MUSIC_ENTRY_ID && !(entry.edited && entry.show) ? null : entry.id
}

async function withStoredAnalyses(entries: PersistedMusicEntry[]): Promise<PersistedMusicEntry[]> {
  const missing = entries.filter(analysedElsewhere)
  const found = new Map<string, StoredAnalysis>()
  const db = await openDatabase()
  if (db) {
    const store = db.transaction(ANALYSIS_STORE, 'readonly').objectStore(ANALYSIS_STORE)
    await Promise.all(missing.map(async (entry) => {
      const key = recordKeyOf(entry)
      if (key === null) return
      const record = await requestResult(store.get(key) as IDBRequest<StoredAnalysis | undefined>)
      if (record?.analysis) found.set(entry.id, record)
    }))
    db.close()
  }
  return entries.map((entry) => {
    if (!analysedElsewhere(entry)) return entry
    const key = recordKeyOf(entry)
    const held = storedAnalyses.get(entry.id)
    const record = found.get(entry.id) ?? (held?.key === key ? held : undefined)
    if (!record || key === null) return { ...entry, show: entry.edited ? entry.show : null, status: 'pending' }
    const show = entry.show ?? record.show
    if (found.has(entry.id)) storedAnalyses.set(entry.id, { analysis: record.analysis, show, key })
    return { ...entry, analysis: record.analysis, show, status: 'done', error: undefined }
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

/** The analysis records no save names, apart from this tab's own and any
 *  written within the grace period. */
function pickUnusedAnalyses(keys: readonly IDBValidKey[], referenced: ReadonlySet<string>, now: number): string[] {
  const held = new Set([...storedAnalyses.values()].map((record) => record.key))
  return keys.filter((key): key is string => {
    if (typeof key !== 'string' || referenced.has(key) || held.has(key)) return false
    const at = /#(\d+)#[^#]*$/.exec(key)?.[1]
    return !(at && now - Number(at) < UNUSED_MUSIC_GRACE_MS)
  })
}

/**
 * Remove stored audio and analyses that no project uses any more. A track
 * removed from a Music Library is not deleted on the spot: a duplicated
 * project, an undo or a recovery snapshot can still name it. Run where nothing
 * else can: `referenced` must hold every id and analysis key any project,
 * snapshot or open library names. Tracks this tab holds in memory, and any
 * stored within the grace period, are kept. Resolves to the tracks removed.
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
  for (const key of unused) storedAnalyses.delete(key)
  const analysisKeys = await requestResult(
    db.transaction(ANALYSIS_STORE, 'readonly').objectStore(ANALYSIS_STORE).getAllKeys(),
  )
  const unusedAnalyses = pickUnusedAnalyses(analysisKeys ?? [], referenced, now)
  if (unused.length > 0 || unusedAnalyses.length > 0) {
    const write = db.transaction([STORE_NAME, SAVED_STORE, ANALYSIS_STORE], 'readwrite')
    for (const key of unused) {
      write.objectStore(STORE_NAME).delete(key)
      write.objectStore(SAVED_STORE).delete(key)
    }
    for (const key of unusedAnalyses) write.objectStore(ANALYSIS_STORE).delete(key)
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
