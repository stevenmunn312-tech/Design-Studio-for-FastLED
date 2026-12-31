// Which screen documents are actually mounted on a panel, and at what size.
//
// After the panel/document split (see
// docs/design/displays.md#panel-ownership) a `Display`
// node carries widgets and a design size and nothing physical; a
// `TransportDisplay` panel carries the module, its pins, its rotation and its
// Enabled state. Everything that has to know how large a mounted document is
// — the editor's orientation control, deploy validation, and all three
// generators — asks here rather than reading `tftRotation` off whichever node
// happens to be in hand. Reading it off the document is what let a landscape
// design stay attached to a portrait panel.

import type { StudioEdge, StudioNode } from '../graphStore'
import { DISPLAY_SOURCE_LABELS, DISPLAY_SOURCE_NODE_TYPES, type DisplaySignalKind } from './displaySignal'
import { nodeDisplayLabel, tftControllerForProps } from '../nodeLibrary'
import { asTftRotation, tftRotatedSize, type TftController, type TftRotation } from './tftSurface'
import { shownDesignId } from './transportDisplay'
import { WEB_REMOTE_NODE_TYPE } from '../peripherals/webRemote'
import type { PhonePageArt, PhonePageDesign } from '../peripherals/phonePage/phonePageHtml'
import { heldPhoneLive } from './phoneLive'
import { normalizeDisplayDocuments, type DisplayDocument, type DisplayDocumentRegistry } from './displayDocument'

export interface MountedPanelGeometry {
  controller: TftController
  rotation: TftRotation
  /** The panel's pixels as mounted — the size a document on it must be. */
  width: number
  height: number
}

/**
 * The glass a panel presents at its current rotation, or null for a panel whose
 * part this version does not have: its glass is unknown, so no size is guessed.
 */
export function mountedPanelGeometry(panelProps: Record<string, unknown>): MountedPanelGeometry | null {
  const controller = tftControllerForProps(panelProps)
  if (!controller) return null
  const rotation = asTftRotation(panelProps.tftRotation)
  return { controller, rotation, ...tftRotatedSize(controller, rotation) }
}

export interface MountedCustomDisplay {
  panel: StudioNode
  document: StudioNode
  /** The registry key the document's widgets live under. */
  documentId: string
  geometry: MountedPanelGeometry
}

/**
 * Every panel showing a screen design, and the design.
 *
 * Showing, not merely having: a panel set to a fixed layout keeps its design
 * aside, and builds, draws and reads touch as the fixed layout it shows.
 *
 * A design is a drawing stored under `displayId`. One panel usually owns that
 * id. Another panel of the same size may name it too: the drawing is shared,
 * and each panel stays its own glass (`displayRuntimeId`). A document no
 * panel names is not stored.
 *
 * `document` is the panel itself, so everything downstream that asks a mounted
 * display for its document id keeps working. The id is the drawing's. The
 * glass's symbols are `displayRuntimeId`, which is that drawing's id until a
 * second panel shows it.
 */
export function mountedCustomDisplays(nodes: readonly StudioNode[]): MountedCustomDisplay[] {
  return nodes.flatMap((panel) => {
    if (panel.data.nodeType !== 'TransportDisplay') return []
    const documentId = shownDesignId(panel.data.properties)
    if (!documentId) return []
    // An unresolved panel is held out of the build, so it mounts nothing.
    const geometry = mountedPanelGeometry(panel.data.properties)
    if (!geometry) return []
    return [{
      panel,
      document: panel,
      documentId,
      geometry,
    }]
  })
}

/**
 * What a panel is showing, without evaluating anything.
 *
 * One `display` edge resolved through the table the generators already read, so
 * the editor offering fields to bind, validation reporting a field nothing can
 * answer, and the sketch emitting the reading all agree about the source.
 */
export function panelDisplaySourceKind(
  panel: StudioNode,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
): DisplaySignalKind | null {
  const edge = edges.find((candidate) => candidate.target === panel.id && candidate.targetHandle === 'display')
  if (!edge) return null
  const source = nodes.find((node) => node.id === edge.source)
  return (source && DISPLAY_SOURCE_NODE_TYPES[source.data.nodeType]) ?? null
}

