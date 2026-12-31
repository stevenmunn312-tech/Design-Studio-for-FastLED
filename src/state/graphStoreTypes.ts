/*
 * The graph store's types: nodes, edges, graph content, workspace extras and
 * the store's state and actions.
 * Split from graphStore.ts, which still exports the public names.
 */
import { type Node, type Edge, type NodeChange, type EdgeChange, type Connection } from '@xyflow/react'
import type { NodeCategory } from '../types'
import type { SavedPattern } from './patterns/patternLibrary'
import { type BuildProfile } from '../build/buildProfile'
import { type CustomBoardDefinition, type CustomBoardIssue } from '../build/boards/customBoard'
import { type PerformanceDeckConfig, type MidiBinding, type KeyBinding } from './player/performanceDeck'
import { type PersistedMusicEntry } from './player/musicLibraryPersistence'
import { type DisplayDocument, type DisplayDocumentRegistry } from './displays/displayDocument'
import { type IrRemoteButton } from './peripherals/irRemote'
import type { SavedParts } from '../build/parts/savedParts'

export interface StudioNodeData extends Record<string, unknown> {
  label: string
  nodeType: string
  category: NodeCategory
  properties: Record<string, unknown>
  /** Canvas-only presentation state; collapsed nodes keep their graph ports. */
  minimized?: boolean
  /** Canvas property sockets; wired inputs remain visible regardless of this list. */
  exposedInputs?: string[]
  /** Canvas-only: draw every output of a node that folds some (`outputFolding.ts`). */
  showAllOutputs?: boolean
}

export type StudioNode = Node<StudioNodeData>

export type StudioEdge = Edge

/** The implicit top-level graph that owns the MatrixOutput. */
export const ROOT_GRAPH_ID = 'root'

export interface GraphMeta {
  id: string
  name: string
  /** Present when this group came from a saved Pattern Library entry. */
  sourcePatternId?: string
}

export interface GraphContent { nodes: StudioNode[]; edges: StudioEdge[] }

/** The pieces of the multi-graph workspace that must survive save/restore on
 *  top of the active `nodes`/`edges` — without these, every group's subgraph
 *  (and thus its preview and codegen) is lost on reload. */
export interface WorkspaceExtras {
  graphData?: Record<string, GraphContent>
  graphs?: Record<string, GraphMeta>
  activeGraphId?: string
  buildProfile?: BuildProfile
  /** See `PersistedWorkspace.trusted` (workspacePersistence.ts). */
  trusted?: boolean
  /** See `PersistedWorkspace.performanceDeck` (workspacePersistence.ts). */
  performanceDeck?: PerformanceDeckConfig
  /** JSON-safe Music Library metadata. Audio bytes are stored separately in
   *  IndexedDB so project autosaves do not exceed localStorage quotas. */
  musicLibrary?: PersistedMusicEntry[]
  displayDocuments?: DisplayDocumentRegistry
  /** See `PersistedWorkspace.parts` (workspacePersistence.ts). */
  parts?: SavedParts
}

export interface GraphState {
  // The active graph being edited. Kept at the top level so every existing
  // consumer (`s.nodes`, `s.edges`) and action is unchanged.
  nodes: StudioNode[]
  edges: StudioEdge[]
  selectedNodeId: string | null
  /** Holds one or more copied nodes plus the edges wiring them together
   *  (internal edges only — boundary edges to nodes outside the copy aren't
   *  carried along). `fromUntrusted` marks a copy taken in an untrusted
   *  project, so pasting it elsewhere cannot launder unknown code into a
   *  trusted one. */
  clipboard: {
    nodes: StudioNode[]
    edges: StudioEdge[]
    fromUntrusted?: boolean
    /** What the nodes refer to, for a paste into another project, and which
     *  load of a workspace they were copied from. */
    carried?: {
      workspaceLoadCount: number
      groups: Record<string, GraphContent>
      graphs: Record<string, GraphMeta>
      displayDocuments: DisplayDocumentRegistry
    }
  } | null

