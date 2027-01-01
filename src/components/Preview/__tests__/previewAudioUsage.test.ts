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

    it('does not count sound into an item that is not placed on the page', () => {
      const bounds = { x: 0, y: 0, width: 100, height: 60 }
      const DISPLAY = { id: 'display', dataType: 'display' }
      const made = remote([SPECTRUM, METER, DISPLAY])
      const named = { ...made, data: { ...made.data, properties: { displayId: 'page' } } } as unknown as StudioNode
      const page = (...widgets: Record<string, unknown>[]) => (
        { page: { displayId: 'page', surface: 'phone', widgets } }) as unknown as DisplayDocumentRegistry
      const fft = node('fft', 'FFTAnalyzer')
      const show = node('show', 'PatternSlideshow')
      const cases: [Record<string, unknown>, StudioNode[], StudioEdge[]][] = [
        [{ id: 'bars', type: 'Spectrum' }, [audio, named], [edge('e1', 'audio', 'audio', 'r', SPECTRUM.id)]],
        [{ id: 'meter', type: 'Value Meter' }, [audio, fft, named],
          [edge('e1', 'audio', 'audio', 'fft', 'audio'), edge('e2', 'fft', 'bass', 'r', METER.id)]],
        // The Display input is read by the items bound to a field of it.
        [{ id: 'now', type: 'Pattern Browser', properties: { source: 'selection' } }, [audio, show, named],
          [edge('e1', 'audio', 'audio', 'show', 'audio'), edge('e2', 'show', 'display', 'r', DISPLAY.id)]],
      ]
      for (const [widget, nodes, edges] of cases) {
        expect(graphConsumesAudio(nodes, edges, page({ ...widget, bounds })), String(widget.type)).toBe(true)
        expect(graphConsumesAudio(nodes, edges, page(widget)), String(widget.type)).toBe(false)
        expect(graphConsumesAudio(nodes, edges, page({ id: 'other', type: 'Progress', bounds })), String(widget.type)).toBe(false)
        // Nothing says what is placed until the design is there.
        expect(graphConsumesAudio(nodes, edges), String(widget.type)).toBe(true)
      }
    })
  })

  describe('with sound shown only on a touch screen', () => {
    const audio = node('audio', 'Audio', { sourceId: 'kind:microphone' })
    const SPECTRUM = { id: 'widget:bars:value', dataType: 'audio' }
    const METER = { id: 'widget:meter:value', dataType: 'float' }
    const panel = (props: Record<string, unknown> = {}) => {
      const defaults = NODE_LIBRARY.find((n) => n.type === 'TransportDisplay')!.defaultProperties
      const made = node('p', 'TransportDisplay', { ...defaults, tftLayout: 'Custom design', displayId: 'screen',
        partId: 'ili9341-xpt2046-touch-320x240', ...props })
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

    describe('with a control on a page or a screen driving the LEDs', () => {
      const out = node('out', 'MatrixOutput')
      const touch = node('t', 'TouchInput', { panelId: 'p' })
      const slid = edge('o1', 't', 'widget:slider:out', 'out', 'brightness')

      it('does not count sound the remote only shows', () => {
        const remote = node('r', 'WebRemoteInput')
        const page = { ...remote, data: { ...remote.data, inputs: [SPECTRUM] } } as unknown as StudioNode
        const nodes = [audio, page, out]
        const edges = [edge('e1', 'audio', 'audio', 'r', SPECTRUM.id), edge('o1', 'r', 'control:speed', 'out', 'brightness')]
        expect(ledsConsumeAudio(nodes, edges)).toBe(false)
        expect(graphConsumesAudio(nodes, edges)).toBe(true)
      })

      it('does not count sound the panel only shows', () => {
        const nodes = [audio, fft, panel(), touch, out]
        const edges = [heard, metered, slid]
        expect(ledsConsumeAudio(nodes, edges, design())).toBe(false)
        expect(graphConsumesAudio(nodes, edges, design())).toBe(true)
      })

      it('does not count sound into a switched off or unplaced widget of the control\'s panel', () => {
        expect(graphConsumesAudio([audio, fft, panel({ enabled: false }), touch, out], [heard, metered, slid], design())).toBe(false)
        const unplaced = design([{ id: 'meter', type: 'ValueMeter' }])
        expect(graphConsumesAudio([audio, fft, panel(), touch, out], [heard, metered, slid], unplaced)).toBe(false)
      })

      it('counts sound a Set wire carries into the control', () => {
        const set = edge('e2', 'fft', 'bass', 'p', 'widget:slider:set')
        const nodes = [audio, fft, panel(), touch, out]
        expect(ledsConsumeAudio(nodes, [heard, set, slid], design())).toBe(true)
        // Another widget's Set wire does not reach this output.
        const other = edge('e2', 'fft', 'bass', 'p', 'widget:other:set')
        expect(ledsConsumeAudio(nodes, [heard, other, slid], design())).toBe(false)
        // A dark panel, a design set aside and glass without touch all rest.
        for (const props of [{ enabled: false }, { tftLayout: 'Now Playing' }, { partId: 'none' }]) {
          expect(ledsConsumeAudio([audio, fft, panel(props), touch, out], [heard, set, slid], design())).toBe(false)
        }
      })

      it('counts sound that switches the panel with the control', () => {
        const gate = edge('e2', 'fft', 'bass', 'p', 'enabled')
        expect(ledsConsumeAudio([audio, fft, panel(), touch, out], [heard, gate, slid], design())).toBe(true)
      })

      it('counts a Set wire of a control carried on Controls', () => {
        const widgets = design([{ id: 'dim', type: 'Slider', bounds, properties: { controlRole: 'outputBrightness' } }])
        const bundle = edge('o1', 't', 'controls', 'out', 'controls')
        const set = edge('e2', 'fft', 'bass', 'p', 'widget:dim:set')
        expect(ledsConsumeAudio([audio, fft, panel(), touch, out], [heard, set, bundle], widgets)).toBe(true)
        expect(ledsConsumeAudio([audio, fft, panel(), touch, out], [heard, metered, bundle], widgets)).toBe(false)
      })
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
