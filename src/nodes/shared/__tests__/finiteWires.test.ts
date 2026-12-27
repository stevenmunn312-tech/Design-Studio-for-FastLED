import { beforeEach, describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { chance16 } from '../chance16'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const NAN = '(a-a)/(a-a)'
const INFINITY = '1/(a-a)+1/0.0000000001*0+pow(10,400)'
const guarded = '(isfinite(n_e_result) ? n_e_result : 0.0f)'

/** `type` with `port` wired from an Expression, drawn to a 16×16 output. */
function wired(type: string, port: string, props: Record<string, unknown> = {}, formula = NAN) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
  const nodes = [node('e', 'Expression', { formula }), node('n', type, props)]
  const edges = [edge('e', 'result', 'n', port)]
  if (definition.outputs.some((o) => o.id === 'field')) {
    nodes.push(node('view', 'FieldToFrame'))
    edges.push(edge('n', 'field', 'view', 'field'), edge('view', 'frame', 'out', 'frame'))
  } else edges.push(edge('n', 'frame', 'out', 'frame'))
  nodes.push(node('out', 'MatrixOutput', { width: 16, height: 16 }))
  return { nodes, edges }
}

beforeEach(() => resetEvaluatorState())

describe('a non-finite wire into a drawing node reads 0 on both sides', () => {
  const cases = [
    ['GradientField', 'angle', { gradientType: 'angular' }],
    ['GradientField', 'cx', { gradientType: 'radial' }],
    ['ShapeField', 'rotation', {}],
    ['ShapeField', 'size', {}],
    ['ReactionDiffusion', 'feed', {}],
    ['Shape', 'sides', { shape: 'polygon' }],
    ['PolarGradient', 'angleOffset', {}],
    ['Boids', 'separation', {}],
  ] as const

  it.each(cases)('%s %s is guarded in the sketch', (type, port, props) => {
    const { nodes, edges } = wired(type, port, props)
    const reads = generateCpp(nodes, edges).split('\n').filter((line) => /n_e_result\b/.test(line) && !/float n_e_result|n_e_result =/.test(line))
    expect(reads.length).toBeGreaterThan(0)
    for (const line of reads) expect(line.replaceAll(guarded, ''), line).not.toContain('n_e_result')
  })

  it.each(cases)('%s %s draws as 0 does in the preview', (type, port, props) => {
    const frame = (formula: string) => {
      resetEvaluatorState()
      const { nodes, edges } = wired(type, port, { ...props, seed: 7 }, formula)
      return evaluateGraphFull(nodes, edges, 0.5, 16, 16, {}, true, true).outputs.get('n')
    }
    expect(frame(NAN)).toEqual(frame('0'))
    expect(frame(INFINITY)).toEqual(frame('0'))
  })

  it('guards a wire read through floatExpr as well', () => {
    const { nodes, edges } = wired('WaveSim', 'splashX')
    expect(generateCpp(nodes, edges)).toContain(`float _wsSx=constrain(${guarded},0.0f,1.0f);`)
  })

  it('rejects an infinity ahead of an integer cast', () => {
    const { nodes, edges } = wired('Starfield', 'count')
    expect(generateCpp(nodes, edges)).toContain(`(int)floorf(${guarded}`)
  })

  it('guards a wired colour channel before its byte cast', () => {
    const { nodes, edges } = wired('SolidColor', 'r')
    expect(generateCpp(nodes, edges)).toContain(`(uint8_t)(constrain(${guarded}, 0.0f, 255.0f) + 0.5f)`)
  })
})

describe('non-finite wires outside the drawing tables', () => {
  const formula = node('e', 'Expression', { formula: NAN })
  const out = node('out', 'MatrixOutput', { width: 16, height: 16 })
  const sketch = (type: string, port: string, output: string, props: Record<string, unknown> = {}) => generateCpp(
    [formula, node('n', type, props), node('sink', 'BrightnessMod'), node('src', 'SolidColor'), out],
    [edge('e', 'result', 'n', port), edge('n', output, 'sink', 'brightness'),
      edge('src', 'frame', 'sink', 'frame'), edge('sink', 'frame', 'out', 'frame')],
  )

  it.each([
    ['Interval', 'interval', 'pulse', `fmaxf(50.0f, (${guarded})*1000.0f)`],
    ['Ease', 't', 'result', '(uint8_t)(fminf(fmaxf(n_e_result, 0.0f), 1.0f) * 255)'],
    ['Smooth', 'value', 'result', '|| !isfinite(n_n_result)'],
  ] as const)('%s %s', (type, port, output, text) => {
    expect(sketch(type, port, output)).toContain(text)
  })

  it('a NaN brightness wire leaves the LED output dark, not undefined', () => {
    const cpp = generateCpp([formula, node('src', 'SolidColor'), out],
      [edge('src', 'frame', 'out', 'frame'), edge('e', 'result', 'out', 'brightness')])
    expect(cpp).toContain('fminf(fmaxf(n_e_result, 0.0f), 1.0f)')
  })

  it('Smooth takes up the next value after a NaN in the preview', () => {
    const run = (text: string, t: number) => evaluateGraphFull(
      [node('e', 'Expression', { formula: text }), node('n', 'Smooth')],
      [edge('e', 'result', 'n', 'value')], t, 4, 4, {}, true, true).outputs.get('n')!.result
    run(NAN, 0)
    expect(run('0.5', 1)).toBe(0.5)
  })
})

