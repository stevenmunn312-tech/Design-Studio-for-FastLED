import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { placedWidgets, type DisplayDocumentRegistry } from '../../state/displays/displayDocument'
import { displayWidgetBoundField, displayWidgetPortId, parseDisplayWidgetPortId } from '../../state/displays/displayRegistry'
import { mountedCustomDisplays, namedDesign } from '../../state/displays/mountedDisplays'
import { designControlBundle } from '../../state/displays/designControlBundle'
import { isPhoneLiveInput, PHONE_LIVE_SOURCE_INPUT } from '../../state/displays/phoneLive'
import { shownDesignId } from '../../state/displays/transportDisplay'
import { displayHasTouch } from '../../build/parts/partCatalogue'
import { previewAudioCapabilityKind } from '../../state/audio/audioCapabilities'
import { NODE_LIBRARY } from '../../state/nodeLibrary'
import { WEB_REMOTE_NODE_TYPE } from '../../state/peripherals/webRemote'

interface PortLike {
  id?: string
  dataType?: string
}

const AUDIO_REACTIVE_TYPES = new Set(['FFTAnalyzer', 'BeatDetect', 'PercussionDetect', 'AudioFeatures', 'Vibe', 'SongStructure', 'PitchDetect', 'PatternMaster', 'PatternSlideshow', 'SpectrumVisualizer', 'Waveform',
  // The band patterns, whose optional Audio input stands in for unwired bands.
  ...NODE_LIBRARY
    .filter((definition) => definition.category === 'pattern'
      && definition.inputs.some((port) => port.id === 'audio' && port.dataType === 'audio'))
    .map((definition) => definition.type)])

/** A panel's own Enabled property is not false; a wired Enabled counts as on. */
function panelSwitchedOn(panel: StudioNode, edges: StudioEdge[]): boolean {
  return panel.data.properties.enabled !== false
    || edges.some((edge) => edge.target === panel.id && edge.targetHandle === 'enabled')
}

/**
 * The wires into widgets a touch screen is drawing. A panel is not walked back
 * from as a whole: a design set aside, or a widget not placed on its screen,
 * keeps its wire and shows nothing.
 */
function screenShownWires(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
): StudioEdge[] {
  return mountedCustomDisplays(nodes).flatMap(({ panel }) => {
    if (!panelSwitchedOn(panel, edges)) return []
    const placed = new Set(placedWidgets(namedDesign(panel, documents)).map((widget) => widget.id))
    return edges.filter((edge) => edge.target === panel.id
      && placed.has(parseDisplayWidgetPortId(edge.targetHandle ?? '')?.widgetId ?? ''))
  })
}

/**
 * The wires into the live items placed on a phone page. The Display input
 * belongs to the items bound to a field. A remote whose design is missing
 * says nothing of what it places, so every live wire counts, and the preview
 * does not go silent until the design is there.
 */
function pageShownWires(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
): StudioEdge[] {
  return nodes.filter((node) => node.data.nodeType === WEB_REMOTE_NODE_TYPE).flatMap((remote) => {
    const wires = edges.filter((edge) => edge.target === remote.id && isPhoneLiveInput(WEB_REMOTE_NODE_TYPE, edge.targetHandle))
    const document = namedDesign(remote, documents)
    if (!document) return wires
    const widgets = placedWidgets(document)
    const placed = new Set(widgets.map((widget) => widget.id))
    const bound = widgets.some((widget) => displayWidgetBoundField(widget) !== null)
    return wires.filter(({ targetHandle }) => (targetHandle === PHONE_LIVE_SOURCE_INPUT
      ? bound : placed.has(parseDisplayWidgetPortId(targetHandle ?? '')?.widgetId ?? '')))
  })
}

/**
 * The panel's wires that drive one output of its Touch node: Enabled, which
 * gates every touch, and the Set wire of each widget the output reads. The
 * panel's other inputs are only shown, as `orderingEdges` also has it.
 */
function touchFeedingWires(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
  touch: StudioNode,
  handle: string,
): StudioEdge[] {
  const panelId = String(touch.data.properties.panelId ?? '')
  const panel = nodes.find((node) => node.id === panelId && node.data.nodeType === 'TransportDisplay')
  if (!panel) return []
  const inputs = edges.filter((edge) => edge.target === panel.id)
  const gate = inputs.filter((edge) => edge.targetHandle === 'enabled')
  // A Set reaches the output only while the design takes touches.
  const document = namedDesign(panel, documents)
  if (!document || !shownDesignId(panel.data.properties) || !panelSwitchedOn(panel, edges)
    || !displayHasTouch(String(panel.data.properties.partId ?? ''))) return gate
  const widgetIds = handle === 'controls'
    ? designControlBundle(panel, document, nodes, edges, touch.id).map((control) => control.widgetId)
    : [parseDisplayWidgetPortId(handle)?.widgetId ?? '']
  const sets = new Set(widgetIds.map((widgetId) => displayWidgetPortId(widgetId, 'set')))
  return [...gate, ...inputs.filter((edge) => sets.has(edge.targetHandle ?? ''))]
}

