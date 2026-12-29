import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { resetEvaluatorState } from '../../../state/evaluator/memory'
import type { NodeEvaluator } from '../../../state/evaluator/types'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { AUDIO_REACTIVE_EVALUATORS } from '../evaluate'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

describe('visualizer timing runs on the wall clock, as the sketch millis() does', () => {
  it.each(['SpectrumVisualizer', 'Waveform'])('%s keeps easing while Master Speed holds t still', (type) => {
    resetEvaluatorState()
    const evaluate = AUDIO_REACTIVE_EVALUATORS[type] as NodeEvaluator
    const run = (level: number, elapsedT: number) => {
      const audio = {
        active: true, micActive: true, detectorSpectrum: [],
        spectrum: Array(32).fill(level), samples: Array(128).fill(level),
      }
      const ctx = {
        input: (_id: string, key: string) => (key === 'audio' ? audio : null),
        num: (_id: string, _port: string, p: Record<string, unknown>, key: string, fallback: number) => Number(p[key] ?? fallback),
        pal: () => 'citrus', t: 0, elapsedT, W: 8, H: 8, stateKey: (id: string) => `clock:${type}:${id}`,
      }
      return JSON.stringify(evaluate(ctx as never, 'v', { style: type === 'Waveform' ? 'line' : 'Bars', smoothing: 0.9 }, {} as never, type).frame)
    }
    run(0, 0)
    const first = run(1, 1 / 60)
    let later = first
    for (let i = 2; i <= 30; i++) later = run(1, i / 60)
    expect(later).not.toBe(first)
  })
})

describe('Color Trails border on a one-row or one-column canvas', () => {
  it('spreads the palette over the pixels the loops visit', () => {
    const divisor = (output: Record<string, unknown>) => {
      const cpp = generateCpp(
        [node('c', 'ColorTrails', { injectionMode: 'Rainbow Border' }), node('out', 'MatrixOutput', output)],
        [{ id: 'e', source: 'c', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as StudioEdge],
      )
      const size = (name: string) => Number(new RegExp(`#define ${name}\\s+(\\d+)`).exec(cpp)![1])
      const expr = /_ctPn=(?:fl::)?max\(1,(.*?)\);$/m.exec(cpp)![1]
      return Function('WIDTH', 'HEIGHT', `return ${expr}`)(size('WIDTH'), size('HEIGHT')) as number
    }
    expect(divisor({ form: 'strip', ledCount: 60 })).toBe(60)
    expect(divisor({ width: 16, height: 8 })).toBe(44)
  })
})
