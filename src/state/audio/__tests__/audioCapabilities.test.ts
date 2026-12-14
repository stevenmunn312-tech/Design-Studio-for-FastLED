import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../graphStore'
import {
  audioCapabilityIntent,
  audioCapabilityOptions,
  audioCapabilitySources,
  graphAudioCapabilityKind,
  graphAudioCapabilitySource,
  graphPreviewsComputerInput,
  previewAudioCapabilityKind,
  resolveAudioCapabilitySource,
  selectedAudioCapabilityKind,
} from '../audioCapabilities'

function hardware(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType,
      nodeType,
      category: 'input',
      properties,
      inputs: [],
      outputs: [],
    },
  } as StudioNode
}

describe('audio capability sources', () => {
  it('discovers attached microphones and names the concrete module', () => {
    const mic = hardware('mic-1', 'MicInput', { partId: 'inmp441-i2s-microphone' })
    expect(audioCapabilitySources([hardware('board', 'Board'), mic])).toMatchObject([
      { id: 'mic-1', label: 'INMP441', kind: 'microphone' },
    ])
  })

  it('uses microphone as the default source intent', () => {
    const mic = hardware('mic-1', 'MicInput')
    expect(selectedAudioCapabilityKind([], '')).toBe('microphone')
    expect(resolveAudioCapabilitySource([mic], '')?.id).toBe('mic-1')
    expect(resolveAudioCapabilitySource([mic], 'mic-1')?.id).toBe('mic-1')
    expect(resolveAudioCapabilitySource([mic], audioCapabilityIntent('microphone'))?.id).toBe('mic-1')
    expect(resolveAudioCapabilitySource([], '')).toBeNull()
  })

  it('offers the audio decoder only for an SD player with an amplifier', () => {
    const sd = hardware('sd-1', 'SDCard')
    const amp = hardware('amp-1', 'Amplifier', { model: 'MAX98357A' })
    const player = hardware('player-1', 'PatternMaster')
    expect(audioCapabilitySources([sd])).toEqual([])
    expect(audioCapabilitySources([player])).toEqual([])
    expect(audioCapabilitySources([sd, player])).toEqual([])
    expect(audioCapabilitySources([sd, amp, player])).toMatchObject([
      {
        id: 'decoder:sd-1',
        label: 'Music Player',
        kind: 'decoder',
      },
    ])
    expect(resolveAudioCapabilitySource([sd, amp, player], 'decoder:sd-1')?.id).toBe('decoder:sd-1')
  })

  it('offers the audio decoder for an SD show with an amplifier, and a Music Player wins', () => {
    const sd = hardware('sd-1', 'SDCard')
    const amp = hardware('amp-1', 'Amplifier')
    const show = hardware('perf-1', 'PerformanceGenerator')
    expect(audioCapabilitySources([sd, show])).toEqual([])
    expect(audioCapabilitySources([amp, show])).toEqual([])
    expect(audioCapabilitySources([sd, amp, show])).toMatchObject([
      { id: 'decoder:sd-1', label: 'SD Show', kind: 'decoder' },
    ])
    const audio = hardware('audio-1', 'Audio', { sourceId: 'kind:decoder' })
    expect(graphAudioCapabilitySource([audio, sd, amp, show])?.node).toBe(sd)
    const player = hardware('player-1', 'PatternMaster')
    expect(audioCapabilitySources([sd, amp, show, player])).toMatchObject([
      { id: 'decoder:sd-1', label: 'Music Player', kind: 'decoder' },
    ])
  })

  it('maps one decoder choice to the Music Player capability', () => {
    const sd = hardware('sd-1', 'SDCard')
    const amp = hardware('amp-1', 'Amplifier')
    const player = hardware('player-1', 'PatternMaster')
    const audio = hardware('audio-1', 'Audio', { sourceId: 'kind:decoder' })
    const nodes = [audio, sd, amp, player]

    expect(graphAudioCapabilityKind(nodes)).toBe('decoder')
    expect(graphAudioCapabilitySource(nodes)).toMatchObject({
      kind: 'decoder',
      label: 'Music Player',
    })
  })

  it('offers a concrete PCM1802 line-in capability', () => {
    const lineIn = hardware('line-1', 'LineInput', { partId: 'pcm1802-line-in-adc' })
    expect(audioCapabilitySources([lineIn])).toMatchObject([
      {
        id: 'line-1',
        label: 'PCM1802 line-in ADC',
        kind: 'line-in',
      },
    ])
    expect(resolveAudioCapabilitySource([lineIn], 'line-1')?.node).toBe(lineIn)
  })

  it('keeps every source kind discoverable when hardware is absent', () => {
    expect(audioCapabilityOptions([])).toMatchObject([
      { kind: 'microphone', value: 'kind:microphone', label: 'Microphone', source: null },
      { kind: 'line-in', value: 'kind:line-in', label: 'Line Input', source: null },
      { kind: 'decoder', value: 'kind:decoder', label: 'Audio Decoder', source: null },
    ])
  })

  it('preserves an unavailable selection intent and resolves it when hardware is added', () => {
    const intent = audioCapabilityIntent('microphone')
    expect(selectedAudioCapabilityKind([], intent)).toBe('microphone')
    expect(resolveAudioCapabilitySource([], intent)).toBeNull()

    const mic = hardware('mic-1', 'MicInput', { partId: 'inmp441-i2s-microphone' })
    expect(resolveAudioCapabilitySource([mic], intent)).toMatchObject({ id: 'mic-1', label: 'INMP441' })
  })

  it('uses the first provider for a kind intent when more than one is present', () => {
    const first = hardware('mic-1', 'MicInput')
    const second = hardware('mic-2', 'MicInput')
    expect(resolveAudioCapabilitySource([first, second], '')?.id).toBe('mic-1')
    expect(resolveAudioCapabilitySource([first, second], 'mic-2')?.id).toBe('mic-2')
  })
})

