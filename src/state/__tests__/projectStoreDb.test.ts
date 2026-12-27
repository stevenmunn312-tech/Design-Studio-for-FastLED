// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersistedWorkspace } from '../workspacePersistence'
import type { StudioNode } from '../graphStore'
import type { SavedProject } from '../projectStore'
import type { Snapshot } from '../snapshotHistory'

/*
 * The browser's project list and recovery snapshots in IndexedDB
 * (browserProjectDb.ts): the move from localStorage, saving after it, and what
 * a reload and a second tab find. Each `openTab` is a page load: fresh
 * modules over the same localStorage and the same database.
 */

function node(id: string): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: 'SolidColor', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const workspace = (ids: string[]): PersistedWorkspace => ({ nodes: ids.map(node), edges: [] })
const project = (id: string, updatedAt: number, ids: string[] = [id]): SavedProject =>
  ({ id, name: id, createdAt: 1, updatedAt, workspace: workspace(ids) })
const snapshot = (id: string, projectId: string, timestamp: number): Snapshot =>
  ({ id, projectId, timestamp, nodeCount: 1, workspace: workspace([id]) })

const LIST_KEY = 'design-studio-for-fastled.projects.v1'
const HINT_KEY = 'design-studio-for-fastled.current-project.v1'
const OPEN_KEY = 'design-studio-for-fastled.current-workspace.v1'
const SNAPSHOT_KEY = 'design-studio-for-fastled-snapshots'
const DB_NAME = 'design-studio-for-fastled.projects.v1'

function seedLocalStorage(projects: SavedProject[], currentProjectId: string, snapshots: Snapshot[] = []) {
  localStorage.setItem(LIST_KEY, JSON.stringify({ currentProjectId, projects, recentProjectIds: [] }))
  localStorage.setItem(HINT_KEY, JSON.stringify(currentProjectId))
  if (snapshots.length > 0) localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshots))
}

/** A page load: fresh modules, hydrated as `main.tsx` does before rendering. */
async function openTab() {
  vi.resetModules()
  const store = await import('../projectStore')
  await store.hydrateProjectStorage()
  const snapshots = await import('../snapshotHistory')
  const ids = () => store.useProjectStore.getState().projects.map((entry) => entry.id).sort()
  return { ...store, snapshots, ids, state: () => store.useProjectStore.getState() }
}

/** What the database holds, read with a connection of its own. */
async function inDatabase(storeName: 'projects' | 'snapshots'): Promise<{ id: string }[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    if (!db.objectStoreNames.contains(storeName)) return []
    return await new Promise((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).getAll()
      request.onsuccess = () => resolve(request.result as { id: string }[])
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

const realIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: new IDBFactory() })
})

afterEach(() => {
  vi.restoreAllMocks()
  if (realIndexedDb) Object.defineProperty(globalThis, 'indexedDB', realIndexedDb)
  else delete (globalThis as { indexedDB?: unknown }).indexedDB
})