  // ── Multi-graph workspace (ADR 0001, Phase 1) ──────────────────────────
  activeGraphId: string
  /** Metadata for every graph: the root plus each pattern group. */
  graphs: Record<string, GraphMeta>
  /** Stored content for every graph EXCEPT the active one (which lives in
   *  `nodes`/`edges` above). */
  graphData: Record<string, GraphContent>

  // ── Trust boundary (docs/development/patterns/graph-and-nodes.md) ───────
  /** Whether the active workspace's FormulaPattern/FieldFormula/Code nodes may
   *  evaluate their preview logic. Load paths start content from elsewhere
   *  (share link, import, project file) at `false` whatever it claims; the
   *  trust subscription below then trusts it whenever everything in it is
   *  already known on this machine (patternTrust.ts), and pattern drops and
   *  pastes set `false` only when they bring something unknown in. */
  trusted: boolean
  /** Explicitly trust the active workspace (the "Trust it" action), which
   *  also remembers its content on this machine for good. */
  setTrusted: (trusted: boolean) => void

  /** Project-specific physical hardware/build facts for Build Diagram. */
  buildProfile?: BuildProfile
  setBuildProfile: (profile: BuildProfile | undefined) => void
  updateBuildProfile: (updater: (profile: BuildProfile | undefined) => BuildProfile | undefined) => void

  // ── Performance Control Deck ─────────────────────────────────────────────
  /** Pinned controls, parameter scenes, and MIDI/keyboard bindings for the
   *  active project. Kept at the root-graph level only (not stashed per
   *  subgraph in `enterGraph`) — pins reference nodeIds from whichever graph
   *  they were pinned in, and a live performance surface isn't naturally
   *  scoped to a pattern group's subgraph. */
  performanceDeck: PerformanceDeckConfig
  /** Declarative custom-display documents live beside, not inside, graphData. */
  displayDocuments: DisplayDocumentRegistry
  setDisplayDocument: (document: DisplayDocument) => void
  removeDisplayDocument: (displayId: string) => void
  /** Give a `TransportDisplay` panel a screen design of its own: one new
   *  `Display` node, its blank document already sized to the panel's rotated
   *  glass, and the ordinary `customDisplay` edge between them — in one
   *  undoable step. `documentNodeId` is minted by the caller so it can open
   *  the editor on the design it just made. */
  createScreenDesignForPanel: (panelId: string) => void
  /**
   * Point this panel at a design another panel already has, when the glass
   * matches that drawing's size. The previous drawing is removed if nothing
   * else names it. Touch stays per panel.
   */
  adoptScreenDesign: (panelId: string, documentId: string) => void
  /** Give this panel its own copy of a design other panels also show. */
  detachScreenDesign: (panelId: string) => void
  /** Give a main-graph Web Remote a page design holding its controls, none of
   *  them placed. From here the design owns the controls. */
  createPhoneDesign: (nodeId: string) => void
  /** Go back to the list page. The controls and their wires stay. */
  removePhoneDesign: (nodeId: string) => void
  pinProperty: (nodeId: string, propertyKey: string) => void
  unpinProperty: (pinId: string) => void
  renamePin: (pinId: string, label: string) => void
  /** Snapshot every pinned control's current value into a new named scene.
   *  Returns the new scene's id. */
  saveScene: (name: string) => string
  /** Overwrite an existing scene's values with the pins' current values. */
  updateScene: (sceneId: string) => void
  deleteScene: (sceneId: string) => void
  /** Apply every value in a saved scene to its pinned control's node
   *  property, in one atomic, non-undoable step. */
  recallScene: (sceneId: string) => void
  /** Emergency blackout: zero Board.brightness plus every pinned
   *  numeric/boolean control, snapshotting prior values for `restorePanic`.
   *  Excluded from undo history entirely (see `panic`'s implementation). */
  panic: () => void
  restorePanic: () => void
  addMidiBinding: (binding: Omit<MidiBinding, 'id' | 'createdAt'>) => void
  removeMidiBinding: (bindingId: string) => void
  addKeyBinding: (binding: Omit<KeyBinding, 'id' | 'createdAt'>) => void
  removeKeyBinding: (bindingId: string) => void
  /** True while a panic blackout is in effect. Session-only — like
   *  `panicRestoreValues` below, it's a plain top-level field rather than
   *  part of `performanceDeck` so it's automatically excluded from both
   *  `captureWorkspace` (persistence) and zundo's `partialize` (undo, which
   *  tracks graph content only) without any extra bookkeeping. */
  panicActive: boolean
  /** Values captured immediately before the last panic, so `restorePanic`
   *  can put them back. Null when no panic is in effect. */
  panicRestoreValues: { graphId: string; nodeId: string; propertyKey: string; value: unknown }[] | null
  /** Counts `loadGraph` calls, session-only like `panicActive`. A board that
   *  differs after a load is the loaded project's own board, not a board
   *  change, so the retarget that follows board changes reads this to leave
   *  a project's saved pins alone. */
  workspaceLoadCount: number

