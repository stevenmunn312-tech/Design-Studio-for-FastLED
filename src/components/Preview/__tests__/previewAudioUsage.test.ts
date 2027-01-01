import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import type { DisplayDocumentRegistry } from '../../../state/displays/displayDocument'
import { graphConsumesAudio, ledsConsumeAudio } from '../previewAudioUsage'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType,
      nodeType,
      category: def?.category ?? 'composite',
      properties: props,
      inputs: def?.inputs ?? [],
      outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

function edge(id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge {
  return { id, source, sourceHandle, target, targetHandle } as StudioEdge
}

describe('graphConsumesAudio', () => {
  it('returns true when a wired FFT contributes to the matrix output', () => {
    expect(graphConsumesAudio(
      [
        node('mic', 'MicInput'),
        node('fft', 'FFTAnalyzer'),
        node('bars', 'SpectrumVisualizer', { style: 'Three Band' }),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e1', 'mic', 'audio', 'fft', 'audio'),
        edge('e2', 'fft', 'bass', 'bars', 'bass'),
        edge('e3', 'bars', 'frame', 'out', 'frame'),
      ],
    )).toBe(true)
  })

  it('returns false when the FFT is disconnected from the mic', () => {
    expect(graphConsumesAudio(
      [
        node('mic', 'MicInput'),
        node('fft', 'FFTAnalyzer'),
        node('bars', 'SpectrumVisualizer', { style: 'Three Band' }),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e2', 'fft', 'bass', 'bars', 'bass'),
        edge('e3', 'bars', 'frame', 'out', 'frame'),
      ],
    )).toBe(false)
  })

  it('requires an Audio capability node to resolve attached hardware', () => {
    const audio = node('audio', 'Audio', { sourceId: 'mic' })
    const fft = node('fft', 'FFTAnalyzer')
    const bars = node('bars', 'SpectrumVisualizer', { style: 'Three Band' })
    const out = node('out', 'MatrixOutput')
    const edges = [
      edge('e1', 'audio', 'audio', 'fft', 'audio'),
      edge('e2', 'fft', 'bass', 'bars', 'bass'),
      edge('e3', 'bars', 'frame', 'out', 'frame'),
    ]

    expect(graphConsumesAudio([audio, fft, bars, out], edges)).toBe(false)
    expect(graphConsumesAudio([node('mic', 'MicInput'), audio, fft, bars, out], edges)).toBe(true)
  })

  it('counts a Microphone choice with no part on the bench, which previews the computer mic', () => {
    const fft = node('fft', 'FFTAnalyzer')
    const bars = node('bars', 'SpectrumVisualizer', { style: 'Three Band' })
    const out = node('out', 'MatrixOutput')
    const edges = [
      edge('e1', 'audio', 'audio', 'fft', 'audio'),
      edge('e2', 'fft', 'bass', 'bars', 'bass'),
      edge('e3', 'bars', 'frame', 'out', 'frame'),
    ]
    expect(graphConsumesAudio([node('audio', 'Audio', { sourceId: 'kind:microphone' }), fft, bars, out], edges)).toBe(true)
    // The decoder has no stand-in without its player.
    expect(graphConsumesAudio([node('audio', 'Audio', { sourceId: 'kind:decoder' }), fft, bars, out], edges)).toBe(false)
  })

  it('returns true when a Spectrum Visualizer consumes wired audio', () => {
    expect(graphConsumesAudio(
      [node('mic', 'MicInput'), node('spectrum', 'SpectrumVisualizer'), node('out', 'MatrixOutput')],
      [
        edge('e1', 'mic', 'audio', 'spectrum', 'audio'),
        edge('e2', 'spectrum', 'frame', 'out', 'frame'),
      ],
    )).toBe(true)
  })

  it('returns true for a contributing group with a wired audio input', () => {
    const group = node('grp', 'Group', { groupId: 'g' })
    ;(group.data as unknown as { inputs: Array<{ id: string; dataType: string }> }).inputs = [
      { id: 'param0', dataType: 'audio' },
    ]
    expect(graphConsumesAudio(
      [node('mic', 'MicInput'), group, node('out', 'MatrixOutput')],
      [
        edge('e1', 'mic', 'audio', 'grp', 'param0'),
        edge('e2', 'grp', 'frame', 'out', 'frame'),
      ],
    )).toBe(true)
  })

  describe('with sound shown only on a phone page', () => {
    const audio = node('audio', 'Audio', { sourceId: 'kind:microphone' })
    const remote = (inputs: { id: string; dataType: string }[] = []) => {
      const made = node('r', 'WebRemoteInput')
      return { ...made, data: { ...made.data, inputs } } as unknown as StudioNode
    }
    const SPECTRUM = { id: 'widget:bars:value', dataType: 'audio' }
    const METER = { id: 'widget:meter:value', dataType: 'float' }

    it('counts sound wired straight into a Spectrum', () => {
      const wire = edge('e1', 'audio', 'audio', 'r', SPECTRUM.id)
      expect(graphConsumesAudio([audio, remote([SPECTRUM])], [wire])).toBe(true)
      // The decoder has no stand-in without its player.
      expect(graphConsumesAudio([node('audio', 'Audio', { sourceId: 'kind:decoder' }), remote([SPECTRUM])], [wire])).toBe(false)
    })

    it('counts sound that reaches a Value Meter through an FFT', () => {
      const shown = edge('e2', 'fft', 'bass', 'r', METER.id)
      const nodes = [audio, node('fft', 'FFTAnalyzer'), remote([METER])]
      expect(graphConsumesAudio(nodes, [edge('e1', 'audio', 'audio', 'fft', 'audio'), shown])).toBe(true)
      expect(graphConsumesAudio(nodes, [shown])).toBe(false)
    })

    it('does not count sound the page does not show', () => {
      const fft = node('fft', 'FFTAnalyzer')
      const heard = edge('e1', 'audio', 'audio', 'fft', 'audio')
      expect(graphConsumesAudio([audio, fft, remote()], [heard])).toBe(false)
      expect(graphConsumesAudio([audio, fft, remote([SPECTRUM, METER])], [heard])).toBe(false)
      expect(graphConsumesAudio([audio, fft, node('clock', 'RTCInput'), remote([METER])],
        [heard, edge('e2', 'clock', 'hour', 'r', METER.id)])).toBe(false)
    })
  })

  describe('with sound shown only on a touch screen', () => {
    const audio = node('audio', 'Audio', { sourceId: 'kind:microphone' })
    const SPECTRUM = { id: 'widget:bars:value', dataType: 'audio' }
    const METER = { id: 'widget:meter:value', dataType: 'float' }
    const panel = (props: Record<string, unknown> = {}) => {
      const defaults = NODE_LIBRARY.find((n) => n.type === 'TransportDisplay')!.defaultProperties
      const made = node('p', 'TransportDisplay', { ...defaults, tftLayout: 'Custom design', displayId: 'screen', ...props })
      return { ...made, data: { ...made.data, inputs: [...made.data.inputs as object[], SPECTRUM, METER] } } as unknown as StudioNode
    }
    const bounds = { x: 0, y: 0, width: 100, height: 60 }
    const design = (widgets: Record<string, unknown>[] = [
      { id: 'bars', type: 'Spectrum', bounds }, { id: 'meter', type: 'ValueMeter', bounds },
    ]) => ({ screen: { displayId: 'screen', widgets } }) as unknown as DisplayDocumentRegistry
    const direct = edge('e1', 'audio', 'audio', 'p', SPECTRUM.id)
    const heard = edge('e1', 'audio', 'audio', 'fft', 'audio')
    const metered = edge('e2', 'fft', 'bass', 'p', METER.id)
    const fft = node('fft', 'FFTAnalyzer')

    it('counts sound wired straight into a Spectrum', () => {
      expect(graphConsumesAudio([audio, panel()], [direct], design())).toBe(true)
      // The decoder has no stand-in without its player.
      expect(graphConsumesAudio([node('audio', 'Audio', { sourceId: 'kind:decoder' }), panel()], [direct], design())).toBe(false)
    })

    it('counts sound that reaches a Value Meter through an FFT', () => {
      expect(graphConsumesAudio([audio, fft, panel()], [heard, metered], design())).toBe(true)
      expect(graphConsumesAudio([audio, fft, panel()], [metered], design())).toBe(false)
    })

    it('does not count a design set aside', () => {
      expect(graphConsumesAudio([audio, panel({ tftLayout: 'Now Playing' })], [direct], design())).toBe(false)
    })

    it('does not count a panel switched off, unless its Enabled is wired', () => {
      const off = panel({ enabled: false })
      expect(graphConsumesAudio([audio, off], [direct], design())).toBe(false)
      expect(graphConsumesAudio([audio, node('b', 'Button'), off],
        [direct, edge('e3', 'b', 'pressed', 'p', 'enabled')], design())).toBe(true)
    })

    it('does not count sound the screen does not show', () => {
      expect(graphConsumesAudio([audio, fft, panel()], [heard], design())).toBe(false)
      // Connected but never placed on the screen, or gone from the design.
      const unplaced = design([{ id: 'bars', type: 'Spectrum' }, { id: 'meter', type: 'ValueMeter' }])
      expect(graphConsumesAudio([audio, panel()], [direct], unplaced)).toBe(false)
      expect(graphConsumesAudio([audio, fft, panel()], [heard, metered], unplaced)).toBe(false)
      expect(graphConsumesAudio([audio, panel()], [direct], design([]))).toBe(false)
      expect(graphConsumesAudio([audio, panel()], [direct], {})).toBe(false)
      // The panel's own inputs are not widgets.
      expect(graphConsumesAudio([audio, fft, panel()],
        [heard, edge('e2', 'fft', 'bass', 'p', 'screen')], design())).toBe(false)
    })

    it('is not a use by the LEDs', () => {
      expect(ledsConsumeAudio([audio, panel()], [direct])).toBe(false)
      const remote = node('r', 'WebRemoteInput')
      const shown = { ...remote, data: { ...remote.data, inputs: [SPECTRUM] } } as unknown as StudioNode
      expect(ledsConsumeAudio([audio, shown], [edge('e1', 'audio', 'audio', 'r', SPECTRUM.id)])).toBe(false)
      expect(ledsConsumeAudio(
        [audio, node('spectrum', 'SpectrumVisualizer'), node('out', 'MatrixOutput')],
        [edge('e1', 'audio', 'audio', 'spectrum', 'audio'), edge('e2', 'spectrum', 'frame', 'out', 'frame')],
      )).toBe(true)
    })
  })

  it('returns true when a Show Engine consumes directly wired audio', () => {
    expect(graphConsumesAudio(
      [
        node('mic', 'MicInput'),
        node('pc', 'PatternCollection'),
        node('pm', 'PatternMaster'),
        node('out', 'MatrixOutput'),
      ],
      [
        edge('e1', 'mic', 'audio', 'pm', 'audio'),
        edge('e2', 'pc', 'patternset', 'pm', 'patternset'),
        edge('e4', 'pm', 'frame', 'out', 'frame'),
      ],
    )).toBe(true)
  })
})
