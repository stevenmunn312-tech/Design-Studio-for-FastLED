import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { shownDesignId } from '../../state/displays/transportDisplay'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MiniMap,
  getViewportForBounds,
  useReactFlow,
  type NodeTypes,
  type EdgeTypes,
  type NodeMouseHandler,
  type OnNodeDrag,
  type IsValidConnection,
  type OnConnectEnd,
  type OnConnectStart,
  type OnDelete,
  type OnConnect,
  type Connection,
  type FinalConnectionState,
  type HandleType,
  type OnReconnect,
  type OnMove,
  type Viewport,
  type FitViewOptions,
  type Edge,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { MINIMAP_WIDTH, minimapFitsField } from './minimapFit'
import { useShallow } from 'zustand/react/shallow'
import { autoConnectPlacedNode, connectWireFirstControl, ROOT_GRAPH_ID, useGraphStore, webRemotePage } from '../../state/graphStore'
import { pageWireRefusal } from '../../state/displayNodeSync'
import { normalizeWebRemoteControls } from '../../state/peripherals/webRemote'
import { TOUCH_CONTROL_ADD_HANDLE } from '../../state/displays/displayRegistry'
import { touchControlDisplayId } from '../../state/player/wireFirstControls'
import type { StudioEdge, StudioNode as StudioGraphNode } from '../../state/graphStore'
import { findSignalRangeHints } from '../../utils/validateGraph'
import { useUiStore, visibleLiveTouchScreen } from '../../state/uiStore'
import { DEFAULT_PREVIEW_WIDTH, DEFAULT_SIDEBAR_WIDTH } from '../../state/layoutPresets'
import { usePatternLibrary, withRegisteredGroups } from '../../state/patterns/patternLibrary'
import { NODE_LIBRARY, CATEGORY_COLOR, nodeDisplayLabel, spliceTargetPorts, wireDropRefusal } from '../../state/nodeLibrary'
import { debugConnectionVerdict, type DebugPart } from '../../state/debug/debugProfiles'
import { exposableInputsFor, exposedNodeInputs } from '../../state/propertyInputs'
import { drawnOutputs } from '../../state/outputFolding'
import { drawnWebRemoteRows, webRemoteSocketPorts } from '../../state/peripherals/webRemoteRows'
import { resolveDefaultProperties } from '../../state/nodeDefaults'
import StudioNode from './StudioNode'
import GlowEdge from './GlowEdge'
import NodeContextMenu from './NodeContextMenu'
import CanvasContextMenu from './CanvasContextMenu'
import GroupControls from './GroupControls'
import { absorbIntoCollection } from './collectionAbsorb'
import { anchorPosition } from '../../utils/anchorNode'
import { signalPathFor } from '../../utils/signalPath'
import { openStarterProject } from '../../utils/startFlow'
import { useFirstProjectGuide } from '../../state/firstProjectGuideStore'
import { runTidy } from '../../utils/tidyGraph'
import { usePreviewStore } from '../../state/previewStore'
import { playNoodleConnectSfx, playNoodleDisconnectSfx } from '../../audio/interactionSfx'
import { isHardwareLibraryHiddenNodeType, isHardwareManagedSignalNodeType } from '../../build/hardware'
import { BUTTON_BANK_ADD_HANDLE } from '../../state/player/buttonBank'
import { outputSignalRange } from '../../nodes/shared/signalRange'
import { boardLinkWireLabels, NO_BOARD_LINK_LABELS } from './boardLinkWireLabels'
import { keepGraphFocus } from './canvasFocus'
import { isContextMenuKey } from './contextMenuPlacement'
import { createStableMapper, sameFields } from './stableItems'
import styles from './NodeGraphCanvas.module.css'
import { Icon } from '../icons/Icon'
import { hasOpenEscapeLayer } from '../../hooks/useEscapeLayer'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodeTypes: NodeTypes = { studioNode: StudioNode as any }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const edgeTypes: EdgeTypes = { glowEdge: GlowEdge as any }

/** A node's name as the canvas shows and announces it. */
function spokenNodeName(node: StudioGraphNode): string {
  const data = node.data as { label?: string; nodeType?: string; properties?: Record<string, unknown> }
  return nodeDisplayLabel(data.nodeType ?? '', data.properties ?? {}, data.label ?? data.nodeType ?? 'Untitled')
}

const minimapNodeColor = (n: Node) =>
  CATEGORY_COLOR[(n.data as { category?: string }).category ?? ''] ?? '#444'

type AccessiblePort = { id: string; label: string; dataType: string }

// Persist the canvas pan/zoom so a reload restores the same view instead of
// re-fitting to the nodes (which reads as the view "jumping").
const VIEWPORT_KEY = 'design-studio-for-fastled-viewport'
function loadViewport(): Viewport | null {
  try { const v = localStorage.getItem(VIEWPORT_KEY); return v ? (JSON.parse(v) as Viewport) : null } catch { return null }
}
function saveViewport(vp: Viewport) {
  try { localStorage.setItem(VIEWPORT_KEY, JSON.stringify(vp)) } catch { /* ignore */ }
}

const SNAP_GRID: [number, number] = [20, 20]
const EMPTY_HANDLES: ReadonlySet<string> = new Set()

/** One end of a noodle being drawn: a socket on a node. */
interface DroppedEnd { nodeId: string; id?: string | null; type: HandleType }

// How close (in flow units) a dropped node must land to a noodle to splice into
// it, and fallback node dimensions when a node hasn't been measured yet.
const SPLICE_DIST = 48
const FALLBACK_W = 240
const FALLBACK_H = 70
const FIT_VIEW_GUTTER = 32
/** The guide strip's own `bottom` offset in FirstProjectGuide.module.css, plus a little air. */
const GUIDE_STRIP_MARGIN = 16
const MIN_ZOOM = 0.2
const MAX_ZOOM = 2

const fitViewEase = (t: number) => 1 - Math.pow(1 - t, 3)

type Pt = { x: number; y: number }

// Shortest distance from point p to the segment a→b (used to find the noodle a
// node was dropped onto).
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  const cx = a.x + t * dx
  const cy = a.y + t * dy
  return Math.hypot(p.x - cx, p.y - cy)
}

function hoveredSpliceEdge(eventTarget: EventTarget | null): string | undefined {
  if (!(eventTarget instanceof Element)) return undefined
  return eventTarget.closest('[data-splice-edge-id]')?.getAttribute('data-splice-edge-id') ?? undefined
}

function hoveredSpliceEdgeAt(x: number, y: number): string | undefined {
  for (const element of document.elementsFromPoint(x, y)) {
    const edgeId = element.closest('[data-splice-edge-id]')?.getAttribute('data-splice-edge-id')
    if (edgeId) return edgeId
  }
  return undefined
}

/**
 * The property row under the pointer, if any.
 *
 * A property input's socket is hidden until it is exposed, so there is often
 * nothing for React Flow to end a connection on — but the row is right there
 * on screen and is what the user is aiming at. StudioNode tags each row with
 * the node, the port and the port's type for exactly this.
 */
function propertyInputUnder(
  x: number, y: number,
): { nodeId: string; portId: string; dataType: string } | undefined {
  for (const element of document.elementsFromPoint(x, y)) {
    const row = element.closest('[data-property-input]')
    const value = row?.getAttribute('data-property-input')
    if (!value) continue
    const [nodeId, portId] = value.split('|')
    if (!nodeId || !portId) continue
    return { nodeId, portId, dataType: row?.getAttribute('data-property-type') ?? '' }
  }
  return undefined
}

function hoveredNodeId(eventTarget: EventTarget | null): string | undefined {
  if (!(eventTarget instanceof Element)) return undefined
  return eventTarget.closest('.react-flow__node')?.getAttribute('data-id') ?? undefined
}

/**
 * Whether this drop is asking for its control to be placed straight away.
 *
 * Ctrl or Cmd, because Ctrl-click is the secondary click on macOS and the
 * canvas's other shortcuts already accept either. A touch drag carries both
 * as `false`, which is the right answer rather than a case to guard: a finger
 * cannot hold a modifier, so a touch gesture keeps the unplaced default.
 */
/**
 * Whether a node event came from a portal its body opened (a lane editor, a
 * remote's editor). React bubbles portal events through the component tree,
 * so a right-click in such a dialog reaches the node's handlers although the
 * dialog is not inside the node on screen.
 */
function fromNodePortal(event: React.MouseEvent): boolean {
  return event.target instanceof Element && !event.currentTarget.contains(event.target)
}

function placementModifier(event: MouseEvent | TouchEvent): boolean {
  return event.ctrlKey || event.metaKey
}

/**
 * Whether a modifier held on this drag would have anywhere to place.
 *
 * True only when the noodle's own Touch node draws on the very screen the
 * live touch overlay is showing — the same gate `connectTouchControl`
 * applies, asked early so the row hint can offer the shortcut rather than
 * advertise one that would quietly do nothing. A screen that is open but not
 * on screen, and another panel's glass, both answer false.
 */
function isTouchControlPlaceable(nodes: readonly StudioGraphNode[], sourceNodeId: string): boolean {
  const visible = visibleLiveTouchScreen(useUiStore.getState())
  if (!visible) return false
  return touchControlDisplayId(nodes.find((node) => node.id === sourceNodeId), nodes) === visible
}

/** What a wired control did, said once for both drop paths. */
function touchControlAddedStatus(
  outcome: { spec: { label: string }; placed: boolean; remote?: boolean },
): string {
  if (outcome.remote) return `${outcome.spec.label} control added to the Web Remote's phone page`
  return outcome.placed
    ? `${outcome.spec.label} control placed on the screen — drag it in Edit design`
    : `${outcome.spec.label} control added — place it in the screen designer`
}