  onNodesChange: (changes: NodeChange[]) => void
  onEdgesChange: (changes: EdgeChange[]) => void
  onConnect: (connection: Connection) => void
  connectRoot: (connection: Connection) => void
  /** Add a node. With `centreOnDrop`, the node's `position` is treated as the
   *  point its *centre* should land on once measured (used by click-to-add so
   *  the node appears vertically centred on the drop point rather than hanging
   *  below it). */
  addNode: (node: StudioNode, centreOnDrop?: boolean) => void
  /** Drop-to-splice: insert a node onto an existing edge, rewiring it as
   *  source → node → target (then spread the area so the noodles aren't tiny). */
  insertNodeOnEdge: (node: StudioNode, edgeId: string, inHandle: string, outHandle: string) => void
  /** Splice an unconnected node that already exists on the canvas into an edge. */
  spliceNodeOnEdge: (nodeId: string, edgeId: string, inHandle: string, outHandle: string) => void
  /** Push connected nodes apart so no noodle is uncomfortably short. Only ever
   *  moves nodes rightward, so it tidies a cramped area without disturbing a
   *  layout that already has room. */
  spreadNodes: () => void
  selectNode: (id: string | null) => void
  /** Make `id` the one selected node, setting React Flow's own flags too —
   *  for "take me to this node" actions triggered outside the canvas. */
  focusNode: (id: string) => void
  selectAllNodes: () => void
  /** Deselect every node (Escape) — clears both the marquee/click selection
   *  state on the nodes and the Inspector's `selectedNodeId`. */
  clearSelection: () => void
  updateNodeProperty: (id: string, key: string, value: unknown) => void
  updateNodeProperties: (id: string, updates: Record<string, unknown>) => void
  /** Name an LED product for an LED output: its facts are stamped into the node and locked. */
  setLedOutputPart: (id: string, partId: string) => void
  /** Detach an LED output from its product, keeping every value it has. */
  makeLedOutputCustom: (id: string) => void
  /** Select an exact board and materialise hardware physically integrated into it. */
  selectBoardProfile: (id: string, profileId: string) => void
  /**
   * Save the project's custom board and select it, as one undo step. Refuses,
   * changing nothing, while the definition has an issue that blocks Apply.
   */
  applyCustomBoard: (id: string, definition: CustomBoardDefinition) => { ok: true } | { ok: false; issues: CustomBoardIssue[] }
  setNodeMinimized: (id: string, minimized: boolean) => void
  /** Draw all of a folding node's outputs, or only its defaults and wired ones. */
  setNodeOutputsShown: (id: string, shown: boolean) => void
  setNodeInputExposed: (id: string, portId: string, exposed: boolean) => void
  /** Pull whatever drives one input, leaving the node's own field in charge. */
  disconnectInput: (id: string, portId: string) => void
  setAllNodesMinimized: (minimized: boolean) => void
  /** Move every hardware part's app-assigned pins onto `fqbn`'s board,
   *  leaving pins the user has edited exactly where they are. */
  retargetHardwarePins: (fqbn: string, previousBoard?: string) => number
  /**
   * Add a second (third, …) controller to the project as a hidden root Board
   * node `board-<n>`; returns its id. It starts as a clock follower when sync
   * is on. See docs/design/multi-board.md.
   */
  addBoard: (profileId?: string) => string
  /** Remove a non-primary Board with every part and output attached to it;
   *  network endpoints on it move to the primary. */
  removeBoard: (boardId: string) => void
  /** Primary leads and every other board follows, or no board syncs at all. */
  setBoardClockSync: (enabled: boolean) => void
  /**
   * Give the project's board link a fresh key on this machine: a link id on
   * the primary Board first when it has none, then a new key for that id.
   * Every linked board must be flashed again afterwards. Returns the link id,
   * or null with no Board to keep it on. Validation's repair for "no link
   * key on this machine". See docs/design/multi-board.md#board-links.
   */
  renewBoardLinkKey: () => string | null
  /**
   * Make `linkId` the open project's link id, with no undo step: Save As
   * calls it once the copy is saved, so the session it carries on in is the
   * copy's own link (see `withFreshBoardLink`).
   */
  adoptBoardLinkId: (linkId: string) => void
  loadGraph: (nodes: StudioNode[], edges: StudioEdge[], workspace?: WorkspaceExtras) => void
  duplicateNode: (id: string) => void
  /** Duplicate every currently multi-selected node plus the edges wiring them
   *  together — the Ctrl+D counterpart to `copySelection`. Falls back to a
   *  single-node duplicate when fewer than two nodes are selected. */
  duplicateSelection: () => void
  copyNode: (id: string) => void
  /** Copy every currently multi-selected node (`node.selected`) plus the edges
   *  wiring them together, so a selection with internal wiring pastes intact. */
  copySelection: () => void
  pasteNode: (position: { x: number; y: number }) => void
  deleteNode: (id: string) => void
  removeNodeCompletely: (id: string) => void
  deleteSelection: () => void
  disconnectNode: (id: string) => void
  /** Drop `graphData`/`graphs` entries no longer reachable from any Group
   *  node, PatternCollection, clipboard entry, or undo/redo snapshot.
   *  Scheduled automatically after node removals; safe to call any time. */
  pruneOrphanGraphs: () => void
  /** Remove a single edge (a "noodle"), e.g. when unplugged onto empty space. */
  removeEdge: (id: string) => void
  /** Remove one physical button row and every noodle fed by its stable handle. */
  removeButtonBankEntry: (nodeId: string, entryId: string) => void
  /** Append one manually entered IR key and its output. One undo step. */
  addIrRemoteButton: (nodeId: string) => void
  /** Add the 17-key kit remote's keys a receiver does not have yet. */
  addIrKitRemote: (nodeId: string) => void
  /** Save one learned key. Returns an error string instead of changing the graph. */
  learnIrRemoteButton: (nodeId: string, draft: { label: string; protocol: string; address: number; command: number }) => string | null
  /** Edit one key. The id, and therefore every wire, stays put. */
  updateIrRemoteButton: (nodeId: string, entryId: string, patch: Partial<Pick<IrRemoteButton, 'label' | 'protocol' | 'address' | 'command' | 'repeat'>>) => void
  /** Remove one key and every noodle fed by its stable handle. One undo step. */
  removeIrRemoteButton: (nodeId: string, entryId: string) => void
  /** Re-route an edge to a new connection when its end is dragged to a port. */
  reconnectNoodle: (oldEdge: StudioEdge, newConnection: Connection) => void

