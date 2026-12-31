import { describe, it, expect } from 'vitest'
import { COMPOSITE_EVALUATORS } from '../evaluate'
import { generateCpp } from '../../../codegen/cppGenerator'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'
import { feedbackFrame, feedbackSource, kaleidoSource } from '../../shared/integerPatterns'
import type { RGB } from '../../../state/palettes/ledColor'
import type { EvalContext } from '../../../state/evaluator/types'
import type { StudioNode, StudioEdge } from '../../../state/graphStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const edge = (id: string, source: string, target: string, sourceHandle: string, targetHandle: string) =>
  ({ id, source, target, sourceHandle, targetHandle }) as unknown as StudioEdge
const studio = {} as StudioNode
let run = 0

describe('Blur2D', () => {
  const blur = (frame: RGB[][], amount: number) => COMPOSITE_EVALUATORS.Blur2D!({
    input: () => frame, num: () => amount, W: frame[0].length, H: frame.length,
  } as unknown as EvalContext, 'n', {}, studio, 'Blur2D').frame as RGB[][]

  it('leaves the frame alone at amount 0, as blur2d(…, 0) does', () => {
    const frame = [[{ r: 0, g: 0, b: 0 }, { r: 255, g: 100, b: 7 }, { r: 0, g: 0, b: 0 }]]
    expect(blur(frame, 0)).toEqual(frame)
  })

  it("runs FastLED's row then column pass on a grid, byte for byte", () => {
    // amount 128/255 -> byte 128: keep 127, seep 64. Rows: [0,255,0] -> [64,127,64].
    // The column pass over two such rows then keeps 127/255 and seeps 64 into
    // the neighbour row.
    const px = (v: number) => ({ r: v, g: v, b: v })
    const row = [px(0), px(255), px(0)]
    const out = blur([row, row.map(() => px(0))], 128 / 255 + 1e-9)
    expect(out[0].map((p) => p.r)).toEqual([32, 63, 32])
    expect(out[1].map((p) => p.r)).toEqual([16, 32, 16])
  })

  it('runs a single blur1d pass on a one-row or one-column strip', () => {
    // blur1d keeps 127 and seeps 64 once: [0,255,0] -> [64,127,64], not dimmed twice.
    const px = (v: number) => ({ r: v, g: v, b: v })
    expect(blur([[px(0), px(255), px(0)]], 128 / 255 + 1e-9)).toEqual([[px(64), px(127), px(64)]])
    expect(blur([[px(0)], [px(255)], [px(0)]], 128 / 255 + 1e-9)).toEqual([[px(64)], [px(127)], [px(64)]])
  })

  it('does not blank a strip at full amount', () => {
    const px = (v: number) => ({ r: v, g: v, b: v })
    const out = blur([[px(0), px(200), px(0)]], 1)
    expect(out[0].some((p) => p.r > 0)).toBe(true)
  })
})