/** The first panel showing this design, or the Web Remote whose page it is: the node with its Display input. */
function documentHost(documentId: string, nodes: readonly StudioNode[]): StudioNode | null {
  return panelsShowingDocument(documentId, nodes)[0] ?? phoneRemoteFor(documentId, nodes)
}

/**
 * What the panel showing this design is showing.
 *
 * The design editor's question: it has a document id and needs to know which
 * fields a widget on it can be bound to. The first panel in graph order that
 * shows the design answers. A second panel showing the same drawing resolves
 * its own Display wire when the sketch is built. A design nobody has put on
 * a panel yet offers nothing — which is the honest answer rather than a guess
 * at where it will end up.
 */
export function documentDisplaySourceKind(
  documentId: string,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
): DisplaySignalKind | null {
  const panel = documentHost(documentId, nodes)
  return panel ? panelDisplaySourceKind(panel, nodes, edges) : null
}

/**
 * What to call the node feeding this design, in the editor's own copy.
 *
 * The kind label names the archetype, which is the right word for a generator
 * message ("this sketch cannot answer a player source") and the wrong one for a
 * field list the author is reading — two node types publish `player`, so half
 * of them would be told they are binding a Music Player's title while a
 * Performance Generator is what is wired. The node's own label is the exact
 * answer, and the kind label remains the fallback for nothing wired.
 */
export function documentDisplaySourceLabel(
  documentId: string,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
): string {
  const panel = documentHost(documentId, nodes)
  const edge = panel && edges.find((candidate) =>
    candidate.target === panel.id && candidate.targetHandle === 'display')
  const source = edge && nodes.find((node) => node.id === edge.source)
  if (source && DISPLAY_SOURCE_NODE_TYPES[source.data.nodeType]) {
    // Derived, not read off `data.label`: nothing persists a node label, so a
    // load resets an LED String's to the library's "LED Matrix".
    const label = nodeDisplayLabel(source.data.nodeType, source.data.properties, String(source.data.label ?? '')).trim()
    if (label) return label
  }
  const kind = panel ? panelDisplaySourceKind(panel, nodes, edges) : null
  return kind ? DISPLAY_SOURCE_LABELS[kind] : ''
}

/** The panels a given document is mounted on, in graph order. */
export function panelsShowingDocument(
  documentId: string,
  nodes: readonly StudioNode[],
): StudioNode[] {
  return mountedCustomDisplays(nodes)
    .filter((mounted) => mounted.documentId === documentId)
    .map((mounted) => mounted.panel)
}

/** The design this node names in its `displayId`, or '' for none and for a node that cannot have one. */
export function namedDesignId(node: StudioNode): string {
  const { nodeType, properties } = node.data
  return nodeType === 'TransportDisplay' || nodeType === WEB_REMOTE_NODE_TYPE
    ? String(properties.displayId ?? '')
    : ''
}

/** A panel shows screen designs and a Web Remote phone pages, never each other's. */
export function takesDesign(node: StudioNode, document: DisplayDocument): boolean {
  return node.data.nodeType === (document.surface === 'phone' ? WEB_REMOTE_NODE_TYPE : 'TransportDisplay')
}

/** Whether this node names this design and is of the kind it was drawn for. */
export function ownsDesign(node: StudioNode, document: DisplayDocument): boolean {
  return takesDesign(node, document) && namedDesignId(node) === document.displayId
}

/** The design a panel or a Web Remote names, when it exists and is of its kind. */
export function namedDesign(
  node: StudioNode | undefined,
  documents: DisplayDocumentRegistry,
): DisplayDocument | undefined {
  const displayId = node ? namedDesignId(node) : ''
  const document = displayId ? documents[displayId] : undefined
  return node && document && takesDesign(node, document) ? document : undefined
}

/** A save's designs, held to the limit with those its main-graph nodes name first. */
export function savedDisplayDocuments(value: unknown, rootNodes: readonly StudioNode[]): DisplayDocumentRegistry {
  return normalizeDisplayDocuments(value, new Set(
    rootNodes.filter((node) => node.data?.properties).map(namedDesignId).filter(Boolean)))
}

/** How many designs the project has: those a main-graph node names. */
export function namedDesignCount(rootNodes: readonly StudioNode[], documents: DisplayDocumentRegistry): number {
  return new Set(rootNodes.filter((node) => namedDesign(node, documents)).map(namedDesignId)).size
}