describe('moving the project list from localStorage to IndexedDB', () => {
  it('brings every project and snapshot across, then removes the localStorage copies', async () => {
    seedLocalStorage([project('a', 5), project('b', 9)], 'a', [snapshot('s1', 'a', 100), snapshot('s2', 'b', 200)])
    const tab = await openTab()
    expect(tab.ids()).toEqual(['a', 'b'])
    expect(tab.state().currentProjectId).toBe('a')
    expect((await inDatabase('projects')).map((entry) => entry.id).sort()).toEqual(['a', 'b'])
    expect((await inDatabase('snapshots')).map((entry) => entry.id).sort()).toEqual(['s1', 's2'])
    expect(localStorage.getItem(LIST_KEY)).toBeNull()
    expect(localStorage.getItem(SNAPSHOT_KEY)).toBeNull()
    expect(tab.snapshots.loadSnapshots('b').map((entry) => entry.id)).toEqual(['s2'])

    // A reload finds the same list, the same open project and the snapshots.
    const reloaded = await openTab()
    expect(reloaded.ids()).toEqual(['a', 'b'])
    expect(reloaded.state().currentProjectId).toBe('a')
    expect(reloaded.state().projects.find((entry) => entry.id === 'b')?.workspace.nodes[0].id).toBe('b')
    expect(reloaded.snapshots.loadAllSnapshots().map((entry) => entry.id)).toEqual(['s2', 's1'])
  })

  it('leaves localStorage alone when the write to IndexedDB fails, and moves on the next load', async () => {
    seedLocalStorage([project('a', 5), project('b', 9)], 'b', [snapshot('s1', 'a', 100)])
    const before = localStorage.getItem(LIST_KEY)
    vi.doMock('../browserProjectDb', async (original) => ({
      ...await original<typeof import('../browserProjectDb')>(),
      writeProjectDb: () => Promise.reject(new Error('quota')),
    }))
    const failed = await openTab()
    vi.doUnmock('../browserProjectDb')
    expect(failed.ids()).toEqual(['a', 'b'])
    expect(localStorage.getItem(LIST_KEY)).toBe(before)
    expect(localStorage.getItem(SNAPSHOT_KEY)).not.toBeNull()
    // Still saving where it always did.
    failed.state().saveCurrentWorkspace(workspace(['edited']))
    expect(JSON.parse(localStorage.getItem(LIST_KEY)!).projects.find((entry: SavedProject) => entry.id === 'b').workspace.nodes[0].id)
      .toBe('edited')
    expect(await inDatabase('projects')).toEqual([])

    const next = await openTab()
    expect(next.ids()).toEqual(['a', 'b'])
    expect(next.state().projects.find((entry) => entry.id === 'b')?.workspace.nodes[0].id).toBe('edited')
    expect(localStorage.getItem(LIST_KEY)).toBeNull()
    expect((await inDatabase('projects')).length).toBe(2)
  })

  it('keeps using localStorage in a browser with no IndexedDB', async () => {
    delete (globalThis as { indexedDB?: unknown }).indexedDB
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    expect(tab.ids()).toEqual(['a'])
    tab.state().createProject('second')
    expect(JSON.parse(localStorage.getItem(LIST_KEY)!).projects).toHaveLength(2)
    tab.snapshots.pushSnapshot(workspace(['n']), 'a')
    expect(localStorage.getItem(SNAPSHOT_KEY)).not.toBeNull()
    expect((await openTab()).ids()).toHaveLength(2)
  })

  it('moves a list that localStorage could no longer add to', async () => {
    seedLocalStorage([project('a', 5), project('b', 9)], 'a')
    // Full: nothing more fits, the state a user with lost saves was in.
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === LIST_KEY || key === OPEN_KEY) throw new DOMException('quota', 'QuotaExceededError')
      setItem.call(this, key, value)
    })
    const tab = await openTab()
    expect(tab.ids()).toEqual(['a', 'b'])
    tab.state().saveCurrentWorkspace(workspace(['big']))
    const made = tab.state().createProject('made after the move')
    await tab.projectStorageSettled()

    const reloaded = await openTab()
    expect(reloaded.ids()).toEqual(['a', 'b', made.id].sort())
    expect(reloaded.state().projects.find((entry) => entry.id === 'a')?.workspace.nodes[0].id).toBe('big')
    expect(reloaded.state().currentProjectId).toBe(made.id)
  })

  it('folds in a list an older build wrote to localStorage after the move', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    await openTab()
    // A tab still on the old build saves: a newer `a` and a project of its own.
    seedLocalStorage([project('a', 50, ['newer']), project('old-tab', 7)], 'a')
    const tab = await openTab()
    expect(tab.ids()).toEqual(['a', 'old-tab'])
    expect(tab.state().projects.find((entry) => entry.id === 'a')?.workspace.nodes[0].id).toBe('newer')
    expect(localStorage.getItem(LIST_KEY)).toBeNull()
  })
})

describe('saving with the list in IndexedDB', () => {
  it('writes only the project that changed', async () => {
    seedLocalStorage([project('a', 5), project('b', 9), project('c', 3)], 'b')
    const tab = await openTab()
    const db = await import('../browserProjectDb')
    const write = vi.spyOn(db, 'writeProjectDb')
    tab.state().saveCurrentWorkspace(workspace(['edited']))
    await tab.projectStorageSettled()
    expect(write).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[0][1].putProjects?.map((entry) => entry.id)).toEqual(['b'])
    expect(write.mock.calls[0][1].deleteProjectIds).toEqual([])
    // An unchanged list writes nothing at all.
    tab.state().switchProject('b')
    await tab.projectStorageSettled()
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('does not bring back a deleted project', async () => {
    seedLocalStorage([project('a', 5), project('b', 9)], 'a')
    const tab = await openTab()
    tab.state().deleteProject('a')
    await tab.projectStorageSettled()
    const reloaded = await openTab()
    expect(reloaded.ids()).toEqual(['b'])
    expect(reloaded.state().currentProjectId).toBe('b')
  })

  it('takes the open project from the copy a closing tab left, when that is newer', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    // The save reaches localStorage at once; the tab closes before IndexedDB commits.
    const db = await import('../browserProjectDb')
    vi.spyOn(db, 'writeProjectDb').mockImplementation(() => new Promise<void>(() => undefined))
    tab.state().saveCurrentWorkspace(workspace(['last-edit']))
    expect((await inDatabase('projects'))[0]).toMatchObject({ id: 'a', updatedAt: 5 })

    const reloaded = await openTab()
    expect(reloaded.state().projects.find((entry) => entry.id === 'a')?.workspace.nodes[0].id).toBe('last-edit')
    await reloaded.projectStorageSettled()
    // And IndexedDB has it now.
    const stored = (await inDatabase('projects'))[0] as SavedProject
    expect(stored.workspace.nodes[0].id).toBe('last-edit')
  })

  it('says so when a save cannot be stored and the helper is not keeping the files', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    const db = await import('../browserProjectDb')
    vi.spyOn(db, 'writeProjectDb').mockRejectedValue(new Error('quota'))
    const { useUiStore } = await import('../uiStore')
    tab.state().createProject('will not store')
    await tab.projectStorageSettled()
    expect(useUiStore.getState().statusText).toMatch(/Browser storage is full/)
  })
})

