import type { StudioNode, StudioEdge, WorkspaceExtras } from './graphStore'
import type { GraphState } from './graphStoreTypes'
import type { PerformanceDeckConfig } from './player/performanceDeck'
import type { BuildProfile } from '../build/buildProfile'
import { captureMusicLibrary } from './player/musicLibraryPersistence'
import type { PersistedMusicEntry } from './player/musicLibraryPersistence'
import type { DisplayDocumentRegistry } from './displays/displayDocument'
import type { SavedParts } from '../build/parts/savedParts'
import { collectSavedParts } from '../build/parts/signedParts'
import { stripRuntimeFields } from './runtimeFields'
import { withPanicRestored } from './panicValues'

/** The full workspace shape that needs to persist across autosave, project
 *  switches, JSON export/import, and rolling recovery snapshots. */
export interface PersistedWorkspace {
  nodes: StudioNode[]
  edges: StudioEdge[]
  graphData?: WorkspaceExtras['graphData']
  graphs?: WorkspaceExtras['graphs']
  activeGraphId?: string
  buildProfile?: BuildProfile
  /** Whether this workspace's FormulaPattern/FieldFormula/Code nodes are
   *  allowed to evaluate their preview logic. `graphStore.loadGraph`
   *  believes it as given, so every path a workspace arrives by forces it false unless the content was made here;
   *  see the trust rule in docs/development/patterns/graph-and-nodes.md. */
  trusted?: boolean
  /** Performance Control Deck: pinned controls, parameter scenes, and
   *  MIDI/keyboard bindings. Missing = an empty deck — pre-existing saves,
   *  share links, and JSON imports created before this field all fall back
   *  safely via `normalizeDeckConfig`. */
  performanceDeck?: PerformanceDeckConfig
  /** Music Library analysis/show metadata. The corresponding audio blobs are
   *  browser-local IndexedDB records keyed by each entry id. */
  musicLibrary?: PersistedMusicEntry[]
  /** Declarative custom-display documents, keyed by their stable display id.
   * Missing means an empty registry for workspaces saved before this field. */
  displayDocuments?: DisplayDocumentRegistry
  /** The parts the hardware nodes use, by id: the revision each was built
   *  with and, for a downloaded part, its signed envelope. Written by
   *  `captureWorkspace`; read on load by `registerEmbeddedParts`
   *  (build/parts/signedParts.ts). Missing = bundled parts only. */
  parts?: SavedParts
}

export function blankWorkspace(): PersistedWorkspace {
  return { nodes: [], edges: [] }
}

/**
 * Whether a workspace holds anything someone made. The Board node does not
 * count: every root graph carries one whether or not a board was chosen.
 */
export function hasAuthoredWorkspaceContent(state: Pick<PersistedWorkspace, 'nodes' | 'graphData'>): boolean {
  const hasAuthoredNode = (node: StudioNode) => node.data.nodeType !== 'Board'
  return state.nodes.some(hasAuthoredNode)
    || Object.values(state.graphData ?? {}).some((graph) => graph.nodes.some(hasAuthoredNode))
}

export function cloneWorkspace(workspace: PersistedWorkspace): PersistedWorkspace {
  // The one place a workspace is copied for persistence, so the one place
  // React Flow's runtime fields are removed (runtimeFields.ts).
  return structuredClone(stripRuntimeFields(workspace))
}

// Copies `captureWorkspace` has made and nothing has stored yet.
const freshCopies = new WeakSet<PersistedWorkspace>()

/**
 * A copy of `workspace` for the caller to keep. A workspace that came
 * straight from `captureWorkspace` is that copy already and is handed over
 * as it is, once; anything else, or the same one a second time, is copied.
 * An autosave used to copy a large project twice, a frame's worth of work
 * each time.
 */
export function ownedWorkspace(workspace: PersistedWorkspace): PersistedWorkspace {
  return freshCopies.delete(workspace) ? workspace : cloneWorkspace(workspace)
}

export function captureWorkspace(
  live: Pick<PersistedWorkspace, 'nodes' | 'edges' | 'graphData' | 'graphs' | 'activeGraphId' | 'buildProfile' | 'trusted' | 'performanceDeck' | 'displayDocuments'>
    & Partial<Pick<GraphState, 'panicRestoreValues'>>
): PersistedWorkspace {
  // PANIC lasts only for the session; a save keeps the values it holds back.
  const state = withPanicRestored(live)
  const allNodes = [...state.nodes, ...Object.values(state.graphData ?? {}).flatMap((graph) => graph.nodes)]
  const copy = cloneWorkspace({
    nodes: state.nodes,
    edges: state.edges,
    graphData: state.graphData,
    graphs: state.graphs,
    activeGraphId: state.activeGraphId,
    buildProfile: state.buildProfile,
    trusted: state.trusted,
    performanceDeck: state.performanceDeck,
    displayDocuments: state.displayDocuments,
    musicLibrary: captureMusicLibrary(),
    parts: collectSavedParts(allNodes),
  })
  freshCopies.add(copy)
  return copy
}
