import { create, useStore } from 'zustand'
import { temporal } from 'zundo'
import type { TemporalState } from 'zundo'
import {
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  reconnectEdge,
} from '@xyflow/react'
import type { NodeCategory, NodePort } from '../types'
import { NODE_LIBRARY, portColor } from './nodeLibrary'
import { controllableInputsFor, exposableInputsFor, normalizeExposedInputs } from './propertyInputs'
import { orderPorts } from '../utils/portOrder'
import { templateControlPlan, type TemplateControlPlan } from './displays/templateControlPlan'
import type { GroupRegistry } from './graphEvaluator'
import type { SavedPattern } from './patterns/patternLibrary'
import { isContentKnown, rememberContent, savedPatternUntrustsWorkspace } from './patterns/patternTrust'
import { withoutPatternProfiles } from './patterns/patternPick'
import { dropConnections } from './dropAutoConnect'
import { boardLinkSettings, newBoardLinkId, useBoardLinkKeyStore } from './peripherals/boardLinkKey'
import { retargetedMicPins } from '../build/pins/micPinDefaults'
import { retargetDefaultI2c, retargetHardwarePins as retargetHardwarePinsFor } from '../build/pins/pinRetarget'
import { useNodeDefaults } from './nodeDefaults'
import { useProjectStore } from './projectStore'
import { boardFqbn, boardFqbnTargets } from '../build/boardUploadTargets'
import { useUiStore, visibleLiveTouchScreen } from './uiStore'
import { validateMatrixLayout } from './output/xyLayout'
import { isLinearForm, outputCanvasDims, outputForm } from './output/ledOutputForm'
import { applyLedProductEdit, reconcileLedProduct } from './output/ledProduct'
import { emptyBuildProfile, normalizeBuildProfile, type BuildProfile } from '../build/buildProfile'
import { dataRateAfterChipsetChange, dataRateOptionsMhz, effectiveDataRateMhz } from '../build/ledDrivers'
import { collectPinUses } from '../build/hardwareManifest'
import { offeredDataLaneCounts } from './output/dataLanes'
import { boardProfileById, resolveBoardSelection, selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { profileI2cDefault } from '../build/boards/boardI2cDefaults'
import {
  CUSTOM_BOARD_PROFILE_ID, customBoardIssueBlocksApply, type CustomBoardDefinition, type CustomBoardIssue,
} from '../build/boards/customBoard'
import { DEFAULT_BOARD_PROFILE_ID, isHardwareManagedSignalNodeType, isHardwareNodeType, isHardwareOnlyNodeType, ROOT_BOARD_NODE_ID } from '../build/hardware'
import { controllerSettings, DEFAULT_BOARD_CONTROLLER_PROPERTIES } from '../build/controllerSettings'
import { FRAME_RATE } from '../build/frameRate'
import { setGraphReader } from './graphReader'
import {
  boardIdOf,
  boardLinkSchema,
  boardNodesIn,
  boardPartition,
  isBoardAttachedNodeType,
  primaryBoardId,
  type BoardPartition,
} from '../build/boardPartition'
import { isNetworkEndpointNodeType } from '../build/boardLinks'
import { wifiRadioUsedIn } from '../build/wifiRadio'
import { sameNodeData } from '../utils/sameNodeData'
import { ledDriverOptionsForBoard, withLedDriverNormalized } from '../build/ledDriverSelection'
import { LED_DRIVER_AUTO, type LedDriverChoice } from '../build/ledDrivers'
import {
  type PerformanceDeckConfig,
  type PinnedControl,
  type ParameterScene,
  type MidiBinding,
  type KeyBinding,
  blankDeckConfig,
  normalizeDeckConfig,
  deriveControlShape,
} from './player/performanceDeck'
import { restoreMusicLibrary, type PersistedMusicEntry } from './player/musicLibraryPersistence'
import { captureWorkspace, type PersistedWorkspace } from './workspacePersistence'
import {
  isPlacedWidget,
  normalizeDisplayDocument,
  normalizeDisplayDocuments,
  type DisplayDocument,
  type DisplayDocumentRegistry,
  type DisplayWidgetProperty,
  type PlacedDisplayWidget,
} from './displays/displayDocument'
import {
  displayDocumentInputPorts,
  displayDocumentPorts,
  displayDocumentTouchOutputPorts,
  displayWidgetSources,
  displayWidgetPortId,
  parseDisplayWidgetPortId,
  TOUCH_CONTROL_ADD_DATA_TYPE,
  TOUCH_CONTROL_ADD_HANDLE,
  TOUCH_CONTROL_ADD_LABEL,
} from './displays/displayRegistry'
import { gpioRequirementForProperty, libraryDefaults, spliceTargetPorts, tftControllerForProps } from './nodeLibrary'
import {
  createDisplayDocument,
  displayWidgetLimitMessage,
  displayWidgetRoom,
  nextDisplayWidgetId,
  resizeDisplayDocument,
} from './displays/displayEditor'
import {
  adoptedControlProperties,
  displayControlIsUnconfigured,
  placeTouchControlIn,
  touchControlDisplayId,
  touchControlPlan,
  touchControlWidget,
  writeTouchControlValue,
  type TouchControlRefusal,
  type TouchControlSpec,
} from './player/wireFirstControls'
import { displayRuntimeId, mountedPanelGeometry, panelsNamingDocument, panelsShowingDocument } from './displays/mountedDisplays'
import { useDisplayRuntimeStore } from './displays/displayRuntimeStore'
import { useUploadStore } from './upload/uploadStore'
import { assignPartPins } from '../build/parts/partPinAssignment'
import { assignBoardI2cPins, i2cPinUses } from '../build/pins/i2cPinAssignment'
import {
  BUTTON_BANK_ADD_HANDLE,
  buttonBankHandle,
  buttonBankOutputs,
  nextButtonBankEntryId,
  normalizeButtonBankEntries,
} from './player/buttonBank'
import {
  addIrKitRemote as appendIrKitRemote,
  addIrRemoteButton as appendIrRemoteButton,
  irRemoteButtonHandle,
  IR_REMOTE_LEARN_HANDLE,
  irRemoteHandlesFromEdges,
  irRemoteOutputs,
  insertIrRemoteButton,
  normalizeIrRemoteButtons,
  updateIrRemoteButton as patchIrRemoteButton,
  type IrRemoteButton,
} from './peripherals/irRemote'
import {
  appendWebRemoteControl,
  isWebRemoteControlType,
  MAX_WEB_REMOTE_CONTROLS,
  normalizeWebRemoteControls,
  parseWebRemotePortId,
  patchWebRemoteControl,
  WEB_REMOTE_NODE_TYPE,
  webRemoteControlDataType,
  webRemoteOutputs,
  webRemotePortId,
  webRemoteQuantize,
  type WebRemoteControl,
  type WebRemoteControlType,
} from './peripherals/webRemote'
import { webRemoteWiredStart } from './peripherals/webRemoteWiredStart'
import { forgetWebRemoteControl, writeWebRemoteControl } from './peripherals/webRemoteRuntime'
import { STEREO_VU_RAIL_COUNT_KEYS, syncAutomaticStereoVuLedCounts, VU_LED_COUNT_CUSTOM_KEY } from './audio/stereoVuSizing'

const isStereoVuRailCountKey = (key: string): boolean =>
  (STEREO_VU_RAIL_COUNT_KEYS as readonly string[]).includes(key)
import { audioCapabilityIntent, type AudioCapabilityKind } from './audio/audioCapabilities'
import type { RtcTimeSource } from './peripherals/rtc'
import {
  INTEGRATED_BOARD_PROFILE_KEY,
  integratedTouchDisplayForBoard,
  matchesIntegratedTouchDisplay,
} from '../build/boards/integratedBoardHardware'
import { displayHasTouch } from '../build/parts/partCatalogue'
import { i2cAddressAfterPartChange } from '../build/parts/partI2cAddress'
import { touchPadPartThresholds } from './peripherals/touchPad'
import { PWM_STRIPS_PROPERTY, pwmLoadType, pwmStripSettings } from './peripherals/pwmLedLoad'
import { DISPLAY_SOURCE_NODE_TYPES } from './displays/displaySignal'
import { CUSTOM_DESIGN_LAYOUT, shownDesignId, asTransportDisplayLayout, transportLayoutForKind } from './displays/transportDisplay'
import { designControlBundle } from './displays/designControlBundle'
import { asTftRotation } from './displays/tftSurface'
import { transportTouchActions, TRANSPORT_TOUCH_ACTION_TYPES, TRANSPORT_TOUCH_ACTION_LABELS } from './displays/transportTouch'
import { keepsSavedPorts, partDerivedInputs, partDerivedOutputs } from '../build/parts/partPorts'
import { DEBUG_NODE_TYPE } from './debug/debugNode'
import type { SavedParts } from '../build/parts/savedParts'
import { getPartsLibrary } from '../build/parts/partsLibrary'
import { collectSavedParts, registerEmbeddedParts } from '../build/parts/signedParts'
import { retargetMathOperands } from '../nodes/math/mathIdentity'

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

interface GraphState {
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
  clipboard: { nodes: StudioNode[]; edges: StudioEdge[]; fromUntrusted?: boolean } | null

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
  panicRestoreValues: { nodeId: string; propertyKey: string; value: unknown }[] | null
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
type HistorySlice = Pick<GraphState, 'nodes' | 'edges' | 'graphData' | 'displayDocuments'>
  // Ordinary steps carry graph content and trust. Recovery checkpoints also
  // carry all workspace extras; musicLibrary (including []) identifies them.
  & Partial<WorkspaceExtras>

// Scene-level sources that are not bench parts but still stay in the parent
// graph when a selection is encapsulated: each is one resource the whole scene
// shares, so a reusable pattern that sealed one inside could not be dropped
// twice.
//
// Every *hardware* part is excluded too, but derived rather than listed. The
// hand-written version of this set named MatrixOutput, MicInput, LineInput and
// Board and silently missed the other nine — grouping a selection containing a
// Pot Input or an Info Display sealed a bench part inside a pattern group,
// which is exactly where the root-graph-only invariant says hardware can never
// live. Deriving it from ownership means a new part joins by being registered
// as hardware, which is the one place it cannot be forgotten.
const GROUP_EXCLUDED_SCENE_TYPES = new Set(['Audio', 'DMXInput', 'MusicLibrary'])

/**
 * Node types a `createGroup` selection leaves behind in the parent graph, and
 * that a saved library pattern must never carry.
 *
 * Hardware parts belong to the bench and so to the root graph; the scene
 * sources above belong to the scene. Neither can be sealed inside a pattern
 * meant to be dropped into any workspace, on any board.
 */
export function isGroupExcludedNodeType(nodeType: string): boolean {
  return isHardwareNodeType(nodeType) || GROUP_EXCLUDED_SCENE_TYPES.has(nodeType)
}

/** Nodes that represent one scene-wide hardware resource. Creation actions use
 *  this set as a final guard, so every UI path (click, drop, paste, duplicate)
 *  preserves the one-per-canvas invariant. */
// A Stereo VU Meter is deliberately not here: a board can carry several
// fixtures, each its own pair of rails reading the board's one audio source
// (docs/user/stereo-vu-meter.md#implementation-rules).
export const SINGLETON_NODE_TYPES = new Set(['Audio', 'MicInput', 'LineInput', 'DMXInput'])

export function canAddNodeType(nodes: StudioNode[], nodeType: string): boolean {
  return !SINGLETON_NODE_TYPES.has(nodeType) || !nodes.some((n) => n.data.nodeType === nodeType)
}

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

// Library definitions by type, for refreshing saved nodes on load.
const LIBRARY_DEF = new Map(NODE_LIBRARY.map((def) => [def.type, def]))

// Reload library-backed nodes from the current node library so categories,
// labels, and port definitions stay canonical across save/load. Programmatic
// group-family nodes keep their saved shape.
function normalizeLoadedGraph(nodes: StudioNode[], edges: StudioEdge[]): { nodes: StudioNode[]; edges: StudioEdge[] } {
  const normalizedNodes = nodes.map((n) => {
    const data = n.data as StudioNodeData
    const nodeType = data.nodeType
    const def = LIBRARY_DEF.get(nodeType)
    const category: NodeCategory = def?.category ?? data.category
    const label = def?.label ?? data.label
    let properties = { ...data.properties }
    // An LED output naming a product gets its part's facts back, so a hand-edited save
    // cannot leave a locked value drifting; a Custom output is untouched.
    if (nodeType === 'MatrixOutput') properties = reconcileLedProduct(properties)
    // An IR receiver mints one output per learned key, so a damaged or
    // truncated `buttons` list would take live wires down with it. The handles
    // its edges already leave from are passed in as required, which is what
    // retains a mapping the save mangled — visibly invalid rather than absent,
    // so validation can name it and the wire survives to be repaired.
    // A saved control list is bounded and cleaned before anything reads it.
    if (nodeType === WEB_REMOTE_NODE_TYPE) properties.controls = normalizeWebRemoteControls(properties.controls)
    if (nodeType === 'IRRemoteInput') {
      properties.buttons = normalizeIrRemoteButtons(
        properties.buttons,
        irRemoteHandlesFromEdges(n.id, edges),
      )
    }
    // A Tidy swap is remembered as the saved port order. The list above is
    // still which ports exist; ports added by a newer library append at the end.
    //
    // A part this version does not have (a relay board a newer version knows)
    // has no channel count to derive from, and the library's ports are the
    // default part's: deriving either drops the wires on the real ones. Its
    // saved ports are kept as they are (build/parts/partResolution.ts).
    const savedInputs = Array.isArray(data.inputs) ? data.inputs : undefined
    const inputs = keepsSavedPorts(nodeType, properties) && savedInputs
      ? savedInputs
      : orderPorts(
        partDerivedInputs(nodeType, properties.partId, properties)
          ?? def?.inputs ?? (Array.isArray(data.inputs) ? data.inputs : []),
        savedInputs,
      )
    const savedOutputs = Array.isArray(data.outputs) ? data.outputs : undefined
    const outputs = keepsSavedPorts(nodeType, properties) && savedOutputs
      ? savedOutputs
      : orderPorts(
        partDerivedOutputs(nodeType, properties.partId)
          ?? (nodeType === 'ButtonBank'
            ? buttonBankOutputs(properties.buttons)
            : nodeType === 'IRRemoteInput'
              ? irRemoteOutputs(properties.buttons)
              : nodeType === WEB_REMOTE_NODE_TYPE
                ? webRemoteOutputs(properties.controls)
                : def?.outputs ?? (Array.isArray(data.outputs) ? data.outputs : [])),
        savedOutputs,
      )
    // A hardware-only part is hidden wherever it came from — a template, an
    // older save, a share link — rather than relying on every creation path to
    // remember. Board has always been forced this way; the rest join it.
    const hidden = isHardwareOnlyNodeType(nodeType)
      ? { hidden: true, selectable: false, draggable: false }
      : {}
    return { ...n, ...hidden, data: {
      ...data, nodeType, label, category, properties, inputs, outputs,
      ...(data.exposedInputs !== undefined
        ? { exposedInputs: normalizeExposedInputs(nodeType, data.exposedInputs) }
        : {}),
    } }
  })
  return {
    nodes: syncAutomaticStereoVuLedCounts(normalizedNodes),
    edges: edges.map((e) => ({ ...e })),
  }
}

/**
 * Wiring a frame into a second LED output puts it on the first one's pin.
 *
 * Two runs showing the same frame are, by default, the same run twice: both
 * data lines on one GPIO, both panels lit identically. That is the setup people
 * actually build, and allocating a fresh GPIO for it made the app disagree with
 * the bench — and raised a pin conflict when the user then wired it truthfully.
 * `outputMirrorLeaders` reads the result back, so the generated sketch emits one
 * controller for the pair.
 *
 * Only a default. Editing the pin afterwards splits them into two independent
 * runs again, which is also a real setup and stays supported.
 */
function withAdoptedMirrorPin(
  nodes: StudioNode[],
  edges: StudioEdge[],
  connection: Connection,
): StudioNode[] {
  if ((connection.targetHandle ?? '') !== 'frame' || !connection.target || !connection.source) return nodes
  const target = nodes.find((n) => n.id === connection.target)
  if (!target || target.data.nodeType !== 'MatrixOutput') return nodes
  // A HUB75 panel has a signal ribbon rather than a data pin to share.
  if (outputForm(target.data.properties as Record<string, unknown>) === 'hub75') return nodes

  const feedKey = `${connection.source}:${connection.sourceHandle ?? 'frame'}`
  const sibling = nodes.find((node) => {
    if (node.id === target.id || node.data.nodeType !== 'MatrixOutput') return false
    if (outputForm(node.data.properties as Record<string, unknown>) === 'hub75') return false
    return edges.some((edge) =>
      edge.target === node.id
      && (edge.targetHandle ?? 'frame') === 'frame'
      && `${edge.source}:${edge.sourceHandle ?? 'frame'}` === feedKey)
  })
  if (!sibling) return nodes

  const pin = (sibling.data.properties as Record<string, unknown>).dataPin
  if (typeof pin !== 'number' || (target.data.properties as Record<string, unknown>).dataPin === pin) return nodes
  return nodes.map((node) => node.id === target.id
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, dataPin: pin } } }
    : node)
}

/**
 * A Web Remote control wired to a property starts where that property is.
 *
 * Kept as the control's own start (`initial`) rather than worked out when
 * building: the firmware, the phone page and a board link's first value all
 * read it there, and on a board that only sends, the property is on another
 * board whose sketch this one never sees. Wiring a Slider to a Brightness at
 * 1 used to start the strip at the slider's minimum, dark. A start someone
 * already chose is kept, and only number controls take one.
 */
function withRemoteControlStart(nodes: StudioNode[], connection: Connection): StudioNode[] {
  const controlId = parseWebRemotePortId(connection.sourceHandle)
  const remote = controlId ? nodes.find((node) => node.id === connection.source) : undefined
  const target = nodes.find((node) => node.id === connection.target)
  if (!remote || remote.data.nodeType !== WEB_REMOTE_NODE_TYPE || !target) return nodes
  const properties = remote.data.properties as Record<string, unknown>
  const controls = normalizeWebRemoteControls(properties.controls)
  const control = controls.find((entry) => entry.id === controlId)
  if (!control || control.properties.initial !== undefined) return nodes
  const start = webRemoteWiredStart(control, target, connection.targetHandle)
  if (start === undefined) return nodes
  const next = patchWebRemoteControl(controls, control.id, { properties: { initial: start } })
  return nodes.map((node) => node.id === remote.id
    ? { ...node, data: { ...node.data, properties: { ...properties, controls: next } } }
    : node)
}

function withAdoptedDisplayControl(
  s: GraphState,
  nodes: StudioNode[],
  edges: StudioEdge[],
  connection: Connection,
): { nodes: StudioNode[]; edges: StudioEdge[]; displayDocuments: DisplayDocumentRegistry } {
  if (!connection.source || !connection.sourceHandle || !connection.target || !connection.targetHandle) {
    return { nodes, edges, displayDocuments: s.displayDocuments }
  }
  const parsed = parseDisplayWidgetPortId(connection.sourceHandle)
  if (parsed?.role !== 'out') return { nodes, edges, displayDocuments: s.displayDocuments }
  const source = nodes.find((node) => node.id === connection.source)
  if (!source || source.data.nodeType !== 'TouchInput') return { nodes, edges, displayDocuments: s.displayDocuments }
  const target = nodes.find((node) => node.id === connection.target)
  if (!target) return { nodes, edges, displayDocuments: s.displayDocuments }
  // Controllable, as the wire-first and placement paths read it, so a colour
  // held in three channel properties is reached as well as a single property.
  const input = controllableInputsFor(target.data.nodeType)
    .find((port) => port.id === connection.targetHandle)
  if (!input) return { nodes, edges, displayDocuments: s.displayDocuments }
  const alreadyShared = s.edges.some((edge) =>
    edge.source === connection.source && edge.sourceHandle === connection.sourceHandle)
  if (alreadyShared) return { nodes, edges, displayDocuments: s.displayDocuments }

  const panelId = String(source.data.properties.panelId ?? '')
  const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  const displayId = panel ? String(panel.data.properties.displayId ?? '') : ''
  const document = displayId ? s.displayDocuments[displayId] : undefined
  const widget = document?.widgets.find((entry) => entry.id === parsed.widgetId)
  // The same gate placement applies, so a control adopts its target on
  // exactly the same terms whichever of the two moments reaches it first.
  if (!document || !widget || !displayControlIsUnconfigured(widget)) {
    return { nodes, edges, displayDocuments: s.displayDocuments }
  }
  // The same derivation the wire-first path applies at creation; here it runs
  // when an existing unconfigured control is wired to an input instead: a
  // range for a ranged control, the colour already there for a Colour Picker.
  const adopted = adoptedControlProperties(
    widget.type, target.data.nodeType, input, target.data.properties as Record<string, unknown>)
  if (!adopted) return { nodes, edges, displayDocuments: s.displayDocuments }

  // Only a brand-new semantic control adopts a target; configured or shared
  // controls keep their source contract and need an explicit mapper/repair.
  const nextDocument: DisplayDocument = {
    ...document,
    widgets: document.widgets.map((entry) => entry.id === widget.id
      ? {
          ...entry,
          label: adopted.label,
          properties: { ...entry.properties, ...adopted.properties },
        }
      : entry),
  }
  const displayDocuments = { ...s.displayDocuments, [displayId]: nextDocument }
  return {
    displayDocuments,
    ...syncDisplayNodesInContent({ nodes, edges }, displayDocuments),
  }
}

/**
 * Complete a Button Bank's trailing connection.
 *
 * The placeholder is never persisted into an edge. Finishing the gesture
 * mints a stable output, copies the destination's human label, allocates a
 * free GPIO for the selected board, and leaves the renderer to expose a fresh
 * placeholder. Keeping this in the store makes the growth and the edge one
 * undo step regardless of whether the drag started at the source or target.
 */
/**
 * A node's inputs as they actually are, not as its stored data claims.
 *
 * A part-backed node's ports follow its selected part, so they are derived
 * rather than read from `data.inputs`; that works however the node reached
 * the store — a load, a paste, or a test writing state directly.
 */
function effectiveInputs(node: StudioNode): Array<{ id: string; label: string }> {
  const derived = partDerivedInputs(node.data.nodeType, node.data.properties.partId, node.data.properties)
  if (derived) return derived.map(({ id, label }) => ({ id, label }))
  return (node.data.inputs ?? []) as Array<{ id: string; label: string }>
}

/**
 * `TransportDisplay`'s two content inputs are exclusive: a panel shows
 * whichever was wired last, the same way any single-source input replaces
 * what was there. Unlike an ordinary input, that rule spans two different
 * handles on the same node, so it needs its own small map rather than falling
 * out of the same-handle replacement below.
 */
// A panel has one content input again: its screen design is a property, not a
// wire, so there is no sibling handle for a new cable to displace.
const EXCLUSIVE_SIBLING_INPUT: Record<string, string> = {}

/**
 * Fit a design to the physical glass at the moment its mount becomes real.
 *
 * The document's 320x240 creation size is only an internal placeholder. A
 * mount wire gives it physical geometry for the first time, and keeping the
 * resize in the same store transaction makes a wrong-sized first edit
 * impossible. Reconnecting to another panel uses this same path.
 */
/**
 * Re-fit a panel's screen design when the panel changes shape.
 *
 * Rotation and module belong to the panel, and the design has to match the
 * glass — so changing either re-fits the design rather than leaving it a size
 * no screen has. The design belongs to the panel, so there is no wire to follow
 * to find it.
 */
function displayDocumentsForMountedPanel(
  nodes: StudioNode[],
  documents: DisplayDocumentRegistry,
  panelId: string,
): DisplayDocumentRegistry {
  const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  if (!panel) return documents
  const displayId = String(panel.data.properties.displayId ?? '')
  const document = displayId ? documents[displayId] : undefined
  if (!document) return documents
  // A shared drawing is sized by the editor, which rotates every glass that
  // shows it together. One panel's module or rotation change must not re-fit
  // a drawing the other glass still shows. That panel then fails the size
  // check until it matches again or takes its own copy.
  if (panelsNamingDocument(displayId, nodes).length > 1) return documents
  const geometry = mountedPanelGeometry(panel.data.properties)
  if (!geometry) return documents
  if (document.designSize.width === geometry.width
    && document.designSize.height === geometry.height
    && document.orientation === geometry.rotation) return documents
  return {
    ...documents,
    [displayId]: resizeDisplayDocument(
      document,
      { width: geometry.width, height: geometry.height },
      geometry.rotation,
      geometry.controller.round,
    ),
  }
}

/**
 * Land a resolved connection: grow a Button Bank row if that is what the
 * source end is, replace whatever held the input, and draw the noodle.
 */
function completeConnection(s: GraphState, connection: Connection): Partial<GraphState> {
  const grown = materializeButtonBankConnection(s.nodes, connection)
  const resolved = grown.connection
  const src = grown.nodes.find((n) => n.id === resolved.source)
  const color = edgeStrokeForPort(src, resolved.sourceHandle ?? undefined)
  const sibling = resolved.targetHandle ? EXCLUSIVE_SIBLING_INPUT[resolved.targetHandle] : undefined
  const replaced = resolved.target && resolved.targetHandle
    ? s.edges.filter((e) => !(e.target === resolved.target && (
      e.targetHandle === resolved.targetHandle || (sibling !== undefined && e.targetHandle === sibling)
    )))
    : s.edges
  // `reconnectable: 'target'` lets a noodle be unplugged/re-routed from
  // the input (target) end only — grab it at the input port and drag.
  const edges = addEdge({ ...resolved, type: 'glowEdge', reconnectable: 'target', style: { stroke: color } }, replaced)
  const adopted = withAdoptedDisplayControl(
    s,
    withRemoteControlStart(withAdoptedMirrorPin(grown.nodes, edges, resolved), resolved),
    edges,
    resolved,
  )
  return resolved.targetHandle === 'display' ? withDisplaysResynced(s, adopted) : adopted
}

function materializeButtonBankConnection(
  nodes: StudioNode[],
  connection: Connection,
): { nodes: StudioNode[]; connection: Connection } {
  if (!connection.source || connection.sourceHandle !== BUTTON_BANK_ADD_HANDLE) return { nodes, connection }
  const source = nodes.find((node) => node.id === connection.source)
  if (!source || source.data.nodeType !== 'ButtonBank') return { nodes, connection }

  const properties = source.data.properties as Record<string, unknown>
  const entries = normalizeButtonBankEntries(properties.buttons)
  const target = nodes.find((node) => node.id === connection.target)
  const targetPort = target && effectiveInputs(target)
    .find((port) => port.id === connection.targetHandle)
  const label = targetPort?.label?.trim() || `Button ${entries.length + 1}`
  const id = nextButtonBankEntryId(entries, connection.targetHandle)
  const root = nodes
  const profile = selectedPhysicalBoardProfile(root)
  const fqbn = useUploadStore.getState().selectedFqbn
  const assigned = assignPartPins(
    profile,
    fqbn,
    root,
    [{ key: 'pin' }],
  )
  const nextEntries = [...entries, {
    id,
    label,
    // -1 remains visibly invalid when a board has no free GPIO; it is safer
    // than silently pretending GPIO0 was deliberately selected.
    pin: assigned.ok ? assigned.pins.pin : -1,
    pullup: true,
    ...(assigned.ok ? { assignedPin: assigned.pins.pin, assignedBoard: profile?.id ?? fqbn } : {}),
  }]
  const nextNodes = nodes.map((node) => node.id === source.id
    ? {
        ...node,
        data: {
          ...node.data,
          properties: { ...properties, buttons: nextEntries },
          outputs: buttonBankOutputs(nextEntries),
        },
      }
    : node)
  return {
    nodes: nextNodes,
    connection: { ...connection, sourceHandle: buttonBankHandle(id) },
  }
}

/** The three states a Board's clock can be in; see docs/design/multi-board.md. */
export type BoardClockSync = 'off' | 'leader' | 'follower'

function boardClockSync(value: unknown): BoardClockSync {
  return value === 'leader' || value === 'follower' ? value : 'off'
}

/** Extra boards stack below the primary's hidden slot, one row each. */
const BOARD_NODE_ROW_HEIGHT = 120

function createBoardNode(
  id: string,
  profileId = DEFAULT_BOARD_PROFILE_ID,
  ordinal = 0,
  clockSync: BoardClockSync = 'off',
): StudioNode {
  const profile = boardProfileById(profileId)
  return {
    id,
    type: 'studioNode',
    position: { x: -720, y: -360 + ordinal * BOARD_NODE_ROW_HEIGHT },
    hidden: true,
    selectable: false,
    draggable: false,
    data: {
      label: 'Board',
      nodeType: 'Board',
      category: 'output',
      properties: { profileId: profile?.id ?? DEFAULT_BOARD_PROFILE_ID, ...DEFAULT_BOARD_CONTROLLER_PROPERTIES, clockSync },
      inputs: [],
      outputs: [],
    },
  } as StudioNode
}

function createRootBoardNode(profileId = DEFAULT_BOARD_PROFILE_ID): StudioNode {
  return createBoardNode(ROOT_BOARD_NODE_ID, profileId)
}

/** The smallest free `board-<n>`, n ≥ 2. Ids are never reused within a load
 *  only because the gap is filled: remove board-2 and the next add is board-2
 *  again, which is what a user who deleted a mistake expects. */
