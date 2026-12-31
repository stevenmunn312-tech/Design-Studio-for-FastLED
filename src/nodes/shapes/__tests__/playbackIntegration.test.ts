/*
 * A rate or mix changed late in a run carries on from where the animation is:
 * the elapsed time is never multiplied again by the new setting, on either
 * side.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { resetEvaluatorState } from '../../../state/evaluator/memory'
import { sdvFrameIndex } from '../../../state/evaluator/sdVideo'
import { speedPhase } from '../../shared/speedClock'
import { speedPhaseCpp } from '../../shared/speedClockCpp'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'
import type { EvalContext } from '../../../state/evaluator/types'
import type { RGB } from '../../../state/palettes/ledColor'
import type { StudioNode } from '../../../state/graphStore'
import { SHAPES_EVALUATORS } from '../evaluate'

beforeEach(() => resetEvaluatorState())

function polar(t: number, radialMix: number): RGB[][] {
  const ctx = {
    t, W: 8, H: 8, stateKey: (id: string) => id, pal: () => 'rainbow',
    num: (_id: string, key: string, _p: unknown, _prop: string, fallback: number) => (key === 'radialMix' ? radialMix : fallback),
  } as unknown as EvalContext
  const frame = SHAPES_EVALUATORS.PolarGradient!(ctx, 'p', {}, {} as StudioNode, 'PolarGradient').frame as RGB[][]
  return frame.map((row) => row.map((px) => ({ ...px })))
}

const difference = (a: RGB[][], b: RGB[][]) =>
  Math.max(...a.flatMap((row, y) => row.map((px, x) => Math.abs(px.r - b[y][x].r) + Math.abs(px.g - b[y][x].g) + Math.abs(px.b - b[y][x].b))))

describe('late setting changes', () => {
  it('Polar Gradient does not jump when Radial Mix moves an hour in', () => {
    const before = polar(3600, 0.5)
    // 1/256 of mix, one frame later: an hour of spin used to re-weigh with it.
    expect(difference(before, polar(3600 + 1 / 60, 0.5 + 1 / 256))).toBeLessThan(60)
  })

  it('SD Video carries on from its frame when Speed changes', () => {
    const frameAt = (t: number, speed: number) => sdvFrameIndex(speedPhase('sd', t, speed), 30, 100_000, true)
    frameAt(0, 1)
    expect(frameAt(600, 1)).toBe(18_000)
    expect(frameAt(600.1, 2)).toBe(18_006)
    // The sketch's accumulator is the same rule.
    const lines: string[] = []
    const phase = speedPhaseCpp((line) => lines.push(line), 'sd', 'in_speed')
    const step = compileCppSnippet([`float t = millis() / 1000.0f;`, ...lines], ['in_speed'], [phase])
    step(0, { in_speed: 1 })
    step(600_000, { in_speed: 1 })
    expect(step(600_100, { in_speed: 2 })[phase]).toBeCloseTo(600.2)
  })

  it('a playback rate change steps an animation on from where it is', () => {
    const animation = {
      w: 1, h: 1, durations: Array(10).fill(100),
      frames: Array.from({ length: 10 }, (_, i) => ({ w: 1, h: 1, pixels: [i * 20, 0, 0] })),
    }
    const red = (t: number, rate: number) => {
      const ctx = {
        elapsedT: t, W: 1, H: 1, stateKey: (id: string) => id,
        input: (_id: string, _port: string, fallback: unknown) => fallback,
        num: (_id: string, key: string, _p: unknown, _prop: string, fallback: number) => (key === 'playbackRate' ? rate : fallback),
      } as unknown as EvalContext
      return (SHAPES_EVALUATORS.Image!(ctx, 'img', { animation }, {} as StudioNode, 'Image').frame as RGB[][])[0][0].r
    }
    red(0, 1)
    expect(red(600.05, 1)).toBe(0)
    // 100 ms at rate 2 is two frames on, not the ten minutes re-counted.
    expect(red(600.15, 2)).toBe(40)

    const node = (id: string, nodeType: string, properties: Record<string, unknown>) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
    }) as unknown as StudioNode
    const cpp = generateCpp([node('img', 'Image', { animation }), node('out', 'MatrixOutput', { width: 4, height: 4 })],
      [{ id: 'e', source: 'img', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }])
    expect(cpp).toContain('static uint64_t _ipos_img=0; static uint32_t _ims_img=0;')
    expect(cpp).toContain('_ipos_img+=(uint64_t)(uint32_t)(_inow-_ims_img)*')
  })
})