describe('Trails', () => {
  const fadeToBlackBy = (leds: RGB[], n: number, by: number) => {
    for (let i = 0; i < n; i++) {
      leds[i].r = (leds[i].r * (256 - by)) >> 8
      leds[i].g = (leds[i].g * (256 - by)) >> 8
      leds[i].b = (leds[i].b * (256 - by)) >> 8
    }
  }
  const simulate = (decay: number, frames: number, lit: (k: number) => boolean) => {
    const W = 4, H = 1
    const input = (k: number): RGB[][] => [Array.from({ length: W }, (_, x) => (lit(k) && x === k % W ? { r: 250, g: 120, b: 9 } : { r: 0, g: 0, b: 0 }))]
    const cpp = generateCpp([node('src', 'Code', 'code'), node('tr', 'Trails', 'composite', { decay }), node('out', 'MatrixOutput', 'output', { width: W, height: H })], [
      edge('e1', 'src', 'tr', 'frame', 'frame'), edge('e2', 'tr', 'out', 'frame', 'frame'),
    ])
    const lines = cpp.split('\n')
    const start = lines.findIndex((line) => line.includes('// Trails:'))
    const end = lines.findIndex((line, i) => i > start && line === '  }')
    const block = lines.slice(start, end + 1).map((line) => line.replace(/buf_src\b/g, 'src_in'))
    const step = compileCppSnippet(block, ['NUM_LEDS', 'buf_tr', 'src_in', 'CRGB', 't', 'fadeToBlackBy'], [])
    const board: RGB[] = Array.from({ length: W }, () => ({ r: 0, g: 0, b: 0 }))
    const key = `trails-${run++}`
    for (let k = 0; k < frames; k++) {
      const frame = input(k)
      const t = k / 60
      step(k * 16, { NUM_LEDS: W, buf_tr: board as never, src_in: frame[0] as never, CRGB: ((r: number, g: number, b: number) => ({ r, g, b })) as never, t, fadeToBlackBy: fadeToBlackBy as never })
      const preview = COMPOSITE_EVALUATORS.Trails!({
        input: () => frame, num: () => decay, t, W, H, stateKey: () => key,
      } as unknown as EvalContext, 'tr', {}, studio, 'Trails').frame as RGB[][]
      expect(board).toEqual(preview[0])
    }
    return board
  }

  it('fades on the board as in the preview, even at the default decay', () => {
    const board = simulate(0.15, 12, () => true)
    // And it does fade: the first lit pixel has decayed from 250.
    expect(board[0].r).toBeLessThan(250)
  })

  it('fades all the way to black at the default decay', () => {
    // Rounded per frame, a channel under ~148 lost less than half a level a
    // frame at 0.15 and stayed lit for ever. Its 3.4 s half-life runs a
    // full-scale channel out within 25 s, on both sides.
    const board = simulate(0.15, 1500, (k) => k < 4)
    expect(board.every((px) => px.r === 0 && px.g === 0 && px.b === 0)).toBe(true)
  })
})

/**
 * Runs a colour node's per-pixel firmware loop on `pixels` and returns them.
 * `head` names the line that opens the loop (its seed copy is dropped, the
 * buffer is already the input); the body runs to the loop's closing line.
 */
function runPixelLoop(nodeType: string, properties: Record<string, unknown>, pixels: RGB[], head: RegExp): RGB[] {
  const cpp = generateCpp([node('src', 'Code', 'code'), node('fx', nodeType, 'composite', properties),
    node('out', 'MatrixOutput', 'output', { width: pixels.length, height: 1 })], [
    edge('e1', 'src', 'fx', 'frame', 'frame'), edge('e2', 'fx', 'out', 'frame', 'frame'),
  ])
  const lines = cpp.split('\n')
  const start = lines.findIndex((line) => head.test(line))
  const end = lines.findIndex((line, i) => i > start && line.trim() === '} }')
  const opening = lines[start].replace(/^.*?(float _\w+ = )/, '$1')
  const block = [opening, ...lines.slice(start + 1, end), '}']
  const leds = pixels.map((px) => ({ ...px }))
  compileCppSnippet(block, ['NUM_LEDS', 'buf_fx'], [])(0, { NUM_LEDS: leds.length, buf_fx: leds as never })
  return leds
}

