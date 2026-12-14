import type { StudioNode } from '../graphStore'
import { resolvePartIdentity } from '../../build/parts/partOptions'
import { hasAudioOutputStage } from './audioOutput'
import { musicPlayerHasMusic, musicPlayerSource } from '../upload/buildMode'

/** A board-attached source that can provide PCM or analysed audio to the signal
 * graph. The decoder tap is software hosted by the SD-player workflow. */
export interface AudioCapabilitySource {
  id: string
  label: string
  kind: 'microphone' | 'line-in' | 'decoder'
  node: StudioNode
}

export type AudioCapabilityKind = AudioCapabilitySource['kind']

export interface AudioCapabilityOption {
  kind: AudioCapabilityKind
  value: string
  label: string
  source: AudioCapabilitySource | null
  unavailableHint: string
}

export const AUDIO_CAPABILITY_INTENT_PREFIX = 'kind:'

/** A stable authored value that records which source class the user wants,
 * even before the corresponding Hardware provider exists. */
export function audioCapabilityIntent(kind: AudioCapabilityKind): string {
  return `${AUDIO_CAPABILITY_INTENT_PREFIX}${kind}`
}

/** Discover audio sources from root hardware rather than maintaining a second
 * capability list on the graph node. */
export function audioCapabilitySources(nodes: readonly StudioNode[]): AudioCapabilitySource[] {
  const microphones = nodes
    .filter((node) => node.data.nodeType === 'MicInput')
    .map((node) => {
      const properties = node.data.properties as Record<string, unknown>
      const part = resolvePartIdentity('MicInput', properties)?.option.label ?? 'Microphone'
      return {
        id: node.id,
        label: part,
        kind: 'microphone' as const,
        node,
      }
    })

  const lineInputs = nodes
    .filter((node) => node.data.nodeType === 'LineInput')
    .map((node) => ({
      id: node.id,
      label: resolvePartIdentity('LineInput', node.data.properties as Record<string, unknown>)?.option.label
        ?? 'Line input',
      kind: 'line-in' as const,
      node,
    }))

  // The software decoder is a real on-device source only where the board plays
  // the music itself: a Music Player, or a Performance Generator's SD show. A
  // music source and an output device are both required: the card or the
  // Bluetooth or radio stream tells us where the music comes from, and the
  // amplifier tells us that this build is an audio player. An SD show's player
  // decodes its songs from the card as a Music Player does, so the same tap
  // (backed by the show's baked envelope) feeds whatever the Audio node drives.
  const sdCard = nodes.find((node) => node.data.nodeType === 'SDCard')
  const hasAmplifier = hasAudioOutputStage(nodes)
  const player = nodes.find((node) => node.data.nodeType === 'PatternMaster'
    && musicPlayerHasMusic(node, nodes))
  // A Music Player wins over a show, as it does in `resolveBuildMode`.
  const show = !player && nodes.some((node) => node.data.nodeType === 'PerformanceGenerator')
  // A streamed source (Bluetooth, Internet Radio) is the player's own; a card
  // in the graph alongside a radio only holds its station list.
  const source = player ? musicPlayerSource(player) : 'SD Card'
  const provider = source === 'SD Card' ? sdCard : player
  const decoder: AudioCapabilitySource[] = provider && hasAmplifier && (player || show)
    ? [{
        id: `decoder:${provider.id}`,
        label: show ? 'SD Show' : source === 'SD Card' ? 'Music Player' : `Music Player (${source})`,
        kind: 'decoder',
        node: provider,
      }]
    : []

  return [...microphones, ...lineInputs, ...decoder]
}

/** Return the selected source class for either a stable intent or a concrete
 * provider id. Empty always means Disabled. */
export function selectedAudioCapabilityKind(
  nodes: readonly StudioNode[],
  sourceId: unknown,
): AudioCapabilityKind | null {
  const requested = typeof sourceId === 'string' ? sourceId : ''
  // Microphone is the first and default menu choice. With no provider it is a
  // discoverable disabled intent; adding the hardware resolves it immediately.
  if (requested === '') return 'microphone'
  if (requested.startsWith(AUDIO_CAPABILITY_INTENT_PREFIX)) {
    const kind = requested.slice(AUDIO_CAPABILITY_INTENT_PREFIX.length)
    if (kind === 'microphone' || kind === 'line-in' || kind === 'decoder') return kind
  }
  return audioCapabilitySources(nodes).find((source) => source.id === requested)?.kind ?? null
}