  /** Switch the active graph, stashing the current one. */
  enterGraph: (id: string) => void
  /** Encapsulate the given nodes into a new group, replacing them in the
   *  active graph with a single Group node. Returns the new group id. */
  createGroup: (name: string, nodeIds: string[], options?: CreateGroupOptions) => string
  /** Inline a Group node back into the active graph, deleting its wrapper
   *  subgraph entry once its contents have been restored. */
  ungroupNode: (id: string) => boolean
  /** Drop a copy of a saved library pattern onto the canvas as a Group node,
   *  registering its subgraph under a fresh group id. With `centreOnDrop`, the
   *  Group node settles vertically centred on `position` once measured (see
   *  `addNode`). */
  instantiatePattern: (saved: SavedPattern, position: { x: number; y: number }, centreOnDrop?: boolean) => void
  /** Create a Pattern Collection pre-populated with cloned copies of the given
   *  saved library patterns, registering each as a fresh subgraph in the
   *  workspace so the collection can drive previews/codegen immediately. */
  createCollectionFromPatterns: (
    savedPatterns: SavedPattern[],
    position: { x: number; y: number },
    properties?: Record<string, unknown>,
    centreOnDrop?: boolean,
  ) => void
  /** Absorb a Group node into a PatternCollection: remove it (and its edges)
   *  from the canvas and record its group id in the collection's list. */
  addToCollection: (collectionNodeId: string, groupNodeId: string) => void
  /** Add a saved library pattern directly into a PatternCollection — clones its
   *  subgraph into a fresh group id (like `instantiatePattern`) and appends it to
   *  the collection's list, without ever placing a Group node on the canvas. */
  addPatternToCollection: (collectionNodeId: string, saved: SavedPattern) => void
  /** Add several saved patterns in one collection edit so the picker produces
   *  one coherent graph update instead of a run of per-pattern mutations. */
  addPatternsToCollection: (collectionNodeId: string, saved: SavedPattern[]) => void
  /** Replace a collected pattern's copied subgraph with the library's current
   *  one. A collection holds copies (see `addPatternToCollection`), so a
   *  pattern edited in the library afterwards drifts from the show until this
   *  is asked for; its weight, sections and energy chips are kept. */
  updateCollectionPatternFromLibrary: (collectionNodeId: string, groupId: string, saved: SavedPattern) => void
  /** Remove a pattern (group id) from a PatternCollection, dropping its subgraph. */
  removeFromCollection: (collectionNodeId: string, groupId: string) => void
  /** Empty a collection in one edit. Not a loop over `removeFromCollection`:
   *  that would rebuild the node array once per pattern, and an emptied
   *  collection should undo in a single step rather than refill one at a time. */
  clearCollection: (collectionNodeId: string) => void
  /** Toggle a song-section tag on a collection pattern (section-aware selection).
   *  An empty tag set means the pattern is eligible in any section. */
  togglePatternSection: (collectionNodeId: string, groupId: string, section: string) => void
  /** Replace a collection pattern's whole section-tag set in one go — backs the
   *  "all" chip (selects every section) and its clear-back-to-any toggle. */
  setPatternSections: (collectionNodeId: string, groupId: string, sections: string[]) => void
  /** Add a GroupInput node to the current subgraph so a pattern can expose a role
   *  knob (reactivity/speed/palette) for show modulation. Only acts inside a group. */
  addGroupInput: () => void
  /** Set a GroupInput's show role: its `paramId` (what the generator drives) plus
   *  its output port dataType (`palette` for the palette role, else `float`). */
  setGroupInputRole: (nodeId: string, role: string) => void
}

