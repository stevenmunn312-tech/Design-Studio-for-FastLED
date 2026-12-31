/*
 * A switch with a socket is a promise that the wire flips it while the show
 * runs, in the preview and on the board. Every on/off property input of the
 * pattern, field, palette and composite nodes is walked here, so a new switch
 * socket that one side ignores fails by name.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateCpp } from '../../codegen/cppGenerator'
import { evaluateGraph, resetEvaluatorState } from '../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { isPropertyEnabled, libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import { propertyInputsFor } from '../../state/propertyInputs'

/** The settings a switch needs before it does anything, where the defaults do not reach it. */
const SETUP: Record<string, Record<string, unknown>[]> = {
  'SpectrumVisualizer.mirror': [{ style: 'Three Band', bass: 0.9, mids: 0.2, treble: 0.6 }],
  'ColorTrails.independentAxes': [{ xSpeed: 0.9, xScale: 0.9, xStrength: 0.2 }],
  'Text.wrap': [{ text: 'ABCDEF', scroll: 9 }, { text: 'ABCDEF', scroll: 9, units: 'pixels' }],
  'Shape.wrap': [{ cx: 1, cy: 0 }],
  'Saturation.keepBrightness': [{ amount: 2 }],
  'Mirror.glow': ['horizontal', 'vertical', 'quad', 'diagonal'].map((mirrorMode) => ({ mirrorMode })),
  'Noise.wrapX': ['fbm', 'inoise8', 'noise4d', 'worley', 'plasma', 'gabor'].map((noiseType) => ({ noiseType })),
  'FieldNoise.wrapX': ['fbm', 'simplex', 'noise4d', 'worley', 'plasma', 'gabor'].map((noiseType) => ({ noiseType })),
  'Fire.mirror': [{}, { fireStyle: 'fire2012' }, { direction: 'left' }],
  'FrameTransform.flipX': [{}, { rotation: 30 }], 'FrameTransform.flipY': [{}, { rotation: 30 }],
  'FieldLevels.invert': [{ low: 0.2, high: 0.7 }],
}

const IMAGE = { w: 3, h: 2, pixels: [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 0, 255, 255, 40, 0, 90] }

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

/** The node into an LED output, with its frame and field inputs fed. */
function graph(nodeType: string, properties: Record<string, unknown>, extra: StudioNode[] = [], wires: StudioEdge[] = []) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  const nodes = [node('target', nodeType, nodeType === 'Image' ? { image: IMAGE, ...properties } : properties),
    node('out', 'MatrixOutput', { width: 16, height: 8 }), ...extra]
  const edges = [...wires]
  const feed = { frame: ['Plasma', 'frame'], field: ['FieldNoise', 'field'] } as const
  // A drop to ripple across Wave Sim's edges.
  if (nodeType === 'WaveSim') {
    nodes.push(node('drop', 'Compare', { a: 1 }))
    edges.push(edge('drop', 'result', 'target', 'trigger'))
  }
  for (const port of definition.inputs) {
    if (port.dataType !== 'frame' && port.dataType !== 'field') continue
    const [type, output] = feed[port.dataType]
    // Each input gets its own picture, so choosing between them shows.
    nodes.push(node(`feed-${port.id}`, type, { scale: 0.2 + 0.15 * definition.inputs.indexOf(port) }))
    edges.push(edge(`feed-${port.id}`, output, 'target', port.id))
  }
  const output = definition.outputs.find((port) => ['frame', 'field', 'palette'].includes(port.dataType))!
  if (output.dataType === 'frame') edges.push(edge('target', output.id, 'out', 'frame'))
  else {
    const viewer = output.dataType === 'field' ? 'FieldToFrame' : 'Noise'
    const input = NODE_LIBRARY.find((entry) => entry.type === viewer)!.inputs.find((port) => port.dataType === output.dataType)!
    nodes.push(node('viewer', viewer))
    edges.push(edge('target', output.id, 'viewer', input.id), edge('viewer', 'frame', 'out', 'frame'))
  }
  return { nodes, edges }
}

/** What the node makes over a second or so, from a clean start. */
function preview({ nodes, edges }: { nodes: StudioNode[]; edges: StudioEdge[] }) {
  resetEvaluatorState()
  // The same sparks every run (Fire draws Math.random).
  let draw = 1
  vi.spyOn(Math, 'random').mockImplementation(() => (draw = (draw * 48271) % 2147483647) / 2147483647)
  const frames: string[] = []
  for (let tick = 0; tick < 60; tick++) {
    const result = evaluateGraph(nodes, edges, tick, 16, 8)
    if (tick % 12 === 11) frames.push(JSON.stringify(result))
  }
  return frames.join('\n')
}

const CATEGORIES = new Set(['pattern', 'field', 'color', 'composite'])
const cases = NODE_LIBRARY.filter((definition) => CATEGORIES.has(definition.category))
  .flatMap((definition) => propertyInputsFor(definition.type)
    .filter((input) => input.dataType === 'bool' && typeof definition.defaultProperties?.[input.propertyKey] === 'boolean')
    .flatMap((input) => {
      const setups = SETUP[`${definition.type}.${input.propertyKey}`] ?? []
      return (setups.length ? setups : [{}]).map((setup) => ({ type: definition.type, key: input.propertyKey, port: input.id, setup }))
    }))

describe('a wired switch', () => {
  afterEach(() => { vi.restoreAllMocks(); resetEvaluatorState() })

  it('covers every visual switch', () => {
    expect(new Set(cases.map((entry) => `${entry.type}.${entry.key}`)).size).toBeGreaterThanOrEqual(27)
  })

  it.each(cases)('$type $key $setup previews as its own setting', ({ type, key, port, setup }) => {
    const [off, on] = [false, true].map((value) => preview(graph(type, { ...setup, [key]: value })))
    expect(on, 'the switch changes nothing here').not.toBe(off)
    for (const value of [false, true]) {
      // The node's own setting says the opposite, so only the wire can answer.
      const wired = graph(type, { ...setup, [key]: !value },
        [node('source', 'Compare', { a: value ? 1 : 0, b: 0.5 })], [edge('source', 'result', 'target', port)])
      expect(preview(wired) === (value ? on : off), `wired ${value}`).toBe(true)
    }
  })

  it.each(cases)('$type $key $setup reaches the sketch, whatever its own setting', ({ type, key, port, setup }) => {
    const sketches = [false, true].map((value) => {
      const wired = graph(type, { ...setup, [key]: value },
        [node('source', 'Compare'), node('pot', 'PotInput', { pin: 35 })],
        [edge('source', 'result', 'target', port), edge('pot', 'value', 'source', 'a')])
      return generateCpp(wired.nodes, wired.edges)
    })
    expect(sketches[0]).toBe(sketches[1])
    // Declared once, and read by the node.
    expect(sketches[0].match(/\bn_source_result\b/g)?.length ?? 0).toBeGreaterThan(1)
  })
})

describe('rows a wired switch can turn on', () => {
  it.each([
    ['Mirror', 'glowAmount', 'glow'],
    ['ColorTrails', 'xSpeed', 'independentAxes'],
    ['ColorTrails', 'flowSpeed', 'independentAxes'],
  ])('%s.%s stays live with %s wired', (type, key, port) => {
    const wired = new Set([port])
    for (const value of [false, true]) {
      expect(isPropertyEnabled(type, key, { ...libraryDefaults(type), [port]: value }, wired)).toBe(true)
    }
  })
})