describe('Frame Feedback', () => {
  // One lit pixel for two frames, one on each echo chain of a two-frame delay,
  // then black: the echo is all that remains.
  const echo = (fps: number, seconds: number, delayFrames: number, fade: number, key: string) => {
    let out: RGB[][] = []
    for (let k = 0; k <= fps * seconds; k++) {
      const lit = k < 2 ? 200 : 0
      const frame: RGB[][] = [[{ r: lit, g: lit, b: lit }, { r: 0, g: 0, b: 0 }]]
      out = COMPOSITE_EVALUATORS.FrameFeedback!({
        input: () => frame, num: (_i: string, _p: string, p: Record<string, unknown>, k2: string, d: number) => Number(p[k2] ?? d),
        t: k / fps, W: 2, H: 1, stateKey: () => key,
      } as unknown as EvalContext, 'fb', { delayFrames, fade, amount: 1, blendMode: 'lighten', feedbackTransform: 'none' },
      studio, 'FrameFeedback').frame as RGB[][]
      out = out.map((row) => row.map((px) => ({ ...px })))
    }
    return out[0][0].r
  }

  it('fades its echo by time, so the frame rate does not change how long it rings', () => {
    // Per frame, 0.05 a pass at 30 fps had the echo ring twice as long as at 60.
    const at60 = echo(60, 0.5, 1, 0.05, 'fb-60')
    const at30 = echo(30, 0.5, 1, 0.05, 'fb-30')
    expect(at60).toBeGreaterThan(0)
    // FastLED's flooring fadeToBlackBy takes about half a level per spend and
    // 60 fps spends twice as often, so allow a quarter; per frame it was 92 to 43.
    expect(Math.abs(at60 - at30)).toBeLessThanOrEqual(Math.max(8, at60 * 0.25))
  })

  it('turns and zooms the echo together in Zoom + Turn', () => {
    // The kernel's source point is within a pixel of the exact turn-then-zoom.
    const W = 16, H = 12, angle = 7, scale = 0.85
    const frame = feedbackFrame(0, 0, angle, scale)
    const a = angle * Math.PI / 180, cx = (W - 1) / 2, cy = (H - 1) / 2
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const at = feedbackSource('zoomTurn', x, y, W, H, frame)
        const rx = (x - cx) * Math.cos(a) + (y - cy) * Math.sin(a), ry = (y - cy) * Math.cos(a) - (x - cx) * Math.sin(a)
        const ex = cx + rx / scale, ey = cy + ry / scale
        // Off the canvas only where the exact point is at or past an edge.
        if (at < 0) { expect(ex < 0.5 || ex > W - 1.5 || ey < 0.5 || ey > H - 1.5, `,${y}`).toBe(true); continue }
        expect(Math.abs(at % W - ex), `${x},${y}`).toBeLessThanOrEqual(1)
        expect(Math.abs(Math.trunc(at / W) - ey), `${x},${y}`).toBeLessThanOrEqual(1)
      }
    }
    const cpp = generateCpp([node('src', 'Code', 'code'), node('fb', 'FrameFeedback', 'composite', { feedbackTransform: 'zoomTurn', angle, scale }),
      node('out', 'MatrixOutput', 'output', { width: W, height: H })], [edge('e1', 'src', 'fb', 'frame', 'frame'), edge('e2', 'fb', 'out', 'frame', 'frame')])
    expect(cpp).toContain('int32_t _frx=(_fpx*_fbCo+_fpy*_fbSi)>>15,_fry=(_fpy*_fbCo-_fpx*_fbSi)>>15;')
  })

  it('fades every echo chain when the delay is longer than one frame', () => {
    // A slow fade saved up and spent on alternate frames would land on one
    // chain only, and the other's echo would never fade.
    expect(echo(60, 4, 2, 0.02, 'fb-chain')).toBeGreaterThan(0)
    expect(echo(60, 12, 2, 0.02, 'fb-chain-late')).toBe(0)
  })
})

