// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersistedWorkspace } from '../workspacePersistence'
import type { StudioNode } from '../graphStore'
import type { SavedProject } from '../projectStore'

function node(id: string): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: 'SolidColor', nodeType: 'SolidColor', category: 'pattern', properties: {}, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

function workspace(ids: string[]): PersistedWorkspace {
  return { nodes: ids.map(node), edges: [] }
}

function project(id: string, updatedAt: number, ids: string[] = [id]): SavedProject {
  return { id, name: id, createdAt: 1, updatedAt, workspace: workspace(ids) }
}

// Each store listens for other tabs, and one left from an earlier test would
// answer as if it were such a tab.
let storageListeners: EventListenerOrEventListenerObject[] = []

async function freshStore() {
  for (const listener of storageListeners) window.removeEventListener('storage', listener)
  vi.resetModules()
  const added = vi.spyOn(window, 'addEventListener')
  try {
    return await import('../projectStore')
  } finally {
    storageListeners = (added.mock.calls as [string, EventListenerOrEventListenerObject][])
      .flatMap(([type, listener]) => (type === 'storage' ? [listener] : []))
    added.mockRestore()
  }
}

const LIST_KEY = 'design-studio-for-fastled.projects.v1'

describe('mergeOtherTabProjects', () => {
  it('keeps the newer copy of each project', async () => {
    const { mergeOtherTabProjects } = await freshStore()
    const { projects, differsFromTheirs } = mergeOtherTabProjects(
      [project('a', 5), project('b', 1)],
      [project('a', 2), project('b', 9)],
      'a',
    )
    expect(Object.fromEntries(projects.map((entry) => [entry.id, entry.updatedAt]))).toEqual({ a: 5, b: 9 })
    expect(differsFromTheirs).toBe(true)
  })

  it('takes a project the other tab created, and drops one it deleted', async () => {
    const { mergeOtherTabProjects } = await freshStore()
    const { projects, differsFromTheirs } = mergeOtherTabProjects(
      [project('open', 1), project('deleted-there', 1)],
      [project('open', 1), project('made-there', 3)],
      'open',
    )
    expect(projects.map((entry) => entry.id).sort()).toEqual(['made-there', 'open'])
    expect(differsFromTheirs).toBe(false)
  })

  it('keeps the project open here even when the other tab deleted it', async () => {
    const { mergeOtherTabProjects } = await freshStore()
    const { projects, differsFromTheirs } = mergeOtherTabProjects([project('open', 1)], [project('other', 1)], 'open')
    expect(projects.map((entry) => entry.id).sort()).toEqual(['open', 'other'])
    expect(differsFromTheirs).toBe(true)
  })

  it('flags the open project when the other tab saved a newer copy of it', async () => {
    const { mergeOtherTabProjects } = await freshStore()
    expect(mergeOtherTabProjects([project('open', 1)], [project('open', 2)], 'open').currentChangedElsewhere).toBe(true)
    expect(mergeOtherTabProjects([project('open', 1)], [project('open', 1)], 'open').currentChangedElsewhere).toBe(false)
  })
})