function nextBoardNodeId(nodes: readonly StudioNode[]): string {
  const taken = new Set(nodes.map((node) => node.id))
  for (let n = 2; ; n += 1) {
    const id = `board-${n}`
    if (!taken.has(id)) return id
  }
}

function v1BoardProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const current = { ...properties }
  delete current.usePsram
  delete current.usbCdcOnBoot
  return current
}

/**
 * The board link's settings, when a Board carries them: a malformed `linkId`
 * is dropped (the repair, or the next first link, assigns one) and a
 * `linkChannel` that is not a channel reads as the default. Absent stays
 * absent, so a project that never linked saves exactly as before. See
 * docs/design/multi-board.md#board-links.
 */
function withBoardLinkSettingsNormalized(properties: Record<string, unknown>): Record<string, unknown> {
  if (!('linkId' in properties) && !('linkChannel' in properties)) return properties
  const settings = boardLinkSettings(properties)
  const next = { ...properties }
  if (settings.linkId) next.linkId = settings.linkId
  else delete next.linkId
  if ('linkChannel' in next) next.linkChannel = settings.channel
  return next
}

/**
 * Every Board node is kept and brought to the same shape: hidden, fixed,
 * controller defaults filled in, a resolved profile and a valid `clockSync`.
 * The primary is `board-root` when present, else the first Board; its id is
 * never rewritten, because parts name it. See docs/design/multi-board.md.
 */
function ensureRootBoardNode(nodes: StudioNode[]): StudioNode[] {
  const boardNodes = boardNodesIn(nodes)
  if (boardNodes.length === 0) return [...nodes, createRootBoardNode()]
  const boardIds = new Set(boardNodes.map((board) => board.id))
  return nodes.map((node) => {
    if (!boardIds.has(node.id)) return node
    const props = (node.data.properties ?? {}) as Record<string, unknown>
    const currentProps = v1BoardProperties(props)
    const explicitProfileId = typeof props.profileId === 'string' && props.profileId
      ? props.profileId
      : DEFAULT_BOARD_PROFILE_ID
    return {
      ...node,
      hidden: true,
      selectable: false,
      draggable: false,
      data: {
        ...node.data,
        label: 'Board',
        category: 'output',
        properties: withBoardLinkSettingsNormalized({
          ...DEFAULT_BOARD_CONTROLLER_PROPERTIES,
          ...currentProps,
          profileId: explicitProfileId,
          clockSync: boardClockSync(props.clockSync),
        }),
        inputs: [],
        outputs: [],
      },
    }
  })
}

/**
 * A part added while a non-primary board is active belongs to that board.
 * Only the attachment is written, and only when the part carries none and
 * the active board is a real, non-primary Board: a one-board project keeps
 * its parts `boardId`-free, so its save reads exactly as before.
 *
 * A network endpoint (Web Remote, DMX, DDP, Stream Output) added to the root
 * graph is stamped the same way, since it too runs on one board; one added
 * inside a group is not, because only root nodes are anchored to a board.
 */
function stampActiveBoard(node: StudioNode, rootNodes: readonly StudioNode[], inRootGraph: boolean): StudioNode {
  const attached = isBoardAttachedNodeType(node.data.nodeType)
    || (inRootGraph && isNetworkEndpointNodeType(node.data.nodeType))
  if (!attached) return node
  const properties = (node.data.properties ?? {}) as Record<string, unknown>
  if (typeof properties.boardId === 'string' && properties.boardId) return node
  const { activeBoardId } = useUiStore.getState()
  const boards = boardNodesIn(rootNodes)
  if (boards.length < 2 || activeBoardId === boards[0].id) return node
  if (!boards.some((board) => board.id === activeBoardId)) return node
  return { ...node, data: { ...node.data, properties: { ...properties, boardId: activeBoardId } } }
}

function removeNodeAndEdges(
  nodes: StudioNode[],
  edges: StudioEdge[],
  selectedNodeId: string | null,
  performanceDeck: PerformanceDeckConfig,
  removedIds: Set<string>,
) {
  const remainingNodes = nodes.filter((node) => !removedIds.has(node.id))
  return {
    // Matrix removal turns an attached VU fixture into a standalone fixture.
    // Normalising here prevents the target picker from displaying Standalone
    // while validation still sees the deleted matrix id.
    nodes: syncAutomaticStereoVuLedCounts(remainingNodes),
    edges: edges.filter((edge) => !removedIds.has(edge.source ?? '') && !removedIds.has(edge.target ?? '')),
    selectedNodeId: selectedNodeId && removedIds.has(selectedNodeId) ? null : selectedNodeId,
    performanceDeck: {
      ...performanceDeck,
      pins: performanceDeck.pins.filter((pin) => !removedIds.has(pin.nodeId)),
    },
  }
}

// Minimum horizontal clearance to keep between a node's right edge and the left
// edge of a node it feeds — anything tighter makes for a cramped, stubby noodle.
const MIN_NODE_GAP = 60
const DEFAULT_NODE_W = 180
const DEFAULT_NODE_H = 100

// Nodes added via "click to add" want to settle centred on the drop point, but
// their real height is only known after React Flow measures them. This maps a
// pending node id → the flow-y its *centre* should land on; onNodesChange
// consumes it on the first `dimensions` change (ResizeObserver-driven, so it
// fires even in a background tab, unlike requestAnimationFrame).
const pendingCentreY = new Map<string, number>()

// Walk edges left-to-right and shift any target that crowds its source rightward
// to restore MIN_NODE_GAP. "Crowds" means too close horizontally *and*
// overlapping vertically — so a pair you've deliberately stacked vertically (a
// long noodle dropping down a column) is left alone; only genuinely cramped /
// overlapping connected nodes move. We only ever push right and process sources
// in x order, so one pass cascades down a chain and always terminates. X is
// snapped to the 20px canvas grid.
function spreadNodesByEdges(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  const x = new Map(nodes.map((n) => [n.id, n.position.x]))
  const y = new Map(nodes.map((n) => [n.id, n.position.y]))
  const w = new Map(nodes.map((n) => [n.id, n.measured?.width ?? DEFAULT_NODE_W]))
  const h = new Map(nodes.map((n) => [n.id, n.measured?.height ?? DEFAULT_NODE_H]))
  const ordered = [...edges].sort((a, b) => (x.get(a.source!) ?? 0) - (x.get(b.source!) ?? 0))
  let changed = false
  for (const e of ordered) {
    const sx = x.get(e.source!)
    const tx = x.get(e.target!)
    if (sx === undefined || tx === undefined) continue
    const sw = w.get(e.source!) ?? DEFAULT_NODE_W
    const gapH = tx - (sx + sw)
    const sCy = (y.get(e.source!) ?? 0) + (h.get(e.source!) ?? DEFAULT_NODE_H) / 2
    const tCy = (y.get(e.target!) ?? 0) + (h.get(e.target!) ?? DEFAULT_NODE_H) / 2
    const vOverlap = Math.abs(sCy - tCy) < ((h.get(e.source!) ?? DEFAULT_NODE_H) + (h.get(e.target!) ?? DEFAULT_NODE_H)) / 2
    if (gapH < MIN_NODE_GAP && vOverlap) {
      x.set(e.target!, Math.round((sx + sw + MIN_NODE_GAP) / 20) * 20)
      changed = true
    }
  }
  if (!changed) return nodes
  return nodes.map((n) => {
    const nx = x.get(n.id)
    return nx !== undefined && nx !== n.position.x ? { ...n, position: { ...n.position, x: nx } } : n
  })
}

function edgeStrokeForPort(node: StudioNode | undefined, handleId: string | undefined): string {
  if (!node || !handleId) return '#00bfff'
  const data = node.data as StudioNodeData & {
    inputs?: { id: string; dataType: string }[]
    outputs?: { id: string; dataType: string }[]
  }
  const port = [...(data.outputs ?? []), ...(data.inputs ?? [])].find((p) => p.id === handleId)
  return portColor(port?.dataType ?? 'float')
}

function studioNodeType(node: StudioNode | undefined): string {
  return String(node?.data.nodeType ?? '')
}

function uniqueId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 1
  while (used.has(candidate)) candidate = `${base}-${suffix++}`
  used.add(candidate)
  return candidate
}

// ── Orphaned-subgraph cleanup ────────────────────────────────────────────────
// Deleting a Group node removes the node but not its stashed subgraph, so
// `graphData` would otherwise accumulate unreachable pattern groups for the
// whole session — and persist them into the project autosave. A subgraph is
// alive while a Group node or PatternCollection references it from the active
// graph, a stashed subgraph, the clipboard, or an undo/redo snapshot (so an
// undoable Group deletion keeps its subgraph restorable).

function collectGraphRefs(nodes: StudioNode[], into: string[]): void {
  for (const node of nodes) {
    const props = node.data?.properties as { groupId?: unknown; patternIds?: unknown } | undefined
    if (typeof props?.groupId === 'string') into.push(props.groupId)
    if (Array.isArray(props?.patternIds)) {
      for (const id of props.patternIds) if (typeof id === 'string') into.push(id)
    }
  }
}

/** Whether the groups `nodes` place reach the graph `target`, directly or
 *  through the groups and collections inside them. */
function graphReaches(graphData: Record<string, GraphContent>, nodes: StudioNode[], target: string): boolean {
  const queue: string[] = []
  collectGraphRefs(nodes, queue)
  const seen = new Set<string>()
  while (queue.length) {
    const id = queue.pop()!
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    const content = graphData[id]
    if (content) collectGraphRefs(content.nodes, queue)
  }
  return false
}

/** Compute the pruned `graphData`/`graphs`, or null when nothing is orphaned.
 *  `extraNodeLists` supplies node arrays outside the workspace itself (undo
 *  snapshots, clipboard) whose references must also be treated as live. */
function pruneOrphanGraphData(
  s: Pick<GraphState, 'nodes' | 'graphData' | 'graphs' | 'activeGraphId'>,
  extraNodeLists: StudioNode[][],
): Pick<GraphState, 'graphData' | 'graphs'> | null {
  const queue: string[] = [ROOT_GRAPH_ID, s.activeGraphId]
  collectGraphRefs(s.nodes, queue)
  for (const nodes of extraNodeLists) collectGraphRefs(nodes, queue)
  const reachable = new Set<string>()
  while (queue.length) {
    const id = queue.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    const content = s.graphData[id]
    if (content) collectGraphRefs(content.nodes, queue)
  }
  const orphans = Object.keys(s.graphData).filter((id) => !reachable.has(id))
  if (orphans.length === 0) return null
  const graphData = { ...s.graphData }
  const graphs = { ...s.graphs }
  for (const id of orphans) {
    delete graphData[id]
    delete graphs[id]
  }
  return { graphData, graphs }
}

/** Drop the subgraphs in `ids` from `graphData`/`graphs` unless another Group
 *  or PatternCollection still references them. Several Group nodes can share
 *  one subgraph (copies of a group), so removing one reference must not delete
 *  content the others still run. Undo snapshots are deliberately ignored here:
 *  history restores `graphData` with the nodes, and other orphans are left to
 *  the debounced sweep. `nodes` is the active graph after the edit. */
function releaseGraphs(
  s: Pick<GraphState, 'graphData' | 'graphs' | 'activeGraphId' | 'clipboard'>,
  nodes: StudioNode[],
  ids: string[],
): Pick<GraphState, 'graphData' | 'graphs'> {
  const pruned = pruneOrphanGraphData(
    { nodes, graphData: s.graphData, graphs: s.graphs, activeGraphId: s.activeGraphId },
    s.clipboard ? [s.clipboard.nodes] : [],
  )
  const graphData = { ...s.graphData }
  const graphs = { ...s.graphs }
  for (const id of ids) {
    if (pruned && !(id in pruned.graphData)) {
      delete graphData[id]
      delete graphs[id]
    }
  }
  return { graphData, graphs }
}

/** Show roles a GroupInput's `paramId` can name; any other id is an ordinary
 *  input fed through the Group node's port of the same id. */
export const GROUP_INPUT_ROLES = ['reactivity', 'speed', 'palette'] as const

export function isGroupInputRole(paramId: string): boolean {
  return (GROUP_INPUT_ROLES as readonly string[]).includes(paramId)
}

/** Whether a wire outside the subgraph `groupId` feeds its Group port `portId`,
 *  in any graph that places that group. The active graph's content is the
 *  live `nodes`/`edges`; every other graph's is in `graphData`. */
export function groupPortWiredOutside(
  s: Pick<GraphState, 'nodes' | 'edges' | 'graphData' | 'activeGraphId'>,
  groupId: string,
  portId: string,
): boolean {
  const graphs: GraphContent[] = [
    { nodes: s.nodes, edges: s.edges },
    ...Object.entries(s.graphData).filter(([id]) => id !== s.activeGraphId).map(([, content]) => content),
  ]
  return graphs.some((content) => {
    const instances = new Set(content.nodes
      .filter((n) => n.data.nodeType === 'Group' && String(n.data.properties.groupId ?? '') === groupId)
      .map((n) => n.id))
    return instances.size > 0
      && content.edges.some((e) => instances.has(e.target!) && (e.targetHandle ?? '') === portId)
  })
}

/** Every group (recursively) reachable from `nodes` via Group/PatternCollection
 *  references, scoped to `graphData` — the registry an export needs to carry
 *  alongside `nodes` so nested Group instances resolve to the right content
 *  instead of being silently unresolvable. Mirrors `pruneOrphanGraphData`'s
 *  traversal but returns the positive registry rather than the orphan set. */
export function reachableGroupRegistry(
  nodes: StudioNode[],
  graphData: Record<string, GraphContent>,
): Record<string, GraphContent> {
  const queue: string[] = []
  collectGraphRefs(nodes, queue)
  const reachable = new Set<string>()
  const result: Record<string, GraphContent> = {}
  while (queue.length) {
    const id = queue.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    const content = graphData[id]
    if (content) {
      result[id] = content
      collectGraphRefs(content.nodes, queue)
    }
  }
  return result
}

// The sweep must not run until zundo has pushed the pre-delete snapshot, and
// that push is itself debounced (400 ms after the *last* set in a burst). So
// the prune fires only after the store has been quiet for a full second: any
// state change while it is pending pushes it back (see the subscription below
// the store), which guarantees the snapshot is in `pastStates` first.
// ── Per-graph undo history ───────────────────────────────────────────────────
// zundo tracks only the *active* graph's nodes/edges, so a step recorded in one
// graph must never be applied while another is active. Entering a group used to
// resolve that by clearing history outright — correct, but it meant double-
// clicking into a group to nudge one slider and coming back out silently threw
// away everything the user could previously undo. Instead, each graph's stacks
// are stashed here on the way out and restored on the way back in, so history
// follows the graph it belongs to.
type HistoryStacks = { pastStates: Partial<HistorySlice>[]; futureStates: Partial<HistorySlice>[] }
const stashedHistory = new Map<string, HistoryStacks>()
const stashedDisplayHistory = new Map<string, HistoryStacks>()
let activeDisplayHistoryId: string | null = null

function stashActiveHistory(graphId: string): void {
  const { pastStates, futureStates } = useGraphStore.temporal.getState()
  if (pastStates.length === 0 && futureStates.length === 0) {
    stashedHistory.delete(graphId)
    return
  }
  stashedHistory.set(graphId, { pastStates: [...pastStates], futureStates: [...futureStates] })
}

/**
 * A stashed snapshot remembers every *other* graph as it stood when this graph
 * was last active, and those graphs can have moved on since — the user stepped
 * out, edited the parent, and came back. Restoring such a snapshot verbatim
 * would roll those edits back, so each one adopts the current `graphData` on
 * the way in: the step still undoes this graph's own `nodes`/`edges`, and
 * leaves every other graph alone. The cost is that a hardware edit made in an
 * earlier visit stops being undoable once you leave and return, which is the
 * safe direction to be wrong in.
 */
function restoreStashedHistory(graphId: string): void {
  const stacks = stashedHistory.get(graphId)
  stashedHistory.delete(graphId)
  const { nodes, edges, graphData, displayDocuments, activeGraphId } = useGraphStore.getState()
  const scope = { nodes, edges, graphData, activeGraphId }
  const currentRoot = { nodes: rootGraphNodes(scope), edges: rootGraphEdges(scope) }
  const rebase = (snapshots: Partial<HistorySlice>[]) => snapshots.map((snapshot) => {
    if (snapshot.musicLibrary !== undefined) return snapshot
    if (graphId !== ROOT_GRAPH_ID) return { ...snapshot, graphData, displayDocuments }
    const historicRoot = {
      nodes: snapshot.nodes ?? currentRoot.nodes,
      edges: snapshot.edges ?? currentRoot.edges,
    }
    // Graph history still owns ordinary node/edge edits, while the display
    // editor owns its document-derived ports and any cables using them. Rebase
    // both halves together: rebasing only `displayDocuments` pairs the current
    // document with stale node metadata and can resurrect invalid widget edges
    // on the next graph undo.
    const root = syncDisplayProjection(
      historicRoot,
      displayDocuments,
      currentRoot,
    )
    return { ...snapshot, nodes: root.nodes, edges: root.edges, graphData, displayDocuments }
  })
  useGraphStore.temporal.setState({
    pastStates: rebase(stacks?.pastStates ?? []),
    futureStates: rebase(stacks?.futureStates ?? []),
  })
}

/**
 * Node types whose ports are derived onto the node rather than declared in the
 * library, and so must be read from `node.data`, never from `NODE_LIBRARY`.
 *
 * Exactly the two branches of `syncDisplayNodesInContent` below: a panel gains
 * one input per widget its screen design draws, and the Touch node paired with
 * it gains one output per widget a finger can operate. Reading the library for
 * either shows only what was declared — for a Touch node that is the `controls`
 * bundle alone, so every named control a screen design publishes is invisible
 * on the canvas while being present in the saved file, wired correctly by the
 * store, and honoured by the generators. Derived rather than listed per reader,
 * because the outputs half arrived only when touch became its own node and the
 * canvas was not taught.
 */
export function hasDerivedDisplayPorts(nodeType: string): boolean {
  return nodeType === 'TransportDisplay' || nodeType === 'TouchInput'
}

/** Keep a panel's React Flow port metadata and cables derived
 * from its document. A document edit and any cable cleanup must land in the
 * same store write so undo can never restore one without the other. */
function syncDisplayNodesInContent(
  content: GraphContent,
  documents: DisplayDocumentRegistry,
): GraphContent {
  const portsByNode = new Map<string, {
    ports: { inputs: NodePort[]; outputs: NodePort[] }
    changedInputTypes: Set<string>
    changedOutputTypes: Set<string>
  }>()
  const panelsById = new Map(content.nodes
    .filter((node) => node.data.nodeType === 'TransportDisplay')
    .map((node) => [node.id, node]))
  const nodes = content.nodes.map((node) => {
    const library = LIBRARY_DEF.get(node.data.nodeType)
    let ports: { inputs: NodePort[]; outputs: NodePort[] } | null = null
    let properties = node.data.properties
    if (node.data.nodeType === 'TransportDisplay') {
      const displayId = String(node.data.properties.displayId ?? '')
      const document = displayId ? documents[displayId] : undefined
      /*
       * Widget inputs stay on the panel because the panel draws values into
       * widgets. Widget outputs belong to the paired Touch node below, because
       * they are finger intent rather than screen content.
       */
      ports = {
        inputs: [...(library?.inputs ?? []), ...(document ? displayDocumentInputPorts(document) : [])],
        outputs: [...(library?.outputs ?? [])],
      }
      /*
       * Which widgets read the panel's own source, derived onto the node.
       *
       * The same reason the ports are derived here: evaluation and the
       * generators work from the node, and a bound widget has no port to carry
       * the fact. One direction only — the document is the truth and this is
       * its projection, rewritten on every edit, so the two cannot drift.
       */
      properties = { ...node.data.properties, displayId, widgetSources: displayWidgetSources(document) }
    } else if (node.data.nodeType === 'TouchInput') {
      const panelId = String(node.data.properties.panelId ?? '')
      const panel = panelsById.get(panelId)
      const displayId = panel ? String(panel.data.properties.displayId ?? '') : ''
      const document = displayId ? documents[displayId] : undefined
      /*
       * Fixed-layout control outputs: when the panel has no custom design, the
       * Touch node exposes one output per control in the current layout.
       *
       * The layout is resolved from the panel's `display` input edge so that a
       * Waiting panel (no source wired) exposes no fictitious controls and a
       * Now Playing panel exposes only playPause and volume — the two controls
       * its layout actually draws.  These ports sit beside the existing
       * `controls` bundle output and the custom-design widget outputs.
       */
      const fixedControlPorts: NodePort[] = []
      // A design set aside keeps its widget ports (and their wires) for when
      // it returns, while the fixed layout it gave way to reads the glass.
      if (panel && !shownDesignId(panel.data.properties)) {
        const panelProps = panel.data.properties as Record<string, unknown>
        const touchCapable = displayHasTouch(String(panelProps.partId ?? ''))
        if (touchCapable) {
          const displayEdge = content.edges.find((e) => e.target === panel.id && e.targetHandle === 'display')
          const sourceNode = displayEdge ? content.nodes.find((n) => n.id === displayEdge.source) : undefined
          const kind = sourceNode ? DISPLAY_SOURCE_NODE_TYPES[String(sourceNode.data.nodeType ?? '')] : undefined
          const layout = asTransportDisplayLayout(panelProps.tftLayout) === 'Diagnostics'
            ? 'Diagnostics'
            : (kind ? transportLayoutForKind(kind, panelProps.tftLayout) : null) ?? 'Waiting'
          const controller = tftControllerForProps(panelProps)
          const rotation = asTftRotation(panelProps.tftRotation)
          if (controller) {
            for (const action of transportTouchActions(controller, rotation, layout)) {
              fixedControlPorts.push({
                id: action,
                label: TRANSPORT_TOUCH_ACTION_LABELS[action],
                dataType: TRANSPORT_TOUCH_ACTION_TYPES[action],
              })
            }
          }
        }
      }
      ports = {
        inputs: [...(library?.inputs ?? [])],
        outputs: [
          ...(library?.outputs ?? []),
          ...(document ? displayDocumentTouchOutputPorts(document) : []),
          ...fixedControlPorts,
          // The invitation, last: a screen design to put a control on is all
          // this needs, and it does not disappear once controls exist — a
          // panel can always take another.
          ...(document ? [{
            id: TOUCH_CONTROL_ADD_HANDLE,
            label: TOUCH_CONTROL_ADD_LABEL,
            dataType: TOUCH_CONTROL_ADD_DATA_TYPE,
          }] : []),
        ],
      }
    } else {
      return node
    }
    const previousInputs = new Map(
      ((node.data.inputs as Array<{ id: string; dataType: string }> | undefined) ?? [])
        .map((port) => [port.id, port.dataType]),
    )
    const previousOutputs = new Map(
      ((node.data.outputs as Array<{ id: string; dataType: string }> | undefined) ?? [])
        .map((port) => [port.id, port.dataType]),
    )
    portsByNode.set(node.id, {
      ports: ports!,
      changedInputTypes: new Set(ports.inputs
        .filter((port) => previousInputs.has(port.id) && previousInputs.get(port.id) !== port.dataType)
        .map((port) => port.id)),
      changedOutputTypes: new Set(ports.outputs
        .filter((port) => previousOutputs.has(port.id) && previousOutputs.get(port.id) !== port.dataType)
        .map((port) => port.id)),
    })
    return {
      ...node,
      data: {
        ...node.data,
        properties,
        ...ports!,
      },
    }
  })
  if (portsByNode.size === 0) return content
  const edges = content.edges.filter((edge) => {
    const source = portsByNode.get(edge.source)
    if (source && (source.changedOutputTypes.has(edge.sourceHandle ?? '')
      || !source.ports.outputs.some((port) => port.id === edge.sourceHandle))) return false
    const target = portsByNode.get(edge.target)
    if (target && (target.changedInputTypes.has(edge.targetHandle ?? '')
      || !target.ports.inputs.some((port) => port.id === edge.targetHandle))) return false
    return true
  })
  return { nodes, edges }
}

/**
 * Re-derive panel and Touch ports after a write that changed what they are
 * derived from: a panel's properties (its layout, design or part) or the wire
 * into its Display input. A Touch node's fixed-layout outputs follow both, and
 * validation, the board link and the generators read those outputs, so a
 * stale list reported a Fixed Transport panel as publishing no control.
 */
function withDisplaysResynced(s: GraphState, next: Partial<GraphState>): Partial<GraphState> {
  const merged = { ...s, ...next }
  const root = syncDisplayNodesInContent(
    { nodes: rootGraphNodes(merged), edges: rootGraphEdges(merged) },
    merged.displayDocuments,
  )
  return { ...next, ...withRootContent(merged, root) }
}

/** Whether removing these edges takes a wire off a panel's Display input. */
function unwiresPanel(nodes: readonly StudioNode[], removed: readonly StudioEdge[]): boolean {
  return removed.some((edge) => edge.targetHandle === 'display'
    && nodes.some((node) => node.id === edge.target && node.data.nodeType === 'TransportDisplay'))
}

/** Rebase one graph projection while keeping Display node ports derived from
 * `documents`. Ordinary edges come from `content`; edges incident to the
 * selected Display nodes come from `displayEdgeSource`, so the caller can
 * choose whether graph history or display history owns that part of a step. */
function syncDisplayProjection(
  content: GraphContent,
  documents: DisplayDocumentRegistry,
  displayEdgeSource: GraphContent,
  displayId?: string,
): GraphContent {
  // The panel carrying this design, plus the Touch node that publishes that
  // panel's widget controls: their document-derived ports and cables are what
  // a display-history step owns.
  const displayNodeIds = new Set(content.nodes
    .filter((node) => node.data.nodeType === 'TransportDisplay'
      && (displayId === undefined
        || String(node.data.properties.displayId ?? '') === displayId))
    .map((node) => node.id))
  for (const node of content.nodes) {
    if (node.data.nodeType !== 'TouchInput') continue
    if (displayNodeIds.has(String(node.data.properties.panelId ?? ''))) displayNodeIds.add(node.id)
  }
  const contentNodeIds = new Set(content.nodes.map((node) => node.id))
  const contentEdgeIds = new Set(content.edges.map((edge) => edge.id))
  const touchesDisplay = (edge: StudioEdge) => (
    displayNodeIds.has(edge.source) || displayNodeIds.has(edge.target)
  )
  const belongsToContent = (edge: StudioEdge) => (
    contentEdgeIds.has(edge.id)
      || (contentNodeIds.has(edge.source) && contentNodeIds.has(edge.target))
  )
  return syncDisplayNodesInContent(
    {
      nodes: content.nodes,
      edges: [
        ...content.edges.filter((edge) => !touchesDisplay(edge)),
        ...displayEdgeSource.edges.filter((edge) => touchesDisplay(edge) && belongsToContent(edge)),
      ],
    },
    documents,
  )
}

/** Display documents are the persisted payload of physical Display parts. A
 * loaded workspace may predate that ownership rule or contain a partially
 * exported part, so discard registry entries that no root-scoped Display node
 * can resolve. Live creation deliberately does not use this helper: adding a
 * part and its initial document spans two store actions. */
function pruneOrphanDisplayDocuments(
  documents: DisplayDocumentRegistry,
  rootNodes: StudioNode[],
): DisplayDocumentRegistry {
  const owned = new Set(rootNodes
    .filter((node) => node.data.nodeType === 'TransportDisplay')
    .map((node) => String(node.data.properties.displayId ?? '')))
  const entries = Object.entries(documents).filter(([displayId]) => owned.has(displayId))
  return entries.length === Object.keys(documents).length ? documents : Object.fromEntries(entries)
}

/** Drop a drawing once no panel names it. A shared drawing stays. */
function releaseUnnamedDocument(
  documents: DisplayDocumentRegistry,
  nodes: readonly StudioNode[],
  displayId: string | null,
): DisplayDocumentRegistry {
  if (!displayId || !documents[displayId]) return documents
  if (panelsNamingDocument(displayId, nodes).length > 0) return documents
  stashedDisplayHistory.delete(displayId)
  const next = { ...documents }
  delete next[displayId]
  return next
}

function freshDocumentId(
  panelId: string,
  documents: DisplayDocumentRegistry,
  nodes: readonly StudioNode[],
): string {
  const taken = (id: string) => Boolean(documents[id]) || panelsNamingDocument(id, nodes).length > 0
  if (!taken(panelId)) return panelId
  let suffix = 2
  while (taken(`${panelId}-${suffix}`)) suffix += 1
  return `${panelId}-${suffix}`
}

function duplicateNodeDocument(
  node: StudioNode,
  newId: string,
  documents: DisplayDocumentRegistry,
): { node: StudioNode; document?: DisplayDocument } {
  // Duplicating a panel duplicates the screen drawn on it: the design belongs
  // to the panel, so a copy of the panel is a copy of the screen, with widgets
  // of its own rather than two panels arguing over one set.
  if (node.data.nodeType !== 'TransportDisplay') return { node: { ...node, id: newId } }
  const sourceDisplayId = String(node.data.properties.displayId ?? '')
  const source = documents[sourceDisplayId]
  const document = source ? { ...structuredClone(source), displayId: newId } : undefined
  const ports = document ? displayDocumentPorts(document) : { inputs: [], outputs: [] }
  const library = LIBRARY_DEF.get('TransportDisplay')
  return {
    node: {
      ...node,
      id: newId,
      data: {
        ...node.data,
        properties: { ...node.data.properties, displayId: newId },
        inputs: [...(library?.inputs ?? []), ...ports.inputs],
        outputs: [...(library?.outputs ?? [])],
      },
    },
    document,
  }
}