describe('Mirror', () => {
  const frameOf = (W: number, H: number) => Array.from({ length: H }, (_, y) =>
    Array.from({ length: W }, (_, x) => ({ r: (x * 37 + y * 11) % 256, g: (x * 5 + y * 71) % 256, b: (x * y * 13 + 7) % 256 })))
  const board = (properties: Record<string, unknown>, src: RGB[][]): RGB[] => {
    const W = src[0].length, H = src.length
    const cpp = generateCpp([node('src', 'Code', 'code'), node('fx', 'Mirror', 'composite', properties),
      node('out', 'MatrixOutput', 'output', { width: W, height: H })], [
      edge('e1', 'src', 'fx', 'frame', 'frame'), edge('e2', 'fx', 'out', 'frame', 'frame'),
    ])
    const lines = cpp.split('\n')
    const start = lines.findIndex((line) => line.startsWith('  { for(int _y=0;_y<HEIGHT;_y++)'))
    const end = lines.findIndex((line, i) => i > start && line.trimEnd().endsWith(';}}'))
    const block = lines.slice(start, end + 1).map((line) => line.replace('  { for(', '  for(').replace(/CRGB (_b|_x)=/, 'let $1=').replace(/;\}\}$/, ';}'))
    const [, input] = block.join('\n').match(/=(\w+)\[_sy\*WIDTH\+_sx\]/)!
    const [, output] = block.join('\n').match(/(\w+)\[_y\*WIDTH\+_x\]=/)!
    const out: RGB[] = Array.from({ length: W * H }, () => ({ r: 0, g: 0, b: 0 }))
    compileCppSnippet(block, ['WIDTH', 'HEIGHT', input, output, 'CRGB', 'scale8', 'qadd8'], [])(0, {
      WIDTH: W, HEIGHT: H, [input]: src.flat() as never, [output]: out as never,
      CRGB: ((r: number, g: number, b: number) => ({ r, g, b })) as never,
      scale8: ((v: number, s: number) => (v * (s + 1)) >> 8) as never,
      qadd8: ((a: number, b: number) => Math.min(255, a + b)) as never,
    })
    return out
  }
  const preview = (properties: Record<string, unknown>, src: RGB[][]) => COMPOSITE_EVALUATORS.Mirror!({
    input: (_id: string, port: string, fallback: unknown = null) => (port === 'frame' ? src : fallback),
    num: (_id: string, _port: string, p: Record<string, unknown>, key: string, def: number) => Number(p[key] ?? def),
    W: src[0].length, H: src.length,
  } as unknown as EvalContext, 'fx', properties, studio, 'Mirror').frame as RGB[][]

  it.each([[4, 4], [8, 3], [3, 7]])('folds and glows in whole bytes the same way on a %ix%i matrix', (W, H) => {
    const src = frameOf(W, H)
    for (const mirrorMode of ['horizontal', 'vertical', 'quad', 'diagonal']) {
      for (const glow of [false, true]) {
        const properties = { mirrorMode, glow, glowAmount: 0.6, r: 255, g: 200, b: 90 }
        expect(board(properties, src), `${mirrorMode} glow ${glow}`).toEqual(preview(properties, src).flat())
      }
    }
  })

  // Radial, the old Kaleidoscope: its kernel's C++ is held to this preview by
  // integerPatternsNativeParity.test.ts, turned and unturned.
  const radial = (properties: Record<string, unknown>, src: RGB[][], t = 0, key = `radial-${run++}`) => COMPOSITE_EVALUATORS.Mirror!({
    input: (_id: string, port: string, fallback: unknown = null) => (port === 'frame' ? src : fallback),
    num: (_id: string, _port: string, p: Record<string, unknown>, k: string, def: number) => Number(p[k] ?? def),
    t, stateKey: () => key, W: src[0].length, H: src.length,
  } as unknown as EvalContext, 'fx', { mirrorMode: 'radial', ...properties }, studio, 'Mirror').frame as RGB[][]

  it('folds radially through the Kaleidoscope kernel, unturned at rotation 0', () => {
    const src = frameOf(9, 6)
    for (const segments of [2, 6, 16]) {
      const wedge = Math.trunc(65536 / segments)
      const expected = Array.from({ length: 6 }, (_, y) => Array.from({ length: 9 }, (_, x) => {
        const i = kaleidoSource(x, y, 9, 6, wedge)
        return i < 0 ? { r: 0, g: 0, b: 0 } : src[Math.trunc(i / 9)][i % 9]
      }))
      expect(radial({ segments }, src)).toEqual(expected)
      expect(radial({ segments, rotation: 0, spin: 0 }, src)).toEqual(expected)
    }
  })

  // The fold's wedge is its upper half, so on one row every source used to
  // land below the canvas and a strip drew black.
  it('lights a one-row strip, the source held on the row and moved by Spin', () => {
    const src = frameOf(30, 1)
    const lit = (f: RGB[][]) => f[0].filter((c) => c.r || c.g || c.b).length
    for (const segments of [2, 6]) {
      const still = radial({ segments }, src)
      // The far-left pixel folds a full half-width out, off the canvas, as
      // it does on a matrix's middle row.
      expect(lit(still), `${segments} segments`).toBeGreaterThanOrEqual(29)
      expect(radial({ segments, spin: 30 }, src, 1)).not.toEqual(still)
    }
  })

  // The one-row fix did not cover a column, so a 1-wide strip drew black.
  it('lights a one-column strip as the one-row strip, turned on its side', () => {
    const column = frameOf(1, 30)
    const lit = (f: RGB[][]) => f.filter((row) => row[0].r || row[0].g || row[0].b).length
    for (const segments of [2, 6]) {
      expect(lit(radial({ segments }, column)), `${segments} segments`).toBeGreaterThanOrEqual(29)
      expect(radial({ segments, spin: 30 }, column, 1)).not.toEqual(radial({ segments }, column))
    }
    // The column's fold is the row's with x and y swapped.
    const row = frameOf(30, 1)
    const wedge = Math.trunc(65536 / 6)
    for (let i = 0; i < 30; i++) expect(kaleidoSource(0, i, 1, 30, wedge)).toBe(kaleidoSource(i, 0, 30, 1, wedge))
    expect(row[0]).toHaveLength(30)
  })

  it('turns the radial fold by Rotation, a whole wedge coming back round', () => {
    const src = frameOf(8, 8)
    const still = radial({ segments: 4 }, src)
    expect(radial({ segments: 4, rotation: 45 }, src)).not.toEqual(still)
    expect(radial({ segments: 4, rotation: 90 }, src)).toEqual(still)
    expect(radial({ segments: 4, rotation: -90 }, src)).toEqual(still)
  })

  it('keeps the radial fold turning by Spin on the speed clock', () => {
    const src = frameOf(8, 8)
    // 22.5 degrees a second for two seconds is the 45-degree Rotation.
    expect(radial({ segments: 8, spin: 22.5 }, src, 2)).toEqual(radial({ segments: 8, rotation: 45 }, src))
  })

  it('has no glow radially, whatever the glow fields say', () => {
    const src = frameOf(6, 6)
    expect(radial({ segments: 5, glow: true, glowAmount: 1 }, src)).toEqual(radial({ segments: 5 }, src))
  })

  it('folds a wide panel across its own corner-to-corner diagonal', () => {
    const src = frameOf(8, 3)
    const out = preview({ mirrorMode: 'diagonal', glow: false }, src)
    // The bottom row lies below the diagonal and keeps its own pixels;
    // clamping min(x, y) had copied pixel (2, 2) across every column past 2.
    expect(out[2]).toEqual(src[2])
    // Above the diagonal, the top row mirrors the first column.
    expect(out[0][7]).toEqual(src[2][0])
    expect(out[0][0]).toEqual(src[0][0])
  })
})

