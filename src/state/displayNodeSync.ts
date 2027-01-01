/*
 * Keeping display nodes in step with their documents and panels: derived
 * ports, a Web Remote's controls, the display projection, and document ids on
 * duplicate and prune.
 * Split from graphStore.ts, which still exports the public names.
 */
import type { NodePort } from '../types'
import { NODE_LIBRARY } from './nodeLibrary'
import { type DisplayDocument, type DisplayDocumentRegistry } from './displays/displayDocument'
import {
  displayDocumentInputPorts,
  displayDocumentPorts,
  displayDocumentTouchOutputPorts,
  displayWidgetSources,
  TOUCH_CONTROL_ADD_DATA_TYPE,
  TOUCH_CONTROL_ADD_HANDLE,
  TOUCH_CONTROL_ADD_LABEL,
} from './displays/displayRegistry'
import { tftControllerForProps } from './nodeLibrary'
import { resizeDisplayDocument } from './displays/displayEditor'
import { mountedPanelGeometry, namedDesign, namedDesignId, panelsNamingDocument } from './displays/mountedDisplays'
import { patchPhoneControl, phoneDocumentControls } from './displays/phoneDocument'
import { PHONE_LIVE_LIMITS, phoneLiveInputs, phoneLiveItems, phoneLiveSources, phoneWireRefusal } from './displays/phoneLive'
import { normalizeWebRemoteControls, WEB_REMOTE_NODE_TYPE, webRemoteOutputs } from './peripherals/webRemote'
import { orderPorts } from '../utils/portOrder'
import { displayHasTouch } from '../build/parts/partCatalogue'
import { DISPLAY_SOURCE_NODE_TYPES } from './displays/displaySignal'
import { shownDesignId, asTransportDisplayLayout, transportLayoutForKind } from './displays/transportDisplay'
import { asTftRotation } from './displays/tftSurface'
import {
  transportTouchActions, TRANSPORT_TOUCH_ACTION_TYPES, TRANSPORT_TOUCH_ACTION_LABELS, type TransportTouchAction,
} from './displays/transportTouch'
import { hasUnknownPart } from '../build/parts/partResolution'
import { type GraphContent, type GraphState, type StudioEdge, type StudioNode } from './graphStoreTypes'
import { rootGraphEdges, rootGraphNodes, withRootContent } from './rootGraphScope'

