import type { StudioEdge, StudioNode } from '../../state/graphStore'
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

/** What ends at an LED output or is shown on a Web Remote's page. */
function outputReachableNodeIds(nodes: StudioNode[], edges: StudioEdge[]): Set<string> {
  const reachable = new Set<string>()
  const stack = [
    ...nodes.filter((node) => ['MatrixOutput', 'GroupOutput'].includes(String(node.data.nodeType))),
    ...phoneLiveRemotes(nodes, edges),
  ].map((node) => node.id)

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

export function graphConsumesAudio(nodes: StudioNode[], edges: StudioEdge[]): boolean {
  const reachable = outputReachableNodeIds(nodes, edges)

  return nodes.some((node) => {
    if (!reachable.has(node.id)) return false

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