describe('project saves across tabs', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('adopts another tab’s write instead of overwriting it on the next save', async () => {
    const { useProjectStore } = await freshStore()
    const mine = useProjectStore.getState().createProject('Mine', workspace(['m']))
    const theirs = project('proj-other-tab', Date.now() + 1000, ['t'])
    const written = JSON.stringify({ currentProjectId: theirs.id, projects: [theirs, mine], recentProjectIds: [] })
    localStorage.setItem(LIST_KEY, written)
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY, newValue: written }))

    expect(useProjectStore.getState().currentProjectId).toBe(mine.id)
    expect(useProjectStore.getState().projects.map((entry) => entry.id)).toContain(theirs.id)

    useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))
    const stored = JSON.parse(localStorage.getItem(LIST_KEY) ?? '{}') as { projects: SavedProject[] }
    expect(stored.projects.map((entry) => entry.id)).toContain(theirs.id)
  })

  it('does not rewrite an unchanged workspace on autosave', async () => {
    const { useProjectStore } = await freshStore()
    const mine = useProjectStore.getState().createProject('Mine', workspace(['m']))
    const before = useProjectStore.getState().projects.find((entry) => entry.id === mine.id)!.updatedAt
    vi.spyOn(Date, 'now').mockReturnValue(before + 60_000)
    try {
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m']))
      expect(useProjectStore.getState().projects.find((entry) => entry.id === mine.id)!.updatedAt).toBe(before)

      useProjectStore.getState().saveCurrentWorkspace(workspace(['m']), { userSave: true })
      expect(useProjectStore.getState().projects.find((entry) => entry.id === mine.id)!.updatedAt).toBe(before + 60_000)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('drops the recovery snapshots to make room when storage is full, and says so', async () => {
    const { useProjectStore } = await freshStore()
    const { useUiStore } = await import('../uiStore')
    const { pushSnapshot, loadSnapshots } = await import('../snapshotHistory')
    useProjectStore.getState().createProject('Mine', workspace(['m']))
    pushSnapshot(workspace(['m']), 'x')
    const setItem = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === LIST_KEY && localStorage.getItem('design-studio-for-fastled-snapshots') !== null) {
        throw new DOMException('quota', 'QuotaExceededError')
      }
      setItem.call(this, key, value)
    })
    try {
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))
    } finally {
      spy.mockRestore()
    }
    expect(loadSnapshots('x')).toEqual([])
    const stored = JSON.parse(localStorage.getItem(LIST_KEY) ?? '{}') as { projects: SavedProject[] }
    expect(stored.projects[0].workspace.nodes.map((entry) => entry.id)).toEqual(['m', 'n'])
    expect(useUiStore.getState().statusText).toContain('dropped the oldest recovery snapshots')
  })

  // 2026-12-08: snapshots refill the room the list leaves, so near the limit
  // every snapshot tick was followed by the message and an empty Recover.
  it('drops only the oldest snapshots it must, and says so once a session', async () => {
    const { useProjectStore } = await freshStore()
    const { useUiStore } = await import('../uiStore')
    const { pushSnapshot, loadSnapshots } = await import('../snapshotHistory')
    useProjectStore.getState().createProject('Mine', workspace(['m']))
    for (const id of ['old', 'mid', 'new']) pushSnapshot(workspace([id]), 'x')
    const setItem = Storage.prototype.setItem
    // Room for the list beside two snapshots, not three.
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === LIST_KEY && loadSnapshots('x').length > 2) throw new DOMException('quota', 'QuotaExceededError')
      setItem.call(this, key, value)
    })
    try {
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))
      expect(loadSnapshots('x').map((entry) => entry.workspace.nodes[0].id)).toEqual(['new', 'mid'])
      expect(useUiStore.getState().statusText).toContain('dropped the oldest recovery snapshots')

      useUiStore.getState().setStatus('Ready', 'idle')
      pushSnapshot(workspace(['newer']), 'x')
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n', 'o']))
      expect(loadSnapshots('x').map((entry) => entry.workspace.nodes[0].id)).toEqual(['newer', 'new'])
      expect(useUiStore.getState().statusText).toBe('Ready')
    } finally {
      spy.mockRestore()
    }
  })

  it('says so when the list still does not fit', async () => {
    const { useProjectStore } = await freshStore()
    const { useUiStore } = await import('../uiStore')
    useProjectStore.getState().createProject('Mine', workspace(['m']))
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    try {
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))
    } finally {
      spy.mockRestore()
    }
    expect(useUiStore.getState().statusText).toContain('Browser storage is full')
    // The work is still held in memory.
    expect(useProjectStore.getState().projects[0].workspace.nodes.map((entry) => entry.id)).toEqual(['m', 'n'])
  })

  // Bug hunt 2026-12-27: the list took the other tab's save while the canvas
  // kept the older graph, and leaving the project wrote that graph over it.
  describe('when another tab saved the open project', () => {
    async function changedElsewhere() {
      const { useProjectStore } = await freshStore()
      const mine = useProjectStore.getState().createProject('Mine', workspace(['m']))
      const theirs = { ...mine, updatedAt: mine.updatedAt + 1000, workspace: workspace(['m', 'theirs']) }
      const written = JSON.stringify({ currentProjectId: mine.id, projects: [theirs], recentProjectIds: [] })
      window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY, newValue: written }))
      return { useProjectStore, id: mine.id }
    }
    const nodesOf = (projects: SavedProject[], id: string) =>
      projects.find((entry) => entry.id === id)?.workspace.nodes.map((entry) => entry.id)

    it.each([undefined, { userSave: true }])('an unedited canvas writes nothing over it (%o)', async (options) => {
      const { useProjectStore, id } = await changedElsewhere()
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m']), options)
      expect(useProjectStore.getState().projects).toHaveLength(1)
      expect(nodesOf(useProjectStore.getState().projects, id)).toEqual(['m', 'theirs'])
    })

    it('an edited canvas goes on in a copy, and both are kept', async () => {
      const { useProjectStore, id } = await changedElsewhere()
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'mine']))
      const { projects, currentProjectId } = useProjectStore.getState()
      expect(nodesOf(projects, id)).toEqual(['m', 'theirs'])
      expect(currentProjectId).not.toBe(id)
      expect(nodesOf(projects, currentProjectId)).toEqual(['m', 'mine'])
      // The next save goes into the same copy.
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'mine', 'more']))
      expect(useProjectStore.getState().projects).toHaveLength(2)
    })

    it('opening the project again shows the other tab\u2019s version, and edits save into it', async () => {
      const { useProjectStore, id } = await changedElsewhere()
      useProjectStore.getState().switchProject(id)
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'theirs', 'more']))
      expect(useProjectStore.getState().projects).toHaveLength(1)
    })
  })

  it('stamps a save after the one before it when the clock has gone back', async () => {
    const { useProjectStore } = await freshStore()
    const mine = useProjectStore.getState().createProject('Mine', workspace(['m']))
    vi.spyOn(Date, 'now').mockReturnValue(mine.updatedAt - 3_600_000)
    try {
      useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))
      useProjectStore.getState().renameProject(mine.id, 'Yours')
      expect(useProjectStore.getState().projects[0].updatedAt).toBe(mine.updatedAt + 2)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('writes nothing while startup is still reading the project', async () => {
    const { useProjectStore, holdWorkspaceSaves } = await freshStore()
    const mine = useProjectStore.getState().createProject('Mine', workspace(['m']))
    holdWorkspaceSaves(true)
    expect(useProjectStore.getState().saveCurrentWorkspace(workspace([]), { userSave: true })).toBe(false)
    expect(useProjectStore.getState().projects[0]).toEqual(mine)
    holdWorkspaceSaves(false)
    expect(useProjectStore.getState().saveCurrentWorkspace(workspace(['m', 'n']))).toBe(true)
  })
})