describe('Brightness', () => {
  it('rounds on the board as the preview does', () => {
    const pixels = [{ r: 1, g: 3, b: 5 }, { r: 255, g: 128, b: 77 }, { r: 0, g: 254, b: 9 }]
    for (const brightness of [0.5, 0.3, 1, 1.7, 3]) {
      const cpp = generateCpp([node('src', 'Code', 'code'), node('fx', 'BrightnessMod', 'composite', { brightness }),
        node('out', 'MatrixOutput', 'output', { width: pixels.length, height: 1 })], [
        edge('e1', 'src', 'fx', 'frame', 'frame'), edge('e2', 'fx', 'out', 'frame', 'frame'),
      ])
      const line = cpp.split('\n').find((l) => l.includes('float _br ='))!
      const statement = line.slice(line.indexOf('float _br =')).replace(/ \}$/, '')
      const buffer = statement.match(/(\w+)\[_i\] = CRGB/)![1]
      const leds = pixels.map((px) => ({ ...px }))
      compileCppSnippet([statement], ['NUM_LEDS', buffer, 'CRGB'], [])(0, {
        NUM_LEDS: leds.length, [buffer]: leds as never, CRGB: ((r: number, g: number, b: number) => ({ r, g, b })) as never,
      })
      const preview = COMPOSITE_EVALUATORS.BrightnessMod!({
        input: () => [pixels], num: () => brightness,
      } as unknown as EvalContext, 'fx', {}, studio, 'BrightnessMod').frame as RGB[][]
      expect(leds, `brightness ${brightness}`).toEqual(preview[0])
    }
  })
})