describe('closing the page mid-save', () => {
  it('is safe once localStorage has the open project, with IndexedDB still writing', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    const db = await import('../browserProjectDb')
    vi.spyOn(db, 'writeProjectDb').mockImplementation(() => new Promise<void>(() => undefined))
    tab.state().saveCurrentWorkspace(workspace(['edit']))
    expect(tab.saveAtRiskOnExit()).toBe(false)
  })

  it('is at risk while a project too big for localStorage is on its way to IndexedDB', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    expect(tab.saveAtRiskOnExit()).toBe(false)
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === OPEN_KEY) throw new DOMException('quota', 'QuotaExceededError')
      setItem.call(this, key, value)
    })
    const db = await import('../browserProjectDb')
    const write = db.writeProjectDb
    let commit = () => {}
    vi.spyOn(db, 'writeProjectDb').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => { commit = resolve })
      return write(...args)
    })
    tab.state().saveCurrentWorkspace(workspace(['big']))
    expect(tab.saveAtRiskOnExit()).toBe(true)
    let settled = false
    void tab.savesSettled().then(() => { settled = true })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(settled).toBe(false)
    commit()
    await vi.waitFor(() => expect(settled).toBe(true))
    expect(tab.saveAtRiskOnExit()).toBe(false)
  })
})

describe('recovery snapshots in IndexedDB', () => {
  it('keeps the newest five across projects, and each project sees its own', async () => {
    seedLocalStorage([project('a', 5)], 'a')
    const tab = await openTab()
    for (let index = 0; index < 4; index++) tab.snapshots.pushSnapshot(workspace([`a${index}`]), 'a')
    for (let index = 0; index < 3; index++) tab.snapshots.pushSnapshot(workspace([`b${index}`]), 'b')
    expect(tab.snapshots.loadAllSnapshots()).toHaveLength(tab.snapshots.MAX_SNAPSHOTS)
    expect(tab.snapshots.loadSnapshots('b').map((entry) => entry.workspace.nodes[0].id)).toEqual(['b2', 'b1', 'b0'])
    expect(tab.snapshots.loadSnapshots('a').map((entry) => entry.workspace.nodes[0].id)).toEqual(['a3', 'a2'])
    await vi.waitFor(async () => expect(await inDatabase('snapshots')).toHaveLength(5))
    expect(localStorage.getItem(SNAPSHOT_KEY)).toBeNull()

    const reloaded = await openTab()
    expect(reloaded.snapshots.loadSnapshots('b')).toHaveLength(3)
    expect(reloaded.snapshots.loadSnapshots('a')).toHaveLength(2)
    reloaded.snapshots.clearSnapshots()
    await vi.waitFor(async () => expect(await inDatabase('snapshots')).toHaveLength(0))
  })
})

describe('two tabs on one database', () => {
  it('shows one tab what the other saved, created and deleted', async () => {
    seedLocalStorage([project('a', 5), project('b', 9)], 'a')
    const first = await openTab()
    const second = await openTab()
    expect(second.ids()).toEqual(['a', 'b'])

    const made = first.state().createProject('made in the first tab')
    first.state().deleteProject('b')
    await first.projectStorageSettled()
    await vi.waitFor(() => expect(second.ids()).toEqual(['a', made.id].sort()))
    // The second tab's open project stays open.
    expect(second.state().currentProjectId).toBe('a')

    // Its own save of `a` reaches the first tab, and the two settle.
    second.state().saveCurrentWorkspace(workspace(['from-second']))
    await second.projectStorageSettled()
    await vi.waitFor(() => expect(
      first.state().projects.find((entry) => entry.id === 'a')?.workspace.nodes[0].id,
    ).toBe('from-second'))
    await first.projectStorageSettled()
    await second.projectStorageSettled()
    expect(first.ids()).toEqual(second.ids())
  })
})
