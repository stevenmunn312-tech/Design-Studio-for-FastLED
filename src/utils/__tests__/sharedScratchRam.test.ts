// The estimate prices the scratch buffers a sketch declares once the generator
// has let buffers that are never live together share storage
// (codegen/scratchSharing.ts). It gates deploys, so it may never fall below
// what the generated C++ declares.

import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../codegen/cppGenerator'
import { parseBufferDecl, type RenderBufferType } from '../../codegen/renderBuffers'
import { buildPatternRenderers } from '../../codegen/showGenerator'
import type { GroupRegistry } from '../../state/evaluator/types'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import { BUNDLED_PATTERNS } from '../../state/patterns/bundledPatterns'
import { estimateFirmwareRam, estimatePatternFirmwareRam } from '../firmwareRamEstimate'

const DIMS = { w: 16, h: 16 }
const LEDS = DIMS.w * DIMS.h
const FIELD = LEDS * 4
const FRAME = LEDS * 3
const BYTES: Record<RenderBufferType, number> = { CRGB: FRAME, float: FIELD }

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}.${sourceHandle}-${target}.${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

type Graph = { nodes: StudioNode[]; edges: StudioEdge[] }

/** The bytes of render buffers a sketch declares, shared scratch counted once. */
function declared(lines: readonly string[]) {
  const bytes = { scratch: 0, kept: 0 }
  for (const line of lines) {
    const buffer = parseBufferDecl(line)
    if (buffer && buffer.name !== 'leds') bytes[buffer.persists ? 'kept' : 'scratch'] += BYTES[buffer.type]
    const ring = line.match(/^CRGB \w*_fb_\w+\[(\d+)\]\[NUM_LEDS\];/)
    if (ring) bytes.kept += Number(ring[1]) * FRAME
  }
  return bytes
}

/** What the show generator declares for one pattern, generated as the SD player does. */
const patternDeclares = (graph: Graph) =>
  declared(buildPatternRenderers(['p'], { p: graph } as unknown as GroupRegistry, [], true, true).buffers)

/** Noise through `length` field nodes in a row, painted into one frame. */
function fieldChain(length: number, end: StudioNode): Graph {
  const chain = Array.from({ length }, (_, i) => node(`f${i}`, i === 0 ? 'FieldNoise' : 'FieldLevels'))
  return {
    nodes: [...chain, node('paint', 'FieldToFrame'), end],
    edges: [
      ...chain.slice(1).map((entry, i) => wire(`f${i}`, 'field', entry.id, 'fieldIn')),
      wire(`f${length - 1}`, 'field', 'paint', 'fieldIn'),
      wire('paint', 'frame', end.id, 'frame'),
    ],
  }
}

describe('scratch buffers that share storage', () => {
  it('charges a pattern of chained fields the two that are live together, not every node', () => {
    for (const length of [3, 8, 22]) {
      const graph = fieldChain(length, node('go', 'GroupOutput'))
      expect(patternDeclares(graph).scratch).toBeLessThanOrEqual(2 * FIELD)
      expect(estimatePatternFirmwareRam(graph, DIMS).scratchBytes, `${length} fields`).toBe(2 * FIELD)
    }
  })

  it('charges a plain sketch the same way', () => {
    const { nodes, edges } = fieldChain(12, node('out', 'MatrixOutput', { form: 'matrix', width: DIMS.w, height: DIMS.h }))
    const real = declared(generateCpp(nodes, edges).split('\n'))
    const estimate = estimateFirmwareRam(nodes, edges)!
    expect(estimate.fieldBufferBytes).toBe(2 * FIELD)
    expect(estimate.fieldBufferBytes + estimate.frameBufferBytes).toBeGreaterThanOrEqual(real.scratch + real.kept)
  })

  it('never falls below what the generator declares for a bundled pattern, nor far above', () => {
    const under: string[] = [], over: string[] = []
    for (const pattern of BUNDLED_PATTERNS) {
      const graph = pattern.subgraph as unknown as Graph
      const real = patternDeclares(graph)
      const estimate = estimatePatternFirmwareRam(graph, DIMS)
      const row = `${pattern.name}: scratch ${estimate.scratchBytes} for ${real.scratch}, total ${estimate.totalBytes} for ${real.scratch + real.kept}`
      // A frame the estimate files as kept may be scratch in the sketch (a type
      // that persists only in some variants), so it is held on the total.
      if (estimate.totalBytes < real.scratch + real.kept) under.push(row)
      if (estimate.scratchBytes > real.scratch + 3 * FRAME) over.push(row)
    }
    expect(under).toEqual([])
    expect(over).toEqual([])
  })

  it.each([
    // A long field chain, two layered ones, a simulation, persistent trails, a string.
    'Bass Furnace', 'Prismatic Waterfall Cathedral', 'Reaction Bloom', 'String Moon Comet', 'String Ocean Drift',
  ])('%s: scratch within two frames above the sketch', (name) => {
    const pattern = BUNDLED_PATTERNS.find((entry) => entry.name === name)
    expect(pattern, name).toBeDefined()
    const graph = pattern!.subgraph as unknown as Graph
    const { scratch } = patternDeclares(graph)
    const estimate = estimatePatternFirmwareRam(graph, DIMS).scratchBytes
    expect(estimate).toBeGreaterThanOrEqual(scratch)
    expect(estimate - scratch).toBeLessThanOrEqual(2 * FRAME)
  })

  it('charges a show its pool, sized per type by whichever pattern needs most', () => {
    const names = ['Bass Furnace', 'Prismatic Waterfall Cathedral', 'Reaction Bloom']
    const patterns = BUNDLED_PATTERNS.filter((pattern) => names.includes(pattern.name))
    const ids = patterns.map((pattern) => pattern.id)
    const groups = Object.fromEntries(patterns.map((pattern) => [pattern.id, pattern.subgraph])) as unknown as GroupRegistry
    const nodes = [
      node('set', 'PatternCollection', { patternIds: ids }), node('show', 'PatternSlideshow'),
      node('out', 'MatrixOutput', { form: 'matrix', width: DIMS.w, height: DIMS.h }),
    ]
    const edges = [wire('set', 'patternset', 'show', 'patternset'), wire('show', 'frame', 'out', 'frame')]
    const bare = estimateFirmwareRam(nodes, edges)!
    const priced = estimateFirmwareRam(nodes, edges, undefined, groups)!
    const real = declared(buildPatternRenderers(ids, groups, [], true, true).buffers)
    const buffers = priced.frameBufferBytes + priced.fieldBufferBytes - bare.frameBufferBytes - bare.fieldBufferBytes
    // The transition pair is the show's own.
    expect(buffers - 2 * FRAME).toBeGreaterThanOrEqual(real.scratch)
    expect(buffers - 2 * FRAME - real.scratch - real.kept).toBeLessThanOrEqual(3 * FRAME)
  })

  it('shares nothing when a Code node leaves the generator unable to read the statements', () => {
    const code = '#ifdef ESP32\nif (true) {\n#else\nif (false) {\n#endif\n}'
    const chain = fieldChain(6, node('go', 'GroupOutput'))
    const graph = {
      nodes: [...chain.nodes, node('code', 'Code', { code })],
      edges: [...chain.edges.filter((edge) => edge.target !== 'go'), wire('paint', 'frame', 'code', 'frame'), wire('code', 'frame', 'go', 'frame')],
    }
    const real = patternDeclares(graph)
    expect(real.scratch).toBe(6 * FIELD + FRAME)
    expect(estimatePatternFirmwareRam(graph, DIMS).scratchBytes).toBeGreaterThanOrEqual(real.scratch)
  })

  it('never falls below a sketch that draws a still chain once and keeps its buffers', () => {
    const out = node('out', 'MatrixOutput', { form: 'matrix', width: DIMS.w, height: DIMS.h })
    const still = {
      nodes: [node('g', 'GradientField'), node('l', 'FieldTransform'), node('m', 'FieldTransform'), node('paint', 'FieldToFrame'), out],
      edges: [wire('g', 'field', 'l', 'fieldIn'), wire('l', 'field', 'm', 'fieldIn'), wire('m', 'field', 'paint', 'fieldIn'), wire('paint', 'frame', 'out', 'frame')],
    }
    const real = declared(generateCpp(still.nodes, still.edges).split('\n'))
    expect(real.kept).toBeGreaterThan(0)
    const estimate = estimateFirmwareRam(still.nodes, still.edges)!
    expect(estimate.fieldBufferBytes + estimate.frameBufferBytes).toBeGreaterThanOrEqual(real.scratch + real.kept)
  })

  it('counts the branch that feeds a Frame Stream beside the LED output', () => {
    const chain = fieldChain(4, node('out', 'MatrixOutput', { form: 'matrix', width: DIMS.w, height: DIMS.h }))
    const nodes = [...chain.nodes, node('plasma', 'Plasma'), node('blur', 'Blur2D'), node('stream', 'FrameStream')]
    const edges = [...chain.edges, wire('plasma', 'frame', 'blur', 'frame'), wire('blur', 'frame', 'stream', 'frame')]
    const real = declared(generateCpp(nodes, edges).split('\n'))
    const estimate = estimateFirmwareRam(nodes, edges)!
    expect(estimate.frameBufferBytes).toBeGreaterThanOrEqual(FRAME)
    expect(estimate.fieldBufferBytes + estimate.frameBufferBytes).toBeGreaterThanOrEqual(real.scratch + real.kept)
  })

  it.each(['Boids', 'StringParticles'])('charges %s the fixed pool its emitter declares', (type) => {
    const graph = { nodes: [node('n', type, { colorMode: 'density' }), node('go', 'GroupOutput')], edges: [wire('n', 'frame', 'go', 'frame')] }
    const render = buildPatternRenderers(['p'], { p: graph } as unknown as GroupRegistry, [], true, true).functions[0]
    let pool = 0
    for (const [, cppType, list] of render.matchAll(/static (float|int|uint8_t) ([^;=]*\[\d+\][^;=]*);/g)) {
      for (const [, size] of list.matchAll(/\w+\[(\d+)\]/g)) pool += Number(size) * (cppType === 'uint8_t' ? 1 : 4)
    }
    expect(pool).toBeGreaterThan(0)
    const trail = type === 'StringParticles' ? FRAME : 0
    const palettes = 48
    expect(estimatePatternFirmwareRam(graph, DIMS).keptBytes).toBeGreaterThanOrEqual(pool + trail)
    expect(estimatePatternFirmwareRam(graph, DIMS).keptBytes).toBeLessThanOrEqual(pool + trail + palettes)
  })
})
