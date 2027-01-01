/*
 * Pure helpers the store's actions use on nodes and edges: loading, ids,
 * layout, equality, removal and the property edits with side effects.
 * Split from graphStore.ts, which still exports the public names.
 */
import type { NodeCategory } from '../types'
import { normalizeExposedInputs } from './propertyInputs'
import { orderPorts } from '../utils/portOrder'
import { applyLedProductEdit, reconcileLedProduct } from './output/ledProduct'
import { dataRateAfterChipsetChange } from '../build/ledDrivers'
import { isHardwareOnlyNodeType } from '../build/hardware'
import { type PerformanceDeckConfig } from './player/performanceDeck'
import { DEFAULT_PARTICLE_BURSTS, legacyBeatFlashes } from './player/performanceAccents'
import { buttonBankOutputs } from './player/buttonBank'
import { irRemoteHandlesFromEdges, irRemoteOutputs, normalizeIrRemoteButtons, type IrRemoteButton } from './peripherals/irRemote'
import { normalizeWebRemoteControls, WEB_REMOTE_NODE_TYPE, webRemoteOutputs } from './peripherals/webRemote'
import { withWiredWebRemoteStarts } from './peripherals/webRemoteWiredStart'
import { syncAutomaticStereoVuLedCounts, VU_LED_COUNT_CUSTOM_KEY } from './audio/stereoVuSizing'
import { i2cAddressAfterPartChange } from '../build/parts/partI2cAddress'
import { touchPadPartThresholds } from './peripherals/touchPad'
import { PWM_STRIPS_PROPERTY, pwmLoadType, pwmStripSettings } from './peripherals/pwmLedLoad'
import { keepsSavedPorts, partDerivedInputs, partDerivedOutputs } from '../build/parts/partPorts'
import { retargetMathOperands } from '../nodes/math/mathIdentity'
import {
  type GraphContent,
  type GraphState,
  ROOT_GRAPH_ID,
  type StudioEdge,
  type StudioNode,
  type StudioNodeData,
} from './graphStoreTypes'
import { editedWithRoot, editNodeIn, rootGraphNodes } from './rootGraphScope'
import { isPhoneLiveInput } from './displays/phoneLive'
import { displayDocumentsForMountedPanel, LIBRARY_DEF, withDisplaysResynced } from './displayNodeSync'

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

// Reload library-backed nodes from the current node library so categories,
// labels, and port definitions stay canonical across save/load. Programmatic
// group-family nodes keep their saved shape.
export function normalizeLoadedGraph(nodes: StudioNode[], edges: StudioEdge[]): { nodes: StudioNode[]; edges: StudioEdge[] } {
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
    // The Beat Flash checkbox became the Beat Flashes share, and Particle
    // Bursts joined it: a save from before gets both, with off meaning none.
    if (nodeType === 'PerformanceGenerator' && properties.beatFlashes === undefined) {
      const { beatFlash, ...rest } = properties
      properties = {
        ...rest,
        beatFlashes: legacyBeatFlashes(beatFlash),
        particleBursts: rest.particleBursts ?? DEFAULT_PARTICLE_BURSTS,
      }
    }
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
    // saved ports are kept as they are (build/parts/partResolution.ts). So are
    // the inputs of a Web Remote with a page design, which the library does not
    // know: the load reads them off the design next.
    const savedInputs = Array.isArray(data.inputs) ? data.inputs : undefined
    const designed = nodeType === WEB_REMOTE_NODE_TYPE && Boolean(properties.displayId)
    const inputs = (designed || keepsSavedPorts(nodeType, properties)) && savedInputs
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
    // A remote saved before its Toggles kept a start would open switched off.
    nodes: [...withWiredWebRemoteStarts(syncAutomaticStereoVuLedCounts(normalizedNodes), edges, { missingOnly: true })],
    edges: edges.map((e) => ({ ...e })),
  }
}

export function removeNodeAndEdges(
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

// Walk edges left-to-right and shift any target that crowds its source rightward
// to restore MIN_NODE_GAP. "Crowds" means too close horizontally *and*
// overlapping vertically — so a pair you've deliberately stacked vertically (a
// long noodle dropping down a column) is left alone; only genuinely cramped /
// overlapping connected nodes move. We only ever push right and process sources
// in x order, so one pass cascades down a chain and always terminates. X is
// snapped to the 20px canvas grid.
//
// A reading wired back to a Web Remote's page never pushes the remote: it comes
// from something the remote usually sits left of.
export function spreadNodesByEdges(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  const x = new Map(nodes.map((n) => [n.id, n.position.x]))
  const y = new Map(nodes.map((n) => [n.id, n.position.y]))
  const w = new Map(nodes.map((n) => [n.id, n.measured?.width ?? DEFAULT_NODE_W]))
  const h = new Map(nodes.map((n) => [n.id, n.measured?.height ?? DEFAULT_NODE_H]))
  const typeOf = new Map(nodes.map((n) => [n.id, n.data.nodeType]))
  const ordered = edges
    .filter((e) => !isPhoneLiveInput(typeOf.get(e.target), e.targetHandle))
    .sort((a, b) => (x.get(a.source!) ?? 0) - (x.get(b.source!) ?? 0))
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

export function studioNodeType(node: StudioNode | undefined): string {
  return String(node?.data.nodeType ?? '')
}

export function uniqueId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 1
  while (used.has(candidate)) candidate = `${base}-${suffix++}`
  used.add(candidate)
  return candidate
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

export function nodesEqualIgnoringSelection(a: StudioNode[], b: StudioNode[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((n, i) => nodeEqualIgnoringSelection(n, b[i]))
}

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

export function editIrRemote(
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

export function editNodePropertyAndSyncVu(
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
