/*
 * What making a wire does beyond adding the edge: exclusive sibling inputs,
 * adopted pins and controls, button banks, and the wire's colour.
 * Split from graphStore.ts, which still exports the public names.
 */
import { type Connection, addEdge } from '@xyflow/react'
import { portColor } from './nodeLibrary'
import { controllableInputsFor } from './propertyInputs'
import { outputForm } from './output/ledOutputForm'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { boardIdOf, boardNodesIn, boardPartition, primaryBoardId } from '../build/boardPartition'
import { boardFqbn, boardFqbnTargets } from '../build/boardUploadTargets'
import { useProjectStore } from './projectStore'
import { useUiStore } from './uiStore'
import { type DisplayDocument, type DisplayDocumentRegistry } from './displays/displayDocument'
import { parseDisplayWidgetPortId } from './displays/displayRegistry'
import { adoptedControlProperties, displayControlIsUnconfigured } from './player/wireFirstControls'
import { useUploadStore } from './upload/uploadStore'
import { assignPartPins } from '../build/parts/partPinAssignment'
import {
  BUTTON_BANK_ADD_HANDLE,
  buttonBankHandle,
  buttonBankOutputs,
  nextButtonBankEntryId,
  normalizeButtonBankEntries,
} from './player/buttonBank'
import {
  normalizeWebRemoteControls,
  parseWebRemotePortId,
  patchWebRemoteControl,
  WEB_REMOTE_NODE_TYPE,
} from './peripherals/webRemote'
import { webRemoteWiredStart } from './peripherals/webRemoteWiredStart'
import { partDerivedInputs } from '../build/parts/partPorts'
import { type GraphState, ROOT_GRAPH_ID, type StudioEdge, type StudioNode, type StudioNodeData } from './graphStoreTypes'
import { syncDisplayNodesInContent, withDisplaysResynced, withRemoteStartsInDocuments } from './displayNodeSync'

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
export function withAdoptedMirrorPin(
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
  // Only an output on the same board can share a GPIO line: two controllers
  // showing one pattern each keep the pin their own run is wired to.
  const boardIds = new Set(boardNodesIn(nodes).map((board) => board.id))
  const boardOf = (node: StudioNode) => boardIdOf(node, primaryBoardId(nodes), boardIds)
  const sibling = nodes.find((node) => {
    if (node.id === target.id || node.data.nodeType !== 'MatrixOutput') return false
    if (boardOf(node) !== boardOf(target)) return false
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
 * already chose is kept, and only number controls and
 * Toggles take one.
 */
export function withRemoteControlStart(nodes: StudioNode[], connection: Connection): StudioNode[] {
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
export const EXCLUSIVE_SIBLING_INPUT: Record<string, string> = {}

/**
 * Land a resolved connection: grow a Button Bank row if that is what the
 * source end is, replace whatever held the input, and draw the noodle.
 */
export function completeConnection(s: GraphState, connection: Connection): Partial<GraphState> {
  const grown = materializeButtonBankConnection(s.nodes, connection, s.edges)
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
  const pinned = withAdoptedMirrorPin(grown.nodes, edges, resolved)
  const nodes = withRemoteControlStart(pinned, resolved)
  // Page designs belong to the main graph, and hold the start as well.
  const displayDocuments = nodes !== pinned && s.activeGraphId === ROOT_GRAPH_ID
    ? withRemoteStartsInDocuments(nodes, s.displayDocuments)
    : s.displayDocuments
  const adopted = withAdoptedDisplayControl(
    { ...s, displayDocuments },
    nodes,
    edges,
    resolved,
  )
  return resolved.targetHandle === 'display' ? withDisplaysResynced(s, adopted) : adopted
}

export function materializeButtonBankConnection(
  nodes: StudioNode[],
  connection: Connection,
  edges: StudioEdge[] = [],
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
  // The bank's own board: its safe pins, its FQBN, and only the pins used on it.
  const boardId = boardIdOf(source, primaryBoardId(nodes))
  const own = boardPartition(nodes, edges, boardId).nodes
  const profile = selectedPhysicalBoardProfile(own)
  const selectedFqbn = useUploadStore.getState().selectedFqbn
  const { currentProjectId, projects } = useProjectStore.getState()
  const targets = boardFqbnTargets(nodes, projects.find((project) => project.id === currentProjectId)?.uploadTargets,
    useUiStore.getState().activeBoardId, selectedFqbn)
  const fqbn = boardFqbn(nodes, targets, boardId, selectedFqbn)
  const assigned = assignPartPins(
    profile,
    fqbn,
    own,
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

export function edgeStrokeForPort(node: StudioNode | undefined, handleId: string | undefined): string {
  if (!node || !handleId) return '#00bfff'
  const data = node.data as StudioNodeData & {
    inputs?: { id: string; dataType: string }[]
    outputs?: { id: string; dataType: string }[]
  }
  const port = [...(data.outputs ?? []), ...(data.inputs ?? [])].find((p) => p.id === handleId)
  return portColor(port?.dataType ?? 'float')
}
