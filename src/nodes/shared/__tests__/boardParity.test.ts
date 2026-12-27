import { beforeEach, describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { COLOR_EVALUATORS } from '../../color/evaluate'
import { speedPhase } from '../speedClock'
import type { EvalContext } from '../../../state/evaluator/types'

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

/** The sketch for one node drawing to a 16×16 output. */
function sketch(n: StudioNode, extra: StudioNode[] = [], edges: StudioEdge[] = []): string {
  return generateCpp(
    [...extra, n, node('out', 'MatrixOutput', { width: 16, height: 16 })],
    [...edges, edge(n.id, 'frame', 'out', 'frame')],
  )
}

beforeEach(() => resetEvaluatorState())

describe('a growing palette position is reduced before the byte cast', () => {
  it('Confetti drifts its colours through the palette at the preview rate, however long it runs', () => {
    const cpp = sketch(node('n', 'Confetti'))
    expect(cpp).toContain('uint8_t _drift=(uint8_t)(uint32_t)(')
    expect(cpp).toContain(' * 20.48f);')
    for (const phase of [0, 3.3, 12.4, 100, 5000.7]) {
      const board = (Math.trunc(Math.fround(phase * 20.48)) >>> 0) & 0xff
      const preview = Math.floor(((phase * 0.08) % 1) * 256)
      expect(Math.abs(board - preview)).toBeLessThanOrEqual(1)
    }
  })

  it.each([
    ['SpectrumVisualizer', { style: 'Three Band' }, ['(uint8_t)((_pt - floorf(_pt)) * 255)', '(uint8_t)((_pkt - floorf(_pkt)) * 255)']],
    ['RainRipples', {}, ['(uint8_t)((_pp-floorf(_pp))*255)']],
  ] as const)('%s wraps its scrolling position as samplePalette does', (type, props, lines) => {
    const cpp = sketch(node('n', type, props))
    for (const line of lines) expect(cpp).toContain(line)
  })

  it.each([
    ['Particles', { particleType: 'luminova' }, '(uint16_t)(int32_t)((_at*'],
    ['StringParticles', { mode: 'meteors', bed: 0.5 }, '(uint16_t)(uint32_t)(t*102.0f)'],
    ['AudioFlow', {}, '(uint16_t)(int32_t)((_x*_sc+_flow)*256)'],
  ] as const)('%s wraps its noise coordinate through a wide integer', (type, props, line) => {
    expect(sketch(node('n', type, props))).toContain(line)
  })
})

describe('chance tests fire as often on the board as in the preview', () => {
  /** How many of random8's 256 values pass `random8() < (int)(chance*256)`. */
  const fires = (chance: number) => Array.from({ length: 256 }, (_, r) => r).filter((r) => r < Math.trunc(chance * 256)).length

  it('never at 0 and always at 1', () => {
    expect(fires(0)).toBe(0)
    expect(fires(1)).toBe(256)
    expect(fires(0.5)).toBe(128)
  })

  it.each([
    ['TrebleSparks', {}, ['int _spawnChance = (int)((0.2f + constrain(_t, 0.0f, 1.0f) * 0.8f) * 256.0f);', 'if (random8() < _spawnChance) {']],
    ['Particles', { particleType: 'fountain' }, ['random8()<(int)(_rate*256.0f)']],
    ['Particles', { particleType: 'sparkle' }, ['random8()<(int)(_rate*256.0f)']],
    ['Fire', {}, ['if (random8() < _spark*256.0f)']],
    ['Fire', { fireStyle: 'fire2012' }, ['if(random8() < 120*256.0f/255.0f)']],
    ['Glitter', {}, ['random8()<(int)((_bud-_cnt)*256.0f)']],
  ] as const)('%s %o', (type, props, lines) => {
    const cpp = sketch(node('n', type, props))
    for (const line of lines) expect(cpp).toContain(line)
  })
})

describe('HeatColor matches FastLED byte for byte', () => {
  /** FastLED's HeatColor. */
  function board(temperature: number) {
    const t192 = temperature === 0 ? 0 : ((temperature * 191) >> 8) + 1
    const ramp = (t192 & 0x3f) << 2
    if (t192 & 0x80) return { r: 255, g: 255, b: ramp }
    if (t192 & 0x40) return { r: 255, g: ramp, b: 0 }
    return { r: ramp, g: 0, b: 0 }
  }

  it('across the whole 0–1 heat range', () => {
    for (let i = 0; i <= 2000; i++) {
      const heat = i / 2000
      const ctx = { num: () => heat } as unknown as EvalContext
      const preview = COLOR_EVALUATORS.HeatColor!(ctx, 'n', {}, {} as StudioNode, 'HeatColor').color
      expect(preview, `heat ${heat}`).toEqual(board(Math.trunc(Math.fround(heat * 255))))
    }
  })

  it('NaN heat is black', () => {
    const ctx = { num: () => NaN } as unknown as EvalContext
    expect(COLOR_EVALUATORS.HeatColor!(ctx, 'n', {}, {} as StudioNode, 'HeatColor').color).toEqual({ r: 0, g: 0, b: 0 })
  })
})

describe('Clock Display rounds pixel positions as the preview does', () => {
  it('halves go up, negative ones too', () => {
    const cpp = sketch(node('n', 'ClockDisplay', { displayMode: 'Analog' }))
    expect(cpp).toContain('_clkPx((int)floorf(_clkCx_n + 0.5f), (int)floorf(_clkCy_n + 0.5f), ')
    expect(cpp).not.toMatch(/_clkPx\(\(int\)roundf/)
    // roundf(-0.5f) is -1, off the matrix; the preview lights column 0.
    for (const v of [-1.5, -0.5, 0.5, 2.5]) expect(Math.floor(v + 0.5) + 0).toBe(Math.round(v) + 0)
  })
})

describe('a NaN from a formula never reaches a byte cast', () => {
  const formula = node('e', 'Expression', { formula: '(a-a)/(a-a)' })
  /** fmaxf and fminf as C defines them: a NaN argument yields the other one. */
  const fmax = (a: number, b: number) => Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.max(a, b)
  const fmin = (a: number, b: number) => Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.min(a, b)

  it('the guard lands NaN on 0 and keeps infinities at their ends', () => {
    expect([NaN, -Infinity, Infinity, 0.25].map((x) => fmin(fmax(x, 0), 1))).toEqual([0, 0, 1, 0.25])
  })

  it('the preview hands the NaN on', () => {
    const result = evaluateGraphFull([formula], [], 0, 4, 4, {}, true, true).outputs.get('e')!.result
    expect(result).toBeNaN()
  })

  it.each([
    ['Particles', 'rate', 'fminf(fmaxf(n_e_result, 0.0f), 1.0f)'],
    ['Glitter', 'density', 'fminf(fmaxf(n_e_result, 0.0f), 1.0f)'],
    ['Blur2D', 'amount', '(uint8_t)(fminf(fmaxf(n_e_result, 0.0f), 1.0f)*255.0f)'],
    ['BassPulse', 'bass', 'float _lv = fminf(fmaxf(n_e_result, 0.0f), 1.0f)'],
    ['Lightning', 'intensity', 'float _v=fminf(fmaxf(n_e_result, 0.0f), 1.0f)*_lvl'],
  ] as const)('%s %s', (type, port, line) => {
    const cpp = sketch(node('n', type), [formula], [edge('e', 'result', 'n', port)])
    // Bass Pulse keeps its own clamp, so its wire reaches it raw.
    expect(cpp).toContain(type === 'BassPulse' ? line : line.replace('n_e_result', '(isfinite(n_e_result) ? n_e_result : 0.0f)'))
  })

  it('leaves an unwired property as it was', () => {
    expect(sketch(node('n', 'BassPulse'))).toContain('float _lv = constrain(0.5, 0.0f, 1.0f)')
  })
})

describe('a NaN wire lands where the preview lands on every other route', () => {
  const formula = node('e', 'Expression', { formula: '(a-a)/(a-a)' })
  // Frame Transform emits its rates only with a picture to move.
  const wired = (type: string, port: string) => sketch(node('n', type),
    [formula, node('src', 'Plasma')],
    [edge('e', 'result', 'n', port), ...(type === 'FrameTransform' ? [edge('src', 'frame', 'n', 'frame')] : [])])
  const finite = '(isfinite(n_e_result) ? n_e_result : 0.0f)'

  it.each([
    ['BassRings', 'bass', `float _b = fl::min(1.0f, fl::max(0.0f, ${finite}));`],
    ['BassRings', 'speed', '(isfinite(n_e_result) ? 2.0f * n_e_result : 0.0f)'],
    ['Plasma', 'speed', `fminf(fmaxf(${finite}, 0.0f), 1.0f) * `],
    ['Breathe', 'bpm', `float _rate=isnan(${finite}) ? 0.0f : constrain(${finite},`],
    ['FrameTransform', 'rotationRate', `float _ftRr=${finite};`],
    ['ShapeField', 'spin', `float _spin=${finite};`],
    ['ColorTrails', 'endpointSpeed', `(${finite})*(1.0f+_ctMids*1.5f)`],
  ] as const)('%s %s', (type, port, line) => {
    expect(wired(type, port)).toContain(line)
  })

  it('Formula Pattern draws black for a value that is not a number', () => {
    expect(sketch(node('n', 'FormulaPattern'))).toContain('=isfinite(_v)?ColorFromPalette(')
  })

  it('the integrated phase takes a non-finite rate as 0 and runs on after it', () => {
    expect(speedPhase('k', 1, 2)).toBe(2)
    for (const rate of [NaN, Infinity, -Infinity]) expect(speedPhase('k', 2, rate)).toBe(2)
    expect(speedPhase('k', 3, 2)).toBe(4)
  })

  it('NaN colour controls read as the low end in the preview', () => {
    const ctx = { num: () => NaN, input: () => null } as unknown as EvalContext
    const run = (type: string) => COLOR_EVALUATORS[type]!(ctx, 'n', {}, {} as StudioNode, type).color
    expect(run('ColorTemperature')).toEqual(
      COLOR_EVALUATORS.ColorTemperature!({ num: () => 1800 } as unknown as EvalContext, 'n', {}, {} as StudioNode, 'ColorTemperature').color)
    expect(run('GradientSampler')).toEqual({ r: 0, g: 200, b: 255 })
  })
})
