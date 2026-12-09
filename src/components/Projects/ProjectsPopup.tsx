import { useEffect, useMemo } from 'react'
import { useUiStore } from '../../state/uiStore'
import { loadWorkspaceAfterParts, useGraphStore } from '../../state/graphStore'
import { withFreshBoardLink } from '../../state/peripherals/boardLinkCopy'
import { useBoardLinkKeyStore } from '../../state/peripherals/boardLinkKey'
import { useProjectStore } from '../../state/projectStore'
import { captureWorkspace, blankWorkspace } from '../../state/workspacePersistence'
import { nextDefaultProjectName } from '../../utils/projectFileIO'
import styles from './ProjectsPopup.module.css'
import { useModalFocus } from '../../hooks/useModalFocus'

function relativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return `${diffHour} hour${diffHour === 1 ? '' : 's'} ago`
  const diffDay = Math.round(diffHour / 24)
  return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`
}

export default function ProjectsPopup() {
  const closeProjects = useUiStore((s) => s.closeProjects)
  const dialogRef = useModalFocus<HTMLDivElement>(closeProjects)
  const setStatus = useUiStore((s) => s.setStatus)
  const requestConfirm = useUiStore((s) => s.requestConfirm)
  const requestNewProjectDecision = useUiStore((s) => s.requestNewProjectDecision)
  const requestPrompt = useUiStore((s) => s.requestPrompt)
  const projects = useProjectStore((s) => s.projects)
  const currentProjectId = useProjectStore((s) => s.currentProjectId)
  const createProject = useProjectStore((s) => s.createProject)
  const renameProject = useProjectStore((s) => s.renameProject)
  const deleteProject = useProjectStore((s) => s.deleteProject)
  const switchProject = useProjectStore((s) => s.switchProject)
  const refreshFromDisk = useProjectStore((s) => s.refreshFromDisk)
  const currentProject = projects.find((project) => project.id === currentProjectId) ?? projects[0]
  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt),
    [projects]
  )

  useEffect(() => {
    void refreshFromDisk()
  }, [refreshFromDisk])

  const loadProject = async (id: string) => {
    if (!currentProject) return
    useProjectStore.getState().saveCurrentWorkspace(captureWorkspace(useGraphStore.getState()))
    const next = useProjectStore.getState().projects.find((project) => project.id === id)
    if (!next) return
    // Embedded parts register first; a project from disk was never opened this
    // session. It becomes current only as its graph loads.
    if (!await loadWorkspaceAfterParts(next.workspace.nodes, next.workspace.edges, next.workspace, () => switchProject(id))) return
    useGraphStore.temporal.getState().clear()
    setStatus(`Opened project "${next.name}"`, 'success')
    closeProjects()
  }

  const createBlankProject = (saveCurrentFirst: boolean) => {
    const defaultName = nextDefaultProjectName(projects.map((project) => project.name))
    if (saveCurrentFirst && currentProject) {
      useProjectStore.getState().saveCurrentWorkspace(captureWorkspace(useGraphStore.getState()), { userSave: true })
    }
    const project = createProject(defaultName, blankWorkspace(), {
      replaces: saveCurrentFirst ? undefined : currentProject?.id,
    })
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.temporal.getState().clear()
    setStatus(`Created project "${project.name}"`, 'success')
    closeProjects()
  }

  const createBlank = () => {
    void (async () => {
      const decision = currentProject
        ? await requestNewProjectDecision(currentProject.name, 'creating a new project', 'a new blank project')
        : 'no'
      if (decision === 'cancel') return
      createBlankProject(decision === 'yes')
    })()
  }

  const duplicateCurrent = async () => {
    if (!currentProject) return
    const suggested = `${currentProject.name} Copy`
    const name = await requestPrompt({
      title: 'Duplicate project',
      message: 'Name for the duplicated project:',
      inputLabel: 'Project name',
      initialValue: suggested,
      confirmLabel: 'Duplicate',
    })
    if (name === null) return
    const workspace = structuredClone(captureWorkspace(useGraphStore.getState()))
    useProjectStore.getState().saveCurrentWorkspace(workspace)
    // The copy gets its own board link, so its boards and the original's never
    // accept each other's frames.
    const fresh = withFreshBoardLink(workspace)
    if (fresh) useBoardLinkKeyStore.getState().createKey(fresh.linkId)
    // A multi-board project keeps one upload target per board; the copy takes
    // all of them, not only the primary's.
    const project = createProject(name, fresh?.workspace ?? workspace, {
      uploadTargets: currentProject.uploadTargets,
    })
    await loadWorkspaceAfterParts(project.workspace.nodes, project.workspace.edges, project.workspace)
    useGraphStore.temporal.getState().clear()
    setStatus(`Duplicated into "${project.name}"`, 'success')
    closeProjects()
  }

  const rename = async (id: string, currentName: string) => {
    const next = await requestPrompt({
      title: 'Rename project',
      message: 'Rename project:',
      inputLabel: 'Project name',
      initialValue: currentName,
      confirmLabel: 'Rename',
    })
    if (next === null || !next.trim()) return
    // Naming a starter is keeping it, so it is no longer a draft.
    renameProject(id, next, { draft: false })
    setStatus('Project renamed', 'success')
  }

  const remove = async (id: string, name: string) => {
    const ok = await requestConfirm({
      title: 'Delete project?',
      message: `Delete project "${name}"? Its saved workspace will be removed from the switcher.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!ok) return
    // The list is kept newest first, and deleting the open project opens the
    // first that remains. It is deleted, and the next made current, only as
    // the next one's graph loads: see loadWorkspaceAfterParts.
    const successor = id === currentProjectId
      ? useProjectStore.getState().projects.find((project) => project.id !== id)
      : undefined
    if (successor) {
      if (!await loadWorkspaceAfterParts(successor.workspace.nodes, successor.workspace.edges, successor.workspace, () => {
        deleteProject(id)
      })) return
      useGraphStore.temporal.getState().clear()
    } else {
      deleteProject(id)
      if (id === currentProjectId) {
        useGraphStore.getState().loadGraph([], [])
        useGraphStore.temporal.getState().clear()
      }
    }
    // With no project left there is nothing for autosave to write into, so say
    // so outright — the menu bar now carries a standing warning too, but the
    // moment it becomes true is worth calling out.
    if (useProjectStore.getState().projects.length === 0) {
      setStatus(`Deleted project "${name}" — no project is open, so new work will not be saved until you create one`, 'info')
      return
    }
    setStatus(`Deleted project "${name}"`, 'success')
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) closeProjects() }}>
      <div ref={dialogRef} className={styles.popup} role="dialog" aria-modal="true" aria-label="Projects" tabIndex={-1}>
        <div className={styles.header}>
          <span>Projects</span>
          <button className={styles.closeBtn} onClick={closeProjects} title="Close" aria-label="Close">×</button>
        </div>
        <div className={styles.hint}>
          Named workspaces backed by the same save format as JSON export. The current project autosaves in place, and this list is ordered by most recent activity.
        </div>
        <div className={styles.actions}>
          <button className={styles.primaryBtn} onClick={createBlank}>New Project</button>
          <button className={styles.secondaryBtn} onClick={() => { void duplicateCurrent() }} disabled={!currentProject}>Duplicate Current</button>
        </div>
        <div className={styles.list}>
          {sortedProjects.map((project) => {
            const nodeCount = project.workspace.nodes.length
            const active = project.id === currentProjectId
            return (
              <div key={project.id} className={`${styles.row} ${active ? styles.rowActive : ''}`}>
                <div className={styles.rowInfo}>
                  <div className={styles.rowTitle}>
                    <span className={styles.rowName}>{project.name}</span>
                    {active && <span className={styles.badge}>Current</span>}
                  </div>
                  <span className={styles.rowMeta}>
                    {nodeCount} node{nodeCount === 1 ? '' : 's'} · updated {relativeTime(project.updatedAt)}
                  </span>
                </div>
                <div className={styles.rowActions}>
                  <button className={styles.actionBtn} onClick={() => loadProject(project.id)} disabled={active}>Open</button>
                  <button className={styles.actionBtn} onClick={() => { void rename(project.id, project.name) }}>Rename</button>
                  <button className={styles.deleteBtn} onClick={() => { void remove(project.id, project.name) }}>Delete</button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
