import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureMusicLibrary,
  isMusicLibraryRestoring,
  pickUnusedMusicFiles,
  UNUSED_MUSIC_GRACE_MS,
  registerMusicLibraryPersistence,
  restoreMusicLibrary,
  waitForMusicLibraryRestore,
  type PersistedMusicEntry,
} from '../musicLibraryPersistence'

function entry(id: string): PersistedMusicEntry {
  return {
    id,
    name: `${id}.mp3`,
    type: 'audio/mpeg',
    size: 1,
    lastModified: 0,
    analysis: null,
    show: null,
    status: 'pending',
  }
}

describe('music library restoration barrier', () => {
  it('leaves out entries that are not tracks', async () => {
    const restored: PersistedMusicEntry[][] = []
    registerMusicLibraryPersistence(() => [], (entries) => { restored.push(entries) })
    const damaged = [null, 7, 'song', [], {}, { id: 'no-name' }, entry('kept')]
    expect(() => restoreMusicLibrary(damaged as never)).not.toThrow()
    await waitForMusicLibraryRestore()
    expect(restored).toEqual([[entry('kept')]])
  })

  it('waits for a newer restore that starts while an older one is pending', async () => {
    const releases = new Map<string, () => void>()
    registerMusicLibraryPersistence(
      () => [],
      ([item]) => new Promise<void>((resolve) => { releases.set(item.id, resolve) }),
    )

    restoreMusicLibrary([entry('first')])
    const settled = waitForMusicLibraryRestore()
    restoreMusicLibrary([entry('second')])

    expect(isMusicLibraryRestoring()).toBe(true)
    releases.get('first')?.()
    await Promise.resolve()
    expect(isMusicLibraryRestoring()).toBe(true)

    releases.get('second')?.()
    await settled
    expect(isMusicLibraryRestoring()).toBe(false)
  })

  // Bug hunt 2026-12-26: leaving a project before its tracks had loaded saved
  // the emptied library over its track list.
  it('saves the entries being restored, not the emptied library', async () => {
    let live: PersistedMusicEntry[] = [entry('previous')]
    let release: () => void = () => {}
    registerMusicLibraryPersistence(
      () => live,
      (entries) => new Promise<void>((resolve) => {
        live = []
        release = () => { live = entries; resolve() }
      }),
    )
    const saved = [{ ...entry('first'), status: 'error' as const, error: 'kept' }, entry('second')]
    restoreMusicLibrary(saved)
    expect(captureMusicLibrary()).toEqual(saved)

    release()
    await waitForMusicLibraryRestore()
    live = [entry('added')]
    expect(captureMusicLibrary()).toEqual([entry('added')])
  })
})

/*
 * The demo track ships with the app. Stored like a dropped song it took a new
 * id, and so another copy of the MP3 in IndexedDB, every time a show starter
 * was opened. It has one id now and is read from the bundle.
 */
describe('the demo track in the music file store', () => {
  const open = vi.fn()
  const track = new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x00])], { type: 'audio/mpeg' })

  beforeEach(() => {
    // A fresh module, so no earlier test's file is in its memory cache.
    vi.resetModules()
    open.mockReset()
    vi.stubGlobal('indexedDB', { open })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, blob: async () => track }) as Response))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is never written to IndexedDB', async () => {
    const { DEMO_MUSIC_ENTRY_ID, saveMusicFile, loadMusicFile } = await import('../musicLibraryPersistence')
    await saveMusicFile(DEMO_MUSIC_ENTRY_ID, new File([track], 'Ethereal Pulse.mp3'))
    expect(open).not.toHaveBeenCalled()
    // Still there for a project switch in the same session.
    expect((await loadMusicFile(DEMO_MUSIC_ENTRY_ID))?.size).toBe(4)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is read from the bundle when a saved project is reopened', async () => {
    const { DEMO_MUSIC_ENTRY_ID, loadMusicFile } = await import('../musicLibraryPersistence')
    expect(await loadMusicFile(DEMO_MUSIC_ENTRY_ID)).toBe(track)
    expect(await loadMusicFile(DEMO_MUSIC_ENTRY_ID)).toBe(track)
    expect(fetch).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
  })

  it('reads as missing when the bundle cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 }) as Response))
    const { DEMO_MUSIC_ENTRY_ID, loadMusicFile } = await import('../musicLibraryPersistence')
    expect(await loadMusicFile(DEMO_MUSIC_ENTRY_ID)).toBeNull()
  })
})

