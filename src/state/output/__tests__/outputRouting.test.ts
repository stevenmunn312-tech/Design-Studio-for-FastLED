import { describe, expect, it } from 'vitest'
import { compositionDims, leadingOutputRoutes, outputMirrorLeaders, outputRenderPasses, outputRoutes, previewRenderPasses, renderBufferDims, routeFrame } from '../outputRouting'
import type { StudioNode } from '../../graphStore'

function output(id: string, properties: Record<string, unknown>): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: `Output ${id}`, nodeType: 'MatrixOutput', category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

describe('multi-output routing', () => {
  it('names a route by its form, not the library label the node keeps', () => {
    const named = (label: string, node: StudioNode) => ({ ...node, data: { ...node.data, label } })
    const labels = outputRoutes([
      named('LED Matrix', output('s', { form: 'strip', ledCount: 30 })),
      named('LED Matrix', output('r', { form: 'ring', ledCount: 16 })),
      named('LED Matrix', output('m', { form: 'matrix', width: 8, height: 8 })),
      named('Porch', output('p', { form: 'strip', ledCount: 30 })),
    ]).map((route) => route.label)
    expect(labels).toEqual(['LED String', 'LED Ring', 'LED Matrix', 'Porch'])
  })

  it('gives an auxiliary-only preview one evaluator pass without inventing an LED route', () => {
    expect(outputRenderPasses([], [])).toEqual([])
    expect(previewRenderPasses([], [], 24, 12)).toEqual([
      { key: 'preview-24x12', width: 24, height: 12, routes: [] },
    ])
  })

  it('defaults separate outputs to native rendering and groups equal shapes', () => {
    const nodes = [
      output('strip', { form: 'strip', ledCount: 60, dataPin: 5 }),
      output('matrix-a', { form: 'matrix', width: 16, height: 16, dataPin: 6 }),
      output('matrix-b', { form: 'matrix', width: 16, height: 16, dataPin: 7 }),
    ]
    const passes = outputRenderPasses(nodes, [
      { source: 'pattern', target: 'strip', targetHandle: 'frame' },
      { source: 'pattern', target: 'matrix-a', targetHandle: 'frame' },
      { source: 'pattern', target: 'matrix-b', targetHandle: 'frame' },
    ])

    expect(outputRoutes(nodes).map((route) => route.routeMode)).toEqual(['native', 'native', 'native'])
    expect(passes.map((pass) => [pass.key, pass.routes.map((route) => route.id)])).toEqual([
      ['60x1', ['strip']],
      ['16x16', ['matrix-a', 'matrix-b']],
    ])
  })

  it('sizes render buffers as the sketch does: the largest native pass, not widest by tallest', () => {
    const nodes = [
      output('strip', { form: 'strip', ledCount: 720, dataPin: 5 }),
      output('matrix', { form: 'matrix', width: 16, height: 16, dataPin: 6 }),
    ]
    const edges = [
      { source: 'pattern', target: 'strip', targetHandle: 'frame' },
      { source: 'pattern', target: 'matrix', targetHandle: 'frame' },
    ]
    // The representative canvas is 720 x 16; no pass renders it.
    expect(compositionDims(nodes, edges)).toEqual({ w: 720, h: 16 })
    expect(renderBufferDims(nodes, edges)).toEqual({ w: 720, h: 1 })
    // Shared (fit) routes do render the composition.
    const fit = nodes.map((node) => output(node.id, { ...node.data.properties, routeMode: 'fit' }))
    expect(renderBufferDims(fit, edges)).toEqual({ w: 720, h: 16 })
    // One output is its own canvas either way.
    expect(renderBufferDims(nodes.slice(0, 1), edges.slice(0, 1))).toEqual({ w: 720, h: 1 })
  })

  it('uses the largest supersampled route as the composition canvas', () => {
    const nodes = [output('a', { width: 8, height: 16 }), output('b', { width: 16, height: 8, renderResolution: '2x smooth' })]
    expect(compositionDims(nodes)).toEqual({ w: 32, h: 16 })
  })

  it('ignores outputs with nothing wired into their Frame input', () => {
    // Reported from the bench: a 60-LED strip sitting on the canvas unconnected
    // stretched the shared canvas to 60 wide, and the 16x16 matrix beside it
    // then fit that whole width into 16 columns and showed a squashed sliver.
    const nodes = [
      output('matrix', { width: 16, height: 16 }),
      output('strip', { width: 60, height: 1 }),
    ]
    const edges = [{ target: 'matrix', targetHandle: 'frame' }]
    expect(compositionDims(nodes, edges)).toEqual({ w: 16, h: 16 })
    expect(outputRenderPasses(nodes, edges).map((pass) => pass.key)).toEqual(['16x16'])
  })

  it('still sizes from every route when none are wired yet', () => {
    const nodes = [output('a', { width: 8, height: 4 }), output('b', { width: 4, height: 12 })]
    expect(compositionDims(nodes, [])).toEqual({ w: 8, h: 12 })
  })

  it('sizes from all connected routes, not just the first', () => {
    const nodes = [
      output('matrix', { width: 16, height: 16 }),
      output('strip', { width: 60, height: 1 }),
    ]
    const edges = [
      { target: 'matrix', targetHandle: 'frame' },
      { target: 'strip', targetHandle: 'frame' },
    ]
    expect(compositionDims(nodes, edges)).toEqual({ w: 60, h: 16 })
  })

  it('fits a composition into a smaller route with a box average', () => {
    const route = outputRoutes([output('a', { width: 1, height: 1, routeMode: 'fit' })])[0]
    const frame = [[{ r: 0, g: 10, b: 20 }, { r: 100, g: 30, b: 40 }]]
    expect(routeFrame(frame, route, 2, 1)).toEqual([[{ r: 50, g: 20, b: 30 }]])
  })

  it('crops from the configured wrapped origin', () => {
    const route = outputRoutes([output('a', { width: 1, height: 1, routeMode: 'crop', routeX: 1, routeY: 0 })])[0]
    const frame = [[{ r: 1, g: 2, b: 3 }, { r: 4, g: 5, b: 6 }]]
    expect(routeFrame(frame, route, 2, 1)).toEqual([[{ r: 4, g: 5, b: 6 }]])
  })
})

