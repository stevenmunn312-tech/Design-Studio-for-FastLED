// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/backendClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../utils/backendClient')>(),
  listPatterns: vi.fn(async () => null),
  listProjects: vi.fn(async () => null),
  savePatternToDisk: vi.fn(async () => true),
  saveProjectToDisk: vi.fn(async () => true),
  deletePatternFromDisk: vi.fn(),
  deleteProjectFromDisk: vi.fn(),
}))

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const refuse = async (_id: string, onRefused?: (reason: string) => void) => {
  onRefused?.('“Rig” could not be deleted: the file is in use.')
  return false
}

// Each test re-imports the stores, which takes seconds on a loaded machine.
describe('a delete the helper refuses', { timeout: 30_000 }, () => {
  beforeAll(async () => { await import('../projectStore') }, 60_000)
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    // Disk sync is read once at module load, so clear the flag before importing.
    vi.stubEnv('VITEST', '')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('keeps a project delete pending and says the file is in use', async () => {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.deleteProjectFromDisk).mockImplementation(refuse)
    const { useProjectStore } = await import('../projectStore')
    const { useUiStore } = await import('../uiStore')

    useProjectStore.getState().deleteProject('p1')
    await flush()

    expect(useUiStore.getState().statusLevel).toBe('error')
    expect(useUiStore.getState().statusText).toContain('in use')
    expect(Object.values(localStorage).join()).toMatch(/"pendingDeletes":\["p1"\]/)
  })

  it('keeps a pattern delete pending and says the file is in use', async () => {
    const backend = await import('../../utils/backendClient')
    vi.mocked(backend.deletePatternFromDisk).mockImplementation(refuse)
    await import('../graphStore')
    const { usePatternLibrary } = await import('../patterns/patternLibrary')
    const { useUiStore } = await import('../uiStore')
    usePatternLibrary.setState({ patterns: [] })

    await expect(usePatternLibrary.getState().deletePattern('a')).resolves.toBe(false)

    expect(useUiStore.getState().statusText).toContain('in use')
    expect(Object.values(localStorage).join()).toMatch(/"pendingDeletes":\["a"\]/)
  })
})