function NodeGraphCanvasInner() {
  // Selector + shallow compare rather than a bare `useGraphStore()`: this is
  // the heaviest component in the app, and an unselectored subscription
  // re-renders it on every unrelated store write (clipboard, trust flag,
  // performance-deck edits, …) on top of the node/edge churn it genuinely
  // needs.
  const { nodes: allNodes, edges: allEdges, selectedNodeId, onNodesChange, onEdgesChange, onConnect, selectNode, addNode, insertNodeOnEdge, spliceNodeOnEdge, spreadNodes, instantiatePattern, addPatternToCollection, enterGraph, activeGraphId, removeEdge, reconnectNoodle, setNodeInputExposed } =
    useGraphStore(useShallow((s) => ({
      nodes: s.nodes,
      edges: s.edges,
      selectedNodeId: s.selectedNodeId,
      onNodesChange: s.onNodesChange,
      onEdgesChange: s.onEdgesChange,
      onConnect: s.onConnect,
      selectNode: s.selectNode,
      addNode: s.addNode,
      insertNodeOnEdge: s.insertNodeOnEdge,
      spliceNodeOnEdge: s.spliceNodeOnEdge,
      spreadNodes: s.spreadNodes,
      instantiatePattern: s.instantiatePattern,
      addPatternToCollection: s.addPatternToCollection,
      enterGraph: s.enterGraph,
      activeGraphId: s.activeGraphId,
      removeEdge: s.removeEdge,
      setNodeInputExposed: s.setNodeInputExposed,
      reconnectNoodle: s.reconnectNoodle,
    })))
  const nodes = useMemo(
    () => allNodes.filter((node) => {
      const nodeType = String((node.data as { nodeType?: string }).nodeType ?? '')
      // Audio is the graph-facing capability. Its concrete microphone and
      // line-input providers stay in root hardware for wiring and codegen.
      return !isHardwareLibraryHiddenNodeType(nodeType)
        || !['Board', 'MicInput', 'LineInput'].includes(nodeType)
    }),
    [allNodes],
  )
  const visibleNodeIds = useMemo(() => new Set(nodes.map((node) => node.id)), [nodes])
  const edges = useMemo(
    () => allEdges.filter((edge) => visibleNodeIds.has(edge.source ?? '') && visibleNodeIds.has(edge.target ?? '')),
    [allEdges, visibleNodeIds],
  )
  // Restore the saved pan/zoom on mount; fit the view only when there's none
  // (first run). Read once so it isn't re-applied on every render.
  const initialViewport = useMemo(() => loadViewport(), [])
  // Tracks whether a dragged noodle end landed on a valid port; if not (dropped
  // on empty space) we treat it as an unplug and delete the edge.
  const reconnectLanded = useRef(true)
  // React Flow also emits connect lifecycle events while an existing noodle is
  // being reconnected. Keep those gestures out of the output drag-to-create
  // path, otherwise unplugging an input can open the add-node picker.
  const reconnecting = useRef(false)
  // Grabbing the input dot itself is easier than hitting React Flow's tiny
  // reconnect anchor. Track that direct-detach gesture so the old edge can be
  // removed up front and the trailing connect-end can report an unplug.
  const detaching = useRef<{ edgeId: string } | null>(null)
  // Origin of an in-progress connection dragged from an output port; used to
  // offer a type-filtered "add node" picker when the noodle is dropped on
  // empty space, then auto-wire the new node to this output.
  const connectFrom = useRef<{ nodeId: string; handleId: string; dataType: string } | null>(null)
  // Timestamp of the last drag-to-create picker open, so the trailing pane
  // click that React Flow emits right after the drop doesn't close it.
  const menuOpenedAt = useRef(0)
  const { screenToFlowPosition, flowToScreenPosition, getNode, getInternalNode, getNodesBounds, setCenter, setViewport, getZoom, fitView } = useReactFlow()
  // Likewise selector-scoped: `uiStore` carries the once-per-second FPS and
  // memory telemetry the preview loop publishes, so a bare `useUiStore()` here
  // re-rendered the canvas every second for readings it never displays.
  const {
    setStatus,
    setSparkPort,
    setConnectionDrag,
    setViewCenter,
    draggingNodeType,
    setDraggingNodeType,
    sidebarOpen,
    sidebarWidth,
    previewPanelOpen,
    previewWidth,
    reducedMotion,
    fitViewRequest,
    uiEffectsEnabled,
    openTemplates,
    locatedEdgeIds,
    clearLocatedEdges,
  } = useUiStore(useShallow((s) => ({
    setStatus: s.setStatus,
    setSparkPort: s.setSparkPort,
    setConnectionDrag: s.setConnectionDrag,
    setViewCenter: s.setViewCenter,
    draggingNodeType: s.draggingNodeType,
    setDraggingNodeType: s.setDraggingNodeType,
    sidebarOpen: s.sidebarOpen,
    sidebarWidth: s.sidebarWidth,
    previewPanelOpen: s.previewPanelOpen,
    previewWidth: s.previewWidth,
    reducedMotion: s.reducedMotion,
    fitViewRequest: s.fitViewRequest,
    uiEffectsEnabled: s.uiEffectsEnabled,
    openTemplates: s.openTemplates,
    locatedEdgeIds: s.locatedEdgeIds,
    clearLocatedEdges: s.clearLocatedEdges,
  })))
  const wrapperRef = useRef<HTMLDivElement>(null)
  const cursorWake = useRef<HTMLDivElement>(null)
  const focusDot = useRef<HTMLSpanElement | null>(null)
  const fieldColor = useRef('')
  const cursorPoint = useRef({ x: 0, y: 0 })
  const cursorFrame = useRef(0)
  const leftInset = sidebarOpen ? sidebarWidth ?? DEFAULT_SIDEBAR_WIDTH : 0
  const rightInset = previewPanelOpen ? previewWidth ?? DEFAULT_PREVIEW_WIDTH : 0
  const [canvasWidth, setCanvasWidth] = useState<number | null>(null)
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setCanvasWidth(Math.round(entry.contentRect.width)))
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [])
  const showMinimap = minimapFitsField(canvasWidth, leftInset, rightInset)
  // The first-project guide's strip floats over the foot of the canvas, so a
  // fit frames the nodes above it rather than under it.
  const guideStripHeight = useFirstProjectGuide((s) => s.stripHeight)
  const guideVisible = useFirstProjectGuide((s) => s.visible)
  const bottomInset = guideStripHeight > 0 ? guideStripHeight + GUIDE_STRIP_MARGIN : 0
  const fitViewOptions = useMemo<FitViewOptions>(() => ({
    padding: {
      top: `${FIT_VIEW_GUTTER}px`,
      right: `${rightInset + FIT_VIEW_GUTTER}px`,
      bottom: `${bottomInset + FIT_VIEW_GUTTER}px`,
      left: `${leftInset + FIT_VIEW_GUTTER}px`,
    },
    duration: reducedMotion ? 0 : 260,
    ease: fitViewEase,
  }), [bottomInset, leftInset, reducedMotion, rightInset])
  const fitFrame = useCallback((nodeIds?: string[]) => {
    const wrapper = wrapperRef.current
    const targetNodes = nodeIds
      ? nodes.filter((node) => nodeIds.includes(node.id) && !node.hidden)
      : nodes.filter((node) => !node.hidden)

    if (!wrapper || targetNodes.length === 0) return Promise.resolve(false)

    const rect = wrapper.getBoundingClientRect()
    const usableWidth = rect.width - leftInset - rightInset
    const usableHeight = rect.height - bottomInset
    if (usableWidth <= 0 || usableHeight <= 0) {
      return fitView({
        ...fitViewOptions,
        nodes: nodeIds?.map((id) => ({ id })),
      })
    }

    const viewport = getViewportForBounds(
      getNodesBounds(targetNodes),
      usableWidth,
      usableHeight,
      MIN_ZOOM,
      MAX_ZOOM,
      `${FIT_VIEW_GUTTER}px`,
    )

    return setViewport(
      { ...viewport, x: viewport.x + leftInset },
      { duration: reducedMotion ? 0 : 260, ease: fitViewEase },
    )
  }, [bottomInset, fitView, fitViewOptions, getNodesBounds, leftInset, nodes, reducedMotion, rightInset, setViewport])
  const [spliceCue, setSpliceCue] = useState<{
    edgeId: string
    x: number
    y: number
    label: string
    color: string
  } | null>(null)
  // Hovering a dragged Pattern Library card over a PatternCollection node —
  // dropping there absorbs the pattern directly instead of spawning a Group.
  const [collectionDropCue, setCollectionDropCue] = useState<{ nodeId: string; x: number; y: number } | null>(null)
  const [canvasDragNodeId, setCanvasDragNodeId] = useState<string | null>(null)
  const [connectionPulse, setConnectionPulse] = useState<{
    source: string
    target: string
    sourceHandle: string | null
    targetHandle: string | null
    key: number
  } | null>(null)
  const [connectionRipple, setConnectionRipple] = useState<{
    key: number
    sourceX: number
    sourceY: number
    x: number
    y: number
    color: string
  } | null>(null)
  const pulseTimer = useRef<number | undefined>(undefined)
  const rippleTimer = useRef<number | undefined>(undefined)
  const sparkDelayTimer = useRef<number | undefined>(undefined)
  const sparkClearTimer = useRef<number | undefined>(undefined)
  const selectedNodeLabel = useMemo(() => {
    if (!selectedNodeId) return null
    const node = nodes.find((entry) => entry.id === selectedNodeId)
    // The name the canvas and its accessible labels use, so "Tracing" names the
    // node the way the node names itself (LED String, not its library label).
    return node ? spokenNodeName(node) : null
  }, [nodes, selectedNodeId])
  const hasTerminalFrame = useMemo(() => {
    const terminalIds = new Set(nodes
      .filter((node) => ['MatrixOutput', 'GroupOutput'].includes(String((node.data as { nodeType?: string }).nodeType)))
      .map((node) => node.id))
    return edges.some((edge) => terminalIds.has(edge.target) && edge.targetHandle === 'frame')
  }, [edges, nodes])
  const hasAudioGraph = useMemo(() => nodes.some((node) => {
    const data = node.data as { category?: string; nodeType?: string }
    return data.category === 'audio' || data.nodeType === 'Audio'
  }), [nodes])
  const hasShowGraph = useMemo(() => nodes.some((node) => (node.data as { category?: string }).category === 'show'), [nodes])
  const hasPatternGraph = useMemo(() => nodes.some((node) => (node.data as { category?: string }).category === 'pattern'), [nodes])

  useEffect(() => () => {
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current)
    if (rippleTimer.current) window.clearTimeout(rippleTimer.current)
    if (sparkDelayTimer.current) window.clearTimeout(sparkDelayTimer.current)
    if (sparkClearTimer.current) window.clearTimeout(sparkClearTimer.current)
    if (cursorFrame.current) cancelAnimationFrame(cursorFrame.current)
  }, [])

  // The field colour follows the strongest signal in the graph. It is written
  // on the two elements that draw it, never on the canvas wrapper: a custom
  // property set there is inherited by every node, so each change restyled the
  // whole graph, and a drag, which asks for layout on every pointer move, paid
  // for that restyle each time.
  const paintFieldColor = useCallback((element: HTMLElement | null) => {
    if (!element) return
    if (fieldColor.current) element.style.setProperty('--field-color', fieldColor.current)
    else element.style.removeProperty('--field-color')
  }, [])
  const focusDotRef = useCallback((element: HTMLSpanElement | null) => {
    focusDot.current = element
    paintFieldColor(element)
  }, [paintFieldColor])

  useEffect(() => {
    if (!uiEffectsEnabled) return
    let lastUpdate = 0
    return usePreviewStore.subscribe((state) => {
      const now = performance.now()
      if (now - lastUpdate < 100) return
      lastUpdate = now
      let color = ''
      let energy = -Infinity
      for (const signal of state.signals.values()) {
        if (signal.energy > energy) { energy = signal.energy; color = signal.emissive }
      }
      if (color === fieldColor.current) return
      fieldColor.current = color
      paintFieldColor(cursorWake.current)
      paintFieldColor(focusDot.current)
    })
  }, [paintFieldColor, uiEffectsEnabled])

  const fireConnectionCeremony = useCallback((connection: {
    source: string | null
    target: string | null
    sourceHandle?: string | null
    targetHandle?: string | null
  }) => {
    if (!uiEffectsEnabled) return
    if (!connection.source || !connection.target) return
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current)
    if (sparkDelayTimer.current) window.clearTimeout(sparkDelayTimer.current)
    if (sparkClearTimer.current) window.clearTimeout(sparkClearTimer.current)

    setConnectionPulse({
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle ?? null,
      targetHandle: connection.targetHandle ?? null,
      key: Date.now(),
    })
    pulseTimer.current = window.setTimeout(() => setConnectionPulse(null), 720)

    const targetNode = getNode(connection.target)
    const sourceNode = getNode(connection.source)
    const wrapper = wrapperRef.current
    if (targetNode && wrapper) {
      const sourceScreen = flowToScreenPosition({
        x: (sourceNode?.position.x ?? 0) + (sourceNode?.measured?.width ?? FALLBACK_W),
        y: (sourceNode?.position.y ?? 0) + (sourceNode?.measured?.height ?? FALLBACK_H) / 2,
      })
      const screen = flowToScreenPosition({
        x: targetNode.position.x,
        y: targetNode.position.y + (targetNode.measured?.height ?? FALLBACK_H) / 2,
      })
      const rect = wrapper.getBoundingClientRect()
      const category = (sourceNode?.data as { category?: string } | undefined)?.category ?? 'output'
      setConnectionRipple({
        key: Date.now(),
        sourceX: sourceScreen.x - rect.left,
        sourceY: sourceScreen.y - rect.top,
        x: screen.x - rect.left,
        y: screen.y - rect.top,
        color: CATEGORY_COLOR[category] ?? '#00bfff',
      })
      if (rippleTimer.current) window.clearTimeout(rippleTimer.current)
      rippleTimer.current = window.setTimeout(() => setConnectionRipple(null), 900)
    }

    if (connection.targetHandle) {
      setSparkPort(null)
      sparkDelayTimer.current = window.setTimeout(() => {
        setSparkPort({ nodeId: connection.target!, portId: connection.targetHandle! })
      }, 410)
      sparkClearTimer.current = window.setTimeout(() => setSparkPort(null), 790)
    }
  }, [flowToScreenPosition, getNode, setSparkPort, uiEffectsEnabled])

  // The glow under the pointer moves once a frame, however many pointer events
  // that frame brought, and on its own element (see `paintFieldColor`).
  const updateCursorField = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!uiEffectsEnabled) return
    cursorPoint.current = { x: event.clientX, y: event.clientY }
    if (cursorFrame.current) return
    cursorFrame.current = requestAnimationFrame(() => {
      cursorFrame.current = 0
      const wake = cursorWake.current
      const wrapper = wrapperRef.current
      if (!wake || !wrapper) return
      const rect = wrapper.getBoundingClientRect()
      wake.style.setProperty('--field-x', `${cursorPoint.current.x - rect.left}px`)
      wake.style.setProperty('--field-y', `${cursorPoint.current.y - rect.top}px`)
      wake.style.setProperty('--field-hover', '0.38')
    })
  }, [uiEffectsEnabled])

  const quietCursorField = useCallback(() => {
    if (cursorFrame.current) cancelAnimationFrame(cursorFrame.current)
    cursorFrame.current = 0
    cursorWake.current?.style.setProperty('--field-hover', '0')
  }, [])

  // Publish the click-to-add drop point (in flow coords) so sidebar clicks land
  // on screen wherever the user has panned. Biased to the left third — vertically
  // centred but offset from the left edge — so new nodes have room to wire right.
  const publishCenter = useCallback(() => {
    const el = wrapperRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const usableWidth = Math.max(0, r.width - leftInset - rightInset)
    setViewCenter(screenToFlowPosition({
      x: r.left + leftInset + usableWidth * 0.05,
      y: r.top + r.height / 2,
    }))
  }, [leftInset, rightInset, screenToFlowPosition, setViewCenter])

  useEffect(() => {
    publishCenter()
  }, [publishCenter])

  const lastFitViewNonce = useRef(0)

  useEffect(() => {
    if (fitViewRequest.nonce === 0 || fitViewRequest.nonce === lastFitViewNonce.current) return
    lastFitViewNonce.current = fitViewRequest.nonce
    void fitFrame(fitViewRequest.nodeIds)
  }, [fitFrame, fitViewRequest])

  // Entering a group tidies it. A pattern's nodes arrive wherever its author
  // or a bundled seed left them; the reader wants the chain in columns. The
  // main graph is left as laid out. Tidy fits the view itself once the glide
  // ends, superseding the fit the store requested on entry.
  const tidiedGraphRef = useRef(activeGraphId)
  useEffect(() => {
    if (activeGraphId === tidiedGraphRef.current) return
    tidiedGraphRef.current = activeGraphId
    if (activeGraphId !== ROOT_GRAPH_ID) runTidy({ scope: 'all' })
  }, [activeGraphId])

  // On pan/zoom: remember the viewport (so a reload restores it) and refresh
  // the click-to-add centre.
  // While the view is panned or zoomed, the viewport is held as its own
  // compositor layer, so the browser moves and scales one picture of the
  // graph. Without it each wheel step rasters every node again at the new
  // scale: a 180 ms frame at the start of a zoom on integrated graphics. It
  // is let go when the gesture ends, so the graph is redrawn sharp at the
  // scale it stopped on and no layer is kept for an idle canvas.
  const holdViewportLayer = useCallback((held: boolean) => {
    const viewport = wrapperRef.current?.querySelector<HTMLElement>('.react-flow__viewport')
    if (viewport) viewport.style.willChange = held ? 'transform' : ''
  }, [])
  const handleMoveStart = useCallback<OnMove>(() => holdViewportLayer(true), [holdViewportLayer])
  const handleMoveEnd = useCallback<OnMove>((_, vp) => {
    holdViewportLayer(false)
    saveViewport(vp)
    publishCenter()
  }, [holdViewportLayer, publishCenter])
  const [contextMenu, setContextMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null)
  const [canvasMenu, setCanvasMenu] = useState<
    {
      x: number
      y: number
      fx: number
      fy: number
      connectFrom?: { nodeId: string; handleId: string; dataType: string }
      picker?: boolean
    } | null
  >(null)

  // The wire a reconnection lifts, which no longer counts where it was.
  const movingEdgeId = useRef<string | undefined>(undefined)

  /** Why a Web Remote's page has no room for this wire, or null. */
  const pageRefusal = useCallback((connection: Pick<Connection, 'target' | 'targetHandle'>) => {
    const state = useGraphStore.getState()
    return pageWireRefusal(state, state.displayDocuments, connection, movingEdgeId.current)
  }, [])

  const isValidConnection: IsValidConnection = useCallback(
    (connection) => {
      const srcNode = getNode(connection.source)
      const dstNode = getNode(connection.target)
      if (!srcNode || !dstNode) return false

      const srcData = srcNode.data as { nodeType?: string; outputs?: Array<{ id: string; dataType: string }> }
      const dstData = dstNode.data as { nodeType?: string; inputs?: Array<{ id: string; dataType: string }> }

      // A debug socket is drawn, not declared, so it has no port to look up.
      const debugVerdict = debugConnectionVerdict(
        srcNode as unknown as DebugPart, connection.sourceHandle,
        String(dstData.nodeType ?? ''), connection.targetHandle,
      )
      if (debugVerdict !== null) return debugVerdict

      const srcPort = srcData.outputs?.find((p) => p.id === connection.sourceHandle)
      const dstPort = dstData.inputs?.find((p) => p.id === connection.targetHandle)

      if (!srcPort || !dstPort) return true
      return wireDropRefusal(srcPort.dataType, String(dstData.nodeType ?? ''), dstPort) === null
        && pageRefusal({ target: connection.target, targetHandle: connection.targetHandle ?? null }) === null
    },
    [getNode, pageRefusal]
  )

  /** Why a noodle dropped between these two sockets, in either order, was refused. */
  const droppedRefusal = useCallback((from: DroppedEnd, to: DroppedEnd): string => {
    const blocked = 'Incompatible port types — connection blocked'
    if (from.type === to.type) return blocked
    const [source, target] = from.type === 'source' ? [from, to] : [to, from]
    const out = (getNode(source.nodeId)?.data as { outputs?: { id: string; dataType: string }[] } | undefined)
      ?.outputs?.find((port) => port.id === source.id)
    const into = getNode(target.nodeId)?.data as { nodeType?: string; inputs?: { id: string; dataType: string }[] } | undefined
    const port = into?.inputs?.find((entry) => entry.id === target.id)
    return (out && port ? wireDropRefusal(out.dataType, String(into?.nodeType ?? ''), port) : null)
      ?? pageRefusal({ target: target.nodeId, targetHandle: target.id ?? null })
      ?? blocked
  }, [getNode, pageRefusal])

  /** "Juggle Frame": a node and one of its ports, as the canvas labels them. */
  const spokenPort = useCallback((nodeId: string | null | undefined, handleId: string | null | undefined, side: 'source' | 'target') => {
    const node = nodeId ? useGraphStore.getState().nodes.find((entry) => entry.id === nodeId) : undefined
    if (!node) return 'that port'
    const ports = (side === 'source' ? node.data.outputs : node.data.inputs) as { id: string; label?: string }[] | undefined
    const port = ports?.find((entry) => entry.id === handleId)?.label ?? handleId ?? ''
    return `${spokenNodeName(node)} ${port}`.trim()
  }, [])

  // Keyboard connections (Enter on a port, then on another) are otherwise
  // silent to a screen reader: say which port is waiting for its partner.
  // A drag shows its own wire landing, so only a click (keyboard) connection
  // says "Connected …" when it completes; a drag stays quiet.
  const clickConnecting = useRef(false)
  const clickedFrom = useRef<DroppedEnd | null>(null)
  const onClickConnectStart: OnConnectStart = useCallback((_event, params) => {
    clickConnecting.current = true
    clickedFrom.current = params.nodeId && params.handleType
      ? { nodeId: params.nodeId, id: params.handleId, type: params.handleType } : null
    const source = params.handleType === 'source'
    setStatus(`Choose a ${source ? 'destination' : 'source'} port for ${spokenPort(params.nodeId, params.handleId, source ? 'source' : 'target')}`, 'info')
  }, [setStatus, spokenPort])

  /** A second click that made no connection says why, as a refused drop does. */
  const onClickConnectEnd: OnConnectEnd = useCallback((event) => {
    if (!clickConnecting.current) return
    window.setTimeout(() => { clickConnecting.current = false }, 0)
    const socket = event.target instanceof Element ? event.target.closest('.react-flow__handle') : null
    const nodeId = socket?.getAttribute('data-nodeid')
    const from = clickedFrom.current
    if (!socket || !nodeId || !from) return
    const to: DroppedEnd = {
      nodeId, id: socket.getAttribute('data-handleid'), type: socket.classList.contains('target') ? 'target' : 'source',
    }
    // The same socket again cancels.
    if (to.nodeId === from.nodeId && to.id === (from.id ?? null) && to.type === from.type) return
    setStatus(droppedRefusal(from, to), 'error')
  }, [droppedRefusal, setStatus])

  const announceDeletion: OnDelete = useCallback(({ nodes: removedNodes, edges: removedEdges }) => {
    const gone = removedNodes.filter((node) => !isHardwareManagedSignalNodeType(String(node.data.nodeType ?? '')))
    const names = gone.map((node) => spokenNodeName(node as StudioGraphNode))
    const kept = removedNodes.filter((node) => !gone.includes(node))
    // A hardware part is only disconnected (see deletedFromCanvas), so it is not called deleted.
    if (kept.length > 0) {
      const parts = kept.length === 1 ? spokenNodeName(kept[0] as StudioGraphNode) : `${kept.length} hardware nodes`
      const deleted = names.length === 0 ? '' : `Deleted ${names.length === 1 ? names[0] : `${names.length} nodes`}. `
      setStatus(`${deleted}Disconnected ${parts}, still on the bench`, 'info')
    } else if (names.length === 1) setStatus(`Deleted ${names[0]}`, 'info')
    else if (names.length > 1) setStatus(`Deleted ${names.length} nodes`, 'info')
    else if (removedEdges.length > 0) setStatus(`Deleted ${removedEdges.length === 1 ? 'a connection' : `${removedEdges.length} connections`}`, 'info')
  }, [setStatus])

  const handleConnect: OnConnect = useCallback(
    (connection) => {
      // Answered here, whatever comes of it, so `onClickConnectEnd` adds nothing.
      const announce = clickConnecting.current
      clickConnecting.current = false
      // Dropping a Group on a Pattern Collection absorbs it instead of wiring.
      if (absorbIntoCollection(connection)) return
      const growsButtonBank = connection.sourceHandle === BUTTON_BANK_ADD_HANDLE
        && (getNode(connection.source ?? '')?.data as { nodeType?: string } | undefined)?.nodeType === 'ButtonBank'
      onConnect(connection)
      const ceremonyConnection = growsButtonBank
        ? useGraphStore.getState().edges.find((edge) =>
            edge.source === connection.source
            && edge.target === connection.target
            && edge.targetHandle === connection.targetHandle
            && edge.sourceHandle !== BUTTON_BANK_ADD_HANDLE) ?? connection
        : connection
      // Spread the freshly-connected pair apart if the new noodle is too short.
      spreadNodes()
      fireConnectionCeremony(ceremonyConnection)
      playNoodleConnectSfx()
      // A range mismatch is a fact about the two ports, so it is already true
      // and no later wiring makes it false — the one finding worth saying as
      // the wire lands rather than leaving for Graph Health, where the rest
      // belongs because the rest can be transiently true mid-patch.
      const hint = findSignalRangeHints(useGraphStore.getState().nodes, [{
        id: 'connecting',
        source: connection.source ?? '',
        target: connection.target ?? '',
        sourceHandle: connection.sourceHandle ?? null,
        targetHandle: connection.targetHandle ?? null,
      } as StudioEdge])[0]
      if (hint) setStatus(hint, 'info')
      else if (announce) setStatus(`Connected ${spokenPort(connection.source, connection.sourceHandle, 'source')} to ${spokenPort(connection.target, connection.targetHandle, 'target')}`, 'info')
    },
    [onConnect, spreadNodes, fireConnectionCeremony, getNode, setStatus, spokenPort]
  )

  // Grabbing a connected input dot: let the noodle stay visible while it is
  // being reconnected. If the drag ends on empty space we delete it; if it
  // lands on a compatible port, React Flow re-routes it.
  const onConnectStart: OnConnectStart = useCallback(
    (_e, params) => {
      connectFrom.current = null
      detaching.current = null
      // Dragging out of an output port: remember its type so an empty-space
      // drop can offer a compatible-node picker.
      if (params.handleType === 'source' && params.nodeId) {
        const srcNode = getNode(params.nodeId)
        const srcData = srcNode?.data as { nodeType?: string; properties?: Record<string, unknown>; outputs?: Array<{ id: string; dataType: string }> } | undefined
        const out = srcData?.outputs
          ?.find((p) => p.id === (params.handleId ?? undefined))
        if (out) {
          const sourceRange = outputSignalRange(String(srcData?.nodeType ?? ''), out.id, srcData?.properties)
          connectFrom.current = { nodeId: params.nodeId, handleId: out.id, dataType: out.dataType }
          const graphNodes = useGraphStore.getState().nodes
          setConnectionDrag({
            sourceNodeId: params.nodeId,
            sourceNodeType: String(srcData?.nodeType ?? ''),
            sourcePortId: out.id,
            sourceDataType: out.dataType,
            ...(sourceRange ? { sourceRange } : {}),
            // Whether a modifier has anywhere to place, decided once at the
            // start of the drag rather than per property row per render: the
            // overlay cannot open or change panels while a noodle is in the
            // air. This is what lets the row hint offer the shortcut only
            // where it would actually do something.
            canPlaceOnVisibleScreen: isTouchControlPlaceable(graphNodes, params.nodeId),
          })
        }
        return
      }
      // Dragging from a connected input handle is an unplug/reroute gesture.
      // Remove the old noodle immediately so dropping on empty leaves the input
      // cleanly disconnected; a valid drop on an output will create a new edge.
      if (params.handleType === 'target' && params.nodeId && params.handleId) {
        const edge = edges.find((entry) => entry.target === params.nodeId && entry.targetHandle === params.handleId)
        if (edge) {
          detaching.current = { edgeId: edge.id }
          removeEdge(edge.id)
        }
      }
    },
    [edges, getNode, removeEdge, setConnectionDrag]
  )

  const onConnectEnd: OnConnectEnd = useCallback(
    (event, state) => {
      const origin = connectFrom.current
      const detached = detaching.current
      connectFrom.current = null
      detaching.current = null
      setConnectionDrag(null)
      if (reconnecting.current) return
      if (detached && !state?.toHandle) {
        playNoodleDisconnectSfx()
        setStatus('Noodle unplugged', 'info')
        return
      }
      // Dropped a noodle from an output onto empty canvas (no end handle):
      // offer a picker of nodes that have a compatible input, then auto-wire.
      if (origin && !state?.toHandle) {
        const pt = 'changedTouches' in event ? event.changedTouches[0] : event
        // A property row is a drop target even when its socket is hidden:
        // exposing it and landing the noodle on it is one gesture, and one
        // undo step, because both edits happen in the same tick.
        const property = propertyInputUnder(pt.clientX, pt.clientY)
        if (property) {
          // The Touch node's trailing socket creates the control it drops on
          // rather than connecting an existing one, so it is judged by what the
          // property can take rather than by port compatibility — its own type
          // deliberately matches nothing.
          if (origin.handleId === TOUCH_CONTROL_ADD_HANDLE) {
            const plan = connectWireFirstControl(
              origin.nodeId, property.nodeId, property.portId,
              { placeOnVisibleScreen: placementModifier(event) },
            )
            setStatus(
              plan.ok ? touchControlAddedStatus(plan) : plan.refusal.message,
              plan.ok ? 'success' : 'error',
            )
            return
          }
          const refusal = wireDropRefusal(
            origin.dataType,
            String((getNode(property.nodeId)?.data as { nodeType?: string } | undefined)?.nodeType ?? ''),
            { id: property.portId, dataType: property.dataType },
          )
          if (refusal) {
            setStatus(refusal, 'error')
            return
          }
          setNodeInputExposed(property.nodeId, property.portId, true)
          handleConnect({
            source: origin.nodeId, sourceHandle: origin.handleId,
            target: property.nodeId, targetHandle: property.portId,
          })
          return
        }
        const fp = screenToFlowPosition({ x: pt.clientX, y: pt.clientY })
        menuOpenedAt.current = Date.now()
        setCanvasMenu({ x: pt.clientX, y: pt.clientY, fx: fp.x, fy: fp.y, connectFrom: origin })
        return
      }
      /*
       * The add-control socket landing on a real input handle.
       *
       * React Flow has already refused this one: the socket's own `newcontrol`
       * type deliberately matches nothing, so `isValidConnection` said no and
       * no edge was made. But a socket dot is what a person aims at, and this
       * drag does not mean "connect these two ports" — it means "make me a
       * control for whatever is behind that port", which is judged by the
       * property, not by type compatibility. Routing it here is what stops an
       * aimed drop reading as blocked while the same drop a few pixels away,
       * on the row, works.
       */
      if (origin?.handleId === TOUCH_CONTROL_ADD_HANDLE && state?.toHandle?.nodeId) {
        const plan = connectWireFirstControl(
          origin.nodeId, state.toHandle.nodeId, state.toHandle.id ?? '',
          { placeOnVisibleScreen: placementModifier(event) },
        )
        setStatus(
          plan.ok ? touchControlAddedStatus(plan) : plan.refusal.message,
          plan.ok ? 'success' : 'error',
        )
        return
      }
      if (state && !state.isValid) {
        setStatus(state.fromHandle && state.toHandle
          ? droppedRefusal(state.fromHandle, state.toHandle)
          : 'Incompatible port types — connection blocked', 'error')
      }
    },
    [setStatus, screenToFlowPosition, setNodeInputExposed, handleConnect, setConnectionDrag, getNode, droppedRefusal]
  )

  // After the picker adds + auto-wires a node from a dropped noodle, nudge the
  // node so its *connected* handle sits where the noodle was dropped (rather
  // than the node's top-left). React Flow only knows the handle's offset once
  // the node is measured, so poll a few frames for its handleBounds. When
  // `alignTopWith` names the source node, the new node's top is aligned with
  // that node's top instead of vertically anchoring the handle, so a chain
  // built by dragging noodles reads as a tidy row.
  const anchorHandleToDrop = useCallback(
    (nodeId: string, handleId: string, dropFlow: { x: number; y: number }, alignTopWith?: string) => {
      let tries = 0
      const tryAnchor = () => {
        const bounds = getInternalNode(nodeId)?.internals.handleBounds
        const handle =
          bounds?.target?.find((h) => h.id === handleId) ??
          bounds?.source?.find((h) => h.id === handleId)
        if (handle) {
          const position = anchorPosition(dropFlow, handle)
          const sourceNode = alignTopWith ? getNode(alignTopWith) : undefined
          if (sourceNode) position.y = sourceNode.position.y
          onNodesChange([{ id: nodeId, type: 'position', position }])
        } else if (tries++ < 30) {
          requestAnimationFrame(tryAnchor)
        }
      }
      requestAnimationFrame(tryAnchor)
    },
    [getInternalNode, getNode, onNodesChange]
  )

  // Unplug a noodle: grab its input (target) end and drop it on empty space to
  // disconnect, or onto another compatible port to re-route.
  const onReconnectStart = useCallback((_event: unknown, edge: Edge) => {
    reconnecting.current = true
    movingEdgeId.current = edge.id
    reconnectLanded.current = false
    connectFrom.current = null
    setConnectionDrag(null)
  }, [setConnectionDrag])

  const onReconnect: OnReconnect = useCallback(
    (oldEdge, newConnection) => {
      reconnectLanded.current = true
      reconnectNoodle(oldEdge, newConnection)
      fireConnectionCeremony(newConnection)
      playNoodleConnectSfx()
    },
    [reconnectNoodle, fireConnectionCeremony]
  )

  const onReconnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, edge: Edge, fixedEnd: HandleType, state?: FinalConnectionState) => {
      // The end that plugs into an input can land on a property row whose
      // socket is hidden, as a new noodle can: expose it, then move the noodle.
      if (!reconnectLanded.current && fixedEnd === 'source') {
        const pt = 'changedTouches' in event ? event.changedTouches[0] : event
        const property = propertyInputUnder(pt.clientX, pt.clientY)
        const connection = property && {
          source: edge.source, sourceHandle: edge.sourceHandle ?? null,
          target: property.nodeId, targetHandle: property.portId,
        }
        if (connection && isValidConnection(connection)) {
          setNodeInputExposed(property.nodeId, property.portId, true)
          onReconnect(edge, connection)
        }
      }
      // A page with no room for the noodle leaves it where it was. One of the
      // wrong type is unplugged there as anywhere else.
      const full = !reconnectLanded.current && fixedEnd === 'source' && state?.toHandle?.type === 'target'
        ? pageRefusal({ target: state.toHandle.nodeId, targetHandle: state.toHandle.id ?? null }) : null
      if (full && state?.toHandle && full === droppedRefusal(
        { nodeId: edge.source, id: edge.sourceHandle, type: 'source' }, state.toHandle)) {
        setStatus(full, 'error')
      } else if (!reconnectLanded.current) {
        removeEdge(edge.id)
        playNoodleDisconnectSfx()
        setStatus('Noodle unplugged', 'info')
      }
      reconnecting.current = false
      movingEdgeId.current = undefined
      setConnectionDrag(null)
    },
    [removeEdge, setStatus, setConnectionDrag, setNodeInputExposed, onReconnect, isValidConnection, pageRefusal, droppedRefusal]
  )

  const onNodeClick: NodeMouseHandler = useCallback(
    (e, node) => {
      if (fromNodePortal(e)) return
      clearLocatedEdges()
      selectNode(node.id)
    },
    [clearLocatedEdges, selectNode]
  )

  const onNodeDoubleClick: NodeMouseHandler = useCallback(
    (e, node) => {
      if (fromNodePortal(e)) return
      const d = node.data as { nodeType?: string; properties?: { groupId?: string; displayId?: string } }
      if (d.nodeType === 'Group' && d.properties?.groupId) enterGraph(d.properties.groupId)
      // A panel with a screen design opens it; one without says so, since
      // there is nothing to draw yet.
      if (d.nodeType === 'TransportDisplay') {
        const designId = shownDesignId(d.properties ?? {})
        if (designId) useUiStore.getState().openDisplayWorkspace(designId)
        else useUiStore.getState().setStatus('Set the panel Layout to Custom design to create or edit its screen design', 'info')
      }
    },
    [enterGraph]
  )

  const onNodeContextMenu: NodeMouseHandler = useCallback(
    (e, node) => {
      if (fromNodePortal(e)) return
      e.preventDefault()
      setContextMenu({ nodeId: node.id, x: e.clientX, y: e.clientY })
    },
    []
  )

  const onPaneContextMenu = useCallback(
    (e: React.MouseEvent | MouseEvent) => {
      e.preventDefault()
      const evt = e as React.MouseEvent
      const fp = screenToFlowPosition({ x: evt.clientX, y: evt.clientY })
      setCanvasMenu({ x: evt.clientX, y: evt.clientY, fx: fp.x, fy: fp.y })
    },
    [screenToFlowPosition]
  )

  // Shift+F10 or the Menu key opens the same menus from the keyboard: the node
  // menu on a focused node, the canvas menu on the graph itself (placing at
  // the view centre, as Ctrl+K does).
  const onCanvasKeyDownCapture = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      keepGraphFocus(event)
      if (!isContextMenuKey(event)) return
      const target = event.target as HTMLElement
      const nodeElement = target.closest<HTMLElement>('.react-flow__node')
      if (nodeElement) {
        // A key pressed in one of a node's own fields belongs to that field.
        if (nodeElement !== target || !nodeElement.dataset.id) return
        event.preventDefault()
        const rect = nodeElement.getBoundingClientRect()
        setCanvasMenu(null)
        setContextMenu({ nodeId: nodeElement.dataset.id, x: rect.left + 16, y: rect.top + 16 })
        return
      }
      if (target !== event.currentTarget && !target.closest('.react-flow__pane')) return
      event.preventDefault()
      const { viewCenter } = useUiStore.getState()
      const screen = flowToScreenPosition(viewCenter)
      setContextMenu(null)
      setCanvasMenu({ x: screen.x, y: screen.y, fx: viewCenter.x, fy: viewCenter.y })
    },
    [flowToScreenPosition],
  )

  // Double-clicking empty canvas (not a node/edge/control) opens the node
  // search picker at that point, mirroring the "Add Node" picker from the
  // right-click menu — a faster path for power users who'd rather not leave
  // the keyboard/mouse-drag flow. Double-click on a node still enters a group
  // (see `onNodeDoubleClick`); `zoomOnDoubleClick={false}` on <ReactFlow>
  // frees up the gesture on empty background.
  const onPaneDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.classList.contains('react-flow__pane')) return
      const fp = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      menuOpenedAt.current = Date.now()
      setCanvasMenu({ x: e.clientX, y: e.clientY, fx: fp.x, fy: fp.y, picker: true })
    },
    [screenToFlowPosition]
  )

  // Ctrl/Cmd+K opens the same search picker at the current view centre. Tab
  // must remain available for ordinary focus navigation across the studio.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || (!e.ctrlKey && !e.metaKey) || e.altKey) return
      const el = e.target as HTMLElement | null
      const isTyping = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (isTyping || hasOpenEscapeLayer()) return
      e.preventDefault()
      const { viewCenter } = useUiStore.getState()
      const screen = flowToScreenPosition(viewCenter)
      menuOpenedAt.current = Date.now()
      setCanvasMenu({ x: screen.x, y: screen.y, fx: viewCenter.x, fy: viewCenter.y, picker: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flowToScreenPosition])

  const onPaneClick = useCallback(() => {
    // A noodle dropped on empty space opens the picker in onConnectEnd, but the
    // browser fires a trailing pane `click` right after (connectionInProgress is
    // already cleared by then), which would instantly close it. Ignore that one.
    if (Date.now() - menuOpenedAt.current < 350) return
    clearLocatedEdges()
    selectNode(null)
    setContextMenu(null)
    setCanvasMenu(null)
  }, [clearLocatedEdges, selectNode])

  const onMiniMapClick = useCallback((_: React.MouseEvent, position: { x: number; y: number }) => {
    void setCenter(position.x, position.y, {
      zoom: getZoom(),
      duration: 260,
      ease: (t) => 1 - Math.pow(1 - t, 3),
    })
  }, [getZoom, setCenter])

  const handleStartJuggle = useCallback(() => {
    void openStarterProject('juggle')
  }, [])

  const handleStartAudioDemo = useCallback(() => {
    void openStarterProject('audio-spectrum')
  }, [])

  const handleBrowseStarters = useCallback(() => {
    openTemplates()
  }, [openTemplates])

  const findSpliceTarget = useCallback((
    position: Pt,
    def: (typeof NODE_LIBRARY)[number],
    preferredEdgeId?: string,
    excludedNodeId?: string,
  ): { edgeId: string; inHandle: string; outHandle: string; color: string } | null => {
    let best: { edgeId: string; inHandle: string; outHandle: string; color: string } | null = null
    let bestDist = SPLICE_DIST
    for (const edge of edges) {
      if (preferredEdgeId && edge.id !== preferredEdgeId) continue
      if (excludedNodeId && (edge.source === excludedNodeId || edge.target === excludedNodeId)) continue
      const sN = getNode(edge.source)
      const tN = getNode(edge.target)
      if (!sN || !tN) continue
      const sPt = {
        x: sN.position.x + (sN.measured?.width ?? FALLBACK_W),
        y: sN.position.y + (sN.measured?.height ?? FALLBACK_H) / 2,
      }
      const tPt = {
        x: tN.position.x,
        y: tN.position.y + (tN.measured?.height ?? FALLBACK_H) / 2,
      }
      const distance = distToSegment(position, sPt, tPt)
      if (!preferredEdgeId && distance >= bestDist) continue
      const outType = (sN.data as { outputs?: Array<{ id: string; dataType: string }> }).outputs
        ?.find((p) => p.id === edge.sourceHandle)?.dataType
      const inType = (tN.data as { inputs?: Array<{ id: string; dataType: string }> }).inputs
        ?.find((p) => p.id === edge.targetHandle)?.dataType
      if (!outType || !inType) continue
      const ports = spliceTargetPorts(def, outType, inType, {
        nodeType: String((tN.data as { nodeType?: string }).nodeType ?? ''),
        portId: edge.targetHandle ?? '',
      })
      if (ports) {
        const category = (sN.data as { category?: string }).category ?? 'output'
        best = {
          edgeId: edge.id,
          inHandle: ports.inPort,
          outHandle: ports.outPort,
          color: (typeof edge.style?.stroke === 'string' && edge.style.stroke) || CATEGORY_COLOR[category] || '#00bfff',
        }
        bestDist = distance
      }
    }
    return best
  }, [edges, getNode])

  const canvasNodeSpliceTarget = useCallback((node: Node) => {
    const def = NODE_LIBRARY.find((entry) => entry.type === (node.data as { nodeType?: string }).nodeType)
    if (!def || edges.some((edge) => edge.source === node.id || edge.target === node.id)) return null
    const centre = {
      x: node.position.x + (node.measured?.width ?? FALLBACK_W) / 2,
      y: node.position.y + (node.measured?.height ?? FALLBACK_H) / 2,
    }
    const screenCentre = flowToScreenPosition(centre)
    const hoveredEdgeId = hoveredSpliceEdgeAt(screenCentre.x, screenCentre.y)
    const target = (hoveredEdgeId ? findSpliceTarget(centre, def, hoveredEdgeId, node.id) : null)
      ?? findSpliceTarget(centre, def, undefined, node.id)
    return target ? { target, def } : null
  }, [edges, findSpliceTarget, flowToScreenPosition])

  const onNodeDragStart: OnNodeDrag = useCallback((_event, node) => {
    const unconnected = !edges.some((edge) => edge.source === node.id || edge.target === node.id)
    setCanvasDragNodeId(unconnected ? node.id : null)
  }, [edges])

  const onNodeDrag: OnNodeDrag = useCallback((event, node) => {
    const match = canvasNodeSpliceTarget(node)
    const wrapper = wrapperRef.current
    if (!match || !wrapper) {
      setSpliceCue(null)
      return
    }
    const pointer = 'clientX' in event ? event : event.touches[0] ?? event.changedTouches[0]
    if (!pointer) return
    const rect = wrapper.getBoundingClientRect()
    setSpliceCue({
      edgeId: match.target.edgeId,
      x: pointer.clientX - rect.left,
      y: pointer.clientY - rect.top,
      label: match.def.label,
      color: match.target.color,
    })
  }, [canvasNodeSpliceTarget])

  const onNodeDragStop: OnNodeDrag = useCallback((_event, node) => {
    const match = canvasNodeSpliceTarget(node)
    setCanvasDragNodeId(null)
    setSpliceCue(null)
    if (match) {
      spliceNodeOnEdge(node.id, match.target.edgeId, match.target.inHandle, match.target.outHandle)
      runTidy()
      setStatus(`Spliced ${match.def.label} into the connection`, 'success')
      return
    }
    // Preserve the existing quiet cleanup for connected nodes and loose drops.
    spreadNodes()
  }, [canvasNodeSpliceTarget, setStatus, spliceNodeOnEdge, spreadNodes])

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'

    // A Pattern Library card being dragged: only look for a PatternCollection
    // node to hover over (no splicing — pattern drags don't touch edges).
    // `getData` isn't readable during dragover, only `types`, so the cue can't
    // show the pattern's name yet — that's filled in at drop time.
    if (e.dataTransfer.types.includes('application/studio-pattern')) {
      setSpliceCue(null)
      const wrapper = wrapperRef.current
      const hoveredId = hoveredNodeId(e.target)
      const hovered = hoveredId ? getNode(hoveredId) : undefined
      const isCollection = (hovered?.data as { nodeType?: string })?.nodeType === 'PatternCollection'
      if (!wrapper || !hovered || !isCollection) {
        setCollectionDropCue(null)
        return
      }
      const rect = wrapper.getBoundingClientRect()
      setCollectionDropCue({ nodeId: hovered.id, x: e.clientX - rect.left, y: e.clientY - rect.top })
      return
    }
    setCollectionDropCue(null)

    const def = NODE_LIBRARY.find((node) => node.type === draggingNodeType)
    const wrapper = wrapperRef.current
    if (!def || !wrapper) {
      setSpliceCue(null)
      return
    }
    const position = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const hoveredEdgeId = hoveredSpliceEdge(e.target)
    const target = (hoveredEdgeId ? findSpliceTarget(position, def, hoveredEdgeId) : null)
      ?? findSpliceTarget(position, def)
    if (!target) {
      setSpliceCue(null)
      return
    }
    const rect = wrapper.getBoundingClientRect()
    setSpliceCue({
      edgeId: target.edgeId,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      label: def.label,
      color: target.color,
    })
  }, [draggingNodeType, findSpliceTarget, screenToFlowPosition, getNode])

  const onDragLeave = useCallback((e: React.DragEvent) => {
    if (!wrapperRef.current?.contains(e.relatedTarget as ChildNode | null)) {
      setSpliceCue(null)
      setCollectionDropCue(null)
    }
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setSpliceCue(null)
      setCollectionDropCue(null)
      setDraggingNodeType(null)

      // A saved library pattern dropped from the sidebar: dropping it directly
      // on a PatternCollection node absorbs it into the collection (no Group
      // node ever touches the canvas); anywhere else, instantiate it as a
      // Group node at the drop point, same as before.
      const patternId = e.dataTransfer.getData('application/studio-pattern')
      if (patternId) {
        const saved = usePatternLibrary.getState().patterns.find((p) => p.id === patternId)
        if (!saved) return
        const hoveredId = hoveredNodeId(e.target)
        const hovered = hoveredId ? getNode(hoveredId) : undefined
        if (hovered && (hovered.data as { nodeType?: string }).nodeType === 'PatternCollection') {
          addPatternToCollection(hovered.id, withRegisteredGroups(saved))
          playNoodleConnectSfx()
          setStatus(`Added “${saved.name}” to the collection`, 'success')
          return
        }
        // An imported pattern carries its nested groups; install them before
        // the store clones the subgraph (no-op for a pattern made here).
        instantiatePattern(withRegisteredGroups(saved), screenToFlowPosition({ x: e.clientX, y: e.clientY }))
        return
      }

      const type = e.dataTransfer.getData('application/studio-node')
      if (!type) return

      const def = NODE_LIBRARY.find((n) => n.type === type)
      if (!def) return

      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY })

      const newNode = {
        id: `${type}-${Date.now()}`,
        type: 'studioNode',
        position,
        data: {
          label: def.label,
          nodeType: def.type,
          category: def.category,
          properties: resolveDefaultProperties(def.type, def.defaultProperties),
          inputs: def.inputs,
          outputs: def.outputs,
        },
      }

      // Use the same hit test that drives the live visual cue, so the highlighted
      // noodle is always the one that receives the dropped node.
      const hoveredEdgeId = hoveredSpliceEdge(e.target)
      const best = (hoveredEdgeId ? findSpliceTarget(position, def, hoveredEdgeId) : null)
        ?? findSpliceTarget(position, def)

      if (best) {
        insertNodeOnEdge(newNode, best.edgeId, best.inHandle, best.outHandle)
        runTidy()
        setStatus(`Spliced ${def.label} into the connection`, 'success')
      } else {
        addNode(newNode)
        const wires = autoConnectPlacedNode(newNode.id)
        if (wires > 0) {
          playNoodleConnectSfx()
          setStatus(`Connected ${def.label} (${wires} ${wires === 1 ? 'wire' : 'wires'})`, 'success')
        }
      }
    },
    [screenToFlowPosition, addNode, insertNodeOnEdge, instantiatePattern, addPatternToCollection, getNode, setStatus, findSpliceTarget, setDraggingNodeType]
  )

  const spliceEdgeId = spliceCue?.edgeId ?? null
  const focusedNodes = useMemo(() => signalPathFor(edges, selectedNodeId), [edges, selectedNodeId])
  // Which of each node's inputs are wired, so a property socket a saved graph
  // uses is counted as present even when it was never explicitly exposed.
  const wiredInputs = useMemo(() => {
    const wired = new Map<string, Set<string>>()
    for (const edge of edges) {
      if (!edge.target || !edge.targetHandle) continue
      const ports = wired.get(edge.target) ?? new Set<string>()
      ports.add(edge.targetHandle)
      wired.set(edge.target, ports)
    }
    return wired
  }, [edges])
  // The same for outputs, so a folded output a wire uses counts as drawn.
  const wiredOutputs = useMemo(() => {
    const wired = new Map<string, Set<string>>()
    for (const edge of edges) {
      if (!edge.source || !edge.sourceHandle) continue
      const ports = wired.get(edge.source) ?? new Set<string>()
      ports.add(edge.sourceHandle)
      wired.set(edge.source, ports)
    }
    return wired
  }, [edges])
  const webRemoteShownUnwired = useUiStore((s) => s.webRemoteShownUnwired)
  const displayDocuments = useGraphStore((s) => s.displayDocuments)
  // One node's change hands React Flow a new object for that node only, so the
  // other node and edge wrappers keep their last render (see stableItems).
  const [mapNodes] = useState(() => createStableMapper<(typeof nodes)[number], (typeof nodes)[number] & { ariaLabel: string; zIndex?: number }>())
  const [mapEdges] = useState(() => createStableMapper<(typeof edges)[number], (typeof edges)[number] & { ariaLabel: string; zIndex?: number }>())
  const accessibleNodes = useMemo(() => mapNodes(nodes, (node) => {
    const data = node.data as {
      label?: string
      nodeType?: string
      properties?: Record<string, unknown>
      inputs?: AccessiblePort[]
      outputs?: AccessiblePort[]
      exposedInputs?: string[]
      showAllOutputs?: boolean
    }
    const label = nodeDisplayLabel(data.nodeType ?? '', data.properties ?? {}, data.label ?? data.nodeType ?? 'Untitled')
    // Count the sockets actually drawn, not the ports the library declares: a
    // property input is a field until it is exposed, and announcing four
    // sockets on a node showing one sends a keyboard user hunting for three.
    const declared = data.inputs ?? []
    const exposableInputs = exposableInputsFor(data.nodeType ?? '')
    // A Web Remote folds the inputs of its live items with its controls.
    const showUnwired = webRemoteShownUnwired[node.id] === true
    const inputs = data.nodeType === 'WebRemoteInput'
      ? drawnWebRemoteRows(declared, wiredInputs.get(node.id) ?? EMPTY_HANDLES,
        normalizeWebRemoteControls(data.properties?.controls).length, showUnwired).drawn.length
      : exposableInputs.length === 0
        ? declared.length
        : declared.filter((port) => !exposableInputs.some((exposable) => exposable.id === port.id)).length
          + exposedNodeInputs(data.nodeType ?? '', data.exposedInputs,
            wiredInputs.get(node.id) ?? EMPTY_HANDLES, data.properties).length
    const wired = wiredOutputs.get(node.id) ?? EMPTY_HANDLES
    const unfolded = drawnOutputs(data.nodeType ?? '', data.outputs ?? [], wired, data.showAllOutputs === true)
    const outputs = data.nodeType === 'WebRemoteInput'
      ? drawnWebRemoteRows(webRemoteSocketPorts(unfolded, webRemotePage({ ...useGraphStore.getState(), displayDocuments }, node.id)), wired,
        unfolded.filter((port) => port.id !== TOUCH_CONTROL_ADD_HANDLE).length,
        showUnwired).drawn.length
      : unfolded.length
    return {
      ...node,
      // `selected` is what the canvas draws as selected; `selectedNodeId` can
      // still name a node the keyboard has since moved the selection off.
      ariaLabel: `${label} node${node.selected ? ', selected' : ''}. ${inputs} input${inputs === 1 ? '' : 's'}, ${outputs} output${outputs === 1 ? '' : 's'}.`,
      // The selected node sits above its neighbours, and stays there.
      //
      // React Flow's own elevateNodesOnSelect never fires for a selection made
      // in code: it keys off its `.selected` flag, while `selectNode` sets only
      // our `selectedNodeId` — the same mismatch the edge zIndex below works
      // around. So the hardware view could centre perfectly on a node that was
      // underneath its neighbour, which just looks like the wrong node.
      //
      // Tied to selection rather than to the flash on purpose. Clicking a part
      // is how you go and *work on* its node, so dropping it back under
      // something the moment the pulse ends undoes the thing you asked for.
      zIndex: node.id === selectedNodeId ? 1000 : undefined,
    }
  }, (previous, next) => previous.ariaLabel === next.ariaLabel && previous.zIndex === next.zIndex),
  [mapNodes, nodes, selectedNodeId, wiredInputs, wiredOutputs, webRemoteShownUnwired, displayDocuments])
  const accessibleNodeInfo = useMemo(() => new Map(nodes.map((node) => {
    const data = node.data as {
      label?: string
      nodeType?: string
      properties?: Record<string, unknown>
      inputs?: AccessiblePort[]
      outputs?: AccessiblePort[]
    }
    return [node.id, {
      label: nodeDisplayLabel(data.nodeType ?? '', data.properties ?? {}, data.label ?? data.nodeType ?? 'Untitled'),
      inputs: data.inputs ?? [],
      outputs: data.outputs ?? [],
    }]
  })), [nodes])
  // A root wire a board link carries is drawn as a link wire. Only the root
  // graph has boards; inside a group `allNodes` is the group's, not the root.
  const boardLinkLabels = useMemo(
    () => activeGraphId === ROOT_GRAPH_ID ? boardLinkWireLabels(allNodes, allEdges) : NO_BOARD_LINK_LABELS,
    [activeGraphId, allEdges, allNodes],
  )
  const displayEdges = useMemo(() => {
    // A located wire outranks the selection's focus: it is the one thing the
    // user just asked to see.
    const located = new Set(locatedEdgeIds)
    const locating = edges.some((edge) => located.has(edge.id))
    return mapEdges(edges, (edge) => {
      const focusState = locating
        ? located.has(edge.id) ? 'active' : 'dim'
        : selectedNodeId
        ? focusedNodes.has(edge.source) && focusedNodes.has(edge.target) ? 'active' : 'dim'
        : undefined
      const source = accessibleNodeInfo.get(edge.source)
      const target = accessibleNodeInfo.get(edge.target)
      const sourcePort = source?.outputs.find((port) => port.id === edge.sourceHandle)
      const targetPort = target?.inputs.find((port) => port.id === edge.targetHandle)
      const sourceLabel = source?.label ?? edge.source
      const targetLabel = target?.label ?? edge.target
      const boardLink = boardLinkLabels.get(edge.id)
      return {
        ...edge,
        ariaLabel: `Connection from ${sourceLabel} ${sourcePort?.label ?? edge.sourceHandle ?? 'output'} output to ${targetLabel} ${targetPort?.label ?? edge.targetHandle ?? 'input'} input.${boardLink ? ` Linked from ${boardLink}.` : ''}`,
        // The selected node's glow (.nodeSelected/.nodePath) reads as "front" even
        // when React Flow's own elevateEdgesOnSelect hasn't kicked in (e.g. a
        // freshly-added node is never RF-`.selected`, only tracked via our own
        // `selectedNodeId`) — without this, its noodle stays at the default
        // z-index and dips behind unrelated nodes it happens to cross.
        zIndex: focusState === 'active' ? 1000 : undefined,
        data: {
          ...edge.data,
          spliceArmed: Boolean(draggingNodeType || canvasDragNodeId),
          splicePreview: edge.id === spliceEdgeId,
          focusState,
          boardLink,
          connectionPulse:
            connectionPulse
            && edge.source === connectionPulse.source
            && edge.target === connectionPulse.target
            && edge.sourceHandle === connectionPulse.sourceHandle
            && edge.targetHandle === connectionPulse.targetHandle
              ? connectionPulse.key
              : undefined,
        },
      }
    }, (previous, next) =>
      previous.ariaLabel === next.ariaLabel
      && previous.zIndex === next.zIndex
      && sameFields(previous.data, next.data))
  }, [mapEdges, accessibleNodeInfo, boardLinkLabels, canvasDragNodeId, connectionPulse, draggingNodeType, edges, focusedNodes, locatedEdgeIds, selectedNodeId, spliceEdgeId])

  return (
    <div
      ref={wrapperRef}
      className={`${styles.canvas} ${selectedNodeId ? styles.canvasFocused : ''} ${nodes.length === 0 ? styles.canvasIdle : ''} ${hasAudioGraph ? styles.canvasAudioLive : ''} ${hasShowGraph ? styles.canvasShowLive : ''} ${hasPatternGraph ? styles.canvasPatternLive : ''}`}
      style={{
        '--canvas-left-inset': `${leftInset}px`,
        '--canvas-right-inset': `${rightInset}px`,
        '--minimap-width': `${showMinimap ? MINIMAP_WIDTH : 0}px`,
        '--canvas-bottom-inset': `${bottomInset}px`,
      } as React.CSSProperties}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPointerMove={updateCursorField}
      onPointerLeave={quietCursorField}
      onDoubleClick={onPaneDoubleClick}
    >
      <GroupControls />
      {selectedNodeLabel && (
        <div className={styles.focusBadge} role="status">
          <span ref={focusDotRef} aria-hidden="true" />
          Tracing {selectedNodeLabel}
        </div>
      )}
      {nodes.length === 0 && (
        <div className={styles.emptyField} role="region" aria-label="Start screen">
          <div className={styles.emptyStack}>
            {/* A ghost of the smallest working patch, at 40 %: click it and
                the real Juggle → LED Output pair materialises in its place. */}
            <button
              type="button"
              className={styles.ghostPatch}
              aria-label="Start with Juggle"
              title="Start with Juggle: a pattern wired to the LED output"
              onClick={handleStartJuggle}
            >
              <span className={`${styles.ghostNode} ${styles.ghostNodePattern}`}>
                <span className={styles.ghostHeader}>Juggle</span>
                <span className={styles.ghostBody} />
              </span>
              <span className={styles.ghostWire} aria-hidden="true" />
              <span className={`${styles.ghostNode} ${styles.ghostNodeOutput}`}>
                <span className={styles.ghostHeader}>LED Output</span>
                <span className={styles.ghostBody} />
              </span>
            </button>
            <p className={styles.emptyLine}>Drag a node from the library, or click the pair above to start with Juggle.</p>
            <p className={styles.emptyLine}>
              <button type="button" className={styles.emptyLink} onClick={handleStartAudioDemo}>Audio-reactive demo</button>
              {' · '}
              <button type="button" className={styles.emptyLink} onClick={handleBrowseStarters}>Open the Start Gallery</button>
              {!guideVisible && (
                <>
                  {' · '}
                  <button type="button" className={styles.emptyLink} onClick={() => useFirstProjectGuide.getState().start()}>Guide me, step by step</button>
                </>
              )}
            </p>
          </div>
        </div>
      )}
      {nodes.length > 0 && !hasTerminalFrame && (
        <div className={styles.unpatchedFlag} role="status">
          <span aria-hidden="true" /> Output waiting for a frame
        </div>
      )}
      {uiEffectsEnabled && connectionRipple && (
        <div
          key={connectionRipple.key}
          className={styles.connectionRipple}
          style={{
            left: connectionRipple.x,
            top: connectionRipple.y,
            '--ripple-color': connectionRipple.color,
          } as React.CSSProperties}
          aria-hidden="true"
        >
          <span /><span />
        </div>
      )}
      {uiEffectsEnabled && connectionRipple && (
        <div
          key={`source-${connectionRipple.key}`}
          className={styles.connectionLaunch}
          style={{
            left: connectionRipple.sourceX,
            top: connectionRipple.sourceY,
            '--ripple-color': connectionRipple.color,
          } as React.CSSProperties}
          aria-hidden="true"
        >
          <span />
          <span />
        </div>
      )}
      {spliceCue && (
        <div
          className={styles.spliceCue}
          style={{
            left: spliceCue.x,
            top: spliceCue.y,
            '--cue-color': spliceCue.color,
          } as React.CSSProperties}
          role="status"
        >
          <span className={styles.spliceCueDot} />
          Release to insert {spliceCue.label}
        </div>
      )}
      {collectionDropCue && (
        <div
          className={styles.spliceCue}
          style={{
            left: collectionDropCue.x,
            top: collectionDropCue.y,
            '--cue-color': 'var(--accent-ui)',
          } as React.CSSProperties}
          role="status"
        >
          <span className={styles.spliceCueDot} />
          Release to add to collection
        </div>
      )}
      <ReactFlow
        nodes={accessibleNodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={handleConnect}
        onConnectStart={onConnectStart}
        onClickConnectStart={onClickConnectStart}
        onClickConnectEnd={onClickConnectEnd}
        onDelete={announceDeletion}
        onConnectEnd={onConnectEnd}
        onReconnectStart={onReconnectStart}
        onReconnect={onReconnect}
        onReconnectEnd={onReconnectEnd}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onNodeClick={onNodeClick}
        onNodeDoubleClick={onNodeDoubleClick}
        onNodeContextMenu={onNodeContextMenu}
        onPaneContextMenu={onPaneContextMenu}
        onPaneClick={onPaneClick}
        onMoveStart={handleMoveStart}
        onMoveEnd={handleMoveEnd}
        onInit={publishCenter}
        isValidConnection={isValidConnection}
        zoomOnDoubleClick={false}
        snapToGrid
        snapGrid={SNAP_GRID}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        defaultViewport={initialViewport ?? undefined}
        fitView={!initialViewport}
        fitViewOptions={fitViewOptions}
        deleteKeyCode={['Delete', 'Backspace']}
        // React Flow listens for Delete on the whole document: with a dialog or
        // menu in front (a button focused), the key must not delete nodes behind it.
        onBeforeDelete={refuseDeleteBehindLayer}
        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"
        style={{ background: 'var(--bg-primary)' }}
        defaultEdgeOptions={{ type: 'glowEdge' }}
        proOptions={{ hideAttribution: true }}
        aria-label="Node graph editor"
        tabIndex={-1}
        onKeyDownCapture={onCanvasKeyDownCapture}
      >
        {uiEffectsEnabled && (
          <div className={styles.atmosphere} aria-hidden="true">
            <div ref={cursorWake} className={styles.cursorWake} />
          </div>
        )}
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="rgba(255,255,255,0.06)"
        />
        <Controls
          className={styles.controls}
          style={{ background: 'var(--bg-panel)', border: '1px solid var(--line)' }}
          showFitView={false}
          fitViewOptions={fitViewOptions}
        >
          <ControlButton
            className={styles.fitFrameButton}
            onClick={() => { void fitFrame() }}
            title="Fit frame"
            aria-label="Fit frame"
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M10 5H5v5h2V7h3V5Zm12 0v2h3v3h2V5h-5ZM7 22H5v5h5v-2H7v-3Zm20 0h-2v3h-3v2h5v-5Z" />
            </svg>
          </ControlButton>
          <ControlButton
            className={styles.tidyButton}
            onClick={() => runTidy()}
            title="Tidy: auto-arrange nodes into tidy columns (select 2+ nodes to tidy just those)"
            aria-label="Tidy graph layout"
          >
            <Icon name="grid" />
          </ControlButton>
        </Controls>
        {showMinimap && (
          <MiniMap
            nodeColor={minimapNodeColor}
            nodeStrokeWidth={0}
            maskColor="color-mix(in srgb, var(--bg-deep) 70%, transparent)"
            style={{ width: MINIMAP_WIDTH, height: 150, background: 'var(--bg-panel)', border: '1px solid var(--line)' }}
            className={styles.minimap}
            onClick={onMiniMapClick}
          />
        )}
      </ReactFlow>
      {contextMenu && (
        <NodeContextMenu
          nodeId={contextMenu.nodeId}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      )}
      {canvasMenu && (
        <CanvasContextMenu
          x={canvasMenu.x}
          y={canvasMenu.y}
          flowPosition={{ x: canvasMenu.fx, y: canvasMenu.fy }}
          connectFrom={canvasMenu.connectFrom}
          startInPicker={canvasMenu.picker}
          onPlaced={(nodeId, handleId, flow) =>
            anchorHandleToDrop(nodeId, handleId, flow, canvasMenu.connectFrom?.nodeId)
          }
          onClose={() => setCanvasMenu(null)}
        />
      )}
    </div>
  )
}

async function refuseDeleteBehindLayer(): Promise<boolean> {
  return !hasOpenEscapeLayer()
}

export default function NodeGraphCanvas() {
  return (
    <ReactFlowProvider>
      <NodeGraphCanvasInner />
    </ReactFlowProvider>
  )
}