function stashActiveDisplayHistory(displayId: string): void {
  const { pastStates, futureStates } = useGraphStore.temporal.getState()
  if (pastStates.length === 0 && futureStates.length === 0) {
    stashedDisplayHistory.delete(displayId)
    return
  }
  stashedDisplayHistory.set(displayId, { pastStates: [...pastStates], futureStates: [...futureStates] })
}

function restoreStashedDisplayHistory(displayId: string): void {
  const stacks = stashedDisplayHistory.get(displayId)
  stashedDisplayHistory.delete(displayId)
  const { nodes, edges, graphData, displayDocuments } = useGraphStore.getState()
  const rebase = (snapshots: Partial<HistorySlice>[]) => snapshots.map((snapshot) => {
    if (snapshot.musicLibrary !== undefined) return snapshot
    const target = snapshot.displayDocuments?.[displayId]
    const rebasedDocuments = { ...displayDocuments }
    if (target) rebasedDocuments[displayId] = target
    else delete rebasedDocuments[displayId]
    // A display-history step owns its document, but the document also owns the
    // outer node's ports and the cables attached to those ports. Rebuild that
    // root-scoped projection for every stashed snapshot rather than retaining
    // the current projection: otherwise reopening a display and undoing a
    // widget deletion restored the widget while leaving its port and cable
    // deleted.
    const scope = { nodes, edges, graphData, activeGraphId: useGraphStore.getState().activeGraphId }
    const currentRoot = { nodes: rootGraphNodes(scope), edges: rootGraphEdges(scope) }
    const historicRoot = scope.activeGraphId === ROOT_GRAPH_ID
      ? { nodes: snapshot.nodes ?? currentRoot.nodes, edges: snapshot.edges ?? currentRoot.edges }
      : snapshot.graphData?.[ROOT_GRAPH_ID] ?? currentRoot
    // Retain current graph cables except the document-owned display endpoints,
    // which have to come from the historical snapshot to bring a deleted role
    // back. The projection sync drops anything that is still incompatible
    // with the snapshot document.
    const root = syncDisplayProjection(
      currentRoot,
      rebasedDocuments,
      historicRoot,
      displayId,
    )
    return {
      nodes,
      edges,
      graphData,
      displayDocuments: rebasedDocuments,
      ...withRootContent(scope, root),
    }
  })
  useGraphStore.temporal.setState({
    pastStates: rebase(stacks?.pastStates ?? []),
    futureStates: rebase(stacks?.futureStates ?? []),
  })
}

/** Move undo/redo onto one display document without letting its steps alter
 * the active graph or another display. The editor calls the matching leave
 * function from its effect cleanup before the graph canvas becomes visible. */
export function enterDisplayHistoryScope(displayId: string): void {
  if (activeDisplayHistoryId === displayId) return
  if (activeDisplayHistoryId) leaveDisplayHistoryScope(activeDisplayHistoryId)
  flushHistoryDebounce()
  const temporalApi = useGraphStore.temporal.getState()
  temporalApi.pause()
  stashActiveHistory(useGraphStore.getState().activeGraphId)
  restoreStashedDisplayHistory(displayId)
  activeDisplayHistoryId = displayId
  temporalApi.resume()
}

export function leaveDisplayHistoryScope(displayId: string): void {
  if (activeDisplayHistoryId !== displayId) return
  flushHistoryDebounce()
  const temporalApi = useGraphStore.temporal.getState()
  temporalApi.pause()
  stashActiveDisplayHistory(displayId)
  activeDisplayHistoryId = null
  restoreStashedHistory(useGraphStore.getState().activeGraphId)
  temporalApi.resume()
}

/** Forget every stashed stack — used wherever history is genuinely invalidated
 *  (loading a project, restoring a snapshot), so a stale stack can't come back
 *  when the user next enters a group that happens to reuse an id. */
export function clearStashedGraphHistory(): void {
  stashedHistory.clear()
  stashedDisplayHistory.clear()
}

/** Every node array held by the undo/redo history — the live stacks plus the
 *  per-graph stashes above, since a stashed step can still be the only thing
 *  referencing a subgraph and the orphan sweep must not collect it. Annotated
 *  (not inferred) so the store creator can call it without a circular type
 *  dependency on the store's own inferred type. */
function historyNodeLists(): StudioNode[][] {
  const history = useGraphStore.temporal.getState()
  const lists: StudioNode[][] = [
    ...history.pastStates.map((snapshot) => snapshot.nodes ?? []),
    ...history.futureStates.map((snapshot) => snapshot.nodes ?? []),
  ]
  for (const stacks of stashedHistory.values()) {
    for (const snapshot of stacks.pastStates) lists.push(snapshot.nodes ?? [])
    for (const snapshot of stacks.futureStates) lists.push(snapshot.nodes ?? [])
  }
  return lists
}

const ORPHAN_PRUNE_DELAY_MS = 1_000
let orphanPruneTimer: ReturnType<typeof setTimeout> | undefined
function scheduleOrphanGraphPrune(): void {
  if (orphanPruneTimer) clearTimeout(orphanPruneTimer)
  orphanPruneTimer = setTimeout(() => {
    orphanPruneTimer = undefined
    useGraphStore.getState().pruneOrphanGraphs()
  }, ORPHAN_PRUNE_DELAY_MS)
}

// A burst of rapid edits (dragging a slider, typing in a text field) calls
// zundo's handleSet once per tick/keystroke. Debouncing it naively would keep
// only the *last* call's pastState — undoing the burst would then revert just
// the final tiny increment instead of the whole gesture. So pin the pastState
// from the first call in a burst, and only push a snapshot once the burst has
// gone quiet, using the most recent currentState/deltaState by then.
let flushHistoryDebounce = (): void => {}
let applyingHistory = false

function debounceHandleSet<Fn extends (pastState: never, replace: never, currentState: never, deltaState?: never) => void>(
  fn: Fn,
  ms: number,
  /** What one set changed; a burst continues only while this stays the same. */
  burstKey: (pastState: Parameters<Fn>[0], currentState: Parameters<Fn>[2]) => string,
): Fn {
  type Args = Parameters<Fn>
  let timer: ReturnType<typeof setTimeout> | undefined
  let burstStart: Args[0] | undefined
  let burstKeyOpen: string | undefined
  let latestArgs: Args | undefined
  // Sets made in one synchronous run are one action (a template applied, then
  // its wires): they always share a step, whatever each changed.
  let tickOpen = false
  const flush = () => {
    if (timer === undefined || latestArgs === undefined) return
    clearTimeout(timer)
    timer = undefined
    const [, replace, currentState, deltaState] = latestArgs
    latestArgs = undefined
    fn(burstStart as Args[0], replace, currentState, deltaState)
    burstStart = undefined
  }
  flushHistoryDebounce = flush
  return ((...args: Args) => {
    const [pastState, , currentState] = args
    // A different edit inside the window is its own undo step: flush the
    // burst it would otherwise have joined.
    const key = burstKey(pastState, currentState)
    const sameTick = tickOpen
    if (!tickOpen) {
      tickOpen = true
      void Promise.resolve().then(() => { tickOpen = false })
    }
    if (timer !== undefined && key !== burstKeyOpen && !sameTick) flush()
    burstKeyOpen = key
    if (timer === undefined) burstStart = pastState
    latestArgs = args
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      flush()
    }, ms)
  }) as Fn
}

let structuralEdit = 0

/**
 * Which edit one history push is, for `debounceHandleSet`: the ids of the
 * nodes whose content changed, when nothing else did. Keystrokes in one field
 * and the ticks of one slider share a key and fold into one undo step; an
 * edit to another node, an added or removed node, a wire, a deck or screen
 * change each get a key of their own, so two separate actions inside the
 * 400 ms window stay two steps.
 */
function historyBurstKey(past: HistorySlice, current: HistorySlice): string {
  const structural = () => {
    structuralEdit += 1
    return `structural:${structuralEdit}`
  }
  if (past.edges !== current.edges || past.displayDocuments !== current.displayDocuments
    || past.performanceDeck !== current.performanceDeck) return structural()
  const changed: string[] = []
  // False when the node list itself changed (a node added, removed or moved).
  const collect = (before: StudioNode[], after: StudioNode[], graph: string): boolean => {
    if (before.length !== after.length) return false
    for (let i = 0; i < after.length; i++) {
      if (before[i].id !== after[i].id) return false
      if (before[i] !== after[i]) changed.push(`${graph}/${after[i].id}`)
    }
    return true
  }
  if (!collect(past.nodes, current.nodes, '')) return structural()
  // Inside a group the root graph lives in graphData, so an edit to a root
  // node (a Board brightness slider) changes graphData, not `nodes`.
  if (past.graphData !== current.graphData) {
    const before = past.graphData ?? {}
    const after = current.graphData ?? {}
    const ids = Object.keys(after)
    if (ids.length !== Object.keys(before).length) return structural()
    for (const id of ids) {
      const was = before[id]
      const now = after[id]
      if (was === now) continue
      if (!was || was.edges !== now.edges || !collect(was.nodes, now.nodes, id)) return structural()
    }
  }
  return `nodes:${changed.join(',')}`
}

// React Flow's `selected` flag is per-node UI state, not an undoable graph
// edit (see the `partialize` comment below) — compare nodes ignoring it so a
// plain click-to-select doesn't produce its own history entry. `applyChanges`
// (xyflow) always shallow-copies a touched node (`{ ...element }`) and mutates
// only the fields a change actually touches, so every other field keeps its
// prior reference — a per-field reference compare is safe and cheap here.
function nodeEqualIgnoringSelection(a: StudioNode, b: StudioNode): boolean {
  if (a === b) return true
  // A node that has never been selected has no `selected` key at all (xyflow
  // only adds it once a 'select' change lands), so union rather than
  // intersect the two key sets before ignoring `selected`.
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof StudioNode>
  keys.delete('selected')
  for (const k of keys) {
    if (a[k] !== b[k]) return false
  }
  return true
}

function nodesEqualIgnoringSelection(a: StudioNode[], b: StudioNode[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((n, i) => nodeEqualIgnoringSelection(n, b[i]))
}

// While a node is mid-drag, the `equality` option below treats every
// per-pointer-move set() as unchanged so history isn't spammed with one
// snapshot per frame. That means the pastState zundo would otherwise hand to
// handleSet once the drag ends is whatever set() ran right before — a
// mid-drag frame, not the state from before the drag started. Stash the real
// pre-drag state the moment dragging begins, and swap it back in for the
// post-drag push (see `handleSet` below) so a single Undo reverts the whole
// gesture instead of landing on an almost-identical mid-drag frame.
let preDragHistoryState: HistorySlice | undefined

function withIrRemoteButtons(content: GraphContent, nodeId: string, buttons: IrRemoteButton[], edges = content.edges): GraphContent {
  return {
    nodes: content.nodes.map((node) => {
      if (node.id !== nodeId || node.data.nodeType !== 'IRRemoteInput') return node
      const properties = node.data.properties as Record<string, unknown>
      return {
        ...node,
        data: {
          ...node.data,
          properties: { ...properties, buttons },
          outputs: irRemoteOutputs(buttons),
        },
      }
    }),
    edges,
  }
}

function editIrRemote(
  state: { activeGraphId: string; nodes: StudioNode[]; edges: StudioEdge[]; graphData: Record<string, GraphContent> },
  nodeId: string,
  edit: (buttons: IrRemoteButton[]) => IrRemoteButton[],
  edgesOf: (edges: StudioEdge[]) => StudioEdge[] = (edges) => edges,
) {
  const apply = (content: GraphContent): GraphContent => {
    const node = content.nodes.find((entry) => entry.id === nodeId && entry.data.nodeType === 'IRRemoteInput')
    if (!node) return content
    const buttons = edit(normalizeIrRemoteButtons((node.data.properties as { buttons?: unknown }).buttons))
    return withIrRemoteButtons(content, nodeId, buttons, edgesOf(content.edges))
  }
  if (state.activeGraphId === ROOT_GRAPH_ID) return apply({ nodes: state.nodes, edges: state.edges })
  const root = state.graphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] }
  return { graphData: { ...state.graphData, [ROOT_GRAPH_ID]: apply(root) } }
}