describe('Saturation', () => {
  const preview = (properties: Record<string, unknown>, pixels: RGB[]) => COMPOSITE_EVALUATORS.Saturation!({
    input: (_id: string, port: string, fallback: unknown) => (port === 'frame' ? [pixels] : fallback), num: (_id: string, _port: string, props: Record<string, unknown>) => Number(props.amount),
  } as unknown as EvalContext, 'fx', properties, studio, 'Saturation').frame as RGB[][]

  it('keeps brightness the same way on the board, rounding both sides', () => {
    // Every channel lands somewhere off a whole level, so truncating on one
    // side would show here.
    const pixels = [
      { r: 170, g: 140, b: 120 }, { r: 12, g: 200, b: 255 }, { r: 3, g: 2, b: 1 },
      { r: 250, g: 128, b: 9 }, { r: 90, g: 90, b: 91 }, { r: 0, g: 0, b: 0 },
    ]
    for (const amount of [0, 0.4, 1.375, 1.825, 2]) {
      const properties = { amount, keepBrightness: true }
      expect(runPixelLoop('Saturation', properties, pixels, /float _sm = fmaxf/), `amount ${amount}`)
        .toEqual(preview(properties, pixels)[0])
    }
  })
})

describe('Blend', () => {
  const pixels = (...values: number[][]) => values.map(([r, g, b]) => ({ r, g, b }))
  const A = pixels([0, 255, 17], [255, 128, 3], [90, 90, 90], [1, 2, 254])
  const B = pixels([255, 0, 200], [0, 127, 250], [91, 10, 0], [254, 253, 1])

  // Every mode, normal included, crosses on the same bytes on both sides.
  it.each(['normal', 'multiply', 'screen', 'overlay', 'add', 'difference', 'lighten'])('runs %s through the shared kernel', (blendMode) => {
    for (const amount of [0, 0.25, 0.5, 0.999, 1]) {
      const properties = { blendMode, amount }
      const cpp = generateCpp([node('a', 'Code', 'code'), node('b', 'Code', 'code'), node('bl', 'Blend', 'composite', properties),
        node('out', 'MatrixOutput', 'output', { width: A.length, height: 1 })], [
        edge('e1', 'a', 'bl', 'frame', 'a'), edge('e2', 'b', 'bl', 'frame', 'b'), edge('e3', 'bl', 'out', 'frame', 'frame'),
      ])
      const lines = cpp.split('\n')
      const start = lines.findIndex((line) => line.includes('uint8_t _opAll='))
      const end = lines.findIndex((line, i) => i > start && line.trim().endsWith('} }'))
      const pair = lines.slice(start, end + 1).join('\n').match(/CRGB _a=(\w+)\[_i\], _b=(\w+)\[_i\];/)!
      const block = lines.slice(start, end + 1).map((line) => line.replace('CRGB _a=', 'let _a=').replace(/\} \}$/, '}'))
      const leds = A.map((px) => ({ ...px }))
      compileCppSnippet(block, ['NUM_LEDS', pair[1], pair[2], 'CRGB'], [])(0, {
        NUM_LEDS: leds.length, [pair[1]]: leds as never, [pair[2]]: B as never,
        CRGB: ((r: number, g: number, b: number) => ({ r, g, b })) as never,
      })
      const preview = COMPOSITE_EVALUATORS.Blend!({
        input: (_id: string, port: string) => (port === 'a' ? [A] : port === 'b' ? [B] : null),
        num: () => amount, W: A.length, H: 1,
      } as unknown as EvalContext, 'bl', properties, studio, 'Blend').frame as RGB[][]
      expect(leds, `${blendMode} at ${amount}`).toEqual(preview[0])
    }
  })
})