/**
 * `graphData` is tracked alongside the active graph's `nodes`/`edges` so an
 * edit to a graph that is *not* the active one is still undoable — which is
 * the case for every hardware edit made while a pattern group is open, since
 * hardware lives in the root graph (see `withRootContent`). It also makes the
 * group-shaped edits (create/instantiate/absorb) restore their subgraph on
 * undo instead of leaving it for the orphan sweep.
 */
export type HistorySlice = Pick<GraphState, 'nodes' | 'edges' | 'graphData' | 'graphs' | 'displayDocuments'>
  // Ordinary steps carry graph content and trust. Recovery checkpoints also
  // carry all workspace extras; musicLibrary (including []) identifies them.
  & Partial<WorkspaceExtras>

// Board is deliberately not a singleton: a project may drive several
// controllers, each its own hidden root Board node (docs/design/multi-board.md).
// It is still never offered in the library — `addBoard` is the only way in.

export interface CreateGroupOptions {
  /** Saved to the pattern library right after creation (the caller still has
   *  to actually save it — this flag is just threaded through from the dialog). */
  saveToLibrary?: boolean
  /** Node ids (within the selection) whose unconnected `paletteIn` port should
   *  be wired to a shared "palette" show-input role, so a PerformanceGenerator
   *  with "use group inputs" on can replace it per-section. */
  exposePaletteNodeIds?: string[]
}

/** The three states a Board's clock can be in; see docs/design/multi-board.md. */
export type BoardClockSync = 'off' | 'leader' | 'follower'

export type GraphScope = Pick<GraphState, 'nodes' | 'edges' | 'activeGraphId' | 'graphData'>
