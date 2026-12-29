import { describe, expect, it } from 'vitest'
import { BUNDLED_PATTERNS } from '../bundledPatterns'
import type { SavedPattern } from '../patternLibrary'
import { NODE_LIBRARY } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import { generateCpp } from '../../../codegen/cppGenerator'
import bundledPatternPorts from './fixtures/bundledPatternPorts.json'

/*
 * Every bundled pattern: no idle node, nothing for Graph Health to report,
 * the ports a project copy is wired to, and a sketch that generates.
 */
const definitions = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))

/** The pattern's own graph and any group nested in it. */
const graphsOf = (pattern: SavedPattern) => [pattern.subgraph, ...Object.values(pattern.groups ?? {})]

/** Every node with a path to a Group Output, the outputs included. */
function reachingOutput(nodes: StudioNode[], edges: StudioEdge[]): Set<string> {
  const pending = nodes.filter((node) => node.data.nodeType === 'GroupOutput').map((node) => node.id)
  const reached = new Set(pending)
  while (pending.length) {
    const id = pending.pop()
    for (const edge of edges) {
      if (edge.target !== id || reached.has(edge.source)) continue
      reached.add(edge.source)
      pending.push(edge.source)
    }
  }
  return reached
}

const portSignature = (ports: SavedPattern['inputs']) => ports.map((port) => `${port.id}:${port.dataType}`)

function node(id: string, nodeType: string, properties: Record<string, unknown>, ports: Partial<Pick<SavedPattern, 'inputs' | 'outputs'>> = {}): StudioNode {
  const definition = definitions.get(nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'composite',
      properties: { ...definition?.defaultProperties, ...properties },
      inputs: ports.inputs ?? definition?.inputs ?? [], outputs: ports.outputs ?? definition?.outputs ?? [],
    },
  } as StudioNode
}

const DISPLAYS = {
  string: { form: 'strip', ledCount: 60, width: 60, height: 1 },
  matrix: { form: 'matrix', ledCount: 256, width: 16, height: 16 },
  ring: { form: 'ring', ledCount: 24, width: 24, height: 1 },
}

/** The pattern as a group on the first display it is tagged for, its audio inputs fed. */
function sketchFor(pattern: SavedPattern): string {
  const nodes = [
    node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
    node('pattern', 'Group', { groupId: 'recipe' }, pattern),
    node('output', 'MatrixOutput', {
      ...DISPLAYS[pattern.bestOn?.[0] ?? 'matrix'], chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5,
    }),
  ]
  const edges = [{ id: 'frame', source: 'pattern', sourceHandle: 'frame', target: 'output', targetHandle: 'frame' }] as StudioEdge[]
  const audioPorts = pattern.inputs.filter((port) => port.dataType === 'audio')
  if (audioPorts.length) {
    nodes.push(node('mic', 'MicInput', {}), node('audio', 'Audio', { sourceId: 'mic' }))
    edges.push(...audioPorts.map((port) => ({
      id: `audio-${port.id}`, source: 'audio', sourceHandle: 'audio', target: 'pattern', targetHandle: port.id,
    } as StudioEdge)))
  }
  return generateCpp(nodes, edges, { ...pattern.groups, recipe: pattern.subgraph })
}

describe('bundled pattern wiring', () => {
  it('has no node that reaches no output', () => {
    const unused = BUNDLED_PATTERNS.flatMap((pattern) => graphsOf(pattern).flatMap(({ nodes, edges }) => {
      const reached = reachingOutput(nodes, edges)
      return nodes.filter((entry) => !reached.has(entry.id))
        .map((entry) => `${pattern.name}: ${entry.id} (${entry.data.nodeType})`)
    }))
    expect(unused).toEqual([])
  })

  it('raises no Graph Health warning or error', () => {
    const found = BUNDLED_PATTERNS.flatMap((pattern) => graphsOf(pattern).flatMap(({ nodes, edges }) =>
      buildGraphDiagnostics(nodes, edges, { target: 'group', groups: pattern.groups ?? {} })
        .filter((issue) => issue.severity === 'warning' || issue.severity === 'error')
        .map((issue) => `${pattern.name}: ${issue.severity}: ${issue.message}`)))
    expect(found).toEqual([])
  })

  it('keeps every name and port signature', () => {
    const current = Object.fromEntries(BUNDLED_PATTERNS.map((pattern) => [pattern.id, {
      name: pattern.name, inputs: portSignature(pattern.inputs), outputs: portSignature(pattern.outputs),
    }]))
    expect(current).toEqual(bundledPatternPorts)
  })

  it('generates firmware for every pattern', () => {
    const failed: string[] = []
    for (const pattern of BUNDLED_PATTERNS) {
      try {
        const cpp = sketchFor(pattern)
        if (!cpp.includes('buf_pattern__')) failed.push(`${pattern.name}: renders nothing`)
        if (/\b(?:undefined|NaN)\b/.test(cpp)) failed.push(`${pattern.name}: emits undefined or NaN`)
      } catch (error) {
        failed.push(`${pattern.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    expect(failed).toEqual([])
  }, 180_000)
})