describe('removing audio no project uses', () => {
  const now = 10 * UNUSED_MUSIC_GRACE_MS
  it('removes only unreferenced tracks stored before the grace period', () => {
    const savedAt = new Map<IDBValidKey, unknown>([
      ['old-unused', now - 2 * UNUSED_MUSIC_GRACE_MS],
      ['fresh-unused', now - 1000],
      ['old-used', now - 2 * UNUSED_MUSIC_GRACE_MS],
    ])
    expect(pickUnusedMusicFiles(
      ['old-unused', 'fresh-unused', 'old-used', 'never-timed'],
      savedAt,
      new Set(['old-used']),
      now,
    )).toEqual(['old-unused', 'never-timed'])
  })
})

/** A small in-memory IndexedDB: enough for the music store's calls. */
function fakeIndexedDb() {
  const stores = new Map<string, Map<IDBValidKey, unknown>>()
  const request = <T>(run: () => T) => {
    const req = {} as { result?: T; onsuccess?: () => void; onerror?: () => void }
    queueMicrotask(() => { req.result = run(); req.onsuccess?.() })
    return req
  }
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => { stores.set(name, new Map()) },
    close: () => {},
    transaction: () => {
      const tx = {
        oncomplete: undefined as undefined | (() => void),
        onerror: undefined, onabort: undefined,
        objectStore: (name: string) => {
          const store = stores.get(name)!
          return {
            put: (value: unknown, key: IDBValidKey) => request(() => { store.set(key, structuredClone(value)) }),
            get: (key: IDBValidKey) => request(() => store.get(key)),
            delete: (key: IDBValidKey) => request(() => { store.delete(key) }),
            getAllKeys: () => request(() => [...store.keys()]),
            getAll: () => request(() => [...store.values()]),
          }
        },
      }
      setTimeout(() => tx.oncomplete?.(), 0)
      return tx
    },
  }
  return {
    stores,
    open: () => {
      const req = {} as { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void }
      req.result = db
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.() })
      return req
    },
  }
}

/*
 * A song's analysis and show (about 1 MB for two minutes) rode in every
 * autosave and snapshot. They live beside the audio now.
 */