/** The nodes whose output reaches one of these wires. */
function upstreamNodeIds(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
  wires: StudioEdge[],
): Set<string> {
  const reachable = new Set<string>()
  const visited = new Set<string>()
  const stack = [...wires]

  while (stack.length > 0) {
    const { source, sourceHandle } = stack.pop()!
    const node = nodes.find((entry) => entry.id === source)
    if (!node) continue
    const type = node.data.nodeType
    // A Touch node feeds each output from different wires.
    const key = type === 'TouchInput' ? `${source}\n${sourceHandle}` : source
    if (visited.has(key)) continue
    visited.add(key)
    // A page's inputs are only shown: none drives its controls.
    if (type === WEB_REMOTE_NODE_TYPE) continue
    reachable.add(source)
    stack.push(...(type === 'TouchInput'
      ? touchFeedingWires(nodes, edges, documents, node, sourceHandle ?? '')
      : edges.filter((edge) => edge.target === source)))
  }

  return reachable
}

function hasIncomingAudioSource(
  nodes: StudioNode[],
  edges: StudioEdge[],
  nodeId: string,
  handleId: string,
): boolean {
  const edge = edges.find((entry) => entry.target === nodeId && entry.targetHandle === handleId)
  if (!edge?.source) return false
  const source = nodes.find((node) => node.id === edge.source)
  if (!source) return false
  if (source.data.nodeType !== 'Audio') return true
  return previewAudioCapabilityKind(
    nodes,
    (source.data.properties as Record<string, unknown>).sourceId,
  ) !== null
}

/** Whether this input expects sound and is given some. */
function inputHearsAudio(
  nodes: StudioNode[],
  edges: StudioEdge[],
  nodeId: string,
  handleId: string | null | undefined,
): boolean {
  const node = nodes.find((entry) => entry.id === nodeId)
  const ports = (node?.data as { inputs?: PortLike[] } | undefined)?.inputs ?? []
  return ports.some((port) => port.id === handleId && port.dataType === 'audio')
    && hasIncomingAudioSource(nodes, edges, nodeId, handleId!)
}

/** Whether any of `nodeIds` takes sound at inputs that expect it. */
function anyConsumesAudio(nodes: StudioNode[], edges: StudioEdge[], nodeIds: Set<string>): boolean {
  return nodes.some((node) => {
    if (!nodeIds.has(node.id)) return false

    const nodeType = String(node.data.nodeType ?? '')
    if (AUDIO_REACTIVE_TYPES.has(nodeType)) {
      return hasIncomingAudioSource(nodes, edges, node.id, 'audio')
    }

    // A group takes sound at inputs of its own making.
    if (nodeType === 'Group') {
      const inputs = ((node.data as { inputs?: PortLike[] }).inputs ?? [])
      return inputs.some((port) => inputHearsAudio(nodes, edges, node.id, port.id))
    }

    return false
  })
}

/** The wires into the LED outputs. */
function ledWires(nodes: StudioNode[], edges: StudioEdge[]): StudioEdge[] {
  const outputs = new Set(nodes
    .filter((node) => ['MatrixOutput', 'GroupOutput'].includes(String(node.data.nodeType)))
    .map((node) => node.id))
  return edges.filter((edge) => outputs.has(edge.target))
}

/** Whether what the LEDs show uses sound. */
export function ledsConsumeAudio(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry = {},
): boolean {
  return anyConsumesAudio(nodes, edges, upstreamNodeIds(nodes, edges, documents, ledWires(nodes, edges)))
}

/** Whether sound is used by the LEDs, or shown on a Web Remote's page or a touch screen. */
export function graphConsumesAudio(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry = {},
): boolean {
  const shown = [...screenShownWires(nodes, edges, documents), ...pageShownWires(nodes, edges, documents)]
  // A Spectrum takes the sound itself.
  if (shown.some((wire) => inputHearsAudio(nodes, edges, wire.target, wire.targetHandle))) return true

  return anyConsumesAudio(nodes, edges,
    upstreamNodeIds(nodes, edges, documents, [...ledWires(nodes, edges), ...shown]))
}
