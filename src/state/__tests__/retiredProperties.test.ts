// @vitest-environment jsdom
// Older versions kept the Wi-Fi name and password on nodes. They are kept in
// the browser now, so a loaded or saved project holds neither.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedProject } from '../projectStore'
import type { StudioNode } from '../graphStore'
import { buildProjectSnapshot, parseProjectFile, serializeProject } from '../../utils/projectFileIO'

vi.mock('../../utils/backendClient', () => ({
  listProjects: vi.fn(),
  saveProjectToDisk: vi.fn(),
  deleteProjectFromDisk: vi.fn(),
}))

const node = (id: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'Clock', nodeType: 'RTCInput', category: 'input', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const old = () => ({ wifiSsid: 'old-name', wifiPassword: 'old-password', timeSource: 'NTP' })

const oldProject = (): SavedProject => ({
  id: 'proj-old', name: 'Old', createdAt: 1, updatedAt: 2,
  workspace: {
    nodes: [node('root', old())], edges: [],
    graphData: { g1: { nodes: [node('inner', old())], edges: [] } },
  },
})

const expectCurrentShape = (project: SavedProject) => {
  expect(project.workspace.nodes[0].data.properties).toEqual({ timeSource: 'NTP' })
  expect(project.workspace.graphData!.g1.nodes[0].data.properties).toEqual({ timeSource: 'NTP' })
}

describe('retired node properties', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('are not written to a project file', () => {
    const project = oldProject()
    expectCurrentShape(JSON.parse(serializeProject(project)) as SavedProject)
    expectCurrentShape(buildProjectSnapshot(project.workspace))
    expect(project).toEqual(oldProject())
  })

  it('are removed from an opened project file, which otherwise loads as saved', () => {
    const { project, dropped } = parseProjectFile(JSON.stringify(oldProject()), 'Old')
    expect(dropped).toBe(0)
    expectCurrentShape(project)
  })

  it('are removed from the projects this browser stored', async () => {
    localStorage.setItem('design-studio-for-fastled.projects.v1', JSON.stringify({
      currentProjectId: 'proj-old', projects: [oldProject()], recentProjectIds: [],
    }))
    const { useProjectStore } = await import('../projectStore')
    expectCurrentShape(useProjectStore.getState().projects[0])
  })

  it('are removed from a project listed from the Projects folder', async () => {
    vi.stubEnv('VITEST', '')
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.listProjects).mockResolvedValue({ projects: [oldProject()], unreadable: [] } as never)
    vi.mocked(backend.saveProjectToDisk).mockResolvedValue(true)
    const { useProjectStore } = await import('../projectStore')
    await useProjectStore.getState().refreshFromDisk({ startup: true })
    expectCurrentShape(useProjectStore.getState().projects[0])
  })
})