// Library definitions by type, for refreshing saved nodes on load.
export const LIBRARY_DEF = new Map(NODE_LIBRARY.map((def) => [def.type, def]))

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
export function displayDocumentsForMountedPanel(
  nodes: StudioNode[],
  documents: DisplayDocumentRegistry,
  panelId: string,
): DisplayDocumentRegistry {
  const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  if (!panel) return documents
  const displayId = namedDesignId(panel)
  const document = namedDesign(panel, documents)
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
 * Node types whose ports are derived onto the node rather than declared in the
 * library, and so must be read from `node.data`, never from `NODE_LIBRARY`.
 *
 * Exactly the branches of `syncDisplayNodesInContent` below: a panel gains
 * one input per widget its screen design draws, the Touch node paired with
 * it gains one output per widget a finger can operate, and a Web Remote gains
 * one output per control, from its page design when it has one, and one input
 * per live item that design draws. Reading the
 * library for any of them shows only what was declared — for a Touch node that is the `controls`
 * bundle alone, so every named control a screen design publishes is invisible
 * on the canvas while being present in the saved file, wired correctly by the
 * store, and honoured by the generators. Derived rather than listed per reader,
 * because the outputs half arrived only when touch became its own node and the
 * canvas was not taught.
 */
export function hasDerivedDisplayPorts(nodeType: string): boolean {
  return nodeType === 'TransportDisplay' || nodeType === 'TouchInput' || nodeType === WEB_REMOTE_NODE_TYPE
}

/**
 * A Web Remote with the controls its page design holds, placed or not, and the
 * inputs of its live items, in widget order. One direction only, as a panel's
 * `widgetSources` below. The order Tidy gave its sockets is kept while they
 * stay the same ones. `withLiveItems` adds what depends on the wires.
 */
function withPageDesign(node: StudioNode, document: DisplayDocument): StudioNode {
  const controls = phoneDocumentControls(document)
  const held = normalizeWebRemoteControls(node.data.properties.controls)
  const sameControls = held.length === controls.length && held.every(({ id }, index) => id === controls[index].id)
  const outputs = webRemoteOutputs(controls)
  const inputs = phoneLiveInputs(document)
  const heldInputs = (node.data.inputs as NodePort[] | undefined) ?? []
  const sameInputs = heldInputs.length === inputs.length
    && inputs.every(({ id }) => heldInputs.some((port) => port.id === id))
  return {
    ...node,
    data: {
      ...node.data,
      properties: { ...node.data.properties, controls, widgetSources: phoneLiveSources(document) },
      inputs: sameInputs ? orderPorts(inputs, heldInputs) : inputs,
      outputs: sameControls ? orderPorts(outputs, node.data.outputs as NodePort[] | undefined) : outputs,
    },
  }
}

/** The inputs of a node that have a wire. */
function wiredInputs(nodeId: string, edges: readonly StudioEdge[]): ReadonlySet<string> {
  return new Set(edges.flatMap((edge) => (edge.target === nodeId && edge.targetHandle ? [edge.targetHandle] : [])))
}

/**
 * Why a Web Remote's page cannot take this wire (`phoneWireRefusal`), or null
 * when it can and for any other node. `moving` is the wire a reconnection
 * lifts, which no longer counts where it was.
 */
export function pageWireRefusal(
  content: GraphContent,
  documents: DisplayDocumentRegistry,
  connection: { target: string | null; targetHandle?: string | null },
  moving?: string,
): string | null {
  const target = content.nodes.find((node) => node.id === connection.target)
  if (target?.data.nodeType !== WEB_REMOTE_NODE_TYPE) return null
  const document = namedDesign(target, documents)
  return document
    ? phoneWireRefusal(document, connection.targetHandle ?? '',
      wiredInputs(target.id, content.edges.filter((edge) => edge.id !== moving)))
    : null
}

/**
 * The page designs holding the starts their remotes' controls were just given
 * by a wire (`withRemoteControlStart`, `withWiredWebRemoteStarts`). Without
 * this the next projection would take them off again. A start the design
 * already has stays. Returns `documents` itself when nothing changes.
 */
export function withRemoteStartsInDocuments(
  nodes: readonly StudioNode[],
  documents: DisplayDocumentRegistry,
): DisplayDocumentRegistry {
  let next = documents
  for (const node of nodes) {
    if (node.data.nodeType !== WEB_REMOTE_NODE_TYPE) continue
    const document = namedDesign(node, next)
    if (!document) continue
    const starts = new Map(normalizeWebRemoteControls(node.data.properties.controls)
      .map((control) => [control.id, control]))
    let page = document
    for (const control of phoneDocumentControls(document)) {
      const start = starts.get(control.id)
      if (start?.type !== control.type || start.properties.initial === undefined
        || control.properties.initial !== undefined) continue
      page = patchPhoneControl(page, control.id, { properties: { initial: start.properties.initial } })
    }
    if (page !== document) next = { ...next, [namedDesignId(node)]: page }
  }
  return next
}

/**
 * The root graph as loaded, without a `displayId` the node cannot use: a panel
 * naming a phone page, or a Web Remote naming a screen design or a page that
 * is gone. The remote keeps its controls and serves its list.
 */
export function withoutUnusableDesigns(content: GraphContent, documents: DisplayDocumentRegistry): GraphContent {
  const nodes = content.nodes.map((node) => {
    // A panel naming a missing design is left as it was saved.
    if (node.data.nodeType === WEB_REMOTE_NODE_TYPE || namedDesign(node, documents)
      || !documents[namedDesignId(node)]) return node
    const properties = { ...node.data.properties }
    delete properties.displayId
    return { ...node, data: { ...node.data, properties } }
  })
  return withoutPhoneDesigns({ nodes, edges: content.edges }, (node) => !namedDesign(node, documents))
}

/** What ties a Web Remote to this project's designs and graph. */
const PHONE_DESIGN_PROPERTIES = ['displayId', 'phoneLive', 'widgetSources'] as const

/**
 * A Web Remote as it goes where designs cannot: into a group or a shared
 * pattern. It keeps its controls and serves its list page. Returns `node`
 * itself when there is nothing to take off.
 */
export function withoutPhoneDesign(node: StudioNode): StudioNode {
  if (node.data?.nodeType !== WEB_REMOTE_NODE_TYPE) return node
  const held = node.data.properties as Record<string, unknown> | undefined
  if (!held || !PHONE_DESIGN_PROPERTIES.some((key) => key in held)) return node
  const properties = { ...held }
  for (const key of PHONE_DESIGN_PROPERTIES) delete properties[key]
  const inputs = [...(LIBRARY_DEF.get(WEB_REMOTE_NODE_TYPE)?.inputs ?? [])]
  return { ...node, data: { ...node.data, properties, inputs } }
}

/** `withoutPhoneDesign` over a graph, or the nodes of it `which` picks,
 *  dropping the wires into the inputs that go with it. */
export function withoutPhoneDesigns(
  content: GraphContent,
  which: (node: StudioNode) => boolean = () => true,
): GraphContent {
  const nodes = content.nodes.map((node) => (which(node) ? withoutPhoneDesign(node) : node))
  const inputs = new Map(nodes
    .filter((node, index) => node !== content.nodes[index])
    .map((node) => [node.id, new Set((node.data.inputs as NodePort[]).map((port) => port.id))]))
  if (inputs.size === 0) return content
  return {
    nodes,
    edges: content.edges.filter((edge) => inputs.get(edge.target)?.has(edge.targetHandle ?? '') ?? true),
  }
}

/** Keep a panel's React Flow port metadata and cables derived
 * from its document. A document edit and any cable cleanup must land in the
 * same store write so undo can never restore one without the other. */
export function syncDisplayNodesInContent(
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
  // Handles of the controls and live items each designed remote's page no
  // longer has, or has as another type. Only wires on those go.
  const lostPagePorts = new Map<string, Record<'inputs' | 'outputs', (handle: string) => boolean>>()
  const nodes = content.nodes.map((node) => {
    if (node.data.nodeType === WEB_REMOTE_NODE_TYPE) {
      const document = namedDesign(node, documents)
      // What a page that is gone left on the node goes with it.
      if (!document && !('phoneLive' in node.data.properties)) return node
      const projected = document ? withPageDesign(node, document) : withoutPhoneDesign(node)
      const lost = (side: 'inputs' | 'outputs') => {
        const types = (entry: StudioNode) => new Map(
          ((entry.data[side] as NodePort[] | undefined) ?? []).map((port) => [port.id, port.dataType]))
        const before = types(node)
        const after = types(projected)
        return (handle: string) => !after.has(handle)
          || (before.has(handle) && before.get(handle) !== after.get(handle))
      }
      lostPagePorts.set(node.id, { inputs: lost('inputs'), outputs: lost('outputs') })
      return projected
    }
    const library = LIBRARY_DEF.get(node.data.nodeType)
    let ports: { inputs: NodePort[]; outputs: NodePort[] } | null = null
    let properties = node.data.properties
    if (node.data.nodeType === 'TransportDisplay') {
      const displayId = namedDesignId(node)
      const document = namedDesign(node, documents)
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
      const document = namedDesign(panel, documents)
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
      if (panel && !shownDesignId(panel.data.properties)
        && hasUnknownPart('TransportDisplay', panel.data.properties)) {
        // A panel part this version does not have is held exactly as saved
        // (build/parts/partResolution.ts): what it can touch cannot be worked
        // out, so every control saved or wired keeps its output.
        const used = new Set([
          ...((node.data.outputs as NodePort[] | undefined) ?? []).map((port) => port.id),
          ...content.edges.filter((e) => e.source === node.id).map((e) => e.sourceHandle ?? ''),
        ])
        for (const action of Object.keys(TRANSPORT_TOUCH_ACTION_TYPES) as TransportTouchAction[]) {
          if (!used.has(action)) continue
          fixedControlPorts.push({
            id: action,
            label: TRANSPORT_TOUCH_ACTION_LABELS[action],
            dataType: TRANSPORT_TOUCH_ACTION_TYPES[action],
          })
        }
      } else if (panel && !shownDesignId(panel.data.properties)) {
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
  if (portsByNode.size === 0 && lostPagePorts.size === 0) return content
  const edges = content.edges.filter((edge) => {
    if (lostPagePorts.get(edge.source)?.outputs(edge.sourceHandle ?? '')) return false
    if (lostPagePorts.get(edge.target)?.inputs(edge.targetHandle ?? '')) return false
    const source = portsByNode.get(edge.source)
    if (source && (source.changedOutputTypes.has(edge.sourceHandle ?? '')
      || !source.ports.outputs.some((port) => port.id === edge.sourceHandle))) return false
    const target = portsByNode.get(edge.target)
    if (target && (target.changedInputTypes.has(edge.targetHandle ?? '')
      || !target.ports.inputs.some((port) => port.id === edge.targetHandle))) return false
    return true
  })
  // A Text is a live item while it is wired, so the wires are settled first.
  return { nodes: nodes.map((node) => withLiveItems(node, documents, edges)), edges }
}

/** A designed Web Remote with its list of live items read again from the wires it has. */
function withLiveItems(node: StudioNode, documents: DisplayDocumentRegistry, edges: readonly StudioEdge[]): StudioNode {
  const document = node.data.nodeType === WEB_REMOTE_NODE_TYPE ? namedDesign(node, documents) : undefined
  if (!document) return node
  const phoneLive = phoneLiveItems(document, wiredInputs(node.id, edges))
  return { ...node, data: { ...node.data, properties: { ...node.data.properties, phoneLive } } }
}

/**
 * Re-derive panel and Touch ports after a write that changed what they are
 * derived from: a panel's properties (its layout, design or part) or the wire
 * into its Display input. A Touch node's fixed-layout outputs follow both, and
 * validation, the board link and the generators read those outputs, so a
 * stale list reported a Fixed Transport panel as publishing no control.
 */
export function withDisplaysResynced(s: GraphState, next: Partial<GraphState>): Partial<GraphState> {
  const merged = { ...s, ...next }
  const root = syncDisplayNodesInContent(
    { nodes: rootGraphNodes(merged), edges: rootGraphEdges(merged) },
    merged.displayDocuments,
  )
  return { ...next, ...withRootContent(merged, root) }
}

/**
 * `next` with the display nodes re-derived when it adds, moves or removes a
 * wire they are derived from: one into a panel's Display input, or into any
 * input of a Web Remote's page, whose Text is a live item while it is wired.
 */
export function withRewiredDisplays(s: GraphState, next: Partial<GraphState>): Partial<GraphState> {
  const merged = { ...s, ...next }
  const before = rootGraphEdges(s)
  const after = rootGraphEdges(merged)
  if (before === after) return next
  const wire = (edge: StudioEdge) => `${edge.source}\n${edge.sourceHandle}\n${edge.target}\n${edge.targetHandle}`
  const changed = (from: readonly StudioEdge[], to: readonly StudioEdge[]) => {
    const kept = new Set(to.map(wire))
    return from.filter((edge) => !kept.has(wire(edge)))
  }
  const nodes = new Map(rootGraphNodes(merged).map((node) => [node.id, node]))
  const derives = (edge: StudioEdge) => {
    const target = nodes.get(edge.target)
    return target?.data.nodeType === WEB_REMOTE_NODE_TYPE
      ? namedDesign(target, merged.displayDocuments) !== undefined
      : target?.data.nodeType === 'TransportDisplay' && edge.targetHandle === 'display'
  }
  return [...changed(before, after), ...changed(after, before)].some(derives) ? withDisplaysResynced(s, next) : next
}

/** Rebase one graph projection while keeping Display node ports derived from
 * `documents`. Ordinary edges come from `content`; edges incident to the
 * selected Display nodes come from `displayEdgeSource`, so the caller can
 * choose whether graph history or display history owns that part of a step.
 *
 * A Web Remote's wires are drawn on the canvas like any other node's, so they
 * come from `content` too. Only a step of its own page's history
 * (`displayId`) brings wires from `displayEdgeSource`: those of the controls
 * and live items it brings back. An input takes one wire, and `content`'s is the
 * one kept. A wire the page has no room for is left out (`withinLiveLimit`),
 * and `leftOut` names it. */
export function syncDisplayProjection(
  content: GraphContent,
  documents: DisplayDocumentRegistry,
  displayEdgeSource: GraphContent,
  displayId?: string,
): GraphContent & { leftOut: string[] } {
  // The panel carrying this design, plus the Touch node that publishes that
  // panel's widget controls: their document-derived ports and cables are what
  // a display-history step owns.
  const displayNodeIds = new Set(content.nodes
    .filter((node) => node.data.nodeType === 'TransportDisplay'
      && (displayId === undefined || namedDesignId(node) === displayId))
    .map((node) => node.id))
  for (const node of content.nodes) {
    if (node.data.nodeType !== 'TouchInput') continue
    if (displayNodeIds.has(String(node.data.properties.panelId ?? ''))) displayNodeIds.add(node.id)
  }
  const remotePorts = new Map(content.nodes
    .filter((node) => displayId !== undefined && node.data.nodeType === WEB_REMOTE_NODE_TYPE
      && namedDesignId(node) === displayId)
    .map((node) => [node.id, new Set([node.data.inputs, node.data.outputs]
      .flatMap((ports) => ((ports as NodePort[] | undefined) ?? []).map((port) => port.id)))]))
  const usesReturnedPort = (edge: StudioEdge) => (
    remotePorts.get(edge.source)?.has(edge.sourceHandle ?? '') === false
    || remotePorts.get(edge.target)?.has(edge.targetHandle ?? '') === false)
  const contentNodeIds = new Set(content.nodes.map((node) => node.id))
  const contentEdgeIds = new Set(content.edges.map((edge) => edge.id))
  const touchesDisplay = (edge: StudioEdge) => (
    displayNodeIds.has(edge.source) || displayNodeIds.has(edge.target)
  )
  const belongsToContent = (edge: StudioEdge) => (
    contentEdgeIds.has(edge.id)
      || (contentNodeIds.has(edge.source) && contentNodeIds.has(edge.target))
  )
  const own = content.edges.filter((edge) => !touchesDisplay(edge))
  const inputOf = (edge: StudioEdge) => `${edge.target}\n${edge.targetHandle ?? ''}`
  const taken = new Set(own.map(inputOf))
  const edges = [
    ...own,
    ...displayEdgeSource.edges.filter((edge) => (touchesDisplay(edge) || usesReturnedPort(edge))
      && belongsToContent(edge) && !taken.has(inputOf(edge))),
  ]
  // A graph step is laid over the present, a display step under it.
  const present = displayId === undefined ? displayEdgeSource : content
  const kept = withinLiveLimit(content, displayEdgeSource, edges, documents, present.edges)
  const keptIds = new Set(kept.map((edge) => edge.id))
  return {
    ...syncDisplayNodesInContent({ nodes: content.nodes, edges: kept }, documents),
    leftOut: edges.filter((edge) => !keptIds.has(edge.id)).map((edge) => edge.id),
  }
}

/**
 * `edges` for a step that pairs one side's wires with the other's page, less
 * those that would put a page past its live items: a Text wired on one side
 * and a widget added on the other can each fit alone. A wire the step brings
 * back goes before one in the `present`, the last drawn first. A page either
 * side already had past the limit, as an edited file may be, keeps its own count.
 */
function withinLiveLimit(
  content: GraphContent,
  other: GraphContent,
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
  present: readonly StudioEdge[],
): StudioEdge[] {
  const presentIds = new Set(present.map((edge) => edge.id))
  const heldBy = (node: StudioNode | undefined) => (
    (node?.data.properties.phoneLive as readonly unknown[] | undefined)?.length ?? 0)
  let kept = edges
  for (const node of content.nodes) {
    const document = node.data.nodeType === WEB_REMOTE_NODE_TYPE ? namedDesign(node, documents) : undefined
    if (!document) continue
    const limit = Math.max(PHONE_LIVE_LIMITS.items, heldBy(node), heldBy(other.nodes.find(({ id }) => id === node.id)))
    const count = (wires: readonly StudioEdge[]) => phoneLiveItems(document, wiredInputs(node.id, wires)).length
    const into = kept.filter((edge) => edge.target === node.id).reverse()
    const leaving = [
      ...into.filter((edge) => !presentIds.has(edge.id)), ...into.filter((edge) => presentIds.has(edge.id))]
    for (const edge of leaving) {
      const held = count(kept)
      if (held <= limit) break
      const without = kept.filter((wire) => wire !== edge)
      // A wire into any other widget frees nothing.
      if (count(without) < held) kept = without
    }
  }
  return kept
}

/** Display documents are the persisted payload of physical Display parts and
 * of Web Remotes with a page design. A loaded workspace may predate that
 * ownership rule or contain a partially exported part, so discard registry
 * entries that no root-scoped node of either kind can resolve. Live creation
 * deliberately does not use this helper: adding a part and its initial
 * document spans two store actions. */
export function pruneOrphanDisplayDocuments(
  documents: DisplayDocumentRegistry,
  rootNodes: StudioNode[],
): DisplayDocumentRegistry {
  const owned = new Set(rootNodes.map(namedDesignId))
  const entries = Object.entries(documents).filter(([displayId]) => owned.has(displayId))
  return entries.length === Object.keys(documents).length ? documents : Object.fromEntries(entries)
}

export function freshDocumentId(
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

/** Copied Touch nodes point at the copy of their panel when it came along. */
export function withCopiedPanels(nodes: StudioNode[], idMap: ReadonlyMap<string, string>): StudioNode[] {
  return nodes.map((node) => {
    const panelId = node.data.nodeType === 'TouchInput'
      ? idMap.get(String(node.data.properties.panelId ?? ''))
      : undefined
    return panelId
      ? { ...node, data: { ...node.data, properties: { ...node.data.properties, panelId } } }
      : node
  })
}

/**
 * Copied nodes with the wires between them: without those into an input a Web
 * Remote lost by being copied without its page, and with the live items of a
 * page read again from the wires that came along.
 */
export function withCopiedWires(content: GraphContent, documents: DisplayDocumentRegistry): GraphContent {
  const listInputs = new Map(content.nodes
    .filter((node) => node.data.nodeType === WEB_REMOTE_NODE_TYPE)
    .map((node) => [node.id, new Set((node.data.inputs as NodePort[]).map((port) => port.id))]))
  const edges = content.edges.filter((edge) => listInputs.get(edge.target)?.has(edge.targetHandle ?? '') ?? true)
  return { nodes: content.nodes.map((node) => withLiveItems(node, documents, edges)), edges }
}

export function duplicateNodeDocument(
  node: StudioNode,
  newId: string,
  documents: DisplayDocumentRegistry,
  /** False when the project has no room for another page: a remote is then copied as a list. */
  pageRoom = true,
): { node: StudioNode; document?: DisplayDocument } {
  // Duplicating a panel duplicates the screen drawn on it: the design belongs
  // to the panel, so a copy of the panel is a copy of the screen, with widgets
  // of its own rather than two panels arguing over one set. The same goes for
  // a Web Remote and its page.
  const isRemote = node.data.nodeType === WEB_REMOTE_NODE_TYPE
  if (isRemote ? !namedDesignId(node) : node.data.nodeType !== 'TransportDisplay') return { node: { ...node, id: newId } }
  const source = isRemote && !pageRoom ? undefined : namedDesign(node, documents)
  const document = source ? { ...structuredClone(source), displayId: newId } : undefined
  if (isRemote) {
    // With no page to copy, the controls come along as a list.
    if (!document) return { node: withoutPhoneDesign({ ...node, id: newId }) }
    const copy = { ...node, id: newId, data: { ...node.data, properties: { ...node.data.properties, displayId: newId } } }
    return { node: withPageDesign(copy, document), document }
  }
  const ports = document ? displayDocumentPorts(document) : { inputs: [], outputs: [] }
  const library = LIBRARY_DEF.get('TransportDisplay')
  // With no design to copy, the panel has none: an id naming no document
  // would stop a design being started on it.
  const properties = { ...node.data.properties, displayId: newId }
  if (!document) Reflect.deleteProperty(properties, 'displayId')
  return {
    node: {
      ...node,
      id: newId,
      data: {
        ...node.data,
        properties,
        inputs: [...(library?.inputs ?? []), ...ports.inputs],
        outputs: [...(library?.outputs ?? [])],
      },
    },
    document,
  }
}