/** The Web Remote whose page this is. */
export function phoneRemoteFor(documentId: string, nodes: readonly StudioNode[]): StudioNode | null {
  if (!documentId) return null
  return nodes.find((node) => node.data.nodeType === WEB_REMOTE_NODE_TYPE && namedDesignId(node) === documentId) ?? null
}

/**
 * The page design a sketch embeds for a remote, by its node id: the one a
 * remote in the main graph names, with the art loaded for it and the live items
 * the node lists. A remote in a group or shared pattern has none and serves its
 * list page.
 */
export function phonePageDesigns(
  rootNodes: readonly StudioNode[],
  documents: DisplayDocumentRegistry = {},
  art: Readonly<Record<string, PhonePageArt>> = {},
): (remoteId: string) => PhonePageDesign | undefined {
  return (remoteId) => {
    const remote = rootNodes.find((node) => node.id === remoteId && node.data.nodeType === WEB_REMOTE_NODE_TYPE)
    const document = namedDesign(remote, documents)
    return remote && document && { document, art: art[document.displayId] ?? {}, live: heldPhoneLive(remote.data.properties.phoneLive) }
  }
}

/**
 * Panels that name this design, whether or not they are drawing it, and the
 * Web Remote whose page it is.
 *
 * A fixed layout sets the design aside and still names it, so deleting the
 * panel that happens to be showing it must not throw the drawing away while
 * another panel is keeping it.
 */
export function panelsNamingDocument(
  documentId: string,
  nodes: readonly StudioNode[],
): StudioNode[] {
  if (!documentId) return []
  return nodes.filter((node) => namedDesignId(node) === documentId)
}

/**
 * The runtime and firmware instance for one glass.
 *
 * One panel showing a design keeps the document id. That is the key every
 * existing preview, thumbnail and sketch already uses, so a design that is
 * not shared emits the same symbols it did before. Two panels showing it
 * each take their own key — the panel id — so a finger on one glass does
 * not move the other, and the sketch declares two screens rather than one
 * symbol twice. The drawing stays one document either way.
 */
export function displayRuntimeId(
  panelId: string,
  documentId: string,
  nodes: readonly StudioNode[],
): string {
  if (!documentId) return panelId
  return panelsShowingDocument(documentId, nodes).length > 1 ? panelId : documentId
}

/**
 * Why this document cannot be drawn on the panel it is plugged into.
 *
 * One sentence, one owner: the panel states the size and the document is the
 * thing that has to change, because rotation is the panel's property and the
 * design is the user's drawing.
 */
export function mountedSizeIssue(
  label: string,
  geometry: MountedPanelGeometry,
  designSize: { width: number; height: number },
): string | null {
  if (geometry.width === designSize.width && geometry.height === designSize.height) return null
  return `${label}: the screen design is ${designSize.width} x ${designSize.height}, but the panel it is `
    + `plugged into shows ${geometry.width} x ${geometry.height} at ${geometry.rotation}°. `
    + 'Open the display editor and resize it for this module and orientation.'
}

/**
 * The mounted screens a build actually contains, plus the two shapes it cannot
 * build.
 *
 * Everything downstream of the panel/document split has to agree on which
 * documents are real: RAM pricing, asset baking, deploy validation and all
 * three generators. They used to each walk the graph their own way — the
 * estimator priced every `Display` node whether or not anything showed it, the
 * asset bake fetched artwork for designs nobody had plugged in, and normal
 * codegen emitted one document twice when two panels shared it, which the
 * template planner refused as an identifier collision. One walk, one answer.
 *
 * `mounted` holds one entry per panel that is showing a design. Two panels
 * may name the same document. Each entry is one glass: firmware keys that
 * glass by `displayRuntimeId`, so a shared drawing is two screens and two
 * touch surfaces. A document no panel names is not in the plan. It is not
 * stored either — deleting the last panel that names it removes it.
 */
export interface CustomDisplayMountPlan {
  /** Every panel with a screen design, in graph order. */
  mounted: MountedCustomDisplay[]
}

export function customDisplayMountPlan(nodes: readonly StudioNode[]): CustomDisplayMountPlan {
  return { mounted: mountedCustomDisplays(nodes) }
}

