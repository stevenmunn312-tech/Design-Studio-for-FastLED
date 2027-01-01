import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { placedWidgets, type DisplayDocumentRegistry } from '../../state/displays/displayDocument'
import { parseDisplayWidgetPortId } from '../../state/displays/displayRegistry'
import { mountedCustomDisplays, namedDesign } from '../../state/displays/mountedDisplays'
import { previewAudioCapabilityKind } from '../../state/audio/audioCapabilities'
import { NODE_LIBRARY } from '../../state/nodeLibrary'
import { WEB_REMOTE_NODE_TYPE } from '../../state/peripherals/webRemote'
import { phoneLiveRemotes } from '../../codegen/emitOrder'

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

/**
 * The wires into widgets a touch screen is drawing. A panel is not walked back
 * from as a whole: a design set aside, or a widget not placed on its screen,
 * keeps its wire and shows nothing. A wired Enabled counts as on.
 */
function screenShownWires(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry,
): StudioEdge[] {
  return mountedCustomDisplays(nodes).flatMap(({ panel }) => {
    const incoming = edges.filter((edge) => edge.target === panel.id)
    if (panel.data.properties.enabled === false && !incoming.some((edge) => edge.targetHandle === 'enabled')) return []
    const placed = new Set(placedWidgets(namedDesign(panel, documents)).map((widget) => widget.id))
    return incoming.filter((edge) => placed.has(parseDisplayWidgetPortId(edge.targetHandle ?? '')?.widgetId ?? ''))
  })
}

function upstreamNodeIds(edges: StudioEdge[], startIds: string[]): Set<string> {
  const reachable = new Set<string>()
  const stack = [...startIds]

  while (stack.length > 0) {
    const nodeId = stack.pop()!
    if (reachable.has(nodeId)) continue
    reachable.add(nodeId)
    for (const edge of edges) {
      if (edge.target === nodeId && edge.source) stack.push(edge.source)
    }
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

/** Whether any of `nodeIds` takes sound at inputs that expect it. */
function anyConsumesAudio(nodes: StudioNode[], edges: StudioEdge[], nodeIds: Set<string>): boolean {
  return nodes.some((node) => {
    if (!nodeIds.has(node.id)) return false

    const nodeType = String(node.data.nodeType ?? '')
    if (AUDIO_REACTIVE_TYPES.has(nodeType)) {
      return hasIncomingAudioSource(nodes, edges, node.id, 'audio')
    }

    // Both take sound at inputs of their own making: a phone page's is its Spectrum.
    if (nodeType === 'Group' || nodeType === WEB_REMOTE_NODE_TYPE) {
      const inputs = ((node.data as { inputs?: PortLike[] }).inputs ?? [])
      return inputs.some((port) => port.id && port.dataType === 'audio'
        && hasIncomingAudioSource(nodes, edges, node.id, port.id))
    }

    return false
  })
}

function ledOutputIds(nodes: StudioNode[]): string[] {
  return nodes
    .filter((node) => ['MatrixOutput', 'GroupOutput'].includes(String(node.data.nodeType)))
    .map((node) => node.id)
}

/** Whether what the LEDs show uses sound. */
export function ledsConsumeAudio(nodes: StudioNode[], edges: StudioEdge[]): boolean {
  return anyConsumesAudio(nodes, edges, upstreamNodeIds(edges, ledOutputIds(nodes)))
}

/** Whether sound is used by the LEDs, or shown on a Web Remote's page or a touch screen. */
export function graphConsumesAudio(
  nodes: StudioNode[],
  edges: StudioEdge[],
  documents: DisplayDocumentRegistry = {},
): boolean {
  const shown = screenShownWires(nodes, edges, documents)
  // A Spectrum on the screen takes the sound itself.
  if (shown.some((wire) => {
    const panel = nodes.find((node) => node.id === wire.target)!
    const port = ((panel.data as { inputs?: PortLike[] }).inputs ?? []).find((input) => input.id === wire.targetHandle)
    return port?.dataType === 'audio' && hasIncomingAudioSource(nodes, edges, panel.id, wire.targetHandle!)
  })) return true

  return anyConsumesAudio(nodes, edges, upstreamNodeIds(edges, [
    ...ledOutputIds(nodes),
    ...phoneLiveRemotes(nodes, edges).map((node) => node.id),
    ...shown.map((wire) => wire.source),
  ]))
}