export const useGraphStore = create<GraphState>()(
  temporal(
    (set) => ({
      nodes: [],
      edges: [],
      selectedNodeId: null,
      clipboard: null,

      activeGraphId: ROOT_GRAPH_ID,
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
      graphData: {},

      trusted: true,
      setTrusted: (trusted) =>
        set((s) => {
          // Trusting a project remembers everything in it on this machine, so
          // neither it nor any pattern or file carrying the same code asks
          // again, in this project or any other.
          if (trusted) rememberContent(s.nodes, s.graphData)
          return { trusted }
        }),
      buildProfile: undefined,
      setBuildProfile: (buildProfile) => set({ buildProfile: buildProfile ? normalizeBuildProfile(buildProfile) : undefined }),
      updateBuildProfile: (updater) =>
        set((s) => ({
          buildProfile: (() => {
            const next = updater(s.buildProfile)
            return next ? normalizeBuildProfile(next) ?? emptyBuildProfile() : undefined
          })(),
        })),

      performanceDeck: blankDeckConfig(),
      displayDocuments: {},
      setDisplayDocument: (document) => set((s) => {
        const normalized = normalizeDisplayDocument(document)
        if (!normalized) return {}
        const displayDocuments = { ...s.displayDocuments, [normalized.displayId]: normalized }
        const root = syncDisplayNodesInContent(
          { nodes: rootGraphNodes(s), edges: rootGraphEdges(s) },
          displayDocuments,
        )
        return { displayDocuments, ...withRootContent(s, root) }
      }),
      removeDisplayDocument: (displayId) => set((s) => {
        if (!s.displayDocuments[displayId]) return {}
        stashedDisplayHistory.delete(displayId)
        const displayDocuments = { ...s.displayDocuments }
        delete displayDocuments[displayId]
        const root = syncDisplayNodesInContent(
          { nodes: rootGraphNodes(s), edges: rootGraphEdges(s) },
          displayDocuments,
        )
        return { displayDocuments, ...withRootContent(s, root) }
      }),
      /*
       * A panel is the only thing that can say how large a screen design is,
       * so the design is created *from* the panel rather than dropped loose
       * and measured afterwards (HW-07). Doing it in one `set` means one undo
       * step puts the node, its document and the mount wire back together —
       * a design half-created is exactly the unsized state this action exists
       * to make unreachable.
       */
      /*
       * Give a panel a screen to draw.
       *
       * One store write: the document exists at the panel's own rotated size,
       * keyed by the panel, and the panel names it. Nothing is minted on the
       * canvas and nothing is wired, because the design belongs to the glass
       * it was drawn for — there is no second node to place and no cable to
       * forget.
       */
      createScreenDesignForPanel: (panelId) => set((s) => {
        const nodes = rootGraphNodes(s)
        const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
        if (!panel) return {}
        // Already has one: this is the create action, not a swap.
        if (String(panel.data.properties.displayId ?? '')) return {}
        const geometry = mountedPanelGeometry(panel.data.properties)
        if (!geometry) return {}
        const documentId = panelId
        const displayDocuments = {
          ...s.displayDocuments,
          [documentId]: createDisplayDocument(documentId, geometry.width, geometry.height, geometry.rotation),
        }
        return {
          displayDocuments,
          ...withRootContent(s, {
            nodes: nodes.map((node) => (node.id === panelId
              // Created to be shown: the Layout names it, which is also what
              // lets choosing a fixed layout later set it aside.
              ? { ...node, data: { ...node.data, properties: { ...node.data.properties, displayId: documentId, tftLayout: CUSTOM_DESIGN_LAYOUT } } }
              : node)),
            edges: rootGraphEdges(s),
          }),
        }
      }),

      adoptScreenDesign: (panelId, documentId) => set((s) => {
        const nodes = rootGraphNodes(s)
        const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
        const document = s.displayDocuments[documentId]
        if (!panel || !document) return {}
        const current = String(panel.data.properties.displayId ?? '')
        if (current === documentId && String(panel.data.properties.tftLayout ?? '') === CUSTOM_DESIGN_LAYOUT) return {}
        const geometry = mountedPanelGeometry(panel.data.properties)
        if (!geometry) return {}
        if (geometry.width !== document.designSize.width || geometry.height !== document.designSize.height) return {}
        const nextNodes = nodes.map((node) => (node.id === panelId
          ? {
            ...node,
            data: {
              ...node.data,
              properties: { ...node.data.properties, displayId: documentId, tftLayout: CUSTOM_DESIGN_LAYOUT },
            },
          }
          : node))
        const displayDocuments = current === documentId
          ? s.displayDocuments
          : releaseUnnamedDocument(s.displayDocuments, nextNodes, current)
        const root = syncDisplayNodesInContent(
          { nodes: nextNodes, edges: rootGraphEdges(s) },
          displayDocuments,
        )
        return { displayDocuments, ...withRootContent(s, root) }
      }),

      detachScreenDesign: (panelId) => set((s) => {
        const nodes = rootGraphNodes(s)
        const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
        if (!panel) return {}
        const documentId = String(panel.data.properties.displayId ?? '')
        const document = documentId ? s.displayDocuments[documentId] : undefined
        if (!document || panelsNamingDocument(documentId, nodes).length < 2) return {}
        const newId = freshDocumentId(panelId, s.displayDocuments, nodes)
        const displayDocuments = {
          ...s.displayDocuments,
          [newId]: { ...structuredClone(document), displayId: newId },
        }
        const nextNodes = nodes.map((node) => (node.id === panelId
          ? { ...node, data: { ...node.data, properties: { ...node.data.properties, displayId: newId } } }
          : node))
        const root = syncDisplayNodesInContent(
          { nodes: nextNodes, edges: rootGraphEdges(s) },
          displayDocuments,
        )
        return { displayDocuments, ...withRootContent(s, root) }
      }),

      panicActive: false,
      panicRestoreValues: null,
      workspaceLoadCount: 0,

      pinProperty: (nodeId, propertyKey) =>
        set((s) => {
          if (s.performanceDeck.pins.some((p) => p.nodeId === nodeId && p.propertyKey === propertyKey)) return s
          const node = s.nodes.find((n) => n.id === nodeId)
          if (!node) return s
          const value = node.data.properties[propertyKey]
          const shape = deriveControlShape(node.data.nodeType, propertyKey, value)
          const pin: PinnedControl = {
            id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            nodeId,
            propertyKey,
            label: `${node.data.label} · ${propertyKey}`,
            createdAt: Date.now(),
            ...shape,
          }
          return { performanceDeck: { ...s.performanceDeck, pins: [...s.performanceDeck.pins, pin] } }
        }),

      unpinProperty: (pinId) =>
        set((s) => ({
          performanceDeck: { ...s.performanceDeck, pins: s.performanceDeck.pins.filter((p) => p.id !== pinId) },
        })),

      renamePin: (pinId, label) =>
        set((s) => ({
          performanceDeck: {
            ...s.performanceDeck,
            pins: s.performanceDeck.pins.map((p) => (p.id === pinId ? { ...p, label } : p)),
          },
        })),

      saveScene: (name) => {
        // Suffixed like a pin's id: two scenes saved in the same millisecond
        // shared an id, and a morph between them interpolated one with itself.
        const id = `scene-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        set((s) => {
          const now = Date.now()
          const values = pinnedValues(s)
          const scene: ParameterScene = { id, name: name.trim() || 'Untitled scene', values, createdAt: now, updatedAt: now }
          return { performanceDeck: { ...s.performanceDeck, scenes: [...s.performanceDeck.scenes, scene] } }
        })
        return id
      },

      updateScene: (sceneId) =>
        set((s) => {
          const now = Date.now()
          const values = pinnedValues(s)
          return {
            performanceDeck: {
              ...s.performanceDeck,
              scenes: s.performanceDeck.scenes.map((sc) => (sc.id === sceneId ? { ...sc, values, updatedAt: now } : sc)),
            },
          }
        }),

      deleteScene: (sceneId) =>
        set((s) => ({
          performanceDeck: { ...s.performanceDeck, scenes: s.performanceDeck.scenes.filter((sc) => sc.id !== sceneId) },
        })),

      recallScene: (sceneId) => {
        // A scene jump is one atomic operation, not a gesture — exclude it
        // from undo history entirely (mirrors enterGraph's navigation pause),
        // rather than let it land as an ordinary (if coalesced) undo step.
        const temporalApi = useGraphStore.temporal.getState()
        temporalApi.pause()
        set((s) => {
          const scene = s.performanceDeck.scenes.find((sc) => sc.id === sceneId)
          if (!scene) return s
          const pinsById = new Map(s.performanceDeck.pins.map((p) => [p.id, p]))
          return editDeckNodes(s, (nodes) => nodes.map((n) => {
            let changed: Record<string, unknown> | null = null
            for (const [pinId, value] of Object.entries(scene.values)) {
              const pin = pinsById.get(pinId)
              if (!pin || pin.nodeId !== n.id) continue
              changed = changed ?? { ...n.data.properties }
              changed[pin.propertyKey] = value
            }
            return changed ? { ...n, data: { ...n.data, properties: changed } } : n
          }))
        })
        queueMicrotask(() => temporalApi.resume())
      },

      panic: () => {
        const temporalApi = useGraphStore.temporal.getState()
        temporalApi.pause()
        set((s) => {
          if (s.panicActive) return s
          const restore: { nodeId: string; propertyKey: string; value: unknown }[] = []
          const targets = new Map<string, Set<string>>() // nodeId -> propertyKeys to zero
          const addTarget = (nodeId: string, propertyKey: string) => {
            if (!targets.has(nodeId)) targets.set(nodeId, new Set())
            targets.get(nodeId)!.add(propertyKey)
          }
          const reachable = deckNodes(s)
          for (const pin of s.performanceDeck.pins) {
            const node = reachable.find((n) => n.id === pin.nodeId)
            if (!node) continue
            const value = node.data.properties[pin.propertyKey]
            if (typeof value !== 'number' && typeof value !== 'boolean') continue
            addTarget(pin.nodeId, pin.propertyKey)
          }
          // Master brightness always goes dark on panic, whether or not the
          // user pinned it — otherwise "blackout" could do nothing visible.
          // The Board is hardware, so it is read from the root graph even
          // while a group is open on the canvas.
          const hardware = rootGraphNodes(s)
          const controller = hardware.find((n) => n.data.nodeType === 'Board')
            ?? hardware.find((n) => n.data.nodeType === 'MatrixOutput')
          if (controller) addTarget(controller.id, 'brightness')

          for (const [nodeId, keys] of targets) {
            const node = reachable.find((n) => n.id === nodeId)
            if (!node) continue
            for (const key of keys) restore.push({ nodeId, propertyKey: key, value: node.data.properties[key] })
          }

          const edited = editDeckNodes(s, (nodes) => nodes.map((n) => {
            const keys = targets.get(n.id)
            if (!keys) return n
            const properties = { ...n.data.properties }
            for (const key of keys) properties[key] = typeof properties[key] === 'boolean' ? false : 0
            return { ...n, data: { ...n.data, properties } }
          }))
          return { ...edited, panicActive: true, panicRestoreValues: restore }
        })
        queueMicrotask(() => temporalApi.resume())
      },

      restorePanic: () => {
        const temporalApi = useGraphStore.temporal.getState()
        temporalApi.pause()
        set((s) => {
          if (!s.panicActive || !s.panicRestoreValues) return s
          const byNode = new Map<string, { propertyKey: string; value: unknown }[]>()
          for (const entry of s.panicRestoreValues) {
            if (!byNode.has(entry.nodeId)) byNode.set(entry.nodeId, [])
            byNode.get(entry.nodeId)!.push(entry)
          }
          const edited = editDeckNodes(s, (nodes) => nodes.map((n) => {
            const entries = byNode.get(n.id)
            if (!entries) return n
            const properties = { ...n.data.properties }
            for (const e of entries) properties[e.propertyKey] = e.value
            return { ...n, data: { ...n.data, properties } }
          }))
          return { ...edited, panicActive: false, panicRestoreValues: null }
        })
        queueMicrotask(() => temporalApi.resume())
      },

      addMidiBinding: (binding) =>
        set((s) => {
          // One binding per target — a fresh learn replaces any existing
          // binding for the same pin/action/morph rather than stacking.
          const filtered = s.performanceDeck.midiBindings.filter(
            (b) => JSON.stringify(b.target) !== JSON.stringify(binding.target)
          )
          const next: MidiBinding = { ...binding, id: `midi-${Date.now()}`, createdAt: Date.now() }
          return { performanceDeck: { ...s.performanceDeck, midiBindings: [...filtered, next] } }
        }),

      removeMidiBinding: (bindingId) =>
        set((s) => ({
          performanceDeck: {
            ...s.performanceDeck,
            midiBindings: s.performanceDeck.midiBindings.filter((b) => b.id !== bindingId),
          },
        })),

      addKeyBinding: (binding) =>
        set((s) => {
          const filtered = s.performanceDeck.keyBindings.filter((b) => b.combo !== binding.combo)
          const next: KeyBinding = { ...binding, id: `key-${Date.now()}`, createdAt: Date.now() }
          return { performanceDeck: { ...s.performanceDeck, keyBindings: [...filtered, next] } }
        }),

      removeKeyBinding: (bindingId) =>
        set((s) => ({
          performanceDeck: {
            ...s.performanceDeck,
            keyBindings: s.performanceDeck.keyBindings.filter((b) => b.id !== bindingId),
          },
        })),

      onNodesChange: (changes) => {
        if (changes.some((change) => change.type === 'remove')) scheduleOrphanGraphPrune()
        set((s) => {
          /*
           * A panel deleted from the keyboard takes its glass and its design.
           *
           * React Flow's Delete key arrives here as plain remove changes, not
           * through `removeNodeCompletely`, so the pairing that action applies
           * has to be applied here too — or the Touch node is left pointing at
           * a panel that no longer exists, and the design at a panel nobody has.
           */
          const removedPanels = new Set(changes.flatMap((change) => (
            change.type === 'remove'
              && s.nodes.some((node) => node.id === change.id && node.data.nodeType === 'TransportDisplay')
              ? [change.id] : []
          )))
          const companions = s.nodes.filter((node) => node.data.nodeType === 'TouchInput'
            && removedPanels.has(String(node.data.properties.panelId ?? ''))
            && !changes.some((change) => change.type === 'remove' && change.id === node.id))
          if (companions.length > 0) {
            changes = [...changes, ...companions.map((node) => ({ type: 'remove' as const, id: node.id }))]
          }
          const companionIds = new Set(companions.map((node) => node.id))
          const edges = companionIds.size > 0
            ? s.edges.filter((edge) => !companionIds.has(edge.source) && !companionIds.has(edge.target))
            : s.edges
          const remaining = s.nodes.filter((node) => !removedPanels.has(node.id) && !companionIds.has(node.id))
          let displayDocuments = s.displayDocuments
          for (const panel of s.nodes.filter((node) => removedPanels.has(node.id))) {
            const displayId = String(panel.data.properties.displayId ?? '')
            const released = releaseUnnamedDocument(displayDocuments, remaining, displayId)
            if (released !== displayDocuments) displayDocuments = released
          }
          let nodes = applyNodeChanges(changes, s.nodes) as StudioNode[]
          // Once a click-to-add node has been measured, lift it by half its
          // height so it settles centred on the drop point (see pendingCentreY).
          if (pendingCentreY.size) {
            nodes = nodes.map((n) => {
              const centreY = pendingCentreY.get(n.id)
              const h = n.measured?.height
              if (centreY === undefined || !h) return n
              pendingCentreY.delete(n.id)
              return { ...n, position: { ...n.position, y: centreY - h / 2 } }
            })
          }
          const selectedNodeId = s.selectedNodeId && nodes.some((n) => n.id === s.selectedNodeId)
            ? s.selectedNodeId
            : null
          return { nodes, edges, displayDocuments, selectedNodeId }
        })
      },

      onEdgesChange: (changes) =>
        set((s) => {
          const next = { edges: applyEdgeChanges(changes, s.edges) }
          const removed = new Set(changes.flatMap((change) => (change.type === 'remove' ? [change.id] : [])))
          return unwiresPanel(s.nodes, s.edges.filter((edge) => removed.has(edge.id))) ? withDisplaysResynced(s, next) : next
        }),

      onConnect: (connection) =>
        set((s) => completeConnection(s, connection)),

      connectRoot: (connection) =>
        set((s) => {
          const nodes = rootGraphNodes(s)
          const rootEdges = rootGraphEdges(s)
          const grown = materializeButtonBankConnection(nodes, connection)
          const resolved = grown.connection
          const src = grown.nodes.find((n) => n.id === resolved.source)
          const color = edgeStrokeForPort(src, resolved.sourceHandle ?? undefined)
          const replaced = resolved.target && resolved.targetHandle
            ? rootEdges.filter((edge) => !(edge.target === resolved.target && edge.targetHandle === resolved.targetHandle))
            : rootEdges
          const edges = addEdge(
            { ...resolved, type: 'glowEdge', reconnectable: 'target', style: { stroke: color } },
            replaced,
          )
          const next = withRootContent(s, {
            edges,
            nodes: withAdoptedMirrorPin(grown.nodes, edges, resolved),
          })
          return resolved.targetHandle === 'display' ? withDisplaysResynced(s, next) : next
        }),

      removeEdge: (id) =>
        set((s) => {
          const next = { edges: s.edges.filter((e) => e.id !== id) }
          return unwiresPanel(s.nodes, s.edges.filter((e) => e.id === id)) ? withDisplaysResynced(s, next) : next
        }),

      removeButtonBankEntry: (nodeId, entryId) =>
        set((s) => {
          const handle = buttonBankHandle(entryId)
          const removeFrom = (content: GraphContent): GraphContent => ({
            nodes: content.nodes.map((node) => {
              if (node.id !== nodeId || node.data.nodeType !== 'ButtonBank') return node
              const properties = node.data.properties as Record<string, unknown>
              const buttons = normalizeButtonBankEntries(properties.buttons)
                .filter((button) => button.id !== entryId)
              return {
                ...node,
                data: {
                  ...node.data,
                  properties: { ...properties, buttons },
                  outputs: buttonBankOutputs(buttons),
                },
              }
            }),
            edges: content.edges.filter((edge) => !(edge.source === nodeId && edge.sourceHandle === handle)),
          })
          if (s.activeGraphId === ROOT_GRAPH_ID) return removeFrom({ nodes: s.nodes, edges: s.edges })
          const root = s.graphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] }
          return { graphData: { ...s.graphData, [ROOT_GRAPH_ID]: removeFrom(root) } }
        }),

      addIrRemoteButton: (nodeId) =>
        set((s) => editIrRemote(s, nodeId, (buttons) => appendIrRemoteButton(buttons))),

      addIrKitRemote: (nodeId) =>
        set((s) => editIrRemote(s, nodeId, (buttons) => appendIrKitRemote(buttons))),

      learnIrRemoteButton: (nodeId, draft) => {
        let error: string | null = null
        set((state) => {
          const content = state.activeGraphId === ROOT_GRAPH_ID
            ? { nodes: state.nodes, edges: state.edges }
            : (state.graphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] })
          const node = content.nodes.find((entry) => entry.id === nodeId && entry.data.nodeType === 'IRRemoteInput')
          if (!node) {
            error = 'The IR receiver is no longer on the bench.'
            return state
          }
          const result = insertIrRemoteButton((node.data.properties as { buttons?: unknown }).buttons, draft)
          if ('error' in result) {
            error = result.error
            return state
          }
          const handle = irRemoteButtonHandle(result.buttons[result.buttons.length - 1].id)
          return editIrRemote(state, nodeId, () => result.buttons, (edges) => edges.map((edge) =>
            edge.source === nodeId && edge.sourceHandle === IR_REMOTE_LEARN_HANDLE
              ? { ...edge, sourceHandle: handle }
              : edge,
          ))
        })
        return error
      },

      updateIrRemoteButton: (nodeId, entryId, patch) =>
        set((s) => editIrRemote(s, nodeId, (buttons) => patchIrRemoteButton(buttons, entryId, patch))),

      removeIrRemoteButton: (nodeId, entryId) =>
        set((s) => editIrRemote(
          s,
          nodeId,
          (buttons) => buttons.filter((button) => button.id !== entryId),
          (edges) => edges.filter((edge) => !(edge.source === nodeId && edge.sourceHandle === irRemoteButtonHandle(entryId))),
        )),

      reconnectNoodle: (oldEdge, newConnection) =>
        set((s) => {
          const sibling = newConnection.targetHandle ? EXCLUSIVE_SIBLING_INPUT[newConnection.targetHandle] : undefined
          const replaced = newConnection.target && newConnection.targetHandle
            ? s.edges.filter((e) => e.id === oldEdge.id || !(e.target === newConnection.target && (
              e.targetHandle === newConnection.targetHandle || (sibling !== undefined && e.targetHandle === sibling)
            )))
            : s.edges
          const edges = reconnectEdge(oldEdge, newConnection, replaced)
          const src = s.nodes.find((n) => n.id === newConnection.source)
          const color = edgeStrokeForPort(src, newConnection.sourceHandle ?? undefined)
          return {
            edges: edges.map((edge) => edge.id === oldEdge.id ? { ...edge, style: { ...edge.style, stroke: color } } : edge),
          }
        }),

      addNode: (node, centreOnDrop) => {
        set((s) => {
          // A part added from the hardware view belongs on the bench, which is
          // the root graph — never sealed inside whichever pattern group the
          // canvas happens to be showing.
          // A Debug node tests root hardware, so it lives there too.
          const rootScoped = (isHardwareNodeType(node.data.nodeType) || node.data.nodeType === DEBUG_NODE_TYPE)
            && s.activeGraphId !== ROOT_GRAPH_ID
          const target = rootScoped ? rootGraphNodes(s) : s.nodes
          if (!canAddNodeType(target, node.data.nodeType)) return s
          if (centreOnDrop) pendingCentreY.set(node.id, node.position.y)
          const next = [
            ...target.map((n) => (n.selected ? { ...n, selected: false } : n)),
            { ...stampActiveBoard(node, rootGraphNodes(s), rootScoped || s.activeGraphId === ROOT_GRAPH_ID), selected: !rootScoped },
          ]
          if (rootScoped) return withRootNodes(s, next)
          return { nodes: next, selectedNodeId: node.id }
        })
      },

      insertNodeOnEdge: (node, edgeId, inHandle, outHandle) =>
        set((s) => {
          if (!canAddNodeType(s.nodes, node.data.nodeType)) return s
          const old = s.edges.find((e) => e.id === edgeId)
          if (!old) return { nodes: [...s.nodes, node] }
          const srcNode = s.nodes.find((n) => n.id === old.source)
          const srcColor = edgeStrokeForPort(srcNode, old.sourceHandle ?? undefined)
          const newColor = edgeStrokeForPort(node, outHandle ?? undefined)
          // Two new noodles replace the old one, matching onConnect's style so the
          // MiniMap/reconnect behaviour is identical.
          const e1 = {
            id: `e-${node.id}-in`, source: old.source!, sourceHandle: old.sourceHandle,
            target: node.id, targetHandle: inHandle,
            type: 'glowEdge', reconnectable: 'target', style: { stroke: srcColor },
          } as StudioEdge
          const e2 = {
            id: `e-${node.id}-out`, source: node.id, sourceHandle: outHandle,
            target: old.target!, targetHandle: old.targetHandle,
            type: 'glowEdge', reconnectable: 'target', style: { stroke: newColor },
          } as StudioEdge
          const nodes = [
            ...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
            { ...node, selected: true },
          ]
          const edges = [...s.edges.filter((e) => e.id !== edgeId), e1, e2]
          return { nodes: spreadNodesByEdges(nodes, edges), edges, selectedNodeId: node.id }
        }),

      spliceNodeOnEdge: (nodeId, edgeId, inHandle, outHandle) =>
        set((s) => {
          const node = s.nodes.find((n) => n.id === nodeId)
          const old = s.edges.find((e) => e.id === edgeId)
          // Existing-node splicing is deliberately limited to loose nodes; a
          // connected node would otherwise silently tear or duplicate wiring.
          if (!node || !old || s.edges.some((e) => e.source === nodeId || e.target === nodeId)) return s
          const srcNode = s.nodes.find((n) => n.id === old.source)
          const srcColor = edgeStrokeForPort(srcNode, old.sourceHandle ?? undefined)
          const newColor = edgeStrokeForPort(node, outHandle)
          const e1 = {
            id: `e-${node.id}-in`, source: old.source!, sourceHandle: old.sourceHandle,
            target: node.id, targetHandle: inHandle,
            type: 'glowEdge', reconnectable: 'target', style: { stroke: srcColor },
          } as StudioEdge
          const e2 = {
            id: `e-${node.id}-out`, source: node.id, sourceHandle: outHandle,
            target: old.target!, targetHandle: old.targetHandle,
            type: 'glowEdge', reconnectable: 'target', style: { stroke: newColor },
          } as StudioEdge
          const edges = [...s.edges.filter((e) => e.id !== edgeId), e1, e2]
          return { nodes: spreadNodesByEdges(s.nodes, edges), edges }
        }),

      spreadNodes: () =>
        set((s) => ({ nodes: spreadNodesByEdges(s.nodes, s.edges) })),

      selectNode: (id) => set({ selectedNodeId: id }),

      /*
       * "Take me to this node" — an exclusive selection made in code.
       *
       * Distinct from `selectNode`, which deliberately only records our own
       * `selectedNodeId`: React Flow drives its `selected` flags itself on a
       * canvas click, and `onNodeClick` fires for ctrl-click too, so making
       * that action exclusive would collapse a multi-selection every time a
       * node was added to one.
       *
       * Nothing sets those flags for a selection made in code, though, which
       * left the previously-clicked node still React-Flow-selected: it kept
       * RF's own elevation, tied with ours, and won on DOM order — so the
       * hardware view would centre on a node that stayed underneath the one
       * you had selected before. Two nodes also drew as selected at once.
       *
       * Returns the array unchanged when the flags already agree, so this
       * costs nothing when the node was already the lone selection.
       */
      focusNode: (id) => set((s) => {
        // Focusing a hardware part from the hardware view while a group is open
        // has to bring the canvas back to the graph the part is actually in;
        // selecting an id the active graph does not contain shows nothing.
        if (!s.nodes.some((node) => node.id === id) && rootGraphNodes(s).some((node) => node.id === id)) {
          queueMicrotask(() => {
            useGraphStore.getState().enterGraph(ROOT_GRAPH_ID)
            useGraphStore.getState().focusNode(id)
          })
          return { selectedNodeId: id }
        }
        if (!s.nodes.some((node) => (node.selected ?? false) !== (node.id === id))) {
          return { selectedNodeId: id }
        }
        return {
          selectedNodeId: id,
          nodes: s.nodes.map((node) => {
            const selected = node.id === id
            return (node.selected ?? false) === selected ? node : { ...node, selected }
          }),
        }
      }),

      selectAllNodes: () =>
        set((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: true })) })),

      clearSelection: () =>
        set((s) => ({
          selectedNodeId: null,
          nodes: s.nodes.some((n) => n.selected)
            ? s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n))
            : s.nodes,
        })),

      copyNode: (id) =>
        set((s) => {
          const node = s.nodes.find((n) => n.id === id)
          return node ? { clipboard: { nodes: [node], edges: [], fromUntrusted: !s.trusted } } : s
        }),

      copySelection: () =>
        set((s) => {
          const selected = s.nodes.filter((n) => n.selected)
          if (selected.length === 0) return s
          const idSet = new Set(selected.map((n) => n.id))
          const internal = s.edges.filter((e) => idSet.has(e.source!) && idSet.has(e.target!))
          return { clipboard: { nodes: selected, edges: internal, fromUntrusted: !s.trusted } }
        }),

      pasteNode: (position) =>
        set((s) => {
          if (!s.clipboard || s.clipboard.nodes.length === 0) return s
          const { nodes: copied, edges: copiedEdges } = s.clipboard
          // A pattern group is not the bench. Copying a Pot Input or an Info
          // Display in the root graph and pasting it inside a group would put a
          // hardware part somewhere the root-graph-only invariant says it cannot
          // be — the one door left open after `createGroup` learned to leave
          // them behind. Scene-level sources are refused for the same reason a
          // group never seals one inside.
          const inRootGraph = s.activeGraphId === ROOT_GRAPH_ID
          // Nor may a group land inside itself: a Group (or a collection)
          // whose content reaches the graph being pasted into would expand
          // for ever, and only the build would say so.
          const pastable = copied.filter((n) =>
            canAddNodeType(s.nodes, n.data.nodeType)
            && (inRootGraph || !isGroupExcludedNodeType(n.data.nodeType))
            && (inRootGraph || !graphReaches(s.graphData, [n], s.activeGraphId)))
          if (pastable.length === 0) return s
          const pastableIds = new Set(pastable.map((n) => n.id))

          // Anchor the paste on the centroid of the copied nodes so a
          // multi-node selection lands together, centred on `position`.
          const cx = pastable.reduce((sum, n) => sum + n.position.x, 0) / pastable.length
          const cy = pastable.reduce((sum, n) => sum + n.position.y, 0) / pastable.length
          const dx = position.x - cx
          const dy = position.y - cy

          const used = new Set(s.nodes.map((n) => n.id))
          const idMap = new Map<string, string>()
          const displayDocuments = { ...s.displayDocuments }
          const newNodes = pastable.map((n) => {
            const newId = uniqueId(`${n.data.nodeType}-${Date.now()}`, used)
            idMap.set(n.id, newId)
            const duplicated = duplicateNodeDocument(n, newId, s.displayDocuments)
            if (duplicated.document) displayDocuments[newId] = duplicated.document
            return {
              ...duplicated.node,
              position: { x: n.position.x + dx, y: n.position.y + dy },
              selected: true,
            }
          })
          const newEdges = copiedEdges
            .filter((e) => pastableIds.has(e.source!) && pastableIds.has(e.target!))
            .map((e) => ({
              ...e,
              id: `e-${idMap.get(e.source!)}-${idMap.get(e.target!)}-${e.sourceHandle}-${e.targetHandle}`,
              source: idMap.get(e.source!)!,
              target: idMap.get(e.target!)!,
            }))

          return {
            nodes: [...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...newNodes],
            edges: [...s.edges, ...newEdges],
            selectedNodeId: newNodes[0].id,
            displayDocuments,
            // Unknown code copied out of an untrusted project stays untrusted
            // here; anything already known pastes freely.
            trusted: s.trusted && (!s.clipboard.fromUntrusted || isContentKnown(newNodes)),
          }
        }),

      updateNodeProperty: (id, key, value) =>
        set((s) => editNodePropertyAndSyncVu(s, id, { [key]: value }, isStereoVuRailCountKey(key))),

      updateNodeProperties: (id, updates) =>
        set((s) => editNodePropertyAndSyncVu(
          s,
          id,
          updates,
          Object.keys(updates).some(isStereoVuRailCountKey),
        )),

      setLedOutputPart: (id, partId) =>
        set((s) => editNodePropertyAndSyncVu(s, id, { partId }, false)),

      makeLedOutputCustom: (id) =>
        set((s) => editNodePropertyAndSyncVu(s, id, { partId: undefined }, false)),

      /*
       * Choosing the exact board, and bringing whatever is soldered to it.
       *
       * Separate from `updateNodeProperty` because on an integrated board the
       * profile is not just a label: a CYD arrives with a panel and a touch
       * digitiser already wired, on pins nobody chose. Adding them by hand and
       * overriding twelve pins one at a time is what the bench notes describe,
       * and it is the app asking the user to re-enter a fact it already knows.
       *
       * Idempotent, and adoption-first: a panel this already placed, or one the
       * user wired to the same fixed pinout themselves, is updated in place
       * rather than duplicated. `pinRetarget` keeps those pins still from then
       * on — see `integratedPinsFor`.
       */
      selectBoardProfile: (boardId, profileId) => set((s) => {
        let id = boardId
        // A root graph with no Board node (a project that lost it) would make
        // every pick here a silent no-op and leave the picker stuck on empty.
        // The Board node is hidden bookkeeping, so restore it rather than refuse.
        let rootNodes = rootGraphNodes(s)
        if (!rootNodes.some((node) => node.data.nodeType === 'Board')) {
          rootNodes = [...rootNodes, createRootBoardNode(profileId)]
          id = ROOT_BOARD_NODE_ID
        }
        const board = rootNodes.find((node) => node.id === id && node.data.nodeType === 'Board')
        if (!board) return s

        let nodes = rootNodes.map((node) => node.id === id
          // A driver the new board does not offer goes back to FastLED's own.
          ? { ...node, data: { ...node.data, properties: withLedDriverNormalized({ ...node.data.properties, profileId }) } }
          : node)
        const integrated = integratedTouchDisplayForBoard(profileId)
        const definition = LIBRARY_DEF.get('TransportDisplay')
        if (!integrated || !definition) return withRootNodes(s, nodes)

        // The fitted hardware is this board's own. Only panels already on
        // this board are adopted, and a new panel and its glass are attached
        // to it exactly as a part added while it is active would be.
        const boards = boardNodesIn(nodes)
        const boardIds = new Set(boards.map((entry) => entry.id))
        const primaryId = boards[0]?.id ?? id
        const attachment = boards.length < 2 || id === primaryId ? {} : { boardId: id }
        const panels = nodes.filter((node) => node.data.nodeType === 'TransportDisplay'
          && boardIdOf(node, primaryId, boardIds) === id)
        const existing = panels.find((node) => node.data.properties[INTEGRATED_BOARD_PROFILE_KEY] === profileId)
          ?? panels.find((node) => matchesIntegratedTouchDisplay(node.data.properties, integrated))
          // A touch screen already on this board is the one its own glass
          // replaces: the board brings out too few pins to wire a second
          // panel beside it, and adopting it keeps the screen's design,
          // controls and Touch node rather than stranding them.
          ?? panels.find((node) => displayHasTouch(String(node.data.properties.partId ?? '')))
        const used = new Set(nodes.map((node) => node.id))
        const panelId = existing?.id ?? uniqueId(`TransportDisplay-${Date.now()}`, used)
        const adoptedProperties = { ...existing?.data.properties }
        // App-placed pins belong to the part they were placed for.
        if (adoptedProperties.partId !== integrated.panelProperties.partId) {
          delete adoptedProperties.assignedPins
          delete adoptedProperties.assignedPinsBoard
        }
        const panelProperties: Record<string, unknown> = {
          ...(existing ? adoptedProperties : { ...libraryDefaults(definition.type), ...attachment }),
          ...integrated.panelProperties,
          [INTEGRATED_BOARD_PROFILE_KEY]: profileId,
        }
        // Off beside the hidden Board node rather than at the origin, so a
        // graph already on the canvas is not landed on.
        const panelPosition = existing?.position ?? { x: board.position.x + 260, y: board.position.y }
        nodes = existing
          ? nodes.map((node) => node.id === panelId
            ? { ...node, data: { ...node.data, properties: panelProperties } }
            : node)
          : [...nodes, {
            id: panelId,
            type: 'studioNode',
            position: panelPosition,
            data: {
              label: definition.label,
              nodeType: definition.type,
              category: definition.category,
              properties: panelProperties,
              inputs: definition.inputs,
              outputs: definition.outputs,
            },
          } as StudioNode]

        // The glass is a second node because it is a second chip, exactly as
        // taking the module off the shelf in the hardware view produces two.
        // Whether this board has one is the catalogue's answer, not a flag
        // repeated here.
        const touchDefinition = LIBRARY_DEF.get('TouchInput')
        const hasTouchController = displayHasTouch(String(panelProperties.partId ?? ''))
        const touchPresent = nodes.some((node) => node.data.nodeType === 'TouchInput'
          && String(node.data.properties.panelId ?? '') === panelId)
        if (touchDefinition && hasTouchController && !touchPresent) {
          nodes = [...nodes, {
            id: uniqueId(`TouchInput-${Date.now()}`, used),
            type: 'studioNode',
            position: { x: panelPosition.x + 260, y: panelPosition.y },
            data: {
              label: touchDefinition.label,
              nodeType: touchDefinition.type,
              category: touchDefinition.category,
              properties: { ...libraryDefaults(touchDefinition.type), ...attachment, panelId },
              inputs: touchDefinition.inputs,
              outputs: touchDefinition.outputs,
            },
          } as StudioNode]
        }

        // The glass's outputs follow the panel it adopted or was given.
        return withDisplaysResynced(s, withRootNodes(s, nodes))
      }),

      /*
       * The definition travels on the Board node, so it saves, shares and
       * undoes with the project. Editing it keeps the board's assignment
       * identity, so no part is retargeted for a label or position change; only
       * app-placed I2C pins follow a changed default pair. Choosing a new build
       * template is a new identity, which the board-following retarget in
       * App.tsx owns exactly as it does any board change.
       */
      applyCustomBoard: (boardId, definition) => {
        const resolution = resolveBoardSelection({ profileId: CUSTOM_BOARD_PROFILE_ID, customBoard: definition })
        const blocking = resolution.issues.filter((issue) => customBoardIssueBlocksApply(issue, definition))
        if (blocking.length > 0 || !resolution.profile) return { ok: false, issues: blocking.length ? blocking : resolution.issues }
        const next = resolution.profile
        set((s) => {
          let id = boardId
          let rootNodes = rootGraphNodes(s)
          if (!rootNodes.some((node) => node.data.nodeType === 'Board')) {
            rootNodes = [...rootNodes, createRootBoardNode()]
            id = ROOT_BOARD_NODE_ID
          }
          if (!rootNodes.some((node) => node.id === id && node.data.nodeType === 'Board')) return s
          const previous = selectedPhysicalBoardProfile(rootNodes)
          let nodes = rootNodes.map((node) => node.id === id
            ? { ...node, data: { ...node.data, properties: withLedDriverNormalized({ ...node.data.properties, profileId: CUSTOM_BOARD_PROFILE_ID, customBoard: definition }) } }
            : node)
          const before = profileI2cDefault(previous)
          const after = profileI2cDefault(next)
          if (previous?.id === next.id && after
            && (before?.sda.arduinoPin !== after.sda.arduinoPin || before?.scl.arduinoPin !== after.scl.arduinoPin)) {
            nodes = retargetDefaultI2c(nodes, next).nodes
          }
          return withRootNodes(s, nodes)
        })
        return { ok: true }
      },

      setNodeInputExposed: (id, portId, exposed) => set((s) => {
        const active = s.nodes.some((node) => node.id === id)
        const nodes = active ? s.nodes : rootGraphNodes(s)
        const edges = active ? s.edges : rootGraphEdges(s)
        const node = nodes.find((entry) => entry.id === id)
        if (!node || !exposableInputsFor(node.data.nodeType).some((port) => port.id === portId)) return s
        if (!exposed && edges.some((edge) => edge.target === id && edge.targetHandle === portId)) return s
        const current = normalizeExposedInputs(node.data.nodeType, node.data.exposedInputs)
        const next = normalizeExposedInputs(node.data.nodeType, exposed
          ? [...current, portId] : current.filter((entry) => entry !== portId))
        if (current.join('|') === next.join('|')) return s
        const updated = nodes.map((entry) => entry.id === id
          ? { ...entry, data: { ...entry.data, exposedInputs: next } } : entry)
        return active ? { nodes: updated } : withRootNodes(s, updated)
      }),

      setNodeOutputsShown: (id, shown) =>
        set((s) => ({
          nodes: s.nodes.map((node) => node.id === id
            ? { ...node, data: { ...node.data, showAllOutputs: shown || undefined } }
            : node),
        })),

      setNodeMinimized: (id, minimized) =>
        set((s) => ({
          nodes: s.nodes.map((node) => node.id === id
            ? { ...node, data: { ...node.data, minimized } }
            : node),
        })),

      setAllNodesMinimized: (minimized) =>
        set((s) => ({
          nodes: s.nodes.map((node) => node.data.minimized === minimized
            ? node
            : { ...node, data: { ...node.data, minimized } }),
        })),

      retargetHardwarePins: (fqbn, previousBoard) => {
        let moved = 0
        const saved = useNodeDefaults.getState().micOverridesByFqbn[fqbn]
        set((s) => {
          // Hardware is root-graph content, so retargeting reads and rewrites
          // the root graph even while a pattern group is the active one. Only
          // the active board's partition moves: a board change on Board 2 must
          // not walk Board 1's parts onto Board 2's pins. With one board the
          // partition is the whole root graph. See docs/design/multi-board.md.
          const allRootNodes = rootGraphNodes(s)
          const partition = boardPartition(allRootNodes, rootGraphEdges(s), useUiStore.getState().activeBoardId)
          const hardwareNodes = partition.nodes
          // The Board node's profile knows which pads this exact board exposes,
          // where the FQBN only names the chip. Falls back to the FQBN table.
          const profile = selectedPhysicalBoardProfile(hardwareNodes)

          // The user's own per-board microphone wiring outranks everything: a
          // board they have pinned a default for is a board they have already
          // decided about.
          const withSavedMic = saved
            ? hardwareNodes.map((n) => {
              if (n.data.nodeType !== 'MicInput') return n
              const pins = retargetedMicPins(n.data.properties as Record<string, unknown>, fqbn, saved, profile)
              if (!pins) return n
              moved += 1
              return { ...n, data: { ...n.data, properties: { ...n.data.properties, ...pins } } }
            })
            : hardwareNodes

          const result = retargetHardwarePinsFor(withSavedMic, profile, fqbn, previousBoard)
          moved += result.moved
          // No-op when nothing moved, so re-selecting the same effective
          // wiring doesn't push an empty step onto the undo stack.
          if (moved === 0) return {}
          // Back into root order, with the other boards' nodes untouched.
          const retargeted = new Map(result.nodes.map((node) => [node.id, node]))
          return withRootNodes(s, allRootNodes.map((node) => retargeted.get(node.id) ?? node))
        })
        return moved
      },

      addBoard: (profileId) => {
        const rootNodes = rootGraphNodes(useGraphStore.getState())
        const boards = boardNodesIn(rootNodes)
        const id = nextBoardNodeId(rootNodes)
        const primaryProps = (boards[0]?.data.properties ?? {}) as Record<string, unknown>
        const clockSync: BoardClockSync = boardClockSync(primaryProps.clockSync) === 'leader' ? 'follower' : 'off'
        const board = createBoardNode(id, profileId, boards.length, clockSync)
        set((s) => withRootNodes(s, [...rootGraphNodes(s), board]))
        return id
      },

      removeBoard: (boardId) => {
        const state = useGraphStore.getState()
        const rootNodes = rootGraphNodes(state)
        const boards = boardNodesIn(rootNodes)
        const primaryId = boards[0]?.id
        if (!primaryId || boardId === primaryId) return
        if (!boards.some((board) => board.id === boardId)) return
        const boardIds = new Set(boards.map((board) => board.id))
        const removeIds = new Set<string>([boardId])
        const displayIds: string[] = []
        for (const node of rootNodes) {
          if (!isBoardAttachedNodeType(node.data.nodeType)) continue
          if (boardIdOf(node, primaryId, boardIds) !== boardId) continue
          removeIds.add(node.id)
          if (node.data.nodeType === 'TransportDisplay') {
            const displayId = String(node.data.properties.displayId ?? '')
            if (displayId) displayIds.push(displayId)
          }
        }
        // A panel takes its glass with it, as removeNodeCompletely does.
        for (const node of rootNodes) {
          if (node.data.nodeType !== 'TouchInput') continue
          if (removeIds.has(String(node.data.properties.panelId ?? ''))) removeIds.add(node.id)
        }
        scheduleOrphanGraphPrune()
        set((s) => {
          // A network endpoint on the board is a design element, not a part
          // bolted to it: it moves to the primary rather than going with the
          // board, so a Web Remote's controls and wires survive. Dropping the
          // id, rather than leaving it dangling, keeps a later "Add another
          // controller" (which reuses the freed id) from claiming it back.
          const rehomed = rootGraphNodes(s).map((node) => {
            if (!isNetworkEndpointNodeType(node.data.nodeType)) return node
            if (node.data.properties?.boardId !== boardId) return node
            const properties = { ...node.data.properties }
            delete properties.boardId
            return { ...node, data: { ...node.data, properties } }
          })
          const removed = removeNodeAndEdges(
            rehomed, rootGraphEdges(s), s.selectedNodeId, s.performanceDeck, removeIds)
          const { nodes, edges, ...rest } = removed
          let displayDocuments = s.displayDocuments
          for (const displayId of displayIds) {
            displayDocuments = releaseUnnamedDocument(displayDocuments, nodes, displayId)
          }
          const result: Partial<GraphState> = { ...rest, ...withRootContent(s, { nodes, edges }) }
          return displayDocuments === s.displayDocuments ? result : { ...result, displayDocuments }
        })
        if (useUiStore.getState().activeBoardId === boardId) useUiStore.getState().setActiveBoardId(primaryId)
      },

      setBoardClockSync: (enabled) =>
        set((s) => {
          const rootNodes = rootGraphNodes(s)
          const primaryId = primaryBoardId(rootNodes)
          let changed = false
          const next = rootNodes.map((node) => {
            if (node.data.nodeType !== 'Board') return node
            const clockSync: BoardClockSync = !enabled ? 'off' : node.id === primaryId ? 'leader' : 'follower'
            if (node.data.properties.clockSync === clockSync) return node
            changed = true
            return { ...node, data: { ...node.data, properties: { ...node.data.properties, clockSync } } }
          })
          return changed ? withRootNodes(s, next) : {}
        }),

      renewBoardLinkKey: () => assignBoardLinkId(true),

      adoptBoardLinkId: (linkId) => {
        sessionBoardLinkId = linkId
        writeBoardLinkId(linkId)
      },

      loadGraph: (loadedNodes, loadedEdges, workspace) => {
        const nodes = loadedNodes
        const edges = loadedEdges
        // Entry points register the save's signed parts first, through
        // `loadWorkspaceAfterParts`, so no node is evaluated while its part is
        // unknown. This fire-and-forget call is only the backstop for a caller
        // that cannot wait: registering is idempotent, and a part that arrives
        // later resolves its held node through the catalogue version, with the
        // saved ports kept meanwhile.
        if (workspace?.parts) void registerEmbeddedParts(workspace.parts)
        flushHistoryDebounce()
        preDragHistoryState = undefined
        const temporalApi = useGraphStore.temporal.getState()
        const wasTracking = temporalApi.isTracking
        temporalApi.pause()
        // Replacing the workspace invalidates every graph's history, stashed
        // stacks included — otherwise entering a group whose id happens to
        // recur in the newly loaded workspace would restore the old project's
        // undo steps. The live stacks are cleared below as part of the load.
        clearStashedGraphHistory()
        // A load is not an edit: the board link's identity is never assigned
        // to a project as it opens (see the board link subscription below).
        try {
          whileLoadingWorkspace(() => set(() => {
            // Restore the active graph plus every stashed pattern-group subgraph.
            const active = normalizeLoadedGraph(nodes, edges)
            const graphData: Record<string, GraphContent> = {}
            for (const [id, content] of Object.entries(workspace?.graphData ?? {})) {
              graphData[id] = normalizeLoadedGraph(content.nodes ?? [], content.edges ?? [])
            }
            const graphs: Record<string, GraphMeta> = {
              [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
              ...(workspace?.graphs ?? {}),
            }
            const activeGraphId = workspace?.activeGraphId ?? ROOT_GRAPH_ID
            // Sweep out subgraphs a previous session orphaned — undo history
            // doesn't survive a load, so reachability from the loaded content
            // alone decides what stays.
            const pruned = pruneOrphanGraphData(
              { nodes: active.nodes, graphData, graphs, activeGraphId },
              [],
            )
            const loadedGraphData = pruned?.graphData ?? graphData
            const buildProfile = normalizeBuildProfile(workspace?.buildProfile)
            let displayDocuments = normalizeDisplayDocuments(workspace?.displayDocuments)
            const rootContent = syncDisplayNodesInContent(
              activeGraphId === ROOT_GRAPH_ID
                ? { nodes: active.nodes, edges: active.edges }
                : loadedGraphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] },
              displayDocuments,
            )
            displayDocuments = pruneOrphanDisplayDocuments(displayDocuments, rootContent.nodes)
            if (activeGraphId !== ROOT_GRAPH_ID) loadedGraphData[ROOT_GRAPH_ID] = rootContent
            const rootNodes = activeGraphId === ROOT_GRAPH_ID
              ? ensureRootBoardNode(rootContent.nodes)
              : active.nodes
            return {
              ...active,
              nodes: rootNodes,
              ...(activeGraphId === ROOT_GRAPH_ID ? { edges: rootContent.edges } : {}),
              graphData: loadedGraphData,
              graphs: pruned?.graphs ?? graphs,
              activeGraphId,
              buildProfile,
              selectedNodeId: null,
              // Believed as given, because everything that reaches here has
              // been vetted on the way: an opened file and a share link are
              // forced false, the helper forces false on any Projects file it
              // did not write itself (`_projects_written_here`, storage.py),
              // and what is left is this browser's own storage. Missing means
              // a blank or shipped workspace.
              trusted: workspace?.trusted ?? true,
              // Missing/malformed = an empty deck — pre-existing saves, share
              // links, and JSON imports created before this field all fall
              // back safely rather than throwing.
              performanceDeck: normalizeDeckConfig(workspace?.performanceDeck),
              displayDocuments,
              panicActive: false,
              panicRestoreValues: null,
              workspaceLoadCount: useGraphStore.getState().workspaceLoadCount + 1,
            }
          }))
          noteLoadedBoardLink()
          restoreMusicLibrary(workspace?.musicLibrary)
          // The active board is a session choice about the project that was
          // open; the one that just loaded starts on its primary.
          useUiStore.getState().setActiveBoardId(primaryBoardId(rootGraphNodes(useGraphStore.getState())))
          temporalApi.clear()
        } finally {
          if (wasTracking) temporalApi.resume()
        }
      },

      duplicateNode: (id) =>
        set((s) => {
          const node = s.nodes.find((n) => n.id === id)
          if (!node || !canAddNodeType(s.nodes, node.data.nodeType)) return s
          const newId = uniqueId(`${node.data.nodeType}-${Date.now()}`, new Set(s.nodes.map((n) => n.id)))
          const duplicated = duplicateNodeDocument(node, newId, s.displayDocuments)
          return {
            nodes: [
              ...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
              {
                ...duplicated.node,
                position: { x: node.position.x + 20, y: node.position.y + 20 },
                selected: true,
              },
            ],
            selectedNodeId: newId,
            ...(duplicated.document
              ? { displayDocuments: { ...s.displayDocuments, [newId]: duplicated.document } }
              : {}),
          }
        }),

      duplicateSelection: () =>
        set((s) => {
          const selected = s.nodes.filter((n) => n.selected)
          if (selected.length === 0) return s

          // Scene-level singletons (MatrixOutput, MicInput, …) can't be
          // duplicated; skip them rather than refusing the whole gesture, the
          // same way pasteNode filters its clipboard.
          const used = new Set(s.nodes.map((n) => n.id))
          const duplicable: StudioNode[] = []
          const projected = [...s.nodes]
          for (const node of selected) {
            if (!canAddNodeType(projected, node.data.nodeType)) continue
            duplicable.push(node)
            // Count each accepted duplicate against the singleton budget so two
            // selected copies of a limited type can't both slip through.
            projected.push(node)
          }
          if (duplicable.length === 0) return s

          const sourceIds = new Set(duplicable.map((n) => n.id))
          const idMap = new Map<string, string>()
          const displayDocuments = { ...s.displayDocuments }
          const newNodes = duplicable.map((node) => {
            const newId = uniqueId(`${node.data.nodeType}-${Date.now()}`, used)
            idMap.set(node.id, newId)
            const duplicated = duplicateNodeDocument(node, newId, s.displayDocuments)
            if (duplicated.document) displayDocuments[newId] = duplicated.document
            return {
              ...duplicated.node,
              position: { x: node.position.x + 20, y: node.position.y + 20 },
              selected: true,
            }
          })
          // Edges wholly inside the selection come along, so a duplicated chain
          // stays wired instead of arriving as loose nodes.
          const newEdges = s.edges
            .filter((e) => sourceIds.has(e.source!) && sourceIds.has(e.target!))
            .map((e) => ({
              ...e,
              id: `e-${idMap.get(e.source!)}-${idMap.get(e.target!)}-${e.sourceHandle}-${e.targetHandle}`,
              source: idMap.get(e.source!)!,
              target: idMap.get(e.target!)!,
            }))

          return {
            nodes: [...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...newNodes],
            edges: [...s.edges, ...newEdges],
            selectedNodeId: newNodes[0].id,
            displayDocuments,
          }
        }),

      deleteNode: (id) => {
        const node = useGraphStore.getState().nodes.find((entry) => entry.id === id)
        const nodeType = node?.data.nodeType ?? ''
        if (nodeType === 'Board') return
        scheduleOrphanGraphPrune()
        if (isHardwareManagedSignalNodeType(nodeType)) {
          set((s) => ({
            edges: s.edges.filter((edge) => edge.source !== id && edge.target !== id),
            selectedNodeId: s.selectedNodeId === id ? null : s.selectedNodeId,
          }))
          return
        }
        set((s) => removeNodeAndEdges(
          s.nodes,
          s.edges,
          s.selectedNodeId,
          s.performanceDeck,
          new Set([id]),
        ))
      },

      removeNodeCompletely: (id) => {
        const state = useGraphStore.getState()
        // Removing a part is a hardware-view act, so it has to find the part in
        // the root graph even when a pattern group is the active one.
        const inActive = state.nodes.some((entry) => entry.id === id)
        const node = (inActive ? state.nodes : rootGraphNodes(state)).find((entry) => entry.id === id)
        if (!node || node.data.nodeType === 'Board') return
        // The last panel that names a design takes it. A design another panel
        // still shows stays, because the drawing is not the glass.
        const displayId = node.data.nodeType === 'TransportDisplay'
          ? String(node.data.properties.displayId ?? '') || null
          : null
        /*
         * A panel takes its glass with it.
         *
         * The two nodes are one physical module, added together and removed
         * together — a Touch node left behind would point at a panel that no
         * longer exists, publishing nothing and explaining nothing.
         */
        const searchIn = inActive ? state.nodes : rootGraphNodes(state)
        const removeIds = new Set([id])
        if (node.data.nodeType === 'TransportDisplay') {
          for (const entry of searchIn) {
            if (entry.data.nodeType !== 'TouchInput') continue
            if (String(entry.data.properties.panelId ?? '') === id) removeIds.add(entry.id)
          }
        }
        scheduleOrphanGraphPrune()
        set((s) => {
          const withoutDisplayDocument = (
            result: Partial<GraphState>,
            remaining: readonly StudioNode[],
          ): Partial<GraphState> => {
            const displayDocuments = releaseUnnamedDocument(s.displayDocuments, remaining, displayId)
            return displayDocuments === s.displayDocuments ? result : { ...result, displayDocuments }
          }
          if (inActive) {
            const removed = removeNodeAndEdges(s.nodes, s.edges, s.selectedNodeId, s.performanceDeck, removeIds)
            return withoutDisplayDocument(removed, removed.nodes ?? [])
          }
          const removed = removeNodeAndEdges(
            rootGraphNodes(s), rootGraphEdges(s), s.selectedNodeId, s.performanceDeck, removeIds)
          const { nodes, edges, ...rest } = removed
          return withoutDisplayDocument({ ...rest, ...withRootContent(s, { nodes, edges }) }, nodes)
        })
      },

      deleteSelection: () => {
        scheduleOrphanGraphPrune()
        set((s) => {
          const selectedIds = new Set(s.nodes.filter((n) => n.selected).map((n) => n.id))
          if (selectedIds.size === 0) return s
          for (const node of s.nodes) {
            if (!selectedIds.has(node.id)) continue
            if (node.data.nodeType === 'Board') selectedIds.delete(node.id)
          }
          if (selectedIds.size === 0) return s
          const disconnectOnlyIds = new Set(
            s.nodes
              .filter((node) => selectedIds.has(node.id) && isHardwareManagedSignalNodeType(node.data.nodeType))
              .map((node) => node.id)
          )
          const removeIds = new Set([...selectedIds].filter((id) => !disconnectOnlyIds.has(id)))
          if (removeIds.size === 0) {
            return {
              edges: s.edges.filter((edge) => !disconnectOnlyIds.has(edge.source ?? '') && !disconnectOnlyIds.has(edge.target ?? '')),
              selectedNodeId: s.selectedNodeId && selectedIds.has(s.selectedNodeId) ? null : s.selectedNodeId,
            }
          }
          const removed = removeNodeAndEdges(
            s.nodes,
            s.edges.filter((edge) => !disconnectOnlyIds.has(edge.source ?? '') && !disconnectOnlyIds.has(edge.target ?? '')),
            s.selectedNodeId,
            s.performanceDeck,
            removeIds,
          )
          return {
            ...removed,
          }
        })
      },

      pruneOrphanGraphs: () => {
        // Collecting unreachable subgraphs is bookkeeping, not something the
        // user did — and now that `graphData` is tracked it would otherwise
        // land its own undo step that appears to do nothing when pressed.
        const temporalApi = useGraphStore.temporal.getState()
        const wasTracking = temporalApi.isTracking
        if (wasTracking) temporalApi.pause()
        set((s) => {
          const extraNodeLists = historyNodeLists()
          if (s.clipboard) extraNodeLists.push(s.clipboard.nodes)
          return pruneOrphanGraphData(s, extraNodeLists) ?? s
        })
        if (wasTracking) useGraphStore.temporal.getState().resume()
      },

      disconnectNode: (id) =>
        set((s) => ({
          edges: s.edges.filter((e) => e.source !== id && e.target !== id),
        })),

      disconnectInput: (id, portId) => set((s) => {
        const active = s.nodes.some((node) => node.id === id)
        const edges = active ? s.edges : rootGraphEdges(s)
        const kept = edges.filter((edge) => !(edge.target === id && edge.targetHandle === portId))
        if (kept.length === edges.length) return s
        return active ? { edges: kept } : withRootContent(s, { edges: kept })
      }),

      enterGraph: (id) => {
        flushHistoryDebounce()
        set((s) => {
          if (id === s.activeGraphId || !s.graphs[id]) return s
          // Stash the current graph, load the target. Graph navigation is not
          // itself an undoable edit, so history stays paused across the swap —
          // but each graph keeps its own stacks rather than everything being
          // thrown away, so stepping into a group to tweak one value no longer
          // costs the user every undo step they had in the parent.
          const temporalApi = useGraphStore.temporal.getState()
          temporalApi.pause()
          const leaving = s.activeGraphId
          stashActiveHistory(leaving)
          const target = s.graphData[id] ?? { nodes: [], edges: [] }
          const nextData = { ...s.graphData, [leaving]: { nodes: s.nodes, edges: s.edges } }
          delete nextData[id]
          queueMicrotask(() => {
            restoreStashedHistory(id)
            temporalApi.resume()
            useUiStore.getState().requestFitView()
            // Stashed stacks count as live references (see historyNodeLists),
            // so this only collects subgraphs nothing can reach any more.
            useGraphStore.getState().pruneOrphanGraphs()
          })
          return {
            graphData: nextData,
            nodes: target.nodes,
            edges: target.edges,
            activeGraphId: id,
            selectedNodeId: null,
          }
        })
      },

      createGroup: (name, nodeIds, options) => {
        // Every id this action mints (the Group node, its GroupOutput/GroupInput
        // nodes, their edges) is derived from `groupId`, so disambiguating it
        // against the existing subgraphs keeps the whole set collision-free even
        // when two groups are created within the same millisecond.
        let groupId = `group-${Date.now()}`
        set((s) => {
          groupId = uniqueId(groupId, new Set(Object.keys(s.graphs)))
          const idSet = new Set(nodeIds)
          // Bench parts and scene-level sources stay in the parent graph rather
          // than being sealed inside a reusable pattern. A surviving MatrixOutput
          // is auto-rewired to the new Group's frame output (it becomes an
          // outgoing boundary edge); a surviving Audio/MusicLibrary, or a
          // surviving Pot Input or Info Display, feeding the selection is
          // surfaced as an exposed Group input (an incoming edge). This keeps the
          // "make pattern → group → repeat" loop's sources/output in place for
          // the next pattern, and keeps hardware where hardware lives.
          for (const n of s.nodes)
            if (idSet.has(n.id) && isGroupExcludedNodeType(n.data.nodeType as string))
              idSet.delete(n.id)
          const selected = s.nodes.filter((n) => idSet.has(n.id))
          if (selected.length === 0) return s

          const hasFrameOut = (n: StudioNode) =>
            (n.data.outputs as { dataType?: string }[] | undefined)?.some((o) => o.dataType === 'frame')

          const portType = (nodeId: string, portId?: string | null) => {
            const n = selected.find((x) => x.id === nodeId)
            const port = (n?.data.inputs as { id: string; label?: string; dataType?: string }[] | undefined)
              ?.find((pt) => pt.id === portId)
            return { dataType: port?.dataType ?? 'float', label: port?.label ?? portId ?? 'in' }
          }

          // Edges fully inside the selection move into the group.
          const internal = s.edges.filter((e) => idSet.has(e.source!) && idSet.has(e.target!))
          // Edges leaving the selection retain their source port and type.
          const outgoing = s.edges.filter((e) => idSet.has(e.source!) && !idSet.has(e.target!))
          // Edges entering the selection become exposed parameters: an external
          // source feeds a new Group input port, surfaced inside via GroupInput.
          const incoming = s.edges.filter((e) => !idSet.has(e.source!) && idSet.has(e.target!))

          // One exposed port per external output, however many selected inputs it
          // fed: three nodes reading the same Audio cable share one Group input,
          // not three identical ones. `edge` is the first boundary edge (kept for
          // rewiring the outside) and `consumers` every inside input it fed.
          const params: {
            paramId: string; edge: StudioEdge; dataType: string; label: string; consumers: StudioEdge[]
          }[] = []
          for (const e of incoming) {
            const { dataType, label } = portType(e.target!, e.targetHandle)
            const shared = params.find((pm) =>
              pm.edge.source === e.source && (pm.edge.sourceHandle ?? null) === (e.sourceHandle ?? null)
              && pm.dataType === dataType)
            if (shared) shared.consumers.push(e)
            else params.push({ paramId: `param${params.length}`, edge: e, dataType, label, consumers: [e] })
          }

          // The group's terminal frame producer: a selected node feeding an
          // external consumer, else the last selected node with a frame output.
          const terminal =
            selected.find((n) => outgoing.some((e) => e.source === n.id && hasFrameOut(n)))
            ?? [...selected].reverse().find(hasFrameOut)
            ?? selected[selected.length - 1]

          const outputs: { id: string; label: string; dataType: string; source: string; sourceHandle: string }[] = []
          const exposeOutput = (source: StudioNode, handle: string) => {
            const existing = outputs.find((port) => port.source === source.id && port.sourceHandle === handle)
            if (existing) return existing
            const port = (source.data.outputs as { id: string; label?: string; dataType: string }[])
              .find((entry) => entry.id === handle)
            if (!port) return undefined
            const output = {
              id: port.dataType === 'frame' && !outputs.some((entry) => entry.id === 'frame') ? 'frame' : `out${outputs.length}`,
              label: port.label ?? port.id, dataType: port.dataType, source: source.id, sourceHandle: handle,
            }
            outputs.push(output)
            return output
          }
          for (const edge of outgoing) {
            const source = selected.find((node) => node.id === edge.source)!
            exposeOutput(source, edge.sourceHandle ?? '')
          }
          // A disconnected selection still exposes a useful terminal. Preserve
          // the conventional frame output for reusable patterns.
          if (!outputs.some((port) => port.dataType === 'frame') && hasFrameOut(terminal)) {
            const framePort = (terminal.data.outputs as { id: string; dataType: string }[]).find((port) => port.dataType === 'frame')!
            exposeOutput(terminal, framePort.id)
          } else if (!outputs.length) {
            for (const port of terminal.data.outputs as { id: string }[]) exposeOutput(terminal, port.id)
          }
          const outputPorts = outputs.map(({ id, label, dataType }) => ({ id, label, dataType }))

          const cx = selected.reduce((a, n) => a + n.position.x, 0) / selected.length
          const cy = selected.reduce((a, n) => a + n.position.y, 0) / selected.length

          const groupOutput: StudioNode = {
            id: `groupout-${groupId}`,
            type: 'studioNode',
            position: { x: 360, y: 160 },
            data: {
              label: 'Group Output', nodeType: 'GroupOutput', category: 'output',
              properties: {}, inputs: outputPorts, outputs: [],
            },
          } as StudioNode

          // A GroupInput node inside the subgraph for each exposed parameter,
          // wired to the internal consumer the boundary edge used to feed.
          const groupInputNodes = params.map((pm, i) => ({
            id: `groupin-${groupId}-${i}`,
            type: 'studioNode',
            position: { x: 40, y: 80 + i * 80 },
            data: {
              label: pm.label, nodeType: 'GroupInput', category: 'composite',
              properties: { paramId: pm.paramId },
              inputs: [], outputs: [{ id: 'out', label: pm.label, dataType: pm.dataType }],
            },
          } as StudioNode))
          const inputEdges = params.flatMap((pm, i) => pm.consumers.map((consumer, j) => ({
            id: j === 0 ? `e-${groupId}-in${i}` : `e-${groupId}-in${i}-${j}`,
            source: groupInputNodes[i].id, sourceHandle: 'out',
            target: consumer.target!, targetHandle: consumer.targetHandle,
          } as StudioEdge)))

          // ── Auto-expose speed/reactivity/palette as show-input roles ──────
          // A node's `speed`/`reactivity`/`paletteIn` port already falls back to its
          // own property when unwired (same mechanism the GroupInput role system
          // uses), so wiring one in here is dormant until a PerformanceGenerator
          // with "use group inputs" actually drives it — the pattern behaves
          // exactly as authored otherwise.
          const isPortFree = (nodeId: string, portId: string) =>
            !s.edges.some((e) => e.target === nodeId && e.targetHandle === portId)

          const roleInputNodes: StudioNode[] = []
          const roleEdges: StudioEdge[] = []
          const roleInputId: Partial<Record<'speed' | 'reactivity' | 'palette', string>> = {}
          let roleY = 40

          const ensureRoleInput = (role: 'speed' | 'reactivity' | 'palette', dataType: 'float' | 'palette') => {
            const existing = roleInputId[role]
            if (existing) return existing
            const id = `groupin-${groupId}-${role}`
            roleInputNodes.push({
              id,
              type: 'studioNode',
              position: { x: -180, y: roleY },
              data: {
                label: role[0].toUpperCase() + role.slice(1), nodeType: 'GroupInput', category: 'composite',
                properties: { paramId: role },
                inputs: [], outputs: [{ id: 'out', label: role, dataType }],
              },
            } as unknown as StudioNode)
            roleY += 80
            roleInputId[role] = id
            return id
          }

          // speed/reactivity: unwired ports get a shared per-role GroupInput
          // multiplied against the node's own slider value, so the section's
          // 0–1 signal scales (never overrides) what the pattern already does.
          for (const role of ['speed', 'reactivity'] as const) {
            selected
              .filter((n) => (n.data.inputs as { id: string }[] | undefined)?.some((p) => p.id === role))
              .filter((n) => isPortFree(n.id, role))
              .forEach((n, i) => {
                const base = Number((n.data.properties as Record<string, unknown>)[role] ?? 0.5)
                const gi = ensureRoleInput(role, 'float')
                const mulId = `groupmul-${groupId}-${role}-${i}`
                roleInputNodes.push({
                  id: mulId,
                  type: 'studioNode',
                  position: { x: -60, y: n.position.y },
                  data: {
                    label: `${role[0].toUpperCase()}${role.slice(1)} ×`, nodeType: 'Math', category: 'math',
                    properties: { mathOp: 'multiply', a: base, b: 1 },
                    inputs: [
                      { id: 'a', label: 'A', dataType: 'float' },
                      { id: 'b', label: 'B', dataType: 'float' },
                    ],
                    outputs: [{ id: 'result', label: 'Result', dataType: 'float' }],
                  },
                } as unknown as StudioNode)
                roleEdges.push(
                  { id: `e-${mulId}-b`, source: gi, sourceHandle: 'out', target: mulId, targetHandle: 'b' } as StudioEdge,
                  { id: `e-${mulId}-out`, source: mulId, sourceHandle: 'result', target: n.id, targetHandle: role } as StudioEdge,
                )
              })
          }

          // palette: only for nodes the caller opted into (checked in the
          // create-group dialog) — replaces the palette outright rather than
          // multiplying, since palettes aren't numeric.
          for (const nodeId of options?.exposePaletteNodeIds ?? []) {
            const target = selected.find((n) => n.id === nodeId)
            if (!target) continue
            const hasPort = (target.data.inputs as { id: string }[] | undefined)?.some((p) => p.id === 'paletteIn')
            if (!hasPort || !isPortFree(nodeId, 'paletteIn')) continue
            const gi = ensureRoleInput('palette', 'palette')
            roleEdges.push({ id: `e-${nodeId}-palette`, source: gi, sourceHandle: 'out', target: nodeId, targetHandle: 'paletteIn' } as StudioEdge)
          }

          const groupSubgraph: GraphContent = {
            nodes: [...selected.map((n) => ({ ...n, selected: false })), ...groupInputNodes, ...roleInputNodes, groupOutput],
            edges: [
              ...internal,
              ...inputEdges,
              ...roleEdges,
              ...outputs.map((port) => ({ id: `e-${groupId}-${port.id}`, source: port.source, sourceHandle: port.sourceHandle,
                target: groupOutput.id, targetHandle: port.id } as StudioEdge)),
            ],
          }

          const groupNode: StudioNode = {
            id: `groupnode-${groupId}`,
            type: 'studioNode',
            position: { x: cx, y: cy },
            data: {
              label: name, nodeType: 'Group', category: 'composite',
              properties: { groupId },
              inputs: params.map((pm) => ({ id: pm.paramId, label: pm.label, dataType: pm.dataType })),
              outputs: outputPorts,
            },
          } as StudioNode

          // Rewire external consumers of the selection to the Group node, and
          // external sources of exposed params to the Group's input ports.
          const rewiredOutgoing = outgoing.map((e) => ({
            ...e, source: groupNode.id,
            sourceHandle: outputs.find((port) => port.source === e.source && port.sourceHandle === e.sourceHandle)?.id,
          }))
          const rewiredIncoming = params.map((pm) => ({
            ...pm.edge, target: groupNode.id, targetHandle: pm.paramId,
          }))
          const survivingEdges = s.edges.filter(
            (e) => !idSet.has(e.source!) && !idSet.has(e.target!),
          )

          return {
            nodes: [...s.nodes.filter((n) => !idSet.has(n.id)), groupNode],
            edges: [...survivingEdges, ...rewiredOutgoing, ...rewiredIncoming],
            graphs: { ...s.graphs, [groupId]: { id: groupId, name } },
            graphData: { ...s.graphData, [groupId]: groupSubgraph },
            selectedNodeId: null,
          }
        })
        return groupId
      },

      ungroupNode: (id) => {
        let ungrouped = false
        set((s) => {
          const groupNode = s.nodes.find((n) => n.id === id)
          const groupId = (groupNode?.data.properties as { groupId?: string } | undefined)?.groupId
          const sub = groupId ? s.graphData[groupId] : undefined
          if (!groupNode || studioNodeType(groupNode) !== 'Group' || !groupId || !sub) return s

          const isRestorableNode = (node: StudioNode) => {
            const type = studioNodeType(node)
            if (type === 'GroupInput' || type === 'GroupOutput') return false
            // Auto-exposed speed/reactivity group roles synthesize helper Math nodes;
            // strip those back out so ungroup restores the authored graph rather
            // than leaking grouping internals onto the canvas.
            if (type === 'Math' && node.id.startsWith('groupmul-')) return false
            return true
          }

          const restorable = sub.nodes.filter(isRestorableNode)
          const anchor = restorable.length ? restorable : [groupNode]
          const cx = anchor.reduce((sum, node) => sum + node.position.x, 0) / anchor.length
          const cy = anchor.reduce((sum, node) => sum + node.position.y, 0) / anchor.length
          const dx = groupNode.position.x - cx
          const dy = groupNode.position.y - cy

          const usedNodeIds = new Set(s.nodes.filter((n) => n.id !== id).map((n) => n.id))
          const nodeIdMap = new Map<string, string>()
          const restoredNodes = restorable.map((node) => {
            const nextId = uniqueId(node.id, usedNodeIds)
            nodeIdMap.set(node.id, nextId)
            return {
              ...node,
              id: nextId,
              position: { x: node.position.x + dx, y: node.position.y + dy },
              selected: false,
            }
          })

          const survivingEdges = s.edges.filter((e) => e.source !== id && e.target !== id)
          const usedEdgeIds = new Set(survivingEdges.map((e) => e.id))
          const emittedEdges: StudioEdge[] = []
          const pushEdge = (edge: StudioEdge) => {
            emittedEdges.push({ ...edge, id: uniqueId(edge.id, usedEdgeIds) })
          }

          // Restore all internal wiring between ordinary nodes verbatim.
          for (const edge of sub.edges) {
            const source = nodeIdMap.get(edge.source ?? '')
            const target = nodeIdMap.get(edge.target ?? '')
            if (!source || !target) continue
            pushEdge({ ...edge, source, target } as StudioEdge)
          }

          // External sources that previously fed the Group node's exposed inputs
          // are wired straight to the old GroupInput consumers inside.
          const exposedInputs = new Set(((groupNode.data.inputs as { id: string }[] | undefined) ?? []).map((port) => port.id))
          for (const groupInput of sub.nodes.filter((node) => studioNodeType(node) === 'GroupInput')) {
            const paramId = String((groupInput.data.properties as { paramId?: string } | undefined)?.paramId ?? '')
            if (!exposedInputs.has(paramId)) continue
            const inbound = s.edges.filter((edge) => edge.target === id && edge.targetHandle === paramId)
            const consumers = sub.edges.filter((edge) => edge.source === groupInput.id)
            for (const outer of inbound) {
              for (const consumer of consumers) {
                const target = nodeIdMap.get(consumer.target ?? '')
                if (!target) continue
                pushEdge({ ...outer, target, targetHandle: consumer.targetHandle } as StudioEdge)
              }
            }
          }

          // Resolve each output independently, including direct input forwarding.
          const groupOutput = sub.nodes.find((node) => studioNodeType(node) === 'GroupOutput')
          for (const outer of s.edges.filter((edge) => edge.source === id)) {
            const feeder = groupOutput && sub.edges.find((edge) => edge.target === groupOutput.id
              && edge.targetHandle === outer.sourceHandle)
            if (!feeder) continue
            let source = nodeIdMap.get(feeder.source)
            let sourceHandle = feeder.sourceHandle
            if (!source) {
              const input = sub.nodes.find((node) => node.id === feeder.source && studioNodeType(node) === 'GroupInput')
              const paramId = input?.data.properties.paramId
              const inbound = s.edges.find((edge) => edge.target === id && edge.targetHandle === paramId)
              source = inbound?.source
              sourceHandle = inbound?.sourceHandle
            }
            if (!source) continue
            const sourceNode = restoredNodes.find((node) => node.id === source) ?? s.nodes.find((node) => node.id === source)
            pushEdge({ ...outer, source, sourceHandle,
              style: { ...outer.style, stroke: edgeStrokeForPort(sourceNode, sourceHandle ?? undefined) },
            } as StudioEdge)
          }

          const nextNodes = [...s.nodes.filter((n) => n.id !== id), ...restoredNodes]
          // Another copy of this group may still use the subgraph.
          const { graphData, graphs } = releaseGraphs(s, nextNodes, [groupId])
          ungrouped = true
          return {
            nodes: nextNodes,
            edges: [...survivingEdges, ...emittedEdges],
            graphData,
            graphs,
            selectedNodeId: s.selectedNodeId === id ? null : s.selectedNodeId,
          }
        })
        return ungrouped
      },

      instantiatePattern: (saved, position, centreOnDrop) =>
        set((s) => {
          // Millisecond stamps collide when several patterns are dropped in one
          // synchronous burst (the library's multi-select "Add to canvas" loops
          // this action), which previously minted duplicate group *and* node
          // ids. Disambiguate against what already exists, like every other
          // group-minting action here does.
          const groupId = uniqueId(`group-${Date.now()}`, new Set(Object.keys(s.graphs)))
          // Clone the saved subgraph so two instances of the same pattern don't
          // share node/edge objects (editing one would otherwise touch both).
          const sub = structuredClone(saved.subgraph)
          const nodeId = uniqueId(`groupnode-${groupId}`, new Set(s.nodes.map((n) => n.id)))
          if (centreOnDrop) pendingCentreY.set(nodeId, position.y)
          const groupNode: StudioNode = {
            id: nodeId,
            type: 'studioNode',
            position,
            data: {
              label: saved.name, nodeType: 'Group', category: 'composite',
              properties: { groupId },
              inputs: saved.inputs, outputs: saved.outputs,
            },
          } as StudioNode
          return {
            graphs: {
              ...s.graphs,
              [groupId]: { id: groupId, name: saved.name, sourcePatternId: saved.id },
            },
            graphData: { ...s.graphData, [groupId]: { nodes: sub.nodes, edges: sub.edges } },
            nodes: [...s.nodes, groupNode],
            // A dropped pattern untrusts the workspace only when it carries
            // code this machine has not seen — shipped patterns and anything
            // made here are known (see patternTrust.ts, and trustPrompt.ts's doc
            // comment for why this doesn't also pop a confirm modal).
            trusted: savedPatternUntrustsWorkspace(saved.subgraph) ? false : s.trusted,
          }
        }),

      createCollectionFromPatterns: (savedPatterns, position, properties = {}, centreOnDrop) =>
        set((s) => {
          if (savedPatterns.length === 0) return s

          const def = LIBRARY_DEF.get('PatternCollection')
          if (!def) return s
          const usedGraphIds = new Set(Object.keys(s.graphs))
          const usedNodeIds = new Set(s.nodes.map((n) => n.id))
          const stamp = Date.now()
          const collectionNodeId = uniqueId(`patterncollection-${stamp}`, usedNodeIds)
          if (centreOnDrop) pendingCentreY.set(collectionNodeId, position.y)

          const patternIds: string[] = []
          const graphs = { ...s.graphs }
          const graphData = { ...s.graphData }

          savedPatterns.forEach((saved, index) => {
            const groupId = uniqueId(`group-${stamp + index}`, usedGraphIds)
            const sub = structuredClone(saved.subgraph)
            patternIds.push(groupId)
            graphs[groupId] = { id: groupId, name: saved.name, sourcePatternId: saved.id }
            graphData[groupId] = { nodes: sub.nodes, edges: sub.edges }
          })

          const collectionNode: StudioNode = {
            id: collectionNodeId,
            type: 'studioNode',
            position,
            data: {
              label: def.label,
              nodeType: def.type,
              category: def.category,
              properties: { ...properties, patternIds, patternSections: {}, patternWeights: {}, patternEnergy: {}, patternEntry: {} },
              inputs: def.inputs,
              outputs: def.outputs,
            },
          } as StudioNode

          return {
            graphs,
            graphData,
            nodes: [...s.nodes, collectionNode],
            // See instantiatePattern's comment above — untrusted unless every
            // collected pattern's exact content is already explicitly trusted.
            trusted: savedPatterns.some((p) => savedPatternUntrustsWorkspace(p.subgraph)) ? false : s.trusted,
          }
        }),

      addToCollection: (collectionNodeId, groupNodeId) =>
        set((s) => {
          const group = s.nodes.find((n) => n.id === groupNodeId)
          const groupId = (group?.data.properties as { groupId?: string } | undefined)?.groupId
          if (!group || !groupId) return s
          // Drop the Group node + any edges touching it; its subgraph stays in
          // graphData, now referenced by the collection's patternIds.
          const nodes = s.nodes
            .filter((n) => n.id !== groupNodeId)
            .map((n) => {
              if (n.id !== collectionNodeId) return n
              const ids = ((n.data.properties as { patternIds?: string[] }).patternIds) ?? []
              if (ids.includes(groupId)) return n
              return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternIds: [...ids, groupId] } } }
            })
          const edges = s.edges.filter((e) => e.source !== groupNodeId && e.target !== groupNodeId)
          return { nodes, edges }
        }),

      addPatternToCollection: (collectionNodeId, saved) =>
        set((s) => {
          const collection = s.nodes.find((n) => n.id === collectionNodeId)
          if (!collection) return s
          const usedGraphIds = new Set(Object.keys(s.graphs))
          const groupId = uniqueId(`group-${Date.now()}`, usedGraphIds)
          const sub = structuredClone(saved.subgraph)
          const nodes = s.nodes.map((n) => {
            if (n.id !== collectionNodeId) return n
            const ids = ((n.data.properties as { patternIds?: string[] }).patternIds) ?? []
            return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternIds: [...ids, groupId] } } }
          })
          return {
            nodes,
            graphs: { ...s.graphs, [groupId]: { id: groupId, name: saved.name, sourcePatternId: saved.id } },
            graphData: { ...s.graphData, [groupId]: { nodes: sub.nodes, edges: sub.edges } },
            // See instantiatePattern's comment above.
            trusted: savedPatternUntrustsWorkspace(saved.subgraph) ? false : s.trusted,
          }
        }),

      addPatternsToCollection: (collectionNodeId, savedPatterns) =>
        set((s) => {
          const collection = s.nodes.find((n) => n.id === collectionNodeId)
          if (!collection || savedPatterns.length === 0) return s
          const usedGraphIds = new Set(Object.keys(s.graphs))
          const stamp = Date.now()
          const patternIds: string[] = []
          const graphs = { ...s.graphs }
          const graphData = { ...s.graphData }

          savedPatterns.forEach((saved, index) => {
            const groupId = uniqueId(`group-${stamp + index}`, usedGraphIds)
            const sub = structuredClone(saved.subgraph)
            patternIds.push(groupId)
            graphs[groupId] = { id: groupId, name: saved.name, sourcePatternId: saved.id }
            graphData[groupId] = { nodes: sub.nodes, edges: sub.edges }
          })

          const nodes = s.nodes.map((n) => {
            if (n.id !== collectionNodeId) return n
            const ids = ((n.data.properties as { patternIds?: string[] }).patternIds) ?? []
            return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternIds: [...ids, ...patternIds] } } }
          })
          return {
            nodes,
            graphs,
            graphData,
            // See instantiatePattern's comment above.
            trusted: savedPatterns.some((saved) => savedPatternUntrustsWorkspace(saved.subgraph)) ? false : s.trusted,
          }
        }),

      updateCollectionPatternFromLibrary: (collectionNodeId, groupId, saved) =>
        set((s) => {
          const collection = s.nodes.find((n) => n.id === collectionNodeId)
          const ids = ((collection?.data.properties as { patternIds?: string[] } | undefined)?.patternIds) ?? []
          if (!ids.includes(groupId) || !s.graphs[groupId]) return s
          const sub = structuredClone(saved.subgraph)
          return {
            graphs: { ...s.graphs, [groupId]: { ...s.graphs[groupId], name: saved.name, sourcePatternId: saved.id } },
            graphData: { ...s.graphData, [groupId]: { nodes: sub.nodes, edges: sub.edges } },
            // See instantiatePattern's comment above.
            trusted: savedPatternUntrustsWorkspace(saved.subgraph) ? false : s.trusted,
          }
        }),

      removeFromCollection: (collectionNodeId, groupId) =>
        set((s) => {
          const nodes = s.nodes.map((n) => {
            if (n.id !== collectionNodeId) return n
            const props = n.data.properties as { patternIds?: string[]; patternSections?: Record<string, string[]> }
            const ids = (props.patternIds ?? []).filter((x) => x !== groupId)
            const patternSections = { ...(props.patternSections ?? {}) }; delete patternSections[groupId]
            const profiles = withoutPatternProfiles(props, groupId)
            return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternIds: ids, patternSections, ...profiles } } }
          })
          return { nodes, ...releaseGraphs(s, nodes, [groupId]) }
        }),

      clearCollection: (collectionNodeId) =>
        set((s) => {
          const collection = s.nodes.find((n) => n.id === collectionNodeId)
          const props = collection?.data.properties as { patternIds?: string[] } | undefined
          const ids = props?.patternIds ?? []
          if (ids.length === 0) return s
          const nodes = s.nodes.map((n) => (
            n.id === collectionNodeId
              ? { ...n, data: { ...n.data, properties: { ...n.data.properties, patternIds: [], patternSections: {}, patternWeights: {}, patternEnergy: {}, patternEntry: {} } } }
              : n
          ))
          return { nodes, ...releaseGraphs(s, nodes, ids) }
        }),

      togglePatternSection: (collectionNodeId, groupId, section) =>
        set((s) => {
          const nodes = s.nodes.map((n) => {
            if (n.id !== collectionNodeId) return n
            const props = n.data.properties as { patternSections?: Record<string, string[]> }
            const map = { ...(props.patternSections ?? {}) }
            const cur = map[groupId] ?? []
            const next = cur.includes(section) ? cur.filter((x) => x !== section) : [...cur, section]
            if (next.length === 0) delete map[groupId]
            else map[groupId] = next
            return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternSections: map } } }
          })
          return { nodes }
        }),

      setPatternSections: (collectionNodeId, groupId, sections) =>
        set((s) => {
          const nodes = s.nodes.map((n) => {
            if (n.id !== collectionNodeId) return n
            const props = n.data.properties as { patternSections?: Record<string, string[]> }
            const map = { ...(props.patternSections ?? {}) }
            if (sections.length === 0) delete map[groupId]
            else map[groupId] = sections
            return { ...n, data: { ...n.data, properties: { ...n.data.properties, patternSections: map } } }
          })
          return { nodes }
        }),

      addGroupInput: () =>
        set((s) => {
          // Only meaningful inside a group's subgraph (a GroupInput at the root
          // has nothing to expose to).
          if (s.activeGraphId === ROOT_GRAPH_ID) return s
          const node = {
            id: `groupin-${Date.now()}`,
            type: 'studioNode',
            position: { x: 40, y: 40 + s.nodes.length * 16 },
            data: {
              label: 'Input', nodeType: 'GroupInput', category: 'composite',
              properties: { paramId: 'reactivity' },   // defaults to a role; change via the node's dropdown
              inputs: [], outputs: [{ id: 'out', label: 'Input', dataType: 'float' }],
            },
          } as unknown as StudioNode
          return { nodes: [...s.nodes, node], selectedNodeId: node.id }
        }),

      setGroupInputRole: (nodeId, role) =>
        set((s) => {
          const target = s.nodes.find((n) => n.id === nodeId)
          if (!target) return s
          const previous = String(target.data.properties.paramId ?? '')
          // An ordinary input is fed through the Group node's port of the same
          // id. Giving it a role while a wire outside feeds that port would
          // leave the wire connected but reading nothing; the dropdown says why
          // it is locked, and this keeps a stale caller from doing it anyway.
          if (role && !isGroupInputRole(previous) && groupPortWiredOutside(s, s.activeGraphId, previous)) return s
          // Back to an ordinary input: its own port again, as long as no other
          // input here took that id meanwhile, else the first free one.
          const { portId: savedPort, ...rest } = target.data.properties as Record<string, unknown>
          const taken = new Set(s.nodes
            .filter((n) => n.id !== nodeId && n.data.nodeType === 'GroupInput')
            .map((n) => String(n.data.properties.paramId ?? '')))
          let paramId = role
          if (!role) {
            if (!isGroupInputRole(previous)) return s
            paramId = typeof savedPort === 'string' && savedPort && !taken.has(savedPort) ? savedPort : ''
            for (let index = 0; !paramId; index += 1) if (!taken.has(`param${index}`)) paramId = `param${index}`
          }
          // Remember the port an ordinary input leaves, so undoing the role
          // restores the wire's port rather than a guessed one.
          const properties = role && !isGroupInputRole(previous) && previous
            ? { ...rest, paramId, portId: previous }
            : role && typeof savedPort === 'string' ? { ...rest, paramId, portId: savedPort } : { ...rest, paramId }
          const nextType = role === 'palette' ? 'palette' : 'float'
          const prevType = (target.data.outputs as { dataType?: string }[])[0]?.dataType ?? 'float'
          const nodes = s.nodes.map((n) => {
            if (n.id !== nodeId) return n
            const outputs = (n.data.outputs as { id: string; label?: string; dataType?: string }[]).map((o) =>
              o.id === 'out' ? { ...o, dataType: nextType } : o)
            return { ...n, data: { ...n.data, properties, outputs } }
          })
          // A palette↔float switch changes what the output can wire into, so drop
          // any now-mismatched noodle from this input's port.
          const edges = nextType !== prevType
            ? s.edges.filter((e) => !(e.source === nodeId && e.sourceHandle === 'out'))
            : s.edges
          return { nodes, edges }
        }),
    }),
    {
      limit: 100,
      // Track graph content — the active graph plus every stored one — and not
      // UI selection state
      partialize: (s): HistorySlice => ({
        nodes: s.nodes,
        edges: s.edges,
        graphData: s.graphData,
        displayDocuments: s.displayDocuments,
        trusted: s.trusted,
        // Pins, scenes and bindings name nodes: deleting a node drops its
        // pins, so undoing the delete has to bring them back with it.
        performanceDeck: s.performanceDeck,
      }),
      // Treat states as equal (don't snapshot) while any node is mid-drag —
      // but remember the state from just before the drag started, since the
      // eventual post-drag push needs it (see preDragHistoryState above).
      equality: (past, current) => {
        const wasDragging = past.nodes.some((n) => n.dragging)
        if (current.nodes.some((n) => n.dragging)) {
          // Guard with `=== undefined` (not just `!wasDragging`) so a second
          // drag starting before the first one's debounced push has fired
          // doesn't clobber the first drag's pre-drag snapshot — the pair
          // folds into one undo step instead of losing the first drag's undo.
          if (!wasDragging && preDragHistoryState === undefined) preDragHistoryState = past
          return true
        }
        if (past.graphData !== current.graphData) return false
        if (past.displayDocuments !== current.displayDocuments) return false
        if (past.performanceDeck !== current.performanceDeck) return false
        if (past.nodes === current.nodes && past.edges === current.edges) return true
        // A pure selection change (no drag, no edit) isn't an undoable graph
        // edit — see the partialize comment above.
        return past.edges === current.edges && nodesEqualIgnoringSelection(past.nodes, current.nodes)
      },
      // A slider drag or a fast typed edit fires updateNodeProperty once per
      // tick/keystroke; debouncing the history-push collapses a whole burst
      // (e.g. one drag gesture) into a single undo step instead of dozens.
      // Wrap handleSet first so a post-drag push swaps in the true pre-drag
      // pastState (captured by `equality` above) instead of the mid-drag
      // frame zundo would otherwise pass.
      handleSet: (handleSet) => {
        const rawHandleSet = handleSet as unknown as
          (pastState: HistorySlice, replace: never, currentState: HistorySlice, deltaState?: never) => void
        const withPreDragCorrection = (
          pastState: HistorySlice, replace: never, currentState: HistorySlice, deltaState?: never
        ): void => {
          const wasDragging = pastState.nodes.some((n) => n.dragging)
          const effectivePastState = wasDragging && preDragHistoryState ? preDragHistoryState : pastState
          preDragHistoryState = undefined
          rawHandleSet(effectivePastState, replace, currentState, deltaState)
        }
        return debounceHandleSet(withPreDragCorrection, 400, historyBurstKey) as unknown as typeof handleSet
      },
    }
  )
)

// Any store change while an orphan prune is pending pushes it back: zundo's
// debounced history push lands 400 ms after the *last* set, so a prune that
// only fires after a full second of quiet always sees the pre-delete snapshot
// in `pastStates`. The prune's own set is a no-op notify when nothing was
// orphaned, and its orphan-removing set fires before the timer is re-armed
// (the timer is cleared before the action runs), so this cannot self-loop.
// The evaluator reads names and screen designs through this seam, so the
// preview worker need not load this module (see graphReader.ts).
setGraphReader(() => useGraphStore.getState())

useGraphStore.subscribe(() => {
  if (orphanPruneTimer) scheduleOrphanGraphPrune()
})

// History may bring back content that was removed before it was trusted.
// Only explicit trust and local edits may add new known fingerprints.
const rawUndo = useGraphStore.temporal.getState().undo
const rawRedo = useGraphStore.temporal.getState().redo
const rawClear = useGraphStore.temporal.getState().clear
function applyHistory(direction: 'undo' | 'redo', steps = 1): void {
  flushHistoryDebounce()
  for (let step = 0; step < steps; step++) {
    const history = useGraphStore.temporal.getState()
    const target = (direction === 'undo' ? history.pastStates : history.futureStates).at(-1)
    if (!target) break
    const inverse = target.musicLibrary !== undefined ? captureWorkspace(useGraphStore.getState()) : undefined
    applyingHistory = true
    try {
      if (direction === 'undo') rawUndo()
      else rawRedo()
    } finally {
      applyingHistory = false
    }
    if (inverse) {
      restoreMusicLibrary(target.musicLibrary)
      clearStashedGraphHistory()
      noteLoadedBoardLink()
      useUiStore.getState().setActiveBoardId(primaryBoardId(rootGraphNodes(useGraphStore.getState())))
      const key = direction === 'undo' ? 'futureStates' : 'pastStates'
      const stack = useGraphStore.temporal.getState()[key]
      useGraphStore.temporal.setState({ [key]: [...stack.slice(0, -1), inverse] })
    }
  }
}
useGraphStore.temporal.setState({
  undo: (steps) => applyHistory('undo', steps),
  redo: (steps) => applyHistory('redo', steps),
  clear: () => {
    flushHistoryDebounce()
    preDragHistoryState = undefined
    rawClear()
  },
})

let workspaceLoadTicket = 0

/**
 * Load a workspace the way every entry point should: its embedded signed parts
 * are verified and registered first, then the graph loads, so nothing is
 * evaluated, validated or pruned from codegen while its part is "unknown".
 * Resolves false, loading nothing, when a newer load began meanwhile (two quick
 * project switches must not let the slower one win).
 *
 * `beforeLoad` runs in the same tick as the graph load, and only if the load
 * happens: switch the current project there, not before the await. Switched
 * earlier, the canvas still shows the old project's graph while the new one
 * is current, and an autosave in that window writes it into the new project.
 */
export async function loadWorkspaceAfterParts(
  nodes: StudioNode[],
  edges: StudioEdge[],
  workspace?: WorkspaceExtras,
  beforeLoad?: () => void,
): Promise<boolean> {
  const ticket = ++workspaceLoadTicket
  if (workspace?.parts) {
    await registerEmbeddedParts(workspace.parts)
    // Pictures for parts that arrived embedded; best effort, never awaited.
    void getPartsLibrary().attachMissingRenders()
  }
  if (ticket !== workspaceLoadTicket) return false
  beforeLoad?.()
  useGraphStore.getState().loadGraph(nodes, edges, workspace)
  return true
}

/**
 * Every part id a node of the open project names, in any of its graphs.
 * Uninstalling one of these is refused: it would leave a held node behind.
 */
export function partIdsInProject(): Set<string> {
  const s = useGraphStore.getState()
  const lists: StudioNode[][] = [s.nodes, ...Object.values(s.graphData ?? {}).map((graph) => graph.nodes)]
  return new Set(Object.keys(collectSavedParts(lists.flat())))
}

/**
 * Before a part the project no longer uses is uninstalled, forget the undo
 * steps and the copy buffer that still name it, so neither undo nor paste can
 * bring back a node without its part. The user has no other way to clear
 * them. The whole history goes: its steps are snapshots in a chain, and one
 * cannot be cut out of the middle. Call while the part is still registered,
 * which is how its nodes are recognised.
 */
export function forgetPartOutsideProject(partId: string): void {
  const names = (nodes: readonly StudioNode[]) => Object.hasOwn(collectSavedParts(nodes), partId)
  if (historyNodeLists().some(names)) {
    useGraphStore.temporal.getState().clear()
    clearStashedGraphHistory()
  }
  const { clipboard } = useGraphStore.getState()
  if (clipboard && names(clipboard.nodes)) useGraphStore.setState({ clipboard: null })
}

/** Recovery replaces a workspace, but retains one explicit, complete undo step. */
export function restoreWorkspaceSnapshot(workspace: PersistedWorkspace): void {
  const previous = captureWorkspace(useGraphStore.getState())
  useGraphStore.getState().loadGraph(workspace.nodes, workspace.edges, workspace)
  useGraphStore.temporal.setState({ pastStates: [previous], futureStates: [] })
}

/** `restoreWorkspaceSnapshot` for a snapshot whose parts may not be registered yet. */
export async function restoreWorkspaceSnapshotAfterParts(workspace: PersistedWorkspace): Promise<void> {
  const previous = captureWorkspace(useGraphStore.getState())
  if (!await loadWorkspaceAfterParts(workspace.nodes, workspace.edges, workspace)) return
  useGraphStore.temporal.setState({ pastStates: [previous], futureStates: [] })
}

/*
 * A template's controls connect themselves once there is something to control.
 *
 * Inserting a template already wires it when its panel has a source; this
 * covers the other order, where the screen was designed first and the panel
 * wired to its player afterwards. Only a newly drawn Display wire counts —
 * one whose panel and source were both already on the canvas — so opening a
 * project, or undoing into one, never re-adds a Controls wire someone removed
 * on purpose. And only the single Controls wire is drawn uninvited: when the
 * source's Controls input is already taken, the plan's fallback of separate
 * cables is left to the Connect button Graph Health offers.
 */
useGraphStore.subscribe((state, previous) => {
  if (state.edges === previous.edges || state.activeGraphId !== ROOT_GRAPH_ID) return
  const before = new Set(previous.edges.map((edge) => edge.id))
  const known = new Set(previous.nodes.map((node) => node.id))
  const panels = state.edges
    .filter((edge) => edge.targetHandle === 'display' && !before.has(edge.id)
      && known.has(edge.target) && known.has(edge.source))
    .map((edge) => state.nodes.find((node) => node.id === edge.target))
    .filter((node): node is StudioNode => node?.data.nodeType === 'TransportDisplay')
  for (const panel of panels) {
    const document = state.displayDocuments[shownDesignId(panel.data.properties)]
    if (!document) continue
    const current = useGraphStore.getState()
    if (templateControlPlan(panel, document, current.nodes, current.edges).controlsWire) {
      connectTemplateControls(panel.id)
    }
  }
})

/*
 * A project's trust follows what it holds (see patternTrust.ts).
 *
 * While it is trusted, everything in it is work made on this machine, so it
 * is remembered as it is made: a formula typed here, or a pattern saved from
 * here, is known the next time it appears anywhere. While it is untrusted,
 * it becomes trusted again the moment nothing unknown is left in it - which
 * is also how a loaded file or share link made only of known content opens
 * trusted, since load paths start everything from elsewhere untrusted and
 * this decides. Paths that bring unknown content in (a pattern drop, a paste
 * from an untrusted project) set `trusted: false` in the same update, so
 * that content is never remembered on the way in.
 */
useGraphStore.subscribe((state, previous) => {
  if (state.nodes === previous.nodes && state.graphData === previous.graphData
    && state.trusted === previous.trusted) return
  if (applyingHistory && !isContentKnown(state.nodes, state.graphData)) {
    if (state.trusted) useGraphStore.setState({ trusted: false })
  } else if (state.trusted) {
    rememberContent(state.nodes, state.graphData)
  } else if (isContentKnown(state.nodes, state.graphData)) {
    useGraphStore.setState({ trusted: true })
  }
})

/*
 * A project gets its board link identity the moment it first has a link.
 *
 * The link id lives on the primary Board (`linkId`) and the key it names in
 * this browser's credentials store (boardLinkKey.ts), so both are made
 * together, by the edit that takes the root graph from no link to one: a
 * wire drawn, a part or endpoint moved to another board. Turning clock sync
 * on with two or more boards gives the same id, which the sync datagrams
 * carry to tell projects apart (boardSyncCpp.ts). Never by a load,
 * and never by a later edit to a project that already had its link. A
 * project opened with a link but no id, or with an id this machine holds no
 * key for, is left exactly as it was saved, and validation offers the fix
 * (`renewBoardLinkKey`), because a new key means reflashing every linked
 * board and that is the user's call.
 *
 * Kept out of undo history: the write rides along with the edit that made
 * the link, so undoing that edit takes the id with it, and redrawing the wire
 * in the same session reuses the id (and the key already made for it) rather
 * than minting another. See docs/design/multi-board.md#board-links.
 */
let loadingWorkspace = false
/** The wiring the last check saw, so an edit elsewhere costs one compare. */
let boardLinkWiringSeen = ''
/** Whether that wiring had a link: the id is given on the step from none to one. */
let boardLinkSeenLinked = false
/** The link id this session last gave or loaded, reused after an undo. */
let sessionBoardLinkId: string | null = null
/** Whether a Board synced its clock at the last check: the id is given on the step to on. */
let boardSyncSeen = false

function boardsSyncClock(boards: readonly StudioNode[]): boolean {
  return boards.some((board) => {
    const role = (board.data.properties as Record<string, unknown> | undefined)?.clockSync
    return role === 'leader' || role === 'follower'
  })
}

function whileLoadingWorkspace(run: () => void): void {
  loadingWorkspace = true
  try {
    run()
  } finally {
    loadingWorkspace = false
  }
}

/** What decides whether a wire crosses boards: who sits on which board, and the wires. */
function boardLinkWiring(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): string {
  const anchors = nodes
    .filter((node) => node.data.nodeType === 'Board' || isBoardAttachedNodeType(node.data.nodeType)
      || isNetworkEndpointNodeType(node.data.nodeType))
    .map((node) => `${node.id}@${String(node.data.properties?.boardId ?? '')}`)
  const wires = edges.map((edge) => `${edge.source}.${edge.sourceHandle ?? ''}>${edge.target}.${edge.targetHandle ?? ''}`)
  return `${anchors.join(',')}|${wires.join(',')}`
}

function rootHasBoardLink(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): boolean {
  return boardNodesIn(nodes).length > 1 && boardLinkSchema(nodes, edges).slots.length > 0
}

/** Take the workspace as it now stands as the baseline: a load, or boot. */
function noteLoadedBoardLink(): void {
  const state = useGraphStore.getState()
  const nodes = rootGraphNodes(state)
  const edges = rootGraphEdges(state)
  boardLinkWiringSeen = boardLinkWiring(nodes, edges)
  boardLinkSeenLinked = rootHasBoardLink(nodes, edges)
  boardSyncSeen = boardsSyncClock(boardNodesIn(nodes))
  sessionBoardLinkId = boardLinkSettings(boardNodesIn(nodes)[0]?.data.properties).linkId
}

/** Write the link id onto the primary Board without an undo step of its own. */
function writeBoardLinkId(linkId: string): void {
  const temporalApi = useGraphStore.temporal.getState()
  const wasTracking = temporalApi.isTracking
  if (wasTracking) temporalApi.pause()
  useGraphStore.setState((s) => {
    const rootNodes = rootGraphNodes(s)
    const primaryId = boardNodesIn(rootNodes)[0]?.id
    if (!primaryId) return {}
    return withRootNodes(s, rootNodes.map((node) => node.id === primaryId
      ? { ...node, data: { ...node.data, properties: { ...node.data.properties, linkId } } }
      : node))
  })
  if (wasTracking) useGraphStore.temporal.getState().resume()
}

/**
 * The project's link id, assigning one when it has none, with a key on this
 * machine. `freshKey` replaces the key even when one exists (the repair);
 * without it an id that already has a key keeps it. Null, changing nothing,
 * while the root graph has no Board to keep the id on.
 */
function assignBoardLinkId(freshKey: boolean): string | null {
  const keys = useBoardLinkKeyStore.getState()
  const primary = boardNodesIn(rootGraphNodes(useGraphStore.getState()))[0]
  if (!primary) return null
  const existing = boardLinkSettings(primary.data.properties).linkId
  if (existing) {
    if (freshKey) keys.createKey(existing)
    sessionBoardLinkId = existing
    return existing
  }
  const linkId = sessionBoardLinkId && keys.byLinkId[sessionBoardLinkId] ? sessionBoardLinkId : newBoardLinkId()
  if (freshKey || !keys.byLinkId[linkId]) keys.createKey(linkId)
  sessionBoardLinkId = linkId
  writeBoardLinkId(linkId)
  return linkId
}

noteLoadedBoardLink()

useGraphStore.subscribe((state, previous) => {
  if (loadingWorkspace) return
  const nodes = rootGraphNodes(state)
  const edges = rootGraphEdges(state)
  if (edges === rootGraphEdges(previous) && sameNodeData(nodes, rootGraphNodes(previous))) return
  const boards = boardNodesIn(nodes)
  if (boards.length < 2 || boardLinkSettings(boards[0].data.properties).linkId) return
  // Clock sync names the project in its datagrams by the same id
  // (boardSyncIdentity), given when sync first comes on across boards.
  const syncing = boardsSyncClock(boards)
  const wasSyncing = boardSyncSeen
  boardSyncSeen = syncing
  if (syncing && !wasSyncing) {
    assignBoardLinkId(false)
    return
  }
  const wiring = boardLinkWiring(nodes, edges)
  if (wiring === boardLinkWiringSeen) return
  boardLinkWiringSeen = wiring
  const wasLinked = boardLinkSeenLinked
  boardLinkSeenLinked = rootHasBoardLink(nodes, edges)
  if (boardLinkSeenLinked && !wasLinked) assignBoardLinkId(false)
})

// Dev-only: expose the store on window so external tooling (e.g. a browser
// automation session building a demo graph) can call actions like `loadGraph`
// directly, without the localStorage round-trip that a `pagehide` flush can
// clobber. No-op in production builds.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { useGraphStore?: typeof useGraphStore }).useGraphStore = useGraphStore
}

// Convenience hook for undo/redo state and actions
export const useTemporalStore = <T>(
  selector: (state: TemporalState<HistorySlice>) => T
): T => useStore(useGraphStore.temporal, selector)

// Single-entry cache for the MatrixOutput dimensions: every node's preview
// aspect-ratio selector (and the LED preview) asks for these on every store
// update, so scan the nodes array once per update instead of once per node.
let matrixDimsNodes: StudioNode[] | null = null
let matrixDimsCache = { w: 16, h: 16 }

/** The first LED output's canvas size (16×16 when absent) — the grid a pattern
 *  is rendered on for it, which for a ring is the square its circle is
 *  inscribed in rather than its 1 x N chain. Memoised on the nodes array
 *  identity — safe to call from per-node store selectors. */
export function matrixDims(nodes: StudioNode[]): { w: number; h: number } {
  if (nodes !== matrixDimsNodes) {
    matrixDimsNodes = nodes
    const output = nodes.find((n) => (n.data as { nodeType?: string }).nodeType === 'MatrixOutput')
    const dims = output ? outputCanvasDims(output.data.properties as Record<string, unknown>) : null
    matrixDimsCache = { w: dims?.width ?? 16, h: dims?.height ?? 16 }
  }
  return matrixDimsCache
}

let matrixTileLayoutNodes: StudioNode[] | null = null
let matrixTileLayoutCache: { tilesX: number; tilesY: number } | null = null

/** The panel-tile grid from MatrixOutput's `layout`/`tilesX`/`tilesY` props —
 *  null unless `layout === 'panels'` and there's more than one tile, so the
 *  live preview can skip drawing panel-boundary gridlines otherwise. Memoised
 *  like `matrixDims`. Physical wiring order (tile rotation/chain direction,
 *  a custom XY map) has no effect on the rendered content, so it's not
 *  reflected here — see src/state/output/xyLayout.ts. */
export function matrixTileLayout(nodes: StudioNode[]): { tilesX: number; tilesY: number } | null {
  if (nodes !== matrixTileLayoutNodes) {
    matrixTileLayoutNodes = nodes
    const output = nodes.find((n) => (n.data as { nodeType?: string }).nodeType === 'MatrixOutput')
    const p = output?.data.properties as Record<string, unknown> | undefined
    // A tile grid describes a panel; a chain has no tiles to draw boundaries
    // between, whatever `layout` a previous form left behind.
    if (p && p.layout === 'panels' && !isLinearForm(outputForm(p))) {
      const width = Math.max(0, Math.round(Number(p.width ?? 0)))
      const height = Math.max(0, Math.round(Number(p.height ?? 0)))
      const tilesX = Math.max(1, Math.min(16, Math.round(Number(p.tilesX ?? 1)) || 1))
      const tilesY = Math.max(1, Math.min(16, Math.round(Number(p.tilesY ?? 1)) || 1))
      const valid = validateMatrixLayout(width, height, p).length === 0
      matrixTileLayoutCache = valid && (tilesX > 1 || tilesY > 1) ? { tilesX, tilesY } : null
    } else {
      matrixTileLayoutCache = null
    }
  }
  return matrixTileLayoutCache
}

/**
 * The root graph's content, whichever graph is currently active.
 *
 * Hardware lives only in the root graph — the Board node, every LED output,
 * every peripheral — because those types are excluded from grouping in the
 * first place. So a hardware question asked against `nodes` gets the right
 * answer only while the root graph happens to be the active one: step into a
 * pattern group and the bench appears empty, the board unchosen, and the
 * project's brightness and power caps fall back to their defaults. Every
 * surface that asks a project-wide hardware question reads through these.
 */
const NO_NODES: StudioNode[] = []
const NO_EDGES: StudioEdge[] = []

type GraphScope = Pick<GraphState, 'nodes' | 'edges' | 'activeGraphId' | 'graphData'>

export function rootGraphNodes(s: GraphScope): StudioNode[] {
  if (s.activeGraphId === ROOT_GRAPH_ID) return s.nodes
  return s.graphData[ROOT_GRAPH_ID]?.nodes ?? NO_NODES
}

export function rootGraphEdges(s: GraphScope): StudioEdge[] {
  if (s.activeGraphId === ROOT_GRAPH_ID) return s.edges
  return s.graphData[ROOT_GRAPH_ID]?.edges ?? NO_EDGES
}

/** `rootGraphNodes` as a hook. Both branches return a stored array, so the
 *  identity is stable and this cannot loop a subscriber. */
export function useRootNodes(): StudioNode[] {
  return useGraphStore(rootGraphNodes)
}

export function useRootEdges(): StudioEdge[] {
  return useGraphStore(rootGraphEdges)
}

// One cached partition per board, keyed by the root arrays' identity: a
// selector that rebuilt the partition on every store update would hand React
// a new snapshot each time and render for edits that touched nothing it reads.
const partitionCache = new Map<string, { nodes: StudioNode[]; edges: StudioEdge[]; result: BoardPartition }>()

/**
 * The slice of the root graph board `boardId` compiles — see
 * `boardPartition` and docs/design/multi-board.md. Stable while the root
 * nodes and edges are, so it is safe as a Zustand selector.
 */
export function boardPartitionOf(s: GraphScope, boardId: string): BoardPartition {
  const nodes = rootGraphNodes(s)
  const edges = rootGraphEdges(s)
  const cached = partitionCache.get(boardId)
  if (cached && cached.nodes === nodes && cached.edges === edges) return cached.result
  const result = boardPartition(nodes, edges, boardId)
  partitionCache.set(boardId, { nodes, edges, result })
  return result
}

/** `boardPartitionOf` as a hook. */
export function useBoardPartition(boardId: string): BoardPartition {
  return useGraphStore((s) => boardPartitionOf(s, boardId))
}

const NO_PROPERTIES: Record<string, unknown> = Object.freeze({}) as Record<string, unknown>

/**
 * One node's stored properties, from the open graph or, for hardware, the root
 * graph. A node that is not there (mid-load, just deleted, in another graph)
 * reads as one shared empty object: a fresh `{}` per read is a new snapshot
 * every time the store is read, which React reports as an uncached
 * getSnapshot and answers by rendering again.
 */
export function useNodeProperties(nodeId: string, graph: 'active' | 'root' = 'active'): Record<string, unknown> {
  return useGraphStore((s) => (graph === 'root' ? rootGraphNodes(s) : s.nodes)
    .find((node) => node.id === nodeId)?.data.properties as Record<string, unknown> | undefined ?? NO_PROPERTIES)
}

/**
 * The state slice that writes `nodes` back into whichever graph they came
 * from — the write counterpart of `rootGraphNodes`. Editing a hardware part
 * from inside a group would otherwise be a silent no-op, since the node being
 * edited is not in the active graph at all.
 */
/**
 * Connect a template's controls to what they command, in one undoable step.
 *
 * The plan is `templateControlPlan`'s; this only performs it. Everything the
 * wires need lands in a single `set`, so the whole operation is one entry in
 * the history stack: the edges, the sockets they need drawn, and any adapter
 * node a conversion required. An auto-wire that took three undos to remove
 * would be worse than no auto-wire.
 *
 * Idempotent by construction rather than by a guard here: the plan already
 * declines a destination that has something wired to it, including the wire
 * this action drew last time. So a second run connects nothing, and a wire the
 * user has since rerouted or deleted deliberately is respected — it either
 * occupies the input (left alone) or is genuinely missing (offered again),
 * which are the two honest answers.
 *
 * Returns the plan it acted on, so a caller can say what happened and — more
 * usefully — what did not.
 */
export function connectTemplateControls(panelId: string): TemplateControlPlan & { connected: number } {
  const state = useGraphStore.getState()
  const panel = state.nodes.find((node) => node.id === panelId)
  const documentId = String((panel?.data.properties as Record<string, unknown> | undefined)?.displayId ?? '')
  const document = documentId ? state.displayDocuments[documentId] : undefined
  if (!panel || !document) return { wires: [], unrouted: [], connected: 0 }

  const plan = templateControlPlan(panel, document, state.nodes, state.edges)
  if (plan.wires.length === 0) return { ...plan, connected: 0 }

  const touchNode = state.nodes.find((node) => node.data.nodeType === 'TouchInput'
    && String((node.data.properties as Record<string, unknown>).panelId ?? '') === panelId)
  if (!touchNode) return { ...plan, connected: 0 }

  const notDefinition = LIBRARY_DEF.get('Not')
  let connected = 0

  useGraphStore.setState((s) => {
    let nodes = s.nodes
    let edges = s.edges
    // Adapters stack down the canvas beside the panel rather than piling up at
    // one point, so two of them on one screen are separately clickable.
    let adapterIndex = 0

    const connect = (
      sourceId: string, sourceHandle: string, targetId: string, targetHandle: string,
    ) => {
      const source = nodes.find((node) => node.id === sourceId)
      edges = [...edges, {
        id: `tpl-${sourceId}-${sourceHandle}-${targetId}-${targetHandle}`,
        source: sourceId,
        sourceHandle,
        target: targetId,
        targetHandle,
        type: 'glowEdge',
        reconnectable: 'target',
        style: { stroke: edgeStrokeForPort(source, sourceHandle) },
      } as unknown as StudioEdge]
    }

    // One Controls wire carries every planned control when the destination
    // takes a bundle; the individual cables are drawn only when it does not.
    if (plan.controlsWire) {
      connect(plan.controlsWire.sourceId, 'controls', plan.controlsWire.targetId, 'controls')
      connected = plan.wires.length
      return { nodes, edges }
    }

    for (const wire of plan.wires) {
      // Draw the socket the wire lands on. An action or property input is a
      // field until something is wired to it, and an edge into a socket nobody
      // can see is the state `exposedPropertyInputs` exists to prevent.
      const target = nodes.find((node) => node.id === wire.targetId)
      if (target && exposableInputsFor(target.data.nodeType).some((port) => port.id === wire.targetPort)) {
        const current = normalizeExposedInputs(target.data.nodeType, target.data.exposedInputs)
        if (!current.includes(wire.targetPort)) {
          const next = normalizeExposedInputs(target.data.nodeType, [...current, wire.targetPort])
          nodes = nodes.map((node) => node.id === wire.targetId
            ? { ...node, data: { ...node.data, exposedInputs: next } } : node)
        }
      }

      if (wire.adapter === 'invert' && notDefinition) {
        // A conversion the user can see, select and delete. Placed rather than
        // folded into the edge because one boolean must not mean two different
        // things depending on which port it happened to land on.
        const id = `Not-${Date.now()}-${Math.round(Math.random() * 1e6)}-${adapterIndex}`
        nodes = [...nodes, {
          id,
          type: 'studioNode',
          position: { x: panel.position.x + 320, y: panel.position.y + (adapterIndex * 120) },
          data: {
            label: notDefinition.label,
            nodeType: notDefinition.type,
            category: notDefinition.category,
            properties: { ...libraryDefaults('Not') },
            inputs: notDefinition.inputs,
            outputs: notDefinition.outputs,
          },
        } as unknown as StudioNode]
        adapterIndex += 1
        connect(touchNode.id, wire.sourcePort, id, 'x')
        connect(id, 'result', wire.targetId, wire.targetPort)
      } else {
        connect(touchNode.id, wire.sourcePort, wire.targetId, wire.targetPort)
      }
      connected += 1
    }

    return { nodes, edges }
  })

  return { ...plan, connected }
}

/**
 * What a wiring gesture did, or the reason it did nothing.
 *
 * `placed` is the outcome's answer, not the caller's request: a Ctrl-drop
 * asks, and the gate below decides. The caller words its status line from
 * what happened rather than from what it asked for.
 */
export type TouchControlOutcome =
  | { ok: true; spec: TouchControlSpec; placed: boolean; remote?: boolean }
  | { ok: false; refusal: TouchControlRefusal }

/**
 * Create a touch control by wiring it, in one undoable step.
 *
 * The gesture is a noodle dragged from a Touch node's trailing socket and
 * dropped on a property row. What lands is a widget in the panel's screen
 * design and an edge from that widget's own output to the property — both in
 * a single `set`, because a control whose wire survived its own undo would be
 * a control nothing can explain.
 *
 * The widget normally arrives with **no bounds**: it exists, it has a port,
 * the edge is real, and it waits in the designer's Connected group until
 * someone says where it goes. See
 * docs/design/touch-controls.md#wire-first-controls.
 *
 * `placeOnVisibleScreen` is the one exception, and it is doubly gated on
 * purpose. Placing uninvited was rejected because six wires would drop six
 * widgets onto a composition the author was in the middle of, somewhere they
 * were not looking. A held modifier answers the first half — it is consent at
 * the moment of the gesture — and `visibleLiveTouchScreen` answers the
 * second: it names exactly one panel, so "which screen?" never has to be
 * guessed, and the layout the placement produces is on screen beside an Edit
 * design button the instant it lands. A drop from a Touch node whose panel is
 * *not* the one being shown falls back to the Connected group rather than
 * placing on glass the author cannot see.
 *
 * Returns the outcome so the caller can say what happened — every refusal
 * carries a sentence rather than a dead gesture.
 */
export function connectTouchControl(
  touchNodeId: string,
  targetId: string,
  targetPort: string,
  options: { placeOnVisibleScreen?: boolean } = {},
): TouchControlOutcome {
  const state = useGraphStore.getState()
  const touch = state.nodes.find((node) => node.id === touchNodeId)
  const target = state.nodes.find((node) => node.id === targetId)
  if (!touch || touch.data.nodeType !== 'TouchInput' || !target) {
    return { ok: false, refusal: { code: 'not-a-property-input', message: 'That control has nothing to connect from.' } }
  }

  const displayId = touchControlDisplayId(touch, state.nodes)
  const document = displayId ? state.displayDocuments[displayId] : undefined
  if (!document) {
    return {
      ok: false,
      refusal: {
        code: 'not-a-property-input',
        message: 'This Touch node has no screen design to put a control on.',
      },
    }
  }

  const driven = state.edges.some((edge) => edge.target === targetId && edge.targetHandle === targetPort)
  const plan = touchControlPlan(
    target.data.nodeType,
    targetPort,
    target.data.properties as Record<string, unknown>,
    driven,
  )
  if (!plan.ok) return plan
  if (displayWidgetRoom(document) < 1) {
    return { ok: false, refusal: { code: 'design-full', message: displayWidgetLimitMessage(document, 1) } }
  }

  const widgetId = nextDisplayWidgetId(document, plan.spec.type)
  const sourceHandle = displayWidgetPortId(widgetId, 'out')
  // Asked for, and granted only for the glass actually in front of the author.
  const placing = options.placeOnVisibleScreen === true
    && visibleLiveTouchScreen(useUiStore.getState()) === displayId
  let placed = false

  useGraphStore.setState((s) => {
    let nextDocument: DisplayDocument = {
      ...document,
      widgets: [...document.widgets, touchControlWidget(widgetId, plan.spec)],
    }

    // Draw the socket the wire lands on: a property input is a field until
    // something is wired to it, and an edge into a socket nobody can see is
    // the state `exposedPropertyInputs` exists to prevent. Exposable, not
    // controllable — a port the node always draws has nothing to expose.
    let nodes = s.nodes
    const current = normalizeExposedInputs(target.data.nodeType, target.data.exposedInputs)
    if (exposableInputsFor(target.data.nodeType).some((port) => port.id === targetPort)
      && !current.includes(targetPort)) {
      const next = normalizeExposedInputs(target.data.nodeType, [...current, targetPort])
      nodes = nodes.map((node) => node.id === targetId
        ? { ...node, data: { ...node.data, exposedInputs: next } } : node)
    }

    const edges = [...s.edges, {
      id: `touch-${touchNodeId}-${widgetId}-${targetId}-${targetPort}`,
      source: touchNodeId,
      sourceHandle,
      target: targetId,
      targetHandle: targetPort,
      type: 'glowEdge',
      reconnectable: 'target',
      style: { stroke: edgeStrokeForPort(touch, sourceHandle) },
    } as unknown as StudioEdge]

    // Through `placeTouchControlIn` rather than the bare geometry, so every
    // placement in the app arrives by one rule — and after the edge exists,
    // since that is the walk it resolves a target's range through. Adoption
    // is a no-op here (this control was born carrying the property's range),
    // but giving the creation path a placement rule of its own is exactly how
    // the two would come to disagree.
    if (placing) {
      // On the screen the live view is showing, which is the one in front of
      // the author when they held the modifier.
      const panelId = String((touch.data.properties as Record<string, unknown>).panelId ?? '')
      const showing = useDisplayRuntimeStore.getState()
        .activeDisplayScreen(displayRuntimeId(panelId, displayId, nodes))
      nextDocument = placeTouchControlIn(nextDocument, displayId, widgetId, nodes, edges, showing)
      placed = nextDocument.widgets.some((widget) => (
        widget.id === widgetId && isPlacedWidget(widget)
      ))
    }
    const displayDocuments = { ...s.displayDocuments, [displayId]: nextDocument }

    // Ports are resynced in the same write, so the Touch node gains the new
    // widget's output at the moment the edge referencing it appears.
    return {
      displayDocuments,
      ...syncDisplayNodesInContent({ nodes, edges }, displayDocuments),
    }
  })

  // Start the widget at the value the property already had, so wiring it does
  // not jump the effect to the slider's min. The runtime is transient; the
  // property remains the disconnect restore.
  const propertyKey = controllableInputsFor(target.data.nodeType)
    .find((port) => port.id === targetPort)?.propertyKey
  const current = propertyKey
    ? (target.data.properties as Record<string, unknown>)[propertyKey]
    : undefined
  if (typeof current === 'number' || typeof current === 'boolean') {
    const panelId = String((touch.data.properties as Record<string, unknown>).panelId ?? '')
    const runtimeId = displayRuntimeId(panelId, displayId, useGraphStore.getState().nodes)
    writeTouchControlValue(runtimeId, widgetId, current)
  }

  return { ok: true, spec: plan.spec, placed }
}

/*
 * The Web Remote's control list, edited where the node lives.
 *
 * The node is usually on the root canvas, but an edit made while a pattern
 * group is open still has to reach it, so the open graph is asked first and
 * the root second. Outputs are re-derived in the same write, so a port and
 * its wires change together.
 */
function editWebRemoteIn(
  state: { nodes: StudioNode[]; edges: StudioEdge[]; graphData: Record<string, GraphContent> },
  nodeId: string,
  edit: (controls: WebRemoteControl[]) => WebRemoteControl[],
  edgesOf: (edges: StudioEdge[]) => StudioEdge[] = (edges) => edges,
): Partial<GraphState> {
  const apply = (content: GraphContent): GraphContent => ({
    nodes: content.nodes.map((node) => {
      if (node.id !== nodeId || node.data.nodeType !== WEB_REMOTE_NODE_TYPE) return node
      const properties = node.data.properties as Record<string, unknown>
      const controls = normalizeWebRemoteControls(edit(normalizeWebRemoteControls(properties.controls)))
      return { ...node, data: { ...node.data, properties: { ...properties, controls }, outputs: webRemoteOutputs(controls) } }
    }),
    edges: edgesOf(content.edges),
  })
  if (state.nodes.some((node) => node.id === nodeId)) return apply({ nodes: state.nodes, edges: state.edges })
  const root = state.graphData[ROOT_GRAPH_ID]
  if (!root?.nodes.some((node) => node.id === nodeId)) return {}
  return { graphData: { ...state.graphData, [ROOT_GRAPH_ID]: apply(root) } }
}

/** Add a control of a type from the node's own menu. Null when the remote is full. */
export function addWebRemoteControl(nodeId: string, type: WebRemoteControlType): string | null {
  let added: string | null = null
  useGraphStore.setState((s) => editWebRemoteIn(s, nodeId, (controls) => {
    const result = appendWebRemoteControl(controls, type)
    added = result.added?.id ?? null
    return result.controls
  }))
  return added
}

/** Rename or reconfigure one control; its id, and so its wires, stay. */
export function updateWebRemoteControl(
  nodeId: string,
  controlId: string,
  patch: { label?: string; properties?: Record<string, DisplayWidgetProperty> },
): void {
  useGraphStore.setState((s) => editWebRemoteIn(s, nodeId, (controls) => patchWebRemoteControl(controls, controlId, patch)))
}

/** Remove a control and the wires leaving it, in one undo step. */
export function removeWebRemoteControl(nodeId: string, controlId: string): void {
  const port = webRemotePortId(controlId)
  useGraphStore.setState((s) => editWebRemoteIn(
    s,
    nodeId,
    (controls) => controls.filter((control) => control.id !== controlId),
    (edges) => edges.filter((edge) => !(edge.source === nodeId && edge.sourceHandle === port)),
  ))
  forgetWebRemoteControl(nodeId, controlId)
}

/**
 * Create a Web Remote control by wiring it: the Touch node's gesture, with
 * the phone page as the screen.
 *
 * The control is derived from the property exactly as a touch control is
 * (`touchControlPlan`, including its refusal of a second control on one
 * value), added to the remote and wired in one `set`, so one undo removes
 * both. There is no placement step: the page lists every control.
 */
export function connectWebRemoteControl(
  remoteNodeId: string,
  targetId: string,
  targetPort: string,
): TouchControlOutcome {
  const state = useGraphStore.getState()
  const remote = state.nodes.find((node) => node.id === remoteNodeId)
  const target = state.nodes.find((node) => node.id === targetId)
  if (!remote || remote.data.nodeType !== WEB_REMOTE_NODE_TYPE || !target) {
    return { ok: false, refusal: { code: 'not-a-property-input', message: 'That control has nothing to connect from.' } }
  }
  const existing = normalizeWebRemoteControls((remote.data.properties as Record<string, unknown>).controls)
  if (existing.length >= MAX_WEB_REMOTE_CONTROLS) {
    return {
      ok: false,
      refusal: {
        code: 'not-a-property-input',
        message: `This Web Remote already has ${MAX_WEB_REMOTE_CONTROLS} controls, the most one page holds.`,
      },
    }
  }
  // A row that is already driven is not refused: every other source (a pot,
  // an encoder, a button) replaces the wire on it, so the new control does too.
  // The old wire goes in the same `set` below, so one undo restores it.
  const plan = touchControlPlan(
    target.data.nodeType, targetPort, target.data.properties as Record<string, unknown>, false)
  if (!plan.ok) return plan
  if (!isWebRemoteControlType(plan.spec.type)) {
    return { ok: false, refusal: { code: 'unsupported-type', message: `A Web Remote has no ${plan.spec.type} control.` } }
  }
  const appended = appendWebRemoteControl(existing, plan.spec.type, plan.spec.label, plan.spec.properties)
  const control = appended.added
  if (!control) {
    return { ok: false, refusal: { code: 'not-a-property-input', message: 'This Web Remote has no room for another control.' } }
  }
  const sourceHandle = webRemotePortId(control.id)

  useGraphStore.setState((s) => {
    // Draw the socket the wire lands on, as the touch path does.
    const current = normalizeExposedInputs(target.data.nodeType, target.data.exposedInputs)
    const expose = exposableInputsFor(target.data.nodeType).some((port) => port.id === targetPort)
      && !current.includes(targetPort)
    const exposedInputs = expose ? normalizeExposedInputs(target.data.nodeType, [...current, targetPort]) : null
    const added = s.nodes.map((node) => {
      if (node.id === targetId && exposedInputs) return { ...node, data: { ...node.data, exposedInputs } }
      if (node.id !== remoteNodeId) return node
      return {
        ...node,
        data: {
          ...node.data,
          properties: { ...(node.data.properties as Record<string, unknown>), controls: appended.controls },
          outputs: webRemoteOutputs(appended.controls),
        },
      }
    })
    const nodes = withRemoteControlStart(added, {
      source: remoteNodeId, sourceHandle, target: targetId, targetHandle: targetPort,
    })
    const replaced = s.edges.filter((edge) => !(edge.target === targetId && edge.targetHandle === targetPort))
    const edges = [...replaced, {
      id: `remote-${remoteNodeId}-${control.id}-${targetId}-${targetPort}`,
      source: remoteNodeId,
      sourceHandle,
      target: targetId,
      targetHandle: targetPort,
      type: 'glowEdge',
      reconnectable: 'target',
      style: { stroke: portColor(webRemoteControlDataType(control.type)) },
    } as unknown as StudioEdge]
    return { nodes, edges }
  })

  // Start where the property already is, so wiring does not jump the effect.
  const propertyKey = controllableInputsFor(target.data.nodeType)
    .find((port) => port.id === targetPort)?.propertyKey
  const value = propertyKey ? (target.data.properties as Record<string, unknown>)[propertyKey] : undefined
  if (typeof value === 'number' || typeof value === 'boolean') {
    writeWebRemoteControl(remoteNodeId, control.id, webRemoteQuantize(control, value))
  }
  return { ok: true, spec: plan.spec, placed: false, remote: true }
}

/**
 * The wire-first gesture from either control host: a Touch node mints a
 * screen widget, a Web Remote a phone control. Both canvas drop paths ask
 * this rather than choosing the host themselves.
 */
export function connectWireFirstControl(
  sourceNodeId: string,
  targetId: string,
  targetPort: string,
  options: { placeOnVisibleScreen?: boolean } = {},
): TouchControlOutcome {
  const source = useGraphStore.getState().nodes.find((node) => node.id === sourceNodeId)
  return source?.data.nodeType === WEB_REMOTE_NODE_TYPE
    ? connectWebRemoteControl(sourceNodeId, targetId, targetPort)
    : connectTouchControl(sourceNodeId, targetId, targetPort, options)
}

/**
 * Put a connected control onto its screen, from outside the designer.
 *
 * The repair Graph Health names for a control nobody placed. It is the same
 * act the designer's Connected group performs and lands in the same free
 * rectangle, so the two entry points cannot place differently — and it takes
 * the target's range with it, since placement is the second moment that range
 * can flow.
 *
 * Declines rather than guessing when the widget has already been placed or is
 * gone: a diagnostic can be read after the thing it names has been dealt with.
 */
export function placeTouchControl(
  displayId: string,
  widgetId: string,
): PlacedDisplayWidget | null {
  const state = useGraphStore.getState()
  const document = state.displayDocuments[displayId]
  if (!document) return null
  const next = placeTouchControlIn(document, displayId, widgetId, state.nodes, state.edges)
  if (next === document) return null
  const placed = next.widgets.find((widget) => widget.id === widgetId)
  if (!placed || !isPlacedWidget(placed)) return null
  state.setDisplayDocument(next)
  return placed
}

/**
 * Put a Map Range on a wire that carries the wrong domain.
 *
 * The repair Graph Health names, performed rather than described. It is a
 * plain splice — the same one a drag-and-drop onto the noodle does, through
 * the same `spliceTargetPorts` rule — with the four bounds already filled in:
 * 0-1 in, because that is what the source promised, and the target's own
 * slider range out. Undo takes it back in one step like any other insert.
 */
export function insertMapRangeOnEdge(edgeId: string, outMin: number, outMax: number): boolean {
  const definition = LIBRARY_DEF.get('MapRange')
  if (!definition) return false
  const ports = spliceTargetPorts(definition, 'float', 'float')
  if (!ports) return false
  // The graph can move on between a diagnostic being rendered and its button
  // being pressed. `insertNodeOnEdge` drops the node on the canvas loose when
  // the edge has gone, which is right for a drag — the user dragged a node in
  // and should get one — and wrong for a repair, which was asked to fix a
  // particular wire and should decline if that wire is no longer there.
  if (!useGraphStore.getState().edges.some((edge) => edge.id === edgeId)) return false
  const id = `MapRange-${Date.now()}-${Math.round(Math.random() * 1e6)}`
  const node = {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties: { ...libraryDefaults('MapRange'), inMin: 0, inMax: 1, outMin, outMax },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as StudioNode
  useGraphStore.getState().insertNodeOnEdge(node, edgeId, ports.inPort, ports.outPort)
  return true
}

/** Resolve live hardware claims and board selection for a root-scoped repair. */
function repairBoardScope(boardId?: string): BoardPartition & { fqbn: string } {
  const state = useGraphStore.getState()
  const rootNodes = rootGraphNodes(state)
  const id = boardId ?? primaryBoardId(rootNodes)
  // A stale repair must never fall back onto another board.
  if (boardId && !boardNodesIn(rootNodes).some((board) => board.id === id)) {
    return { board: null, nodes: [], edges: [], fqbn: '' }
  }
  const partition = boardPartition(rootNodes, rootGraphEdges(state), id)
  const projectState = useProjectStore.getState()
  const project = projectState.projects.find((entry) => entry.id === projectState.currentProjectId)
  const selectedFqbn = useUploadStore.getState().selectedFqbn
  const targets = boardFqbnTargets(rootNodes, project?.uploadTargets, useUiStore.getState().activeBoardId, selectedFqbn)
  const fqbn = boardFqbn(rootNodes, targets, id, selectedFqbn)
  return { ...partition, fqbn }
}

function repairPartScope(nodeId: string): ReturnType<typeof repairBoardScope> {
  const nodes = rootGraphNodes(useGraphStore.getState())
  const node = nodes.find((entry) => entry.id === nodeId)
  const boards = new Set(boardNodesIn(nodes).map((board) => board.id))
  return repairBoardScope(node ? boardIdOf(node, primaryBoardId(nodes), boards) : undefined)
}

/**
 * Lower the Board's frame rate to one the LED wire can keep up with.
 *
 * The repair behind the wire-time card's "Lower to N fps". The Board lives in
 * the root graph, so it writes there even while a group is open, in one undo
 * step. It only ever lowers: when the Board is gone or already at or below
 * the rate, it changes nothing and says so.
 */
export function setBoardFrameRate(frameRate: number, boardId?: string): { ok: true; frameRate: number } | { ok: false; reason: string } {
  const { nodes } = repairBoardScope(boardId)
  const board = nodes.find((node) => node.data.nodeType === 'Board')
  const target = Math.max(FRAME_RATE.min, Math.min(FRAME_RATE.max, Math.round(frameRate)))
  if (!board) return { ok: false, reason: 'There is no Board to set a frame rate on.' }
  if (controllerSettings(nodes).frameRate <= target) {
    return { ok: false, reason: 'The frame rate has already changed since this was reported.' }
  }
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => node.id === board.id
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, frameRate: target } } }
    : node)))
  return { ok: true, frameRate: target }
}

/**
 * Turn the Board's power cap on at, or lower it to, what the user's supply
 * allows: the fix on Checks' supply cards. Says so and changes nothing when
 * the cap already sits at or below that figure.
 */
export function setBoardPowerCap(milliamps: number, boardId?: string): { ok: true; milliamps: number } | { ok: false; reason: string } {
  const { nodes } = repairBoardScope(boardId)
  const board = nodes.find((node) => node.data.nodeType === 'Board')
  if (!board) return { ok: false, reason: 'There is no Board to set a power cap on.' }
  const target = Math.max(100, Math.min(100000, Math.round(milliamps)))
  const settings = controllerSettings(nodes)
  if (settings.powerLimit && settings.milliamps <= target) {
    return { ok: false, reason: 'The power cap has already changed since this was reported.' }
  }
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => node.id === board.id
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, powerLimit: true, milliamps: target } } }
    : node)))
  return { ok: true, milliamps: target }
}

/** Hide Checks' "which supply" prompt for this project; saved with its build profile. */
export function dismissSupplyPrompt(): void {
  useGraphStore.getState().updateBuildProfile((profile) => ({
    ...(profile ?? emptyBuildProfile()),
    supplyPromptDismissed: true,
  }))
}

/**
 * Clock a clocked LED output faster: the wire-time card's faster-clock fix.
 *
 * Only to a rate the chipset offers and only upward; the output lives in the
 * root graph, written there in one undo step. Says so and changes nothing
 * when the output, its chipset or its rate has moved on.
 */
/**
 * Switch a Display Panel to another fixed layout: the remote-picture card's
 * **Use Fixed Transport** fix. The panel lives in the root graph. Says so and
 * changes nothing when the panel is gone or already on that layout.
 */
export function setPanelLayout(panelId: string, layout: string): boolean {
  const panel = rootGraphNodes(useGraphStore.getState())
    .find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  if (!panel || panel.data.properties.tftLayout === layout) return false
  useGraphStore.getState().updateNodeProperty(panelId, 'tftLayout', layout)
  return true
}

export function setOutputDataRate(nodeId: string, dataRateMhz: number): { ok: true; dataRateMhz: number } | { ok: false; reason: string } {
  const output = rootGraphNodes(useGraphStore.getState()).find((node) => node.id === nodeId && node.data.nodeType === 'MatrixOutput')
  const props = (output?.data.properties ?? {}) as Record<string, unknown>
  const chipset = String(props.chipset ?? 'WS2812B')
  const current = effectiveDataRateMhz(chipset, props.dataRateMhz)
  if (!output || current === null || !dataRateOptionsMhz(chipset).includes(dataRateMhz) || current >= dataRateMhz) {
    return { ok: false, reason: 'That output has already changed since this was reported.' }
  }
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => node.id === nodeId
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, dataRateMhz } } }
    : node)))
  return { ok: true, dataRateMhz }
}

/**
 * Split an LED output's chain across data pins: the wire-time card's
 * **Split across pins** fix.
 *
 * Only to a lane count the output offers, and only onto pins nothing else
 * claims now (the output's own old lane pins excepted); the output lives in
 * the root graph, written there in one undo step. Says so and changes nothing
 * when the output or the pins have moved on since the card was drawn.
 */
export function splitOutputAcrossPins(
  nodeId: string,
  dataLanes: number,
  lanePins: number[],
): { ok: true; dataLanes: number; lanePins: number[] } | { ok: false; reason: string } {
  const { nodes } = repairPartScope(nodeId)
  const output = nodes.find((node) => node.id === nodeId && node.data.nodeType === 'MatrixOutput')
  const props = (output?.data.properties ?? {}) as Record<string, unknown>
  const stale = { ok: false as const, reason: 'That output or its pins have already changed since this was reported.' }
  if (!output || !offeredDataLaneCounts(props).includes(dataLanes) || lanePins.length !== dataLanes - 1) return stale
  const claimed = new Set(collectPinUses(nodes.filter((node) => node.id !== nodeId)).map((use) => use.pin))
  claimed.add(Number(props.dataPin))
  if (lanePins.some((pin) => claimed.has(pin)) || new Set(lanePins).size !== lanePins.length) return stale
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => node.id === nodeId
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, dataLanes, lanePins: [...lanePins] } } }
    : node)))
  return { ok: true, dataLanes, lanePins }
}

/**
 * Set the Board's LED driver: the parallel-driver fix and the conflict cards'
 * way back to FastLED's own. Only to a driver the selected board offers (or
 * `auto`), on the root graph's Board, in one undo step; says so and changes
 * nothing when the Board already has it or no longer offers it.
 */
export function setBoardLedDriver(ledDriver: LedDriverChoice, boardId?: string): { ok: true; ledDriver: LedDriverChoice } | { ok: false; reason: string } {
  const board = repairBoardScope(boardId).nodes.find((node) => node.data.nodeType === 'Board')
  if (!board) return { ok: false, reason: 'There is no Board to choose an LED driver on.' }
  const props = board.data.properties as Record<string, unknown>
  const offered = ledDriver === LED_DRIVER_AUTO || ledDriverOptionsForBoard(props).some((driver) => driver.bus === ledDriver)
  if (!offered || (props.ledDriver ?? LED_DRIVER_AUTO) === ledDriver) {
    return { ok: false, reason: 'The LED driver has already changed since this was reported.' }
  }
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => node.id === board.id
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, ledDriver } } }
    : node)))
  return { ok: true, ledDriver }
}

/** Move every active I2C part onto the board bus in one root-scoped undo step. */
export function moveI2cPartsToBoardPins(boardId?: string): { ok: true; pins: Record<string, number> } | { ok: false; reason: string } {
  const { nodes, fqbn } = repairBoardScope(boardId)
  const uses = i2cPinUses(nodes, fqbn)
  const assigned = assignBoardI2cPins(selectedPhysicalBoardProfile(nodes), fqbn, nodes, true)
  if (!assigned.ok) return assigned
  const changedIds = new Set(uses.filter((use) => use.pin !== assigned.pins[use.propertyKey]).map((use) => use.nodeId))
  if (changedIds.size === 0) return { ok: false, reason: 'Those I2C pins already match the board settings.' }
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((node) => changedIds.has(node.id)
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, ...assigned.pins } } }
    : node)))
  return assigned
}

/**
 * Move one part's pin to a free pin the chosen board supports.
 *
 * The repair behind Graph Health's "Move to a free pin". It asks the same
 * `assignPartPins` a newly added part does, so the pin it picks follows the
 * board's own safe list and skips every pin already in use, and it keeps the
 * capability the role needs — an analog input stays on an ADC pin. Hardware
 * lives in the root graph, so it writes there even while a group is open,
 * and it is one undo step. When there is no suitable pin it changes nothing
 * and says why in the board's own words.
 */
export function movePartPinToFree(
  nodeId: string,
  propertyKey: string,
): { ok: true; pin: number } | { ok: false; reason: string } {
  const { nodes, fqbn } = repairPartScope(nodeId)
  const node = nodes.find((entry) => entry.id === nodeId)
  if (!node || typeof (node.data.properties as Record<string, unknown>)[propertyKey] !== 'number') {
    return { ok: false, reason: 'That pin has already changed since this was reported.' }
  }
  const requirement = gpioRequirementForProperty(node.data.nodeType, propertyKey, node.data.properties)
  const capability = requirement?.pullup ? 'pullup' : requirement?.capability
  const assigned = assignPartPins(
    selectedPhysicalBoardProfile(nodes),
    fqbn,
    nodes,
    [{ key: propertyKey, ...(capability ? { capability } : {}) }],
    { wifiRadio: wifiRadioUsedIn(nodes) },
  )
  if (!assigned.ok) return assigned
  const pin = assigned.pins[propertyKey]
  useGraphStore.setState((s) => withRootNodes(s, rootGraphNodes(s).map((entry) => entry.id === nodeId
    ? { ...entry, data: { ...entry.data, properties: { ...entry.data.properties, [propertyKey]: pin } } }
    : entry)))
  return { ok: true, pin }
}

/**
 * Move a Controls wire from an LED output onto a player engine's Controls.
 *
 * On a Music Player or Performance Generator build the engine owns the lamp,
 * so it is the one place those commands are read. The wire keeps its source —
 * the same Touch node or Player Controls — and only its destination changes, in
 * one undoable step. Refuses, changing nothing, when the wire has gone or the
 * engine's Controls input has since been taken.
 */
export function routeControlsToEngine(edgeId: string, engineId: string): boolean {
  const state = useGraphStore.getState()
  const wire = state.edges.find((edge) => edge.id === edgeId)
  if (!wire || !state.nodes.some((node) => node.id === engineId)) return false
  if (state.edges.some((edge) => edge.target === engineId && edge.targetHandle === 'controls')) return false
  useGraphStore.setState((s) => ({
    edges: s.edges.map((edge) => edge.id === edgeId
      ? { ...edge, id: `${edge.source}-${edge.sourceHandle}-${engineId}-controls`, target: engineId, targetHandle: 'controls' }
      : edge),
  }))
  return true
}

/**
 * Remove a Touch node's Controls wire when its panel's screen design has no
 * template-placed controls left to carry on it — the repair for the error that
 * says so. Refuses, changing nothing, when the wire has gone or the design has
 * since gained a control that would travel on it. One undo puts it back.
 */
export function disconnectTouchControls(touchId: string): boolean {
  const state = useGraphStore.getState()
  const touch = state.nodes.find((node) => node.id === touchId && node.data.nodeType === 'TouchInput')
  if (!touch) return false
  const wires = state.edges.filter((edge) => edge.source === touchId && edge.sourceHandle === 'controls')
  if (wires.length === 0) return false
  const panel = state.nodes.find((node) => node.id === String(touch.data.properties.panelId ?? ''))
  const document = panel ? state.displayDocuments[String(panel.data.properties.displayId ?? '')] : undefined
  if (panel && document && designControlBundle(panel, document, state.nodes, state.edges).length > 0) return false
  const gone = new Set(wires.map((edge) => edge.id))
  useGraphStore.setState((s) => ({ edges: s.edges.filter((edge) => !gone.has(edge.id)) }))
  return true
}

/**
 * Wire a just-placed node to the partners only it could mean (see
 * `dropConnections`), returning how many wires it drew. Looks in whichever
 * graph the node landed in, since a hardware source dropped inside a pattern
 * group lands on the root bench.
 */
export function autoConnectPlacedNode(nodeId: string): number {
  const state = useGraphStore.getState()
  const inActive = state.nodes.some((node) => node.id === nodeId)
  const connections = inActive
    ? dropConnections(nodeId, state.nodes, state.edges)
    : dropConnections(nodeId, rootGraphNodes(state), rootGraphEdges(state))
  for (const connection of connections) {
    if (inActive) useGraphStore.getState().onConnect(connection)
    else useGraphStore.getState().connectRoot(connection)
  }
  return connections.length
}

/** Wire a show engine's Show output into an LED output — the repair for a
 *  show with nowhere to go, when there is only one output it could mean. */
export function connectShowOutput(engineId: string, outputId: string): boolean {
  const state = useGraphStore.getState()
  const nodes = rootGraphNodes(state)
  if (!nodes.some((node) => node.id === engineId) || !nodes.some((node) => node.id === outputId)) return false
  state.onConnect({ source: engineId, sourceHandle: 'frame', target: outputId, targetHandle: 'frame' })
  return useGraphStore.getState().edges.some((edge) =>
    edge.source === engineId && edge.target === outputId && edge.targetHandle === 'frame')
}

/** Wire an Audio node into a node's empty Audio input, in the open graph —
 *  the repair for a Stereo VU Meter left unwired beside an Audio node. */
export function connectAudioInput(audioId: string, targetId: string): boolean {
  const state = useGraphStore.getState()
  const has = (id: string) => state.nodes.some((node) => node.id === id)
  const taken = state.edges.some((edge) => edge.target === targetId && edge.targetHandle === 'audio')
  if (!has(audioId) || !has(targetId) || taken) return false
  state.onConnect({ source: audioId, sourceHandle: 'audio', target: targetId, targetHandle: 'audio' })
  return useGraphStore.getState().edges.some((edge) =>
    edge.source === audioId && edge.target === targetId && edge.targetHandle === 'audio')
}

/** The three show players a Pattern Collection can feed. */
export type CollectionPlayerType = 'PatternSlideshow' | 'PatternMaster' | 'PerformanceGenerator'

/**
 * Give a Pattern Collection something to play it: a new player placed to its
 * right, wired to its Patterns output, and the player's Frame wired on into
 * the LED output when exactly one is waiting for a frame. The three steps a
 * show used to take by hand (find the player under "show", wire it twice)
 * are one step, so one undo takes it back. Returns the player's id.
 */
export function playCollectionWith(collectionId: string, playerType: CollectionPlayerType): string | null {
  const state = useGraphStore.getState()
  const collection = state.nodes.find((node) => node.id === collectionId && node.data.nodeType === 'PatternCollection')
  const definition = LIBRARY_DEF.get(playerType)
  if (!collection || !definition) return null
  const playerId = uniqueId(`${playerType}-${Date.now()}`, new Set(state.nodes.map((node) => node.id)))
  state.addNode({
    id: playerId,
    type: 'studioNode',
    position: { x: collection.position.x + 360, y: collection.position.y },
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties: { ...libraryDefaults(playerType) },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as StudioNode)
  useGraphStore.getState().onConnect({ source: collectionId, sourceHandle: 'patternset', target: playerId, targetHandle: 'patternset' })
  // The Frame output, and whatever else only this player could mean (an
  // Audio node for a Music Player): the same wiring a drop would draw.
  autoConnectPlacedNode(playerId)
  return playerId
}

/**
 * Give a Music Player a Pattern Collection: the one already on the canvas
 * with nothing to feed, or a new one placed beside the player. Either way it
 * is wired in the same step, so one undo takes it back.
 */
export function addPatternCollectionTo(playerId: string): 'connected' | 'added' | null {
  const state = useGraphStore.getState()
  const player = state.nodes.find((node) => node.id === playerId)
  if (!player) return null
  const idle = state.nodes.find((node) => node.data.nodeType === 'PatternCollection'
    && !state.edges.some((edge) => edge.source === node.id && edge.sourceHandle === 'patternset'))
  let sourceId = idle?.id
  if (!sourceId) {
    const definition = LIBRARY_DEF.get('PatternCollection')
    if (!definition) return null
    sourceId = uniqueId(`PatternCollection-${Date.now()}`, new Set(state.nodes.map((node) => node.id)))
    state.addNode({
      id: sourceId,
      type: 'studioNode',
      position: { x: player.position.x - 360, y: player.position.y },
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        properties: { ...libraryDefaults('PatternCollection') },
        inputs: definition.inputs,
        outputs: definition.outputs,
      },
    } as StudioNode)
  }
  useGraphStore.getState().onConnect({ source: sourceId, sourceHandle: 'patternset', target: playerId, targetHandle: 'patternset' })
  return idle ? 'connected' : 'added'
}

/**
 * Give hardware audio its way into the graph: an Audio node listening for
 * `kind`, unless the scene already has one. Audio is a scene-level source, so
 * it lands in the root graph even while a pattern group is open. Returns the
 * new node's id, or null when one was already there.
 */
export function ensureRootAudioNode(kind: AudioCapabilityKind = 'microphone'): string | null {
  const definition = LIBRARY_DEF.get('Audio')
  if (!definition) return null
  let addedId: string | null = null
  useGraphStore.setState((s) => {
    const nodes = rootGraphNodes(s)
    if (!canAddNodeType(nodes, 'Audio')) return s
    // Left of whatever the root graph already shows, so it does not land on top of it.
    const visible = nodes.filter((node) => !node.hidden)
    const position = visible.length
      ? {
          x: Math.min(...visible.map((node) => node.position.x)) - 320,
          y: Math.min(...visible.map((node) => node.position.y)),
        }
      : { x: 0, y: 0 }
    addedId = uniqueId(`Audio-${Date.now()}`, new Set(nodes.map((node) => node.id)))
    const audio = {
      id: addedId,
      type: 'studioNode',
      position,
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        properties: { ...libraryDefaults('Audio'), sourceId: audioCapabilityIntent(kind) },
        inputs: definition.inputs,
        outputs: definition.outputs,
      },
    } as StudioNode
    return withRootNodes(s, [...nodes, audio])
  })
  return addedId
}

/**
 * Give a DS3231 on the bench its way into the graph: a Clock reading
 * `timeSource`, unless the root graph already has a Clock (whose source is
 * the user's to choose). The Audio node's rule for a microphone, said of the
 * time of day. Returns the new node's id, or null when one was already there.
 */
export function ensureRootClockNode(timeSource: RtcTimeSource = 'DS3231'): string | null {
  return ensureRootReaderNode('RTCInput', { timeSource })
}

/**
 * Give a provider part on the bench its way into the graph: a library node of
 * `nodeType` with `properties` choosing that part as its source (a Clock set
 * to DS3231, a DMX node set to DMX512, a MIDI node set to DIN), unless the
 * root graph already has a node of that type, whose source is the user's to
 * choose. Returns the new node's id, or null when one was already there.
 */
export function ensureRootReaderNode(
  nodeType: 'RTCInput' | 'DMXInput' | 'MidiInput',
  properties: Record<string, unknown>,
): string | null {
  const definition = LIBRARY_DEF.get(nodeType)
  if (!definition) return null
  let addedId: string | null = null
  useGraphStore.setState((s) => {
    const nodes = rootGraphNodes(s)
    if (nodes.some((node) => node.data.nodeType === nodeType)) return s
    // Left of whatever the root graph already shows, so it does not land on top of it.
    const visible = nodes.filter((node) => !node.hidden)
    const position = visible.length
      ? {
          x: Math.min(...visible.map((node) => node.position.x)) - 320,
          y: Math.min(...visible.map((node) => node.position.y)),
        }
      : { x: 0, y: 0 }
    addedId = uniqueId(`${nodeType}-${Date.now()}`, new Set(nodes.map((node) => node.id)))
    const reader = {
      id: addedId,
      type: 'studioNode',
      position,
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        properties: { ...libraryDefaults(nodeType), ...properties },
        inputs: definition.inputs,
        outputs: definition.outputs,
      },
    } as StudioNode
    return withRootNodes(s, [...nodes, reader])
  })
  return addedId
}

function withRootNodes(s: GraphScope, nodes: StudioNode[]): Partial<GraphState> {
  return withRootContent(s, { nodes })
}

/**
 * Undo covers these edits: `graphData` is part of the tracked history slice
 * (see `HistorySlice`), so a hardware change made from inside a group takes
 * its turn in the same stack as the group's own edits, in the order the user
 * made them. Leaving the group and coming back retires those steps — see
 * `restoreStashedHistory` for why.
 */
function withRootContent(
  s: GraphScope,
  content: { nodes?: StudioNode[]; edges?: StudioEdge[] },
): Partial<GraphState> {
  if (s.activeGraphId === ROOT_GRAPH_ID) return content
  const root = s.graphData[ROOT_GRAPH_ID] ?? { nodes: [], edges: [] }
  return { graphData: { ...s.graphData, [ROOT_GRAPH_ID]: { ...root, ...content } } }
}

/**
 * Every node a performance-deck pin can name: the open graph and, from inside
 * a group, the root graph beneath it. A pin records a node id, and that node
 * lives in exactly one of the two, so a scene recall or a panic made inside a
 * group still reaches the Board it means to dim.
 */
function deckNodes(s: GraphScope): StudioNode[] {
  const root = rootGraphNodes(s)
  return root === s.nodes ? s.nodes : [...s.nodes, ...root]
}

/** The current value of every deck pin, read from whichever graph holds
 *  the pinned node, so a scene saved from inside a group keeps its root pins. */
function pinnedValues(s: GraphScope & Pick<GraphState, 'performanceDeck'>): Record<string, unknown> {
  const nodes = deckNodes(s)
  const values: Record<string, unknown> = {}
  for (const pin of s.performanceDeck.pins) {
    const node = nodes.find((n) => n.id === pin.nodeId)
    if (node) values[pin.id] = node.data.properties[pin.propertyKey]
  }
  return values
}

/** Map `edit` over both node sets `deckNodes` reads, writing each back to
 *  the graph it came from. */
function editDeckNodes(s: GraphScope, edit: (nodes: StudioNode[]) => StudioNode[]): Partial<GraphState> {
  const root = rootGraphNodes(s)
  if (root === s.nodes) return { nodes: edit(s.nodes) }
  return { nodes: edit(s.nodes), ...withRootNodes(s, edit(root)) }
}

/**
 * Apply a property edit to `id` wherever it lives: the active graph normally,
 * the root graph when the id belongs to hardware the user is editing from
 * inside a group.
 */
function editNodeIn(
  s: GraphScope,
  id: string,
  edit: (properties: Record<string, unknown>) => Record<string, unknown>,
): Partial<GraphState> {
  const apply = (nodes: StudioNode[]) => nodes.map((n) => {
    if (n.id !== id) return n
    const properties = edit(n.data.properties)
    return {
      ...n,
      data: {
        ...n.data,
        properties,
        ...(n.data.nodeType === 'ButtonBank' ? { outputs: buttonBankOutputs(properties.buttons) } : {}),
        ...(n.data.nodeType === WEB_REMOTE_NODE_TYPE ? { outputs: webRemoteOutputs(properties.controls) } : {}),
      },
    }
  })
  if (s.nodes.some((n) => n.id === id)) return { nodes: apply(s.nodes) }
  const root = rootGraphNodes(s)
  if (root === s.nodes || !root.some((n) => n.id === id)) return { nodes: s.nodes }
  return withRootNodes(s, apply(root))
}

function editNodePropertyAndSyncVu(
  s: GraphState,
  id: string,
  updates: Record<string, unknown>,
  ledCountWasEdited: boolean,
): Partial<GraphState> {
  const root = rootGraphNodes(s)
  const target = s.nodes.find((node) => node.id === id) ?? root.find((node) => node.id === id)
  const edited = editNodeIn(s, id, (current) => {
    const properties = { ...current }
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) delete properties[key]
      else properties[key] = value
    }
    if (target?.data.nodeType === 'StereoVuMeter' && ledCountWasEdited) {
      properties[VU_LED_COUNT_CUSTOM_KEY] = true
    }
    // A data rate belongs to its chipset: one the new chipset does not offer,
    // or the old chipset's default, returns to the new chipset's default.
    if (target?.data.nodeType === 'MatrixOutput' && Object.prototype.hasOwnProperty.call(updates, 'chipset')
      && !Object.prototype.hasOwnProperty.call(updates, 'dataRateMhz') && current.dataRateMhz !== undefined) {
      properties.dataRateMhz = dataRateAfterChipsetChange(
        String(current.chipset ?? 'WS2812B'), String(properties.chipset ?? 'WS2812B'), current.dataRateMhz)
    }
    // A part ships strapped to its own address; one carried over from the last part can read the wrong chip.
    if (target && Object.prototype.hasOwnProperty.call(updates, 'partId')
      && !Object.prototype.hasOwnProperty.call(updates, 'i2cAddress') && current.partId !== properties.partId) {
      const address = i2cAddressAfterPartChange(target.data.nodeType, current.partId, properties.partId, current.i2cAddress)
      if (address !== undefined) properties.i2cAddress = address
    }
    // A touch threshold is in the chip's own counts, so a new touch part brings its own.
    if (target?.data.nodeType === 'TouchPadInput' && Object.prototype.hasOwnProperty.call(updates, 'partId')
      && current.partId !== properties.partId) {
      for (const [key, value] of Object.entries(touchPadPartThresholds(properties.partId))) {
        if (!Object.prototype.hasOwnProperty.call(updates, key)) properties[key] = value
      }
    }
    // The first strip decides the Power Switch's load type: a colour strip is an RGB strip load.
    if (target?.data.nodeType === 'PowerSwitchOutput' && Object.prototype.hasOwnProperty.call(updates, PWM_STRIPS_PROPERTY)) {
      const loadType = pwmLoadType(pwmStripSettings(properties))
      if (loadType) properties.loadType = loadType
    }
    if (target?.data.nodeType === 'Math' && Object.prototype.hasOwnProperty.call(updates, 'mathOp')) {
      return retargetMathOperands(current, properties)
    }
    // A named LED product stamps its facts and keeps them (state/output/ledProduct.ts).
    if (target?.data.nodeType === 'MatrixOutput') return applyLedProductEdit(properties, updates)
    return properties
  })
  const editedRoot = s.activeGraphId === ROOT_GRAPH_ID
    ? (edited.nodes ?? s.nodes)
    : (edited.graphData?.[ROOT_GRAPH_ID]?.nodes ?? root)
  const syncedRoot = syncAutomaticStereoVuLedCounts(editedRoot)
  const displayDocuments = target?.data.nodeType === 'TransportDisplay'
    && (Object.prototype.hasOwnProperty.call(updates, 'partId')
      || Object.prototype.hasOwnProperty.call(updates, 'tftRotation'))
    ? displayDocumentsForMountedPanel(syncedRoot, s.displayDocuments, target.id)
    : s.displayDocuments
  const resized = displayDocuments === s.displayDocuments ? {} : { displayDocuments }
  const next = editedWithRoot(s, edited, root, syncedRoot, resized)
  return target?.data.nodeType === 'TransportDisplay' ? withDisplaysResynced(s, next) : next
}

function editedWithRoot(
  s: GraphScope,
  edited: Partial<GraphState>,
  root: StudioNode[],
  syncedRoot: StudioNode[],
  resized: Partial<GraphState>,
): Partial<GraphState> {
  if (s.activeGraphId === ROOT_GRAPH_ID) return { ...edited, nodes: syncedRoot, ...resized }
  if (!edited.graphData && syncedRoot === root) return edited
  const graphData = edited.graphData ?? s.graphData
  const rootContent = graphData[ROOT_GRAPH_ID] ?? { nodes: root, edges: [] }
  return {
    ...edited,
    ...resized,
    graphData: {
      ...graphData,
      [ROOT_GRAPH_ID]: { ...rootContent, nodes: syncedRoot },
    },
  }
}

/**
 * Assemble the group registry the evaluator needs: every non-root graph keyed
 * by id. The active graph lives in `nodes`/`edges`, the rest in `graphData`.
 */
export function getGroupRegistry(s = useGraphStore.getState()): GroupRegistry {
  const reg: GroupRegistry = {}
  for (const [id, data] of Object.entries(s.graphData)) {
    if (id !== ROOT_GRAPH_ID) reg[id] = { nodes: data.nodes, edges: data.edges }
  }
  if (s.activeGraphId !== ROOT_GRAPH_ID) {
    reg[s.activeGraphId] = { nodes: s.nodes, edges: s.edges }
  }
  return reg
}

/*
 * Reconcile the transient display runtime against the documents, wherever
 * they came from.
 *
 * Touch values deliberately outlive the designer — an author sets a control,
 * goes and fixes the graph behind it, and comes back to it still set — so no
 * editor lifecycle clears them any more. That leaves exactly one rule to
 * keep: a reading exists only for a widget that does. Hanging it off the
 * registry's own identity covers every way the set of widgets can change,
 * including the two that never call `setDisplayDocument` at all (undo/redo
 * rebases the registry directly, and loading a workspace replaces it), rather
 * than a cleanup call at each writer that the next writer would forget.
 */
let shownDesignKey = ''
useGraphStore.subscribe((state, previous) => {
  const root = rootGraphNodes(state)
  const key = root
    .filter((node) => node.data.nodeType === 'TransportDisplay')
    .map((node) => `${node.id}=${shownDesignId(node.data.properties)}`)
    .join(',')
  if (state.displayDocuments === previous.displayDocuments && key === shownDesignKey) return
  shownDesignKey = key
  const live: Record<string, string[]> = {}
  for (const [displayId, document] of Object.entries(state.displayDocuments)) {
    const widgetIds = document.widgets.map((widget) => widget.id)
    const showing = panelsShowingDocument(displayId, root)
    if (showing.length > 1) {
      for (const panel of showing) live[displayRuntimeId(panel.id, displayId, root)] = widgetIds
    } else {
      live[displayId] = widgetIds
    }
  }
  useDisplayRuntimeStore.getState().retainDisplayWidgets(live)
})
