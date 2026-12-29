// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersistedWorkspace } from '../workspacePersistence'
import type { StudioNode } from '../graphStore'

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

async function freshStore() {
  vi.resetModules()
  return import('../projectStore')
}

describe('projectStore', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('starts with no projects when storage is empty', async () => {
    const { useProjectStore } = await freshStore()
    const state = useProjectStore.getState()
    expect(state.projects).toHaveLength(0)
    expect(state.currentProjectId).toBe('')
    expect(state.recentProjectIds).toEqual([])
  })

  it('never mints a project from the legacy single-workspace autosave slot, and clears it', async () => {
    localStorage.setItem('design-studio-for-fastled-graph', JSON.stringify(workspace(['a', 'b'])))
    const { useProjectStore } = await freshStore()
    expect(useProjectStore.getState().projects).toHaveLength(0)
    expect(useProjectStore.getState().currentProjectId).toBe('')
    expect(localStorage.getItem('design-studio-for-fastled-graph')).toBeNull()
  })

  it('saves the current workspace and persists it', async () => {
    const { useProjectStore } = await freshStore()
    useProjectStore.getState().createProject('Main', workspace(['seed']))
    useProjectStore.getState().saveCurrentWorkspace(workspace(['frame']))

    const current = useProjectStore.getState().projects.find((project) => project.id === useProjectStore.getState().currentProjectId)
    expect(current?.workspace.nodes.map((entry) => entry.id)).toEqual(['frame'])

    const raw = JSON.parse(localStorage.getItem('design-studio-for-fastled.projects.v1') ?? '{}') as { projects?: Array<{ workspace?: PersistedWorkspace }> }
    expect(raw.projects?.[0].workspace?.nodes).toHaveLength(1)
  })

  it('saving with no current project is a no-op instead of minting one', async () => {
    const { useProjectStore } = await freshStore()
    useProjectStore.getState().saveCurrentWorkspace(workspace(['frame']))
    expect(useProjectStore.getState().projects).toHaveLength(0)
    expect(useProjectStore.getState().currentProjectId).toBe('')
  })

  it('clones saved workspaces so later mutations do not rewrite the project snapshot', async () => {
    const { useProjectStore } = await freshStore()
    useProjectStore.getState().createProject('Main', workspace(['seed']))
    const draft = workspace(['frame'])

    useProjectStore.getState().saveCurrentWorkspace(draft)
    draft.nodes[0].id = 'mutated'
    draft.nodes.push(node('extra'))

    const current = useProjectStore.getState().projects.find((project) => project.id === useProjectStore.getState().currentProjectId)
    expect(current?.workspace.nodes.map((entry) => entry.id)).toEqual(['frame'])
  })

  it('creates, renames, switches, and deletes projects', async () => {
    const { useProjectStore } = await freshStore()
    const main = useProjectStore.getState().createProject('Main', workspace(['main']))
    expect(useProjectStore.getState().recentProjectIds).toEqual([])

    const showA = useProjectStore.getState().createProject('Show A', workspace(['a']))
    expect(useProjectStore.getState().currentProjectId).toBe(showA.id)
    expect(useProjectStore.getState().projects.some((project) => project.id === showA.id)).toBe(true)
    expect(useProjectStore.getState().recentProjectIds).toEqual([main.id])

    useProjectStore.getState().renameProject(showA.id, 'Show Alpha')
    expect(useProjectStore.getState().projects.find((project) => project.id === showA.id)?.name).toBe('Show Alpha')

    const switched = useProjectStore.getState().switchProject(main.id)
    expect(switched?.id).toBe(main.id)
    expect(useProjectStore.getState().currentProjectId).toBe(main.id)
    expect(useProjectStore.getState().recentProjectIds).toEqual([showA.id])

    const nextActive = useProjectStore.getState().deleteProject(main.id)
    expect(useProjectStore.getState().projects).toHaveLength(1)
    expect(nextActive?.id).toBe(showA.id)
    expect(useProjectStore.getState().currentProjectId).toBe(showA.id)
    expect(useProjectStore.getState().recentProjectIds).toEqual([])
  })

  it('upserts an explicitly opened project by id and makes it current', async () => {
    const { useProjectStore } = await freshStore()
    const alpha = useProjectStore.getState().createProject('Alpha', workspace(['old']))

    const imported = {
      ...alpha,
      name: 'pg',
      updatedAt: alpha.updatedAt + 5000,
      workspace: workspace(['pg']),
    }

    const opened = useProjectStore.getState().upsertProject(imported)

    expect(opened.id).toBe(alpha.id)
    expect(useProjectStore.getState().projects.filter((project) => project.id === alpha.id)).toHaveLength(1)
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
    expect(useProjectStore.getState().projects.find((project) => project.id === alpha.id)?.name).toBe('pg')
    expect(useProjectStore.getState().projects.find((project) => project.id === alpha.id)?.workspace.nodes.map((entry) => entry.id)).toEqual(['pg'])
    expect(useProjectStore.getState().recentProjectIds).toEqual([])
  })

  it('opens a project file whose id is already here as a copy, leaving the original alone', async () => {
    const { useProjectStore } = await freshStore()
    const alpha = useProjectStore.getState().createProject('Alpha', workspace(['edited-since']))
    const fromFile = { ...alpha, updatedAt: alpha.updatedAt - 1000, workspace: workspace(['from-file']) }

    const opened = useProjectStore.getState().addOpenedProject(fromFile)

    expect(opened.id).not.toBe(alpha.id)
    expect(opened.name).toBe('Alpha 2')
    expect(useProjectStore.getState().currentProjectId).toBe(opened.id)
    const original = useProjectStore.getState().projects.find((project) => project.id === alpha.id)
    expect(original?.workspace.nodes.map((entry) => entry.id)).toEqual(['edited-since'])
    expect(opened.workspace.nodes.map((entry) => entry.id)).toEqual(['from-file'])
  })

  it('opens the project itself, not a copy, when the file is its own last save', async () => {
    const { useProjectStore } = await freshStore()
    const alpha = useProjectStore.getState().createProject('Alpha', workspace(['a']))
    useProjectStore.getState().createProject('Beta', workspace(['b']))

    const opened = useProjectStore.getState().addOpenedProject({ ...alpha })

    expect(opened.id).toBe(alpha.id)
    expect(opened.name).toBe('Alpha')
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
    expect(useProjectStore.getState().projects.map((project) => project.name).sort()).toEqual(['Alpha', 'Beta'])
  })

  it('has unsaved work only when the graph differs from the last save, or the project is a draft', async () => {
    const { useProjectStore, openProjectHasUnsavedWork } = await freshStore()
    useProjectStore.getState().createProject('Alpha', workspace(['a']))
    expect(openProjectHasUnsavedWork(workspace(['a']))).toBe(false)
    expect(openProjectHasUnsavedWork(workspace(['a', 'b']))).toBe(true)

    useProjectStore.getState().createProject('Starter', workspace(['s']), { draft: true })
    expect(openProjectHasUnsavedWork(workspace(['s']))).toBe(true)
  })

  it('opens a project file with a new id under its own id', async () => {
    const { useProjectStore } = await freshStore()
    useProjectStore.getState().createProject('Alpha', workspace(['a']))
    const opened = useProjectStore.getState().addOpenedProject({
      id: 'proj-from-elsewhere', name: 'Beta', createdAt: 1, updatedAt: 2, workspace: workspace(['b']),
    })
    expect(opened.id).toBe('proj-from-elsewhere')
    expect(opened.name).toBe('Beta')
    // Its saves name the version the file holds, so the helper does not refuse
    // one to that same file as coming from nowhere.
    expect(opened.diskBase).toBe(2)
  })

  it('deleting the last project leaves the workspace empty instead of minting a replacement', async () => {
    const { useProjectStore } = await freshStore()
    const only = useProjectStore.getState().createProject('Only', workspace(['x']))

    const nextActive = useProjectStore.getState().deleteProject(only.id)
    expect(nextActive).toBeNull()
    expect(useProjectStore.getState().projects).toHaveLength(0)
    expect(useProjectStore.getState().currentProjectId).toBe('')
    expect(useProjectStore.getState().recentProjectIds).toEqual([])

    // A reload must not resurrect it from the current-workspace snapshot either.
    const reloaded = await freshStore()
    expect(reloaded.useProjectStore.getState().projects).toHaveLength(0)
    expect(reloaded.useProjectStore.getState().currentProjectId).toBe('')
  })

  it('persists upload targets per project', async () => {
    const { useProjectStore } = await freshStore()
    const mainId = useProjectStore.getState().createProject('Main', workspace(['main'])).id

    useProjectStore.getState().setProjectUploadTarget('board-root', {
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })

    const showA = useProjectStore.getState().createProject('Show A', workspace(['a']), {
      uploadTargets: { 'board-root': {
        selectedFqbn: 'rp2040:rp2040:rpipico',
        selectedPort: 'COM9',
      } },
    })

    expect(showA.uploadTargets?.['board-root']).toEqual({
      selectedFqbn: 'rp2040:rp2040:rpipico',
      selectedPort: 'COM9',
    })

    useProjectStore.getState().switchProject(mainId)
    expect(useProjectStore.getState().projects.find((project) => project.id === mainId)?.uploadTargets?.['board-root']).toEqual({
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
    })

    const raw = JSON.parse(localStorage.getItem('design-studio-for-fastled.projects.v1') ?? '{}') as {
      projects?: Array<{ id: string; uploadTarget?: unknown; uploadTargets?: Record<string, { selectedFqbn: string; selectedPort: string }> }>
    }
    const saved = raw.projects?.find((project) => project.id === showA.id)
    expect(saved?.uploadTargets?.['board-root']).toEqual({
      selectedFqbn: 'rp2040:rp2040:rpipico',
      selectedPort: 'COM9',
    })
    expect(saved).not.toHaveProperty('uploadTarget')
  })

  it('keeps one upload target per board', async () => {
    const { useProjectStore } = await freshStore()
    const id = useProjectStore.getState().createProject('Rig', workspace(['main'])).id
    const target = (boardId: string) => useProjectStore.getState().projects
      .find((project) => project.id === id)?.uploadTargets?.[boardId]

    useProjectStore.getState().setProjectUploadTarget('board-root', { selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })
    useProjectStore.getState().setProjectUploadTarget('board-2', { selectedFqbn: 'rp2040:rp2040:rpipico', selectedPort: 'COM9' })

    expect(target('board-root')).toEqual({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })
    expect(target('board-2')).toEqual({ selectedFqbn: 'rp2040:rp2040:rpipico', selectedPort: 'COM9' })

    // A second board's target does not disturb the primary's, and the map
    // survives a reload.
    const reloaded = await freshStore()
    const project = reloaded.useProjectStore.getState().projects.find((entry) => entry.id === id)
    expect(project?.uploadTargets).toEqual({
      'board-root': { selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' },
      'board-2': { selectedFqbn: 'rp2040:rp2040:rpipico', selectedPort: 'COM9' },
    })
  })

  it('restores the current project from the small hint key when the full project blob stops persisting', async () => {
    const first = await freshStore()
    const store = first.useProjectStore
    const mainId = store.getState().createProject('Main', workspace(['main'])).id
    const showA = store.getState().createProject('Show A', workspace(['a']))

    const realSetItem = Storage.prototype.setItem
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'design-studio-for-fastled.projects.v1') throw new Error('quota')
      return realSetItem.call(this, key, value)
    })

    store.getState().switchProject(mainId)

    setItemSpy.mockRestore()

    const second = await freshStore()
    expect(second.useProjectStore.getState().currentProjectId).toBe(mainId)
    expect(second.useProjectStore.getState().projects.some((project) => project.id === showA.id)).toBe(true)
  })

  it('restores the latest current-project workspace from the dedicated snapshot when the full project blob is stale', async () => {
    const { useProjectStore } = await freshStore()
    useProjectStore.getState().createProject('Main', workspace(['seed']))
    useProjectStore.getState().saveCurrentWorkspace(workspace(['old']))

    const realSetItem = Storage.prototype.setItem
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'design-studio-for-fastled.projects.v1') throw new Error('quota')
      return realSetItem.call(this, key, value)
    })

    useProjectStore.getState().saveCurrentWorkspace(workspace(['new']))

    setItemSpy.mockRestore()

    const reloaded = await freshStore()
    const current = reloaded.useProjectStore.getState().projects.find(
      (project) => project.id === reloaded.useProjectStore.getState().currentProjectId,
    )
    expect(current?.workspace.nodes.map((entry) => entry.id)).toEqual(['new'])
  })

  it('reconstructs the current project from the dedicated snapshot when it never reached the project blob', async () => {
    const initial = await freshStore()
    const store = initial.useProjectStore

    const realSetItem = Storage.prototype.setItem
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'design-studio-for-fastled.projects.v1') throw new Error('quota')
      return realSetItem.call(this, key, value)
    })

    const pg = store.getState().createProject('pg', workspace(['pg']))

    setItemSpy.mockRestore()

    const reloaded = await freshStore()
    expect(reloaded.useProjectStore.getState().currentProjectId).toBe(pg.id)
    expect(reloaded.useProjectStore.getState().projects.some((project) => project.id === pg.id && project.name === 'pg')).toBe(true)
    const current = reloaded.useProjectStore.getState().projects.find(
      (project) => project.id === reloaded.useProjectStore.getState().currentProjectId,
    )
    expect(current?.workspace.nodes.map((entry) => entry.id)).toEqual(['pg'])
  })

  it('never resurrects a project named Main under any load-failure combination', async () => {
    // Legacy key present + empty blob + no snapshot: the exact refresh state
    // that used to mint a fresh "Main" project on every reload.
    localStorage.setItem('design-studio-for-fastled-graph', JSON.stringify(workspace(['ancient'])))
    localStorage.setItem('design-studio-for-fastled.projects.v1', 'not json')
    const { useProjectStore } = await freshStore()
    expect(useProjectStore.getState().projects).toHaveLength(0)
    expect(useProjectStore.getState().currentProjectId).toBe('')
  })

  it('clears legacy derived recents by starting the dedicated history empty', async () => {
    const alpha = {
      id: 'alpha',
      name: 'Alpha',
      createdAt: 100,
      updatedAt: 200,
      workspace: workspace(['alpha']),
    }
    const pg = {
      id: 'pg',
      name: 'pg',
      createdAt: 300,
      updatedAt: 400,
      workspace: workspace(['pg']),
    }

    localStorage.setItem('design-studio-for-fastled.projects.v1', JSON.stringify({
      currentProjectId: alpha.id,
      projects: [alpha, pg],
    }))

    const { useProjectStore } = await freshStore()
    expect(useProjectStore.getState().currentProjectId).toBe(alpha.id)
    expect(useProjectStore.getState().recentProjectIds).toEqual([])
  })

  it('tracks recent history separately from the saved project list', async () => {
    const { useProjectStore } = await freshStore()
    const alpha = useProjectStore.getState().createProject('Alpha', workspace(['alpha']))
    const pg = useProjectStore.getState().createProject('pg', workspace(['pg']))
    const beta = useProjectStore.getState().createProject('Beta', workspace(['beta']))

    expect(useProjectStore.getState().recentProjectIds).toEqual([pg.id, alpha.id])

    useProjectStore.getState().switchProject(alpha.id)
    expect(useProjectStore.getState().recentProjectIds).toEqual([beta.id, pg.id])
  })

  it('does not resurrect projects deleted from disk during refresh reconciliation', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const alpha = {
      id: 'alpha',
      name: 'Alpha',
      createdAt: 100,
      updatedAt: 300,
      workspace: workspace(['alpha']),
    }
    const pg = {
      id: 'pg',
      name: 'pg',
      createdAt: 200,
      updatedAt: 400,
      workspace: workspace(['pg']),
    }

    const { projects, projectsToSave } = reconcileProjectsFromDisk([alpha], [alpha, pg])

    expect(projects.map((project) => project.id)).toEqual(['alpha'])
    expect(projectsToSave).toEqual([])
  })

  it('keeps newer in-memory versions only for projects that still exist on disk', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const diskAlpha = {
      id: 'alpha',
      name: 'Alpha',
      createdAt: 100,
      updatedAt: 200,
      workspace: workspace(['old']),
    }
    const stateAlpha = {
      ...diskAlpha,
      updatedAt: 500,
      diskBase: 200,
      workspace: workspace(['new']),
    }

    const { projects, projectsToSave } = reconcileProjectsFromDisk([diskAlpha], [stateAlpha])

    expect(projects).toEqual([stateAlpha])
    expect(projectsToSave).toEqual([stateAlpha])
  })

  // 2026-10-30: a blank browser copy, stale because storage was full while the
  // helper was down, was stamped newer by an automatic edit and replaced a
  // 1.7 MB project on disk when the helper came back.
  it('never lets a copy edited from an older save replace the file, and keeps both', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const disk = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 500, workspace: workspace(['full']) }
    const stale = { ...disk, updatedAt: 900, diskBase: 200, workspace: workspace(['blank']) }

    const { projects, projectsToSave, keptCopies } = reconcileProjectsFromDisk([disk], [stale])

    expect(projects.find((project) => project.id === 'alpha')?.workspace).toEqual(workspace(['full']))
    expect(keptCopies).toHaveLength(1)
    expect(keptCopies[0]).toMatchObject({ name: 'Alpha (browser copy)', updatedAt: 900, workspace: workspace(['blank']) })
    expect(keptCopies[0].id).not.toBe('alpha')
    expect(projectsToSave).toEqual(keptCopies)
  })

  // 2026-10-30, Music Player 3: the copy was too old to carry any base.
  it('keeps a newer copy with no base beside the file, never over it', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const disk = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 500, workspace: workspace(['full']) }
    const unknown = { ...disk, updatedAt: 900, workspace: workspace(['blank']) }

    const { projects, keptCopies } = reconcileProjectsFromDisk([disk], [unknown])

    expect(projects.find((project) => project.id === 'alpha')?.workspace).toEqual(workspace(['full']))
    expect(keptCopies).toHaveLength(1)
    expect(keptCopies[0]).toMatchObject({ name: 'Alpha (browser copy)', workspace: workspace(['blank']) })
  })

  it('still saves a copy edited from the save the file holds', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const disk = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 500, workspace: workspace(['old']) }
    const edited = { ...disk, updatedAt: 900, diskBase: 500, workspace: workspace(['new']) }

    const { projects, projectsToSave, keptCopies } = reconcileProjectsFromDisk([disk], [edited])

    expect(projects).toEqual([edited])
    expect(projectsToSave).toEqual([edited])
    expect(keptCopies).toEqual([])
  })

  it('stamps a copy taken from disk with the version it came from', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const disk = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 500, workspace: workspace(['alpha']) }
    expect(reconcileProjectsFromDisk([disk], []).projects[0].diskBase).toBe(500)
  })

  it('keeps projects whose write the helper never acknowledged, even against an empty folder', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const local = [
      { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 200, workspace: workspace(['alpha']) },
      { id: 'beta', name: 'Beta', createdAt: 100, updatedAt: 200, workspace: workspace(['beta']) },
    ]

    // A browser-only session: every saveProjectToDisk failed, so both ids are
    // still journalled. An empty Projects/ folder must not read as "deleted".
    const { projects, projectsToSave } = reconcileProjectsFromDisk([], local, ['alpha', 'beta'])

    expect(projects.map((project) => project.id).sort()).toEqual(['alpha', 'beta'])
    expect(projectsToSave.map((project) => project.id).sort()).toEqual(['alpha', 'beta'])
  })

  it('still drops an unjournalled project that is missing from disk', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const alpha = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 200, workspace: workspace(['alpha']) }
    const gone = { id: 'gone', name: 'Gone', createdAt: 100, updatedAt: 200, workspace: workspace(['gone']) }

    const { projects } = reconcileProjectsFromDisk([alpha], [alpha, gone], ['alpha'])

    expect(projects.map((project) => project.id)).toEqual(['alpha'])
  })

  it('suppresses a disk entry whose deletion has not been acknowledged yet', async () => {
    const { reconcileProjectsFromDisk } = await freshStore()
    const alpha = { id: 'alpha', name: 'Alpha', createdAt: 100, updatedAt: 200, workspace: workspace(['alpha']) }
    const doomed = { id: 'doomed', name: 'Doomed', createdAt: 100, updatedAt: 200, workspace: workspace(['doomed']) }

    const { projects } = reconcileProjectsFromDisk([alpha, doomed], [alpha, doomed], [], ['doomed'])

    expect(projects.map((project) => project.id)).toEqual(['alpha'])
  })
})
