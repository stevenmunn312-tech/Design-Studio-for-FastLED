// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedProject } from '../projectStore'
import type { StudioNode } from '../graphStore'

vi.mock('../../utils/backendClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../utils/backendClient')>(),
  listProjects: vi.fn(),
  saveProjectToDisk: vi.fn(),
}))

function project(patternCount: number, updatedAt: number): SavedProject {
  return {
    id: 'collection-project', name: 'Collection', createdAt: 1, updatedAt,
    workspace: {
      nodes: [{
        id: 'collection', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          label: 'Pattern Collection', nodeType: 'PatternCollection', category: 'show',
          properties: { patternIds: Array.from({ length: patternCount }, (_, i) => `pattern-${i}`) },
          inputs: [], outputs: [],
        },
      } as StudioNode],
      edges: [],
    },
  }
}

const listing = (projects: unknown[], unreadable: { file?: string; id?: string }[] = []) => ({ projects, unreadable })

const LIST_KEY = 'design-studio-for-fastled.projects.v1'
const HINT_KEY = 'design-studio-for-fastled.current-project.v1'

describe('project pending-save replay', () => {
  beforeAll(async () => { await import('../projectStore') }, 60_000)
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    vi.stubEnv('VITEST', '')
  })
  afterEach(() => vi.unstubAllEnvs())

  async function loadPending(local: SavedProject, disk: SavedProject) {
    localStorage.setItem('design-studio-for-fastled.projects.v1', JSON.stringify({
      currentProjectId: local.id, projects: [local], recentProjectIds: [],
    }))
    localStorage.setItem('design-studio-for-fastled.projects-sync.v1', JSON.stringify({
      pendingUpserts: [local.id], pendingDeletes: [],
    }))
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.listProjects).mockResolvedValue(listing([disk]))
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(true)
    const { useProjectStore } = await import('../projectStore')
    await useProjectStore.getState().refreshFromDisk({ startup: true })
    return { backend, saved: useProjectStore.getState().projects[0] }
  }

  it('leaves a Projects-folder entry it cannot load out of the list, and repairs a node with no position', async () => {
    localStorage.setItem('design-studio-for-fastled.projects.v1', JSON.stringify({
      currentProjectId: '', projects: [], recentProjectIds: [],
    }))
    const backend = await import('../../utils/backendClient')
    const good = project(1, 50)
    const unplaced: Record<string, unknown> = { ...good.workspace.nodes[0] }
    delete unplaced.position
    vi.mocked(backend.listProjects).mockResolvedValue(listing([
      { ...good, workspace: { ...good.workspace, nodes: [unplaced] } },
      { id: 'no-workspace', name: 'Broken', createdAt: 1, updatedAt: 1 },
      { name: 'No id', createdAt: 1, updatedAt: 1, workspace: { nodes: [], edges: [] } },
      'not a project',
    ]))
    const { useProjectStore } = await import('../projectStore')
    await useProjectStore.getState().refreshFromDisk()

    const projects = useProjectStore.getState().projects
    expect(projects.map((entry) => entry.id)).toEqual(['collection-project'])
    expect(projects[0].workspace.nodes[0].position).toEqual({ x: 0, y: 0 })
  })

  it.each([100, 200])('keeps 23 disk patterns instead of replaying a stale three-pattern cache (disk revision %i)', async (revision) => {
    const disk = project(23, revision)
    const { backend, saved } = await loadPending(project(3, 100), disk)
    expect(backend.saveProjectToDisk).not.toHaveBeenCalled()
    expect(saved).toEqual({ ...disk, diskBase: revision })
    expect(localStorage.getItem('design-studio-for-fastled.projects-sync.v1')).toBeNull()
  })

  it('still retries a genuinely newer browser workspace', async () => {
    const local = { ...project(23, 200), diskBase: 100 }
    const { backend, saved } = await loadPending(local, project(3, 100))
    expect(backend.saveProjectToDisk).toHaveBeenCalledExactlyOnceWith(project(23, 200), { baseUpdatedAt: 100 })
    expect(saved).toEqual({ ...local, diskBase: 200 })
  })

  // 2026-10-30, Music Player 3: a copy with no base, newer only by its clock.
  it('never retries a newer copy that cannot name its base over the file', async () => {
    const disk = project(23, 100)
    const { backend } = await loadPending(project(0, 200), disk)
    expect(backend.saveProjectToDisk).not.toHaveBeenCalledWith(expect.objectContaining({ id: disk.id }), expect.anything())
    const { useProjectStore } = await import('../projectStore')
    const projects = useProjectStore.getState().projects
    expect(projects.find((entry) => entry.id === disk.id)?.workspace).toEqual(disk.workspace)
    expect(projects.some((entry) => entry.name === 'Collection (browser copy)')).toBe(true)
  })

  it('says so when a save reaches neither the helper nor the browser', async () => {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(false)
    const { useProjectStore } = await import('../projectStore')
    const { useUiStore } = await import('../uiStore')
    const created = useProjectStore.getState().createProject('Big', project(3, 1).workspace)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useProjectStore.getState().saveCurrentWorkspace(project(23, 2).workspace)
      await vi.waitFor(() => expect(useUiStore.getState().statusText).toMatch(/^Not saved: this browser’s storage is full and the build tools/))
    } finally {
      setItem.mockRestore()
    }
    expect(useProjectStore.getState().currentProjectId).toBe(created.id)
  })

  // 2026-12-08: the desktop app's project files outgrew its WebView's storage
  // and the red storage-full warning came back every 30 s while every save
  // was reaching the Projects folder.
  it('does not warn that browser storage is full while the helper keeps the files', async () => {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.listProjects).mockResolvedValue(listing([]))
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(true)
    const { useProjectStore } = await import('../projectStore')
    const { useUiStore } = await import('../uiStore')
    await useProjectStore.getState().refreshFromDisk()
    useProjectStore.getState().createProject('Big', project(3, 1).workspace)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useUiStore.getState().setStatus('', 'info')
      useProjectStore.getState().saveCurrentWorkspace(project(23, 2).workspace)
      await vi.waitFor(() => expect(backend.saveProjectToDisk).toHaveBeenCalledWith(
        expect.objectContaining({ workspace: project(23, 2).workspace }), expect.anything()))
      expect(useUiStore.getState().statusText).not.toMatch(/storage is full/)

      // The helper gone, the same save is said to be at risk again.
      vi.mocked(backend.saveProjectToDisk).mockResolvedValue(false)
      useProjectStore.getState().saveCurrentWorkspace(project(24, 3).workspace)
      await vi.waitFor(() => expect(useUiStore.getState().statusText).toMatch(/storage is full/))
    } finally {
      setItem.mockRestore()
    }
  })

  // The helper refuses a save whose base is older than the file. Two autosaves
  // in flight together must not trip it: the second descends from the first.
  it('sends each save the base it was edited from, counting its own unacknowledged saves', async () => {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.saveProjectToDisk).mockReturnValue(new Promise(() => {}))
    const { useProjectStore } = await import('../projectStore')
    useProjectStore.getState().createProject('Quick', project(1, 1).workspace)
    useProjectStore.getState().saveCurrentWorkspace(project(2, 1).workspace)
    const calls = vi.mocked(backend.saveProjectToDisk).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[0][1]?.baseUpdatedAt).toBeUndefined()
    expect(calls[1][1]?.baseUpdatedAt).toBe(calls[0][0].updatedAt)
    expect(calls[1][0]).not.toHaveProperty('diskBase')
  })

  // Review 2026-11-18: the helper wrote save 200, the tab reloaded before the
  // reply, and an edit at 300 was still in the browser. The file is this
  // browser's own save, so 300 descends from it and replaces it.
  it('takes a save the tab sent but never heard back about as its base after a reload', async () => {
    const backend = await import('../../utils/backendClient')
    const first = await import('../projectStore')
    vi.mocked(backend.saveProjectToDisk).mockReturnValue(new Promise(() => {}))
    const now = vi.spyOn(Date, 'now').mockReturnValue(200)
    const created = first.useProjectStore.getState().createProject('Quick', project(1, 1).workspace)
    const sent = vi.mocked(backend.saveProjectToDisk).mock.calls[0][0]
    now.mockReturnValue(300)
    first.useProjectStore.getState().saveCurrentWorkspace(project(2, 1).workspace)
    now.mockRestore()
    const local = first.useProjectStore.getState().projects.find((entry) => entry.id === created.id)!
    expect([sent.updatedAt, local.updatedAt]).toEqual([200, 300])

    vi.resetModules()
    vi.clearAllMocks()
    const reloaded = await import('../../utils/backendClient')
    vi.mocked(reloaded.listProjects).mockResolvedValue(listing([sent]))
    vi.mocked(reloaded.saveProjectToDisk).mockResolvedValue(true)
    const { useProjectStore } = await import('../projectStore')
    expect(await useProjectStore.getState().refreshFromDisk()).toEqual([])
    const projects = useProjectStore.getState().projects
    expect(projects.map((entry) => entry.name)).toEqual(['Quick'])
    expect(projects[0].workspace).toEqual(local.workspace)
    expect(vi.mocked(reloaded.saveProjectToDisk)).toHaveBeenCalledWith(
      expect.objectContaining({ id: created.id, updatedAt: local.updatedAt }),
      expect.objectContaining({ baseUpdatedAt: sent.updatedAt }),
    )
  })

  // The 2026-10-30 loss: newer by its clock, but edited from an older save.
  it('keeps a stale-based browser workspace beside the file instead of over it', async () => {
    const local = { ...project(0, 900), diskBase: 50 }
    const disk = project(23, 100)
    const backend = (await loadPending(local, disk)).backend
    const { useProjectStore } = await import('../projectStore')
    const projects = useProjectStore.getState().projects
    expect(projects.find((entry) => entry.id === disk.id)?.workspace).toEqual(disk.workspace)
    expect(projects.map((entry) => entry.name)).toContain('Collection (browser copy)')
    expect(vi.mocked(backend.saveProjectToDisk).mock.calls.map(([saved]) => saved.id)).not.toContain(disk.id)
  })

  const named = (id: string, updatedAt: number): SavedProject => {
    const base = project(1, updatedAt)
    return { ...base, id, name: id, diskBase: updatedAt,
      workspace: { ...base.workspace, nodes: [{ ...base.workspace.nodes[0], id: `node-${id}` }] } }
  }

  /** A tab with A on its canvas and B beside it, both on disk. */
  async function openWithTwo() {
    localStorage.setItem(LIST_KEY, JSON.stringify({ currentProjectId: 'A', projects: [named('A', 100), named('B', 90)], recentProjectIds: [] }))
    localStorage.setItem(HINT_KEY, '"A"')
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('A', 100), named('B', 90)]))
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(true)
    const { useProjectStore } = await import('../projectStore')
    await useProjectStore.getState().refreshFromDisk({ startup: true })
    return { backend, store: useProjectStore }
  }

  // Bug hunt 2026-12-26: the Projects popup refreshes the list, and took the
  // open project from a hint every tab shares.
  it('stays on the project this canvas shows when another tab opened a different one', async () => {
    const { backend, store } = await openWithTwo()
    localStorage.setItem(HINT_KEY, '"B"')
    await store.getState().refreshFromDisk()
    expect(store.getState().currentProjectId).toBe('A')

    store.getState().saveCurrentWorkspace(project(5, 1).workspace)
    expect(vi.mocked(backend.saveProjectToDisk).mock.calls.map(([saved]) => saved.id)).toEqual(['A'])
    expect(store.getState().projects.find((entry) => entry.id === 'B')?.workspace).toEqual(named('B', 90).workspace)
  })

  // The list took the newer file while the canvas kept the older graph, so
  // the next autosave named the newer file as its base and replaced it.
  it.each([['unedited', false], ['edited', true]])('never saves an %s canvas over a save made elsewhere', async (_label, edited) => {
    const { backend, store } = await openWithTwo()
    const { useUiStore } = await import('../uiStore')
    if (edited) {
      vi.mocked(backend.saveProjectToDisk).mockResolvedValue(false)
      store.getState().saveCurrentWorkspace(project(2, 1).workspace)
      vi.mocked(backend.saveProjectToDisk).mockClear()
    }
    // The helper's rule: a base older than the file is refused.
    const elsewhere = 200
    vi.mocked(backend.saveProjectToDisk).mockImplementation(async (saved, options) => {
      if (saved.id !== 'A' || (options?.baseUpdatedAt ?? -1) >= elsewhere) return true
      options?.onConflict?.()
      return false
    })
    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('A', elsewhere), named('B', 95)]))
    await store.getState().refreshFromDisk()
    expect(useUiStore.getState().statusText).toMatch(/saved somewhere else/)
    expect(store.getState().projects.find((entry) => entry.id === 'A')?.diskBase).toBe(100)
    expect(store.getState().projects.find((entry) => entry.id === 'B')?.updatedAt).toBe(95)

    for (const count of [5, 6, 7]) {
      store.getState().saveCurrentWorkspace(project(count, 1).workspace)
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
    const bases = vi.mocked(backend.saveProjectToDisk).mock.calls
      .filter(([saved]) => saved.id === 'A').map(([, options]) => options?.baseUpdatedAt)
    expect(bases.length).toBeGreaterThanOrEqual(3)
    expect(new Set(bases)).toEqual(new Set([100]))

    // The next load keeps the file and the canvas's own version.
    await store.getState().refreshFromDisk({ startup: true })
    const projects = store.getState().projects
    expect(projects.find((entry) => entry.id === 'A')?.workspace).toEqual(named('A', elsewhere).workspace)
    expect(projects.find((entry) => entry.name === 'A (browser copy)')?.workspace).toEqual(project(7, 1).workspace)
  })

  it('keeps the open project when its file is gone, and still drops others', async () => {
    const { backend, store } = await openWithTwo()
    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('B', 90)]))
    await store.getState().refreshFromDisk()
    expect(store.getState().currentProjectId).toBe('A')
    expect(store.getState().projects.map((entry) => entry.id).sort()).toEqual(['A', 'B'])

    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('A', 100)]))
    await store.getState().refreshFromDisk()
    expect(store.getState().projects.map((entry) => entry.id)).toEqual(['A'])
  })

  it('opens the hinted project at startup', async () => {
    const { store } = await openWithTwo()
    localStorage.setItem(HINT_KEY, '"B"')
    await store.getState().refreshFromDisk({ startup: true })
    expect(store.getState().currentProjectId).toBe('B')
  })

  it.each([
    ['a known id', { file: 'B.fastled-project.json', id: 'B' }],
    ['an unknown id', { file: 'B.fastled-project.json' }],
  ])('keeps the browser copy of a project whose file could not be read, with %s', async (_label, unread) => {
    const { backend, store } = await openWithTwo()
    const { useUiStore } = await import('../uiStore')
    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('A', 100)], [unread]))
    await store.getState().refreshFromDisk()
    expect(store.getState().projects.find((entry) => entry.id === 'B')?.workspace).toEqual(named('B', 90).workspace)
    expect(backend.saveProjectToDisk).not.toHaveBeenCalled()
    expect(useUiStore.getState().statusText).toMatch(/could not be read/)
  })

  it('takes the newer of two files that hold one project', async () => {
    const { backend, store } = await openWithTwo()
    vi.mocked(backend.listProjects).mockResolvedValue(listing([named('A', 100), named('B', 300), named('B', 90)]))
    await store.getState().refreshFromDisk()
    expect(store.getState().projects.find((entry) => entry.id === 'B')?.updatedAt).toBe(300)
  })

  it('does not name a save that never landed as the base of the next one', async () => {
    const { backend, store } = await openWithTwo()
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(false)
    store.getState().saveCurrentWorkspace(project(2, 1).workspace)
    await new Promise((resolve) => setTimeout(resolve, 2))
    vi.mocked(backend.saveProjectToDisk).mockClear()
    store.getState().saveCurrentWorkspace(project(3, 1).workspace)
    expect(vi.mocked(backend.saveProjectToDisk).mock.calls[0][1]?.baseUpdatedAt).toBe(100)
  })
})