describe('runs wired in parallel off one pin', () => {
  const feed = (target: string) => ({ source: 'pattern', sourceHandle: 'frame', target, targetHandle: 'frame' })

  it('makes the second run a mirror of the first when both share a frame and a pin', () => {
    const nodes = [
      output('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      output('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    const edges = [feed('a'), feed('b')]
    const leaders = outputMirrorLeaders(outputRoutes(nodes), edges)
    expect(leaders.get('a')).toBe('a')
    expect(leaders.get('b')).toBe('a')
    // One controller, so one array in the sketch.
    expect(leadingOutputRoutes(nodes, edges).map((route) => route.id)).toEqual(['a'])
  })

  it('keeps same-frame runs on different pins independent', () => {
    // Two GPIOs is a real setup — cable length, signal integrity — and reading
    // it as a mirror would silently drop one of the user's runs.
    const nodes = [
      output('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      output('b', { form: 'matrix', width: 16, height: 16, dataPin: 19 }),
    ]
    const edges = [feed('a'), feed('b')]
    expect(leadingOutputRoutes(nodes, edges).map((route) => route.id)).toEqual(['a', 'b'])
  })

  it('does not group runs on one pin that show different frames', () => {
    const nodes = [
      output('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      output('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    const edges = [feed('a'), { source: 'other', sourceHandle: 'frame', target: 'b', targetHandle: 'frame' }]
    expect(leadingOutputRoutes(nodes, edges).map((route) => route.id)).toEqual(['a', 'b'])
  })

  it('never groups a HUB75 panel, which has a ribbon rather than a data pin', () => {
    const nodes = [
      output('a', { form: 'hub75', width: 64, height: 32, dataPin: 18 }),
      output('b', { form: 'hub75', width: 64, height: 32, dataPin: 18 }),
    ]
    const edges = [feed('a'), feed('b')]
    expect(leadingOutputRoutes(nodes, edges).map((route) => route.id)).toEqual(['a', 'b'])
  })

  it('leaves an unwired output alone, however its pin is set', () => {
    const nodes = [
      output('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      output('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    expect(leadingOutputRoutes(nodes, [feed('a')]).map((route) => route.id)).toEqual(['a', 'b'])
  })

  it('does not let a mirror stretch the shared canvas', () => {
    // The mirror shows the leader's array, so nothing ever renders at its size.
    const nodes = [
      output('a', { form: 'matrix', width: 8, height: 8, dataPin: 18 }),
      output('b', { form: 'matrix', width: 32, height: 32, dataPin: 18 }),
    ]
    expect(compositionDims(nodes, [feed('a'), feed('b')])).toEqual({ w: 8, h: 8 })
  })
})

describe('routing per LED output form', () => {
  it('routes a string as one row of its own length', () => {
    const route = outputRoutes([output('s', { form: 'strip', ledCount: 90 })])[0]
    expect(route.form).toBe('strip')
    expect([route.width, route.height]).toEqual([90, 1])
    expect(route.ring).toBeNull()
    expect(route.corkscrew).toBeNull()
  })

  it('claims a square canvas for a ring but stays a chain of LEDs', () => {
    // A ring's route is 1 x N like a strip's — that is the order it is wired in
    // — while the canvas it reads is the square its circle is inscribed in.
    const route = outputRoutes([output('r', { form: 'ring', ledCount: 24 })])[0]
    expect([route.width, route.height]).toEqual([24, 1])
    expect([route.canvasW, route.canvasH]).toEqual([8, 8])
    expect(compositionDims([output('r', { form: 'ring', ledCount: 24 })])).toEqual({ w: 8, h: 8 })
  })

  it('reads a circle out of the composition rather than a rectangle', () => {
    const route = outputRoutes([output('r', { form: 'ring', ledCount: 4, ringStartAngle: 0, ringDirection: 'cw' })])[0]
    // A 3x3 canvas with a distinct colour at each compass point.
    const black = { r: 0, g: 0, b: 0 }
    const frame = [
      [black, { r: 1, g: 0, b: 0 }, black],
      [{ r: 0, g: 0, b: 4 }, black, { r: 0, g: 2, b: 0 }],
      [black, { r: 0, g: 0, b: 3 }, black],
    ]
    // Top, right, bottom, left — clockwise from 12 o'clock.
    expect(routeFrame(frame, route, 3, 3)).toEqual([[
      { r: 1, g: 0, b: 0 }, { r: 0, g: 2, b: 0 }, { r: 0, g: 0, b: 3 }, { r: 0, g: 0, b: 4 },
    ]])
  })

  it('routes a corkscrew through its unwrapped cylindrical helix', () => {
    const props = {
      form: 'corkscrew', ledCount: 9, corkscrewTurns: 1,
      corkscrewStartAngle: 0, corkscrewDirection: 'cw',
      corkscrewDiameterMm: 100, corkscrewHeightMm: 100,
    }
    const route = outputRoutes([output('c', props)])[0]
    expect(route.form).toBe('corkscrew')
    expect([route.width, route.height]).toEqual([9, 1])
    expect(route.canvasW * route.canvasH).toBeGreaterThan(1)
    expect(route.corkscrew).toMatchObject({ ledCount: 9, turns: 1, startAngle: 0, direction: 'cw' })

    const frame = Array.from({ length: route.canvasH }, (_, y) =>
      Array.from({ length: route.canvasW }, (_, x) => ({ r: x, g: y, b: (y * route.canvasW) + x })))
    const routed = routeFrame(frame, route, route.canvasW, route.canvasH)!
    expect(routed).toHaveLength(1)
    expect(routed[0]).toHaveLength(9)
    // The helix begins at front-centre/top and ends at front-centre/bottom.
    expect(routed[0][0].r).toBe(Math.round((route.canvasW - 1) / 2))
    expect(routed[0][0].g).toBe(0)
    expect(routed[0][8].g).toBe(route.canvasH - 1)
  })

  it('samples a ring against the canvas that exists, not the one it asked for', () => {
    // A ring beside a bigger matrix reads the shared 5x5 canvas, not the 3x3 its
    // own circumference asked for. Indexing a 3x3 map into a 5x5 frame lights
    // every LED from the wrong pixel — and silently, since both are in range.
    const nodes = [
      output('r', { form: 'ring', ledCount: 4, ringStartAngle: 0, ringDirection: 'cw' }),
      output('m', { form: 'matrix', width: 5, height: 5 }),
    ]
    expect(compositionDims(nodes)).toEqual({ w: 5, h: 5 })
    const route = outputRoutes(nodes)[0]
    const black = { r: 0, g: 0, b: 0 }
    const row = (...cells: Array<{ r: number; g: number; b: number }>) => cells
    // Colour only the compass points of the 5x5 canvas the ring will read.
    const frame = [
      row(black, black, { r: 1, g: 0, b: 0 }, black, black),
      row(black, black, black, black, black),
      row({ r: 0, g: 0, b: 4 }, black, black, black, { r: 0, g: 2, b: 0 }),
      row(black, black, black, black, black),
      row(black, black, { r: 0, g: 0, b: 3 }, black, black),
    ]
    expect(routeFrame(frame, route, 5, 5)).toEqual([[
      { r: 1, g: 0, b: 0 }, { r: 0, g: 2, b: 0 }, { r: 0, g: 0, b: 3 }, { r: 0, g: 0, b: 4 },
    ]])
  })

  it('renders a half-resolution matrix on a canvas halved and rounded up', () => {
    const nodes = [output('a', { form: 'matrix', width: 15, height: 9, renderResolution: 'Half' })]
    const [route] = outputRoutes(nodes)
    expect(route.renderScale).toBe(0.5)
    expect(compositionDims(nodes)).toEqual({ w: 8, h: 5 })
    expect(outputRenderPasses(nodes, [{ source: 'p', target: 'a', targetHandle: 'frame' }])[0].key).toBe('8x5')
  })

  it('ignores Half on a chain, on HUB75 and on a shared canvas, and 2x smooth is never half', () => {
    const scale = (props: Record<string, unknown>) =>
      outputRoutes([output('a', { width: 16, height: 16, renderResolution: 'Half', ...props })])[0].renderScale
    expect(scale({ form: 'strip', ledCount: 30 })).toBe(1)
    expect(scale({ form: 'ring', ledCount: 24 })).toBe(1)
    expect(scale({ form: 'hub75' })).toBe(1)
    expect(scale({ routeMode: 'fit' })).toBe(1)
    expect(scale({ renderResolution: '2x smooth' })).toBe(1)
    const [smooth] = outputRoutes([output('a', { width: 16, height: 16, renderResolution: '2x smooth' })])
    expect(smooth.supersample).toBe(2)
    expect(smooth.renderScale).toBe(1)
  })

  it('upscales a half-resolution frame bilinearly and keeps flat colour, corners and order', () => {
    const [route] = outputRoutes([output('a', { form: 'matrix', width: 8, height: 4, renderResolution: 'Half' })])
    const px = (r: number) => ({ r, g: r, b: r })
    const flat = [[px(90), px(90), px(90), px(90)], [px(90), px(90), px(90), px(90)]]
    const flatOut = routeFrame(flat, route, 4, 2)!
    expect(flatOut.flat().every((p) => Math.abs(p.r - 90) < 1e-9)).toBe(true)

    const ramp = [[px(0), px(100), px(200), px(255)], [px(0), px(100), px(200), px(255)]]
    const out = routeFrame(ramp, route, 4, 2)!
    expect(out).toHaveLength(4)
    expect(out[0]).toHaveLength(8)
    expect(out[0][0].r).toBeCloseTo(0, 6)
    expect(out[0][7].r).toBeCloseTo(255, 6)
    for (let x = 1; x < 8; x++) expect(out[1][x].r).toBeGreaterThanOrEqual(out[1][x - 1].r)
    // An interior pixel sits strictly between its neighbours' source values.
    expect(out[1][3].r).toBeGreaterThan(100)
    expect(out[1][3].r).toBeLessThan(200)
  })

  it('ignores supersampling on a chain but honours an explicit shared-canvas crop', () => {
    const route = outputRoutes([output('s', {
      form: 'strip', ledCount: 30, renderResolution: '2x smooth', routeMode: 'crop', routeX: 5,
    })])[0]
    expect(route.supersample).toBe(1)
    expect(route.routeMode).toBe('crop')
  })
})