describe('Music Player decoder source', () => {
  it('is the SD card with a card, and the player itself on Bluetooth', () => {
    const amp = hardware('amp', 'Amplifier')
    const card = hardware('card', 'SDCard')
    const sdPlayer = hardware('player', 'PatternMaster', { musicSource: 'SD Card' })
    expect(audioCapabilitySources([amp, card, sdPlayer])).toMatchObject([
      { id: 'decoder:card', kind: 'decoder', label: 'Music Player' },
    ])
    expect(audioCapabilitySources([amp, sdPlayer])).toEqual([])

    const btPlayer = hardware('player', 'PatternMaster', { musicSource: 'Bluetooth' })
    expect(audioCapabilitySources([amp, btPlayer])).toMatchObject([
      { id: 'decoder:player', kind: 'decoder', label: 'Music Player (Bluetooth)' },
    ])
    expect(resolveAudioCapabilitySource([amp, btPlayer], audioCapabilityIntent('decoder'))?.id).toBe('decoder:player')

    // A card beside a radio holds only its station list; the stream is the player's.
    const radioPlayer = hardware('player', 'PatternMaster', { musicSource: 'Internet Radio' })
    expect(audioCapabilitySources([amp, card, radioPlayer])).toMatchObject([
      { id: 'decoder:player', kind: 'decoder', label: 'Music Player (Internet Radio)' },
    ])
  })
})

describe('preview audio without a bench part', () => {
  it('previews a Microphone or Line Input choice with the computer input until the part is added', () => {
    expect(previewAudioCapabilityKind([], audioCapabilityIntent('microphone'))).toBe('microphone')
    expect(previewAudioCapabilityKind([], '')).toBe('microphone')
    expect(previewAudioCapabilityKind([], audioCapabilityIntent('line-in'))).toBe('line-in')
    // The decoder has no stand-in, and a provider id that is gone resolves to nothing.
    expect(previewAudioCapabilityKind([], audioCapabilityIntent('decoder'))).toBeNull()
    expect(previewAudioCapabilityKind([], 'removed-mic')).toBeNull()

    const audio = hardware('audio', 'Audio', { sourceId: audioCapabilityIntent('microphone') })
    expect(graphPreviewsComputerInput([audio])).toBe(true)
    // Once the part is on the bench the preview follows it instead.
    expect(graphPreviewsComputerInput([audio, hardware('mic-1', 'MicInput')])).toBe(false)
    expect(graphPreviewsComputerInput([])).toBe(false)
  })
})