describe('a project opened by hand from a file', () => {
  beforeAll(async () => { await import('../projectStore') }, 60_000)
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    vi.stubEnv('VITEST', '')
  })
  afterEach(() => vi.unstubAllEnvs())

  async function open(folder: ReturnType<typeof listing> | null) {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.listProjects).mockResolvedValue(folder)
    // The helper refuses a save with no base over an existing file.
    vi.mocked(backend.saveProjectToDisk).mockImplementation(async (_project, options) => {
      if (options?.baseUpdatedAt !== undefined) return true
      options?.onConflict?.()
      return false
    })
    const { useProjectStore } = await import('../projectStore')
    useProjectStore.getState().addOpenedProject(project(3, 200))
    await new Promise((resolve) => setTimeout(resolve, 20))
    return { backend, store: useProjectStore }
  }

  it('claims no base over another version in the Projects folder, even an older one', async () => {
    const { backend, store } = await open(listing([project(23, 100)]))
    expect(backend.saveProjectToDisk).toHaveBeenCalledExactlyOnceWith(project(3, 200), expect.objectContaining({ baseUpdatedAt: undefined }))
    expect(store.getState().projects[0].diskBase).not.toBe(200)
  })

  it('saves over the very file it was opened from', async () => {
    const { backend } = await open(listing([project(3, 200)]))
    expect(backend.saveProjectToDisk).toHaveBeenCalledExactlyOnceWith(project(3, 200), expect.objectContaining({ baseUpdatedAt: 200 }))
  })

  it('writes nothing while the folder cannot be read, then keeps both on reload', async () => {
    const { backend, store } = await open(null)
    expect(backend.saveProjectToDisk).not.toHaveBeenCalled()
    vi.mocked(backend.listProjects).mockResolvedValue(listing([project(23, 100)]))
    await store.getState().refreshFromDisk({ startup: true })
    expect(backend.saveProjectToDisk).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'collection-project' }), expect.anything())
    expect(store.getState().projects.some((entry) => entry.name === 'Collection (browser copy)')).toBe(true)
  })
})