describe('song analysis kept beside the audio', () => {
  const analysis = { durationMs: 1000, marker: 'analysis' } as unknown as NonNullable<PersistedMusicEntry['analysis']>
  const show = { durationMs: 1000, events: [] } as unknown as NonNullable<PersistedMusicEntry['show']>
  const analysed = (edited = false): PersistedMusicEntry => ({ ...entry('song'), analysis, show, status: 'done', edited })

  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('indexedDB', fakeIndexedDb())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('leaves a save the analysis only once it is stored, and the edited show always', async () => {
    const persistence = await import('../musicLibraryPersistence')
    let live = [analysed()]
    persistence.registerMusicLibraryPersistence(() => live, () => undefined)
    // Not stored yet: the save keeps it.
    expect(persistence.captureMusicLibrary()[0]).toMatchObject({ analysis, show })
    await persistence.settleAnalysisWrites()
    expect(persistence.captureMusicLibrary()[0]).toMatchObject({ analysis: null, show: null, status: 'done' })

    live = [analysed(true)]
    expect(persistence.captureMusicLibrary()[0]).toMatchObject({ analysis: null, show })
  })

  it('puts the analysis back when a saved project opens, from a fresh start', async () => {
    const first = await import('../musicLibraryPersistence')
    first.registerMusicLibraryPersistence(() => [analysed()], () => undefined)
    first.captureMusicLibrary()
    await first.settleAnalysisWrites()
    const saved = first.captureMusicLibrary()
    expect(saved[0].analysis).toBeNull()

    vi.resetModules()  // a reload: nothing held in memory
    const second = await import('../musicLibraryPersistence')
    const restored: PersistedMusicEntry[][] = []
    second.registerMusicLibraryPersistence(() => [], (entries) => { restored.push(entries) })
    second.restoreMusicLibrary(saved)
    await second.waitForMusicLibraryRestore()
    expect(restored[0][0]).toMatchObject({ analysis, show, status: 'done' })
  })

  // The demo track has one id in every project, and a duplicated project
  // shares the ids of all its songs.
  it('gives each project back its own show when two hold the same song id', async () => {
    const persistence = await import('../musicLibraryPersistence')
    const other = { durationMs: 1000, events: [], patternSet: ['other'] } as unknown as typeof show
    let live = [analysed()]
    const restored: PersistedMusicEntry[][] = []
    persistence.registerMusicLibraryPersistence(() => live, (entries) => { restored.push(entries) })
    persistence.captureMusicLibrary()
    await persistence.settleAnalysisWrites()
    const savedA = persistence.captureMusicLibrary()

    live = [{ ...analysed(), analysis: { ...analysis! }, show: other }]
    persistence.captureMusicLibrary()
    await persistence.settleAnalysisWrites()
    const savedB = persistence.captureMusicLibrary()

    persistence.restoreMusicLibrary(savedA)
    await persistence.waitForMusicLibraryRestore()
    persistence.restoreMusicLibrary(savedB)
    await persistence.waitForMusicLibraryRestore()
    expect(restored.map(([item]) => item.show)).toEqual([show, other])
  })

  // A save from before records were kept apart names only the song id, and
  // every project wrote the demo track's record under that one id.
  it('makes the demo show again rather than take a record any project may have written', async () => {
    const persistence = await import('../musicLibraryPersistence')
    const demo = (edited: boolean): PersistedMusicEntry => ({ ...analysed(edited), id: persistence.DEMO_MUSIC_ENTRY_ID })
    const db = indexedDB as unknown as ReturnType<typeof fakeIndexedDb>
    persistence.registerMusicLibraryPersistence(() => [demo(false)], () => undefined)
    persistence.captureMusicLibrary()
    await persistence.settleAnalysisWrites()
    db.stores.get('analysis')!.set(persistence.DEMO_MUSIC_ENTRY_ID, { analysis, show })

    const restored: PersistedMusicEntry[][] = []
    persistence.registerMusicLibraryPersistence(() => [], (entries) => { restored.push(entries) })
    persistence.restoreMusicLibrary([{ ...demo(false), analysis: null, show: null }])
    await persistence.waitForMusicLibraryRestore()
    expect(restored[0][0]).toMatchObject({ analysis: null, show: null, status: 'pending' })

    const mine = { ...show!, durationMs: 2000 }
    persistence.restoreMusicLibrary([{ ...demo(true), analysis: null, show: mine }])
    await persistence.waitForMusicLibraryRestore()
    expect(restored[1][0]).toMatchObject({ analysis, show: mine, status: 'done' })
  })

  it('removes a stored analysis once no save names it', async () => {
    const persistence = await import('../musicLibraryPersistence')
    const db = indexedDB as unknown as ReturnType<typeof fakeIndexedDb>
    let live = [analysed()]
    persistence.registerMusicLibraryPersistence(() => live, () => undefined)
    persistence.captureMusicLibrary()
    await persistence.settleAnalysisWrites()
    const first = persistence.captureMusicLibrary()[0].analysisKey!
    live = [{ ...analysed(), show: { ...show! } }]
    persistence.captureMusicLibrary()
    await persistence.settleAnalysisWrites()
    const second = persistence.captureMusicLibrary()[0].analysisKey!
    expect(second).not.toBe(first)

    const later = Date.now() + 2 * persistence.UNUSED_MUSIC_GRACE_MS
    await persistence.removeUnusedMusicFiles(new Set(['song', second]), later)
    expect([...db.stores.get('analysis')!.keys()]).toEqual([second])
  })

  it('analyses the song again when its stored analysis is gone', async () => {
    const persistence = await import('../musicLibraryPersistence')
    const restored: PersistedMusicEntry[][] = []
    persistence.registerMusicLibraryPersistence(() => [], (entries) => { restored.push(entries) })
    persistence.restoreMusicLibrary([{ ...entry('song'), status: 'done' }])
    await persistence.waitForMusicLibraryRestore()
    expect(restored[0][0]).toMatchObject({ analysis: null, show: null, status: 'pending' })
  })
})