describe('Zones', () => {
  const W = 9, H = 5
  const source: RGB[][] = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => ({ r: x * 20, g: y * 40, b: 7 })))

  it('fits a whole frame into a zone the same way on the board', () => {
    const properties = { aX: 0.2, aY: 0.1, aW: 0.5, aH: 0.7, aFit: true, bEnabled: false, cEnabled: false, dEnabled: false }
    const cpp = generateCpp([node('z', 'Zones', 'composite', properties), node('a', 'Code', 'code'),
      node('out', 'MatrixOutput', 'output', { width: W, height: H })], [edge('e1', 'a', 'z', 'frame', 'a'), edge('e2', 'z', 'out', 'frame', 'frame')])
    const lines = cpp.split('\n')
    const start = lines.findIndex((line) => line.includes('int _zx0='))
    const block = lines.slice(start, start + 4)
    const [, out, zone] = block[3].match(/(\w+)\[_y\*WIDTH\+_x\] = (\w+)\[_sy\*WIDTH\+_sx\]/)!
    const board: RGB[] = Array.from({ length: W * H }, () => ({ r: 0, g: 0, b: 0 }))
    compileCppSnippet(block, ['WIDTH', 'HEIGHT', out, zone], [])(0, {
      WIDTH: W, HEIGHT: H, [out]: board as never, [zone]: source.flat() as never,
    })
    const preview = COMPOSITE_EVALUATORS.Zones!({
      input: (_id: string, port: string, fallback: unknown) => (port === 'a' ? source : fallback), W, H,
    } as unknown as EvalContext, 'z', properties, studio, 'Zones').frame as RGB[][]
    expect(board).toEqual(preview.flat())
    // The zone is columns 2-5 and rows 1-3; each pixel reads the source under
    // its centre, so its corners reach the source's first and last row.
    expect(preview[1][2]).toEqual(source[0][1])
    expect(preview[3][5]).toEqual(source[H - 1][7])
  })
})

describe('Zones and Blend', () => {
  it('rounds zone edges as the preview does', () => {
    const cpp = generateCpp([
      node('z', 'Zones', 'composite', { aX: 0.3, aW: 0.4 }), node('a', 'Code', 'code'),
      node('out', 'MatrixOutput', 'output', { width: 16, height: 4 }),
    ], [edge('e1', 'a', 'z', 'frame', 'a'), edge('e2', 'z', 'out', 'frame', 'frame')])
    // 0.3*16 = 4.8 starts the zone at column 5, as Math.round does.
    expect(cpp).toContain('for (int _x=(int)floorf(0.3f*WIDTH+0.5f); _x<(int)floorf(0.7f*WIDTH+0.5f) && _x<WIDTH; _x++)')
  })

  it('holds a wired Blend amount to 0..1 before the byte cast', () => {
    const cpp = generateCpp([
      node('bl', 'Blend', 'composite', { blendMode: 'normal', amount: 1.5 }), node('a', 'Code', 'code'), node('b', 'Code', 'code'),
      node('out', 'MatrixOutput', 'output', { width: 4, height: 4 }),
    ], [edge('e1', 'a', 'bl', 'frame', 'a'), edge('e2', 'b', 'bl', 'frame', 'b'), edge('e3', 'bl', 'out', 'frame', 'frame')])
    expect(cpp).toContain('(uint8_t)(constrain(1.5,0.0f,1.0f)*255.0f)')
  })
})

describe('Invert with no frame', () => {
  it('draws black on the board, as the preview does', () => {
    const cpp = generateCpp([node('i', 'Invert', 'composite'), node('out', 'MatrixOutput', 'output', { width: 4, height: 4 })],
      [edge('e1', 'i', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('=255-')
    expect(cpp).toContain('CRGB::Black); // Invert: no input')
  })
})