/** Resolve an authored source intent to the attached Hardware provider. */
export function resolveAudioCapabilitySource(
  nodes: readonly StudioNode[],
  sourceId: unknown,
): AudioCapabilitySource | null {
  const sources = audioCapabilitySources(nodes)
  const requested = typeof sourceId === 'string' ? sourceId : ''
  const exact = sources.find((source) => source.id === requested)
  if (exact) return exact
  const kind = selectedAudioCapabilityKind(nodes, requested)
  return kind ? sources.find((source) => source.kind === kind) ?? null : null
}

/** The source class the browser preview listens to for an authored choice.
 * A provider on the bench decides it. A Microphone or Line Input choice whose
 * part is not on the bench yet still previews with the computer's own audio
 * input, so a design-first user sees an audio pattern move before the part is
 * bought; the deploy gate (`findAudioCapabilityErrors`) still asks for it. The
 * decoder has no stand-in: without its player it stays silent. */
export function previewAudioCapabilityKind(
  nodes: readonly StudioNode[],
  sourceId: unknown,
): AudioCapabilityKind | null {
  const source = resolveAudioCapabilitySource(nodes, sourceId)
  if (source) return source.kind
  const kind = selectedAudioCapabilityKind(nodes, sourceId)
  return kind === 'microphone' || kind === 'line-in' ? kind : null
}

/** True when the root graph's Audio choice previews with the computer's input
 * because its Microphone or Line Input part is not on the bench yet. */
export function graphPreviewsComputerInput(nodes: readonly StudioNode[]): boolean {
  const capability = nodes.find((node) => node.data.nodeType === 'Audio')
  if (!capability) return false
  const sourceId = (capability.data.properties as Record<string, unknown>).sourceId
  return !resolveAudioCapabilitySource(nodes, sourceId) && previewAudioCapabilityKind(nodes, sourceId) !== null
}

/** Resolve the root graph's one Audio capability. Older in-memory fixtures
 * that still expose a concrete microphone/line-input node directly fall back
 * to that provider, keeping preview controls useful while they are normalized. */
export function graphAudioCapabilitySource(
  nodes: readonly StudioNode[],
): AudioCapabilitySource | null {
  const capability = nodes.find((node) => node.data.nodeType === 'Audio')
  if (capability) {
    return resolveAudioCapabilitySource(
      nodes,
      (capability.data.properties as Record<string, unknown>).sourceId,
    )
  }
  return audioCapabilitySources(nodes).find((source) => source.kind !== 'decoder') ?? null
}

/** The authored source intent, even when its external provider has not been
 * added yet. This prevents UI from turning on the computer mic while the user
 * has explicitly chosen the in-app decoder path. */
export function graphAudioCapabilityKind(
  nodes: readonly StudioNode[],
): AudioCapabilityKind | null {
  const capability = nodes.find((node) => node.data.nodeType === 'Audio')
  if (capability) {
    return selectedAudioCapabilityKind(
      nodes,
      (capability.data.properties as Record<string, unknown>).sourceId,
    )
  }
  return graphAudioCapabilitySource(nodes)?.kind ?? null
}

/** Stable source menu: unavailable providers stay visible so the Audio node
 * also teaches where each source is configured. */
export function audioCapabilityOptions(nodes: readonly StudioNode[]): AudioCapabilityOption[] {
  const sources = audioCapabilitySources(nodes)
  const source = (kind: AudioCapabilityKind) => sources.find((entry) => entry.kind === kind) ?? null
  return [
    {
      kind: 'microphone',
      value: audioCapabilityIntent('microphone'),
      label: 'Microphone',
      source: source('microphone'),
      unavailableHint: 'Add a microphone on the Hardware tab so the board can hear the room too.',
    },
    {
      kind: 'line-in',
      value: audioCapabilityIntent('line-in'),
      label: 'Line Input',
      source: source('line-in'),
      unavailableHint: 'Add a PCM1802 line input on the Hardware tab so the board can hear it too.',
    },
    {
      kind: 'decoder',
      value: audioCapabilityIntent('decoder'),
      label: 'Audio Decoder',
      source: source('decoder'),
      unavailableHint: 'Add an amplifier in Hardware, and either a Music Player with an SD card, Bluetooth or Internet Radio as its Music Source, or a Performance Generator with an SD card, to enable.',
    },
  ]
}