describe('the audio analyser controls cannot store a NaN', () => {
  const sketch = (type: string, port: string, output: string) => generateCpp(
    [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41 }), node('audio', 'Audio', { sourceId: 'mic' }),
      node('e', 'Expression', { formula: NAN }), node('n', type), node('bars', 'BassPulse'),
      node('out', 'MatrixOutput', { width: 16, height: 16 })],
    [edge('audio', 'audio', 'n', 'audio'), edge('e', 'result', 'n', port), edge('n', output, 'bars', 'bass'),
      edge('bars', 'frame', 'out', 'frame')],
  )

  it.each([
    ['FFTAnalyzer', 'gain', 'bass', 'fminf(fmaxf(n_e_result, 0.25f), 4.0f)'],
    ['FFTAnalyzer', 'smoothing', 'bass', 'fminf(fmaxf(n_e_result, 0.0f), 0.95f)'],
    ['FrequencyBand', 'smoothing', 'level', 'fminf(fmaxf(n_e_result, 0.0f), 0.95f)'],
    ['PercussionDetect', 'decay', 'kick', 'fminf(fmaxf(n_e_result, 0.0f), 0.98f)'],
  ] as const)('%s %s', (type, port, output, text) => {
    expect(sketch(type, port, output)).toContain(text)
  })

  it('Audio → Hue holds a finite balance through a NaN band', () => {
    const cpp = generateCpp(
      [node('e', 'Expression', { formula: NAN }), node('n', 'AudioHue', { mode: 'balance' }), node('c', 'HSVToRGB'),
        node('src', 'SolidColor'), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [edge('e', 'result', 'n', 'bass'), edge('n', 'hue', 'c', 'h'), edge('c', 'color', 'src', 'color'),
        edge('src', 'frame', 'out', 'frame')])
    expect(cpp).toContain(`_b=fmaxf(0.0f,${guarded})`)
  })
})

describe('a chance out of random16() fires as the preview does', () => {
  it.each([0, 1e-9, 1 / 65536, 0.3, 0.5, 0.999999, 1])('at %s', (p) => {
    const threshold = Math.trunc(Math.fround(Math.fround(p) * 65536))
    expect(threshold / 65536).toBe(chance16(p))
    expect(Math.abs(chance16(p) - p)).toBeLessThan(1 / 65536)
  })

  it('never fires at 0 and always at 1', () => {
    expect(chance16(0)).toBe(0)
    expect(chance16(1)).toBe(1)
  })

  it.each([
    ['StringParticles', { mode: 'meteors', bed: 0.5 }, 'random16()<(uint32_t)((_sp*0.3f)*65536.0f)'],
    ['StringParticles', { mode: 'drift' }, 'random16()<(uint32_t)((_sp)*65536.0f)'],
    ['DigitalRain', {}, 'random16()<(uint32_t)((fminf(1.0f,'],
  ] as const)('%s draws out of 65536', (type, props, text) => {
    const cpp = generateCpp([node('n', type, props), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [edge('n', 'frame', 'out', 'frame')])
    expect(cpp).toContain(text)
    expect(cpp).not.toContain('65535.0f<')
  })
})

describe('a palette position that rounds up to 1 wraps to 0 before the byte cast', () => {
  it('is reached in float: a tiny negative plus 1 is exactly 1', () => {
    expect(Math.fround(Math.fround(-1e-9) + 1)).toBe(1)
  })

  it.each([
    ['KickShock', '_ksPf'], ['TurbulentBloom', '_tbPf'], ['BeatKaleidoscope', '_bkHf'], ['Spiral', '_spPf'], ['SpectraMosaic', '_pi'],
  ])('%s', (type, name) => {
    const cpp = generateCpp([node('n', type), node('out', 'MatrixOutput', { width: 16, height: 16 })],
      [edge('n', 'frame', 'out', 'frame')])
    expect(cpp).toContain(`if(${name}>=1.0f)${name}=0.0f;`)
  })
})
